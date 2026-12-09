// Exercise the exact browser path used by the signed Trading OS bridge.
// Test fixtures emulate server-verified session/API responses; NO passwords or tokens.
// Actual portal deployment requires Railway member approval.
import {spawn} from "node:child_process";
import {chromium} from "playwright";
import {mkdtemp,rm,mkdir,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";

const dir=await mkdtemp(join(tmpdir(),"basit-session-qa-"));
const port=45900+Math.floor(Math.random()*400),base="http://127.0.0.1:"+port;
const server=spawn(process.execPath,["src/server.js"],{cwd:process.cwd(),env:{
 ...process.env,NODE_ENV:"development",DATA_DIR:dir,PORT:String(port),
 AUTO_PAPER_SCAN:"false",PAPER_SPOT_QUOTE_OBSERVER:"false"
},stdio:["ignore","pipe","pipe"]});
let stderr="";server.stderr.on("data",b=>stderr+=String(b).slice(0,1000));
let browser;
const results=[];
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
try{
 let ok=false;for(let i=0;i<60;i++){
  try{const r=await fetch(base+"/health");if(r.ok){ok=true;break;}}catch{}
  await sleep(200);
 }
 if(!ok)throw Error("Local backend not started: "+stderr.slice(-1200));
 browser=await chromium.launch({channel:"chrome",headless:true,args:["--no-sandbox"]});
 for(const mobile of [false,true]){
  const device=mobile?"mobile":"desktop",viewport=mobile?{width:390,height:844}:{width:1440,height:900};
  const ctx=await browser.newContext({viewport,isMobile:mobile,hasTouch:mobile,deviceScaleFactor:1});
  const page=await ctx.newPage(),errors=[],bridgeCalls=[],missingDeskAssets=[];
  // Fail on actual missing signed-session scripts; don't silently fall back
  // to incomplete original trade-history rendering.
  page.on("response",r=>{
   const path=new URL(r.url()).pathname;
   if(path.startsWith("/desk/")&&!path.startsWith("/desk/api/")&&r.status()>=400)
    missingDeskAssets.push({path,status:r.status()});
  });
  page.on("pageerror",e=>errors.push(String(e.message)));
  page.on("console",m=>{if(m.type()==="error")errors.push(m.text().slice(0,200));});
  await page.route("**/desk/**",async route=>{
   const url=new URL(route.request().url()),path=url.pathname;
   const staticPaths=new Set(["/style.css","/app.js","/trading-chart.js",
   "/coin-ledger.js","/vendor/lightweight-charts.js"]);
  if(path==="/desk/"){
   const r=await page.request.get(base+"/");let html=await r.text();
   // Exact production-style asset rewrite. Relative paths previously 404.
   for(const p of staticPaths)html=html.replaceAll('="'+p+'"','="/desk'+p+'"');
   return route.fulfill({status:200,contentType:"text/html",body:html});
  }
  if(staticPaths.has(path.slice("/desk".length))){
   const r=await page.request.get(base+path.slice("/desk".length));
   return route.fulfill({status:r.status(),contentType:r.headers()["content-type"]??"text/plain",body:await r.body()});
  }
  if(!path.startsWith("/desk/api/"))return route.fulfill({status:404,body:"Unknown desk static asset"});
  bridgeCalls.push({path,hasSessionHeader:route.request().headers()["x-basit-ui"]==="1"});
   if(!bridgeCalls.at(-1).hasSessionHeader)throw Error("Session action header not used for "+path);
   if(path==="/desk/api/chart"){
    const coin=url.searchParams.get("coin"),tf=url.searchParams.get("tf")??"5m";
    const sec={"1m":60,"5m":300,"15m":900,"30m":1800,"1h":3600,"4h":14400,"1d":86400}[tf]??300;
    const last=Math.floor(Date.now()/1000/sec)*sec;
    const candles=Array.from({length:320},(_,i)=>({time:last-(319-i)*sec,
     open:100,high:101,low:99,close:100.1,volume:10,provisional:i===319}));
    return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({
     mode:"PAPER_ONLY_INTERACTIVE_CANDLE_CHART",coin,timeframe:tf,engine:url.searchParams.get("engine")??"both",
     candles,trades:[],positions:[],markers:[],unplacedMarkers:0})});
   }
   if(path==="/desk/api/paper/live-ticker"){
    return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({
     mode:"PAPER_ONLY_LIVE_SNAPSHOT",liveOrders:false,at:new Date().toISOString(),
     systemAudit:{mode:"READ_ONLY_PAPER_SYSTEM_AUDIT",open:0,baselineOpen:0,challengerOpen:0,
      sides:{long:0,short:0},challengerClosed:{count:0,wins:0,losses:0,netPnl:0},positions:[],latestExits:[],warnings:[]},
     paperMarks:{at:new Date().toISOString(),overallOpen:0,positions:[],
      byEngine:{baseline:{openCount:0,markedCount:0,unmarkedCount:0,netForMarkedOnlyUSDT:null},
       challenger:{openCount:0,markedCount:0,unmarkedCount:0,netForMarkedOnlyUSDT:null}}},
     pendingEntryGates:[],stopGateAudit:{openPositions:0,quoteUncertain:0,blockedTouchCount:0}})});
   }
   // The /desk integration test validates session forwarding and the UI bridge,
   // not live metals-provider availability. Keep this optional panel deterministic
   // and unavailable rather than invoking the external Futures research service.
   if(path==="/desk/api/markets/metals"){
    return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({
     mode:"READ_ONLY_SEPARATE_METALS_TERMINAL",realOrders:false,metals:{}})});
   }
   // Forward the original browser request so its signed-session cookie and
   // X-BASIT-UI action header reach the local authenticated API unchanged.
   // Avoid proxying through page.request here: its response body can be
   // disposed by Playwright before route.fulfill consumes it.
   return route.continue({url:base+path.slice("/desk".length)+url.search});
  });
  await page.goto(base+"/desk/",{waitUntil:"domcontentloaded",timeout:25000});
  await page.waitForFunction(()=>document.querySelector(".portal-session-label")?.textContent.includes("SIGNED IN"),null,{timeout:12000});
  await page.waitForTimeout(2500);
  const debug=await page.evaluate(()=>({
    serverState:document.getElementById("serverState")?.textContent,
    monitorStatus:document.getElementById("monitorStatus")?.textContent,
    pageUrl:location.pathname,
    signedUI:document.querySelector(".portal-session-label")?.textContent,
    chart:window.BasitTradeChart?.getStatus(),
    toast:document.getElementById("toast")?.textContent,
    accessBanner:document.getElementById("authHelp")?.textContent,
  }));
  console.log("SAME_LOGIN_DEBUG "+JSON.stringify({device,debug,errors,
    bridge:bridgeCalls.slice(-12),serverLog:stderr.slice(-500)}));
  await page.waitForFunction(()=>document.getElementById("serverState")?.textContent==="CONNECTED",null,{timeout:7000});
  await page.waitForFunction(()=>typeof window.BasitCoinLedger?.getStatus==="function",null,{timeout:9000});
  const controls=await page.evaluate(()=>({
   mainTab:document.querySelector(".tab.active")?.textContent,
   tokenHidden:!document.querySelector(".advanced-access")||getComputedStyle(document.querySelector(".advanced-access")).display==="none",
   classic:document.querySelector(".portal-link")?.getAttribute("href"),
   signOut:[...document.querySelectorAll("button")].some(x=>x.textContent==="Sign out"),
   chart:typeof window.BasitTradeChart?.getStatus==="function",
   savedCoinLedger:typeof window.BasitCoinLedger?.getStatus==="function",
   coinLedgerScript:document.querySelector('script[src*="coin-ledger.js"]')?.getAttribute("src")??null,
   monitor:document.getElementById("monitorStatus")?.textContent,
   chartStatus:window.BasitTradeChart?.getStatus()
  }));
  if(!controls.tokenHidden||controls.classic||!controls.signOut||!controls.chart||
    !controls.savedCoinLedger||controls.coinLedgerScript!=="/desk/coin-ledger.js")
   throw Error("Portal session UX mismatch "+JSON.stringify(controls));
  if(!bridgeCalls.some(c=>c.path==="/desk/api/status"))
   throw Error("Protected new desk must use same-login API base");
  if(errors.length||missingDeskAssets.length)throw Error("Signed /desk browser errors "+
    JSON.stringify({errors,missingDeskAssets}).slice(0,650));
  await mkdir("reports/live-browser",{recursive:true});
  await page.screenshot({path:"reports/live-browser/same-login-"+device+".png",fullPage:true,animations:"disabled"});
  const row={device,...controls,proxyRequests:bridgeCalls.length,errors,
    missingDeskAssets,source:"LOCAL_SESSION_BRIDGE_FIXTURE_NOT_LIVE_PORTAL"};
  results.push(row);console.log("SAME_LOGIN_CHROME_QA "+JSON.stringify(row));
  await ctx.close();
 }
 await writeFile("reports/live-browser/same-login-results.json",JSON.stringify(results,null,2));
}finally{
 if(browser)await browser.close().catch(()=>{});
 server.kill("SIGTERM");await rm(dir,{recursive:true,force:true}).catch(()=>{});
}
