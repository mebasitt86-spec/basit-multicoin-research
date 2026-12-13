"use strict";

// When displayed behind the existing signed-in Trading OS portal, all browser
// API calls stay on the authenticated SAME origin. No backend token is exposed.
const PORTAL_SESSION_DESK=location.pathname==="/desk"||location.pathname.startsWith("/desk/");
const API_BASE=PORTAL_SESSION_DESK?"/desk":"";
const COINS=["BTC","ETH","SOL","BNB","XRP","DOGE","ADA","LINK","AVAX","SUI","NIGHT","NEAR","UNI","AAVE","PEPE","TRX","LTC","BCH","XLM","HBAR","ETC","DOT","ATOM","FIL","ICP","SHIB","OP","ARB","TON","XAU","XAG"];
// Fixed, dated READ-ONLY NIGHT multiframe research. NOT live forward P&L.
// Source: GitHub Actions run 43588967142, 2026-11-14 UTC.
// 15m/30m/1h use 60 days; 4h uses 240 days and a different strategy
// selection/cost exposure from the isolated NIGHT forward paper account.
const NIGHT_FOUR_TIMEFRAME_AUDIT=Object.freeze({
 at:"2026-11-14",hypotheses:100,autoPromoted:false,status:"UNQUALIFIED",
 source:"https://github.com/mebasitt86-spec/basit-multicoin-research/actions/runs/43588967142",
 rows:[
  {tf:"15m",strategy:"Trend pullback · local trend + volume · fixed",
   train:286.787,review:-71.058,holdout:21.195,stress:7.597},
  {tf:"30m",strategy:"Channel breakout · local trend · ATR trail",
   train:316.400,review:-205.906,holdout:-60.593,stress:-90.600},
  {tf:"1h",strategy:"Channel breakout · unfiltered · ATR trail",
   train:549.144,review:-8.947,holdout:-160.346,stress:-244.307},
  {tf:"4h",strategy:"No training-approved selection",
   train:null,review:null,holdout:null,stress:null}
 ]});

// Fixed REAL source audit run (not live alerts): Binance 1488 closed 4h
// NIGHT bars + official FRED 10Y DGS10 / broad USD DTWEXBGS with 8-day lag.
// 32 predeclared models, ZERO train qualifiers; no auto promotion.
const NIGHT_MACRO_HYBRID_AUDIT=Object.freeze({
 date:"2026-11-14",bars:1488,hypotheses:32,trainQualified:0,
 data:{yieldDailyObservations:16201,dollarDailyObservations:5227},
 name:"NIGHT custom regime ensemble · yield + broad US dollar + BTC",
 status:"UNQUALIFIED",approved:false,live:false,
 url:"https://github.com/mebasitt86-spec/basit-multicoin-research/actions/runs/43596135201",
 pineUrl:"https://github.com/mebasitt86-spec/basit-multicoin-research/blob/main/tradingview/night-us10y-dxy-hybrid-v6.pine",
 fixed:[
 {period:"TRAIN",trades:6,gross:-8.873269,costs:0.547786,net:-9.421054,
  stopped:6,stressNet:-9.602949,pf:0},
 {period:"REVIEW",trades:5,gross:-7.419791,costs:0.339420,net:-7.759210,
  stopped:5,stressNet:-7.871356,pf:0},
 {period:"HOLDOUT",trades:2,gross:-1.187278,costs:0.137332,net:-1.324611,
  stopped:1,stressNet:-1.387988,pf:0.15777}
 ]});

function browserSidePaperTotals(m,now=Date.now()){
 // Ignore server-computed profits whose quote has expired on the client.
 // Never invent values for missing/duplicated positions.
 const stamp=Date.parse(m?.at??""),elapsed=now-stamp;
 const snapshotFresh=Number.isFinite(stamp)&&stamp>0&&elapsed>=0&&elapsed<=1500;
 const rows=Array.isArray(m?.positions)?m.positions:[];
 const byEngine={},verifiedPositions=new Set();
 for(const engine of ["baseline","challenger"]){
  const entries=rows.filter(x=>x.engine===engine),seen=new Map();
  for(const p of entries)seen.set(p.coin,(seen.get(p.coin)??0)+1);
  const valid=entries.filter(p=>snapshotFresh&&seen.get(p.coin)===1&&
    p.markStatus==="FRESH_EXECUTABLE_SIDE_ESTIMATE"&&
    Number.isFinite(p.netUnrealizedUSDT)&&Number.isFinite(p.quoteAgeMs)&&
    p.quoteAgeMs>=0&&p.quoteAgeMs+elapsed<=1500);
  for(const p of valid)verifiedPositions.add(p);
  const reported=m?.byEngine?.[engine]?.openCount;
  const openCount=Number.isSafeInteger(reported)&&reported>=0?
    Math.max(reported,seen.size):seen.size;
  byEngine[engine]={openCount,markedCount:valid.length,
    unmarkedCount:Math.max(0,openCount-valid.length),
    netForMarkedOnlyUSDT:valid.length?
      valid.reduce((sum,p)=>sum+p.netUnrealizedUSDT,0):null};
 }
 return {snapshotFresh,byEngine,verifiedPositions};
}
const el=id=>document.getElementById(id);
// Expire simulated mark-to-market data as a whole, not only the headline
// warning. A cached "FRESH" quote from 45+ seconds ago is no longer live.
const isFreshObservedTime=(input,now=Date.now(),maxAgeMs=45000)=>{
 const stamp=typeof input==="number"?input:Date.parse(input??"");
 return Number.isFinite(stamp)&&stamp<=now&&now-stamp>=0&&now-stamp<=maxAgeMs;
};
const isFreshTerminalSnapshot=(paperMarks,now=Date.now())=>
 isFreshObservedTime(paperMarks?.at,now);
const num=(v,d=2)=>typeof v==="number"&&Number.isFinite(v)?v.toLocaleString(undefined,{minimumFractionDigits:d,maximumFractionDigits:d}):"—";
const html=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"})[c]);
let model=null,coin="BTC",jobTimer=null,activeTab="overview",paperRefreshBusy=false,paperRequestVersion=0;
const px=v=>typeof v==="number"&&Number.isFinite(v)?v.toLocaleString(undefined,{minimumFractionDigits:v<0.01?8:v<1?5:2,maximumFractionDigits:v<0.01?10:v<1?7:4}):"—";

function notify(message,error=false){const t=el("toast");t.textContent=message;t.className="toast show"+(error?" error":"");setTimeout(()=>t.classList.remove("show"),9000);}
async function request(url,method="GET",body){
 const token=sessionStorage.getItem("basitAdminToken")??"";
 const safeRead=method==="GET";
 const tries=safeRead?3:1;
 for(let attempt=0;attempt<tries;attempt++){
  let r;
  try{
   r=await fetch(API_BASE+url,{method,credentials:"same-origin",
    headers:{"Accept":"application/json",...(PORTAL_SESSION_DESK?{"X-Basit-UI":"1"}:{}),
     ...(token?{"Authorization":`Bearer ${token}`}:{}),
     ...(body?{"Content-Type":"application/json"}:{})},
    body:body?JSON.stringify(body):undefined});
  }catch(e){
   if(safeRead&&attempt+1<tries){
    await new Promise(resolve=>setTimeout(resolve,400+attempt*1000));continue;
   }
   throw Error("Paper service connection failed: "+String(e?.message||e).slice(0,90));
  }
  // Single-replica Railway deploys can briefly return gateway 502/503/504.
  // Retry reads only; NEVER repeat PATCH/POST or simulate duplicate orders.
  if(safeRead&&[502,503,504].includes(r.status)&&attempt+1<tries){
   await new Promise(resolve=>setTimeout(resolve,400+attempt*1000));continue;
  }
  let payload;try{payload=await r.json();}
  catch{throw Error(`Server returned HTTP ${r.status} without JSON`);}
  if(!r.ok)throw Error(payload.error??`HTTP ${r.status}`);
  return payload;
 }
 throw Error("Paper service temporarily unavailable");
}

function setTab(value){
  activeTab=value;
  document.body.dataset.workspace=value;
  document.querySelectorAll(".tab").forEach(b=>{const active=b.dataset.tab===value;b.classList.toggle("active",active);b.setAttribute("aria-selected",String(active));});
  for(const key of ["overview","research","profile","paper"])el(key+"Panel").classList.toggle("hidden",key!==value);
  if(value==="overview"&&model){renderMonitor();window.BasitTradeChart?.refresh(true);}
}
const TERMINAL_SIDES=new Set(["positions","history","alerts"]);
const MOBILE_TERMINAL_VIEWS=new Set(["markets","chart","positions","history"]);
let activeTerminalSide="positions";
let activeMobileView="chart";
function setTerminalSide(view){
 if(!TERMINAL_SIDES.has(view))return;
 activeTerminalSide=view;
 document.querySelectorAll(".terminal-side-tab").forEach(button=>{
   const active=button.dataset.sideView===view;
   button.classList.toggle("active",active);
   button.setAttribute("aria-pressed",String(active));
 });
 document.querySelectorAll(".terminal-side-view").forEach(panel=>{
   panel.classList.toggle("hidden",panel.dataset.sidePanel!==view);
 });
 if(view==="history"){
   const fullList=el("monitorAllClosedList"),button=el("monitorAllClosed");
   // History view should always be visible, including after user previously hid it.
   // While a fetch is in progress the button is disabled: never double-toggle it.
   if(fullList?.classList.contains("hidden")&&!button?.disabled)
    button?.click();
 }
}
function setMobileTerminalView(view){
 if(!MOBILE_TERMINAL_VIEWS.has(view))return;
 activeMobileView=view;
 document.body.dataset.mobileView=view;
 document.querySelectorAll(".mobile-terminal-nav [data-terminal-view]").forEach(button=>{
   const active=button.dataset.terminalView===view;
   button.classList.toggle("active",active);
   button.setAttribute("aria-pressed",String(active));
 });
 if(view==="positions"||view==="history")setTerminalSide(view);
 if(view==="chart"){
   requestAnimationFrame(()=>window.BasitTradeChart?.refresh(true));
 }
 if(window.matchMedia("(max-width:900px)").matches){
   window.scrollTo({top:0,behavior:"instant"});
 }
}
function openCoinChartFromTrade(targetCoin,at=null,engine=null,historyKind=null){
 if(!COINS.includes(targetCoin))return;
 if(coin!==targetCoin&&model)selectCoin(targetCoin);
 setTab("overview");
 if(window.matchMedia("(max-width:900px)").matches)setMobileTerminalView("chart");
 if(Number.isFinite(at)&&at>0)window.BasitTradeChart?.focusTrade(targetCoin,at,engine,historyKind);
 else window.BasitTradeChart?.setCoin(targetCoin);
 if(!window.matchMedia("(max-width:900px)").matches)
   el("terminalChart")?.scrollIntoView({behavior:"smooth",block:"start"});
}
let priorOpenTradeKeys=null;
let priorExitTradeKeys=null;
let activePaperAlert=null;
let queuedPaperAlerts=[];
let savedClosedHistory=null;
let suiNewHistoryOnly=true;
let suiStrategyHistory=null,suiStrategyHistoryBusy=false,suiHistoryError=null;
async function loadSuiStrategyHistory(force=false){
 if(!model||suiStrategyHistoryBusy||(suiStrategyHistory&&!force))return;
 suiStrategyHistoryBusy=true;
 try{
  const data=await request("/api/paper/sui-strategy-history");
  if(data.mode!=="READ_ONLY_NEW_SUI_4H_PAPER_AND_HISTORICAL_HISTORY"||
     !Array.isArray(data.forwardPaper?.trades))throw Error("Invalid new SUI history response");
  suiStrategyHistory=data;suiHistoryError=data.historyError??null;
  window.BasitTradeChart?.setSuiHistory(data);
  window.BasitCoinLedger?.setHistorical("SUI",data);
 }catch(e){suiHistoryError=String(e?.message??e).slice(0,170);}
 finally{
  suiStrategyHistoryBusy=false;
  if(savedClosedHistory)renderSavedClosedHistory();
  if(coin==="SUI"){renderCoinEvidence();renderResearch();renderPaper();}
 }
}

let nightStrategyHistory=null,nightHistoryBusy=false,nightHistoryError=null;
async function loadNightStrategyHistory(force=false){
 if(!model||nightHistoryBusy||(nightStrategyHistory&&!force))return;
 nightHistoryBusy=true;
 try{
  const data=await request("/api/paper/night-strategy-history");
  if(data.mode!=="READ_ONLY_NIGHT_4H_EXPERIMENTAL_PAPER_AND_BACKTEST"||
     !Array.isArray(data.forwardPaper?.trades))throw Error("Invalid NIGHT history");
  nightStrategyHistory=data;nightHistoryError=data.historyError??null;
  window.BasitCoinLedger?.setHistorical("NIGHT",data);
 }catch(e){nightHistoryError=String(e?.message??e).slice(0,170);}
 finally{
  nightHistoryBusy=false;
  if(savedClosedHistory&&coin==="NIGHT")renderSavedClosedHistory();
  if(coin==="NIGHT"){renderCoinEvidence();renderResearch();renderPaper();}
 }
}
let historyRefreshing=false,lastHistorySyncAt=0;
async function syncSavedClosedHistory(){
 // Keep an already-open full history current when a new simulated exit is saved.
 // Do not refetch every 4-second quote tick or fabricate missing trade records.
 const host=el("monitorAllClosedList"),listVisible=host&&!host.classList.contains("hidden");
 if(!savedClosedHistory||!model||!listVisible||historyRefreshing||document.hidden)return;
 const sets=model.systemAudit?.ledgerSets;
 const expected=(sets?.baseline?.closed??0)+(sets?.challenger?.closed??0)+
   (model.suiStrategyRouting?.active?(model.suiFactorCanary?.performance?.trades??0):0)+
   (model.nightStrategyRouting?.active?(model.nightFactorPaper?.performance?.trades??0):0);
 if(expected===savedClosedHistory.total||Date.now()-lastHistorySyncAt<12000)return;
 lastHistorySyncAt=Date.now();historyRefreshing=true;
 try{
  const history=await request("/api/paper/all-trades");
  if(history.mode!=="READ_ONLY_COMPLETE_SAVED_PAPER_EXIT_HISTORY"||!Array.isArray(history.trades))
   throw Error("Invalid saved exit history");
  savedClosedHistory=history;renderSavedClosedHistory();
 }catch{
  el("monitorFullCount").textContent="New exits may be missing · reopen History to retry";
 }finally{historyRefreshing=false;}
}
const keyForOpen=p=>[p.engine,p.coin,p.side,p.entryAt??"",p.entry??""].join("|");
function humanExitReason(reason){
 const str=String(reason??"Unspecified");
 if(/TRAIL.*STOP|STOP.*TRAIL/i.test(str))return "Trailing stop";
 if(/STOP/i.test(str))return "Stop loss";
 if(/TARGET|TAKE_PROFIT|TP_TOUCH/i.test(str))return "Take profit";
 if(/TIME_EXIT|TIME_STOP/i.test(str))return "Time-based exit";
 if(/OPPOSITE_SIGNAL/i.test(str))return "Opposite strategy signal";
 return str.replaceAll("_"," ");
}
// Quote-driven positions store numeric UTC epoch milliseconds; historical exits
// can store ISO timestamps. Interpret both so "View chart" focuses correctly.
const paperAlertTimestamp=v=>{
 const ms=typeof v==="number"?v:typeof v==="string"&&/^[0-9]{11,14}$/.test(v)?
    Number(v):Date.parse(v??"");
 return Number.isSafeInteger(ms)&&ms>0?ms:null;
};
// Do not drop paper trade notifications when multiple signals arrive in one refresh.
// Position-open/closed events are detected only from actually SAVED paper ledgers.
const savedExitKey=t=>[t.engine,t.coin,t.side,t.entryTime??"",t.exitTime??"",
 t.entryPrice??"",t.exitPrice??"",t.reason??""].join("|");
