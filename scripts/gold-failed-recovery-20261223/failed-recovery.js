// Stock Learners-inspired independent failed recovery before prior extreme.
// Closed M15 sequence: 8-bar established move, large opposing correction,
// failed recovery candle below the known high (or mirrored above low), then
// a completed M1 break of recovery candle extreme within the next 15m.
const M=60000,Q=15*M;
export const SPEC=Object.freeze({historyM15:8,netMoveMinMedianRange:1,correctionRangeMinMedian:1,recoveryWickMin:.5,confirmationWindowM:15,paperOnly:true,realOrders:false});
const median=a=>{const s=a.slice().sort((x,y)=>x-y);return (s[3]+s[4])/2};
function aggregate(b){return {o:b[0].o,h:Math.max(...b.map(x=>x.h)),l:Math.min(...b.map(x=>x.l)),c:b.at(-1).c,t:b[0].t};}
export function recoverySetup(prior,correction,recovery){
 if(prior.length!==8)return null;
 const range=median(prior.map(x=>x.h-x.l)),r=recovery.h-recovery.l;
 if(!(range>0&&r>0))return null;
 const move=prior.at(-1).c-prior[0].o,high=Math.max(...prior.map(x=>x.h)),low=Math.min(...prior.map(x=>x.l));
 if(move>=range&&correction.c<correction.o&&correction.c<prior.at(-1).c&&correction.h-correction.l>=range&&correction.h<=high&&recovery.c>recovery.o&&recovery.h<high&&(Math.min(recovery.o,recovery.c)-recovery.l)/r>=.5)
  return {side:-1,level:recovery.l,stop:recovery.h,anchor:high};
 if(move<=-range&&correction.c>correction.o&&correction.c>prior.at(-1).c&&correction.h-correction.l>=range&&correction.l>=low&&recovery.c<recovery.o&&recovery.l>low&&(recovery.h-Math.max(recovery.o,recovery.c))/r>=.5)
  return {side:1,level:recovery.h,stop:recovery.l,anchor:low};
 return null;
}
export function failedRecoverySignals(rows){
 const out=new Map(), history=[];let pending=null,last=null,bucket=[];
 for(const b of rows){
  if(last!==null&&b.t!==last+M){history.length=0;bucket=[];pending=null;}
  last=b.t;const closeAt=b.t+M;
  if(pending&&closeAt>pending.at+SPEC.confirmationWindowM*M)pending=null;
  if(pending&&closeAt>pending.at){
   // Exclude any minute which violates the stop/anchor before the completed break.
   const invalid=pending.side===-1?b.h>=pending.stop:b.l<=pending.stop;
   const confirmed=pending.side===-1?b.c<pending.level:b.c>pending.level;
   if(invalid)pending=null;
   else if(confirmed){out.set(b.t,{side:pending.side,stop:pending.stop});pending=null;}
  }
  if(b.t%Q===0)bucket=[];
  bucket.push(b);
  if(closeAt%Q===0&&bucket.length===15&&bucket.every((x,i)=>x.t===bucket[0].t+i*M)){
   const bar=aggregate(bucket);history.push(bar);if(history.length>10)history.shift();
   if(history.length===10){const setup=recoverySetup(history.slice(0,8),history[8],history[9]);if(setup)pending={...setup,at:closeAt};}
  }
 }
 return out;
}
