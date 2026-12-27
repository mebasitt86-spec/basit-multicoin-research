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
 historySeq:0,loadingOverview:false,loadingChart:false,chartKey:null};
let authRequired=false;
let deskData=null,deskTab="open",deskBusy=false,deskSeq=0,deskHistoryAt=0,deskReceipt=0,deskRequestMs=0,deskError=false,deskMarkup=null;
const FOLLOW_KEY="basit-active-paper-follow-ids-v1";
function readFollows(){try{const a=JSON.parse(localStorage.getItem(FOLLOW_KEY)||"[]");return new Set(Array.isArray(a)?a.filter(v=>typeof v==="string"&&v.length<180).slice(-500):[]);}catch{return new Set();}}
let deskFollows=readFollows();
function clearDesk(){
 deskSeq++;deskData=null;deskHistoryAt=0;deskReceipt=0;deskRequestMs=0;deskError=false;deskMarkup=null;
 if($("deskAllTotals"))$("deskAllTotals").innerHTML='<p class="empty">Sign in to view totals.</p>';
 for(const id of ["deskOpenCount","deskClosedCount"])if($(id))$(id).textContent="—";
 if($("deskEngineTotals"))$("deskEngineTotals").textContent="";
 if($("strategyCompetitionNote"))$("strategyCompetitionNote").textContent="Sign in to view.";if($("strategyCompetitionRows"))$("strategyCompetitionRows").innerHTML='<tr><td colspan="8">Sign in to view.</td></tr>';
 if($("deskUpdated"))$("deskUpdated").textContent="Sign in to view";
 if($("deskRows")){$("deskRows").innerHTML='<p class="empty">Sign in to view saved positions and exits.</p>';}
}
function renderDesk(){
 if(authRequired||!deskData)return;
 const d=deskData,host=$("deskRows");if(!host)return;
 const filter=$("deskEngine").value,search=$("deskSearch").value.trim().toUpperCase();
 const match=r=>(filter==="all"||r.engine===filter)&&(!search||(r.coin+"USDT").includes(search));
 const display=r=>{
  const m=r.displayMark,age=Number.isFinite(m?.ageMs)?m.ageMs+deskRequestMs+Math.max(0,performance.now()-deskReceipt):NaN;
  return m?.displayOnly===true&&m.executionEligible===false&&Number.isFinite(m.netUnrealizedUSDT)&&Number.isFinite(age)&&age>=0&&age<=1500?{...m,age}:null;
 };
 const priced=r=>!!display(r);
 const currentPnL=r=>display(r)?.netUnrealizedUSDT??null;
 const deskPnl=v=>Number.isFinite(v)?(v>0?"+":"")+f(v,4)+" USDT":"UNAVAILABLE";
 $("deskOpenCount").textContent=d.open.length;$("deskClosedCount").textContent=d.closed.length;
 const snapshotAge=deskRequestMs+Math.max(0,performance.now()-deskReceipt),snapshotFresh=Number.isFinite(snapshotAge)&&snapshotAge<=1500;
 $("deskUpdated").textContent=(deskError?"RECONNECTING":snapshotFresh?"● FRESH · quote ≤1.5s":"STALE / WAITING FOR FRESH QUOTE")+" · "+new Date(d.asOf).toLocaleTimeString("en-GB",{timeZone:"Asia/Riyadh",hour12:false})+" Riyadh";
 const stats=d.engines.map(g=>{
  const positions=d.open.filter(r=>r.engine===g.engine);
  const marked=positions.filter(priced).length;
  const v=g.available&&!g.invalidRows&&snapshotFresh&&marked===positions.length?positions.reduce((a,r)=>a+currentPnL(r),0):null;
  const realized=g.available&&Number.isFinite(g.ledgerRealizedNetUSDT)?g.ledgerRealizedNetUSDT:null;
  return {...g,marked,v,realized,combined:Number.isFinite(realized)&&Number.isFinite(v)?realized+v:null};
 });
 const metric=(label,value,detail="")=>'<div class="desk-kpi"><small>'+e(label)+'</small><strong class="'+signedClass(value)+'">'+deskPnl(value)+'</strong><small>'+e(detail)+'</small></div>';
 const active=stats.filter(g=>g.available),sum=k=>active.length===stats.length&&active.every(g=>Number.isFinite(g[k]))?active.reduce((a,g)=>a+g[k],0):null;
 $("deskAllTotals").innerHTML=metric("TOTAL REALIZED",sum("realized"),"All independent active ledgers")+metric("TOTAL UNREALIZED",sum("v"),stats.reduce((a,g)=>a+g.marked,0)+"/"+d.open.length+" open positions priced")+metric("TOTAL NET PNL",sum("combined"),"Realized + unrealized · not one wallet");
 $("deskEngineTotals").innerHTML=stats.map(g=>'<section class="desk-engine-card"><div class="desk-engine-heading"><b>'+e(g.engine)+'</b><small>'+e(g.engine==="V4"?"PRIMARY PAPER TEST":"EXPERIMENT")+' · '+(g.available?g.open+' open / '+g.closed+' closed':"UNAVAILABLE")+'</small></div><div class="desk-engine-kpis">'+metric("Realized",g.realized)+metric("Unrealized",g.v,g.marked+"/"+g.open+" priced")+metric("Total net",g.combined)+'</div></section>').join("");
 if($("strategyCompetitionRows")){
  $("strategyCompetitionNote").textContent=(d.overlappingClosedGroups??0)+" matching trade outcomes across engines; independent experiments, not independent evidence. Retained history only; no live strategy is qualified.";
  $("strategyCompetitionRows").innerHTML=d.engines.map(g=>{
   const p=g.performance??{};return '<tr><td><b>'+e(g.engine)+'</b></td><td>'+e(g.available?g.closed+" / "+f(p.winRatePct,1)+"%":"—")+'</td><td class="'+signedClass(g.realizedNetUSDT)+'">'+e(f(g.realizedNetUSDT,4))+'</td><td>'+e(f(p.profitFactor,2))+'</td><td>'+e(f(p.expectancyUSDT,4))+'</td><td>'+e(f(p.closedDrawdownUSDT,4))+'</td><td>'+e(f(p.recordedFeesUSDT,4))+'</td><td>'+e(p.assessment?.replaceAll("_"," ")??"UNAVAILABLE")+(p.historyReconciled===false?" · RETAINED HISTORY DIFFERS":"")+'</td></tr>';
  }).join("");
 }
 if($("strategyExecutionRows")){
  const pf=v=>Number.isFinite(v)?f(v,2):"—";
  const cohort=v=>v?String(v.closed??0)+" · "+String(v.wins??0)+"/"+String(v.losses??0):"—";
  const netPf=v=>v?deskPnl(v.netUSDT)+" / "+pf(v.profitFactor):"—";
  $("strategyExecutionRows").innerHTML=d.engines.map(g=>{
   const x=g.performance?.executionBreakdown??{},q=x.observedQuoteExit,h=x.candleFallbackExit;
   const unknown=(x.otherOrUnknownExit?.unverifiedEntryCount??0);
   return "<tr><td><b>"+e(g.engine)+"</b></td><td>"+e(cohort(q))+"</td><td class=\""+signedClass(q?.netUSDT)+"\">"+e(netPf(q))+"</td><td>"+e(cohort(h))+"</td><td class=\""+signedClass(h?.netUSDT)+"\">"+e(netPf(h))+"</td><td>"+e(String(unknown))+"</td></tr>";
  }).join("");
  const z=d.duplicateNeutralizedOutcome;
  $("strategyDedupSummary").textContent=z?
   "Duplicate-neutralized research outcomes: "+z.uniqueOutcomeRows+" unique / "+z.closedOutcomeRows+" engine rows ("+z.duplicateRowsRemoved+" duplicate rows removed). Outcome net "+deskPnl(z.deduplicatedOutcomeNetUSDT)+" versus summed engine net "+deskPnl(z.summedEngineNetUSDT)+". This is a research comparison, not funded portfolio PnL; isolated wallets remain unchanged.":
   "Cross-engine duplicate outcome summary is unavailable.";
 }
 const rows=(deskTab==="open"?d.open:deskTab==="closed"?d.closed:[...d.open,...d.closed].filter(r=>deskFollows.has(r.id))).filter(match);
 const format=(label,value)=>'<div><small>'+label+'</small><b>'+value+'</b></div>';
 const card=r=>{
  const isOpen=!r.exitAt,v=isOpen?currentPnL(r):r.netPnl,follow=deskFollows.has(r.id),m=isOpen?display(r):null;
  return '<article class="desk-trade"><div class="desk-trade-head"><div><button type="button" class="desk-symbol" data-desk-coin="'+e(r.coin)+'">'+e(r.coin)+'USDT</button> <span class="'+(r.side==="SHORT"?"negative":"positive")+'">'+e(r.side)+'</span> <span class="desk-engine">'+e(r.engine)+'</span><small>'+e(r.timeframe)+' · '+e(riya(r.entryAt))+(r.experimental?' · EXPERIMENT':' · PRIMARY PAPER TEST')+'</small></div><div class="desk-net"><strong class="'+signedClass(v)+'">'+deskPnl(v)+'</strong><small>'+(isOpen?(m?f(m.returnOnNotionalPct,2)+"% on notional · indicative":"Unrealized unavailable"):"Realized")+'</small></div></div>'+
   (isOpen?'<div class="desk-current-price"><small>Exit-side quote · '+(r.side==="SHORT"?"Spot ask":"Spot bid")+'</small><strong class="'+signedClass(m?r.side==="SHORT"?r.entry-m.observedSidePrice:m.observedSidePrice-r.entry:null)+'">'+(m&&Number.isFinite(m.observedSidePrice)?px(m.observedSidePrice):"UNAVAILABLE")+'</strong><small>'+(m?"Bid "+px(m.bidPrice)+" · Ask "+px(m.askPrice)+" · Mid "+px(m.midPrice)+" · "+f(m.age/1000,2)+"s old":"No quote within 1.5s · P&amp;L not priced")+'</small></div>':'')+
   '<div class="desk-levels">'+format("Entry",px(r.entry))+format(isOpen?"Est. exit incl. slippage":"Exit",isOpen?(m?px(m.indicativeExitPrice):"—"):px(r.exit))+format("Stop loss",px(r.stop))+format("Take profit",px(r.target))+format("Qty",px(r.qty))+format(isOpen?"Notional":"Closed",isOpen?f(r.notional,2)+" USDT":e(riya(r.exitAt)))+'</div>'+
   '<div class="desk-trade-foot"><small>'+e(isOpen?(m?("Indicative "+(m.source==="SPOT_REST_SAMPLE"?"REST":"Spot stream")+" · "+f(m.age/1000,1)+"s old"+(m.wideSpread?" · WIDE SPREAD":"")+(m.depthInsufficient?" · LOW DEPTH":"")):"No recent valid quote"):r.reason+" · "+r.executionSource)+'</small><button type="button" class="button desk-follow '+(follow?"selected":"")+'" data-desk-follow="'+e(r.id)+'" aria-pressed="'+follow+'">'+(follow?"★ Following":"☆ Follow for testing")+'</button></div><small class="desk-policy">'+e(r.policy??"Unknown policy")+'</small></article>';
 };
 const markup=(d.invalidCount?'<p class="error">Some invalid saved rows were excluded: '+d.invalidCount+'</p>':'')+(rows.length?rows.map(card).join(""):'<p class="empty">'+(deskTab==="watch"?"No matching followed trades. Use the star on a saved position or exit.":deskTab==="open"?"No matching open paper positions.":"No matching saved closed trades.")+'</p>');
 if(deskMarkup!==markup){host.innerHTML=markup;deskMarkup=markup;}
 if(deskTab==="watch"){
  const retained=new Set([...d.open,...d.closed].map(r=>r.id));
  const missing=[...deskFollows].filter(x=>!retained.has(x)).length;
  if(missing&&!host.querySelector(".desk-retained-note"))host.insertAdjacentHTML("beforeend",'<p class="fine desk-retained-note">'+missing+' followed IDs are not in retained history; no result inferred.</p>');
 }
}
async function loadDesk(){
 if(authRequired||deskBusy)return;
 deskBusy=true;const seq=++deskSeq;
 try{
  const full=!deskData||Date.now()-deskHistoryAt>=15000;
  let requestAt=performance.now();
  let d=await get("/api/paper/active-trade-desk?scope=all"+(full?"":"&live=1"));
  if(!full&&d.historyRevision!==deskData?.historyRevision){
   requestAt=performance.now();d=await get("/api/paper/active-trade-desk?scope=all");
  }
  if(authRequired||seq!==deskSeq)return;
  if(d.mode!=="ACTIVE_PAPER_TRADE_DESK"||d.paperOnly!==true||d.realOrders!==false||d.historyImported!==false||!Array.isArray(d.open)||!Array.isArray(d.engines)||typeof d.historyRevision!=="string")throw Error("Unverified trade desk");
  if(d.historyIncluded===true&&Array.isArray(d.closed)){deskHistoryAt=Date.now();}
  else if(d.historyIncluded===false&&deskData&&d.historyRevision===deskData.historyRevision){d={...d,closed:deskData.closed};}
  else throw Error("Unverified closed history");
  if(deskData&&Date.parse(d.asOf)<Date.parse(deskData.asOf))return;
  deskReceipt=performance.now();deskRequestMs=deskReceipt-requestAt;deskError=false;
  deskData=d;renderDesk();
 }catch(err){if(!authRequired&&seq===deskSeq){deskError=true;if(deskData)renderDesk();else $("deskUpdated").textContent="Data unavailable · retrying";}}
 finally{deskBusy=false;}
}

