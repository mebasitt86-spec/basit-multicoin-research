"use strict";

const COINS=["BTC","ETH","SOL","BNB","XRP","DOGE","ADA","LINK","AVAX","SUI","NEAR","UNI","AAVE","PEPE","TRX","LTC","BCH","XLM","HBAR","ETC","DOT","ATOM","FIL","ICP","SHIB","OP","ARB","TON","XAU","XAG"];
const el=id=>document.getElementById(id);
const num=(v,d=2)=>typeof v==="number"&&Number.isFinite(v)?v.toLocaleString(undefined,{minimumFractionDigits:d,maximumFractionDigits:d}):"—";
const html=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"})[c]);
let model=null,coin="BTC",jobTimer=null,activeTab="research";

function notify(message,error=false){const t=el("toast");t.textContent=message;t.className="toast show"+(error?" error":"");setTimeout(()=>t.classList.remove("show"),9000);}
async function request(url,method="GET",body){
  const token=sessionStorage.getItem("basitAdminToken")??"";
  const r=await fetch(url,{method,headers:{"Accept":"application/json",...(token?{"Authorization":`Bearer ${token}`}:{}) ,...(body?{"Content-Type":"application/json"}:{})},body:body?JSON.stringify(body):undefined});
  let payload;try{payload=await r.json();}catch{throw Error(`Server returned HTTP ${r.status} without JSON`);}
  if(!r.ok)throw Error(payload.error??`HTTP ${r.status}`);return payload;
}