function renderCurrentPaperAlert(){
 const banner=el("monitorNewTrade");
 if(!banner)return;
 if(!activePaperAlert)activePaperAlert=queuedPaperAlerts.shift()??null;
 if(!activePaperAlert){banner.classList.add("hidden");return;}
 const e=activePaperAlert,isExit=e.kind==="EXIT",remaining=queuedPaperAlerts.length;
 banner.classList.remove("hidden");
 el("monitorNewTradeTitle").textContent=(isExit?"Paper trade closed · ":"New PAPER trade opened · ")+
    e.coin+" "+e.side+(remaining?" · "+remaining+" more":"");
 const amount=e.netPnl;
 const net=amount==null||(typeof amount==="string"&&!amount.trim())||
   !Number.isFinite(Number(amount))?"P&L unverified":
   "Net "+(Number(amount)>=0?"+":"")+num(Number(amount),3)+" simulated USDT";
 const when=paperAlertTimestamp(e.at);
 const at=when?new Date(when).toLocaleString():"unknown time";
 const target=Number.isFinite(e.target)?(e.targetActive===false?"TRAIL reference ":"TP ")+px(e.target):
   "TP / trailing reference not verified";
 const notional=Number.isFinite(e.notional)?" · Size "+num(e.notional,2)+" simulated USDT":"";
 const setup=e.timeframe?" · "+e.timeframe+" "+String(e.strategy??"Saved signal").replaceAll("_"," "):"";
 el("monitorNewTradeDetail").textContent=isExit?
   (e.engine==="baseline"?"Original":e.engine==="challenger"?"Challenger":
     e.coin==="NIGHT"?"NIGHT 4h independent":"SUI 4h independent")+" position closed at "+at+
   " · Entry "+px(e.entry)+" · Exit "+px(e.exit)+" · "+humanExitReason(e.reason)+
   " · "+net+" · saved paper exit, not a broker fill.":
   (e.engine==="baseline"?"Original":e.engine==="challenger"?"Challenger":
     e.coin==="NIGHT"?"NIGHT 4h independent":"SUI 4h independent")+" position opened at "+at+
   " · Entry "+px(e.entry)+" · SL "+px(e.stop)+" · "+target+
   notional+setup+" · saved paper entry, not a broker order.";
 el("monitorNewTradeDismiss").textContent=remaining?"Next ("+remaining+")":"Dismiss";
}
function acknowledgePaperAlert(){
 activePaperAlert=null;renderCurrentPaperAlert();
}
function trackNewPaperPositions(positions,latestExits=[]){
 if(!Array.isArray(positions))return;
 const openKeys=new Set(positions.map(keyForOpen));
 const exitKeys=new Set((latestExits??[]).map(savedExitKey));
 const added=[];
 if(priorOpenTradeKeys!==null){
  for(const p of positions)if(!priorOpenTradeKeys.has(keyForOpen(p))){
   added.push({kind:"ENTRY",coin:p.coin,engine:p.engine,side:p.side,
    entry:p.entry,stop:p.stop,target:p.target,targetActive:p.targetActive,
    notional:p.notionalUSDT,timeframe:p.timeframe,strategy:p.strategy,
    at:p.entryAt??null});
  }
 }
 if(priorExitTradeKeys!==null){
  for(const t of latestExits??[])if(!priorExitTradeKeys.has(savedExitKey(t))){
   added.push({kind:"EXIT",coin:t.coin,engine:t.engine,side:t.side,
    entry:t.entryPrice,exit:t.exitPrice,at:t.exitTime??null,
    netPnl:t.netPnl,reason:t.reason});
  }
 }
 priorOpenTradeKeys=openKeys;priorExitTradeKeys=exitKeys;
 // Chronological queue: every observed new trade can be viewed individually.
 added.sort((x,y)=>(paperAlertTimestamp(x.at)??0)-(paperAlertTimestamp(y.at)??0));
 if(added.length)queuedPaperAlerts.push(...added);
 renderCurrentPaperAlert();
}
function renderNightSavedHistory(host,count){
 const saved=(savedClosedHistory?.trades??[]).filter(t=>t.coin==="NIGHT"&&t.engine==="night_volume_4h");
 const forward=nightStrategyHistory?.forwardPaper?.trades??saved;
 const historical=nightStrategyHistory?.historicalBacktest??null;
 const modelSnap=model?.nightFactorPaper;
 count.textContent="NIGHT 4H · "+forward.length+" saved forward exits · "+
    (historical?.tradeCount??"—")+" historical backtest exits";
 const net=arr=>{
  const x=arr.map(t=>t.netPnl).filter(Number.isFinite);
  return x.length?num(x.reduce((a,b)=>a+b,0),3)+" USDT":"NO SAVED EXITS";
 };
 const fixedTable=(rows,isHistoric)=>{
  const fields='<div class="table-scroll"><table class="data-table"><thead><tr>'+
   (isHistoric?'<th>Research period</th>':'')+
   '<th>Entry UTC</th><th>Exit UTC</th><th>Side</th><th>Entry price</th>'+
   '<th>Exit price</th><th>Quantity</th><th>Simulated net P&L</th><th>Reason</th>'+
   (isHistoric?'':'<th>Chart</th>')+'</tr></thead><tbody>';
  return fields+rows.map(t=>{
   const at=t.exitAt&&Date.parse(t.exitAt)?t.exitAt:"UNVERIFIED";
   return '<tr>'+(isHistoric?'<td>'+html(t.period)+'</td>':'')+
    '<td>'+html(t.entryAt??"UNVERIFIED")+'</td><td>'+html(at)+'</td>'+
    '<td>'+html(t.side)+'</td><td>'+px(t.entryPrice)+'</td>'+
    '<td>'+px(t.exitPrice)+'</td><td>'+px(t.quantity??t.qty)+'</td>'+
    '<td class="'+(t.netPnl<0?"monitor-red":"monitor-green")+'">'+num(t.netPnl,4)+
    ' USDT</td><td>'+html(humanExitReason(t.reason))+'</td>'+
    (isHistoric?'':'<td><button type="button" class="btn subtle" data-night-closed="'+
      html(t.exitAt??"")+'">View chart</button></td>')+'</tr>';
  }).join("")+'</tbody></table></div>';
 };
 const period=historical?.periods??{},stats=Object.entries(period).map(([name,x])=>
  '<div class="evidence-row"><strong>'+html(name)+'</strong><span>'+x.trades+
    ' trades · '+num(x.netPnl,3)+' USDT · Win '+x.wins+'/'+x.trades+
    ' · PF '+(x.profitFactor==null?"N/A":num(x.profitFactor,2))+'</span></div>').join("");
 const banner='<h3 class="subheading">NIGHT 4H · EXPERIMENTAL STRATEGY</h3>'+
  '<p class="evidence-warning">UNQUALIFIED. 4h channel breakout + relative volume at least 1.3× + ATR trail. Historical training was NOT profitable. Never treat a backtest as a forward fill. No broker orders.</p>';
 const funnel=modelSnap?.signalFunnel;
 const funnelBlock=funnel?
  '<div class="evidence-row"><strong>NIGHT 4h signal → paper entry audit</strong><span>'+
   funnel.closedSignals+' closed-bar signals · '+funnel.observedPaperEntries+
   ' saved quote-verified entries · '+funnel.unfilledNextBarSignals+
   ' signals without a saved entry · '+funnel.savedPaperExits+
   ' recorded exits</span></div>'+
  '<p class="small-note">Signal counts are from the retained journal only'+
   (funnel.historyAtCapacity?' (journal at capacity; older events may be unavailable)':'')+
   '. An unfilled paper signal does NOT prove a tradable market opportunity was missed.'+
   (funnel.pendingClosedSignal?' Pending signal: '+html(funnel.pendingClosedSignal)+'.':'')+
   '</p>':
  '<p class="small-note">NIGHT signal-to-fill data is not yet available.</p>';
 const forwardBlock='<h3 class="subheading">NIGHT · SAVED FORWARD PAPER TRADES</h3>'+
  '<p class="small-note">Initial capital 1,000 simulated USDT · Realized equity '+
   num(modelSnap?.realizedEquityUSDT??1000,2)+' USDT · '+forward.length+
   ' actual saved forward exits · Net '+html(net(forward))+
   ' · Strict observed quote, spread and top-book depth gates.</p>'+
  funnelBlock+fixedTable(forward,false)+
  (!forward.length?'<p class="monitor-empty">No verified NIGHT forward exit has been saved yet. No backdated fills invented.</p>':'');
 const backBlock='<h3 class="subheading">NIGHT · FULL HISTORICAL 4H BACKTEST</h3>'+
  '<p class="small-note">Historical OHLC NEXT-bar simulation. Costs 10 bps fee and 5 bps slippage each side. Training / review / holdout shown separately; this is NOT real performance.</p>'+
  (historical?
    '<p class="small-note">'+historical.studiedCandles+' closed 4h candles · '+
    html(historical.firstCandle)+' to '+html(historical.lastClosedCandle)+
    ' · '+historical.tradeCount+' hypothetical exits</p>'+
    stats+fixedTable(historical.trades??[],true):
    '<p class="monitor-empty">'+html(nightHistoryError?
     "NIGHT history unavailable: "+nightHistoryError:
     nightHistoryBusy?"Loading Binance NIGHT 4h history…":"NIGHT backtest not loaded.")+'</p>'+
    '<button type="button" class="btn subtle" id="nightHistoryRetry">Load NIGHT 4h historical records</button>');
 host.innerHTML=banner+forwardBlock+backBlock;
 host.querySelectorAll("[data-night-closed]").forEach(btn=>btn.addEventListener("click",()=>{
  const at=Date.parse(btn.dataset.nightClosed);
  if(Number.isFinite(at))openCoinChartFromTrade("NIGHT",at,"both");
 }));
 el("nightHistoryRetry")?.addEventListener("click",()=>void loadNightStrategyHistory(true));
}
// Gold and silver trades live in a separate FUTURES research service and
// are deliberately omitted from the crypto /api/paper/all-trades response.
// Query each metal's verified read-only source rather than showing false zero
// results for a selected metal in the main History panel.
const independentFuturesHistory=new Map(),independentFuturesInflight=new Map();
let independentFuturesSession=0;
function loadIndependentFuturesHistory(asset,force=false){
 if(!["XAU","XAG"].includes(asset)||!model)return Promise.resolve();
 const old=independentFuturesHistory.get(asset);
 if(!force&&old&&Date.now()-old.checkedAt<30000)return Promise.resolve();
 if(independentFuturesInflight.has(asset))return independentFuturesInflight.get(asset);
 const session=independentFuturesSession;
 const task=(async()=>{
  try{
   const data=await request("/api/paper/coin-history?coin="+asset);
   if(data?.mode!=="READ_ONLY_COIN_PAPER_HISTORY"||data.coin!==asset||
      data.liveOrders!==false||data.paperOnly!==true||
      !Array.isArray(data.trades)||!Array.isArray(data.engines)||
      data.trades.some(t=>t?.coin!==asset||t?.engine!=="metals_futures_paper"))
     throw Error("Independent Futures history was not verified");
   if(session===independentFuturesSession)
    independentFuturesHistory.set(asset,{data,checkedAt:Date.now(),error:null});
  }catch(e){
   if(session===independentFuturesSession)
    independentFuturesHistory.set(asset,{data:old?.data??null,
      checkedAt:Date.now(),error:String(e?.message??e).slice(0,145)});
  }finally{
   if(independentFuturesInflight.get(asset)===task)independentFuturesInflight.delete(asset);
   if(session===independentFuturesSession&&coin===asset&&savedClosedHistory&&model)
    renderSavedClosedHistory();
  }
 })();
 independentFuturesInflight.set(asset,task);
 return task;
}
function renderIndependentFuturesSavedHistory(host,count){
 const asset=coin,cached=independentFuturesHistory.get(asset);
 if(!cached||Date.now()-cached.checkedAt>30000)
  void loadIndependentFuturesHistory(asset);
 const data=cached?.data;
 const entries=(data?.trades??[]).filter(t=>t.coin===asset&&t.engine==="metals_futures_paper");
 const ledger=(data?.engines??[]).find(x=>x.engine==="metals_futures_paper")??null;
 const retained=entries.map(t=>t.netPnl).filter(Number.isFinite);
 const retainedNet=retained.length?retained.reduce((n,v)=>n+v,0):null;
 const realized=ledger?.realizedNetFromEquityUSDT;
 const realNet=Number.isFinite(realized)?realized:null;
 count.textContent=asset+" · "+(data?entries.length+" saved Futures exits":"Futures history loading");
 const moneyNet=v=>Number.isFinite(v)?(v>=0?"+":"")+num(v,3)+" USDT":"NOT VERIFIED";
 let body='<h3 class="subheading">'+html(asset)+' · SEPARATE FUTURES PAPER HISTORY</h3>'+
  '<p class="small-note">Gold/silver Futures paper exits are independent of every crypto '+
  'Original and Challenger ledger. No live orders. Funding, liquidation and broker '+
  'execution are not verified.</p>';
 if(cached?.error)
  body+='<p class="evidence-warning">Futures history refresh failed: '+html(cached.error)+
   ' · previously verified rows, if any, could be old.</p>';
 if(!data){
  host.innerHTML=body+'<p class="monitor-empty">'+(cached?.error?
   "No verified Futures records available.":"Loading separate provider Futures exits…")+
   '</p><button type="button" class="btn subtle" data-futures-retry="1">Retry Futures history</button>';
 }else{
  body+='<div class="evidence-row"><strong>Realized P&amp;L · Futures paper</strong><span>'+
   html(moneyNet(realNet))+' · saved provider equity minus initial Futures seed</span></div>'+
   '<div class="evidence-row"><strong>Retained completed exits</strong><span>'+
   entries.length+' · retained-only P&amp;L '+html(moneyNet(retainedNet))+
   (data.historyComplete===false?' · provider reports more exits than returned rows':'')+
   '</span></div>'+
   '<div class="table-scroll"><table class="data-table"><thead><tr>'+
   '<th>Entry UTC</th><th>Exit UTC</th><th>Side</th><th>Entry</th>'+
   '<th>Exit</th><th>Qty</th><th>Net P&amp;L</th><th>Reason</th><th>Chart</th>'+
   '</tr></thead><tbody>'+entries.map(t=>{
    const pnl=Number.isFinite(t.netPnl)?t.netPnl:null;
    return '<tr><td>'+html(t.entryAt??"UNVERIFIED")+'</td>'+
     '<td>'+html(t.exitAt??"UNVERIFIED")+'</td><td>'+
     html(t.side??"UNVERIFIED")+'</td><td>'+px(t.entryPrice)+'</td>'+
     '<td>'+px(t.exitPrice)+'</td><td>'+px(t.quantity)+'</td>'+
     '<td class="'+(pnl===null?"":pnl<0?"monitor-red":"monitor-green")+'">'+
     html(moneyNet(pnl))+'</td><td>'+html(humanExitReason(t.reason))+
     '</td><td><button type="button" class="btn subtle" data-futures-chart="'+
     html(asset)+'">Current chart</button></td></tr>';
   }).join("")+
   (entries.length?"":'<tr><td colspan="9">No verified retained Futures exits from the provider.</td></tr>')+
   '</tbody></table></div>'+
   '<p class="small-note">The current chart button shows available Futures OHLC; '+
   'it does not claim to replay a historical trade or guarantee old candles.</p>'+
   '<button type="button" class="btn subtle" data-futures-retry="1">Refresh Futures history</button>';
  host.innerHTML=body;
 }
 host.querySelectorAll("[data-futures-chart]").forEach(button=>
  button.addEventListener("click",()=>openCoinChartFromTrade(button.dataset.futuresChart)));
 host.querySelectorAll("[data-futures-retry]").forEach(button=>
  button.addEventListener("click",()=>void loadIndependentFuturesHistory(asset,true)));
}
function renderOrdinaryCoinSavedHistory(host,count){
 // Selecting an ordinary coin must NEVER open the independent SUI study.
 // Retained completed exits come only from the current selected paper coin;
 // original and challenger results remain separate.
 const selected=coin,records=Array.isArray(savedClosedHistory?.trades)?
  savedClosedHistory.trades.filter(t=>t?.coin===selected&&
   (t.engine==="baseline"||t.engine==="challenger")):[];
 const original=records.filter(t=>t.engine==="baseline");
 const challenger=records.filter(t=>t.engine==="challenger");
 const net=rows=>{
  const values=rows.map(t=>t.netPnl).filter(Number.isFinite);
  return values.length?(values.reduce((n,x)=>n+x,0)>=0?"+":"")+
    num(values.reduce((n,x)=>n+x,0),3)+" USDT":"NO RECORDED EXITS";
 };
 const metal=selected==="XAU"||selected==="XAG";
 count.textContent=selected+" · saved exits "+records.length+
   " · Original "+original.length+" · Challenger "+challenger.length;
 const heading='<h3 class="subheading">'+html(selected)+
  ' · SELECTED-COIN SAVED PAPER TRADE HISTORY</h3>'+
  '<p class="small-note">Only this coin appears here. Original and Challenger are '+
  'independent simulated ledgers, NOT a single portfolio. Saved exits are '+
  'retained records, not an assurance of complete lifetime history.</p>'+
  (metal?'<p class="evidence-warning">Metals futures run in a separate paper provider. '+
    'Open the selected-coin ledger for XAU/XAG futures exits, not this Spot journal.</p>':'')+
  '<div class="evidence-row"><strong>ORIGINAL · '+original.length+' saved exits</strong>'+
  '<span>Retained net '+html(net(original))+' · not Challenger profit</span></div>'+
  '<div class="evidence-row"><strong>CHALLENGER · '+challenger.length+' saved exits</strong>'+
  '<span>Retained net '+html(net(challenger))+' · not Original profit</span></div>';
 const table='<div class="table-scroll"><table class="data-table"><thead><tr>'+
  '<th>Engine</th><th>Entry UTC</th><th>Exit UTC</th><th>Side</th>'+
  '<th>Entry</th><th>Exit</th><th>Net P&amp;L</th><th>Reason</th><th>Chart</th>'+
  '</tr></thead><tbody>'+records.slice().sort((a,b)=>
    Date.parse(b.exitAt??"")-Date.parse(a.exitAt??"")).map(t=>{
   const pnl=Number.isFinite(t.netPnl)?t.netPnl:null;
   const validTime=Number.isFinite(Date.parse(t.exitAt??""));
   return '<tr><td>'+html(t.engine==="baseline"?"ORIGINAL":"CHALLENGER")+
    '</td><td>'+html(t.entryAt??"UNVERIFIED")+'</td>'+
    '<td>'+html(t.exitAt??"UNVERIFIED")+'</td>'+
    '<td>'+html(t.side??"UNVERIFIED")+'</td>'+
    '<td>'+px(t.entryPrice)+'</td><td>'+px(t.exitPrice)+'</td>'+
    '<td class="'+(pnl===null?"":pnl<0?"monitor-red":"monitor-green")+'">'+
    html(pnl===null?"NOT VERIFIED":(pnl>=0?"+":"")+num(pnl,4)+" USDT")+
    '</td><td>'+html(humanExitReason(t.reason))+'</td>'+
    '<td><button type="button" class="btn subtle"'+
    (validTime?'':' disabled')+' data-selected-exit-coin="'+html(selected)+
    '" data-selected-exit-engine="'+html(t.engine)+
    '" data-selected-exit-at="'+html(t.exitAt??"")+'">View chart</button></td></tr>';
  }).join("")+
  (records.length?"":'<tr><td colspan="9">No retained completed paper exits '+
   'for this selected coin. Open positions are shown separately.</td></tr>')+
  '</tbody></table></div>';
 host.innerHTML=heading+table;
 host.querySelectorAll("[data-selected-exit-at]").forEach(button=>
  button.addEventListener("click",()=>{
   const symbol=button.dataset.selectedExitCoin,at=Date.parse(button.dataset.selectedExitAt);
   if(symbol===coin&&Number.isFinite(at))
    openCoinChartFromTrade(symbol,at,button.dataset.selectedExitEngine);
  }));
}
function renderSavedClosedHistory(){
 const host=el("monitorAllClosedList"),count=el("monitorFullCount");
 if(!host||!savedClosedHistory)return;
 if(coin==="NIGHT")return renderNightSavedHistory(host,count);
 if(coin==="XAU"||coin==="XAG")return renderIndependentFuturesSavedHistory(host,count);
 if(coin!=="SUI")return renderOrdinaryCoinSavedHistory(host,count);
 // Frontend defense in depth: only the NEW 4h SUI forward ledger may render.
 const all=(savedClosedHistory.trades??[]).filter(t=>t.coin!=="SUI"||t.engine==="sui_volume_4h");
 const forward=all.filter(t=>t.coin==="SUI");
 const rows=suiNewHistoryOnly?forward:all;
 const validNet=list=>list.map(t=>t.netPnl).filter(Number.isFinite);
 const sum=list=>{const values=validNet(list);return !values.length?
   "No saved exits yet":num(values.reduce((n,v)=>n+v,0),3)+" USDT";};
 const back=suiStrategyHistory?.historicalBacktest??null;
 count.textContent="SUI NEW 4H HISTORICAL: "+(back?.tradeCount??"LOADING")+
   " simulated trades · new forward: "+forward.length;
 const header='<p class="monitor-empty">SUI 4H CHANNEL BREAKOUT + RELATIVE VOLUME + ATR TRAIL. Historical backtests and forward paper trades are NOT the same. No real orders.</p>'+
 '<h3 class="subheading">SUI NEW STRATEGY · SAVED FORWARD PAPER EXITS</h3>'+
 '<p class="small-note">Saved SUI 4h exits: '+forward.length+' · Net realized '+html(sum(forward))+
 ' · Initial simulated 1,000 USDT · Current realized '+num(model?.suiFactorCanary?.realizedEquityUSDT??1000,2)+
 ' USDT. No trade is added to this record until actually saved by the forward engine.</p>'+
 '<button type="button" class="btn subtle" id="historySuiNew">'+
 (suiNewHistoryOnly?"Show all other coins too":"Show ONLY SUI 4H new forward trades")+'</button>'+
 '<div class="table-scroll"><table><thead><tr><th>Exit</th><th>Coin / paper engine</th><th>Side</th>'+
 '<th>Entry</th><th>Exit price</th><th>Net P&L</th><th>Exit reason</th><th>Chart</th></tr></thead><tbody>'+
 rows.map(t=>{
  const profit=t.netPnl==null?null:Number(t.netPnl);
  const time=t.exitAt&&Number.isFinite(Date.parse(t.exitAt))?new Date(t.exitAt).toLocaleString():"Unverified";
  const pnl=profit==null?"—":(profit>=0?"+":"")+num(profit,3)+" USDT";
  const label=t.coin==="SUI"?"SUI 4H VOLUME · FORWARD PAPER":t.engine==="baseline"?"Original":"Challenger";
  return '<tr><td>'+html(time)+'</td><td>'+html(t.coin+" · "+label)+'</td><td>'+html(t.side)+
   '</td><td>'+px(t.entryPrice)+'</td><td>'+px(t.exitPrice)+'</td>'+
   '<td class="'+(profit==null?"":profit<0?"monitor-red":"monitor-green")+'">'+html(pnl)+'</td>'+
   '<td>'+html(humanExitReason(t.reason))+'</td>'+
   '<td><button class="btn subtle" type="button" data-closed-coin="'+html(t.coin)+
    '" data-closed-at="'+html(t.exitAt??"")+'" data-closed-engine="'+
    (t.coin==="SUI"?"both":"")+'">View chart</button></td></tr>';
 }).join("")+'</tbody></table></div>';
 const periods=back?.periods??{};
 const metric=(key,label)=>{
  const x=periods[key];
  return x?'<span class="small-note"><strong>'+label+'</strong>: '+x.trades+
   ' trades · '+num(x.netPnl,2)+' USDT · win '+x.wins+' / loss '+x.losses+
   ' · PF '+(x.profitFactor==null?"N/A":num(x.profitFactor,2))+'</span>':'';
 };
 const historicHeader='<h3 class="subheading">SUI NEW 4H STRATEGY · HISTORICAL BACKTEST RECORDS</h3>'+
 '<p class="small-note">Historical OHLC simulation on a 1,000 USDT starting ledger; NOT saved forward fills or proven future profits.'+
 ' Fee: 10 bps and slippage: 5 bps each side. Review and holdout were already inspected during research.</p>';
 let historic='';
 if(back){
  historic='<p class="small-note">Source: '+html(back.firstCandle)+' to '+
    html(back.lastClosedCandle)+' · '+back.studiedCandles+
    ' closed 4h candles · '+back.tradeCount+' simulated closed trades</p>'+
    '<div class="row">'+metric("TRAIN","Train")+' '+metric("REVIEW","Review")+
      ' '+metric("HOLDOUT","Holdout")+'</div>'+
    '<div class="table-scroll"><table><thead><tr><th>Period</th><th>Entry UTC</th>'+
    '<th>Exit UTC</th><th>Side</th><th>Entry price</th><th>Exit price</th>'+
    '<th>Quantity</th><th>Initial SL</th><th>Final trail SL</th>'+
    '<th>Target / trail reference (NOT TP)</th><th>Modeled entry + exit fees</th>'+
    '<th>Net P&L (USDT)</th><th>Reason</th><th>Chart</th></tr></thead><tbody>'+
    back.trades.map(t=>'<tr><td>'+html(t.period)+'</td><td>'+html(t.entryAt)+
      '</td><td>'+html(t.exitAt)+'</td><td>'+html(t.side)+'</td>'+
      '<td>'+px(t.entryPrice)+'</td><td>'+px(t.exitPrice)+'</td>'+
      '<td>'+px(t.quantity)+'</td><td>'+px(t.initialStop)+'</td>'+
      '<td>'+px(t.stopAtExit)+'</td><td>'+px(t.targetReference)+
      ' (reference only)</td><td>'+num((t.entryFee??0)+(t.exitFee??0),4)+
      '</td><td class="'+(t.netPnl<0?"monitor-red":"monitor-green")+
      '">'+num(t.netPnl,4)+'</td><td>'+html(humanExitReason(t.reason))+
      '</td><td><button type="button" class="btn subtle" data-sui-history-kind="backtest" data-sui-history-at="'+
      html(t.exitAt)+'">View chart</button></td></tr>').join("")+'</tbody></table></div>';
 }else historic='<p class="monitor-empty">'+html(suiHistoryError?
   "Historical backtest unavailable: "+suiHistoryError:
   suiStrategyHistoryBusy?"Loading real SUI 4h Binance candles and backtest records…":
   "Historical SUI 4h data not loaded yet.")+'</p>'+
   '<button type="button" id="retrySuiHistory" class="btn subtle">Load SUI 4h historical backtest</button>';
 host.innerHTML=historicHeader+historic+header;
 host.querySelectorAll("[data-sui-history-at]").forEach(button=>button.addEventListener("click",()=>{
  const at=Date.parse(button.dataset.suiHistoryAt);
  if(Number.isFinite(at))openCoinChartFromTrade("SUI",at,"both",button.dataset.suiHistoryKind);
 }));
 el("historySuiNew")?.addEventListener("click",()=>{
  suiNewHistoryOnly=!suiNewHistoryOnly;renderSavedClosedHistory();
 });
 el("retrySuiHistory")?.addEventListener("click",()=>void loadSuiStrategyHistory(true));
 host.querySelectorAll("[data-closed-coin]").forEach(b=>b.addEventListener("click",()=>{
  const c=b.dataset.closedCoin,at=Date.parse(b.dataset.closedAt);
  if(!COINS.includes(c)||!Number.isFinite(at))return;
  openCoinChartFromTrade(c,at,b.dataset.closedEngine||null);
 }));
}
function humanMonitorStatus(status){
 const translations={
  FRESH_EXECUTABLE_SIDE_ESTIMATE:"Fresh bid/ask estimate",
  INDICATIVE_ONLY_INSUFFICIENT_DEPTH:"Too little visible order-book depth",
  INDICATIVE_ONLY_WIDE_SPREAD:"Spread too wide for trade-size estimate",
  STALE_OR_FUTURE_QUOTE:"Quote too old for reliable estimate",
  NO_QUOTE:"No observed quote",
  SYMBOL_MISMATCH:"Market-symbol mismatch",
  INVALID_POSITION_OR_UNKNOWN_ENTRY_FEE:"Saved entry fields need verification",
  INVALID_PRICE:"Invalid market quote"
 };
 return translations[status]??String(status??"Not verified").replaceAll("_"," ");
}
let macroFetchBusy=false;
function renderMacroContext(){
 const host=el("macroContext");if(!host)return;
 const m=model?.macroContext??null,received=m?.asOf?Date.parse(m.asOf):null;
 const age=received?Date.now()-received:null;
 const old=!received||!Number.isFinite(received)||age<0||age>120*60000;
 const delayed=!old&&(age>15*60000||m?.sourceStatus==="STALE_PROVIDER_CACHE"||
    m?.sourceStatus==="DELAYED_PROVIDER");
 const pct=v=>Number.isFinite(v)?num(v,2)+"%":"NOT CONNECTED";
 const cell=(title,value,note,warning=false)=>
  '<div class="macro-cell'+(warning?' macro-uncertain':'')+'"><small>'+html(title)+'</small>'+
  '<strong>'+html(value)+'</strong><span>'+html(note)+'</span></div>';
 host.innerHTML=cell("USDT dominance · USDT.D",old?"UNVERIFIED":(delayed?"DELAYED ":"")+pct(m.usdtDominancePct),
    "Share of crypto market cap · not cash deposits",old||delayed)+
   cell("Bitcoin dominance · BTC.D",old?"UNVERIFIED":(delayed?"DELAYED ":"")+pct(m.btcDominancePct),
    "Relative market share; not immediate price direction",old||delayed)+
   cell("Crypto market · 24h",old?"UNVERIFIED":
      (Number.isFinite(m.marketCap24hChangePct)?(m.marketCap24hChangePct>=0?"+":"")+pct(m.marketCap24hChangePct):"UNVERIFIED"),
    "Total market-cap change, not exchange net flows",old||delayed)+
   cell("U.S. 10-year yield · daily",
    Number.isFinite(m?.us10YearYield?.value)?
      ((m.us10YearYield.status==="STALE_DAILY_REFERENCE"||m.us10YearYield.status==="STALE_PROVIDER_CACHE"?"STALE ":"DAILY ")+pct(m.us10YearYield.value)):
      "NOT AVAILABLE",
    m?.us10YearYield?.observationDate?
      "FRED H.15 "+m.us10YearYield.observationDate+" · NOT INTRADAY; cannot prove a 5-second lag":
      "No confirmed synchronized intraday Treasury feed",true)+
   cell("U.S. Dollar Index · DXY","NO LIVE FEED",
    "Different from USDT.D; dollar index uses points",true)+
   (m?.historicalYieldCorrelation?.state==="PASS"?
    ["BTC","XAU","XAG"].map(c=>{
     const x=m.historicalYieldCorrelation.assets?.[c];
     return cell("US10Y → "+(c==="XAU"?"Gold":c==="XAG"?"Silver":"Bitcoin")+" · daily study",
       x&&Number.isFinite(x.correlation)?"r = "+num(x.correlation,3):"UNVERIFIED",
       x?x.samples+" paired days · "+x.periodStart+" to "+x.periodEnd+" · next-day returns, NOT 5s":"No valid study",
       true);
    }).join(""):"");
 const extra=document.createElement("p");extra.className="macro-context-note";
 extra.textContent=old?
  "CoinGecko market snapshot unavailable or stale. 30 assets: 27 active Spot paper, TON observation only, gold/silver separate Futures paper.":
  "CoinGecko "+(delayed?"DELAYED ":"")+"global snapshot "+new Date(received).toLocaleString()+
  " · Higher USDT.D can happen when crypto prices fall, without new stablecoin inflows. 30 assets: 27 active Spot paper, TON observation only, gold/silver separate Futures.";
 host.append(extra);
 const daily=m?.historicalYieldCorrelation;
 if(daily?.state==="PASS"){
  const note=document.createElement("p");note.className="macro-context-note";
  note.textContent="Daily US10Y yield-to-next-day market correlations use historical matched dates, not 5-second changes. Near-zero r means weak linear relationship in this sample. Neither yield direction nor crypto dominance authorizes a new trade.";
  host.append(note);
 }
}
async function refreshMacroContext(force=false){
 if(!model||macroFetchBusy||(!force&&document.hidden))return;
 macroFetchBusy=true;
 try{
  const data=await request("/api/markets/macro-context");
  if(data?.mode!=="READ_ONLY_COIN_DOMINANCE"||data.autoTradingSignal!==false)
   throw Error("Invalid read-only macro data");
  model.macroContext=data;
 }catch(e){
  model.macroContext={sourceStatus:"NOT_AVAILABLE",providerError:String(e?.message??e)};
 }finally{macroFetchBusy=false;renderMacroContext();}
}
let metalsFetchBusy=false,metalsFetchPromise=null;
function renderMetalsTerminal(){
 const host=el("metalsTerminal");if(!host)return;
 const assets=model?.metals?.metals;
 if(!assets){host.innerHTML='<p class="monitor-empty">Metals Futures data not yet verified. No metal P&L is included in crypto totals.</p>';return;}
 host.innerHTML=["XAU","XAG"].map(c=>{
  const m=assets[c],name=c==="XAU"?"Gold":"Silver";
  if(!m)return '<div class="metal-term-card"><strong>'+name+'</strong><p>Feed unavailable · NOT PRICED</p></div>';
  const fresh=m.quoteFresh===true&&Number.isFinite(m.mark)&&
    isFreshObservedTime(model?.metals?.asOf)&&isFreshObservedTime(m.quoteAt,Date.now(),15000);
  const pnl=m.open?(fresh&&Number.isFinite(m.unrealizedNet)?(m.unrealizedNet>=0?"+":"")+num(m.unrealizedNet,3)+" USDT":"NOT PRICED"):
    "No open metal trade";
  const capital=Number.isFinite(m.realizedEquity)?num(m.realizedEquity,2)+" USDT":"Unverified";
  const markedEquity=fresh&&Number.isFinite(m.markToMarketEquity)?
    num(m.markToMarketEquity,2)+" USDT":
    !m.open&&Number.isFinite(m.realizedEquity)?num(m.realizedEquity,2)+" USDT (flat; realized only)":
    "NOT PRICED";
  return '<article class="metal-term-card"><div class="metal-term-title"><button type="button" class="btn subtle" data-metal-coin="'+c+'">'+name+' / '+c+'</button>'+
    '<span class="'+(fresh?"metal-fresh":"metal-unknown")+'">'+(fresh?"FUTURES QUOTE FRESH":"QUOTE STALE / UNKNOWN")+'</span></div>'+
    '<strong class="metal-term-price">'+(fresh?px(m.mark)+" USDT":"PRICE NOT VERIFIED")+'</strong>'+
    '<p>Strategy: '+html(String(m.strategy??"Unverified").replaceAll("_"," "))+' · '+html(m.timeframe)+'</p>'+
    '<p>Saved paper: '+(m.open?html(m.side)+" · entry "+px(m.entry)+" · SL "+px(m.stop)+" · TP "+px(m.target):"Flat / no position")+'</p>'+
    '<p>Estimated unrealized: <b>'+html(pnl)+'</b> · '+html(m.closed)+' closed</p>'+
    '<p>Initial '+num(m.initialCapital,2)+' USDT · Realized capital '+capital+
    ' · Estimated current '+markedEquity+'</p>'+
    '<small>Independent simulated Futures ledger · funding & liquidation not modeled</small></article>';
 }).join("");
 host.querySelectorAll("[data-metal-coin]").forEach(b=>b.addEventListener("click",()=>{
  openCoinChartFromTrade(b.dataset.metalCoin);
 }));
}
async function refreshMetals(force=false){
 if(!model||(!force&&document.hidden))return;
 // A forced request (including a user reload / feed-safety check) must WAIT
 // for any overlapping poll and then fetch again; never return old data as new.
 if(metalsFetchBusy){
  if(!force)return;
  if(metalsFetchPromise)await metalsFetchPromise;
 }
 if(!model)return;
 metalsFetchBusy=true;
 const work=(async()=>{
  try{
   const data=await request("/api/markets/metals");
   if(data?.mode!=="READ_ONLY_SEPARATE_METALS_TERMINAL"||data.realOrders!==false)
    throw Error("Invalid separate paper Futures data");
   model.metals=data;
  }catch{
   // Fail closed: unknown current values, never display a stale mark as live.
   model.metals=null;
  }finally{
   metalsFetchBusy=false;
   renderMetalsTerminal();renderCoinEvidence();updateWatchlistLive();renderCoins();
   window.BasitCoinLedger?.update(model);
   window.BasitTradeChart?.updateLiveQuote(model?.paperMarks,model?.marketQuotes,model?.metals,model?.suiFactorCanary,model?.nightFactorPaper);
  }
 })();
 metalsFetchPromise=work;
 try{await work;}
 finally{if(metalsFetchPromise===work)metalsFetchPromise=null;}
}
function renderLossDiagnostics(){
 const host=el("monitorLossAudit");if(!host)return;
 const d=model?.lossDiagnostics;
 if(d?.mode!=="READ_ONLY_SAVED_PAPER_LOSS_DIAGNOSTICS"){
  host.innerHTML='<p class="monitor-risk-radar-empty">Verified saved loss diagnostics are not yet available.</p>';return;
 }
 const b=d.totals?.baseline??{},c=d.totals?.challenger??{};
 const challengerSamples=Object.entries(d.perCoin??{}).map(([coin,record])=>
  ({coin,count:record?.challenger?.trades??0})).sort((a,b)=>b.count-a.count);
 const mostSampled=challengerSamples[0]??{coin:"NONE",count:0};
 const reviewCoinCount=challengerSamples.filter(x=>x.count>=30).length;
 const worstB=d.topLosingCoins?.baseline?.[0],worstC=d.topLosingCoins?.challenger?.[0];
 const baselineCohort=d.aggregateCohorts?.baseline??null;
 const challengerCohort=d.aggregateCohorts?.challenger??null;
 const directionNote=(o)=>{
  const x=o?.byDirection??{},l=x.LONG??{},h=x.SHORT??{};
  return "LONG "+(l.trades??0)+" exits, "+num(l.net??0,2)+
   " USDT · SHORT "+(h.trades??0)+" exits, "+num(h.net??0,2)+
   " USDT · retrospective only";
 };
 // V3 is a separate, independent PAPER experiment. Never add its
 // simulated equity to Original or Challenger balances.
 const v3Paper=model?.selectiveReversalV3??null;
 const v3Coins=Array.isArray(v3Paper?.coins)?v3Paper.coins:[];
 const v3Enabled=v3Coins.filter(x=>x.enabled===true);
 const v3Exits=v3Enabled.reduce((n,x)=>n+(x.closed??0),0);
 const v3Net=v3Enabled.reduce((n,x)=>n+(x.realizedNetUSDT??0),0);
 const v3Open=v3Enabled.filter(x=>x.open).length;
 const stop=challengerCohort?.byExitReason?.STOP??{};
 const cost=c.costAttribution??{};

 const ca=c.costAttribution??{};
 const ba=b.costAttribution??{};
 const costCoverage=String(ca.reconciledTrades??0)+" / "+String(c.closed??0);
 const cell=(label,value,note,bad=false)=>
   '<div class="risk-radar-cell'+(bad?' risk-radar-watch':'')+'"><small>'+html(label)+'</small><strong>'+html(value)+'</strong><span>'+html(note)+'</span></div>';
 host.innerHTML=cell("Original paper stops",String(b.stops??0)+" / "+String(b.closed??0),
   "Saved stop exits / completed · "+(b.losses??0)+" total losing trades",(b.stops??0)>0)+
   cell("Challenger paper stops",String(c.stops??0)+" / "+String(c.closed??0),
   "Saved stop exits / completed · "+(c.losses??0)+" losing trades",(c.losses??0)>0)+
   cell("Largest original drag",worstB?worstB.coin+" "+num(worstB.net,2)+" USDT":"NO EXITS",
     worstB?worstB.trades+" saved exits · "+worstB.losses+" losses":"No losses inferred",worstB?.net<0)+
   cell("Largest challenger drag",worstC?worstC.coin+" "+num(worstC.net,2)+" USDT":"NO EXITS",
     worstC?worstC.trades+" saved exits · "+worstC.losses+" losses":"No losses inferred",worstC?.net<0)+
   cell("Unfilled closed signals",String(b.unfilledSignals??0)+" / "+String(c.unfilledSignals??0),
     "Original / challenger; only retained saved events. Not proof trades were executable")+
   cell("Per-coin forward readiness",String(reviewCoinCount)+" / "+challengerSamples.length+" coins",
     (c.closed??0)+" exits across separate ledgers · most sampled "+mostSampled.coin+
     " "+mostSampled.count+"/30 exits · 5 distinct UTC days per half also required. No automatic promotion",
     reviewCoinCount===0)+
   cell("Challenger price P&L",ca.reconciledTrades?
     num(ca.pricePnlAfterSlippage,2)+" USDT":"NOT AUDITABLE",
     "Only reconciled trades; entry/exit prices ALREADY include modeled slippage",ca.pricePnlAfterSlippage<0)+
   cell("Challenger modeled fees",ca.reconciledTrades?
     num(ca.modeledFeesUSDT,2)+" USDT":"NOT AUDITABLE",
     "Entry + exit modeled fees on reconciled simulated trades; not broker charges")+
   cell("Challenger cost evidence",costCoverage+" trades",
     (ca.missingFields??0)+" missing fields · "+(ca.inconsistentTrades??0)+
     " mismatched records. Cost components exclude these trades",!!((ca.missingFields??0)+(ca.inconsistentTrades??0)))+
   cell("Original modeled fees",ba.reconciledTrades?
     num(ba.modeledFeesUSDT,2)+" USDT":"NOT AUDITABLE",
     String(ba.reconciledTrades??0)+" / "+String(b.closed??0)+
     " reconciled saved exits; simulated fees, not broker charges")+
   cell("Original price P&L before modeled fees",ba.reconciledTrades?
     num(ba.pricePnlAfterSlippage,2)+" USDT":"NOT AUDITABLE",
     "Reconciled trades only; simulated adverse slippage is already included in prices",
     ba.reconciledTrades>0&&ba.pricePnlAfterSlippage<0)+
   cell("Fill evidence limitations",String((b.fallback??0)+(c.fallback??0))+" FALLBACK",
     "Historical OHLC simulated exits are not broker fills",(b.fallback??0)+(c.fallback??0)>0)+
   cell("V3 failed-signal reversal · separate PAPER",v3Enabled.length?
     v3Exits+" exits · "+num(v3Net,2)+" USDT":"CANARY NOT ACTIVE",
     v3Enabled.map(x=>x.coin).join(", ")+" · "+v3Open+
     " open · independent 1,000 USDT per coin · do NOT include in ORIGINAL · experimental",
     v3Exits>0&&v3Net<0)+
   cell("Original LONG vs SHORT",baselineCohort?String(baselineCohort.count)+" exits": "NO SAVED EXITS",
     directionNote(baselineCohort),
     (baselineCohort?.byDirection?.LONG?.trades??0)>=30&&baselineCohort.byDirection.LONG.net<0||
     (baselineCohort?.byDirection?.SHORT?.trades??0)>=30&&baselineCohort.byDirection.SHORT.net<0)+
   cell("Challenger LONG vs SHORT",challengerCohort?String(challengerCohort.count)+" exits":"NO SAVED EXITS",
     directionNote(challengerCohort),challengerCohort?.byDirection?.LONG?.net<0||
      challengerCohort?.byDirection?.SHORT?.net<0)+
   cell("Challenger stop loss drag",stop.trades?num(stop.net,2)+" USDT":"NO SAVED STOP",
     (stop.trades??0)+" recorded STOP exits; "+(stop.losses??0)+
     " losing. Trail stops counted separately; not proof of wrong stop placement",(stop.net??0)<0)+
   cell("Challenger quote-to-quote evidence",String(challengerCohort?.verifiedRoundTrips??0)+
     " / "+String(challengerCohort?.count??0),
     "Saved Spot best-bid/ask on BOTH paper entry and exit; still not broker executions",
     (challengerCohort?.verifiedRoundTrips??0)<(challengerCohort?.count??0))+
   cell("Challenger fee attribution",String(cost.reconciledTrades??0)+" reconciled",
     num(cost.modeledFeesUSDT??0,2)+" USDT modeled fees for these exits; "+
     (cost.missingFields??0)+" lack full fields, "+(cost.inconsistentTrades??0)+
     " inconsistent. Modeled slippage already in saved prices; no broker-cost proof");
}
// The original/challenger audits are independent from the SUI/NIGHT forward
// 4h books. Present saved positions and exits in ONE terminal without ever
// summing their capital as one funded account or inventing OHLC fills.
function dedicatedPaperTerminal(now=Date.now()){
 const positions=[],exits=[],setups=[],accounts=[];
 const plans=[["SUI","sui_volume_4h",model?.suiFactorCanary],
   ["NIGHT","night_volume_4h",model?.nightFactorPaper]];
 for(const [coin,engine,record] of plans){
  if(record?.enabled!==true)continue;
  const name=coin==="SUI"?"SUI 4H VOLUME":"NIGHT 4H EXPERIMENT";
  accounts.push({coin,engine,name,realizedEquity:record.realizedEquityUSDT,
   count:record.performance?.trades??0,open:!!record.open});
  const p=record.open,mark=record.mark??{};
  if(p&&["LONG","SHORT"].includes(p.side)&&Number.isFinite(p.entry)&&
     p.entry>0&&Number.isFinite(p.stop)&&p.stop>0&&Number.isFinite(p.qty)&&p.qty>0){
   // A server mark has a validated observed quote at its own timestamp.
   // Check CLIENT delivery age as well; old values are NEVER shown as live P&L.
   const priced=mark.status==="FRESH_EXECUTABLE_SIDE_ESTIMATE"&&
      mark.topBookSufficient===true&&Number.isFinite(mark.estimatedNetPnlUSDT)&&
      Number.isFinite(mark.quoteAgeMs)&&mark.quoteAgeMs>=0&&mark.quoteAgeMs<=1500&&
      isFreshObservedTime(mark.asOf,now,5500);
   positions.push({coin,engine,side:p.side,entryAt:p.entryTime,entry:p.entry,
     stop:p.stop,qty:p.qty,notionalUSDT:p.qty*p.entry,
     target:null,targetReference:null,targetActive:false,
     timeframe:"4h",strategy:"channel_breakout + volume + atr_trail",
     exitMode:"atr_trail",trailArmed:!!p.trailActive,
     markStatus:priced?"FRESH_EXECUTABLE_SIDE_ESTIMATE":
       mark.status==="FRESH_EXECUTABLE_SIDE_ESTIMATE"?"EXPIRED_MARK_SNAPSHOT":
       mark.status??"QUOTE_NOT_VERIFIED",
     observedExitQuote:priced?mark.referencePrice:null,
     quoteAgeMs:priced?mark.quoteAgeMs:null,
     netUnrealizedUSDT:priced?mark.estimatedNetPnlUSDT:null,
     riskBudgetUSDT:null,trainingApproved:coin!=="NIGHT"?null:false});
  }
  for(const t of record.lastExits??[]){
   if(!paperAlertTimestamp(t.exitTime))continue;
   const side=t.side===1||t.side==="LONG"?"LONG":
      t.side===-1||t.side==="SHORT"?"SHORT":"UNSPECIFIED";
   exits.push({coin,engine,side,entryTime:t.entryTime,exitTime:t.exitTime,
     entryPrice:t.entryPrice??null,exitPrice:t.exitPrice??null,
     netPnl:t.netPnl??null,reason:t.reason??"UNSPECIFIED",
     executionSource:t.executionSource??"UNKNOWN"});
  }
  if(["LONG","SHORT"].includes(record.pendingSignal)){
   const signalTime=Number(record.pendingSignalTime),
     valid=Number.isSafeInteger(signalTime)&&signalTime>0,
     eligibleAt=valid?signalTime+4*3600000:null,
     expiresAt=valid?eligibleAt+4*3600000:null;
   const gate=valid&&now>=expiresAt?"SIGNAL_EXPIRED":
    valid&&now<eligibleAt?"WAITING_CANDLE_CLOSE":
    isFreshObservedTime(record.lastQuoteGate?.at,now,5500)?
      record.lastQuoteGate.reason??"WAITING_FRESH_SPOT_QUOTE":"WAITING_FRESH_SPOT_QUOTE";
   const q=model?.marketQuotes?.quotes?.[coin];
   const observed=isFreshObservedTime(q?.receivedAt,now,1500)&&q?.fresh===true;
   setups.push({coin,engine,side:record.pendingSignal,timeframe:"4h",
     gate,eligibleAt,expiresAt,quoteAgeMs:observed?q.ageMs:null,
     experimental:coin==="NIGHT"});
  }
 }
 // Four independent V3 accounts have their own saved fills and equity.
 // They do NOT consume or alter ORIGINAL/Challenger/SUI/NIGHT accounts.
 const v3=model?.selectiveReversalV3;
 if(v3?.mode==="INDEPENDENT_V3_SELECTIVE_REVERSAL_PAPER"){
  for(const record of v3.coins??[]){
   if(!record.enabled)continue;
   const engine="selective_v3_forward",coin=record.coin,p=record.open,mark=record.mark;
   accounts.push({coin,engine,name:"V3 "+coin+" reversal",
     realizedEquity:record.recordedEquityUSDT,
     count:record.closed??0,open:!!p});
   if(p&&["LONG","SHORT"].includes(p.side)&&Number.isFinite(p.entry)&&
      Number.isFinite(p.stop)&&Number.isFinite(p.qty)&&p.qty>0){
    const priced=mark?.markStatus==="FRESH_EXECUTABLE_SIDE_ESTIMATE"&&
      Number.isFinite(mark.netUnrealizedUSDT)&&
      Number.isFinite(mark.quoteAgeMs)&&mark.quoteAgeMs>=0&&
      mark.quoteAgeMs<=1500&&isFreshObservedTime(v3.asOf,now,1500)&&
      now-Date.parse(v3.asOf)+mark.quoteAgeMs<=1500;
    positions.push({coin,engine,side:p.side,entryAt:p.enteredAt,
      entry:p.entry,stop:p.stop,target:p.target,qty:p.qty,
      notionalUSDT:p.qty*p.entry,exitMode:"fixed",targetActive:true,
      timeframe:"30m",strategy:"V3 failed-signal reversal",
      markStatus:priced?"FRESH_EXECUTABLE_SIDE_ESTIMATE":
         mark?.markStatus==="FRESH_EXECUTABLE_SIDE_ESTIMATE"?
         "EXPIRED_MARK_SNAPSHOT":mark?.markStatus??"NO_FRESH_QUOTE",
      netUnrealizedUSDT:priced?mark.netUnrealizedUSDT:null,
      observedExitQuote:priced?mark.indicativeExitPrice:null,
      quoteAgeMs:priced?mark.quoteAgeMs:null,
      signalPolicy:p.policy,trainingApproved:false});
   }
   for(const t of record.lastExits??[]){
    if(!paperAlertTimestamp(t.exitTime))continue;
    exits.push({coin,engine,side:t.side,
      entryTime:t.entryTime,exitTime:t.exitTime,
      entryPrice:t.entryPrice,exitPrice:t.exitPrice,
      netPnl:t.netPnl??null,reason:t.reason??"UNKNOWN",
      executionSource:t.executionSource??"UNKNOWN",
      signalPolicy:t.policy??null});
   }
   if(["LONG","SHORT"].includes(record.pendingSignal)){
    setups.push({coin,engine,side:record.pendingSignal,timeframe:"30m",
      gate:record.lastGate?.reason??"WAITING_FRESH_SPOT_QUOTE",
      experimental:true,signalPolicy:record.pendingPolicy??null});
   }
  }
 }
 return {positions,exits,setups,accounts};
}
// Never interpret "no completed trades" as a dead scanner. Independently
// display SAVED closed signals, quote-verified entries and the open-position
// constraint for each research engine. This is read-only and never edits profiles.
function renderSignalFrequencyAudit(){
 const host=el("monitorSignalAudit"),summary=el("signalAuditCount");
 if(!host)return;
 const audit=model?.signalFrequency;
 if(audit?.mode!=="READ_ONLY_SAVED_SIGNAL_FREQUENCY_AUDIT"||
    !Array.isArray(audit.rows)||audit.rows.length!==31||
    audit.liveOrders!==false){
  host.innerHTML='<p class="monitor-empty">Saved per-coin signal counts are not yet verified.</p>';
  if(summary)summary.textContent="NOT VERIFIED";
  return;
 }
 const countRows=audit.rows.flatMap(r=>{
  if(!r.engines?.length)return [{coin:r.coin,kind:r.kind,engine:"EXTERNAL",
   code:r.code,reason:r.reason,savedSignals7d:null,
   savedEntries7d:null,unfilledSignalWindows7d:null,savedExits7d:null}];
  return r.engines.map(e=>({...e,coin:r.coin,kind:r.kind}));
 });
 const filter=el("signalAuditFilter")?.value??"low";
 const search=(el("signalAuditSearch")?.value??"").trim().toUpperCase();
 const flagged=r=>r.enabled===true&&(
  r.code==="SCAN_BEHIND"||r.code==="NO_SAVED_LEDGER"||
  r.code==="SIGNALS_WITHOUT_SAVED_ENTRY"||r.code==="NO_SAVED_SIGNALS_7D"||
  r.code==="LOW_SAVED_SIGNALS");
 const score=r=>r.code==="SCAN_BEHIND"?0:
   r.code==="SIGNALS_WITHOUT_SAVED_ENTRY"?1:
   r.code==="NO_SAVED_SIGNALS_7D"?2:
   r.code==="LOW_SAVED_SIGNALS"?3:
   r.code==="NO_SAVED_LEDGER"?4:r.code==="SIGNAL_PENDING"?5:
   r.code==="ALREADY_OPEN"?6:7;
 const selected=countRows.filter(r=>
  (!search||r.coin.includes(search))&&
  (filter==="none"?r.savedSignals7d===0&&r.enabled===true:
   filter==="unfilled"?r.enabled===true&&(r.unfilledSignalWindows7d>0||
       (r.savedSignals7d>0&&r.savedEntries7d===0)):true));
 if(filter==="low")selected.sort((a,b)=>score(a)-score(b)||a.coin.localeCompare(b.coin));
 else selected.sort((a,b)=>a.coin.localeCompare(b.coin)||a.engine.localeCompare(b.engine));
 const num7=v=>Number.isFinite(v)?String(v):"—";
 const formatAt=x=>{
  const millis=typeof x==="number"?x:Date.parse(x??"");
  return Number.isFinite(millis)&&millis>0?
   new Date(millis).toISOString().slice(5,16).replace("T"," ")+" UTC":"—";
 };
 const kind=e=>e==="baseline"?"ORIGINAL":e==="challenger"?"CHALLENGER":
  e==="sui_volume_4h"?"SUI 4H":e==="night_volume_4h"?"NIGHT 4H":"SEPARATE FUTURES";
 const active=countRows.filter(r=>r.enabled===true);
 const none=active.filter(r=>r.savedSignals7d===0).length;
 const withoutEntry=active.filter(r=>r.savedSignals7d>0&&r.savedEntries7d===0).length;
 const scanning=active.filter(r=>r.code==="SCAN_BEHIND").length;
 if(summary)summary.textContent=none+" no saved signals · "+withoutEntry+
   " signals/no entry · "+scanning+" scanner lag";
 let output='<p class="small-note">Saved event window: '+formatAt(audit.since)+
  " – "+formatAt(audit.at)+" · "+active.length+" enabled paper engines inspected. "+
  "Zero signals means zero in the RETAINED event journal, not proof the market offered none. "+
  "Events can be truncated. TON is disabled; metals use independent Futures paper.</p>";
 output+='<table class="data-table"><thead><tr><th>Coin</th><th>Engine</th>'+
   '<th>Signals 7d</th><th>Long / Short</th><th>Saved entries</th>'+
   '<th>Signals while open*</th><th>Unfilled windows</th><th>Saved exits</th>'+
   '<th>Exit &amp; trail</th><th>Open</th>'+
   '<th>Cause / state</th><th>Last processed</th></tr></thead><tbody>';
 output+=selected.map(r=>{
  const status=r.code==="NO_SAVED_SIGNALS_7D"?"NO RETAINED SIGNAL":
    r.code==="SIGNALS_WITHOUT_SAVED_ENTRY"?"SIGNAL WITHOUT ENTRY":
    r.code==="SCAN_BEHIND"?"SCANNER LAG":r.code.replaceAll("_"," ");
  const sampledGate=r.engine==="challenger"?
    model?.forwardChallengers?.coins?.[r.coin]?.recentEntryGateWindows?.at(-1):
    r.engine==="baseline"?
      model?.originalEntryGateObservations?.rows?.find(x=>x.coin===r.coin)?.windows?.at(-1):null;
  const sampleDesc=sampledGate?
    " · Observed gate samples SINCE RESTART for signal "+
    formatAt(sampledGate.signalAt)+": "+
    Object.entries(sampledGate.reasonSamples??{}).sort((a,b)=>b[1]-a[1])
     .map(([reason,n])=>reason.replaceAll("_"," ")+" × "+n).join(", ")+
    " (QUOTE CHECKS, NOT rejected trade counts)":
    r.savedSignals7d>0&&r.savedEntries7d===0?
      " · Historical quote-gate reasons were not retained; awaiting new eligible signal":"";
  const activeTrail=r.openExitMode==="atr_trail"?
    (r.openTrailArmed===true?"ARMED":"WAITING FOR FAVORABLE MOVE"):
    r.openExitMode==="fixed"?"FIXED TP/SL":"";
  const trailDesc=r.configuredExitMode?
    (r.configuredExitMode==="atr_trail"?"ATR TRAIL":"FIXED TP/SL")+
    (r.openExitMode&&r.openExitMode!==r.configuredExitMode?
      " · open uses "+r.openExitMode:"")+
    (activeTrail?" · "+activeTrail:"")+
    " · arm "+num7(r.trailArmEvents7d)+
    " · moves "+num7(r.trailUpdateEvents7d)+
    " · trail exits "+num7(r.trailStopExits7d):
    "NOT VERIFIED";
  const note=r.reason+(r.eventsAtCapacity?" · JOURNAL AT CAPACITY; COUNTS PARTIAL":"")+
    sampleDesc;
  return '<tr><td><button class="btn subtle" type="button" data-signal-coin="'+
   html(r.coin)+'">'+html(r.coin)+'</button></td><td>'+html(kind(r.engine))+
   '<small> '+html(r.timeframe??"")+'</small></td><td>'+num7(r.savedSignals7d)+
   '</td><td>'+num7(r.savedLongSignals7d)+' / '+num7(r.savedShortSignals7d)+
   '</td><td>'+num7(r.savedEntries7d)+'</td><td>'+
   num7(r.signalsDuringSavedOpenPosition7d)+'</td><td>'+
   num7(r.unfilledSignalWindows7d)+'</td><td>'+num7(r.savedExits7d)+
   '</td><td>'+html(trailDesc)+'</td><td>'+
   (r.open?"OPEN":r.pendingSignal?"PENDING "+html(r.pendingSignal):"—")+
   '</td><td><strong>'+html(status)+'</strong><small> · '+html(note)+
   '</small></td><td>'+formatAt(r.processedAt)+'</td></tr>';
 }).join("");
 output+=(selected.length?"":'<tr><td colspan="12">No saved engines match the selected filter.</td></tr>')+
  '</tbody></table>'+
  '<p class="small-note">Unfilled windows are retained NEXT-bar signal windows that ended '+
  'without a saved quote-based entry. Historical spread/depth/risk/quote '+
  'gate reasons are incomplete. New Challenger gate observations are sampled '+
  'in memory during valid signal windows, reset on deployment and do not '+
  'represent individual missed fills. *Signals while open counts only matches '+
  'in retained saved entry/exit intervals; other signals are NOT confirmed usable '+
  'entry opportunities. Trail moves apply from the NEXT closed candle and can '+
  'only improve the stop. Do not loosen rules based on counts. '+
  'No new strategy or live order was applied.</p>';
 host.innerHTML=output;
 host.querySelectorAll("[data-signal-coin]").forEach(b=>b.addEventListener("click",
  ()=>openCoinChartFromTrade(b.dataset.signalCoin)));
}

