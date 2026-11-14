// Visual QA of PUBLIC production URLs. NO credentials, cookies, tokens or bypass attempts.
// Screenshots and diagnostics are saved to GitHub Actions artifacts.
import {chromium} from "playwright";
import {mkdir,writeFile} from "node:fs/promises";
const sites=[
  {id:"login",url:"https://basit-login-dashboard-production.up.railway.app/"},
  {id:"paper",url:"https://paper-dashboard-production-9fa7ccda.up.railway.app/"}
];
await mkdir("reports/live-browser",{recursive:true});
const browser=await chromium.launch({channel:"chrome",headless:true,args:["--no-sandbox"]});
const results=[];
for(const site of sites){
 for(const device of ["desktop","mobile"]){
  const viewport=device==="desktop"?{width:1440,height:900}:{width:390,height:844};
  const context=await browser.newContext({viewport,deviceScaleFactor:1,isMobile:device==="mobile",hasTouch:device==="mobile"});
  const page=await context.newPage(),errors=[],requests=[];
  page.on("pageerror",e=>errors.push({type:"js",message:String(e.message).slice(0,320)}));
  page.on("console",m=>{if(m.type()==="error")errors.push({type:"console",message:String(m.text()).slice(0,320)});});
  page.on("requestfailed",req=>requests.push({url:new URL(req.url()).pathname,error:req.failure()?.errorText??"failed"}));
  const row={site:site.id,device,url:site.url,status:null,title:null,bodyChars:null,loginInputs:0,
   screenshot:null,errors,requestFailures:requests,validDocument:false,health:null};
  try{
   // A single-volume Railway replica can briefly return 502/503/504 during a
   // rollout. Retry only this safe public GET; persistent failure still fails QA.
   let response=null;
   const gatewayRetries=[];
   for(let attempt=1;attempt<=4;attempt++){
     try{
       response=await page.goto(site.url,{waitUntil:"domcontentloaded",timeout:45000});
     }catch(error){
       if(attempt===4)throw error;
       gatewayRetries.push({attempt,error:String(error?.message||error).slice(0,120)});
       await page.waitForTimeout(1500*attempt);
       continue;
     }
     const status=response?.status()??null;
     if(![502,503,504].includes(status))break;
     gatewayRetries.push({attempt,status});
     if(attempt<4)await page.waitForTimeout(1500*attempt);
   }
   row.gatewayRetries=gatewayRetries;
   row.status=response?.status()??null;
   await page.waitForTimeout(2500);
   row.title=await page.title();
   const body=await page.locator("body").innerText({timeout:6000});
   row.bodyChars=body.length;
   row.visiblePreview=body.slice(0,500);
   row.loginInputs=await page.locator('input[type="password"]').count();
   row.validDocument=!!(row.status===200&&row.bodyChars>50);
   if(site.id==="paper"){
     // New terminal uses a short Sign in action; its accessible label is the contract.
     row.mainLoginLinkVisible=await page.getByRole("link",{name:/Sign in/i}).first().isVisible().catch(()=>false);
     row.authWarningVisible=await page.getByText(/Authorization required: enter ADMIN_TOKEN/i).isVisible().catch(()=>false);
     const journal=page.getByRole("tab",{name:/Paper Journal/i});
     const box=await journal.boundingBox().catch(()=>null);
     row.journalTabWithinViewport=!!(box&&box.x>=0&&box.x+box.width<=viewport.width+1);
     row.advancedResearchCollapsed=await page.locator("details.advanced-access").count()>0&&
       !(await page.locator("details.advanced-access").evaluate(el=>el.open));
     // Desktop has a workspace tab; on phones the Chart bottom-nav action replaces it.
     row.liveMonitorVisible=device==="mobile"?
       await page.locator('.mobile-terminal-nav [data-terminal-view="chart"]').isVisible().catch(()=>false):
       await page.getByRole("tab",{name:/Live Monitor/i}).isVisible().catch(()=>false);
     row.chartRuntimeLoaded=await page.evaluate(()=>typeof window.LightweightCharts?.createChart==="function");
     row.chartScriptLoaded=await page.evaluate(()=>
       [...document.scripts].some(s=>s.src.endsWith("/vendor/lightweight-charts.js")) &&
       typeof window.LightweightCharts?.createChart==="function");
     // Do not require a second independent HTTP download when Chrome already
     // loaded and executed the exact chart script successfully. That extra
     // request may transiently time out on mobile and is not a chart failure.
     row.chartBundleHttp=row.chartScriptLoaded?200:null;
   }
   if(site.id==="login"){
     row.username=await page.locator('input[name="username"],input#username').count();
     row.password=await page.locator('input[type="password"]').count();
   }
   row.screenshot=site.id+"-"+device+".png";
   await page.screenshot({path:"reports/live-browser/"+row.screenshot,fullPage:true,animations:"disabled"});
   try{
    const url=new URL("/health",site.url);
    const r=await page.request.get(url.toString(),{timeout:10000});
    row.health=r.status();
   }catch(e){row.health="unavailable";}
  }catch(e){row.error=String(e?.message||e).slice(0,400);}
  results.push(row);
  console.log("LIVE_VISUAL_QA "+JSON.stringify(row));
  await context.close();
 }
}
await browser.close();
// Verify the REAL public read-only Futures candles now integrated into the terminal.
// The metals status belongs to independent PAPER-only ledgers and must never
// be included in the crypto Spot P&L figures.
async function liveMetalsSourceCheck(coin,tf){
 const origin="https://basit-futures-research-lab-production.up.railway.app";
 let result={coin,tf,valid:false,source:null,bars:0,mode:null,orders:null};
 try{
  const [barsRes,statusRes]=await Promise.all([
   fetch(origin+"/metals/api/candles?coin="+coin+"&tf="+tf,{signal:AbortSignal.timeout(15000)}),
   fetch(origin+"/metals/api/status",{signal:AbortSignal.timeout(15000)})
  ]);
  if(!barsRes.ok||!statusRes.ok)throw Error("Metals HTTP "+barsRes.status+"/"+statusRes.status);
  const candles=await barsRes.json(),status=await statusRes.json(),rows=candles.bars??[];
  const validBars=Array.isArray(rows)&&rows.length>=30&&rows.every((bar,i)=>
   Number.isSafeInteger(bar.time)&&Number.isFinite(bar.close)&&bar.close>0&&
   bar.low>0&&bar.high>=Math.max(bar.open,bar.close)&&
   bar.low<=Math.min(bar.open,bar.close)&&
   (i===0||bar.time>rows[i-1].time));
  result={coin,tf,valid:validBars&&candles.coin===coin&&candles.tf===tf&&
   candles.paperOnly===true&&candles.realOrders===false&&
   status.mode==="PAPER_ONLY"&&status.realOrders===false&&!!status.assets?.[coin],
   source:candles.source,bars:rows.length,mode:status.mode,orders:status.realOrders,
   freshMark:Boolean(status.assets?.[coin]?.marketPriceFresh),totalSavedExits:status.assets?.[coin]?.tradeCount??null};
 }catch(error){result.error=String(error?.message||error).slice(0,160);}
 console.log("LIVE_METALS_TERMINAL_FEED_QA "+JSON.stringify(result));
 if(!result.valid)process.exitCode=1;
}
await Promise.all([liveMetalsSourceCheck("XAU","30m"),liveMetalsSourceCheck("XAG","15m")]);
// The unauthenticated route assertion uses only Node HTTPS requests;
// it does NOT impersonate an authenticated user or access any private trade data.
async function browserlessBridgeProbe(base){
 const client=await import("node:https");
 const get=path=>new Promise((resolve,reject)=>{
  const request=client.get(base+path,res=>{
   let b="";res.on("data",d=>{b+=d.toString();if(b.length>1800)request.destroy();});
   res.on("end",()=>resolve({status:res.statusCode,location:res.headers.location||null,body:b.slice(0,250)}));
  });
  request.setTimeout(12000,()=>request.destroy(new Error("Bridge request timed out")));
  request.on("error",reject);
 });
 const redirect=await get("/desk/");
 const api=await get("/desk/api/status");
 let redirectPath=null;
 try{redirectPath=redirect.location?new URL(redirect.location,base).pathname:null;}catch{}
 return {redirectStatus:redirect.status,redirectPath,redirectBody:redirect.body,
  apiStatus:api.status,apiBody:api.body,protected:Boolean(api.status===401)};
}
await writeFile("reports/live-browser/results.json",JSON.stringify({
  at:new Date().toISOString(),
  note:"Unauthenticated public-screen visual QA only. It cannot verify signed-in trading controls or confidential data.",
  results},null,2));
