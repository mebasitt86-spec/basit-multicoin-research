// V4 active-paper-only, deterministic entry-cap policy.
// The optional THIRD short is isolated to verified sweep or trend reclaim SHORT and costs half
// the risk of a normal entry. Does not change any existing saved position.
export const V4_NORMAL_MAX_SAME_SIDE=2;
export const V4_MAX_TOTAL=4;
export const V4_SWEEP_SHORT_PILOT_MAX_SAME_SIDE=3;
export const V4_SWEEP_SHORT_PILOT_POLICY="V4_SWEEP_RECLAIM_SHORT";
export const V4_SWEEP_SHORT_PILOT_RISK_PCT=0.075;
export const V4_SWEEP_SHORT_PILOT_MAX_EXPOSURE_PCT=2.5;
export const V4_STANDARD_MIN_NET_REFERENCE_R=1.30;
export const V4_SWEEP_SHORT_PILOT_MIN_NET_REFERENCE_R=1.45;
export const V4_SWEEP_SHORT_PILOT_ID="V4_THIRD_SWEEP_SHORT_HALF_RISK_20261126";

export const V4_TREND_SHORT_PILOT_ID="V4_THIRD_TREND_SHORT_HALF_RISK_20261128";
export const V4_TREND_SHORT_PILOT_POLICY="V4_TREND_RECLAIM_SHORT";

export function v4PortfolioEntrySlot(positions=[],book=null){
 if(!Array.isArray(positions)||positions.some(x=>!x||![-1,1].includes(Number(x.side))))
  throw Error("Invalid saved V4 portfolio position list");
 if(positions.length>=V4_MAX_TOTAL)return {allowed:false,pilot:false,
  reason:"V4_PORTFOLIO_POSITION_LIMIT"};
 const side=Number(book?.pendingSignal);
 if(![-1,1].includes(side))return {allowed:true,pilot:false,
  reason:"NO_VERIFIED_CLOSED_SIGNAL"};
 const sameSide=positions.filter(p=>Number(p.side)===side).length;
 if(sameSide<V4_NORMAL_MAX_SAME_SIDE)return {allowed:true,pilot:false,
  reason:"V4_NORMAL_SAME_SIDE_SLOT",sameSide};
 if(side===-1&&book?.pendingSignalPolicy===V4_SWEEP_SHORT_PILOT_POLICY&&
    sameSide===V4_NORMAL_MAX_SAME_SIDE)
  return {allowed:true,pilot:true,reason:V4_SWEEP_SHORT_PILOT_ID,
   sameSide,paperOnly:true,unqualifiedStrategy:true};
 if(side===-1&&book?.pendingSignalPolicy===V4_TREND_SHORT_PILOT_POLICY&&sameSide===V4_NORMAL_MAX_SAME_SIDE)
  return {allowed:true,pilot:true,reason:V4_TREND_SHORT_PILOT_ID,sameSide,paperOnly:true,unqualifiedStrategy:true};
 return {allowed:false,pilot:false,reason:"V4_SAME_SIDE_CONCENTRATION_LIMIT",sameSide};
}
export function v4EntryAdmissionForSlot(profile,slot){
 if(!profile||!slot?.allowed)throw Error("Invalid V4 portfolio admission");
 if(!slot.pilot)return {
  profile,minimumNetReferenceR:V4_STANDARD_MIN_NET_REFERENCE_R};
 return {profile:{...profile,riskPct:V4_SWEEP_SHORT_PILOT_RISK_PCT,
  maxExposurePct:V4_SWEEP_SHORT_PILOT_MAX_EXPOSURE_PCT},
  minimumNetReferenceR:V4_SWEEP_SHORT_PILOT_MIN_NET_REFERENCE_R};
}
