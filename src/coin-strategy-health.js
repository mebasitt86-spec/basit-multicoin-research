// Read-only per-coin evidence. No profile changes, order routes or inferred fills.
import {COINS,NON_BINANCE} from "./config.js";
import {TRAIN_SELECTED,AUDIT_DATE,AUDIT_SOURCE} from "./coin-challengers.js";
import {LATEST_64_SELECTED,LATEST_64_AUDIT_DATE,LATEST_64_AUDIT_RUN} from "./coin-latest-research.js";
import {summarizePaperBook} from "./paper-performance.js";
import {retrospectiveCandidates} from "./retrospective-candidates.js";
import {forwardTradeConditions} from "./forward-trade-conditions.js";
const rounded=(x,places=3)=>Number.isFinite(x)?Math.round(x*10**places)/10**places:null;
const compact=summary=>summary?{
 trades:summary.trades,wins:summary.wins,losses:summary.losses,
 winRatePct:rounded(summary.winRatePct,2),netPnl:rounded(summary.netPnl),
 expectancy:rounded(summary.expectancy),profitFactor:rounded(summary.profitFactor),
 drawdownPct:rounded(summary.maxClosedDrawdownPct,2),
 stops:summary.exits?.stops??0,trailingStops:summary.exits?.trailStops??0,
 targets:summary.exits?.targets??0,open:summary.open,
 initialCapital:summary.initialCapital,realizedEquity:summary.realizedEquity,
 status:summary.status
}:null;
export function perCoinStrategyHealth(original,shadow,now=Date.now(),options={}){
 const coins=COINS.map(coin=>{
  const current=original?.coins?.[coin],selected=TRAIN_SELECTED[coin];
  const nightPrimary=coin==="NIGHT"?options.nightPrimaryProfile:null;
  if(nightPrimary)return {coin:"NIGHT",enabled:!!original?.coins?.NIGHT?.enabled,
   activePaperStrategy:"NIGHT_4H_UNQUALIFIED_CHANNEL_REL_VOLUME_ATR_FORWARD_PAPER",
   legacySuiHistoryOnly:false,dedicatedNight4h:true,trainingApproved:false,
   current:{timeframe:"4h",strategy:"channel_breakout",direction:"normal",
    exitMode:"atr_trail",riskPct:0.15},challenger:null,
   historical:null,latestResearch:null,retrospectiveResearch:null,
   originalPaper:null,challengerPaper:null,forwardStatus:"NIGHT_UNQUALIFIED_FORWARD_RESEARCH",
   forwardReview:null,reasons:["24 NIGHT 4h models: one training pass but negative holdout",
    "No broker orders. Actual forward fills are strictly observed Spot quotes"],
   autoStrategyPromotion:false};
  const suiPrimary=coin==="SUI"?options.suiPrimaryProfile:null;
  if(suiPrimary)return {coin:"SUI",enabled:!!original?.coins?.SUI?.enabled,
   activePaperStrategy:"SUI_4H_VOLUME_CHANNEL_ATR_FORWARD_PAPER",
   current:{timeframe:"4h",strategy:"channel_breakout",direction:"normal",
    exitMode:"atr_trail",riskPct:0.15},
   challenger:null,historical:null,latestResearch:null,retrospectiveResearch:null,
   originalPaper:null,challengerPaper:null,forwardStatus:"SUI_FORWARD_VOLUME_RESEARCH_ONLY",
   forwardReview:null,reasons:["Only new SUI 4h volume strategy is shown",
    "Backtest is historical and not proof of forward profitability"],
   autoStrategyPromotion:false};

  const challenger=shadow?.coins?.[coin];
  const main=compact(summarizePaperBook(original?.paper?.[coin],current));
  const forward=compact(summarizePaperBook(challenger?.book,challenger?.profile));
  const historical=selected?{
    asOf:AUDIT_DATE,source:AUDIT_SOURCE,
    timeframe:selected[0],strategy:selected[1],direction:selected[2],exitMode:selected[3],
    trainTrades:selected[4],reviewTrades:selected[5],holdoutTrades:selected[6],
    trainNet:rounded(selected[7],2),reviewNet:rounded(selected[8],2),
    holdoutNet:rounded(selected[9],2),
    status:"RESEARCH_ONLY_UNQUALIFIED"
  }:null;
  const updated=LATEST_64_SELECTED[coin];
  const latestResearch=updated?{
    asOf:LATEST_64_AUDIT_DATE,source:LATEST_64_AUDIT_RUN,
    timeframe:updated[0],strategy:updated[1],direction:updated[2],exitMode:updated[3],
    trainTrades:updated[4],reviewTrades:updated[5],holdoutTrades:updated[6],
    trainNet:updated[7],reviewNet:updated[8],holdoutNet:updated[9],
    holdoutProfitFactor:updated[10],status:"TRAIN_SELECTED_ONLY_UNQUALIFIED",
    automaticallyApplied:false
  }:null;
  // Compare independently saved future exits, never a cherry-picked backtest.
  // The halves are descriptive slices of one observed sample, NOT a new untouched test.
  const saved=Array.isArray(challenger?.book?.trades)?challenger.book.trades.filter(t=>
    t&&t.netPnl!=null&&(typeof t.netPnl!=="string"||t.netPnl.trim()!=="")&&
    Number.isFinite(Number(t.netPnl))&&
    Number.isFinite(Date.parse(t.exitTime??""))):[];
  const observation=forwardTradeConditions(saved);
  const recent=forward?.trades??0,net=forward?.netPnl??null,
    pf=forward?.profitFactor??null;
  const splitState=observation.chronologicalHalves.status;
  const forwardStatus=NON_BINANCE.has(coin)?"SEPARATE_METALS_RESEARCH":
    !historical?"NO_COMPLETE_SPOT_HISTORY":
    recent<30?"INSUFFICIENT_FORWARD_SAMPLE":
    net<=0||pf===null||pf<1.2||forward.drawdownPct>10?
      "FORWARD_NEGATIVE_OR_UNCERTAIN":
    splitState==="INSUFFICIENT_DISTINCT_FORWARD_DAYS"?"INSUFFICIENT_FORWARD_DAYS":
    observation.verifiedRoundTrips<30?"ENTRY_EXIT_QUOTE_EVIDENCE_INCOMPLETE":
    splitState==="LATEST_SAVED_FORWARD_HALF_UNFAVORABLE"?"FORWARD_LATEST_HALF_UNFAVORABLE":
    splitState==="EARLIER_SAVED_FORWARD_HALF_UNFAVORABLE"?"FORWARD_EARLIER_HALF_UNFAVORABLE":
    splitState==="BOTH_HALVES_POSITIVE_DESCRIPTIVE_ONLY"?"FORWARD_WATCH_ONLY":
    "FORWARD_UNQUALIFIED";
  const reasons=[];
  if(!historical)reasons.push(NON_BINANCE.has(coin)?"Separate Binance Futures metals lab exists; not synchronized into this Spot paper ledger":
    "Insufficient Binance Spot candle history");
  else{
    reasons.push("60-day training-selected historical model failed qualification");
    if(historical.reviewNet<=0)reasons.push("Negative historical review");
    if(historical.holdoutNet<=0)reasons.push("Negative historical holdout");
    if(recent<30)reasons.push("Only "+recent+" saved forward exits; 30 minimum for first review");
    if(recent>=10&&net<=0)reasons.push("Forward simulated net return negative");
    if(recent>=10&&pf!==null&&pf<1)reasons.push("Forward profit factor below 1");
    if(recent>=30&&observation.verifiedRoundTrips<30)
      reasons.push("Only "+observation.verifiedRoundTrips+" saved entries AND exits have separate observed-quote evidence; 30 required for descriptive watch");
    if(recent>=30)reasons.push("Fixed saved forward split: "+splitState+
      "; earlier "+observation.chronologicalHalves.earlier.trades+
      " exits / "+observation.chronologicalHalves.earlier.days+" UTC days; later "+
      observation.chronologicalHalves.later.trades+" exits / "+
      observation.chronologicalHalves.later.days+" UTC days. Not untouched future proof.");
  }
  return {coin,enabled:!!current?.enabled,
    activePaperStrategy:suiPrimary?"SUI_4H_VOLUME_CHANNEL_ATR_FORWARD_PAPER":"ORIGINAL_PAPER",
    legacySuiHistoryOnly:!!suiPrimary,
    legacyOriginalProfile:suiPrimary&&current?{timeframe:current.timeframe,
      strategy:current.strategy,exitMode:current.exitMode,historyOnly:true}:null,
    current:(suiPrimary??current)?{
      timeframe:(suiPrimary??current).timeframe,strategy:(suiPrimary??current).strategy,
      direction:(suiPrimary??current).direction,exitMode:(suiPrimary??current).exitMode,
      riskPct:(suiPrimary??current).riskPct}:null,
    challenger:challenger?.profile?{timeframe:challenger.profile.timeframe,
      strategy:challenger.profile.strategy,direction:challenger.profile.direction,
      exitMode:challenger.profile.exitMode,riskPct:challenger.profile.riskPct}:null,
    historical,latestResearch,retrospectiveResearch:retrospectiveCandidates(coin),
    originalPaper:main,challengerPaper:forward,forwardStatus,
    forwardReview:{status:splitState,earlier:observation.chronologicalHalves.earlier,
      later:observation.chronologicalHalves.later,
      minimumTotalExits:30,minimumDistinctUTCDaysPerHalf:5,
      verifiedEntryAndExitQuotes:observation.verifiedRoundTrips,
      minimumVerifiedRoundTrips:30,
      autoPromotion:false,forwardProof:false},
    reasons,autoStrategyPromotion:false};
 });
 return {mode:"READ_ONLY_PER_COIN_STRATEGY_HEALTH",asOf:new Date(now).toISOString(),
   paperOnly:true,liveOrders:false,autoStrategyPromotion:false,
   experimentalFamily:"regime_adaptive",experimentalFamilyApproved:false,
   latestResearchAsOf:LATEST_64_AUDIT_DATE,latestResearchRun:LATEST_64_AUDIT_RUN,
   separateLedgers:true,coins,
   notice:"Historical choice was TRAIN ONLY; holdout results are diagnostic, not a license to optimize on holdout. Review uses fixed earlier/later saved forward halves with at least 5 UTC exit days each; they are NOT an untouched new experiment. No strategy is ever auto-promoted, and derivatives funding and broker execution remain unverified."};
}
