// Fixed prospective hypotheses, isolated from actual paper accounts.
import {mkdir,readFile,writeFile,rename} from "node:fs/promises";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {ema,atr} from "./indicators.js";
import {sizeObservedPaperPosition} from "./forward-risk.js";
import {evaluatePaperEntryQuality} from "./entry-quality.js";
const profile=(coin,tf,venue)=>Object.freeze({coin,tf,venue,id:venue+"_"+coin+"_"+tf,step:tf==="5m"?300000:900000,horizon:tf==="5m"?24:16});
export const FAST_PROFILES=Object.freeze([...["BTC","ETH","SOL","DOGE"].map(c=>profile(c,"5m","BINANCE_SPOT")),...["BTC","SOL","NIGHT","LTC","ETC","FIL"].map(c=>profile(c,"15m","BINANCE_SPOT")),profile("XAU","15m","BITGET"),profile("XAG","15m","BITGET")]);
// Separate research namespace: longer crypto swings and venue-native metals retests.
// Fixed UTC reference range for gold; not an exchange calendar or DST session claim.
const ext=(coin,tf,venue,family)=>Object.freeze({coin,tf,venue,family,id:venue+"_"+coin+"_"+tf+"_"+family,step:{"15m":900000,"30m":1800000,"1h":3600000,"4h":14400000}[tf],horizon:tf==="4h"?8:tf==="1h"?12:16});
export const EXTENDED_PROFILES=Object.freeze([...
 ["BTC","ETH","SOL","NIGHT","ETC","FIL"].map(c=>ext(c,"1h","BINANCE_SPOT","SWING_RETEST")),...
 ["BTC","ETH","SOL"].map(c=>ext(c,"4h","BINANCE_SPOT","SWING_RETEST")),
 ext("XAU","30m","BITGET","GOLD_RANGE_RETEST"),ext("XAG","15m","BITGET","SILVER_IMPULSE_RETEST")]);
export const STRUCTURAL_PROFILES=Object.freeze([
 ...["BTC","ETH","SOL","NIGHT","FIL","LTC"].map(c=>ext(c,"15m","BINANCE_SPOT","STRUCTURAL_SWEEP")),
 ext("BTC","1h","BINANCE_SPOT","STRUCTURAL_SWEEP"),ext("XAU","1h","BITGET","STRUCTURAL_SWEEP"),ext("XAG","30m","BITGET","STRUCTURAL_SWEEP")]);
