"use strict";
(()=>{
 const $=id=>document.getElementById(id);
 const finite=n=>typeof n==="number"&&Number.isFinite(n);
 const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const fmt=(v,d=2)=>finite(v)?v.toLocaleString("en-US",{minimumFractionDigits:d,maximumFractionDigits:d}):"—";
 const money=(v,d=2)=>finite(v)?fmt(v,d)+" USDT":"—";
 const price=v=>finite(v)?fmt(v,Math.abs(v)<1?7:Math.abs(v)<100?5:3):"—";
 const signed=(v,d=4)=>finite(v)?(v>0?"+":"")+fmt(v,d):"—";
 const sign=v=>!finite(v)?"":v>0?"positive":v<0?"negative":"";
 const riyadh=v=>{const d=new Date(v);return Number.isFinite(d.getTime())?d.toLocaleString("en-GB",{timeZone:"Asia/Riyadh",day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit"})+" Riyadh":"—";};
 const state={token:sessionStorage.getItem("basitAdminToken")||"",wallet:null,busy:false,timer:null,lastAsOf:0};
 function auth(message=""){
  clearInterval(state.timer);state.timer=null;
  $("dashboard").hidden=true;$("authGate").hidden=false;$("logoutButton").hidden=true;
  $("connectionStatus").textContent="● SIGN IN REQUIRED";$("connectionStatus").className="status-pill bad";
  $("authError").textContent=message;
 }
 function show(){ $("authGate").hidden=true;$("dashboard").hidden=false;$("logoutButton").hidden=false; }
 function metric(id,value,cls=""){const el=$(id);if(!el)return;el.textContent=value;el.classList.remove("positive","negative");if(cls)el.classList.add(cls);}
 function renderPosition(p){
  const parts=(p.scoreBreakdown??[]).map(x=>'<div class="score-part"><span>'+esc(x.key.replaceAll("_"," "))+'</span><b class="'+(x.passed?"positive":"muted")+'">'+(x.passed?"+"+esc(x.points):"—")+'</b></div>').join("");
  const fresh=p.markStatus==="FRESH_SPOT_TOP_OF_BOOK_INDICATIVE"&&finite(p.unrealizedNetPnlUSDT);
  return '<article class="trade-card">'+
   '<div class="trade-head"><div><div class="coin-title">'+esc(p.coin)+'/USDT <span class="side '+(p.side==="LONG"?"long":"short")+'">'+esc(p.side)+'</span></div><small>V4 · '+esc(p.sourcePolicy??"REGIME PULLBACK SWEEP")+'</small></div>'+
   '<div class="leverage-tag">'+esc(p.leverage)+'×</div></div>'+
   '<div class="quality"><div><small>SETUP QUALITY · NOT WIN PROBABILITY</small><b>'+esc(p.confluenceScore)+'/100</b></div><div class="quality-track"><span style="width:'+Math.max(0,Math.min(100,Number(p.confluenceScore)||0))+'%"></span></div></div>'+
   '<div class="trade-levels"><div><small>ENTRY</small><b>'+price(p.entryPrice)+'</b></div><div><small>STOP</small><b class="negative">'+price(p.stopPrice)+'</b></div><div><small>TAKE PROFIT · 2R</small><b class="positive">'+price(p.targetPrice)+'</b></div></div>'+
   '<div class="trade-stats"><div><small>MARGIN</small><b>'+money(p.marginUSDT)+'</b></div><div><small>NOTIONAL</small><b>'+money(p.notionalUSDT)+'</b></div><div><small>STOP RISK</small><b>'+fmt(p.plannedStopRiskPctOfMargin,2)+'% margin</b></div><div><small>LIVE NET P&amp;L</small><b class="'+(fresh?sign(p.unrealizedNetPnlUSDT):"muted")+'">'+(fresh?money(p.unrealizedNetPnlUSDT,4):"NOT PRICED")+'</b></div></div>'+
   '<details class="evidence"><summary>Why this setup qualified · '+esc(p.confluenceScore)+'/100</summary><div class="score-breakdown">'+parts+'</div><p>5m flow Δ '+signed(p.flow5m?.deltaPct,1)+'% · 15m flow Δ '+signed(p.flow15m?.deltaPct,1)+'% · 60m '+(p.flow60m?"aligned":"not counted")+'</p></details>'+
   '<div class="trade-foot"><span>'+esc(p.breakEvenArmed?"BREAK-EVEN ARMED":"STOP PROTECTION ACTIVE")+'</span><span>Opened '+riyadh(p.entryAt)+'</span></div>'+
  '</article>';
 }
 function render(){
  const w=state.wallet;if(!w)return;
  metric("equityValue",w.marginCoverageComplete?money(w.equityUSDT):"WAITING FOR FRESH MARKS");
  $("equityMeta").textContent=w.marginCoverageComplete?"Cash balance plus live net P&L":"Equity hidden until every open position has a fresh Spot mark";
  metric("freeMargin",money(w.freeMarginUSDT));
  metric("marginUsed",money(w.marginUsedUSDT));
  $("marginMeta").textContent=w.open+" open · separate wallet allocation";
  metric("realizedPnl",money(w.realizedNetPnlUSDT,4),sign(w.realizedNetPnlUSDT));
  metric("floatingPnl",w.marginCoverageComplete?money(w.unrealizedNetPnlUSDT,4):"NOT PRICED",
   w.marginCoverageComplete?sign(w.unrealizedNetPnlUSDT):"");
  $("floatingMeta").textContent=w.marginCoverageComplete?"Fresh bid/ask mark · modeled fees included":"One or more quotes stale or unavailable";
  $("startingBalance").textContent=money(w.initialBalanceUSDT);
  $("closedCount").textContent=fmt(w.closedCount,0);
  $("winRate").textContent=finite(w.winRatePct)?fmt(w.winRatePct,1)+"%":"—";
  $("profitFactor").textContent=w.profitFactor==="INF"?"∞":finite(w.profitFactor)?fmt(w.profitFactor,2):"—";
  $("drawdown").textContent=money(w.maxClosedDrawdownUSDT,4);
  $("openCount").textContent=w.open+" OPEN";
  $("historyCount").textContent=w.closedCount+" CLOSED";
  $("deniedCount").textContent=w.deniedCount+" GATES";
  $("openGrid").innerHTML=w.positions.length?w.positions.map(renderPosition).join(''):
   '<div class="empty-state">No qualifying V4 position yet.<br>Waiting for a new V4 trade with aligned 5m / 15m Spot flow and executable depth.</div>';
  const rows=[...(w.closed??[])].slice().reverse().slice(0,100);
  $("closedRows").innerHTML=rows.length?rows.map(t=>'<tr><td><b>'+esc(t.coin)+'</b><small class="table-sub '+(t.side==="LONG"?"positive":"negative")+'">'+esc(t.side)+'</small></td>'+
   '<td>'+esc(t.confluenceScore??"—")+'/100</td><td>'+esc(t.leverage)+'×</td><td>'+money(t.marginUSDT)+'</td>'+
   '<td>'+price(t.entryPrice)+' <span class="muted">→</span> '+price(t.exitPrice)+'</td>'+
   '<td class="'+sign(t.netPnlUSDT)+'">'+money(t.netPnlUSDT,4)+'</td>'+
   '<td class="'+sign(t.returnOnMarginPct)+'">'+signed(t.returnOnMarginPct,2)+'%</td>'+
   '<td>'+esc(String(t.exitReason??"UNKNOWN").replaceAll("_"," "))+'<small class="table-sub">'+riyadh(t.exitAt)+'</small></td></tr>').join(''):
   '<tr><td colspan="8" class="empty-row">No closed trades yet. The new wallet starts a clean forward-only record.</td></tr>';
  const denied=(w.denied??[]).slice(0,30);
  $("deniedGrid").innerHTML=denied.length?denied.map(d=>{
   const detail=d.details??{};
   const sub=[detail.flowStatus,detail.fiveMinute&&"5m "+detail.fiveMinute,detail.fifteenMinute&&"15m "+detail.fifteenMinute,
    finite(detail.quoteAgeMs)&&"Quote age "+fmt(detail.quoteAgeMs,0)+"ms",
    finite(detail.effectiveStopPct)&&"Stop cost "+fmt(detail.effectiveStopPct,2)+"%"].filter(Boolean).join(" · ");
   return '<article class="denied-card"><div><b>'+esc(d.coin)+'</b><span>'+esc(String(d.reason).replaceAll("_"," "))+'</span></div><small>'+esc(sub||"Waiting for the next valid quote / flow update")+'</small><time>'+riyadh(d.at)+'</time></article>';
  }).join(''):'<div class="empty-state">No rejected new V4 entries recorded yet.</div>';
  $("dataStamp").textContent="Updated "+riyadh(w.asOf)+" · wallet opened "+riyadh(w.startedAt)+" · "+w.positions.length+" open / "+w.closedCount+" closed · paper-only";
 }
 async function load(){
  if(!state.token||state.busy)return;
  state.busy=true;
  try{
   const response=await fetch("/api/paper/v4/high-conviction-leverage",{
    method:"GET",credentials:"same-origin",cache:"no-store",
    headers:{Accept:"application/json",Authorization:"Bearer "+state.token}
   });
   const payload=await response.json().catch(()=>({error:"Invalid server response"}));
   if(response.status===401||response.status===403){
    sessionStorage.removeItem("basitAdminToken");state.token="";state.wallet=null;
    auth("Access key not accepted. Use the ADMIN_TOKEN from this Railway service.");return;
   }
   if(!response.ok)throw Error("HTTP "+response.status+": "+(payload.error||"Wallet unavailable"));
   const w=payload.wallet;
   if(payload.mode!=="V4_HIGH_CONVICTION_LEVERAGE_PAGE"||
    payload.executionMode!=="PAPER_ONLY"||payload.paperOnly!==true||payload.realOrders!==false||
    payload.liveExecutionEnabled!==false||payload.futuresDataUsed!==false||
    !w||w.mode!=="V4_HIGH_CONVICTION_LEVERAGE_WALLET"||w.executionMode!=="PAPER_ONLY"||
    w.paperOnly!==true||w.realOrders!==false||w.liveExecutionEnabled!==false||
    w.spotOnly!==true||w.calibratedWinProbability!==false||
    !Array.isArray(w.positions)||!Array.isArray(w.closed)||!Array.isArray(w.denied))
    throw Error("Wallet response failed paper-only safety validation.");
   const asOf=Date.parse(w.asOf||"");
   if(!Number.isFinite(asOf)||asOf>Date.now()+1000)throw Error("Invalid or future-dated wallet snapshot.");
   if(asOf<state.lastAsOf)return;
   state.lastAsOf=asOf;state.wallet=w;show();render();
   $("connectionStatus").textContent="● WALLET CONNECTED · PAPER";$("connectionStatus").className="status-pill good";
  }catch(error){
   $("connectionStatus").textContent="● DATA UNAVAILABLE";$("connectionStatus").className="status-pill bad";
   if(!state.wallet&&!$("authGate").hidden)$("authError").textContent=String(error?.message??error);
   else $("dataStamp").textContent="Refresh failed; last snapshot may be out of date: "+String(error?.message??error).slice(0,130);
  }finally{state.busy=false;}
 }
 function startPolling(){clearInterval(state.timer);void load();state.timer=setInterval(()=>void load(),4000);}
 $("authForm").addEventListener("submit",e=>{
  e.preventDefault();const token=$("adminToken").value.trim();
  if(token.length<32){$("authError").textContent="The access key is incomplete.";return;}
  state.token=token;sessionStorage.setItem("basitAdminToken",token);
  $("authError").textContent="";startPolling();
 });
 $("refreshButton").addEventListener("click",()=>void load());
 $("logoutButton").addEventListener("click",()=>{
  sessionStorage.removeItem("basitAdminToken");state.token="";state.wallet=null;state.lastAsOf=0;auth();
 });
 if(state.token)startPolling();else auth();
})();
