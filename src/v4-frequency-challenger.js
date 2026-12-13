// Isolated reduced-risk V4 frequency challenger. It never reads or writes the active V4 ledger.
import {mkdir,readFile,writeFile,rename} from "node:fs/promises";
import {join,resolve} from "node:path";
import {randomUUID} from "node:crypto";
import {COINS,NON_BINANCE,V4_EXPANSION_SPOT_COINS,defaultCoinConfig} from "./config.js";
import {advancePaper} from "./paper.js";
import {applySpotPaperEntry} from "./spot-paper-entry.js";
import {applySpotPaperExit} from "./spot-paper-exit.js";
import {summarizePaperBook} from "./paper-performance.js";
import {hasUnprocessedClosedBar} from "./scan-schedule.js";
import {selectiveV3Mark} from "./selective-v3-mark.js";
import {v4FrequencyLongSignals,V4_FREQUENCY_CHALLENGER_ID} from "./v4-frequency-challenger-signals.js";

export const V4_FREQUENCY_COINS=Object.freeze([
  ...COINS.filter(c=>!NON_BINANCE.has(c)&&c!=="TON"),
  ...V4_EXPANSION_SPOT_COINS
]);
const STEP=1800000,TIMEFRAME="30m",MAX_OPEN=4,MAX_HISTORY=300;
export const V4_FREQUENCY_LIMITS=Object.freeze({
  riskPct:0.05,maxExposurePct:2.0,maxAgeMs:1500,maxSpreadBps:18,
  minNetReferenceR:1.15,entryWindowBars:2
});
const profileFor=coin=>({...defaultCoinConfig(coin),coin,enabled:true,
  timeframe:TIMEFRAME,strategy:"regime_adaptive",direction:"normal",
  riskPct:V4_FREQUENCY_LIMITS.riskPct,
  maxExposurePct:V4_FREQUENCY_LIMITS.maxExposurePct,
  stopAtr:1.7,targetAtr:3.1,maxHoldingBars:32,exitMode:"fixed",
  comment:"Independent V4 frequency challenger; long-only; reduced-risk; paper only."});
const seed=now=>({version:1,id:V4_FREQUENCY_CHALLENGER_ID,startedAt:now,
  paperOnly:true,realOrders:false,autoPromotion:false,
  risk:{...V4_FREQUENCY_LIMITS,maxOpenPositions:MAX_OPEN},
  profiles:Object.fromEntries(V4_FREQUENCY_COINS.map(c=>[c,profileFor(c)])),
  books:Object.fromEntries(V4_FREQUENCY_COINS.map(c=>[c,null]))});

