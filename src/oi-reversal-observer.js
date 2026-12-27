// Experimental observation only. It receives existing public market data,
// does not create a position, order, Telegram event, or amend V4 state.
import {sizeObservedPaperPosition} from "./forward-risk.js";
const STEP=300000,COINS=new Set(["BTC","ETH","SOL","UNI","FIL","ETC","AAVE","ICP","FET"]);
const REVISION="OI_REDUCTION_REBUILD_PASSIVE_OBSERVER_20261227";
const finite=Number.isFinite;
function derivativeRow(r,asOf,receivedAt){
 const coin=r?.symbol?.replace(/USDT$/,""),at=Date.parse(r?.at);
 if(!COINS.has(coin)||r.state!=="CURRENT"||![at,r.markPrice,r.openInterestProviderUnits,r.priceChange15mPct,r.oiChange15mPct,r.comparisonAgeSeconds].every(finite)||
  !(at<=asOf&&asOf-at<=30000&&asOf<=receivedAt&&receivedAt-asOf<=30000&&r.markPrice>0&&r.openInterestProviderUnits>0&&r.comparisonAgeSeconds>=840&&r.comparisonAgeSeconds<=960))return null;
 return {coin,at,mark:r.markPrice,oi:r.openInterestProviderUnits,price15:r.priceChange15mPct,oi15:r.oiChange15mPct,receivedAt};
}
export function reversalCandidate(prior,current){
 if(!prior||!current||prior.coin!==current.coin||current.at-prior.at<240000||current.at-prior.at>360000||current.receivedAt-prior.receivedAt<240000||current.receivedAt-prior.receivedAt>360000)return null;
 if(Math.abs(prior.price15)<.30||prior.oi15>-.20)return null;
 const side=prior.price15>0?-1:1,reversal=(current.mark/prior.mark-1)*100,dist=Math.max(.005,Math.abs(prior.price15)/100);
 if(side*reversal<.10||current.oi<=prior.oi||dist>.02)return null;
 return {coin:current.coin,side,priorProviderAt:prior.at,providerAt:current.at,observedAt:current.receivedAt,
  prior15mPricePct:prior.price15,prior15mOIPct:prior.oi15,reversalPct:reversal,oiRecoveryPct:(current.oi/prior.oi-1)*100,
  stopFraction:dist,windowStart:Math.floor(current.receivedAt/STEP)*STEP+STEP};
}
function rawTrade(d,receivedAt){
 const coin=d?.s?.replace(/USDT$/,""),at=Number(d?.T),id=Number(d?.a),price=Number(d?.p),qty=Number(d?.q);
 if(!COINS.has(coin)||d.e!=="aggTrade"||!Number.isSafeInteger(at)||!Number.isSafeInteger(id)||id<0||
 !Number.isSafeInteger(receivedAt)||receivedAt<at||receivedAt-at>2000||!finite(price)||!finite(qty)||price<=0||qty<=0||typeof d.m!=="boolean")return null;
 return {coin,at,id,price,qty,buyerMaker:d.m,receivedAt};
}
export function planCandidate(c,price){
 const side=c.side,stop=price*(1-side*c.stopFraction),target=price*(1+side*2.5*c.stopFraction),fee=.001,slip=.0008;
 const entry=price*(1+side*slip),stopExit=stop*(1-side*slip),targetExit=target*(1-side*slip);
 const loss=side*(entry-stopExit)+fee*(entry+stopExit),reward=side*(targetExit-entry)-fee*(entry+targetExit);
 const limit=price*(1-side*.001);
 if(!(stop>0&&target>0&&loss>0&&side*(limit-stop)>0&&side*(target-limit)>0))return null;
 const size=sizeObservedPaperPosition({side,entry:limit,stopDistance:Math.abs(limit-stop),equity:1000,riskPct:.075,maxExposurePct:2.5,feeBps:10,slippageBps:19});
 return size?{reference:price,stop,target,limit,qty:size.qty,normalNetR:reward/loss}:null;
}
export class OIReversalObserver{
 constructor({emit=()=>{},clock=Date.now}={}){
  this.emit=emit;this.clock=clock;this.previous=new Map();this.pending=new Map();this.cooldown=new Map();
  this.counts={candidates:0,admitted:0,penetrated:0,invalidated:0,skipped:0,unknown:0,costRejected:0,error:0};this.latest=null;
  this.startedAt=this.clock();
 }
 event(kind,c,data={}){
  const row={revision:REVISION,kind,coin:c.coin,side:c.side,observedAt:c.observedAt,windowStart:c.windowStart,
    at:this.clock(),paperOnly:true,createsTrades:false,changesProductionRules:false,realOrders:false,...data};
  this.latest=row;
  try{this.emit(row);}catch{this.counts.error++;}
 }
 close(c,kind,data={}){
  this.pending.delete(c.coin);
  if(kind==="PASSIVE_PENETRATION_OBSERVED")this.counts.penetrated++;
  else if(kind==="ANCHOR_CROSSED_BEFORE_PENETRATION")this.counts.invalidated++;
  else if(kind==="NORMAL_COST_R_FLOOR")this.counts.costRejected++;
  else if(kind==="NO_PENETRATION")this.counts.skipped++;
  else this.counts.unknown++;
  this.event(kind,c,data);
 }
 scan(report,receivedAt=this.clock()){
  const asOf=Date.parse(report?.asOf);
  if(!Number.isSafeInteger(receivedAt)||!Array.isArray(report?.rows))return 0;
  let made=0;
  for(const r of report.rows){
   const cur=derivativeRow(r,asOf,receivedAt);if(!cur)continue;
   const p=this.previous.get(cur.coin);if(p&&cur.at<=p.at)continue;
   this.previous.set(cur.coin,cur);
   const signal=reversalCandidate(p,cur);
   if(!signal||this.pending.has(cur.coin)||signal.windowStart<(this.cooldown.get(cur.coin)??0))continue;
   const c={...signal,lastId:null,lastTradeAt:null,priorSeen:false,referenceAt:null,referenceReceiveAt:null,plan:null,penetratingQty:0};
   this.pending.set(c.coin,c);this.counts.candidates++;made++;
   this.event("CANDIDATE_OBSERVED",c,{priorProviderAt:c.priorProviderAt,providerAt:c.providerAt,prior15mPricePct:c.prior15mPricePct,prior15mOIPct:c.prior15mOIPct,reversalPct:c.reversalPct,oiRecoveryPct:c.oiRecoveryPct,stopFraction:c.stopFraction});
  }
  return made;
 }
 observeTrade(d,receivedAt=this.clock()){
  const coin=d?.s?.replace(/USDT$/,""),c=this.pending.get(coin);if(!c)return false;
  const t=rawTrade(d,receivedAt);
  if(!t){this.close(c,"UNKNOWN_INVALID_OR_STALE_TRADE");return false;}
  if(c.lastId!==null&&t.id<=c.lastId)return false;
  if(c.lastId!==null&&(t.id!==c.lastId+1||t.at<c.lastTradeAt)){this.close(c,"UNKNOWN_TRADE_SEQUENCE_GAP",{priorId:c.lastId,nextId:t.id});return false;}
  c.lastId=t.id;c.lastTradeAt=t.at;
  const end=c.windowStart+STEP;
  if(t.at<c.windowStart){c.priorSeen=true;return false;}
  if(t.at>=end){
   this.close(c,c.plan?"NO_PENETRATION":"UNKNOWN_ENTRY_WINDOW",{lastId:t.id,penetratingQty:c.penetratingQty});return false;
  }
  if(!c.plan){
   if(!c.priorSeen){this.close(c,"UNKNOWN_FIRST_TRADE_COVERAGE");return false;}
   const plan=planCandidate(c,t.price);
   if(!plan){this.close(c,"UNKNOWN_INVALID_PLAN");return false;}
   if(plan.normalNetR<1.30){this.close(c,"NORMAL_COST_R_FLOOR",{normalNetR:plan.normalNetR});return false;}
   c.plan=plan;c.referenceAt=t.at;c.referenceReceiveAt=t.receivedAt;
   this.cooldown.set(c.coin,c.windowStart+24*STEP);this.counts.admitted++;
   this.event("REFERENCE_TRADE_OBSERVED",c,{referenceTradeAt:t.at,referenceReceiveAt:t.receivedAt,referenceAggId:t.id,...plan,
    note:"Reference is a public trade print, not a proven executable fill."});return true;
  }
  const p=c.plan;
  if(c.side*(t.price-p.stop)<=0||c.side*(t.price-p.target)>=0){this.close(c,"ANCHOR_CROSSED_BEFORE_PENETRATION",{tradeAt:t.at,tradePrice:t.price});return false;}
  if(t.at<c.referenceAt+1000||t.receivedAt<c.referenceReceiveAt+1000)return false;
  if(c.side*(t.price-p.limit)<=-p.limit*.0002&&(c.side===1?t.buyerMaker:!t.buyerMaker))c.penetratingQty+=t.qty;
  if(c.penetratingQty>=p.qty){this.close(c,"PASSIVE_PENETRATION_OBSERVED",{referenceTradeAt:c.referenceAt,tradeAt:t.at,tradeReceivedAt:t.receivedAt,aggId:t.id,tradePrice:t.price,limit:p.limit,modeledQty:p.qty,penetratingQty:c.penetratingQty,stop:p.stop,target:p.target,
   note:"Strict observed trade-through is evidence only, not actual queue position or order fill."});return true;}
  return false;
 }
 tick(now=this.clock()){
  for(const c of this.pending.values())if(now>c.windowStart+STEP+3000)this.close(c,"UNKNOWN_WINDOW_END_COVERAGE",{lastTradeAt:c.lastTradeAt});
 }
 health(){return {revision:REVISION,startedAt:this.startedAt,mode:"READ_ONLY_RESEARCH",pending:this.pending.size,counts:{...this.counts},latest:this.latest,
   createsTrades:false,changesProductionRules:false,realOrders:false,restartResetsInMemoryResearch:true};}
}
