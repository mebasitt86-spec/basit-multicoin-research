// Read-only, matched comparisons of actual saved forward exits. No new trades.
const STEP=1800000, DAY=86400000;
const stamp=x=>typeof x==="number"?x:Date.parse(x);
const finite=x=>typeof x==="number"&&Number.isFinite(x);
export function recentClosed(book,now){return (book?.trades??[]).filter(t=>finite(stamp(t.exitTime))&&stamp(t.exitTime)<=now&&stamp(t.exitTime)>=now-7*DAY);}
export function auditClosedTrade(coin,t,bars,now){
 const start=stamp(t.entryTime),end=stamp(t.exitTime),side=t.side==="LONG"?1:t.side==="SHORT"?-1:0;
 const {entryPrice:e,exitPrice:x,qty:q,netPnl:p}=t;
 const base={coin,entryAt:t.entryTime,exitAt:t.exitTime,side:t.side,policy:t.signalPolicy??null,actualNet:p,exitReason:t.reason??null,exitSource:t.executionSource??null};
 if(!(side&&finite(start)&&finite(end)&&end>=start&&end<=now&&[e,x,q,p].every(finite)&&e>0&&x>0&&q>0))return {...base,state:"INVALID"};
 const first=Math.ceil(start/STEP)*STEP,last=Math.floor(end/STEP)*STEP-STEP;
 const inside=bars.filter(b=>b.time>=first&&b.time<=last&&b.time+STEP<=now).sort((a,b)=>a.time-b.time);
 const expected=Math.max(0,Math.floor((last-first)/STEP)+1);
 const complete=expected>0&&inside.length===expected&&inside.every((b,i)=>b.time===first+i*STEP&&[b.open,b.high,b.low,b.close].every(finite)&&b.low>0&&b.high>=Math.max(b.open,b.close)&&b.low<=Math.min(b.open,b.close));
 // Saved fill prices are proxies, not executable opposite-side quotes.
 const modeled=(direction,entry,bps)=>direction*q*(x-entry)-(entry+x)*q*bps/20000;
 const reverse={base:modeled(-side,e,36),stress:modeled(-side,e,58)};
 let excursion=null,delayed=null;
 if(complete){
  const hi=Math.max(...inside.map(b=>b.high)),lo=Math.min(...inside.map(b=>b.low));
  excursion={favorablePct:Math.max(0,side===1?(hi-e)/e:(e-lo)/e)*100,adversePct:Math.max(0,side===1?(e-lo)/e:(hi-e)/e)*100,bars:inside.length};
  const delayedEntry=inside[0].open;
  delayed={entryAt:new Date(first).toISOString(),entryPrice:delayedEntry,base:modeled(side,delayedEntry,36),stress:modeled(side,delayedEntry,58)};
 }
 return {...base,state:"VALID",reverse,delayed,excursion,barCoverage:complete?"COMPLETE_INTERIOR_ONLY":expected?"MISSING_INTERIOR":"NO_FULL_INTERIOR_BAR"};
}
export function auditClosedCoin(coin,book,bars,now){return recentClosed(book,now).map(t=>auditClosedTrade(coin,t,bars,now));}
export function summarizeClosedReview(rows,now){
 const valid=rows.filter(r=>r.state==="VALID");
 const pair=(group,key)=>{const a=group.filter(r=>r[key]);return {n:a.length,actual:a.reduce((s,r)=>s+r.actualNet,0),base:a.reduce((s,r)=>s+r[key].base,0),stress:a.reduce((s,r)=>s+r[key].stress,0)};};
 const cohorts=g=>({n:g.length,net:g.reduce((s,r)=>s+r.actualNet,0),reverse:pair(g,"reverse"),delayed:pair(g,"delayed"),excursionCount:g.filter(r=>r.excursion).length});
 return {mode:"V4_SAVED_TRADE_MATCHED_REVIEW",asOf:new Date(now).toISOString(),actual:cohorts(valid),losses:cohorts(valid.filter(r=>r.actualNet<0)),wins:cohorts(valid.filter(r=>r.actualNet>=0)),invalid:rows.length-valid.length,rows:valid.sort((a,b)=>stamp(b.exitAt)-stamp(a.exitAt)).slice(0,50),realOrders:false,tradeLedgerModified:false,automaticPromotion:false,warning:"Counterfactual same exit time and quantity, saved fill proxies, 36/58 bps modeled round trip; no counterfactual stop/target execution, borrow, funding or depth. Interior completed candles only, excursions exclude partial bars. Loss-only comparison is selection biased; compare all trades."};
}
