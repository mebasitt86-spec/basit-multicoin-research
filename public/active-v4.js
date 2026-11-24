"use strict";
// V4-only Trading Terminal. There is NO legacy trade query, renderer,
// fallback ledger, or chart overlay in this application.
const portal=location.pathname==="/desk"||location.pathname.startsWith("/desk/");
const base=portal?"/desk":"";
const $=id=>document.getElementById(id);
const e=x=>String(x??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const f=(n,d=2)=>Number.isFinite(n)?n.toLocaleString("en-US",{minimumFractionDigits:d,maximumFractionDigits:d}):"—";
const px=n=>Number.isFinite(n)?f(n,Math.abs(n)<.001?9:Math.abs(n)<1?6:Math.abs(n)<100?4:2):"—";
const pnl=n=>Number.isFinite(n)?(n>0?"+":"")+f(n,2)+" USDT":"NOT PRICED";
const signedClass=n=>Number.isFinite(n)?n<0?"negative":n>0?"positive":"":"";
const riya=x=>{const d=new Date(x);return Number.isFinite(d.getTime())?d.toLocaleString("en-GB",{timeZone:"Asia/Riyadh",hour:"2-digit",minute:"2-digit",day:"2-digit",month:"short"}):"—";};
const pause=ms=>new Promise(ok=>setTimeout(ok,ms));
const validQuote=(snap,mark)=>{
 const when=Date.parse(snap?.asOf??""),age=Date.now()-when;
 return Number.isFinite(when)&&age>=0&&age<=1500&&
  mark?.markStatus==="FRESH_EXECUTABLE_SIDE_ESTIMATE"&&
  Number.isFinite(mark.netUnrealizedUSDT)&&
  Number.isFinite(mark.quoteAgeMs)&&mark.quoteAgeMs>=0&&
  mark.quoteAgeMs+age<=1500;
};
const model={selected:"BTC",tf:"30m",snapshot:null,coinHistory:null,chart:null,series:null,
 seriesMarkers:null,priceLines:[],renderedAt:null,positionsFilter:"all",chartSeq:0,
 historySeq:0,loadingOverview:false,loadingChart:false};
async function get(path){
 const token=sessionStorage.getItem("basitAdminToken")||"";
 let failure;
 for(let i=0;i<3;i++){
  try{
   const r=await fetch(base+path,{method:"GET",credentials:"same-origin",cache:"no-store",
    headers:{Accept:"application/json",...(portal?{"X-Basit-UI":"1"}:{}),
     ...(token?{Authorization:"Bearer "+token}:{})}});
   if([502,503,504].includes(r.status)&&i<2){await pause(300+i*500);continue;}
   const v=await r.json();
   if(!r.ok)throw Error(v.error??"Research data HTTP "+r.status);
   return v;
  }catch(err){failure=err;if(i<2&&(/fetch|network|connection/i).test(String(err?.message)))await pause(400);}
 }
 throw failure;
}
function coinRow(){return model.snapshot?.coins?.find(x=>x.coin===model.selected)??null;}
function selectCoin(coin){
 if(!model.snapshot?.coins?.some(x=>x.coin===coin))return;
 model.selected=coin;
 $("symbolTitle").textContent=coin;$("chartTitle").textContent=coin+"USDT chart";
 $("coinHeading").textContent=coin+" · new V4 paper";
 render();
 void Promise.all([loadChart(true),loadHistory()]);
}
function renderMarkets(){
 const host=$("marketList");if(!host||!model.snapshot)return;
 const query=$("marketSearch").value.trim().toUpperCase();
 const rows=model.snapshot.coins.filter(x=>x.coin.includes(query))
  .sort((a,b)=>Number(!!b.open)-Number(!!a.open)||a.coin.localeCompare(b.coin));
 host.innerHTML=rows.map(x=>{
  const v=x.realizedNetUSDT;
  return '<button class="market-item '+(x.coin===model.selected?'selected':'')+
   '" type="button" data-coin="'+e(x.coin)+'"><span><strong>'+e(x.coin)+
   '</strong><small>'+(x.open?'● V4 OPEN':x.pending?'◌ '+e(x.pending)+' SETUP':x.initialized?'V4 SCANNING':'WAITING')+
   '</small></span><span class="market-pnl '+signedClass(v)+'">'+
   (x.initialized?pnl(v):"NEW")+'</span></button>';
 }).join("")||'<p class="empty">No active V4 symbol matches.</p>';
 host.querySelectorAll("button[data-coin]").forEach(b=>
  b.addEventListener("click",()=>selectCoin(b.dataset.coin)));
}
function renderSummary(){
 const s=model.snapshot;if(!s)return;
 $("marketCount").textContent=s.coinsConfigured;
 $("serverStatus").textContent="V4 ONLINE";
 const stamp=Date.parse(s.asOf),fresh=Date.now()-stamp<10000&&Date.now()>=stamp;
 $("liveStatus").textContent=fresh?"V4 CONNECTED":"SNAPSHOT STALE";
 $("liveStatus").style.color=fresh?"#46d9b4":"#ff897d";
 $("totalRealized").textContent=pnl(s.allCoinIndependentRealizedNetUSDT);
 $("totalRealized").className=signedClass(s.allCoinIndependentRealizedNetUSDT);
 $("totalClosed").textContent=String(s.closedTradesRetained);
 $("totalOpen").textContent=String(s.openPositions);
 $("openLimit").textContent="Max "+s.maxConcurrentPositions+" · max "+s.maxSameSidePositions+" same side";
 const open=s.coins.filter(x=>x.open);
 const priced=open.filter(x=>validQuote(s,x.mark));
 $("totalUnrealized").textContent=priced.length?
  pnl(priced.reduce((v,x)=>v+x.mark.netUnrealizedUSDT,0)):"NOT PRICED";
 $("totalUnrealized").className=priced.length?signedClass(priced.reduce((v,x)=>v+x.mark.netUnrealizedUSDT,0)):"";
 $("quoteCoverage").textContent=priced.length+" / "+open.length+
  " fresh depth-checked Spot quotes · unpriced excluded, not zero";
 $("lastUpdate").textContent="V4 saved snapshot "+riya(s.asOf)+
  " · "+s.coinsInitialized+" / "+s.coinsConfigured+" coins initialized";
 $("positionsCount").textContent=String(s.openPositions);
}
function renderSelected(){
 const s=model.snapshot,c=coinRow();if(!c)return;
 $("coinInitial").textContent=f(c.initialCapitalUSDT)+" USDT";
 $("coinEquity").textContent=f(c.recordedEquityUSDT)+" USDT";
 $("coinRealized").textContent=pnl(c.realizedNetUSDT);
 $("coinRealized").className=signedClass(c.realizedNetUSDT);
 $("coinUnrealized").textContent=c.open&&validQuote(s,c.mark)?
  pnl(c.mark.netUnrealizedUSDT):c.open?"NOT PRICED":"NO OPEN";
 $("coinUnrealized").className=c.open&&validQuote(s,c.mark)?
  signedClass(c.mark.netUnrealizedUSDT):"";
 $("coinClosed").textContent=String(c.closed);
 $("coinEdge").textContent=c.closed>=20&&Number.isFinite(c.profitFactor)?
  f(c.winRatePct,1)+"% / "+f(c.profitFactor,2):
  c.closed?"SMALL SAMPLE ("+c.closed+")":"NO SAVED EXITS";
 $("selectedPosition").innerHTML=c.open?
  '<b>V4 '+e(c.open.side)+' · '+e(c.coin)+'USDT</b>'+
  ' · Entry '+px(c.open.entry)+' · Qty '+px(c.open.qty)+
  ' · Stop '+px(c.open.stop)+' · Target '+px(c.open.target)+
  ' · Open PnL '+(validQuote(s,c.mark)?pnl(c.mark.netUnrealizedUSDT):
  '<b>NOT PRICED — quote not verified</b>')+
  '<div>Policy: '+e(c.open.policy??"NOT RECORDED")+
  ' · Started '+e(riya(c.open.enteredAt))+
  ' · Recorded risk budget: '+(Number.isFinite(c.open.riskBudgetUSDT)?
   f(c.open.riskBudgetUSDT)+" USDT":"unverified")+'</div>':
  "No saved new V4 position for "+e(c.coin)+". Old account positions are archived and intentionally not shown.";
 const setup=$("setupState");
 setup.innerHTML=c.pending?
  '<b>'+e(c.pending)+' candidate · CLOSED BAR</b><div>Policy: '+
  e(c.currentPolicy??"V4_UNKNOWN_POLICY")+'</div>'+
  '<div>Entry not confirmed. Waiting for a fresh bid/ask in the next 30m bar, sufficient depth and portfolio capacity.</div>':
  '<b>No pending V4 setup for '+e(c.coin)+'</b><div>'+
  (c.lastProcessedAt?'Last saved closed candle: '+e(riya(c.lastProcessedAt)):
  'First V4 30m close has not yet been recorded')+'</div>';
 if(c.lastGate?.reason)setup.innerHTML+='<div>Latest quote gate: '+e(c.lastGate.reason)+'</div>';
}
function positionCard(c){
 const o=c.open,mark=c.mark,good=validQuote(model.snapshot,mark);
 return '<article class="position-card" data-coin="'+e(c.coin)+'">'+
  '<div class="position-top"><strong>'+e(c.coin)+'USDT · '+e(o.side)+'</strong>'+
  '<em>V4 PAPER</em></div><div class="position-levels">'+
  '<span>ENTRY <b>'+px(o.entry)+'</b></span><span>QTY <b>'+px(o.qty)+'</b></span>'+
  '<span>STOP <b>'+px(o.stop)+'</b></span><span>TARGET <b>'+px(o.target)+'</b></span></div>'+
  '<div class="position-foot"><small>'+e(riya(o.enteredAt))+'</small>'+
  '<strong class="'+(good?signedClass(mark.netUnrealizedUSDT):'')+'">'+
  (good?pnl(mark.netUnrealizedUSDT):'NOT PRICED')+'</strong></div></article>';
}
function renderPositions(){
 const s=model.snapshot;if(!s)return;
 const open=s.coins.filter(x=>x.open).filter(x=>
  model.positionsFilter==="all"||x.coin===model.selected);
 const h=$("positionCards");
 h.innerHTML=open.length?open.map(positionCard).join(""):
  '<p class="empty">No new V4 positions in this view. This is not a missing data error: the new paper ledger starts empty and waits for a verified setup.</p>';
 h.querySelectorAll(".position-card").forEach(b=>b.addEventListener("click",()=>
  selectCoin(b.dataset.coin)));
}
function render(){
 renderSummary();renderMarkets();renderSelected();renderPositions();
}
async function loadOverview(){
 if(model.loadingOverview)return;
 model.loadingOverview=true;
 try{
  const s=await get("/api/paper/v4/overview");
  if(s.mode!=="ACTIVE_V4_ONLY_FORWARD_PAPER"||s.liveOrders!==false||
   s.oldDataVisible!==false||s.oldDataArchived!==true||
   !Array.isArray(s.coins)||s.coins.length!==28)
   throw Error("Unsafe or mixed legacy/V4 portfolio response");
  if(model.snapshot&&Date.parse(s.asOf)<Date.parse(model.snapshot.asOf))return;
  const before=coinRow()?.closed??null;
  model.snapshot=s;
  if(!s.coins.some(x=>x.coin===model.selected))model.selected=s.coins[0].coin;
  render();
  $("chartError").textContent="";
  if(before!==null&&before!==coinRow()?.closed)void loadHistory();
 }catch(err){
  $("serverStatus").textContent="CONNECTION ERROR";
  $("liveStatus").textContent="DATA UNAVAILABLE";
  $("chartError").textContent="V4 paper snapshot unavailable: "+String(err?.message??err).slice(0,140);
  // Existing cached marks automatically fail validQuote once they expire.
  if(model.snapshot)render();
 }finally{model.loadingOverview=false;}
}
async function loadHistory(){
 const coin=model.selected,id=++model.historySeq;
 $("coinHistory").innerHTML='<tr><td colspan="7">Loading saved V4 records…</td></tr>';
 try{
  const d=await get("/api/paper/v4/coin-history?coin="+encodeURIComponent(coin));
  if(id!==model.historySeq||coin!==model.selected)return;
  if(d.mode!=="ACTIVE_V4_ONLY_SAVED_COIN_HISTORY"||d.coin!==coin||
   d.engine!=="regime_v4_forward"||d.oldRecordsIncluded!==false||
   d.historicalBacktestsIncluded!==false||!Array.isArray(d.trades))
   throw Error("Mixed archive and V4 history rejected");
  model.coinHistory=d;
  const sorted=[...d.trades].sort((a,b)=>Date.parse(b.exitTime)-Date.parse(a.exitTime));
  $("coinHistory").innerHTML=sorted.length?sorted.map(t=>
   '<tr><td>'+e(riya(t.exitTime))+'</td><td>'+e(t.side)+'<br><small>'+
   e(t.signalPolicy??"V4")+'</small></td><td>'+px(t.entryPrice)+
   '</td><td>'+px(t.exitPrice)+'</td><td>'+px(t.qty)+'</td><td>'+
   e(t.reason)+'</td><td class="'+signedClass(t.netPnl)+'">'+
   pnl(t.netPnl)+'</td></tr>').join(""):
   '<tr><td colspan="7">No V4 exits yet. Old strategy records are in the archive, not in this table.</td></tr>';
 }catch(err){
  if(id===model.historySeq)$("coinHistory").innerHTML=
   '<tr><td colspan="7">New V4 history could not be verified: '+e(err.message)+'</td></tr>';
 }
}
function chartColors(){return {background:{type:"solid",color:"#101f2b"},textColor:"#a7bdc9"};}
function ensureChart(){
 if(model.chart)return;
 if(!window.LightweightCharts)throw Error("TradingView chart library is unavailable");
 const l=window.LightweightCharts;
 model.chart=l.createChart($("candleChart"),{
  autoSize:true,layout:chartColors(),
  grid:{vertLines:{color:"#1d3441"},horzLines:{color:"#1d3441"}},
  rightPriceScale:{borderColor:"#294454"},
  timeScale:{borderColor:"#294454",timeVisible:true,secondsVisible:false},
  crosshair:{mode:1}});
 model.series=model.chart.addSeries(l.CandlestickSeries,{
  upColor:"#45cfa9",downColor:"#fa8677",
  wickUpColor:"#45cfa9",wickDownColor:"#fa8677",
  borderUpColor:"#45cfa9",borderDownColor:"#fa8677"});
}
function wipeLines(){
 if(!model.series)return;
 for(const l of model.priceLines)try{model.series.removePriceLine(l);}catch{}
 model.priceLines=[];
}
function drawLine(price,label,color,dashed=true){
 if(!Number.isFinite(price)||price<=0||!model.series)return;
 const l=window.LightweightCharts;
 model.priceLines.push(model.series.createPriceLine({
  price,color,lineWidth:1,lineStyle:dashed?l.LineStyle.Dashed:l.LineStyle.Solid,
  axisLabelVisible:true,title:label}));
}
async function loadChart(force=false){
 if(model.loadingChart&&!force)return;
 const coin=model.selected,tf=model.tf,seq=++model.chartSeq;
 model.loadingChart=true;
 try{
  const data=await get("/api/paper/v4/chart?coin="+encodeURIComponent(coin)+
   "&tf="+encodeURIComponent(tf)+"&bars=320");
  if(seq!==model.chartSeq||coin!==model.selected||tf!==model.tf)return;
  if(data.mode!=="ACTIVE_V4_ONLY_SAVED_COIN_CHART"||
   data.coin!==coin||data.engine!=="regime_v4_forward"||
   data.oldRecordsIncluded!==false||!Array.isArray(data.candles)||
   !Array.isArray(data.markers)||!Array.isArray(data.positions))
   throw Error("Old strategy chart data was rejected");
  ensureChart();
  const candles=data.candles.filter(c=>Number.isFinite(c.open)&&Number.isFinite(c.time));
  model.series.setData(candles);
  if(window.LightweightCharts.createSeriesMarkers){
   const markers=data.markers.map(m=>({
    time:m.time,position:m.position,shape:m.shape,
    color:m.color,text:m.label,size:1.1})).sort((a,b)=>a.time-b.time);
   if(model.seriesMarkers)model.seriesMarkers.setMarkers(markers);
   else model.seriesMarkers=window.LightweightCharts.createSeriesMarkers(model.series,markers);
  }
  wipeLines();
  const curr=coinRow();
  if(curr?.open){
   drawLine(curr.open.entry,"V4 ENTRY","#53dabb",false);
   drawLine(curr.open.stop,"SAVED STOP","#ff9b76");
   drawLine(curr.open.target,"SAVED TARGET","#6ac9df");
  }
  const closed=candles.filter(b=>!b.provisional);
  // Liquidity is an OHLC swing estimate, not visible resting exchange orders.
  const liquidity=closed.slice(-20);
  if(liquidity.length>=20){
   const high=Math.max(...liquidity.map(b=>b.high)),
    low=Math.min(...liquidity.map(b=>b.low));
   drawLine(high,"BSL · 20-BAR OHLC HIGH","#8f9add");
   drawLine(low,"SSL · 20-BAR OHLC LOW","#b68acc");
   $("liquidityInfo").textContent="20 completed "+tf+" candles · BSL above "+
    px(high)+" · SSL below "+px(low)+" · OHLC estimate only";
  }else $("liquidityInfo").textContent="Insufficient completed price candles";
  const last=candles.at(-1);
  $("lastOhlc").textContent=last?
   "O "+px(last.open)+" · H "+px(last.high)+" · L "+px(last.low)+
   " · C "+px(last.close)+(last.provisional?" · CURRENT BAR (CHANGING)":" · CLOSED"):
   "No Binance candles";
  $("chartTime").textContent="Chart "+tf+" · "+candles.length+
   " real bars · "+data.markers.length+" V4 saved annotations";
  model.chart.timeScale().fitContent();
  $("chartError").textContent=data.unplacedMarkers?
   data.unplacedMarkers+" saved V4 markers fall outside these real candles; no artificial candles were created.":"";
 }catch(err){
  if(seq===model.chartSeq)$("chartError").textContent=
   "V4 chart unavailable: "+String(err?.message??err).slice(0,170);
 }finally{if(seq===model.chartSeq)model.loadingChart=false;}
}
async function updateAll(force=false){
 await loadOverview();
 if(force)await Promise.all([loadChart(true),loadHistory()]);
}
async function logout(){
 if(portal){
  try{
   const r=await fetch("/auth/logout",{method:"POST",credentials:"same-origin",
    headers:{"X-Basit-UI":"1",Accept:"application/json"}});
   if(!r.ok)throw Error("Could not end portal session");
   location.assign("/");
  }catch(err){$("chartError").textContent=String(err.message);}
 }else{sessionStorage.removeItem("basitAdminToken");location.reload();}
}
document.addEventListener("DOMContentLoaded",()=>{
 $("marketSearch").addEventListener("input",renderMarkets);
 for(const b of document.querySelectorAll("[data-tf]"))b.addEventListener("click",()=>{
  model.tf=b.dataset.tf;
  for(const x of document.querySelectorAll("[data-tf]"))
   x.classList.toggle("selected",x.dataset.tf===model.tf);
  void loadChart(true);
 });
 $("showAll").addEventListener("click",()=>{
  model.positionsFilter="all";$("showAll").classList.add("selected");
  $("showSelected").classList.remove("selected");renderPositions();});
 $("showSelected").addEventListener("click",()=>{
  model.positionsFilter="coin";$("showSelected").classList.add("selected");
  $("showAll").classList.remove("selected");renderPositions();});
 $("refreshNow").addEventListener("click",()=>void updateAll(true));
 $("refreshHistory").addEventListener("click",()=>void loadHistory());
 $("logout").addEventListener("click",()=>void logout());
 $("connectApi").addEventListener("click",()=>{
  const token=$("adminToken").value.trim();
  if(token)sessionStorage.setItem("basitAdminToken",token);
  $("adminToken").value="";
  void updateAll(true);
 });
 $("logout").hidden=!portal&&!sessionStorage.getItem("basitAdminToken");
 void updateAll(true);
 setInterval(()=>{if(!document.hidden)void loadOverview();},4000);
 setInterval(()=>{if(!document.hidden)void loadChart();},16000);
 document.addEventListener("visibilitychange",()=>{
  if(document.hidden)return;
  render();
  void updateAll(true);
 });
});
