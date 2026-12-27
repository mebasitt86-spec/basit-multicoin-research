// Observational retained-forward ledger comparison only; no portfolio or risk changes.
const round=v=>Number.isFinite(v)?Number(v.toFixed(6)):null;
const parse=v=>typeof v==="number"?v:typeof v==="string"?Date.parse(v):NaN;
const ok=v=>typeof v==="number"&&Number.isFinite(v);
const policy=p=>p==="V4_TREND_RECLAIM_SHORT"||p==="V4_SWEEP_RECLAIM_SHORT";
const flags={mode:"V4_SHORT_OVERLAP_RESEARCH_ONLY",paperOnly:true,realOrders:false,createsTrades:false,changesProductionRules:false,doesNotProveProfitability:true};
function stats(a){
 const closed=a.filter(t=>t.exit!==Infinity);
 return {closed:closed.length,wins:closed.filter(t=>t.net>0).length,losses:closed.filter(t=>t.net<0).length,netUSDT:round(closed.reduce((s,t)=>s+t.net,0)),netR:round(closed.reduce((s,t)=>s+t.net/t.risk,0)),pending:a.length-closed.length};
}
export function v4PortfolioOverlapResearch(books,now=Date.now()){
 const rows=[],pairs=new Set();let unknown=0,retentionUnknown=false;
 if(!books||typeof books!=="object"||!Object.keys(books).length)return {...flags,status:"UNAVAILABLE"};
 for(const [coin,b] of Object.entries(books)){
  if(!b||!Array.isArray(b.trades)){unknown++;continue;}
  // Engine books retain at most 300 exits. A truncated ledger cannot recreate the early occupancy.
  if(b.trades.length>=300)retentionUnknown=true;
  for(const t of b.trades){
   if(t?.side==="LONG")continue;
   const entry=parse(t?.entryTime),exit=parse(t?.exitTime),net=t?.netPnl,risk=t?.plannedStopLossAtEntryUSDT;
   if(t?.side!=="SHORT"||!policy(t.signalPolicy)||t.executionSource!=="BINANCE_SPOT_BEST_BID_ASK"||!ok(entry)||!ok(exit)||entry>exit||exit>now||!ok(net)||!ok(risk)||risk<=0){unknown++;continue;}
   const key=coin+"|"+entry;
   if(pairs.has(key)){unknown++;continue;}pairs.add(key);
   rows.push({coin,entry,exit,net,risk});
  }
  const p=b.position;
  if(p&&p.side!==1){
   const entry=parse(p.entryTime);
   if(p.side!==-1||!policy(p.signalPolicy)||!ok(entry)||entry>now||pairs.has(coin+"|"+entry)){unknown++;continue;}
   pairs.add(coin+"|"+entry);rows.push({coin,entry,exit:Infinity,net:null,risk:null});
  }
 }
 rows.sort((a,b)=>a.entry-b.entry||a.coin.localeCompare(b.coin));
 // Exact simultaneous timestamps make ordering uncertain. Do not invent a first trade.
 if(rows.some((r,i)=>i&&r.entry===rows[i-1].entry))unknown++;
 const currentShorts=rows.filter(r=>r.exit===Infinity).length;
 if(unknown||retentionUnknown)return {...flags,status:"INCOMPLETE",unknown,retentionUnknown,currentShorts};
 let active=[],keptUntil=-Infinity;const solo=[],overlapping=[],kept=[],skipped=[];
 for(const r of rows){
  active=active.filter(t=>t.exit>r.entry);
  (active.length?overlapping:solo).push(r);active.push(r);
  if(r.entry>=keptUntil){kept.push(r);keptUntil=r.exit;}else skipped.push(r);
 }
 return {...flags,status:"CURRENT",unknown:0,retentionUnknown:false,currentShorts,
  nextShortWouldOverlap:currentShorts>0,actual:stats(rows),overlapping:stats(overlapping),nonOverlapping:stats(solo),
  oneAtATimeShadow:{kept:stats(kept),skipped:stats(skipped)},
  warning:"Retained saved shorts only, observed quote exits are paper estimates, not broker fills. One-at-a-time is a retrospective counterfactual, not an active cap or proof of profit. Open outcomes remain pending."};
}
