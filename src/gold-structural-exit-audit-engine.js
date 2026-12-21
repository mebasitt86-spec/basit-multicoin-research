import {frozenSwingTargetsAtClose,initialSwingTrigger,updateProtectiveStop} from "./gold-structural-exit-research.js";
// Educational gold research. Stock Learners' 7 June 2026 public two-line lesson
// inspires this explicit, conservative OHLC approximation; not the creator's exact discretionary trading.
// No broker orders, account data, or active trading ledger access.
const M=60000,D=86400000,finite=Number.isFinite;
export const GOLD_RESEARCH_SPEC=Object.freeze({symbol:"XAUUSDT",venue:"BITGET_USDT_FUTURES",timeframe:"1m",session:"UTC",riskUsd:1,
 maxTradesPerSession:3,maxFullStopsPerSession:2,maxStopPct:.002,minAfterCostR:1.3,
 targetR:2,runnerR:4,partialFraction:.8,maxHoldMinutes:120,feeBps:5,normalExecutionBps:3,stressExecutionBps:7,
 paperOnly:true,realOrders:false,qualifiedForTrading:false});
const valid=b=>b&&Number.isSafeInteger(b.t)&&b.t%M===0&&[b.o,b.h,b.l,b.c].every(finite)&&
 b.l>0&&b.h>=Math.max(b.o,b.c)&&b.l<=Math.min(b.o,b.c);
