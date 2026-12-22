// Shared, forward-only entry execution research. This module never writes to strategy books.
import {mkdir,readFile,writeFile,rename} from "node:fs/promises";
import {join} from "node:path";
import {randomUUID} from "node:crypto";

export const EXECUTION_STEP_MS=Object.freeze({
  "15m":900000,"30m":1800000,"1h":3600000,"4h":14400000
});
const ONE_MINUTE=60000,FIVE_MINUTES=300000;
const NOTIONAL_USDT=20,FEE_BPS=10,ENTRY_SLIP_BPS=5,EXIT_SLIP_BPS=5,STRESS_EXIT_SLIP_BPS=16;
const MAX_QUOTE_AGE_MS=1500,MAX_CASES=1500;
export const GOLD_CONTEXT_CONFIRMATION_REVISION="GOLD_5M_CONTEXT_AT_SETUP_CLOSE_V2";
const LEGACY_CONFIRMATION_REVISION="POST_SETUP_5M_V1";
const goldWindow=c=>c?.engine==="XAU_BITGET_GOLD"&&c?.venue==="BITGET"&&c?.coin==="XAU"&&
 c?.timeframe==="30m"&&Number.isSafeInteger(c.eligibleAt)&&c.eligibleAt%FIVE_MINUTES===0&&
 Number.isSafeInteger(c.expiresAt)&&c.expiresAt-c.eligibleAt===FIVE_MINUTES;
const goldContextAtClose=c=>goldWindow(c)&&c.confirmationRevision===GOLD_CONTEXT_CONFIRMATION_REVISION;
const confirmationRevisionForNewCase=c=>goldWindow(c)?GOLD_CONTEXT_CONFIRMATION_REVISION:LEGACY_CONFIRMATION_REVISION;
const goldLegacyWindowImpossible=c=>goldWindow(c)&&!goldContextAtClose(c);
const finite=Number.isFinite,positive=x=>finite(x)&&x>0;
const sideName=side=>side===1?"LONG":"SHORT";
const round=(x,n=6)=>finite(x)?Number(x.toFixed(n)):null;

