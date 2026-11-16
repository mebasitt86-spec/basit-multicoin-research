// Defensive size cap for new Original PAPER entries after repeated trustworthy
// losing trades. No entry delay, signal changes, broker calls or ledger mutation.
// This reduces possible exposure only: it CANNOT turn negative expectancy positive.
const SEVEN_DAYS=7*24*60*60*1000;
export function originalLossRiskProfile(book,profile,now=Date.now()){
 const none={active:false,verifiedLosses:0,profile,reason:"NO_RECENT_VERIFIED_LOSS_STREAK"};
 if(!book||!profile||!Array.isArray(book.trades)||book.trades.length<3||
    !Number.isFinite(profile.riskPct)||!Number.isFinite(profile.maxExposurePct)||
    !Number.isFinite(now))return none;
 // Never cherry-pick old losses past intervening winning/unverified exits.
 const last=book.trades.slice(-3),times=last.map(t=>Date.parse(t?.exitTime??""));
 const valid=last.every((t,i)=>t?.coin===profile.coin&&
   t.entryExecutionSource==="OBSERVED_SPOT_BOOK"&&
   t.executionSource==="BINANCE_SPOT_BEST_BID_ASK"&&
   Number.isFinite(t.netPnl)&&t.netPnl<0&&
   Number.isFinite(times[i])&&times[i]<=now&&times[i]>now-SEVEN_DAYS&&
   (i===0||times[i]>times[i-1]));
 if(!valid)return none;
 const riskPct=Math.min(0.25,profile.riskPct);
 const maxExposurePct=Math.min(7.5,profile.maxExposurePct);
 return {active:riskPct<profile.riskPct||maxExposurePct<profile.maxExposurePct,
   verifiedLosses:3,profile:{...profile,riskPct,maxExposurePct},
   reason:"DEFENSIVE_SIZE_CAP_AFTER_THREE_OBSERVED_ROUND_TRIP_LOSSES"};
}
export function originalLossRiskReport(state,now=Date.now()){
 const rows=[];
 for(const [coin,p] of Object.entries(state?.coins??{})){
  if(coin==="SUI"||coin==="NIGHT"||p?.enabled!==true)continue;
  const x=originalLossRiskProfile(state.paper?.[coin],p,now);
  if(x.active)rows.push({coin,verifiedLosses:x.verifiedLosses,
   originalRiskPct:p.riskPct,effectiveRiskPct:x.profile.riskPct,
   originalMaxExposurePct:p.maxExposurePct,effectiveMaxExposurePct:x.profile.maxExposurePct});
 }
 return {mode:"READ_ONLY_ORIGINAL_NEW_ENTRY_DEFENSIVE_SIZE",paperOnly:true,liveOrders:false,
  activeCount:rows.length,activeCoins:rows.map(x=>x.coin),rows,
  noTradeCooldown:true,openPositionsUnchanged:true,storedProfilesUnchanged:true,
  noProvenProfitability:true};
}