export class V4FrequencyChallenger{
  constructor(dir,{clock=Date.now,signalFn=v4FrequencyLongSignals}={}){
    this.dir=resolve(dir);
    this.file=join(this.dir,"v4-frequency-challenger-v1.json");
    this.clock=clock;this.signalFn=signalFn;this.state=null;
    this.queue=Promise.resolve();this.errors={};this.denials={};
  }
  async init(){
    await mkdir(this.dir,{recursive:true});
    try{this.state=JSON.parse(await readFile(this.file,"utf8"));}
    catch(e){if(e.code!=="ENOENT")throw e;this.state=seed(this.clock());}
    const d=this.state;
    if(d?.version!==1||d.id!==V4_FREQUENCY_CHALLENGER_ID||
      d.paperOnly!==true||d.realOrders!==false||d.autoPromotion!==false||
      !Number.isSafeInteger(d.startedAt)||!d.profiles||!d.books||
      Object.keys(d.books).length!==V4_FREQUENCY_COINS.length||
      V4_FREQUENCY_COINS.some(c=>!Object.hasOwn(d.books,c)||
        !d.profiles[c]||d.profiles[c].coin!==c||
        d.profiles[c].timeframe!==TIMEFRAME||
        d.books[c]&&(d.books[c].coin!==c||d.books[c].timeframe!==TIMEFRAME||
          !Array.isArray(d.books[c].trades))))
      throw Error("V4_FREQUENCY_CHALLENGER_INVALID_STATE_NO_RESET");
    await this.save(d);return this;
  }
  async save(d){
    const temp=join(this.dir,".v4-frequency-challenger-"+randomUUID()+".tmp");
    await writeFile(temp,JSON.stringify(d),{mode:0o600});
    await rename(temp,this.file);
  }
  edit(fn){
    const job=this.queue.then(async()=>{
      const draft=structuredClone(this.state),result=fn(draft);
      if(!result?.changed)return result;
      await this.save(draft);this.state=draft;return result;
    });
    this.queue=job.catch(()=>{});return job;
  }
  needsScan(coin,now=this.clock()){
    return V4_FREQUENCY_COINS.includes(coin)&&
      hasUnprocessedClosedBar(this.state?.books?.[coin]?.lastProcessedTime??null,TIMEFRAME,now);
  }
  scan(coin,bars,costs={},now=this.clock()){
    if(!V4_FREQUENCY_COINS.includes(coin))
      return Promise.resolve({changed:false,reason:"OUTSIDE_V4_FREQUENCY_UNIVERSE"});
    return this.edit(d=>{
      const previous=d.books[coin],last=bars?.at(-1)?.time;
      if(!Number.isSafeInteger(last)||last+STEP>now)
        throw Error("V4_FREQUENCY_CHALLENGER_REQUIRES_CLOSED_BAR");
      if(previous?.lastProcessedTime!=null&&last<=previous.lastProcessedTime)
        return {changed:false,reason:"ALREADY_SCANNED"};
      if(!hasUnprocessedClosedBar(previous?.lastProcessedTime??null,TIMEFRAME,now))
        return {changed:false,reason:"NO_NEW_CLOSED_BAR"};
      const model=this.signalFn(bars);
      if(!Array.isArray(model?.signals)||!Array.isArray(model?.policies)||
        model.signals.length!==bars.length||model.policies.length!==bars.length)
        throw Error("INVALID_V4_FREQUENCY_SIGNAL_OUTPUT");
      // On recovery, replay bar management but never create missed historical signals.
      const signals=model.signals.map((s,i)=>i===bars.length-1&&
        bars[i].time+STEP>d.startedAt?s:0);
      const policies=signals.map((s,i)=>s?model.policies[i]:"");
      const next=advancePaper(previous,bars,d.profiles[coin],costs,{
        quoteDrivenEntries:true,signals,signalPolicies:policies,entryWindowBars:2
      });
      d.books[coin]=next.book;delete this.errors[coin];
      return {changed:true,kind:"CLOSED_CANDLE_SCAN",coin,
        processed:new Date(next.book.lastProcessedTime).toISOString(),
        newCandles:next.newCandles,signal:signals.at(-1)===1?"LONG":null,
        policy:policies.at(-1)||null,latestDecision:model.latestDecision,
        pending:next.book.pendingSignal===1?"LONG":null,
        entryWindowBars:2,historyImported:false,realOrders:false};
    });
  }
  observedQuote(coin,quote,costs={},now=this.clock()){
    if(!V4_FREQUENCY_COINS.includes(coin))
      return Promise.resolve({changed:false,reason:"OUTSIDE_V4_FREQUENCY_UNIVERSE"});
    const book=this.state?.books?.[coin],profile=this.state?.profiles?.[coin];
    if(!book||(!book.position&&book.pendingSignal!==1))
      return Promise.resolve({changed:false,reason:"IDLE"});
    const limits={maxAgeMs:V4_FREQUENCY_LIMITS.maxAgeMs,
      maxSpreadBps:V4_FREQUENCY_LIMITS.maxSpreadBps,
      minNetReferenceR:V4_FREQUENCY_LIMITS.minNetReferenceR,
      entryWindowBars:V4_FREQUENCY_LIMITS.entryWindowBars};
    const candidate=book.position?
      applySpotPaperExit(book,quote,costs,now,limits):
      applySpotPaperEntry(book,quote,profile,costs,now,limits);
    if(!candidate.changed){this.denials[coin]=candidate.reason;return candidate;}
    return this.edit(d=>{
      const current=d.books[coin];if(!current)return {changed:false,reason:"BOOK_NOT_READY"};
      if(!current.position&&Object.values(d.books).filter(x=>x?.position).length>=MAX_OPEN){
        this.denials[coin]="V4_FREQUENCY_MAX_OPEN_POSITIONS";
        return {changed:false,reason:this.denials[coin]};
      }
      const commitAt=Math.max(now,this.clock());
      const result=current.position?
        applySpotPaperExit(current,quote,costs,commitAt,limits):
        applySpotPaperEntry(current,quote,d.profiles[coin],costs,commitAt,limits);
      if(!result.changed){this.denials[coin]=result.reason;return result;}
      if(!current.position&&result.position){
        const attribution={id:V4_FREQUENCY_CHALLENGER_ID,
          riskPct:V4_FREQUENCY_LIMITS.riskPct,
          maxExposurePct:V4_FREQUENCY_LIMITS.maxExposurePct,
          entryWindowBars:V4_FREQUENCY_LIMITS.entryWindowBars,
          forwardOnly:true,paperOnly:true,realOrders:false};
        result.position.frequencyChallenger=attribution;
        result.book.position.frequencyChallenger=attribution;
        const event=result.book.events?.at(-1);
        if(event?.type==="PAPER_ENTRY")event.frequencyChallenger=attribution;
      }
      d.books[coin]=result.book;delete this.denials[coin];
      return {changed:true,coin,kind:result.trade?"EXIT":"ENTRY",
        side:result.trade?.side??"LONG",
        price:result.trade?.exitPrice??result.position?.entry??null,
        netPnl:result.trade?.netPnl??null,
        policy:result.trade?.signalPolicy??result.position?.signalPolicy??null,
        entryWindowBars:V4_FREQUENCY_LIMITS.entryWindowBars,
        independentLedger:true,paperOnly:true,realOrders:false};
    });
  }
  snapshot(now=this.clock(),quotes=null,costs={}){
    let open=0,closed=0,entries=0,realizedNet=0;
    const coins=V4_FREQUENCY_COINS.map(coin=>{
      const book=this.state?.books?.[coin],profile=this.state?.profiles?.[coin];
      const stats=summarizePaperBook(book,profile),position=book?.position??null;
      if(position)open++;
      if(book){closed+=book.trades?.length??0;
        realizedNet+=Number(book.realizedEquity??book.capital)-Number(book.capital??1000);
        entries+=(book.events??[]).filter(e=>e.type==="PAPER_ENTRY").length;}
      return {coin,initialized:!!book,
        lastProcessedAt:Number.isSafeInteger(book?.lastProcessedTime)?
          new Date(book.lastProcessedTime).toISOString():null,
        pending:book?.pendingSignal===1?"LONG":null,
        pendingPolicy:book?.pendingSignalPolicy??null,
        open:position?{side:"LONG",entry:position.entry,stop:position.stop,
          target:position.target,qty:position.qty,
          enteredAt:new Date(position.entryTime).toISOString(),
          policy:position.signalPolicy??null}:null,
        mark:position?selectiveV3Mark(coin,position,quotes?.get?.(coin),costs,now):null,
        entries:book?(book.events??[]).filter(e=>e.type==="PAPER_ENTRY").length:0,
        closed:book?.trades?.length??0,
        realizedNetUSDT:book?Number((book.realizedEquity-book.capital).toFixed(6)):0,
        profitFactor:stats?.profitFactor??null,winRatePct:stats?.winRatePct??null,
        expectancyUSDT:stats?.expectancy??null,drawdownPct:stats?.maxClosedDrawdownPct??null,
        lastExit:book?.trades?.at(-1)??null,
        lastGate:this.denials[coin]??null,error:this.errors[coin]??null};
    });
    const allTrades=V4_FREQUENCY_COINS.flatMap(c=>this.state?.books?.[c]?.trades??[]);
    const wins=allTrades.filter(t=>Number(t.netPnl)>0);
    const losses=allTrades.filter(t=>Number(t.netPnl)<0);
    const grossWin=wins.reduce((n,t)=>n+Number(t.netPnl),0);
    const grossLoss=losses.reduce((n,t)=>n+Math.abs(Number(t.netPnl)),0);
    return {mode:"V4_FREQUENCY_CHALLENGER_FORWARD_PAPER",id:V4_FREQUENCY_CHALLENGER_ID,
      asOf:new Date(now).toISOString(),
      startedAt:new Date(this.state.startedAt).toISOString(),
      engine:"v4_frequency_challenger",timeframe:TIMEFRAME,
      universe:V4_FREQUENCY_COINS,markets:V4_FREQUENCY_COINS.length,
      paperOnly:true,realOrders:false,liveExecutionEnabled:false,
      independentFromActiveV4:true,activeV4LongGuardUnchanged:true,
      separateStateFile:"v4-frequency-challenger-v1.json",
      historyImported:false,autoPromotion:false,profitabilityProven:false,
      hypotheses:["RELAXED_TREND_RECLAIM_LONG","SHORTER_LOOKBACK_SWEEP_RECLAIM_LONG"],
      risk:{...V4_FREQUENCY_LIMITS,maxOpenPositions:MAX_OPEN},
      initialized:coins.filter(c=>c.initialized).length,
      openPositions:open,pendingSignals:coins.filter(c=>c.pending).length,
      entries,closedTrades:closed,
      realizedNetUSDT:Number(realizedNet.toFixed(6)),
      wins:wins.length,losses:losses.length,
      winRatePct:allTrades.length?Number((wins.length/allTrades.length*100).toFixed(2)):null,
      profitFactor:grossLoss?Number((grossWin/grossLoss).toFixed(4)):null,
      coins,
      note:"Independent long-only challenger with 0.05% risk per trade, 2% max exposure, four concurrent positions maximum and two completed 30m entry candles. Each coin has its own 1,000 USDT virtual wallet. No funding/borrow costs; not proven profitable."
    };
  }
}
