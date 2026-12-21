// Counterfactual research of ACTUALLY saved policy blocks. No ledger writes,
// no orders, no candidate promotion, and no historical fills in paper accounts.
import {atr} from "./indicators.js";
import {validateCandles} from "./market.js";
import {sizeObservedPaperPosition} from "./forward-risk.js";
import {delayedV4ShortStudy} from "./v4-delayed-reentry-shadow.js";
const STEP=1800000, HORIZON=6, LOOKBACK=7*86400000;
const KNOWN=new Set(["V4_TREND_RECLAIM_LONG","V4_SWEEP_RECLAIM_LONG"]);
const round=x=>Math.round(x*1e6)/1e6;
export const BLOCKED_AUDIT_SPEC=Object.freeze({horizonBars:HORIZON,timeframe:"30m",
 stopAtr:1.7,targetAtr:3.1,initialVirtualCapitalUSDT:1000,riskPct:.15,
 maxExposurePct:5,baseFeeBps:10,baseSlippageBps:5,baseHalfSpreadBps:3,
 stressFeeBps:10,stressSlippageBps:10,stressHalfSpreadBps:9,
 lookbackDays:7,syntheticNextOpen:true,stopFirst:true,portfolioSimulation:false,
 automaticPromotion:false});
export function savedBlockedLongEvents(book,now){
 const seen=new Set();
 return (book?.events??[]).filter(e=>{
  const t=Date.parse(e?.time),key=t+"|"+e?.signalPolicy;
  if(e?.type!=="V4_POLICY_SIGNAL_BLOCKED"||e.side!=="LONG"||
     !KNOWN.has(e.signalPolicy)||!Number.isSafeInteger(t)||t%STEP!==0||
     t<now-LOOKBACK||t>now||seen.has(key))return false;
  seen.add(key);return true;
 });
}
export function scenario(bars,entryIdx,signalAtr,side,stress){
 const p=BLOCKED_AUDIT_SPEC,fee=p.baseFeeBps/10000,
 slip=(stress?p.stressSlippageBps+p.stressHalfSpreadBps:p.baseSlippageBps+p.baseHalfSpreadBps)/10000;
 const open=bars[entryIdx].open,entry=open*(1+side*slip),distance=p.stopAtr*signalAtr;
 const size=sizeObservedPaperPosition({side,entry,stopDistance:distance,equity:1000,
  riskPct:p.riskPct,maxExposurePct:p.maxExposurePct,feeBps:p.baseFeeBps,slippageBps:slip*10000});
 if(!size)return null;
 const stop=entry-side*distance,target=entry+side*p.targetAtr*signalAtr;
 if(!(target>0&&stop>0))return null;
 let exitRef=bars[entryIdx+HORIZON-1].close,reason="TIME_6_BARS";
 for(let i=entryIdx;i<entryIdx+HORIZON;i++){
  const b=bars[i],stopHit=side===1?b.low<=stop:b.high>=stop,
   targetHit=side===1?b.high>=target:b.low<=target;
  if(stopHit){exitRef=side===1?Math.min(stop,b.open):Math.max(stop,b.open);reason="STOP";break;}
  if(targetHit){exitRef=target;reason="TARGET";break;}
 }
 const exit=exitRef*(1-side*slip),pnl=side*(exit-entry)*size.qty-fee*(entry+exit)*size.qty;
 if(!Number.isFinite(pnl))return null;
 return {pnlUSDT:round(pnl),reason,netR:round(pnl/size.plannedStopLossAtEntryUSDT)};
}
export function auditBlockedCoin(coin,book,bars,now){
 validateCandles(bars,"30m");
 const expected=Math.floor(now/STEP)*STEP-STEP;
 if(bars.at(-1)?.time!==expected)throw Error("BLOCKED_AUDIT_STALE_CANDLES");
 const vol=atr(bars,14),index=new Map(bars.map((b,i)=>[b.time,i]));
 const events=savedBlockedLongEvents(book,now);
 const rows=events.map(e=>{
  const at=Date.parse(e.time),i=index.get(at-STEP),base={at:e.time,policy:e.signalPolicy};
  if(i==null||i<160||!Number.isFinite(vol[i])||vol[i]<=0)
   return {...base,state:"MISSING_CANDLE_OR_WARMUP"};
  if(at+HORIZON*STEP>now)return {...base,state:"AWAITING_6_COMPLETE_BARS"};
  if(bars.length<i+1+HORIZON||bars[i+1]?.time!==at||
   bars[i+HORIZON]?.time+STEP!==at+HORIZON*STEP)
   return {...base,state:"MISSING_CANDLE_OR_WARMUP"};
  const follow=scenario(bars,i+1,vol[i],1,false),
   reverse=scenario(bars,i+1,vol[i],-1,false),
   followStress=scenario(bars,i+1,vol[i],1,true),
   reverseStress=scenario(bars,i+1,vol[i],-1,true);
  if(!follow||!reverse||!followStress||!reverseStress)return {...base,state:"INVALID_SCENARIO_RISK"};
  return {...base,state:"COMPARED",follow,reverse,followStress,reverseStress};
 });
 return {coin,recorded:rows.length,rows};
}
export function summarizeBlockedAudit(results,asOf){
 const metrics=rows=>{
  const compared=rows.filter(x=>x.state==="COMPARED");
  const sum=key=>round(compared.reduce((n,x)=>n+x[key].pnlUSDT,0));
  return {recorded:rows.length,compared:compared.length,
   pending:rows.filter(x=>x.state==="AWAITING_6_COMPLETE_BARS").length,
   unavailable:rows.filter(x=>!["COMPARED","AWAITING_6_COMPLETE_BARS"].includes(x.state)).length,
   followNetUSDT:compared.length?sum("follow"):null,reverseNetUSDT:compared.length?sum("reverse"):null,
   followStressNetUSDT:compared.length?sum("followStress"):null,
   reverseStressNetUSDT:compared.length?sum("reverseStress"):null,
   followWins:compared.filter(x=>x.follow.pnlUSDT>0).length,
   reverseWins:compared.filter(x=>x.reverse.pnlUSDT>0).length};
 };
 const all=results.flatMap(x=>x.rows);
 return {mode:"V4_BLOCKED_LONG_COUNTERFACTUAL",asOf:new Date(asOf).toISOString(),
  ...BLOCKED_AUDIT_SPEC,paperOnly:true,realOrders:false,tradeLedgerModified:false,
  profitabilityProven:false,counts:metrics(all),coins:results.map(x=>({
   coin:x.coin,...metrics(x.rows),error:x.error??null})),
  note:"Independent hypothetical six-bar comparisons on saved blocked LONG events. Equal sample, next-open OHLC model, stop-first, estimated round-trip costs, no observed bid/ask or depth, overlapping setups, not portfolio PnL. Not equivalent to V4's full holding period."};
}

 // Independent outcome study of actually expired, eligible SHORT windows.
 // First observed denial is not necessarily the only cause. These are
 // counterfactual OHLC outcomes, NOT executable fills or portfolio PnL.