function setTab(value){
  activeTab=value;
  document.querySelectorAll(".tab").forEach(b=>{const active=b.dataset.tab===value;b.classList.toggle("active",active);b.setAttribute("aria-selected",String(active));});
  for(const key of ["research","profile","paper"])el(key+"Panel").classList.toggle("hidden",key!==value);
}
function renderCoins(){
  const q=el("coinSearch").value.trim().toUpperCase();const list=el("coinList");
  list.innerHTML=COINS.filter(x=>x.includes(q)).map(c=>{
    const cfg=model?.profiles?.[c],note=cfg?.enabled?"Enabled":"Off / unsupported";
    return `<button class="coin-item ${c===coin?"active":""}" data-coin="${c}" title="${html(note)}"><span><span class="coin-dot ${cfg?.enabled?"on":""}"></span><span class="coin-symbol">${c}</span></span><span class="coin-sub">${html(cfg?.timeframe??"—")}</span></button>`;
  }).join("");
  list.querySelectorAll(".coin-item").forEach(b=>b.addEventListener("click",()=>selectCoin(b.dataset.coin)));
}
function renderProfile(){
  const p=model?.profiles?.[coin];if(!p)return;
  el("enabled").checked=p.enabled;for(const key of ["timeframe","strategy","direction","riskPct","maxExposurePct","stopAtr","targetAtr","maxHoldingBars","exitMode","trailAtr","trailActivateR","comment"])
    el(key).value=p[key]??({exitMode:"fixed",trailAtr:2.2,trailActivateR:1.5}[key]??"");
  el("feedNote").textContent=p.symbol?`Market feed: Binance SPOT ${p.symbol} / USDT. Short entries are hypothetical.`:"Feed unsupported: licensed XAU/XAG data not configured.";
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
  const list=COINS.filter(c=>c!=="XAU"&&c!=="XAG"),research=model?.research??{},done=list.filter(c=>research[c]);
  const rows=done.map(c=>{const r=research[c],s=r.suggested;
    return `<tr><td><button class="btn subtle" data-open-coin="${html(c)}">${html(c)}</button></td><td>${html(s?.timeframe??"—")}</td><td>${html(s?.strategy??"No eligible candidate")}</td><td>${html(s?.direction??"—")}</td><td>${html(s?.exitMode??"—")}</td><td><span class="badge ${r.qualified?"green":"red"}">${r.qualified?"Historical candidate":"Research only"}</span></td><td>${html(r.date?.slice(0,10)??"")}</td></tr>`;}).join("");
  el("allCoinOverview").innerHTML=`<h3 class="subheading">All-coin research status: ${done.length}/28 tested · ${done.filter(c=>research[c].qualified).length} historically qualified</h3><p class="small-note">These are train-selected suggestions, NOT profitable recommendations. Select a coin to view its review/holdout rejection reasons.</p>`+
    (rows?`<div class="table-scroll"><table class="data-table"><thead><tr><th>Coin</th><th>TF</th><th>Strategy</th><th>Side</th><th>Exit</th><th>Result</th><th>Test date</th></tr></thead><tbody>${rows}</tbody></table></div>`:"<p class='small-note'>No multi-coin audit saved on this server yet.</p>");
  el("allCoinOverview").querySelectorAll("[data-open-coin]").forEach(b=>b.addEventListener("click",()=>selectCoin(b.dataset.openCoin)));
}
function renderResearch(){
  el("researchCoin").textContent=coin;
  const r=model?.research?.[coin];const wrap=el("researchResult");
  if(!r){wrap.innerHTML='<div class="placeholder"><div class="placeholder-symbol">⌁</div><strong>Not researched yet</strong><p>Run a historical comparison across four timeframes and 12 strategy/direction/exit variants.</p></div>';return;}
  const suggestion=r.suggested;
  wrap.innerHTML=`<div class="result-top"><div><small>TRAIN-SELECTED CANDIDATE</small><strong>${suggestion?`${html(suggestion.timeframe)} · ${html(suggestion.strategy.replaceAll("_"," "))} · ${html(suggestion.exitMode??"fixed")}`:"No eligible model"}</strong><p>Last run: ${html(new Date(r.date).toLocaleString())} · ${r.validTimeframes}/4 timeframes available</p></div><span class="badge ${r.qualified?"green":"red"}">${r.qualified?"HISTORICAL PAPER CANDIDATE":"NOT FORWARD VERIFIED"}</span></div><h3 class="subheading">Timeframe comparison — held-out segment</h3><p class="small-note">All 12 variants per timeframe appear below. Strategy and timeframe choice are TRAIN-only; holdout is untouched for selection.</p><div id="timeframeTable"></div>
    <div class="research-actions">${suggestion?'<button id="applyCandidate" class="btn primary">Apply candidate to this coin (paper only) →</button>':''}<span class="small-note">Requires explicit confirmation. Other coins are unchanged.</span></div>
    <details class="details"><summary>View all 12 candidates and diagnostics per timeframe</summary><div id="allCandidates"></div></details>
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
function renderPaper(){
  el("paperCoin").textContent=coin;const p=model?.paper?.[coin],wrap=el("paperResult");
  if(!p){wrap.innerHTML='<div class="placeholder"><div class="placeholder-symbol">◎</div><strong>No simulated history for this coin</strong><p>Start a scan to watch closed bars from this point forward. Nothing is sent to an exchange.</p></div>';return;}
  wrap.innerHTML=`<div class="paper-stats"><div class="paper-stat"><small>Realized simulated equity</small><strong>${num(p.realizedEquity)} USDT</strong></div><div class="paper-stat"><small>Closed paper trades</small><strong>${p.tradeCount}</strong></div><div class="paper-stat"><small>Open simulated position</small><strong>${p.open?"1":"0"}</strong></div></div><p class="small-note">Last manual scan: ${html(p.lastScanAt)}</p><div id="paperDetail"></div>`;
  request(`/api/paper/${coin}`).then(d=>{if(coin===d.ledger?.coin&&el("paperDetail")){
    const b=d.ledger;
    const events=b.events.slice(-30).reverse().map(x=>`<tr><td>${html(x.time)}</td><td>${html(x.type)}</td><td>${html(x.side??"")}</td><td>${num(x.netPnl)}</td><td>${html(x.reason??x.note??"")}</td></tr>`).join("");
    el("paperDetail").innerHTML=`<h3 class="subheading">Recent simulation events</h3><div class="table-scroll"><table class="data-table"><thead><tr><th>Closed bar time UTC</th><th>Event</th><th>Side</th><th>Net P&L</th><th>Detail</th></tr></thead><tbody>${events||'<tr><td colspan="5">No entry signals yet. This is valid; do not force trades.</td></tr>'}</tbody></table></div><div class="caveats">${html(b.warnings.join(" · "))}</div>`;
  }}).catch(e=>notify(e.message,true));
}
function renderAllPaperOverview(){
  const books=model?.paper??{},list=COINS.filter(c=>books[c]);
  el("allPaperOverview").innerHTML=`<h3 class="subheading">Paper ledger overview: ${list.length}/28 supported assets started</h3><p class="small-note">Each ledger starts at 1,000 simulated USDT. Scans do not place exchange orders or fabricate historical trades.</p>`+
    (list.length?`<div class="table-scroll"><table class="data-table"><thead><tr><th>Coin</th><th>Closed trades</th><th>Equity</th><th>Open positions</th><th>Last scan</th></tr></thead><tbody>${list.map(c=>`<tr><td>${html(c)}</td><td>${books[c].tradeCount}</td><td>${num(books[c].realizedEquity)} USDT</td><td>${books[c].open?"1":"0"}</td><td>${html(books[c].lastScanAt??"—")}</td></tr>`).join("")}</tbody></table></div>`:"<p class='small-note'>Run an all-coin paper scan to create independent ledgers.</p>");
}
async function selectCoin(next){
  coin=next;model._fullResearch=null;
  for(const id of ["mainCoin","crumbCoin"])el(id).textContent=coin;
  renderCoins();renderProfile();renderResearch();renderPaper();
}
async function load(){
  try{model=await request("/api/status");el("serverState").textContent="CONNECTED";el("serverState").style.color="#59ddb5";
    el("scanSchedule").textContent=model.scheduler?.autoPaperScan?
      `Automatic paper scan every ${model.scheduler.intervalMinutes} minutes, plus manual scan when requested. No live orders.`:
      "Automatic scans are disabled; use manual closed-candle scans to advance paper trades.";
    renderCoins();renderProfile();renderResearch();renderPaper();renderAllCoinOverview();renderAllPaperOverview();el("connect").textContent="Connected";
  }catch(e){el("serverState").textContent="AUTH NEEDED";notify(e.message,true);}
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

document.addEventListener("DOMContentLoaded",()=>{
  el("token").value=sessionStorage.getItem("basitAdminToken")??"";
  el("connect").addEventListener("click",()=>{sessionStorage.setItem("basitAdminToken",el("token").value.trim());el("token").value="";load();});
  el("coinSearch").addEventListener("input",renderCoins);
  document.querySelectorAll(".tab").forEach(x=>x.addEventListener("click",()=>setTab(x.dataset.tab)));
  el("runCompare").addEventListener("click",async()=>{
    el("runCompare").disabled=true;
    try{const response=await request("/api/research/compare","POST",{coin,days:Number(el("days").value)});await watchJob(response.jobId);}
    catch(e){notify(e.message,true);}finally{el("runCompare").disabled=false;}
  });
  el("runAllResearch").addEventListener("click",async()=>{
    if(!confirm("Run a real-data, 60-day 48-candidate audit for all 28 supported coins? This is paper research only and may take several minutes."))return;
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
});
