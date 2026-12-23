import fs from 'node:fs';
import assert from 'node:assert/strict';
const {goldBitgetSignal}=await import(process.env.GOLD_SIGNAL_MODULE || new URL('../../src/bitget-gold-paper.js',import.meta.url).href);
const {sizeObservedPaperPosition}=await import(process.env.GOLD_RISK_MODULE || new URL('../../src/forward-risk.js',import.meta.url).href);
const tf=1800000,D=86400000;
const prev=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
const minute=JSON.parse(fs.readFileSync(process.argv[3],'utf8')).rows;
function aggregate(b,step,base){
 const buckets=new Map();for(const x of b){let t=Math.floor(x.time/step)*step; if(!buckets.has(t))buckets.set(t,[]);buckets.get(t).push(x)}
 return [...buckets].filter(([t,a])=>a.length===step/base&&a.every((x,i)=>x.time===t+i*base)).map(([time,a])=>({time,open:a[0].open,high:Math.max(...a.map(x=>x.high)),low:Math.min(...a.map(x=>x.low)),close:a.at(-1).close}));
}
const recent=aggregate(minute.map(x=>({time:x.t,open:x.o,high:x.h,low:x.l,close:x.c})),tf,60000);
let match=0;const map=new Map(recent.map(x=>[x.time,x]));
for(const b of prev)if(map.has(b.time)){assert.deepEqual(b,map.get(b.time));match++}
const all=[...new Map([...prev,...recent].map(x=>[x.time,x])).values()].sort((a,b)=>a.time-b.time);
assert.ok(match>=48);
for(let i=0;i<all.length;i++){const x=all[i];assert.ok([x.open,x.high,x.low,x.close].every(Number.isFinite)&&x.low<=Math.min(x.open,x.close)&&x.high>=Math.max(x.open,x.close));if(i)assert.equal(x.time-all[i-1].time,tf)}
function pivots(bars,step){
 const out=[];for(let i=2;i+2<bars.length;i++){
  if(bars[i+2].time-bars[i-2].time!==4*step)continue;
  const v=bars[i],others=[bars[i-2],bars[i-1],bars[i+1],bars[i+2]];
  if(others.every(x=>v.high>x.high))out.push({price:v.high,side:1,at:v.time,knownAt:bars[i+2].time+step,step});
  if(others.every(x=>v.low<x.low))out.push({price:v.low,side:-1,at:v.time,knownAt:bars[i+2].time+step,step});
 }return out;
}
const levels=[...pivots(aggregate(all,2*tf,tf),2*tf),...pivots(aggregate(all,8*tf,tf),8*tf)];
function plan(idx,sig,mode){
 const {side,atr}=sig,entry=all[idx].open*(1+side*.0008),stop=entry-side*1.7*atr;
 const available=levels.filter(l=>l.side===side&&l.knownAt<=all[idx].time&&l.at>=all[idx].time-7*D&&side*(l.price-entry)>0).sort((a,b)=>side*(a.price-b.price));
 const level=available[0];
 const target=mode==='fixed'?entry+side*3.1*atr:level?.price;
 if(!(target>0&&side*(target-entry)>0))return{state:'NO_OPPOSING_LEVEL'};
 const size=sizeObservedPaperPosition({side,entry,stopDistance:1.7*atr,equity:1000,riskPct:.10,maxExposurePct:5,feeBps:10,slippageBps:8});
 if(!size)return{state:'RISK_SIZE'};
 const qty=Math.floor((size.qty+1e-10)/.01)*.01;if(qty<.01||qty*entry<5)return{state:'MIN_QTY'};
 const net=(q,s)=>{const ex=q*(1-side*s/1e4);return qty*(side*(ex-entry)-.001*(entry+ex))};
 const risk=-net(stop,8),srisk=-net(stop,19),r=net(target,8)/risk,sr=net(target,19)/srisk;
 if(!(r>=1.3&&sr>=1))return{state:'COST_REJECTED'};
 return{state:'ADMITTED',side,entry,stop,target,qty,r,sr,risk,srisk,net,level,atr};
}
function simulate(i,p){
 let reason='TIME',quote;
 for(let j=i;j<i+16;j++){const x=all[j];if(!x)return null;if(p.side===1?x.low<=p.stop:x.high>=p.stop){reason='STOP';quote=p.side===1?Math.min(p.stop,x.open):Math.max(p.stop,x.open)}
 else if(p.side===1?x.high>=p.target:x.low<=p.target){reason='TARGET';quote=p.target}
 else if(j===i+15){quote=x.close}
 if(quote!==undefined){const exitAt=x.time+tf,fp=Math.floor(exitAt/14400000)-Math.floor(all[i].time/14400000);return {reason,exitAt,net:p.net(quote,8),stress:p.net(quote,19),netR:p.net(quote,8)/p.risk,stressR:p.net(quote,19)/p.srisk,funding5bpStressR:(p.net(quote,19)-fp*p.qty*p.entry*.0005)/p.srisk}}}
}
const cut=Date.parse('2026-11-30T00:00:00Z');
const stats={},records=[];
function blank(){return{signals:0,admitted:0,completed:0,wins:0,stressWins:0,stops:0,targets:0,time:0,net:0,stress:0,netR:0,stressR:0,funding5bpStressR:0,states:{}}}
for(const split of ['priorNovember','Nov30Dec20'])for(const mode of ['fixed','structure'])stats[split+':'+mode]=blank();
for(let i=98;i+16<all.length;i++){
 const at=all[i+1].time;if(at-all[0].time<7*D)continue;
 const split=at<cut?'priorNovember':'Nov30Dec20';
 if(split==='priorNovember'&&at+16*tf>cut)continue;
 const sig=goldBitgetSignal(all.slice(i-98,i+1));if(!sig)continue;
 for(const mode of ['fixed','structure']){
  const st=stats[split+':'+mode];st.signals++;
  const p=plan(i+1,sig,mode);st.states[p.state]=(st.states[p.state]??0)+1;
  if(p.state!=='ADMITTED')continue;st.admitted++;
  const r=simulate(i+1,p);if(!r)continue;st.completed++;st.wins+=r.net>0;st.stressWins+=r.stress>0;st.stops+=r.reason==='STOP';st.targets+=r.reason==='TARGET';st.time+=r.reason==='TIME';
  for(const k of ['net','stress','netR','stressR','funding5bpStressR'])st[k]+=r[k];
  records.push({split,mode,at,policy:sig.policy,side:p.side,entry:p.entry,stop:p.stop,target:p.target,targetAtr:p.side*(p.target-p.entry)/p.atr,referenceR:p.r,stressReferenceR:p.sr,level:p.level,...r})
 }
}
console.log(JSON.stringify({bars:all.length,first:new Date(all[0].time).toISOString(),last:new Date(all.at(-1).time).toISOString(),matchedOverlap:match,stats,records},null,2));