export function savedUnfilledShortEvents(book,now){
 const seen=new Set();
 return (book?.events??[]).filter(e=>{
  const t=Date.parse(e?.signalCandleAt),closed=t+STEP,key=t+"|"+e?.signalPolicy;
  if(e?.type!=="CLOSED_SIGNAL_UNFILLED"||e.side!=="SHORT"||
   !["V4_TREND_RECLAIM_SHORT","V4_SWEEP_RECLAIM_SHORT"].includes(e.signalPolicy)||
   !Number.isSafeInteger(t)||t%STEP!==0||closed<now-LOOKBACK||closed+STEP>now||seen.has(key))return false;
  seen.add(key);return true;
 });
}
export function auditUnfilledShortCoin(coin,book,bars,now){
 validateCandles(bars,"30m");
 if(bars.at(-1)?.time!==Math.floor(now/STEP)*STEP-STEP)throw Error("UNFILLED_AUDIT_STALE_CANDLES");
 const vol=atr(bars,14),index=new Map(bars.map((b,i)=>[b.time,i]));
 const rows=savedUnfilledShortEvents(book,now).map(e=>{
  const t=Date.parse(e.signalCandleAt),at=t+STEP,i=index.get(t);
  const base={coin,at:new Date(at).toISOString(),policy:e.signalPolicy,
   firstDenial:e.denialEvidence==="OBSERVED_FIRST_REJECTED_ENTRY_QUOTE"&&typeof e.observedFirstDenialReason==="string"?e.observedFirstDenialReason:"UNKNOWN"};
  if(i==null||i<160||!(vol[i]>0))return {...base,state:"UNAVAILABLE"};
  if(at+HORIZON*STEP>now)return {...base,state:"PENDING"};
  if(bars.length<i+1+HORIZON||bars[i+1]?.time!==at||bars[i+HORIZON]?.time+STEP!==at+HORIZON*STEP)
   return {...base,state:"UNAVAILABLE"};
  const normal=scenario(bars,i+1,vol[i],-1,false),stress=scenario(bars,i+1,vol[i],-1,true);
  const delayedRecovery=delayedV4ShortStudy(bars,i,e.expiredEntryPlan,now,BLOCKED_AUDIT_SPEC);
  return normal&&stress?{...base,state:"COMPARED",normal,stress,delayedRecovery}:{...base,state:"UNAVAILABLE",delayedRecovery};
 });
 return {coin,rows};
}
export function summarizeUnfilledShortAudit(results,now){
 const all=results.flatMap(r=>r.rows),summarize=rows=>{
  const valid=rows.filter(r=>r.state==="COMPARED");
  const stat=k=>{const p=valid.map(r=>r[k].pnlUSDT),w=p.filter(x=>x>0).reduce((a,b)=>a+b,0),l=-p.filter(x=>x<0).reduce((a,b)=>a+b,0);
   return {netUSDT:p.length?round(w-l):null,wins:p.filter(x=>x>0).length,losses:p.filter(x=>x<0).length,profitFactor:l>0?round(w/l):null};};
  return {recorded:rows.length,compared:valid.length,pending:rows.filter(r=>r.state==="PENDING").length,
   unavailable:rows.filter(r=>!["COMPARED","PENDING"].includes(r.state)).length,base:stat("normal"),stress:stat("stress")};
 };
 return {mode:"V4_EXPIRED_SHORT_COUNTERFACTUAL",asOf:new Date(now).toISOString(),
  paperOnly:true,realOrders:false,tradeLedgerModified:false,qualifiedForTrading:false,
  horizonBars:HORIZON,counts:summarize(all),
  delayedRecovery:summarizeDelayedRecovery(all),
  byFirstDenial:Object.fromEntries([...new Set(all.map(r=>r.firstDenial??"UNKNOWN"))].map(k=>[k,summarize(all.filter(r=>(r.firstDenial??"UNKNOWN")===k))])),
  coins:results.map(r=>({coin:r.coin,...summarize(r.rows),error:r.error??null})),
  rows:all.slice(-100),note:"Saved expired SHORT windows only. Hypothetical next-open six-bar Spot model, stop first, modeled fees/spread/slippage; not actual trades, not portfolio capacity simulation, no evidence that rejected quotes were executable. No automatic gate changes."};
}

function summarizeDelayedRecovery(rows){
 const observed=rows.filter(r=>r.delayedRecovery),paired=observed.filter(r=>r.state==="COMPARED"&&r.delayedRecovery.state==="COMPARED");
 const delta=(k)=>paired.length?round(paired.reduce((n,r)=>n+r.delayedRecovery[k].pnlUSDT-r[k].pnlUSDT,0)):null;
 return {mode:"ANCHORED_DELAYED_SHORT_REENTRY_SHADOW",recorded:rows.length,
  compared:paired.length,states:observed.reduce((a,r)=>(a[r.delayedRecovery.state]=(a[r.delayedRecovery.state]??0)+1,a),{}),
  pairedNormalNetDeltaUSDT:delta("normal"),pairedStressNetDeltaUSDT:delta("stress"),
  paperOnly:true,createsTrades:false,changesActiveRules:false,qualifiedForTrading:false,
  note:"One additional closed-bar SHORT recovery hypothesis, fixed original anchors and modeled costs; no real quote evidence, no promotion. Only new saved expiry plans qualify."};
}