// Source-checked ORIGINAL account summary, independent from Challenger.
// Prices are only snapshot estimates for MARKED positions and are never
// represented as an aggregate of the missing/unpriced positions.
function renderOriginalDriftStatus(){
 const host=el("originalDriftStatus");if(!host)return;
 const data=model?.originalPerformanceDrift;
 if(!data||data.mode!=="READ_ONLY_ORIGINAL_PAPER_PERFORMANCE_DRIFT"||
  data.liveOrders!==false||data.autoChangeStrategy!==false){
  host.innerHTML='<p class="small-note">Original performance-change evidence is not yet verified. Saved trade history is never reset.</p>';
  return;
 }
 const esc=html;
 const money=x=>Number.isFinite(x)?(x>=0?"+":"")+num(x,2)+" USDT":"NOT VERIFIED";
 if(!data.exactCheckpointReconciled){
  const dated=data.timestampCohort?.after??data.afterCheckpoint;
  const short=dated?.byDirection?.SHORT,long=dated?.byDirection?.LONG;
  const forensic=data.checkpointForensics;
  const boundary=forensic?.mode==="READ_ONLY_RETAINED_CHECKPOINT_BOUNDARY"?forensic:null;
  const borderRows=(boundary?.boundaryRows??[]).map(t=>
    esc(t.coin)+" "+esc(t.side)+" "+esc(t.exitTime)+
    " · "+esc(t.reason??"UNKNOWN")+" · "+esc(money(t.netPnlUSDT))
  ).join(" | ");
  const boundaryDetail=boundary?
   '<div class="original-drift-grid">'+
   '<div><small>OLD SNAPSHOT / DATED RETAINED</small><strong>'+
   esc(boundary.referenceClosed+" / "+boundary.retainedBeforeDate)+
   '</strong><span>Count difference: '+esc(boundary.checkpointCountDifference)+'</span></div>'+
   '<div><small>SAVED FIRST-N NET</small><strong>'+
   esc(money(boundary.countPrefixNetUSDT))+
   '</strong><span>Old checkpoint: '+esc(money(boundary.referenceNetUSDT))+'</span></div>'+
   '<div><small>RETAINED BOUNDARY ROWS</small><strong>'+
   esc(boundary.boundaryRowsTotal)+'</strong><span>Combined: '+
   esc(money(boundary.boundaryNetUSDT))+'</span></div></div>'+
   '<p class="original-pulse-note">Retained rows near checkpoint: '+
   (borderRows||'None')+(boundary.boundaryRowsTruncated?' · More rows omitted.':'')+
   ' These rows are NOT missing fills; this only compares two different saved-history boundaries.</p>':"";
  host.innerHTML='<div class="original-drift-title">ORIGINAL · DATE-BASED LOSS INVESTIGATION <small>CHECKPOINT NOT EXACTLY RECONCILED</small></div>'+
   '<p class="original-research-warning">The prior profitable checkpoint cannot be matched exactly to retained exit timestamps ('+
   esc(data.comparisonStatus.replaceAll("_"," "))+'). Saved current net: '+
   esc(money(data.currentSavedNetUSDT))+'.</p>'+
   (dated?'<div class="original-drift-grid">'+
     '<div><small>EXITS AFTER DATE</small><strong>'+esc(dated.count)+
     '</strong><span>Not the precise saved-count cohort</span></div>'+
     '<div><small>DATED NET P&L</small><strong class="'+
      (dated.netUSDT<0?'monitor-red':'')+'">'+esc(money(dated.netUSDT))+'</strong></div>'+
     '<div><small>SHORT / LONG DATED NET</small><strong>'+
      esc(money(short?.netUSDT))+' / '+esc(money(long?.netUSDT))+
      '</strong><span>'+esc(dated.stops)+' stop exits · '+esc(dated.targets)+
      ' target exits</span></div></div>':'')+
   boundaryDetail+
   '<p class="original-pulse-note">These are retained trades dated after the checkpoint, NOT the exact change between two saved snapshots. Do not assume causation or alter open stops based on this partial comparison.</p>';
  return;
 }
 const old=data.checkpointRetained,recent=data.afterCheckpoint;
 const worst=(recent.byCoin??[]).filter(x=>x.netUSDT<0).slice(0,3)
  .map(x=>x.coin+" "+money(x.netUSDT)+" ("+x.count+" exits)").join(" · ");
 host.innerHTML='<div class="original-drift-title">ORIGINAL · WHY RECORDED P&L CHANGED <small>RECONCILED RETAINED PAPER EXITS</small></div>'+
  '<div class="original-drift-grid">'+
  '<div><small>BEFORE · '+esc(old.count)+' exits</small><strong>'+
   esc(money(old.netUSDT))+'</strong></div>'+
  '<div><small>AFTER · '+esc(recent.count)+' exits</small><strong class="'+
   (recent.netUSDT<0?'monitor-red':'')+'">'+esc(money(recent.netUSDT))+'</strong></div>'+
  '<div><small>AFTER · LONG / SHORT</small><strong>'+
   esc(recent.byDirection.LONG.count+" L / "+recent.byDirection.SHORT.count+" S")+
   '</strong><span>Long '+esc(money(recent.byDirection.LONG.netUSDT))+
   ' · Short '+esc(money(recent.byDirection.SHORT.netUSDT))+'</span></div>'+
  '</div><p class="original-pulse-note">After-checkpoint: '+recent.stops+
   ' saved stop exits, '+recent.targets+' saved target exits · '+recent.missingCostFields+
   ' exits missing complete fee fields.'+
   (worst?' Largest losing coins: '+esc(worst)+'.':'')+
   (data.comparisonMethod==="SAVED_TRADE_COUNT_AND_EQUITY_NOT_TIMESTAMP"?
     ' The trade-count/equity checkpoint matched, but exact exit timestamps did NOT align.':'')+
   ' Retrospective paper cohorts are not proof that a code update caused losses. Some older fills are unverified; no strategy changes were made.</p>';
}
function renderOriginalPulse(){
 const host=el("originalPulseValues"),note=el("originalPulseNote");
 if(!host)return;
 if(!model){host.innerHTML='<p class="monitor-empty">Sign in to check Original paper positions.</p>';return;}
 const marks=model.paperMarks??{},audit=model.systemAudit??{};
 const books=model.paper??{},profiles=model.profiles??{};
 const active=Object.entries(books).filter(([coin,b])=>
  profiles[coin]?.enabled===true&&Number.isFinite(b?.realizedEquity));
 const realized=Number.isFinite(model._baselineRealizedNet)?model._baselineRealizedNet:
  active.length?active.reduce((sum,[,b])=>sum+b.realizedEquity-(
   Number.isFinite(b.capital)?b.capital:1000),0):null;
 const opens=Number.isSafeInteger(marks.byEngine?.baseline?.openCount)?
  marks.byEngine.baseline.openCount:
  (audit.positions??[]).filter(p=>p.engine==="baseline").length;
 const closed=audit.ledgerSets?.baseline?.closed;
 const marked=marks.byEngine?.baseline?.markedCount??0;
 const pnl=marks.byEngine?.baseline?.netForMarkedOnlyUSDT;
 const asOf=marks.at, fresh=isFreshObservedTime(asOf,Date.now(),15000);
 const coverage=Number.isSafeInteger(opens)&&Number.isSafeInteger(marked)?
  marked+" of "+opens+" marked":"Coverage not verified";
 const quoteNet=opens===0?"NO OPEN TRADES":fresh&&marked>0&&Number.isFinite(pnl)?
  (pnl>=0?"+":"")+num(pnl,3)+" USDT":"NOT PRICED";
 const directions=(marks.positions??[]).filter(x=>x.engine==="baseline");
 const counts={LONG:directions.filter(x=>x.side==="LONG").length,
  SHORT:directions.filter(x=>x.side==="SHORT").length};
 const enabled=Object.values(profiles).filter(x=>x?.enabled===true&&
  x.coin!=="SUI"&&x.coin!=="NIGHT"&&x.coin!=="TON"&&
  x.coin!=="XAU"&&x.coin!=="XAG");
 const atr=enabled.filter(x=>x.exitMode==="atr_trail").length;
 const cells=[
  ["OPEN ORIGINAL",String(opens),counts.LONG+" LONG / "+counts.SHORT+" SHORT",""],
  ["CLOSED ORIGINAL",Number.isSafeInteger(closed)?String(closed):"NOT VERIFIED",
    "Saved exits · not Challenger history",""],
  ["REALIZED P&L",Number.isFinite(realized)?
    (realized>=0?"+":"")+num(realized,2)+" USDT":"NOT VERIFIED",
    "Saved independent Original equity delta",realized<0?"loss":""],
  ["UNREALIZED · MARKED",quoteNet,
    opens===0?"No saved open Original position":
    coverage+" · "+(marked<opens?"PARTIAL, missing is not zero":"all marked"),
    fresh&&Number.isFinite(pnl)&&pnl<0?"loss":""],
  ["ORIGINAL TRAILING",atr+" / "+enabled.length,
    (enabled.length-atr)+" fixed TP/SL · current profiles",""]
 ];
 host.innerHTML=cells.map(([label,value,sub,css])=>
  '<div class="original-pulse-cell '+css+'"><small>'+html(label)+
  '</small><strong>'+html(value)+'</strong><span>'+html(sub)+
  '</span></div>').join("");
 if(note){
  const when=asOf&&Number.isFinite(Date.parse(asOf))?
   new Date(asOf).toLocaleString("en-GB",{timeZone:"Asia/Riyadh",
     day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit",second:"2-digit",
     hour12:false})+" KSA":"time not verified";
  note.textContent="Paper-only independent coin ledgers · Market marks as of "+
   when+" · "+(fresh?"snapshot age under 15 seconds":"snapshot expired")+
   ". Unrealized P&L is partial unless every Original open has a fresh, sufficient-depth quote. "+
   "No live broker orders; SHORT trades are hypothetical derivatives.";
 }
 renderOriginalDriftStatus();
}
const originalExitCompareCache=new Map(),originalExitCompareInflight=new Map();
function originalExitProfileKey(profile){
 return JSON.stringify(["timeframe","strategy","direction","riskPct","maxExposurePct",
  "stopAtr","targetAtr","maxHoldingBars","exitMode","trailAtr","trailActivateR"]
  .map(k=>profile?.[k]));
}
function renderOriginalExitResearch(){
 const host=el("originalExitResults"),button=el("originalCompareExits"),
  heading=el("originalExitHeading");
 if(!host||!button)return;
 if(heading)heading.textContent=coin+" · FIXED TP/SL vs ATR TRAILING";
 const profile=model?.profiles?.[coin];
 const supported=!!profile?.enabled&&
  !["SUI","NIGHT","TON","XAU","XAG"].includes(coin);
 const cached=originalExitCompareCache.get(coin);
 const profileKey=originalExitProfileKey(profile);
 const isCurrent=cached?.profileKey===profileKey;
 const pending=originalExitCompareInflight.has(coin);
 button.disabled=!supported||pending;
 button.textContent=pending?"Comparing historical exits…":
   isCurrent?"Run comparison again":"Compare fixed vs ATR trail";
 if(!model){host.innerHTML='<p class="small-note">Sign in to inspect historical research.</p>';return;}
 if(!supported){
  host.innerHTML='<p class="small-note">'+html(coin)+
    ' does not use an active Original Spot model. Independent paper strategies are not changed.</p>';
  return;
 }
 if(!isCurrent){
  host.innerHTML='<p class="small-note">Current Original model: '+
   html(String(profile.strategy).replaceAll("_"," "))+' · '+html(profile.timeframe)+
   ' · saved exit mode '+html(profile.exitMode)+
   '. Run a read-only 2,400 closed-candle comparison. No profiles, saved trades or open stops are changed.</p>';
  return;
 }
 if(cached.error){
  host.innerHTML='<p class="original-research-warning">Comparison failed: '+
   html(cached.error)+'. Retry when the historical feed is available.</p>';return;
 }
 const r=cached.value;
 if(!r){host.innerHTML='<p class="small-note">Comparing recorded historical candles…</p>';return;}
 const rows=["train","review","holdout"].map(k=>{
  const fixed=r.runs.fixed[k],atr=r.runs.atr_trail[k],diff=r.differences[k];
  const color=(v)=>v===null?"":v<0?"monitor-red":"monitor-green";
  const money=(v)=>Number.isFinite(v)?(v>=0?"+":"")+num(v,2):"NOT VERIFIED";
  return '<tr><td>'+html(k.toUpperCase())+'</td>'+
   '<td>'+html(fixed.trades)+'</td><td class="'+color(fixed.netPnlUSDT)+'">'+
    html(money(fixed.netPnlUSDT))+'</td>'+
   '<td>'+html(atr.trades)+'</td><td class="'+color(atr.netPnlUSDT)+'">'+
    html(money(atr.netPnlUSDT))+'</td>'+
   '<td class="'+color(diff.atrTrailMinusFixedUSDT)+'">'+
    html(money(diff.atrTrailMinusFixedUSDT))+'</td>'+
   '<td>'+html(diff.sufficientPairedEvidence?"10+ exits each":"INSUFFICIENT EXITS")+
    '</td></tr>';
 }).join("");
 host.innerHTML='<p class="small-note">'+html(r.candles)+
  ' closed Binance Spot '+html(r.timeframe)+' candles · strategy '+
  html(String(r.strategy).replaceAll("_"," "))+' · '+html(r.direction)+
  ' · current Original exit '+html(r.currentSavedExitMode)+
  ' · historical seed 1,000 USDT · '+html(r.assumptions.feeBpsPerSide)+
  ' bps fee + '+html(r.assumptions.slippageBpsPerSide)+
  ' bps slippage per side.</p>'+
  '<div class="table-scroll"><table class="data-table original-exit-table">'+
  '<thead><tr><th>Period</th><th>Fixed exits</th><th>Fixed net USDT</th>'+
  '<th>Trail exits</th><th>Trail net USDT</th><th>Trail − fixed</th>'+
  '<th>Evidence</th></tr></thead><tbody>'+rows+'</tbody></table></div>'+
  '<p class="small-note">ATR trail arming is based on favorable CLOSED candles. Both models use the same strategy signals, but different hold times can produce different entries. Neither is a saved Original forward trade.</p>'+
  '<p class="original-research-warning"><strong>'+html(r.decision.replaceAll("_"," "))+
  '</strong> · No automatic switch. Historical candle fills cannot verify next-day performance, bid/ask execution or futures funding. Train/review/holdout samples are not independent forward validation.</p>';
}
async function loadOriginalExitComparison(){
 const selected=coin,profile=model?.profiles?.[selected];
 if(!profile?.enabled||["SUI","NIGHT","TON","XAU","XAG"].includes(selected)||
  originalExitCompareInflight.has(selected))return;
 const profileKey=originalExitProfileKey(profile);
 originalExitCompareInflight.set(selected,true);
 renderOriginalExitResearch();
 try{
  const result=await request("/api/research/original-exits?coin="+encodeURIComponent(selected));
  if(result?.mode!=="READ_ONLY_ORIGINAL_FIXED_VS_ATR_TRAIL_HISTORY"||
   result.coin!==selected||result.liveOrders!==false||
   result.autoApply!==false||!result.runs?.fixed||!result.runs?.atr_trail||
   !result.differences?.holdout)throw Error("Historical comparison response failed validation");
  originalExitCompareCache.set(selected,{value:result,profileKey,error:null});
 }catch(err){
  originalExitCompareCache.set(selected,{profileKey,value:null,
   error:String(err?.message??err).slice(0,200)});
 }finally{
  originalExitCompareInflight.delete(selected);
  if(selected===coin)renderOriginalExitResearch();
 }
}
// Independent forward canaries are research-only and NEVER count as
// Original/Challenger exits, capital, or open positions.
function renderStrictShortCanary(){
 const host=el("monitorStrictShort"),selected=el("shortRegimeSelected");
 const state=model?.shortRegimePaper,history=model?.shortRegimeHistorical;
 const verified=state?.mode==="INDEPENDENT_FORWARD_SHORT_REGIME_PAPER"&&
   state.autoPromotion===false&&state.liveOrders===false&&
   Array.isArray(state.coins)&&state.coins.length===2;
 const usd=n=>Number.isFinite(n)?(n>=0?"+":"")+num(n,3)+" USDT":"NOT VERIFIED";
 const research=c=>history?.mode==="READ_ONLY_SHORT_REGIME_HISTORICAL_CACHE"&&
  history.autoApply===false?history.results?.[c]:null;
 if(host){
  if(!verified){
   host.innerHTML='<p class="monitor-empty">Separate SHORT canary state not yet verified.</p>';
  }else{
   const lines=state.coins.map(r=>{
    const back=research(r.coin),hold=back?.periods?.holdout;
    const label=!r.configured?"NOT CONFIGURED":!r.initialized?"WAIT FIRST CLOSED CANDLE":
     r.open?"OPEN SHORT":r.pendingSignal?"PENDING SHORT":"WAITING FOR SIGNAL";
    const modeled=x=>x&&Number.isFinite(x.netPnlUSDT)?
     usd(x.netPnlUSDT)+" / "+x.trades+" history exits":"NOT VERIFIED";
    return '<tr><td><button type="button" class="btn subtle" data-strict-coin="'+
     html(r.coin)+'">'+html(r.coin)+'</button></td>'+
     '<td>'+html(label)+'</td><td>'+html(r.closed)+'</td>'+
     '<td class="'+(r.netPnlUSDT<0?"monitor-red":"")+'">'+
      html(r.configured?usd(r.netPnlUSDT):"—")+'</td>'+
     '<td>'+html(r.open?"SHORT · SL "+px(r.open.stop):"NONE")+'</td>'+
     '<td>'+html(r.originalSettingsMatch?"MATCHED":"ORIGINAL CONFIG DIFFERS / NOT READY")+'</td>'+
     '<td>'+html(modeled(hold?.unfiltered))+'</td>'+
     '<td>'+html(modeled(hold?.strict))+'</td></tr>';
   }).join("");
   host.innerHTML='<div class="table-scroll"><table class="data-table"><thead><tr>'+
    '<th>Coin</th><th>Separate forward status</th><th>Closed</th>'+
    '<th>Saved forward P&L</th><th>Open SHORT</th><th>Config check</th>'+
    '<th>Holdout: unfiltered (historical)</th><th>Holdout: strict (historical)</th>'+
    '</tr></thead><tbody>'+lines+'</tbody></table></div>'+
    '<p class="small-note">Each NEW forward ledger starts at 1,000 simulated USDT with at most 0.25% risk and 8% exposure. No historical entries are imported. Historical holdout is modeled OHLC, NOT forward fills, and is never a reason to auto-promote a rule.</p>';
   host.querySelectorAll("[data-strict-coin]").forEach(b=>b.addEventListener("click",
     ()=>openCoinChartFromTrade(b.dataset.strictCoin)));
  }
 }
 if(!selected)return;
 if(!["LINK","NEAR"].includes(coin)){
   selected.style.display="none";selected.innerHTML="";return;
 }
 selected.style.display="";
 const item=verified?state.coins.find(x=>x.coin===coin):null,back=research(coin);
 if(!item){
   selected.innerHTML='<p class="small-note">Separate '+html(coin)+
     ' short canary has no verified forward status.</p>';return;
 }
 const rows=back?.periods?["train","review","holdout"].map(period=>{
   const x=back.periods[period];
   return '<tr><td>'+html(period.toUpperCase())+'</td>'+
    '<td>'+html(x.shortSignalsBeforeFilter)+'</td>'+
    '<td>'+html(x.shortSignalsAfterFilter)+'</td>'+
    '<td>'+html(usd(x.unfiltered.netPnlUSDT))+' / '+x.unfiltered.trades+'</td>'+
    '<td>'+html(usd(x.strict.netPnlUSDT))+' / '+x.strict.trades+'</td></tr>';
 }).join(""):null;
 selected.innerHTML='<div class="original-exit-head"><div><small>RESEARCH ONLY · NOT ORIGINAL CAPITAL</small>'+
  '<strong>'+html(coin)+' · Separate stricter SHORT-entry paper</strong></div></div>'+
  '<p class="small-note">Independent forward CLOSED '+html(item.closed)+
  ' · saved realized '+html(item.configured?usd(item.netPnlUSDT):"NOT VERIFIED")+
  ' · '+html(item.open?"OPEN SHORT, SL "+px(item.open.stop):
     item.pendingSignal?"SHORT SIGNAL PENDING VALID QUOTE":"NO OPEN FORWARD TRADE")+
  '. Fixed TP/SL and smaller independent simulated risk. Original positions and stops are unchanged.</p>'+
  (rows?'<div class="table-scroll"><table class="data-table original-exit-table">'+
   '<thead><tr><th>Period</th><th>Raw short signals</th><th>Strict accepted</th>'+
   '<th>Raw modeled net / exits</th><th>Strict modeled net / exits</th></tr></thead>'+
   '<tbody>'+rows+'</tbody></table></div>'+
   '<p class="original-research-warning">'+html(back.decision.replaceAll("_"," "))+
   ' · Modeled historical trade results are not saved forward fills or profit proof.</p>':
   '<p class="small-note">Historical train/review/holdout evidence not yet verified.</p>')+
  '<p class="small-note">No automatic change to Original/Challenger and no Telegram alerts from this unqualified experimental account.</p>';
}
function renderOriginalScannerStatus(){
 const host=el("chartOriginalScanner");if(!host)return;
 if(!model||!coin){host.textContent="Sign in to check Original paper trade signals.";return;}
 const all=model.signalFrequency,readAt=Date.parse(all?.at??"");
 const recent=Number.isFinite(readAt)&&Date.now()>=readAt&&Date.now()-readAt<=90000;
 const row=Array.isArray(all?.rows)?all.rows.find(x=>x.coin===coin):null;
 const diag=row?.engines?.find(x=>x.engine==="baseline")??null;
 const special=coin==="SUI"?"SUI uses its new independent 4H forward paper strategy. Old SUI Original is archived and does not open new positions.":
   coin==="NIGHT"?"NIGHT uses an independent experimental 4H paper engine; it does not run the Original strategy.":
   coin==="XAU"||coin==="XAG"?"Metals use separate Futures paper ledgers, not this crypto Original engine.":
   coin==="TON"?"TON Original scanner is disabled. Observation-only market; no new paper entries expected.":null;
 const title='<div class="chart-original-scanner-head"><strong>'+
  html(coin)+' · ORIGINAL TRADE ACTIVITY</strong><small>'+
  (recent?"READ-ONLY SAVED SCANNER AUDIT":"AUDIT UNAVAILABLE OR OLD")+'</small></div>';
 if(special){host.innerHTML=title+'<p class="chart-original-reason">'+html(special)+'</p>';return;}
 if(!diag||!recent){
  host.innerHTML=title+'<p class="chart-original-reason">Original scanner status not verified from a recent saved audit. Do not interpret this as zero signals or zero trades. Use Update to refresh.</p>';
  return;
 }
 const n=x=>Number.isSafeInteger(x)&&x>=0?String(x):"NOT VERIFIED";
 const date=x=>{
  const stamp=typeof x==="number"?x:Date.parse(x??"");
  return Number.isFinite(stamp)&&stamp>0?
   new Date(stamp).toLocaleString("en-GB",{timeZone:"Asia/Riyadh",day:"2-digit",
    month:"short",hour:"2-digit",minute:"2-digit",hour12:false})+" KSA":"NOT VERIFIED";
 };
 const stateName={
  ALREADY_OPEN:"OPEN POSITION · NO SECOND ORIGINAL ENTRY",
  SIGNAL_PENDING:"WAITING FOR VERIFIED NEXT-BAR QUOTE",
  OBSERVED_SIGNAL_ACTIVITY:"NO OPEN POSITION · AWAITING NEW SIGNAL",
  LOW_SAVED_SIGNALS:"LOW SAVED SIGNAL ACTIVITY",
  NO_SAVED_SIGNALS_7D:"NO RETAINED SIGNALS IN 7 DAYS",
  SIGNALS_WITHOUT_SAVED_ENTRY:"SAVED SIGNALS BUT NO VERIFIED ENTRIES",
  SCAN_BEHIND:"SCANNER BEHIND · CHECK DATA",
  NO_SAVED_LEDGER:"NO SAVED ORIGINAL LEDGER",
  DISABLED:"ORIGINAL ENGINE DISABLED"
 };
 const stateLabel=stateName[diag.code]??String(diag.code??"UNVERIFIED").replaceAll("_"," ");
 const extra=diag.open?"An Original position is already saved. One Original position per coin can be open at a time.":
  diag.pendingSignal?"A saved "+diag.pendingSignal+" signal is awaiting a fresh quote in its eligible next-candle window.":
  diag.code==="SCAN_BEHIND"?"Saved candle processing is behind; investigate before expecting new entries.":
  "No Original position or pending signal is saved now. The next entry needs a newly closed strategy signal, a timely bid/ask quote and passing spread, depth and cost checks.";
 const saved=model.paper?.[coin];
 const entryObs=model.originalEntryGateObservations?.rows?.find(r=>r.coin===coin);
 const latestObs=entryObs?.windows?.at(-1);
 const liveGate=model.pendingEntryGates?.find(r=>r.coin===coin);
 const priorityData=model.originalEntryRanking;
 const priorityFresh=priorityData&&Number.isFinite(Date.parse(priorityData.at))&&
  Date.now()-Date.parse(priorityData.at)>=0&&Date.now()-Date.parse(priorityData.at)<12000;
 const ownPriority=priorityFresh?
  priorityData.ready?.find(r=>r.coin===coin)??priorityData.blocked?.find(r=>r.coin===coin):null;
 const gateHuman=reason=>({
  NO_FRESH_SPOT_QUOTE:"QUOTE TOO OLD",
  SPREAD_TOO_WIDE:"SPREAD TOO WIDE",
  INSUFFICIENT_TOP_OF_BOOK_DEPTH:"NOT ENOUGH VISIBLE DEPTH",
  BELOW_MINIMUM_NOTIONAL_OR_INVALID_COST_AWARE_RISK:"COST-AWARE RISK SIZE INVALID",
  INVALID_RISK_OR_ATR:"RISK / ATR INVALID",
  ENTRY_GATE_ELIGIBLE:"ENTRY GATES PASSED IN OBSERVED SAMPLE",
  SIGNAL_EXPIRED:"NEXT-BAR SIGNAL EXPIRED",
  SIGNAL_CANDLE_STILL_OPEN:"SIGNAL CANDLE NOT CLOSED",
  NO_VERIFIED_CLOSED_SIGNAL:"NO CLOSED STRATEGY SIGNAL"
 }[reason]??String(reason??"NOT VERIFIED").replaceAll("_"," "));
 const sampledReasons=latestObs?.reasonSamples??{};
 const sorted=Object.entries(sampledReasons).sort((a,b)=>b[1]-a[1]);
 const sampleDescription=latestObs?
  '<p class="chart-original-reason"><strong>OBSERVED ENTRY GATE · '+html(date(latestObs.lastSampleAt))+
  '</strong> · '+n(latestObs.samples)+' sampled quote checks on the latest observed signal ('+
  html(date(latestObs.signalAt))+'). '+
  (sorted.length?sorted.slice(0,4).map(([reason,count])=>
   html(gateHuman(reason))+' × '+n(count)).join(' · '):'No gate reasons recorded')+
  '. '+(latestObs.savedEntryAt?'SAVED PAPER ENTRY at '+html(date(latestObs.savedEntryAt)):
     'No saved entry confirmed by this sample history')+'.</p>':
  '<p class="chart-original-reason">No Original entry-gate samples retained since this Railway start. This does not prove any trades were missed.</p>';
 const currentGate=liveGate?
  '<p class="chart-original-reason"><strong>RIGHT NOW / PENDING SIGNAL:</strong> '+
   html(gateHuman(liveGate.gate))+
   (Number.isFinite(liveGate.quoteAgeMs)?' · quote age '+Math.max(0,Math.round(liveGate.quoteAgeMs))+' ms':'')+
   ' · expires '+html(date(liveGate.expiresAt))+'</p>':'';
 const ownOpportunity=ownPriority?
  '<p class="chart-original-reason"><strong>CROSS-COIN ENTRY PRIORITY:</strong> '+
   (ownPriority.state==="READY"?"Rank #"+n(ownPriority.priority)+" · modeled net reference "+
     num(ownPriority.netReferenceR,2)+"R · "+html(ownPriority.side):
    "Entry blocked: "+html(String(ownPriority.reason).replaceAll("_"," ")))+
   ' · '+(priorityData.entryCapacity?.allowed===false?
   "No new slot available; existing positions must close first.":"Current snapshot; no guaranteed fill.")+'</p>':'';
 const contradict=typeof saved?.open==="boolean"&&saved.open!==diag.open?
  '<p class="chart-original-error">Inconsistent open-position audit. Refresh; do not assume a new trade.</p>':"";
 const items=[
  ["STATE",stateLabel],
  ["SIGNALS · LAST 7D",n(diag.savedSignals7d)],
  ["SAVED ENTRIES · 7D",n(diag.savedEntries7d)],
  ["CLOSED TRADES · TOTAL",n(saved?.tradeCount)],
  ["LAST PROCESSED",date(diag.processedAt)]
 ];
 host.innerHTML=title+'<div class="chart-original-cells">'+items.map(([label,value])=>
  '<div><small>'+html(label)+'</small><strong>'+html(value)+'</strong></div>').join("")+
  '</div><p class="chart-original-reason">'+html(extra)+'</p>'+
  '<small class="chart-original-note">Strategy '+html(diag.strategy??"UNVERIFIED")+
  ' · timeframe '+html(diag.timeframe??"—")+' · scan checked '+html(date(diag.scannedAt))+
  ' · retained-event counts can be incomplete'+
  (diag.eventsAtCapacity?" (event journal at capacity)":"")+
  '. This is PAPER ONLY; entries must not be invented.</small>'+
  currentGate+ownOpportunity+sampleDescription+
  '<small class="chart-original-note">Entry-gate counters are capped, in-memory checks since deployment. They are NOT separate missed trades, real fills, or reconstructed historical quotes.</small>'+contradict;
}

