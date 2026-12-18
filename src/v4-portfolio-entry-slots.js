// V4 active-paper capacity is unlimited across distinct markets.
// Each coin still has one independently managed saved paper book.
// Per-trade risk, quote, depth, cost and strategy policy gates remain.
export const V4_NORMAL_MAX_SAME_SIDE=null;
export const V4_MAX_TOTAL=null;
export const V4_SWEEP_SHORT_PILOT_MAX_SAME_SIDE=null;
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
 const side=Number(book?.pendingSignal);
 const sameSide=[-1,1].includes(side)?
  positions.filter(p=>Number(p.side)===side).length:null;
 if(![-1,1].includes(side))return {allowed:true,pilot:false,
  reason:"NO_VERIFIED_CLOSED_SIGNAL",sameSide,
  maxOpenPositions:null,maxSameSidePositions:null,
  minimumNetReferenceR:V4_STANDARD_MIN_NET_REFERENCE_R};
 // Sweep SHORT keeps its higher modeled, cost-adjusted reward floor.
 const minimumNetReferenceR=book?.pendingSignalPolicy===V4_SWEEP_SHORT_PILOT_POLICY?
  V4_SWEEP_SHORT_PILOT_MIN_NET_REFERENCE_R:V4_STANDARD_MIN_NET_REFERENCE_R;
 return {allowed:true,pilot:false,reason:"V4_NO_GLOBAL_PORTFOLIO_CAP",
  sameSide,maxOpenPositions:null,maxSameSidePositions:null,minimumNetReferenceR};
}
export function v4EntryAdmissionForSlot(profile,slot){
 if(!profile||!slot?.allowed)throw Error("Invalid V4 portfolio admission");
 // Legacy pilot flags remain available only for historical attribution.
 if(slot.pilot===true)throw Error("V4_THIRD_SHORT_PILOT_DISABLED");
 const minimumNetReferenceR=slot.minimumNetReferenceR??V4_STANDARD_MIN_NET_REFERENCE_R;
 if(!Number.isFinite(minimumNetReferenceR)||minimumNetReferenceR<1||
    minimumNetReferenceR>4)throw Error("Invalid V4 policy reward-risk floor");
 return {profile,minimumNetReferenceR};
}