const pct=n=>Math.round(n*1e6)/1e6;
const sum=n=>pct(n.reduce((a,x)=>a+x,0));
const day=t=>Math.floor(t/D)*D;
function metrics(rows){
 const wins=rows.filter(x=>x.netR>0),loss=rows.filter(x=>x.netR<0),gain=sum(wins.map(x=>x.netR)),draw=-sum(loss.map(x=>x.netR));
 let equity=0,peak=0,dd=0;
 for(const t of rows){equity+=t.netR;peak=Math.max(peak,equity);dd=Math.max(dd,peak-equity);}
 return {trades:rows.length,wins:wins.length,losses:loss.length,netR:sum(rows.map(r=>r.netR)),profitFactor:draw>0?pct(gain/draw):null,
 expectancyR:rows.length?pct(sum(rows.map(r=>r.netR))/rows.length):null,maxDrawdownR:pct(dd)};
}
function isComplete(g){return g.length>=Math.ceil(1440*.95);}
function modeledEntry(setup,bar,exec,fee,spec){
 const s=setup.side,trigger=s===-1?setup.bar.l:setup.bar.h;
 if(!(s===-1?bar.l<trigger:bar.h>trigger))return null;
 const raw=s===-1?Math.min(bar.o,trigger):Math.max(bar.o,trigger);
 const entry=raw*(1+s*exec),stop=setup.stop??(s===-1?setup.bar.h:setup.bar.l),d=s*(entry-stop);
 if(!(d>0&&d/entry<=spec.maxStopPct))return {reason:"INVALID_OR_OVERSIZE_STOP"};
 const target=entry+s*spec.targetR*d,runner=entry+s*spec.runnerR*d;
 if(target<=0||runner<=0)return {reason:"INVALID_TARGET"};
 const stopFill=stop*(1-s*exec),targetFill=target*(1-s*exec);
 const risk=s*(entry-stopFill)+fee*(entry+stopFill),reward=s*(targetFill-entry)-fee*(entry+targetFill);
 if(!(risk>0&&reward/risk>=spec.minAfterCostR))return {reason:"INSUFFICIENT_AFTER_COST_REWARD"};
 return {side:s,entry,stop,target,runner,risk,at:bar.t,remaining:1,net:0,firstTaken:false,initialRiskDistance:d,swingTrigger:initialSwingTrigger(setup.swingLevels,s,entry,target),trailDone:false};
}
function exitLeg(p,raw,fraction,exec,fee){
 const fill=raw*(1-p.side*exec);
 p.net+=fraction*(p.side*(fill-p.entry)-fee*(p.entry+fill));p.remaining-=fraction;
}
function manage(p,b,exec,fee,spec){
 // Deliberately assume adverse stop first when intrabar order is ambiguous.
 const stopHit=p.side===1?b.l<=p.stop:b.h>=p.stop;
 if(stopHit){const raw=p.side===1?Math.min(b.o,p.stop):Math.max(b.o,p.stop);exitLeg(p,raw,p.remaining,exec,fee);return p.firstTaken?"PARTIAL_THEN_STOP":p.trailDone?"PROTECTED_STOP":"FULL_STOP";}
 const firstHit=p.side===1?b.h>=p.target:b.l<=p.target;
 if(!p.firstTaken&&firstHit){exitLeg(p,p.target,spec.partialFraction,exec,fee);p.firstTaken=true;if(p.remaining<=1e-10)return "TARGET";}
 const runnerHit=p.side===1?b.h>=p.runner:b.l<=p.runner;
 if(p.firstTaken&&runnerHit){exitLeg(p,p.runner,p.remaining,exec,fee);return "RUNNER_TARGET";}
 if(b.t-p.at>=spec.maxHoldMinutes*M){exitLeg(p,b.c,p.remaining,exec,fee);return "TIME";}
 updateProtectiveStop(p,b,fee,exec,spec.trailMode??"STATIC");
 return null;
}
export function auditDailyLiquidity(input,{executionBps=GOLD_RESEARCH_SPEC.normalExecutionBps,variant="two-line",spec=GOLD_RESEARCH_SPEC}={}){
 if(!Array.isArray(input)||input.some(b=>!valid(b)))throw Error("INVALID_1M_OHLC");
 const sorted=input.slice().sort((a,b)=>a.t-b.t);
 if(sorted.some((b,i)=>i&&b.t===sorted[i-1].t))throw Error("DUPLICATE_CANDLES");
 const swingLevels=frozenSwingTargetsAtClose(sorted);
 const groups=new Map();for(const b of sorted){const t=day(b.t);if(!groups.has(t))groups.set(t,[]);groups.get(t).push(b);}
 const sessions=[...groups].filter(([,rows])=>isComplete(rows)),cuts=Math.floor(sessions.length*.7);
 const trades=[],rejects={},inc=x=>rejects[x]=(rejects[x]??0)+1;let candidates=0,validDays=0,censored=0;
 const emaSignals=variant==="ema-zone"?emaZoneSignals(sorted):variant==="failed-breakout"?failedBreakoutSignals(sorted):variant==="daily-structure"?dailyStructureSignals(sorted):variant==="double-rejection"?doubleRejectionSignals(sorted):variant==="range-edge"?rangeEdgeSignals(sorted):variant==="impulse-pullback"?impulsePullbackSignals(sorted):null;
 const fee=spec.feeBps/10000,exec=executionBps/10000;
 for(let j=1;j<sessions.length;j++){
  const [date,rows]=sessions[j],[previous,prior]=sessions[j-1];if(date-previous>3*D)continue;
  validDays++;const high=Math.max(...prior.map(b=>b.h)),low=Math.min(...prior.map(b=>b.l));
  let position=null,pending=null,attempts=0,stops=0,hi=high,lo=low,armedHigh=false,armedLow=false,last=null;
  const closeTrade=(why,b)=>{const netR=position.net/position.risk;trades.push({day:new Date(date).toISOString().slice(0,10),entryAt:position.at,exitAt:b.t,
    side:position.side===1?"LONG":"SHORT",reason:why,netR:pct(netR),split:j<cuts?"TRAIN":"HOLDOUT"});if(why==="FULL_STOP"||why==="PROTECTED_STOP")stops++;position=null;};
  for(const b of rows){
   if(last!==null&&b.t-last!==M){
    // Unknown intrabar path across missing data: discard the affected simulated position, never invent an exit.
    pending=null;armedHigh=armedLow=false;hi=high;lo=low;
    if(position){censored++;position=null;}
   }
   last=b.t;
   if(position){const why=manage(position,b,exec,fee,spec);if(why)closeTrade(why,b);continue;}
   if(attempts>=spec.maxTradesPerSession||stops>=spec.maxFullStopsPerSession)break;
   if(pending){
    const priorSetup=pending;pending=null;
    if(b.t===priorSetup.bar.t+M){
     // Optional reclaim variant uses a confirmed return into yesterday's range on the setup, then the next-minute break.
     const proposed=modeledEntry({...priorSetup,swingLevels:swingLevels.get(priorSetup.bar.t)},b,exec,fee,spec);
     if(proposed?.reason)inc(proposed.reason);
     else if(proposed){position=proposed;attempts++;const why=manage(position,b,exec,fee,spec);if(why)closeTrade(why,b);continue;}
    }
   }
   if(emaSignals){const s=emaSignals.get(b.t);if(s){pending=typeof s==="number"?{side:s,bar:b}:{...s,bar:b};candidates++;}continue;}
   if(b.h>hi){hi=b.h;armedHigh=true;}if(b.l<lo){lo=b.l;armedLow=true;}
   if(b.c< b.o&&armedHigh&&b.h>high&&(variant==="two-line"?b.c>high:b.c<=high)){
    pending={side:-1,bar:b};armedHigh=false;candidates++;
   }else if(b.c>b.o&&armedLow&&b.l<low&&(variant==="two-line"?b.c<low:b.c>=low)){
    pending={side:1,bar:b};armedLow=false;candidates++;
   }
  }
  if(position){const b=rows.at(-1);exitLeg(position,b.c,position.remaining,exec,fee);closeTrade("SESSION_END",b);}
 }
 return {spec:{...spec,executionBps,variant},bars:sorted.length,completeSessions:sessions.length,eligibleSessions:validDays,candidates,
  excludedIncompleteSessions:groups.size-sessions.length,censoredPositions:censored,rejected:rejects,
  training:metrics(trades.filter(r=>r.split==="TRAIN")),holdout:metrics(trades.filter(r=>r.split==="HOLDOUT")),
  trades,sourceCaveat:"Synthetic one-minute OHLC, conservative stop-first, assumed fees/spread/slippage, fixed 2R/4R partial exits instead of subjective swing target; risk normalized; no funding, no real fills. UTC sessions differ from XAUUSD broker charts. No automatic promotion."};
}