function renderV4FrequencyResearch(){
 const host=el("v4FrequencyResearch");if(!host)return;
 const research=model?.v4FrequencyResearch;
 if(!research){
  host.innerHTML='<span class="monitor-risk-radar-empty">Independent frequency test data is not available.</span>';return;
 }
 const cell=(label,value,note,watch=false)=>
  '<div class="risk-radar-cell'+(watch?' risk-radar-watch':'')+'"><small>'+html(label)+
  '</small><strong>'+html(value)+'</strong><span>'+html(note)+'</span></div>';
 const renderSide=(name,s,side)=>{
  if(s?.enabled===false)return cell(name,"UNAVAILABLE",s?.initError??"Research engine not initialized",true);
  const pending=(s.pendingSignals??0),open=(s.openPositions??0);
  const status=[open+" open",pending+" pending"].join(" · ");
  const net=Number.isFinite(s.realizedNetUSDT)?num(s.realizedNetUSDT,4)+" USDT":"Not available";
  const sample=(s.closedTrades??0)+" closed · "+(s.entries??0)+" entries";
  const top=(s.coins??[]).filter(x=>x.open||x.pending).slice(0,4).map(x=>
    x.coin+" "+(x.open?.side??x.pending??side)).join(", ");
  return cell(name,status,sample+" · simulated net "+net+
    (top?" · "+top:" · waiting for qualifying setup"),open>0||pending>0);
 };
 host.innerHTML=
  renderSide("Long frequency test",research.long,"LONG")+
  renderSide("Short frequency test",research.short,"SHORT")+
  cell("Safety / validation","PAPER ONLY",
   "0.05% risk per position · separate virtual wallets · no live orders · no auto-promotion")+
  '<div class="risk-radar-cell"><small>Purpose</small><strong>Measure frequency separately</strong><span>These candidates do not change original V4 signals, existing positions, stops, or P&amp;L. Profitability is not established.</span></div>';
}