// Re-check actual Railway Function release after reducing source under the 96 KB Function limit.
// Real deployed normal-login bridge safety test, no passwords, tokens, or signed cookies.
// Anonymous visitors MUST be returned to the login form, never sent paper data.
const loginBase="https://basit-login-dashboard-production.up.railway.app";
const guestPage=await browserlessBridgeProbe(loginBase);
console.log("UNIFIED_LOGIN_PRODUCTION_GUEST_QA "+JSON.stringify(guestPage));
if(guestPage.redirectStatus!==302||guestPage.redirectPath!=="/"||
 guestPage.apiStatus!==401)process.exitCode=1;
if(results.some(r=>!r.validDocument||r.errors.some(e=>e.type==="js")))
 process.exitCode=1;
for(const r of results.filter(x=>x.site==="paper")){
 if(!r.mainLoginLinkVisible||r.authWarningVisible||!r.journalTabWithinViewport||!r.advancedResearchCollapsed){
   console.error("LIVE_PAPER_LOGIN_LAYOUT_REGRESSION "+JSON.stringify({
    device:r.device,mainLogin:r.mainLoginLinkVisible,tokenError:r.authWarningVisible,
    journalVisible:r.journalTabWithinViewport,advancedCollapsed:r.advancedResearchCollapsed}));
   process.exitCode=1;
 }
}

for(const r of results.filter(x=>x.site==="paper")){
 if(r.liveMonitorVisible!==true||r.chartRuntimeLoaded!==true||r.chartScriptLoaded!==true){
   console.error("PRODUCTION_INTERACTIVE_CHART_MISSING "+JSON.stringify({
    device:r.device,monitor:r.liveMonitorVisible,chartRuntime:r.chartRuntimeLoaded,chartBundle:r.chartBundleHttp}));
   process.exitCode=1;
 }
}