const finite=Number.isFinite,expected=(p,now)=>Math.floor(now/p.step)*p.step-p.step;
export function validateFastBars(p,b,now){
 if(!Array.isArray(b)||b.length<80||b.at(-1).time!==expected(p,now)||b.some((x,i)=>!Number.isSafeInteger(x.time)||x.time%p.step!==0||(i&&x.time-b[i-1].time!==p.step)||![x.open,x.high,x.low,x.close].every(v=>finite(v)&&v>0)||!finite(x.volume)||x.volume<0||x.high<Math.max(x.open,x.close,x.low)||x.low>Math.min(x.open,x.close,x.high)))throw Error("FAST_STALE_OR_INVALID_CANDLES");
}
export async function fetchFastBars(p,now,fetcher=fetch){
 if(!FAST_PROFILES.includes(p)&&!EXTENDED_PROFILES.includes(p)&&!STRUCTURAL_PROFILES.includes(p))throw Error("UNAPPROVED_FAST_PROFILE");
 const metal=p.venue==="BITGET",u=new URL(metal?"https://api.bitget.com/api/v3/market/candles":"https://data-api.binance.vision/api/v3/klines");
 const args=metal?{category:"USDT-FUTURES",symbol:p.coin+"USDT",interval:{"1h":"1H","4h":"4H"}[p.tf]??p.tf,type:"market",limit:100}:{symbol:p.coin+"USDT",interval:p.tf,limit:200,endTime:expected(p,now)+p.step-1};
 for(const [k,v] of Object.entries(args))u.searchParams.set(k,String(v));
 const r=await fetcher(u,{signal:AbortSignal.timeout(10000),headers:{Accept:"application/json"}});if(!r.ok)throw Error("FAST_HTTP_"+r.status);
 const j=await r.json(),rows=metal?j?.code==="00000"?j.data:null:j;
 if(!Array.isArray(rows))throw Error("FAST_INVALID_RESPONSE");
 const b=rows.map(x=>({time:+x[0],open:+x[1],high:+x[2],low:+x[3],close:+x[4],volume:+x[5],...(!metal&&x[9]!=null&&x[9]!==""&&Number.isFinite(+x[9])&&+x[9]>=0&&+x[9]<=+x[5]?{takerBuyVolume:+x[9]}:{})})).filter(x=>x.time+p.step<=now).sort((a,b)=>a.time-b.time);
 validateFastBars(p,b,now);return b;
}
// One fixed rule per setup; no parameter search or automatic promotion.
export function fastSignals(p,b){
 if(p.family==="STRUCTURAL_SWEEP")return structuralSignals(p,b);
 if(p.family)return extendedSignals(p,b);
 const i=b.length-1,x=b[i],prev=b[i-1],a=atr(b,14)[i],f=ema(b.map(x=>x.close),20),s=ema(b.map(x=>x.close),50);
 if(![a,f[i],s[i],s[i-4]].every(finite)||a<=0)return {reason:"INVALID_INDICATOR",signals:[]};
 if(a/x.close<.0005||a/x.close>.035||x.high-x.low>3*a)return {reason:"VOLATILITY_GATE",signals:[]};
 const hist=b.slice(i-12,i),hi=Math.max(...hist.map(x=>x.high)),lo=Math.min(...hist.map(x=>x.low)),mean=hist.reduce((n,x)=>n+x.volume,0)/hist.length,vr=mean>0?x.volume/mean:0;
 const out=[],add=(policy,side)=>out.push({policy,side,atr:a});
 // Prior completed 12-bar liquidity levels. Reclaim must close inside range.
 if(x.low<lo-.05*a&&x.close>lo+.05*a&&x.close>x.open)add("LIQUIDITY_SWEEP",1);
 if(x.high>hi+.05*a&&x.close<hi-.05*a&&x.close<x.open)add("LIQUIDITY_SWEEP",-1);
 // Directional momentum must agree with slow trend. Volume is venue-native.
 if(p.coin!=="XAG"&&vr>=1.3&&f[i]>s[i]&&s[i]>s[i-4]&&x.close>hi+.02*a&&x.close>x.open)add("MOMENTUM",1);
 if(p.coin!=="XAG"&&vr>=1.3&&f[i]<s[i]&&s[i]<s[i-4]&&x.close<lo-.02*a&&x.close<x.open)add("MOMENTUM",-1);
 return {reason:out.length?"SIGNAL":"NO_SETUP",signals:out};
}
// No entry on the breakout candle. The next completed bar must hold the level.
export function extendedSignals(p,b){
 const i=b.length-1,x=b[i],prev=b[i-1],a=atr(b,14)[i-2],f=ema(b.map(t=>t.close),20),s=ema(b.map(t=>t.close),50);
 const none=reason=>({reason,signals:[]});
 if(i<79||!finite(a)||a<=0||a/x.close<.0005||a/x.close>.035||[prev,x].some(t=>t.high-t.low>3*a))return none("VOLATILITY_GATE");
 let hist=b.slice(i-22,i-1);
 if(p.family==="GOLD_RANGE_RETEST"){
  const day=Math.floor(x.time/86400000)*86400000,hr=(x.time-day)/3600000;
  if(hr<7.5||hr>=17)return none("OUTSIDE_UTC_REFERENCE_WINDOW");
  hist=b.filter(t=>t.time>=day&&t.time<day+7*3600000);
  if(hist.length!==14||prev.time<day+7*3600000)return none("REFERENCE_RANGE_UNAVAILABLE");
 }
 const hi=Math.max(...hist.map(t=>t.high)),lo=Math.min(...hist.map(t=>t.low));
 const avg=b.slice(i-21,i-1).reduce((n,t)=>n+t.volume,0)/20;
 if(!(avg>0&&prev.volume>=1.2*avg&&prev.volume<=4*avg&&x.volume>=.5*avg))return none("VOLUME_GATE");
 const up=p.family==="GOLD_RANGE_RETEST"||f[i]>s[i]&&s[i]>s[i-3],down=p.family==="GOLD_RANGE_RETEST"||f[i]<s[i]&&s[i]<s[i-3];
 const long=up&&prev.close>hi+.05*a&&prev.close>prev.open&&x.low<=hi+.25*a&&x.low>=hi-.4*a&&x.close>hi+.05*a&&x.close>x.open&&x.close<=hi+1.2*a;
 const short=down&&prev.close<lo-.05*a&&prev.close<prev.open&&x.high>=lo-.25*a&&x.high<=lo+.4*a&&x.close<lo-.05*a&&x.close<x.open&&x.close>=lo-1.2*a;
 if(!long&&!short)return none("WAIT_BREAKOUT_RETEST");
 return {reason:"SIGNAL",signals:[{policy:"MOMENTUM",side:long?1:-1,atr:a}]};
}
// Sweep a prior 20-bar range, then retest its boundary. Use the opposite
// edge as the target rather than an arbitrary multiple of ATR.
export function structuralSignals(p,b){
 const i=b.length-1,x=b[i],sw=b[i-1],a=atr(b,14)[i-2];
 const none=reason=>({reason,signals:[]});
 if(i<79||!(a>0)||a/x.close<.0005||a/x.close>.035||[sw,x].some(t=>t.high-t.low>3*a))return none("VOLATILITY_GATE");
 const hist=b.slice(i-21,i-1),lo=Math.min(...hist.map(t=>t.low)),hi=Math.max(...hist.map(t=>t.high));
 const avg=hist.reduce((n,t)=>n+t.volume,0)/hist.length;
 if(!(avg>0&&sw.volume>=avg&&sw.volume<=4*avg&&x.volume>=.5*avg))return none("VOLUME_GATE");
 const long=sw.low<lo-.05*a&&sw.close>lo+.05*a&&x.low<=lo+.25*a&&x.low>=lo-.35*a&&x.close>lo+.05*a&&x.close>x.open;
 const short=sw.high>hi+.05*a&&sw.close<hi-.05*a&&x.high>=hi-.25*a&&x.high<=hi+.35*a&&x.close<hi-.05*a&&x.close<x.open;
 if(!long&&!short)return none("WAIT_RANGE_RETEST");
 if(long&&short)return none("AMBIGUOUS_RANGE");
 const side=long?1:-1,stop=long?Math.min(sw.low,x.low)-.15*a:Math.max(sw.high,x.high)+.15*a,target=long?hi:lo;
 if(side*(x.close-stop)<.65*a||side*(x.close-stop)>2.5*a||side*(target-x.close)<=0)return none("STRUCTURE_DISTANCE");
 return {reason:"SIGNAL",signals:[{policy:"MOMENTUM",side,atr:a,structuralStop:stop,structuralTarget:target,referenceClose:x.close,flow:!Number.isFinite(x.takerBuyVolume)||!(x.volume>0)?null:{takerBuyFraction:x.takerBuyVolume/x.volume,netAggressorVolume:2*x.takerBuyVolume-x.volume}}]};
}
const policies=["LIQUIDITY_SWEEP","MOMENTUM"],metric=()=>({n:0,wins:0,losses:0,net:0,gain:0,loss:0,peak:0,drawdown:0}),cohort=()=>({signals:0,busy:0,rejected:0,unavailable:0,pending:null,base:metric(),stress:metric()}),row=()=>({last:null,windows:0,missed:0,gates:{},cohorts:Object.fromEntries(policies.map(p=>[p,cohort()]))});
export function fastOutcome(p,s,b,stress=false){
 const ix=b.findIndex(x=>x.time===s.signalAt+p.step);if(ix<0)return {state:b[0].time>s.signalAt+p.step?"UNAVAILABLE":"PENDING"};
 const side=s.side,slipBps=stress?19:8,slip=slipBps/10000,fee=.001,entry=b[ix].open*(1+side*slip),structural=p.family==="STRUCTURAL_SWEEP",stop=structural?s.structuralStop:entry-side*1.7*s.atr,target=structural?s.structuralTarget:entry+side*3.1*s.atr,dist=structural?side*(entry-stop):1.7*s.atr,reward=structural?side*(target-entry):3.1*s.atr;
 const size=sizeObservedPaperPosition({side,entry,stopDistance:dist,equity:1000,riskPct:.05,maxExposurePct:2,feeBps:10,slippageBps:slipBps});
 const details={entry,stop,target,atrPct:100*s.atr/entry,feeBpsPerSide:10,slippageBpsPerSide:slipBps,observedSpreadBps:null,minimumNetR:1.3,notionalUSDT:size?.notional??null,quantity:size?.qty??null,plannedStopLossUSDT:size?.plannedStopLossAtEntryUSDT??null,entryFeeUSDT:size?.entryFee??null};
 if(!size||!(stop>0&&target>0&&dist>0&&reward>0))return {state:"REJECTED",reason:"SIZE_OR_LEVEL",diagnostic:{...details,reason:!(stop>0&&target>0&&dist>0&&reward>0)?"INVALID_STOP_OR_TARGET":"POSITION_SIZING_REJECTED"}};
 const q=evaluatePaperEntryQuality({side,entry,qty:size.qty,entryFee:size.entryFee,referenceDistance:reward,plannedStopLossAtEntryUSDT:size.plannedStopLossAtEntryUSDT,feeBps:10,slippageBps:slipBps,referenceKind:"FIXED_TARGET"});
 if(!q.eligible||q.referenceRewardRisk<1.3)return {state:"REJECTED",reason:"COST_ADJUSTED_R",diagnostic:{...details,reason:!q.eligible?q.reason:"NET_REFERENCE_R_BELOW_1_3",netReferenceRewardUSDT:q.modeledNetRewardUSDT??null,netReferenceR:q.referenceRewardRisk??null,modeledExitFeeUSDT:q.modeledExitFee??null}};
 for(let j=ix;j<Math.min(ix+p.horizon,b.length);j++){
  const x=b[j];let ref,reason;
  if(side===1?x.low<=stop:x.high>=stop){ref=side===1?Math.min(stop,x.open):Math.max(stop,x.open);reason="STOP";}
  else if(side===1?x.high>=target:x.low<=target){ref=target;reason="TARGET";}
  else if(j===ix+p.horizon-1){ref=x.close;reason="TIME";}
  if(reason){const exit=ref*(1-side*slip),net=side*size.qty*(exit-entry)-size.entryFee-size.qty*exit*fee;return {state:"RESOLVED",net,reason};}
 }
 return {state:"PENDING"};
}
const account=(m,x)=>{m.n++;m.net+=x.net;if(x.net>0){m.wins++;m.gain+=x.net;}if(x.net<0){m.losses++;m.loss-=x.net;}m.peak=Math.max(m.peak,m.net);m.drawdown=Math.max(m.drawdown,m.peak-m.net);};
const bump=(r,k)=>r.gates[k]=(r.gates[k]??0)+1;
// Diagnostics only: aggregate rejection and matched-outcome rules stay unchanged.
// Older completed rejections have no retained detail; never reconstruct their causes.
function recordRejection(c,s){
 const d=c.rejectionDiagnostics??={detailedPairs:0,base:{},stress:{},recent:[]};
 d.detailedPairs++;
 const pair={signalAt:s.signalAt,side:s.side};
 for(const leg of ["base","stress"]){
  const x=s[leg];
  if(x.state!=="REJECTED"){pair[leg]={state:x.state};continue;}
  const reason=x.diagnostic?.reason??"UNKNOWN_LEGACY_REASON";
  d[leg][reason]=(d[leg][reason]??0)+1;
  pair[leg]={state:x.state,...(x.diagnostic??{}),reason};
 }
 d.recent.push(pair);
 if(d.recent.length>10)d.recent.splice(0,d.recent.length-10);
}
const rejectionReport=c=>({legacyUnclassified:Math.max(0,c.rejected-(c.rejectionDiagnostics?.detailedPairs??0)),detailedPairs:c.rejectionDiagnostics?.detailedPairs??0,base:c.rejectionDiagnostics?.base??{},stress:c.rejectionDiagnostics?.stress??{},recent:c.rejectionDiagnostics?.recent??[]});
export function advanceFast(p,r,b,now,model=fastSignals){
 validateFastBars(p,b,now);const latest=b.at(-1).time;
 if(r.last===null){r.last=latest;return;}if(latest<=r.last)return;
 r.missed+=Math.max(0,(latest-r.last)/p.step-1);r.last=latest;r.windows++;
 for(const c of Object.values(r.cohorts)){if(!c.pending)continue;const s=c.pending;for(const k of ["base","stress"])if(!s[k]){const x=fastOutcome(p,s,b,k==="stress");if(x.state!=="PENDING")s[k]=x;}
 if(s.base&&s.stress){if(s.base.state==="RESOLVED"&&s.stress.state==="RESOLVED"){account(c.base,s.base);account(c.stress,s.stress);}else if([s.base,s.stress].some(x=>x.state==="UNAVAILABLE"))c.unavailable++;else {c.rejected++;bump(r,"COST_OR_SIZE_REJECTED");recordRejection(c,s);}c.pending=null;}}
 const x=model(p,b);bump(r,x.reason);
 for(const s of x.signals){if(!policies.includes(s.policy)||![-1,1].includes(s.side)||!finite(s.atr)||s.atr<=0)continue;
 const c=r.cohorts[s.policy];c.signals++;if(c.pending){c.busy++;continue;}
 if(now-latest-p.step>Math.min(90000,p.step/2)){bump(r,"LATE_OBSERVATION");continue;}
 c.pending={...s,signalAt:latest,observedAt:now};}
}
const validMetric=m=>m&&["n","wins","losses","net","gain","loss","peak","drawdown"].every(k=>finite(m[k]))&&Number.isSafeInteger(m.n)&&m.n>=0&&m.wins+m.losses<=m.n;
export class FastResearch{
 constructor(dir,{clock=Date.now,fetcher=fetch,extended=false,structural=false}={}){this.dir=dir;this.profiles=structural?STRUCTURAL_PROFILES:extended?EXTENDED_PROFILES:FAST_PROFILES;this.extended=extended;this.structural=structural;this.mode=structural?"STRUCTURAL_COST_RESEARCH_ONLY":extended?"EXTENDED_SWING_RESEARCH_ONLY":"FAST_MARKET_RESEARCH_ONLY";this.file=join(dir,structural?"structural-cost-research.json":extended?"extended-swing-research-v1.json":"fast-market-research-v1.json");this.clock=clock;this.fetcher=fetcher;this.state=null;this.errors={};this.busy=false;}
 async init(){await mkdir(this.dir,{recursive:true});try{this.state=JSON.parse(await readFile(this.file,"utf8"));}catch(e){if(e.code!=="ENOENT")throw e;this.state={version:1,mode:this.mode,startedAt:new Date(this.clock()).toISOString(),rows:Object.fromEntries(this.profiles.map(p=>[p.id,row()]))};}
 const d=this.state;if(d.version!==1||d.mode!==(this.mode)||!this.profiles.every(p=>{const r=d.rows?.[p.id];return r&&(r.last===null||Number.isSafeInteger(r.last))&&r.gates&&["windows","missed"].every(k=>Number.isSafeInteger(r[k])&&r[k]>=0)&&policies.every(k=>{const c=r.cohorts?.[k];return c&&["signals","busy","rejected","unavailable"].every(k=>Number.isSafeInteger(c[k])&&c[k]>=0)&&validMetric(c.base)&&validMetric(c.stress)&&c.base.n===c.stress.n;});}))throw Error("INVALID_FAST_RESEARCH_STATE");return this;}
 async scan(){if(this.busy||!this.state)return;this.busy=true;try{const now=this.clock(),next=structuredClone(this.state),due=this.profiles.filter(p=>next.rows[p.id].last!==expected(p,now));if(!due.length)return;
 for(let i=0;i<due.length;i+=3)await Promise.all(due.slice(i,i+3).map(async p=>{try{const b=await fetchFastBars(p,now,this.fetcher),r=structuredClone(next.rows[p.id]);advanceFast(p,r,b,this.clock());next.rows[p.id]=r;delete this.errors[p.id];}catch(e){this.errors[p.id]=String(e?.message??e).slice(0,120);}}));
 const tmp=this.file+"."+randomUUID()+".tmp";await writeFile(tmp,JSON.stringify(next),{mode:0o600});await rename(tmp,this.file);this.state=next;}finally{this.busy=false;}}
 report(now=this.clock()){const rows=this.profiles.map(p=>{const r=this.state?.rows[p.id]??row();return {id:p.id,coin:p.coin,tf:p.tf,venue:p.venue,family:p.family??null,state:this.errors[p.id]?"ERROR":r.last===expected(p,now)?"CURRENT":"LAGGING",error:this.errors[p.id]??null,windows:r.windows,missed:r.missed,gates:r.gates,cohorts:Object.entries(r.cohorts).filter(([k])=>p.family?k==="MOMENTUM":p.coin!=="XAG"||k==="LIQUIDITY_SWEEP").map(([policy,c])=>({policy:p.family??policy,signals:c.signals,busy:c.busy,rejected:c.rejected,unavailable:c.unavailable,pending:!!c.pending,base:c.base,stress:c.stress,rejectionDiagnostics:rejectionReport(c),qualified:false}))};});return {mode:this.mode,asOf:new Date(now).toISOString(),profiles:rows.length,current:rows.filter(r=>r.state==="CURRENT").length,signals:rows.reduce((n,r)=>n+r.cohorts.reduce((s,c)=>s+c.signals,0),0),rows,realOrders:false,paperEntriesCreated:false,automaticPromotion:false,warning:this.structural?"Independent next-open reference (not latency-adjusted); structural sweep/retest research: prior range opposite edge target and sweep-extreme stop; 36/58 bps modeled costs, same net R floor, no real fills or funding.":this.extended?"Separate swing and metals retest hypotheses. 12/32 hour crypto horizons, 4/8 hour metals horizons; 36/58 bps modeled costs, no executable fills or funding. Gold uses a fixed UTC reference window, not a DST-adjusted exchange session.":"Separate prospective hypothetical next-open reference only (open can precede actual signal observation). Fixed 2h/4h horizons, 36/58 bps modeled costs, no depth, borrow, funding or portfolio simulation."};}
}

// Keep complete evidence in the authenticated API, not oversized log lines.
export function compactFastResearchReport(r){return {...r,rows:r.rows.map(x=>({...x,cohorts:x.cohorts.map(c=>({...c,rejectionDiagnostics:{...c.rejectionDiagnostics,recent:[]}}))}))};}