// Guest and expired-session screens must not show stale saved private data or
// false "zero trades" counts. These are UI-only changes, never paper-ledger edits.
function showSignIn(){
 authRequired=true;
 clearDesk();
 // Never retain a rejected key; keep all private balances and markers hidden.
 if(!portal)sessionStorage.removeItem("basitAdminToken");
 $("logout").hidden=true;
 model.chartSeq++;model.historySeq++;
 model.snapshot=null;model.coinHistory=null;model.chartKey=null;
 if(model.series){
  try{wipeLines();model.series.setData([]);model.seriesMarkers?.setMarkers?.([]);}catch{}
 }
 const put=(id,value)=>{const el=$(id);if(el)el.textContent=value;};
 for(const id of ["totalRealized","totalClosed","totalOpen","totalUnrealized",
  "positionsCount","coinEquity","coinEstimatedEquity","coinRealized",
  "coinUnrealized","coinClosed","coinEdge"])
  put(id,"SIGN IN TO VIEW");
 for(const id of ["totalRealized","totalUnrealized","coinRealized","coinUnrealized",
  "coinEstimatedEquity"]){const el=$(id);if(el)el.className="";}
 put("coinInitial","—");
 put("openLimit","Private open-position count");
 put("quoteCoverage","Paper positions and price marks require sign-in.");
 put("lastUpdate","Sign in to load the saved V4 paper ledger.");
 put("v4TelegramStatus","TELEGRAM: Sign in to view delivery status.");
 put("goldPaperStatus","Sign in to view");put("goldPaperDecision","Sign in to view signal decision.");
 if($("goldPaperTotals"))$("goldPaperTotals").innerHTML='<p class="empty">Sign in to view gold balances.</p>';
 if($("goldPaperOpen"))$("goldPaperOpen").innerHTML='<p class="empty">Sign in to view.</p>';
 if($("goldPaperClosed"))$("goldPaperClosed").innerHTML='<tr><td colspan="6">Sign in to view.</td></tr>';
 for(const k of ["Status","Decision","Totals","Open","Closed"]){const el=$("goldH1Paper"+k);if(el){if(k==="Closed")el.innerHTML='<tr><td colspan="6">Sign in to view.</td></tr>';else el.textContent="Sign in to view.";}}
 for(const k of ["Status","Decision","Totals","Open","Closed"]){const el=$("silverPaper"+k);if(el){if(k==="Closed")el.innerHTML='<tr><td colspan="6">Sign in to view.</td></tr>';else el.textContent="Sign in to view.";}}
 put("bitgetMetalsStatus","Sign in to view independent market samples.");
 const bitgetRows=$("bitgetMetalsRows");if(bitgetRows)bitgetRows.innerHTML='<tr><td colspan="5">Sign in to view Bitget samples.</td></tr>';
 put("blockedOutcomeStatus","Sign in to view blocked-signal research.");
 put("unfilledShortResearch","Sign in to view expired SHORT research.");
 for(const id of ["v4OverlapStatus","v4OverlapCurrent","v4OverlapHistory","v4OverlapShadow"])put(id,"Sign in to view.");
 put("oiReversalStatus","Sign in to view");put("oiReversalCounts","Sign in to view.");put("oiReversalLatest","Sign in to view.");
 const blockedRows=$("blockedOutcomeRows");if(blockedRows)blockedRows.innerHTML='<tr><td colspan="6">Sign in to view research.</td></tr>';
 put("metalsArchiveStatus","Sign in to view historical research.");
 const archiveRows=$("metalsArchiveRows");if(archiveRows)archiveRows.innerHTML='<tr><td colspan="6">Sign in to view historical archive.</td></tr>';
 put("metalsDirectStatus","Sign in to view separate metals feed verification.");
 const metalRows=$("metalsDirectRows");if(metalRows)metalRows.innerHTML='<tr><td colspan="5">Sign in to view metals feed checks.</td></tr>';
 put("failedLongPilotStatus","Sign in to view pilot.");
 const pilotRows=$("failedLongPilotRows");if(pilotRows)pilotRows.innerHTML='<tr><td colspan="5">Sign in to view pilot.</td></tr>';
 put("dailyMacroStatus","Sign in to view");put("dailyMacroRows","Sign in to view.");if($("contextOutcomeRows"))$("contextOutcomeRows").innerHTML='<tr><td colspan="5">Sign in to view.</td></tr>';
 put("derivativeStatus","Sign in to view");if($("derivativeRows"))$("derivativeRows").innerHTML='<tr><td colspan="7">Sign in to view.</td></tr>';
 put("correlationStatus","Sign in to view");put("metalResearchStatus","Sign in to view");put("correlationSummary","Sign in to view risk context.");
 for(const [id,n] of [["correlationRows",4],["correlationPairs",4],["metalResearchRows",6]])if($(id))$(id).innerHTML='<tr><td colspan="'+n+'">Sign in to view.</td></tr>';
 if($("venueEvidenceRows"))$("venueEvidenceRows").innerHTML='<tr><td colspan="5">Sign in to view research.</td></tr>';
  put("venueStatus","Sign in to view");if($("venueRows"))$("venueRows").innerHTML='<tr><td colspan="6">Sign in to view research.</td></tr>';
  put("strategyName","Structural retest · 30m entries");put("executionStatus","Sign in to view");put("executionNotes","Sign in to view.");if($("executionRows"))$("executionRows").innerHTML='<tr><td colspan="7">Sign in to view.</td></tr>';put("structuralStatus","Sign in to view");if($("structuralRows"))$("structuralRows").innerHTML='<tr><td colspan="7">Sign in to view.</td></tr>';
  put("extendedStatus","Sign in to view");if($("extendedRows"))$("extendedRows").innerHTML='<tr><td colspan="7">Sign in to view research.</td></tr>';
  put("fastStatus","Sign in to view");if($("fastRows"))$("fastRows").innerHTML='<tr><td colspan="7">Sign in to view research.</td></tr>';
 put("v7Status","Sign in to view");if($("v7Rows"))$("v7Rows").innerHTML='<tr><td colspan="9">Sign in to view V7.</td></tr>';
 put("expansionStatus","Sign in to view");
 const expansionRows=$("expansionRows");if(expansionRows)expansionRows.innerHTML='<tr><td colspan="7">Sign in to view research.</td></tr>';
 put("v5ForwardStatus","Sign in to view independent V5 forward results.");
 const shadowRows=$("v5ForwardRows");if(shadowRows)shadowRows.innerHTML='<tr><td colspan="7">Sign in to view V5 research results.</td></tr>';
 put("lastOhlc","Sign in to load protected market candles.");
 put("chartTime","Chart data unavailable while signed out.");
 put("liquidityInfo","Sign in to load liquidity estimates.");
 put("selectedPosition","Sign in to view any saved position, stop, target and open PnL.");
 put("setupState","Sign in to view saved V4 setups.");
 put("v4PolicyAttribution","Sign in to view saved strategy performance.");
 put("v4SignalFunnel","Sign in to view confirmed closed-bar signals and entry blockers.");
 put("v4PositionIntegrity","Sign in to check saved position integrity and quote evidence.");
 put("v4FrequencyStatus","Sign in to view");
 put("v4FrequencySummary","Sign in to view the isolated frequency challenger.");
 const frequencyRows=$("v4FrequencyRows");if(frequencyRows)frequencyRows.innerHTML='<tr><td colspan="6">Sign in to view challenger positions and results.</td></tr>';
 put("v4HistoricalResults","Sign in to load historical strategy research.");
 const market=$("marketList");if(market)
  market.innerHTML='<p class="empty">Sign in to see coin balances and open positions.</p>';
 const cards=$("positionCards");if(cards)
  cards.innerHTML='<p class="empty">Sign in to view saved V4 positions. An unknown count is not zero.</p>';
 const history=$("coinHistory");if(history)
  history.innerHTML='<tr><td colspan="7">Sign in to view saved V4 exits. No trade count is available while signed out.</td></tr>';
 const notice=$("v4AuthNotice");if(notice)notice.hidden=false;
 for(const k of ["v10","v11","exitStudy"]){put(k+"Status","Sign in to view");if($(k+"Rows"))$(k+"Rows").innerHTML='<tr><td colspan="6">Sign in to view.</td></tr>';}
 put("serverStatus","SIGN-IN REQUIRED");put("v9Status","Sign in to view");if($("v9Rows"))$("v9Rows").innerHTML='<tr><td colspan="6">Sign in to view.</td></tr>';put("v8Status","Sign in to view");if($("v8Rows"))$("v8Rows").innerHTML='<tr><td colspan="6">Sign in to view.</td></tr>';put("v8bStatus","Sign in to view");if($("v8bRows"))$("v8bRows").innerHTML='<tr><td colspan="6">Sign in to view.</td></tr>';put("lossDefenseStatus","Sign in to view V4 risk mode");
 put("liveStatus","PLEASE SIGN IN");
 put("chartError","Sign in to load protected chart and trading data.");
}
function clearSignIn(){
 authRequired=false;
 const notice=$("v4AuthNotice");if(notice)notice.hidden=true;
 const hint=$("v4LoginError");if(hint)hint.textContent="";
}
function connectV4LocalKey(raw){
 const token=String(raw??"").trim();
 if(portal||token.length<32){
  const hint=$("v4LoginError");if(hint)hint.textContent=
   "Enter the complete administrator access key (at least 32 characters).";
  return false;
 }
 sessionStorage.setItem("basitAdminToken",token);
 clearSignIn();
 $("logout").hidden=false;
 void updateAll(true);
 return true;
}
async function get(path){
 if(authRequired)throw Error("SIGN_IN_REQUIRED");
 const token=sessionStorage.getItem("basitAdminToken")||"";
 let failure;
 for(let i=0;i<3;i++){
  try{
   const r=await fetch(base+path,{method:"GET",credentials:"same-origin",cache:"no-store",
    headers:{Accept:"application/json",...(portal?{"X-Basit-UI":"1"}:{}),
     ...(token?{Authorization:"Bearer "+token}:{})}});
   if([502,503,504].includes(r.status)&&i<2){await pause(300+i*500);continue;}
   const v=await r.json();
   if(r.status===401||r.status===403){
    showSignIn();
    const hint=$("v4LoginError");if(hint)hint.textContent=
     "Access key not accepted. Verify this service's ADMIN_TOKEN in Railway.";
    throw Error("SIGN_IN_REQUIRED");
   }
   if(!r.ok){
    const problem=Error(v.error??"Research data HTTP "+r.status);
    problem.noRetry=true;throw problem;
   }
   return v;
  }catch(err){
   failure=err;
   // Guest or invalid token must not trigger repeated 401 calls every 4s.
   if(authRequired||err?.noRetry)throw err;
   if(i<2&&(/fetch|network|connection/i).test(String(err?.message)))await pause(400);
  }
 }
 throw failure;
}
function coinRow(){return model.snapshot?.coins?.find(x=>x.coin===model.selected)??null;}
function selectCoin(coin){
 if(!model.snapshot?.coins?.some(x=>x.coin===coin))return;
 model.selected=coin;
 $("symbolTitle").textContent=coin;$("chartTitle").textContent=coin+"USDT · Spot";
 const spotLink=$("binanceSpotChartLink");if(spotLink)spotLink.href="https://www.binance.com/en/trade/"+encodeURIComponent(coin)+"_USDT?type=spot";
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
function pilotOpenMark(c){
 if(!c.open)return "";
 const m=c.mark;
 return m?.markStatus==="FRESH_EXECUTABLE_SIDE_ESTIMATE"&&Number.isFinite(m.netUnrealizedUSDT)?
  '<br><small class="'+signedClass(m.netUnrealizedUSDT)+'">Open net '+e(pnl(m.netUnrealizedUSDT))+'</small>':
  '<br><small>Open PnL unavailable · '+e(m?.markStatus??"NO_QUOTE")+'</small>';
}
function renderFailedLongPilot(p,error){
 const status=$("failedLongPilotStatus"),rows=$("failedLongPilotRows");if(!status||!rows)return;
 if(p?.mode!=="FAILED_LONG_FOUR_COIN_FORWARD_PILOT"||p.paperOnly!==true||p.realOrders!==false||p.separateFromV4!==true){
  status.textContent="Pilot unavailable"+(error?": "+String(error):"");rows.innerHTML='<tr><td colspan="5">No verified pilot data.</td></tr>';return;
 }
 status.textContent="EXPERIMENT ONLY · "+p.initialized+"/4 initialized · "+p.open+" open · "+p.closed+" closed · "+pnl(p.netUSDT);
 rows.innerHTML=p.coins.map(c=>'<tr><td>'+e(c.coin)+'</td><td>'+e(c.error??(c.open?c.open.side+" OPEN":c.pending?"PENDING SHORT":c.initialized?"SCANNING":"WARMUP"))+'</td><td>'+
  (c.open?px(c.open.entry)+" / "+px(c.open.stop)+" / "+px(c.open.target):"—")+'</td><td>'+e(c.closed)+'</td><td>'+e(pnl(c.realizedNetUSDT))+pilotOpenMark(c)+'</td></tr>').join("");
}
function renderUnfilledShortResearch(a){
 const host=$("unfilledShortResearch");if(!host)return;
 if(a?.mode!=="V4_EXPIRED_SHORT_COUNTERFACTUAL"||a.paperOnly!==true||a.tradeLedgerModified!==false){host.textContent="Expired SHORT outcome evidence not available.";return;}
 const c=a.counts;
 host.innerHTML='<p class="fine">Recorded '+e(c.recorded)+' · compared '+e(c.compared)+' · pending '+e(c.pending)+' · unavailable '+e(c.unavailable)+' · hypothetical base '+e(pnl(c.base.netUSDT))+' · stressed '+e(pnl(c.stress.netUSDT))+'</p>'+
 Object.entries(a.byFirstDenial).map(([k,v])=>'<p class="fine">'+e(k)+' · '+e(v.compared)+' compared · base '+e(pnl(v.base.netUSDT))+' · stress '+e(pnl(v.stress.netUSDT))+'</p>').join("");
}
function renderMacroAndContext(m,expansion){
 const status=$("dailyMacroStatus"),rows=$("dailyMacroRows"),out=$("contextOutcomeRows");if(!status||!rows||!out)return;
 const valid=m?.mode==="PUBLISHED_DAILY_MACRO_CONTEXT_ONLY"&&m.realOrders===false&&m.intradaySynchronized===false;
 status.textContent=valid?"Daily reference · not live":"Initializing / unavailable";
 const format=(label,x,unit)=>'<p><b>'+e(label)+'</b> · '+(Number.isFinite(x?.value)?f(x.value,4)+e(unit):"UNAVAILABLE")+' · '+e(x?.observationDate??"No observation")+' · '+e(x?.status??"UNKNOWN")+'</p>';
 rows.innerHTML=valid?format("US10Y",m.yieldDaily,"%")+format("Fed broad dollar index (not DXY)",m.dollar,"")+'<p>DXY · No verified live feed</p>':'<p>No verified daily reference.</p>';
 const profiles=expansion?.mode==="EXPANSION_SIGNAL_RESEARCH_ONLY"&&Array.isArray(expansion.rows)?expansion.rows:[];
 const entries=profiles.filter(x=>x.contextOutcomes?.retained>0).flatMap(x=>{
  const v=x.contextOutcomes,p=e(x.id),coverage=e(v.matched+"/"+v.retained),cohorts=Object.entries(v.cohorts??{});
  return cohorts.length?cohorts.map(([k,c])=>'<tr><td>'+p+'</td><td>'+coverage+'</td><td>'+e(k)+'</td><td>'+e(pnl(c.baseNet))+' / '+e(c.baseN)+'</td><td>'+e(pnl(c.stressNet))+' / '+e(c.stressN)+'</td></tr>'):['<tr><td>'+p+'</td><td>'+coverage+'</td><td>NO MATCHED CONTEXT</td><td>—</td><td>—</td></tr>'];
 });
 out.innerHTML=entries.length?entries.join(""):'<tr><td colspan="5">No completed prospective candidate outcomes yet.</td></tr>';
}
function renderDerivativeContext(r,error){
 const status=$("derivativeStatus"),rows=$("derivativeRows");if(!status||!rows)return;
 if(r?.mode!=="BITGET_DERIVATIVES_CONTEXT_ONLY"||r.realOrders!==false||r.canChangeRisk!==false||!Array.isArray(r.rows)){status.textContent=error?"Unavailable · "+String(error).slice(0,100):"Initializing";rows.innerHTML='<tr><td colspan="7">No verified snapshot.</td></tr>';return;}
 status.textContent=r.current+"/"+r.symbols+" current · "+r.with15m+" with 15m comparison"+(r.error?" · ERROR":"");
 const pct=(v,d=3)=>Number.isFinite(v)?f(v,d)+"%":"—";
 rows.innerHTML=r.rows.map(x=>{
 const fresh=x.state==="CURRENT";
 return '<tr><td><b>'+e(x.symbol)+'</b><br><small>'+e(x.state)+(fresh?' · '+e(riya(x.at)):x.error?' · '+e(x.error):'')+'</small></td><td>'+ (fresh?pct(x.fundingRatePct,4):"—")+'</td><td>'+(fresh?f(x.openInterestProviderUnits,3):"—")+'</td><td>'+(fresh?f(x.basisBps,2)+" bps":"—")+'</td><td>'+(fresh?pct(x.oiChange15mPct):"—")+'</td><td>'+(fresh?pct(x.priceChange15mPct):"—")+'</td><td>'+e(fresh?x.interpretation:"UNAVAILABLE")+'</td></tr>';
 }).join("");
}
function renderV4Overlap(r){
 const status=$("v4OverlapStatus"),current=$("v4OverlapCurrent"),history=$("v4OverlapHistory"),shadow=$("v4OverlapShadow");
 if(!status||!current||!history||!shadow)return;
 if(authRequired){for(const el of [status,current,history,shadow])el.textContent="Sign in to view.";return;}
 if(r?.mode!=="V4_SHORT_OVERLAP_RESEARCH_ONLY"||r.paperOnly!==true||r.realOrders!==false||r.createsTrades!==false||r.changesProductionRules!==false||r.status!=="CURRENT"){
  status.textContent="Unavailable / incomplete";current.textContent="No complete verified retained ledger.";history.textContent="No verified overlap cohort.";shadow.textContent="No verified shadow comparison.";return;
 }
 const fmt=x=>x.closed+" closed / "+x.wins+" wins · "+f(x.netUSDT,4)+" USDT · "+f(x.netR,3)+"R"+(x.pending?" · "+x.pending+" pending":"");
 status.textContent="Research only";
 current.textContent=r.currentShorts+" active paper SHORT(s) · "+(r.nextShortWouldOverlap?"Next short would overlap existing exposure.":"No existing short exposure.")+" Active rules unchanged.";
 history.textContent="Actual overlapping: "+fmt(r.overlapping)+" | Non-overlapping: "+fmt(r.nonOverlapping);
 shadow.textContent="One-at-a-time shadow retained: "+fmt(r.oneAtATimeShadow.kept)+" | Skipped: "+fmt(r.oneAtATimeShadow.skipped)+" | Actual: "+fmt(r.actual);
}
function renderOIReversal(r){
 const status=$("oiReversalStatus"),counts=$("oiReversalCounts"),latest=$("oiReversalLatest");if(!status||!counts||!latest)return;
 if(authRequired){status.textContent="Sign in to view";counts.textContent="Sign in to view.";latest.textContent="Sign in to view.";return;}
 if(r?.mode!=="READ_ONLY_RESEARCH"||r.createsTrades!==false||r.realOrders!==false||r.changesProductionRules!==false){status.textContent="Unavailable";counts.textContent="No verified live observer.";latest.textContent="No evidence yet.";return;}
 const c=r.counts??{};status.textContent="Observing · research only";counts.textContent="Candidates "+(c.candidates??0)+" · pending "+(r.pending??0)+" · reference qualified "+(c.admitted??0)+" · penetrations "+(c.penetrated??0)+" · cost rejected "+(c.costRejected??0)+" · skipped "+(c.skipped??0)+" · invalidated "+(c.invalidated??0)+" · unknown "+(c.unknown??0);
 latest.textContent=r.latest?String(r.latest.coin??"")+" · "+String(r.latest.kind??"UNKNOWN")+" · "+riya(r.latest.at):"Waiting for independent signal evidence.";
}
function renderNewResearch(c,m,error){
 const cs=$("correlationStatus"),cr=$("correlationRows"),cp=$("correlationPairs"),sum=$("correlationSummary");
 const fmt=v=>Number.isFinite(v)?f(v,3):"UNAVAILABLE";
 if(cs&&cr&&cp&&sum){
  if(c?.mode!=="ACTIVE_PAPER_CORRELATION_READ_ONLY"||c.realOrders!==false||c.canChangeRisk!==false){cs.textContent="Unavailable";cr.innerHTML='<tr><td colspan="4">No verified snapshot.</td></tr>';cp.innerHTML=cr.innerHTML;sum.textContent="No verified risk context.";}
  else{cs.textContent=c.pricedCorrelation+"/"+c.open+" positions with BTC correlation";
   sum.textContent=c.long+" LONG / "+c.short+" SHORT · gross notional "+f(c.grossNotional,2)+" USDT · "+c.pairsWithHighConcentration+" highly correlated direction-adjusted pairs · 48 matched 30m returns · "+(c.invalidOrMissingEngines?"INCOMPLETE ENGINE COVERAGE · ":"")+"independent wallets, not one account";
   cr.innerHTML=c.rows.length?c.rows.map(x=>'<tr><td>'+e(x.engine+" / "+x.coin)+'</td><td>'+e(x.side)+'</td><td>'+f(x.notional,2)+'</td><td>'+fmt(x.btcCorrelation)+'</td></tr>').join(""):'<tr><td colspan="4">No verified open positions.</td></tr>';
   cp.innerHTML=c.pairs.length?c.pairs.map(x=>'<tr><td>'+e(x.a+" + "+x.b)+'</td><td>'+fmt(x.returnCorrelation)+'</td><td>'+fmt(x.directionAdjustedCorrelation)+'</td><td>'+e(x.highConcentration?"HIGH":x.directionAdjustedCorrelation==null?"UNAVAILABLE":"BELOW THRESHOLD")+'</td></tr>').join(""):'<tr><td colspan="4">No position pairs.</td></tr>';}
 }
 const ms=$("metalResearchStatus"),mr=$("metalResearchRows");if(!ms||!mr)return;
 if(m?.mode!=="BITGET_METALS_FORWARD_RESEARCH_ONLY"||m.paperEntriesCreated!==false||m.realOrders!==false){ms.textContent=error?"Unavailable · "+String(error).slice(0,100):"Initializing";mr.innerHTML='<tr><td colspan="6">No verified snapshot.</td></tr>';return;}
 ms.textContent=m.rows.filter(x=>x.state==="CURRENT").length+"/"+m.rows.length+" current · research only";
 mr.innerHTML=m.rows.map(x=>'<tr><td>'+e(x.symbol+" · "+x.timeframe+" · "+x.policy)+'</td><td>'+e(x.state)+(x.error?' · '+e(x.error):'')+'</td><td>'+e(x.signals??"—")+' / '+e(x.pending?"YES":"—")+'</td><td>'+e(x.resolved??"—")+'</td><td>'+e(pnl(x.baseNet))+'</td><td>'+e(pnl(x.stressNet))+'</td></tr>').join("");
}
function renderExpansion(r,error){
 const status=$("expansionStatus"),rows=$("expansionRows");if(!status||!rows)return;
 if(!r||r.mode!=="EXPANSION_SIGNAL_RESEARCH_ONLY"||r.paperEntriesCreated!==false||r.realOrders!==false||!Array.isArray(r.rows)){status.textContent=error?"Unavailable · "+String(error).slice(0,100):"Initializing";rows.innerHTML='<tr><td colspan="7">No verified research snapshot.</td></tr>';return;}
 status.textContent=r.current+"/"+r.profiles+" profiles current · "+r.additionalCoins+" new markets · "+r.signals+" forward signals";
 const results=x=>x&&Number.isFinite(x.net)?e(x.n)+" / "+e(pnl(x.net))+" · "+e(x.rejected)+" rejected":"—";
 rows.innerHTML=r.rows.map(c=>'<tr><td><b>'+e(c.coin)+'USDT</b> · '+e(c.tf)+' · '+e(c.model)+" · "+e(c.side??"SHORT")+'</td><td>'+e(c.state)+' · '+e(riya(c.lastClosedAt))+(c.error?'<br><small>'+e(c.error)+'</small>':'')+'</td><td>'+e(c.signals??"—")+'</td><td>'+e(c.pending?"YES":"—")+'</td><td>'+results(c.base)+'</td><td>'+results(c.stress)+'</td><td>'+e(c.missedWindows??"—")+' / '+e(c.skippedBusy??"—")+'</td></tr>').join("");
}
function renderGoldPaper(g,health,error,metal="gold"){
 const symbol=metal==="silver"?"XAGUSDT":"XAUUSDT";
 const status=$(metal+"PaperStatus"),totals=$(metal+"PaperTotals"),open=$(metal+"PaperOpen"),closed=$(metal+"PaperClosed"),decision=$(metal+"PaperDecision");
 if(!status||!totals||!open||!closed||!decision)return;
 if(authRequired||g?.venue!=="BITGET"||g.symbol!==symbol||g.paperOnly!==true||g.realOrders!==false||!Array.isArray(g.trades)||(metal==="goldH1"&&(g.timeframe!=="1h"||g.engine!=="XAU_BITGET_H1_FORWARD_CHALLENGER"||g.researchOnly!==true||g.qualified!==false||g.autoPromotion!==false))){
  status.textContent=authRequired?"Sign in to view":error?"Unavailable · "+String(error).slice(0,100):"Not enabled";
  totals.textContent="No verified metal account.";open.textContent="Unavailable";closed.innerHTML='<tr><td colspan="6">Unavailable</td></tr>';decision.textContent="No verified decision.";return;
 }
 const age=Date.now()-Date.parse(g.quoteAt??"");
 const fresh=g.quoteFresh===true&&Number.isFinite(age)&&age>=0&&(metal==="silver"?age<=3000:age<=10000);
 const stream=health?.stream??null;
 const streamText=stream?.fresh?"WEBSOCKET FRESH":stream?.connected?"WEBSOCKET CONNECTED · WAITING FOR TICK":"REST / STREAM FALLBACK";
 const instrumentReady=metal==="silver"?!!g.instrument: g.instrumentReady===true;
 status.textContent=(g.enabled?(metal==="goldH1"?"RESEARCH PAPER ACTIVE":"PAPER ACTIVE"):"DISABLED")+" · "+(fresh?"QUOTE "+f(age/1000,1)+"s old":"QUOTE UNAVAILABLE")+
  " · "+(instrumentReady?"CONTRACT VERIFIED":"CONTRACT NOT VERIFIED");
 const unrealized=g.position&&!fresh?null:g.unrealizedPnl,eq=g.position&&!fresh?null:g.markedEquity;
 const metric=(label,value)=>'<div class="desk-kpi"><small>'+e(label)+'</small><strong class="'+signedClass(value)+'">'+e(pnl(value))+'</strong></div>';
 totals.innerHTML=metric("Initial capital",g.initialCapital)+metric("Current equity",eq)+metric("Realized PnL",g.realizedPnl)+metric("Unrealized PnL",unrealized);
 const p=g.position,side=p?.side===1?"LONG":"SHORT";
 open.innerHTML=p?'<article class="desk-trade"><div class="desk-trade-head"><div><b>'+e(symbol)+' · '+e(side)+'</b><small>'+e(p.policy)+'</small></div><strong class="'+signedClass(unrealized)+'">'+e(pnl(unrealized))+'</strong></div><div class="desk-levels">'+[["Entry",px(p.entry)],["Current "+(p.side===1?"bid":"ask"),fresh?px(p.side===1?g.bid:g.ask):"UNAVAILABLE"],["Stop loss",px(p.stop)],["Take profit",px(p.target)],["Qty",f(p.qty,6)],["Entry time",riya(p.entryAt)]].map(([k,v])=>'<div><small>'+e(k)+'</small><b>'+e(v)+'</b></div>').join("")+'</div></article>':'<p class="empty">No open paper position.</p>';
 closed.innerHTML=g.trades.length?g.trades.slice(-50).reverse().map(t=>'<tr><td>'+e((t.side===1?"LONG":"SHORT")+" · "+t.policy)+'</td><td>'+e(px(t.entry))+'</td><td>'+e(px(t.exit))+'</td><td>'+e(px(t.stop)+" / "+px(t.target))+'</td><td class="'+signedClass(t.net)+'">'+e(pnl(t.net))+'</td><td>'+e(riya(t.exitAt)+" · "+t.reason)+'</td></tr>').join(""):'<tr><td colspan="6">No closed paper trades.</td></tr>';

 const decisions=Array.isArray(g.decisions)?g.decisions:[];
 const counts={};
 for(const d of decisions)counts[d.reason]=(counts[d.reason]??0)+1;
 const reasonSummary=Object.entries(counts).sort((a,b)=>b[1]-a[1]).slice(0,5)
  .map(([reason,count])=>'<span class="metal-reason-chip">'+e(reason.replaceAll("_"," "))+' <b>'+count+'</b></span>').join("");
 const last=decisions.at(-1);
 const evidence=last?.evidence??{};
 const detail=[];
 if(last?.policy)detail.push("setup "+String(last.policy).replaceAll("_"," "));
 if(Number.isFinite(last?.netR))detail.push("normal RR "+f(last.netR,2)+" / min 1.30");
 if(Number.isFinite(last?.stressR))detail.push("stress RR "+f(last.stressR,2)+" / min 1.00");
 if(Number.isFinite(evidence.volumeRatio))detail.push("prior volume "+f(evidence.volumeRatio,2)+"x / min 1.20x");
 if(Number.isFinite(evidence.relativePct))detail.push("silver relative "+f(evidence.relativePct,3)+"%");
 if(Number.isFinite(evidence.goldMovePct))detail.push("gold move "+f(evidence.goldMovePct,3)+"%");
 if(Number.isFinite(evidence.rangeAtr))detail.push("range "+f(evidence.rangeAtr,2)+" ATR");
 if(Number.isFinite(last?.spreadBps))detail.push("spread "+f(last.spreadBps,2)+" bps");
 const recent=decisions.slice(-8).reverse();
 const recentRows=recent.length?recent.map(d=>{
  const ev=d.evidence??{},parts=[];
  if(d.policy)parts.push(String(d.policy).replaceAll("_"," "));
  if(Number.isFinite(d.netR))parts.push("normal RR "+f(d.netR,2));
  if(Number.isFinite(d.stressR))parts.push("stress RR "+f(d.stressR,2));
  if(Number.isFinite(ev.volumeRatio))parts.push("volume "+f(ev.volumeRatio,2)+"x");
  if(Number.isFinite(ev.relativePct))parts.push("relative "+f(ev.relativePct,3)+"%");
  if(Number.isFinite(d.net))parts.push("net "+pnl(d.net));
  return '<li><b>'+e(riya(d.at))+'</b> · '+e(String(d.reason??"UNKNOWN").replaceAll("_"," "))+
   (parts.length?' · '+e(parts.join(" · ")):"")+'</li>';
 }).join(""):'<li>Waiting for first completed candle decision.</li>';
 const lastBarText=Number.isSafeInteger(g.lastBar)?riya(g.lastBar):"No completed bar recorded";
 const pendingText=g.pending?" · pending "+String(g.pending.policy??"signal").replaceAll("_"," ")+" until "+riya(g.pending.expiresAt):"";
 decision.innerHTML='<div class="metal-watch"><div class="metal-watch-head"><b>LIVE ENTRY / REJECTION MONITOR</b><span>'+e(metal==="silver"?"15m candle engine":metal==="goldH1"?"1h forward research engine":"30m candle engine")+' · '+e(streamText)+'</span></div>'+
  '<div class="metal-monitor-grid">'+
   '<div><small>Completed candle processed</small><strong>'+e(lastBarText)+'</strong></div>'+
   '<div><small>Latest decision</small><strong>'+e(last?String(last.reason).replaceAll("_"," "):"WAITING")+'</strong></div>'+
   '<div><small>Instrument rules</small><strong>'+e(instrumentReady?"VERIFIED":(g.instrumentError??error??"NOT VERIFIED"))+'</strong></div>'+
   '<div><small>Quote age / source</small><strong>'+e(fresh?f(age/1000,2)+"s":"STALE / UNAVAILABLE")+' · '+e(g.quoteSource??(metal==="silver"?"BITGET WS":"BITGET WS / REST"))+'</strong></div>'+
  '</div>'+
  '<p class="fine">Last decision '+e(last?riya(last.at):"not recorded")+
   (detail.length?' · '+e(detail.join(" · ")):"")+
   ' · '+e(g.signals??0)+' qualifying setup signals · '+e(g.trades.length)+' saved closes'+pendingText+
   ' · ticker events '+e(stream?.events??health?.streamSamples??health?.samples??0)+
   ' · reconnects '+e(stream?.reconnects??0)+
   (stream?.error?' · feed error '+e(stream.error):"")+
   (health?.lastError?' · sample error '+e(health.lastError):"")+'</p>'+
  '<div class="metal-reason-breakdown"><b>Recent gate counts · last '+decisions.length+' retained decisions</b>'+
   (reasonSummary||'<span class="metal-reason-chip">No completed decisions yet</span>')+'</div>'+
  '<details class="metal-recent-decisions"><summary>Show latest '+recent.length+' decisions</summary><ol>'+recentRows+'</ol></details>'+
  '<p class="fine">No open trade is not a missing display: a paper entry is saved only after the setup, quote freshness, spread, instrument, quantity, depth and cost-adjusted risk checks pass. Paper only; no real orders.</p></div>';
}
function renderV7(r,error){
 const status=$("v7Status"),rows=$("v7Rows");if(!status||!rows)return;
 if(authRequired||r?.mode!=="V7_ADAPTIVE_RESEARCH_ONLY"||r.paperEntriesCreated!==false||r.realOrders!==false||r.automaticPromotion!==false||!Array.isArray(r.rows)){status.textContent=error?"Unavailable · "+String(error).slice(0,100):"Initializing";rows.innerHTML='<tr><td colspan="9">No verified research.</td></tr>';return;}
 const matched=r.rows.reduce((n,c)=>n+(c.cohorts??[]).reduce((a,x)=>a+x.matched,0),0);
 status.textContent=r.current+"/"+r.markets+" current · "+r.signals+" signals · "+matched+" matched outcomes · UNQUALIFIED";
 const metric=(a,b,k,fmt)=>e(fmt(a?.[k]))+" / "+e(fmt(b?.[k]));
 rows.innerHTML=r.rows.flatMap(c=>(c.cohorts??[]).map(x=>'<tr><td><b>'+e(c.coin)+'USDT</b> · '+e(c.regime)+'<br><small>'+e(c.state)+(c.error?' · '+e(c.error):'')+'</small></td><td>'+e(x.policy)+'</td><td>'+e(x.matched)+' / '+e(x.rejected)+(c.pending?.policy===x.policy?' · pending':'')+'</td><td>'+metric(x.fixed,x.trailing,"net",pnl)+'</td><td>'+metric(x.stressFixed,x.stressTrailing,"net",pnl)+'</td><td>'+metric(x.fixed,x.trailing,"profitFactor",v=>f(v,2))+'</td><td>'+metric(x.fixed,x.trailing,"maxDrawdown",pnl)+'</td><td>'+e(x.partialMatched??0)+' · '+metric(x.partialFixed,x.partial,"net",pnl)+'</td><td>'+metric(x.stressPartialFixed,x.stressPartial,"net",pnl)+'</td></tr>')).join("");
}
function renderFast(r,error,extended=false){
 const prefix=extended==="structural"?"structural":extended?"extended":"fast";const status=$(prefix+"Status"),rows=$(prefix+"Rows");if(!status||!rows)return;
 if(authRequired||r?.mode!==(extended==="structural"?"STRUCTURAL_COST_RESEARCH_ONLY":extended?"EXTENDED_SWING_RESEARCH_ONLY":"FAST_MARKET_RESEARCH_ONLY")||r.paperEntriesCreated!==false||r.realOrders!==false||r.automaticPromotion!==false||!Array.isArray(r.rows)){status.textContent=error?"Unavailable · "+String(error).slice(0,100):"Initializing";rows.innerHTML='<tr><td colspan="7">No verified research.</td></tr>';return;}
 status.textContent=r.current+"/"+r.profiles+" current · "+r.signals+" signals · RESEARCH ONLY";
 rows.innerHTML=r.rows.flatMap(x=>(x.cohorts??[]).map(c=>'<tr><td><b>'+e(x.coin)+'USDT</b> · '+e(x.tf)+' · '+e(x.venue)+'</td><td>'+e(c.policy)+'</td><td>'+e(x.windows)+' / '+e(x.gates?.NO_SETUP??0)+'</td><td>'+e(c.signals)+' / '+e(c.rejected)+' / '+e(c.busy)+'</td><td>'+e(c.base.n)+' / '+e(pnl(c.base.net))+'</td><td>'+e(pnl(c.stress.net))+' / '+e(pnl(c.stress.drawdown))+'</td><td>'+e(x.state)+(c.pending?' · PENDING':'')+(x.error?' · '+e(x.error):'')+'</td></tr>')).join("");
}
function renderSpotVenues(r){
 const status=$("venueStatus"),rows=$("venueRows"),ev=$("venueEvidenceRows");if(!status||!rows)return;
 if(ev)ev.innerHTML='<tr><td colspan="5">No verified paired evidence.</td></tr>';
 if(authRequired||r?.mode!=="SPOT_VENUE_OBSERVER_RESEARCH_ONLY"||r.realOrders!==false||r.automaticRouting!==false||!Array.isArray(r.rows)){status.textContent="Initializing";rows.innerHTML='<tr><td colspan="6">No verified research.</td></tr>';return;}
 status.textContent=r.coverage+"/"+r.expected+" observed · "+r.rows.filter(x=>!x.error).length+" valid snapshots · "+(r.venueCooldowns?.length??0)+" provider cooldowns";
 const fmt=(v,n=2)=>Number.isFinite(v)?f(v,n):"—";
 const p=r.pairedEvidence;if(ev&&p?.mode==="PAIRED_SPOT_COST_RESEARCH_ONLY"&&p.automaticRouting===false&&p.qualified===false&&Array.isArray(p.rows)){ev.innerHTML=p.rows.map(x=>'<tr><td><b>'+e(x.coin)+'USDT</b> · '+e(x.venue)+'</td><td>'+e(x.matched+" / "+x.excluded)+'</td><td>'+e(fmt(x.meanSavingBps))+'</td><td>'+e(fmt(x.meanStressSavingBps))+'</td><td>'+e(x.cheaper+" / "+x.cheaperStress)+'</td></tr>').join("");}
 rows.innerHTML=r.rows.map(x=>'<tr><td><b>'+e(x.coin)+'USDT</b> · '+e(x.venue)+'</td><td>'+e(Number.isFinite(x.bid)?px(x.bid)+" / "+px(x.ask):"—")+'</td><td>'+e(fmt(x.spreadBps))+'</td><td>'+e(fmt(x.bidTopUSDT)+" / "+fmt(x.askTopUSDT))+'</td><td>'+e(fmt(x.modeledImmediateRoundTripBps))+'</td><td>'+e(fmt(x.sampleAgeMs/1000,1)+"s · "+(x.error??x.freshness??"UNKNOWN")+(x.depthComplete===false?" · INSUFFICIENT DEPTH":""))+'</td></tr>').join("")||'<tr><td colspan="6">Waiting for first samples.</td></tr>';
}
function renderV8ForwardResearch(r,variant="V8"){
 const prefix=variant.toLowerCase(),mode={V8:"V8_MARKET_RETEST_FORWARD_PAPER",V8A:"V8_ANCHORED_MARKET_RETEST_FORWARD_PAPER",V8B:"V8B_CONFIRMED_EXECUTION_FORWARD_PAPER",V9:"V9_TRANSITION_SWEEP_FORWARD_PAPER",V10:"V10_ADAPTIVE_FORWARD_PAPER",V11:"V11_STRUCTURE_FORWARD_PAPER"}[variant];
 const status=$(prefix+"Status"),rows=$(prefix+"Rows");if(!status||!rows)return;
 if(authRequired||r?.mode!==mode||r.realOrders!==false||!Array.isArray(r.coins)){status.textContent="Unavailable";rows.innerHTML='<tr><td colspan="6">No verified forward records.</td></tr>';return;}
 const entryGate=r.entryPaused===true?"PAPER NEW ENTRIES PAUSED · exits stay active":r.entriesEnabled===true?"PAPER NEW ENTRIES ENABLED":"PAPER ENTRY STATE UNKNOWN";
 const gateLabel=c=>c.entryConfirmation?"5m "+(c.entryConfirmation.shortTerm?.reason??"WAIT")+" · Book "+(c.entryConfirmation.orderBook?.reason??"WAIT")+" ("+(c.entryConfirmation.samples??0)+"/3)":c.error??c.lastGate??"—";
 status.textContent=entryGate+" · "+r.initialized+"/"+r.coins.length+" initialized · "+r.open+" open · "+r.closed+" closed · realized "+f(r.netUSDT,4)+" USDT";
 rows.innerHTML=r.coins.map(c=>'<tr><td>'+e(c.coin)+'</td><td>'+e(c.open?.side??(c.pending===1?"PENDING LONG":c.pending===-1?"PENDING SHORT":"WAIT"))+'</td><td>'+e(c.open?[c.open.entry,c.open.stop,c.open.target].map(px).join(" / "):"—")+'</td><td>'+e(c.mark?.markStatus==="FRESH_EXECUTABLE_SIDE_ESTIMATE"&&Number.isFinite(c.mark.netUnrealizedUSDT)?f(c.mark.netUnrealizedUSDT,4):"—")+'</td><td>'+e(c.closed+" / "+f(c.realizedNetUSDT,4))+'</td><td>'+e(gateLabel(c))+'</td></tr>').join("");
}
function renderActiveSpotLeverage(r,error){
 const host=$("activeLeverageRows"),status=$("activeLeverageStatus"),note=$("activeLeverageNote");
 if(!host)return;
 if(authRequired||r?.mode!=="ACTIVE_SPOT_PRICE_LEVERAGE_OVERLAY"||
    r.realOrders!==false||r.futuresDataUsed!==false||r.spotDataOnly!==true||
    !Array.isArray(r.positions)){
  if(status)status.textContent=error?"Unavailable · "+String(error).slice(0,90):"Waiting for live Spot overlay";
  host.innerHTML='<tr><td colspan="7">No verified V4/V8 Spot leverage snapshot.</td></tr>';
  if(note)note.textContent=error?"Overlay initialization failed safely: "+String(error).slice(0,140):"Overlay unavailable. Source V4 and V8 spot-paper positions continue unchanged.";
  return;
 }
 if(status)status.textContent=r.open+" open · "+r.closedCount+" overlay exits · "+r.minimumLeverage+"x–"+r.maximumLeverage+"x dynamic · Spot only";
 const positionRows=r.positions.map(p=>{
  const mark=Number.isFinite(p.indicativeNetPnlUSDT)?f(p.indicativeNetPnlUSDT,4)+" USDT":"NOT PRICED";
  const depth=p.topLevelDepthSufficient===true?"TOP DEPTH OK":
   p.exitSideTopDepthQty==null?"DEPTH UNKNOWN":"TOP DEPTH SHORT";
  const origin=p.adoptedAtActivation===true?"ADOPTED AT CURRENT SPOT":"SOURCE ENTRY";
  return '<tr><td><b>'+e(p.engine)+'</b> · '+e(p.coin)+'</td>'+
   '<td>'+e(p.side)+'</td><td><b>'+e(p.leverage+"x")+'</b></td>'+
   '<td>'+e(f(p.marginUSDT,4)+" / "+f(p.notionalUSDT,4))+' USDT</td>'+
   '<td>'+e(f(p.plannedStopLossUSDT,4)+" USDT · "+f(p.plannedStopRiskPctOfMargin,2)+"% margin")+'</td>'+
   '<td>'+e(px(p.spotPrice)+" · "+mark)+'</td>'+
   '<td>'+e(p.markStatus+" · "+depth+" · "+origin)+'</td></tr>';
 });
 const deniedRows=(r.denied??[]).map(d=>'<tr><td><b>'+e(d.engine)+'</b> · '+e(d.coin)+'</td>'+
  '<td>WAIT</td><td>—</td><td>—</td><td>—</td><td>—</td><td>'+e(d.reason??"SPOT_ENTRY_UNAVAILABLE")+'</td></tr>');
 host.innerHTML=positionRows.concat(deniedRows).join("")||
  '<tr><td colspan="7">No open V4/V8 source positions. The overlay will follow new Spot-paper positions.</td></tr>';
 if(note)note.textContent="Spot quote source: "+r.spotQuoteSource+
  " · planned stop-risk cap: "+r.marginStopRiskCapPct+"% of overlay margin. Margin budget is based on the existing source paper notional. " +
  "Total margin "+f(r.totalMarginUSDT,4)+" USDT is only a display sum across separate V4/V8 overlays. " +
  "Top-level depth shortfall means the leveraged quantity is not shown as executable. No Futures feed, funding, liquidation calculation or live orders.";
}
function renderFuturesLeverageLab(){
 const host=$("leverageScenarioRows"),note=$("leverageScenarioNote"),warning=$("leverageScenarioWarning");
 if(!host)return;
 const lab=window.BasitFuturesLeverageLab;
 if(!lab){host.innerHTML='<tr><td colspan="6">Leverage calculator unavailable.</td></tr>';return;}
 const val=id=>Number($(id)?.value);
 const fmt=(x,n=3)=>Number.isFinite(x)?x.toFixed(n):"—";
 try{
  const r=lab.calculate({
   equityUSDT:val("leverageEquity"),
   marginBudgetUSDT:val("leverageMargin"),
   entryPrice:val("leverageEntry"),
   stopPrice:val("leverageStop"),
   roundTripFeeBps:val("leverageFees"),
   holdingFundingBps:val("leverageFunding")
  });
  const cost=r.allInCostBps;
  host.innerHTML=r.scenarios.map(x=>'<tr><td><b>'+x.leverage+'x</b></td>'+
   '<td>'+fmt(x.fixedNotional.initialMarginUSDT)+' USDT</td>'+
   '<td>'+fmt(x.fixedNotional.totalStopLossUSDT)+' USDT · '+fmt(x.fixedNotional.marginROEAtStopPct,1)+'% margin ROE</td>'+
   '<td>'+fmt(x.fixedMargin.notionalUSDT)+' USDT</td>'+
   '<td>'+fmt(x.fixedMargin.totalStopLossUSDT)+' USDT · '+fmt(x.fixedMargin.marginROEAtStopPct,1)+'% margin ROE</td>'+
   '<td>'+fmt(x.fixedMargin.equityLossPct,3)+'%</td></tr>').join("");
  if(note)note.textContent="Stop distance "+fmt(r.stopDistancePct,3)+"% · margin budget "+fmt(r.marginBudgetUSDT)+" USDT · all-in modeled costs "+fmt(cost,2)+" bps.";
  if(warning)warning.textContent=r.note+" Fixed-notional loss remains constant as leverage changes; fixed-margin loss rises with leverage. No forced liquidation or broker execution is simulated.";
 }catch(err){
  host.innerHTML='<tr><td colspan="6">'+e(String(err?.message??err))+'</td></tr>';
  if(note)note.textContent="Correct the inputs to see scenarios.";
 }
}
function renderMatchedExits(r){
 const host=$("exitStudyRows");if(!host)return;
 if(authRequired||r?.mode!=="SAVED_V4_MATCHED_EXIT_RESEARCH"||r.realOrders!==false){if($("exitStudyStatus"))$("exitStudyStatus").textContent="Unavailable";host.innerHTML='<tr><td colspan="6">Waiting for verified comparison.</td></tr>';return;}
 if($("exitStudyStatus"))$("exitStudyStatus").textContent=r.matched+" matched · "+(r.states?.PENDING??0)+" pending · "+(r.states?.MISSING_BARS??0)+" missing data";
 host.innerHTML=Object.entries(r.methods??{}).map(([k,v])=>'<tr><td>'+e(k)+'</td><td>'+e(v.n)+'</td><td class="'+signedClass(v.net)+'">'+e(f(v.net,4))+'</td><td>'+e(v.wins)+'</td><td>'+e(f(v.profitFactor,2))+'</td><td>'+e(f(v.expectancy,4))+'</td></tr>').join("");
}
function renderV4FrequencyChallenger(r,error,quoteCoverage){
 const status=$("v4FrequencyStatus"),summary=$("v4FrequencySummary"),host=$("v4FrequencyRows");
 if(!status||!summary||!host)return;
 if(authRequired||r?.mode!=="V4_FREQUENCY_CHALLENGER_FORWARD_PAPER"||
    r.paperOnly!==true||r.realOrders!==false||r.independentFromActiveV4!==true||
    r.activeV4LongGuardUnchanged!==true||r.autoPromotion!==false||
    !Array.isArray(r.coins)){
  status.textContent="Unavailable";
  summary.textContent=error?"Challenger unavailable: "+String(error).slice(0,140):
   "Waiting for a validated independent paper snapshot.";
  host.innerHTML='<tr><td colspan="6">No verified challenger data.</td></tr>';
  return;
 }
 status.textContent=r.markets+" markets · "+r.openPositions+" open · "+
   r.pendingSignals+" pending · "+r.closedTrades+" closed";
 summary.innerHTML="<b>Forward paper only</b> · Started "+e(riya(r.startedAt))+
   " Riyadh · "+r.initialized+"/"+r.markets+" initialized · "+r.entries+
   " saved entries · "+r.closedTrades+" closed · "+r.wins+" wins / "+r.losses+
   " losses · Win rate "+(Number.isFinite(r.winRatePct)?f(r.winRatePct,1)+"%":"—")+
   " · Profit factor "+f(r.profitFactor,2)+" · Realized net "+
   '<span class="'+signedClass(r.realizedNetUSDT)+'">'+e(pnl(r.realizedNetUSDT))+"</span>"+
   " · Risk "+f(r.risk?.riskPct,2)+"% / trade · Max exposure "+
   f(r.risk?.maxExposurePct,1)+"% · Max open "+e(r.risk?.maxOpenPositions)+
   " · "+e(r.note??"")+
   (quoteCoverage?" · Spot quotes "+e(quoteCoverage.strictFresh)+"/"+e(quoteCoverage.markets)+
    " strict-fresh · "+e(quoteCoverage.staleForExecution?.length??"—")+" stale · REST "+
    e(quoteCoverage.restFallback?.requests??0)+" batches / "+
    e(quoteCoverage.restFallback?.accepted??0)+" fallback quotes"+
    (quoteCoverage.restFallback?.lastError?" · "+e(quoteCoverage.restFallback.lastError):""):"");
 host.innerHTML=r.coins.map(x=>{
  const opened=x.open?
   "LONG · "+px(x.open.entry)+" / "+px(x.open.stop)+" / "+px(x.open.target):"—";
  const unreal=x.open?(Number.isFinite(x.mark?.netUnrealizedUSDT)?
    pnl(x.mark.netUnrealizedUSDT):"NOT PRICED"):"—";
  return "<tr><td><b>"+e(x.coin)+"</b></td><td>"+
   e(x.pending?(x.pending+" · "+(x.pendingPolicy??"")):"—")+"</td><td>"+
   e(opened)+"</td><td class=\""+signedClass(x.mark?.netUnrealizedUSDT)+"\">"+
   e(unreal)+"</td><td>"+e(x.closed)+" / <span class=\""+signedClass(x.realizedNetUSDT)+"\">"+
   e(pnl(x.realizedNetUSDT))+"</span></td><td>"+
   e(x.lastGate??x.error??"—")+"</td></tr>";
 }).join("")||'<tr><td colspan="6">No market rows.</td></tr>';
}

function renderV4TenSecondResearch(r){
 const status=$("v4TenSecondStatus"),host=$("v4TenSecondRows");
 if(!status||!host)return;
 if(authRequired||r?.mode!=="V4_10_SECOND_MICRO_ENTRY_RESEARCH"||
    r.paperOnly!==true||r.realOrders!==false||r.entriesEnabled!==false){
  status.textContent="Unavailable";
  host.textContent="Sign in to view the separate 10-second shadow research.";
  return;
 }
 const rows=Object.values(r.latestByCoin??{}).sort((a,b)=>String(a.coin).localeCompare(String(b.coin)));
 const latestAt=rows.map(x=>Date.parse(x.checkedAt??"")).filter(Number.isFinite).sort((a,b)=>b-a)[0]??NaN;
 const age=Number.isFinite(latestAt)?Date.now()-latestAt:NaN;
 const reasons={};
 for(const x of rows)reasons[x.reason]=(reasons[x.reason]??0)+1;
 const topReasons=Object.entries(reasons).sort((a,b)=>b[1]-a[1]).slice(0,4);
 status.textContent=(r.marketsWithContext??0)+"/"+(r.marketsConfigured??0)+
  " regimes ready · "+(r.barsScanned??0)+" completed 10s bars · "+
  (Number.isFinite(age)&&age>=0?f(age/1000,1)+"s since latest check":"no recent checks");
 const reasonSummary=topReasons.map(([k,v])=>e(k.replaceAll("_"," "))+" "+v).join(" · ");
 const body=rows.map(x=>{
  const candidate=x.side===1||x.side===-1;
  const flow=(Number.isFinite(x.buySharePct)?f(x.buySharePct,1)+"% buy":"—")+
   " / "+(Number.isFinite(x.quoteVolumeUSDT)?f(x.quoteVolumeUSDT,0)+" USDT":"—")+
   " / "+(Number.isFinite(x.tradeCount)?x.tradeCount:"—")+" trades";
  const quote=(Number.isFinite(x.spreadBps)?f(x.spreadBps,2)+" bps":"—")+
   " / "+(Number.isFinite(x.quoteAgeMs)?f(x.quoteAgeMs/1000,2)+"s":"stale");
  return '<tr><td><b>'+e(x.coin)+'USDT</b></td><td>'+e(String(x.bias??"NO 30m BIAS").replaceAll("_"," "))+'</td>'+
   '<td class="'+(candidate?(x.side===1?"positive":"negative"):"")+'">'+
   e(candidate?(x.side===1?"LONG CANDIDATE":"SHORT CANDIDATE"):"NO ENTRY")+'<br><small>'+e(String(x.reason??"UNKNOWN").replaceAll("_"," "))+'</small></td>'+
   '<td>'+e(quote)+'</td><td>'+e(flow)+'</td><td>'+e(riya(x.checkedAt))+'<br><small>10s bar '+e(riya(x.completed10sBarAt))+'</small></td></tr>';
 }).join("");
 host.innerHTML='<p><b>Separate 10-second shadow monitor</b> · '+e(r.longSignals??0)+' cumulative LONG candidates · '+
  e(r.shortSignals??0)+' cumulative SHORT candidates · '+e(rows.length)+' markets with a latest result. '+
  'This scanner does not create paper entries or modify any ledger.</p>'+
  '<p class="fine">Most common latest gates: '+(reasonSummary||"No per-market decisions yet")+
  '. A “candidate” is not a saved trade.</p>'+
  '<div class="history-wrap"><table class="v4-micro-table"><thead><tr><th>Market</th><th>30m regime</th><th>10s result / exact gate</th><th>Spread / quote age</th><th>Buy flow / notional / trades</th><th>Checked / completed bar (Riyadh)</th></tr></thead>'+
  '<tbody>'+(body||'<tr><td colspan="6">Waiting for enough contiguous completed 10-second trade bars.</td></tr>')+'</tbody></table></div>';
}
function renderSummary(){
 const s=model.snapshot;if(!s)return;
 $("marketCount").textContent=s.coinsConfigured;
 $("serverStatus").textContent="V4 ONLINE";
 const defense=s.lossDefense;if($("lossDefenseStatus"))$("lossDefenseStatus").textContent=(defense?.defensive?"V4 HALF RISK · "+defense.lossStreak+" losses · recovery "+defense.recoveryWins+"/2":defense?.mode==="STANDARD"?"V4 STANDARD RISK":"V4 risk mode unavailable");
 renderMacroAndContext(s.dailyMacro,s.expansionResearch);
 renderDerivativeContext(s.derivativeContext,s.derivativeContextInitError);
 renderOIReversal(s.oiReversalResearch);
 renderV4Overlap(s.portfolioOverlapResearch);
 renderNewResearch(s.activeCorrelationRisk,s.metalsForwardResearch,s.metalsResearchInitError);
 renderFast(s.fastResearch,s.fastResearchInitError);
 renderFast(s.extendedResearch,s.extendedResearchInitError,true);
 renderFast(s.structuralResearch,s.structuralResearchInitError,"structural");
 if($("executionStatus")&&$("executionRows")&&$("executionNotes")){
  const r=s.executionResearch,ready=r?.mode==="OBSERVED_STRUCTURAL_EXECUTION_RESEARCH";
  $("executionStatus").textContent=ready?r.opportunities+" opportunities":"Unavailable";
  $("executionNotes").textContent=ready?"Paired closed: "+r.pairedClosed+" · difference "+f(r.pairedDifference,4)+" USDT · Silver ticker: "+(s.silverQuoteHealth?.fresh?"fresh": "not fresh")+" · "+r.warning:"Execution study unavailable.";
  $("executionRows").innerHTML=ready?Object.entries(r.legs).map(([k,x])=>'<tr><td>'+(k==="market"?"Market":"Price-specific")+'</td><td>'+x.opportunities+' / '+x.open+' / '+x.closed+'</td><td>'+x.missed+' / '+x.rejected+'</td><td>'+f(x.normalNet,4)+'</td><td>'+f(x.stressNet,4)+'</td><td>'+f(x.venueFeeNet,4)+'</td><td>'+ (x.meanEntryDelayMs===null?"—":f(x.meanEntryDelayMs/1000,1)+"s")+'</td></tr>').join(""):'<tr><td colspan="7">Unavailable.</td></tr>';
 }

 if(s.entryRevision&&$("strategyName"))$("strategyName").textContent="Structural retest · "+s.entryRevision.cohorts.map(c=>c.cohort+" "+c.closed+" closed / "+f(c.netUSDT,4)+" USDT").join(" · ");
 if(s.anchoredEntry&&$("strategyName"))$("strategyName").textContent="Fixed structural prices · "+s.anchoredEntry.cohorts.map(c=>c.name+" "+c.closed+" closed / "+f(c.netUSDT,4)+" USDT").join(" · ");
 renderSpotVenues(s.spotVenueResearch);
 renderV7(s.v7Research,s.v7InitError);
 renderExpansion(s.expansionResearch,s.expansionInitError);
 renderV4FrequencyChallenger(s.v4FrequencyChallenger,s.v4FrequencyChallengerInitError,s.spotQuoteCoverage);
 renderV4TenSecondResearch(s.v4TenSecondResearch);
 renderV4TenSecondPaper(s.v4TenSecondPaper);
 renderV4OneMinutePullback(s.v4OneMinutePullbackResearch,s.v4OneMinutePullbackPaper,s.v4OneMinutePullbackPaper?.initError);
 renderV4OneMinutePullback(s.v4OneMinutePullbackResearch,s.v4OneMinutePullbackPaper,s.v4OneMinutePullbackPaper?.initError);
 renderV5ForwardResearch(s.v5ForwardResearch);
 renderV8ForwardResearch(s.v8ForwardResearch);
 renderV8ForwardResearch(s.v8aForwardResearch,"V8A");
 renderV8ForwardResearch(s.v8bForwardResearch,"V8B");
 renderActiveSpotLeverage(s.activeSpotLeverage,s.activeSpotLeverageInitError);
 renderV8ForwardResearch(s.v9ForwardResearch,"V9");
 renderV8ForwardResearch(s.v10ForwardResearch,"V10");
 renderV8ForwardResearch(s.v11ForwardResearch,"V11");
 renderMatchedExits(s.matchedExitReview);
 renderFailedLongPilot(s.failedLongPilot,s.failedLongInitError);
 renderDirectMetalsResearch(s.metalsDirectResearch);
 renderMetalsArchiveResearch(s.metalsArchiveResearch);
 renderBitgetMetalsResearch(s.bitgetMetalsResearch);
 renderGoldPaper(s.bitgetGoldPaper,s.bitgetGoldQuoteHealth,s.bitgetGoldInitError);
 renderGoldPaper(s.bitgetGoldH1Paper,s.bitgetGoldQuoteHealth,s.bitgetGoldH1InitError,"goldH1");
 renderGoldPaper(s.bitgetSilverPaper,{stream:s.silverQuoteHealth,streamSamples:s.silverQuoteHealth?.events??0},s.bitgetSilverInitError,"silver");
 renderBlockedOutcomeResearch(s.blockedOutcomeResearch);
 renderUnfilledShortResearch(s.unfilledShortResearch);
 const tg=s.telegramNotifications;
 $("v4TelegramStatus").textContent=!tg?.configured?
  "TELEGRAM: NOT CONFIGURED · set bot token in Railway":
  !tg?.paired?
  "TELEGRAM: BOT CONFIGURED · pair with /start + Railway pair code":
  "TELEGRAM: PAIRED · V4 "+(tg.tradeAlertsSent??0)+" / V5 "+(tg.v5TradeAlertsSent??0)+" / FAILED LONG "+(tg.failedLongTradeAlertsSent??0)+" trade alerts · "+(tg.delivered??0)+" API deliveries"+
  (tg.lastError?" · LAST ERROR: "+String(tg.lastError).slice(0,80):"");
 const stamp=Date.parse(s.asOf),fresh=Date.now()-stamp<10000&&Date.now()>=stamp;
 $("liveStatus").textContent=fresh?"V4 CONNECTED":"SNAPSHOT STALE";
 $("liveStatus").style.color=fresh?"#46d9b4":"#ff897d";
 $("totalRealized").textContent=pnl(s.allCoinIndependentRealizedNetUSDT);
 $("totalRealized").className=signedClass(s.allCoinIndependentRealizedNetUSDT);
 $("totalClosed").textContent=String(s.closedTradesRetained);
 $("totalOpen").textContent=String(s.openPositions);
 $("openLimit").textContent=s.portfolioCapacityMode==="UNLIMITED_GLOBAL_PER_MARKET_EXCLUSIVE"?
  "Global cap: none · one open position per market · "+s.coinsConfigured+" separate market wallets":
  "Portfolio capacity unavailable";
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
 const markCurrent=c.open&&validQuote(s,c.mark);
 const estimated=markCurrent&&Number.isFinite(c.recordedEquityUSDT)?
  c.recordedEquityUSDT+c.mark.netUnrealizedUSDT:null;
 $("coinEstimatedEquity").textContent=estimated!==null?
  f(estimated,2)+" USDT · ESTIMATE":c.open?"NOT PRICED":"NO OPEN · "+f(c.recordedEquityUSDT,2)+" USDT";
 $("coinEstimatedEquity").className=estimated!==null?
  signedClass(estimated-c.initialCapitalUSDT):"";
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
  (c.open.experimentalPilot?.id?
   ' · HALF-RISK SWEEP SHORT PILOT':'')+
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
  '<div>Entry not confirmed. Waiting for a fresh bid/ask in the next 30m bar, sufficient depth and this market&#39;s single-position slot.</div>':
  '<b>No pending V4 setup for '+e(c.coin)+'</b><div>'+
  (c.lastProcessedAt?'Last saved closed candle: '+e(riya(c.lastProcessedAt)):
  'First V4 30m close has not yet been recorded')+'</div>';
 if(c.lastGate?.reason)setup.innerHTML+='<div>Latest quote gate: '+e(c.lastGate.reason)+'</div>';
}
function positionCard(c){
 const o=c.open,mark=c.mark,good=validQuote(model.snapshot,mark);
 return '<article class="position-card" data-coin="'+e(c.coin)+'">'+
  '<div class="position-top"><strong>'+e(c.coin)+'USDT · '+e(o.side)+'</strong>'+
  '<em>'+(o.experimentalPilot?.id?'V4 THIRD SHORT PILOT':'V4 PAPER')+
  '</em></div><div class="position-levels">'+
  '<span>ENTRY <b>'+px(o.entry)+'</b></span><span>QTY <b>'+px(o.qty)+'</b></span>'+
  '<span>STOP <b>'+px(o.stop)+'</b></span><span>TARGET <b>'+px(o.target)+'</b></span></div>'+
  '<div class="position-foot"><small>'+e(riya(o.enteredAt))+'</small>'+
  '<strong class="'+(good?signedClass(mark.netUnrealizedUSDT):'')+'">'+
  (good?pnl(mark.netUnrealizedUSDT):'NOT PRICED')+'</strong></div></article>';
}
function renderPositions(){
 const s=model.snapshot;
 if(!s){
  const host=$("positionCards");
  if(host)host.innerHTML='<p class="empty">Sign in to view saved V4 positions. Trade count is unknown.</p>';
  return;
 }
 const open=s.coins.filter(x=>x.open).filter(x=>
  model.positionsFilter==="all"||x.coin===model.selected);
 const h=$("positionCards");
 h.innerHTML=open.length?open.map(positionCard).join(""):
  '<p class="empty">No new V4 positions in this view. This is not a missing data error: the new paper ledger starts empty and waits for a verified setup.</p>';
 h.querySelectorAll(".position-card").forEach(b=>b.addEventListener("click",()=>
  selectCoin(b.dataset.coin)));
}

const V4_POLICY_NAMES=Object.freeze({
 V4_TREND_RECLAIM_LONG:"Trend reclaim LONG",
 V4_TREND_RECLAIM_SHORT:"Trend reclaim SHORT",
 V4_SWEEP_RECLAIM_LONG:"Sweep rejection LONG",
 V4_SWEEP_RECLAIM_SHORT:"Sweep rejection SHORT"
});
let v4HistoricalReport=null,v4HistoricalBusy=false;
function policyStatisticsTable(source,blocked){
 const items=Object.entries(V4_POLICY_NAMES);
 return '<div class="policy-table-scroll"><table class="policy-score-table">'+
  '<thead><tr><th>Entry setup</th><th>Saved exits</th><th>Realized net</th>'+
  '<th>Profit factor</th><th>Stop / TP</th><th>Verified exit source</th>'+
  '<th>Modeled fees</th><th>Observed quote exit net</th><th>OHLC fallback exit net</th></tr></thead><tbody>'+
  items.map(([code,label])=>{
   const x=source?.[code],n=x?.closed??0,disabled=blocked.includes(code);
   return '<tr><td class="policy-name">'+e(label)+
    (disabled?'<span class="policy-blocked">NEW ENTRIES BLOCKED</span>':'')+
    '</td><td>'+n+'</td><td class="'+signedClass(n?x.netUSDT:null)+'">'+
    (n?pnl(x.netUSDT):'NO FORWARD EXITS')+'</td>'+
    '<td>'+(n&&x.profitFactor!=null?f(x.profitFactor,2):'UNPROVEN')+'</td>'+
    '<td>'+((x?.stopExits??0)+' / '+(x?.targetExits??0))+'</td>'+
    '<td>'+((x?.quoteObservedExits??0)+' observed · '+
     (x?.candleFallbackExits??0)+' fallback')+'</td>'+
    '<td>'+(x?.modeledFeesUSDT==null?'NOT VERIFIED':f(x.modeledFeesUSDT,3))+'</td>'+
    '<td class="'+signedClass(n?x.quoteObservedExitNetUSDT:null)+'">'+
     (n?pnl(x.quoteObservedExitNetUSDT):'—')+'</td>'+
    '<td class="'+signedClass(n?x.closedOHLCFallbackExitNetUSDT:null)+'">'+
     (n?pnl(x.closedOHLCFallbackExitNetUSDT):'—')+'</td></tr>';
  }).join('')+'</tbody></table></div>';
}
function renderV4PolicyAttribution(){
 const host=$("v4PolicyAttribution"),s=model.snapshot;
 if(!host)return;
 if(!s){host.textContent='No saved V4 evidence yet.';return;}
 const report=s.savedForwardPolicyAttribution,guard=s.entryPolicyGuard;
 if(report?.mode!=="SAVED_V4_FORWARD_POLICY_ATTRIBUTION"||
    report.noOldEnginesIncluded!==true||!guard||
    guard.onlyNewPaperEntries!==true){
  host.innerHTML='<p class="empty">V4 policy attribution is unavailable or failed isolation checks. Archived history is not a fallback.</p>';
  return;
 }
 const blocked=Array.isArray(guard.disabledForNewEntries)?guard.disabledForNewEntries:[];
 const selected=report.byCoin?.[model.selected]??{};
 const evidence=report.exitEvidenceBreakdown;
 const sourceAudit=evidence&&evidence.sourcePnlReconciled===true?
  '<div class="v4-audit-kpis"><div><small>Observed bid/ask PAPER exit net</small>'+
   '<strong class="'+signedClass(evidence.observedQuoteExitNetUSDT)+'">'+
    pnl(evidence.observedQuoteExitNetUSDT)+'</strong>'+
   '<small>'+evidence.observedQuoteExitCount+' observed-side exits</small></div>'+
   '<div><small>Closed-candle OHLC FALLBACK net</small>'+
    '<strong class="'+signedClass(evidence.closedOHLCFallbackExitNetUSDT)+'">'+
     pnl(evidence.closedOHLCFallbackExitNetUSDT)+'</strong>'+
    '<small>'+evidence.closedOHLCFallbackExitCount+' simulated fallback exits</small></div></div>'+
   '<p class="v4-audit-note">These are modeled PAPER returns, not real fills. '+
    'Fallback candle prices are not observed executable bid/ask quotes; neither type includes borrow/funding. '+
    'Do not interpret a positive combined paper total as verified trading profit.</p>':
   '<p class="v4-integrity-alert">Exit source PnL reconciliation UNVERIFIED. '+
    'Do not compare total saved PnL as execution-confirmed.</p>';
 host.innerHTML=sourceAudit+'<div class="v4-audit-warning"><b>Active risk filter:</b> '+
  'NEW V4 trend-reclaim LONG and sweep-reclaim LONG entries are defensively blocked. '+
  'Trend LONG lost in training, review and holdout; sweep LONG lost in training, holdout, stressed holdout and its first two observed-quote exits (historical review was positive). '+
  'The two forward exits are far too few to establish expectancy. Existing positions keep their SL/TP and normal exits. SHORT patterns remain experimental, not proven profitable.</div>'+
  '<h3 class="policy-coin-header">'+e(model.selected)+' · actual saved V4 exits by setup</h3>'+
  policyStatisticsTable(selected,blocked)+
  '<h3 class="policy-coin-header">All active V4 markets · separate simulated balances, setup attribution</h3>'+
  policyStatisticsTable(report.policies,blocked)+
  '<p class="v4-audit-note">Total saved exits allocated: '+report.retainedClosedCount+
  '. Invalid rows: '+report.invalidCount+
  ', unknown policy rows: '+report.unknownPolicyCount+
  '. Fees only shown when both entry/exit fields are recorded. No old strategy, historical backtest, or unverified quote mark is treated as a live fill.</p>';
}
function renderBitgetMetalsResearch(report){
 const status=$("bitgetMetalsStatus"),rows=$("bitgetMetalsRows");if(!status||!rows)return;
 if(authRequired||report?.mode!=="BITGET_METALS_PUBLIC_READ_ONLY"||report.venue!=="BITGET"||
    report.paperEntriesEnabled!==false||report.realOrders!==false||!Array.isArray(report.rows)||report.rows.length!==2){
  status.textContent=authRequired?"Sign in to view independent market samples.":"Awaiting independent Bitget feed.";
  rows.innerHTML='<tr><td colspan="5">No verified samples.</td></tr>';return;}
 const age=Date.now()-Date.parse(report.asOf),valid=age>=0&&age<180000;
 status.textContent=valid?"BITGET · separate sampled market data · no trades":"STALE BITGET SAMPLE";
 rows.innerHTML=report.rows.map(x=>{
  const good=valid&&x.state==="SAMPLE_VERIFIED"&&x.venue==="BITGET";
  return '<tr><td>'+e(x.symbol)+'</td><td>'+e(good?"SAMPLE VERIFIED":valid?x.error??x.state:"STALE")+
   '</td><td>'+(good?px(x.bid)+' / '+px(x.ask):'UNAVAILABLE')+'</td><td>'+
   (good?e(x.completedCandles):'—')+'</td><td>'+e(riya(x.checkedAt))+'</td></tr>';
 }).join("");
}
function renderBlockedOutcomeResearch(report){
 const status=$("blockedOutcomeStatus"),rows=$("blockedOutcomeRows");if(!status||!rows)return;
 if(authRequired||report?.mode!=="V4_BLOCKED_LONG_COUNTERFACTUAL"||report.tradeLedgerModified!==false||
    report.realOrders!==false||report.automaticPromotion!==false||!Array.isArray(report.coins)||!report.counts){
  status.textContent=authRequired?"Sign in to view blocked-signal research.":"Awaiting counterfactual audit.";
  rows.innerHTML='<tr><td colspan="6">No verified outcome comparison available.</td></tr>';return;}
 const m=report.counts;
 status.textContent=m.recorded+" recorded · "+m.compared+" fully compared · "+m.pending+
  " waiting for 6 bars · "+m.unavailable+" unavailable · "+riya(report.asOf)+" · NOT proven profitable";
 const fmt=n=>n==null?"NO SAMPLE":pnl(n);
 const data=[{coin:"TOTAL (independent scenarios)",...m},...report.coins];
 rows.innerHTML=data.map(x=>'<tr><td>'+e(x.coin)+(x.error?'<br><small>'+e(x.error)+'</small>':'')+'</td><td>'+
  e(x.recorded)+'</td><td>'+e(x.compared)+' / '+e(x.pending)+'</td><td>'+e(fmt(x.followNetUSDT))+
  '</td><td>'+e(fmt(x.reverseNetUSDT))+'</td><td>'+e(fmt(x.followStressNetUSDT))+
  ' / '+e(fmt(x.reverseStressNetUSDT))+'</td></tr>').join("");
}
function renderMetalsArchiveResearch(report){
 const status=$("metalsArchiveStatus"),rows=$("metalsArchiveRows");if(!status||!rows)return;
 if(authRequired||report?.mode!=="METALS_PUBLIC_ARCHIVE_RESEARCH"||
  report.historicalOnly!==true||report.liveFeed!==false||report.paperEntriesEnabled!==false||
  report.realOrders!==false||!Array.isArray(report.rows)||report.rows.length!==2){
  status.textContent=authRequired?"Sign in to view historical research.":"Historical archive not yet available.";
  rows.innerHTML='<tr><td colspan="6">Awaiting validated historical files.</td></tr>';return;}
 status.textContent="Historical candles only · never executable quotes · checked "+riya(report.asOf);
 rows.innerHTML=report.rows.map(x=>'<tr><td>'+e(x.symbol)+'<br><small>'+e(x.strategy)+' · '+e(x.timeframe)+'</small></td><td>'+
  e(x.state)+'<br><small>'+e(x.verifiedDays)+' / '+e(x.requestedDays)+' days'+(x.errors?.length?' · '+e(x.errors.length)+' missing/invalid':'')+'</small></td><td>'+
  e(x.contiguousCandles)+'</td><td>'+(x.historicalClose==null?'UNAVAILABLE':px(x.historicalClose))+
  '</td><td>'+e(x.lastClosedAt?riya(x.lastClosedAt):'UNAVAILABLE')+'</td><td>'+
  e(x.state==="HISTORICAL_RESEARCH_READY"?(x.historicalSignal?.side??"NONE"):"UNAVAILABLE")+'</td></tr>').join("");
}
function renderDirectMetalsResearch(report){
 const status=$("metalsDirectStatus"),rows=$("metalsDirectRows");if(!status||!rows)return;
 if(authRequired||report?.mode!=="DIRECT_BINANCE_FUTURES_READ_ONLY"||report.realOrders!==false||
    report.tradeLedgerAvailable!==false||!Array.isArray(report.rows)||report.rows.length!==2){
  status.textContent=authRequired?"Sign in to view separate metals feed verification.":"No verified direct metals sample yet.";
  rows.innerHTML='<tr><td colspan="5">Metals trade ledger unavailable; no zero balances assumed.</td></tr>';return;}
 const age=Date.now()-Date.parse(report.asOf),valid=age>=0&&age<180000;
 status.textContent=valid?"Separate sampled market data only · not a trade feed":"STALE SAMPLE · no prices displayed";
 rows.innerHTML=report.rows.map(x=>{
  const good=valid&&x.state==="FEED_VERIFIED";
  return '<tr><td>'+e(x.symbol)+'</td><td>'+e(good?"SAMPLE VERIFIED":valid?x.error??x.state:"STALE")+
   '</td><td>'+(good?px(x.bid)+' / '+px(x.ask):'UNAVAILABLE')+'</td><td>'+
   (good?px(x.mark):'UNAVAILABLE')+'</td><td>'+e(riya(x.checkedAt))+'</td></tr>';
 }).join("");
}

function renderV4TenSecondPaper(p){
 const status=$("v4TenSecondPaperStatus"),host=$("v4TenSecondPaperRows");
 if(!status||!host)return;
 if(authRequired||p?.mode!=="V4_10_SECOND_SEPARATE_PAPER_CHALLENGER"||
    p.paperOnly!==true||p.realOrders!==false||p.separateFromActiveV4!==true){
  status.textContent="Unavailable";
  host.textContent="Sign in to view the independent 10-second paper ledger.";
  return;
 }
 const open=Array.isArray(p.openPositions)?p.openPositions:[];
 const closed=Array.isArray(p.closedTrades)?p.closedTrades:[];
 const rejection=Object.entries(p.rejectionCounts??{}).sort((a,b)=>b[1]-a[1]).slice(0,5);
 const money=x=>x!==null&&x!==undefined&&Number.isFinite(Number(x))?f(Number(x),4)+" USDT":"—";
 const positionRows=open.map(x=>'<tr><td><b>'+e(x.coin)+'USDT</b></td>'+
  '<td class="'+(x.side===1?"positive":"negative")+'">'+e(x.sideName??(x.side===1?"LONG":"SHORT"))+'</td>'+
  '<td>'+e(f(x.entry,8))+'</td><td>'+e(f(x.stop,8))+' / '+e(f(x.target,8))+'</td>'+
  '<td>'+e(f(x.qty,6))+' / '+e(money(x.notional))+'</td>'+
  '<td>'+e(money(x.unrealizedNetUSDT))+'</td></tr>').join("");
 const tradeRows=closed.slice(-8).reverse().map(x=>'<tr><td><b>'+e(x.coin)+'USDT</b></td>'+
  '<td class="'+(x.side===1?"positive":"negative")+'">'+e(x.sideName??(x.side===1?"LONG":"SHORT"))+'</td>'+
  '<td>'+e(riya(x.entryAt))+'</td><td>'+e(riya(x.exitAt))+'</td>'+
  '<td>'+e(x.reason??"—")+'</td><td class="'+signedClass(x.netPnlUSDT)+'">'+e(money(x.netPnlUSDT))+'</td></tr>').join("");
 const rejects=rejection.map(([reason,count])=>'<span class="v4-paper-reject-chip">'+
  e(reason.replaceAll("_"," "))+' <b>'+e(count)+'</b></span>').join("");
 status.textContent=(p.enabled?"PAPER ENGINE ACTIVE":"PAPER ENGINE DISABLED")+
  " · "+(p.entries??0)+" entries · "+(p.openCount??0)+" open · "+(p.exits??0)+" closed";
 host.innerHTML='<div class="v4-paper-grid">'+
  '<div><small>SEPARATE STARTING BALANCE</small><b>'+e(money(p.initialCapital))+'</b></div>'+
  '<div><small>REALIZED NET</small><b class="'+signedClass(p.realizedNetUSDT)+'">'+e(money(p.realizedNetUSDT))+'</b></div>'+
  '<div><small>UNREALIZED NET</small><b class="'+signedClass(p.unrealizedNetUSDT)+'">'+e(money(p.unrealizedNetUSDT))+'</b></div>'+
  '<div><small>SAVED TRADES</small><b>'+e(p.entries??0)+' entries · '+e(p.exits??0)+' exits</b></div></div>'+
  '<p class="fine">This is a separate 10-second paper challenger. It does not alter the original V4 positions, risk, history or protected LONG rules. Quotes are simulated observations—not executed exchange fills. Real orders are OFF.</p>'+
  '<h3>Open 10-second paper positions</h3>'+
  '<div class="history-wrap"><table class="v4-micro-table"><thead><tr><th>Market</th><th>Side</th><th>Entry</th><th>Stop / target</th><th>Quantity / notional</th><th>Unrealized net</th></tr></thead><tbody>'+
  (positionRows||'<tr><td colspan="6">No open challenger positions.</td></tr>')+'</tbody></table></div>'+
  '<h3>Recent closed challenger trades</h3>'+
  '<div class="history-wrap"><table class="v4-micro-table"><thead><tr><th>Market</th><th>Side</th><th>Entry time (Riyadh)</th><th>Exit time (Riyadh)</th><th>Exit</th><th>Net PnL</th></tr></thead><tbody>'+
  (tradeRows||'<tr><td colspan="6">No closed challenger trades yet.</td></tr>')+'</tbody></table></div>'+
  '<p class="fine"><b>Top rejection gates:</b> '+(rejects||"None recorded yet")+
  ' · Sample size is not yet qualified for profitability claims.</p>';
}

function renderV4OneMinutePullback(research,paper,error){
 const status=$("v4OneMinuteStatus"),host=$("v4OneMinuteRows");
 if(!status||!host)return;
 if(authRequired||research?.mode!=="V4_1M_PULLBACK_PLUS_10S_CONFIRM_RESEARCH"||
    research.paperOnly!==true||research.realOrders!==false||research.activeV4LedgerModified!==false||
    paper?.mode!=="V4_1M_PULLBACK_10S_CONFIRM_SEPARATE_PAPER"||
    paper.paperOnly!==true||paper.realOrders!==false||paper.separateFromActiveV4!==true||
    paper.separateFromPaused10sLedger!==true||paper.autoPromotion!==false){
  status.textContent="Unavailable";
  host.textContent=error?"Challenger unavailable · "+String(error).slice(0,140):
   "Waiting for validated independent paper status.";
  return;
 }
 const rows=Object.values(research.latestByCoin??{}).sort((a,b)=>String(a.coin).localeCompare(String(b.coin)));
 const open=Array.isArray(paper.openPositions)?paper.openPositions:[];
 const closed=Array.isArray(paper.closedTrades)?paper.closedTrades:[];
 const reasons=Object.entries(paper.rejectionCounts??{}).sort((a,b)=>b[1]-a[1]).slice(0,5);
 const money=x=>x!==null&&x!==undefined&&Number.isFinite(Number(x))?f(Number(x),4)+" USDT":"—";
 const latestAt=rows.map(x=>Date.parse(x.checkedAt??"")).filter(Number.isFinite).sort((a,b)=>b-a)[0]??NaN;
 const age=Number.isFinite(latestAt)?Date.now()-latestAt:NaN;
 status.textContent=(research.marketsWithContext??0)+"/"+(research.marketsConfigured??0)+
  " markets · "+(paper.entries??0)+" entries · "+(paper.openCount??0)+" open · "+(paper.exits??0)+" closed";
 const openRows=open.map(x=>'<tr><td><b>'+e(x.coin)+'USDT</b></td>'+
  '<td class="'+(x.side===1?"positive":"negative")+'">'+e(x.sideName)+'</td>'+
  '<td>'+e(f(x.entry,8))+'</td><td>'+e(f(x.stop,8))+' / '+e(f(x.target,8))+'</td>'+
  '<td>'+e(f(x.qty,6))+' / '+e(money(x.notional))+'</td>'+
  '<td class="'+signedClass(x.unrealizedNetUSDT)+'">'+e(money(x.unrealizedNetUSDT))+'</td></tr>').join("");
 const closedRows=closed.slice(-8).reverse().map(x=>'<tr><td><b>'+e(x.coin)+'USDT</b></td>'+
  '<td>'+e(x.sideName)+'</td><td>'+e(riya(x.entryAt))+'</td><td>'+e(riya(x.exitAt))+'</td>'+
  '<td>'+e(x.reason??"—")+'</td><td class="'+signedClass(x.netPnlUSDT)+'">'+e(money(x.netPnlUSDT))+'</td></tr>').join("");
 const decisionRows=rows.map(x=>{
  const side=x.side===1?"LONG":x.side===-1?"SHORT":"NO ENTRY";
  const flow=(Number.isFinite(x.buySharePct)?f(x.buySharePct,1)+"% buy":"—")+
   " / "+(Number.isFinite(x.quoteVolumeUSDT)?f(x.quoteVolumeUSDT,0)+" USDT":"—")+
   " / "+(x.tradeCount??0)+" trades";
  const quote=(Number.isFinite(x.spreadBps)?f(x.spreadBps,2)+" bps":"—")+
   " / "+(Number.isFinite(x.quoteAgeMs)?f(x.quoteAgeMs/1000,2)+"s":"stale");
  return '<tr><td><b>'+e(x.coin)+'USDT</b></td><td>'+e(String(x.bias??"NO BIAS").replaceAll("_"," "))+
   '</td><td>'+e(side)+'<br><small>'+e(String(x.reason??"UNKNOWN").replaceAll("_"," "))+
   '</small></td><td>'+e(x.rsi1m??"—")+'</td><td>'+e(flow)+'</td><td>'+e(quote)+
   '</td><td>'+e(riya(x.checkedAt))+'</td></tr>';
 }).join("");
 const rejectHtml=reasons.map(([reason,count])=>'<span class="v4-paper-reject-chip">'+
  e(reason.replaceAll("_"," "))+' <b>'+e(count)+'</b></span>').join("");
 host.innerHTML='<div class="v4-paper-grid">'+
  '<div><small>PAPER EQUITY</small><b>'+e(money(paper.equity))+'</b></div>'+
  '<div><small>REALIZED NET</small><b class="'+signedClass(paper.realizedNetUSDT)+'">'+e(money(paper.realizedNetUSDT))+'</b></div>'+
  '<div><small>UNREALIZED NET</small><b class="'+signedClass(paper.unrealizedNetUSDT)+'">'+e(money(paper.unrealizedNetUSDT))+'</b></div>'+
  '<div><small>FORWARD RESULTS</small><b>'+e(paper.stats?.wins??0)+' wins / '+e(paper.stats?.losses??0)+
   ' losses · '+e(paper.stats?.closed??0)+' closed</b></div></div>'+
  '<p class="fine">Risk '+e(paper.risk?.riskPct)+'% / trade · Max exposure '+e(paper.risk?.maxExposurePct)+
   '% · Target '+e(paper.risk?.targetR)+'R · One position per coin · No global cap. '+
   'Last scan '+(Number.isFinite(age)&&age>=0?e(f(age/1000,1))+"s ago":"not yet scanned")+
   ' · '+e(research.barsScanned??0)+' completed 10s evaluation cycles. Sample is not qualified for profitability claims.</p>'+
  '<h3>Latest market gates</h3><div class="history-wrap"><table class="v4-micro-table"><thead><tr>'+
   '<th>Market</th><th>30m regime</th><th>1m / 10s decision</th><th>1m RSI</th><th>Buy flow / notional / trades</th><th>Spread / quote age</th><th>Checked (Riyadh)</th>'+
   '</tr></thead><tbody>'+(decisionRows||'<tr><td colspan="7">Warming up contiguous Spot bars.</td></tr>')+'</tbody></table></div>'+
  '<h3>Open paper positions</h3><div class="history-wrap"><table class="v4-micro-table"><thead><tr>'+
   '<th>Market</th><th>Side</th><th>Entry</th><th>Stop / target</th><th>Qty / notional</th><th>Unrealized net</th>'+
   '</tr></thead><tbody>'+(openRows||'<tr><td colspan="6">No open positions.</td></tr>')+'</tbody></table></div>'+
  '<h3>Recent closed paper trades</h3><div class="history-wrap"><table class="v4-micro-table"><thead><tr>'+
   '<th>Market</th><th>Side</th><th>Entry (Riyadh)</th><th>Exit (Riyadh)</th><th>Reason</th><th>Net PnL</th>'+
   '</tr></thead><tbody>'+(closedRows||'<tr><td colspan="6">No closed trades yet.</td></tr>')+'</tbody></table></div>'+
  '<p class="fine"><b>Top paper rejection gates:</b> '+(rejectHtml||"None recorded yet")+
   '. Existing main V4 and paused legacy 10-second books are not modified; real exchange orders remain OFF.</p>';
}

function renderV4OneMinutePullback(research,paper,error){
 const status=$("v4OneMinuteStatus"),host=$("v4OneMinuteRows");
 if(!status||!host)return;
 if(authRequired||research?.mode!=="V4_1M_PULLBACK_PLUS_10S_CONFIRM_RESEARCH"||
    research.paperOnly!==true||research.realOrders!==false||research.activeV4LedgerModified!==false||
    paper?.mode!=="V4_1M_PULLBACK_10S_CONFIRM_SEPARATE_PAPER"||
    paper.paperOnly!==true||paper.realOrders!==false||paper.separateFromActiveV4!==true||
    paper.separateFromPaused10sLedger!==true||paper.autoPromotion!==false){
  status.textContent="Unavailable";
  host.textContent=error?"Challenger unavailable · "+String(error).slice(0,140):
   "Waiting for validated independent paper status.";
  return;
 }
 const rows=Object.values(research.latestByCoin??{}).sort((a,b)=>String(a.coin).localeCompare(String(b.coin)));
 const open=Array.isArray(paper.openPositions)?paper.openPositions:[];
 const closed=Array.isArray(paper.closedTrades)?paper.closedTrades:[];
 const reasons=Object.entries(paper.rejectionCounts??{}).sort((a,b)=>b[1]-a[1]).slice(0,5);
 const money=x=>x!==null&&x!==undefined&&Number.isFinite(Number(x))?f(Number(x),4)+" USDT":"—";
 const latestAt=rows.map(x=>Date.parse(x.checkedAt??"")).filter(Number.isFinite).sort((a,b)=>b-a)[0]??NaN;
 const age=Number.isFinite(latestAt)?Date.now()-latestAt:NaN;
 status.textContent=(research.marketsWithContext??0)+"/"+(research.marketsConfigured??0)+
  " markets · "+(paper.entries??0)+" entries · "+(paper.openCount??0)+" open · "+(paper.exits??0)+" closed";
 const openRows=open.map(x=>'<tr><td><b>'+e(x.coin)+'USDT</b></td>'+
  '<td class="'+(x.side===1?"positive":"negative")+'">'+e(x.sideName)+'</td>'+
  '<td>'+e(f(x.entry,8))+'</td><td>'+e(f(x.stop,8))+' / '+e(f(x.target,8))+'</td>'+
  '<td>'+e(f(x.qty,6))+' / '+e(money(x.notional))+'</td>'+
  '<td class="'+signedClass(x.unrealizedNetUSDT)+'">'+e(money(x.unrealizedNetUSDT))+'</td></tr>').join("");
 const closedRows=closed.slice(-8).reverse().map(x=>'<tr><td><b>'+e(x.coin)+'USDT</b></td>'+
  '<td>'+e(x.sideName)+'</td><td>'+e(riya(x.entryAt))+'</td><td>'+e(riya(x.exitAt))+'</td>'+
  '<td>'+e(x.reason??"—")+'</td><td class="'+signedClass(x.netPnlUSDT)+'">'+e(money(x.netPnlUSDT))+'</td></tr>').join("");
 const decisionRows=rows.map(x=>{
  const side=x.side===1?"LONG":x.side===-1?"SHORT":"NO ENTRY";
  const flow=(Number.isFinite(x.buySharePct)?f(x.buySharePct,1)+"% buy":"—")+
   " / "+(Number.isFinite(x.quoteVolumeUSDT)?f(x.quoteVolumeUSDT,0)+" USDT":"—")+
   " / "+(x.tradeCount??0)+" trades";
  const quote=(Number.isFinite(x.spreadBps)?f(x.spreadBps,2)+" bps":"—")+
   " / "+(Number.isFinite(x.quoteAgeMs)?f(x.quoteAgeMs/1000,2)+"s":"stale");
  return '<tr><td><b>'+e(x.coin)+'USDT</b></td><td>'+e(String(x.bias??"NO BIAS").replaceAll("_"," "))+
   '</td><td>'+e(side)+'<br><small>'+e(String(x.reason??"UNKNOWN").replaceAll("_"," "))+
   '</small></td><td>'+e(x.rsi1m??"—")+'</td><td>'+e(flow)+'</td><td>'+e(quote)+
   '</td><td>'+e(riya(x.checkedAt))+'</td></tr>';
 }).join("");
 const rejectHtml=reasons.map(([reason,count])=>'<span class="v4-paper-reject-chip">'+
  e(reason.replaceAll("_"," "))+' <b>'+e(count)+'</b></span>').join("");
 host.innerHTML='<div class="v4-paper-grid">'+
  '<div><small>PAPER EQUITY</small><b>'+e(money(paper.equity))+'</b></div>'+
  '<div><small>REALIZED NET</small><b class="'+signedClass(paper.realizedNetUSDT)+'">'+e(money(paper.realizedNetUSDT))+'</b></div>'+
  '<div><small>UNREALIZED NET</small><b class="'+signedClass(paper.unrealizedNetUSDT)+'">'+e(money(paper.unrealizedNetUSDT))+'</b></div>'+
  '<div><small>FORWARD RESULTS</small><b>'+e(paper.stats?.wins??0)+' wins / '+e(paper.stats?.losses??0)+
   ' losses · '+e(paper.stats?.closed??0)+' closed</b></div></div>'+
  '<p class="fine">Risk '+e(paper.risk?.riskPct)+'% / trade · Max exposure '+e(paper.risk?.maxExposurePct)+
   '% · Target '+e(paper.risk?.targetR)+'R · One position per coin · No global cap. '+
   'Last scan '+(Number.isFinite(age)&&age>=0?e(f(age/1000,1))+"s ago":"not yet scanned")+
   ' · '+e(research.barsScanned??0)+' completed 10s evaluation cycles. Sample is not qualified for profitability claims.</p>'+
  '<h3>Latest market gates</h3><div class="history-wrap"><table class="v4-micro-table"><thead><tr>'+
   '<th>Market</th><th>30m regime</th><th>1m / 10s decision</th><th>1m RSI</th><th>Buy flow / notional / trades</th><th>Spread / quote age</th><th>Checked (Riyadh)</th>'+
   '</tr></thead><tbody>'+(decisionRows||'<tr><td colspan="7">Warming up contiguous Spot bars.</td></tr>')+'</tbody></table></div>'+
  '<h3>Open paper positions</h3><div class="history-wrap"><table class="v4-micro-table"><thead><tr>'+
   '<th>Market</th><th>Side</th><th>Entry</th><th>Stop / target</th><th>Qty / notional</th><th>Unrealized net</th>'+
   '</tr></thead><tbody>'+(openRows||'<tr><td colspan="6">No open positions.</td></tr>')+'</tbody></table></div>'+
  '<h3>Recent closed paper trades</h3><div class="history-wrap"><table class="v4-micro-table"><thead><tr>'+
   '<th>Market</th><th>Side</th><th>Entry (Riyadh)</th><th>Exit (Riyadh)</th><th>Reason</th><th>Net PnL</th>'+
   '</tr></thead><tbody>'+(closedRows||'<tr><td colspan="6">No closed trades yet.</td></tr>')+'</tbody></table></div>'+
  '<p class="fine"><b>Top paper rejection gates:</b> '+(rejectHtml||"None recorded yet")+
   '. Existing main V4 and paused legacy 10-second books are not modified; real exchange orders remain OFF.</p>';
}

function renderV5ForwardResearch(report){
 const status=$("v5ForwardStatus"),rows=$("v5ForwardRows");if(!status||!rows)return;
 if(authRequired){status.textContent="Sign in to view independent V5 forward results.";
  rows.innerHTML='<tr><td colspan="7">Sign in to view V5 research results.</td></tr>';return;}
 if(report?.mode!=="V5_FOUR_COIN_FORWARD_SHADOW"||report.separateFromV4!==true||
    report.historyImported!==false||report.autoPromoted!==false||report.realOrders!==false||
    report.paperOnly!==true||!Array.isArray(report.coins)||report.coins.length!==4){
  status.textContent="Independent V5 pilot not initialized or unavailable.";
  rows.innerHTML='<tr><td colspan="7">No verified V5 forward data available.</td></tr>';return;}
 const entryGate=report.entryPaused===true?"NEW ENTRIES PAUSED · exits stay active":report.entriesEnabled===true?"NEW ENTRIES ENABLED":"ENTRY STATE UNKNOWN";
 status.textContent="Separate V5 only · "+entryGate+" · "+report.initialized+"/4 initialized · "+
  report.open+"/2 open · "+report.closed+" saved exits · "+pnl(report.netUSDT)+
  " realized · open net "+(Number.isFinite(report.unrealizedNetUSDT)?pnl(report.unrealizedNetUSDT):"UNAVAILABLE ("+report.unpricedOpen+" unpriced)")+" · NOT PROVEN PROFITABLE"+(report.entryRevision?" · "+report.entryRevision.cohorts.map(c=>c.name+" "+c.closed+" closed / "+pnl(c.netUSDT)).join(" · "):"");
 rows.innerHTML=report.coins.map(c=>{
  const p=c.open,stats=c.closed?((c.profitFactor==null?"N/A":Number(c.profitFactor).toFixed(2))+
   " / "+(c.winRatePct==null?"N/A":Number(c.winRatePct).toFixed(1)+"%")):"NO SAMPLE";
  const state=c.error?"SCAN ERROR: "+c.error:p?p.side+" OPEN":c.pending?"PENDING "+(c.pending>0?"LONG":"SHORT"):c.initialized?"WAITING":"INITIALIZING";
  const edge=c.closed?(c.expectancy==null?"N/A":pnl(c.expectancy))+" / "+
   (c.drawdownPct==null?"N/A":Number(c.drawdownPct).toFixed(2)+"%"):"NO SAMPLE";
  return '<tr><td>'+e(c.coin)+'</td><td>'+e(state)+(c.lastGate?'<br><small>'+e(c.lastGate)+'</small>':'')+
   '</td><td>'+(p?px(p.entry)+' / '+px(p.stop)+' / '+px(p.target):'—')+'</td><td>'+
   e(c.closed)+' / '+e(c.quoteExits)+(c.fallbackExits?' · '+e(c.fallbackExits)+' OHLC fallback':'')+
   '</td><td class="'+signedClass(c.realizedNetUSDT)+'">'+pnl(c.realizedNetUSDT)+pilotOpenMark(c)+
   '</td><td>'+e(stats)+'</td><td>'+e(edge)+'</td></tr>';
 }).join("");
}
function v5ResearchView(report,coin){
 if(report?.mode!=="V5_1H_INDEPENDENT_HISTORICAL_RESEARCH"||
   report.provenProfitable!==false||
   report.actualForwardPaperExits!==0||
   report.autoPromoted!==false)return "";
 const c=report.coins?.find(x=>x.coin===coin);
 if(!c)return "";
 const summary=report.summary;
 const format=(label,y)=>'<div><small>'+label+'</small><strong class="'+
  signedClass(y.netUSDT)+'">'+pnl(y.netUSDT)+'</strong><small>'+
  y.exits+' hypothetical exits</small></div>';
 const attr=(phase,kind)=>report.directionEvidence?.[phase]?.[kind]?.netUSDT??null;
 const long="V5_1H_EXPANSION_LONG",short="V5_1H_EXPANSION_SHORT";
 return '<hr class="v5-separation"><h3 class="policy-coin-header">V5 alternative · 1H breakout · RESEARCH ONLY</h3>'+
  '<p class="v4-audit-warning">This is the frozen historical report of a DIFFERENT, unqualified 1-hour breakout idea. This historical report contains NO saved forward paper trades, NO account equity, and NO exchange fills. Separate V5 forward results appear in their own panel. '+
  'Review was negative and 0 of 28 coins passed all predeclared qualification checks. '+
  'Later results favored SHORT trades; this may reflect one market regime. It is not the active strategy.</p>'+
  '<div class="v4-audit-kpis">'+
   format('V5 train · 28', {netUSDT:summary.trainNetUSDT,exits:summary.trainExits})+
   format('V5 review · 28',{netUSDT:summary.reviewNetUSDT,exits:summary.reviewExits})+
   format('V5 holdout · 28',{netUSDT:summary.holdoutNetUSDT,exits:summary.holdoutExits})+
  '</div><p class="v4-audit-note">V5 stressed holdout '+pnl(summary.stressHoldoutNetUSDT)+
   ' · '+summary.holdoutPositiveCoins+' positive and '+summary.holdoutNegativeCoins+
   ' negative historical coin scenarios. These are 28 separate hypothetical 1,000-USDT models, NOT one portfolio.</p>'+
  '<div class="policy-table-scroll"><table class="v4-audit-table"><thead><tr>'+
   '<th>V5 1H direction</th><th>Training</th><th>Review</th><th>Holdout</th><th>Stress holdout</th>'+
   '</tr></thead><tbody>'+
   [long,short].map(k=>'<tr><td>'+e(k.endsWith("LONG")?"LONG breakout":"SHORT breakout")+'</td>'+
    ['train','review','holdout','stressedHoldout'].map(p=>'<td class="'+
     signedClass(attr(p,k))+'">'+pnl(attr(p,k))+'</td>').join('')+'</tr>').join('')+
  '</tbody></table></div>'+
  '<h3 class="policy-coin-header">'+e(coin)+' · V5 hypothetical 1H exits, not trade history</h3>'+
  '<div class="v4-audit-kpis">'+format('V5 train',c.train)+
   format('V5 review',c.review)+format('V5 holdout',c.holdout)+'</div>'+
  '<p class="v4-audit-note">V5 '+e(coin)+' stressed holdout '+pnl(c.stressHoldout.netUSDT)+
   ' · '+c.holdout.exits+' modeled exits. No live quote execution, futures funding, borrow costs, or cross-coin capacity. '+
   'Historical selection can overfit; a new later forward sample is essential.</p>'+
  '<a class="v4-audit-source" href="'+e(report.evidenceRun)+
   '" target="_blank" rel="noopener noreferrer">Reproduce V5 research / CI evidence</a>';
}

function renderV4HistoricalAudit(){
 const host=$("v4HistoricalResults"),d=v4HistoricalReport;
 if(!host||!d)return;
 const c=d.coins.find(x=>x.coin===model.selected);
 if(!c)return;
 const x=d.summary,b=d.byPolicy;
 const period=(name,y)=>'<div><small>'+name+'</small><strong class="'+
  signedClass(y.netUSDT)+'">'+pnl(y.netUSDT)+'</strong>'+
  '<small>'+y.exits+' simulated historical exits</small></div>';
 const rows=Object.entries(V4_POLICY_NAMES).map(([k,label])=>{
  const review=b.review?.[k],hold=b.holdout?.[k],stress=b.stressHoldout?.[k];
  return '<tr><td>'+e(label)+'</td><td class="'+signedClass(review?.netUSDT)+
   '">'+pnl(review?.netUSDT)+'</td><td class="'+signedClass(hold?.netUSDT)+
   '">'+pnl(hold?.netUSDT)+'</td><td class="'+signedClass(stress?.netUSDT)+
   '">'+pnl(stress?.netUSDT)+'</td></tr>';
 }).join('');
 host.innerHTML='<p class="v4-audit-warning"><b>Historical V4 was net negative:</b> 28 independent Spot models, '+
  'not actual V4 forward fills. Negative holdout performance means the original V4 strategy did not demonstrate an edge. '+
  'Removing losing entries now makes the previous holdout development data for the modified strategy; a new future evaluation is required.</p>'+
  '<div class="v4-audit-kpis">'+period('TRAIN · all 28',x.train)+
  period('REVIEW · all 28',x.review)+period('HOLDOUT · all 28',x.holdout)+'</div>'+
  '<p class="v4-audit-note">Holdout: '+x.holdoutPositiveCoins+' positive coins, '+
  x.holdoutNegativeCoins+' negative. Stress-model holdout: '+
  pnl(x.stressedHoldoutNetUSDT)+
  '. Only FIL passed the predeclared historical thresholds, but its training result was negative and none of these are proven executable trades.</p>'+
  '<div class="policy-table-scroll"><table class="v4-audit-table"><thead><tr>'+
  '<th>Entry type</th><th>Review net</th><th>Holdout net</th><th>Stress holdout net</th>'+
  '</tr></thead><tbody>'+rows+'</tbody></table></div>'+
  '<h3 class="policy-coin-header">'+e(model.selected)+' · historical counterfactual (NOT SAVED FORWARD TRADES)</h3>'+
  '<div class="v4-audit-kpis">'+period('TRAIN · '+e(model.selected),c.train)+
  period('REVIEW · '+e(model.selected),c.review)+
  period('HOLDOUT · '+e(model.selected),c.holdout)+'</div>'+
  '<p class="v4-audit-note">Stress holdout '+pnl(c.stressedHoldout.netUSDT)+
  ' · '+c.holdout.exits+' holdout exits · holdout PF '+
  (c.holdout.profitFactor===null?'UNVERIFIED':f(c.holdout.profitFactor,2))+
  '. Simulated next-bar open and stop-first OHLC: no recorded executable spreads, quote depth, derivatives funding, borrowing, or 4-slot portfolio contention.</p>'+
  '<a class="v4-audit-source" target="_blank" rel="noopener noreferrer" href="'+e(d.auditRunURL)+
  '">View reproducible GitHub historical audit</a>'+
  v5ResearchView(d.independentV5Research,model.selected);
}
async function loadV4HistoricalAudit(){
 if(authRequired){
  $("v4HistoricalResults").textContent="Sign in to view independent historical research.";
  return;
 }
 if(v4HistoricalBusy)return;
 if(v4HistoricalReport){renderV4HistoricalAudit();return;}
 v4HistoricalBusy=true;
 $("v4HistoricalResults").innerHTML='<p class="fine">Loading the independent 28-market real-OHLC audit...</p>';
 try{
  const d=await get("/api/paper/v4/historical-audit");
  if(d.mode!=="HISTORICAL_V4_RESEARCH_READ_ONLY"||
   d.provenProfitability!==false||d.noSavedV4PaperTradesIncluded!==true||
   !Array.isArray(d.coins)||d.coins.length!==28||
   d.summary?.coins!==28||
   d.independentV5Research?.mode!=="V5_1H_INDEPENDENT_HISTORICAL_RESEARCH"||
   d.independentV5Research?.autoPromoted!==false||
   d.independentV5Research?.provenProfitable!==false)
    throw Error("Historical V4 evidence fails source isolation");
  v4HistoricalReport=d;
  renderV4HistoricalAudit();
 }catch(err){
  $("v4HistoricalResults").innerHTML=authRequired?
   '<p class="fine">Sign in to view independent historical research.</p>':
   '<p class="v4-audit-warning">Historical risk audit unavailable: '+
    e(err.message)+'. This is not evidence of positive performance.</p>';
 }finally{v4HistoricalBusy=false;}
}


function renderV4SignalFunnel(){
 const box=$("v4SignalFunnel");
 if(!box)return;
 const report=model.snapshot?.forwardSignalFunnel;
 if(report?.mode!=="V4_SAVED_FORWARD_SIGNAL_FUNNEL"||
   report.olderStrategiesIncluded!==false||
   report.historicalBacktestSignalsIncluded!==false){
  box.textContent="Waiting for verified NEW V4 signal telemetry.";
  return;
 }
 const total=report.total,c=report.coins[model.selected];
 if(!c){box.textContent="No saved NEW V4 signal record for this coin.";return;}
 const count=(n)=>String(Number.isFinite(n)?n:0);
 const causes=Object.entries(c.quoteDenials??{})
  .sort((a,b)=>b[1]-a[1]).slice(0,5);
 const signals=Object.entries(c.last24h.byPolicy??{})
  .sort((a,b)=>b[1]-a[1]).slice(0,4);
 box.innerHTML=
  '<div class="funnel-grid">'+
   '<div><small>31 markets · admitted-policy signals</small><b>'+count(total.signals)+'</b></div>'+
   '<div><small>Policy-blocked patterns</small><b>'+count(total.policyBlockedSignals)+'</b></div>'+
   '<div><small>Unique quote-denied signal windows*</small><b>'+count(total.distinctQuoteDeniedWindows24h)+'</b></div>'+
   '<div><small>Signals while coin occupied</small><b>'+count(total.signalsWhilePositionOpen)+'</b></div>'+
   '<div><small>Saved V4 entries</small><b>'+count(total.paperEntries)+'</b></div>'+
   '<div><small>Unfilled next-bar windows</small><b>'+count(total.unfilled)+'</b></div>'+
   '<div><small>Current pending setups</small><b>'+count(total.pending)+'</b></div></div>'+
  '<p class="funnel-coin"><b>'+e(model.selected)+' · '+e(c.phase)+'</b>'+
   '<span>'+count(c.last24h.closedSignals)+' closed signals · '+
    count(c.last24h.signalsWhilePositionOpen)+' while this coin already open · '+
    count(c.last24h.savedEntries)+' entries · '+
    count(c.last24h.unfilledWindows)+' expired windows · '+
    count(c.last24h.policyBlockedSignals)+' policy-blocked patterns (24h)</span></p>'+
  '<p class="funnel-meta">Fresh live quote: '+(c.quoteFresh?'YES':'NO')+
   ' · age '+(c.quoteAgeMs==null?'not observed':count(c.quoteAgeMs)+' ms')+
   ' · spread '+(c.quoteSpreadBps==null?'not observed':f(c.quoteSpreadBps,2)+' bps')+
   '</p>'+
  '<p class="funnel-meta">Latest confirmed signal: '+
   (c.latestSignal?e(c.latestSignal.side)+' · '+
    e(c.latestSignal.policy)+' · '+e(riya(c.latestSignal.at))+
    (c.latestSignal.alreadyInPositionAtClose===true?
     ' · already had an open position (not a new entry)':
     c.latestSignal.alreadyInPositionAtClose===null?' · occupancy unknown':''):
    'NONE IN RETAINED LAST 24H')+'</p>'+
  (c.mostRecentUnfilled?.observedWindowDenialCounts?'<p class="funnel-meta">Observed rejection attempts in this window: '+Object.entries(c.mostRecentUnfilled.observedWindowDenialCounts).map(([k,v])=>e(k)+' ('+count(v)+')').join(', ')+' · last: '+e(c.mostRecentUnfilled.lastObservedDenialReason)+'</p>':'')+
  '<p class="funnel-meta">Last meaningful quote gate: '+
   (c.lastMeaningfulQuoteGate?e(c.lastMeaningfulQuoteGate.reason)+' · '+
    e(riya(c.lastMeaningfulQuoteGate.at)):'NO ADMISSION FAILURE OBSERVED')+'</p>'+
  '<p class="funnel-meta">Entry policies signaled: '+
   (signals.length?signals.map(([k,v])=>e(k)+' ('+count(v)+')').join(', '):'NONE')+'</p>'+
  '<p class="funnel-meta">Distinct selected-coin signals with at least one quote rejection since latest restart (24h): '+
   count(c.distinctQuoteDeniedWindows24h)+' · first reason: '+
   (Object.keys(c.firstDenialByReason24h??{}).length?
     Object.entries(c.firstDenialByReason24h).map(([k,v])=>e(k)+' ('+count(v)+')').join(', '):
     'NONE OBSERVED')+'</p>'+
  '<p class="funnel-meta">Expired signal windows with saved first observed quote-denial evidence (24h): '+
   (Object.keys(total.persistedUnfilledObservedFirstDenials??{}).length?
    Object.entries(total.persistedUnfilledObservedFirstDenials).map(([k,v])=>
      e(k)+' ('+count(v)+')').join(', '):'NONE')+
   ' · expired windows without captured denial: '+
   count(total.persistedUnfilledDenialUnknown)+'</p>'+
  '<p class="funnel-meta">Expired windows by ANY observed blocker (overlapping counts, not missed trades): '+
   (Object.keys(total.persistedUnfilledObservedAnyDenials??{}).length?Object.entries(total.persistedUnfilledObservedAnyDenials).map(([k,v])=>e(k)+' ('+count(v)+')').join(', '):'NONE CAPTURED')+
   ' · older or incomplete evidence: '+count(total.persistedUnfilledFullWindowUnknown)+'</p>'+
  '<p class="funnel-meta">Latest selected-coin expired signal: '+
   (c.mostRecentUnfilled?
     e(riya(c.mostRecentUnfilled.at))+' · '+
     (c.mostRecentUnfilled.denialEvidence==='OBSERVED_FIRST_REJECTED_ENTRY_QUOTE'?
       'first observed blocker: '+e(c.mostRecentUnfilled.firstObservedDenialReason):
       'specific blocker NOT CAPTURED'):
     'NONE IN RETAINED LAST 24H')+'</p>'+
  '<p class="funnel-meta">Most recent policy-blocked pattern: '+
   (c.mostRecentBlockedPolicySignal?e(c.mostRecentBlockedPolicySignal.policy)+' · '+
    e(riya(c.mostRecentBlockedPolicySignal.at))+
    (c.mostRecentBlockedPolicySignal.alreadyInPositionAtClose===true?
     ' · coin was already open':''):'NONE RECORDED')+'</p>'+
  '<p class="funnel-meta">Quote checks rejected (observed attempts, not missed trade count): '+
   (causes.length?causes.map(([k,v])=>e(k)+' ('+count(v)+')').join(', '):'NONE OBSERVED')+'</p>'+
  '<p class="v4-audit-note">A repeated signal while the same coin already has an open paper position is not a new trade opportunity. Other signals still require a fresh executable-side quote, enough depth, and risk approval. '+count(total.signalsOccupancyUnknown)+' signals have unknown occupancy. An unfilled window is not proof an executable trade was missed. *A unique quote-denied signal may subsequently open and is NOT a missed trade. Policy-blocked patterns never open or reverse automatically. Older blocked events predate this audit. Quote counters reset after restart; saved first-denial reasons survive restarts but are not proof of a missed executable trade. Archived and historical trades are excluded.</p>';
}

function renderV4PositionIntegrity(){
 const host=$("v4PositionIntegrity"),s=model.snapshot;
 if(!host)return;
 const audit=s?.positionIntegrity;
 if(!audit||audit.mode!=="V4_SAVED_OPEN_POSITION_INTEGRITY"||
   audit.olderLedgerIncluded!==false||
   audit.noRealOrders!==true){
  host.textContent="Position integrity audit unavailable. Never substitute old ledger data.";
  return;
 }
 const r=audit.coins?.[model.selected];
 if(!r){host.textContent="No saved new V4 book for this coin.";return;}
 if(!r.opened){
  host.innerHTML='<small>Saved V4 position check: '+e(r.status)+
   ' · no open paper position. No old trades shown.</small>';
  return;
 }
 const valid=r.faults.length===0;
 const mark=coinRow()?.mark;
 const fresh=validQuote(s,mark)&&Number.isFinite(r.modeledUnrealizedUSDT);
 const reason=String(mark?.markStatus??r.markStatus??"QUOTE_UNAVAILABLE");
 host.innerHTML='<div><b class="'+(valid?"positive":"negative")+'">POSITION '+
  (valid?'FIELDS VALIDATED':'INTEGRITY WARNING')+'</b>'+
  ' <small>· '+e(r.status)+' · PAPER ONLY</small></div>'+
  '<div class="v4-integrity-row">Entry evidence: '+e(r.entryQuoteSource??"UNVERIFIED")+
   ' · signal closed '+e(riya(r.originatingClosedSignalAt))+
   ' · entry saved '+e(riya(r.enteredAt))+'</div>'+
  '<div class="v4-integrity-row">Realized equity / saved V4 exit reconciliation: <b>'+e(r.equityReconciliation??"NOT_VERIFIED")+'</b></div>'+
  '<div class="v4-integrity-row">Risk at entry: '+f(r.plannedStopLossAtEntryUSDT,4)+
   ' USDT planned stop loss against '+f(r.riskBudgetUSDT,4)+
   ' USDT budget · entry fee '+f(r.initialEntryFeeUSDT,4)+' USDT</div>'+
  '<div class="v4-integrity-row">Entry observed spread: '+
   f(r.entrySpreadBps,2)+' bps. Exit quote: '+
   (fresh?'<b>FRESH · '+pnl(r.modeledUnrealizedUSDT)+'</b>':
    '<b>NOT PRICED · '+e(reason)+'</b>')+
   (r.quoteAgeMs!=null?' · '+f(r.quoteAgeMs,0)+' ms old':'')+'</div>'+
  (r.faults.length?'<div class="v4-integrity-alert">Saved-position issue: '+
   r.faults.map(e).join(', ')+'</div>':'')+
  '<p class="v4-audit-note">A saved paper position is not a real exchange fill. Open PnL is only shown as current when the executable-side quote passes the 1.5-second freshness and top-book depth checks. Estimated equity is not withdrawable capital.</p>';
}

function render(){
 if(authRequired){showSignIn();return;}
 renderSummary();renderMarkets();renderSelected();renderPositions();
 renderV4PolicyAttribution();
 renderV4SignalFunnel();
 renderV4PositionIntegrity();
 if(v4HistoricalReport&&$("v4HistoricalAudit")?.open)renderV4HistoricalAudit();
}
async function loadOverview(){
 if(model.loadingOverview)return;
 model.loadingOverview=true;
 try{
  const s=await get("/api/paper/v4/overview");
  if(authRequired)return; // Discard in-flight private response after session expiration.
  if(s.mode!=="ACTIVE_V4_ONLY_FORWARD_PAPER"||s.liveOrders!==false||
   s.oldDataVisible!==false||s.oldDataArchived!==true||
   !Array.isArray(s.coins)||s.coins.length!==31)
   throw Error("Unsafe or mixed legacy/V4 portfolio response");
  if(model.snapshot&&Date.parse(s.asOf)<Date.parse(model.snapshot.asOf))return;
  const before=coinRow()?.closed??null;
  model.snapshot=s;
  void loadDesk();
  if(!s.coins.some(x=>x.coin===model.selected))model.selected=s.coins[0].coin;
  render();
  if($("chartError").textContent.startsWith("V4 paper snapshot unavailable:"))$("chartError").textContent="";
  if(before!==null&&before!==coinRow()?.closed)void loadHistory();
 }catch(err){
  if(authRequired){showSignIn();return;}
  $("serverStatus").textContent="CONNECTION ERROR";
  $("liveStatus").textContent="DATA UNAVAILABLE";
  $("chartError").textContent="V4 paper snapshot unavailable: "+String(err?.message??err).slice(0,140);
  // Existing cached marks automatically fail validQuote once they expire.
  if(model.snapshot)render();
 }finally{model.loadingOverview=false;}
}
async function loadHistory(){
 if(authRequired){
  $("coinHistory").innerHTML='<tr><td colspan="7">Sign in to view saved V4 exits.</td></tr>';
  return;
 }
 const coin=model.selected,id=++model.historySeq;
 $("coinHistory").innerHTML='<tr><td colspan="7">Loading saved V4 records…</td></tr>';
 try{
  const d=await get("/api/paper/v4/coin-history?coin="+encodeURIComponent(coin));
  if(authRequired||id!==model.historySeq||coin!==model.selected)return;
  if(d.mode!=="ACTIVE_V4_ONLY_SAVED_COIN_HISTORY"||d.coin!==coin||
   d.engine!=="regime_v4_forward"||d.oldRecordsIncluded!==false||
   d.historicalBacktestsIncluded!==false||!Array.isArray(d.trades))
   throw Error("Mixed archive and V4 history rejected");
  model.coinHistory=d;
  const sorted=[...d.trades].sort((a,b)=>Date.parse(b.exitTime)-Date.parse(a.exitTime));
  $("coinHistory").innerHTML=sorted.length?sorted.map(t=>
   '<tr><td>'+e(riya(t.exitTime))+'</td><td>'+e(t.side)+'<br><small>'+
   e(t.signalPolicy??"V4")+
   (t.experimentalPilot?.id?" · HALF-RISK THIRD SHORT PILOT":"")+
   '</small></td><td>'+px(t.entryPrice)+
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
 if(authRequired){
  $("chartError").textContent="Sign in to load the protected chart.";
  return;
 }
 if(model.loadingChart&&!force)return;
 const coin=model.selected,tf=model.tf,seq=++model.chartSeq;
 model.loadingChart=true;
 const key=coin+"|"+tf;
 if(model.chartKey!==key){
  if(model.series){wipeLines();model.series.setData([]);model.seriesMarkers?.setMarkers?.([]);}
  $("lastOhlc").textContent="Loading "+coin+"USDT Spot "+tf+" candles…";
  $("chartTime").textContent="Awaiting verified Binance Spot response";
 }
 try{
  const data=await get("/api/paper/v4/chart?coin="+encodeURIComponent(coin)+
   "&tf="+encodeURIComponent(tf)+"&bars=320");
  if(authRequired||seq!==model.chartSeq||coin!==model.selected||tf!==model.tf)return;
  if(data.mode!=="ACTIVE_V4_ONLY_SAVED_COIN_CHART"||
   data.coin!==coin||data.timeframe!==tf||data.engine!=="regime_v4_forward"||
   data.source!=="BINANCE_SPOT_PUBLIC_OHLC"||data.market?.venue!=="BINANCE"||
   data.market?.marketType!=="SPOT"||data.market?.symbol!==coin+"USDT"||
   data.market?.timeframe!==tf||data.market?.usesFutures!==false||
   data.oldRecordsIncluded!==false||!Array.isArray(data.candles)||
   !Array.isArray(data.markers)||!Array.isArray(data.positions))
   throw Error("Wrong market, timeframe or old strategy chart data was rejected");
  ensureChart();
  const candles=data.candles;
  if(!candles.length||candles.some(c=>![c.time,c.open,c.high,c.low,c.close].every(Number.isFinite)))throw Error("Invalid Spot candles");
  const reset=model.chartKey!==key;
  const visible=!reset?model.chart.timeScale().getVisibleRange?.():null;
  const price=candles.at(-1).close;
  const precision=price<.00001?10:price<.001?8:price<1?6:price<100?4:2;
  model.series.applyOptions({priceFormat:{type:"price",precision,minMove:10**(-precision)}});
  model.series.setData(candles);
  model.chartKey=key;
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
  $("chartTime").textContent="BINANCE SPOT · "+tf+" · "+data.market.state.replaceAll("_"," ")+" · checked "+riya(data.market.checkedAt)+" Riyadh · "+data.markers.length+" saved annotations";
  if(reset)model.chart.timeScale().setVisibleLogicalRange({from:Math.max(0,candles.length-105),to:candles.length+5});
  else if(visible&&visible.to<candles.at(-1).time-60)model.chart.timeScale().setVisibleRange(visible);
  $("chartError").textContent=data.unplacedMarkers?
   data.unplacedMarkers+" saved V4 markers fall outside these real candles; no artificial candles were created.":"";
 }catch(err){
  if(authRequired){
   $("chartError").textContent="Sign in to load protected chart and trading data.";
  }else if(seq===model.chartSeq){
   $("chartError").textContent="V4 Spot chart unavailable: "+String(err?.message??err).slice(0,170);
   $("chartTime").textContent="STALE / NOT VERIFIED — no new Spot candles";
  }
 }finally{if(seq===model.chartSeq)model.loadingChart=false;}
}
async function updateAll(force=false){
 if(authRequired)return;
 await loadOverview();
 if(force&&!authRequired&&model.snapshot)
  await Promise.all([loadChart(true),loadHistory()]);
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
 for(const id of ["leverageEquity","leverageMargin","leverageEntry","leverageStop","leverageFees","leverageFunding"])$(id)?.addEventListener("input",renderFuturesLeverageLab);
 $("leverageRecalculate")?.addEventListener("click",renderFuturesLeverageLab);
 renderFuturesLeverageLab();
 for(const b of document.querySelectorAll("[data-desk-tab]"))b.addEventListener("click",()=>{
  deskTab=b.dataset.deskTab;for(const x of document.querySelectorAll("[data-desk-tab]"))x.classList.toggle("selected",x===b);renderDesk();
 });
 $("deskEngine")?.addEventListener("change",renderDesk);
 $("deskSearch")?.addEventListener("input",renderDesk);
 $("deskRows")?.addEventListener("click",event=>{
  if(authRequired||!deskData)return;
  const b=event.target.closest("[data-desk-follow],[data-desk-coin]");if(!b)return;
  if(b.dataset.deskCoin){selectCoin(b.dataset.deskCoin);$("candleChart")?.scrollIntoView({behavior:"smooth",block:"center"});return;}
  const id=b.dataset.deskFollow;
  if(![...deskData.open,...deskData.closed].some(r=>r.id===id))return;
  if(deskFollows.has(id))deskFollows.delete(id);else deskFollows.add(id);
  try{localStorage.setItem(FOLLOW_KEY,JSON.stringify([...deskFollows].slice(-500)));}catch{}
  renderDesk();
 });

 $("marketSearch").addEventListener("input",renderMarkets);
 $("v4HistoricalAudit")?.addEventListener("toggle",()=>{
  if($("v4HistoricalAudit").open)void loadV4HistoricalAudit();
 });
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
 $("refreshNow").addEventListener("click",()=>{
  if(authRequired&&(!portal&&!sessionStorage.getItem("basitAdminToken"))){
   showSignIn();return;
  }
  clearSignIn();void updateAll(true);
 });
 $("refreshHistory").addEventListener("click",()=>void loadHistory());
 $("logout").addEventListener("click",()=>void logout());
 $("v4LocalSignIn")?.addEventListener("submit",event=>{
  event.preventDefault();
  const token=$("v4LoginKey").value;
  $("v4LoginKey").value="";
  connectV4LocalKey(token);
 });
 $("connectApi").addEventListener("click",()=>{
  const token=$("adminToken").value;
  $("adminToken").value="";
  if(portal){clearSignIn();void updateAll(true);return;}
  connectV4LocalKey(token);
 });
 $("logout").hidden=!portal&&!sessionStorage.getItem("basitAdminToken");
 if(!portal&&!sessionStorage.getItem("basitAdminToken"))
  showSignIn();
 else void updateAll(true);
 setInterval(()=>{if(!document.hidden&&!authRequired)void loadOverview();},4000);
 setInterval(()=>{if(!document.hidden&&!authRequired){if(deskData)renderDesk();void loadDesk();}},1000);
 setInterval(()=>{if(!document.hidden&&!authRequired)void loadChart();},5000);
 document.addEventListener("visibilitychange",()=>{
  if(document.hidden)return;
  render();
  if(!authRequired)void updateAll(true);
 });
});