function renderMonitor(){
  renderOriginalPulse();renderOriginalExitResearch();renderOriginalScannerStatus();renderV4FrequencyResearch();
 const panel=el("overviewPanel");if(!panel)return;
 const status=el("monitorStatus"),updated=el("monitorUpdated"),kpis=el("monitorKpis");
 if(!model){
  status.textContent="SIGN IN TO VIEW";status.className="monitor-state";
  updated.textContent="Sign in to Trading OS to load protected paper trades, live marks and saved exits.";
  return;
 }
 const a=model.systemAudit??{},m=model.paperMarks??{},g=model.stopGateAudit??{},
   challenger=a.challengerClosed??{},books=model.paper??{},profiles=model.profiles??{};
 const risk=model.riskRadar??null,dedicated=dedicatedPaperTerminal(),
  originalRiskGuards=model.originalRiskGuards??null,
  portfolioDefense=model.originalPortfolioLossDefense??null,
  directionalDefense=model.originalDirectionalLossDefense??null;
 renderLossDiagnostics();renderSignalFrequencyAudit();renderStrictShortCanary();
 const asOf=m.at??a.asOf??null;
 const browserMarks=browserSidePaperTotals(m),freshData=browserMarks.snapshotFresh;
 trackNewPaperPositions([...(a.positions??[]),...dedicated.positions],
   [...(a.latestExits??[]),...dedicated.exits]);
 const blocked=g.blockedTouchCount??0,unconfirmed=g.quoteUncertain??0,invalid=(a.invalidPositions??[]).length;
 const openBadge=el("terminalOpenCount"),closedBadge=el("terminalClosedCount");
 const dedicatedClosed=dedicated.accounts.reduce((n,a)=>n+a.count,0);
 if(openBadge)openBadge.textContent=String((m.positions?.length??a.open??0)+dedicated.positions.length);
 if(closedBadge)closedBadge.textContent=String(
  (a.ledgerSets?.baseline?.closed??0)+(a.ledgerSets?.challenger?.closed??0)+dedicatedClosed);
 const independentBaseOpen=a.open??m.overallOpen??0;
 const totalOpen=independentBaseOpen+dedicated.positions.length,marks=browserMarks.byEngine.baseline.markedCount+browserMarks.byEngine.challenger.markedCount;
 const nMarked=(m.byEngine?.baseline?.openCount??0)+(m.byEngine?.challenger?.openCount??0);
 const riskLong=risk?.long??a.sides?.long??null,riskShort=risk?.short??a.sides?.short??null;
 const riskMarked=marks,riskTotal=risk?.open??nMarked;
 const riskOpenUnpriced=Math.max(0,riskTotal-riskMarked);
 const riskCrowding=risk?.concentration??a.crowding??false;
 const riskStop=risk?.estimatedRecordedStopLossUSDT??a.estimatedStopLossAcrossIndependentLedgersUSDT;
 const overrunAudit=a.riskBudgetAudit??{};
 const overrunCount=Number(overrunAudit.riskBreaches)||0;
 const overrunLatest=overrunAudit.breachedExits?.at(-1)??null;
 const radar=el("monitorRiskRadar");
 if(radar){
  const cell=(label,value,note,warning=false)=>
    '<div class="risk-radar-cell'+(warning?' risk-radar-watch':'')+'"><small>'+html(label)+'</small><strong>'+html(value)+'</strong><span>'+html(note)+'</span></div>';
  radar.innerHTML=cell("Original + challenger opens",riskTotal+"","Old paper accounts, excludes independent research")+    cell("Independent research opens",dedicated.positions.length+"",      "SUI/NIGHT and V3 separate simulated accounts; NOT added to ORIGINAL")+
    cell("Crypto long / short",riskLong==null||riskShort==null?"Unverified":riskLong+" / "+riskShort,
      riskCrowding?"DIRECTION CROWDING · not hedged":"Each coin remains independent",riskCrowding)+
    cell("Verified quote coverage",(freshData?riskMarked:0)+" / "+riskTotal,
      !freshData?"Last market snapshot EXPIRED · all unrealized P&L unverified":
      riskOpenUnpriced>0?riskOpenUnpriced+" P&L marks excluded · not zero":
      "All observed positions priced",!freshData||riskOpenUnpriced>0)+
    cell("Spot quote-age coverage",model?.marketQuotes?.coverage?
      model.marketQuotes.coverage.fresh+" / "+model.marketQuotes.markets:"UNVERIFIED",
      !freshData?"Market snapshot expired":
      model?.marketQuotes?.coverage?
       model.marketQuotes.coverage.staleUnder10s+" recent stale · "+
       (model.marketQuotes.coverage.stale10To60s+model.marketQuotes.coverage.staleOver60s)+
       " older · "+model.marketQuotes.coverage.notObserved+" never seen":"No verified quote-age bins",
      !freshData||((model?.marketQuotes?.coverage?.fresh??0)<(model?.marketQuotes?.markets??0)))+
    cell("Recorded-stop exposure",Number.isFinite(riskStop)?num(riskStop,2)+" USDT":"Not assessed",
      "Original and challenger only; SUI/NIGHT independent paper stops excluded. Gaps, fees and funding unmodeled")+
    cell("Stop-level gate",g.blockedTouchCount>0?g.blockedTouchCount+" BLOCKED":g.quoteUncertain>0?g.quoteUncertain+" UNKNOWN":"No blocked levels",
      "Observation only · no guaranteed stop execution",g.blockedTouchCount>0||g.quoteUncertain>0)+
    cell("Modeled stop-risk overruns",String(overrunCount)+" saved exits",
      overrunCount?("Exceeded planned paper budgets by "+num(overrunAudit.totalExceededUSDT,4)+" USDT recorded total. "+
      (overrunLatest?overrunLatest.engine.toUpperCase()+" "+overrunLatest.coin+
      " latest +"+num(overrunLatest.exceededByUSDT,4)+" USDT ("+
      num(overrunLatest.overBudgetPct,2)+"%)":"Inspect paper journal")):
      "No recorded excess in assessed fee-aware exits; gaps and unassessed legacy exits remain uncertain",
      overrunCount>0);
 }
 if(radar&&originalRiskGuards?.mode==="READ_ONLY_ORIGINAL_NEW_ENTRY_DEFENSIVE_SIZE"){
  const guarded=(originalRiskGuards.activeCoins??[]).join(", ");
  radar.innerHTML+='<div class="risk-radar-cell'+
   (originalRiskGuards.activeCount>0?' risk-radar-watch':'')+'">'+
   '<small>Original loss-streak position sizing</small><strong>'+
   html(originalRiskGuards.activeCount+' CAPPED COINS')+'</strong>'+
   '<span>'+html(guarded||'None currently')+
   ' · Following 3 verified consecutive losing paper exits: new-entry risk capped at 0.25%, exposure capped at 7.5%. No signal cooldown; existing positions and stored settings unchanged. Not a guarantee of profit.</span></div>';
 }
 if(radar&&portfolioDefense?.mode==="ORIGINAL_RECENT_PORTFOLIO_DEFENSIVE_PAPER_ONLY"){
   const active=portfolioDefense.active===true;
   const cap=portfolioDefense.cap??portfolioDefense.thresholds??{};
   radar.innerHTML+='<div class="risk-radar-cell'+(active?' risk-radar-watch':'')+'">'+
    '<small>ORIGINAL 72-hour portfolio drawdown control</small><strong>'+
    (portfolioDefense.criticalActive?'CRITICAL · TIGHTER ENTRY RULES':
     active?'NEW ENTRY RISK CAPPED':'PORTFOLIO CAP INACTIVE')+'</strong>'+
    '<span>'+html(
     String(portfolioDefense.verifiedExits??0)+' verified saved quote-based exits across '+
     String(portfolioDefense.distinctCoins??0)+' coins · net '+
     num(portfolioDefense.netUSDT??0,2)+' USDT · loss rate '+
     (typeof portfolioDefense.lossRate==="number"?
      num(portfolioDefense.lossRate*100,1)+'%':'unknown')+
     '. '+(active?'New ORIGINAL paper risk at most '+num(cap.riskPct??0,2)+
      '%, exposure at most '+num(cap.maxExposurePct??0,2)+
      '%; minimum modeled net reward/risk '+num(portfolioDefense.entryLimits?.minNetReferenceR??1,2)+'R. ':
      'No portfolio-wide cap under current verified evidence. ')+
     'Existing positions, history and saved profile settings unchanged. Not a profit forecast.'
    )+'</span></div>';
  }
 // Only verified, completed ORIGINAL Spot round trips can activate a
 // direction-specific cap. A losing LONG never generates a SHORT.
 if(radar&&directionalDefense?.mode==="ORIGINAL_RECENT_DIRECTIONAL_DEFENSE_PAPER_ONLY"){
  for(const side of ["LONG","SHORT"]){
   const d=directionalDefense.directions?.[side];
   if(!d)continue;
   radar.innerHTML+='<div class="risk-radar-cell'+
    (d.active?' risk-radar-watch':'')+'"><small>ORIGINAL '+side+
    ' · VERIFIED DIRECTION DEFENSE</small><strong>'+
    (d.active?'NEW '+side+' RISK REDUCED':'NO DIRECTION CAP')+
    '</strong><span>'+html(
      String(d.verifiedExits??0)+' verified exits · '+
      String(d.distinctCoins??0)+' coins · '+
      String(d.distinctUtcExitDays??0)+' UTC days · Net '+
      num(d.netUSDT??0,2)+' USDT · Loss rate '+
      (Number.isFinite(d.lossRate)?num(d.lossRate*100,1)+'%':'unverified')+
      '. '+(d.active?
        'New '+side+' risk at most 0.10%, exposure at most 3%; minimum modeled net reward/risk 1.35R. ':
        'Existing guards still apply. ')+
      'Saved trades, open positions and other directions unchanged. No reversal or cooldown; no profit prediction.'
    )+'</span></div>';
  }
 }
 const baselineActive=Object.entries(books).filter(([coin,b])=>profiles[coin]?.enabled===true&&Number.isFinite(b?.realizedEquity));
 const baselineNet=Number.isFinite(model._baselineRealizedNet)?model._baselineRealizedNet:baselineActive.reduce((v,[,b])=>v+b.realizedEquity-1000,0);
 const mismatch=Number.isFinite(independentBaseOpen)&&Number.isFinite(m.overallOpen)&&
    independentBaseOpen!==m.overallOpen;
 status.textContent=!freshData?"DATA NEEDS REFRESH":blocked||invalid?"STOP / DATA ALERT":overrunCount?"PAPER RISK REVIEW":unconfirmed||a.crowding||mismatch?"MONITOR CLOSELY":"PAPER MODE RUNNING";
 status.className="monitor-state "+(!freshData||blocked||invalid?"monitor-state-danger":overrunCount||unconfirmed||a.crowding||mismatch?"monitor-state-watch":"monitor-state-okay");
 updated.textContent=asOf&&Number.isFinite(Date.parse(asOf))?
   "Last market snapshot: "+new Date(asOf).toLocaleString()+" · "+(freshData?"Read-only quote checks every 1.2 seconds":"Quote mark older than 1.5 seconds — P&L not live"):
   "No reliable live data timestamp available.";
 function metric(title,value,sub,cls=""){
  return '<div class="monitor-kpi"><small>'+html(title)+'</small><strong class="'+cls+'">'+html(value)+'</strong><span>'+html(sub)+'</span></div>';
 }
 kpis.innerHTML=[
  metric("Original paper · realized",Number.isFinite(model._baselineRealizedNet)||baselineActive.length?num(baselineNet)+" USDT":"Unknown",
    (a.ledgerSets?.baseline?.closed??"—")+" exits · "+baselineActive.length+" independent ledgers",baselineNet<0?"loss":""),
  metric("Challenger · realized",num(challenger.netPnl)+" USDT",
    (challenger.count??0)+" exits · "+(challenger.wins??0)+" winners / "+(challenger.losses??0)+" losers",
    challenger.netPnl<0?"loss":""),
  metric("Crypto paper opens",totalOpen??"—",
    (a.baselineOpen??0)+" original + "+(a.challengerOpen??0)+    " challenger + "+dedicated.positions.length+" independent research · NOT netted"),
  metric("Original/challenger marks",(freshData?marks:0)+" / "+nMarked,
    !freshData?"Last market snapshot expired; old quote marks are excluded":
    "Partial unrealized: "+(marks<nMarked?"some P&L cannot be priced":"all observed positions priced")),
  metric("Original · unrealized",!freshData?"NOT PRICED":
    browserMarks.byEngine.baseline.netForMarkedOnlyUSDT==null?"NOT PRICED":
      num(browserMarks.byEngine.baseline.netForMarkedOnlyUSDT)+" USDT",
    !freshData?"Expired quote snapshot — refresh required":
    "Browser-verified quote age and depth · "+browserMarks.byEngine.baseline.unmarkedCount+" excluded",
    freshData&&browserMarks.byEngine.baseline.netForMarkedOnlyUSDT<0?"loss":""),
  metric("Challengers · unrealized",!freshData?"NOT PRICED":
    browserMarks.byEngine.challenger.netForMarkedOnlyUSDT==null?"NOT PRICED":
      num(browserMarks.byEngine.challenger.netForMarkedOnlyUSDT)+" USDT",
    !freshData?"Expired quote snapshot — refresh required":
    "Browser-verified quote age and depth · "+browserMarks.byEngine.challenger.unmarkedCount+" excluded",
    freshData&&browserMarks.byEngine.challenger.netForMarkedOnlyUSDT<0?"loss":""),
  ...dedicated.accounts.map(x=>{
   const realized=Number.isFinite(x.realizedEquity)?x.realizedEquity-1000:null;
   const pos=dedicated.positions.find(p=>p.coin===x.coin);
   const unrealized=pos?.netUnrealizedUSDT;
   return metric(x.name+" · realized",
     realized===null?"NOT VERIFIED":(realized>=0?"+":"")+num(realized,2)+" USDT",
     "Initial 1,000 · Current "+(Number.isFinite(x.realizedEquity)?
       num(x.realizedEquity,2)+" USDT":"NOT VERIFIED")+
     " · "+x.count+" saved exits · Open "+Number(x.open)+
     (x.engine==="selective_v3_forward"?" · UNQUALIFIED FORWARD RESEARCH":
       x.coin==="NIGHT"?" · TRAIN/HOLDOUT UNQUALIFIED":" · independent PAPER ONLY"),
     realized!==null&&realized<0?"loss":"");
  }),
  ...dedicated.positions.map(x=>metric(x.coin+(x.engine==="selective_v3_forward"?" V3":" 4H")+" · unrealized",
    x.netUnrealizedUSDT==null?"NOT PRICED":
      (x.netUnrealizedUSDT>=0?"+":"")+num(x.netUnrealizedUSDT,3)+" USDT",
    x.markStatus.replaceAll("_"," ")+" · saved entry "+px(x.entry)+" · SL "+px(x.stop),
    Number.isFinite(x.netUnrealizedUSDT)&&x.netUnrealizedUSDT<0?"loss":""))
 ].join("");
 const riskItems=[];
 const addRisk=(kind,title,desc)=>riskItems.push({kind,title,desc});
 if(!freshData)addRisk("critical","Quote data is old","Latest mark snapshot is not fresh enough to confirm present execution conditions.");
 if(mismatch)addRisk("critical","Ledger count mismatch","Saved open position count differs from the market-marking view. Treat the display as incomplete.");
 if(blocked)addRisk("critical",blocked+" stop/target touch(es) blocked","Market price touched a level, but order-book depth or spread prevented a valid simulated exit.");
 if(invalid)addRisk("critical",invalid+" invalid saved position(s)","Entry, stop, target or quantity failed integrity checks.");
 if(overrunCount)addRisk("watch",overrunCount+" historical stop-risk budget overrun(s)",
   "Saved simulated losses exceeded planned model budgets by "+num(overrunAudit.totalExceededUSDT,4)+
   " USDT total. "+(overrunLatest?overrunLatest.engine+" "+overrunLatest.coin+
   " latest: "+num(-overrunLatest.netPnl,4)+" loss vs "+num(overrunLatest.riskBudgetUSDT,4)+
   " planned (+"+num(overrunLatest.overBudgetPct,2)+"%). ":"")+
   "Gaps, spread, quote liquidity and modeled fees can cause overruns; these are not broker fills.");
 if(unconfirmed)addRisk("watch",unconfirmed+" positions with stale/missing quotes",
    "A stale quote cannot confirm a stop was hit or missed. Unknown P&L is never zero.");
 for(const x of (a.warnings??[])){
  const parts=String(x).split(":");const key=parts.shift();
  if(key==="MODELED_RISK_BUDGET_EXCEEDED"&&overrunCount)continue; // Detailed numeric warning above
  const friendly={
   DIRECTION_CROWDING:"One-sided market exposure",
   OPPOSITE_SAME_COIN:"Opposite positions in separate ledgers",
   LEGACY_OPEN_RISK:"Older positions use previous risk sizing",
   CANDLE_FALLBACK:"Some exits lack a verified quote",
   MODELED_RISK_BUDGET_EXCEEDED:"A paper stop exceeded its planned loss",
   INVALID_POSITION_LEVELS:"Invalid saved position configuration"
  };
  addRisk(key==="MODELED_RISK_BUDGET_EXCEEDED"?"critical":"watch",friendly[key]??key.replaceAll("_"," "),
    parts.join(":").trim()||"See the detailed audit in Paper Journal.");
 }
 if(!riskItems.length)addRisk("neutral","No blocked levels reported","This is only a recent observed-quote check, not a guarantee about future fills.");
 el("monitorRiskCount").textContent=riskItems.length+" CHECK"+(riskItems.length!==1?"S":"");
 el("monitorRisk").innerHTML=riskItems.slice(0,8).map(x=>
   '<div class="monitor-issue issue-'+x.kind+'"><strong>'+html(x.title)+'</strong><p>'+html(x.desc)+'</p></div>').join("");
 const pending=[...(model.pendingEntryGates??[]),...dedicated.setups];
 el("monitorSetupCount").textContent=pending.length+" PENDING";
 el("monitorSetups").innerHTML=pending.length?pending.slice(0,7).map(x=>
   '<div class="monitor-pending"><div><strong>'+html(x.coin)+' · '+html(x.side)+'</strong>'+
   '<small>'+html(x.timeframe)+' · '+html(String(x.gate??"UNKNOWN").replaceAll("_"," "))+'</small></div>'+
   '<span>'+html(x.quoteAgeMs==null?"No quote":num(x.quoteAgeMs/1000,1)+" sec old")+'</span></div>').join(""):
  '<div class="monitor-issue issue-neutral"><strong>No saved pending entry signals now</strong><p>Strategies wait for valid closed-candle setups. Entries also require fresh quotes and enough depth. No trades are forced.</p></div>';
 // Observed quote-based, current-candle entry queue; no backdated fills.
 const opportunityHost=el("monitorOpportunityRank"),priorityCount=el("monitorPriorityCount");
 if(opportunityHost&&priorityCount){
  const engines=[["ORIGINAL",model.originalEntryRanking],
   ["CHALLENGER",model.challengerEntryRanking]];
  const isFresh=x=>x&&Number.isFinite(Date.parse(x.at))&&
   Date.now()-Date.parse(x.at)>=0&&Date.now()-Date.parse(x.at)<12000;
  const fresh=engines.filter(([,x])=>isFresh(x));
  const totalReady=fresh.reduce((n,[,x])=>n+(x.ready?.length??0),0);
  priorityCount.textContent=fresh.length===2?totalReady+" ELIGIBLE":"STALE / UNAVAILABLE";
  opportunityHost.innerHTML=engines.map(([label,x])=>{
   if(!isFresh(x))return '<div class="monitor-issue issue-watch"><strong>'+
    html(label)+' · ranking unavailable</strong><p>Refresh to check current quote eligibility. Old ranking is not valid for new trades.</p></div>';
   const ready=x.ready??[],count=x.openPositionCoins?.length??0;
   const capacity=x.entryCapacity??{};
   const sideLimit=Number.isInteger(capacity.sideLimit)?capacity.sideLimit:3;
   const directionSummary=' · LONG '+num(capacity.openLong??0)+'/'+num(sideLimit)+
     ' · SHORT '+num(capacity.openShort??0)+'/'+num(sideLimit);
   const candidates=ready.slice(0,4).map(r=>
    '<div class="monitor-pending"><div><strong>#'+num(r.priority)+' '+html(r.coin)+' · '+
     html(r.side)+'</strong><small>Net reference '+num(r.netReferenceR,2)+
     'R · spread '+num(r.spreadBps,1)+' bps · quote age '+
     num(r.quoteAgeMs,0)+' ms</small></div>'+
     '<span>'+(x.entryCapacity?.allowed===false?
      "CAPACITY FULL · WAITING":"ELIGIBLE · NOT FILLED")+'</span></div>').join("");
   const blocks=Object.entries(x.blockedByReason??{}).sort((a,b)=>b[1]-a[1]).slice(0,3);
   const explanations=blocks.map(([reason,c])=>html(reason.replaceAll("_"," "))+' × '+num(c)).join(' · ');
   return '<div class="monitor-issue issue-neutral"><strong>'+html(label)+' · '+
    num(x.comparedCoins)+' checked · '+ready.length+' eligible · '+count+
    ' positions / '+num(x.entryCapacity?.limit??5)+' slots'+
    html(directionSummary)+'</strong><p>'+(ready.length?
     'Ranked by modeled net reward relative to planned stop risk, after costs.':
     'No new entry passes the fresh quote and closed-candle gates right now.')+
    '</p></div>'+candidates+
    '<p class="small-note">Top blockers: '+(explanations||'None recorded')+
    '. Separate paper ledger; ranking is not predicted profit.</p>';
  }).join("");
 }
 const engine=el("monitorEngine").value,side=el("monitorSide").value,
   sort=el("monitorSort").value,query=el("monitorCoinSearch").value.trim().toUpperCase();
 const allPositions=[...(m.positions??[]),...dedicated.positions];
 const positions=allPositions.filter(x=>(engine==="all"||x.engine===engine)&&
   (side==="all"||x.side===side)&&x.coin.includes(query)).slice();
 const isFresh=x=>["baseline","challenger"].includes(x.engine)?
   browserMarks.verifiedPositions.has(x):
   freshData&&x.markStatus==="FRESH_EXECUTABLE_SIDE_ESTIMATE"&&Number.isFinite(x.netUnrealizedUSDT);
 const safePnL=x=>isFresh(x)?x.netUnrealizedUSDT:null;
 const priority=x=>isFresh(x)?2:!x.observedExitQuote?0:1;
 positions.sort((x,y)=>{
  if(sort==="coin")return x.coin.localeCompare(y.coin)||x.engine.localeCompare(y.engine);
  if(sort==="loss")return (safePnL(x)??Infinity)-(safePnL(y)??Infinity)||x.coin.localeCompare(y.coin);
  if(sort==="profit")return (safePnL(y)??-Infinity)-(safePnL(x)??-Infinity)||x.coin.localeCompare(y.coin);
  return priority(x)-priority(y)||((safePnL(x)??0)-(safePnL(y)??0))||x.coin.localeCompare(y.coin);
 });
 el("monitorTradeCount").textContent=positions.length+" SHOWN / "+allPositions.length+" OPEN";
 el("monitorTrades").innerHTML=positions.length?positions.map(x=>{
  const reliable=isFresh(x),pnl=safePnL(x);
  const markText=!freshData?"EXPIRED SNAPSHOT · NOT LIVE":
   !reliable&&x.markStatus==="FRESH_EXECUTABLE_SIDE_ESTIMATE"?
    "QUOTE EXPIRED AT DISPLAY":humanMonitorStatus(x.markStatus);
  const sign=x.side==="LONG"?"long":"short",age=!freshData?"Expired":
    x.quoteAgeMs==null?"No quote":num(x.quoteAgeMs+
   Math.max(0,Date.now()-Date.parse(m.at??"")),0)+" ms at display";
  const profit=pnl==null?"NOT PRICED":(pnl>=0?"+":"")+num(pnl,4)+" USDT";
  const target=x.target==null?"ATR trail (reference "+px(x.targetReference)+")":px(x.target);
  const classPnL=!reliable?"monitor-unknown":pnl<0?"monitor-red":"monitor-green";
  return '<article class="monitor-trade-card '+(!reliable?"monitor-card-uncertain":"")+'">'+
   '<div class="monitor-trade-top"><div><button class="monitor-asset" type="button" data-monitor-coin="'+html(x.coin)+'">'+html(x.coin)+'/USDT</button>'+
   '<span class="monitor-engine">'+(x.engine==="baseline"?"ORIGINAL":x.engine==="challenger"?"CHALLENGER":
       x.coin==="NIGHT"?"NIGHT 4H · EXPERIMENT":"SUI 4H · VOLUME")+'</span></div>'+
   '<span class="monitor-side '+sign+'">'+html(x.side)+'</span></div>'+
   '<div class="monitor-trade-pl"><small>'+ (reliable?"EST. UNREALIZED NET":"UNVERIFIED / INDICATIVE")+'</small><strong class="'+classPnL+'">'+html(profit)+'</strong></div>'+
   '<div class="monitor-levels"><div><small>ENTRY</small><strong>'+px(x.entry)+'</strong></div>'+
   '<div><small>STOP LOSS</small><strong>'+px(x.stop)+'</strong></div>'+
   '<div><small>'+(x.target==null?"TARGET / TRAIL":"TAKE PROFIT")+'</small><strong>'+html(target)+'</strong></div></div>'+
   '<div class="monitor-mark '+(reliable?"monitor-mark-fresh":"monitor-mark-unknown")+'"><strong>'+html(markText)+'</strong><span>Quote '+html(age)+'</span></div>'+
   '<div class="monitor-trade-foot"><span>'+html(x.timeframe??"—")+' · '+html(String(x.strategy??"Saved paper setup").replaceAll("_"," "))+'</span>'+
   '<span>Trailing: '+(x.trailArmed?"ARMED":x.exitMode==="atr_trail"?"Not armed":"Fixed")+
    (!x.trailArmed&&x.exitMode==="atr_trail"&&Number.isFinite(x.trailLiveProgressPct)?
      ' · Live '+num(x.trailLiveProgressPct,0)+'% toward '+num(x.trailActivationR,1)+'R (candle close required)':'')+
    '</span></div>'+
   (Number.isFinite(x.modeledRewardRiskAtReference)?
     '<p class="trade-quality-note">New-entry cost check: '+html(num(x.modeledRewardRiskAtReference,2))+
       '× modeled risk at '+html(x.qualityReferenceKind==="TRAIL_ARMING_REFERENCE"?"trail arming (NOT TP)":"fixed target")+
       ' · not a profitability forecast</p>':'')+'</article>';
 }).join(""):
 '<p class="monitor-empty">No positions match these filters. Clear them to see all saved paper trades.</p>';
 panel.querySelectorAll("[data-monitor-coin]").forEach(b=>b.addEventListener("click",()=>{
  openCoinChartFromTrade(b.dataset.monitorCoin);
 }));
 const exits=[...(a.latestExits??[]),...dedicated.exits]
   .sort((x,y)=>(paperAlertTimestamp(y.exitTime)??0)-(paperAlertTimestamp(x.exitTime)??0)).slice(0,9);
 el("monitorExitsCount").textContent=((a.ledgerSets?.baseline?.closed??0)+
   (a.ledgerSets?.challenger?.closed??0)+dedicatedClosed)+" SAVED";
 el("monitorExits").innerHTML=exits.length?exits.map(x=>{
   const pnl=x.netPnl==null||(typeof x.netPnl==="string"&&!x.netPnl.trim())?null:Number(x.netPnl);
   const n=pnl!=null&&Number.isFinite(pnl)?(pnl>=0?"+":"")+num(pnl,3)+" USDT":"Not verified";
   const date=x.exitTime&&Number.isFinite(Date.parse(x.exitTime))?new Date(x.exitTime).toLocaleString():"Time unavailable";
   return '<div class="monitor-exit-row"><div><strong>'+html(x.coin)+' · '+html(x.side??"")+'</strong>'+
      '<small>'+html(x.engine==="baseline"?"Original":x.engine==="challenger"?"Challenger":
        x.coin==="NIGHT"?"NIGHT independent 4h":"SUI independent 4h")+' · '+html(humanExitReason(x.reason))+'</small></div>'+
      '<div><strong class="'+(pnl==null||!Number.isFinite(pnl)?"monitor-unknown":pnl<0?"monitor-red":"monitor-green")+'">'+html(n)+'</strong><small>'+html(date)+'</small></div></div>';
 }).join(""):
 '<p class="monitor-empty">No saved exit record available in this snapshot.</p>';
}
function watchlistLabel(c){
 if(c==="XAU"||c==="XAG"){
  const m=model?.metals?.metals?.[c];
  if(!m)return "FUTURES · NOT VERIFIED";
  const trusted=isFreshObservedTime(model?.metals?.asOf)&&isFreshObservedTime(m.quoteAt,Date.now(),15000);
  if(!trusted||!m.quoteFresh)return "FUTURES QUOTE STALE"+(m.open?" · PAPER OPEN":"");
  return "FUT "+px(m.mark)+(m.open?" · PAPER OPEN":"");
 }
 if(c==="TON"&&model?.profiles?.TON?.enabled!==true)return "SPOT OBSERVATION · SCANNER OFF";
 if(c==="NIGHT"){
  const p=model?.nightFactorPaper;
  if(!p?.enabled)return "NIGHT 4H EXPERIMENT · NOT ACTIVE";
  if(!p.open)return "NIGHT 4H UNQUALIFIED PAPER · NO OPEN TRADE";
  const m=p.mark,valid=m?.status==="FRESH_EXECUTABLE_SIDE_ESTIMATE"&&
    isFreshObservedTime(m.asOf,Date.now(),5500)&&Number.isFinite(m.estimatedNetPnlUSDT);
  return "NIGHT PAPER OPEN · "+(valid?
    (m.estimatedNetPnlUSDT>=0?"+":"")+num(m.estimatedNetPnlUSDT,3)+" USDT":
    "P&L NOT PRICED");
 }
 const q=model?.marketQuotes?.quotes?.[c];
 const trusted=isFreshTerminalSnapshot(model?.paperMarks)&&isFreshObservedTime(model?.marketQuotes?.asOf);
 const quality=model?.marketQuotes?.qualityByCoin?.[c],age=quality?.ageMs;
 const issue=quality?.state==="NOT_OBSERVED"?"SPOT BOOK NOT SEEN":
   quality?.state==="INVALID_QUOTE_OR_TIME"?"SPOT BOOK INVALID":
   Number.isFinite(age)?"QUOTE STALE "+num(age/1000,1)+"s":"QUOTE NOT VERIFIED";
 const market=trusted&&q?.fresh?"BID "+px(q.bid)+" / ASK "+px(q.ask):
   !trusted?"QUOTE SNAPSHOT EXPIRED":issue;
 const list=(model?.paperMarks?.positions??[]).filter(p=>p.coin===c);
 if(!list.length)return market;
 const fresh=trusted?list.filter(p=>p.markStatus==="FRESH_EXECUTABLE_SIDE_ESTIMATE"&&
    Number.isFinite(p.netUnrealizedUSDT)):[];
 const sum=fresh.reduce((total,p)=>total+p.netUnrealizedUSDT,0);
 const covered=fresh.length===list.length;
 return list.length+" OPEN"+(covered?" · "+(sum>=0?"+":"")+num(sum,2)+" USDT":" · P&L UNVERIFIED")+
   (trusted&&q?.fresh?" · BID "+px(q.bid):" · "+(trusted?issue:"QUOTE SNAPSHOT EXPIRED"));
}
function renderCoins(){
 const input=el("coinSearch"),list=el("coinList");
 const q=input.value.trim().toUpperCase();
 list.innerHTML=COINS.filter(c=>c.includes(q)).map(c=>{
  const cfg=model?.profiles?.[c],metal=model?.metals?.metals?.[c];
  const note=(c==="XAU"||c==="XAG")?"Separate Futures paper ledger":
    c==="NIGHT"?"NIGHT 4h UNQUALIFIED independent paper":
    cfg?.enabled?"Crypto scanner active":"Scanner disabled · observation-only";
  const active=!!metal?.open||(model?.paperMarks?.positions??[]).some(p=>p.coin===c);
  return '<button class="coin-item '+(c===coin?"active ":"")+(active?"coin-has-trade":"")+
   '" data-coin="'+html(c)+'" title="'+html(note)+'"><span><span class="coin-dot '+(cfg?.enabled||metal?.quoteFresh?"on":"")+
   '"></span><span class="coin-symbol">'+html(c)+'</span></span><span class="coin-sub">'+
   html(watchlistLabel(c))+'</span></button>';
 }).join("");
 list.querySelectorAll(".coin-item").forEach(b=>b.addEventListener("click",()=>selectCoin(b.dataset.coin)));
}
function updateWatchlistLive(){
 if(!model)return;
 for(const button of el("coinList")?.querySelectorAll(".coin-item")??[]){
  const c=button.dataset.coin;
  button.querySelector(".coin-sub").textContent=watchlistLabel(c);
  button.classList.toggle("coin-has-trade",!!model?.metals?.metals?.[c]?.open||
    (model.paperMarks?.positions??[]).some(p=>p.coin===c));
 }
}
function renderProfile(){
  const p=model?.profiles?.[coin];if(!p)return;
  el("enabled").checked=p.enabled;for(const key of ["timeframe","strategy","direction","riskPct","maxExposurePct","stopAtr","targetAtr","maxHoldingBars","exitMode","trailAtr","trailActivateR","comment"])
    el(key).value=p[key]??({exitMode:"fixed",trailAtr:2.2,trailActivateR:1.5}[key]??"");
  const metal=coin==="XAU"||coin==="XAG";
  el("feedNote").textContent=coin==="NIGHT"?
    "NIGHT: fixed 4h volume breakout + ATR trail, unqualified historical training. PAPER research ONLY.":metal?
    "Separate Binance USD-M Futures paper strategy. This terminal is read-only for metals settings; crypto profile edits cannot change the metals ledger.":
    p.enabled?"Market feed: Binance SPOT "+p.symbol+". Short entries are hypothetical.":
     "Market scanner disabled. Spot chart is observation-only; no new trades are generated.";
  for(const control of el("profileForm").querySelectorAll("input,select,textarea,button"))control.disabled=metal||coin==="SUI"||coin==="NIGHT";
  el("profileCoin").textContent=coin;
}
function resultTable(result){
  if(!result)return "";
  const rows=Object.entries(result.timeframes??{}).map(([tf,r])=>{
    const w=r.winner,m=w.holdout,pass=w.qualification==="HISTORICAL_PAPER_CANDIDATE";
    return `<tr><td><strong>${html(tf)}</strong></td><td>${html(w.strategy.replaceAll("_"," "))}</td><td>${html(w.direction)}</td><td>${html(w.exitMode??"fixed")}</td><td>${w.train.trades}</td><td>${w.review.trades}</td><td>${m.trades}</td><td class="${m.netPnl>=0?"win":"lose"}">${num(m.netPnl)} USDT</td><td>${num(m.profitFactor)}</td><td><span class="badge ${pass?"green":"red"}">${pass?"HISTORICAL CANDIDATE":"RESEARCH ONLY"}</span></td></tr>`;
  }).join("");
  return `<div class="table-scroll"><table class="data-table"><thead><tr><th>Timeframe</th><th>Selected model</th><th>Direction</th><th>Exit</th><th>Train trades</th><th>Review</th><th>Holdout</th><th>Holdout net</th><th>Holdout PF</th><th>Validation</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}
function renderAllCoinOverview(){
  // Do not omit a configured asset merely because its historical research
  // results are absent. Show explicit unavailable or dedicated-engine states.
  const list=COINS,research=model?.research??{},
    done=list.filter(c=>research[c]&&c!=="SUI"&&c!=="NIGHT"&&c!=="XAU"&&c!=="XAG");
  const rows=list.map(c=>{
    const isMetal=c==="XAU"||c==="XAG",dedicated=c==="SUI"||c==="NIGHT";
    const r=dedicated||isMetal?null:research[c],s=r?.suggested;
    const status=isMetal?"SEPARATE FUTURES PAPER":
      dedicated?"SEPARATE 4H STRATEGY":
      !r?"NO SAVED RESEARCH":
      r.qualified?"HISTORICAL CANDIDATE":"RESEARCH ONLY";
    const statusClass=r?.qualified?"green":"red";
    return `<tr><td><button class="btn subtle" data-open-coin="${html(c)}">${html(c)}</button></td><td>${html(s?.timeframe??(dedicated?"4h":"—"))}</td><td>${html(s?.strategy??(dedicated?"Independent volume + ATR":"No saved candidate"))}</td><td>${html(s?.direction??"—")}</td><td>${html(s?.exitMode??"—")}</td><td><span class="badge ${statusClass}">${html(status)}</span></td><td>${html(r?.date?.slice(0,10)??"—")}</td></tr>`;
  }).join("");
  el("allCoinOverview").innerHTML=`<h3 class="subheading">All-coin research coverage: ${list.length}/${COINS.length} assets visible · ${done.length} have saved standard research · ${done.filter(c=>research[c].qualified).length} historically qualified</h3><p class="small-note">No asset disappears if its scanner is disabled or it has no saved study. SUI/NIGHT research and XAU/XAG Futures results use separate engines. Missing historical research is never treated as a loss or a profitable result.</p><div class="table-scroll"><table class="data-table"><thead><tr><th>Coin</th><th>TF</th><th>Strategy</th><th>Side</th><th>Exit</th><th>Research state</th><th>Test date</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  el("allCoinOverview").querySelectorAll("[data-open-coin]").forEach(button=>
    button.addEventListener("click",()=>selectCoin(button.dataset.openCoin)));
  renderStrategyHealth();
}
function renderCoinEvidence(){
 const host=el("chartStrategyEvidence");if(!host)return;
 if(!model){host.innerHTML='<p class="monitor-empty">Sign in to inspect real saved paper records.</p>';return;}
 const record=model.strategyHealth?.coins?.find(c=>c.coin===coin);
 if(coin==="NIGHT"){
  const p=model.nightFactorPaper,b=nightStrategyHistory?.historicalBacktest;
  const row=(label,val,detail="")=>'<div class="evidence-row"><strong>'+html(label)+
    '</strong><span>'+html(val)+(detail?'<small>'+html(detail)+'</small>':'')+'</span></div>';
  host.innerHTML=
    row("NIGHT ACTIVE EXPERIMENT · 4H",p?.enabled?"PAPER SCANNER ON":"NOT ACTIVE",
      "20-bar channel breakout + relative volume at least 1.3× + ATR trailing stop")+
    row("Historical training verdict","FAILED · NOT QUALIFIED",
      "24 models: one training pass failed holdout; active volume+ATR model lost training")+
    row("Historical 4h trades",b?b.tradeCount+" hypothetical exits":
      nightHistoryError?"DATA UNAVAILABLE":"LOADING",
      "TRAIN / REVIEW / HOLDOUT records under NIGHT full history")+
    row("Actual saved forward exits",(p?.performance?.trades??0)+" paper exits",
      "Recorded since activation only; no imported backtest trades")+
    row("Independent capital",num(p?.realizedEquityUSDT??1000,2)+" USDT",
      "Initial 1,000 USDT paper · separate from SUI")+
    row("Open paper position",p?.open?
      p.open.side+" @ "+num(p.open.entry,6)+" · SL "+num(p.open.stop,6):"NONE",
      "Planned risk 0.15%, maximum exposure 8%, no real orders")+
    row("Spot quote entry gate",String(p?.lastQuoteGate?.reason??"WAITING FOR CANDLE / LIVE QUOTE"),
      "Freshness below 1.5s, spread and top-book size checked")+
    row("Unrealized P&L",p?.open?String(p?.mark?.status??"NOT PRICED"):"NO OPEN TRADE",
      "Only validated best bid/ask can mark a position")+
    '<button class="btn primary" type="button" id="nightEvidenceHistory">View NIGHT full trade history</button>'+
    '<p class="evidence-warning">Research only. Losing historical training; no profitable edge proven. Spot shorts are hypothetical.</p>';
  el("nightEvidenceHistory")?.addEventListener("click",()=>void openNightHistory());
  return;
 }
 if(coin==="XAU"||coin==="XAG"){
  const x=model.metals?.metals?.[coin];
  host.innerHTML=x?'<div class="evidence-row"><strong>Independent Futures paper model</strong><span>'+
   html(String(x.strategy??"Unknown").replaceAll("_"," "))+' · '+html(x.timeframe)+'</span></div>'+
   '<div class="evidence-row"><strong>Saved closed exits</strong><span>'+html(x.closed)+'</span></div>'+
   '<div class="evidence-row"><strong>Realized simulated capital</strong><span>'+num(x.realizedEquity,2)+' USDT</span></div>'+
   '<p class="evidence-warning">Futures metals strategy is not qualified profitable. Funding and liquidation not modeled. Separate from crypto ledgers.</p>':
   '<p class="monitor-empty">Futures research feed unavailable. No results invented.</p>';
  return;
 }
 if(!record){host.innerHTML='<p class="monitor-empty">No saved paper evidence for this coin yet.</p>';return;}
 const row=(label,value,sub)=>'<div class="evidence-row"><strong>'+html(label)+'</strong><span>'+html(value)+
   (sub?'<small>'+html(sub)+'</small>':'')+'</span></div>';
 const perf=(title,p,cfg)=>{
  const n=p?.trades??0;
  return row(title,n?num(p.netPnl,3)+' USDT · '+n+' exits':'NO SAVED EXITS',
   (cfg?.strategy??"unknown").replaceAll("_"," ")+' · '+(cfg?.timeframe??"—")+
   (n?' · win '+num(p.winRatePct,1)+'% · PF '+(p.profitFactor==null?"—":num(p.profitFactor,2)):' · not enough evidence'));
 };
 const research=record.latestResearch,old=record.historical;
 const btcPilot=coin==="BTC"&&model.btcResearchPilot?.coin==="BTC"?
   model.btcResearchPilot:null;
 const btcPilotEvidence=btcPilot?
   row("BTC CUSTOM 1H + CLOSED 4H · NOT ACTIVE",
     btcPilot.model,btcPilot.status.replaceAll("_"," ")+" · study "+btcPilot.asOf.slice(0,10))+
   row("BTC pilot · train",num(btcPilot.train.net,2)+" USDT · "+btcPilot.train.trades+
     " trades · PF "+num(btcPilot.train.profitFactor,2),"Training selection only; not a live strategy")+
   row("BTC pilot · review",num(btcPilot.review.net,2)+" USDT · "+btcPilot.review.trades+
     " trades · PF "+num(btcPilot.review.profitFactor,2),"FAILED review — automatic promotion blocked")+
   row("BTC pilot · later holdout",num(btcPilot.holdout.net,2)+" USDT · "+btcPilot.holdout.trades+
     " trades · PF "+num(btcPilot.holdout.profitFactor,2),"Historical holdout already inspected, not untouched forward proof")+
   row("BTC pilot · stress test",num(btcPilot.stressedHoldout.net,2)+
     " USDT · PF "+num(btcPilot.stressedHoldout.profitFactor,2),
     "Fees "+btcPilot.feeBpsPerSide+" bps and slippage "+btcPilot.stressSlippageBpsPerSide+
     " bps PER SIDE · no broker fills")+
   row("BTC pilot decision","KEEP CURRENT PAPER STRATEGY",
     "Research has not passed review. Open trades and settings stay unchanged."):"";
 const candidate=coin==="SUI"?model.suiFactorCanary:null;
 const candidateEvidence=candidate?.enabled?
    row("SUI ACTIVE PAPER STRATEGY · 4H VOLUME + CHANNEL + ATR TRAIL",
      candidate.initialized?"NEW SUI STRATEGY RUNNING":"WAITING FOR FIRST 4H CLOSED CANDLE",
      "ONLY SUI strategy allowed new paper entries · separate 1,000 USDT simulated ledger · risk 0.15% · forward profit NOT verified")+
    row("SUI 4H HISTORICAL BACKTEST",suiStrategyHistory?.historicalBacktest?
      suiStrategyHistory.historicalBacktest.tradeCount+" simulated completed trades":
      suiHistoryError?"DATA UNAVAILABLE":"LOADING HISTORICAL DATA",
      "Training, review and holdout trade-by-trade records are shown in the Paper Journal history view")+
    row("Canary completed forward trades",
      (candidate.performance?.trades??0)+" exits · realized equity "+
        num(candidate.realizedEquityUSDT,2)+" USDT",
      "Only forward saved outcomes from this experiment; NO backdated historical fills")+
    row("Canary open trade",candidate.open?
      candidate.open.side+" @ "+num(candidate.open.entry,6)+
        " · SL "+num(candidate.open.stop,6)+
        " · qty "+num(candidate.open.qty,4):
      "NO OPEN POSITION",
      candidate.open?"Quote-based forward paper position; unrealized P&L needs a fresh executable-side mark":
        "Next 4h signal: "+String(candidate.pendingSignal??"NONE")+
        " · last closed "+String(candidate.lastProcessedCandleAt??"WAITING"))+
    row("Canary open unrealized P&L",candidate.open?
      (candidate.mark?.status==="FRESH_EXECUTABLE_SIDE_ESTIMATE"&&
       Number.isFinite(candidate.mark.estimatedNetPnlUSDT)&&
       Number.isFinite(candidate.mark.quoteAgeMs)&&candidate.mark.quoteAgeMs<=1500&&
       Date.now()-Date.parse(candidate.mark.asOf)>=0&&
       Date.now()-Date.parse(candidate.mark.asOf)<=5500?
         (candidate.mark.estimatedNetPnlUSDT>=0?"+":"")+
            num(candidate.mark.estimatedNetPnlUSDT,4)+" USDT":
         "NOT PRICED · "+String(candidate.mark?.status??"NO QUOTE")):
      "NO OPEN POSITION",
      "Observed Spot bid for longs / ask for shorts. After fees and simulated exit slippage. Fresh timestamp required.")+
    row("SUI canary execution gate",String(candidate.lastQuoteGate?.reason??"WAITING FOR LIVE QUOTE"),
      "Observed Spot quote freshness, spread and top-of-book depth are checked")+
    row("SUI forward evidence","NOT YET QUALIFIED",
      "Historical results are not guaranteed forward results. No funding or borrowing model.")
      :coin==="SUI"?row("SUI multi-factor 4h paper canary",
        "NOT ENABLED","No independent SUI forward paper ledger is running"):"";
 const loss=model?.lossDiagnostics?.perCoin?.[coin];
 const conditionLines=(x)=>{
  const evidence=x?.conditions;if(!evidence)return "";
  const split=evidence.chronologicalHalves??{};
  const fmt=x=>x?.trades?x.trades+" exits · "+num(x.net,2)+" USDT · PF "+
    (x.profitFactor==null?"N/A":num(x.profitFactor,2))+" · "+x.days+" UTC days":"No exits";
  const worst=(groups)=>{
   const rows=Object.entries(groups??{}).filter(([,value])=>value.trades>=3)
    .sort((a,b)=>a[1].net-b[1].net);
   if(!rows.length)return "Too few records in each group";
   const [key,value]=rows[0];
   return key.replaceAll("_"," ")+" · "+value.trades+" exits, "+num(value.net,2)+
     " USDT (review-only, selected AFTER results)";
  };
  return row("Earlier saved forward half",fmt(split.earlier))+
   row("Latest saved forward half",fmt(split.later))+
   row("Forward sample quality",String(split.status??"NOT AVAILABLE").replaceAll("_"," ")+
    " · No automatic promotion")+
   row("Worst saved UTC entry bin",worst(evidence.byEntryUTCSession))+
   row("Worst saved holding-time bin",worst(evidence.byHoldingDuration))+
   row("Worst saved exit-reason bin",worst(evidence.byExitReason))+
   row("Proven quote-to-quote paper exits",String(evidence.verifiedRoundTrips)+
    " / "+evidence.count+" saved exits · historical entry provenance remains unverified");
 };
 const lossRow=(label,x)=>row(label,x?.trades?num(x.net,2)+" USDT · "+x.trades+" exits":"NO SAVED EXITS",
  x?.trades?"Last "+x.last10.trades+" exits: "+num(x.last10.net,2)+" USDT; "+x.exits.stops+" stops, "+x.exits.targets+" targets; "+x.recentLosingStreak+" straight losses; LONG "+num(x.bySide.LONG.net,2)+" / SHORT "+num(x.bySide.SHORT.net,2)+" · "+x.unfilledSignals+" unfilled signals in retained journal":
    (x?.unfilledSignals??0)+" unfilled signals in retained journal; no verified forward fills")+
  (x?.costAttribution?.reconciledTrades?row(label+" · modeled fees",
   num(x.costAttribution.modeledFeesUSDT,3)+" USDT on "+x.costAttribution.reconciledTrades+
   " / "+x.trades+" reconciled trades",
   "Price component "+num(x.costAttribution.pricePnlAfterSlippage,3)+
   " USDT; modeled slippage already included in prices. Not broker fills."):"");
 const dataStatus=coin==="TON"?"NO VERIFIED SPOT HISTORY · SCANNER OFF":
    record.enabled?"COIN SCANNER ON · PAPER ONLY":"COIN SCANNER DISABLED";
 const sample=record.challengerPaper?.trades??0;
 const reasons=Array.isArray(record.reasons)?record.reasons.slice(0,3).join(" · "):"";
 host.innerHTML=row("Market coverage",dataStatus,
    coin==="TON"?"No invented historical candles or fills":"Spot quote stream and saved paper strategy evidence are separate")+
  row("Observed Spot book receipt",model.marketQuotes?.qualityByCoin?.[coin]?
    model.marketQuotes.qualityByCoin[coin].state.replaceAll("_"," "):"UNAVAILABLE",
    Number.isFinite(model.marketQuotes?.qualityByCoin?.[coin]?.ageMs)?
     "Receipt age "+num(model.marketQuotes.qualityByCoin[coin].ageMs/1000,2)+
      "s · strict 1.5s forward paper entry/exit gate remains unchanged":
     "No usable fresh quote timestamp; do not infer fill prices")+
  row("Forward approval",String(record.forwardStatus??"UNVERIFIED").replaceAll("_"," "),
    sample+" challenger exits · "+(reasons||"No verified strategy qualification"))+
  row("Forward validation gate",String(record.forwardReview?.status??"UNKNOWN").replaceAll("_"," "),
    "First and latest saved exit halves · requires 30 exits, 5 distinct UTC days per half · never auto-applies")+
  row("Both quote sides saved",record.forwardReview?
    record.forwardReview.verifiedEntryAndExitQuotes+" / "+(record.challengerPaper?.trades??0):
    "NOT VERIFIED",
    "At least 30 saved quote-driven entries AND observed exits required for descriptive review; not broker fills")+
  perf("Original paper",record.originalPaper,record.current)+
  perf("Coin challenger",record.challengerPaper,record.challenger)+
  (loss?lossRow("Original loss diagnosis",loss.baseline)+lossRow("Challenger loss diagnosis",loss.challenger)+
   conditionLines(loss.challenger):"")+
  btcPilotEvidence+
  candidateEvidence+
  row("Nov 13 train selection",research?research.strategy.replaceAll("_"," ")+" · "+research.timeframe:"Unavailable",
   research?"Holdout "+num(research.holdoutNet,2)+" USDT · PF "+num(research.holdoutProfitFactor,2):"No valid market history")+
  row("Previous holdout",old?num(old.holdoutNet,2)+" USDT":"Unavailable",
   "Saved historical test, not a live profit")+
  (record.retrospectiveResearch?.length?
    record.retrospectiveResearch.map(r=>row("Extra research watch · NOT ACTIVE",
      r.strategy.replaceAll("_"," ")+" · "+r.timeframe+" · "+r.direction+" · "+r.exitMode,
      "Post-hoc: TRAIN "+num(r.trainNetUSD,2)+" / REVIEW "+num(r.reviewNetUSD,2)+
      " / TEST "+num(r.holdoutNetUSD,2)+
      " USDT; "+r.trainTrades+"/"+r.reviewTrades+"/"+r.holdoutTrades+
      " trades. Selected after looking at holdout; new forward testing required.")).join(""):"")+
  '<p class="evidence-warning">RESEARCH ONLY · no candidate automatically qualified or promoted. Historical winners may lose in forward trades. Funds and real broker orders remain disabled.</p>';
}
function renderStrategyHealth(){
 const host=el("strategyHealth");if(!host)return;
 const items=model?.strategyHealth?.coins;
 if(!Array.isArray(items)){host.innerHTML='<p class="small-note">Sign in to inspect saved paper exits.</p>';return;}
 const q=el("healthSearch")?.value.trim().toUpperCase()??"";
 const rows=items.filter(x=>x.coin.includes(q)).map(x=>{
   const hist=x.historical,fresh=x.latestResearch,forward=x.challengerPaper,base=x.originalPaper;
   const pf=forward?.profitFactor==null?"—":num(forward.profitFactor,2);
   const pnl=!forward?.trades||forward.netPnl==null?"—":(forward.netPnl>=0?"+":"")+num(forward.netPnl,2);
   const sample=forward?.trades??0;
   const historicalStatus=hist?(hist.holdoutNet>0?"Positive holdout · still unqualified":"Losing holdout"):"No verified history";
   const caution=x.forwardStatus==="FORWARD_WATCH_ONLY"?"Forward watch only":
    x.forwardStatus==="INSUFFICIENT_FORWARD_DAYS"?"Forward exits lack distinct days":
    x.forwardStatus==="ENTRY_EXIT_QUOTE_EVIDENCE_INCOMPLETE"?"Entry and exit evidence incomplete":
    x.forwardStatus==="FORWARD_LATEST_HALF_UNFAVORABLE"?"Latest half losing or weak":
    x.forwardStatus==="FORWARD_EARLIER_HALF_UNFAVORABLE"?"Earlier half losing or weak":
     x.forwardStatus==="FORWARD_NEGATIVE_OR_UNCERTAIN"?"Negative / uncertain":
     x.forwardStatus==="INSUFFICIENT_FORWARD_SAMPLE"?"Forward sample too small":
     x.forwardStatus==="SEPARATE_METALS_RESEARCH"?"Separate metals research lab":"No usable history";
   const direction=x.challenger?.direction==="reverse"?"Reversed":"Normal";
   return '<tr><td><button type="button" class="btn subtle" data-health-coin="'+html(x.coin)+'">'+html(x.coin)+'</button></td>'+
     '<td>'+html(x.current?.strategy?.replaceAll("_"," ")??"—")+
       (x.legacySuiHistoryOnly?'<small class="health-minor">ACTIVE 4H VOLUME PAPER</small>':
        x.dedicatedNight4h?'<small class="health-minor">UNQUALIFIED NIGHT 4H PAPER</small>':'')+'</td>'+
     '<td>'+html(x.challenger?.strategy?.replaceAll("_"," ")??"—")+
     '<small class="health-minor">'+html(x.challenger?.timeframe??"—")+' · '+html(direction)+
       (x.legacySuiHistoryOnly?' · SUI USES OWN 4H STRATEGY':'')+'</small></td>'+
     '<td>'+html(fresh?.strategy?.replaceAll("_"," ")??"—")+
       '<small class="health-minor">'+html(fresh?.timeframe??"—")+
       ' · TRAIN ONLY · NOT ACTIVE</small></td>'+
     '<td class="'+(hist?.holdoutNet<0?"lose":"")+'">'+
        (hist?.holdoutNet==null?"—":num(hist.holdoutNet,2))+
        '<small class="health-minor">'+html(historicalStatus)+'</small></td>'+
     '<td class="'+(fresh?.holdoutNet<0?"lose":"")+'">'+(fresh?.holdoutNet==null?"—":num(fresh.holdoutNet,2))+
       '<small class="health-minor">64-test holdout · not qualified</small></td>'+
     '<td>'+sample+'<small class="health-minor">'+html(caution)+'</small></td>'+
     '<td class="'+(forward?.netPnl<0?"lose":"")+'">'+html(pnl)+'</td>'+
     '<td>'+html(pf)+'</td>'+
     '<td>'+html(base?.trades??0)+'<small class="health-minor">original exits</small></td></tr>';
 }).join("");
 host.innerHTML='<p class="small-note">30 separate assets · 27 researched challengers · 0 historically qualified in either Nov 12 or Nov 13 audits · no automatic promotion. Values are simulated USDT. '+html(model.strategyHealth.notice)+'</p>'+
  '<p class="small-note">Gold and silver futures research is in a separate lab and does not share this Spot ledger. <a href="https://basit-futures-research-lab-production.up.railway.app/" target="_blank" rel="noopener noreferrer">Open metals research lab</a></p>'+
  '<div class="table-scroll"><table class="data-table"><thead><tr><th>Coin</th><th>Original</th><th>Challenger / TF</th><th>Nov 13 TRAIN idea (not active)</th><th>Nov 12 holdout</th><th>Nov 13 holdout</th><th>Forward exits</th><th>Forward net</th><th>Forward PF</th><th>Original exits</th></tr></thead><tbody>'+
  rows+'</tbody></table></div>';
 host.querySelectorAll("[data-health-coin]").forEach(button=>button.addEventListener("click",()=>{
   selectCoin(button.dataset.healthCoin);
 }));
}
function renderResearch(){
  el("researchCoin").textContent=coin;
  const r=model?.research?.[coin];const wrap=el("researchResult");
  if(coin==="NIGHT"){
   const b=nightStrategyHistory?.historicalBacktest??null,periods=b?.periods??{};
   const studies=NIGHT_FOUR_TIMEFRAME_AUDIT;
   const multiTable='<h3 class="subheading">NIGHT · 4 timeframes, 100 historical models</h3>'+
    '<p class="small-note">Independent read-only study dated 14 Nov 2026. 15m/30m/1h use 60 calendar days; 4h uses 240 days. Training-selected models and different research exposure; figures are NOT the live 4h paper account.</p>'+
    '<div class="table-scroll"><table class="data-table"><thead><tr><th>TF</th>'+
    '<th>Training choice</th><th>Train USDT</th><th>Review USDT</th>'+
    '<th>Holdout USDT</th><th>Stressed holdout</th><th>Approved?</th></tr></thead><tbody>'+
    studies.rows.map(x=>'<tr><td>'+html(x.tf)+'</td><td>'+html(x.strategy)+
      '</td><td>'+num(x.train,2)+'</td><td>'+num(x.review,2)+
      '</td><td>'+num(x.holdout,2)+'</td><td>'+num(x.stress,2)+
      '</td><td>NO</td></tr>').join("")+'</tbody></table></div>'+
    '<p class="evidence-warning">All 100 tested variants remain UNQUALIFIED for automatic promotion. Some training gains reversed in review/holdout. These samples have already been examined and are NOT clean new out-of-sample proof.</p>'+
    '<p class="small-note"><a href="'+studies.source+
      '" target="_blank" rel="noopener noreferrer">Inspect dated GitHub research run</a></p>';
   const audit=NIGHT_MACRO_HYBRID_AUDIT;
   const macroTable='<h3 class="subheading">NIGHT CUSTOM HYBRID + US 10-YEAR YIELD + DOLLAR</h3>'+
    '<p class="evidence-warning">AUDITED ON REAL DATA · NOT PROFITABLE / NOT APPROVED. '+
     audit.hypotheses+' fixed variants combining breakout, trend pullback, liquidity sweep, regime mix, RSI, volume, ATR, BTC 4h confirmation, and daily delayed macro. '+
     audit.trainQualified+' met training qualification; NO automatic strategy replacement.</p>'+
    '<p class="small-note">'+audit.bars+' actual completed NIGHT 4h Binance candles. Yield from FRED DGS10, dollar from FRED DTWEXBGS (BROAD index, not TradingView DXY). '+
     'Historical macro was delayed 8 calendar days to reduce lookahead; it is NOT a live 5-second signal. Past samples already inspected, NOT untouched out-of-sample proof.</p>'+
    '<div class="table-scroll"><table class="data-table"><thead><tr><th>Period</th>'+
    '<th>Trades</th><th>Gross USDT</th><th>Fees + slippage</th>'+
    '<th>Net USDT</th><th>Stop exits</th><th>Stress net</th>'+
    '<th>PF</th><th>Result</th></tr></thead><tbody>'+
    audit.fixed.map(x=>'<tr><td>'+html(x.period)+'</td><td>'+x.trades+'</td>'+
     '<td>'+num(x.gross,3)+'</td><td>'+num(x.costs,3)+'</td>'+
     '<td>'+num(x.net,3)+'</td><td>'+x.stopped+'/'+x.trades+'</td>'+
     '<td>'+num(x.stressNet,3)+'</td><td>'+num(x.pf,3)+
     '</td><td>LOSS / INSUFFICIENT EDGE</td></tr>').join("")+
    '</tbody></table></div>'+
    '<p class="small-note">Selected by training only: NONE. The fixed custom hybrid lost 17.48 USDT before modeled costs and 18.50 USDT after costs. 12 of 13 exits stopped. This is a signal-quality problem, not just a fee problem. '+
     'Risk assumptions 0.15% of 1,000 USDT per position, maximum 8% notional, 10 bps fee and 5 bps slippage each side; stress uses 15 bps slippage. This is not real execution.</p>'+
    '<p class="small-note"><a href="'+audit.url+
      '" target="_blank" rel="noopener noreferrer">Open full 32-model Treasury/dollar research run and trade audit</a> · '+
      '<a href="'+audit.pineUrl+
      '" target="_blank" rel="noopener noreferrer">Open TradingView Pine v6 custom strategy (compilation/Strategy Tester not verified)</a></p>'+
    '<p class="evidence-warning">TVC:US10Y and TVC:DXY on TradingView are different feeds from FRED DGS10 and DTWEXBGS, so the TradingView backtest cannot be assumed identical to this audit.</p>'+
    '<h3 class="subheading">Which strategy components actually helped?</h3>'+
    '<p class="small-note">Eight NIGHT breakout variants: average TRAIN −9.26 USDT, REVIEW +1.81, HOLDOUT +2.52. However NONE had positive TRAIN results; picking them because HOLDOUT looks better would be hindsight selection.</p>'+
    '<p class="small-note">Eight NIGHT liquidity-sweep variants: TRAIN average +0.05, REVIEW 0.00 and HOLDOUT −1.57 USDT. Too few and inconsistent trades to establish an edge.</p>'+
    '<p class="small-note">US10Y-only filter improved HOLDOUT in 6/8 matched setups, average +0.93 USDT, but improved TRAIN in 0/8. It is a research clue, NOT a tradable leading signal.</p>'+
    '<p class="small-note">Broad-dollar-only filter made HOLDOUT worse in 8/8 matched setups, average −6.25 USDT versus the same setups with no macro filter. Blindly adding every indicator can make a strategy worse.</p>'+
    '<p class="evidence-warning">These comparisons were explored after viewing the holdout; they must not be cherry-picked into a declared profitable strategy. A new forward-only observation period is required.</p>';
   wrap.innerHTML='<h3 class="subheading">NIGHT 4H · VOLUME BREAKOUT + ATR TRAIL</h3>'+
     '<p class="evidence-warning">NOT QUALIFIED: 1/24 passed TRAIN but lost HOLDOUT; active volume+ATR model lost TRAIN. No strategy promoted.</p>'+
     (b?'<p>'+b.tradeCount+' hypothetical closed trades · '+
       Object.entries(periods).map(([name,x])=>name+': '+x.trades+' trades · '+
         num(x.netPnl,3)+' USDT · PF '+(x.profitFactor==null?"N/A":num(x.profitFactor,2))).join(' · ')+
       '</p>':'<p class="small-note">'+html(nightHistoryError??"Historical NIGHT 4h candles loading…")+'</p>')+
     '<button type="button" class="btn primary" id="researchNightHistory">View NIGHT historical and forward records</button>'+
     '<p class="small-note">Historical next-bar OHLC simulation, no actual fills. Borrow and funding not modeled.</p>'+
     multiTable+macroTable;
   el("researchNightHistory")?.addEventListener("click",()=>void openNightHistory());
   return;
  }
  if(coin==="SUI"){
   const b=suiStrategyHistory?.historicalBacktest??null,periods=b?.periods??{};
   wrap.innerHTML='<h3 class="subheading">SUI 4H · CHANNEL BREAKOUT + RELATIVE VOLUME + ATR TRAIL</h3>'+
     '<p class="small-note">Only the new SUI 4h strategy is ACTIVE. Its historical backtest and saved forward paper results remain separate. Prior strategies are not displayed.</p>'+
     (b?'<p>'+b.tradeCount+' hypothetical completed historical trades; '+
       Object.entries(periods).map(([name,v])=>name+': '+v.trades+' trades, '+
         num(v.netPnl,2)+' USDT').join(' · ')+'</p>':
       '<p class="small-note">'+html(suiHistoryError?"History unavailable: "+suiHistoryError:
         "Fetching 4h historical study…")+'</p>')+
     '<button type="button" class="btn primary" id="researchSuiHistory">'+
     'View new SUI 4h historical and forward-paper records</button>'+
     '<p class="evidence-warning">Historical profits do not prove forward profitability. Paper only.</p>';
   el("researchSuiHistory")?.addEventListener("click",()=>void openSuiNewHistory());
   return;
  }
  if(!r){wrap.innerHTML='<div class="placeholder"><div class="placeholder-symbol">⌁</div><strong>Not researched yet</strong><p>Run a historical comparison across four timeframes and 16 strategy/direction/exit variants.</p></div>';return;}
  const suggestion=r.suggested;
  wrap.innerHTML=`<div class="result-top"><div><small>TRAIN-SELECTED CANDIDATE</small><strong>${suggestion?`${html(suggestion.timeframe)} · ${html(suggestion.strategy.replaceAll("_"," "))} · ${html(suggestion.exitMode??"fixed")}`:"No eligible model"}</strong><p>Last run: ${html(new Date(r.date).toLocaleString())} · ${r.validTimeframes}/4 timeframes available</p></div><span class="badge ${r.qualified?"green":"red"}">${r.qualified?"HISTORICAL PAPER CANDIDATE":"NOT FORWARD VERIFIED"}</span></div><h3 class="subheading">Timeframe comparison — held-out segment</h3><p class="small-note">All 16 variants per timeframe appear below. Strategy and timeframe choice are TRAIN-only; holdout is untouched for selection.</p><div id="timeframeTable"></div>
    <div class="research-actions">${suggestion?'<button id="applyCandidate" class="btn primary">Apply candidate to this coin (paper only) →</button>':''}<span class="small-note">Requires explicit confirmation. Other coins are unchanged.</span></div>
    <details class="details"><summary>View all 16 candidates and diagnostics per timeframe</summary><div id="allCandidates"></div></details>
    <div class="caveats" id="researchCaveats"></div>`;
  if(model._fullResearch?.coin===coin){renderFullResearch(model._fullResearch);} else {
    el("timeframeTable").innerHTML='<p class="small-note">Detailed test metrics load when you open the completed research for this coin.</p>';
    request(`/api/research?coin=${coin}`).then(data=>{if(coin===data.research?.coin && data.research){model._fullResearch=data.research;renderFullResearch(data.research);}}).catch(e=>notify(e.message,true));
  }
  el("applyCandidate")?.addEventListener("click",applyCandidate);
}
function renderFullResearch(r){
  if(!r||!el("timeframeTable")||coin!==r.coin)return;
  el("timeframeTable").innerHTML=resultTable(r);
  let parts=[];
  for(const [tf,v] of Object.entries(r.timeframes??{})){
    const entries=v.candidates.map(c=>`<tr><td>${html(c.strategy.replaceAll("_"," "))}</td><td>${html(c.direction)}</td><td>${html(c.exitMode??"fixed")}</td><td>${c.train.trades}</td><td>${c.diagnostics?.train?.signals??"-"}</td><td>${c.diagnostics?.train?.setupAbsent??"-"}</td><td>${c.diagnostics?.train?.lowVolatility??"-"}</td><td class="${c.train.netPnl>=0?"win":"lose"}">${num(c.train.netPnl)}</td><td>${c.review.trades}</td><td class="${c.review.netPnl>=0?"win":"lose"}">${num(c.review.netPnl)}</td><td>${c.holdout.trades}</td><td class="${c.holdout.netPnl>=0?"win":"lose"}">${num(c.holdout.netPnl)}</td><td>${num(c.holdout.maxClosedDrawdownPct)}%</td></tr>`).join("");
    parts.push(`<h3 class="subheading">${html(tf)} | ${html(v.period.start.slice(0,10))} – ${html(v.period.end.slice(0,10))}</h3><p class="small-note">Train signals vs exits helps explain low frequency. Trailing stops are calculated after closed candles only.</p><div class="table-scroll"><table class="data-table"><thead><tr><th>Strategy</th><th>Side</th><th>Exit</th><th>Train exits</th><th>Train signals</th><th>No-setup bars</th><th>Low-vol bars</th><th>Train P&L</th><th>Review exits</th><th>Review P&L</th><th>Holdout exits</th><th>Holdout P&L</th><th>Holdout DD</th></tr></thead><tbody>${entries}</tbody></table></div>`);
  }
  for(const [tf,err] of Object.entries(r.errors??{}))parts.push(`<p class="limitation">${html(tf)}: ${html(err)}</p>`);
  el("allCandidates").innerHTML=parts.join("");
  const reason=r.suggested?r.timeframes[r.suggested.timeframe]?.winner?.reasons??[]:[];
  el("researchCaveats").textContent=[...reason,...(r.notices??[])].join(" • ");
}
async function applyCandidate(){
  if(!confirm(`Apply ${coin}'s TRAIN-selected candidate to its independent paper profile?\n\nNo live trading. Historical results are not profit guarantees.`))return;
  try{const d=await request("/api/research/apply","POST",{coin,acknowledgePaperOnly:true});model.profiles[coin]=d.profile;notify(`Applied ${coin} research candidate to PAPER profile.`);renderCoins();renderProfile();}catch(e){notify(e.message,true);}
}
function renderPerformanceDetail(asset){
  const m=model?.performance?.[asset];
  if(!m)return "";
  const pf=m.profitFactor===null?"N/A — no recorded losses":num(m.profitFactor);
  const exits=m.exits??{};
  return `<h3 class="subheading">Saved PAPER strategy performance — ${html(asset)}</h3><div class="table-scroll"><table class="data-table"><thead><tr><th>Trades</th><th>Win rate</th><th>Net USDT</th><th>Avg win</th><th>Avg loss</th><th>Expectancy</th><th>Profit factor</th><th>Closed DD</th><th>Stop / Trail / TP</th></tr></thead><tbody><tr><td>${m.trades}</td><td>${m.winRatePct==null?"—":num(m.winRatePct,1)+"%"}</td><td class="${m.netPnl>=0?"win":"lose"}">${num(m.netPnl)}</td><td>${num(m.avgWin)}</td><td>${num(m.avgLoss)}</td><td>${m.expectancy==null?"—":num(m.expectancy)}</td><td>${pf}</td><td>${num(m.maxClosedDrawdownPct)}%</td><td>${exits.stops??0} / ${exits.trailStops??0} / ${exits.targets??0}</td></tr></tbody></table></div><p class="small-note">Evidence: ${html(String(m.status??"INSUFFICIENT").replaceAll("_"," "))}. ${exits.fallback??0} exits used candle-based fallback assumptions. Do not interpret simulated results as live broker results.</p>`;
}
function renderPerformanceOverview(){
  const metrics=model?.performance??{};
  const available=COINS.filter(c=>metrics[c]).sort((a,b)=>(metrics[b].netPnl??0)-(metrics[a].netPnl??0));
  const rows=available.map(c=>{
    const m=metrics[c];
    return `<tr><td><button class="btn subtle" data-paper-coin="${html(c)}">${html(c)}</button></td><td>${html(m.strategy??"—")}</td><td>${html(m.timeframe??"—")}</td><td>${m.trades}</td><td>${m.winRatePct==null?"—":num(m.winRatePct,1)+"%"}</td><td class="${m.netPnl>=0?"win":"lose"}">${num(m.netPnl)}</td><td>${m.profitFactor==null?"N/A":num(m.profitFactor)}</td><td>${m.expectancy==null?"—":num(m.expectancy)}</td><td>${num(m.maxClosedDrawdownPct)}%</td><td>${m.exits?.trailStops??0}</td><td>${html(String(m.status??"").replaceAll("_"," "))}</td></tr>`;
  }).join("");
  return `<h3 class="subheading">Per-coin performance — completed paper trades</h3><p class="small-note">Sorted by recorded net simulated P&L. Sample sizes are small; funding, borrow and actual exchange execution are not verified. No strategies are changed automatically.</p><div class="table-scroll"><table class="data-table"><thead><tr><th>Coin</th><th>Strategy</th><th>TF</th><th>Trades</th><th>Win rate</th><th>Net USDT</th><th>Profit factor</th><th>Expectancy USDT</th><th>Closed DD</th><th>Trailing exits</th><th>Evidence</th></tr></thead><tbody>${rows||'<tr><td colspan="11">No saved completed trades yet.</td></tr>'}</tbody></table></div>`;
}
function renderPaper(){
  const selected=coin,p=model?.paper?.[selected],wrap=el("paperResult"),requestId=++paperRequestVersion;
  el("paperCoin").textContent=selected;
  if(selected==="NIGHT"){
   const active=model?.nightFactorPaper;
   wrap.innerHTML='<h3 class="subheading">NIGHT · EXPERIMENTAL 4H VOLUME + ATR TRAIL</h3>'+
    '<p class="evidence-warning">Not historically qualified. Forward paper research only, no real orders.</p>'+
    '<div class="paper-stats"><div class="paper-stat"><small>Initial capital</small><strong>1,000 USDT</strong></div>'+
    '<div class="paper-stat"><small>Realized capital</small><strong>'+
      num(active?.realizedEquityUSDT??1000,2)+' USDT</strong></div>'+
    '<div class="paper-stat"><small>Saved forward exits</small><strong>'+
      (active?.performance?.trades??0)+'</strong></div></div>'+
    (active?.open?'<p>OPEN '+html(active.open.side)+' · ENTRY '+px(active.open.entry)+
      ' · SL '+px(active.open.stop)+' · '+html(active.mark?.status??"NOT PRICED")+'</p>':
      '<p class="small-note">No open NIGHT paper trade. A fresh quote must confirm any 4h entry setup.</p>')+
    '<p class="small-note">Historical 4h backtest exits: '+
     (nightStrategyHistory?.historicalBacktest?.tradeCount??"Loading…")+
     ' · Results separate from saved forward paper trades.</p>'+
    '<button class="btn primary" type="button" id="paperNightHistory">View NIGHT all historical + forward paper trades</button>';
   el("paperNightHistory")?.addEventListener("click",()=>void openNightHistory());
   return;
  }
  if(selected==="SUI"){
   const active=model?.suiFactorCanary;
   const historical=suiStrategyHistory?.historicalBacktest??null;
   const historicalTrades=historical?.trades??[];
   const historicalNet=historicalTrades.reduce((n,t)=>n+(Number.isFinite(t.netPnl)?t.netPnl:0),0);
   wrap.innerHTML='<h3 class="subheading">SUI · ACTIVE 4H VOLUME BREAKOUT + ATR TRAIL</h3>'+
    '<p class="small-note">New SUI 4h is the only ACTIVE strategy. Its historical backtest has trade-by-trade records available in the Trading Terminal; saved forward fills are kept separate.</p>'+
    '<div class="paper-stats"><div class="paper-stat"><small>Historical 4H simulated trades</small><strong>'+
    (historical?.tradeCount??(suiHistoryError?"DATA UNAVAILABLE":"Loading…"))+
    '</strong></div><div class="paper-stat"><small>Historical net (modeled costs)</small><strong>'+
    (historical?(historicalNet>=0?"+":"")+num(historicalNet,2)+" USDT":"—")+
    '</strong></div><div class="paper-stat"><small>Historical last exit UTC</small><strong>'+
    html(historicalTrades[0]?.exitAt?.slice(0,10)??"—")+'</strong></div></div>'+
    '<div class="paper-stats"><div class="paper-stat"><small>Realized simulated equity</small><strong>'+
     num(active?.realizedEquityUSDT??1000,2)+' USDT</strong></div><div class="paper-stat">'+
     '<small>Saved forward closed trades</small><strong>'+(active?.performance?.trades??0)+
     '</strong></div><div class="paper-stat"><small>Open paper trade</small><strong>'+
     (active?.open?"1":"0")+'</strong></div></div>'+
    (active?.open?'<p>Open '+html(active.open.side)+' · Entry '+px(active.open.entry)+
     ' · SL '+px(active.open.stop)+' · ATR trailing stop</p>':
     '<p class="small-note">No open SUI 4h forward paper trade right now.</p>')+
    '<p class="small-note">Historical backtest completed trades: '+
     (suiStrategyHistory?.historicalBacktest?.tradeCount??"Loading…")+
     ' · Hypothetical OHLC trades; not live broker fills.</p>'+
    '<button class="btn primary" id="paperSuiHistory" type="button">View ALL new SUI 4H historical trade records</button>'+
    '<button class="btn subtle" id="paperSuiHistoryChart" type="button">Show latest historical SUI trade on chart</button>';
   el("paperSuiHistory")?.addEventListener("click",()=>void openSuiNewHistory());
   el("paperSuiHistoryChart")?.addEventListener("click",()=>{
    openCoinChartFromTrade("SUI");
    window.BasitTradeChart?.showLatestSuiHistoricalTrade();
   });
   return;
  }
  if(!p){wrap.innerHTML='<div class="placeholder"><strong>No simulated ledger available</strong><p>No paper trades were generated. Check feed support and enabled status.</p></div>';return;}
  const pos=p.position;
  const positionDetails=pos?`<h3 class="subheading">Open PAPER position — ${html(pos.side)}</h3><div class="table-scroll"><table class="data-table"><thead><tr><th>Entry</th><th>Stop loss</th><th>Take profit / reference</th><th>Quantity</th><th>Exit mode</th><th>Trail armed</th><th>Entry time UTC</th></tr></thead><tbody><tr><td>${px(pos.entryPrice)}</td><td>${px(pos.stopPrice)}</td><td>${pos.targetActive===false?px(pos.targetPrice)+" (reference only)":px(pos.targetPrice)}</td><td>${px(pos.qty)}</td><td>${html(pos.exitMode??"—")}</td><td>${pos.trailActive?"YES":"NO"}</td><td>${html(new Date(pos.entryTime).toISOString())}</td></tr></tbody></table></div>`:
    '<p class="small-note">No open paper position. No trade will be forced to create activity.</p>';
  const pending=p.pendingSignal?`<p class="small-note">Last saved closed-bar signal: ${p.pendingSignal===1?"LONG":"SHORT"} at ${html(p.pendingSignalTime?new Date(p.pendingSignalTime).toISOString():"unknown time")}. A quote entry is allowed only within its configured forward window.</p>`:"";
  const originalNet=p.realizedNetPnlUSDT;
  const netKnown=Number.isFinite(originalNet);
  wrap.innerHTML=`<h3 class="subheading">${html(selected)} · ORIGINAL PAPER STRATEGY · SAVED RESULTS</h3>
   <div class="paper-stats">
    <div class="paper-stat"><small>ORIGINAL NET REALIZED P&amp;L</small>
     <strong class="${netKnown?(originalNet<0?"lose":"win"):""}">${netKnown?(originalNet>0?"+":"")+num(originalNet,2)+" USDT":"NOT VERIFIED"}</strong></div>
    <div class="paper-stat"><small>Original initial capital</small>
     <strong>${Number.isFinite(p.initialCapitalUSDT)?num(p.initialCapitalUSDT,2)+" USDT":"NOT VERIFIED"}</strong></div>
    <div class="paper-stat"><small>Original realized equity</small><strong>${num(p.realizedEquity,2)} USDT</strong></div>
    <div class="paper-stat"><small>Original closed paper trades</small><strong>${p.tradeCount}</strong></div>
    <div class="paper-stat"><small>Open ORIGINAL paper position</small><strong>${p.open?"1":"0"}</strong></div>
   </div><p class="small-note">Net P&amp;L = saved realized equity minus saved initial capital. No challenger or historical backtest trades included. Last completed-candle update: ${html(p.lastScanAt??"—")}.</p>
   ${positionDetails}${renderPerformanceDetail(selected)}${pending}<div id="paperDetail"></div>`;
  request(`/api/paper/${selected}`).then(d=>{
    if(requestId!==paperRequestVersion||coin!==selected||d.ledger?.coin!==selected||!el("paperDetail"))return;
    const b=d.ledger,trades=(b.trades??[]).slice(-12).reverse(),events=(b.events??[]).slice(-25).reverse();
    const tradeRows=trades.map(x=>`<tr><td>${html(x.exitTime)}</td><td>${html(x.side)}</td><td>${px(x.entryPrice)}</td><td>${px(x.exitPrice)}</td><td class="${x.netPnl>=0?"win":"lose"}">${num(x.netPnl)}</td><td>${html(x.reason)}</td></tr>`).join("");
    const eventRows=events.map(x=>`<tr><td>${html(x.time)}</td><td>${html(x.type)}</td><td>${html(x.side??"")}</td><td>${num(x.netPnl)}</td><td>${html(x.reason??x.note??"")}</td></tr>`).join("");
    el("paperDetail").innerHTML=`<h3 class="subheading">Latest closed paper trades</h3><div class="table-scroll"><table class="data-table"><thead><tr><th>Exit UTC</th><th>Side</th><th>Entry</th><th>Exit</th><th>Net P&L USDT</th><th>Reason</th></tr></thead><tbody>${tradeRows||'<tr><td colspan="6">No closed trades yet.</td></tr>'}</tbody></table></div><h3 class="subheading">Latest signals and execution events</h3><div class="table-scroll"><table class="data-table"><thead><tr><th>Time UTC</th><th>Event</th><th>Side</th><th>P&L</th><th>Detail</th></tr></thead><tbody>${eventRows||'<tr><td colspan="5">No signals yet.</td></tr>'}</tbody></table></div><div class="caveats">${html((b.warnings??[]).join(" · "))}</div>`;
  }).catch(e=>{if(requestId===paperRequestVersion)notify(e.message,true);});
}
function renderLeadLagOverview(){
 const study=model?.realtimeLeadLag;
 if(!study)return "";
 const row=study.results?.map(r=>{
  const c=r.windows||[];
  const metric=i=>{const w=c[i];return w&&w.samples?`${num(w.meanHypotheticalNetBps,2)} bps (${w.samples} samples)`:"—";};
  return `<tr><td>${html(r.coin)}</td><td>${metric(0)}</td><td>${metric(1)}</td><td>${metric(2)}</td></tr>`;
 }).join("")||"";
 return `<h3 class="subheading">Fast reaction SHADOW study — BTC to crypto</h3><p class="small-note">BTC moved at least ${num(study.leaderMoveThresholdBps,0)} basis points over 5 seconds. We measure subsequent 5/10/30-second signed moves using observed Binance Spot bid/ask. These are NOT executed trades. US10Y real-time data is NOT connected. Timings use server receipt clocks, not synchronized exchange timestamps.</p><div class="paper-stats"><div class="paper-stat"><small>Independent BTC events</small><strong>${study.signals}</strong></div><div class="paper-stat"><small>Matched comparisons</small><strong>${study.resolved}</strong></div><div class="paper-stat"><small>Unusable stale/missing samples</small><strong>${study.unavailable}</strong></div></div><div class="table-scroll"><table class="data-table"><thead><tr><th>Coin</th><th>Next 5s hypothetical net</th><th>Next 10s hypothetical net</th><th>Next 30s hypothetical net</th></tr></thead><tbody>${row||'<tr><td colspan="4">Collecting forward samples. Do not assume a lead/lag edge yet.</td></tr>'}</tbody></table></div><p class="small-note">Net proxy includes observed bid/ask and assumed 10 bps fee + 5 bps slippage per side. Negative values mean hypothetical losses. Shorts are derivative research, not executable Spot shorts. Minimum 100 independent events per coin/horizon before serious statistical review; even then no automatic trading.</p>`;
}
function renderPaperMarksOverview(){
 const x=model?.paperMarks;if(!x)return "";
 const group=(name)=>{
  const v=x.byEngine?.[name]??{};
  const value=v.netForMarkedOnlyUSDT==null?"Not available":num(v.netForMarkedOnlyUSDT,4)+" USDT";
  return `<p class="small-note"><strong>${name==="baseline"?"Original paper":"Per-coin challengers"}:</strong> ${v.markedCount??0}/${v.openCount??0} positions with executable-side estimates · marked-only unrealized ${html(value)} · ${v.unmarkedCount??0} excluded (not zero P&L).</p>`;
 };
 const rows=(x.positions??[]).map(p=>{
  const valid=p.markStatus==="FRESH_EXECUTABLE_SIDE_ESTIMATE";
  const net=p.netUnrealizedUSDT==null?"—":num(p.netUnrealizedUSDT,4)+" USDT"+(!valid?" (indicative only)":"");
  const color=!valid?"":(p.netUnrealizedUSDT??0)>=0?"win":"lose";
  return `<tr><td>${html(p.engine==="baseline"?"Original":"Challenger")}</td><td><button class="btn subtle" data-paper-coin="${html(p.coin)}">${html(p.coin)}</button></td><td>${html(p.side)}</td>
   <td>${px(p.entry)}</td><td>${p.observedExitQuote==null?"—":px(p.observedExitQuote)}</td>
   <td>${px(p.stop)}</td><td>${p.target===null?"TRAIL reference":px(p.target)}</td>
   <td class="${color}">${html(net)}</td>
   <td>${p.quoteAgeMs==null?"No quote":num(p.quoteAgeMs,0)+" ms"}</td>
   <td>${html(String(p.markStatus).replaceAll("_"," "))}</td></tr>`;
 }).join("");
 return `<h3 class="subheading">Open paper trades — live estimated unrealized P&amp;L</h3>
 <p class="small-note">Updated from observed Binance Spot bid for LONG and ask for SHORT, after assumed exit slippage, saved entry fees and expected exit fees. Marks are not fills. Research shorts do not include borrow/funding, futures depth or leverage.</p>
 ${group("baseline")}${group("challenger")}
 <div class="table-scroll"><table class="data-table"><thead><tr><th>Ledger</th><th>Coin</th><th>Side</th><th>Entry</th><th>Exit-side quote</th><th>Stop</th><th>Target</th><th>Unrealized net estimate</th><th>Quote age</th><th>Evidence</th></tr></thead><tbody>${rows||'<tr><td colspan="10">No saved paper positions to mark.</td></tr>'}</tbody></table></div>
 <p class="small-note">Marked-only totals exclude stale, missing, wide-spread and low-depth quotes; they are NOT total portfolio P&amp;L. Independent coin ledgers must not be combined into a funded balance.</p>`;
}
function renderSystemAuditOverview(){
 const a=model?.systemAudit;if(!a)return "";
 const c=a.challengerClosed||{},sides=a.sides||{},risk=a.riskBudgetAudit||{};
 const gate=model?.stopGateAudit??null;
 const rest=model?.restQuoteFreshnessStudy??null;
 const sources=`${c.quoteDriven??0} observed-quote exits · ${c.candleFallback??0} candle-fallback exits · ${c.sourceUnverified??0} unverified-source exits`;
 const issues=(a.warnings||[]).map(w=>`<p class="small-note"><strong>Audit:</strong> ${html(w)}</p>`).join("");
 const rows=(a.latestExits||[]).slice(0,35).map(t=>
 `<tr><td>${html(t.engine)}</td><td><button class="btn subtle" data-paper-coin="${html(t.coin)}">${html(t.coin)}</button></td><td>${html(t.side??"—")}</td><td>${html(t.exitTime)}</td><td>${px(t.exitPrice)}</td><td>${num(t.netPnl)} USDT</td><td>${html(t.reason)}</td><td>${html(t.executionSource==="BINANCE_SPOT_BEST_BID_ASK"?"Observed Spot bid/ask":t.executionSource==="CLOSED_SPOT_OHLC_FALLBACK"?"Candle fallback (unverified fill)":t.executionSource)}</td><td>${t.feeAwareRiskSizing?(t.riskBudgetBreachedAtExit?"BUDGET EXCEEDED":"Within planned fee-aware budget"):"Legacy / not assessed"}</td></tr>`).join("");
 const opp=(a.oppositeSameCoin||[]).map(x=>`${x.coin}: baseline ${x.baseline}, challenger ${x.challenger}`).join("; ");
 return `<h3 class="subheading">Complete paper trade audit — baseline + challengers</h3>
 <p class="small-note">Based on SAVED trades, not scan logs. ${a.ledgerSets?.baseline?.closed??0} baseline and ${c.count??0} challenger closed trades. Challenger net P&L ${num(c.netPnl)} USDT, ${c.wins??0} wins / ${c.losses??0} losses / ${c.flat??0} flat. ${html(sources)}. Sample status: ${html(c.qualification??"UNKNOWN")}.</p>
 <p class="small-note">Directional crowding: ${sides.long??0} LONG / ${sides.short??0} SHORT across independent paper ledgers. Estimated gross stop-distance loss: ${num(a.estimatedStopLossAcrossIndependentLedgersUSDT)} USDT, excluded fees/gaps and NOT from one funded account. ${opp?"Opposite research positions: "+html(opp)+".":""}</p>
 <h3 class="subheading">Stop / target execution gates (read-only live observations)</h3>
 <p class="small-note">${gate?(`${gate.openPositions} saved paper positions · ${gate.freshQuotes} fresh quotes · ${gate.untouched} untouched · ${gate.quoteUncertain} stale/missing quotes · ${gate.blockedTouchCount} touched exits BLOCKED by quote/depth/spread · ${gate.readyTouchCount} touch-eligible but NOT YET SAVED as exits`):"Not available"}. A quote touch is NOT an actual broker fill. Insufficient depth, stale data, or price gaps can prevent simulated stop execution.</p>
 ${gate?.blockedTouches?.length?'<p class="small-note"><strong>Blocked observed touches:</strong> '+html(gate.blockedTouches.map(x=>x.engine+' '+x.coin+' '+x.side+' '+x.reason).join(' · '))+'</p>':''}
 ${gate?.quoteUncertainPositions?.length?'<p class="small-note"><strong>Stale/missing price observation:</strong> '+html(gate.quoteUncertainPositions.map(x=>x.engine+' '+x.coin+' '+x.reason).join(' · '))+'</p>':''}
 <p class="small-note"><strong>Independent REST quote freshness study:</strong> ${rest?(`${rest.successes} successful comparisons out of ${rest.attempts} attempts · ${rest.comparedSymbols} coins measured · ${rest.rateLimitEvents} provider rate-limit events · ${rest.lastError?"last error: "+html(rest.lastError):"no last error"}`):"Not yet available"}. Public Binance REST is compared against stale streaming quotes without replacing the execution feed or opening positions.</p>
 <p class="small-note">Forward fee-aware risk budgets: ${risk.feeAwareOpen??0} current positions tracked; ${risk.legacyOpen??0} existing positions unchanged. ${risk.assessedClosed??0} completed trades budget-checked, ${risk.riskBreaches??0} exceeded their original stop-level budget. Gaps and unmodeled futures costs can still cause larger losses.</p>
 ${issues}
 <div class="table-scroll"><table class="data-table"><thead><tr><th>Engine</th><th>Coin</th><th>Side</th><th>Exit UTC</th><th>Exit price</th><th>Net</th><th>Exit reason</th><th>Fill evidence</th><th>Risk budget</th></tr></thead><tbody>${rows||'<tr><td colspan="9">No saved exits yet.</td></tr>'}</tbody></table></div>`;
}
function renderChallengerOverview(){
 const x=model?.forwardChallengers;if(!x)return "";
 const rows=Object.values(x.coins||{}).map(c=>{
  const p=c.open,a=c.performance||{};
  const gate=c.currentGate?.reason??(c.pendingSignal?"WAITING_QUOTE":"WAITING_SIGNAL");
  const label=p?(p.side+" "+px(p.entry)+" / SL "+px(p.stop)+(p.targetActive?" / TP "+px(p.target):" / TRAIL")+" · armed "+(p.trailArmed?"YES":"NO")):"—";
  const verdict=(c.holdout?.netPnl??0)>0&&(c.review?.netPnl??0)>0?"HOLDOUT POSITIVE (still unqualified)":"NO HISTORICAL QUALIFICATION";
  return `<tr><td><button class="btn subtle" data-paper-coin="${html(c.coin)}">${html(c.coin)}</button></td><td>${html(c.strategy)}</td><td>${html(c.direction)}</td><td>${html(c.timeframe)}</td><td>${html(c.exitMode)}</td><td>${num(c.riskPct,2)}%</td><td>${html(label)}</td><td>${a.trades??0}</td><td>${num(a.netPnl??0)} USDT</td><td>${html(gate.replaceAll("_"," "))}</td><td>${html(verdict)}</td></tr>`;
 }).join("");
 return `<h3 class="subheading">Per-coin forward challengers: ${x.markets??0} independent current challenger studies</h3><p class="small-note">${x.enabled?"Running independent forward quote-based tests":"Not running"} · ${x.initialized??0} initialized · ${x.openCount??0} challenger positions open · ${x.closedTrades??0} completed challenger exits. Baseline positions and settings are unchanged. Every candidate remains UNQUALIFIED; test using independent forward trades, never promote automatically.</p><div class="table-scroll"><table class="data-table"><thead><tr><th>Coin</th><th>Strategy</th><th>Direction</th><th>Timeframe</th><th>Exit</th><th>Research risk</th><th>Open position / stop / target</th><th>Closed</th><th>Net paper</th><th>Entry gate</th><th>Evidence</th></tr></thead><tbody>${rows||'<tr><td colspan="11">No researched forward challengers yet.</td></tr>'}</tbody></table></div><p class="small-note">Each challenger has a separate 1,000 USDT paper ledger and capped 0.15–0.30% position risk, maximum 8% notional exposure. Historical selections used training data only; none passed full review/holdout qualification. Simulated shorts are NOT executable Binance Spot short sales; funding and borrowing are unmodeled.</p>`;
}
function renderAllPaperOverview(){
  const books=model?.paper??{},list=COINS.filter(c=>books[c]),open=list.filter(c=>books[c].position);
  const suiNew=model?.suiStrategyRouting?.active?model?.suiFactorCanary:null;
  const newSuiOpen=!!suiNew?.open;
  const nightNew=model?.nightStrategyRouting?.active?model?.nightFactorPaper:null;
  const nightNewOpen=!!nightNew?.open;
  const header=`<h3 class="subheading">Paper positions: ${open.length+(newSuiOpen?1:0)+(nightNewOpen?1:0)} open · ${list.length} saved original ledgers · independent SUI/NIGHT 4h paper research</h3><p class="small-note">SUI uses its own 4h channel breakout + relative volume + ATR trail. Each ledger has independent simulated capital. No broker orders.</p>`;
  const openRows=open.map(c=>{const p=books[c].position;return `<tr><td><button class="btn subtle" data-paper-coin="${html(c)}">${html(c)}</button></td><td>${html(p.side)}</td><td>${px(p.entryPrice)}</td><td>${px(p.stopPrice)}</td><td>${p.targetActive===false?px(p.targetPrice)+" (reference only)":px(p.targetPrice)}</td><td>${px(p.qty)}</td><td>${html(p.exitMode??"—")}</td><td>${p.trailActive?"YES":"NO"}</td></tr>`;}).join("");
  const suiRow=newSuiOpen?`<tr><td><button class="btn subtle" data-paper-coin="SUI">SUI · NEW 4H VOLUME</button></td><td>${html(suiNew.open.side)}</td><td>${px(suiNew.open.entry)}</td><td>${px(suiNew.open.stop)}</td><td>ATR TRAIL (no fixed TP)</td><td>${px(suiNew.open.qty)}</td><td>ATR TRAIL</td><td>${suiNew.open.trailActive?"YES":"NO"}</td></tr>`:"";
  const nightOpenRow=nightNewOpen?`<tr><td><button class="btn subtle" data-paper-coin="NIGHT">NIGHT · 4H EXPERIMENT</button></td><td>${html(nightNew.open.side)}</td><td>${px(nightNew.open.entry)}</td><td>${px(nightNew.open.stop)}</td><td>ATR TRAIL</td><td>${px(nightNew.open.qty)}</td><td>ATR TRAIL</td><td>${nightNew.open.trailActive?"YES":"NO"}</td></tr>`:"";
  const openTable=`<h3 class="subheading">Ongoing positions — entry / TP / SL</h3><div class="table-scroll"><table class="data-table"><thead><tr><th>Asset</th><th>Side</th><th>Entry</th><th>Stop loss</th><th>Take profit</th><th>Quantity</th><th>Exit</th><th>Trail armed</th></tr></thead><tbody>${openRows+suiRow+nightOpenRow||'<tr><td colspan="8">No active paper trades at this moment. Waiting for valid strategy signals.</td></tr>'}</tbody></table></div>`;
  const gates=[...(model?.pendingEntryGates??[]),...dedicatedPaperTerminal().setups];
  const gateRows=gates.map(g=>`<tr><td><button class="btn subtle" data-paper-coin="${html(g.coin)}">${html(g.coin)}</button></td><td>${html(g.side)}</td><td>${html(g.timeframe)}</td><td>${html(g.eligibleAt?new Date(g.eligibleAt).toISOString():"Unverified")}</td><td>${html(g.expiresAt?new Date(g.expiresAt).toISOString():"Unverified")}</td><td>${html((g.gate??"UNKNOWN").replaceAll("_"," "))}</td><td>${g.quoteAgeMs==null?"No quote":num(g.quoteAgeMs,0)+" ms"}</td></tr>`).join("");
  const setupTable=`<h3 class="subheading">Saved paper setups — entry gates</h3><p class="small-note">An entry is not guaranteed. Stale, expired, insufficient-depth and unverified signals are never filled retroactively. Gate status is a read-only snapshot.</p><div class="table-scroll"><table class="data-table"><thead><tr><th>Coin</th><th>Signal</th><th>TF</th><th>Eligible UTC</th><th>Expires UTC</th><th>Entry gate</th><th>Quote age</th></tr></thead><tbody>${gateRows||'<tr><td colspan="7">No saved pending entry signals right now.</td></tr>'}</tbody></table></div>`;
  let rows=list.map(c=>`<tr><td><button class="btn subtle" data-paper-coin="${html(c)}">${html(c)}</button></td><td>${books[c].tradeCount}</td><td>${num(books[c].realizedEquity)} USDT</td><td>${books[c].open?"1":"0"}</td><td>${html(books[c].lastScanAt??"—")}</td></tr>`).join("")+
    (suiNew?`<tr><td><button class="btn subtle" data-paper-coin="SUI">SUI · ACTIVE 4H VOLUME</button></td><td>${suiNew.performance?.trades??0}</td><td>${num(suiNew.realizedEquityUSDT,2)} USDT</td><td>${suiNew.open?"1":"0"}</td><td>${html(suiNew.lastScanAt??"—")}</td></tr>`:"");
  if(nightNew)rows+=`<tr><td><button class="btn subtle" data-paper-coin="NIGHT">NIGHT · 4H EXPERIMENT (UNQUALIFIED)</button></td><td>${nightNew.performance?.trades??0}</td><td>${num(nightNew.realizedEquityUSDT,2)} USDT</td><td>${nightNew.open?"1":"0"}</td><td>${html(nightNew.lastScanAt??"—")}</td></tr>`;
  const summary=`<h3 class="subheading">All coin ledgers</h3>${rows?`<div class="table-scroll"><table class="data-table"><thead><tr><th>Coin</th><th>Closed trades</th><th>Equity</th><th>Open positions</th><th>Last completed-candle update UTC</th></tr></thead><tbody>${rows}</tbody></table></div><p class="small-note">This timestamp advances when the ledger processes a newly CLOSED candle; it is not the quote-feed heartbeat or the automatic scan scheduler time. Paper P&L can refresh between candle closes only with verified fresh quotes.</p>`:"<p class='small-note'>No paper ledgers found.</p>"}`;
  el("allPaperOverview").innerHTML=header+renderPaperMarksOverview()+openTable+setupTable+renderPerformanceOverview()+renderSystemAuditOverview()+renderChallengerOverview()+renderLeadLagOverview()+summary;
  el("allPaperOverview").querySelectorAll("[data-paper-coin]").forEach(b=>b.addEventListener("click",()=>selectCoin(b.dataset.paperCoin)));
}
async function openSuiNewHistory(){
 setTab("overview");
 setTerminalSide("history");
 if(window.matchMedia("(max-width:900px)").matches)setMobileTerminalView("history");
 const host=el("monitorAllClosedList");
 if(!host.classList.contains("hidden")){void loadSuiStrategyHistory();return;}
 el("monitorAllClosed")?.click();
}
async function openNightHistory(){
 setTab("overview");setTerminalSide("history");
 if(window.matchMedia("(max-width:900px)").matches)setMobileTerminalView("history");
 const host=el("monitorAllClosedList");
 if(host.classList.contains("hidden"))el("monitorAllClosed")?.click();
 void loadNightStrategyHistory();
}
// Independent production-login fallback. The authenticated portal can proxy
// /api/status and /api/paper/COIN even if a separately loaded ledger script is
// absent or blocked. Never leave previous BTC headings above selected DOGE.
const essentialTrades=new Map(),essentialInFlight=new Map();
function essentialTime(t){
 const n=typeof t==="number"?t:Date.parse(t??"");
 return Number.isFinite(n)&&n>0?new Date(n).toISOString().slice(0,16).replace("T"," ")+" UTC":"—";
}
function renderEssentialCoinLedger(){
 const c=coin,title=el("chartCoinLedgerTitle"),status=el("chartCoinLedgerStatus"),
  kpis=el("chartCoinLedgerKpis"),rows=el("chartCoinRecentTrades"),sub=el("chartCoinTradesTitle");
 if(!title||!kpis||!rows||!sub||!model)return;
 const view=window.BasitCoinLedger?.getStatus?.();
 if(view?.coin===c&&view.historyLoaded===true)return;
 const other=el("coinLedgerRecordsTitle"),top=el("coinLedgerHeading"),button=el("chartCoinAllTrades");
 if(other)other.textContent=c+" · Saved trade records";
 if(top)top.textContent=c+" · Saved paper performance";
 if(button)button.textContent="All "+c+" trade records";
 const dedicated=c==="SUI"||c==="NIGHT",metal=c==="XAU"||c==="XAG";
 const kind=dedicated?"NEW 4H FORWARD":metal?"FUTURES PAPER":"ORIGINAL";
 title.textContent=c+" · "+kind+" TOTAL PERFORMANCE";
 sub.textContent=c+" · Latest completed "+kind+" trades";
 if(status)status.textContent="Verified original paper status · authenticated saved ledger";
 const p=model.paper?.[c],special=dedicated?
   (c==="SUI"?model.suiFactorCanary:model.nightFactorPaper):null;
 const m=metal?model.metals?.metals?.[c]:null;
 const initial=metal?(m?.initialCapitalUSDT??m?.initialCapital):
   dedicated?1000:p?.initialCapitalUSDT;
 const equity=metal?(m?.realizedEquityUSDT??m?.realizedEquity):
   dedicated?special?.realizedEquityUSDT:p?.realizedEquity;
 const authoritativeNet=!metal&&!dedicated&&typeof p?.realizedNetPnlUSDT==="number"?
   p.realizedNetPnlUSDT:
   Number.isFinite(initial)&&Number.isFinite(equity)?equity-initial:null;
 const count=!metal&&!dedicated?p?.tradeCount:dedicated?special?.performance?.trades:
   (m?.tradeCount??m?.closed);
 const open=!metal&&!dedicated?!!p?.open:dedicated?!!special?.open:!!m?.open;
 const mark=(!metal&&!dedicated)?model.paperMarks?.positions?.filter(x=>
   x.coin===c&&x.engine==="baseline")??[]:[];
 const sourceTime=Date.parse(model.paperMarks?.at??"");
 const freshMark=mark.length===1&&
   Number.isFinite(sourceTime)&&Date.now()-sourceTime>=0&&Date.now()-sourceTime<=12000&&
   mark[0].markStatus==="FRESH_EXECUTABLE_SIDE_ESTIMATE"&&
   Number.isFinite(mark[0].netUnrealizedUSDT)&&
   mark[0].quoteAgeMs>=0&&mark[0].quoteAgeMs<=1500;
 const liveOpen=metal?(m?.quoteFresh===true?m?.unrealizedNet:null):
   dedicated?(special?.mark?.status==="FRESH_EXECUTABLE_SIDE_ESTIMATE"?
    special.mark.estimatedNetPnlUSDT:null):freshMark?mark[0].netUnrealizedUSDT:null;
 const verifiedOpen=open&&Number.isFinite(liveOpen)?liveOpen:null;
 const total=authoritativeNet!==null&&(!open||verifiedOpen!==null)?
   authoritativeNet+(open?verifiedOpen:0):null;
 const pretty=n=>Number.isFinite(n)?(n>0?"+":"")+num(n,2)+" USDT":"NOT VERIFIED";
 const tile=(label,value,help)=>'<div class="chart-coin-dash-kpi"><small>'+html(label)+
  '</small><strong class="'+(value.startsWith("-")?"monitor-red":value.startsWith("+")?"monitor-green":"")+
  '">'+html(value)+'</strong><span>'+html(help)+'</span></div>';
 kpis.innerHTML=tile(kind+" · TOTAL REALIZED P&L",pretty(authoritativeNet),
    "Saved cumulative paper equity minus initial capital")+
  tile(kind+" · CLOSED TRADES",Number.isInteger(count)?String(count):"NOT VERIFIED",
    "Completed saved paper trades · no open trades counted")+
  tile(kind+" · OPEN P&L",open?(verifiedOpen!==null?pretty(verifiedOpen):"NOT PRICED"):"NO OPEN TRADE",
    "Fresh indicative exit quote only · never realized")+
  tile(kind+" · REALIZED + OPEN",pretty(total),
    "Estimated combined amount · not brokerage equity");
 const item=essentialTrades.get(c);
 if(item&&Date.now()-item.at<45000){
  const trades=item.trades.slice(-3).reverse();
  rows.innerHTML=trades.length?trades.map(t=>
   '<div class="chart-coin-recent-row"><div><strong>'+html(t.side??"—")+
   ' · '+html(essentialTime(t.exitTime))+'</strong><small>Entry '+
   html(px(t.entryPrice))+' → Exit '+html(px(t.exitPrice))+' · '+
   html(t.reason??"EXIT")+'</small></div><strong class="chart-coin-recent-pnl '+
   (t.netPnl<0?"monitor-red":"monitor-green")+'">'+html(pretty(t.netPnl))+
   '</strong></div>').join(""):
   '<p class="chart-coin-no-exits">No saved completed '+html(kind)+
   ' exits for '+html(c)+'. Open P&L remains separate.</p>';
 }else if((dedicated||metal)&&Number.isInteger(count)&&count===0){
  rows.innerHTML='<p class="chart-coin-no-exits">No completed '+html(kind)+
   ' exits saved for '+html(c)+'. The OHLC historical backtest is separate from forward paper.</p>';
 }else{
  rows.innerHTML='<p class="chart-coin-no-exits">'+(dedicated||metal?
   'Completed exit rows not verified from this separate provider.':
   'Checking '+html(c)+' recorded '+html(kind)+' closed trades…')+'</p>';
 }
 // The original journal is also useful when the independent coin-ledger
 // controller did not load in an older Android tab. Never leave BTC records.
 if(!window.BasitCoinLedger){
  const journal=el("coinLedgerRecordList"),headline=el("coinLedgerUpdated");
  if(headline)headline.textContent=c+" · saved Original paper ledger";
  if(journal){
   const history=item?.trades??[],allRows=history.slice(-50).reverse();
   journal.innerHTML='<p class="coin-ledger-engine-status">'+html(c)+
    ' · '+allRows.length+' latest retained ORIGINAL completed exits · '+
    'saved ledger (no Challenger or backtest trades mixed)</p>'+
    (allRows.length?'<div class="coin-ledger-table-scroll"><table class="coin-ledger-table">'+
     '<thead><tr><th>Exit UTC</th><th>Side</th><th>Entry</th><th>Exit</th>'+
     '<th>Net USDT</th><th>Reason</th></tr></thead><tbody>'+
     allRows.map(t=>'<tr><td>'+html(essentialTime(t.exitTime))+'</td><td>'+
      html(t.side??"—")+'</td><td>'+html(px(t.entryPrice))+'</td><td>'+
      html(px(t.exitPrice))+'</td><td>'+html(pretty(t.netPnl))+'</td><td>'+
      html(t.reason??"EXIT")+'</td></tr>').join("")+'</tbody></table></div>':
     '<p class="monitor-empty">'+(item?'No saved completed Original trade exits.':
      'Checking saved Original trade rows; realized total above comes from saved equity.')+'</p>');
  }
 }
 // Only fetch the direct saved-book fallback if the complete selected-coin
 // ledger controller is absent. Competing requests can overwrite accurate
 // Original headings and display a false error after coin switching.
 if(!window.BasitCoinLedger&&!dedicated&&!metal&&!essentialInFlight.has(c)&&(!item||Date.now()-item.at>15000)){
  const selected=c;
  const task=request("/api/paper/"+selected).then(d=>{
   if(d?.ledger?.coin!==selected||!Array.isArray(d.ledger.trades))
    throw Error("Wrong-coin saved paper records");
   essentialTrades.set(selected,{at:Date.now(),trades:d.ledger.trades});
  }).catch(e=>{
   if(coin===selected&&status)
    status.textContent="Saved equity verified · closed-row fetch: "+String(e?.message??e).slice(0,75);
  }).finally(()=>{
   essentialInFlight.delete(selected);
   if(coin===selected)renderEssentialCoinLedger();
  });
  essentialInFlight.set(selected,task);
 }
}
async function selectCoin(next){
  if(!COINS.includes(next))return;
  coin=next;if(model)model._fullResearch=null;
  for(const id of ["mainCoin","crumbCoin"])el(id).textContent=coin;
  // The user's chart screenshot exposed DOGE candles above a BTC trade
  // journal. Update the saved paper ledger IMMEDIATELY when a coin changes,
  // before rendering the heavier research panels. No other coin's results
  // may remain visible while this coin's independent history is loading.
  window.BasitCoinLedger?.setCoin(coin,model);
  renderEssentialCoinLedger();renderOriginalScannerStatus();renderOriginalExitResearch();renderStrictShortCanary();
  window.BasitTradeChart?.setCoin(coin);
  renderCoins();renderProfile();renderResearch();renderPaper();renderCoinEvidence();
  if(savedClosedHistory)renderSavedClosedHistory();
  if(coin==="SUI")void loadSuiStrategyHistory();
  if(coin==="NIGHT")void loadNightStrategyHistory();
  if(activeTab==="overview"&&window.matchMedia("(max-width:900px)").matches)
    setMobileTerminalView("chart");
}
let bootstrapRetries=0,bootstrapAuthRequired=false,bootstrapBusy=false;
async function load(){
  if(bootstrapBusy)return;
  bootstrapBusy=true;
  const help=el("authHelp");
  try{model=await request("/api/status");bootstrapRetries=0;bootstrapAuthRequired=false;
    priorOpenTradeKeys=null;priorExitTradeKeys=null;
    activePaperAlert=null;queuedPaperAlerts=[];el("monitorNewTrade")?.classList.add("hidden");
    savedClosedHistory=null;suiStrategyHistory=null;suiHistoryError=null;
    independentFuturesSession++;independentFuturesHistory.clear();independentFuturesInflight.clear();
    window.BasitTradeChart?.setSuiHistory(null);
    window.BasitCoinLedger?.reset?.();
    nightStrategyHistory=null;nightHistoryError=null;
    if(help)help.classList.add("hidden");
    el("serverState").textContent="CONNECTED";el("serverState").style.color="#59ddb5";
    el("scanSchedule").textContent=model.scheduler?.autoPaperScan?
      `Automatic paper scan every ${model.scheduler.intervalMinutes} minute(s). Position table refreshes every 15 seconds while this tab is visible. No live orders.`:
      "Automatic scans are disabled; use manual closed-candle scans to advance paper trades.";
    renderCoins();renderProfile();renderResearch();renderPaper();renderAllCoinOverview();renderAllPaperOverview();renderMonitor();renderMetalsTerminal();renderCoinEvidence();updateWatchlistLive();el("connect").textContent="Connected";
    const firstOpen=model.paperMarks?.positions?.find(p=>p.markStatus==="FRESH_EXECUTABLE_SIDE_ESTIMATE")?.coin
      ??model.paperMarks?.positions?.[0]?.coin??"BTC";
    window.BasitTradeChart?.init(request,COINS,firstOpen,selected=>{
      if(COINS.includes(selected)&&coin!==selected)void selectCoin(selected);
    });
    window.BasitCoinLedger?.init(request,openCoinChartFromTrade,coin,model,selectCoin);
    renderEssentialCoinLedger();
    // Initial chart might prefer an open-position coin different from the old research selector.
    if(coin!==firstOpen&&COINS.includes(firstOpen))void selectCoin(firstOpen);
    void refreshMetals(true);
    void refreshMacroContext(true);
  }catch(e){
    const error=String(e?.message||"");
    const signInRequired=/auth|token|401|403|unauthorized|sign in/i.test(error);
    bootstrapAuthRequired=signInRequired;
    el("serverState").textContent=signInRequired?"SIGN IN":"RECONNECTING";
    el("serverState").style.color="#f7b95e";
    if(help)help.classList.toggle("hidden",!signInRequired);
    model=null;independentFuturesSession++;independentFuturesHistory.clear();
    independentFuturesInflight.clear();window.BasitCoinLedger?.reset?.();renderMonitor();
    if(!signInRequired){
      const status=el("monitorUpdated");
      if(status)status.textContent="Paper service is restarting or unavailable. Retrying read-only connection; your saved paper trades are not changed.";
      if(bootstrapRetries<3){
        bootstrapRetries++;
        setTimeout(()=>{if(!model&&!document.hidden&&!bootstrapAuthRequired)void load();},8000);
      }
    }
  }finally{bootstrapBusy=false;}
}
let fastPaperBusy=false;
 // Fast READ-ONLY price refresh, without refreshing expensive 4-second audits.
 // Do not widen the 1.5-second quote-age requirement or alter saved trades.
 let quoteRefreshBusy=false;
 function repaintQuoteSurfaces(){
  if(!model)return;
  renderMonitor();updateWatchlistLive();
  window.BasitCoinLedger?.updatePriceMarks?.(model);
  window.BasitTradeChart?.updateLiveQuote(model.paperMarks,model.marketQuotes,model.metals,
   model.suiFactorCanary,model.nightFactorPaper);
 }
 async function refreshQuoteMarks(){
  if(quoteRefreshBusy||!model||document.hidden||
     (activeTab!=="overview"&&activeTab!=="paper"))return;
  quoteRefreshBusy=true;
  try{
   const quotes=await request("/api/paper/unrealized");
   const at=Date.parse(quotes?.at??""),previous=Date.parse(model?.paperMarks?.at??"");
   if(!model||quotes?.mode!=="READ_ONLY_FORWARD_SPOT_MARK_TO_MARKET"||
      quotes.paperOnly!==true||quotes.liveOrders!==false||
      !Array.isArray(quotes.positions)||!Number.isFinite(at)||
      at>Date.now()+1000||Date.now()-at>3500||
      (Number.isFinite(previous)&&at<=previous)){repaintQuoteSurfaces();return;}
   model.paperMarks=quotes;
   if(quotes.marketQuotes?.mode==="READ_ONLY_SPOT_BEST_BID_ASK"&&
      quotes.marketQuotes.liveOrders===false)model.marketQuotes=quotes.marketQuotes;
   repaintQuoteSurfaces();
  }catch{
   // Expire obsolete marks on failure instead of showing cached profit as live.
   repaintQuoteSurfaces();
  }finally{quoteRefreshBusy=false;}
 }

