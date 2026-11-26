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
     // Since 24-Nov cutover there is ONE V4-only Terminal, no Classic
     // journal tabs, and guests must sign in before any private API request.
     row.mainLoginLinkVisible=await page.getByRole("link",{name:/Sign in to Trading OS/i}).isVisible().catch(()=>false);
     row.v4GuestNoticeVisible=await page.locator("#v4AuthNotice").isVisible().catch(()=>false);
     row.signedOutOpenMetric=await page.locator("#totalOpen").innerText().catch(()=>"MISSING");
     row.signedOutPositionMetric=await page.locator("#positionsCount").innerText().catch(()=>"MISSING");
     row.signedOutPositionMessage=await page.locator("#positionCards").innerText().catch(()=>"MISSING");
     row.signedOutHistoryMessage=await page.locator("#coinHistory").innerText().catch(()=>"MISSING");
     row.mobileMediaQuery=await page.evaluate(()=>matchMedia("(max-width:760px)").matches);
     row.horizontalOverflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2);
     row.authWarningVisible=await page.getByText(/Authorization required: enter ADMIN_TOKEN/i).isVisible().catch(()=>false);
     row.oldClassicTabsAbsent=(await page.getByRole("tab",{name:/Paper Journal|Live Monitor/i}).count())===0;
     row.advancedResearchCollapsed=await page.locator("details.access").count()===1&&
       !(await page.locator("details.access").evaluate(el=>el.open));
     // The chart container and self-hosted TradingView bundle must be present
     // on both desktop/mobile. Candles are protected until login.
     row.v4ChartContainerVisible=await page.locator("#candleChart").isVisible().catch(()=>false);
     row.v4PaperLabelVisible=await page.getByText(/PAPER ONLY · NO REAL ORDERS/i).isVisible().catch(()=>false);
     row.chartRuntimeLoaded=await page.evaluate(()=>typeof window.LightweightCharts?.createChart==="function");
     row.chartScriptLoaded=await page.evaluate(()=>
       [...document.scripts].some(s=>s.src.endsWith("/vendor/lightweight-charts.js")) &&
       typeof window.LightweightCharts?.createChart==="function");
     row.chartBundleHttp=row.chartScriptLoaded?200:null;
     row.guest401Responses=errors.filter(x=>x.type==="console"&&/status of 401/.test(x.message)).length;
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
 if(!r.mainLoginLinkVisible||!r.v4GuestNoticeVisible||r.authWarningVisible||
   !r.oldClassicTabsAbsent||!r.advancedResearchCollapsed||
   !r.v4PaperLabelVisible||r.guest401Responses!==0||
   r.signedOutOpenMetric!=="SIGN IN TO VIEW"||
   r.signedOutPositionMetric!=="SIGN IN TO VIEW"||
   !/Sign in to view saved V4 positions/.test(r.signedOutPositionMessage)||
   !/Sign in to view saved V4 exits/.test(r.signedOutHistoryMessage)){
   console.error("V4_PUBLIC_GUEST_UX_REGRESSION "+JSON.stringify({
    device:r.device,signIn:r.mainLoginLinkVisible,
    guestBanner:r.v4GuestNoticeVisible,
    tokenError:r.authWarningVisible,
    oldClassicTabsAbsent:r.oldClassicTabsAbsent,
    researchCollapsed:r.advancedResearchCollapsed,
    guestUnauthorizedCalls:r.guest401Responses,
    guestOpenMetric:r.signedOutOpenMetric,
    guestPositionMetric:r.signedOutPositionMetric,
    guestPositionMessage:r.signedOutPositionMessage,
    guestHistoryMessage:r.signedOutHistoryMessage}));
   process.exitCode=1;
 }
}
for(const r of results.filter(x=>x.site==="paper")){
 if((r.device==="mobile"&&!r.mobileMediaQuery)||r.horizontalOverflow){
  console.error("V4_RESPONSIVE_LAYOUT_REGRESSION "+JSON.stringify({
   device:r.device,atMobileBreakpoint:r.mobileMediaQuery,
   horizontalOverflow:r.horizontalOverflow}));
  process.exitCode=1;
 }
}
for(const r of results.filter(x=>x.site==="paper")){
 // Guest chart can never show private saved fills. Confirm only the public
 // chart WORKSPACE and runtime load; signed-in chart data needs separate QA.
 if(r.v4ChartContainerVisible!==true||r.chartRuntimeLoaded!==true||
   r.chartScriptLoaded!==true){
   console.error("V4_PUBLIC_CHART_SHELL_MISSING "+JSON.stringify({
    device:r.device,chartShell:r.v4ChartContainerVisible,
    chartRuntime:r.chartRuntimeLoaded,bundle:r.chartBundleHttp}));
   process.exitCode=1;
 }
}
