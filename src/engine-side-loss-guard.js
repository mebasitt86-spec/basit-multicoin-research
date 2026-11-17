// Forward-only cross-coin risk throttle for each INDEPENDENT paper engine.
// Not a new signal, cooldown, predictive filter or profit guarantee.
// If a direction suffers a cluster of independently observed round-trip losses
// across 3+ coins, reduce ONLY new positions in that direction. Exit rules,
// saved profiles, existing positions and all old trade history are untouched.
import {originalLossRiskProfile} from "./original-loss-risk-guard.js";
export const ENGINE_SIDE_LOSS_WINDOW_MS=12*60*60*1000;
export const ENGINE_SIDE_CLUSTER_TRADES=5;
export const ENGINE_SIDE_CLUSTER_MIN_LOSSES=4;
export const ENGINE_SIDE_CLUSTER_MIN_COINS=3;
const ARCHIVED=new Set(["SUI","NIGHT"]);
const sideOf=value=>value===1||value==="1"||String(value).toUpperCase()==="LONG"?1:
 value===-1||value==="-1"||String(value).toUpperCase()==="SHORT"?-1:0;
const validTime=v=>{const ms=Date.parse(v??"");return Number.isFinite(ms)&&ms>0?ms:null;};

export function engineSideLossEvidence(books,side,now=Date.now()){
 const direction=sideOf(side),rows=[];
 if(![-1,1].includes(direction)||!Number.isSafeInteger(now)||now<=0||
    !books||typeof books!=="object"||Array.isArray(books))
  return {active:false,reason:"INVALID_ENGINE_DIRECTION_OR_BOOKS",side:null,
   newest:[],verifiedExits:0,losses:0,distinctCoins:0};
 for(const [coin,book] of Object.entries(books)){
  if(ARCHIVED.has(coin))continue;
  for(const trade of Array.isArray(book?.trades)?book.trades:[]){
   if(sideOf(trade?.side)!==direction)continue;
   const exit=validTime(trade?.exitTime);
   if(exit===null||exit>now||exit<now-ENGINE_SIDE_LOSS_WINDOW_MS)continue;
   rows.push({coin,trade,exit});
  }
 }
 rows.sort((a,b)=>b.exit-a.exit||a.coin.localeCompare(b.coin));
 const recent=rows.slice(0,ENGINE_SIDE_CLUSTER_TRADES),keys=new Set();
 let losses=0;const coins=new Set(),newest=[];
 for(const row of recent){
  const t=row.trade,entry=validTime(t?.entryTime);
  const key=[row.coin,t?.entryTime,t?.exitTime,t?.side].join("|");
  if(keys.has(key))return {active:false,reason:"DUPLICATE_RECENT_EXIT_EVIDENCE",side:direction===1?"LONG":"SHORT",
   newest:[],verifiedExits:0,losses:0,distinctCoins:0};
  keys.add(key);
  const trusted=t?.coin===row.coin&&
   t.entryExecutionSource==="OBSERVED_SPOT_BOOK"&&
   t.executionSource==="BINANCE_SPOT_BEST_BID_ASK"&&
   typeof t.netPnl==="number"&&Number.isFinite(t.netPnl)&&
   entry!==null&&entry<=row.exit;
  if(!trusted)return {active:false,reason:"RECENT_EXIT_PROVENANCE_INCOMPLETE",side:direction===1?"LONG":"SHORT",
   newest:[],verifiedExits:0,losses:0,distinctCoins:0};
  if(t.netPnl<0)losses++;
  coins.add(row.coin);
  newest.push({coin:row.coin,exitTime:t.exitTime,netPnl:t.netPnl});
 }
 const sufficient=recent.length===ENGINE_SIDE_CLUSTER_TRADES;
 const diversified=coins.size>=ENGINE_SIDE_CLUSTER_MIN_COINS;
 const active=sufficient&&diversified&&losses>=ENGINE_SIDE_CLUSTER_MIN_LOSSES;
 return {active,
  reason:!sufficient?"INSUFFICIENT_RECENT_VERIFIED_EXITS":
   !diversified?"LOSSES_CONFINED_TO_FEWER_THAN_THREE_COINS":
   active?"VERIFIED_CROSS_COIN_DIRECTIONAL_LOSS_CLUSTER":"NO_CLUSTER_LOSS_THRESHOLD",
  side:direction===1?"LONG":"SHORT",
  verifiedExits:recent.length,losses,distinctCoins:coins.size,
  newest,source:"SAVED_OBSERVED_ENTRY_AND_EXIT_QUOTES_ONLY",
  horizonHours:12,minimumExits:ENGINE_SIDE_CLUSTER_TRADES,
  minimumLosses:ENGINE_SIDE_CLUSTER_MIN_LOSSES,minimumDistinctCoins:ENGINE_SIDE_CLUSTER_MIN_COINS,
  noStrategyChange:true,noCooldown:true,independentEngine:true};
}
export function engineEntryRiskProfile(books,coin,profile,now=Date.now()){
 const book=books?.[coin],local=originalLossRiskProfile(book,profile,now);
 const side=sideOf(book?.pendingSignal);
 const evidence=engineSideLossEvidence(books,side,now);
 const eligible=!!profile&&!!book&&[-1,1].includes(side)&&
  Number.isFinite(local.profile?.riskPct)&&Number.isFinite(local.profile?.maxExposurePct);
 if(!eligible||!evidence.active)
  return {...local,engineLossCluster:evidence,
   reason:local.reason,active:local.active===true};
 const riskPct=Math.min(local.profile.riskPct,0.20);
 const maxExposurePct=Math.min(local.profile.maxExposurePct,5);
 const active=riskPct<local.profile.riskPct||maxExposurePct<local.profile.maxExposurePct;
 return {...local,active:local.active===true||active,
  profile:{...local.profile,riskPct,maxExposurePct},
  engineLossCluster:evidence,
  reason:"DIRECTIONAL_CROSS_COIN_LOSS_RISK_REDUCTION_NO_ENTRY_DELAY"};
}
export function engineSideRiskReport(books,now=Date.now()){
 const long=engineSideLossEvidence(books,1,now),short=engineSideLossEvidence(books,-1,now);
 return {mode:"READ_ONLY_VERIFIED_ENGINE_SIDE_LOSS_CLUSTER",at:new Date(now).toISOString(),
  paperOnly:true,liveOrders:false,combinedFundedPortfolio:false,
  noCooldown:true,openPositionsUnchanged:true,originalProfilesUnchanged:true,
  riskCapWhenActivePct:0.20,exposureCapWhenActivePct:5,
  forwardProfitNotEstablished:true,long,short,
  caveat:"Each engine retains independent simulated coin ledgers. A 12-hour observed quote-to-quote loss cluster reduces new entry size, not the probability of a loss; five trade samples are a defensive trigger, not statistical proof."};
}
