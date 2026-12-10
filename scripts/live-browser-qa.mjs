// Public production QA for the current single-service V4 Terminal.
// No credentials, cookies, tokens, login submissions, or private data are used.
import {chromium} from "playwright";
import {mkdir,writeFile} from "node:fs/promises";

const base=new URL((process.env.TRADING_PAPER_BASE_URL||
  "https://paper-dashboard-production-38bafbd3.up.railway.app").replace(/\/+$/,"")+"/");
const target=new URL("/",base);
const verifyProductionLeverage=process.env.GITHUB_EVENT_NAME==="push";
await mkdir("reports/live-browser",{recursive:true});
const browser=await chromium.launch({channel:"chrome",headless:true,args:["--no-sandbox"]});
const results=[];
try{
 for(const device of ["desktop","mobile"]){
  const viewport=device==="desktop"?{width:1440,height:900}:{width:390,height:844};
  const context=await browser.newContext({
   viewport,deviceScaleFactor:1,isMobile:device==="mobile",
   hasTouch:device==="mobile"
  });
  const page=await context.newPage(),errors=[],requests=[];
  page.on("pageerror",e=>errors.push({type:"js",message:String(e.message).slice(0,320)}));
  page.on("console",m=>{if(m.type()==="error")errors.push({type:"console",message:String(m.text()).slice(0,320)});});
  page.on("requestfailed",req=>requests.push({
   url:new URL(req.url()).pathname,error:req.failure()?.errorText??"failed"
  }));
  const row={
   site:"paper-dashboard",device,url:target.href,status:null,title:null,
   errors,requestFailures:requests,privateApiRequests:[],validDocument:false,
   healthStatus:null,apiStatus:null,screenshot:null
  };
  try{
   page.on("request",req=>{
    const path=new URL(req.url()).pathname;
    if(path.startsWith("/api/"))row.privateApiRequests.push(path);
   });
   let response=null;
   const gatewayRetries=[];
   for(let attempt=1;attempt<=4;attempt++){
    try{
     response=await page.goto(target.href,{waitUntil:"domcontentloaded",timeout:45000});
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
   await page.waitForTimeout(1800);
   row.title=await page.title();
   row.bodyText=(await page.locator("body").innerText({timeout:6000})).slice(0,700);
   row.validDocument=row.status===200&&row.title.includes("V4 Active Strategy");

   row.signInNoticeVisible=await page.locator("#v4AuthNotice").isVisible().catch(()=>false);
   row.signInFormVisible=await page.locator("#v4LocalSignIn").isVisible().catch(()=>false);
   row.passwordInputCount=await page.locator("#v4LoginKey[type=password]").count();
   row.loginKeyMinLength=await page.locator("#v4LoginKey").getAttribute("minlength").catch(()=>null);
   row.logoutHidden=await page.locator("#logout").evaluate(el=>el.hidden).catch(()=>false);
   row.paperOnlyLabel=await page.getByText(/PAPER ONLY · NO REAL ORDERS/i).isVisible().catch(()=>false);

   row.signedOutOpenMetric=await page.locator("#totalOpen").textContent().catch(()=>"MISSING");
   row.signedOutPositionMetric=await page.locator("#positionsCount").textContent().catch(()=>"MISSING");
   row.signedOutPositions=await page.locator("#positionCards").innerText().catch(()=>"MISSING");
   row.signedOutHistory=await page.locator("#coinHistory").innerText().catch(()=>"MISSING");
   row.signedOutDesk=await page.locator("#deskAllTotals").innerText().catch(()=>"MISSING");

   row.mobileMediaQuery=await page.evaluate(()=>matchMedia("(max-width:760px)").matches);
   row.horizontalOverflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2);
   row.chartContainerVisible=await page.locator("#candleChart").isVisible().catch(()=>false);
   row.chartRuntimeLoaded=await page.evaluate(()=>typeof window.LightweightCharts?.createChart==="function");
   row.chartScriptPresent=await page.evaluate(()=>[...document.scripts].some(s=>s.src.endsWith("/vendor/lightweight-charts.js")));
   row.oldClassicTabsAbsent=(await page.getByRole("tab",{name:/Paper Journal|Live Monitor/i}).count())===0;

   const healthResponse=await page.request.get(new URL("/health",base).href,{timeout:12000});
   row.healthStatus=healthResponse.status();
   const health=healthResponse.ok()?await healthResponse.json():null;
   row.healthPaperOnly=health?.paperOnly===true;
   row.healthAutoScan=health?.autoPaperScan===true;
   row.activeStrategy=health?.activeStrategy??null;

   // Private overview must reject anonymous requests, returning no ledger.
   const apiResponse=await page.request.get(new URL("/api/paper/v4/overview",base).href,{timeout:12000});
   row.apiStatus=apiResponse.status();
   const apiBody=await apiResponse.text();
   row.apiRejectsGuest=row.apiStatus===401&&apiBody.includes("Authorization required");

   row.screenshot="paper-"+device+".png";
   await page.screenshot({
    path:"reports/live-browser/"+row.screenshot,fullPage:true,animations:"disabled"
   });

   if(verifyProductionLeverage){
    const leverageResponse=await page.goto(new URL("/leverage",base).href,
     {waitUntil:"domcontentloaded",timeout:25000});
    await page.waitForTimeout(500);
    row.leveragePageStatus=leverageResponse?.status()??null;
    row.leveragePageTitle=await page.title();
    row.leverageAuthGate=await page.locator("#authGate").isVisible().catch(()=>false);
    row.leverageAppHidden=await page.locator("#tradingApp").evaluate(el=>el.hidden).catch(()=>false);
    row.leverageTokenInputCount=await page.locator("#adminToken[type=password]").count();
    row.leverageAssets={};
    for(const path of ["/leverage.js","/leverage.css"]){
     const asset=await page.request.get(new URL(path,base).href,{timeout:10000});
     row.leverageAssets[path]=asset.status();
    }
    const leverageApi=await page.request.get(new URL("/api/paper/v4/leverage",base).href,{timeout:10000});
    row.leverageAnonymousApiStatus=leverageApi.status();
    row.leverageAnonymousApiRejected=row.leverageAnonymousApiStatus===401;
    row.leverageHorizontalOverflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2);
    row.leverageScreenshot="leverage-guest-"+device+".png";
    await page.screenshot({path:"reports/live-browser/"+row.leverageScreenshot,
     fullPage:true,animations:"disabled"});
   }else row.leveragePageSkippedUntilMainDeploy=true;
  }catch(error){
   row.error=String(error?.message||error).slice(0,400);
  }
  results.push(row);
  console.log("LIVE_VISUAL_QA "+JSON.stringify(row));
  await context.close();
 }
}finally{
 await browser.close();
}