// The Trade Room's public 9/15 lesson used options and 5m charts. This is our
// independent 1m-only execution adaptation for gold, gated by CLOSED 5m bias.
// The slope and wick/body cutoffs are explicit hypotheses, not claimed source rules.
export function emaZoneSignals(bars){
 const result=new Map(),alpha9=2/10,alpha15=2/16;
 let e9=null,e15=null,fast5=null,slow5=null,prior=null,prior15=[],ranges=[],n=0,n5=0,bucket=[],last=null;
 for(const b of bars){
  if(last!==null&&b.t-last!==M){e9=e15=fast5=slow5=null;prior=null;prior15=[];ranges=[];n=n5=0;bucket=[];}
  last=b.t;
  const old15=e15;e9=e9===null?b.c:e9+(b.c-e9)*alpha9;e15=e15===null?b.c:e15+(b.c-e15)*alpha15;n++;
  ranges.push(prior?Math.max(b.h-b.l,Math.abs(b.h-prior.c),Math.abs(b.l-prior.c)):b.h-b.l);if(ranges.length>14)ranges.shift();
  prior15.push(old15);if(prior15.length>3)prior15.shift();
  if(b.t%(5*M)===0)bucket=[];bucket.push(b);
  if((b.t+M)%(5*M)===0&&bucket.length===5&&bucket.every((x,i)=>x.t===bucket[0].t+i*M)){
   fast5=fast5===null?b.c:fast5+(b.c-fast5)*alpha9;slow5=slow5===null?b.c:slow5+(b.c-slow5)*alpha15;n5++;
  }
  const atr=ranges.reduce((a,x)=>a+x,0)/Math.max(1,ranges.length),range=b.h-b.l,body=Math.abs(b.c-b.o);
  if(n>=30&&n5>=20&&prior15.length===3&&prior15[0]!==null&&atr>0&&range>0){
   const slope=e15-prior15[0],sep=Math.abs(e9-e15);
   const longBias=e9>e15&&fast5>slow5&&slope>=.15*atr&&sep>=.1*atr;
   const shortBias=e9<e15&&fast5<slow5&&slope<=-.15*atr&&sep>=.1*atr;
   const bull=b.c>b.o&&(body/range>=.55||(Math.min(b.o,b.c)-b.l)/range>=.5||
     (b.o<=Math.min(e9,e15)&&b.c>Math.max(e9,e15)));
   const bear=b.c<b.o&&(body/range>=.55||(b.h-Math.max(b.o,b.c))/range>=.5||
     (b.o>=Math.max(e9,e15)&&b.c<Math.min(e9,e15)));
   if(longBias&&b.l<=Math.max(e9,e15)&&b.c>Math.max(e9,e15)&&bull)result.set(b.t,1);
   if(shortBias&&b.h>=Math.min(e9,e15)&&b.c<Math.min(e9,e15)&&bear)result.set(b.t,-1);
  }
  prior=b;
 }
 return result;
}

