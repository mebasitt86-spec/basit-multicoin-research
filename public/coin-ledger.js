/* One selected coin, many ISOLATED saved paper accounts. All reads only.
 * Historical research, retained paper exits and fresh indicative unrealized
 * returns are never silently added together or presented as broker fills. */
(()=>{
"use strict";
const $=id=>document.getElementById(id);
const esc=x=>String(x??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const money=(n,d=2)=>Number.isFinite(n)?n.toLocaleString(undefined,{minimumFractionDigits:d,maximumFractionDigits:d}):"—";
const signed=n=>Number.isFinite(n)?(n>0?"+":"")+money(n,2)+" USDT":"NOT VERIFIED";
const px=v=>Number.isFinite(v)?v.toLocaleString(undefined,{maximumFractionDigits:v<.01?10:v<1?7:5}):"—";
const fresh=(v,age=45000)=>{
 const t=typeof v==="number"?v:Date.parse(v??"");
 return Number.isFinite(t)&&t>0&&t<=Date.now()&&Date.now()-t<=age;
};
// The quote-age field was measured AT SERVER SNAPSHOT, not when the browser
// renders. Add elapsed wall-clock age; a 1.4s-old snapshot containing a
// 1.2s-old quote is NOT an executable quote now.
function quoteFreshAtDisplay(asOf,quoteAgeMs,maxAgeMs=1500){
 const snapshot=typeof asOf==="number"?asOf:Date.parse(asOf??"");
 const elapsed=Date.now()-snapshot;
 return Number.isFinite(snapshot)&&snapshot>0&&elapsed>=0&&
  Number.isFinite(quoteAgeMs)&&quoteAgeMs>=0&&
  elapsed+quoteAgeMs<=maxAgeMs;
}
const statusName={baseline:"Original paper",challenger:"Challenger paper",
 sui_volume_4h:"SUI active 4H forward paper",
 night_volume_4h:"NIGHT experimental 4H forward paper",
 metals_futures_paper:"Independent Futures paper",
 selective_v3_forward:"V3 selective reversal · separate paper"};
const label=e=>statusName[e]??e.replaceAll("_"," ");
const valid=v=>v!==null&&v!==undefined&&Number.isFinite(v);
const date=v=>{const ms=typeof v==="number"?v:Date.parse(v??"");
 return Number.isFinite(ms)&&ms>0?new Date(ms).toISOString().replace("T"," ").slice(0,16)+" UTC":"UNVERIFIED";};
let active=null,fetcher=null,navigate=null,selectAsset=null,currentModel=null,selectedEngine="all",
 latest=new Map(),inflight=new Map(),historical={SUI:null,NIGHT:null};
let coverage={data:null,loadedAt:0,error:null},coveragePromise=null;
let initialized=false,sessionRevision=0;
function showStatus(){
 const d=latest.get(active),labelEl=$("coinLedgerUpdated");
 if(labelEl)labelEl.textContent=d?.error?
  "HISTORY REFRESH FAILED · "+(d.loadedAt?
   "last saved records "+new Date(d.loadedAt).toLocaleTimeString():"NOT AVAILABLE"):
  d?.loadedAt?"Saved records checked "+new Date(d.loadedAt).toLocaleTimeString():
  "LOADING HISTORY";
 const title=$("coinLedgerHeading"),tableTitle=$("coinLedgerRecordsTitle");
 if(title)title.textContent=active+" · Realized & open paper P&L";
 if(tableTitle)tableTitle.textContent=active+" · Complete saved trade history";
}
function openState(){
 const rows=[],source=currentModel?.paperMarks;
 if(active==="XAU"||active==="XAG"){
  const m=currentModel?.metals?.metals?.[active];
  if(m?.open){
   const ok=m.quoteFresh===true&&fresh(currentModel.metals.asOf,15000)&&
    fresh(m.quoteAt,15000)&&valid(m.unrealizedNet);
   rows.push({engine:"metals_futures_paper",side:m.side,entry:m.entry,stop:m.stop,
    net:ok?m.unrealizedNet:null,reason:ok?"FRESH INDICATIVE FUTURES MARK":"NOT PRICED"});
  }
  return rows;
 }
 if(active==="SUI"||active==="NIGHT"){
  const a=active==="SUI"?currentModel?.suiFactorCanary:currentModel?.nightFactorPaper;
  if(a?.open){
   const mark=a.mark,ok=mark?.status==="FRESH_EXECUTABLE_SIDE_ESTIMATE"&&
    quoteFreshAtDisplay(mark.asOf,mark.quoteAgeMs)&&valid(mark.estimatedNetPnlUSDT);
   rows.push({engine:active==="SUI"?"sui_volume_4h":"night_volume_4h",
    side:a.open.side,entry:a.open.entry,stop:a.open.stop,
    net:ok?mark.estimatedNetPnlUSDT:null,reason:ok?"FRESH INDICATIVE SPOT MARK":"NOT PRICED"});
  }
  return rows;
 }
 // The saved audit tracks actual open paper positions even when there is
 // NO usable quote. Missing or duplicate marks must not hide positions.
 const marked=Array.isArray(source?.positions)?source.positions.filter(p=>p.coin===active):[];
 const saved=Array.isArray(currentModel?.systemAudit?.positions)?
   currentModel.systemAudit.positions.filter(p=>p.coin===active):null;
 const base=saved??marked;
 for(const p of base){
  const matches=marked.filter(q=>q.engine===p.engine&&q.coin===active);
  const mark=matches.length===1?matches[0]:null;
  const ok=mark?.markStatus==="FRESH_EXECUTABLE_SIDE_ESTIMATE"&&
   Number.isFinite(mark.netUnrealizedUSDT)&&
   quoteFreshAtDisplay(source?.at,mark.quoteAgeMs);
  rows.push({engine:p.engine,side:p.side,entry:p.entry,stop:p.stop,
   net:ok?mark.netUnrealizedUSDT:null,reason:ok?"FRESH EXECUTABLE-SIDE ESTIMATE":
    matches.length===0?"MISSING QUOTE MARK":matches.length>1?
    "DUPLICATE QUOTE MARK":"NOT PRICED"});
 }
 const v3=currentModel?.selectiveReversalV3;
 const selected=v3?.coins?.find?.(x=>x.coin===active&&x.enabled===true);
 if(selected?.open){
  const p=selected.open,mark=selected.mark;
  const priced=mark?.markStatus==="FRESH_EXECUTABLE_SIDE_ESTIMATE"&&
   Number.isFinite(mark.netUnrealizedUSDT)&&
   quoteFreshAtDisplay(v3.asOf,mark.quoteAgeMs);
  rows.push({engine:"selective_v3_forward",side:p.side,entry:p.entry,
   stop:p.stop,target:p.target,policy:p.policy,
   net:priced?mark.netUnrealizedUSDT:null,
   reason:priced?"FRESH INDICATIVE V3 SPOT MARK":
    mark?.markStatus==="FRESH_EXECUTABLE_SIDE_ESTIMATE"?
     "EXPIRED QUOTE MARK":mark?.markStatus??"QUOTE NOT VERIFIED"});
 }
 return rows;
}
const card=(title,value,note,bad=false)=>
 '<div class="coin-ledger-kpi"><small>'+esc(title)+'</small><strong class="'+
 (bad?"monitor-red":value.startsWith("+")?"monitor-green":"")+'">'+esc(value)+
 '</strong><span>'+esc(note)+'</span></div>';
function renderSummary(){
 showStatus();
 const host=$("coinLedgerSummary");if(!host)return;
 if(!currentModel){host.innerHTML='<p class="monitor-empty">Sign in to load saved coin records.</p>';return;}
 const cached=latest.get(active),data=cached?.value;
 const opened=openState();
 const openNote=opened.length?opened.map(p=>
  label(p.engine)+" "+(p.side??"")+
  " · entry "+px(p.entry)+" · SL "+px(p.stop)+
  " · "+(p.net===null?"NOT PRICED ("+(p.reason??"QUOTE UNAVAILABLE")+")":signed(p.net))).join(" | "):
  "No saved open paper positions for this coin";
 let out="";
 if(data?.mode==="READ_ONLY_COIN_PAPER_HISTORY"){
  const engines=data.engines??[];
  // The saved ledger realized equity is cumulative; retained rows may have
  // rotated at 300. Prefer actual ledger equity delta when it was verified.
  const cumulative=e=>Number.isFinite(e.realizedNetFromEquityUSDT)?
   e.realizedNetFromEquityUSDT:e.netPnl;
  const available=engines.filter(e=>Number.isFinite(cumulative(e))&&
    (Number.isFinite(e.realizedNetFromEquityUSDT)||
      e.pricedClosed===e.closed&&!e.duplicateCandidateExits));
  const combined=engines.length&&available.length===engines.length?
   engines.reduce((n,e)=>n+cumulative(e),0):null;
  const count=engines.reduce((n,e)=>n+e.closed,0);
  const known=engines.reduce((n,e)=>n+e.pricedClosed,0);
  // Put the selected coin's ORIGINAL strategy front and center.
  // Without this, the mixed research sum is visually dominant and users
  // cannot distinguish original profit from challenger losses.
  if(!["SUI","NIGHT","XAU","XAG"].includes(active)){
   const original=engines.find(e=>e.engine==="baseline");
   const challenger=engines.find(e=>e.engine==="challenger");
   for(const [engine,e] of [["ORIGINAL",original],["CHALLENGER",challenger]]){
    const profit=e?cumulative(e):null;
    const source=e&&Number.isFinite(e.realizedNetFromEquityUSDT)?
     "Saved realized equity − saved initial capital":"Retained exits only; lifetime equity not confirmed";
    const sub=e?e.closed+" saved closed trades · "+e.wins+" wins / "+e.losses+
     " losses · "+source:
     "No verified saved "+engine.toLowerCase()+" paper ledger for this coin";
    out+=card(active+" · "+engine+" NET REALIZED P&L",
     e?signed(profit):"NO SAVED LEDGER",sub,profit<0);
   }
  }
  out+=card(active+" · Retained closed",String(count),
   known+" with valid recorded P&L · "+(count-known)+" incomplete records");
  out+=card(engines.length>1?"Research-only sum · separate ledgers":"Coin saved realized P&L",
   engines.length===1?signed(cumulative(engines[0])):
     combined!==null?signed(combined):"NOT VERIFIED",
   engines.length>1?"Arithmetic across "+engines.length+" INDEPENDENT paper ledgers · NOT a funded portfolio":
    "Use cumulative saved paper equity when available; historical backtests EXCLUDED",
   (engines.length===1?cumulative(engines[0]):combined)<0);
  for(const e of engines){
   const official=cumulative(e),reconciled=e.equityReconciliation==="MATCHED";
   out+=card(label(e.engine)+" · realized",signed(official),
    e.closed+" retained exits · "+e.wins+" W / "+e.losses+" L · PF "+
    (e.profitFactor==null?"N/A":money(e.profitFactor,2))+
    (Number.isFinite(e.realizedNetFromEquityUSDT)?
     " · Saved equity "+money(e.recordedRealizedEquityUSDT,2)+" USDT":" · Retained rows only"),
    official<0);
   if(e.equityReconciliation==="RETAINED_EXITS_DO_NOT_MATCH_LEDGER_EQUITY"||
      e.equityReconciliation==="INCOMPLETE_OR_DUPLICATE_SAVED_EXITS"){
    const diff=e.differenceAgainstRecordedEquityUSDT;
    out+=card(label(e.engine)+" · reconciliation","REVIEW HISTORY",
     e.equityReconciliation==="INCOMPLETE_OR_DUPLICATE_SAVED_EXITS"?
      (e.duplicateCandidateExits??0)+" duplicate-looking exit(s); "+
      (e.unpricedClosed??0)+" incomplete/duplicate row(s). Do not infer missing profit.":
      "Saved cumulative paper equity differs from retained exit sum by "+
      signed(diff)+". Could reflect rotated older records or a data issue.",true);
   }else if(reconciled){
    out+=card(label(e.engine)+" · equity check","MATCHED",
     "Retained exit net reconciles to saved cumulative paper equity within tolerance.");
   }
  }
  if(data.providerClosedCount!==null&&data.historyComplete===false)
   out+=card("Provider history coverage","INCOMPLETE",
    data.records+" retained rows of "+data.providerClosedCount+
    " reported exits; full trade-by-trade net may differ",true);
  if((active==="XAU"||active==="XAG")&&Number.isFinite(data.initialCapitalUSDT)&&
    Number.isFinite(data.realizedEquityUSDT))
   out+=card("Futures ledger realized P&L",
    signed(data.realizedEquityUSDT-data.initialCapitalUSDT),
    "From independent Futures ledger equity; NOT combined with crypto records",
    data.realizedEquityUSDT<data.initialCapitalUSDT);
  if(!engines.length)out+=card("Saved history",data.source==="NO_VERIFIED_PAPER_PROVIDER"?
    "NOT SUPPORTED":"NO RETAINED EXITS",
    "No trade rows verified from this selected coin's saved paper ledger");
 }else out+=card("Saved trade history",cached?.error?"DATA UNAVAILABLE":"LOADING",
  cached?.error??"Reading this coin's recorded paper exits; no fabricated historical fills");
 const allKnown=opened.length>0&&opened.every(p=>p.net!==null);
 out+=card("Open paper positions",String(opened.length),openNote);
 out+=card("Open unrealized P&L",!opened.length?"NO OPEN TRADE":opened.length>1?
   (allKnown?"SEPARATE MARKS":"PARTLY NOT PRICED"):
   allKnown?signed(opened[0].net):"NOT PRICED",
   opened.length>1?"Multiple independent open ledgers: per-engine estimates above; never netted":
   "Fresh executable-side indicative estimate ONLY, never a broker fill",
   opened.length===1&&opened[0].net<0);
 const study=historical[active]?.historicalBacktest;
 if(study){
  const rows=Array.isArray(study.trades)?study.trades:[];
  const usable=rows.filter(t=>Number.isFinite(t.netPnl));
  const pnl=usable.reduce((n,t)=>n+t.netPnl,0);
  out+=card(active+" historical backtest",String(rows.length)+" SIMULATED",
   usable.length===rows.length?"Separate historical net "+signed(pnl):
    "Historical net not fully verified · never added to forward totals");
 }
 host.innerHTML=out;
}
// The compact Chart-page ledger sits next to candles and the ongoing paper
// trade: show realized (saved equity delta), CLOSED trades and OPEN separately.

function renderChartOpenDetails(){
 const host=$("chartCoinOpenDetails");if(!host)return;
 if(!active||!currentModel){
  host.innerHTML='<p class="chart-open-empty">Sign in to check selected coin open positions.</p>';return;
 }
 const entries=openState().sort((a,b)=>a.engine==="baseline"?-1:b.engine==="baseline"?1:0);
 const chart=window.BasitTradeChart?.getStatus?.();
 const historical=chart?.coin===active&&(chart.historicalCandleWindow||chart.suiHistoricalFocus);
 const heading='<div class="chart-open-heading"><strong>'+esc(active)+
  ' · OPEN PAPER POSITIONS ('+entries.length+')</strong><small>'+
  (historical?'CURRENT saved positions · not drawn over old candles':
   'Original, Challenger and independent accounts are kept separate')+'</small></div>';
 if(!entries.length){
  host.innerHTML=heading+'<div class="chart-open-empty">'+esc(active)+
   ' · NO OPEN SAVED PAPER POSITION · Completed trade P&L is shown above.</div>';return;
 }
 host.innerHTML=heading+'<div class="chart-open-grid">'+entries.map(p=>{
  const audit=currentModel?.systemAudit?.positions?.find(x=>x.coin===active&&x.engine===p.engine);
  const mark=currentModel?.paperMarks?.positions?.find(x=>x.coin===active&&x.engine===p.engine);
  const special=active==="SUI"?currentModel?.suiFactorCanary?.open:
   active==="NIGHT"?currentModel?.nightFactorPaper?.open:
   (active==="XAU"||active==="XAG")?currentModel?.metals?.metals?.[active]:null;
  const trail=!!(audit?.trailArmed??mark?.trailArmed??special?.trailActive);
  const fixed=!(audit?.targetActive===false||mark?.exitMode==="atr_trail"||
   active==="SUI"||active==="NIGHT");
  const target=audit?.target??mark?.target??mark?.targetReference??special?.target??p.target??null;
  const tp=fixed?px(target):'ATR TRAIL'+(target>0?' · ref '+px(target):'');
  const net=Number.isFinite(p.net)?signed(p.net):"NOT PRICED";
  const name=p.engine==="baseline"?"ORIGINAL":p.engine==="challenger"?"CHALLENGER":label(p.engine);
  return '<article class="chart-open-card"><div class="chart-open-card-title"><b>'+
   esc(name)+' · '+esc(p.side??"UNKNOWN")+'</b><strong class="'+
   (p.net===null?'chart-live-pnl-unknown':p.net<0?'monitor-red':'monitor-green')+
   '">'+esc(net)+'</strong></div><div class="chart-open-prices">'+
   '<span>ENTRY<b>'+esc(px(p.entry))+'</b></span>'+
   '<span>STOP LOSS<b>'+esc(px(p.stop))+'</b></span>'+
   '<span>TP / TRAIL<b>'+esc(tp)+'</b></span></div>'+
   '<small>'+esc(p.net===null?(p.reason??"QUOTE NOT VERIFIED"):
    'Estimated open P&L · NOT realized')+(trail?' · TRAILING ACTIVE':'')+
   '</small></article>';
 }).join("")+'</div>';
}
function renderChartCoinDashboard(){
 renderChartOpenDetails();
 const title=$("chartCoinLedgerTitle"),status=$("chartCoinLedgerStatus"),
  kpis=$("chartCoinLedgerKpis"),tradesHost=$("chartCoinRecentTrades"),
  recentTitle=$("chartCoinTradesTitle"),all=$("chartCoinAllTrades");
 if(!title||!status||!kpis||!tradesHost||!recentTitle)return;
 const coin=active;
 if(!coin){
  title.textContent="Select a coin · SAVED PAPER RESULTS";
  status.textContent="Sign in to load recorded P&L";
  kpis.innerHTML='<p class="monitor-empty">Sign in to load saved paper results.</p>';
  tradesHost.innerHTML="";return;
 }
 const special=coin==="SUI"||coin==="NIGHT",metal=coin==="XAU"||coin==="XAG";
 const engine=special?(coin==="SUI"?"sui_volume_4h":"night_volume_4h"):
  metal?"metals_futures_paper":selectedEngine==="challenger"?"challenger":"baseline";
 const display=engine==="baseline"?"ORIGINAL":engine==="challenger"?"CHALLENGER":
  special?"NEW 4H FORWARD PAPER":"FUTURES PAPER";
 title.textContent=coin+" · "+display+" TOTAL PERFORMANCE";
 recentTitle.textContent=coin+" · Latest completed "+display+" trades";
 if(all)all.textContent="All "+coin+" trade records";
 const cached=latest.get(coin),data=cached?.value;
 status.textContent=cached?.error?"Saved history refresh failed · may be stale":
  cached?.loadedAt?"Saved paper ledger · "+new Date(cached.loadedAt).toLocaleTimeString():
  "Loading "+coin+" recorded paper trade history…";
 if(!data||data.coin!==coin){
  kpis.innerHTML='<p class="monitor-empty">Loading '+esc(coin)+
    " realized paper P&L and saved closed trades…</p>";
  tradesHost.innerHTML='<p class="monitor-empty">Loading '+esc(coin)+
    " closed trades (not an empty-trade result)…</p>";
  return;
 }
 const group=(data.engines??[]).find(e=>e.engine===engine)??null;
 const realized=group&&valid(group.realizedNetFromEquityUSDT)?
  group.realizedNetFromEquityUSDT:group&&valid(group.netPnl)?group.netPnl:null;
 const fromEquity=!!group&&valid(group.realizedNetFromEquityUSDT);
 const notes=group?(fromEquity?"Saved paper equity − initial capital":
  "Retained exits only · cumulative equity unverified"):
  "No verified active paper ledger for this coin";
 const marked=openState().filter(p=>p.engine===engine);
 const openKnown=marked.length===1&&valid(marked[0].net),openValue=openKnown?marked[0].net:null;
 const totalEstimate=realized!==null&&(marked.length===0||openKnown)?
  realized+(marked.length===0?0:openValue):null;
 const kpi=(heading,value,note,loss=false)=>
  '<div class="chart-coin-dash-kpi"><small>'+esc(heading)+'</small><strong class="'+
   (loss?"monitor-red":value.startsWith("+")?"monitor-green":"")+'">'+esc(value)+
   '</strong><span>'+esc(note)+'</span></div>';
 let html=kpi(display+" · TOTAL REALIZED P&L",realized===null?"NOT VERIFIED":signed(realized),
  notes,realized<0)+
  kpi(display+" · CLOSED TRADES",group?String(group.closed):"NOT VERIFIED",
   group?group.wins+" wins · "+group.losses+" losses · retained saved exits":
   "No saved completed paper exits verified")+
  kpi(display+" · OPEN P&L",marked.length===0?"NO OPEN TRADE":
   openKnown?signed(openValue):"NOT PRICED",
   marked.length===0?"No saved open position":
   marked.length===1?(openKnown?"Fresh indicative quote · not realized":
    marked[0].reason??"QUOTE NOT VERIFIED"):"More than one open account position",
   openKnown&&openValue<0)+
  kpi(display+" · REALIZED + OPEN",
   totalEstimate===null?"NOT PRICED":signed(totalEstimate),
   marked.length===0?"Same as realized; no open paper position":
    openKnown?"ESTIMATED total, not a broker balance":"No valid executable-side open quote",
   totalEstimate<0);
 if(!metal&&!special){
  const secondary=engine==="baseline"?"challenger":"baseline";
  const se=(data.engines??[]).find(e=>e.engine===secondary);
  const sv=se&&valid(se.realizedNetFromEquityUSDT)?
    se.realizedNetFromEquityUSDT:se&&valid(se.netPnl)?se.netPnl:null;
  html+='<p class="chart-coin-dash-separate">Other independent account: '+
   (secondary==="baseline"?"ORIGINAL":"CHALLENGER")+
   ' realized P&L <strong class="'+(sv<0?"monitor-red":"")+'">'+
   esc(sv===null?"NO SAVED LEDGER":signed(sv))+
   '</strong> · not included in the '+esc(display)+' total.</p>';
 }
 const v3=(!metal&&!special)?(data.engines??[]).find(e=>e.engine==="selective_v3_forward"):null;
 if(v3){
  const realizedV3=valid(v3.realizedNetFromEquityUSDT)?
    v3.realizedNetFromEquityUSDT:v3.netPnl;
  const markV3=openState().find(p=>p.engine==="selective_v3_forward");
  html+='<p class="chart-coin-dash-separate"><strong>V3 SELECTIVE REVERSAL · INDEPENDENT PAPER</strong> · '+
   esc(signed(realizedV3))+' realized · '+esc(v3.closed)+' saved exits · '+
   (markV3?'OPEN '+esc(markV3.side)+' · unrealized '+
     esc(markV3.net===null?"NOT PRICED":signed(markV3.net)):'no open V3 trade')+
   '. NOT included in '+esc(display)+' performance.</p>';
 }
 if(cached?.error)html+='<p class="evidence-warning">Last checked ledger may be stale: '+
  esc(cached.error)+'</p>';
 kpis.innerHTML=html;
 const allTrades=(data.trades??[]).filter(t=>t.engine===engine&&t.coin===coin);
 const last=allTrades.sort((a,b)=>Date.parse(b.exitAt??"")-Date.parse(a.exitAt??"")).slice(0,3);
 tradesHost.innerHTML=last.length?last.map(t=>{
  const validTime=Number.isFinite(Date.parse(t.exitAt??""));
  return '<div class="chart-coin-recent-row"><div><strong>'+
   esc(t.side??"UNVERIFIED")+' · '+esc(date(t.exitAt))+
   '</strong><small>Entry '+esc(px(t.entryPrice))+' → Exit '+
   esc(px(t.exitPrice))+' · '+esc(t.reason??"EXIT")+'</small></div>'+
   '<strong class="chart-coin-recent-pnl '+(t.netPnl<0?"monitor-red":"monitor-green")+'">'+
   esc(signed(t.netPnl))+'</strong><button type="button" class="btn subtle"'+
   (validTime?'':' disabled')+' data-chart-coin-exit="'+esc(t.exitAt??"")+
   '" data-chart-coin-symbol="'+esc(coin)+'">Chart</button></div>';
 }).join(""):'<p class="chart-coin-no-exits">No saved '+esc(display)+
   ' closed trades for '+esc(coin)+
   '. Current OPEN P&L is not a completed trade. Historical backtests are separate.</p>';
 tradesHost.querySelectorAll("[data-chart-coin-exit]").forEach(button=>
  button.addEventListener("click",()=>{
   const at=Date.parse(button.dataset.chartCoinExit);
   if(Number.isFinite(at)&&navigate)navigate(button.dataset.chartCoinSymbol,at,engine);
  }));
}
function renderTable(rows,scope){
 const body=rows.map(t=>{
  const ms=Date.parse(t.exitAt??"");
  const isBacktest=scope==="backtest",isArchive=scope==="archive";
  const kind=isBacktest?"backtest":isArchive?"archive":null;
  // V3 uses the independent SAVED paper overlay in combined chart mode.
  // focusTrade maps this engine to 'both' without relabeling as ORIGINAL.
  const canView=Number.isFinite(ms)&&ms>0;
  return '<tr><td>'+esc(date(t.entryAt))+'</td><td>'+esc(date(t.exitAt))+
   '</td><td>'+esc(label(t.engine))+'</td><td>'+esc(t.side)+
   '</td><td>'+esc(px(t.entryPrice))+'</td><td>'+esc(px(t.exitPrice))+
   '</td><td class="'+(t.netPnl<0?"monitor-red":t.netPnl>0?"monitor-green":"")+
   '">'+esc(signed(t.netPnl))+'</td><td>'+esc(t.reason??"UNVERIFIED")+
   '</td><td><button type="button" class="btn subtle" data-ledger-coin="'+
   esc(active)+'" data-ledger-date="'+esc(t.exitAt??"")+'" data-ledger-engine="'+esc(t.engine??"")+'"'+
   (kind?' data-ledger-kind="'+kind+'"':'')+
   (canView?"":' disabled')+'>View chart</button></td></tr>';
 }).join("");
 return '<div class="coin-ledger-table-scroll"><table class="coin-ledger-table"><thead><tr>'+
  '<th>Entry UTC</th><th>Exit UTC</th><th>Engine</th><th>Side</th><th>Entry</th>'+
  '<th>Exit</th><th>Net P&L</th><th>Reason</th><th>Chart</th></tr></thead><tbody>'+
  (body||'<tr><td colspan="9">No retained closed trades in this group.</td></tr>')+
  '</tbody></table></div>';
}
function renderRecords(){
 const host=$("coinLedgerRecordList"),research=$("coinLedgerResearchHistory"),dropdown=$("coinLedgerEngine");
 if(!host||!research||!dropdown)return;
 const cached=latest.get(active),data=cached?.value,study=historical[active];
 const existing=[...dropdown.options].map(x=>x.value).join("|");
 const engines=data?.engines?.map(e=>e.engine)??[];
 // Always allow selecting Original even if it has zero recorded exits.
 // This is needed when the chart's "Original only" mode is selected.
 const regular=!["SUI","NIGHT","XAU","XAG"].includes(active);
 const choices=regular?[...new Set(["baseline","challenger",...engines])]:engines;
 const wanted=["all",...choices].join("|");
 if(existing!==wanted){
  dropdown.innerHTML='<option value="all">All saved engines</option>'+
   choices.map(e=>'<option value="'+esc(e)+'">'+esc(label(e))+'</option>').join("");
  if(!choices.includes(selectedEngine))selectedEngine="all";
  dropdown.value=selectedEngine;
 }
 if(!data){
  host.innerHTML='<p class="monitor-empty">'+esc(cached?.error??
   "Loading saved paper exits for "+active+"…")+'</p>';
 }else{
  const trades=(data.trades??[]).filter(t=>selectedEngine==="all"||t.engine===selectedEngine);
  const detail=(data.engines??[]).filter(e=>selectedEngine==="all"||e.engine===selectedEngine).map(e=>
   '<p class="coin-ledger-engine-status"><strong>'+esc(label(e.engine))+'</strong>'+
   ' · '+e.closed+' retained exits · retained net '+esc(signed(e.netPnl))+
   ' · saved equity P&L '+esc(signed(e.realizedNetFromEquityUSDT))+
   ' · reconciliation '+esc(e.equityReconciliation??"NOT AVAILABLE")+
   ' · possible duplicate exits '+(e.duplicateCandidateExits??0)+
   ' · expectancy '+esc(Number.isFinite(e.expectancy)?signed(e.expectancy):"—")+
   ' / exit · avg win '+esc(money(e.avgWin))+' · avg loss '+esc(money(e.avgLoss))+
   ' · maximum closed P&L drawdown '+esc(money(e.maxClosedDrawdownUSDT))+
   ' USDT · '+e.stops+' stop exits'+
   (e.closed<30?' · LIMITED SAMPLE; no proven profitable edge':" · Forward out-of-sample review still required")+
   '</p>').join("");
  host.innerHTML=(cached?.error?
   '<p class="evidence-warning">Could not refresh saved paper history: '+
    esc(cached.error)+'. Previously loaded rows below may be stale.</p>':"")+
   '<p class="coin-ledger-engine-status">'+trades.length+
   " retained saved paper exits for "+esc(active)+
   ' · '+(selectedEngine==="all"?"all independent engines":esc(label(selectedEngine)))+
   ' · Source: '+esc(data.source)+
   '. No historical backtests are mixed into these totals.</p>'+
   detail+renderTable(trades,"forward")+
   (data.historyComplete===false?'<p class="evidence-warning">Provider reports more historical exits than retained individual rows. Missing trades are not invented.</p>':"");
 }
 let extra="";
 if((active==="SUI"||active==="NIGHT")&&study?.historicalBacktest){
  const b=study.historicalBacktest,rows=b.trades??[];
  const known=rows.filter(t=>Number.isFinite(t.netPnl)),net=known.reduce((a,t)=>a+t.netPnl,0);
  extra+='<div class="coin-ledger-extra"><strong>'+esc(active)+
   " · HISTORICAL STRATEGY BACKTEST · "+rows.length+
   ' hypothetical exits</strong><p class="small-note">Research-only OHLC simulation from '+
   esc(b.firstCandle??"UNKNOWN")+' to '+esc(b.lastClosedCandle??"UNKNOWN")+
   ' · Model-cost net '+esc(signed(net))+
   ' · NOT a forward paper trade or broker fill. Training/review/holdout are previously examined data.</p>'+
   renderTable(rows,"backtest")+'</div>';
 }
 if((active==="SUI"||active==="NIGHT")&&!study)
  extra='<p class="monitor-empty">Loading the separate '+esc(active)+
   ' historical strategy study; forward records remain available independently.</p>';
 research.innerHTML=extra;
 for(const button of [...host.querySelectorAll("[data-ledger-date]"),
  ...research.querySelectorAll("[data-ledger-date]")]){
  button.addEventListener("click",()=>{
   const ms=Date.parse(button.dataset.ledgerDate);
   if(Number.isFinite(ms)&&navigate)navigate(button.dataset.ledgerCoin,ms,
    button.dataset.ledgerEngine??null,button.dataset.ledgerKind??null);
  });
 }
}
function coverageCell(e){
 if(!e)return '<span class="coin-coverage-na">NO SAVED LEDGER</span>';
 const value=e.realizedNetPnlUSDT,closed=e.closed??0;
 const source=e.pnlSource==="SAVED_EQUITY_DELTA"?"saved equity":
  e.pnlSource==="RETAINED_COMPLETED_EXITS"?"retained exits only":"unverified";
 const review={NO_SAVED_EXITS:"No completed exits",
  SMALL_FORWARD_SAMPLE:"Small forward sample",
  NEGATIVE_SAVED_PNL:"Negative saved P&L · review losses",
  RECONCILIATION_REVIEW:"Saved history/equity mismatch · verify",
  FORWARD_VALIDATION_REQUIRED:"More independent forward testing needed",
  CLOSED_COUNT_UNVERIFIED:"Trade count unavailable"}[e.reviewStatus]??
  "Forward paper evidence unqualified";
 const quality=closed>0?
  "W "+esc(e.wins??"?")+" / L "+esc(e.losses??"?")+
  " · Win "+(Number.isFinite(e.winRatePct)?money(e.winRatePct,1)+"%":"—")+
  " · PF "+(Number.isFinite(e.profitFactor)?money(e.profitFactor,2):"N/A")+
  " · Closed DD "+(Number.isFinite(e.maxClosedDrawdownUSDT)?
   money(e.maxClosedDrawdownUSDT,2)+" USDT":"unknown")+
  " · observed Spot exits "+(Number.isFinite(e.observedSpotExitQuotes)?
   e.observedSpotExitQuotes+"/"+closed:"unknown"):
  "No completed forward-paper trade to assess";
 return '<span class="'+(Number.isFinite(value)?value<0?"monitor-red":"monitor-green":"coin-coverage-na")+
  '">'+esc(signed(value))+'</span><small>'+esc(closed)+
  ' saved exit(s) · '+esc(source)+'</small>'+
  '<small>'+esc(quality)+'</small>'+
  '<small class="'+(e.reviewStatus==="NEGATIVE_SAVED_PNL"||
   e.reviewStatus==="RECONCILIATION_REVIEW"?"monitor-red":"")+'">'+
  esc(review)+' · sample '+esc(closed)+
  '/30 minimum · NOT LIVE-QUALIFIED</small>';
}
// A saved paper ledger and a live quote are different evidence. Never
// label a market executable just because historical P&L exists.
function quoteEvidence(coin){
 if(coin==="XAU"||coin==="XAG")
  return '<small>Futures price evidence separate · no Spot quote claim</small>';
 const feed=currentModel?.marketQuotes;
 const q=feed?.qualityByCoin?.[coin];
 if(!q)return '<small>Spot quote evidence not provided</small>';
 if(!fresh(feed.asOf,12000))
  return '<small class="monitor-red">Spot quote snapshot too old · execution UNVERIFIED</small>';
 const state=String(q.state??"UNKNOWN"),age=Number(q.ageMs);
 const ageLabel=Number.isFinite(age)&&age>=0?
  " · "+Math.round(age)+" ms old AT SNAPSHOT":" · quote age not verified";
 if(state==="FRESH")
  return '<small>Observed Spot quote FRESH at snapshot'+esc(ageLabel)+
   ' · 1.5s gate, NOT a broker fill</small>';
 if(state==="NOT_OBSERVED")
  return '<small class="monitor-red">No observed Spot quote · execution UNVERIFIED</small>';
 return '<small class="monitor-red">Spot quote '+esc(state.replaceAll("_"," "))+esc(ageLabel)+
  ' · no executable quote verified</small>';
}
function coverageReviewMatch(r,filter){
 const saved=Object.values(r.engines??{}).filter(Boolean);
 if(filter==="negative")
  return saved.some(e=>Number.isFinite(e.realizedNetPnlUSDT)&&e.realizedNetPnlUSDT<0);
 if(filter==="sample")
  return saved.some(e=>Number.isInteger(e.closed)&&e.closed>=0&&e.closed<30);
 if(filter==="quote"){
  if(r.kind==="FUTURES_PAPER")return false; // independent non-Spot feed
  const feed=currentModel?.marketQuotes;
  if(!feed||!fresh(feed.asOf,12000))return true;
  return feed.qualityByCoin?.[r.coin]?.state!=="FRESH";
 }
 return true;
}
function renderCoverage(){
 const host=$("coinCoverageList"),status=$("coinCoverageStatus");if(!host)return;
 const report=coverage.data,query=String($("coinCoverageSearch")?.value??"").trim().toUpperCase();
 if(status)status.textContent=coverage.error?
  "CHECK FAILED · "+(report?"using last checked records":"NO VERIFIED COVERAGE"):
  report?report.checked+"/"+report.configured+" checked · "+
   (report.unavailable.length?report.unavailable.length+" unavailable":"no unavailable data sources"):
  "Checking every configured asset…";
 if(!report){
  host.innerHTML='<p class="monitor-empty">'+esc(coverage.error??"Loading read-only trade data for all configured assets…")+'</p>';
  return;
 }
 const review=$("coinCoverageReviewFilter")?.value??"all";
 const results=report.rows.filter(r=>r.coin.includes(query)&&coverageReviewMatch(r,review));
 const rowText=r=>{
  const engine=r.engines??{};
  const original=engine.baseline,challenger=engine.challenger,
   dedicated=engine.selective_v3_forward??engine.sui_volume_4h??engine.night_volume_4h??engine.metals_futures_paper;
  const special=r.kind==="DEDICATED_4H"?"4H forward paper":
   r.kind==="FUTURES_PAPER"?"Futures paper":
   engine.selective_v3_forward?"V3 reversal · independent paper":"Not applicable";
  const statusText=r.state==="UNAVAILABLE"?
   "DATA UNAVAILABLE · "+(r.error??"External feed could not be verified"):
   r.state==="SAVED_LEDGER_EXISTS"?"SAVED PAPER LEDGER CHECKED":
   r.state==="NO_SAVED_LEDGER"?"NO SAVED PAPER LEDGER":"NOT CHECKED";
  return '<tr data-coin-coverage="'+esc(r.coin)+'"'+
   (r.coin===active?' class="coin-coverage-current"':'')+'>'+
   '<td><button type="button" class="btn subtle" data-open-coverage-coin="'+esc(r.coin)+'">'+
   esc(r.coin)+'</button></td>'+
   '<td>'+esc(r.kind==="FUTURES_PAPER"?"Separate Futures":r.kind==="DEDICATED_4H"?
    "4H independent":r.scannerEnabled===true?"Scanner ON":"Scanner OFF")+'</td>'+
   '<td>'+ (r.kind==="SPOT"?coverageCell(original):'<span class="coin-coverage-na">NOT AN ACTIVE ORIGINAL LEDGER</span>')+'</td>'+
   '<td>'+ (r.kind==="SPOT"?coverageCell(challenger):'<span class="coin-coverage-na">NOT AN ACTIVE CHALLENGER LEDGER</span>')+'</td>'+
   '<td><small>'+esc(special)+'</small>'+
   (dedicated?coverageCell(dedicated):'<span class="coin-coverage-na">NO SEPARATE RESEARCH LEDGER</span>')+'</td>'+
   '<td>'+esc(r.records===null?"NOT VERIFIED":r.records)+'</td>'+
   '<td>'+esc(statusText)+
   (r.kind==="DEDICATED_4H"?" · Historical backtests are separate":"")+
   quoteEvidence(r.coin)+'</td></tr>';
 };
 const mobileCard=r=>{
  const engines=r.engines??{},original=engines.baseline,
   challenger=engines.challenger,
   separate=engines.selective_v3_forward??engines.sui_volume_4h??engines.night_volume_4h??engines.metals_futures_paper;
  const kind=r.kind==="FUTURES_PAPER"?"Independent Futures":
    r.kind==="DEDICATED_4H"?"Independent 4H paper":
    r.scannerEnabled?"Scanner ON":"Scanner OFF";
  const cell=(name,engine,isApplicable=true)=>
   '<div class="coin-coverage-mobile-metric"><small>'+esc(name)+'</small>'+
   (isApplicable?coverageCell(engine):
    '<span class="coin-coverage-na">NOT AN ACTIVE ENGINE</span>')+'</div>';
  const verification=r.state==="UNAVAILABLE"?
   "DATA UNAVAILABLE · "+(r.error??"Provider not verified"):
   r.state==="SAVED_LEDGER_EXISTS"?"SAVED PAPER LEDGER CHECKED":
   r.state==="NO_SAVED_LEDGER"?"NO SAVED PAPER LEDGER":"NOT CHECKED";
  return '<article class="coin-coverage-mobile-card" data-coverage-card="'+esc(r.coin)+
   '"'+(r.coin===active?' data-current="true"':'')+'>'+
   '<header><button type="button" class="btn subtle" data-open-coverage-card="'+
   esc(r.coin)+'">'+esc(r.coin)+'</button><span>'+esc(kind)+'</span></header>'+
   '<div class="coin-coverage-mobile-metrics">'+
   cell("ORIGINAL · NET REALIZED P&L",original,r.kind==="SPOT")+
   cell("CHALLENGER · NET REALIZED P&L",challenger,r.kind==="SPOT")+
   (r.kind==="SPOT"?(separate?cell("V3 · SEPARATE EXPERIMENTAL PAPER",separate):""):
     cell(r.kind==="FUTURES_PAPER"?
    "FUTURES · NET REALIZED P&L":"NEW 4H · FORWARD NET REALIZED P&L",separate))+
   '</div><footer>'+esc(r.records===null?"SAVED EXITS NOT VERIFIED":r.records+" saved exits")+
   ' · '+esc(verification)+(r.kind==="DEDICATED_4H"?
   " · historical backtests separate":"")+quoteEvidence(r.coin)+
   '</footer></article>';
 };
 host.innerHTML=(coverage.error?'<p class="evidence-warning">'+
  esc(coverage.error)+' · Prior coverage may be stale.</p>':'')+
  '<p class="coin-coverage-overview">'+report.configured+
  ' configured assets · '+report.withSavedLedgers+
  ' with saved paper ledgers · '+report.unavailable.length+
  ' unavailable checks · '+results.length+' shown by current filter · selected asset '+esc(active??"NONE")+
  '. Figures are independent paper results, NOT portfolio returns.</p>'+
  '<div class="coin-coverage-scroll"><table class="coin-coverage-table"><thead><tr>'+
  '<th>Coin</th><th>Market / scanner</th><th>Original net P&amp;L</th>'+
  '<th>Challenger net P&amp;L</th><th>Separate V3 / 4H / Futures</th>'+
  '<th>Saved exits</th><th>Verification</th></tr></thead><tbody>'+
  (results.map(rowText).join("")||'<tr><td colspan="7">No matching asset</td></tr>')+
  '</tbody></table></div>'+
  '<div class="coin-coverage-mobile-cards">'+
  (results.map(mobileCard).join("")||'<p class="monitor-empty">No matching asset</p>')+
  '</div>';
 host.querySelectorAll("[data-open-coverage-coin],[data-open-coverage-card]").forEach(button=>button.addEventListener("click",()=>{
  const wanted=button.dataset.openCoverageCoin??button.dataset.openCoverageCard;
  if(!report.rows.some(r=>r.coin===wanted))return;
  if(typeof selectAsset==="function")void selectAsset(wanted);
  $("coinLedgerHeading")?.scrollIntoView({behavior:"smooth",block:"start"});
 }));
}
async function refreshCoverage(force=false){
 if(!fetcher||!currentModel)return;
 const stamp=Date.now();
 if(!force&&coverage.loadedAt&&stamp-coverage.loadedAt<60000)return;
 if(coveragePromise)return coveragePromise;
 const revision=sessionRevision,previous=coverage;
 const pending=(async()=>{
  try{
   const response=await fetcher("/api/paper/coin-coverage");
   const expected=currentModel?.coins??[];
   if(response?.mode!=="READ_ONLY_ALL_COIN_PAPER_COVERAGE"||
    response.liveOrders!==false||!Array.isArray(response.rows)||
    !Array.isArray(response.unavailable)||response.configured!==expected.length||
    response.rows.length!==expected.length||new Set(response.rows.map(x=>x.coin)).size!==expected.length||
    response.rows.some((row,i)=>row.coin!==expected[i]))
    throw Error("Not all configured coin data were returned; showing last verified coverage");
   if(revision===sessionRevision)coverage={data:response,loadedAt:Date.now(),error:null};
  }catch(e){
   if(revision===sessionRevision)
    coverage={data:previous.data,loadedAt:previous.loadedAt,error:String(e?.message??e).slice(0,180)};
  }finally{
   if(revision===sessionRevision){coveragePromise=null;renderCoverage();}
  }
 })();
 coveragePromise=pending;return pending;
}
function render(){renderSummary();renderRecords();renderChartCoinDashboard();renderCoverage();}
async function refresh(force=false){
 if(!fetcher||!active)return;
 const coin=active,cached=latest.get(coin),revision=sessionRevision;
 if(!force&&cached?.loadedAt&&Date.now()-cached.loadedAt<15000)return;
 if(inflight.has(coin))return inflight.get(coin);
 const promise=(async()=>{
  try{
   const data=await fetcher("/api/paper/coin-history?coin="+encodeURIComponent(coin));
   if(data?.mode!=="READ_ONLY_COIN_PAPER_HISTORY"||data.coin!==coin||
      data.liveOrders!==false||!Array.isArray(data.trades)||!Array.isArray(data.engines))
    throw Error("Invalid saved coin paper history response");
   if(revision===sessionRevision)
    latest.set(coin,{value:data,loadedAt:Date.now(),error:null});
  }catch(e){if(revision===sessionRevision)latest.set(coin,{value:cached?.value??null,
    loadedAt:cached?.loadedAt??0,error:String(e?.message??e).slice(0,140)});}
  finally{if(revision===sessionRevision){inflight.delete(coin);if(active===coin)render();}}
 })();
 inflight.set(coin,promise);return promise;
}
function init(request,openChart,coin,model,onSelectCoin=null){
 if(!initialized){
  $("coinLedgerJump")?.addEventListener("click",()=>
   $("coinLedgerRecords")?.scrollIntoView({behavior:"smooth",block:"start"}));
  $("coinLedgerReload")?.addEventListener("click",()=>void refresh(true));
  $("chartCoinAllTrades")?.addEventListener("click",()=>$("coinLedgerRecords")?.scrollIntoView({behavior:"smooth",block:"start"}));
  $("coinCoverageReload")?.addEventListener("click",()=>void refreshCoverage(true));
  $("coinCoverageSearch")?.addEventListener("input",renderCoverage);
  $("coinCoverageReviewFilter")?.addEventListener("change",renderCoverage);
  $("coinLedgerEngine")?.addEventListener("change",e=>{
   selectedEngine=e.target.value;renderRecords();});
  initialized=true;
 }
 fetcher=request;navigate=openChart;selectAsset=onSelectCoin;setCoin(coin,model);
 void refreshCoverage();
}
function setEngine(engine){
 const next=engine==="baseline"||engine==="challenger"?engine:"all";
 if(selectedEngine===next)return;
 selectedEngine=next;
 renderRecords();renderChartCoinDashboard();
}
function setCoin(coin,model){
 if(typeof coin!=="string")return;
 if(active!==coin){
  const chosen=$("chartEngine")?.value;
  selectedEngine=chosen==="baseline"||chosen==="challenger"?chosen:"all";
 }
 active=coin;currentModel=model;render();void refresh();
}
function update(model){
 currentModel=model;
 if(active){
  renderSummary();renderChartCoinDashboard();
  // Recheck quote quality only when the expanded all-asset audit is visible.
  // The quote snapshot arrives with each live-ticker poll; no extra API call.
  if($("coinCoveragePanel")?.open&&coverage.data)renderCoverage();
  // Coin realized P&L changes on exits, not just on page selection.
  // The read-only history endpoint has its own 15s TTL + in-flight dedupe,
  // so 4s quote/mark updates cannot overload the server with requests.
  if(model&&fetcher){void refresh();void refreshCoverage();}
 }
}
// Reprice the selected coin WITHOUT refetching historical exits or all-coin
// coverage on every quote. Realized P&L remains saved ledger equity-based.
function updatePriceMarks(nextModel){
 currentModel=nextModel;
 if(active){renderSummary();renderChartCoinDashboard();}
}
function setHistorical(coin,data){
 if(!["SUI","NIGHT"].includes(coin))return;
 historical[coin]=data??null;
 if(active===coin)render();
}
function reset(){
 sessionRevision++;
 active=null;currentModel=null;latest.clear();inflight.clear();
 historical={SUI:null,NIGHT:null};selectedEngine="all";
 coverage={data:null,loadedAt:0,error:null};coveragePromise=null;
 const host=$("coinLedgerSummary"),rows=$("coinLedgerRecordList"),
  research=$("coinLedgerResearchHistory");
 if(host)host.innerHTML='<p class="monitor-empty">Sign in to view independent coin P&L.</p>';
 if(rows)rows.innerHTML='<p class="monitor-empty">Sign in to view saved coin trades.</p>';
 if(research)research.innerHTML="";
 renderChartCoinDashboard();
 const panel=$("coinCoverageList"),status=$("coinCoverageStatus");
 if(panel)panel.innerHTML='<p class="monitor-empty">Sign in to check all configured assets.</p>';
 if(status)status.textContent="Sign in to inspect all assets";
}
window.BasitCoinLedger={init,setCoin,setEngine,refresh,update,updatePriceMarks,setHistorical,reset,getStatus:()=>({
 coin:active,selectedEngine,records:latest.get(active)?.value?.records??null,
 chartSummaryCoin:$("chartCoinLedgerTitle")?.textContent?.split(" · ")[0]??null,
 chartRecentTradeRows:$("chartCoinRecentTrades")?.querySelectorAll(".chart-coin-recent-row").length??0,
 allAssetsLoaded:!!coverage.data,assetsTotal:coverage.data?.configured??null,
 assetsChecked:coverage.data?.checked??null,assetsUnavailable:coverage.data?.unavailable??[],
 coverageError:coverage.error,
 engines:latest.get(active)?.value?.engines?.map(e=>({engine:e.engine,closed:e.closed,netPnl:e.netPnl}))??[],
 historyLoaded:!!latest.get(active)?.value,
 historyError:latest.get(active)?.error??null,
 historicalTrades:historical[active]?.historicalBacktest?.trades?.length??0
})};
})();