await writeFile("reports/live-browser/results.json",JSON.stringify({
 at:new Date().toISOString(),
 baseUrl:base.href,
 note:"Public guest-screen QA only. No credentials are entered and no private trading data is read.",
 results
},null,2));

for(const r of results){
 const failures=[];
 if(!r.validDocument)failures.push("public page did not return the current V4 document");
 if(!r.signInNoticeVisible||!r.signInFormVisible||r.passwordInputCount!==1||r.loginKeyMinLength!=="32")failures.push("secure local sign-in form mismatch");
 if(!r.logoutHidden||!r.paperOnlyLabel)failures.push("guest/private or paper-only UI mismatch");
 if(r.signedOutOpenMetric!=="SIGN IN TO VIEW"||r.signedOutPositionMetric!=="SIGN IN TO VIEW")failures.push("guest metrics exposed or display zero instead of private");
 if(!/Sign in to view saved V4 positions/.test(r.signedOutPositions))failures.push("guest positions placeholder mismatch");
 if(!/Sign in to view saved V4 exits/.test(r.signedOutHistory))failures.push("guest history placeholder mismatch");
 if(!/Sign in to view totals/.test(r.signedOutDesk))failures.push("guest desk totals placeholder mismatch");
 if(r.healthStatus!==200||!r.healthPaperOnly||!r.healthAutoScan||r.activeStrategy!=="V4_REGIME_PULLBACK_SWEEP_30M")failures.push("public paper-only health check failed");
 if(r.apiStatus!==401||!r.apiRejectsGuest)failures.push("anonymous private API was not rejected");
 if(r.privateApiRequests.length!==0)failures.push("guest page attempted protected API requests");
 if(r.device==="mobile"&&!r.mobileMediaQuery)failures.push("mobile breakpoint not active");
 if(r.horizontalOverflow)failures.push("horizontal page overflow");
 if(!r.chartContainerVisible||!r.chartRuntimeLoaded||!r.chartScriptPresent)failures.push("self-hosted chart shell/runtime missing");
 if(verifyProductionLeverage){
  if(r.leveragePageStatus!==200||!r.leveragePageTitle?.includes("Leverage Trading")||
      !r.leverageAuthGate||!r.leverageAppHidden||r.leverageTokenInputCount!==1)
   failures.push("dedicated leverage page guest/auth shell mismatch");
  if(r.leverageAssets?.["/leverage.js"]!==200||r.leverageAssets?.["/leverage.css"]!==200)
   failures.push("dedicated leverage page assets missing");
  if(r.leverageAnonymousApiStatus!==401||!r.leverageAnonymousApiRejected)
   failures.push("anonymous leverage API was not rejected");
  if(r.leverageHorizontalOverflow)failures.push("leverage page horizontal overflow");
  }
 if(!r.oldClassicTabsAbsent)failures.push("retired classic tabs are visible");
 if(r.errors.some(e=>e.type==="js"))failures.push("browser JavaScript exception");
 if(failures.length){
  console.error("V4_PUBLIC_GUEST_UX_REGRESSION "+JSON.stringify({device:r.device,failures}));
  process.exitCode=1;
 }
}
