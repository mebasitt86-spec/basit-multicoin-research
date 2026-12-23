import fs from 'node:fs';
import assert from 'node:assert/strict';
const {goldBitgetSignal}=await import(process.env.GOLD_SIGNAL_MODULE || new URL('../../src/bitget-gold-paper.js', import.meta.url).href);
const {sizeObservedPaperPosition}=await import(process.env.GOLD_RISK_MODULE || new URL('../../src/forward-risk.js', import.meta.url).href);
const rows=JSON.parse(fs.readFileSync(process.argv[2],'utf8')).rows;
const STEP=60000, HORIZON=480, WINDOW=15, FEE=10, ENTRY_SLIP=8;
for(let i=0;i<rows.length;i++){const x=rows[i];assert.ok([x.o,x.h,x.l,x.c].every(v=>Number.isFinite(v)&&v>0));assert.ok(x.l<=Math.min(x.o,x.c)&&x.h>=Math.max(x.o,x.c));if(i)assert.equal(x.t-rows[i-1].t,STEP)}
const cut=Date.parse('2026-12-14T00:00:00Z');
function agg(m){const b=[];for(let i=0;i+m<=rows.length;i+=m){const a=rows.slice(i,i+m);assert.equal(a[0].t%(m*STEP),0);b.push({time:a[0].t,open:a[0].o,high:Math.max(...a.map(v=>v.h)),low:Math.min(...a.map(v=>v.l)),close:a.at(-1).c})}return b}
function geometry(side,entry,stop,target){
 const dist=side*(entry-stop), rewardDist=side*(target-entry);
 if(!(dist>0&&rewardDist>0))return null;
 const size=sizeObservedPaperPosition({side,entry,stopDistance:dist,equity:1000,riskPct:.1,maxExposurePct:5,feeBps:FEE,slippageBps:8});
 if(!size)return null;
 const qty=Math.floor((size.qty+1e-10)/.01)*.01;
 if(qty<.01||qty*entry<5||qty*entry>size.maxExposureUSDT||qty*size.stopLossPerUnit>size.effectiveRiskBudgetUSDT+1e-8)return null;
 const net=(quote,bps)=>{const exit=quote*(1-side*bps/1e4);return qty*(side*(exit-entry)-FEE/1e4*(entry+exit))};
 const risk=-net(stop,8), srisk=-net(stop,19);
 const r=net(target,8)/risk,sr=net(target,19)/srisk;
 if(![risk,srisk,r,sr].every(Number.isFinite)||risk<=0||srisk<=0)return null;
 return{side,entry,stop,target,r,sr,risk,srisk,qty,net,eligible:r>=1.3&&sr>=1};
}
function simulate(idx,g){
 let quote,reason,j;
 for(j=idx;j<idx+HORIZON;j++){
  const x=rows[j];if(!x)return null;
  if(g.side===1?x.l<=g.stop:x.h>=g.stop){quote=g.side===1?Math.min(g.stop,x.o):Math.max(g.stop,x.o);reason='STOP';break}
  if(g.side===1?x.h>=g.target:x.l<=g.target){quote=g.target;reason='TARGET';break}
  if(j===idx+HORIZON-1){quote=x.c;reason='TIME';break}
 }
 const fundingPeriods=Math.floor((rows[j].t+STEP)/14400000)-Math.floor(rows[idx].t/14400000);
 return{reason,net:g.net(quote,8),stress:g.net(quote,19),netR:g.net(quote,8)/g.risk,stressR:g.net(quote,19)/g.srisk,funding5bpStressR:(g.net(quote,19)-fundingPeriods*g.qty*g.entry*.0005)/g.srisk,exitAt:rows[j].t+STEP};
}
function priceEntry(i,side){return rows[i].o*(1+side*ENTRY_SLIP/1e4)}
function findEntry(idx,sig,mode){
 const a=priceEntry(idx,sig.side),stop=a-sig.side*1.7*sig.atr,target=a+sig.side*3.1*sig.atr;
 // The initial next-minute open is proxy for the first observed market quote, not a fill.
 // Original stop/target fixed at that observation, including original adverse entry slip.
 const initial=geometry(sig.side,a,stop,target);
 if(initial?.eligible)return{idx,g:initial,reason:'IMMEDIATE'};
 if(mode==='baseline')return{reason:'BASELINE_DENIED'};
 for(let j=idx+1;j<=idx+WINDOW;j++){
  const x=rows[j-1],curr=rows[j];if(!curr)return{reason:'CENSORED'};
  // Invalidation or consumed target at any completed prior minute cancels the idea.
  if(sig.side===1?x.l<=stop||x.h>=target:x.h>=stop||x.l<=target)return{reason:'ANCHOR_TOUCHED_BEFORE_ENTRY'};
  // Never enter beyond a gap through the frozen anchors.
  if(sig.side*(curr.o-stop)<=0||sig.side*(target-curr.o)<=0)return{reason:'ANCHOR_GAP'};
  const p=priceEntry(j,sig.side),g=geometry(sig.side,p,stop,target);
  if(!g?.eligible||sig.side*(p-a)>=0)continue;
  if(mode==='confirmedPullback'&&sig.side*(x.c-x.o)<=0)continue;
  return{idx:j,g,reason:'RECOVERED'};
 }
 return{reason:'WINDOW_EXPIRED'};
}
function blank(){return{signals:0,admitted:0,immediate:0,recovered:0,completed:0,win:0,stressWin:0,stop:0,target:0,time:0,net:0,stress:0,netR:0,stressR:0,funding5bpStressR:0,reasons:{}}}
const output=[];
for(const m of [30,60]){
 const b=agg(m), stats={}, records=[];
 const modes=['baseline','priceOnly','confirmedPullback'];
 for(const split of ['earlier','later'])for(const mode of modes)stats[split+':'+mode]=blank();
 for(let i=98;i<b.length-1;i++){
  const sig=goldBitgetSignal(b.slice(i-98,i+1));if(!sig)continue;
  const idx=(i+1)*m, at=rows[idx].t, split=at<cut?'earlier':'later';
  // Whole maximum entry+hold interval must be observable within each split.
  const splitEnd=split==='earlier'?cut:rows.at(-1).t+STEP;
  if(at+(WINDOW+HORIZON)*STEP>splitEnd)continue;
  for(const mode of modes){
   const st=stats[split+':'+mode];st.signals++;
   const e=findEntry(idx,sig,mode);
   st.reasons[e.reason]=(st.reasons[e.reason]??0)+1;
   if(!e.g)continue;
   st.admitted++;st.immediate+=e.reason==='IMMEDIATE';st.recovered+=e.reason==='RECOVERED';
   const r=simulate(e.idx,e.g);if(!r)continue;
   st.completed++;st.win+=r.net>0;st.stressWin+=r.stress>0;st.stop+=r.reason==='STOP';st.target+=r.reason==='TARGET';st.time+=r.reason==='TIME';
   for(const k of ['net','stress','netR','stressR','funding5bpStressR'])st[k]+=r[k];
   records.push({m,mode,split,at,policy:sig.policy,side:sig.side,entryAt:rows[e.idx].t,entryDelayMinutes:e.idx-idx,reason:e.reason,entry:e.g.entry,stop:e.g.stop,target:e.g.target,netReferenceR:e.g.r,stressReferenceR:e.g.sr,qty:e.g.qty,...r});
  }
 }
 output.push({m,stats,records});
}
console.log(JSON.stringify(output,null,2));
