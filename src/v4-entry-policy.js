// One narrowly scoped V4 ENTRY-only guard, based on a PREVIOUSLY RUN,
// predeclared 28-coin chronological OHLC study (2026-11-24). Historical
// train/review/holdout were all negative for trend-reclaim LONG.
// This is a capital-preservation decision, NOT an OOS profitable strategy.
// In particular the earlier holdout is now development data for the modified
// V4 strategy. Any claims require a NEW untouched later period + forward fills.
export const V4_POLICY_EVIDENCE_RUN="https://github.com/mebasitt86-spec/basit-multicoin-research/actions/runs/45360253199";
export const V4_BLOCKED_POLICY="V4_TREND_RECLAIM_LONG";
export const V4_SWEEP_LONG_POLICY="V4_SWEEP_RECLAIM_LONG";
export const V4_BLOCKED_POLICIES=Object.freeze([V4_BLOCKED_POLICY,V4_SWEEP_LONG_POLICY]);
const KNOWN=Object.freeze([
 "V4_TREND_RECLAIM_LONG","V4_TREND_RECLAIM_SHORT",
 "V4_SWEEP_RECLAIM_LONG","V4_SWEEP_RECLAIM_SHORT"
]);
export function v4PolicyEntryGate(direction,policy){
 const side=Number(direction);
 if(![-1,1].includes(side)||!KNOWN.includes(policy))
  return {allowed:false,reason:"UNKNOWN_V4_POLICY_FAIL_CLOSED"};
 if(policy===V4_BLOCKED_POLICY)
  return {allowed:false,reason:"V4_TREND_LONG_NEGATIVE_HISTORICAL_EVIDENCE",
   source:"28_COIN_CLOSED_OHLC_MODEL_2026_11_24"};
 if(policy===V4_SWEEP_LONG_POLICY)
  return {allowed:false,reason:"V4_SWEEP_LONG_NEGATIVE_HISTORICAL_AND_FORWARD_EVIDENCE",
   source:"28_COIN_CLOSED_OHLC_PLUS_FIRST_TWO_QUOTE_EXITS_2026_11_25"};
 if(policy.endsWith("_LONG")&&side!==1||
    policy.endsWith("_SHORT")&&side!==-1)
  return {allowed:false,reason:"POLICY_SIDE_MISMATCH_FAIL_CLOSED"};
 return {allowed:true,reason:"V4_EXPERIMENTAL_PAPER_ONLY_NO_PROFIT_CLAIM"};
}
export function v4PolicyEntryGuardStatus(){
 return {version:"V4_TWO_LONG_ENTRY_LOSS_GUARD_20261125",
  source:V4_POLICY_EVIDENCE_RUN,
  disabledForNewEntries:[...V4_BLOCKED_POLICIES],
  blockedHistoricalModelNetUSDT:{
   train:-66.298,review:-22.255,holdout:-20.249},
  // Frozen evidence at decision time; not a live PnL feed or untouched holdout.
  sweepLongDecisionEvidence:{historical28CoinOHLC:{
   trainNetUSDT:-18.5975,reviewNetUSDT:5.9138,
   holdoutNetUSDT:-13.2197,stressedHoldoutNetUSDT:-7.5433},
   savedObservedQuoteExits:{sample:2,wins:0,losses:2,netUSDT:-1.8481},
   reviewWasPositive:true,smallForwardSample:true,
   allEarlierHistoricalPeriodsNowDevelopmentData:true},
  validForNewEntries:KNOWN.filter(x=>!V4_BLOCKED_POLICIES.includes(x)),
  onlyNewPaperEntries:true,existingStopsTargetsAndExitsUnchanged:true,
  noArchivedTradeDataImported:true,noRealOrders:true,
  researchDecision:"DEFENSIVELY_BLOCK_NEW_V4_TREND_LONG_AND_SWEEP_LONG",
  modifiedCandidateHoldoutNoLongerUntouched:true,
  profitabilityProven:false,
  warning:"Blocking two losing LONG patterns is capital preservation, not reversal or proof of profit. Sweep LONG review was positive, forward sample is only two trades, and previous holdouts are now development data. Existing exits remain untouched; validate on new forward quote-observed data."};
}
