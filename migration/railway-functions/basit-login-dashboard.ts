(function portal(){
const enc=new TextEncoder(),dec=new TextDecoder();
const apiOrigin=Bun.env.OLD_BOT_URL||"https://paper-dashboard-production-9fa7ccda.up.railway.app";
const backendToken=Bun.env.BACKEND_TOKEN||"";
const user=Bun.env.PORTAL_USER||"ADMIN";
const pHash=(Bun.env.PORTAL_HASH||"").toLowerCase();
const pSalt=Bun.env.PORTAL_SALT||"";
const secret=Bun.env.PORTAL_SESSION_SECRET||"";
const ready=backendToken.length>=32&&pHash.length===64&&pSalt.length>=15&&secret.length>=32;
const fail=new Map();
function b64(bytes){return btoa(String.fromCharCode(...bytes)).replaceAll("+","-").replaceAll("/","_").replaceAll("=","");}
function un64(value){let v=value.replaceAll("-","+").replaceAll("_","/");v+="=".repeat((4-v.length%4)%4);return Uint8Array.from(atob(v),c=>c.charCodeAt(0));}
function hex(bytes){return [...bytes].map(c=>c.toString(16).padStart(2,"0")).join("");}
const signingKey=ready?crypto.subtle.importKey("raw",enc.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign","verify"]):null;
async function verifyPassword(p){
if(!ready||typeof p!=="string"||p.length>128)return false;
const key=await crypto.subtle.importKey("raw",enc.encode(p),"PBKDF2",false,["deriveBits"]);
const bits=await crypto.subtle.deriveBits({name:"PBKDF2",salt:un64(pSalt),iterations:200000,hash:"SHA-256"},key,256);
const result=hex(new Uint8Array(bits));
let mismatch=0;for(let i=0;i<64;i++)mismatch|=result.charCodeAt(i)^pHash.charCodeAt(i);
return mismatch===0;
}
async function newCookie(){
const payload=String(Date.now()+8*3600000)+"."+crypto.randomUUID();
const key=await signingKey;
const sig=new Uint8Array(await crypto.subtle.sign("HMAC",key,enc.encode(payload)));
return b64(enc.encode(payload))+"."+b64(sig);
}
async function isSigned(req){
if(!ready)return false;
const match=/(?:^|;\s*)basit_session=([^;]+)/.exec(req.headers.get("cookie")||"");
if(!match)return false;
const split=match[1].split(".");if(split.length!==2||split[0].length>180||split[1].length>100)return false;
try{
const payload=dec.decode(un64(split[0])),expires=Number(payload.split(".")[0]);
if(!Number.isSafeInteger(expires)||expires<Date.now()||expires>Date.now()+8*3600000)return false;
return await crypto.subtle.verify("HMAC",await signingKey,un64(split[1]),enc.encode(payload));
}catch{return false;}
}
function reply(data,code=200,extra={}){
return new Response(JSON.stringify(data),{status:code,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff",...extra}});
}
function text(body,type="text/html; charset=utf-8",code=200){
return new Response(body,{status:code,headers:{"Content-Type":type,"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","X-Frame-Options":"DENY","Content-Security-Policy":"default-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'"}});
}
const html=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Basit Trading OS · Live Paper Desk</title><link rel="stylesheet" href="/style.css"><script defer src="/app.js"></script></head><body>
<div id="loginLayer" class="login-layer"><form id="loginForm" class="login-box"><div class="logo large">B<span>◌</span></div><p class="overline">BASIT TRADING OS</p><h1>Welcome back</h1><p>Sign in to see your actual Railway paper trades and setups. No admin token required.</p><label for="username">Username</label><input id="username" autocomplete="username" value="ADMIN" required><label for="password">Password</label><input id="password" type="password" autocomplete="current-password" required><p id="loginError" class="error"></p><button class="primary full" type="submit">Sign in to dashboard</button><small>Research and simulated trading only · Real exchange orders disabled</small></form></div>
<div id="appLayer" class="app hidden"><aside class="sidebar"><div class="brand"><span class="logo">B<span>◌</span></span><div><strong>BASIT / OS</strong><small>PAPER TRADING · RESEARCH MODE</small></div></div><p class="overline">ALL MARKET PROFILES</p><input id="coinSearch" placeholder="Search coin..."><div id="coinList" class="coinlist"></div><div class="sidebottom"><span class="dot"></span> SIMULATION ONLY</div></aside>
<main><header class="topbar"><div><small class="overline">PAPER TRADING / REAL RECORDED DATA</small><h2>Trading Command Center</h2><span class="ksa-tag">ALL TIMES: SAUDI ARABIA (UTC+3)</span></div><div class="topright"><span id="sync">Connecting</span><button id="refresh">↻ Refresh</button><a id="marketLabLink" href="https://basit-futures-research-lab-production.up.railway.app" target="_blank" rel="noopener noreferrer" class="labShortcut">Futures Market Lab</a><a href="https://basit-btc-futures-v3-canary-production.up.railway.app" target="_blank" rel="noopener noreferrer" class="labShortcut" title="Isolated live Futures V3 paper testing, no real orders">BTC V3 Paper Canary</a><button id="logout">Log out</button></div></header>
<div class="body">
<div class="notice"><span class="dot"></span><strong> PAPER ONLY · ENGINE TIMING FIX PENDING</strong> · The original scanner checks every <strong>15 minutes</strong>; entries and TP/SL exits may be delayed or missed. The intrabar panel is an audit, not an automatic repair. No real orders. Saudi time (UTC+3).</div><section class="panel all exitWatch"><div class="panelhead"><div><small class="overline">MISSED TP / SL MONITOR · READ ONLY</small><h3>Intrabar exit safety check</h3><p>Checks saved open trades against 5-minute Binance Spot highs/lows between scanner runs.</p></div><div class="controls"><select id="exitFilter"><option value="warning">Issues only</option><option value="all">All open positions</option></select><button id="exitCheck">Check exits now</button></div></div><p id="exitSummary" class="smallhint">Loading current risk levels...</p><p id="entrySummary" class="smallhint">Checking missed entry windows...</p><div class="tablewrap"><table><thead><tr><th>Coin</th><th>Side</th><th>Stop</th><th>Target</th><th>First touch (Saudi)</th><th>Status</th></tr></thead><tbody id="exitRows"><tr><td colspan="6">Checking...</td></tr></tbody></table></div><p class="smallhint">Potential touch ≠ confirmed fill. Both levels in one candle are ambiguous. No saved trades are changed.</p></section><section class="plain-summary"><div><small>HOW THE SYSTEM TRADES</small><strong>1. Scan market → 2. Wait for signal → 3. Open paper trade → 4. Manage stop / target → 5. Record result</strong><span>Many signals correctly result in no trade. Never force entries just to increase trade count.</span></div><div><small>WHAT YOU NEED TO DO</small><strong>Open a coin to see what it is doing and why.</strong><span>You do not need to press Scan for automatic checks. Manual Scan starts an extra scan.</span></div></section>
<section class="metrics"><article><small>Starting paper capital</small><strong id="initial">—</strong><label>USDT · simulated allocation</label></article><article><small>Current marked capital</small><strong id="current">—</strong><label>Realized + unrealized</label></article><article><small>Net paper P&L</small><strong id="net">—</strong><label>After modeled costs</label></article><article><small>Open / closed trades</small><strong id="trades">—</strong><label id="scanNote">Scanner checking</label></article></section>
<section class="health-grid"><article class="health-card"><small>Gross paper exposure</small><strong id="riskExposure">—</strong><span>Saved open positions</span></article><article class="health-card"><small>Risk to saved stops</small><strong id="riskStop">—</strong><span>Indicative · excludes spread, gaps and fees</span></article><article class="health-card"><small>Current price marks</small><strong id="riskMarks">—</strong><span id="riskMarksNote">Checking pricing feed</span></article><article class="health-card"><small>Strategy evidence</small><strong id="riskEvidence">—</strong><span id="riskEvidenceNote">Historical sample only</span></article></section><div class="workspace"><section class="panel all"><div class="panelhead"><div><small class="overline">01 / TRADE MONITOR</small><h3>Open trades & pending setups</h3><p>Green = recorded paper position; amber = possible setup; red = feed/scan issue. Setups are not fills.</p></div><div class="controls"><button class="primary" id="scanAll">Scan all paper coins</button><select id="tradeFilter"><option value="open">Open positions</option><option value="setups">Setups & signals</option><option value="issues">Feed errors</option><option value="all">All coins</option></select></div></div><div id="scanMessage" class="smallhint"></div><div id="scanTimeKSA" class="smallhint"></div><div class="tablewrap"><table><thead><tr><th>Market</th><th>Status</th><th>Strategy / TF</th><th>Direction</th><th>Entry</th><th>Stop / trail</th><th>TP</th><th>Paper P&L</th><th>Scan</th></tr></thead><tbody id="coinRows"><tr><td colspan="9">Loading saved paper records...</td></tr></tbody></table></div></section>
<section class="panel all equity-panel"><div class="panelhead"><div><small class="overline">TRADE RESULTS / REAL RECORDS</small><h3>Recent realized paper P&amp;L path</h3><p>Cumulative net returns of the most recent saved closed trades. Not the complete equity curve and not proof of future profits.</p></div><div class="controls"><button id="exportQuality" type="button">Export coin review CSV</button></div></div><div id="equityLabel" class="smallhint">Loading recorded exits...</div><canvas id="equityCanvas" aria-label="Cumulative recent paper exit results"></canvas></section><section class="panel chartpanel"><div class="panelhead"><div><small class="overline">02 / TRADE VISUALIZATION</small><h3><span id="chartCoin">BTC</span> / Candles & trade levels</h3><p>Recorded entry/exit markers and stop/target overlays. No invented fills.</p></div><div class="controls"><button id="chartZoomIn">+ Zoom</button><button id="chartZoomOut">− Zoom</button><button id="chartOlder">← Older</button><button id="chartLatest">Latest</button><button id="reloadChart">↻ Update chart</button></div></div><div class="chartmeta" id="chartMeta">Select a market</div><div id="chartWrap" class="chartwrap"><canvas id="chartCanvas"></canvas><div id="chartHover" class="chart-hover hidden" role="status"></div></div><div class="legend"><span>■ Up candle</span><span>■ Down candle</span><span>▲ Entry</span><span>▼ Exit</span><span>— Stop</span><span>— Target</span></div><div class="tradelevels" id="levels"></div></section>
<section class="panel details"><div class="panelhead"><div><small class="overline">03 / SELECTED MARKET</small><h3><span id="focusCoin">BTC</span> / Trade & setup detail</h3></div><div class="controls"><button id="scanOne">Scan selected coin</button><button id="research">Test strategies</button></div></div><div class="detailsgrid"><div><h4>Current simulated trade (no real money)</h4><div id="positionDetail" class="infoblock">Select a coin</div><h4>What is happening now?</h4><div id="plainSignal" class="infoblock">Checking saved scan</div><h4>Latest signal & reasons</h4><div id="signalDetail" class="infoblock">Waiting for scan</div><h4>Recorded paper performance</h4><div id="paperPerformance" class="infoblock">Loading trade statistics</div><h4>Historical strategy check · 11 November 2026</h4><div id="historicalDetail" class="infoblock">Checking older test results</div><h4>Coin-specific strategy research</h4><div id="researchDetail" class="infoblock">Waiting for research results</div><button id="applyResearch" type="button">Apply candidate to paper test</button></div><div><h4>Independent coin settings</h4><form id="settings" class="settings"><label>Timeframe<select id="tf"><option>15m</option><option>30m</option><option>1h</option><option>4h</option></select></label><label>Strategy<select id="strategy"><option value="trend_pullback">Trend after pullback</option><option value="channel_breakout">Price breakout</option><option value="rsi_reversion">Price reversal</option></select></label><label>Direction<select id="direction"><option value="normal">Normal</option><option value="reverse">Reverse (research)</option></select></label><label>Exit plan<select id="exit"><option value="atr_trail">ATR trailing</option><option value="fixed">Fixed stop / TP</option></select></label><label>Risk per paper trade %<input id="risk" type="number" min="0.1" max="2" step="0.05"></label><button class="primary" type="submit">Save this coin only</button></form><p class="smallhint">Changing trading logic may be blocked during an open simulated position. Historical profits are not guaranteed.</p></div></div></section>
<section class="panel all"><div class="panelhead"><div><small class="overline">04 / ALL COINS · SAVED TRADE HISTORY</small><h3>Recent closed paper trades</h3><p>Real recorded exits across all supported coins. Click View on chart to see the original entry and exit.</p></div></div><div class="tablewrap"><table><thead><tr><th>Chart</th><th>Coin</th><th>Entry (Saudi)</th><th>Exit (Saudi)</th><th>Side</th><th>Entry</th><th>Exit</th><th>Net P&L (USDT)</th><th>Exit reason</th></tr></thead><tbody id="globalRows"><tr><td colspan="9">Loading saved trades...</td></tr></tbody></table></div></section><section class="panel all"><div class="panelhead"><div><small class="overline">COIN-BY-COIN VALIDATION</small><h3>Strategy results &amp; feed quality</h3><p>Recorded paper results compared with the separate Nov 11 historical holdout. None of those historical strategies qualified.</p></div><div class="controls"><select id="qualityFilter" aria-label="Filter coin review"><option value="all">All markets</option><option value="open">Open paper trades</option><option value="history">With recorded exits</option><option value="issues">Needs attention</option></select><button id="researchAll" type="button">Research all enabled coins</button></div></div><div id="qualityCaption" class="smallhint"></div><div class="tablewrap"><table><thead><tr><th>Market</th><th>Status</th><th>Strategy / timeframe</th><th>Closed</th><th>Win rate</th><th>Profit factor</th><th>Net paper</th><th>Older holdout net*</th><th>Holdout exits*</th><th>Test conclusion</th><th>Action</th></tr></thead><tbody id="strategyRows"><tr><td colspan="9">Loading...</td></tr></tbody></table></div></section><section class="panel all alerts-panel"><div class="panelhead"><div><small class="overline">AUTOMATIC PAPER TRADE EVENTS</small><h3>Entry / TP / stop / exit notifications</h3><p>Built from the saved paper ledger, not invented signals. Browser alerts work while this desk remains open; closed-browser delivery needs a separate push/Telegram channel.</p></div><div class="controls"><button id="enableAlerts" type="button">Enable browser alerts</button><button id="alertTest" type="button">Test alert</button></div></div><div id="notifyStatus" class="smallhint">Checking permission and recorded event history...</div><div id="alertFeed" class="alert-feed">Loading saved trade events...</div></section><section class="panel journal"><div class="panelhead"><div><small class="overline">04 / TRADE RECORD</small><h3>Closed trades & trailing history</h3><p>All rows are actual records in the selected paper ledger.</p></div><div class="controls"><button id="export">Export trade CSV</button></div></div><div class="tablewrap"><table><thead><tr><th>Chart</th><th>Entry (Saudi)</th><th>Exit (Saudi)</th><th>Side</th><th>Entry price</th><th>Exit price</th><th>Net P&L</th><th>Reason</th></tr></thead><tbody id="journalRows"><tr><td colspan="8">Select a coin</td></tr></tbody></table></div><div id="events" class="events"></div></section></div></div></main></div><div id="toast" class="toast hidden"></div></body></html>`;
const css=`:root{color-scheme:dark;--bg:#091522;--surface:#132536;--line:#2c4b5c;--ink:#e7f5ff;--muted:#92b2c6;--mint:#59e2b9;--red:#f6939a;--amber:#efc482;font:14px Inter,system-ui,-apple-system,Segoe UI,Arial,sans-serif}*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink)}h1,h2,h3,h4,p{margin:0}p{color:var(--muted);line-height:1.55}button,input,select{font:inherit}input,select{min-width:0;width:100%;padding:11px;border:1px solid #3c6074;border-radius:9px;background:#0b1e2d;color:#eefaff}button{border:1px solid #447184;background:#183449;color:#e9faff;border-radius:9px;padding:10px 14px;cursor:pointer;font-weight:700}button:hover{border-color:var(--mint)}button:disabled{opacity:.5;cursor:not-allowed}.primary{background:linear-gradient(115deg,#087b6d,#248bb8)!important;color:white!important;border:0!important}.full{width:100%}.hidden{display:none!important}.login-layer{min-height:100vh;display:grid;place-items:center;padding:22px;background:radial-gradient(ellipse at 40% 4%,#205353 0,transparent 55%),#081420}.login-box{width:min(100%,435px);border:1px solid #356476;border-radius:22px;padding:40px 35px;background:linear-gradient(145deg,#183341,#0e202f);box-shadow:0 30px 75px #0008;display:flex;flex-direction:column;gap:14px}.login-box h1{font-size:32px;letter-spacing:-1px}.login-box p{font-size:13px;margin-bottom:10px}.login-box label{font-size:12px;font-weight:700;color:#afcede}.login-box input{height:47px}.login-box button{margin-top:9px;height:48px}.login-box small{color:#7fa7ba;text-align:center;font-size:11px}.logo{display:inline-grid;place-items:center;border-radius:13px;background:#1f655d;color:white;font-size:21px;font-weight:900;width:43px;height:43px}.logo.large{width:62px;height:62px;font-size:32px}.logo span{color:#63ecc9}.overline{color:#66dbbd;font-size:10px;letter-spacing:1.5px;font-weight:800}.error,.alert,.issue{color:var(--red)}.app{display:flex;min-height:100vh}.sidebar{width:230px;min-width:230px;position:sticky;top:0;height:100vh;background:#102434;border-right:1px solid var(--line);padding:20px 12px;overflow:auto}.brand{display:flex;gap:12px;align-items:center;margin-bottom:25px}.brand strong,.brand small{display:block}.brand small{font-size:10px;color:var(--muted)}.coinlist{display:flex;flex-direction:column;gap:4px;margin-top:10px}.coin-item{text-align:left;width:100%;border:0;background:transparent}.coin-item.active{background:#235749;color:#a2ffe0}.coin-item small{display:block;font-size:10px;color:#88abba}.sidebottom{color:var(--mint);font-size:11px;margin-top:24px}main{width:calc(100% - 230px);min-width:0}.topbar{display:flex;justify-content:space-between;align-items:center;gap:15px;padding:22px 25px;border-bottom:1px solid var(--line);flex-wrap:wrap}.topright{display:flex;gap:9px;align-items:center;flex-wrap:wrap}.body{padding:20px;display:flex;flex-direction:column;gap:16px}.notice,.plain-summary,.panel,.metrics article{border:1px solid var(--line);border-radius:14px;padding:17px;background:var(--surface)}.notice{background:#243328;font-size:12px;line-height:1.5}.metrics{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:11px}.metrics article small,.metrics article strong,.metrics article span{display:block}.metrics article strong{font-size:21px;margin:8px 0}.panelhead{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin-bottom:15px}.panelhead p{font-size:12px}.controls{display:flex;gap:7px;align-items:center;flex-wrap:wrap}.controls select{width:auto}.tablewrap{width:100%;overflow:auto}table{width:100%;border-collapse:collapse;font-size:12px}th,td{padding:10px 9px;text-align:left;border-bottom:1px solid #284153;white-space:nowrap}th{color:#91c6d4;background:#19364a}tr:hover td{background:#1a3648}.chartpanel canvas{max-width:100%;touch-action:pan-y}.chart-hover{position:absolute;z-index:3;background:#163245;padding:10px;border:1px solid #548293;border-radius:9px}.events{max-height:220px;overflow:auto}.smallhint{font-size:11px;line-height:1.6}.labShortcut{color:#80e5cf;text-decoration:none;border:1px solid #367668;border-radius:8px;padding:10px;font-size:11px}.ksa-tag{font-size:10px;color:#9acac4}.plain-summary{display:grid;grid-template-columns:1fr 1fr;gap:15px}.plain-summary strong,.plain-summary small,.plain-summary span{display:block;margin-top:5px}.plain-summary strong{font-size:12px}.toast{position:fixed;right:20px;bottom:20px;z-index:100;background:#183e46;border:1px solid #65af9f;padding:17px;border-radius:12px}.dot{display:inline-block;width:8px;height:8px;background:#5adbb8;border-radius:50%;margin-right:6px}@media(max-width:950px){.sidebar{width:165px;min-width:165px}main{width:calc(100% - 165px)}.metrics{grid-template-columns:repeat(2,minmax(0,1fr))}.topbar{padding:15px}.body{padding:14px}}@media(max-width:700px){.login-box{padding:30px 21px}.app{display:block}.sidebar{width:100%;height:auto;position:relative;border:0;padding:12px}.coinlist{display:flex;flex-direction:row;overflow:auto;gap:4px}.coin-item{min-width:75px}.brand,.sidebottom{display:none}main{width:100%}.metrics{grid-template-columns:repeat(2,minmax(0,1fr))}.panelhead{flex-direction:column}.plain-summary{grid-template-columns:1fr}.body{padding:10px}.topright{width:100%}}`;
function frontend(){
"use strict";
const asMillis=t=>{
 if(typeof t==="number")return Number.isFinite(t)?(t>=1000000000&&t<100000000000?t*1000:t):NaN;
 if(typeof t==="string"&&/^\d{10,13}$/.test(t)){const v=Number(t);return t.length===10?v*1000:v;}
 return Date.parse(t||"");
};

const el=id=>document.getElementById(id),fmt=(n,d=2)=>(n===null||n===undefined||n==="")?"—":Number.isFinite(+n)?Number(n).toLocaleString("en-US",{minimumFractionDigits:d,maximumFractionDigits:d}):"—";
const safe=t=>String(t??"—").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const when=t=>{let x=t?new Date(t):null;return x&&Number.isFinite(x.getTime())?x.toLocaleString("en-GB",{year:"numeric",day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit",hour12:true,timeZone:"Asia/Riyadh"})+" KSA":"—";};
const clockKSA=()=>new Date().toLocaleTimeString("en-GB",{hour:"2-digit",minute:"2-digit",hour12:true,timeZone:"Asia/Riyadh"})+" KSA";
const strategyName=s=>({trend_pullback:"Trend after pullback",channel_breakout:"Price breakout",rsi_reversion:"Price reversal"}[s]||s||"Not selected");
const historic=Object.fromEntries([["BTC",[0,0,0,0,27,3.34,19,17.1,17,-108.06,0.46,0]],["ETH",[0,1,0,1,10,98.83,7,-26.91,6,-11.76,0.87,0]],["SOL",[0,1,1,0,17,67.78,10,-70.84,12,-106.95,0.49,0]],["BNB",[0,1,0,1,10,-0.64,9,-80.94,8,-108.54,0.12,0]],["XRP",[0,2,0,0,24,89.48,11,-150.26,11,-175.77,0.13,0]],["DOGE",[0,2,0,0,31,227.48,10,-130.75,15,-145.47,0.45,0]],["ADA",[1,1,0,0,32,280.15,14,28.26,12,-161.33,0.34,0]],["LINK",[1,1,0,1,22,197.85,13,-71.01,15,-293.35,0.2,0]],["AVAX",[0,0,1,1,21,386.04,9,-13.13,12,-89.76,0.63,0]],["SUI",[0,1,0,1,13,257.82,9,137.37,6,-227.51,0,0]],["NEAR",[0,1,0,1,10,422.27,5,-205.84,7,-202.21,0.32,0]],["UNI",[0,2,0,1,22,471.73,18,-195.68,17,111.2,1.32,0]],["AAVE",[0,0,1,1,22,270.84,9,72.99,13,-71.77,0.73,0]],["PEPE",[0,0,1,1,18,314.48,12,22.85,13,-647.97,0,0]],["TRX",[0,1,1,0,14,-2.68,10,-14.32,11,22.87,1.23,0]],["LTC",[0,1,0,1,11,157.76,6,77.64,8,-134.59,0.11,0]],["BCH",[0,1,0,1,11,460.19,6,-107.54,6,-61.96,0.56,0]],["XLM",[1,2,0,1,47,165.06,27,-116.47,30,32.65,1.1,0]],["HBAR",[0,2,1,1,21,206.24,7,-4.12,12,130.24,2.13,0]],["ETC",[0,0,0,0,29,160.28,18,-192.33,14,51.48,1.3,0]],["DOT",[0,1,1,0,15,152.2,8,62.47,4,63.77,1.82,0]],["ATOM",[2,0,0,0,8,466.83,3,122.09,5,96.84,1.7,0]],["FIL",[0,1,1,0,18,281.47,11,-171.83,9,-4.86,0.97,0]],["ICP",[0,1,1,1,18,259.94,8,-118.12,6,-2.18,0.98,0]],["SHIB",[0,1,0,0,14,108.52,10,-30.75,7,-157.19,0.13,0]],["OP",[0,1,0,1,9,382.81,9,55.92,5,-285.77,0,0]],["ARB",[0,1,0,0,11,360.29,9,16.07,10,-228.27,0.4,0]]].map(([c,v])=>[c,Object.fromEntries(["tf","strategy","direction","exit","trainTrades","trainNet","reviewTrades","reviewNet","holdoutTrades","holdoutNet","holdoutPF","status"].map((k,i)=>[k,([["1h","30m","4h"],["channel_breakout","rsi_reversion","trend_pullback"],["reverse","normal"],["fixed","atr_trail"],null,null,null,null,null,null,null,["RESEARCH_ONLY"]][i]||[])[v[i]]??v[i]]))]));
const guide=r=>{if(!r)return["No saved data","Reload to check recorded paper trades."];
if(r.stage==="OPEN")return["Paper trade is running","A simulated position is open. Entry, stop, profit target and recorded updates appear below."];
if(r.stage==="PENDING")return["Signal waiting for entry","A confirmed signal is saved; the next eligible candle has not arrived yet."];
if(r.stage==="ENTRY WINDOW")return["New candle entry window","The next candle has started. The backend must validate the price and risk before creating a simulated trade."];
if(r.stage==="MISSED SIGNAL")return["A past entry was missed","The bot will wait for a new signal instead of inventing a past fill."];
if(r.stage==="DISABLED"||!r.enabled)return["Market is disabled","This coin is not automatically traded until its validated feed and profile are enabled."];
if(["FEED ERROR","SCAN STALE","NOT SCANNED","NO LEDGER"].includes(r.stage))return["Scan or market data issue","No fresh, verified decision is available. Review the feed before assuming an entry."];
return["Waiting for a valid setup","The latest confirmed candle did not meet the coin strategy. No automatic trade should be forced."];};

let S=null,D=null,selected="BTC",ledger=null,chart=null,filter="all",jobTimer=null,autoPicked=false,chartEnd=null,chartBarsShown=110,alertIds=new Set(),alertBaseline=false,alertFeed=[];
function message(m,err=false){el("toast").textContent=m;el("toast").style.borderColor=err?"#e67a80":"#63cfbf";el("toast").classList.remove("hidden");setTimeout(()=>el("toast").classList.add("hidden"),5500);}
async function api(path,method="GET",body){
const r=await fetch(path,{method,credentials:"same-origin",headers:{"Accept":"application/json","X-Basit-UI":"1",...(body?{"Content-Type":"application/json"}:{})},body:body?JSON.stringify(body):undefined,cache:"no-store"});
if(r.status===401){el("loginLayer").classList.remove("hidden");el("appLayer").classList.add("hidden");throw Error("Please sign in again");}
const ct=r.headers.get("content-type")||"";let d=ct.includes("json")?await r.json():{error:"Unexpected server response"};
if(!r.ok)throw Error(d.error||`HTTP ${r.status}`);return d;
}
async function start(){
const r=await fetch("/auth/session",{cache:"no-store"}),d=await r.json();
if(d.signedIn){if(location.pathname!=="/legacy"){location.replace("/desk/");return;}el("loginLayer").classList.add("hidden");el("appLayer").classList.remove("hidden");await refresh();}
else{el("loginLayer").classList.remove("hidden");el("appLayer").classList.add("hidden");}
}
async function refresh(){
try{
el("sync").textContent="Reading paper ledgers...";
const [status,desk]=await Promise.all([api("/api/status"),api("/api/desk")]);
if(status.mode!=="PAPER_ONLY"||status.liveOrderIntegration!==false||desk.mode!=="PAPER_ONLY")
throw Error("Paper-only backend not verified");
D=desk;S=status;
handleAlerts(desk.alerts||[]);
S.paper=Object.fromEntries(desk.rows.map(row=>[row.coin,row]));
S.portfolio={virtualIsolatedCapital:desk.portfolio.initialCapital,markedEquity:desk.portfolio.markedEquity,
openPositions:desk.portfolio.openPositions,closedTrades:desk.portfolio.closedTrades};
S.feedStatus=Object.fromEntries(desk.rows.map(row=>[row.coin,{
status:row.stage==="FEED ERROR"?"ERROR":row.stage,
reason:row.reason
}]));
if(!autoPicked){
const open=desk.rows.find(row=>row.stage==="OPEN");
const trades=desk.recentTrades?.[0];
if(open)selected=open.coin;else if(trades)selected=trades.coin;
autoPicked=true;el("tradeFilter").value=filter;
}
el("sync").textContent="Updated "+clockKSA();
el("scanTimeKSA").textContent="Latest completed scan (Saudi): "+when(desk.rows.map(r=>r.lastScanAt).filter(Boolean).sort().at(-1));
renderSummary();renderRisk();renderCoins();renderAllTrades();renderQuality();renderEquity();renderAlerts();refreshExitAudit();
await focus(selected,false);
}catch(e){el("sync").textContent="Connection issue";message(e.message,true);}
}
function ledgerStats(b){return b??null;}
function renderSummary(){
if(!S||!D)return;
const p=D.portfolio;
el("initial").textContent=fmt(p.initialCapital)+" USDT";
el("current").textContent=fmt(p.markedEquity)+" USDT";
const pnl=p.netPnl;
el("net").textContent=(pnl>=0?"+":"")+fmt(pnl)+" USDT";
el("net").className=pnl>=0?"pos":"neg";
el("trades").textContent=p.openPositions+" / "+p.closedTrades;
el("scanNote").textContent=p.activeLedgers+" saved coin ledgers · "+(p.errors?"Errors: "+p.errors:"No read errors");
el("scanMessage").textContent=p.openPositions===0?
"No open trades right now. "+p.closedTrades+" historical closed paper trades are in the table below. Valid entry signals are not fabricated.":
p.openPositions+" actual saved open paper position(s). Click the market to see its entry and risk levels.";
if(p.openPositions>0)el("scanMessage").textContent+=" · Open exposure "+fmt(p.grossNotional)+" USDT; estimated distance to stops "+fmt(p.estimatedStopRisk)+" USDT (excludes gap/slippage).";
if(D.priceSource!=="CURRENT_SPOT_TICKER")
el("scanMessage").textContent+=" Live spot marking unavailable; any open P&L may be unpriced.";
}



function alarmAudit(a){
const warnings=[
...(a.results||[]).filter(x=>["POSSIBLE_MISSED_EXIT_BEFORE_SCAN","AMBIGUOUS_BOTH_TOUCHED","TOUCHED_AFTER_LAST_SCAN_OR_UNKNOWN","TRAIL_STOP_TIMELINE_UNVERIFIED","UNCONFIRMED_PRICE_TOUCH"].includes(x.status)).map(x=>({key:"X|"+x.coin+"|"+x.status+"|"+x.touchAt,what:x.coin+" "+x.kind+" "+x.status,at:x.touchAt})),
...(a.entryWindows||[]).filter(x=>x.status==="MISSED_ENTRY_WINDOW").map(x=>({key:"E|"+x.coin+"|"+x.eligibleAt,what:x.coin+" MISSED ENTRY "+x.side,at:x.eligibleAt}))];
let previous=[];try{previous=JSON.parse(localStorage.getItem("basit_timing_alarm_ids")||"[]");if(!Array.isArray(previous))previous=[];}catch{}
const seen=new Set(previous),fresh=warnings.filter(x=>!seen.has(x.key));
for(const x of warnings)seen.add(x.key);
try{localStorage.setItem("basit_timing_alarm_ids",JSON.stringify([...seen].slice(-350)));}catch{}
const critical=(a.totals?.potentiallyMissed||0)+(a.totals?.ambiguous||0)+(a.totals?.missedEntryWindows||0);
document.title=critical?"⚠ "+critical+" paper timing warning(s) · Basit Paper Trading":"Basit Paper Trading";
if(fresh.length){
message("PAPER TIMING: "+fresh.length+" warning(s), "+fresh.slice(0,2).map(x=>x.what).join(" / "),true);
if(window.Notification?.permission==="granted")for(const w of fresh.slice(0,4))
try{new Notification("PAPER TIMING · "+w.what,{body:when(w.at)+" KSA · price proxy, no confirmed fill",tag:w.key});}catch{}
}
}
let exitData=null,exitLoading=false;
function showExitAudit(a){
 exitData=a;alarmAudit(a);const t=a.totals||{},rs=a.results||[],warn=rs.filter(x=>x.status!=="NO_TOUCH_OBSERVED");
 el("exitSummary").textContent=(t.checked??0)+" open checked · "+(t.potentiallyMissed??0)+" possible missed before scan · "+(t.touchedAfterScan??0)+" after scan · "+(t.ambiguous??0)+" ambiguous · "+when(a.checkedAt);
 const selected=el("exitFilter").value==="all"?rs:warn;
 const missed=(a.entryWindows||[]).filter(x=>x.status==="MISSED_ENTRY_WINDOW");
 el("entrySummary").textContent=missed.length?
   "MISSED ENTRY WINDOW: "+missed.map(x=>x.coin+" "+x.side+" eligible "+when(x.eligibleAt)+" · "+x.lagMinutes+" minutes late").join(" | ")+
   ". Do not backfill missed entries.":
   "No currently recorded pending signals outside their entry windows.";
 el("entrySummary").className=missed.length?"smallhint exitIssue":"smallhint";
 el("exitRows").innerHTML=selected.map(x=>'<tr data-exit="'+safe(x.coin)+'"><td><b>'+safe(x.coin)+'</b></td><td>'+safe(x.side)+'</td><td>'+fmt(x.stop,5)+'</td><td>'+fmt(x.target,5)+'</td><td>'+(x.touchAt?when(x.touchAt):"—")+'</td><td class="'+(x.status!=="NO_TOUCH_OBSERVED"?"exitIssue":"")+'">'+safe(x.kind||x.status)+'</td></tr>').join("")||'<tr><td colspan="6">No possible TP/SL misses observed in checked 5-minute Spot candles.</td></tr>';
 el("exitRows").querySelectorAll("[data-exit]").forEach(x=>x.onclick=()=>focus(x.dataset.exit,true));
}
async function refreshExitAudit(force=false){
 if(exitLoading)return;exitLoading=true;
 try{const d=await api("/api/exit-audit"+(force?"?refresh=1":""));
 if(d.mode!=="READ_ONLY_EXIT_TIMING_AUDIT")throw Error("Unverified audit response");
 showExitAudit(d);}catch(err){el("exitSummary").textContent="Audit unavailable: "+err.message+" (do not assume zero missed exits)";}
 finally{exitLoading=false;}
}
function renderRisk(){
if(!D)return;const p=D.portfolio,priced=p.openPositions-p.missingPriceMarks;
el("riskExposure").textContent=fmt(p.grossNotional)+" USDT";
el("riskStop").textContent=fmt(p.estimatedStopRisk)+" USDT";
el("riskMarks").textContent=priced+" / "+p.openPositions;
el("riskMarksNote").textContent=D.priceSource==="CURRENT_SPOT_TICKER"?"Binance spot mark feed":"Current spot feed unavailable";
el("riskEvidence").textContent=p.closedTrades+" exits";
el("riskEvidenceNote").textContent=p.closedTrades<30?"Insufficient complete-portfolio sample":"Check each coin and out-of-sample tests";
el("riskMarks").className=p.missingPriceMarks?"alert":"";
}
function renderQuality(){
if(!D||!S)return;
const v=el("qualityFilter").value,issues=new Set(["FEED ERROR","SCAN STALE","NOT SCANNED","MISSED SIGNAL","NO LEDGER"]);
const rows=D.rows.filter(r=>v==="all"||(v==="open"&&r.stage==="OPEN")||(v==="history"&&r.performance?.closedTrades>0)||(v==="issues"&&issues.has(r.stage)));
el("qualityCaption").textContent=rows.length+" of "+D.rows.length+" coins · *older holdout results as of Nov 11, not current paper results · 27 old tested configurations were not qualified";
el("strategyRows").innerHTML=rows.map(r=>{
const pf=r.performance||{},n=pf.closedTrades||0,h=historic[r.coin],bad=h&&(h.reviewNet<=0||h.holdoutNet<=0||h.reviewTrades<10||h.holdoutTrades<10||h.holdoutPF<1.2);
const verdict=!r.enabled?"DISABLED":!h?"NO OLDER TEST":bad?"NOT QUALIFIED":"NEEDS FORWARD TEST";
return '<tr><td><b>'+safe(r.coin)+'</b></td><td>'+safe(r.stage)+'</td><td>'+safe(strategyName(r.strategy))+' / '+safe(r.timeframe)+'</td><td>'+n+'</td><td>'+(n?fmt(pf.winRate,1)+'%':'—')+'</td><td>'+(n?fmt(pf.profitFactor,2):'—')+'</td><td class="'+(pf.netClosedPnl>=0?'pos':'neg')+'">'+(n?fmt(pf.netClosedPnl)+' USDT':'—')+'</td><td class="'+(h?.holdoutNet>=0?'pos':'neg')+'">'+(h?fmt(h.holdoutNet)+' USDT':'—')+'</td><td>'+(h?h.holdoutTrades:'—')+'</td><td>'+safe(verdict)+'</td><td><button class="view-quality" data-quality="'+safe(r.coin)+'">Details</button></td></tr>';
}).join("")||'<tr><td colspan="11">No matching markets.</td></tr>';
el("strategyRows").querySelectorAll("[data-quality]").forEach(b=>b.onclick=()=>{focus(b.dataset.quality,true);el("historicalDetail").scrollIntoView({behavior:"smooth",block:"center"});});
}
function renderEquity(){
if(!D)return;
const canvas=el("equityCanvas"),ctx=canvas.getContext("2d"),dpr=Math.min(2,devicePixelRatio||1);
const width=Math.max(350,canvas.getBoundingClientRect().width||820),height=innerWidth<650?180:210;
canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr);ctx.scale(dpr,dpr);
ctx.fillStyle="#0b1928";ctx.fillRect(0,0,width,height);
const recent=(D.recentTrades||[]).filter(t=>Number.isFinite(Number(t.netPnl))&&Number.isFinite(asMillis(t.exitTime||""))).sort((a,b)=>asMillis(a.exitTime)-asMillis(b.exitTime));
if(!recent.length){el("equityLabel").textContent="No recorded paper exits yet";return;}
const values=[0];for(const t of recent)values.push(values.at(-1)+Number(t.netPnl));
const min=Math.min(...values),max=Math.max(...values),padding=Math.max(0.2,(max-min)*.15),lo=min-padding,hi=max+padding;
const left=70,right=18,top=15,bottom=32;
const y=v=>top+(hi-v)/(hi-lo)*(height-top-bottom),x=i=>left+i*(width-left-right)/(values.length-1);
ctx.strokeStyle="#23475a";ctx.fillStyle="#97b9cb";ctx.font="11px system-ui";
for(let j=0;j<4;j++){const v=lo+(hi-lo)*j/3,py=y(v);ctx.beginPath();ctx.moveTo(left,py);ctx.lineTo(width-right,py);ctx.stroke();ctx.fillText(v.toFixed(2),8,py+4);}
ctx.beginPath();ctx.strokeStyle="#4cd2b5";ctx.lineWidth=2.5;values.forEach((v,i)=>{if(!i)ctx.moveTo(x(i),y(v));else ctx.lineTo(x(i),y(v));});ctx.stroke();
ctx.fillStyle="#edfaff";ctx.fillText("Oldest saved exit",left,height-9);ctx.fillText("Latest",width-55,height-9);
const latest=values.at(-1);
el("equityLabel").textContent=recent.length+" recent saved exits · cumulative realized net "+(latest>=0?"+":"")+fmt(latest)+" USDT · up to 100 recorded exits; excludes open P&L";
}
function handleAlerts(items){
const sorted=items.filter(x=>x&&x.id&&x.at&&Number.isFinite(asMillis(x.at))).slice().sort((a,b)=>asMillis(b.at)-asMillis(a.at));
alertFeed=sorted;
let old;try{old=JSON.parse(localStorage.getItem("basit_alert_seen_v2")||"null");}catch{old=null;}
if(!Array.isArray(old))old=[];
alertIds=new Set(old);
// Initial open never raises a backlog of notifications; new events after sign-in do.
if(!alertBaseline){
sorted.forEach(x=>alertIds.add(x.id));alertBaseline=true;
}else{
const recent=sorted.filter(x=>!alertIds.has(x.id)&&Date.now()-asMillis(x.at)<15*60*1000);
for(const x of recent){alertIds.add(x.id);message(x.coin+" "+x.kind+": "+(x.description||"Saved paper event"));if(window.Notification?.permission==="granted")try{new Notification("PAPER "+x.kind+" · "+x.coin,{body:x.description||"Saved paper trade event",tag:x.id,icon:"/favicon.ico"});}catch{}}
}
try{localStorage.setItem("basit_alert_seen_v2",JSON.stringify(Array.from(alertIds).slice(-350)));}catch{}
}
function renderAlerts(){
const permission=("Notification" in window)?Notification.permission:"unavailable";
el("notifyStatus").textContent="Browser permission: "+permission+" · In-app updates require dashboard open · Automatic strategy scanner runs on the Railway backend";
el("enableAlerts").textContent=permission==="granted"?"Browser alerts enabled":"Enable browser alerts";
const list=alertFeed.slice(0,35);
el("alertFeed").innerHTML=list.map(e=>'<div class="alert-event"><div><b>'+safe(e.coin)+" · "+safe(e.description||e.kind)+'</b><small>'+when(e.at)+' · '+safe(e.source||"PAPER LEDGER")+'</small></div><span class="alert-kind '+(e.kind==="TP"?"tp":e.kind==="CLOSE"?"close":"")+'">'+safe(e.kind)+'</span></div>').join("")||'<p>No recorded paper entry, exit, or TP events yet. Waiting for the scanner.</p>';
}
function getStage(c){
const raw=D?.rows?.find(x=>x.coin===c),name=raw?.stage||"UNKNOWN";
return {status:name,reason:raw?.reason||"",
cls:name==="OPEN"?"open":["PENDING","ENTRY WINDOW"].includes(name)?"watch":
["FEED ERROR","SCAN STALE","NOT SCANNED","MISSED SIGNAL","NO LEDGER"].includes(name)?"issue":"wait"};
}
function renderCoins(){
if(!S)return;
const coins=S.coins||Object.keys(S.profiles||{}),q=el("coinSearch").value.trim().toUpperCase();
el("coinList").innerHTML=coins.filter(c=>c.includes(q)).map(c=>
`<button class="coin-item ${selected===c?"active":""}" data-coin="${c}">${c}<small class="muted">${safe(S.profiles?.[c]?.timeframe||"—")}</small></button>`).join("");
el("coinList").querySelectorAll("[data-coin]").forEach(btn=>btn.onclick=()=>focus(btn.dataset.coin,true));
const matches=coins.filter(c=>{
const x=getStage(c).status;
return filter==="all"||filter==="open"&&x==="OPEN"||
filter==="setups"&&["PENDING","ENTRY WINDOW","MISSED SIGNAL"].includes(x)||
filter==="issues"&&["FEED ERROR","SCAN STALE","NOT SCANNED","NO LEDGER"].includes(x);
});
el("coinRows").innerHTML=matches.map(c=>{
const p=S.profiles?.[c]||{},b=S.paper?.[c]||{},pos=b.position||{},x=getStage(c);
const pnl=b.initialCapital!=null&&b.markedEquity!=null?b.markedEquity-b.initialCapital:null;
return `<tr class="row" data-coin="${c}" title="${safe(x.reason)}"><td><b>${c}</b></td>
<td><span class="status ${x.cls}">${safe(x.status)}</span></td>
<td>${safe(p.strategy||"—")} / ${safe(p.timeframe||"—")}</td>
<td>${safe(pos.side||b.pendingSignal||"—")}</td><td>${fmt(pos.entry,5)}</td>
<td>${fmt(pos.stop,5)}</td><td>${fmt(pos.target,5)}</td>
<td class="${pnl>=0?"pos":"neg"}">${pnl==null?"—":fmt(pnl)}</td><td>${when(b.lastScanAt)}</td></tr>`;
}).join("")||'<tr><td colspan="9">No matching markets. Switch to All coins or select an asset to see its saved history.</td></tr>';
el("coinRows").querySelectorAll("[data-coin]").forEach(row=>row.onclick=()=>focus(row.dataset.coin,true));
}
function renderAllTrades(){
if(!D)return;
const rows=D.recentTrades||[];
el("globalRows").innerHTML=rows.slice(0,50).map((t,i)=>`<tr>
<td><button class="view-global" data-i="${i}">View on chart</button></td>
<td><b>${safe(t.coin)}</b></td><td>${when(t.entryTime)}</td><td>${when(t.exitTime)}</td>
<td>${safe(t.side)}</td><td>${fmt(t.entryPrice,6)}</td><td>${fmt(t.exitPrice,6)}</td>
<td class="${t.netPnl>=0?"pos":"neg"}">${fmt(t.netPnl)}</td><td>${safe(t.reason)}</td>
</tr>`).join("")||'<tr><td colspan="9">No recorded paper exits yet; no synthetic history has been added.</td></tr>';
el("globalRows").querySelectorAll(".view-global").forEach(button=>button.onclick=()=>{
const t=rows[Number(button.dataset.i)],tf=S.profiles?.[t.coin]?.timeframe||"30m";
const ms={"15m":900000,"30m":1800000,"1h":3600000,"4h":14400000}[tf]||1800000;
selected=t.coin;chartEnd=Math.min(Date.now()-1000,asMillis(t.entryTime)+70*ms);
focus(t.coin,false).then(()=>el("chartWrap").scrollIntoView({behavior:"smooth",block:"center"}));
});
}
async function focus(c,showToast=true){
if(!S)return;
if(c!==selected)chartEnd=null;
selected=c;renderCoins();el("chartCoin").textContent=c;el("focusCoin").textContent=c;
const p=S.profiles?.[c]||{},b=S.paper?.[c]||{};
el("tf").value=p.timeframe||"30m";el("strategy").value=p.strategy||"trend_pullback";el("direction").value=p.direction||"normal";el("exit").value=p.exitMode||"fixed";el("risk").value=p.riskPct??0.75;
const pos=b.position;
el("positionDetail").innerHTML=pos?`<b class="${pos.side==="SHORT"?"neg":"pos"}">${safe(pos.side||"POSITION")}</b><div>Entry: ${fmt(pos.entry,6)} · Qty: ${fmt(pos.qty,5)}</div><div>Stop / Trail: ${fmt(pos.stop,6)}</div><div>${pos.exitMode==="atr_trail"?"Target reference (no fixed TP)":"Take profit"}: ${fmt(pos.target,6)}</div><div>Trailing updates: ${pos.trailingUpdates??0}</div><div>Current simulated P&L: ${fmt(b.unrealizedPnl)} USDT</div>`:"No currently recorded paper position on this market.";
const d=b.diagnostics||{},f=S.feedStatus?.[c]||{};
const [headline,explanation]=guide(b);el("plainSignal").innerHTML="<b>"+safe(headline)+"</b><div>"+safe(explanation)+"</div><div class=\"muted\">Latest check: "+when(b.lastScanAt)+"</div>";
const past=historic[c];
if(past){
const rejected=past.reviewTrades<10||past.holdoutTrades<10||past.reviewNet<=0||past.holdoutNet<=0||past.holdoutPF<1.2;
el("historicalDetail").innerHTML='<div><b class="'+(rejected?'neg':'pos')+'">'+(rejected?'NOT QUALIFIED — research only':'HISTORICAL CHECK ONLY')+'</b></div>'+
'<div>Past tested: '+safe(strategyName(past.strategy))+' · '+safe(past.tf)+' · '+safe(past.direction)+' · '+safe(past.exit)+'</div>'+
'<div>Training: '+fmt(past.trainNet)+' USDT ('+past.trainTrades+' exits)</div>'+
'<div>Review: <b class="'+(past.reviewNet>=0?'pos':'neg')+'">'+fmt(past.reviewNet)+' USDT</b> ('+past.reviewTrades+' exits)</div>'+
'<div>Later holdout: <b class="'+(past.holdoutNet>=0?'pos':'neg')+'">'+fmt(past.holdoutNet)+' USDT</b> ('+past.holdoutTrades+' exits). Profit factor '+fmt(past.holdoutPF,2)+'</div>'+
'<div class="muted">Historical snapshot from 11 Nov 2026. This is NOT the current live paper position or a proven future prediction.</div>';
}else el("historicalDetail").innerHTML="No historical holdout validation saved for this coin. It is not automatically qualified.";
el("signalDetail").innerHTML=`<div>Feed: <b>${safe(f.status||"UNCONFIRMED")}</b></div><div>Last scan: ${when(b.lastScanAt)}</div><div>Last signal: ${safe(d.lastSignalSide||"none")} ${when(d.lastSignalTime)}</div><div>Recent signals: ${d.recentSignals??"—"}</div><div>Reason / blocker: ${safe(f.reason||"No new entry recorded")}</div>`;
const perf=b.performance||{},n=perf.closedTrades||0;
el("paperPerformance").innerHTML=n? `<div>Closed trades: <b>${n}</b> · Wins: ${perf.wins} · Losses: ${perf.losses}</div>
<div>Win rate: <b>${fmt(perf.winRate,1)}%</b> · Profit factor: <b>${fmt(perf.profitFactor,2)}</b></div>
<div>Closed-trade net P&L: <b class="${perf.netClosedPnl>=0?"pos":"neg"}">${fmt(perf.netClosedPnl)} USDT</b></div>
<div class="muted">${n<30?"Small sample: there is not enough data to verify profitability.":"Still unverified without forward and out-of-sample checks."}</div>`:
"No closed paper trades yet. Win rate and profit factor are not available.";
const research=S.research?.[c]||null, candidate=research?.suggested||null;
el("researchDetail").innerHTML=candidate?
`<div>Candidate: <b>${safe(candidate.strategy||"not selected")}</b> on <b>${safe(candidate.timeframe||"—")}</b></div>
<div>Signal direction: ${safe(candidate.direction||"normal")}</div>
<div>Historical qualification: <b class="${research.qualified?"pos":"neg"}">${research.qualified?"Passed research rules":"NOT QUALIFIED"}</b></div>
<div>Last research: ${when(research.date)}</div>
<div>${research.qualified?"Even a passed historical result is not forward-verified.":"The selected historical winner has NOT shown sufficient reliability; paper trial only."}</div>`:
"No historical research candidate saved for this coin. Use <b>Test strategies</b> to compare timeframes and signal directions.";
el("applyResearch").disabled=!candidate||!!b.position||!research?.qualified;el("applyResearch").title=b.position?"Cannot change while a paper trade is open":!candidate?"Research this coin first":!research?.qualified?"Unqualified training candidate; automatic promotion blocked":"Research only. Forward results are still required";

el("levels").innerHTML=[["Position",pos?.side],["Entry",pos?.entry],["Stop / Trail",pos?.stop],[pos?.exitMode==="atr_trail"?"Target reference":"Take profit",pos?.target],["Unrealized",b.unrealizedPnl],["Total trades",b.tradeCount]].map(([k,v])=>`<div><small>${k}</small><strong>${typeof v==="number"?fmt(v,6):safe(v)}</strong></div>`).join("");
ledger=null;chart=null;el("journalRows").innerHTML='<tr><td colspan="7">Loading saved ledger...</td></tr>';el("events").textContent="";
if(["TON","XAU","XAG"].includes(c)){el("chartMeta").textContent="Market feed not supported by the existing paper engine";drawChart([],[],null);return;}
try{
const [r,ch]=await Promise.allSettled([api("/api/paper/"+c),api("/api/chart/"+c+(chartEnd?"?before="+chartEnd:""))]);
if(c!==selected)return;
if(r.status==="fulfilled"){ledger=r.value.ledger??r.value;renderLedger();}
else el("journalRows").innerHTML='<tr><td colspan="7">'+safe(r.reason.message)+'</td></tr>';
if(ch.status==="fulfilled"){chart=ch.value;el("chartMeta").textContent=`${c} · ${chart.timeframe||p.timeframe} · ${chart.bars?.length||0} CLOSED candles${!chartEnd&&b?.priceAt&&Number.isFinite(Number(b.price))?" · Spot mark "+fmt(b.price,6)+" at "+when(b.priceAt):""} · Price is not an order fill`;drawChart(chart.bars||[],ledger?.trades||[],ledger?.position||pos,chart.events||[]);}
else{el("chartMeta").textContent="Chart unavailable: "+ch.reason.message;drawChart([],[],null);}
if(showToast)message("Viewing "+c+" saved paper records");
}catch(e){message(e.message,true);}
}
function renderLedger(){
const trades=(ledger?.trades||[]).slice(-35).reverse();
el("journalRows").innerHTML=trades.map((t,i)=>`<tr><td><button class="view-entry" data-i="${i}">View chart</button></td><td>${when(t.entryTime)}</td><td>${when(t.exitTime)}</td><td>${safe(t.side)}</td><td>${fmt(t.entryPrice,6)}</td><td>${fmt(t.exitPrice,6)}</td><td class="${t.netPnl>=0?"pos":"neg"}">${fmt(t.netPnl)}</td><td>${safe(t.reason)}</td></tr>`).join("")||'<tr><td colspan="8">No closed simulated trades yet. This is not an error.</td></tr>';
el("journalRows").querySelectorAll(".view-entry").forEach(button=>button.onclick=()=>{const t=trades[Number(button.dataset.i)],tf=S.profiles?.[selected]?.timeframe||"30m",ms={"15m":900000,"30m":1800000,"1h":3600000,"4h":14400000}[tf]||1800000;chartEnd=Math.min(Date.now()-1000,asMillis(t.entryTime)+60*ms);focus(selected,false);el("chartWrap").scrollIntoView({behavior:"smooth",block:"center"});});
const ev=(ledger?.events||[]).slice(-18).reverse();
el("events").innerHTML=ev.map(v=>`<div>${when(v.time)} · <b>${safe(v.type)}</b> · ${safe(v.side||v.reason||"")} ${v.to!=null?"Stop → "+fmt(v.to,6):""}</div>`).join("")||"No saved events.";
}
function drawChart(input,trades,position,events=[]){
const canvas=el("chartCanvas"),rect=canvas.getBoundingClientRect();
const w=Math.max(355,rect.width||900),h=window.innerWidth<760?330:445,dpr=Math.min(2,window.devicePixelRatio||1);
canvas.width=Math.floor(w*dpr);canvas.height=Math.floor(h*dpr);
const ctx=canvas.getContext("2d");ctx.scale(dpr,dpr);
ctx.fillStyle="#091827";ctx.fillRect(0,0,w,h);
const bars=(input||[]).slice(-chartBarsShown),left=18,right=83,top=22,bottom=28;
if(!bars.length){ctx.fillStyle="#a1bbd0";ctx.font="15px sans-serif";ctx.fillText("No verified closed candles available for this market",24,65);return;}
const toMs=x=>typeof x==="number"?x:asMillis(x);
const quote=S?.paper?.[selected]||{},quotedAt=asMillis(quote.priceAt);
const spotNow=Number(quote.price),liveMark=!chartEnd&&!chart?.historicalChart&&
 Number.isFinite(quotedAt)&&Date.now()-quotedAt>=0&&Date.now()-quotedAt<3*60000&&Number.isFinite(spotNow)&&spotNow>0?spotNow:null;
const marketPrices=bars.flatMap(b=>[Number(b.high),Number(b.low)]).filter(Number.isFinite);
if(liveMark!==null)marketPrices.push(liveMark);
const tradePrices=[];
for(const v of [position?.entry,position?.stop,position?.target])if(v!=null&&Number.isFinite(+v))tradePrices.push(Number(v));
const min=Math.min(...marketPrices,...tradePrices),max=Math.max(...marketPrices,...tradePrices),padding=(max-min||min*.005)*.09,lo=min-padding,hi=max+padding;
const gridW=w-left-right;
const x=i=>left+(i+.5)*gridW/bars.length;
const y=v=>top+(hi-v)/(hi-lo)*(h-top-bottom);
const fmtPrice=v=>Number(v).toPrecision(v<1?5:6);
ctx.lineWidth=1;ctx.font="11px system-ui";ctx.fillStyle="#789bb3";ctx.strokeStyle="#264054";
for(let j=0;j<5;j++){const price=lo+(hi-lo)*j/4,yy=y(price);ctx.beginPath();ctx.moveTo(left,yy);ctx.lineTo(w-right,yy);ctx.stroke();ctx.fillText(fmtPrice(price),w-right+5,yy+4);}
const bw=Math.max(2,Math.min(18,gridW/bars.length*.65));
for(let i=0;i<bars.length;i++){
const b=bars[i],xx=x(i),o=y(b.open),cl=y(b.close),color=b.close>=b.open?"#3dd8ae":"#ff748b";
ctx.strokeStyle=color;ctx.fillStyle=color;ctx.beginPath();ctx.moveTo(xx,y(b.high));ctx.lineTo(xx,y(b.low));ctx.stroke();ctx.fillRect(xx-bw/2,Math.min(o,cl),bw,Math.max(1,Math.abs(cl-o)));
}
function ema(period,color){
if(bars.length<period)return;
const alpha=2/(period+1);let value=bars[0].close;
ctx.beginPath();ctx.strokeStyle=color;ctx.lineWidth=1.5;
for(let i=0;i<bars.length;i++){value=i?value+alpha*(bars[i].close-value):value;const xx=x(i),yy=y(value);if(i===0)ctx.moveTo(xx,yy);else ctx.lineTo(xx,yy);}
ctx.stroke();ctx.lineWidth=1;
}
ema(20,"#48a8fa");ema(50,"#db9df1");
const lines=[["ENTRY",position?.entry,"#f8c77b"],["TRAIL / SL",position?.stop,"#ff748b"],["TP",position?.target,"#56ddab"]];
for(const [name,v,col] of lines){if(v==null||!Number.isFinite(+v))continue;
const yy=y(Number(v));ctx.strokeStyle=col;ctx.setLineDash([8,4]);ctx.beginPath();ctx.moveTo(left,yy);ctx.lineTo(w-right,yy);ctx.stroke();ctx.setLineDash([]);ctx.fillStyle=col;ctx.font="bold 11px system-ui";ctx.fillText(name,w-right+5,yy-5);
}
const rangeStart=bars[0].time,barMs=bars.length>1?bars[1].time-bars[0].time:1800000;
const mark=(time,price,label,color,triangle=false)=>{
const t=toMs(time);if(!Number.isFinite(t)||t<rangeStart||t>=bars.at(-1).time+barMs||!Number.isFinite(Number(price)))return;
const i=Math.min(bars.length-1,Math.max(0,Math.round((t-rangeStart)/barMs))),xx=x(i),yy=y(+price);
ctx.fillStyle=color;ctx.strokeStyle="#051521";ctx.lineWidth=1.5;ctx.beginPath();
if(triangle){ctx.moveTo(xx,yy-8);ctx.lineTo(xx-7,yy+6);ctx.lineTo(xx+7,yy+6);ctx.closePath();}
else ctx.arc(xx,yy,5.5,0,Math.PI*2);
ctx.fill();ctx.stroke();ctx.font="bold 11px system-ui";ctx.fillStyle=color;ctx.fillText(label,xx+9,Math.max(17,yy-8));
};
for(const ev of (events||[])){
if(ev.type!=="CLOSED_BAR_SIGNAL")continue;
const t=toMs(ev.time),i=Math.round((t-rangeStart)/barMs);
if(i<0||i>=bars.length)continue;
const sign=ev.side==="LONG"||ev.side===1?1:-1;
mark(t,sign===1?bars[i].low:bars[i].high,sign===1?"SIGNAL BUY":"SIGNAL SELL","#9baed0");
}
for(const tr of (trades||[]).slice(-200)){
mark(tr.entryTime,tr.entryPrice,tr.side==="SHORT"?"SELL PAPER":"BUY PAPER","#f6c673",true);
mark(tr.exitTime,tr.exitPrice,"CLOSE "+(Number(tr.netPnl)>=0?"+":"")+Number(tr.netPnl||0).toFixed(2),"#bf9eff");
}
if(position)mark(position.entryTime,position.entry,position.side===-1||position.side==="SHORT"?"OPEN SHORT":"OPEN LONG","#f7c874",true);
if(liveMark!==null){
 const markY=y(liveMark);ctx.strokeStyle="#f8de77";ctx.lineWidth=1;ctx.setLineDash([3,5]);
 ctx.beginPath();ctx.moveTo(left,markY);ctx.lineTo(w-right,markY);ctx.stroke();ctx.setLineDash([]);
 ctx.fillStyle="#f8de77";ctx.font="bold 10px system-ui";ctx.fillText("SPOT",w-right+5,markY+12);
}
const last=bars.at(-1),yy=y(last.close);ctx.fillStyle="#dbefff";ctx.font="bold 11px system-ui";ctx.fillText(fmtPrice(last.close),w-right+5,yy+15);
ctx.font="11px system-ui";ctx.fillStyle="#9eb7ca";
ctx.fillText(new Date(bars[0].time).toLocaleDateString("en-GB",{timeZone:"Asia/Riyadh"}),left,h-7);
ctx.fillText(new Date(last.time).toLocaleDateString("en-GB",{timeZone:"Asia/Riyadh"}),Math.max(left,w-right-68),h-7);
}
async function waitJob(d){
if(!d?.jobId){message("Job started");return;}
el("scanMessage").textContent="Paper job "+d.jobId+" running...";
for(let i=0;i<50;i++){
await new Promise(r=>setTimeout(r,2200));
const j=await api("/api/jobs/"+d.jobId);
el("scanMessage").textContent=j.progress||j.status;
if(j.status==="DONE"){message("Paper job completed");await refresh();return;}
if(j.status==="ERROR")throw Error(j.error||"Paper job failed");
}
message("Job still running; refresh after it finishes");
}
async function run(path,body){
try{const d=await api(path,"POST",body);await waitJob(d);}catch(e){message(e.message,true);}
}
el("loginForm").addEventListener("submit",async event=>{
event.preventDefault();el("loginError").textContent="";const btn=event.target.querySelector("button");btn.disabled=true;
try{
const r=await fetch("/auth/login",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json","X-Basit-UI":"1"},body:JSON.stringify({username:el("username").value,password:el("password").value})});
const d=await r.json();if(!r.ok)throw Error(d.error||"Invalid username or password");
el("password").value="";await start();
}catch(e){el("loginError").textContent=e.message;}
finally{btn.disabled=false;}
});
el("logout").onclick=async()=>{await fetch("/auth/logout",{method:"POST",headers:{"X-Basit-UI":"1"}});S=null;await start();};
el("refresh").onclick=refresh;el("reloadChart").onclick=()=>focus(selected,false);el("chartZoomIn").onclick=()=>{chartBarsShown=Math.max(35,Math.round(chartBarsShown*.65));if(chart)drawChart(chart.bars,chart.trades||[],chart.position||S?.paper?.[selected]?.position,chart.events||[]);};el("chartZoomOut").onclick=()=>{chartBarsShown=Math.min(290,Math.round(chartBarsShown*1.5));if(chart)drawChart(chart.bars,chart.trades||[],chart.position||S?.paper?.[selected]?.position,chart.events||[]);};el("chartLatest").onclick=()=>{chartEnd=null;focus(selected,false);};el("chartOlder").onclick=()=>{if(chart?.bars?.length){chartEnd=chart.bars[0].time;focus(selected,false);}};
el("coinSearch").oninput=renderCoins;
el("tradeFilter").onchange=e=>{filter=e.target.value;renderCoins();};
el("scanAll").onclick=()=>run("/api/paper/scan-all",{acknowledgePaperOnly:true});
el("scanOne").onclick=()=>run("/api/paper/scan",{coin:selected,acknowledgePaperOnly:true});
el("research").onclick=()=>run("/api/research/compare",{coin:selected,acknowledgePaperOnly:true});
el("applyResearch").onclick=async()=>{
const coin=selected,rec=S?.research?.[coin];
if(!rec?.suggested){message("Run strategy research for this coin first",true);return;}
if(!rec.qualified){message("Candidate did not pass research qualification; it will not be automatically promoted.",true);return;}
if(S.paper?.[coin]?.position){message("Cannot change strategy while an existing paper position is open",true);return;}
if(!window.confirm("Apply the training-selected "+coin+" strategy to PAPER trading only? This is not a proven profitable setup."))return;
try{const d=await api("/api/research/apply","POST",{coin,acknowledgePaperOnly:true});
message("Paper-only candidate applied for "+coin+". Forward results must still be verified.");
await refresh();
}catch(err){message(err.message,true);}
};
el("settings").onsubmit=async e=>{e.preventDefault();try{const d=await api("/api/coins/"+selected,"PATCH",{timeframe:el("tf").value,strategy:el("strategy").value,direction:el("direction").value,exitMode:el("exit").value,riskPct:Number(el("risk").value)});message(d.archived?"Settings saved; previous run archived":"Coin settings saved");await refresh();}catch(err){message(err.message,true);}};
el("export").onclick=async()=>{try{const r=await fetch("/api/export/paper.csv",{credentials:"same-origin"});if(!r.ok)throw Error("CSV export failed");const blob=await r.blob(),url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download="basit-paper-trades.csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);}catch(e){message(e.message,true);}};

el("exitCheck").onclick=()=>refreshExitAudit(true);el("exitFilter").onchange=()=>{if(exitData)showExitAudit(exitData)};
el("qualityFilter").onchange=renderQuality;
el("researchAll").onclick=()=>run("/api/research/all",{acknowledgePaperOnly:true});
el("enableAlerts").onclick=async()=>{
if(!("Notification" in window)){message("This browser does not support desktop notifications",true);return;}
try{const status=await Notification.requestPermission();renderAlerts();message(status==="granted"?"Browser paper alerts enabled while this dashboard is open":"Notification permission is "+status,status!=="granted");}
catch(e){message("Browser notifications unavailable: "+e.message,true);}
};
el("alertTest").onclick=()=>{
message("Test · PAPER ENTRY · no real trade created");
if(window.Notification?.permission==="granted")try{new Notification("PAPER TEST · BTC",{body:"Notification channel test only. No order or ledger entry was created."});}catch{}
};
el("exportQuality").onclick=()=>{
if(!D)return;
const rows=[["Coin","Enabled","Status","Strategy","Timeframe","Closed trades","Win rate %","Profit factor","Net closed PnL USDT","Current position"]];
for(const r of D.rows)rows.push([r.coin,r.enabled,r.stage,r.strategy,r.timeframe,r.performance?.closedTrades||0,r.performance?.winRate??"",r.performance?.profitFactor??"",r.performance?.netClosedPnl??"",r.position?.side||""]);
const csv=rows.map(row=>row.map(v=>'"'+String(v??"").replaceAll('"','""')+'"').join(",")).join("\r\n");
const a=document.createElement("a"),href=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));a.href=href;a.download="basit-coin-research-review.csv";a.click();setTimeout(()=>URL.revokeObjectURL(href),1500);
};
el("chartCanvas").addEventListener("mousemove",event=>{
if(!chart?.bars?.length)return;
const canvas=el("chartCanvas"),rect=canvas.getBoundingClientRect(),bars=chart.bars.slice(-chartBarsShown);
const left=18,right=83,usable=rect.width-left-right,loc=event.clientX-rect.left;
if(loc<left||loc>rect.width-right){el("chartHover").classList.add("hidden");return;}
const i=Math.max(0,Math.min(bars.length-1,Math.floor((loc-left)/usable*bars.length))),bar=bars[i];
if(!bar)return;
const tip=el("chartHover");tip.innerHTML='<b>'+new Date(bar.time).toLocaleString("en-GB",{timeZone:"Asia/Riyadh",hour12:true})+' KSA</b><div>O '+fmt(bar.open,5)+' · H '+fmt(bar.high,5)+'</div><div>L '+fmt(bar.low,5)+' · C '+fmt(bar.close,5)+'</div><div>Volume '+fmt(bar.volume,2)+'</div>';tip.style.left=Math.min(rect.width-205,Math.max(0,loc+15))+"px";tip.style.top=Math.max(8,event.clientY-rect.top-77)+"px";tip.classList.remove("hidden");
});
el("chartCanvas").addEventListener("mouseleave",()=>el("chartHover").classList.add("hidden"));
window.addEventListener("resize",()=>{if(chart)drawChart(chart.bars,ledger?.trades||[],ledger?.position||S?.paper?.[selected]?.position,chart.events||[]);renderEquity();});
start();setInterval(()=>{if(S)refresh();},60000);
}
const js="("+frontend.toString()+")();";

const asMillis=t=>{
 if(typeof t==="number")return Number.isFinite(t)?(t>=1000000000&&t<100000000000?t*1000:t):NaN;
 if(typeof t==="string"&&/^\d{10,13}$/.test(t)){const v=Number(t);return t.length===10?v*1000:v;}
 return Date.parse(t||"");
};
const AUDIT_TF=300000;
const exitAuditCache={at:0,promise:null,data:null};
function checkSpotTouch(position,bar){
const side=position.side===1||position.side==="LONG"?1:position.side===-1||position.side==="SHORT"?-1:0;
const stop=Number(position.stop),target=Number(position.target),entry=Number(position.entry);
// Match src/exits.js: ATR-trail "target" is only a reference, NEVER a fixed
// take-profit. A candle crossing that reference cannot be a missed paper exit.
const fixed=position.exitMode!=="atr_trail"&&position.targetActive!==false;
if(!side||!(entry>0)||!(stop>0)||!(bar.high>=bar.low)||!(bar.low>0)||
!(side===1?stop<entry:stop>entry)||
(fixed&&(!(target>0)||!(side===1?target>entry:target<entry))))
return {kind:"INVALID_PLAN"};
const sl=side===1?bar.low<=stop:bar.high>=stop;
const tp=fixed&&(side===1?bar.high>=target:bar.low<=target);
return {kind:sl&&tp?"BOTH_LEVELS_SAME_5M":sl?"STOP_TOUCH":tp?"TARGET_TOUCH":"NO_TOUCH",
stopTouched:sl,targetTouched:tp,targetActive:fixed,side:side===1?"LONG":"SHORT"};
}

async function confirmOneMinuteTouch(sym,barStart,raw,now){
 const start=Number(barStart),end=Math.min(start+299999,now);
 if(!(start>0&&end>start))return {verified:false,issue:"INVALID_MINUTE_WINDOW"};
 let err="NO_PRICE_DATA";
 for(const host of ["https://data-api.binance.vision","https://api.binance.com"]){
  try{
   const q=new URLSearchParams({symbol:sym,interval:"1m",startTime:String(start),endTime:String(end),limit:"7"});
   const r=await fetch(host+"/api/v3/klines?"+q,{signal:AbortSignal.timeout(11000)});
   if(!r.ok){err="HTTP_"+r.status;continue;}
   const a=await r.json();if(!Array.isArray(a)||!a.length){err="EMPTY";continue;}
   let prev=null,count=0;
   for(const z of a){
    const at=Number(z[0]),hi=Number(z[2]),lo=Number(z[3]);
    if(at<start||at>end||!Number.isFinite(hi)||!(lo>0)||lo>hi)continue;
    if(prev!==null&&at-prev!==60000)return {verified:false,issue:"ONE_MINUTE_GAP"};
    prev=at;count++;
    const touch=checkSpotTouch(raw,{high:hi,low:lo});
    if(touch.kind==="INVALID_PLAN")return {verified:false,issue:"INVALID_PLAN"};
    if(touch.kind!=="NO_TOUCH")return {verified:true,at:new Date(at).toISOString(),kind:touch.kind,
      completed:at+60000<=now,minuteCandlesRead:count};
   }
   return {verified:false,issue:"NO_1M_TOUCH_MATCH",minuteCandlesRead:count};
  }catch(e){err=String(e?.message||e).slice(0,70);}
 }
 return {verified:false,issue:"ONE_MINUTE_FEED_"+err};
}

async function spotAuditForPosition(coin,profile,raw,asOf){
const start=asMillis(raw.entryTime||""),lastScanAt=profile.lastScanAt||null;
const side=raw.side===1||raw.side==="LONG"?"LONG":raw.side===-1||raw.side==="SHORT"?"SHORT":"UNKNOWN";
const result={coin,symbol:profile.symbol||coin+"USDT",side,entry:raw.entry,stop:raw.stop,target:raw.target,
 targetActive:raw.exitMode!=="atr_trail"&&raw.targetActive!==false,
 exitMode:raw.exitMode??"fixed",
entryTime:raw.entryTime,lastScanAt,asOf,status:"UNKNOWN",touchAt:null,touchBar:null,coverage:"NONE",
stopTouched:false,targetTouched:false,readOnly:true,minuteVerification:"NOT_NEEDED",trailingChanges:raw.trailingUpdates??null};
const now=Date.now();
if(!Number.isFinite(start)||start>now+60000||now-start<0){result.status="ENTRY_TIME_INVALID";return result;}
const sym=String(result.symbol);
if(!/^[A-Z0-9]+USDT$/.test(sym)){result.status="UNSUPPORTED_SYMBOL";return result;}
const floor=t=>Math.floor(t/AUDIT_TF)*AUDIT_TF;
const earliest=Math.max(floor(start),floor(now-993*AUDIT_TF));
// Only inspect full post-entry bars; otherwise highs before the fill could cause false positives.
const firstSafe=Math.ceil(start/AUDIT_TF)*AUDIT_TF;
result.coverage=earliest<=floor(start)?"FROM_ENTRY_FULL_BARS":"PARTIAL_LAST_83_HOURS";
const uri="https://data-api.binance.vision/api/v3/klines?"+new URLSearchParams({
symbol:sym,interval:"5m",startTime:String(earliest),endTime:String(now),limit:"1000"});
try{
const response=await fetch(uri,{headers:{Accept:"application/json"},signal:AbortSignal.timeout(16000)});
if(!response.ok){result.status="PRICE_FEED_HTTP_"+response.status;return result;}
const data=await response.json();if(!Array.isArray(data)||!data.length){result.status="PRICE_FEED_EMPTY";return result;}
let prev=null,count=0,first=null;
for(const candle of data){
const at=Number(candle[0]),high=Number(candle[2]),low=Number(candle[3]);
if(at<firstSafe||at>now||!Number.isFinite(high)||!Number.isFinite(low)||low<=0||high<low)continue;
if(prev!==null&&at-prev!==AUDIT_TF){result.status="PRICE_HISTORY_GAP";return result;}
prev=at;count++;
const evalResult=checkSpotTouch(raw,{high,low});
if(evalResult.kind==="INVALID_PLAN"){result.status="INVALID_STOP_TARGET";return result;}
if(evalResult.kind==="NO_TOUCH")continue;
first={at,kind:evalResult.kind,stopTouched:evalResult.stopTouched,targetTouched:evalResult.targetTouched,
completed:at+AUDIT_TF<=now};
break;
}
result.sampledBars=count;
if(first){
result.touchAt=new Date(first.at).toISOString();result.touchBar=first.completed?"COMPLETED_5M_BAR":"IN_PROGRESS_5M_BAR";
result.stopTouched=first.stopTouched;result.targetTouched=first.targetTouched;
result.kind=first.kind;const scan=asMillis(lastScanAt||"");
const check=await confirmOneMinuteTouch(sym,first.at,raw,now);
result.minuteVerification=check.verified?"CONFIRMED_1M":check.issue;
if(check.verified){
 result.touchAt=check.at;result.kind=check.kind;
 result.touchBar=check.completed?"COMPLETED_1M_BAR":"IN_PROGRESS_1M_BAR";
 result.stopTouched=check.kind==="STOP_TOUCH"||check.kind==="BOTH_LEVELS_SAME_5M";
 result.targetTouched=check.kind==="TARGET_TOUCH"||check.kind==="BOTH_LEVELS_SAME_5M";
}
const currentStop=Number(raw.stop),originalStop=Number(raw.initialStop);
const historicalTrail=Number(raw.trailingUpdates)>0||
 (raw.initialStop!=null&&originalStop>0&&Math.abs(currentStop-originalStop)>Math.max(1e-10,Math.abs(originalStop)*1e-8));
if(!check.verified)result.status="UNCONFIRMED_PRICE_TOUCH";
else if(result.kind==="BOTH_LEVELS_SAME_5M")result.status="AMBIGUOUS_BOTH_TOUCHED";
else if(result.kind==="STOP_TOUCH"&&historicalTrail)result.status="TRAIL_STOP_TIMELINE_UNVERIFIED";
else if(!check.completed)result.status="IN_PROGRESS_1M_PRICE_TOUCH";
else if(Number.isFinite(scan)&&asMillis(check.at)+60000<scan)result.status="POSSIBLE_MISSED_EXIT_BEFORE_SCAN";
else result.status="TOUCHED_AFTER_LAST_SCAN_OR_UNKNOWN";
}else{
result.status=result.coverage==="FROM_ENTRY_FULL_BARS"?"NO_TOUCH_OBSERVED":"NO_TOUCH_IN_PARTIAL_WINDOW";
}
return result;
}catch(err){result.status="PRICE_FEED_ERROR";result.error=String(err?.message||err).slice(0,90);return result;}
}
async function calculateExitAudit(){
const tokenHeaders={Authorization:"Bearer "+backendToken,Accept:"application/json"};
const sr=await fetch(apiOrigin+"/api/status",{headers:tokenHeaders,signal:AbortSignal.timeout(20000)});
if(!sr.ok)throw Error("Cannot verify current paper engine "+sr.status);
const status=await sr.json();
if(status.mode!=="PAPER_ONLY"||status.liveOrderIntegration!==false)throw Error("Non-paper engine blocked");
const profiles=status.profiles||{},books=status.paper||{},coins=Object.keys(profiles);
const active=coins.filter(coin=>profiles[coin]?.enabled); // /api/status includes summaries, never trust it as a full position ledger
const results=[],entryWindows=[];let index=0;
async function worker(){
while(index<active.length){
const coin=active[index++],prof=profiles[coin]||{};
try{
const r=await fetch(apiOrigin+"/api/paper/"+coin,{headers:tokenHeaders,signal:AbortSignal.timeout(18000)});
if(!r.ok){results.push({coin,status:"PAPER_LEDGER_HTTP_"+r.status});continue;}
const d=await r.json(),book=d.ledger??d;
if(!book?.position){
if(book?.pendingSignal===1||book?.pendingSignal===-1){
const tf={"15m":900000,"30m":1800000,"1h":3600000,"4h":14400000}[prof.timeframe]||1800000;
const last=asMillis(book.lastProcessedTime),eligible=last+tf;
if(Number.isFinite(eligible)){
const lag=Date.now()-eligible;
entryWindows.push({coin,side:book.pendingSignal===1?"LONG":"SHORT",timeframe:prof.timeframe,
eligibleAt:new Date(eligible).toISOString(),lastScanAt:book.lastScanAt,
lagMinutes:+(lag/60000).toFixed(1),
status:lag>=tf?"MISSED_ENTRY_WINDOW":lag>=0?"ENTRY_WINDOW_NOW":"WAITING_ENTRY_CANDLE",
source:"SAVED_PENDING_SIGNAL",noBackdatedFill:true});
}
}
continue;
}
results.push(await spotAuditForPosition(coin,{symbol:prof.symbol,lastScanAt:book.lastScanAt},book.position,new Date().toISOString()));
}catch(e){results.push({coin,status:"AUDIT_ERROR",error:String(e?.message||e).slice(0,100)});}
}
}
await Promise.all(Array.from({length:Math.min(5,active.length)},worker));
const order={POSSIBLE_MISSED_EXIT_BEFORE_SCAN:0,AMBIGUOUS_BOTH_TOUCHED:1,TRAIL_STOP_TIMELINE_UNVERIFIED:2,UNCONFIRMED_PRICE_TOUCH:3,
TOUCHED_AFTER_LAST_SCAN_OR_UNKNOWN:2,PRICE_HISTORY_GAP:3,NO_TOUCH_OBSERVED:9};
results.sort((a,b)=>(order[a.status]??5)-(order[b.status]??5)||a.coin.localeCompare(b.coin));
const missed=results.filter(x=>x.status==="POSSIBLE_MISSED_EXIT_BEFORE_SCAN");
const touched=results.filter(x=>x.status==="TOUCHED_AFTER_LAST_SCAN_OR_UNKNOWN");
const ambiguous=results.filter(x=>x.status==="AMBIGUOUS_BOTH_TOUCHED");
const trailUnknown=results.filter(x=>x.status==="TRAIL_STOP_TIMELINE_UNVERIFIED");
const unconfirmed=results.filter(x=>x.status==="UNCONFIRMED_PRICE_TOUCH");
const unresolved=results.filter(x=>/ERROR|HTTP|INVALID|GAP|PARTIAL|UNKNOWN/.test(x.status)&&!touched.includes(x));
return {mode:"READ_ONLY_EXIT_TIMING_AUDIT",source:"BINANCE_SPOT_5M_OHLC_PROXY",
checkedAt:new Date().toISOString(),scanIntervalMinutes:15,signalTimeframeMinutes:30,
message:"Potential misses are NOT proven fills. Confirm source/timing and original engine execution code before changing the ledger.",
limitations:"Spot high/low is not futures mark or tick-by-tick fill order; same-bar TP/SL order is unresolved; entry partial 5m candle is excluded; history capped at 83h; in-progress bars reflect data observed so far.",
totals:{enabledLedgers:active.length,openAtStart:results.length,checked:results.length,missedEntryWindows:entryWindows.filter(x=>x.status==="MISSED_ENTRY_WINDOW").length,pendingEntries:entryWindows.length,potentiallyMissed:missed.length,
touchedAfterScan:touched.length,ambiguous:ambiguous.length,needsReview:unresolved.length+trailUnknown.length+unconfirmed.length,unverifiedTrailingStops:trailUnknown.length,unconfirmedOneMinute:unconfirmed.length},
results,entryWindows:entryWindows.sort((a,b)=>(a.status==="MISSED_ENTRY_WINDOW"?0:1)-(b.status==="MISSED_ENTRY_WINDOW"?0:1)||a.coin.localeCompare(b.coin))};
}
async function getExitAudit(force=false){
const now=Date.now();
if(!force&&exitAuditCache.data&&now-exitAuditCache.at<120000)return {...exitAuditCache.data,cached:true};
if(exitAuditCache.promise)return await exitAuditCache.promise;
exitAuditCache.promise=calculateExitAudit();
try{const result=await exitAuditCache.promise;exitAuditCache.data=result;exitAuditCache.at=Date.now();return result;}
finally{exitAuditCache.promise=null;}
}

const allowed=(method,path)=>{
if(method==="GET"&&path==="/api/exit-audit")return true;
if(method==="GET"&&path==="/api/desk")return true;if(method==="GET")return /^\/api\/(?:status|portfolio|feeds|scan-history|export\/paper\.csv|chart\/[A-Z0-9]+|paper\/[A-Z0-9]+|paper-archive\/[A-Z0-9]+\/[0-9a-f-]+|research|jobs\/[0-9a-f-]+)$/.test(path);
if(method==="POST")return /^\/api\/(?:paper\/scan-all|paper\/scan|research\/all|research\/compare|research\/apply)$/.test(path);
if(method==="PATCH")return /^\/api\/coins\/[A-Z0-9]+$/.test(path);
return false;
};
console.log("BASIT LOGIN portal ready; port="+String(Bun.env.PORT||3000)+"; config="+ready);function logTiming(){
getExitAudit(true).then(a=>{
const bad=(a.results||[]).filter(x=>x.status!=="NO_TOUCH_OBSERVED")
.map(x=>({coin:x.coin,side:x.side,entry:x.entry,stop:x.stop,target:x.target,trail:x.trailingChanges,
kind:x.kind,status:x.status,minute:x.touchAt,verified:x.minuteVerification,scan:x.lastScanAt}));
const pending=(a.entryWindows||[]).filter(x=>x.status==="MISSED_ENTRY_WINDOW");
console.log("LIVE_PAPER_TIMING "+JSON.stringify({at:a.checkedAt,checked:a.totals.checked,bad,pending}));
}).catch(e=>console.log("LIVE_PAPER_TIMING_ERROR "+String(e?.message||e).slice(0,100)));
}
setTimeout(logTiming,3500);setInterval(logTiming,300000);

const DESK_STATIC=new Set(["/","/style.css","/app.js","/trading-chart.js","/coin-ledger.js","/vendor/lightweight-charts.js","/active-v4.js","/active-v4.css"]);
const DESK_READ=new Set(["/api/status","/api/chart","/api/research","/api/spot-quotes",
 "/api/paper/unrealized","/api/paper/stop-gates","/api/paper/system-audit","/api/paper/challengers",
 "/api/paper/all-trades","/api/paper/coin-history","/api/paper/coin-coverage","/api/paper/sui-strategy-history","/api/paper/night-strategy-history","/api/paper/live-ticker","/api/paper/portfolio-observability","/api/markets/metals","/api/markets/macro-context",
 "/api/research/leadlag","/api/research/quote-rest-freshness",
  "/api/research/original-exits","/api/paper/v4/overview","/api/paper/v4/coin-history",
   "/api/paper/v4/chart","/api/paper/v4/historical-audit"]);
const DESK_POST=new Set(["/api/paper/scan","/api/paper/scan-all","/api/research/compare","/api/research/all"]);
function isApprovedDesk(method,path){
 if(method==="GET")return DESK_READ.has(path)||/^\/api\/paper\/[A-Z0-9]{2,16}$/.test(path)||
  /^\/api\/pine\/[A-Z0-9]{2,16}$/.test(path)||/^\/api\/jobs\/[a-f0-9-]{8,64}$/.test(path);
 if(method==="POST")return DESK_POST.has(path);
 return method==="PATCH"&&/^\/api\/coins\/[A-Z0-9]{2,16}$/.test(path);
}
async function professionalDesk(req,url){
 const method=req.method,path=url.pathname,target=path.slice(5)||"/";
 if(!(await isSigned(req))){
  if(method==="GET"&&(path==="/desk"||path==="/desk/"))return Response.redirect(url.origin+"/",302);
  return reply({error:"Please sign in to Trading OS."},401);
 }
 if(path==="/desk")return Response.redirect(url.origin+"/desk/",302);
 if(backendToken.length<32)return reply({error:"Protected paper backend unavailable"},503);
 if(url.search.length>1800)return reply({error:"Query too long"},400);
 const asset=method==="GET"&&DESK_STATIC.has(target);
 if(!asset&&!isApprovedDesk(method,target))return reply({error:"Unsupported paper-only desk request"},403);
 if(method!=="GET"){
  const origin=req.headers.get("origin");
  if(origin&&origin!==url.origin)return reply({error:"Cross-origin paper operation rejected"},403);
  if(req.headers.get("X-Basit-UI")!=="1")return reply({error:"Signed paper action header required"},403);
 }
 let body;
 if(method!=="GET"){
  body=await req.text();if(body.length>12000)return reply({error:"Paper request too long"},413);
  if(method==="PATCH"){
   let settings;try{settings=JSON.parse(body);}catch{return reply({error:"Malformed coin profile JSON"},400);}
   const editable=new Set(["enabled","timeframe","strategy","direction","riskPct","maxExposurePct",
    "stopAtr","targetAtr","maxHoldingBars","comment","exitMode","trailAtr","trailActivateR"]);
   if(!settings||Array.isArray(settings)||typeof settings!=="object"||
      Object.keys(settings).some(k=>!editable.has(k)))return reply({error:"Unsafe coin settings"},400);
   const coin=target.split("/").at(-1);
   const check=await fetch(apiOrigin+"/api/paper/"+coin,{headers:{
     Authorization:"Bearer "+backendToken,Accept:"application/json"},signal:AbortSignal.timeout(12000)});
   if(!check.ok)return reply({error:"Cannot verify saved paper position before settings change"},503);
   const old=await check.json();
   if((old.ledger??old).position)return reply({error:"Existing paper trade is open; do not change its strategy"},409);
  }
 }
 try{
  const dst=new URL(target+url.search,apiOrigin);
  if(dst.origin!==new URL(apiOrigin).origin)return reply({error:"Unsafe research destination"},403);
  const res=await fetch(dst.toString(),{
   method,headers:{Authorization:"Bearer "+backendToken,Accept:"application/json",
    ...(body!==undefined?{"Content-Type":"application/json"}:{})},
   ...(body!==undefined?{body}:{}),signal:AbortSignal.timeout(asset?16000:26000)});
  let bytes=await res.arrayBuffer();
  const headers=new Headers({"Cache-Control":"no-store","X-Content-Type-Options":"nosniff",
    "Referrer-Policy":"no-referrer","X-Frame-Options":"DENY"});
  const mime=res.headers.get("content-type");if(mime)headers.set("Content-Type",mime);
  if(target==="/"){
   let page=new TextDecoder().decode(bytes);
   for(const path of ["/style.css","/app.js","/trading-chart.js","/coin-ledger.js","/vendor/lightweight-charts.js","/active-v4.js","/active-v4.css"])
    page=page.replaceAll('="'+path+'"','="/desk'+path+'"');
   bytes=new TextEncoder().encode(page).buffer;
   const csp=res.headers.get("content-security-policy");
   headers.set("Content-Security-Policy",csp||
     "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'");
  }
  return new Response(bytes,{status:res.status,headers});
 }catch(err){
  console.warn("INTEGRATED_DESK_ERROR "+String(err?.message||err).slice(0,125));
  return reply({error:"Trading Terminal temporarily unavailable. Retry from the signed-in page."},502);
 }
}

Bun.serve({port:Number(Bun.env.PORT||3000),hostname:"0.0.0.0",fetch:async req=>{
try{
const url=new URL(req.url),path=url.pathname,method=req.method;
if(path==="/health"&&(method==="GET"||method==="POST")){
let jsOK=true;try{new Function(js);}catch(err){jsOK=false;console.log("browser-script-check FAILED "+String(err.message).slice(0,120));}
let binance=0;try{const market=await fetch("https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=30m&limit=5",{signal:AbortSignal.timeout(10000)});binance=market.status;}catch(err){binance=0;}
console.log("portal-ui-feed-check script="+jsOK+" binanceStatus="+binance);
let backendReachable=false,backendStatus=null;try{if(backendToken.length>=32){const r=await fetch(apiOrigin+"/api/status",{headers:{Authorization:"Bearer "+backendToken,Accept:"application/json"},signal:AbortSignal.timeout(12000)});backendStatus=r.status;backendReachable=r.status===200;if(backendReachable){try{const st=await r.json();const tone=st.profiles?.TON;const tf=st.feedStatus?.TON;const bs=Object.entries(st.paper||{});console.log("paper-ledger-totals "+JSON.stringify({books:bs.filter(([c,v])=>!!v).length,openCoins:bs.filter(([c,v])=>!!v?.position).map(([c])=>c),closedTrades:bs.reduce((n,[c,v])=>n+Number(v?.tradeCount||0),0),recentScan:bs.reduce((x,[c,v])=>v?.lastScanAt&&(!x||v.lastScanAt>x)?v.lastScanAt:x,null)}));console.log("paper-backend-audit "+JSON.stringify({version:st.version,coins:st.coins?.length,tonEnabled:tone?.enabled,tonStatus:tf?.status,tonReason:String(tf?.reason||"").slice(0,90),tonOpen:!!st.paper?.TON?.position,scanAt:st.recentScans?.at(-1)?.at,scanErr:st.recentScans?.at(-1)?.errors,open:st.portfolio?.openPositions,closed:st.portfolio?.closedTrades}));}catch(er){console.log("paper-backend-audit parse-error");}}}}catch(err){backendStatus="NETWORK_ERROR";}if(backendReachable){const urls=["/api/paper/BTC","/api/chart?coin=BTC&tf=30m&bars=100"];const checks=await Promise.all(urls.map(async path=>{try{const rs=await fetch(apiOrigin+path,{headers:{Authorization:"Bearer "+backendToken,Accept:"application/json"},signal:AbortSignal.timeout(20000)});const data=rs.ok?await rs.json():{};return {path,status:rs.status,records:path.includes("paper")?(data.ledger?.trades?.length??null):(data.bars?.length??null)};}catch(err){return {path,status:"NETWORK_ERROR"};}}));console.log("portal-data-endpoints "+JSON.stringify(checks));}console.log("portal-backend-check reachable="+backendReachable+" status="+String(backendStatus));return reply({ok:true,app:"BASIT-LIVE-DESK",paperOnly:true,backendConfigured:backendToken.length>=32,backendReachable,backendStatus,loginConfigured:ready,at:new Date().toISOString()});}
if(method==="GET"&&path==="/"){
 if(await isSigned(req))return Response.redirect(url.origin+"/desk/",302);
 return text(html);
}
if(method==="GET"&&path==="/legacy")
 return Response.redirect(url.origin+(await isSigned(req)?"/desk/":"/"),302);
if(method==="GET"&&path==="/app.js")return text(js,"text/javascript; charset=utf-8");
if(method==="GET"&&path==="/style.css")return text(css,"text/css; charset=utf-8");
if(method==="GET"&&path==="/auth/session")return reply({signedIn:await isSigned(req)});
const changing=!["GET","HEAD","OPTIONS"].includes(method);
if(changing){
const origin=req.headers.get("origin");
if(origin&&origin!==url.origin&&origin!=="https://basit-login-dashboard-production.up.railway.app")return reply({error:"Cross-origin request rejected"},403);
if(req.headers.get("X-Basit-UI")!=="1")return reply({error:"Browser request header required"},403);
}
if(path==="/auth/login"&&method==="POST"){
if(!ready)return reply({error:"Login setup is incomplete"},503);
const ip=(req.headers.get("x-forwarded-for")||req.headers.get("cf-connecting-ip")||"unknown").split(",")[0].slice(0,80);
const f=fail.get(ip)||{count:0,until:0};
if(f.until>Date.now())return reply({error:"Too many failed logins. Try again later."},429);
let value;try{const body=await req.text();if(body.length>1000)throw Error();value=JSON.parse(body);}catch{return reply({error:"Invalid login request"},400);}
const ok=value?.username===user&&await verifyPassword(value?.password);
if(!ok){f.count++;f.until=f.count>=5?Date.now()+15*60*1000:0;fail.set(ip,f);return reply({error:"Incorrect username or password"},401);}
fail.delete(ip);
const cookie=await newCookie();
return reply({ok:true},200,{"Set-Cookie":`basit_session=${cookie}; Path=/; Max-Age=28800; HttpOnly; Secure; SameSite=Strict`});
}
if(path==="/auth/logout"&&method==="POST")return reply({ok:true},200,{"Set-Cookie":"basit_session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict"});
if(path==="/desk"||path.startsWith("/desk/"))return professionalDesk(req,url);
if(!path.startsWith("/api/"))return reply({error:"Not found"},404);
if(!(await isSigned(req)))return reply({error:"Session expired. Sign in again."},401);
if(!allowed(method,path))return reply({error:"Not an approved paper-research operation"},403);
if(!backendToken||backendToken.length<32)return reply({error:"Internal paper backend credential unavailable"},503);
const headers={Authorization:"Bearer "+backendToken,Accept:"application/json"};
let body;
if(changing){
body=await req.text();if(body.length>12000)return reply({error:"Request too large"},413);
headers["Content-Type"]="application/json";
}
if(method==="POST"&&path==="/api/research/apply")return reply({error:"Research promotion locked: historical and forward qualification required; existing paper scanner unchanged"},409);
if(method==="PATCH"&&path.startsWith("/api/coins/")&&/^[A-Z0-9]+$/.test(path.slice(11))){
const coin=path.slice(11),r=await fetch(apiOrigin+"/api/paper/"+coin,{headers:{Authorization:"Bearer "+backendToken,Accept:"application/json"},signal:AbortSignal.timeout(12000)});
if(!r.ok)return reply({error:"Cannot verify existing position before changing coin settings"},503);
const d=await r.json();
if((d.ledger??d).position)return reply({error:"Cannot change settings during an open paper trade; preserve existing entry/stop/target"},409);
}
if(method==="PATCH"&&path.startsWith("/api/coins/")&&/^[A-Z0-9]+$/.test(path.slice(11))){
const coin=path.split("/").at(-1);
let changes;try{changes=JSON.parse(body||"{}");}catch{return reply({error:"Invalid settings JSON"},400);}
const editKeys=["enabled","timeframe","strategy","direction","riskPct","maxExposurePct","stopAtr","targetAtr","maxHoldingBars","comment","exitMode","trailTriggerAtr","trailOffsetAtr","beTriggerAtr"];
if(!changes||typeof changes!=="object"||Object.keys(changes).some(k=>!editKeys.includes(k)))return reply({error:"Unsupported coin setting"},400);
const cRes=await fetch(apiOrigin+"/api/status",{headers:{Authorization:"Bearer "+backendToken,Accept:"application/json"},signal:AbortSignal.timeout(15000)});
if(!cRes.ok)return reply({error:"Cannot verify existing coin settings"},503);
const current=(await cRes.json()).profiles?.[coin];
if(!current)return reply({error:"Coin profile not found in live bot"},404);
const merged=Object.fromEntries(editKeys.filter(k=>Object.hasOwn(current,k)).map(k=>[k,current[k]]));
body=JSON.stringify({...merged,...changes});
}
if(method==="GET"&&path.startsWith("/api/chart/")&&/^[A-Z0-9]+$/.test(path.slice(11))){
const coin=path.slice(11),tokenHeaders={Authorization:"Bearer "+backendToken,Accept:"application/json"};
const metaRes=await fetch(apiOrigin+"/api/status",{headers:tokenHeaders,signal:AbortSignal.timeout(15000)});
if(!metaRes.ok)return reply({error:"Cannot read coin profile"},503);
const meta=await metaRes.json(),profile=meta.profiles?.[coin];
if(!profile||!meta.coins?.includes(coin))return reply({error:"Market not configured"},404);
if(!profile.enabled||["TON","XAU","XAG"].includes(coin))return reply({error:"Verified active feed is unavailable for "+coin},400);
const tf=profile.timeframe||"30m",periods={"15m":900000,"30m":1800000,"1h":3600000,"4h":14400000};
const period=periods[tf];if(!period)return reply({error:"Unsupported timeframe"},400);
const before=url.searchParams.get("before");
let end=Date.now();
if(before!=null){end=Number(before);if(!Number.isSafeInteger(end)||end<Date.UTC(2020,0,1)||end>Date.now()+60000)return reply({error:"Invalid chart history date"},400);}
const endTime=Math.floor(end/period)*period-1;
const params=new URLSearchParams({symbol:coin+"USDT",interval:tf,limit:"300",endTime:String(endTime)});
let raw=null,lastFailure="";
for(const base of ["https://data-api.binance.vision/api/v3/klines","https://api.binance.com/api/v3/klines"]){
try{
const rr=await fetch(base+"?"+params,{headers:{Accept:"application/json"},signal:AbortSignal.timeout(15000)});
if(!rr.ok){lastFailure="Exchange HTTP "+rr.status;continue;}
const json=await rr.json();if(!Array.isArray(json)||json.length<10){lastFailure="Insufficient candles";continue;}
raw=json;break;
}catch(err){lastFailure=String(err?.message||err).slice(0,90);}
}
if(!raw)return reply({error:"Binance candle feed unavailable: "+lastFailure},503);
const bars=raw.map(x=>({time:Number(x[0]),open:Number(x[1]),high:Number(x[2]),low:Number(x[3]),close:Number(x[4]),volume:Number(x[5])})).filter(x=>x.time+period<=Date.now());
if(bars.length<10||bars.some((x,i)=>!Number.isFinite(x.close)||x.open<=0||x.low<=0||x.high<x.low||(i>0&&x.time-bars[i-1].time!==period)))return reply({error:"Candle validation failed; chart not shown"},503);
const pr=await fetch(apiOrigin+"/api/paper/"+coin,{headers:tokenHeaders,signal:AbortSignal.timeout(15000)});
if(!pr.ok)return reply({error:"Saved paper ledger unavailable"},502);
const data=await pr.json(),book=data.ledger??data;
return reply({coin,timeframe:tf,bars,trades:(book?.trades||[]).slice(-300),events:(book?.events||[]).slice(-300),position:book?.position??null,historicalChart:before!==null,source:"BINANCE_SPOT_CLOSED_CANDLES_PLUS_SAVED_RAILWAY_PAPER",lastUpdatedAt:new Date().toISOString()});
}
if(method==="GET"&&path==="/api/exit-audit"){
try{return reply(await getExitAudit(url.searchParams.get("refresh")==="1"));}
catch(err){return reply({error:"Paper exit audit unavailable: "+String(err?.message||err).slice(0,110)},503);}
}
if(method==="GET"&&path==="/api/desk"){
const hdr={Authorization:"Bearer "+backendToken,Accept:"application/json"};
const sr=await fetch(apiOrigin+"/api/status",{headers:hdr,signal:AbortSignal.timeout(20000)});
if(!sr.ok)return reply({error:"Underlying paper bot is not reporting status"},503);
const st=await sr.json();if(st.mode!=="PAPER_ONLY"||st.liveOrderIntegration!==false)return reply({error:"Cannot verify PAPER_ONLY backend"},409);
const coins=Array.isArray(st.coins)?st.coins:[],profiles=st.profiles||{};
const books={},errors={};let idx=0;
const worker=async()=>{while(idx<coins.length){const coin=coins[idx++];if(!profiles[coin]?.enabled)continue;
try{const v=await fetch(apiOrigin+"/api/paper/"+coin,{headers:hdr,signal:AbortSignal.timeout(20000)});
if(!v.ok){errors[coin]="Paper ledger HTTP "+v.status;continue;}
const payload=await v.json();books[coin]=payload.ledger??payload;
}catch(er){errors[coin]="Cannot retrieve saved paper ledger: "+String(er?.message||er).slice(0,70);}
}};
await Promise.all(Array.from({length:Math.min(6,coins.length)},worker));
let prices={},priceStatus="UNAVAILABLE",priceTime=null;
for(const feed of ["https://data-api.binance.vision/api/v3/ticker/price","https://api.binance.com/api/v3/ticker/price"]){
try{const rr=await fetch(feed,{signal:AbortSignal.timeout(12000),headers:{Accept:"application/json"}});
if(!rr.ok)continue;const all=await rr.json();if(!Array.isArray(all))continue;
prices=Object.fromEntries(all.filter(x=>x.symbol&&Number.isFinite(Number(x.price))&&Number(x.price)>0).map(x=>[x.symbol,Number(x.price)]));
priceStatus="CURRENT_SPOT_TICKER";priceTime=new Date().toISOString();break;
}catch{}
}
const now=Date.now(),periodMs={"15m":900000,"30m":1800000,"1h":3600000,"4h":14400000};
const rows=[],recentTrades=[],eventAlerts=[];
let initial=0,realized=0,unrealized=0,marked=0,open=0,closed=0,missingMarks=0,exposure=0,stopRisk=0;
for(const coin of coins){
const prof=profiles[coin]||{},book=books[coin]||null,notes=book?.diagnostics||{};
const last=book?.events?.slice().reverse().find(x=>x.type==="CLOSED_BAR_SIGNAL")||null;
const raw=book?.position,dir=raw?(raw.side===1||raw.side==="LONG"?"LONG":raw.side===-1||raw.side==="SHORT"?"SHORT":"UNKNOWN"):null;
const spot=prices[prof.symbol||coin+"USDT"]??null,qty=Number(raw?.qty||0),entry=Number(raw?.entry),side=dir==="LONG"?1:dir==="SHORT"?-1:0;
const floatPnl=raw&&spot!=null&&Number.isFinite(entry)?side*qty*(spot-entry):null;
const hasCap=book&&Number.isFinite(Number(book.capital))&&Number.isFinite(Number(book.realizedEquity));
const base=hasCap?Number(book.capital):null,eq=hasCap?Number(book.realizedEquity):null;
const markedEq=eq==null?null:floatPnl===null&&raw?null:eq+(floatPnl||0);
const pending=book?.pendingSignal===1?"LONG":book?.pendingSignal===-1?"SHORT":null;
const processed=Number(book?.lastProcessedTime),scan=asMillis(book?.lastScanAt||"");
const candle=periodMs[prof.timeframe]||1800000;
const eligible=Number.isFinite(processed)&&processed>0?processed+candle:null;
const age=Number.isFinite(scan)?now-scan:Infinity;
let stage="WAITING",reason="No active confirmed entry setup";
if(!prof.enabled){stage="DISABLED";reason=String(prof.comment||"This market is disabled").slice(0,180);}
else if(errors[coin]){stage="FEED ERROR";reason=errors[coin];}
else if(!book){stage="NO LEDGER";reason="No saved paper ledger exists for this market";}
else if(raw){stage="OPEN";reason="Recorded simulated position; actual saved entry and risk plan";}
else if(!Number.isFinite(scan)){stage="NOT SCANNED";reason="No recorded scan timestamp";}
else if(age>120*60000){stage="SCAN STALE";reason="No saved paper scan within the last 2 hours";}
else if(pending&&eligible!==null&&now<eligible){stage="PENDING";reason=pending+" signal is confirmed, awaiting next eligible candle";}
else if(pending&&eligible!==null&&now-eligible<=90000){stage="ENTRY WINDOW";reason="Next candle has started; execution must be time validated";}
else if(pending){stage="MISSED SIGNAL";reason="Entry window passed; do not invent an earlier fill";}
else{stage="WAITING";reason="Most recent scanned candle has no pending signal";}
const count=book?(Number.isInteger(book.lifetimeTrades)?book.lifetimeTrades:(book.trades?.length||0)):0;
const completed=Array.isArray(book?.trades)?book.trades:[],wins=completed.filter(t=>Number(t.netPnl)>0).length;
const grossWin=completed.reduce((a,t)=>a+Math.max(0,Number(t.netPnl)||0),0);
const grossLoss=completed.reduce((a,t)=>a+Math.max(0,-(Number(t.netPnl)||0)),0);
const sample=completed.length,pf=grossLoss>0?grossWin/grossLoss:null,netClosed=grossWin-grossLoss;
const performance={closedTrades:sample,wins,losses:sample-wins,winRate:sample?100*wins/sample:null,
netClosedPnl:netClosed,profitFactor:pf,sampleWarning:sample<30?"SMALL_SAMPLE":"RESEARCH_ONLY"};
const pos=raw?{side:dir,entry:raw.entry,stop:raw.stop,target:raw.target,qty:raw.qty,entryTime:raw.entryTime,initialStop:raw.initialStop,trailingUpdates:raw.trailingUpdates||0,price:spot,unrealizedPnl:floatPnl}:null;
rows.push({coin,enabled:!!prof.enabled,symbol:prof.symbol||coin+"USDT",strategy:prof.strategy||"",timeframe:prof.timeframe||"",stage,reason,
tradeCount:count,lastScanAt:book?.lastScanAt||null,lastProcessedTime:book?.lastProcessedTime||null,
position:pos,performance,initialCapital:base,realizedEquity:eq,markedEquity:markedEq,unrealizedPnl:floatPnl,
price:spot,priceAt:priceTime,pendingSignal:pending,eligibleAt:eligible?new Date(eligible).toISOString():null,
diagnostics:{recentSignals:notes.recentSignals??null,lastSignalSide:notes.lastSignalSide??last?.side??null,
lastSignalTime:notes.lastSignalTime??last?.time??null,blockers:notes.blockers??null},error:errors[coin]||null});
if(hasCap){initial+=base;realized+=eq;marked+=(markedEq??eq);unrealized+=(floatPnl||0);if(raw&&floatPnl==null)missingMarks++;}
if(raw){open++;if(Number.isFinite(entry)&&entry>0&&Number.isFinite(qty)&&qty>0){exposure+=entry*qty;if(raw.stop!=null&&Number.isFinite(Number(raw.stop)))stopRisk+=Math.abs(entry-Number(raw.stop))*qty;}}closed+=count;

if(raw?.entryTime&&Number.isFinite(asMillis(raw.entryTime))){
eventAlerts.push({id:coin+"|OPEN|"+raw.entryTime+"|"+String(raw.side),kind:"OPEN",coin,at:raw.entryTime,
description:(dir||"POSITION")+" paper entry at "+String(raw.entry)+"; stop "+String(raw.stop??"not recorded"),
source:"SAVED OPEN POSITION"});
}
for(const tr of completed){
if(!Number.isFinite(asMillis(tr.exitTime||"")))continue;
const take=/\bTP\d*\b|TAKE.?PROFIT|TARGET/i.test(String(tr.reason||""));
const outcome=Number(tr.netPnl);
eventAlerts.push({id:coin+"|CLOSE|"+tr.exitTime+"|"+String(tr.entryTime||"")+"|"+String(tr.exitPrice),
kind:"CLOSE",coin,at:tr.exitTime,description:(take?"Take-profit · ":"")+(tr.side||"")+" paper exit at "+String(tr.exitPrice)+" · net "+(Number.isFinite(outcome)?outcome.toFixed(2):"—")+" USDT · "+String(tr.reason||"exit"),source:"SAVED CLOSED TRADE"});
}
for(const ev of (Array.isArray(book?.events)?book.events:[]).slice(-150)){
const rawType=String(ev.type||""),label=(rawType+" "+String(ev.reason||"")).toUpperCase(),at=ev.time||ev.at;
if(!at||!Number.isFinite(asMillis(at)))continue;
let kind=null;
if(/(?:TP\d*|TAKE.?PROFIT|TARGET).{0,32}(?:HIT|FILL|EXIT|CLOSE|REACH)|(?:HIT|FILL|EXIT|CLOSE|REACH).{0,20}(?:TP\d*|TAKE.?PROFIT|TARGET)/.test(label))kind="TP";
else if(/^(?:PAPER_)?(?:OPEN|ENTRY|POSITION_OPEN|TRADE_OPEN)$/.test(rawType.toUpperCase()))kind="OPEN";
else if(/^(?:PAPER_)?(?:CLOSE|CLOSED|EXIT|TRADE_CLOSE|POSITION_CLOSED)$/.test(rawType.toUpperCase()))kind="CLOSE";
else if(/^(?:STOP_TRAILED|TRAILING_STOP_UPDATED|STOP_MOVED)$/.test(rawType.toUpperCase()))kind="TRAIL";
if(!kind)continue;
eventAlerts.push({id:coin+"|EVENT|"+rawType+"|"+at+"|"+String(ev.side||"")+"|"+String(ev.to??"")+"|"+String(ev.reason||""),
kind,coin,at,description:rawType.replaceAll("_"," ")+(ev.to!=null?" · stop "+String(ev.to):"")+(ev.reason?" · "+String(ev.reason):""),
source:"SAVED STRATEGY EVENT"});
}
for(const tr of book?.trades||[])recentTrades.push({coin,timeframe:tr.timeframe||prof.timeframe,side:tr.side,
entryTime:tr.entryTime,exitTime:tr.exitTime,entryPrice:tr.entryPrice,exitPrice:tr.exitPrice,qty:tr.qty,
netPnl:tr.netPnl,reason:tr.reason});
}
const alertFeed=[...new Map(eventAlerts.map(x=>[x.id,x])).values()].filter(x=>asMillis(x.at)<=Date.now()+60000).sort((a,b)=>asMillis(b.at)-asMillis(a.at)).slice(0,80);
recentTrades.sort((a,b)=>asMillis(b.exitTime||0)-asMillis(a.exitTime||0));
return reply({mode:"PAPER_ONLY",source:"SAVED_RAILWAY_LEDGER",asOf:new Date().toISOString(),
priceSource:priceStatus,priceTime,portfolio:{initialCapital:initial,realizedEquity:realized,
unrealizedPnl:unrealized,markedEquity:marked,netPnl:marked-initial,openPositions:open,closedTrades:closed,
missingPriceMarks:missingMarks,grossNotional:exposure,estimatedStopRisk:stopRisk,activeLedgers:rows.filter(x=>x.initialCapital!=null).length,
errors:rows.filter(x=>x.stage==="FEED ERROR").length,
pending:rows.filter(x=>["PENDING","ENTRY WINDOW"].includes(x.stage)).length,
missed:rows.filter(x=>x.stage==="MISSED SIGNAL").length,
stale:rows.filter(x=>x.stage==="SCAN STALE").length},
rows,alerts:alertFeed,recentTrades:recentTrades.slice(0,100)});
}
const upstream=new URL(path+url.search,apiOrigin);
const resp=await fetch(upstream,{method,headers,body,redirect:"error",signal:AbortSignal.timeout(30000)});
const data=await resp.text();
return new Response(data,{status:resp.status,headers:{"Content-Type":resp.headers.get("content-type")||"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff",...(path.includes(".csv")?{"Content-Disposition":"attachment; filename=\"basit-paper-trades.csv\""}:{})}});
}catch(e){console.error("portal request error",String(e?.message||e).slice(0,100));return reply({error:"Temporary connection error; retry the dashboard refresh"},502);}
}});
})();