// The Trade Room's publicly narrated 15m failed-breakout, already closed
// 5m confirmation and M1 entry adaptation. All pivots are causal and closed.
// Window lengths/tolerances are our preregistered test assumptions.
export function failedBreakoutSignals(bars){
 const result=new Map();let groups15=[],cand15=[],cand5=[],trap=null,last=null;
 const build=arr=>({o:arr[0].o,h:Math.max(...arr.map(x=>x.h)),l:Math.min(...arr.map(x=>x.l)),c:arr.at(-1).c});
 for(const b of bars){
  if(last!==null&&b.t-last!==M){groups15=[];cand15=[];cand5=[];trap=null;}
  last=b.t;if(b.t%(15*M)===0)cand15=[];if(b.t%(5*M)===0)cand5=[];
  cand15.push(b);cand5.push(b);const closeAt=b.t+M;
  if(closeAt%(15*M)===0&&cand15.length===15&&cand15.every((x,i)=>x.t===cand15[0].t+i*M)){
   const current=build(cand15);
   if(groups15.length>=8){
    const high=Math.max(...groups15.map(x=>x.h)),low=Math.min(...groups15.map(x=>x.l));
    const short=current.h>high&&current.c<high&&current.c<current.o;
    const long=current.l<low&&current.c>low&&current.c>current.o;
    if(short!==long)trap={side:short?-1:1,level:short?high:low,at:closeAt,close:current.c,tolerance:.15*(high-low),confirmedAt:null};
   }
   groups15.push(current);if(groups15.length>8)groups15.shift();
  }
  if(trap&&closeAt-trap.at>30*M)trap=null;
  if(trap&&closeAt%(5*M)===0&&closeAt>trap.at&&cand5.length===5&&cand5.every((x,i)=>x.t===cand5[0].t+i*M)){
   const x=build(cand5);
   if(trap.side===-1&&x.c<x.o&&x.c<trap.level&&x.c<trap.close||trap.side===1&&x.c>x.o&&x.c>trap.level&&x.c>trap.close)
    trap.confirmedAt??=closeAt;
  }
  if(trap&&trap.confirmedAt!==null&&closeAt>trap.confirmedAt){
   const s=trap.side,level=trap.level,tol=trap.tolerance;
   if(s===-1&&b.h>=level-tol&&b.c<level&&b.c<b.o||s===1&&b.l<=level+tol&&b.c>level&&b.c>b.o){
    result.set(b.t,s);trap=null;
   }
  }
 }
 return result;
}

// Combined independent hypothesis: yesterday's liquidity proxy + closed 5m
// sweep/reclaim and structure break + later M1 retest. The stop is the 5m
// sweep extreme (or wider M1 extreme), never a guessed intrabar pivot.
export function dailyStructureSignals(bars){
 const result=new Map(),groups=new Map();
 for(const b of bars){const k=day(b.t);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(b);}
 const sessions=[...groups];
 for(let j=1;j<sessions.length;j++){
  const [date,rows]=sessions[j];let k=j-1;while(k>=0&&!isComplete(sessions[k][1]))k--;
  if(k<0)continue;const [priorDate,prior]=sessions[k];if(date-priorDate>3*D)continue;
  const high=Math.max(...prior.map(b=>b.h)),low=Math.min(...prior.map(b=>b.l));
  let bucket=[],prior5=null,setup=null,last=null;
  for(const b of rows){
   if(last!==null&&b.t-last!==M){bucket=[];prior5=null;setup=null;}
   last=b.t;if(b.t%(5*M)===0)bucket=[];bucket.push(b);const closeAt=b.t+M;
   if(closeAt%(5*M)===0&&bucket.length===5&&bucket.every((x,i)=>x.t===bucket[0].t+i*M)){
    const c={o:bucket[0].o,h:Math.max(...bucket.map(x=>x.h)),l:Math.min(...bucket.map(x=>x.l)),c:b.c};
    if(prior5){
     const bear=c.h>high&&c.c<high&&c.c<prior5.l&&c.c<c.o;
     const bull=c.l<low&&c.c>low&&c.c>prior5.h&&c.c>c.o;
     if(bear!==bull)setup={side:bear?-1:1,level:bear?high:low,stop:bear?c.h:c.l,tol:.15*(c.h-c.l),at:closeAt};
    }
    prior5=c;
   }
   if(setup&&closeAt-setup.at>15*M)setup=null;
   if(setup&&closeAt>setup.at){
    if(setup.side===-1&&b.h>=setup.stop||setup.side===1&&b.l<=setup.stop){setup=null;continue;}
    if(setup.side===-1&&b.h>=setup.level-setup.tol&&b.c<setup.level&&b.c<b.o||
       setup.side===1&&b.l<=setup.level+setup.tol&&b.c>setup.level&&b.c>b.o){
      result.set(b.t,{side:setup.side,stop:setup.side===-1?Math.max(setup.stop,b.h):Math.min(setup.stop,b.l)});
      setup=null;
    }
   }
  }
 }
 return result;
}

