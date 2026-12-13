import {buildLeveragePortfolioAnalytics} from "./leverage-analytics.js";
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
 const model={token:sessionStorage.getItem("basitAdminToken")||"",snapshot:null,footprint:null,challenger:null,
  receivedAt:0,busy:false,denied:[],timer:null,lastAsOf:0,
  chart:null,chartCandles:null,chartVolume:null,chartMarkers:null,chartLines:[],
  chartPositionId:null,chartTimeframe:"30m",chartLoading:false,chartSeq:0,
  chartLastFetchAt:0,chartResizeObserver:null};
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
 function clearChart(){
  model.chartSeq++;model.chartLoading=false;model.chartPositionId=null;
  model.chartLines=[];model.chartCandles=null;model.chartVolume=null;model.chartMarkers=null;
  if(model.chartResizeObserver){try{model.chartResizeObserver.disconnect();}catch{}model.chartResizeObserver=null;}
  if(model.chart){try{model.chart.remove();}catch{}model.chart=null;}
  const panel=$("tradeDetailPanel");if(panel)panel.hidden=true;
 }
 function clearPrivate(){
  clearChart();
  model.snapshot=null;model.footprint=null;model.challenger=null;model.denied=[];model.receivedAt=0;model.lastAsOf=0;
  $("positionGrid").innerHTML='<div class="empty-state">Sign in to load Spot leverage positions.</div>';
  $("closedRows").innerHTML='<tr><td colspan="9">Sign in to view closed leverage simulations.</td></tr>';
  $("deniedPanel").hidden=true;
  $("openCount").textContent="—";$("marginTotal").textContent="—";
  $("notionalTotal").textContent="—";$("livePnl").textContent="—";
  $("markCoverage").textContent="Private data hidden until authenticated.";
  for(const id of ["realizedNetPnl","unrealizedNetPnl","combinedNetPnl","winRatePct",
   "profitFactor","closedReturnPct","maxRealizedDrawdown","closedAverage",
   "portfolioMarginValue","portfolioNotionalValue","portfolioLeverageValue",
   "portfolioStopRiskValue","portfolioAdverseMoveValue","portfolioUnpricedValue",
   "portfolioClosedFees","portfolioOpenFees","portfolioRiskCoverage",
   "realizedPnlMeta","unrealizedPnlMeta","combinedPnlMeta","winRateMeta",
   "profitFactorMeta","closedReturnMeta","maxRealizedDrawdownMeta","closedAverageMeta",
   "v4RealizedPnl","v4RealizedPnlMeta","v4UnrealizedPnl","v4UnrealizedPnlMeta",
   "v8RealizedPnl","v8RealizedPnlMeta","v8UnrealizedPnl","v8UnrealizedPnlMeta",
   "portfolioCurveCount","portfolioCurveStart","portfolioCurveEnd"])
   if($(id))$(id).textContent="—";
  if($("portfolioCurve"))$("portfolioCurve").innerHTML="";
  if($("engineAllocation"))$("engineAllocation").innerHTML="";
  if($("sideAllocation"))$("sideAllocation").innerHTML="";
  if($("coinExposureRows"))$("coinExposureRows").innerHTML='<tr><td colspan="5">Private data hidden.</td></tr>';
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
   if(!response.ok)throw Error("HTTP "+response.status+": "+(payload.error||"Leverage data unavailable"));
   if(payload.mode!=="ACTIVE_SPOT_LEVERAGE_TRADING_PAGE"||
     payload.executionMode!=="PAPER_ONLY"||payload.liveExecutionEnabled!==false||
     payload.paperOnly!==true||payload.realOrders!==false||
     payload.futuresDataUsed!==false||
     payload.leverage?.mode!=="ACTIVE_SPOT_PRICE_LEVERAGE_OVERLAY"||
     payload.leverage?.executionMode!=="PAPER_ONLY"||
     payload.leverage?.liveExecutionEnabled!==false||
     payload.leverage?.spotDataOnly!==true||payload.leverage?.realOrders!==false||
     !Array.isArray(payload.leverage?.positions)||
     !Array.isArray(payload.leverage?.denied)||
     !Array.isArray(payload.leverage?.closed)||
     payload.footprint?.mode!=="BINANCE_SPOT_AGGTRADE_FOOTPRINT_SHADOW"||
     payload.footprint?.spotOnly!==true||payload.footprint?.futuresDataUsed!==false||
     payload.footprint?.canCreateTrades!==false||payload.footprint?.canModifyLedgers!==false||
     !payload.footprint?.coins||typeof payload.footprint.coins!=="object"||
     payload.v8LeverageChallenger?.mode!=="V8_SPOT_STRUCTURE_LEVERAGE_CHALLENGER"||
     payload.v8LeverageChallenger.paperOnly!==true||payload.v8LeverageChallenger.realOrders!==false||
     payload.v8LeverageChallenger.futuresDataUsed!==false||
     !Array.isArray(payload.v8LeverageChallenger.positions)||
     !Array.isArray(payload.v8LeverageChallenger.pending)||
     !Array.isArray(payload.v8LeverageChallenger.closed))
    throw Error("Leverage response failed Spot-only safety validation.");
   const asOf=Date.parse(payload.asOf||payload.leverage.asOf||"");
   if(!Number.isFinite(asOf)||asOf>Date.now()+1000)throw Error("Invalid or future-dated Spot snapshot.");
   if(asOf<model.lastAsOf)return;
   model.lastAsOf=asOf;
   model.snapshot=payload.leverage;
   model.footprint=payload.footprint;
   model.challenger=payload.v8LeverageChallenger;
   model.receivedAt=Date.now();
   model.denied=payload.leverage.denied;
   showApp();render();
   $("connectionStatus").textContent="● CONNECTED · SPOT ONLY";
   $("connectionStatus").className="status-pill good";
  }catch(error){
   $("connectionStatus").textContent="● DATA UNAVAILABLE";
   $("connectionStatus").className="status-pill bad";
   if(!model.snapshot){
    const message=String(error?.message??error);
    const gate=$("authGate");
    if(gate&&!gate.hidden){
     // A 401/403 is handled above and is the only response that rejects the key.
     // Other HTTP failures must be visible on this gate, not hidden inside tradingApp.
     $("authError").textContent=message.startsWith("HTTP ")?
      "The request was not rejected as an invalid key. Server response: "+message:
      "Leverage data could not be verified: "+message;
    }else{
     $("positionGrid").innerHTML='<div class="empty-state">'+esc(message)+'</div>';
    }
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
 function tradeProgress(position,mark){
  if(!mark.fresh||!finite(position.entryPrice)||!finite(position.targetPrice)||
     !(position.entryPrice>0&&position.targetPrice>0))
   return {fresh:false,pct:null,bar:0,label:"Spot quote stale · progress unavailable",moveLabel:"Waiting for a fresh Spot mark"};
  const side=String(position.side).toUpperCase()==="LONG"?1:-1;
  const distance=Math.abs(position.targetPrice-position.entryPrice);
  if(!(distance>0))return {fresh:false,pct:null,bar:0,label:"Invalid target distance",moveLabel:"Progress unavailable"};
  const pct=side*(position.spotPrice-position.entryPrice)/distance*100;
  const movePct=side*(position.spotPrice-position.entryPrice)/position.entryPrice*100;
  const label=pct>=100?"TP price touched · checking exit depth":
   pct<0?fmt(Math.abs(pct),1)+"% of target distance against the trade":
   fmt(pct,1)+"% of the way to take profit";
  return {fresh:true,pct,bar:Math.max(0,Math.min(100,pct)),label,
   moveLabel:(movePct>0?"+":"")+fmt(movePct,3)+"% Spot move from entry"};
 }
 function footprintFor(position){
  return model.footprint?.coins?.[position?.coin]??null;
 }
 function footprintCard(position){
  const flow=footprintFor(position);
  if(!flow)return {text:"Footprint waiting for Spot trade prints",tone:"warn"};
  if(flow.status!=="FRESH")return {text:"Footprint "+String(flow.status).replaceAll("_"," ").toLowerCase(),tone:"warn"};
  const side=String(position.side).toUpperCase();
  const assessment=flow.assessment?.[side]??{status:"WAIT_FOR_FLOW",label:"Waiting for directional confirmation"};
  const w5=flow.windows?.["5m"],w15=flow.windows?.["15m"];
  const delta=w=>w?.complete&&finite(w.deltaPct)?(w.deltaPct>0?"+":"")+fmt(w.deltaPct,1)+"%":"warming";
  const tone=assessment.status==="FLOW_CONFIRMED"?"good":
   assessment.status==="FLOW_CONFLICT"?"bad":"warn";
  return {text:assessment.status.replaceAll("_"," ")+" · Δ5m "+delta(w5)+" · Δ15m "+delta(w15),tone};
 }
 function renderChartFootprint(position){
  const host=$("tradeChartFootprint"),state=$("tradeChartFootprintState");
  const levelsHost=$("tradeChartFootprintLevels");
  if(!host||!state||!levelsHost)return;
  const flow=footprintFor(position);
  if(!flow){
   state.textContent="WAITING";host.innerHTML='<p class="muted">No Spot aggregate trades received yet.</p>';
   levelsHost.innerHTML="";return;
  }
  state.textContent=flow.status+" · "+(finite(flow.receiptAgeMs)?fmt(flow.receiptAgeMs,0)+" ms":"no prints");
  const side=String(position.side).toUpperCase();
  const assessment=flow.assessment?.[side]??{status:"WAIT_FOR_FLOW",label:"No directional reading"};
  const windowRows=["5m","15m","60m"].map(name=>{
   const w=flow.windows?.[name];if(!w)return "";
   const delta=w.complete&&finite(w.deltaPct)?(w.deltaPct>0?"+":"")+fmt(w.deltaPct,1)+"%":"warming";
   const priceMove=w.complete&&finite(w.priceChangePct)?(w.priceChangePct>0?"+":"")+fmt(w.priceChangePct,3)+"%":"—";
   const status=w.complete?w.signal.replaceAll("_"," "):"WINDOW WARMING";
   return '<div class="footprint-window"><small>'+name+' · '+esc(status)+'</small><b class="'+signClass(w.deltaPct)+'">'+esc(delta)+' delta</b><span>Price '+esc(priceMove)+' · '+esc(fmt(w.tradeCount,0))+' trades</span></div>';
  }).join("");
  host.innerHTML='<div class="footprint-assessment '+(assessment.status==="FLOW_CONFIRMED"?"good":assessment.status==="FLOW_CONFLICT"?"bad":"warn")+'"><b>'+esc(assessment.status.replaceAll("_"," "))+'</b><span>'+esc(assessment.label)+'</span></div><div class="footprint-windows">'+windowRows+'</div>';
  const w15=flow.windows?.["15m"];
  const rows=(w15?.levels??[]).slice().sort((a,b)=>a.price-b.price);
  levelsHost.innerHTML='<div class="footprint-level-head"><span>Price</span><span>Buy taker</span><span>Sell taker</span><span>Delta</span></div>'+
   (rows.length?rows.map(x=>'<div class="footprint-level-row"><span>'+esc(price(x.price))+'</span><span>'+esc(fmt(x.buyQty,0))+'</span><span>'+esc(fmt(x.sellQty,0))+'</span><b class="'+signClass(x.deltaQty)+'">'+esc((x.deltaQty>0?"+":"")+fmt(x.deltaQty,0))+'</b></div>').join(""):'<p class="muted">No price levels in the current 15-minute sample.</p>');
 }
 function card(position){
  const mark=evaluatedMark(position),margin=Number(position.marginUSDT);
  const risk=margin>0&&finite(position.plannedStopLossUSDT)?
   Number(position.plannedStopLossUSDT)/margin*100:Number(position.plannedStopRiskPctOfMargin);
  const riskCap=Number(model.snapshot?.marginStopRiskCapPct??25);
  const riskExceeded=position.riskCapExceeded===true||position.riskCapExceededAtUpgrade===true||
   (finite(risk)&&risk>riskCap+0.01);
  const footprint=footprintCard(position);
  const progress=tradeProgress(position,mark);
  const independent=Number(position.exitPlanVersion)>=2;
  const riskWidth=Math.max(0,Math.min(100,finite(risk)?risk/riskCap*100:0));
  const depth=position.topLevelDepthSufficient===true?"TOP DEPTH OK":
   position.exitSideTopDepthQty==null?"DEPTH UNKNOWN":"TOP DEPTH SHORT";
  const entryMode=position.adoptedAtActivation?"ADOPTED AT CURRENT SPOT":"SOURCE SPOT ENTRY";
  const markStatus=mark.fresh?"FRESH · "+fmt(mark.age,0)+" ms":
   String(position.markStatus||"NOT PRICED").replaceAll("_"," ");
  const pnlLabel=mark.fresh?money(mark.pnl):"NOT PRICED";
  const pnlTone=mark.fresh?signClass(mark.pnl):"";
  const exposure=Number(position.notionalUSDT);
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
  const riskCapText=riskExceeded?"STOP RISK ABOVE "+fmt(riskCap,0)+"% CAP":fmt(riskCap,0)+"% margin · within cap";
  return `<article class="position-card position-card-clickable" role="button" tabindex="0"
   data-trade-id="${esc(position.id)}" aria-controls="tradeDetailPanel"
   aria-label="Open ${esc(position.coin)} ${esc(position.side)} leverage chart">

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
   <div class="trade-progress" aria-label="Current progress toward take profit">
    <div class="trade-progress-head"><small>TRADE PROGRESS</small><strong>${esc(progress.label)}</strong></div>
    <div class="trade-progress-track"><span style="width:${progress.bar}%"></span></div>
    <small class="trade-progress-note">${esc(progress.moveLabel)}${position.breakEvenArmed?" · break-even locked":""}</small>
   </div>
   <div class="footprint-card ${footprint.tone}"><small>SPOT FOOTPRINT · PAPER ENTRY / EXIT GATE</small><b>${esc(footprint.text)}</b></div>
   <div class="card-footer"><span>${position.flowExitState==="REVERSAL_CONFIRMING"?"ADVERSE FLOW EXIT CONFIRMING":"MONITORING OPPOSITE SPOT FLOW"}</span><span>Entry Δ5m / 15m: ${finite(position.entryFootprint5mDeltaPct)?fmt(position.entryFootprint5mDeltaPct,1)+"%":"legacy"} / ${finite(position.entryFootprint15mDeltaPct)?fmt(position.entryFootprint15mDeltaPct,1)+"%":"legacy"}</span></div>
   <div class="stat-grid">
    <div class="stat"><small>Overlay margin</small><b>${money(position.marginUSDT,4)}</b></div>
    <div class="stat"><small>Leveraged notional</small><b>${money(exposure,4)}</b></div>
    <div class="stat"><small>Simulated quantity</small><b>${fmt(position.qty,6)}</b></div>
    <div class="stat"><small>Entry price</small><b>${price(position.entryPrice)}</b></div>
    <div class="stat"><small>Margin ROE · indicative</small><b class="${signClass(marginRoe)}">${finite(marginRoe)?fmt(marginRoe,2)+"%":"NOT PRICED"}</b></div>
    <div class="stat"><small>Margin equity at mark</small><b>${finite(equityAtMark)?money(equityAtMark,4):"NOT PRICED"}</b></div>
    <div class="stat"><small>1% adverse Spot move</small><b>≈ ${fmt(onePctAdverseMarginImpact,1)}% margin*</b></div>
    <div class="stat"><small>Planned stop risk · margin</small><b class="${riskExceeded?"negative":""}">${finite(risk)?fmt(risk,2)+"% / "+fmt(riskCap,0)+"%":"—"}</b></div>
    <div class="stat"><small>Modelled risk cap</small><b class="${riskExceeded?"negative":""}">${esc(riskCapText)}</b></div>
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
  $("deniedRows").innerHTML=rows.map(row=>{
   const detail=row.reason==="FOOTPRINT_CONFIRMATION_REQUIRED"?
    "Flow "+String(row.directionStatus||row.footprintStatus||"WAITING")+
    " · 5m "+String(row.window5mSignal||"WARMING")+
    " / 15m "+String(row.window15mSignal||"WARMING"):"";
   return '<div class="denied-item"><b>'+esc(row.engine+" · "+row.coin)+'</b><span>'+
    esc(String(row.reason||"NOT ADMITTED").replaceAll("_"," "))+'</span>'+
    (detail?'<small>'+esc(detail)+'</small>':"")+'</div>';
  }).join("");
 }
 function renderClosed(){
  const rows=[...model.snapshot.closed].filter(row=>finite(row.netPnlUSDT))
   .sort((a,b)=>Date.parse(b.exitAt||0)-Date.parse(a.exitAt||0));
  $("closedCount").textContent=rows.length+" closed";
  const filtered=rows.filter(row=>{
   const engine=$("engineFilter").value,search=$("coinSearch").value.trim().toUpperCase();
   return (engine==="ALL"||row.engine===engine)&&(!search||String(row.coin).includes(search));
  }).slice(0,60);
  $("closedRows").innerHTML=filtered.length?filtered.map(row=>{
   const pnl=row.netPnlUSDT;
   const margin=finite(row.marginUSDT)&&row.marginUSDT>0?row.marginUSDT:null;
   const roi=margin===null?null:pnl/margin*100;
   const fees=(finite(row.entryFeeUSDT)?row.entryFeeUSDT:0)+
    (finite(row.exitFeeUSDT)?row.exitFeeUSDT:0);
   return '<tr><td><b>'+esc(row.engine+" · "+row.coin)+'</b></td>'+
    '<td>'+esc(row.side)+'</td><td><b>'+esc(row.leverage+"×")+'</b></td>'+
    '<td>'+esc(money(row.marginUSDT,4))+'</td>'+
    '<td>'+esc(price(row.entryPrice)+" → "+price(row.exitPrice))+'</td>'+
    '<td class="'+signClass(pnl)+'">'+esc(money(pnl,4))+'</td>'+
    '<td class="'+signClass(roi)+'">'+(finite(roi)?esc(fmt(roi,2)+"%"):"—")+'</td>'+
    '<td>'+esc(money(fees,4))+'</td>'+
    '<td>'+esc((row.sourceExitReason||"EXIT")+" · "+riyadh(row.exitAt))+'</td></tr>';
  }).join(""):'<tr><td colspan="9">No closed leverage simulations match this filter.</td></tr>';
 }

 function setPortfolioValue(id,value,detail="",tone=null){
  const valueNode=$(id),detailNode=$(id+"Meta");
  if(valueNode){valueNode.textContent=value;valueNode.className=tone??signClass(null);}
  if(detailNode)detailNode.textContent=detail;
 }
 function renderPortfolio(){
  const s=model.snapshot;if(!s)return;
  const stats=buildLeveragePortfolioAnalytics({
   positions:s.positions,closed:s.closed,snapshotReceivedAt:model.receivedAt,
   now:Date.now(),maximumQuoteAgeMs:Number(s.maximumQuoteAgeMs??1500)
  });
  setPortfolioValue("realizedNetPnl",money(stats.realizedNetPnl,4),
   stats.closedCount+" closed overlays · gross "+money(stats.realizedGrossPnl,4),
   signClass(stats.realizedNetPnl));
  const openPnlText=stats.unrealizedNetPnl===null?"NOT PRICED":
   (!stats.unrealizedComplete?"PARTIAL · ":"")+money(stats.unrealizedNetPnl,4);
  setPortfolioValue("unrealizedNetPnl",openPnlText,
   stats.freshCount+"/"+stats.openCount+" open positions freshly marked",
   stats.unrealizedComplete?signClass(stats.unrealizedNetPnl):"");
  setPortfolioValue("combinedNetPnl",stats.combinedNetPnl===null?
   "NOT PRICED":money(stats.combinedNetPnl,4),
   stats.combinedNetPnl===null?"Requires a fresh mark for every open overlay":
    "Realized net + fully priced open net P&L",
   stats.combinedNetPnl===null?"":signClass(stats.combinedNetPnl));
  setPortfolioValue("winRatePct",finite(stats.winRatePct)?fmt(stats.winRatePct,1)+"%":"—",
   stats.winnerCount+" wins · "+stats.loserCount+" losses · "+stats.breakEvenCount+" breakeven");
  const pf=finite(stats.profitFactor)?fmt(stats.profitFactor,2):
   (stats.profitFactorHasNoNetLosses?"∞":"—");
  setPortfolioValue("profitFactor",pf,
   stats.profitFactorHasNoNetLosses?"No net losing closes in saved sample":
    "Calculated from closed net winners and net losers");
  setPortfolioValue("closedReturnPct",finite(stats.closedReturnOnMargin)?
   fmt(stats.closedReturnOnMargin,2)+"%":"—",
   money(stats.closedMargin,4)+" cumulative closed margin allocations",
   signClass(stats.closedReturnOnMargin));
  setPortfolioValue("maxRealizedDrawdown",money(stats.maxDrawdown,4),
   finite(stats.maxDrawdownPct)?fmt(stats.maxDrawdownPct,2)+"% of closed margin turnover":
    "Peak-to-trough realized P&L");
  setPortfolioValue("closedAverage",money(stats.avgTradePnl,4),
   "Average hold "+(finite(stats.averageHoldMinutes)?fmt(stats.averageHoldMinutes,1)+" min":"—"),
   signClass(stats.avgTradePnl));

  for(const engine of stats.byEngine){
   const key=engine.key.toLowerCase();
   setPortfolioValue(key+"RealizedPnl",money(engine.realizedNetPnl,4),
    engine.closedCount+" closed "+engine.key+" overlays · net after fees",
    signClass(engine.realizedNetPnl));
   const unrealizedText=engine.unrealizedNetPnl===null?
    "NOT PRICED":money(engine.unrealizedNetPnl,4);
   const unrealizedDetail=engine.openCount===0?
    "No open "+engine.key+" overlays":
    engine.freshCount+"/"+engine.openCount+
     " open "+engine.key+" overlays freshly marked";
   setPortfolioValue(key+"UnrealizedPnl",unrealizedText,unrealizedDetail,
    engine.unrealizedComplete?signClass(engine.unrealizedNetPnl):"");
  }

  $("portfolioMarginValue").textContent=money(stats.margin,4);
  $("portfolioNotionalValue").textContent=money(stats.notional,4);
  $("portfolioLeverageValue").textContent=finite(stats.averageLeverage)?
   fmt(stats.averageLeverage,2)+"× weighted":"—";
  $("portfolioStopRiskValue").textContent=stats.stopRiskComplete?
   money(stats.stopRisk,4)+(finite(stats.stopRiskPctOfMargin)?" · "+fmt(stats.stopRiskPctOfMargin,2)+"% margin":""):
   "PARTIAL · "+money(stats.stopRisk,4);
  $("portfolioRiskCoverage").textContent=stats.stopRiskCoverageCount+"/"+stats.openCount+
   " open positions have a saved modeled stop-risk amount"+
   (stats.stopRiskComplete?"":"; missing risk is not assumed to be zero.");
  $("portfolioAdverseMoveValue").textContent=money(stats.onePercentAdverseLoss,4);
  $("portfolioUnpricedValue").textContent=stats.unpricedCount+" / "+stats.openCount;
  $("portfolioClosedFees").textContent=money(stats.closedFees,4);
  $("portfolioOpenFees").textContent=stats.freshCount?
   money(stats.estimatedOpenExitFees,4):"NOT PRICED";
  $("portfolioCurveCount").textContent=stats.closedCount+" closes";
  renderPortfolioCurve(stats.curve);
  renderAllocation("engineAllocation",stats.byEngine,stats.notional);
  renderAllocation("sideAllocation",stats.bySide,stats.notional);
  $("coinExposureRows").innerHTML=stats.byCoin.length?stats.byCoin.map(row=>
   '<tr><td><b>'+esc(row.key)+'USDT</b></td>'+
   '<td>'+esc(money(row.notional,4))+'</td>'+
   '<td>'+esc(money(row.margin,4))+'</td>'+
   '<td>'+esc(fmt(row.sharePct,1)+"%")+'</td>'+
   '<td class="'+(row.pnl===null?"":signClass(row.pnl))+'">'+
    (row.pnl===null?"PARTIAL / NOT PRICED":esc(money(row.pnl,4)))+'</td></tr>'
  ).join(""):'<tr><td colspan="5">No open overlay exposure.</td></tr>';
 }
 function renderAllocation(id,rows,total){
  const host=$(id);
  host.innerHTML=rows.length?rows.map(row=>{
   const share=total>0?row.notional/total*100:0;
   const name=esc(row.key);
   const cls=(row.key==="V4"||row.key==="LONG")?"allocation-fill primary":
    (row.key==="V8"||row.key==="SHORT")?"allocation-fill secondary":"allocation-fill";
   return '<div class="allocation-row"><div class="allocation-label"><b>'+name+'</b>'+
    '<span>'+esc(money(row.notional,4))+' · '+fmt(share,1)+'% · '+row.count+' open</span></div>'+
    '<div class="allocation-track"><span class="'+cls+'" style="width:'+Math.max(0,Math.min(100,share))+'%"></span></div></div>';
  }).join(""):'<p class="muted">No open leveraged exposure.</p>';
 }
 function renderPortfolioCurve(curve){
  const host=$("portfolioCurve");
  if(!curve.length){
   host.innerHTML='<div class="empty-state">No closed leverage simulations yet. The curve starts when the first overlay closes.</div>';
   $("portfolioCurveStart").textContent="—";$("portfolioCurveEnd").textContent="—";
   return;
  }
  const width=760,height=190,pad=18;
  const values=curve.map(point=>point.cumulativeNetPnlUSDT);
  const min=Math.min(0,...values),max=Math.max(0,...values);
  const range=max-min||1;
  const x=i=>pad+(curve.length===1?(width-pad*2)/2:i/(curve.length-1)*(width-pad*2));
  const y=value=>height-pad-(value-min)/range*(height-pad*2);
  const points=curve.map((point,i)=>x(i).toFixed(1)+","+y(point.cumulativeNetPnlUSDT).toFixed(1)).join(" ");
  const zero=y(0),last=curve[curve.length-1];
  host.innerHTML='<svg viewBox="0 0 '+width+' '+height+'" preserveAspectRatio="none" aria-hidden="true">'+
   '<line x1="'+pad+'" y1="'+zero.toFixed(1)+'" x2="'+(width-pad)+'" y2="'+zero.toFixed(1)+'" class="curve-zero"/>'+
   '<polyline points="'+points+'" class="curve-line"/>'+
   '<circle cx="'+x(curve.length-1).toFixed(1)+'" cy="'+y(last.cumulativeNetPnlUSDT).toFixed(1)+'" r="4" class="curve-last"/>'+
   '</svg><div class="curve-current '+signClass(last.cumulativeNetPnlUSDT)+'">'+
    esc(money(last.cumulativeNetPnlUSDT,4))+' cumulative realized net</div>';
  $("portfolioCurveStart").textContent=riyadh(curve[0].at);
  $("portfolioCurveEnd").textContent=riyadh(last.at);
 }
 function exportClosedCsv(){
  const rows=[...(model.snapshot?.closed??[])].filter(row=>finite(row.netPnlUSDT));
  if(!rows.length){$("dataStamp").textContent="No closed leverage simulations are available to export.";return;}
  const columns=["exitAt","engine","coin","side","leverage","marginUSDT","notionalUSDT",
   "qty","entryPrice","exitPrice","netPnlUSDT","entryFeeUSDT","exitFeeUSDT",
   "plannedStopLossUSDT","plannedStopRiskPctOfMargin","sourceExitReason","executionSource"];
  const csvValue=value=>'"'+String(value??"").replace(/"/g,'""')+'"';
  const csv=[columns.join(","),...rows.map(row=>columns.map(key=>csvValue(row[key])).join(","))].join("\r\n");
  const blob=new Blob(["\uFEFF",csv],{type:"text/csv;charset=utf-8"});
  const url=URL.createObjectURL(blob),link=document.createElement("a");
  link.href=url;link.download="leverage-closed-trades-"+new Date().toISOString().slice(0,10)+".csv";
  document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 function chartError(message=""){
  const e=$("tradeChartError");if(e)e.textContent=message;
 }
 function chartPriceTime(time){
  const d=new Date(Number(time)*1000);
  return Number.isFinite(d.getTime())?d.toLocaleString("en-GB",{timeZone:"Asia/Riyadh",
   day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit"}):"—";
 }
 function ensureTradeChart(){
  if(model.chart)return true;
  const lib=window.LightweightCharts,host=$("tradeChartHost");
  if(!host||!lib?.createChart||!lib.CandlestickSeries||!lib.HistogramSeries){
   chartError("Interactive chart library is unavailable. Refresh the page and try again.");return false;
  }
  model.chart=lib.createChart(host,{
   autoSize:true,height:420,
   layout:{background:{type:"solid",color:"#0b1926"},textColor:"#9cb8ca",
    fontFamily:"Inter, system-ui, sans-serif",fontSize:12},
   grid:{vertLines:{color:"#213344"},horzLines:{color:"#213344"}},
   crosshair:{mode:lib.CrosshairMode?.Normal??0,
    vertLine:{color:"#7cacc0",style:lib.LineStyle?.Dashed??2},
    horzLine:{color:"#7cacc0",style:lib.LineStyle?.Dashed??2}},
   rightPriceScale:{borderColor:"#2e4758",scaleMargins:{top:.08,bottom:.24}},
   timeScale:{borderColor:"#2e4758",timeVisible:true,secondsVisible:false,
    rightOffset:7,barSpacing:7,minBarSpacing:3},
   handleScroll:{mouseWheel:true,pressedMouseMove:true,horzTouchDrag:true,vertTouchDrag:false},
   handleScale:{axisPressedMouseMove:true,mouseWheel:true,pinch:true},
   localization:{locale:"en-US"}
  });
  model.chartCandles=model.chart.addSeries(lib.CandlestickSeries,{
   upColor:"#44d9a9",downColor:"#f08087",wickUpColor:"#44d9a9",wickDownColor:"#f08087",
   borderVisible:false,priceLineVisible:true,lastValueVisible:true});
  model.chartVolume=model.chart.addSeries(lib.HistogramSeries,{
   priceScaleId:"",priceFormat:{type:"volume"},lastValueVisible:false,priceLineVisible:false});
  model.chartCandles.priceScale().applyOptions({scaleMargins:{top:.08,bottom:.22}});
  model.chartVolume.priceScale().applyOptions({scaleMargins:{top:.80,bottom:.01}});
  model.chart.subscribeCrosshairMove(param=>{
   const out=$("tradeChartOHLC");
   if(!out)return;
   if(!param?.time||!param.seriesData){out.textContent="Move over a candle to inspect OHLC";return;}
   const bar=param.seriesData.get(model.chartCandles);
   if(!bar)return;
   const volume=param.seriesData.get(model.chartVolume);
   out.textContent=chartPriceTime(param.time)+" · O "+price(bar.open)+" · H "+price(bar.high)+
    " · L "+price(bar.low)+" · C "+price(bar.close)+" · V "+fmt(volume?.value,2);
  });
  if(typeof ResizeObserver!=="undefined"){
   model.chartResizeObserver=new ResizeObserver(()=>{
    const width=host.clientWidth;if(width>0)model.chart?.applyOptions({width});
   });
   model.chartResizeObserver.observe(host);
  }
  return true;
 }
 function clearChartLevels(){
  if(!model.chartCandles)return;
  for(const line of model.chartLines){try{model.chartCandles.removePriceLine(line);}catch{}}
  model.chartLines=[];
 }
 function updateChartSummary(position){
  if(!position)return;
  const mark=evaluatedMark(position),progress=tradeProgress(position,mark);
  $("tradeChartSideTitle").textContent=position.engine+" · "+position.coin+"USDT · "+position.side+" · "+position.leverage+"×";
  $("tradeChartQuoteState").textContent=mark.fresh?"FRESH SPOT · "+fmt(mark.age,0)+" ms":
   String(position.markStatus||"SPOT NOT PRICED").replaceAll("_"," ");
  $("tradeChartSpot").textContent=mark.fresh?price(position.spotPrice):"NOT PRICED";
  $("tradeChartEntry").textContent=price(position.entryPrice);
  $("tradeChartStop").textContent=price(position.stopPrice);
  $("tradeChartTarget").textContent=price(position.targetPrice);
  $("tradeChartBreakEven").textContent=position.breakEvenArmed?
   "LOCKED · "+price(position.breakEvenStopPrice):"ARMS AFTER +1R · "+price(position.breakEvenStopPrice);
  $("tradeChartProgressText").textContent=progress.fresh?progress.label:"NOT PRICED";
  $("tradeChartProgressBar").style.width=progress.bar+"%";
  $("tradeChartNote").textContent=position.riskCapExceededAtUpgrade===true?
   "FIL's original leverage size and entry were preserved during TP/SL migration. Its inherited exposure is above the new 25% margin stop-risk cap; the existing position was not silently resized. Spot-only paper estimates; no exchange orders or liquidation estimate.":
   "Only real Binance Spot candles and saved leverage trade levels are shown. Stop and target lines are simulated exits, not exchange orders. Funding and liquidation are not modelled.";
 }
 function updateChartLevels(position){
  if(!model.chartCandles||!position)return;
  clearChartLevels();
  const lib=window.LightweightCharts;
  const add=(value,title,color,style,width=2)=>{
   if(!finite(value)||value<=0)return;
   model.chartLines.push(model.chartCandles.createPriceLine({price:value,title,
    color,lineWidth:width,lineStyle:style,axisLabelVisible:true,axisLabelColor:color,
    axisLabelTextColor:"#071019"}));
  };
  add(position.entryPrice,"LEVERAGE ENTRY","#70c9ec",lib.LineStyle?.Solid??0,2);
  add(position.stopPrice,"STOP LOSS","#f08087",lib.LineStyle?.Dashed??2,2);
  add(position.targetPrice,"TAKE PROFIT 2R","#5bd8a9",lib.LineStyle?.Dashed??2,2);
  if(finite(position.breakEvenStopPrice))
   add(position.breakEvenStopPrice,position.breakEvenArmed?"BREAK-EVEN LOCKED":"BREAK-EVEN AFTER +1R",
    "#f0bc78",position.breakEvenArmed?(lib.LineStyle?.Solid??0):(lib.LineStyle?.Dotted??1),1);
  const mark=evaluatedMark(position);
  if(mark.fresh)add(position.spotPrice,"CURRENT SPOT","#d4e8f2",lib.LineStyle?.Dotted??1,1);
  updateChartSummary(position);
  const levels=$("tradeChartLegend");
  if(levels)levels.innerHTML=[
   ["ENTRY",position.entryPrice,"#70c9ec"],["STOP LOSS",position.stopPrice,"#f08087"],
   ["TAKE PROFIT",position.targetPrice,"#5bd8a9"],
   ["BREAK-EVEN",position.breakEvenStopPrice,"#f0bc78"],
   ...(mark.fresh?[["CURRENT SPOT",position.spotPrice,"#d4e8f2"]]:[])
  ].map(([label,value,color])=>'<span><i style="background:'+color+'"></i>'+esc(label)+' · '+esc(price(value))+'</span>').join("");
 }
 async function loadTradeChart(position,reset=false){
  if(!model.token||!position||model.chartLoading)return;
  model.chartLoading=true;
  const seq=++model.chartSeq,tf=model.chartTimeframe,coin=position.coin;
  $("tradeDetailTitle").textContent=coin+"USDT · "+position.engine+" "+position.side+" · "+position.leverage+"×";
  $("tradeDetailSubtitle").textContent="Overlay entry "+riyadh(position.entryAt)+
   " · source V4/V8 ledger remains separate · chart uses Binance Spot candles";
  $("tradeChartSource").textContent="BINANCE SPOT OHLC · "+tf.toUpperCase();
  chartError("");
  try{
   const url="/api/paper/v4/chart?coin="+encodeURIComponent(coin)+"&tf="+encodeURIComponent(tf)+"&bars=320";
   const response=await fetch(url,{method:"GET",credentials:"same-origin",cache:"no-store",
    headers:{Accept:"application/json",Authorization:"Bearer "+model.token}});
   const data=await response.json().catch(()=>({error:"Invalid chart response"}));
   if(response.status===401||response.status===403){
    sessionStorage.removeItem("basitAdminToken");model.token="";clearPrivate();
    showAuth("Access key not accepted. Sign in again.");return;
   }
   if(!response.ok)throw Error(data.error||"Chart unavailable (HTTP "+response.status+")");
   if(seq!==model.chartSeq||model.chartPositionId!==position.id)return;
   if(data.coin!==coin||!Array.isArray(data.candles)||!data.candles.length)
    throw Error("Chart response did not match this trade.");
   if(!ensureTradeChart())throw Error("Could not initialize chart.");
   const points=data.candles.map(c=>({time:c.time,open:c.open,high:c.high,low:c.low,close:c.close}));
   const last=points.at(-1),precision=last.close<.00001?10:last.close<.001?8:last.close<.1?6:last.close<100?4:2;
   model.chartCandles.applyOptions({priceFormat:{type:"price",precision,minMove:10**(-precision)}});
   model.chartCandles.setData(points);
   model.chartVolume.setData(data.candles.map(c=>({time:c.time,value:c.volume,
    color:c.close>=c.open?"#255f53":"#633d4f"})));
   const intervalSeconds=({"1m":60,"5m":300,"15m":900,"30m":1800,"1h":3600,"4h":14400})[tf];
   const entryMs=Date.parse(position.entryAt),entryCandle=Number.isFinite(entryMs)?
    Math.floor(entryMs/1000/intervalSeconds)*intervalSeconds:null;
   const markers=(data.markers??[]).map(m=>({time:m.time,position:m.position,shape:m.shape,
    color:m.color,text:m.label,size:1.1}));
   if(entryCandle&&data.candles.some(c=>c.time===entryCandle))markers.push({
    time:entryCandle,position:position.side==="LONG"?"belowBar":"aboveBar",
    shape:position.side==="LONG"?"arrowUp":"arrowDown",color:"#70c9ec",text:"LEV ENTRY",size:2});
   markers.sort((a,b)=>a.time-b.time);
   if(model.chartMarkers?.setMarkers)model.chartMarkers.setMarkers(markers);
   else model.chartMarkers=window.LightweightCharts.createSeriesMarkers(model.chartCandles,markers);
   if(reset||model.chartLastFetchAt===0){
    model.chart.timeScale().fitContent();
    model.chart.timeScale().setVisibleLogicalRange({from:Math.max(0,points.length-110),to:points.length+6});
   }
   model.chartLastFetchAt=Date.now();
   const current=model.snapshot?.positions?.find(p=>p.id===model.chartPositionId)??position;
   updateChartLevels(current);
   $("tradeChartOHLC").textContent=chartPriceTime(last.time)+" · O "+price(last.open)+
    " · H "+price(last.high)+" · L "+price(last.low)+" · C "+price(last.close);
   chartError(data.unplacedMarkers?data.unplacedMarkers+" saved source markers are outside this candle window. No candles were invented.":"");
  }catch(error){
   if(seq===model.chartSeq)chartError(String(error?.message??error));
  }finally{if(seq===model.chartSeq)model.chartLoading=false;}
 }
 function openTradeChart(position){
  if(!position)return;
  model.chartPositionId=position.id;model.chartTimeframe="30m";model.chartLastFetchAt=0;
  $("tradeDetailPanel").hidden=false;
  document.querySelectorAll("[data-chart-tf]").forEach(x=>x.classList.toggle("active",x.dataset.chartTf===model.chartTimeframe));
  updateChartSummary(position);
  renderChartFootprint(position);
  $("tradeDetailPanel").scrollIntoView?.({behavior:"smooth",block:"start"});
  void loadTradeChart(position,true);
 }
 function closeTradeChart(){
  model.chartPositionId=null;model.chartSeq++;model.chartLoading=false;
  $("tradeDetailPanel").hidden=true;
 }
 function renderV8LeverageChallenger(){
  const s=model.challenger;if(!s)return;
  const positions=s.positions??[],pending=s.pending??[],closed=s.closed??[],stats=s.stats??{};
  $("v8ChallengerStatus").textContent=s.enabled===false?
   "UNAVAILABLE · PAPER ONLY":"ACTIVE EXPERIMENT · PAPER ONLY";
  $("v8ChallengerOpenCount").textContent=String(positions.length);
  $("v8ChallengerPendingCount").textContent=String(pending.length);
  $("v8ChallengerClosedCount").textContent=String(closed.length);
  $("v8ChallengerNet").textContent=money(stats.netUSDT,4);
  $("v8ChallengerNet").className=signClass(stats.netUSDT);
  $("v8ChallengerWinRate").textContent=finite(stats.winRatePct)?
   fmt(stats.winRatePct,1)+"% win rate · "+stats.wins+" wins / "+stats.losses+" losses":
   "No closed sample · "+(stats.count??0)+" closes";
  $("v8ChallengerPositions").innerHTML=positions.length?'<div class="challenger-row-list">'+
   positions.map(p=>'<div class="challenger-row"><b>'+esc(p.coin)+'USDT · '+esc(p.side)+
    ' · '+esc(p.leverage)+'×</b><span>Entry '+esc(price(p.entryPrice))+
    ' · SL '+esc(price(p.stopPrice))+' · TP '+esc(price(p.targetPrice))+
    '</span><small>Risk '+esc(fmt(p.plannedStopRiskPctOfMargin,2))+
    '% margin · pullback '+esc(fmt(p.pullbackPct,3))+
    '% · '+esc(p.markStatus==="FRESH_SPOT_TOP_OF_BOOK_INDICATIVE"?
     money(p.indicativeNetPnlUSDT,4):"Spot mark unavailable")+'</small></div>').join("")+
   '</div>':'<div class="empty-state">No open challenger positions.</div>';
  $("v8ChallengerPending").innerHTML=pending.length?'<div class="challenger-row-list">'+
   pending.map(p=>'<div class="challenger-row"><b>'+esc(p.coin)+'USDT · '+esc(p.side===1?"LONG":"SHORT")+
    '</b><span>'+esc(p.phase.replaceAll("_"," "))+'</span><small>Pullback observed: '+
    esc(fmt(p.maxPullbackPct,3))+'% · source opened '+esc(riyadh(p.sourceEntryAt))+'</small></div>').join("")+
   '</div>':'<div class="empty-state">No pending retests. New entries must pass the freshness and footprint gates.</div>';
  const recent=closed.slice().sort((a,b)=>Date.parse(b.exitAt||0)-Date.parse(a.exitAt||0)).slice(0,20);
  $("v8ChallengerClosedRows").innerHTML=recent.length?recent.map(t=>'<tr><td><b>'+
   esc(t.coin)+'USDT · '+esc(t.side)+'</b></td><td>'+esc(t.leverage)+'×</td><td>'+
   esc(price(t.entryPrice))+' → '+esc(price(t.exitPrice))+'</td><td class="'+signClass(t.netPnlUSDT)+'">'+
   esc(money(t.netPnlUSDT,4))+'</td><td>'+esc(t.sourceExitReason)+'</td><td>'+
   esc(riyadh(t.exitAt))+'</td></tr>').join(""):'<tr><td colspan="6">No challenger closes yet.</td></tr>';
  $("v8ChallengerNote").textContent=s.note||"No automatic promotion; separate paper ledger.";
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
  const selected=model.chartPositionId?all.find(p=>p.id===model.chartPositionId):null;
  if(selected){
   updateChartLevels(selected);
   renderChartFootprint(selected);
   if(!$("tradeDetailPanel").hidden&&!model.chartLoading&&Date.now()-model.chartLastFetchAt>15000)
    void loadTradeChart(selected,false);
  }
  renderDenied();renderClosed();renderPortfolio();renderV8LeverageChallenger();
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
 $("exportClosedCsv").addEventListener("click",exportClosedCsv);
 $("logoutButton").addEventListener("click",logout);
 $("engineFilter").addEventListener("change",render);
 $("coinSearch").addEventListener("input",render);
 $("positionGrid").addEventListener("click",event=>{
  const card=event.target.closest?.("[data-trade-id]");if(!card)return;
  const position=model.snapshot?.positions?.find(p=>p.id===card.dataset.tradeId);
  if(position)openTradeChart(position);
 });
 $("positionGrid").addEventListener("keydown",event=>{
  if(event.key!=="Enter"&&event.key!==" ")return;
  const card=event.target.closest?.("[data-trade-id]");if(!card)return;
  event.preventDefault();const position=model.snapshot?.positions?.find(p=>p.id===card.dataset.tradeId);
  if(position)openTradeChart(position);
 });
 $("closeTradeDetail").addEventListener("click",closeTradeChart);
 document.querySelectorAll("[data-chart-tf]").forEach(button=>button.addEventListener("click",()=>{
  const tf=button.dataset.chartTf;if(!["5m","15m","30m","1h","4h"].includes(tf)||tf===model.chartTimeframe)return;
  model.chartTimeframe=tf;model.chartLastFetchAt=0;
  document.querySelectorAll("[data-chart-tf]").forEach(x=>x.classList.toggle("active",x===button));
  const position=model.snapshot?.positions?.find(p=>p.id===model.chartPositionId);
  if(position)void loadTradeChart(position,true);
 }));
 document.addEventListener("visibilitychange",()=>{if(!document.hidden&&model.token)void loadSnapshot();});
 if(model.token){void loadSnapshot();startPolling();}
 else showAuth();
})();
