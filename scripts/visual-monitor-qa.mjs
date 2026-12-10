// Browser QA for the actual PR UI with deterministic mocked PAPER ONLY API data.
// Runs a local development server, never connects to a broker, never uses credentials.
import {spawn} from "node:child_process";
import {mkdtemp,mkdir,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {chromium} from "playwright";
import {COINS,NON_BINANCE} from "../src/config.js";
import {buildCoinHistory} from "../src/coin-terminal-history.js";
import {paperCoinCoverageRow,paperCoinCoverageReport} from "../src/coin-coverage.js";
const dir=await mkdtemp(join(tmpdir(),"basit-ui-chart-"));
const port=43800+Math.floor(Math.random()*500),origin="http://127.0.0.1:"+port;
const server=spawn(process.execPath,["src/server.js"],{cwd:process.cwd(),
 env:{...process.env,NODE_ENV:"development",DATA_DIR:dir,PORT:String(port),AUTO_PAPER_SCAN:"false",PAPER_SPOT_QUOTE_OBSERVER:"false"},
 stdio:["ignore","pipe","pipe"]});
let output="";
for(const x of [server.stdout,server.stderr])x.on("data",chunk=>output+=String(chunk).slice(0,1000));
async function ready(){
 for(let i=0;i<60;i++){
  try{const r=await fetch(origin+"/health");if(r.ok)return;}
  catch{}
  await new Promise(r=>setTimeout(r,200));
 }
 throw Error("Development UI server did not start: "+output.slice(-1400));
}
const now=Date.now(),allowed={"1m":60,"5m":300,"15m":900,"30m":1800,"1h":3600,"4h":14400,"1d":86400};
function chartData(url){
 const coin=url.searchParams.get("coin"),tf=url.searchParams.get("tf")||"5m",engine=url.searchParams.get("engine")||"both",dur=allowed[tf]??300;
 const requestedEnd=Number(url.searchParams.get("before"));
 const last=url.searchParams.has("before")&&Number.isFinite(requestedEnd)&&requestedEnd>0?
   Math.floor(requestedEnd/1000/dur)*dur:Math.floor(Date.now()/1000/dur)*dur;
 const candles=Array.from({length:320},(_,i)=>{
  // Repeated genuine-looking swing geometry so the browser can verify BSL
  // and SSL overlays. Synthetic test prices NEVER enter production ledgers.
  const value=100+Math.sin(i/7.5)*1.35+Math.sin(i/17)*.24,
   open=value,close=value+(i%3===0?.12:-.07);
  return {time:last-(319-i)*dur,open,high:Math.max(open,close)+.11,
   low:Math.min(open,close)-.1,close,volume:10+i,provisional:i===319};
 });
 const at=candles[300].time,atClose=candles[313].time;
 const isEth=coin==="ETH",isDisabled=coin==="TON",
  isDedicated=coin==="SUI"||coin==="NIGHT",
  isEmpty=isDisabled||isDedicated||coin==="XAG",
  recordEngine=isEth?"challenger":"baseline",
  visible=!isEmpty&&(engine==="both"||engine===recordEngine);
 const one={engine:recordEngine,coin,side:isEth?"SHORT":"LONG",
  entryAt:at*1000+15000,entryPrice:107.1,
  stop:isEth?109:105,target:isEth?105:109,
  targetActive:true,trailArmed:false,exitMode:"fixed"};
 const trade={engine:recordEngine,coin,side:isEth?"SHORT":"LONG",
  entryAt:at*1000+15000,exitAt:atClose*1000+10000,
  entryPrice:107,exitPrice:isEth?108:108,
  netPnl:isEth?-3.12:0.7,reason:isEth?"STOP_TOUCH":"TARGET_TOUCH",
  source:"BINANCE_SPOT_BEST_BID_ASK"};
 return {mode:"PAPER_ONLY_INTERACTIVE_CANDLE_CHART",coin,timeframe:tf,engine,
  bars:320,source:"TEST_ONLY_SYNTHETIC_CHART_FIXTURE_NEVER_PRODUCTION",
  candles,positions:visible?[one]:[],trades:visible?[trade]:[],
  suiCanary:coin==="SUI"?{engine:"sui_canary",positions:[],trades:[{
    engine:"sui_canary",side:"SHORT",entryAt:candles[280].time*1000,
    exitAt:candles[290].time*1000,entryPrice:100,exitPrice:98,
    netPnl:0.65,reason:"TRAIL_STOP"}],markers:[
    {time:candles[280].time,position:"aboveBar",shape:"arrowDown",color:"#f6c56c",
     label:"S4 OPEN",exactTime:new Date(candles[280].time*1000).toISOString(),detail:"New forward paper"},
    {time:candles[290].time,position:"belowBar",shape:"arrowUp",color:"#f6c56c",
     label:"S4 CLOSE",exactTime:new Date(candles[290].time*1000).toISOString(),detail:"New forward paper exit"}
  ],trailingEvents:[],unplacedMarkers:0,unplacedRecent:[]}:null,
  suiArchive:coin==="SUI"?{engine:"sui_archived_paper",archiveOnly:true,active:false,
   positions:[],trades:[{engine:"sui_legacy_baseline",side:"LONG",
     entryAt:candles[285].time*1000,exitAt:candles[289].time*1000,
     entryPrice:100,exitPrice:101,netPnl:0.7,reason:"TARGET"}],
   markers:[{time:candles[285].time,position:"belowBar",shape:"arrowUp",color:"#889eaf",
     label:"OLD O IN",exactTime:new Date(candles[285].time*1000).toISOString(),
     detail:"ARCHIVED old SUI original paper"},
    {time:candles[289].time,position:"aboveBar",shape:"arrowDown",color:"#bd919e",
     label:"OLD O OUT",exactTime:new Date(candles[289].time*1000).toISOString(),
     detail:"ARCHIVED old SUI original exit"}],
   unplacedMarkers:0,unplacedRecent:[]}:null,
  nightPaper:coin==="NIGHT"?{engine:"night_volume_4h",positions:[],trades:[],markers:[],
    trailingEvents:[],unplacedMarkers:0,unplacedRecent:[]}:null,
  markers:!visible?[]:[
   {time:at,position:isEth?"aboveBar":"belowBar",shape:isEth?"arrowDown":"arrowUp",
    color:"#53deb3",label:isEth?"C OPEN":"O OPEN",
    exactTime:new Date(at*1000+15000).toISOString(),
    detail:"SYNTHETIC "+recordEngine+" test entry"},
   {time:atClose,position:isEth?"belowBar":"aboveBar",shape:isEth?"arrowUp":"arrowDown",
    color:"#ffab87",label:isEth?"C CLOSE":"O CLOSE",
    exactTime:new Date(atClose*1000+10000).toISOString(),
    detail:"SYNTHETIC "+recordEngine+" test exit"}],
  trailingEvents:[],unplacedMarkers:0,unplacedRecent:[]};
}
function paperMark(engine,coin,side,net){
 return {engine,coin,side,entry:100,qty:1,stop:side==="LONG"?98:102,
  target:side==="LONG"?105:95,targetReference:null,
  exitMode:"fixed",trailArmed:false,strategy:"trend_pullback",timeframe:"30m",
  observedExitQuote:net>=0?101:99,netUnrealizedUSDT:net,
  quoteAgeMs:100,markStatus:"FRESH_EXECUTABLE_SIDE_ESTIMATE"};
}
function tradeAudit(){
 return {mode:"READ_ONLY_PAPER_SYSTEM_AUDIT",asOf:new Date().toISOString(),
  open:2,baselineOpen:1,challengerOpen:1,
  sides:{long:1,short:1},ledgerSets:{baseline:{closed:3},challenger:{closed:1}},
  challengerClosed:{count:1,netPnl:-1,wins:0,losses:1},
  crowding:false,warnings:injectRiskBreach?[
    "MODELED_RISK_BUDGET_EXCEEDED: a saved paper exit exceeded the planned budget."]:[],
  riskBudgetAudit:injectRiskBreach?{riskBreaches:1,totalExceededUSDT:0.0321,
   breachedExits:[{engine:"challenger",coin:"XLM",netPnl:-1.532148,
     riskBudgetUSDT:1.5,reason:"STOP",exceededByUSDT:0.0321,overBudgetPct:2.14}]}:
   {riskBreaches:0,totalExceededUSDT:0,breachedExits:[]},
  invalidPositions:[],oppositeSameCoin:[],
  positions:[{engine:"baseline",coin:"BTC",side:"LONG",entry:100,entryAt:new Date(now-4000000).toISOString(),stop:98},
   {engine:"challenger",coin:"ETH",side:"SHORT",entry:100,entryAt:new Date(now-3000000).toISOString(),stop:102}],
  latestExits:[{coin:"BTC",engine:"baseline",side:"LONG",reason:"TARGET_TOUCH",entryPrice:100,exitPrice:101,
   exitTime:new Date(now-400000).toISOString(),entryTime:new Date(now-800000).toISOString(),netPnl:1}]};
}
let fastTickNumber=0,injectStaleQuotes=false,injectStaleMetals=false,injectRiskBreach=false,
 injectOneGateway502=false,gateway502Count=0,injectCoinMissingMark=false,injectCoinDuplicateMark=false;
function metalsSnapshot(){
 const at=Date.now()-(injectStaleMetals?70000:0);
 const x=(coin,open)=>({
  coin,source:"BINANCE_USDM_TRADFI_FUTURES_MARK_BID_ASK",paperOnly:true,
  strategy:coin==="XAU"?"gold_trend_breakout":"silver_trend_pullback",
  timeframe:coin==="XAU"?"30m":"15m",
  quoteFresh:true,mark:coin==="XAU"?3880:51.2,
  quoteAt:at,open,side:open?"LONG":null,entry:3870,stop:3840,target:3940,
  initialCapital:1000,realizedEquity:995,markToMarketEquity:996,unrealizedNet:1.0,
  closed:2,pending:false
 });
 return {mode:"READ_ONLY_SEPARATE_METALS_TERMINAL",paperOnly:true,realOrders:false,
  asOf:new Date(at).toISOString(),metals:{XAU:x("XAU",true),XAG:x("XAG",false)}};
}
let includeNightTestOnlyOpen=false;
function liveTicker(){
 fastTickNumber++;
 const changingLongNet=Number((1.50+fastTickNumber*0.08).toFixed(2));
 const snapshotAt=new Date(Date.now()-(injectStaleQuotes?70000:0)).toISOString();
 return {mode:"PAPER_ONLY_LIVE_SNAPSHOT",liveOrders:false,at:new Date().toISOString(),baselineRealizedNet:6,
  marketQuotes:{mode:"READ_ONLY_SPOT_BEST_BID_ASK",asOf:snapshotAt,quotes:{
   // Match the REAL SpotQuoteObserver.report schema. The chart must check the
   // actual local quote receipt timestamp, not a cached 'fresh' boolean.
   BTC:{fresh:true,bid:101,ask:101.02,receivedAt:Date.now(),ageMs:0},
   ETH:{fresh:true,bid:99,ask:99.02,receivedAt:Date.now(),ageMs:0}}},

  systemAudit:tradeAudit(),stopGateAudit:{openPositions:2,quoteUncertain:0,blockedTouchCount:0},
  pendingEntryGates:[],
  nightStrategyRouting:{active:includeNightTestOnlyOpen,activeEngine:"night_volume_4h",qualified:false},
  nightFactorPaper:includeNightTestOnlyOpen?{
    enabled:true,approved:false,trainingApproved:false,
    realizedEquityUSDT:999.70,performance:{trades:1},
    open:{side:"LONG",entryTime:Date.now()-10000,entry:0.047,stop:0.044,qty:1000,trailActive:false},
    mark:{status:injectStaleQuotes?"STALE_OR_FUTURE_QUOTE":"FRESH_EXECUTABLE_SIDE_ESTIMATE",
      topBookSufficient:!injectStaleQuotes,estimatedNetPnlUSDT:injectStaleQuotes?null:-0.8,
      referencePrice:0.0464,quoteAgeMs:120,asOf:snapshotAt},
    lastExits:[{side:"SHORT",entryTime:Date.now()-3600000,
      exitTime:new Date(Date.now()-300000).toISOString(),
      entryPrice:0.048,exitPrice:0.047,netPnl:0.42,
      reason:"TRAIL_STOP",executionSource:"BINANCE_SPOT_BEST_BID_ASK"}],
    pendingSignal:null
  }:{enabled:false},
  paperMarks:{at:snapshotAt,overallOpen:2,
   byEngine:{baseline:{openCount:1,markedCount:1,unmarkedCount:0,netForMarkedOnlyUSDT:changingLongNet},
    challenger:{openCount:1,markedCount:1,unmarkedCount:0,netForMarkedOnlyUSDT:-0.8}},
   positions:[...(injectCoinMissingMark?[]:[paperMark("baseline","BTC","LONG",changingLongNet)]),
    ...(injectCoinDuplicateMark?[paperMark("baseline","BTC","LONG",changingLongNet)]:[]),
    paperMark("challenger","ETH","SHORT",-0.8)]}};
}
function fixtureCoinTrades(asset){
 const records={
   BTC:[{engine:"baseline",coin:"BTC",side:"SHORT",netPnl:3.25,reason:"TARGET",
     entryAt:new Date(now-3600000).toISOString(),exitAt:new Date(now-3200000).toISOString(),
     entryPrice:100,exitPrice:96,quantity:1,executionSource:"BINANCE_SPOT_BEST_BID_ASK"},
    {engine:"challenger",coin:"BTC",side:"LONG",netPnl:-2.5,reason:"STOP",
     entryAt:new Date(now-2800000).toISOString(),exitAt:new Date(now-2600000).toISOString(),
     entryPrice:100,exitPrice:97,quantity:1,executionSource:"BINANCE_SPOT_BEST_BID_ASK"}],
   ETH:[{engine:"challenger",coin:"ETH",side:"SHORT",netPnl:-3.12,reason:"STOP",
     entryAt:"2025-09-01T00:00:00.000Z",exitAt:"2025-09-01T04:00:00.000Z",
     entryPrice:99,exitPrice:101,quantity:2,executionSource:"BINANCE_SPOT_BEST_BID_ASK"}],
   SUI:[],
   NIGHT:[{engine:"night_volume_4h",coin:"NIGHT",side:"SHORT",netPnl:.42,
     reason:"TRAIL_STOP",entryAt:new Date(now-600000).toISOString(),
     exitAt:new Date(now-300000).toISOString(),entryPrice:.05,exitPrice:.048,quantity:100,
     executionSource:"BINANCE_SPOT_BEST_BID_ASK"}],
   XAU:[{engine:"metals_futures_paper",coin:"XAU",side:"LONG",netPnl:2,reason:"TARGET",
     entryAt:new Date(now-3600000).toISOString(),exitAt:new Date(now-2600000).toISOString(),
     entryPrice:3999,exitPrice:4002,quantity:1},
    {engine:"metals_futures_paper",coin:"XAU",side:"SHORT",netPnl:-7,reason:"STOP",
     entryAt:new Date(now-2200000).toISOString(),exitAt:new Date(now-1400000).toISOString(),
     entryPrice:4001,exitPrice:4008,quantity:1}]
  };

 const saved=records[asset];
 if(saved)return saved;
 if(!COINS.includes(asset)||["TON","XAG"].includes(asset)||NON_BINANCE.has(asset))return [];
 const index=COINS.indexOf(asset);
 const positive=index%2===0,original=positive?1+index*.08:-.5-index*.06;
 const challenger=-.15-index*.035;
 return [
  {engine:"baseline",coin:asset,side:positive?"LONG":"SHORT",netPnl:original,
   reason:positive?"TARGET":"TRAIL_STOP",
   entryAt:new Date(now-7600000).toISOString(),exitAt:new Date(now-6900000).toISOString(),
   entryPrice:100,exitPrice:100+original,quantity:1,executionSource:"BINANCE_SPOT_BEST_BID_ASK"},
  {engine:"challenger",coin:asset,side:"SHORT",netPnl:challenger,reason:"STOP",
   entryAt:new Date(now-5200000).toISOString(),exitAt:new Date(now-4600000).toISOString(),
   entryPrice:100,exitPrice:100-challenger,quantity:1,executionSource:"BINANCE_SPOT_BEST_BID_ASK"}
 ];
}

async function runDevice(browser,device){
 const mobile=device==="mobile",viewport=mobile?{width:390,height:844}:{width:1440,height:900};
 const ctx=await browser.newContext({viewport,deviceScaleFactor:1,isMobile:mobile,hasTouch:mobile});
 const page=await ctx.newPage(),errors=[];
 let expectedGatewayErrorLogCount=0,simulatedGatewayIssued=false;
 page.on("pageerror",e=>errors.push("JAVASCRIPT "+e.message));
 page.on("console",m=>{
  if(m.type()!=="error")return;
  const message=m.text();
  // Chrome logs the intentionally injected, explicitly verified single 502.
  // Do not silence any second 502, other console error or script exception.
  if(simulatedGatewayIssued&&expectedGatewayErrorLogCount===0&&
     /Failed to load resource:.*502/.test(message)){expectedGatewayErrorLogCount++;return;}
  errors.push("CONSOLE "+message.slice(0,200));
 });
 // The 15-second full-status poll must use the SAME deterministic paper
 // fixture as 4-second and 1.2-second quote polls. The local dev backend has
 // empty paper ledgers, which can otherwise overwrite these synthetic QA
 // positions while the browser clicks through a long multi-step test.
 await page.route("**/api/status",async route=>{
  const response=await route.fetch();
  if(!response.ok())return route.fulfill({response});
  const saved=await response.json(),sample=liveTicker();
  return route.fulfill({status:200,contentType:"application/json",
   body:JSON.stringify({...saved,systemAudit:sample.systemAudit,
    paperMarks:sample.paperMarks,marketQuotes:sample.marketQuotes,
    stopGateAudit:sample.stopGateAudit,
    nightFactorPaper:sample.nightFactorPaper,
    nightStrategyRouting:sample.nightStrategyRouting,
    pendingEntryGates:sample.pendingEntryGates})});
 });
 await page.route("**/api/chart?*",route=>{
  const url=new URL(route.request().url());
  route.fulfill({status:200,contentType:"application/json",body:JSON.stringify(chartData(url))});
 });
 await page.route("**/api/paper/live-ticker",route=>{
  if(injectOneGateway502){
   injectOneGateway502=false;gateway502Count++;
   return route.fulfill({status:502,contentType:"application/json",
    body:JSON.stringify({error:"PROXY_ROLLOUT_TEST_ONLY"})});
  }
  return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify(liveTicker())});
 });

 // New quote-only polling must be mocked as well as the 4s full snapshot.
 // The local test server has no real Spot observer, by design.
 await page.route("**/api/paper/unrealized",route=>{
  const data=liveTicker();
  return route.fulfill({status:200,contentType:"application/json",
   body:JSON.stringify({...data.paperMarks,
    mode:"READ_ONLY_FORWARD_SPOT_MARK_TO_MARKET",paperOnly:true,liveOrders:false,
    marketQuotes:{...data.marketQuotes,liveOrders:false}})});
 });
 await page.route("**/api/markets/metals",route=>
  route.fulfill({status:200,contentType:"application/json",body:JSON.stringify(metalsSnapshot())}));
 await page.route("**/api/paper/coin-coverage",route=>{
  const rows=COINS.map(coin=>{
   const kind=NON_BINANCE.has(coin)?"FUTURES_PAPER":
    ["SUI","NIGHT"].includes(coin)?"DEDICATED_4H":"SPOT";
   const trades=fixtureCoinTrades(coin);
   const engines=[...new Set(trades.map(x=>x.engine))];
   const cap=Object.fromEntries(engines.map(x=>[x,1000]));
   const equity=Object.fromEntries(engines.map(x=>[x,1000+
    trades.filter(t=>t.engine===x).reduce((n,t)=>n+t.netPnl,0)]));
   if(coin==="SUI"){cap.sui_volume_4h=1000;equity.sui_volume_4h=1000;}
   const history=buildCoinHistory(coin,trades,{
    initialCapitalByEngine:cap,realizedEquityByEngine:equity,
    source:NON_BINANCE.has(coin)?"SEPARATE_VERIFIED_METALS_FUTURES_PAPER_LAB":
      "RETAINED_SAVED_PAPER_LEDGER_EXITS"});
   return paperCoinCoverageRow(coin,kind,history,{
    scannerEnabled:!["TON","XAU","XAG"].includes(coin)});
  });
  return route.fulfill({status:200,contentType:"application/json",
   body:JSON.stringify(paperCoinCoverageReport(COINS,rows))});
 });
 await page.route("**/api/paper/coin-history?*",route=>{
  const asset=new URL(route.request().url()).searchParams.get("coin");
  const rows=fixtureCoinTrades(asset);

  const groups=[...new Set(rows.map(t=>t.engine))].map(engine=>{
   const list=rows.filter(x=>x.engine===engine),net=list.reduce((n,x)=>n+x.netPnl,0);
   return {engine,closed:list.length,pricedClosed:list.length,unpricedClosed:0,
    netPnl:net,wins:list.filter(x=>x.netPnl>0).length,losses:list.filter(x=>x.netPnl<0).length,
    flat:0,winRatePct:list.length?100*list.filter(x=>x.netPnl>0).length/list.length:null,
    profitFactor:list.some(x=>x.netPnl<0)?0:null,
    expectancy:net/list.length,initialCapitalUSDT:1000,maxClosedDrawdownUSDT:Math.max(0,-net)};
  });
  route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({
   mode:"READ_ONLY_COIN_PAPER_HISTORY",coin:asset,paperOnly:true,liveOrders:false,
   records:rows.length,trades:rows,engines:groups,
   source:asset==="XAU"?"SEPARATE_VERIFIED_METALS_FUTURES_PAPER_LAB":
    asset==="TON"?"NO_VERIFIED_PAPER_PROVIDER":"RETAINED_SAVED_PAPER_LEDGER_EXITS",
   providerClosedCount:asset==="XAU"?2:null,
   historyComplete:asset==="XAU"?true:null,
   ...(asset==="XAU"?{initialCapitalUSDT:1000,realizedEquityUSDT:995}:{})
  })});
 });
 await page.route("**/api/paper/all-trades",route=>route.fulfill({status:200,
  contentType:"application/json",body:JSON.stringify({mode:"READ_ONLY_COMPLETE_SAVED_PAPER_EXIT_HISTORY",
   total:2,trades:[
    {engine:"baseline",coin:"BTC",side:"LONG",entryPrice:100,exitPrice:101,netPnl:1,reason:"TARGET_TOUCH",
     exitAt:new Date(now-400000).toISOString(),entryAt:new Date(now-800000).toISOString()},
    {engine:"challenger",coin:"ETH",side:"SHORT",entryPrice:101,exitPrice:102,netPnl:-1,reason:"STOP_TOUCH",
     exitAt:new Date(now-200000).toISOString(),entryAt:new Date(now-700000).toISOString()}]})}));
 await page.route("**/api/paper/sui-strategy-history",route=>route.fulfill({
  status:200,contentType:"application/json",body:JSON.stringify({
   mode:"READ_ONLY_NEW_SUI_4H_PAPER_AND_HISTORICAL_HISTORY",paperOnly:true,
   archivedPaper:{mode:"READ_ONLY_ARCHIVED_SUI_CLOSED_PAPER_EXITS",
    total:1,original:1,challenger:0,archiveOnly:true,
    trades:[{coin:"SUI",engine:"sui_legacy_baseline",
     savedTimeframe:"30m",side:"LONG",entryAt:new Date(Date.now()-5*3600000).toISOString(),
     exitAt:new Date(Date.now()-3600000).toISOString(),
     entryPrice:100,exitPrice:101,netPnl:0.7,reason:"TARGET",archiveOnly:true}]},
   historicalBacktest:{mode:"SUI_4H_FIXED_MODEL_HISTORICAL_BACKTEST",studiedCandles:1800,
    firstCandle:"2026-01-01T00:00:00.000Z",lastClosedCandle:"2026-11-14T08:00:00.000Z",
    tradeCount:1,periods:{
     TRAIN:{trades:1,wins:1,losses:0,netPnl:0.7,profitFactor:null},
     REVIEW:{trades:0,wins:0,losses:0,netPnl:0,profitFactor:null},
     HOLDOUT:{trades:0,wins:0,losses:0,netPnl:0,profitFactor:null}},
    trades:[{engine:"SUI_4H_HISTORICAL_BACKTEST",coin:"SUI",period:"TRAIN",
      side:"LONG",entryAt:"2026-04-01T00:00:00.000Z",exitAt:"2026-04-02T00:00:00.000Z",
      entryPrice:100,exitPrice:101,quantity:1,netPnl:0.7,
      initialStop:98,stopAtExit:99.4,targetReference:104,
      exitMode:"atr_trail",trailArmedAtExit:true,grossPnl:1.1,entryFee:.2,exitFee:.2,
      reason:"TRAIL_STOP",simulated:true,
      source:"HISTORICAL_OHLC_NEXT_BAR_NOT_EXECUTABLE_FILLS"}]},
   historyError:null,
   forwardPaper:{tradeCount:0,trades:[],initialCapitalUSDT:1000,realizedEquityUSDT:1000}})}));
 await page.route("**/api/paper/night-strategy-history",route=>route.fulfill({
  status:200,contentType:"application/json",body:JSON.stringify({
    mode:"READ_ONLY_NIGHT_4H_EXPERIMENTAL_PAPER_AND_BACKTEST",paperOnly:true,
    approved:false,historyError:null,
    historicalBacktest:{
      mode:"NIGHT_4H_UNQUALIFIED_HISTORICAL_BACKTEST",trainingPassed:false,
      studiedCandles:1487,firstCandle:"2026-03-11T12:00:00.000Z",
      lastClosedCandle:"2026-11-14T04:00:00.000Z",
      tradeCount:1,periods:{
        TRAIN:{trades:1,wins:0,losses:1,netPnl:-1.15,profitFactor:0},
        REVIEW:{trades:0,wins:0,losses:0,netPnl:0,profitFactor:null},
        HOLDOUT:{trades:0,wins:0,losses:0,netPnl:0,profitFactor:null}},
      trades:[{coin:"NIGHT",engine:"NIGHT_4H_HISTORICAL_BACKTEST",
        period:"TRAIN",side:"LONG",
        entryAt:"2026-05-01T00:00:00.000Z",exitAt:"2026-05-02T00:00:00.000Z",
        entryPrice:0.05,exitPrice:0.049,quantity:800,netPnl:-1.15,
        reason:"STOP",simulated:true}]},
    forwardPaper:{tradeCount:1,initialCapitalUSDT:1000,realizedEquityUSDT:999.70,
      trades:[{coin:"NIGHT",engine:"night_volume_4h",side:"SHORT",
        entryAt:new Date(now-3600000).toISOString(),
        exitAt:new Date(now-300000).toISOString(),
        entryPrice:0.048,exitPrice:0.047,quantity:1000,netPnl:0.42,
        reason:"TRAIL_STOP",simulated:true}]}
   })}));
 const response=await page.goto(origin,{waitUntil:"domcontentloaded",timeout:30000});
 await page.waitForTimeout(1200);
 const debug=await page.evaluate(()=>({
  title:document.title,serverState:document.getElementById("serverState")?.textContent,
  monitorStatus:document.getElementById("monitorStatus")?.textContent,
  chartStatus:document.getElementById("chartConnection")?.textContent,
  chartError:document.getElementById("chartError")?.textContent,
  library:typeof window.LightweightCharts,controller:typeof window.BasitTradeChart,
  controllerStatus:window.BasitTradeChart?.getStatus(),
  tab:document.querySelector(".tab.active")?.textContent,
  canvasCount:document.querySelectorAll("#tvChart canvas").length
 }));
 console.log("MONITOR_BROWSER_DEBUG "+JSON.stringify({device,debug,errors}));
 try{await page.locator("#tvChart canvas").first().waitFor({timeout:7500});}
 catch(err){
   await page.screenshot({path:"reports/live-browser/monitor-failure-"+device+".png",fullPage:true});
   throw Error("Chart browser initialization failed "+JSON.stringify({debug,errors}).slice(0,2300));
 }
 await page.waitForFunction(()=>window.BasitTradeChart?.getStatus().candles===320,{timeout:25000});
 await page.waitForTimeout(4700);
 const open=await page.locator(".monitor-trade-card").count();
 if(open!==2)throw Error(device+" should show two test-only saved positions, got "+open);
 // Main requirement: selecting a coin reveals THAT coin's complete saved
 // history and independent realized paper P&L next to the SAME chart.
 await page.waitForFunction(()=>window.BasitCoinLedger?.getStatus().coin==="BTC"&&
   window.BasitCoinLedger?.getStatus().historyLoaded===true,
   null,{timeout:9000});
 const btcCoinSummary=await page.locator("#coinLedgerSummary").innerText();
 const btcRows=await page.locator("#coinLedgerRecordList table tbody tr").count();
 if(btcRows!==2||!btcCoinSummary.includes("Original paper")||
   !btcCoinSummary.includes("Challenger paper")||
   !btcCoinSummary.includes("+3.25")||!btcCoinSummary.includes("-2.50")||
   !btcCoinSummary.includes("+0.75")||
   !btcCoinSummary.includes("INDEPENDENT paper ledgers"))
  throw Error(device+" selected BTC ledger PnL or two separate trade histories are incorrect: "+
   JSON.stringify({btcRows,btcCoinSummary}).slice(0,850));
 // Exact user regression: ORIGINAL net P&L must be visibly attached to
 // the selected coin, not buried in a combined challenger+original total.
 const originalCard=page.locator("#coinLedgerSummary .coin-ledger-kpi").filter({
   hasText:"BTC · ORIGINAL NET REALIZED P&L"}).first();
 if(await originalCard.count()!==1||
   !(await originalCard.innerText()).includes("+3.25 USDT"))
  throw Error(device+" BTC ORIGINAL per-coin PnL tile missing or wrong");
 // Real engine selector MUST also filter the selected coin's ledger rows.
 await page.locator("#chartEngine").selectOption("baseline");
 await page.waitForFunction(()=>window.BasitCoinLedger?.getStatus().selectedEngine==="baseline",
   null,{timeout:8000});
 const onlyOriginal=await page.locator("#coinLedgerRecordList").innerText();
 if(await page.locator("#coinLedgerRecordList table tbody tr").count()!==1||
    !onlyOriginal.includes("Original paper")||onlyOriginal.includes("Challenger paper"))
  throw Error(device+" Original-only chart choice did not isolate Original trade history: "+
   onlyOriginal.slice(0,650));
 await page.locator("#chartEngine").selectOption("challenger");
 await page.waitForFunction(()=>window.BasitCoinLedger?.getStatus().selectedEngine==="challenger",
   null,{timeout:8000});
 const onlyChallenger=await page.locator("#coinLedgerRecordList").innerText();
 if(await page.locator("#coinLedgerRecordList table tbody tr").count()!==1||
    !onlyChallenger.includes("Challenger paper")||onlyChallenger.includes("Original paper"))
  throw Error(device+" Challenger-only choice did not isolate Challenger trade history: "+
   onlyChallenger.slice(0,650));
 await page.locator("#chartEngine").selectOption("both");
 await page.waitForFunction(()=>window.BasitCoinLedger?.getStatus().selectedEngine==="all",
   null,{timeout:8000});
 if(await page.locator("#coinLedgerRecordList table tbody tr").count()!==2)
  throw Error(device+" restoring both paper engines lost completed trades");
 // A saved open position must NOT disappear just because the indicative mark
 // provider omitted a quote; duplicated marks must never count as two trades.
 injectCoinMissingMark=true;
 try{
  await page.evaluate(async()=>{await window.refreshPaperFast(true)});
  const text=await page.locator("#coinLedgerSummary").innerText();
  if(!text.includes("MISSING QUOTE MARK")||!text.includes("NOT PRICED")||
     !text.includes("Open paper positions\n1"))
   throw Error(device+" selected BTC lost its saved position when quote mark was missing: "+text.slice(0,800));
 }finally{
  injectCoinMissingMark=false;
  await page.evaluate(async()=>{await window.refreshPaperFast(true)});
 }
 injectCoinDuplicateMark=true;
 try{
  await page.evaluate(async()=>{await window.refreshPaperFast(true)});
  const text=await page.locator("#coinLedgerSummary").innerText();
  if(!text.includes("DUPLICATE QUOTE MARK")||!text.includes("NOT PRICED")||
     !text.includes("Open paper positions\n1"))
   throw Error(device+" duplicate quote mark was falsely counted as another position: "+text.slice(0,800));
 }finally{
  injectCoinDuplicateMark=false;
  await page.evaluate(async()=>{await window.refreshPaperFast(true)});
 }
 // One click on the chart coin changes the ledger: ETH cannot inherit BTC totals.
 await page.locator("#chartCoin").selectOption("ETH");
 await page.waitForFunction(()=>window.BasitCoinLedger?.getStatus().coin==="ETH"&&
   window.BasitCoinLedger?.getStatus().historyLoaded===true,null,{timeout:9000});
 const ethSummary=await page.locator("#coinLedgerSummary").innerText();
 const ethRecords=await page.locator("#coinLedgerRecordList").innerText();
 if(!ethSummary.includes("ETH · ORIGINAL NET REALIZED P&L")||
   !ethSummary.includes("NO SAVED LEDGER")||
   !ethSummary.includes("-3.12")||!ethSummary.includes("Challenger paper")||
   !ethRecords.includes("ETH")&&
   (await page.locator("#coinLedgerRecordsTitle").innerText())!=="ETH · Complete saved trade history"||
   ethRecords.includes("BTC")||await page.locator("#coinLedgerRecordList table tbody tr").count()!==1)
  throw Error(device+" selected ETH still showing another coin or wrong PnL: "+
   JSON.stringify({ethSummary,ethRecords}).slice(0,950));
 // An older saved trade must load a provider-bounded historical chart
 // instead of pretending the marker was on today's visible candles.
 await page.locator("#coinLedgerRecordList [data-ledger-date]").first().click({force:true});
 await page.waitForFunction(()=>window.BasitTradeChart?.getStatus().coin==="ETH"&&
   window.BasitTradeChart?.getStatus().historicalCandleWindow===true&&
   document.getElementById("chartConnection")?.textContent==="HISTORICAL · NOT LIVE",
   null,{timeout:14000});
 const oldETH=await page.evaluate(()=>window.BasitTradeChart.getStatus());
 if(oldETH.livePriceLineVisible||oldETH.priceLineSource!=="LAST_CLOSED_CANDLE_DELAYED")
  throw Error(device+" older ETH paper chart incorrectly showed a live price: "+JSON.stringify(oldETH));
 // A real pointer click must reach Latest, not the nearby liquidity checkbox.
 // The old force-click could mask an overlapping control on narrow desktop.
 const liquidityBefore=await page.evaluate(()=>window.BasitTradeChart?.getStatus().liquidityEnabled);
 await page.locator("#chartLatest").click({timeout:9500});
 try{
  await page.waitForFunction(()=>window.BasitTradeChart?.getStatus().historicalCandleWindow===false,
   null,{timeout:15000});
 }catch{
  const snapshot=await page.evaluate(()=>({
   chart:window.BasitTradeChart?.getStatus(),liveButton:document.getElementById("chartLatest")?.outerHTML,
   chartConnection:document.getElementById("chartConnection")?.textContent,
   chartError:document.getElementById("chartError")?.textContent}));
  throw Error(device+" Latest action did not clear historical candle window: "+
   JSON.stringify(snapshot).slice(0,1700));
 }
 const liquidityAfter=await page.evaluate(()=>window.BasitTradeChart?.getStatus().liquidityEnabled);
 if(liquidityAfter!==liquidityBefore)
  throw Error(device+" Latest control also toggled the liquidity checkbox; chart hit regions overlap");
 // Exact Android screenshot regression: DOGE candles and OPEN P&L previously
 // appeared above a BTC closed-trade title. On Chart itself, insist that
 // DOGE ORIGINAL total realized P&L, total closed exits, latest completed
 // trades and the full trade-history heading ALL match DOGE immediately.
 await page.locator("#chartCoin").selectOption("DOGE");
 await page.waitForFunction(()=>window.BasitTradeChart?.getStatus().coin==="DOGE"&&
   window.BasitTradeChart?.getStatus().dataCoin==="DOGE"&&
   window.BasitCoinLedger?.getStatus().coin==="DOGE"&&
   window.BasitCoinLedger?.getStatus().historyLoaded===true&&
   window.BasitCoinLedger?.getStatus().chartSummaryCoin==="DOGE"&&
   document.getElementById("coinLedgerRecordsTitle")?.textContent?.startsWith("DOGE · "),
   null,{timeout:14000});
 const dogeExpected=fixtureCoinTrades("DOGE").filter(t=>t.engine==="baseline");
 const dogeNet=dogeExpected.reduce((n,t)=>n+t.netPnl,0);
 const dogeText=await page.locator("#chartCoinDashboard").innerText();
 const dogeRecordsTitle=await page.locator("#coinLedgerRecordsTitle").innerText();
 if(!dogeText.includes("DOGE · ORIGINAL TOTAL PERFORMANCE")||
    !dogeText.includes("ORIGINAL · TOTAL REALIZED P&L")||
    !dogeText.includes((dogeNet>=0?"+":"")+dogeNet.toFixed(2)+" USDT")||
    !dogeText.includes("ORIGINAL · CLOSED TRADES")||
    !dogeText.includes("Latest completed ORIGINAL trades")||
    !dogeText.includes("REALIZED + OPEN")||
    dogeText.includes("BTC ·")||!dogeRecordsTitle.startsWith("DOGE · ")||
    await page.locator("#chartCoinRecentTrades .chart-coin-recent-row").count()!==dogeExpected.length)
   throw Error(device+" DOGE CHART vs ORIGINAL TOTAL PnL/trade-record mismatch: "+
    JSON.stringify({dogeText,dogeRecordsTitle,dogeExpected}).slice(0,1350));
 // Verify the current per-timeframe OHLC swing-zone implementation, not
 // the superseded single BSL/SSL lines. Synthetic fixture is test-only.
 await page.locator("#chartLiquiditySettings summary").click();
 await page.locator("#chartSwingLookback").selectOption("5");
 const lStatus=await page.locator("#chartLiquidityStatus").innerText();
 const zoneState=await page.evaluate(()=>window.BasitTradeChart?.getStatus());
 if(!zoneState.liquidityEnabled||zoneState.liquidityZones.length<2||
    !zoneState.liquidityZones.some(z=>z.kind==="BSL"&&z.source==="OHLC_WHOLE_BAR_VOLUME_NOT_ORDER_BOOK")||
    !zoneState.liquidityZones.some(z=>z.kind==="SSL")||
    !lStatus.includes("DOGE")||!lStatus.includes("NOT verified resting liquidity"))
  throw Error(device+" confirmed DOGE swing liquidity BSL/SSL not displayed: "+
   JSON.stringify({zoneState,lStatus}).slice(0,1600));
 await page.locator("#chartShowLiquidity").uncheck({force:true});
 const zonesOff=await page.evaluate(()=>window.BasitTradeChart?.getStatus());
 if(zonesOff.liquidityEnabled||zonesOff.liquidityZones.length)
  throw Error(device+" swing liquidity switch OFF did not remove chart overlays");
 await page.locator("#chartShowLiquidity").check({force:true});
 if((await page.evaluate(()=>window.BasitTradeChart?.getStatus())).liquidityZones.length<2)
  throw Error(device+" liquidity switch ON did not restore confirmed BSL/SSL zones");
 // Save the ACTUAL layout of this user's reported DOGE chart for manual review.
 await page.locator("#chartCoinDashboard").screenshot({
  path:"reports/live-browser/doge-original-pnl-"+device+".png"});
 console.log("DOGE_ORIGINAL_CHART_VISIBLE_QA "+JSON.stringify({device,
  coin:"DOGE",originalNet:dogeNet,closed:dogeExpected.length,
  recentRows:await page.locator("#chartCoinRecentTrades .chart-coin-recent-row").count(),
  ledgerTitle:dogeRecordsTitle}));
 await page.locator("#chartCoin").selectOption("BTC");
 await page.waitForFunction(()=>window.BasitCoinLedger?.getStatus().coin==="BTC"&&
    window.BasitTradeChart?.getStatus().dataCoin==="BTC",null,{timeout:9000});
 if(await page.locator("#monitorTrades").innerText().then(s=>s.includes("NOT PRICED")))
  throw Error("Fresh fixture quotes incorrectly shown not priced");
 const longCard=page.locator(".monitor-trade-card").filter({hasText:"BTC/USDT"});
 const pnlBefore=await longCard.locator(".monitor-trade-pl strong").innerText();
 await page.waitForTimeout(4500);
 const pnlAfter=await longCard.locator(".monitor-trade-pl strong").innerText();
 if(pnlBefore===pnlAfter)throw Error("Live P&L did not change after fresh 4-second market snapshot: "+pnlBefore);
 const freshLine=await page.evaluate(()=>window.BasitTradeChart?.getStatus());
 if(!freshLine?.livePriceLineVisible||
   !["FRESH_INDICATIVE_EXIT_SIDE","FRESH_INDICATIVE_SPOT_MID"].includes(freshLine.priceLineSource))
  throw Error(device+" fresh quote line not identified correctly: "+JSON.stringify(freshLine));
 // Real browser regression: the backend connection can be online but its saved
 // mark-to-market calculation 70 seconds old. The UI must not display old P&L as live.
 injectStaleQuotes=true;
 try{
  await page.evaluate(async()=>{await window.refreshPaperFast(true)});
  await page.waitForFunction(()=>
   document.getElementById("monitorTrades")?.innerText.includes("NOT PRICED"),null,{timeout:6500});
  const expired=await page.locator("#monitorTrades").innerText();
  const stats=await page.locator("#monitorKpis").innerText();
  const priceLine=await page.evaluate(()=>window.BasitTradeChart?.getStatus());
  if(!expired.includes("EXPIRED SNAPSHOT")||!stats.includes("NOT PRICED")||
     priceLine?.priceLineSource!=="LAST_CLOSED_CANDLE_DELAYED"||
     priceLine?.livePriceLineVisible!==false||priceLine?.chartPriceLineVisible!==true)
   throw Error(device+" expired quotes falsely priced as live or delayed chart line mislabeled: "+
    JSON.stringify({stats:stats.slice(0,330),priceLine,expired:expired.slice(0,180)}));
 }finally{injectStaleQuotes=false;}
 await page.evaluate(async()=>{await window.refreshPaperFast(true)});
 await page.waitForFunction(()=>
  !document.getElementById("monitorTrades")?.innerText.includes("NOT PRICED")&&
  window.BasitTradeChart?.getStatus().livePriceLineVisible===true,null,{timeout:6500});
 // An upstream 502 during single-instance rollout must recover via a SAFE GET
 // retry; it must never turn into a duplicate POST/PATCH or false sign-in.
 const earlier502=gateway502Count;
 simulatedGatewayIssued=true;injectOneGateway502=true;
 await page.evaluate(async()=>{await window.refreshPaperFast(true)});
 if(gateway502Count!==earlier502+1||
    await page.locator("#monitorStatus").innerText()!=="PAPER MODE RUNNING"||
    (await page.locator("#monitorTrades").innerText()).includes("NOT PRICED"))
  throw Error(device+" safe GET retry did not recover after a transient Railway 502");
 // A recorded model risk overrun is a high-priority, clearly quantified paper alert.
 // Inject into the deterministic fixture only; never change a real saved ledger.
 injectRiskBreach=true;
 try{
  await page.evaluate(async()=>{await window.refreshPaperFast(true)});
  const radarText=await page.locator("#monitorRiskRadar").innerText();
  const checksText=await page.locator("#monitorRisk").innerText();
  const statusText=await page.locator("#monitorStatus").innerText();
  if(!radarText.includes("MODELED STOP-RISK OVERRUNS")||
    !radarText.includes("0.0321")||!radarText.includes("XLM")||
    !checksText.includes("1.5321")||!checksText.includes("1.5000")||
    statusText!=="PAPER RISK REVIEW")
    throw Error(device+" modeled risk overrun not visible across terminal surfaces: "+
      JSON.stringify({radarText,checksText,statusText}).slice(0,1100));
 }finally{
  injectRiskBreach=false;
  await page.evaluate(async()=>{await window.refreshPaperFast(true)});
 }
 // Separate gold Futures mark and open-position equity must expire too.
 await page.evaluate(async()=>{await window.refreshMetals(true)});
 await page.waitForFunction(()=>document.getElementById("metalsTerminal")?.innerText.includes("FUTURES QUOTE FRESH"),null,{timeout:8000});
 injectStaleMetals=true;
 try{
  await page.evaluate(async()=>{await window.refreshMetals(true)});
  const metalText=await page.locator("#metalsTerminal").innerText();
  if(!metalText.includes("PRICE NOT VERIFIED")||!metalText.includes("NOT PRICED")||
     metalText.includes("FUTURES QUOTE FRESH"))
   throw Error(device+" stale Futures quote or mark-to-market still shown as live: "+metalText.slice(0,440));
 }finally{injectStaleMetals=false;}
 await page.evaluate(async()=>{await window.refreshMetals(true)});
 await page.waitForFunction(()=>document.getElementById("metalsTerminal")?.innerText.includes("FUTURES QUOTE FRESH"),null,{timeout:7000});
 const table=await page.locator("#monitorTrades").innerText();
 if(!table.includes("BTC")||!table.includes("ETH")||!table.includes("STOP LOSS"))
  throw Error("Missing readable open trades and stop loss: "+table.slice(0,300));
 // A dedicated NIGHT forward position must appear in the MAIN terminal,
 // while keeping independent capital and quote-gated P&L out of original totals.
 includeNightTestOnlyOpen=true;
 try{
  await page.evaluate(async()=>await window.refreshPaperFast(true));
  await page.waitForFunction(()=>document.querySelectorAll(".monitor-trade-card").length===3,
    null,{timeout:8000});
  const card=await page.locator(".monitor-trade-card").filter({hasText:"NIGHT/USDT"}).innerText();
  const totals=await page.locator("#monitorKpis").innerText();
  const openCount=await page.locator("#terminalOpenCount").innerText();
  if(!card.includes("NIGHT 4H")||!card.includes("STOP LOSS")||
     !card.includes("-0.8000 USDT")||
     !totals.includes("NIGHT 4H EXPERIMENT")||openCount!=="3")
   throw Error(device+" NIGHT independent terminal card/capital broken: "+
     JSON.stringify({card:card.slice(0,340),totals:totals.slice(0,340),openCount}));
  if(mobile)await page.locator('.mobile-terminal-nav [data-terminal-view="positions"]').click();
  await page.locator("#monitorEngine").selectOption("night_volume_4h");
  const filtered=await page.locator(".monitor-trade-card").count();
  if(filtered!==1)throw Error(device+" NIGHT engine filter failed: "+filtered);
  await page.locator("#monitorEngine").selectOption("all");
 }finally{
  includeNightTestOnlyOpen=false;
  await page.evaluate(async()=>await window.refreshPaperFast(true));
 }
 await page.waitForFunction(()=>document.querySelectorAll(".monitor-trade-card").length===2,
   null,{timeout:8000});
 // History always belongs to the SELECTED coin. On mobile, its chart
 // selector is intentionally hidden while the Positions tab is active.
 // Open Chart first, then select SUI through the real visible control.
 if(mobile)await page.locator('.mobile-terminal-nav [data-terminal-view="chart"]').click();
 await page.locator("#chartCoin").selectOption("SUI");
 await page.waitForFunction(()=>window.BasitCoinLedger?.getStatus().coin==="SUI"&&
   window.BasitCoinLedger?.getStatus().historyLoaded===true,
   null,{timeout:11000});
 if(mobile)await page.locator('.mobile-terminal-nav [data-terminal-view="history"]').click();
 else await page.locator('.terminal-side-tab[data-side-view="history"]').click();
 // Navigating to History automatically opens the saved ledger; do not click its toggle twice.
 await page.waitForFunction(()=>!document.getElementById("monitorAllClosedList")?.classList.contains("hidden"),
   null,{timeout:9000});
 await page.locator("#monitorAllClosedList table").first().locator("tbody tr").first().waitFor({timeout:6000});
 // The user retired old SUI Original/Challenger entirely. The history view
 // must show only NEW 4h backtest and NEW 4h forward (not old archives).
 await page.waitForFunction(()=>
   document.getElementById("monitorAllClosedList")?.innerText.includes("SUI NEW 4H STRATEGY")&&
   document.getElementById("monitorAllClosedList")?.innerText.includes("HISTORICAL BACKTEST RECORDS"),
   null,{timeout:10000});
 const allSuiTables=await page.locator("#monitorAllClosedList table").count();
 const newSuiHistoryText=await page.locator("#monitorAllClosedList").innerText();
 if(allSuiTables!==2||
   !newSuiHistoryText.includes("TRAIN")||
   !newSuiHistoryText.includes("Trailing stop")||
   /OLD SUI ORIGINAL|SUI OLD|ARCHIVED SAVED PAPER EXITS|LEGACY SUI/i.test(newSuiHistoryText)||
   await page.locator("#monitorAllClosedList [data-sui-history-at]").count()!==1)
  throw Error(device+" New SUI strategy/backtest rows missing or obsolete paper history leaked: "+
   JSON.stringify({allSuiTables,newSuiHistoryText}).slice(0,750));
 // Open one NEW 4h historical simulated trade and inspect its verified candles.
 await page.locator("#monitorAllClosedList [data-sui-history-kind='backtest']").first().click();
 await page.waitForTimeout(1400);
 const canvas=await page.locator("#tvChart canvas").count();
 if(canvas<1)throw Error("TradingView interactive canvas missing");
 // Select SUI through the REAL UI so the chart, coin PnL, and history all
 // switch together. Programmatic chart-only navigation deliberately does not
 // change the parent selected-coin context.
 await page.locator("#chartCoin").selectOption("SUI");
 await page.waitForFunction(()=>window.BasitTradeChart?.getStatus().coin==="SUI"&&
    window.BasitTradeChart?.getStatus().dataCoin==="SUI"&&
    window.BasitTradeChart?.getStatus().candles===320&&
    window.BasitTradeChart?.getStatus().visibleSuiBacktestMarkers===2&&
    window.BasitTradeChart?.getStatus().suiHistoricalFocus===true,
    null,{timeout:15000});
 const suiChart=await page.evaluate(()=>({
  ...window.BasitTradeChart.getStatus(),
  disabled:document.getElementById("chartEngine")?.disabled,
  label:document.querySelector("#chartEngine option[value='both']")?.textContent
 }));
 const suiSummary=await page.locator("#suiBacktestSummary").innerText();
 await page.waitForFunction(()=>window.BasitCoinLedger?.getStatus().coin==="SUI"&&
   window.BasitCoinLedger?.getStatus().historyLoaded&&
   window.BasitCoinLedger?.getStatus().historicalTrades===1,
   null,{timeout:9000});
 const suiCoinRecord=await page.locator("#coinLedgerResearchHistory").innerText();
 const suiCoinSummary=await page.locator("#coinLedgerSummary").innerText();
 if(!suiCoinRecord.includes("HISTORICAL STRATEGY BACKTEST")||
   !suiCoinRecord.includes("0.70")||!suiCoinSummary.includes("1 SIMULATED")||
   !suiCoinSummary.includes("NO RETAINED EXITS"))
  throw Error(device+" SUI independent historical PnL got mixed with zero forward paper exits: "+
   JSON.stringify({suiCoinRecord:suiCoinRecord.slice(0,450),suiCoinSummary:suiCoinSummary.slice(0,550)}));
 if(suiChart.engine!=="both"||suiChart.timeframe!=="4h"||!suiChart.disabled||
   suiChart.closed!==0||!suiChart.label.includes("SUI 4H")||
   suiChart.newSuiHistoricalTrades!==1||
   suiChart.visibleSuiBacktestMarkers!==2||suiChart.historicalModeledLevelLines<4||
   !suiSummary.includes("1 simulated closed trades")||
   !suiSummary.includes("HISTORICAL ONLY")||
   await page.locator("#suiHistoryControls").evaluate(el=>el.classList.contains("hidden")))
  throw Error(device+" new SUI 4H historical trades not automatically visible: "+
   JSON.stringify({suiChart,suiSummary}));
 // Returning to current candles MUST NOT resurrect retired SUI markers or
 // an archived strategy toggle.
 await page.locator("#suiReturnLive").click({force:true});
 await page.waitForFunction(()=>window.BasitTradeChart?.getStatus().coin==="SUI"&&
   window.BasitTradeChart?.getStatus().suiHistoricalFocus===false&&
   window.BasitTradeChart?.getStatus().historicalCandleWindow===false,
   null,{timeout:12000});
 if(await page.locator("#suiShowArchive").count()!==0||
   /OLD SUI ORIGINAL|ARCHIVED SAVED PAPER EXITS/i.test(await page.locator("#monitorAllClosedList").innerText()))
  throw Error(device+" old SUI archive controls/history remain visible despite 4h-only strategy routing");
 // Click an actual hypothetical historical trade's View-chart link. The fixture
 // uses real-shaped bounded Binance candles, NEVER synthesizes a saved paper fill.
 if(mobile)await page.locator('.mobile-terminal-nav [data-terminal-view="history"]').click();
 else await page.locator('.terminal-side-tab[data-side-view="history"]').click();
 const btButton=page.locator("#monitorAllClosedList [data-sui-history-kind='backtest']").first();
 await btButton.click();
 await page.waitForFunction(()=>window.BasitTradeChart?.getStatus().coin==="SUI"&&
   window.BasitTradeChart?.getStatus().historicalCandleWindow===true&&
   window.BasitTradeChart?.getStatus().visibleSuiBacktestMarkers===2&&
   window.BasitTradeChart?.getStatus().historicalModeledLevelLines>=4&&
   window.BasitTradeChart?.getStatus().priceLineSource==="LAST_CLOSED_CANDLE_DELAYED"&&
   document.getElementById("chartConnection")?.textContent==="HISTORICAL · NOT LIVE",
   null,{timeout:15000});
 const historical=await page.evaluate(()=>window.BasitTradeChart.getStatus());
 if(historical.livePriceLineVisible!==false||historical.priceLineSource!=="LAST_CLOSED_CANDLE_DELAYED"||
   !(await page.locator("#chartLivePositions").innerText()).includes("Current forward paper positions and their live P&L are intentionally hidden")||
   (await page.locator("#chartConnection").innerText())!=="HISTORICAL · NOT LIVE")
  throw Error(device+" past SUI chart incorrectly labeled as live: "+JSON.stringify(historical));
 await page.locator("#chartLatest").click({force:true});
 await page.waitForFunction(()=>window.BasitTradeChart?.getStatus().historicalCandleWindow===false,
   null,{timeout:10000});
 // NIGHT also must show only its independent 4h ledger, never the old engines.
 await page.evaluate(()=>window.BasitTradeChart?.setCoin("NIGHT"));
 await page.waitForFunction(()=>window.BasitTradeChart?.getStatus().dataCoin==="NIGHT"&&
   window.BasitTradeChart?.getStatus().candles===320,null,{timeout:10000});
 const nightChart=await page.evaluate(()=>({
  ...window.BasitTradeChart.getStatus(),
  disabled:document.getElementById("chartEngine")?.disabled,
  label:document.querySelector("#chartEngine option[value='both']")?.textContent
 }));
 if(nightChart.engine!=="both"||nightChart.timeframe!=="4h"||!nightChart.disabled||
   nightChart.closed!==0||!nightChart.label.includes("NIGHT 4H"))
  throw Error(device+" NIGHT new-only chart failed: "+JSON.stringify(nightChart));
 // NIGHT must display its OWN backtest trades separate from saved forward
 // exits, never the old engines' records.
 // Use the real coin selection change; a programmatic chart setCoin changes
 // candles only and intentionally does not change the selected journal coin.
 await page.evaluate(()=>{
  const select=document.getElementById("chartCoin");
  select.value="BTC";select.dispatchEvent(new Event("change",{bubbles:true}));
  select.value="NIGHT";select.dispatchEvent(new Event("change",{bubbles:true}));
 });
 // Coin selection intentionally returns mobile users to the chart. Reopen
 // History to verify the selected coin's independent saved records.
 if(mobile)await page.locator('.mobile-terminal-nav [data-terminal-view="history"]').click();
 await page.waitForFunction(()=>{
   const host=document.getElementById("monitorAllClosedList"),t=host?.innerText??"";
   return t.includes("NIGHT · FULL HISTORICAL 4H BACKTEST")&&
    t.includes("NIGHT · SAVED FORWARD PAPER TRADES")&&
    t.includes("1 actual saved forward exits")&&
    t.includes("1 hypothetical exits")&&
    host.querySelectorAll("table tbody tr").length===2;
  },null,{timeout:12000});
 const nightHistoryText=await page.locator("#monitorAllClosedList").innerText();
 const tables=page.locator("#monitorAllClosedList table");
 const tableCount=await tables.count();
 const forwardRows=tableCount>0?await tables.first().locator("tbody tr").count():0;
 const historicalRows=tableCount>1?await tables.nth(1).locator("tbody tr").count():0;
 if(tableCount!==2||forwardRows!==1||historicalRows!==1||
   !nightHistoryText.includes("UNQUALIFIED")||
   !nightHistoryText.includes("TRAIN")||
   !/stop/i.test(nightHistoryText)||
   /SUI OLD ORIGINAL|SUI OLD CHALLENGER/.test(nightHistoryText))
  throw Error(device+" NIGHT forward/backtest history separation failed: "+
   JSON.stringify({tableCount,forwardRows,historicalRows,text:nightHistoryText.slice(0,550)}));
 // Gold and silver use their own verified Futures paper history, NEVER a
 // made-up share of Spot realized P&L. Check the same selected-coin screen.
 await page.evaluate(()=>{
  const select=document.getElementById("chartCoin");
  select.value="XAU";select.dispatchEvent(new Event("change",{bubbles:true}));
 });
 await page.waitForFunction(()=>window.BasitCoinLedger?.getStatus().coin==="XAU"&&
  window.BasitCoinLedger?.getStatus().historyLoaded,null,{timeout:10000});
 const goldText=await page.locator("#coinLedgerSummary").innerText();
 if(!goldText.includes("Independent Futures paper")||
   !goldText.includes("-5.00")||
   !goldText.includes("Futures ledger realized P&L")||
   (await page.locator("#coinLedgerRecordList table tbody tr").count())!==2)
  throw Error(device+" gold separate Futures PnL/historical records broken: "+goldText.slice(0,700));
 await page.evaluate(()=>{
  const select=document.getElementById("chartCoin");
  select.value="XAG";select.dispatchEvent(new Event("change",{bubbles:true}));
 });
 await page.waitForFunction(()=>window.BasitCoinLedger?.getStatus().coin==="XAG"&&
  window.BasitCoinLedger?.getStatus().historyLoaded,null,{timeout:9000});
 if(!(await page.locator("#coinLedgerSummary").innerText()).includes("NO RETAINED EXITS"))
  throw Error(device+" silver empty ledger claims fabricated results");
 // All 31 configured symbols must remain selectable, including disabled TON,
 // independent XAU/XAG, SUI/NIGHT special paper, and as-yet untested coins.
 await page.waitForFunction(()=>window.BasitCoinLedger?.getStatus().allAssetsLoaded===true,
   null,{timeout:15000});
 const allStatus=await page.evaluate(()=>window.BasitCoinLedger.getStatus());
 const rows=page.locator("#coinCoverageList [data-coin-coverage]");
 if(allStatus.assetsTotal!==COINS.length||allStatus.assetsChecked!==COINS.length||
    allStatus.assetsUnavailable.length!==0||
    await rows.count()!==COINS.length||
    await page.locator("#chartCoin option").count()!==COINS.length||
    await page.locator("#coinList .coin-item").count()!==COINS.length)
  throw Error(device+" all-coin coverage missing configured assets: "+
   JSON.stringify({allStatus,rows:await rows.count(),
    chartOptions:await page.locator("#chartCoin option").count(),
    watchlist:await page.locator("#coinList .coin-item").count()}));
 const btcCoverage=await page.locator('[data-coin-coverage="BTC"]').textContent();
 const ethCoverage=await page.locator('[data-coin-coverage="ETH"]').textContent();
 const suiCoverage=await page.locator('[data-coin-coverage="SUI"]').textContent();
 const metalCoverage=await page.locator('[data-coin-coverage="XAU"]').textContent();
 const tonCoverage=await page.locator('[data-coin-coverage="TON"]').textContent();
 if(!btcCoverage.includes("+3.25")||!btcCoverage.includes("-2.50")||
    !ethCoverage.includes("NO SAVED LEDGER")||!ethCoverage.includes("-3.12")||
    !suiCoverage.includes("4H forward paper")||
    !metalCoverage.includes("Futures paper")||
    !tonCoverage.includes("Scanner OFF"))
  throw Error(device+" all-coin evidence labels incorrect: "+
    JSON.stringify({btcCoverage,ethCoverage,suiCoverage,metalCoverage,tonCoverage}).slice(0,1500));
 // Every coin must load its OWN dedicated history and not retain previous
 // selection's totals. Fixture assets without an existing saved ledger stay
 // explicit (never gain a fabricated zero or imported neighbor's trades).
 const allSeen=[];
 for(const asset of COINS){
  await page.evaluate(c=>{
   const menu=document.getElementById("chartCoin");
   menu.value=c;menu.dispatchEvent(new Event("change",{bubbles:true}));
  },asset);
  await page.waitForFunction(c=>{
   const d=window.BasitCoinLedger?.getStatus();
   return d?.coin===c&&d.historyLoaded===true&&
    document.getElementById("coinLedgerHeading")?.textContent?.startsWith(c+" · ");
  },asset,{timeout:12000});
  const summaryText=await page.locator("#coinLedgerSummary").innerText();
  const expectedOriginal=!(["SUI","NIGHT","XAU","XAG"].includes(asset));
  if(expectedOriginal&&!summaryText.includes(asset+" · ORIGINAL NET REALIZED P&L"))
   throw Error(device+" selected "+asset+" missing Original PnL/availability: "+
    summaryText.slice(0,500));
  if(asset==="ETH"&&(summaryText.includes("BTC · ORIGINAL")||
     !summaryText.includes("ETH · CHALLENGER NET REALIZED P&L")))
   throw Error(device+" ETH shows cross-coin PnL");
  allSeen.push(asset);
 }
 if(allSeen.length!==COINS.length||new Set(allSeen).size!==COINS.length)
  throw Error(device+" did not test every coin");
 console.log("ALL_31_ASSET_DATA_QA "+JSON.stringify({device,
  configured:COINS.length,verifiedHistoryPanels:allSeen.length,
  originalChallengerIsolated:true,metalsSeparated:true,noFakeProfit:true,
  watchlistCount:await page.locator("#coinList .coin-item").count()}));
 // Test in-UI all-coin search and row-click navigation to the same chart.
 await page.locator("#coinCoveragePanel summary").click({force:true});
 await page.locator("#coinCoverageSearch").fill("FIL");
 if(await page.locator("#coinCoverageList [data-coin-coverage]").count()!==1)
  throw Error(device+" all-coin coverage search failed to filter only FIL");
 await page.locator(mobile?'[data-open-coverage-card="FIL"]':
  '[data-open-coverage-coin="FIL"]').click();
 await page.waitForFunction(()=>window.BasitCoinLedger?.getStatus().coin==="FIL"&&
   window.BasitTradeChart?.getStatus().coin==="FIL",
   null,{timeout:10000});
 await page.locator("#coinCoverageSearch").fill("");
 if(await page.locator("#coinCoverageList [data-coin-coverage]").count()!==COINS.length)
  throw Error(device+" clearing all-coin coverage search lost records");
 // Visually audit the ACTUAL on-screen mobile layout, not only hidden DOM
 // table rows: the full Original/Challenger amounts must be legible in cards.
 if(mobile){
  const layout=await page.evaluate(()=>({
   cards:document.querySelectorAll(".coin-coverage-mobile-card").length,
   cardsVisible:getComputedStyle(document.querySelector(".coin-coverage-mobile-cards")).display,
   tableVisible:getComputedStyle(document.querySelector(".coin-coverage-scroll")).display,
   scrollClient:document.querySelector(".coin-coverage-mobile-cards")?.clientWidth,
   scrollFull:document.querySelector(".coin-coverage-mobile-cards")?.scrollWidth}));
  const first=await page.locator('.coin-coverage-mobile-card[data-coverage-card="BTC"]').innerText();
  if(layout.cards!==COINS.length||layout.cardsVisible==="none"||
    layout.tableVisible!=="none"||layout.scrollFull>layout.scrollClient+3||
    !first.includes("ORIGINAL")||!first.includes("CHALLENGER")||
    !first.includes("+3.25")||!first.includes("-2.50"))
   throw Error("Mobile coverage visual clipping or missing PnL: "+
    JSON.stringify({layout,first:first.slice(0,400)}));
 }
 // The next tests interact with the actual chart; on mobile it must be visible.
 if(mobile)await page.locator('.mobile-terminal-nav [data-terminal-view="chart"]').click();
 await page.evaluate(()=>window.BasitTradeChart?.setCoin("BTC"));
 await page.waitForFunction(()=>
  window.BasitTradeChart?.getStatus().coin==="BTC"&&
  window.BasitTradeChart?.getStatus().dataCoin==="BTC"&&
  window.BasitTradeChart?.getStatus().candles===320&&
  window.BasitCoinLedger?.getStatus().coin==="BTC"&&
  document.getElementById("mainCoin")?.textContent==="BTC"&&
  document.getElementById("coinLedgerHeading")?.textContent?.startsWith("BTC · "),
   null,{timeout:12000});
 await page.locator("#chartActivityToggle").click();
 await page.locator("#chartClosedTab").click();
 if(!await page.locator("#chartClosedTab").evaluate(el=>el.classList.contains("selected")))
  throw Error("Closed-trade chart tab did not respond");
 await page.locator("#chartZoomIn").click();
 await page.locator("#chartZoomOut").click();
 await page.locator("#chartFit").click();
 await page.locator("#chartExpand").click();
 if(!await page.locator("#terminalChart").evaluate(e=>e.classList.contains("chart-maximized")))
   throw Error("Full-screen chart did not expand");
 const rect=await page.locator("#terminalChart").boundingBox();
 if(!rect||rect.width<viewport.width*.90||rect.height<viewport.height*.80)
   throw Error("Expanded chart does not cover viewport "+JSON.stringify(rect));
 await page.keyboard.press("Escape");
 if(await page.locator("#terminalChart").evaluate(e=>e.classList.contains("chart-maximized")))
   throw Error("Escape did not exit expanded chart");
 const chart=await page.evaluate(()=>window.BasitTradeChart.getStatus());
 if(chart.candles!==320||chart.visibleTradeMarkers<2)
  throw Error("Candlestick chart missing verified saved arrows: "+JSON.stringify(chart));
 if(mobile)await page.locator('.mobile-terminal-nav [data-terminal-view="positions"]').click();
 else await page.locator('.terminal-side-tab[data-side-view="positions"]').click();
 await page.locator("#monitorCoinSearch").fill("BTC");
 try{
  await page.waitForFunction(()=>document.getElementById("monitorCoinSearch")?.value==="BTC"&&
   document.querySelectorAll(".monitor-trade-card").length===1,
   null,{timeout:6000});
 }catch(e){
  const debug=await page.evaluate(()=>({
   query:document.getElementById("monitorCoinSearch")?.value,
   engine:document.getElementById("monitorEngine")?.value,
   side:document.getElementById("monitorSide")?.value,
   count:document.querySelectorAll(".monitor-trade-card").length,
   status:document.getElementById("monitorTradeCount")?.innerText}));
  throw Error(device+" Coin filter did not work: "+JSON.stringify(debug));
 }
 await page.locator("#monitorResetFilters").click();
 try{
  await page.waitForFunction(()=>document.getElementById("monitorCoinSearch")?.value===""&&
   document.querySelectorAll(".monitor-trade-card").length===2,
   null,{timeout:6000});
 }catch(e){
  const debug=await page.evaluate(()=>({
   query:document.getElementById("monitorCoinSearch")?.value,
   engine:document.getElementById("monitorEngine")?.value,
   side:document.getElementById("monitorSide")?.value,
   count:document.querySelectorAll(".monitor-trade-card").length,
   status:document.getElementById("monitorTradeCount")?.innerText}));
  throw Error(device+" Clear filters did not work: "+JSON.stringify(debug));
 }
 if(mobile){
  const nav=page.locator(".mobile-terminal-nav");
  if(!await nav.isVisible())throw Error("Mobile terminal bottom navigation missing");
  if(await nav.locator("[data-terminal-view]").count()!==4)throw Error("Expected four mobile navigation choices");
  await nav.locator('[data-terminal-view="markets"]').click();
  if(!await page.locator("#coinList").isVisible())throw Error("Mobile Markets does not show watchlist");
  await page.locator('[data-coin="ETH"]').click();
  if(!await page.locator("#terminalChart").isVisible())throw Error("Selecting mobile coin did not return to chart");
  if(await page.locator("#chartCoin").inputValue()!=="ETH")
   throw Error("Mobile coin selection failed to update chart");
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
  if(overflow>2)throw Error("Mobile screen horizontally overflows viewport by "+overflow+"px");
 }
 // Test new saved paper trade notification fields without opening a broker order.
 await page.evaluate(saved=>{
  // Retain the exact saved fixture identities; changing timestamps would
  // fabricate old trades as new browser alerts.
  window.trackNewPaperPositions([...saved.positions,{engine:"baseline",coin:"XRP",side:"LONG",
   entryAt:Date.now(),entry:1.05,stop:1.0,target:1.12,targetActive:true,
   notionalUSDT:120,timeframe:"30m",strategy:"trend_pullback"}],saved.latestExits);
 },tradeAudit());
 // The UI intentionally queues every existing saved event; older alerts may
 // appear ahead of the newly recorded XRP fixture. Walk the actual Next queue
 // instead of assuming the most recently added event is always displayed first.
 let targetTitle="",notice="",alertSteps=0;
 for(;alertSteps<12;alertSteps++){
  targetTitle=await page.locator("#monitorNewTradeTitle").innerText();
  notice=await page.locator("#monitorNewTradeDetail").innerText();
  if(targetTitle.includes("XRP"))break;
  if(await page.locator("#monitorNewTrade").evaluate(e=>e.classList.contains("hidden")))
   throw Error(device+" new XRP alert not visible in the saved-event queue");
  await page.locator("#monitorNewTradeDismiss").click();
 }
 if(!targetTitle.includes("XRP")||!notice.includes("Entry")||
    !notice.includes("SL")||!notice.includes("TP")||
    !notice.includes("Size")||!notice.includes("30m"))
  throw Error(device+" new XRP paper alert missing after "+alertSteps+
   " queued events: "+JSON.stringify({targetTitle,notice}));
 await page.locator("#monitorNewTradeDismiss").click();
 await page.screenshot({path:"reports/live-browser/interactive-monitor-"+device+".png",
  fullPage:true,animations:"disabled"});
 if(errors.length)throw Error(device+" browser errors: "+errors.join(" | ").slice(0,900));
 const row={device,open,chart,canvas,history:2,terminalLayout:"3-pane",fullscreenChart:true,mobileNavigation:mobile?4:null,livePnlChanged:true,firstMark:pnlBefore,nextMark:pnlAfter,pageStatus:response?.status(),errors};
 console.log("LIVE_MONITOR_VISUAL_QA "+JSON.stringify(row));
 await ctx.close();return row;
}
// This reproduces the ACTUAL authenticated portal regression: a mobile tab
// can have the new main app but fail to load /coin-ledger.js. The selected
// DOGE chart MUST still show DOGE Original equity P&L and closed exit rows
// by using the already verified /api/status + /api/paper/DOGE fallback.
async function runMissingLedgerFallback(browser){
 const ctx=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:2,
  isMobile:true,hasTouch:true});
 const page=await ctx.newPage(),errors=[];
 page.on("pageerror",error=>errors.push(error.message));
 await page.route("**/coin-ledger.js",route=>route.fulfill({
  status:200,contentType:"text/javascript",
  body:"// SIMULATED SCRIPT UNAVAILABLE: production login-gateway regression test"
 }));
 await page.route("**/api/chart?*",route=>route.fulfill({
  status:200,contentType:"application/json",
  body:JSON.stringify(chartData(new URL(route.request().url())))
 }));
 const exits=[
  {side:"SHORT",entryPrice:.06,exitPrice:.059,netPnl:2.50,reason:"TRAIL_STOP",
   entryTime:new Date(now-4000000).toISOString(),exitTime:new Date(now-3500000).toISOString()},
  {side:"LONG",entryPrice:.056,exitPrice:.058,netPnl:1.75,reason:"TAKE_PROFIT",
   entryTime:new Date(now-3200000).toISOString(),exitTime:new Date(now-2800000).toISOString()},
  {side:"SHORT",entryPrice:.061,exitPrice:.059,netPnl:2.49,reason:"TRAIL_STOP",
   entryTime:new Date(now-2000000).toISOString(),exitTime:new Date(now-1400000).toISOString()}
 ];
 const dogeMark=()=>({engine:"baseline",coin:"DOGE",side:"SHORT",entry:.05987,
  stop:.061084,target:.057981,netUnrealizedUSDT:-1.942,
  quoteAgeMs:35,markStatus:"FRESH_EXECUTABLE_SIDE_ESTIMATE"});
 const status=await (await fetch(origin+"/api/status")).json();
 const makeStatus=()=>{
  const data=JSON.parse(JSON.stringify(status));
  data.paper??={};
  data.paper.DOGE={...(data.paper.DOGE??{}),tradeCount:3,
   initialCapitalUSDT:1000,realizedEquity:1006.74,realizedNetPnlUSDT:6.74,
   open:true,position:{side:"SHORT",entryPrice:.05987,stopPrice:.061084,
    targetPrice:.057981,targetActive:true,qty:500,
    entryTime:now-420000,exitMode:"fixed",trailActive:false}};
  data.paperMarks={at:new Date().toISOString(),positions:[dogeMark()]};
  data.systemAudit??={};
  data.systemAudit.positions=[{coin:"DOGE",engine:"baseline",side:"SHORT",
    entry:.05987,stop:.061084,entryAt:new Date(now-420000).toISOString()}];
  return data;
 };
 await page.route("**/api/status",route=>route.fulfill({
  status:200,contentType:"application/json",body:JSON.stringify(makeStatus())
 }));
 await page.route("**/api/paper/DOGE",route=>route.fulfill({
  status:200,contentType:"application/json",
  body:JSON.stringify({ledger:{coin:"DOGE",trades:exits,events:[]},paperOnly:true})
 }));
 await page.route("**/api/paper/live-ticker",route=>{
  const d=makeStatus();
  route.fulfill({status:200,contentType:"application/json",
   body:JSON.stringify({mode:"PAPER_ONLY_LIVE_SNAPSHOT",liveOrders:false,
    at:new Date().toISOString(),paperMarks:d.paperMarks,
    systemAudit:d.systemAudit,stopGateAudit:d.stopGateAudit??{},
    marketQuotes:d.marketQuotes??null,baselineRealizedNet:6.74})});
 });
 await page.route("**/api/markets/metals",route=>route.fulfill({
  status:200,contentType:"application/json",body:JSON.stringify(metalsSnapshot())
 }));
 const response=await page.goto(origin,{waitUntil:"domcontentloaded",timeout:25000});
 if(!response?.ok())throw Error("Fallback test could not open Trading Terminal");
 await page.waitForFunction(()=>window.BasitTradeChart?.getStatus().connected===true&&
  document.querySelectorAll("#chartCoin option").length===COINS.length,
  null,{timeout:12000});
 await page.locator("#chartCoin").selectOption("DOGE");
 await page.waitForFunction(()=>{
  const name=document.getElementById("chartCoinLedgerTitle")?.textContent??"";
  const kpi=document.getElementById("chartCoinLedgerKpis")?.innerText??"";
  return name.startsWith("DOGE · ORIGINAL")&&
   kpi.includes("+6.74 USDT")&&kpi.includes("-1.94 USDT")&&
   document.getElementById("coinLedgerRecordsTitle")?.textContent?.startsWith("DOGE · ")&&
   document.querySelectorAll("#chartCoinRecentTrades .chart-coin-recent-row").length===3;
 },null,{timeout:16000});
 const text=await page.locator("#chartCoinDashboard").innerText();
 const list=await page.locator("#coinLedgerRecordList").innerText();
 const actual=await page.evaluate(()=>({
  title:document.getElementById("chartCoinLedgerTitle")?.textContent,
  recordTitle:document.getElementById("coinLedgerRecordsTitle")?.textContent,
  chartCoin:window.BasitTradeChart?.getStatus().coin,
  liquidity:window.BasitTradeChart?.getStatus().liquidityZones,
  hasScript:typeof window.BasitCoinLedger!=="undefined"}));
 if(actual.hasScript||actual.chartCoin!=="DOGE"||
   text.includes("Loading saved closed trades for BTC")||list.includes("BTC ·")||
   !list.includes("DOGE")||!text.includes("ORIGINAL · CLOSED TRADES")||
   !text.includes("REALIZED + OPEN")||errors.length)
  throw Error("Android missing-ledger fallback failed: "+
   JSON.stringify({actual,text:list.slice(0,700),errors}).slice(0,1700));
 await page.screenshot({path:"reports/live-browser/doge-original-fallback-no-history-script-mobile.png",
  fullPage:true,animations:"disabled"});
 console.log("DOGE_ANDROID_LOGIN_MISSING_LEDGER_FALLBACK_QA "+
  JSON.stringify({sameCoin:true,realizedNetUSDT:6.74,openUSDT:-1.942,
   savedExits:3,scriptIntentionallyUnavailable:true,chartCoin:actual.chartCoin,
   liquidityZones:actual.liquidity.length,errors:[]}));
 await ctx.close();
}
async function runLeveragePageGuest(browser){
 const results=[];
 for(const mobile of [false,true]){
  const device=mobile?"mobile":"desktop",viewport=mobile?{width:390,height:844}:{width:1440,height:900};
  const ctx=await browser.newContext({viewport,isMobile:mobile,hasTouch:mobile,deviceScaleFactor:1});
  const page=await ctx.newPage(),errors=[],assets={};
  page.on("pageerror",error=>errors.push(String(error.message).slice(0,240)));
  page.on("response",response=>{
   const path=new URL(response.url()).pathname;
   if(path==="/leverage.js"||path==="/leverage.css")assets[path]=response.status();
  });
  const response=await page.goto(origin+"/leverage",{waitUntil:"domcontentloaded",timeout:20000});
  await page.waitForSelector("#authGate",{state:"visible",timeout:5000});
  await page.waitForTimeout(300);
  const row={
   device,status:response?.status()??null,title:await page.title(),
   authGate:await page.locator("#authGate").isVisible(),
   tradingAppHidden:await page.locator("#tradingApp").evaluate(el=>el.hidden),
   passwordInputCount:await page.locator("#adminToken[type=password]").count(),
   leverageLink:await page.locator('a[href="/leverage"]').count(),
   assets,mobileBreakpoint:await page.evaluate(()=>matchMedia("(max-width:720px)").matches),
   horizontalOverflow:await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2),
   errors
  };
  const anon=await page.request.get(origin+"/api/paper/v4/leverage",{timeout:8000});
  row.anonymousApiStatus=anon.status();
  const anonBody=await anon.text();
  row.anonymousApiBlocked=[401,503].includes(anon.status());
  row.anonymousApiContainsNoPositions=!/"positions"|"closed"|"netPnlUSDT"/.test(anonBody);
  await page.screenshot({path:"reports/live-browser/leverage-guest-"+device+".png",
   fullPage:true,animations:"disabled"});
  if(row.status!==200||!row.title.includes("Leverage Trading")||
   !row.authGate||!row.tradingAppHidden||row.passwordInputCount!==1||
   row.assets["/leverage.js"]!==200||row.assets["/leverage.css"]!==200||
   !row.anonymousApiBlocked||!row.anonymousApiContainsNoPositions||
   (mobile&&!row.mobileBreakpoint)||row.horizontalOverflow||errors.length)
    throw Error("Leverage page guest QA failed: "+JSON.stringify(row));
  results.push(row);console.log("LEVERAGE_PAGE_GUEST_QA "+JSON.stringify(row));
  await ctx.close();
 }
 return results;
}
let browser;
try{
 await ready();await mkdir("reports/live-browser",{recursive:true});
 browser=await chromium.launch({channel:"chrome",headless:true,args:["--no-sandbox"]});
 const results=[];
 for(const device of ["desktop","mobile"])results.push(await runDevice(browser,device));
 await runMissingLedgerFallback(browser);
 const leveragePage=await runLeveragePageGuest(browser);
 await writeFile("reports/live-browser/interactive-monitor-results.json",
  JSON.stringify({source:"LOCAL_DEVELOPMENT_SERVER_SYNTHETIC_UI_FIXTURE",results,leveragePage},null,2));
}finally{
 if(browser)await browser.close().catch(()=>{});
 server.kill("SIGTERM");
 await rm(dir,{recursive:true,force:true}).catch(()=>{});
}
