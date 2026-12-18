// V4 active-paper-only, deterministic entry-cap policy.
// The former third same-side SHORT pilot is retired after negative forward results.
// Sweep SHORT still needs a higher modeled net reward/risk floor; saved exits remain unchanged.
export const V4_NORMAL_MAX_SAME_SIDE=2;
export const V4_MAX_TOTAL=4;
// Historical pilot attribution remains available, but the optional third slot is disabled.
export const V4_SWEEP_SHORT_PILOT_MAX_SAME_SIDE=V4_NORMAL_MAX_SAME_SIDE;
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
  reason:"NO_VERIFIED_CLOSED_SIGNAL",
  minimumNetReferenceR:V4_STANDARD_MIN_NET_REFERENCE_R};
 const sameSide=positions.filter(p=>Number(p.side)===side).length;
 // Sweep SHORT was the weaker saved forward policy. Keep it available only
 // when its modeled, cost-adjusted reference reward is at least 1.45R.
 const minimumNetReferenceR=book?.pendingSignalPolicy===V4_SWEEP_SHORT_PILOT_POLICY?
  V4_SWEEP_SHORT_PILOT_MIN_NET_REFERENCE_R:V4_STANDARD_MIN_NET_REFERENCE_R;
 if(sameSide>=V4_NORMAL_MAX_SAME_SIDE)return {
  allowed:false,pilot:false,reason:"V4_SAME_SIDE_CONCENTRATION_LIMIT",sameSide,
  minimumNetReferenceR};
 return {allowed:true,pilot:false,reason:"V4_NORMAL_SAME_SIDE_SLOT",
  sameSide,minimumNetReferenceR};
}
export function v4EntryAdmissionForSlot(profile,slot){
 if(!profile||!slot?.allowed)throw Error("Invalid V4 portfolio admission");
 // Legacy pilot flags can remain in archived rows, but must never re-enable
 // the retired third same-side short slot.
 if(slot.pilot===true)throw Error("V4_THIRD_SHORT_PILOT_DISABLED");
 const minimumNetReferenceR=slot.minimumNetReferenceR??V4_STANDARD_MIN_NET_REFERENCE_R;
 if(!Number.isFinite(minimumNetReferenceR)||minimumNetReferenceR<1||
    minimumNetReferenceR>4)throw Error("Invalid V4 policy reward-risk floor");
 return {profile,minimumNetReferenceR};
}
