// Read-only, paper-only replay of actual saved entries; does not create or modify a ledger.
export const CAP_USDT=0.75; // three fixed nominal 0.025%-of-$1000 risk units; no fitting
const day=t=>new Date(t).toISOString().slice(0,10);
export function riskDecision({grossLoss,openRisk,candidateRisk,cap=CAP_USDT}){
 if(![grossLoss,openRisk,candidateRisk,cap].every(Number.isFinite)||grossLoss<0||openRisk<0||candidateRisk<=0||cap<=0)return "MISSING_RISK_EVIDENCE";
 return grossLoss+openRisk+candidateRisk>cap+1e-9?"LOSS_PLUS_OPEN_RISK_BUDGET":null;
}
export function replay(records,mode="baseline"){
 if(!["baseline","3-loss","3-risk-units"].includes(mode))throw Error("Unknown mode");
 const keys=new Set();
 for(const r of records){
  const key=r.coin+"|"+r.entryAt;
  if(keys.has(key)||!Number.isSafeInteger(r.entryAt)||!Number.isFinite(r.risk)||r.risk<=0||
      (r.exitAt===null?r.net!==null:!Number.isFinite(r.net)||!Number.isSafeInteger(r.exitAt)||r.exitAt<=r.entryAt))throw Error("Invalid observation");
  keys.add(key);
 }
 const events=records.flatMap((r,i)=>[{i,t:r.entryAt,kind:"ENTRY"},...(r.exitAt==null?[]:[{i,t:r.exitAt,kind:"EXIT"}])]).sort((a,b)=>a.t-b.t||((a.kind==="EXIT"?0:1)-(b.kind==="EXIT"?0:1))||a.i-b.i);
 const admission=new Set(),open=new Set(),daily={},denied=[];let peak=0;
 for(const e of events){
  const r=records[e.i],d=day(e.t),s=daily[d]??={admitted:0,rejected:0,losses:0,grossLoss:0,net:0,closed:0,wins:0};
  if(e.kind==="ENTRY"){
   const reserve=[...open].reduce((x,i)=>x+records[i].risk,0);
   const reason=mode==="3-loss"&&s.losses>=3?"THREE_LOSSES":mode==="3-risk-units"?riskDecision({grossLoss:s.grossLoss,openRisk:reserve,candidateRisk:r.risk}):null;
   if(reason){s.rejected++;denied.push({coin:r.coin,at:new Date(e.t).toISOString(),reason,reserve,grossLoss:s.grossLoss,risk:r.risk});continue;}
   s.admitted++;open.add(e.i);admission.add(e.i);peak=Math.max(peak,reserve+r.risk);
  }else if(admission.has(e.i)){
   open.delete(e.i);s.closed++;s.net+=r.net;
   if(r.net<0){s.losses++;s.grossLoss-=r.net;}else if(r.net>0)s.wins++;
  }
 }
 const vals=Object.values(daily);
 return {mode,admitted:admission.size,rejected:denied.length,open:open.size,closed:vals.reduce((s,x)=>s+x.closed,0),wins:vals.reduce((s,x)=>s+x.wins,0),net:vals.reduce((s,x)=>s+x.net,0),peakOutstandingRisk:peak,openRisk:[...open].reduce((s,i)=>s+records[i].risk,0),daily,denied};
}