// Stock Learners' pinpoint candle psychology emphasizes sequence + level,
// not a lone named candle. Our numeric interpretation: two adjacent wick
// rejections at a prior daily extreme after directional approach; next-bar
// break and fixed stop beyond both. No inference of actual hidden order flow.
export function doubleRejectionSignals(bars){
 const result=new Map(),groups=new Map();
 for(const b of bars){const k=day(b.t);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(b);}
 const sessions=[...groups];
 const upper=x=>(x.h-Math.max(x.o,x.c))/Math.max(1e-12,x.h-x.l);
 const lower=x=>(Math.min(x.o,x.c)-x.l)/Math.max(1e-12,x.h-x.l);
 for(let j=1;j<sessions.length;j++){
  const [date,rows]=sessions[j];let k=j-1;while(k>=0&&!isComplete(sessions[k][1]))k--;
  if(k<0)continue;const [priorDate,prior]=sessions[k];if(date-priorDate>3*D)continue;
  const high=Math.max(...prior.map(b=>b.h)),low=Math.min(...prior.map(b=>b.l));
  for(let i=4;i<rows.length;i++){
   const a=rows[i-1],b=rows[i],approach=rows[i-4];
   if(rows.slice(i-4,i+1).some((x,p,arr)=>p&&x.t-arr[p-1].t!==M))continue;
   const short=a.h>=high&&b.h>=high&&upper(a)>=.4&&upper(b)>=.4&&b.c<=a.c&&approach.c<a.c;
   const long=a.l<=low&&b.l<=low&&lower(a)>=.4&&lower(b)>=.4&&b.c>=a.c&&approach.c>a.c;
   if(short!==long)result.set(b.t,{side:short?-1:1,stop:short?Math.max(a.h,b.h):Math.min(a.l,b.l)});
  }
 }
 return result;
}

// The Trade Room EP3 permits sideways scalps near range edges, not in
// the middle. Separate hypothesis; never relax the directional EMA gate.
// Closed 15m range with repeated touches + closed 5m edge rejection + M1 retest.
export function rangeEdgeSignals(bars){
 const result=new Map();let history=[],g15=[],g5=[],range=null,setup=null,last=null;
 const collect=arr=>({o:arr[0].o,h:Math.max(...arr.map(x=>x.h)),l:Math.min(...arr.map(x=>x.l)),c:arr.at(-1).c});
 for(const b of bars){
  if(last!==null&&b.t-last!==M){history=[];g15=[];g5=[];range=null;setup=null;}
  last=b.t;if(b.t%(15*M)===0)g15=[];if(b.t%(5*M)===0)g5=[];g15.push(b);g5.push(b);const end=b.t+M;
  if(end%(15*M)===0&&g15.length===15&&g15.every((x,i)=>x.t===g15[0].t+i*M)){
   history.push(collect(g15));if(history.length>8)history.shift();
   if(history.length===8){
    const high=Math.max(...history.map(x=>x.h)),low=Math.min(...history.map(x=>x.l)),width=high-low,tol=.15*width;
    const flat=width>0&&Math.abs(history.at(-1).c-history[0].o)<=.25*width;
    const touchesHigh=history.filter(x=>x.h>=high-tol).length,touchesLow=history.filter(x=>x.l<=low+tol).length;
    range=flat&&touchesHigh>=2&&touchesLow>=2?{high,low,tol,at:end}:null;
    if(!range)setup=null;
   }
  }
  if(setup&&end-setup.at>15*M)setup=null;
  if(range&&end>range.at&&end%(5*M)===0&&g5.length===5&&g5.every((x,i)=>x.t===g5[0].t+i*M)){
   const x=collect(g5);
   const short=x.h>=range.high-range.tol&&x.c<range.high&&x.c<x.o;
   const long=x.l<=range.low+range.tol&&x.c>range.low&&x.c>x.o;
   if(short!==long)setup={side:short?-1:1,level:short?range.high:range.low,tol:range.tol,stop:short?x.h:x.l,at:end};
  }
  if(setup&&end>setup.at){
   if(setup.side===-1&&b.h>setup.stop||setup.side===1&&b.l<setup.stop){setup=null;continue;}
   if(setup.side===-1&&b.h>=setup.level-setup.tol&&b.c<setup.level&&b.c<b.o||
      setup.side===1&&b.l<=setup.level+setup.tol&&b.c>setup.level&&b.c>b.o){
    result.set(b.t,{side:setup.side,stop:setup.side===-1?Math.max(b.h,setup.stop):Math.min(b.l,setup.stop)});
    setup=null;
   }
  }
 }
 return result;
}