let lastFastDataAt=null;
async function refreshPaperFast(manual=false){
  if(fastPaperBusy||!model||(!manual&&document.hidden)||(!manual&&activeTab!=="overview"&&activeTab!=="paper"))return;
  fastPaperBusy=true;
  try{
    const data=await request("/api/paper/live-ticker");
    if(data?.mode!=="PAPER_ONLY_LIVE_SNAPSHOT"||data.liveOrders!==false||
       !Array.isArray(data.paperMarks?.positions)||!data.systemAudit)throw Error("Invalid live paper data");
    const receivedAt=Date.parse(data.at);
    if(!Number.isFinite(receivedAt)||!isFreshObservedTime(receivedAt))
      throw Error("Market snapshot timestamp invalid or expired");
    if(lastFastDataAt&&receivedAt<lastFastDataAt)throw Error("Older live snapshot ignored");
    lastFastDataAt=receivedAt;
    // A slower full audit must not replace a newer quote-only result.
    const nextAt=Date.parse(data.paperMarks?.at??"");
    const currentAt=Date.parse(model.paperMarks?.at??"");
    if(Number.isFinite(nextAt)&&(!Number.isFinite(currentAt)||nextAt>=currentAt)){
     model.paperMarks=data.paperMarks;
     model.marketQuotes=data.marketQuotes??null;
    }
    model.systemAudit=data.systemAudit;
    model.riskRadar=data.riskRadar??null;
    model.originalRiskGuards=data.originalRiskGuards??model.originalRiskGuards;
    model.originalPortfolioLossDefense=data.originalPortfolioLossDefense??model.originalPortfolioLossDefense;
    model.originalDirectionalLossDefense=data.originalDirectionalLossDefense??model.originalDirectionalLossDefense;
    model.lossDiagnostics=data.lossDiagnostics??model.lossDiagnostics;
    model.originalPerformanceDrift=data.originalPerformanceDrift??
      model.originalPerformanceDrift;
    model.selectiveReversalV3=data.selectiveReversalV3??model.selectiveReversalV3;
    model.shortRegimePaper=data.shortRegimePaper??model.shortRegimePaper;
    model.shortRegimeHistorical=data.shortRegimeHistorical??model.shortRegimeHistorical;
    model.stopGateAudit=data.stopGateAudit;
    model.suiFactorCanary=data.suiFactorCanary??model.suiFactorCanary;
    model.suiStrategyRouting=data.suiStrategyRouting??model.suiStrategyRouting;
    model.nightFactorPaper=data.nightFactorPaper??model.nightFactorPaper;
    model.nightStrategyRouting=data.nightStrategyRouting??model.nightStrategyRouting;
    model.pendingEntryGates=data.pendingEntryGates??[];
     model.originalEntryRanking=data.originalEntryRanking??null;
     model.challengerEntryRanking=data.challengerEntryRanking??null;
    model.originalEntryGateObservations=data.originalEntryGateObservations??
       model.originalEntryGateObservations;
    model.originalEntryGateObservations=data.originalEntryGateObservations??model.originalEntryGateObservations;
    if(Number.isFinite(data.baselineRealizedNet))model._baselineRealizedNet=data.baselineRealizedNet;
    renderMonitor();
    updateWatchlistLive();
    void syncSavedClosedHistory();renderCoinEvidence();
    window.BasitCoinLedger?.update(model);
    renderEssentialCoinLedger();
    window.BasitTradeChart?.updateLiveQuote(model.paperMarks,model.marketQuotes,model.metals,model.suiFactorCanary,model.nightFactorPaper);
    el("monitorRefresh").title="Freshest received quote snapshot: "+new Date(data.at).toLocaleTimeString();
    el("serverState").textContent="CONNECTED";
  }catch(e){
    // Re-evaluate cached quote age even without a successful HTTP response.
    // Do not keep displaying expired cached unrealized profit as CURRENT.
    renderMonitor();updateWatchlistLive();
    window.BasitCoinLedger?.update(model);
    window.BasitTradeChart?.updateLiveQuote(model?.paperMarks,model?.marketQuotes,model?.metals,model?.suiFactorCanary,model?.nightFactorPaper);
    const update=el("monitorUpdated");if(update)update.textContent=
       "Live price update failed: "+String(e?.message||e).slice(0,110)+
       ". Cached position P&L expires after 45 seconds; use Refresh now.";
    el("monitorStatus").textContent="PRICE UPDATE ERROR";
    el("monitorStatus").className="monitor-state monitor-state-danger";
  }finally{fastPaperBusy=false;}
}
async function refreshPaper(manual=false){
  if(paperRefreshBusy||(!manual&&activeTab!=="paper"&&activeTab!=="overview"&&activeTab!=="research")||(!manual&&document.hidden)||!model)return;
  paperRefreshBusy=true;
  try{
    const latest=await request("/api/status");
    // Status and 4-second live quote requests can finish out of order.
    // Preserve whichever SERVER snapshot has the newest quote timestamp.
    const incomingMarkAt=Date.parse(latest.paperMarks?.at??"");
    const existingMarkAt=Date.parse(model.paperMarks?.at??"");
    const acceptQuoteUpdate=!Number.isFinite(existingMarkAt)||
      (Number.isFinite(incomingMarkAt)&&incomingMarkAt>=existingMarkAt);
    model.paper=latest.paper;model.performance=latest.performance??{};
    model.realtimeLeadLag=latest.realtimeLeadLag;
    model.forwardChallengers=latest.forwardChallengers;
    model.shortRegimePaper=latest.shortRegimePaper??model.shortRegimePaper;
    model.shortRegimeHistorical=latest.shortRegimeHistorical??model.shortRegimeHistorical;
    model.strategyHealth=latest.strategyHealth;
    model.signalFrequency=latest.signalFrequency??model.signalFrequency;
    model.originalPerformanceDrift=latest.originalPerformanceDrift??
      model.originalPerformanceDrift;
    model.originalEntryGateObservations=latest.originalEntryGateObservations??
      model.originalEntryGateObservations;
    model.btcResearchPilot=latest.btcResearchPilot??model.btcResearchPilot;
    model.suiFactorCanary=latest.suiFactorCanary??model.suiFactorCanary;
    model.nightFactorPaper=latest.nightFactorPaper??model.nightFactorPaper;
    model.nightStrategyRouting=latest.nightStrategyRouting??model.nightStrategyRouting;
    model.restQuoteFreshnessStudy=latest.restQuoteFreshnessStudy;
    model.originalRiskGuards=latest.originalRiskGuards??model.originalRiskGuards;
    model.originalPortfolioLossDefense=latest.originalPortfolioLossDefense??model.originalPortfolioLossDefense;
    model.originalDirectionalLossDefense=latest.originalDirectionalLossDefense??model.originalDirectionalLossDefense;
    model.originalEntryRanking=latest.originalEntryRanking??model.originalEntryRanking;
    model.challengerEntryRanking=latest.challengerEntryRanking??model.challengerEntryRanking;
    model.scheduler=latest.scheduler;
    if(acceptQuoteUpdate){
      model.lossDiagnostics=latest.lossDiagnostics;model.systemAudit=latest.systemAudit;
      model.riskRadar=latest.riskRadar;model.stopGateAudit=latest.stopGateAudit;
      model.paperMarks=latest.paperMarks;model.marketQuotes=latest.marketQuotes;
      model.pendingEntryGates=latest.pendingEntryGates??[];
    }
    el("serverState").textContent="CONNECTED";
    renderAllPaperOverview();renderPaper();renderMonitor();renderStrategyHealth();renderCoinEvidence();updateWatchlistLive();
    window.BasitCoinLedger?.update(model);
    renderEssentialCoinLedger();
    void window.BasitCoinLedger?.refresh();
    window.BasitTradeChart?.updateLiveQuote(model.paperMarks,model.marketQuotes,model.metals,model.suiFactorCanary,model.nightFactorPaper);
  }catch(e){el("serverState").textContent="REFRESH ERROR";el("monitorStatus").textContent="REFRESH ERROR";}
  finally{paperRefreshBusy=false;}
}