function validBarSeries(bars,step,now,min=2){
  if(!Array.isArray(bars)||bars.length<min||!Number.isFinite(now))return false;
  let prior=-1;
  for(const b of bars){
    if(!Number.isSafeInteger(b?.time)||b.time<=prior||b.time%step!==0||
      ![b.open,b.high,b.low,b.close,b.volume].every(finite)||
      !(b.open>0&&b.high>0&&b.low>0&&b.close>0&&b.volume>=0)||
      b.high<Math.max(b.open,b.close,b.low)||b.low>Math.min(b.open,b.close,b.high)||
      (prior>=0&&b.time-prior!==step))return false;
    prior=b.time;
  }
  return bars.at(-1).time+step<=now;
}
function closedBarLagCount(bars,step,now){
  if(!Array.isArray(bars)||!bars.length)return null;
  const expectedLastStart=Math.floor(now/step)*step-step;
  const lag=(expectedLastStart-bars.at(-1).time)/step;
  return Number.isInteger(lag)&&lag>=0?lag:null;
}
function validBars(bars,step,now,min=2,maxLagBars=0){
  if(!validBarSeries(bars,step,now,min))return false;
  const lag=closedBarLagCount(bars,step,now);
  return lag!==null&&lag<=maxLagBars;
}
function ema(values,period){
  if(values.length<period)return [];
  const out=Array(values.length).fill(null),alpha=2/(period+1);
  let value=values.slice(0,period).reduce((a,b)=>a+b,0)/period;
  out[period-1]=value;
  for(let i=period;i<values.length;i++){value=values[i]*alpha+value*(1-alpha);out[i]=value;}
  return out;
}
export function evaluateOneMinutePriceTrigger(candidate,bars,now){
  if(!validBarSeries(bars,ONE_MINUTE,now,2))
    return {ok:false,reason:"ONE_MINUTE_BARS_UNAVAILABLE"};
  const lagBars=closedBarLagCount(bars,ONE_MINUTE,now);
  if(lagBars===null||lagBars>1)
    return {ok:false,reason:"ONE_MINUTE_BARS_STALE",lagBars};
  const last=bars.at(-1),previous=bars.at(-2);
  if(last.time<candidate.eligibleAt)
    return {ok:false,reason:"ONE_MINUTE_BAR_PRE_SETUP",barAt:last.time,lagBars};
  const ok=candidate.side===1?
    last.close>last.open&&last.close>=previous.close:
    last.close<last.open&&last.close<=previous.close;
  return {ok,reason:ok?"ONE_MINUTE_PRICE_TRIGGER":"ONE_MINUTE_PRICE_CONFLICT",
    barAt:last.time,barCloseAt:last.time+ONE_MINUTE,
    barAgeMs:now-(last.time+ONE_MINUTE),lagBars,
    close:last.close,previousClose:previous.close};
}
export function evaluateFiveMinuteStructure(candidate,bars,now){
  if(!validBars(bars,FIVE_MINUTES,now,24))return {ok:false,reason:"FIVE_MINUTE_BARS_UNAVAILABLE"};
  const last=bars.at(-1);
  // The 5m gold entry window expires exactly when the first entirely post-setup
  // 5m candle closes. Use the just-completed setup-close 5m bar as CONTEXT in the
  // explicit forward-only gold revision; retain post-setup 1m, flow and depth.
  const contextAtSetupClose=goldContextAtClose(candidate);
  if((contextAtSetupClose?last.time+FIVE_MINUTES:last.time)<candidate.eligibleAt)
    return {ok:false,reason:"FIVE_MINUTE_BAR_PRE_SETUP"};
  const closes=bars.map(x=>x.close),fast=ema(closes,9),slow=ema(closes,21),i=bars.length-1;
  if(![fast[i],slow[i],fast[i-3]].every(finite))return {ok:false,reason:"FIVE_MINUTE_INDICATOR_WARMING"};
  const ok=candidate.side===1?
    fast[i]>slow[i]&&fast[i]>fast[i-3]&&last.close>fast[i]:
    fast[i]<slow[i]&&fast[i]<fast[i-3]&&last.close<fast[i];
  return {ok,reason:ok?"FIVE_MINUTE_STRUCTURE_CONFIRMED":"FIVE_MINUTE_STRUCTURE_CONFLICT",
    barAt:last.time,close:last.close,ema9:fast[i],ema21:slow[i],ema9Slope3:fast[i]-fast[i-3],
    contextAtSetupClose,confirmationRevision:contextAtSetupClose?GOLD_CONTEXT_CONFIRMATION_REVISION:LEGACY_CONFIRMATION_REVISION};
}
function quoteValid(q,coin,venue,now){
  const eventAt=venue==="BITGET"?Date.parse(q?.quoteAt??""):q?.receivedAt;
  return q?.coin===coin&&q?.symbol===coin+"USDT"&&q?.venue===venue&&
    [q.bid,q.ask,q.bidQty,q.askQty,q.receivedAt].every(finite)&&
    q.bid>0&&q.ask>=q.bid&&q.bidQty>=0&&q.askQty>=0&&
    Number.isSafeInteger(q.receivedAt)&&q.receivedAt<=now&&now-q.receivedAt<=MAX_QUOTE_AGE_MS&&
    finite(eventAt)&&eventAt<=now&&now-eventAt<=(venue==="BITGET"?3000:MAX_QUOTE_AGE_MS);
}
function flowAllows(flow,candidate){
  if(!flow||flow.status!=="FLOW_CONFIRMED"||!flow.windowStartAt)return false;
  const start=typeof flow.windowStartAt==="number"?flow.windowStartAt:Date.parse(flow.windowStartAt);
  return Number.isFinite(start)&&start>=candidate.eligibleAt;
}
function depthSamplesAllow(rows,side,now){
  const valid=rows.filter(x=>Number.isSafeInteger(x.receivedAt)&&now>=x.receivedAt&&
    now-x.receivedAt<=5000&&Number.isInteger(x.depthLevels)&&x.depthLevels>=5&&
    [x.bidNotional??x.bidQty,x.askNotional??x.askQty].every(v=>finite(v)&&v>=0)&&
    (x.bidNotional??x.bidQty)+(x.askNotional??x.askQty)>0).slice(-3);
  if(valid.length<3)return {ok:false,reason:"WAIT_THREE_BOOK_SAMPLES",samples:valid.length};
  const span=valid.at(-1).receivedAt-valid[0].receivedAt;
  const gaps=valid.slice(1).map((x,i)=>x.receivedAt-valid[i].receivedAt);
  if(span<1000||gaps.some(x=>x<400||x>2500))
    return {ok:false,reason:"WAIT_BOOK_SAMPLE_SPAN",samples:valid.length,spanMs:span};
  const aligned=valid.map(x=>{
    const bid=x.bidNotional??x.bidQty,ask=x.askNotional??x.askQty;
    return side*(bid-ask)/(bid+ask);
  });
  const favourable=aligned.filter(x=>x>=.10).length;
  const mean=aligned.reduce((a,b)=>a+b,0)/aligned.length;
  const ok=favourable>=2&&mean>=.12;
  return {ok,reason:ok?"BOOK_IMBALANCE_CONFIRMED":"BOOK_IMBALANCE_CONFLICT",
    samples:valid.length,spanMs:span,favourableSamples:favourable,meanSideAlignedImbalance:mean};
}
export function evaluateSharedEntryConfirmation(candidate,data,bookSamples,now){
  const price=evaluateOneMinutePriceTrigger(candidate,data?.oneMinuteBars,now);
  const structure=evaluateFiveMinuteStructure(candidate,data?.fiveMinuteBars,now);
  const flowOk=flowAllows(data?.flow,candidate);
  const flow={ok:flowOk,reason:flowOk?"ONE_MINUTE_TAKER_FLOW_CONFIRMED":
    data?.flow?.status==="FLOW_CONFLICT"?"ONE_MINUTE_TAKER_FLOW_CONFLICT":
    "ONE_MINUTE_TAKER_FLOW_NOT_CONFIRMED",status:data?.flow?.status??"NO_FLOW",
    signal:data?.flow?.signal??null,complete:data?.flow?.complete??null,
    tradeCount:data?.flow?.tradeCount??null,notionalUSDT:data?.flow?.notionalUSDT??null,
    deltaPct:data?.flow?.deltaPct??null,priceChangePct:data?.flow?.priceChangePct??null,
    windowStartAt:data?.flow?.windowStartAt??null};
  const book=depthSamplesAllow(bookSamples,candidate.side,now);
  const ok=price.ok&&structure.ok&&flow.ok&&book.ok;
  return {ok,reason:ok?"SHARED_ENTRY_CONFIRMATION_READY":
    [price,structure,flow,book].find(x=>!x.ok)?.reason??"CONFIRMATION_WAITING",
    price,structure,flow,book,
    disclosure:"The shared research gate requires closed 1m price action, 5m EMA structure, post-setup 1m executed taker flow, and three repeated top-of-book/depth samples. It is diagnostic only."};
}
function levelsFor(candidate,quote){
  const side=candidate.side,atr=candidate.atr;
  if(positive(candidate.stop)&&positive(candidate.target)&&positive(candidate.referenceClose)){
    if(!(side*(candidate.referenceClose-candidate.stop)>0&&side*(candidate.target-candidate.referenceClose)>0))return null;
    return {reference:candidate.referenceClose,stop:candidate.stop,target:candidate.target,
      anchored:true,maxChase:positive(candidate.maxChase)?candidate.maxChase:
        (positive(candidate.maxChaseAtr)?candidate.maxChaseAtr*atr:0.15*atr)};
  }
  if(!positive(atr)||!positive(candidate.stopAtr)||!positive(candidate.targetAtr))return null;
  const reference=(quote.bid+quote.ask)/2;
  return {reference,stop:reference-side*candidate.stopAtr*atr,
    target:reference+side*candidate.targetAtr*atr,anchored:false,maxChase:0.15*atr};
}
function entryPreview(candidate,quote,levels){
  const side=candidate.side,spread=quote.spreadBps??(10000*(quote.ask-quote.bid)/((quote.ask+quote.bid)/2));
  let maxSpread=positive(candidate.maxSpreadBps)?candidate.maxSpreadBps:
    candidate.venue==="BITGET"?(candidate.coin==="XAU"?3.5:8):18;
  if(candidate.dynamicSpread){
    const mid=(quote.ask+quote.bid)/2,rule=candidate.dynamicSpread;
    const plannedStop=Number(candidate.stopAtr)*Number(candidate.atr);
    const dynamic=mid>0&&plannedStop>0&&finite(Number(rule.multiplier))?
      plannedStop/mid*Number(rule.multiplier):NaN;
    if(!finite(dynamic))return {ok:false,reason:"SOURCE_SPREAD_BUDGET_UNAVAILABLE"};
    const floor=finite(Number(rule.floorBps))?Number(rule.floorBps):0;
    const cap=positive(Number(rule.capBps))?Number(rule.capBps):maxSpread;
    maxSpread=Math.min(maxSpread,Math.max(floor,Math.min(cap,dynamic)));
  }
  if(!finite(spread)||spread<0||spread>maxSpread)
    return {ok:false,reason:"SPREAD_TOO_WIDE",spreadBps:spread,maxSpreadBps:maxSpread};
  const feeBps=finite(candidate.feeBps)&&candidate.feeBps>=0?candidate.feeBps:FEE_BPS;
  const entrySlipBps=finite(candidate.entrySlippageBps)&&candidate.entrySlippageBps>=0?
    candidate.entrySlippageBps:ENTRY_SLIP_BPS;
  const exitStressBps=finite(candidate.stressExitSlippageBps)&&candidate.stressExitSlippageBps>=0?
    candidate.stressExitSlippageBps:STRESS_EXIT_SLIP_BPS;
  const quoteSide=side===1?quote.ask:quote.bid,entry=quoteSide*(1+side*entrySlipBps/10000);
  if(candidate.plan?.observedAt&&quote.receivedAt<candidate.plan.observedAt)
    return {ok:false,reason:"QUOTE_BEFORE_SETUP_OBSERVED"};
  const executableExit=side===1?quote.bid:quote.ask;
  if(side*(executableExit-levels.stop)<=0)return {ok:false,terminal:true,reason:"STRUCTURE_STOP_INVALIDATED"};
  if(side*(levels.target-entry)<=0)return {ok:false,terminal:true,reason:"TARGET_ALREADY_CROSSED"};
  const chase=Math.max(0,side*(entry-levels.reference));
  if(chase>levels.maxChase)return {ok:false,reason:"MAXIMUM_CHASE_EXCEEDED",chase};
  let qty=NOTIONAL_USDT/entry;
  if(candidate.venue==="BITGET"){
    const lot=candidate.instrument;
    if(!lot||![lot.minQty,lot.step,lot.minNotional,lot.maxQty,lot.precision].every(finite)||
       lot.minQty<=0||lot.step<=0||lot.minNotional<0||lot.maxQty<lot.minQty||
       !Number.isInteger(lot.precision)||lot.precision<0||lot.precision>12)
      return {ok:false,reason:"BITGET_INSTRUMENT_RULES_UNVERIFIED"};
    qty=Number((Math.ceil((Math.max(qty,lot.minQty)-1e-12)/lot.step)*lot.step).toFixed(lot.precision));
    const notional=qty*entry;
    if(!positive(qty)||qty>lot.maxQty+1e-10||notional<lot.minNotional-1e-8)
      return {ok:false,reason:"BITGET_LOT_OR_MIN_NOTIONAL_REJECTED",qty,notional};
  }
  const entryFee=qty*entry*feeBps/10000;
  const entryDepth=side===1?(quote.askDepthQty??quote.askQty):(quote.bidDepthQty??quote.bidQty);
  if(!finite(entryDepth)||entryDepth<qty)return {ok:false,reason:"ENTRY_SIDE_DEPTH_INSUFFICIENT",requiredQty:qty,availableQty:entryDepth};
  const stopQuote=levels.stop,targetQuote=levels.target;
  const stressStop=stopQuote*(1-side*exitStressBps/10000);
  const stressTarget=targetQuote*(1-side*exitStressBps/10000);
  const stopLoss=side*qty*(entry-stressStop)+entryFee+qty*stressStop*feeBps/10000;
  const targetNet=side*qty*(stressTarget-entry)-entryFee-qty*stressTarget*feeBps/10000;
  const netR=stopLoss>0?targetNet/stopLoss:null;
  const minimumNetReferenceR=finite(candidate.minimumNetReferenceR)&&
    candidate.minimumNetReferenceR>=1&&candidate.minimumNetReferenceR<=4?
    candidate.minimumNetReferenceR:1.3;
  if(!(finite(netR)&&netR>=minimumNetReferenceR))
    return {ok:false,reason:"COST_ADJUSTED_R_BELOW_SOURCE_FLOOR",
      netR,minimumNetReferenceR};
  return {ok:true,entry,quoteSide,qty,entryFee,spreadBps:spread,chase,netReferenceR:netR,
    minimumNetReferenceR,
    feeBps,entrySlippageBps:entrySlipBps,stressExitSlippageBps:exitStressBps,
    depthLevels:Number.isInteger(quote.depthLevels)?quote.depthLevels:1,
    depthMode:quote.depthMode??"L1_TOP_OF_BOOK"};
}
function markLegExit(leg,quote,candidate,now){
  if(leg.status!=="OPEN"||!quoteValid(quote,candidate.coin,candidate.venue,now)||
    quote.receivedAt<=leg.entryReceivedAt)return false;
  const side=candidate.side,px=side===1?quote.bid:quote.ask;
  const feeBps=finite(candidate.feeBps)&&candidate.feeBps>=0?candidate.feeBps:FEE_BPS;
  const exitSlipBps=finite(candidate.exitSlippageBps)&&candidate.exitSlippageBps>=0?
    candidate.exitSlippageBps:EXIT_SLIP_BPS;
  const stressExitBps=finite(candidate.stressExitSlippageBps)&&candidate.stressExitSlippageBps>=0?
    candidate.stressExitSlippageBps:STRESS_EXIT_SLIP_BPS;
  const stop=side===1?px<=leg.stop:px>=leg.stop;
  const target=side===1?px>=leg.target:px<=leg.target;
  const timed=now-leg.entryAt>=candidate.horizonMs;
  if(!stop&&!target&&!timed)return false;
  const reason=stop?"STOP":target?"TARGET":"TIME";
  const qty=leg.qty;
  const normalExit=px*(1-side*exitSlipBps/10000);
  const stressExit=px*(1-side*stressExitBps/10000);
  const fee=feeBps/10000;
  const net=side*qty*(normalExit-leg.entryPrice)-leg.entryFee-qty*normalExit*fee;
  const stressNet=side*qty*(stressExit-leg.entryPrice)-leg.entryFee-qty*stressExit*fee;
  leg.status="CLOSED";leg.exitAt=now;leg.exitPrice=normalExit;leg.exitQuotePrice=px;leg.exitReason=reason;
  leg.exitFee=round(qty*normalExit*fee);leg.exitSlippageCostUSDT=round(qty*Math.abs(normalExit-px));
  leg.netUSDT=round(net);leg.stressNetUSDT=round(stressNet);
  leg.holdingMs=now-leg.entryAt;return true;
}
function startLeg(leg,kind,candidate,quote,levels,now){
  const preview=entryPreview(candidate,quote,levels);
  leg.lastReason=preview.reason??(preview.ok?"ENTRY_READY":"WAITING");
  if(!preview.ok){
    if(preview.terminal){leg.status="INVALIDATED";leg.reason=preview.reason;}
    return false;
  }
  leg.status="OPEN";leg.entryAt=now;leg.entryReceivedAt=quote.receivedAt;
  leg.entryPrice=preview.entry;leg.entryQuotePrice=preview.quoteSide;leg.qty=preview.qty;
  leg.entryFee=preview.entryFee;leg.entrySlippageCostUSDT=round(preview.qty*Math.abs(preview.entry-preview.quoteSide));
  leg.notionalUSDT=preview.qty*preview.entry;
  leg.stop=levels.stop;leg.target=levels.target;leg.reference=levels.reference;
  leg.entrySpreadBps=preview.spreadBps;leg.netReferenceR=preview.netReferenceR;
  leg.entryDelayMs=now-candidate.eligibleAt;leg.entryKind=kind;
  leg.depthLevels=preview.depthLevels;leg.depthMode=preview.depthMode;
  return true;
}
const emptyLeg=()=>({status:"WAITING",lastReason:null});
const validCandidate=c=>c&&typeof c.engine==="string"&&c.engine.length>0&&
  typeof c.coin==="string"&&/^[A-Z0-9]{2,16}$/.test(c.coin)&&
  ["BINANCE_SPOT","BITGET"].includes(c.venue)&&
  Object.hasOwn(EXECUTION_STEP_MS,c.timeframe)&&[-1,1].includes(Number(c.side))&&
  Number.isSafeInteger(c.signalAt)&&c.signalAt>0&&
  Number.isSafeInteger(c.eligibleAt)&&c.eligibleAt===c.signalAt+EXECUTION_STEP_MS[c.timeframe]&&
  Number.isSafeInteger(c.expiresAt)&&c.expiresAt>c.eligibleAt&&
  Number.isSafeInteger(c.horizonMs)&&c.horizonMs>=EXECUTION_STEP_MS[c.timeframe]&&
  finite(c.atr)&&c.atr>0&&finite(c.stopAtr)&&c.stopAtr>0&&finite(c.targetAtr)&&c.targetAtr>0;

