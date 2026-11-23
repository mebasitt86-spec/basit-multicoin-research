// Deterministic, forward-only ordering of observed Spot PAPER opportunities.
// Separate from signal generation: it ranks only REAL, fresh quote-eligible
// signals whose projected reference reward is already net of modeled costs.
// Trailing "reward" is ONLY its arming reference, not a guaranteed take-profit.
// No market prediction, no broker access, no parameter optimization or fills.
import {applySpotPaperEntry} from "./spot-paper-entry.js";
import {originalLossRiskProfile} from "./original-loss-risk-guard.js";
import {paperEngineAdmission} from "./paper-admission.js";

const number=v=>Number.isFinite(v)?v:null;
export function rankPaperQuoteEntries(coins,{books={},profiles={},quotes,
 costs={},now=Date.now(),limitsForCoin=()=>({}),riskResolver=null,
 excludedCoins=["SUI","NIGHT","XAU","XAG"]}={}){
 if(!Array.isArray(coins)||!Number.isSafeInteger(now)||now<=0)
  throw Error("Invalid paper opportunity ranking input");
 const excluded=new Set(excludedCoins),unique=new Set(),rows=[];
 for(const coin of coins){
  if(typeof coin!=="string"||unique.has(coin)||excluded.has(coin))continue;
  unique.add(coin);
  const book=books?.[coin],profile=profiles?.[coin];
  if(!book||!profile||profile.enabled!==true)continue;
  const q=quotes instanceof Map?quotes.get(coin):quotes?.[coin];
  if(book.position){
   rows.push({coin,state:"OPEN_EXIT_FIRST",reason:"EXISTING_POSITION",
    netReferenceR:null,spreadBps:number(q?.spreadBps),quoteAgeMs:null});
   continue;
  }
  // Apply the same admission policy to the read-only ranking and to the
  // serialized actual entry path, avoiding fake "READY" crowded signals.
  if([-1,1].includes(Number(book.pendingSignal))){
   const admission=paperEngineAdmission(books,{candidateSide:Number(book.pendingSignal),excludedCoins});
   if(!admission.allowed){
    rows.push({coin,state:"BLOCKED",reason:admission.reason,
      netReferenceR:null,spreadBps:number(q?.spreadBps),
      quoteAgeMs:Number.isFinite(q?.receivedAt)?now-q.receivedAt:null});
    continue;
   }
  }
  const reviewed=typeof riskResolver==="function"?
   riskResolver(coin,book,profile,now):originalLossRiskProfile(book,profile,now);
  const effective=reviewed?.profile;
  if(!effective){rows.push({coin,state:"BLOCKED",reason:"RISK_PROFILE_UNAVAILABLE",
   netReferenceR:null,spreadBps:number(q?.spreadBps),quoteAgeMs:null});continue;}
  const limits={...(limitsForCoin(coin,book,q,effective)??{}),
    ...(reviewed?.entryLimits??{})};
  const preview=applySpotPaperEntry(book,q,effective,costs,now,limits);
  const rr=number(preview?.entryQuality?.referenceRewardRisk ??
    preview?.position?.entryQuality?.referenceRewardRisk);
  const eligible=preview.changed===true&&rr!==null&&rr>=1;
  rows.push({coin,state:eligible?"READY":"BLOCKED",
   reason:eligible?"COST_AWARE_ELIGIBLE":preview.reason??"UNKNOWN",
   netReferenceR:eligible?rr:null,
   spreadBps:number(q?.spreadBps),
   quoteAgeMs:Number.isFinite(q?.receivedAt)?now-q.receivedAt:null,
   side:eligible?(preview.position.side===1?"LONG":"SHORT"):null,
   referenceKind:eligible?preview.position.entryQuality.referenceKind:null});
 }
 const open=rows.filter(r=>r.state==="OPEN_EXIT_FIRST").sort((a,b)=>a.coin.localeCompare(b.coin));
 const ready=rows.filter(r=>r.state==="READY").sort((a,b)=>
  b.netReferenceR-a.netReferenceR||
  (a.spreadBps??Infinity)-(b.spreadBps??Infinity)||
  (a.quoteAgeMs??Infinity)-(b.quoteAgeMs??Infinity)||
  a.coin.localeCompare(b.coin));
 const blocked=rows.filter(r=>r.state==="BLOCKED").sort((a,b)=>a.coin.localeCompare(b.coin));
 const blockedByReason={};
 for(const r of blocked)blockedByReason[r.reason]=(blockedByReason[r.reason]??0)+1;
 return {
  mode:"OBSERVED_PAPER_NET_R_PRIORITY_NO_PREDICTIVE_CLAIM",
  paperOnly:true,liveOrders:false,at:new Date(now).toISOString(),
  order:[...open,...ready,...blocked].map(r=>r.coin),
  openPositionCoins:open.map(r=>r.coin),
  ready:ready.map((r,i)=>({...r,priority:i+1})),
  blocked:blocked.map(r=>({...r})),
  blockedByReason,comparedCoins:rows.length,
  caution:"Use fresh quotes and pre-entry modeled cost/R; ranks are not predicted expectancy. Revalidate on serialized entry. Existing exits always get priority."
 };
}
