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
import {v4FrequencyLongSignals,V4_FREQUENCY_CHALLENGER_ID,v4FrequencyShortSignals,V4_SHORT_FREQUENCY_CHALLENGER_ID} from "./v4-frequency-challenger-signals.js";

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
  comment:"Independent V4 frequency challenger; isolated directional test; reduced-risk; paper only."});
const seed=(now,id=V4_FREQUENCY_CHALLENGER_ID)=>({version:1,id,startedAt:now,
  paperOnly:true,realOrders:false,autoPromotion:false,
  risk:{...V4_FREQUENCY_LIMITS,maxOpenPositions:MAX_OPEN},
  profiles:Object.fromEntries(V4_FREQUENCY_COINS.map(c=>[c,profileFor(c)])),
  books:Object.fromEntries(V4_FREQUENCY_COINS.map(c=>[c,null]))});

export class V4FrequencyChallenger{
  constructor(dir,{clock=Date.now,signalFn=v4FrequencyLongSignals,
    id=V4_FREQUENCY_CHALLENGER_ID,fileName="v4-frequency-challenger-v1.json",
    allowedSides=[1],hypotheses=["RELAXED_TREND_RECLAIM_LONG",
      "SHORTER_LOOKBACK_SWEEP_RECLAIM_LONG"],entriesEnabled=true}={}){
    this.dir=resolve(dir);
    this.file=join(this.dir,fileName);this.fileName=fileName;
    this.clock=clock;this.signalFn=signalFn;this.id=id;
    this.allowedSides=Object.freeze([...allowedSides]);
    this.hypotheses=Object.freeze([...hypotheses]);
    if(typeof entriesEnabled!=="boolean")throw Error("V4 challenger entriesEnabled must be boolean");
    this.entriesEnabled=entriesEnabled;
    this.direction=this.allowedSides.length===1?
      (this.allowedSides[0]===1?"LONG":"SHORT"):"BIDIRECTIONAL";
    this.state=null;this.queue=Promise.resolve();this.errors={};this.denials={};
  }
  async init(){
    await mkdir(this.dir,{recursive:true});
    try{this.state=JSON.parse(await readFile(this.file,"utf8"));}
    catch(e){if(e.code!=="ENOENT")throw e;this.state=seed(this.clock(),this.id);}
    const d=this.state;
    if(d?.version!==1||d.id!==this.id||
      d.paperOnly!==true||d.realOrders!==false||d.autoPromotion!==false||
      !Number.isSafeInteger(d.startedAt)||!d.profiles||!d.books||
      Object.keys(d.books).length!==V4_FREQUENCY_COINS.length||
      V4_FREQUENCY_COINS.some(c=>!Object.hasOwn(d.books,c)||
        !d.profiles[c]||d.profiles[c].coin!==c||
        d.profiles[c].timeframe!==TIMEFRAME||
        d.books[c]&&(d.books[c].coin!==c||d.books[c].timeframe!==TIMEFRAME||
          !Array.isArray(d.books[c].trades))))
      throw Error("V4_FREQUENCY_CHALLENGER_INVALID_STATE_NO_RESET");
    this.state=d;
    await this.save(d);
    if(!this.entriesEnabled)await this.pauseNewEntries();
    return this;
  }
  async save(d){
    const temp=join(this.dir,".v4-frequency-challenger-"+randomUUID()+".tmp");
    await writeFile(temp,JSON.stringify(d),{mode:0o600});
    await rename(temp,this.file);
  }
  pauseNewEntries(reason="PRODUCTION_CHALLENGER_ENTRY_PAUSE"){
    if(this.entriesEnabled)return Promise.resolve({changed:false,reason:"ENTRIES_ENABLED"});
    return this.edit(d=>{
      let cancelled=0;
      const now=this.clock(),eventTime=new Date(now).toISOString();
      for(const coin of V4_FREQUENCY_COINS){
        const book=d.books?.[coin];
        if(!book||book.position)continue;
        const side=Number(book.pendingSignal);
        if(!this.allowedSides.includes(side))continue;
        book.events=[...(book.events??[]),{
          time:eventTime,type:"CHALLENGER_ENTRY_PAUSED",
          side:this.sideLabel(side),signalPolicy:book.pendingSignalPolicy??null,
          signalCandleStart:book.pendingSignalTime??null,
          reason,note:"Pending unfilled signal cancelled by production entry pause. Closed history and open positions are preserved."
        }].slice(-800);
        book.pendingSignal=0;
        book.pendingSignalTime=null;
        book.pendingSignalAtr=null;
        book.pendingSignalPolicy=null;
        cancelled++;
      }
      const previous=d.entryControl??{};
      if(previous.entriesEnabled===false&&cancelled===0)
        return {changed:false,entriesEnabled:false,cancelledPendingSignals:0};
      const previousTotal=Number.isSafeInteger(previous.totalCancelledPendingSignals)?
        previous.totalCancelledPendingSignals:0;
      d.entryControl={
        entriesEnabled:false,pausedAt:previous.pausedAt??eventTime,
        updatedAt:eventTime,reason,
        cancelledPendingSignalsThisBoot:cancelled,
        totalCancelledPendingSignals:previousTotal+cancelled,
        existingPositionsContinueToExit:true
      };
      return {changed:true,entriesEnabled:false,cancelledPendingSignals:cancelled,
        totalCancelledPendingSignals:d.entryControl.totalCancelledPendingSignals};
    });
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
    if(!this.entriesEnabled)
      return Promise.resolve({changed:false,reason:"NEW_ENTRIES_PAUSED",entriesEnabled:false});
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
        model.signals.length!==bars.length||model.policies.length!==bars.length||
        model.signals.some(s=>s!==0&&!this.allowedSides.includes(s)))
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
        newCandles:next.newCandles,signal:this.allowedSides.includes(signals.at(-1))?this.sideLabel(signals.at(-1)):null,
        policy:policies.at(-1)||null,latestDecision:model.latestDecision,
        pending:this.allowedSides.includes(next.book.pendingSignal)?this.sideLabel(next.book.pendingSignal):null,
        entryWindowBars:2,historyImported:false,realOrders:false};
    });
  }
  sideLabel(side){return side===1?"LONG":side===-1?"SHORT":"NONE";}
  observedQuote(coin,quote,costs={},now=this.clock()){
    if(!V4_FREQUENCY_COINS.includes(coin))
      return Promise.resolve({changed:false,reason:"OUTSIDE_V4_FREQUENCY_UNIVERSE"});
    const book=this.state?.books?.[coin],profile=this.state?.profiles?.[coin];
    if(!book)return Promise.resolve({changed:false,reason:"IDLE"});
    if(!book.position&&!this.entriesEnabled)
      return Promise.resolve({changed:false,reason:"NEW_ENTRIES_PAUSED",entriesEnabled:false});
    if(!book.position&&!this.allowedSides.includes(Number(book.pendingSignal)))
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
        const attribution={id:this.id,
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
        side:result.trade?.side??this.sideLabel(result.position?.side),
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
        pending:this.allowedSides.includes(Number(book?.pendingSignal))?this.sideLabel(Number(book.pendingSignal)):null,
        pendingPolicy:book?.pendingSignalPolicy??null,
        open:position?{side:this.sideLabel(position.side),entry:position.entry,stop:position.stop,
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
    return {mode:"V4_FREQUENCY_CHALLENGER_FORWARD_PAPER",id:this.id,
      asOf:new Date(now).toISOString(),
      startedAt:new Date(this.state.startedAt).toISOString(),
      engine:"v4_frequency_challenger",timeframe:TIMEFRAME,
      universe:V4_FREQUENCY_COINS,markets:V4_FREQUENCY_COINS.length,
      paperOnly:true,realOrders:false,liveExecutionEnabled:false,
      entriesEnabled:this.entriesEnabled,entryPaused:!this.entriesEnabled,
      existingPositionsContinueToExit:true,
      independentFromActiveV4:true,activeV4LongGuardUnchanged:true,
      separateStateFile:this.fileName,
      historyImported:false,autoPromotion:false,profitabilityProven:false,
      hypotheses:this.hypotheses,
      risk:{...V4_FREQUENCY_LIMITS,maxOpenPositions:MAX_OPEN},
      initialized:coins.filter(c=>c.initialized).length,
      openPositions:open,pendingSignals:coins.filter(c=>c.pending).length,
      entries,closedTrades:closed,
      realizedNetUSDT:Number(realizedNet.toFixed(6)),
      wins:wins.length,losses:losses.length,
      winRatePct:allTrades.length?Number((wins.length/allTrades.length*100).toFixed(2)):null,
      profitFactor:grossLoss?Number((grossWin/grossLoss).toFixed(4)):null,
      coins,
      note:this.entriesEnabled?
        "Independent "+this.direction.toLowerCase()+" frequency paper ledger. No funding/borrow costs; not proven profitable.":
        "New challenger entries are paused. Existing open paper positions remain managed by the normal fresh-quote stop/target exit path. Saved trade history and per-coin wallets are preserved."
    };
  }
}


export class V4ShortFrequencyChallenger extends V4FrequencyChallenger{
  constructor(dir,options={}){
    super(dir,{
      ...options,
      signalFn:options.signalFn??v4FrequencyShortSignals,
      id:V4_SHORT_FREQUENCY_CHALLENGER_ID,
      fileName:"v4-short-frequency-challenger-v1.json",
      allowedSides:[-1],
      hypotheses:["RELAXED_TREND_PULLBACK_SHORT","FAILED_BREAKOUT_REJECTION_SHORT"]
    });
  }
}
