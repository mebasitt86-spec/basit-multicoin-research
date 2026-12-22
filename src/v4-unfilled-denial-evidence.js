import {validateAnchoredPlan,V4_ANCHORED_ENTRY} from "./v4-anchored-entry.js";
// Causal evidence for WHY an actually saved V4 signal ended unfilled.
// Does not generate signals, move stops, admit positions, or replay old bars.
// Quote-denial telemetry exists only since the current process started, so
// absence of a captured quote blocker must be explicitly UNKNOWN.
const TF_MS=1800000;
const iso=n=>Number.isSafeInteger(n)&&n>0?new Date(n).toISOString():null;
const key=(t,side,policy)=>[t,side,policy].join("|");
export function v4AnnotateUnfilledFirstDenial(nextBook,previousBook,gateState){
 if(!nextBook||!Array.isArray(nextBook.events))throw Error("Invalid V4 saved event list");
 const signalTime=Number(previousBook?.pendingSignalTime);
 const side=Number(previousBook?.pendingSignal);
 const policy=String(previousBook?.pendingSignalPolicy??"");
 if(!Number.isSafeInteger(signalTime)||signalTime<=0||
    ![-1,1].includes(side)||!policy.startsWith("V4_"))return nextBook;
 const fingerprint=key(signalTime,side,policy);
 const eventSignalAt=iso(signalTime);
 const candidate=(gateState?.windows??[]).find(w=>
   w?.key===fingerprint&&Number.isSafeInteger(w.firstAt)&&
   w.firstAt>=signalTime+TF_MS&&w.firstAt<signalTime+2*TF_MS&&
   typeof w.firstReason==="string"&&w.firstReason.length>0);
 for(const e of nextBook.events){
  // Only the one pending signal carried from the PREVIOUS persisted book.
  // Do not attribute a later signal or backfill older unrecorded windows.
  if(e.type!=="CLOSED_SIGNAL_UNFILLED"||
     e.signalCandleAt!==eventSignalAt||e.denialEvidence!=null||
     e.side!==(side===1?"LONG":"SHORT"))continue;
  e.signalPolicy=policy;
  // Future-only evidence: the actual saved anchored plan, including any
  // invalidation. Do not reconstruct one for historical expired windows.
  const plan=previousBook.pendingEntryPlan;
  if(plan?.revision===V4_ANCHORED_ENTRY&&validateAnchoredPlan(plan,side,signalTime,TF_MS)&&
     plan.observedAt<signalTime+2*TF_MS)
   e.expiredEntryPlan=structuredClone(plan);
  if(candidate){
   e.denialEvidence="OBSERVED_FIRST_REJECTED_ENTRY_QUOTE";
   e.observedFirstDenialReason=candidate.firstReason;
   e.observedFirstDenialAt=iso(candidate.firstAt);
   if(candidate.costReferenceR)e.observedCostReferenceR=structuredClone(candidate.costReferenceR);
   // New windows retain all observed reasons; older first-only evidence
   // stays first-only. This is not proof of continuous quote coverage.
   const reasons=Object.entries(candidate.reasonCounts??{}).filter(([k,n])=>typeof k==="string"&&Number.isSafeInteger(n)&&n>0);
   if(reasons.length&&Number.isSafeInteger(candidate.lastAt)&&candidate.lastAt>=candidate.firstAt&&candidate.lastAt<signalTime+2*TF_MS){
    e.observedWindowDenialCounts=Object.fromEntries(reasons);
    e.observedLastDenialReason=candidate.lastReason;
    e.observedLastDenialAt=iso(candidate.lastAt);
   }
  }else{
   e.denialEvidence="NOT_CAPTURED";
   // A missing in-memory denial after a service restart is NOT proof of
   // a tradable quote or an unobstructed entry.
  }
  e.denialEvidenceDisclaimer="First rejected quote is NOT necessarily the only blocker; no saved entry does not prove an executable trade was missed.";
 }
 return nextBook;
}
