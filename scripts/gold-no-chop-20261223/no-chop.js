// Independent Trade Room-inspired hypothesis. Strictly closed M15 directional efficiency.
// A gap resets history. Each signal sees only bars closed at its own M1 close.
const M=60000, Q=15*M;
export const SPEC=Object.freeze({lookbackClosedM15:8,minimumSignedEfficiency:.5,paperOnly:true,realOrders:false});
export function directionalEfficiencyAtClose(rows){
 const out=new Map(), closes=[]; let bucket=[], last=null;
 for(const b of rows){
  if(last!==null&&b.t!==last+M){bucket=[];closes.length=0;}
  last=b.t;if(b.t%Q===0)bucket=[];
  bucket.push(b);
  if((b.t+M)%Q===0&&bucket.length===15&&bucket.every((x,i)=>x.t===bucket[0].t+i*M)){
   closes.push(b.c);if(closes.length>SPEC.lookbackClosedM15)closes.shift();
  }
  if(closes.length<SPEC.lookbackClosedM15){out.set(b.t,null);continue;}
  let path=0;for(let i=1;i<closes.length;i++)path+=Math.abs(closes[i]-closes[i-1]);
  out.set(b.t,path? (closes.at(-1)-closes[0])/path:0);
 }
 return out;
}
export function directionalEfficiencyGate(efficiency,side){
 return (side===1||side===-1)&&Number.isFinite(efficiency)&&side*efficiency>=SPEC.minimumSignedEfficiency;
}