// The Trade Room gold livestream's directional daily context, roughly
// 60% retracement and repeated rejection, represented as a causal
// approximation. Daily bias uses two earlier complete sessions; impulse
// extrema must be time-ordered over eight completed M15 candles.
export function impulsePullbackSignals(bars){
 const result=new Map(),groups=new Map();
 for(const b of bars){const k=day(b.t);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(b);}
 const sessions=[...groups];
 for(let j=2;j<sessions.length;j++){
  const [date,rows]=sessions[j];let k=j-1;while(k>=0&&!isComplete(sessions[k][1]))k--;if(k<1)continue;
  let older=k-1;while(older>=0&&!isComplete(sessions[older][1]))older--;
  if(older<0||date-sessions[k][0]>3*D)continue;
  const prev=sessions[k][1],before=sessions[older][1];
  const bothLower=Math.max(...prev.map(b=>b.h))<Math.max(...before.map(b=>b.h))&&Math.min(...prev.map(b=>b.l))<Math.min(...before.map(b=>b.l));
  const bothHigher=Math.max(...prev.map(b=>b.h))>Math.max(...before.map(b=>b.h))&&Math.min(...prev.map(b=>b.l))>Math.min(...before.map(b=>b.l));
  const side=bothLower?-1:bothHigher?1:0;if(!side)continue;
  let g15=[],g5=[],history=[],setup=null,last=null;
  const build=a=>({o:a[0].o,h:Math.max(...a.map(x=>x.h)),l:Math.min(...a.map(x=>x.l)),c:a.at(-1).c,t:a[0].t});
  for(const b of rows){
   if(last!==null&&b.t-last!==M){g15=[];g5=[];history=[];setup=null;}
   last=b.t;if(b.t%(15*M)===0)g15=[];if(b.t%(5*M)===0)g5=[];g15.push(b);g5.push(b);const end=b.t+M;
   if(end%(15*M)===0&&g15.length===15&&g15.every((x,i)=>x.t===g15[0].t+i*M)){
    history.push(build(g15));if(history.length>8)history.shift();
   }
   if(!setup&&history.length===8&&end%(5*M)===0&&g5.length===5&&g5.every((x,i)=>x.t===g5[0].t+i*M)){
    const high=Math.max(...history.map(x=>x.h)),low=Math.min(...history.map(x=>x.l)),width=high-low,x=build(g5);
    const highI=history.findIndex(z=>z.h===high),lowI=history.findIndex(z=>z.l===low);
    const impulseOK=width/x.c>=.0015&&(side===1?lowI<highI:highI<lowI);
    const z1=side===-1?low+.55*width:high-.65*width,z2=side===-1?low+.65*width:high-.55*width;
    if(impulseOK&&x.h>=z1&&x.l<=z2&&(side===-1?x.c<x.o&&x.c<z2:x.c>x.o&&x.c>z1))
     setup={side,z1,z2,stop:side===-1?Math.max(x.h,z2):Math.min(x.l,z1),at:end};
   }
   if(setup&&end-setup.at>15*M)setup=null;
   if(setup&&end>setup.at){
    if(side===-1&&b.h>setup.stop||side===1&&b.l<setup.stop){setup=null;continue;}
    if(b.h>=setup.z1&&b.l<=setup.z2&&(side===-1?b.c<b.o&&b.c<setup.z2:b.c>b.o&&b.c>setup.z1)){
     result.set(b.t,{side,stop:side===-1?Math.max(setup.stop,b.h):Math.min(setup.stop,b.l)});setup=null;
    }
   }
  }
 }
 return result;
}