export class SharedEntryExecutionResearch{
  constructor(dir,{clock=Date.now}={}){
    this.dir=dir;this.file=join(dir,"shared-entry-execution-research-v1.json");
    this.clock=clock;this.state=null;this.busy=false;this.errors={};this.skipped=new Set();
  }
  async init(){
    await mkdir(this.dir,{recursive:true});
    try{this.state=JSON.parse(await readFile(this.file,"utf8"));}
    catch(e){if(e.code!=="ENOENT")throw e;this.state={version:1,mode:"SHARED_ENTRY_EXECUTION_FORWARD_RESEARCH",
      startedAt:this.clock(),updatedAt:this.clock(),cases:{},counters:{registered:0,ignoredBeforeStart:0,invalidCandidates:0}};}
    const d=this.state;
    if(d?.version!==1||d.mode!=="SHARED_ENTRY_EXECUTION_FORWARD_RESEARCH"||
      !Number.isSafeInteger(d.startedAt)||!Number.isSafeInteger(d.updatedAt)||
      !d.cases||typeof d.cases!=="object"||!d.counters||
      Object.values(d.cases).some(x=>!x||typeof x.id!=="string"||
        !["WAITING","OPEN","CLOSED","EXPIRED","INVALIDATED"].includes(x.status)))
      throw Error("SHARED_ENTRY_EXECUTION_STATE_INVALID_NO_RESET");
    return this;
  }
  async save(next){
    const temp=this.file+"."+randomUUID()+".tmp";
    await writeFile(temp,JSON.stringify(next),{mode:0o600});
    await rename(temp,this.file);this.state=next;
  }
  async tick(candidates,marketData,now=this.clock()){
    if(this.busy||!this.state)return {changed:false,reason:"BUSY_OR_NOT_READY"};
    this.busy=true;
    try{
      const next=structuredClone(this.state),before=JSON.stringify(next.counters);
      let changed=false;
      for(const c of candidates??[]){
        const id=c&&typeof c.engine==="string"&&typeof c.coin==="string"&&
          Number.isSafeInteger(c.signalAt)&&[-1,1].includes(Number(c.side))?
          [c.engine,c.venue,c.coin,c.timeframe,c.signalAt,c.side,c.policy??""].join("|"):null;
        if(c?.sourceCapacityBlocked===true||c?.sourceAdmissionBlocked===true){
          const existing=id?next.cases[id]:null;
          if(existing&&!["CLOSED","EXPIRED","INVALIDATED"].includes(existing.status)){
            // Never score a counterfactual fill when the source engine could not
            // legally admit that setup under its actual position/policy rules.
            const capacityBlocked=c.sourceCapacityBlocked===true;
            const admissionReason=c.sourceAdmissionReason??c.capacityReason??
              "SOURCE_ENGINE_ADMISSION_BLOCKED";
            const censorReason=capacityBlocked?
              "SOURCE_ENGINE_CAPACITY_BLOCKED":"SOURCE_ENGINE_ADMISSION_BLOCKED";
            for(const leg of Object.values(existing.legs??{})){
              leg.status="INVALIDATED";
              leg.reason=censorReason;
              leg.admissionReason=admissionReason;
            }
            existing.status="INVALIDATED";
            existing.invalidReason=censorReason;
            existing.censorReason=censorReason;
            existing.sourceAdmissionReason=admissionReason;
            existing.sourceAdmission=c.sourceAdmission??c.sourceCapacity??null;
            existing.sourceCapacity=c.sourceCapacity??null;
            existing.lastUpdatedAt=now;
            changed=true;
          }
          continue;
        }
        if(!validCandidate(c)){next.counters.invalidCandidates++;continue;}
        if(next.cases[id])continue;
        if(c.eligibleAt<next.startedAt){
          if(!this.skipped.has(id)){this.skipped.add(id);next.counters.ignoredBeforeStart++;}
          continue;
        }
        if(now>=c.expiresAt)continue;
        const row={id,engine:c.engine,coin:c.coin,venue:c.venue,timeframe:c.timeframe,
          side:c.side,policy:c.policy??null,signalAt:c.signalAt,eligibleAt:c.eligibleAt,
          registeredAt:now,registrationLagMs:Math.max(0,now-c.eligibleAt),
          expiresAt:c.expiresAt,confirmationRevision:confirmationRevisionForNewCase(c),
          horizonMs:c.horizonMs,atr:c.atr,stopAtr:c.stopAtr,
          targetAtr:c.targetAtr,maxSpreadBps:c.maxSpreadBps??null,
          feeBps:c.feeBps??null,entrySlippageBps:c.entrySlippageBps??null,
          exitSlippageBps:c.exitSlippageBps??null,stressExitSlippageBps:c.stressExitSlippageBps??null,
          entryEnabled:c.entryEnabled===true,instrument:c.instrument??null,
          sourceAdmission:c.sourceAdmission??null,
          minimumNetReferenceR:c.minimumNetReferenceR??1.3,
          dynamicSpread:c.dynamicSpread??null,
          plan:c.plan??null,levels:null,
          status:"WAITING",bookSamples:[],gateCountVersion:2,gateCounts:{},legs:{market:emptyLeg(),confirmed:emptyLeg()},
          lastUpdatedAt:now,realOrders:false};
        next.cases[id]=row;next.counters.registered++;
      }
      changed=changed||JSON.stringify(next.counters)!==before;
      for(const row of Object.values(next.cases)){
        // Preserve pre-fix observations separately: their entry-window timing
        // cannot be reconstructed reliably. Do not modify either trade leg.
        if(row.gateCountVersion!==2){
          row.legacyGateCounts={...(row.gateCounts??{})};
          row.gateCounts={};row.gateCountVersion=2;
          row.legacyLastConfirmation=row.lastConfirmation??null;
          row.lastConfirmation=null;changed=true;
        }
        if(["CLOSED","EXPIRED","INVALIDATED"].includes(row.status))continue;
        const data=marketData?.[row.coin]?.[row.venue]??marketData?.[row.coin]??null;
        const q=data?.quote??null;
        if(now>=row.expiresAt){
          let expired=false;
          for(const leg of Object.values(row.legs))if(leg.status==="WAITING"){
            leg.status="EXPIRED";leg.reason="ENTRY_WINDOW_EXPIRED";expired=true;
          }
          if(expired){row.status=Object.values(row.legs).some(x=>x.status==="OPEN")?"OPEN":"EXPIRED";
            row.lastUpdatedAt=now;changed=true;}
          if(row.status==="EXPIRED")continue;
        }
        const confirmedWaiting=row.legs.confirmed.status==="WAITING"&&now<row.expiresAt;
        const entryWaiting=now<row.expiresAt&&Object.values(row.legs).some(x=>x.status==="WAITING");
        // Never let an eligible setup fill before its signal candle has closed.
        if(now<row.eligibleAt||!Number.isSafeInteger(q?.receivedAt)||q.receivedAt<row.eligibleAt)
          continue;
        if(!quoteValid(q,row.coin,row.venue,now)){
          if(q&&entryWaiting){row.gateCounts.STALE_OR_INVALID_QUOTE=(row.gateCounts.STALE_OR_INVALID_QUOTE??0)+1;changed=true;}
          continue;
        }
        if(!row.levels){
          row.levels=levelsFor({side:row.side,atr:row.atr,stopAtr:row.stopAtr,
            targetAtr:row.targetAtr,stop:row.plan?.stop,target:row.plan?.target,
            referenceClose:row.plan?.referenceClose,maxChase:row.plan?.maxChase,
            maxChaseAtr:row.plan?.maxChaseAtr},q);
          if(!row.levels){row.status="INVALIDATED";row.invalidReason="INVALID_OR_MISSING_LEVELS";row.lastUpdatedAt=now;changed=true;continue;}
          row.stop=row.levels.stop;row.target=row.levels.target;row.referencePrice=row.levels.reference;
        }
        const book=data?.book??null;
        const sample={receivedAt:book?.receivedAt,bidQty:book?.bidDepthQty??book?.bidQty,
          askQty:book?.askDepthQty??book?.askQty,bidNotional:book?.bidNotional??null,
          askNotional:book?.askNotional??null,depthLevels:book?.depthLevels??0};
        let confirmation=null;
        if(confirmedWaiting){
          if(Number.isSafeInteger(sample.receivedAt)&&sample.receivedAt>=row.eligibleAt&&
            sample.depthLevels>=5&&!row.bookSamples.some(x=>x.receivedAt===sample.receivedAt)&&
            (!row.bookSamples.length||sample.receivedAt-row.bookSamples.at(-1).receivedAt>=400)){
            row.bookSamples.push(sample);row.bookSamples=row.bookSamples.filter(x=>now-x.receivedAt<=7000).slice(-5);
            changed=true;
          }
          const flow=data?.flowBySide?.[sideName(row.side)]??data?.flow??null;
          confirmation=evaluateSharedEntryConfirmation(row,
            {oneMinuteBars:data?.oneMinuteBars,fiveMinuteBars:data?.fiveMinuteBars,flow},
            row.bookSamples,now);
          const oneLast=Array.isArray(data?.oneMinuteBars)?data.oneMinuteBars.at(-1):null;
          const fiveLast=Array.isArray(data?.fiveMinuteBars)?data.fiveMinuteBars.at(-1):null;
          row.lastDataStatus={
            oneMinuteBars:Array.isArray(data?.oneMinuteBars)?data.oneMinuteBars.length:0,
            oneMinuteLastAt:Number.isSafeInteger(oneLast?.time)?oneLast.time:null,
            oneMinuteLagBars:oneLast?closedBarLagCount(data.oneMinuteBars,ONE_MINUTE,now):null,
            fiveMinuteBars:Array.isArray(data?.fiveMinuteBars)?data.fiveMinuteBars.length:0,
            fiveMinuteLastAt:Number.isSafeInteger(fiveLast?.time)?fiveLast.time:null,
            fiveMinuteLagBars:fiveLast?closedBarLagCount(data.fiveMinuteBars,FIVE_MINUTES,now):null,
            oneMinuteError:data?.oneMinuteError??null,fiveMinuteError:data?.fiveMinuteError??null,
            contextError:data?.contextError??null
          };
          row.lastConfirmation={ok:confirmation.ok,reason:confirmation.reason,
            price:confirmation.price,structure:confirmation.structure,
            flow:confirmation.flow,book:confirmation.book};
          row.gateCounts[confirmation.reason]=(row.gateCounts[confirmation.reason]??0)+1;changed=true;
        }
        const executionQuote={...q,depthLevels:sample.depthLevels,
          depthMode:book?.depthMode??book?.source??"UNKNOWN_DEPTH"};
        for(const [name,leg] of Object.entries(row.legs)){
          if(leg.status==="OPEN"){if(markLegExit(leg,executionQuote,row,now))changed=true;continue;}
          if(leg.status!=="WAITING")continue;
          if(name==="confirmed"&&!confirmation?.ok)continue;
          if(startLeg(leg,name,row,executionQuote,row.levels,now))changed=true;
          else if(leg.status==="INVALIDATED")changed=true;
          else if(leg.lastReason&&entryWaiting){row.gateCounts[leg.lastReason]=(row.gateCounts[leg.lastReason]??0)+1;changed=true;}
        }
        const legStates=Object.values(row.legs).map(x=>x.status);
        row.status=legStates.includes("OPEN")?"OPEN":
          legStates.includes("WAITING")?"WAITING":
          legStates.every(x=>x==="CLOSED")?"CLOSED":
          legStates.includes("INVALIDATED")?"INVALIDATED":"EXPIRED";
        row.lastUpdatedAt=now;
      }
      const entries=Object.entries(next.cases);
      if(entries.length>MAX_CASES){
        const removable=entries.filter(([,x])=>["CLOSED","EXPIRED","INVALIDATED"].includes(x.status))
          .sort((a,b)=>a[1].lastUpdatedAt-b[1].lastUpdatedAt);
        for(const [id] of removable.slice(0,Math.max(0,entries.length-MAX_CASES)))delete next.cases[id];
      }
      if(changed){next.updatedAt=now;await this.save(next);}
      return {changed,cases:Object.keys(next.cases).length};
    }finally{this.busy=false;}
  }
  report(now=this.clock()){
    const rows=Object.values(this.state?.cases??{}),metric=legs=>{
      const closed=legs.filter(x=>x.status==="CLOSED"),wins=closed.filter(x=>x.netUSDT>0),
        losses=closed.filter(x=>x.netUSDT<0),gain=wins.reduce((a,x)=>a+x.netUSDT,0),
        loss=losses.reduce((a,x)=>a+Math.abs(x.netUSDT),0),net=closed.reduce((a,x)=>a+x.netUSDT,0);
      const chronological=[...closed].sort((a,b)=>(a.exitAt??0)-(b.exitAt??0));
      let equity=0,peak=0,maxDrawdown=0;
      for(const trade of chronological){equity+=trade.netUSDT??0;peak=Math.max(peak,equity);maxDrawdown=Math.max(maxDrawdown,peak-equity);}
      const stressNet=closed.reduce((a,x)=>a+Number(x.stressNetUSDT??0),0),
        stressGain=closed.filter(x=>x.stressNetUSDT>0).reduce((a,x)=>a+x.stressNetUSDT,0),
        stressLoss=closed.filter(x=>x.stressNetUSDT<0).reduce((a,x)=>a+Math.abs(x.stressNetUSDT),0),
        fees=closed.reduce((a,x)=>a+Number(x.entryFee??0)+Number(x.exitFee??0),0),
        slippage=closed.reduce((a,x)=>a+Number(x.entrySlippageCostUSDT??0)+Number(x.exitSlippageCostUSDT??0),0);
      return {closed:closed.length,open:legs.filter(x=>x.status==="OPEN").length,
        expired:legs.filter(x=>x.status==="EXPIRED").length,invalidated:legs.filter(x=>x.status==="INVALIDATED").length,
        wins:wins.length,losses:losses.length,winRatePct:closed.length?round(wins.length/closed.length*100,2):null,
        netUSDT:round(net),expectancyUSDT:closed.length?round(net/closed.length):null,
        profitFactor:loss>0?round(gain/loss,4):null,maxDrawdownUSDT:round(maxDrawdown),
        feesUSDT:round(fees),slippageCostUSDT:round(slippage),
        averageEntrySpreadBps:closed.length?round(closed.reduce((a,x)=>a+(x.entrySpreadBps??0),0)/closed.length,2):null,
        stressNetUSDT:round(stressNet),
        stressExpectancyUSDT:closed.length?round(stressNet/closed.length):null,
        stressProfitFactor:stressLoss>0?round(stressGain/stressLoss,4):null,
        averageEntryDelayMs:closed.length?round(closed.reduce((a,x)=>a+(x.entryDelayMs??0),0)/closed.length,1):null};
    };
    const grouped={},groupedByMarket={},goldByConfirmationRevision={};
    for(const row of rows){
      const add=(bucket,key,attrs)=>{
        const g=bucket[key]??={...attrs,opportunities:0,market:[],confirmed:[],
          paired:0,pairedDeltaUSDT:0,missedWinners:0,avoidedLosers:0};
        g.opportunities++;g.market.push(row.legs.market);g.confirmed.push(row.legs.confirmed);
        const a=row.legs.market,b=row.legs.confirmed;
        if(a.status==="CLOSED"&&b.status==="CLOSED"){
          g.paired++;g.pairedDeltaUSDT+=Number(b.netUSDT??0)-Number(a.netUSDT??0);
        }else if(a.status==="CLOSED"&&b.status==="EXPIRED"){
          if(a.netUSDT>0)g.missedWinners++;else if(a.netUSDT<0)g.avoidedLosers++;
        }
        bucket[key]=g;
      };
      add(grouped,row.engine,{engine:row.engine});
      add(groupedByMarket,row.engine+"|"+row.venue+"|"+row.coin,
        {engine:row.engine,venue:row.venue,coin:row.coin});
      if(goldWindow(row))add(goldByConfirmationRevision,
        row.confirmationRevision??LEGACY_CONFIRMATION_REVISION,{engine:row.engine});
    }
    const shape=g=>({opportunities:g.opportunities,market:metric(g.market),
      confirmed:metric(g.confirmed),pairedClosed:g.paired,
      pairedNetDeltaUSDT:round(g.pairedDeltaUSDT),
      missedWinners:g.missedWinners,avoidedLosers:g.avoidedLosers});
    const byEngine=Object.fromEntries(Object.entries(grouped).map(([k,g])=>[k,shape(g)]));
    const byEngineAndMarket=Object.fromEntries(Object.entries(groupedByMarket)
      .map(([k,g])=>[k,{engine:g.engine,venue:g.venue,coin:g.coin,...shape(g)}]));
    const goldConfirmationCohorts=Object.fromEntries(Object.entries(goldByConfirmationRevision)
      .map(([revision,g])=>[revision,{...shape(g),confirmationRevision:revision,
        fiveMinuteContextFeasible:revision===GOLD_CONTEXT_CONFIRMATION_REVISION}]));
    const goldLegacyInfeasibleWindows=rows.filter(goldLegacyWindowImpossible).length;
    const gateReasonCounts={},legacyGateReasonCounts={};
    for(const row of rows){
      const current=row.gateCountVersion===2?row.gateCounts:{};
      const legacy=row.gateCountVersion===2?row.legacyGateCounts:row.gateCounts;
      for(const [reason,count] of Object.entries(current??{}))
        gateReasonCounts[reason]=(gateReasonCounts[reason]??0)+count;
      for(const [reason,count] of Object.entries(legacy??{}))
        legacyGateReasonCounts[reason]=(legacyGateReasonCounts[reason]??0)+count;
    }
    const recentCases=[...rows].sort((a,b)=>(b.lastUpdatedAt??b.registeredAt??0)-
      (a.lastUpdatedAt??a.registeredAt??0)).slice(0,30).map(row=>({
        id:row.id,engine:row.engine,coin:row.coin,venue:row.venue,timeframe:row.timeframe,
        side:sideName(row.side),policy:row.policy,signalAt:row.signalAt,eligibleAt:row.eligibleAt,
        expiresAt:row.expiresAt,registeredAt:row.registeredAt,
        confirmationRevision:row.confirmationRevision??LEGACY_CONFIRMATION_REVISION,
        fiveMinuteWindowFeasible:!goldLegacyWindowImpossible(row),
        registrationLagMs:row.registrationLagMs,status:row.status,
        lastUpdatedAt:row.lastUpdatedAt,
        lastConfirmation:row.gateCountVersion===2?row.lastConfirmation??null:null,
        legacyLastConfirmation:row.gateCountVersion===2?row.legacyLastConfirmation??null:row.lastConfirmation??null,
        lastDataStatus:row.lastDataStatus??null,
        censorReason:row.censorReason??null,
        sourceAdmissionReason:row.sourceAdmissionReason??null,
        sourceAdmission:row.sourceAdmission??null,
        registeredAdmission:row.sourceAdmission??null,
        minimumNetReferenceR:row.minimumNetReferenceR??1.3,
        sourceCapacity:row.sourceCapacity??null,
        gateCountVersion:row.gateCountVersion??1,
        gateCounts:row.gateCountVersion===2?row.gateCounts??{}:{},
        legacyGateCounts:row.gateCountVersion===2?row.legacyGateCounts??{}:row.gateCounts??{},
        bookSamples:row.bookSamples?.length??0,
        lastBookSample:row.bookSamples?.length?{
          receivedAt:row.bookSamples.at(-1).receivedAt,
          ageMs:now-row.bookSamples.at(-1).receivedAt,
          depthLevels:row.bookSamples.at(-1).depthLevels,
          bidNotional:row.bookSamples.at(-1).bidNotional??null,
          askNotional:row.bookSamples.at(-1).askNotional??null}:null,
        legs:Object.fromEntries(Object.entries(row.legs).map(([name,leg])=>[name,{
          status:leg.status,lastReason:leg.lastReason??null,reason:leg.reason??null,
          entryAt:leg.entryAt??null,entryDelayMs:leg.entryDelayMs??null,
          entrySpreadBps:leg.entrySpreadBps??null,entryDepthLevels:leg.depthLevels??null,
          depthMode:leg.depthMode??null,entryPrice:leg.entryPrice??null,
          exitReason:leg.exitReason??null,netUSDT:leg.netUSDT??null
        }]))
      }));
    return {mode:"SHARED_ENTRY_EXECUTION_FORWARD_RESEARCH",asOf:new Date(now).toISOString(),
      startedAt:this.state?new Date(this.state.startedAt).toISOString():null,
      opportunities:rows.length,waiting:rows.filter(x=>x.status==="WAITING").length,
      open:rows.filter(x=>x.status==="OPEN").length,
      completed:rows.filter(x=>["CLOSED","EXPIRED","INVALIDATED"].includes(x.status)).length,
      sourceCapacityInvalidated:rows.filter(x=>x.censorReason==="SOURCE_ENGINE_CAPACITY_BLOCKED").length,
      sourceAdmissionInvalidated:rows.filter(x=>x.censorReason==="SOURCE_ENGINE_ADMISSION_BLOCKED").length,
      counters:this.state?.counters??null,byEngine,byEngineAndMarket,goldConfirmationCohorts,goldLegacyInfeasibleWindows,
      goldConfirmationDisclosure:"Legacy gold confirmed windows were structurally infeasible (first post-setup five-minute candle closes at expiry). Future Gold V2 uses the completed setup-close five-minute context; 1m trigger, flow, depth, costs and expiry remain post-setup/unchanged. Do not pool these cohorts for performance claims.",
      gateReasonCounts,legacyGateReasonCounts,gateCountVersion:2,
      gateCountDisclosure:"Entry-window polling observations only; legacy totals may include post-expiry observations. Neither is a unique opportunity count.",recentCases,
      realOrders:false,paperEntriesCreated:false,
      activeEntryRulesChanged:false,existingLedgersTouched:false,historyImported:false,
      depthDisclosure:"Confirmed entries require three fresh Binance Spot depth5 partial-book snapshots or three Bitget UTA books5 snapshots. Binance L1 bookTicker is retained only as the executable quote; it is not accepted as depth confirmation.",
      costModel:{referenceNotionalUSDT:NOTIONAL_USDT,feeBpsPerSide:FEE_BPS,
        entrySlippageBpsPerSide:ENTRY_SLIP_BPS,exitSlippageBpsPerSide:EXIT_SLIP_BPS,
        stressExitSlippageBpsPerSide:STRESS_EXIT_SLIP_BPS},
      warning:"Forward-only counterfactual comparison, not exchange fills and not a strategy backtest. The confirmed leg requires post-setup closed 1m price direction, 5m EMA structure, 1m executed taker-flow confirmation and three repeated depth/quote samples. It does not alter any active entry, exit, position, risk setting or saved trading ledger."};
  }
}
