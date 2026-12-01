// Forward-only comparison of observed marketable quotes, no passive-fill claim.
// Separate persistent research records, never edits trading ledgers.
import {mkdir,readFile,writeFile,rename} from "node:fs/promises";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {quoteIsFresh} from "./spot-quotes.js";
const finite=Number.isFinite;
export const STUDY_MODE="OBSERVED_STRUCTURAL_EXECUTION_RESEARCH";
const waiting=()=>({state:"WAITING"});
export function buildExecutionCase(p,s,startedAt,now){
 if(!s||![-1,1].includes(s.side)||![s.signalAt,s.observedAt,p.step,p.horizon,s.atr,s.referenceClose,s.structuralStop,s.structuralTarget].every(finite))return null;
 const closedAt=s.signalAt+p.step,side=s.side;
 if(s.observedAt<Math.max(startedAt,closedAt)||s.observedAt>now||now>=closedAt+p.step||
    s.atr<=0||s.referenceClose<=0||s.structuralStop<=0||s.structuralTarget<=0||
    side*(s.referenceClose-s.structuralStop)<=0||side*(s.structuralTarget-s.referenceClose)<=0)return null;
 return {id:p.id+"|"+s.signalAt,coin:p.coin,venue:p.venue,timeframe:p.tf,side,signalAt:s.signalAt,
   observedAt:s.observedAt,registeredAt:now,expiresAt:closedAt+p.step,horizonAt:closedAt+p.horizon*p.step,
   stop:s.structuralStop,target:s.structuralTarget,referenceClose:s.referenceClose,
   limit:s.referenceClose-side*.2*s.atr,quantity:20/s.referenceClose,
   flow:s.flow??null,market:waiting(),priceSpecific:waiting()};
}
function validQuote(c,q,now){
 if(!quoteIsFresh(q,now,1500)||q.symbol!==c.coin+"USDT"||q.receivedAt<c.registeredAt||
    ![q.bidQty,q.askQty,q.spreadBps].every(finite)||q.bidQty<0||q.askQty<0||q.spreadBps<0)return false;
 if(c.venue==="BITGET"){const at=Date.parse(q.quoteAt);if(q.venue!=="BITGET"||!finite(at)||at<c.registeredAt||at>now||now-at>3000)return false;}
 else if(c.venue!=="BINANCE_SPOT"||q.venue==="BITGET")return false;
 return true;
}
const net=(side,qty,entry,exit,feeBps)=>side*qty*(exit-entry)-qty*(entry+exit)*feeBps/10000;
function legAdvance(c,l,q,now,priceSpecific){
 if(!["WAITING","OPEN"].includes(l.state))return l;
 if(l.state==="WAITING"&&now>=c.expiresAt)return {...l,state:"MISSED",reason:"ENTRY_WINDOW_EXPIRED"};
 if(!validQuote(c,q,now))return l;
 const side=c.side,qty=c.quantity,entryQuote=side===1?q.ask:q.bid,exitQuote=side===1?q.bid:q.ask,
  entryDepth=side===1?q.askQty:q.bidQty,exitDepth=side===1?q.bidQty:q.askQty,
  slip=.0005,entry=entryQuote*(1+side*slip);
 if(l.state==="WAITING"){
  if(side*(exitQuote-c.stop)<=0||side*(exitQuote-c.target)>=0)return {...l,state:"MISSED",reason:"STRUCTURE_INVALIDATED_BEFORE_ENTRY"};
  if(priceSpecific&&side*(entry-c.limit)>0)return l;
  if(entryDepth<qty||q.spreadBps>18)return priceSpecific?l:{...l,state:"REJECTED",reason:"FIRST_QUOTE_DEPTH_OR_SPREAD"};
  if(side*(entry-c.stop)<=0||side*(c.target-entry)<=0)return {...l,state:"REJECTED",reason:"ENTRY_OUTSIDE_STRUCTURE"};
  // Same reference quantity and unchanged structural levels. Both modes
  // must meet 1.3 R at conservative 10bps fees and 16bps exit slippage.
  const stopNet=net(side,qty,entry,c.stop*(1-side*.0016),10);
  const reward=net(side,qty,entry,c.target*(1-side*.0016),10);
  if(!(stopNet<0&&reward/(-stopNet)>=1.3&&-stopNet<=.5))return priceSpecific?l:{...l,state:"REJECTED",reason:"COST_OR_RISK"};
  return {state:"OPEN",entry,entryAt:q.receivedAt,entrySpreadBps:q.spreadBps,entryDelayMs:q.receivedAt-c.observedAt,
   entryQuoteSource:c.venue==="BITGET"?"BITGET_PUBLIC_WEBSOCKET":"BINANCE_SPOT_BOOK_TICKER",
   bookImbalance:q.bidQty+q.askQty>0?(q.bidQty-q.askQty)/(q.bidQty+q.askQty):null,
   entryDepth,plannedStressLoss:-stopNet,stressR:reward/(-stopNet)};
 }
 if(q.receivedAt<=l.entryAt)return l;
 const stopHit=side*(exitQuote-c.stop)<=0,targetHit=side*(exitQuote-c.target)>=0;
 if(!stopHit&&!targetHit&&now<c.horizonAt)return l;
 if(exitDepth<qty)return l;
 const exit=exitQuote*(1-side*slip),stressExit=exitQuote*(1-side*.0016);
 return {...l,state:"CLOSED",exit,exitAt:q.receivedAt,exitSpreadBps:q.spreadBps,exitDepth,
  reason:stopHit?"STOP":targetHit?"TARGET":"TIME",lateTimeExitMs:Math.max(0,q.receivedAt-c.horizonAt),
  normalNet:net(side,qty,l.entry,exit,10),stressNet:net(side,qty,l.entry,stressExit,10),
  venueFeeNet:net(side,qty,l.entry,exit,c.venue==="BITGET"?6:10)};
}
export function advanceExecutionCase(c,q,now){
 const market=legAdvance(c,c.market,q,now,false),priceSpecific=legAdvance(c,c.priceSpecific,q,now,true);
 return market===c.market&&priceSpecific===c.priceSpecific?c:{...c,market,priceSpecific};
}
export function executionSummary(rows){
 const legs=["market","priceSpecific"],summary={};
 for(const k of legs){const a=rows.map(c=>c[k]),closed=a.filter(l=>l.state==="CLOSED"),sum=f=>closed.reduce((s,l)=>s+l[f],0);
  summary[k]={opportunities:a.length,waiting:a.filter(l=>l.state==="WAITING").length,open:a.filter(l=>l.state==="OPEN").length,
   missed:a.filter(l=>l.state==="MISSED").length,rejected:a.filter(l=>l.state==="REJECTED").length,closed:closed.length,
   wins:closed.filter(l=>l.normalNet>0).length,normalNet:sum("normalNet"),stressNet:sum("stressNet"),venueFeeNet:sum("venueFeeNet"),
   meanEntryDelayMs:closed.length?closed.reduce((s,l)=>s+l.entryDelayMs,0)/closed.length:null};}
 const paired=rows.filter(c=>c.market.state==="CLOSED"&&c.priceSpecific.state==="CLOSED");
 return {opportunities:rows.length,legs:summary,pairedClosed:paired.length,pairedDifference:paired.reduce((s,c)=>s+c.priceSpecific.normalNet-c.market.normalNet,0)};
}
export class ObservedStructuralExecution{
 constructor(dir,{clock=Date.now}={}){this.dir=dir;this.clock=clock;this.file=join(dir,"observed-structural-execution.json");this.state=null;this.busy=false;}
 async init(){await mkdir(this.dir,{recursive:true});try{this.state=JSON.parse(await readFile(this.file,"utf8"));}catch(e){if(e.code!=="ENOENT")throw e;this.state={version:1,mode:STUDY_MODE,startedAt:this.clock(),cases:[]};const tmp=this.file+"."+randomUUID()+".tmp";await writeFile(tmp,JSON.stringify(this.state),{mode:0o600});await rename(tmp,this.file);}
 if(this.state.version!==1||this.state.mode!==STUDY_MODE||!Number.isSafeInteger(this.state.startedAt)||!Array.isArray(this.state.cases)||this.state.cases.some(c=>!c.id||!c.market||!c.priceSpecific)||new Set(this.state.cases.map(c=>c.id)).size!==this.state.cases.length)throw Error("INVALID_EXECUTION_STUDY_STATE");
 return this;}
 async tick(profiles,source,quotes,now=this.clock()){
 if(this.busy||!this.state)return;this.busy=true;
 try{let rows=this.state.cases,changed=false;const ids=new Set(rows.map(c=>c.id));
 for(const p of profiles){const s=source?.rows?.[p.id]?.cohorts?.MOMENTUM?.pending,c=buildExecutionCase(p,s,this.state.startedAt,now);if(c&&!ids.has(c.id)&&rows.length<2000){rows=[...rows,c];ids.add(c.id);changed=true;}}
 const next=rows.map(c=>{const x=advanceExecutionCase(c,quotes(c),now);if(x!==c)changed=true;return x;});
 if(changed){const d={...this.state,cases:next},tmp=this.file+"."+randomUUID()+".tmp";await writeFile(tmp,JSON.stringify(d),{mode:0o600});await rename(tmp,this.file);this.state=d;}
 }finally{this.busy=false;}}
 report(now=this.clock()){const rows=this.state?.cases??[];return {mode:STUDY_MODE,asOf:new Date(now).toISOString(),startedAt:new Date(this.state.startedAt).toISOString(),
  ...executionSummary(rows),byVenue:Object.fromEntries(["BINANCE_SPOT","BITGET"].map(v=>[v,executionSummary(rows.filter(c=>c.venue===v))])),
  capacityReached:rows.length>=2000,rows:rows.slice(-30),realOrders:false,automaticPromotion:false,
  warning:"Observed post-registration quote estimates only; no candle-touch fills, no passive order queue simulation. Same fixed quantity and structural levels, 10bps fee/5bps slippage per side, stress exit 16bps; Bitget 6bps taker fee sensitivity only. No funding, borrow, contract multiplier or real fills. Entry and exit require visible top-book quantity. Unfilled and unresolved opportunities remain visible."};}
}