async function watchJob(id){
  clearInterval(jobTimer);el("jobStatus").classList.remove("hidden");
  const poll=async()=>{
    try{const job=await request(`/api/jobs/${id}`);
      el("jobTitle").textContent=job.kind.startsWith("COMPARE")?"Testing strategy candidates":"Updating paper journal";
      el("jobDetail").textContent=job.progress;
      if(job.status!=="RUNNING"){
        clearInterval(jobTimer);el("jobStatus").classList.add("hidden");
        if(job.status==="ERROR")throw new Error(job.error);
        const summary=job.result.summary;
        notify(summary?`Batch complete: ${summary.updated??summary.total}/${summary.total} processed; ${summary.errors?.length??0} errors.`:
          job.kind==="COMPARE"?"Timeframe comparison finished.":"Manual paper scan finished.");
        const wasCoin=job.result.coin;
        await load();if(wasCoin===coin&&job.kind==="COMPARE"){model._fullResearch=job.result;renderResearch();}
      }
    }catch(e){clearInterval(jobTimer);el("jobStatus").classList.add("hidden");notify(e.message,true);}
  };
  await poll();if(!el("jobStatus").classList.contains("hidden"))jobTimer=setInterval(poll,1700);
}

function configureSignedInPortal(){
 if(!PORTAL_SESSION_DESK)return;
 // The server checks an HttpOnly signed session and forwards approved requests.
 // Never ask for a separate ADMIN_TOKEN or put the backend secret in the DOM.
 document.querySelector(".advanced-access")?.classList.add("hidden");
 const loginLink=document.querySelector(".portal-link");
 // One signed-in terminal. Never offer the superseded Classic interface.
 loginLink?.remove();
 const actions=document.querySelector(".top-actions");
 if(!actions)return;
 const badge=document.createElement("span");
 badge.className="portal-session-label";
 badge.textContent="SIGNED IN · PAPER ONLY";
 const logout=document.createElement("button");
 logout.type="button";logout.className="btn subtle";logout.textContent="Sign out";
 logout.addEventListener("click",async()=>{
  logout.disabled=true;
  try{
   const r=await fetch("/auth/logout",{method:"POST",credentials:"same-origin",
     headers:{"X-Basit-UI":"1","Accept":"application/json"}});
   if(!r.ok)throw Error("Cannot end your session; retry");
   location.assign("/");
  }catch(err){logout.disabled=false;notify(String(err?.message||err),true);}
 });
 actions.append(badge,logout);
}
document.addEventListener("DOMContentLoaded",()=>{
  configureSignedInPortal();
  // Keep research token in session memory; do not place a saved token back into the DOM.
  el("token").value="";
  el("connect").addEventListener("click",()=>{
    const typed=el("token").value.trim();
    if(typed)sessionStorage.setItem("basitAdminToken",typed);
    el("token").value="";
    load();
  });
  const chartEl=el("terminalChart"),full=el("chartExpand"),activity=el("chartActivityToggle");
  const exitFullscreen=()=>{
    chartEl.classList.remove("chart-maximized");
    document.body.classList.remove("chart-overlay-open");
    full.textContent="Full screen";
    full.setAttribute("aria-pressed","false");
  };
  full.addEventListener("click",()=>{
    const expanded=chartEl.classList.toggle("chart-maximized");
    document.body.classList.toggle("chart-overlay-open",expanded);
    full.textContent=expanded?"Exit full screen":"Full screen";
    full.setAttribute("aria-pressed",String(expanded));
    requestAnimationFrame(()=>window.BasitTradeChart?.refresh(true));
  });
  activity.addEventListener("click",()=>{
    const active=chartEl.classList.toggle("chart-activity-open");
    activity.textContent=active?"Hide trade details":"Trade details";
    activity.setAttribute("aria-pressed",String(active));
  });
  document.addEventListener("keydown",e=>{
    if(e.key==="Escape"&&chartEl.classList.contains("chart-maximized"))exitFullscreen();
  });
  for(const button of document.querySelectorAll(".terminal-side-tab")){
    button.addEventListener("click",()=>setTerminalSide(button.dataset.sideView));
  }
  for(const button of document.querySelectorAll(".mobile-terminal-nav [data-terminal-view]")){
    button.addEventListener("click",()=>{setTab("overview");setMobileTerminalView(button.dataset.terminalView);});
  }
  el("originalCompareExits")?.addEventListener("click",()=>void loadOriginalExitComparison());
  el("originalShowOpen")?.addEventListener("click",()=>{
    setTab("overview");setTerminalSide("positions");
    el("monitorEngine").value="baseline";el("monitorSide").value="all";
    el("monitorCoinSearch").value="";renderMonitor();
    if(window.matchMedia("(max-width:900px)").matches)
      setMobileTerminalView("positions");
    else el("terminalRight")?.scrollIntoView({block:"nearest",behavior:"smooth"});
  });
  setTerminalSide("positions");
  setMobileTerminalView("chart");
  for(const id of ["monitorEngine","monitorSide","monitorSort"])
    el(id).addEventListener("change",renderMonitor);
  el("monitorCoinSearch").addEventListener("input",renderMonitor);
  el("signalAuditFilter")?.addEventListener("change",renderSignalFrequencyAudit);
  el("signalAuditSearch")?.addEventListener("input",renderSignalFrequencyAudit);
  el("monitorResetFilters").addEventListener("click",()=>{
    el("monitorEngine").value="all";el("monitorSide").value="all";
    el("monitorSort").value="attention";el("monitorCoinSearch").value="";
    renderMonitor();
  });
  el("monitorOpenJournal").addEventListener("click",()=>setTab("paper"));
  el("monitorNewTradeDismiss").addEventListener("click",acknowledgePaperAlert);
  el("monitorNewTradeChart").addEventListener("click",()=>{
    if(!activePaperAlert)return;
    const at=paperAlertTimestamp(activePaperAlert.at);
    openCoinChartFromTrade(activePaperAlert.coin,at);
    acknowledgePaperAlert();
  });
  el("monitorAllClosed").addEventListener("click",async()=>{
    const host=el("monitorAllClosedList"),button=el("monitorAllClosed");
    if(!host.classList.contains("hidden")){host.classList.add("hidden");button.textContent="View all saved closed trades";return;}
    button.disabled=true;button.textContent="Loading saved exits...";
    try{
      const history=await request("/api/paper/all-trades");
      if(history.mode!=="READ_ONLY_COMPLETE_SAVED_PAPER_EXIT_HISTORY"||!Array.isArray(history.trades))throw Error("Invalid trade history");
      savedClosedHistory=history;lastHistorySyncAt=Date.now();renderSavedClosedHistory();
      host.classList.remove("hidden");button.textContent="Hide saved closed trades";
      void loadSuiStrategyHistory();
      if(coin==="NIGHT")void loadNightStrategyHistory();
    }catch(err){notify("Could not load saved trade history: "+err.message,true);
      button.textContent="View all saved closed trades";}
    finally{button.disabled=false;}
  });
  el("monitorRefresh").addEventListener("click",async()=>{
    if(!model)return load();
    const b=el("monitorRefresh");b.disabled=true;b.textContent="Refreshing...";
    try{await Promise.all([refreshPaper(true),window.BasitTradeChart?.refresh(true)]);await refreshPaperFast(true);}
    finally{b.disabled=false;b.textContent="Refresh now";}
  });
  el("coinSearch").addEventListener("input",renderCoins);
  el("healthSearch")?.addEventListener("input",renderStrategyHealth);
  document.querySelectorAll(".tab").forEach(x=>x.addEventListener("click",()=>setTab(x.dataset.tab)));
  el("runCompare").addEventListener("click",async()=>{
    el("runCompare").disabled=true;
    try{const response=await request("/api/research/compare","POST",{coin,days:Number(el("days").value)});await watchJob(response.jobId);}
    catch(e){notify(e.message,true);}finally{el("runCompare").disabled=false;}
  });
  el("runAllResearch").addEventListener("click",async()=>{
    if(!confirm("Run a real-data, 60-day 64-candidate audit for all 28 supported coins? This is paper research only and may take several minutes."))return;
    el("runAllResearch").disabled=true;
    try{const response=await request("/api/research/all","POST",{days:60,acknowledgePaperOnly:true});await watchJob(response.jobId);}
    catch(e){notify(e.message,true);}finally{el("runAllResearch").disabled=false;}
  });
  el("profileForm").addEventListener("submit",async ev=>{
    ev.preventDefault();const p=model.profiles[coin];
    const updated={...p,enabled:el("enabled").checked};
    for(const key of ["timeframe","strategy","direction","exitMode","comment"])updated[key]=el(key).value;
    for(const key of ["riskPct","maxExposurePct","stopAtr","targetAtr","maxHoldingBars","trailAtr","trailActivateR"])updated[key]=Number(el(key).value);
    delete updated.coin;delete updated.symbol;
    try{const d=await request(`/api/coins/${coin}`,"PATCH",updated);model.profiles[coin]=d.profile;renderCoins();renderProfile();notify(`Settings for ${coin} saved. Other coins untouched.`);}catch(e){notify(e.message,true);}
  });
  el("exportPine").addEventListener("click",async()=>{
    try{const result=await request(`/api/pine/${coin}`);
      const link=document.createElement("a");const objectUrl=URL.createObjectURL(new Blob([result.source],{type:"text/plain;charset=utf-8"}));
      link.href=objectUrl;link.download=result.filename;document.body.append(link);link.click();link.remove();URL.revokeObjectURL(objectUrl);
      notify("Exported an UNVERIFIED TradingView draft. Compile and reconcile the trade list on TradingView before trusting it.");
    }catch(e){notify(e.message,true);}
  });
  el("scanPaper").addEventListener("click",async()=>{
    el("scanPaper").disabled=true;
    try{const response=await request("/api/paper/scan","POST",{coin});await watchJob(response.jobId);}
    catch(e){notify(e.message,true);}finally{el("scanPaper").disabled=false;}
  });
  el("scanAllPaper").addEventListener("click",async()=>{
    if(!confirm("Start or advance paper-only ledgers for all enabled crypto coins? The first scan begins at the latest closed bar; no retroactive fills."))return;
    el("scanAllPaper").disabled=true;
    try{const response=await request("/api/paper/scan-all","POST",{acknowledgePaperOnly:true});await watchJob(response.jobId);}
    catch(e){notify(e.message,true);}finally{el("scanAllPaper").disabled=false;}
  });
  load();
  setInterval(refreshPaper,15000);
  setInterval(refreshMetals,15000);
  setInterval(refreshMacroContext,300000);
  setInterval(refreshPaperFast,4000);
  setInterval(refreshQuoteMarks,1200);
  setInterval(()=>window.BasitTradeChart?.refresh(),12000);
  document.addEventListener("visibilitychange",()=>{
    if(document.hidden)return;
    if(!model){
      if(!bootstrapAuthRequired)void load();
      return;
    }
    // A tab returning from the background must expire cached quote labels
    // immediately, before the next successful provider update.
    renderMonitor();renderMetalsTerminal();updateWatchlistLive();
    window.BasitTradeChart?.updateLiveQuote(model.paperMarks,model.marketQuotes,model.metals,model.suiFactorCanary,model.nightFactorPaper);
    void refreshPaperFast(true);void refreshQuoteMarks();
    void refreshMetals(true);void refreshMacroContext(true);
    window.BasitTradeChart?.refresh(true);
  });
});
