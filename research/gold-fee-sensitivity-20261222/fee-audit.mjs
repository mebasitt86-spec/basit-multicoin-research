import fs from 'node:fs';
import assert from 'node:assert/strict';
const {goldBitgetSignal}=await import(process.env.GOLD_SIGNAL_MODULE || new URL('../../src/bitget-gold-paper.js', import.meta.url).href);
const source=JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const rows=source.rows; assert.equal(rows.length,30240);
for(let i=0;i<rows.length;i++){const x=rows[i];assert.ok([x.o,x.h,x.l,x.c].every(v=>Number.isFinite(v)&&v>0));if(i)assert.equal(x.t-rows[i-1].t,60000)}
function agg(m) {
 const b=[]; for(let i=0;i+m<=rows.length;i+=m){const x=rows.slice(i,i+m); assert.equal(x[0].t%(m*60000),0);b.push({time:x[0].t,open:x[0].o,high:Math.max(...x.map(v=>v.h)),low:Math.min(...x.map(v=>v.l)),close:x.at(-1).c});}return b;
}
function quoteMath(side,entry,atr,feeBps,exitSlipBps){
 const fee=feeBps/1e4,slip=exitSlipBps/1e4;
 const stop=entry-side*1.7*atr,target=entry+side*3.1*atr;
 const net=q=>{const ex=q*(1-side*slip);return side*(ex-entry)-fee*(entry+ex)};
 const risk=-net(stop),reward=net(target);
 return {stop,target,net,risk,r:reward/risk};
}
function outcome(idx,side,math){
 for(let j=idx;j<idx+480;j++){
  const x=rows[j]; if(!x)return null;
  const stopHit=side===1?x.l<=math.stop:x.h>=math.stop;
  const tpHit=side===1?x.h>=math.target:x.l<=math.target;
  let quote,reason;
  if(stopHit){quote=side===1?Math.min(math.stop,x.o):Math.max(math.stop,x.o);reason='STOP'}
  else if(tpHit){quote=math.target;reason='TARGET'}
  else if(j===idx+479){quote=x.c;reason='TIME'}
  if(reason){const fundingPeriods=Math.floor((x.t+60000)/(4*3600000))-Math.floor(rows[idx].t/(4*3600000));return {reason,netR:math.net(quote)/math.risk,netPerUnit:math.net(quote),fundingPeriods}}
 }
}
const cut=rows[Math.floor(rows.length*2/3)].t;
for(const minutes of [30,60]){
 const b=agg(minutes);const stats={};
 const modes={current:[10,10],publishedNormalConservativeStress:[6,10],publishedBoth:[6,6]};
 for(const split of ['earlier','later']) for(const name of Object.keys(modes))stats[split+':'+name]={signals:0,admitted:0,completed:0,wins:0,stops:0,targets:0,time:0,netR:0,stressR:0,funding5bpStressR:0};
 for(let i=98;i<b.length-1;i++){
  const signal=goldBitgetSignal(b.slice(i-98,i+1));if(!signal)continue;
  const idx=(i+1)*minutes;
  const split=rows[idx].t<cut?'earlier':'later';
  const {side,atr}=signal;
  // Common 8bps adverse entry for all arms; no executable bid/ask reconstruction.
  const entry=rows[idx].o*(1+side*8/10000);
  for(const [name,[f,sf]] of Object.entries(modes)){
   const st=stats[split+':'+name];st.signals++;
   const base=quoteMath(side,entry,atr,f,8),stress=quoteMath(side,entry,atr,sf,19);
   if(base.r<1.3||stress.r<1)continue;st.admitted++;
   const a=outcome(idx,side,base),s=outcome(idx,side,stress);
   if(!a||!s)continue;st.completed++;st.wins+=a.netR>0;st.stops+=a.reason==='STOP';st.targets+=a.reason==='TARGET';st.time+=a.reason==='TIME';st.netR+=a.netR;st.stressR+=s.netR;st.funding5bpStressR+=s.netR-s.fundingPeriods*entry*.0005/stress.risk;
  }
 }
 console.log(JSON.stringify({minutes,cut:new Date(cut).toISOString(),stats},null,2))
}
