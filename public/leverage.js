"use strict";
(() => {
 const $=id=>document.getElementById(id);
 const esc=value=>String(value??"").replace(/[&<>"']/g,c=>({
  "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
 }[c]));
 const finite=value=>typeof value==="number"&&Number.isFinite(value);
 const fmt=(value,d=2)=>finite(value)?value.toLocaleString("en-US",{
  minimumFractionDigits:d,maximumFractionDigits:d
 }):"—";
 const money=(value,d=4)=>finite(value)?fmt(value,d)+" USDT":"—";
 const price=value=>finite(value)?fmt(value,Math.abs(value)<1?7:Math.abs(value)<100?5:3):"—";
 const signClass=value=>!finite(value)?"":value>0?"positive":value<0?"negative":"";
 const sideClass=value=>String(value).toUpperCase()==="LONG"?"long":"short";
 const riyadh=value=>{
  const d=new Date(value);
  return Number.isFinite(d.getTime())?d.toLocaleString("en-GB",{
   timeZone:"Asia/Riyadh",day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit",second:"2-digit"
  })+" Riyadh":"—";
 };
 const model={token:sessionStorage.getItem("basitAdminToken")||"",snapshot:null,
  receivedAt:0,busy:false,denied:[],timer:null,lastAsOf:0};
 function showAuth(message=""){
  if(model.timer){clearInterval(model.timer);model.timer=null;}
  $("tradingApp").hidden=true;
  $("authGate").hidden=false;
  $("logoutButton").hidden=true;
  $("connectionStatus").textContent="● SIGN IN REQUIRED";
  $("connectionStatus").className="status-pill bad";
  $("authError").textContent=message;
 }
 function showApp(){
  $("authGate").hidden=true;
  $("tradingApp").hidden=false;
  $("logoutButton").hidden=false;
 }
 function clearPrivate(){
  model.snapshot=null;model.denied=[];model.receivedAt=0;model.lastAsOf=0;
  $("positionGrid").innerHTML='<div class="empty-state">Sign in to load Spot leverage positions.</div>';
  $("closedRows").innerHTML='<tr><td colspan="7">Sign in to view closed leverage simulations.</td></tr>';
  $("deniedPanel").hidden=true;
  $("openCount").textContent="—";$("marginTotal").textContent="—";
  $("notionalTotal").textContent="—";$("livePnl").textContent="—";
  $("markCoverage").textContent="Private data hidden until authenticated.";
 }
 async function loadSnapshot(){
  if(!model.token||model.busy)return;
  model.busy=true;
  try{
   const response=await fetch("/api/paper/v4/leverage",{
    method:"GET",credentials:"same-origin",cache:"no-store",
    headers:{Accept:"application/json",Authorization:"Bearer "+model.token}
   });
   const payload=await response.json().catch(()=>({error:"Invalid server response"}));
   if(response.status===401||response.status===403){
    sessionStorage.removeItem("basitAdminToken");model.token="";
    clearPrivate();showAuth("Access key not accepted. Use the ADMIN_TOKEN from this Railway service.");
    return;
   }
   if(!response.ok)throw Error(payload.error||"Leverage data unavailable (HTTP "+response.status+")");
   if(payload.mode!=="ACTIVE_SPOT_LEVERAGE_TRADING_PAGE"||
     payload.paperOnly!==true||payload.realOrders!==false||
     payload.futuresDataUsed!==false||
     payload.leverage?.mode!=="ACTIVE_SPOT_PRICE_LEVERAGE_OVERLAY"||
     payload.leverage?.spotDataOnly!==true||payload.leverage?.realOrders!==false||
     !Array.isArray(payload.leverage?.positions)||
     !Array.isArray(payload.leverage?.denied)||
     !Array.isArray(payload.leverage?.closed))
    throw Error("Leverage response failed Spot-only safety validation.");
   const asOf=Date.parse(payload.asOf||payload.leverage.asOf||"");
   if(!Number.isFinite(asOf)||asOf>Date.now()+1000)throw Error("Invalid or future-dated Spot snapshot.");
   if(asOf<model.lastAsOf)return;
   model.lastAsOf=asOf;
   model.snapshot=payload.leverage;
   model.receivedAt=Date.now();
   model.denied=payload.leverage.denied;
   showApp();render();
   $("connectionStatus").textContent="● CONNECTED · SPOT ONLY";
   $("connectionStatus").className="status-pill good";
  }catch(error){
   $("connectionStatus").textContent="● DATA UNAVAILABLE";
   $("connectionStatus").className="status-pill bad";
   if(!model.snapshot){
    $("positionGrid").innerHTML='<div class="empty-state">'+esc(error.message)+'</div>';
   }else{
    render(); // Re-age every mark so a failed refresh cannot leave stale P&L on screen.
    $("dataStamp").textContent="Latest fetch failed. Existing snapshot is not current: "+String(error.message).slice(0,140);
   }
  }finally{model.busy=false;}
 }
 function evaluatedMark(position){
  const elapsed=Date.now()-model.receivedAt;
  const age=finite(position.quoteAgeMs)?position.quoteAgeMs+elapsed:Infinity;
  const fresh=position.markStatus==="FRESH_SPOT_TOP_OF_BOOK_INDICATIVE"&&
   age>=0&&age<=Number(model.snapshot?.maximumQuoteAgeMs??1500)&&
   finite(position.indicativeNetPnlUSDT)&&finite(position.spotPrice);
  return {fresh,age,pnl:fresh?position.indicativeNetPnlUSDT:null};
 }
 function card(position){
  const mark=evaluatedMark(position),risk=Number(position.plannedStopRiskPctOfMargin);
  const independent=Number(position.exitPlanVersion)>=2;
  const riskWidth=Math.max(0,Math.min(100,finite(risk)?risk/Number(model.snapshot.marginStopRiskCapPct??35)*100:0));
  const depth=position.topLevelDepthSufficient===true?"TOP DEPTH OK":
   position.exitSideTopDepthQty==null?"DEPTH UNKNOWN":"TOP DEPTH SHORT";
  const entryMode=position.adoptedAtActivation?"ADOPTED AT CURRENT SPOT":"SOURCE SPOT ENTRY";
  const markStatus=mark.fresh?"FRESH · "+fmt(mark.age,0)+" ms":
   String(position.markStatus||"NOT PRICED").replaceAll("_"," ");
  const pnlLabel=mark.fresh?money(mark.pnl):"NOT PRICED";
  const pnlTone=mark.fresh?signClass(mark.pnl):"";
  const exposure=Number(position.notionalUSDT);
  const margin=Number(position.marginUSDT);
  const marginRoe=mark.fresh&&margin>0?mark.pnl/margin*100:null;
  const equityAtMark=mark.fresh&&margin>0?margin+mark.pnl:null;
  const onePctAdverseMarginImpact=Number(position.leverage);
  const stopMove=finite(position.entryPrice)&&finite(position.stopPrice)?
   Math.abs(position.stopPrice-position.entryPrice)/position.entryPrice*100:null;
  const targetMove=finite(position.entryPrice)&&finite(position.targetPrice)?
   Math.abs(position.targetPrice-position.entryPrice)/position.entryPrice*100:null;
  const shownStopDistance=independent&&finite(position.stopDistancePct)?position.stopDistancePct:stopMove;
  const shownTargetDistance=independent&&finite(position.targetDistancePct)?position.targetDistancePct:targetMove;
  const protection=independent?(position.breakEvenArmed?"BREAK-EVEN LOCKED":"LOCKS AT +1R"):
   "LEGACY SOURCE LEVELS";
  return `<article class="position-card">
   <div class="card-head">
    <div>
     <div class="card-title"><strong>${esc(position.coin)}USDT</strong>
      <span class="engine-badge">${esc(position.engine)}</span>
      <span class="side-badge ${sideClass(position.side)}">${esc(position.side)}</span>
     </div>
     <div class="card-sub">${esc(entryMode)} · opened ${esc(riyadh(position.entryAt))}</div>
    </div>
    <div class="leverage-badge">${esc(position.leverage)}×</div>
   </div>
   <div class="mark-row">
    <div><small>SPOT EXIT-SIDE PRICE</small><strong>${price(position.spotPrice)}</strong></div>
    <div class="mark-pnl"><small>${esc(markStatus)}</small><strong class="${pnlTone}">${esc(pnlLabel)}</strong></div>
   </div>
   <div class="stat-grid">
    <div class="stat"><small>Overlay margin</small><b>${money(position.marginUSDT,4)}</b></div>
    <div class="stat"><small>Leveraged notional</small><b>${money(exposure,4)}</b></div>
    <div class="stat"><small>Simulated quantity</small><b>${fmt(position.qty,6)}</b></div>
    <div class="stat"><small>Entry price</small><b>${price(position.entryPrice)}</b></div>
    <div class="stat"><small>Margin ROE · indicative</small><b class="${signClass(marginRoe)}">${finite(marginRoe)?fmt(marginRoe,2)+"%":"NOT PRICED"}</b></div>
    <div class="stat"><small>Margin equity at mark</small><b>${finite(equityAtMark)?money(equityAtMark,4):"NOT PRICED"}</b></div>
    <div class="stat"><small>1% adverse Spot move</small><b>≈ ${fmt(onePctAdverseMarginImpact,1)}% margin*</b></div>
    <div class="stat"><small>Modelled risk cap</small><b>${fmt(model.snapshot.marginStopRiskCapPct,0)}% margin</b></div>
   </div>
   <div class="card-levels">
    <div class="level"><small>${independent?"INDEPENDENT SL · CURRENT":"LEGACY SOURCE SL"}</small><b>${price(position.stopPrice)}</b></div>
    <div class="level"><small>${independent?"INDEPENDENT TP · "+fmt(position.riskRewardMultiple,1)+"R":"LEGACY SOURCE TP"}</small><b>${price(position.targetPrice)}</b></div>
    <div class="level"><small>Initial SL distance</small><b>${finite(shownStopDistance)?fmt(shownStopDistance,3)+"%":"—"}</b></div>
    <div class="level"><small>TP distance</small><b>${finite(shownTargetDistance)?fmt(shownTargetDistance,3)+"%":"—"}</b></div>
    <div class="level"><small>Planned stop loss</small><b>${money(position.plannedStopLossUSDT,4)}</b></div>
    <div class="level"><small>Exit protection</small><b>${esc(protection)}</b></div>
   </div>
   <div class="risk-bar" role="img" aria-label="Modeled stop risk against the margin risk cap"><span style="width:${riskWidth}%"></span></div>
   <div class="card-footer">
    <span class="state-chip ${position.depthAtEntrySufficient&&position.topLevelDepthSufficient?"":"warn"}">${esc(depth)} · entry depth ${position.depthAtEntrySufficient?"OK":"SHORT"}</span>
    <span>Spread ${finite(position.spreadBps)?fmt(position.spreadBps,2)+" bps":"—"} · quote age ${finite(mark.age)?fmt(mark.age,0)+" ms":"stale"}</span>
   </div>
   <div class="card-footer">
    <span>Source entry: ${esc(riyadh(position.sourceEntryAt))}</span>
    <span>Overlay entry: ${esc(riyadh(position.entryAt))}</span>
   </div>
   ${independent?'<div class="card-footer"><span>Source SL / TP: '+price(position.sourceStopPrice)+' / '+price(position.sourceTargetPrice)+' · reference only</span><span>Overlay-only exits · no source ledger changes</span></div>':""}
  </article>`;
 }
 function renderDenied(){
  const rows=model.denied.filter(row=>{
   const engine=$("engineFilter").value,search=$("coinSearch").value.trim().toUpperCase();
   return (engine==="ALL"||row.engine===engine)&&(!search||String(row.coin).includes(search));
  });
  $("deniedPanel").hidden=rows.length===0;
  $("deniedRows").innerHTML=rows.map(row=>
   '<div class="denied-item"><b>'+esc(row.engine+" · "+row.coin)+'</b><span>'+
   esc(String(row.reason||"NOT ADMITTED").replaceAll("_"," "))+'</span></div>'
  ).join("");
 }
 function renderClosed(){
  const rows=[...model.snapshot.closed].sort((a,b)=>Date.parse(b.exitAt||0)-Date.parse(a.exitAt||0));
  $("closedCount").textContent=rows.length+" closed";
  const filtered=rows.filter(row=>{
   const engine=$("engineFilter").value,search=$("coinSearch").value.trim().toUpperCase();
   return (engine==="ALL"||row.engine===engine)&&(!search||String(row.coin).includes(search));
  }).slice(0,60);
  $("closedRows").innerHTML=filtered.length?filtered.map(row=>{
   const pnl=Number(row.netPnlUSDT);
   return '<tr><td><b>'+esc(row.engine+" · "+row.coin)+'</b></td>'+
    '<td>'+esc(row.side)+'</td><td><b>'+esc(row.leverage+"×")+'</b></td>'+
    '<td>'+esc(money(row.marginUSDT,4))+'</td>'+
    '<td>'+esc(price(row.entryPrice)+" → "+price(row.exitPrice))+'</td>'+
    '<td class="'+signClass(pnl)+'">'+esc(money(pnl,4))+'</td>'+
    '<td>'+esc((row.sourceExitReason||"EXIT")+" · "+riyadh(row.exitAt))+'</td></tr>';
  }).join(""):'<tr><td colspan="7">No closed leverage simulations match this filter.</td></tr>';
 }
 function render(){
  const s=model.snapshot;
  if(!s)return;
  const all=s.positions;
  const margin=all.reduce((sum,p)=>sum+(Number(p.marginUSDT)||0),0);
  const notional=all.reduce((sum,p)=>sum+(Number(p.notionalUSDT)||0),0);
  const marks=all.map(evaluatedMark);
  const freshCount=marks.filter(x=>x.fresh).length;
  const totalNet=all.length===0?0:freshCount===all.length?
   marks.reduce((sum,x)=>sum+x.pnl,0):null;
  $("openCount").textContent=String(s.open);
  $("openMeta").textContent="V4 "+all.filter(p=>p.engine==="V4").length+
   " open · V8 "+all.filter(p=>p.engine==="V8").length+" open";
  $("marginTotal").textContent=fmt(margin,4);
  $("notionalTotal").textContent=fmt(notional,4);
  $("livePnl").textContent=totalNet===null?"NOT PRICED":money(totalNet,4);
  $("livePnl").className=signClass(totalNet);
  $("markCoverage").textContent=all.length?
   freshCount+"/"+all.length+" positions have a current Spot mark · no partial total":
   "No active leveraged positions";
  const engine=$("engineFilter").value,search=$("coinSearch").value.trim().toUpperCase();
  const shown=all.filter(p=>(engine==="ALL"||p.engine===engine)&&
   (!search||String(p.coin).includes(search)));
  $("positionGrid").innerHTML=shown.length?shown.map(card).join("") :
   '<div class="empty-state">No open leveraged positions match this filter. The source V4/V8 strategies are not changed.</div>';
  renderDenied();renderClosed();
  $("dataStamp").textContent="Spot snapshot: "+riyadh(s.asOf)+
   " · quote age checked in browser · source: "+s.spotQuoteSource+
   " · max leverage "+s.maximumLeverage+"× · stop-risk cap "+s.marginStopRiskCapPct+
   "% · funding and liquidation unavailable. *Approximate linear exposure before fees, gaps and liquidation rules.";
 }
 function startPolling(){
  if(model.timer)clearInterval(model.timer);
  model.timer=setInterval(()=>{if(!document.hidden)void loadSnapshot();},1000);
 }
 function logout(){
  sessionStorage.removeItem("basitAdminToken");model.token="";
  clearPrivate();showAuth("Signed out.");
 }
 $("authForm").addEventListener("submit",event=>{
  event.preventDefault();
  const token=$("adminToken").value.trim();$("adminToken").value="";
  if(token.length<32){$("authError").textContent="Enter the complete access key.";return;}
  sessionStorage.setItem("basitAdminToken",token);model.token=token;
  $("authError").textContent="";void loadSnapshot();startPolling();
 });
 $("refreshButton").addEventListener("click",()=>void loadSnapshot());
 $("logoutButton").addEventListener("click",logout);
 $("engineFilter").addEventListener("change",render);
 $("coinSearch").addEventListener("input",render);
 document.addEventListener("visibilitychange",()=>{if(!document.hidden&&model.token)void loadSnapshot();});
 if(model.token){void loadSnapshot();startPolling();}
 else showAuth();
})();
