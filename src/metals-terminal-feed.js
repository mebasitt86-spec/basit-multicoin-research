// Verified, read-only gateway for the EXISTING independent metals PAPER futures lab.
// No fills are created, trades never cross ledgers, no broker orders are possible.
import {chartTradingData} from "./trade-chart.js";
import {explainGoldPaperEntry} from "./gold-liquidity-review.js";
const LAB="https://basit-futures-research-lab-production.up.railway.app";
export const METAL_TF={XAU:["30m","1h","4h"],XAG:["15m","30m","1h","4h"]};
export const METALS=["XAU","XAG"];
const positive=v=>typeof v==="number"&&Number.isFinite(v)&&v>0?v:null;
async function get(path,fetcher=fetch){
 const response=await fetcher(LAB+path,{headers:{Accept:"application/json"},signal:AbortSignal.timeout(9500)});
 if(!response.ok)throw Error("Metal research feed HTTP "+response.status);
 return response.json();
}
export function metalMarketStatus(raw){
 if(!raw||raw.mode!=="PAPER_ONLY"||raw.realOrders!==false||!raw.assets)
  throw Error("Invalid separate metals paper feed");
 const assets=Object.fromEntries(METALS.map(coin=>{
  const b=raw.assets[coin]??{},p=raw.profiles?.[coin]??{};
  const active=b.marketPriceFresh===true;
  const position=b.position??null;
  const net=active&&position&&Number.isFinite(b.unrealizedNetExitEstimateUSDT)?
    b.unrealizedNetExitEstimateUSDT:null;
  const equity=Number.isFinite(b.realizedEquityUSDT)?b.realizedEquityUSDT:null;
  return [coin,{
   coin,source:"BINANCE_USDM_TRADFI_FUTURES_MARK_BID_ASK",paperOnly:true,
   timeframe:p.timeframe??(coin==="XAU"?"30m":"15m"),
   strategy:p.strategy??null,quoteFresh:active,
   mark:active?positive(b.quote?.mark):null,
   bid:active?positive(b.quote?.bid):null,
   ask:active?positive(b.quote?.ask):null,
   quoteAt:active?b.quote?.markAt??null:null,
   open:!!position,side:position?.side??null,
   entry:positive(position?.entry),stop:positive(position?.stop),target:positive(position?.target),
   quantity:positive(position?.qty),trailChanges:position?.trailingUpdates??0,
   pending:!!b.pending,initialCapital:Number.isFinite(b.initialCapitalUSDT)?b.initialCapitalUSDT:null,
   realizedEquity:equity,markToMarketEquity:active&&Number.isFinite(b.markToMarketEquityUSDT)?
    b.markToMarketEquityUSDT:position?null:equity,
   unrealizedNet:position?net:0,
   closed:Number.isInteger(b.tradeCount)?b.tradeCount:(b.trades?.length??0),
   issues:Array.isArray(b.issues)?b.issues.slice(-3):[]
  }];
 }));
 const gc=raw.goldChallenger;
 const goldChallenger=gc&&gc.strategy==="gold_sweep_confirmation_v1"&&gc.paperOnly===true&&gc.realOrders===false?
  {strategy:gc.strategy,experimental:true,paperOnly:true,independent:true,
   entrySource:"CONFIRMED_30M_SWEEP_NEXT_CANDLE",
   closed:Number.isInteger(gc.tradeCount)?gc.tradeCount:null,
   realizedPnl:Number.isFinite(gc.realizedPnl)?gc.realizedPnl:null,
   equity:Number.isFinite(gc.equity)?gc.equity:null,
   pending:gc.pending?.side??null,
   waitingForSafeSpread:gc.pending?.spreadWaitLogged===true,
   quoteFresh:gc.quoteFresh===true,
   entryQuoteEligible:gc.entryQuoteEligible===true,
   observedSpreadPct:Number.isFinite(gc.observedSpreadPct)?gc.observedSpreadPct:null,
   orderflow:gc.orderflow?.source==="BINANCE_XAUUSDT_FUTURES_FORWARD_OBSERVATIONS"?{
    depth:gc.orderflow.depth??null,
    taker60s:gc.orderflow.taker60s??null,
    taker5m:gc.orderflow.taker5m??null,
    useForAutoEntries:false,visibleLimitOrdersOnly:true
   }:null,
   riskPolicy:gc.riskPolicy??null,
   goldRegime:gc.goldRegime??null,
   historicalFunnel:gc.historicalFunnel?.source==="CLOSED_HISTORICAL_XAU_30M_CANDLE_RULE_REPLAY_ONLY"?
     {source:gc.historicalFunnel.source,candles:gc.historicalFunnel.candles,
      stages:gc.historicalFunnel.stages,from:gc.historicalFunnel.from,
      to:gc.historicalFunnel.to,recent:(gc.historicalFunnel.recent??[]).slice(-8),
      paperTradesCreated:0,notPerformance:true}:null,
   signalAudit:gc.signalAudit?.version===1?{
    processed:gc.signalAudit.processed,stages:gc.signalAudit.stages,
    recent:(gc.signalAudit.recent??[]).slice(-8),
    latestAt:gc.signalAudit.latestAt
   }:null,
   lastSignalDecision:gc.lastSignalDecision??null,
   lastRiskReview:gc.lastRiskReview??null,
   forwardEvidence:gc.forwardEvidence?.paperOnly===true?gc.forwardEvidence:null,
   open:!!gc.position,side:gc.position?.side??null,
   entry:positive(gc.position?.entry),stop:positive(gc.position?.stop),
   target:positive(gc.position?.target),quantity:positive(gc.position?.qty),
   unrealizedNet:gc.position&&Number.isFinite(gc.unrealizedNetExitEstimateUSDT)?
     gc.unrealizedNetExitEstimateUSDT:gc.position?null:0}
  :null;
 return {mode:"READ_ONLY_SEPARATE_METALS_TERMINAL",paperOnly:true,realOrders:false,
  asOf:raw.asOf??null,metals:assets,goldChallenger,
  disclaimer:"Separate 2x simulated Futures ledgers. Do not add metals capital/P&L to the Binance Spot paper ledgers. Funding, borrowing, liquidation and broker fills are not modeled."};
}

// Read-only historical records from the SAME verified independent metals lab.
// Never replace missing individual trade rows with manufactured P&L entries.
export async function fetchMetalsPaperTradeHistory(coin,fetcher=fetch){
 if(!METALS.includes(coin))throw Error("Unsupported metals coin");
 const raw=await get("/metals/api/status",fetcher);
 if(raw?.mode!=="PAPER_ONLY"||raw.realOrders!==false||!raw.assets?.[coin])
  throw Error("Invalid independent metals PAPER history source");
 const a=raw.assets[coin],source=Array.isArray(a.trades)?a.trades:null;
 const validNum=v=>v==null||(typeof v==="string"&&!v.trim())?null:
   Number.isFinite(Number(v))?Number(v):null;
 const rows=(source??[]).map(t=>({
  coin,engine:"metals_futures_paper",side:t?.side??"UNVERIFIED",
  entryAt:t?.entryTime??null,exitAt:t?.exitTime??null,
  entryPrice:validNum(t?.entryPrice??t?.entry),
  exitPrice:validNum(t?.exitPrice??t?.exit),
  quantity:validNum(t?.qty),
  netPnl:validNum(t?.netPnl),
  reason:t?.reason??"UNVERIFIED",
  executionSource:t?.executionSource??"METALS_FUTURES_PAPER_UNVERIFIED",
  simulated:true
 }));
 const closed=Number.isSafeInteger(a.tradeCount)&&a.tradeCount>=0?a.tradeCount:null;
 return {coin,source:"SEPARATE_VERIFIED_METALS_FUTURES_PAPER_LAB",
  providerClosedCount:closed,
  historyComplete:source!==null&&closed!==null&&source.length===closed,
  initialCapitalUSDT:Number.isFinite(a.initialCapitalUSDT)?a.initialCapitalUSDT:null,
  realizedEquityUSDT:Number.isFinite(a.realizedEquityUSDT)?a.realizedEquityUSDT:null,
  trades:rows};
}

export async function fetchMetalsStatus(fetcher=fetch,goldForward=null){
 const source=await get("/metals/api/status",fetcher);
 return metalMarketStatus(goldForward?{...source,goldChallenger:goldForward}:source);
}

// Daily observational US10Y correlations ALREADY computed by the separate metals
// research lab. Strictly no 5s causality inference, strategies or execution changes.
export function interpretYieldCorrelationEvidence(raw,now=Date.now()){
 if(raw?.state!=="PASS"||raw.source!=="FRED_DGS10_DAILY"||
    !Number.isSafeInteger(now)||!raw.results||typeof raw.results!=="object")
   throw Error("Unverified published-daily yield correlation report");
 const updated=Date.parse(raw.updatedAt??"");
 if(!Number.isFinite(updated)||updated>now+60000||now-updated>3*86400000)
   throw Error("Published-daily yield research refresh is stale");
 const assets={};
 for(const coin of ["BTC","XAU","XAG"]){
  const x=raw.results[coin],count=x?.sampleCount,cor=x?.correlation;
  const first=String(x?.first??""),last=String(x?.last??"");
  const firstAt=Date.parse(first+"T00:00:00Z"),lastAt=Date.parse(last+"T00:00:00Z");
  if(!Number.isInteger(count)||count<55||count>5000||!Number.isFinite(cor)||Math.abs(cor)>1||
     !/^\d{4}-\d{2}-\d{2}$/.test(first)||!/^\d{4}-\d{2}-\d{2}$/.test(last)||
     !Number.isFinite(firstAt)||!Number.isFinite(lastAt)||firstAt>lastAt||lastAt>now||
     now-lastAt>15*86400000)
    throw Error("Unverified or expired "+coin+" historical correlation");
  const groups={};
  for(const [key,name] of [["upYield","up"],["downYield","down"],["flatYield","flat"]]){
   const v=x[key];
   if(!Number.isInteger(v?.n)||v.n<1||!Number.isFinite(v?.meanNextDayPct)||
      !Number.isFinite(v?.pctUp)||v.pctUp<0||v.pctUp>100)throw Error("Invalid "+coin+" "+key+" observation");
   groups[name]={samples:v.n,meanNextDayPct:v.meanNextDayPct,positiveDaysPct:v.pctUp};
  }
  if(Object.values(groups).reduce((n,v)=>n+v.samples,0)!==count)throw Error("Unaligned daily yield bucket counts");
  assets[coin]={samples:count,correlation:cor,periodStart:first,periodEnd:last,groups,
    scope:"NEXT_DAY_OBSERVATIONAL_NOT_INTRADAY"};
 }
 return {state:"PASS",source:raw.source,updatedAt:raw.updatedAt,
  assets,paperOnly:true,canTrade:false,canMeasureFiveSecondLag:false,
  caveat:"Daily published yield changes versus next-day Binance Futures closes. Observational, not a time-synchronized intraday signal; no fees, spread, or causal proof."};
}
let yieldEvidenceCache={at:0,value:null};
export async function fetchYieldCorrelationEvidence(fetcher=fetch,now=Date.now()){
 if(yieldEvidenceCache.value&&now-yieldEvidenceCache.at>=0&&now-yieldEvidenceCache.at<3600000)
  return yieldEvidenceCache.value;
 try{
  const evidence=interpretYieldCorrelationEvidence(await get("/metals/api/yields",fetcher),now);
  yieldEvidenceCache={at:now,value:evidence};
  return evidence;
 }catch(err){
  return {state:"NOT_AVAILABLE",source:"FRED_DGS10_DAILY",assets:null,
   paperOnly:true,canTrade:false,canMeasureFiveSecondLag:false,
   error:String(err?.message??err).slice(0,130)};
 }
}
export function metalChartPayload(coin,timeframe,engine,candlePayload,statusPayload){
 if(!METALS.includes(coin)||!["both","baseline","challenger"].includes(engine)||
    !METAL_TF[coin]?.includes(timeframe))throw Error("Unsupported metals chart selection");
 if(candlePayload?.coin!==coin||candlePayload.tf!==timeframe||
    candlePayload.paperOnly!==true||candlePayload.realOrders!==false||
    !Array.isArray(candlePayload.bars))throw Error("Unverified metals candle feed");
 if(statusPayload?.mode!=="PAPER_ONLY"||statusPayload.realOrders!==false)
  throw Error("Unverified metals paper ledger");
 const raw=candlePayload.bars.slice(-320),now=Date.now(),bars=raw.map(c=>({
  time:c.time*1000,open:c.open,high:c.high,low:c.low,close:c.close,
  volume:c.volume,provisional:false
 }));
 if(bars.length<30||bars.some((b,i)=>!Number.isSafeInteger(b.time)||
   !(b.time>0&&b.time<=now)||!["open","high","low","close","volume"].every(k=>Number.isFinite(b[k]))||
   !(b.low>0&&b.high>=Math.max(b.open,b.close)&&b.low<=Math.min(b.open,b.close))||
   (i>0&&b.time<=bars[i-1].time)))throw Error("Metals candle history invalid or incomplete");
 const asset=statusPayload.assets?.[coin];if(!asset)throw Error("Metals paper ledger missing");
 const sourceTrades=Array.isArray(asset.trades)?asset.trades:[];
 const book={position:asset.position?{
  ...asset.position,side:asset.position.side==="LONG"?1:asset.position.side==="SHORT"?-1:null,
  exitMode:"fixed",trailActive:Number(asset.position.trailingUpdates)>0
 }:null,
 trades:sourceTrades.map(t=>({...t,
  entryPrice:t.entryPrice??t.entry,executionSource:"METALS_FUTURES_SIMULATED_BID_ASK",
  simulated:true})),events:[]};
 // XAU now has an INDEPENDENT experimental forward paper challenger.
 // Older metals status payloads without this separate ledger remain supported.
 const candidate=coin==="XAU"&&statusPayload.goldChallenger?.paperOnly===true&&
  statusPayload.goldChallenger?.realOrders===false&&
  statusPayload.goldChallenger?.strategy==="gold_sweep_confirmation_v1"
   ?statusPayload.goldChallenger:null;
 const challenger=candidate?{
  position:candidate.position?{
   ...candidate.position,side:candidate.position.side==="LONG"?1:candidate.position.side==="SHORT"?-1:null,
   exitMode:"fixed",trailActive:Number(candidate.position.trailingUpdates)>0
  }:null,
  trades:(Array.isArray(candidate.trades)?candidate.trades:[]).map(t=>({...t,
   entryPrice:t.entryPrice??t.entry,
   executionSource:"XAU_SWEEP_CONFIRM_FUTURES_PAPER",simulated:true})),
  events:[]}:null;
 const data=chartTradingData(coin,timeframe,bars,
   engine==="challenger"?null:book,engine==="baseline"?null:challenger,engine);
 // Read-only explanation of the most recent SAVED original XAU paper entry.
 // No position or entry is ever created from this candle-based diagnostic.
 const goldEntryReview=coin==="XAU"&&timeframe==="30m"&&engine!=="challenger"?
   explainGoldPaperEntry(bars,asset.position??sourceTrades.at(-1)??null):null;
 return {...data,goldEntryReview,goldChallenger:coin==="XAU"?metalMarketStatus(statusPayload).goldChallenger:null,
  assetClass:"METALS_FUTURES",source:candlePayload.source,
  feedFresh:asset.marketPriceFresh===true,
  quoteMark:asset.marketPriceFresh===true?asset.quote?.mark??null:null,
  assetLedger:metalMarketStatus(statusPayload).metals[coin],
  warnings:["Binance USD-M TradFi Futures candles (not Binance Spot); recorded metal positions and exits belong to the SEPARATE metals paper ledger.",
   "Metals paper strategy is NOT qualified profitable; funding and liquidation are unmodeled; paper trades are not exchange fills.",
   ...(goldEntryReview?.riskFlags.length?[
     "Gold ORIGINAL entry-quality review: "+goldEntryReview.riskFlags.join(" + ")+
     ". These are candle-based warnings, NOT actual pending orders or a reversal signal."
    ]:[]),
   ...data.warnings.filter(x=>!x.includes("Binance Spot")&&!x.includes("Hypothetical Spot"))]};
}
export async function fetchMetalsChart(coin,timeframe,engine,fetcher=fetch,goldForward=null){
 if(!METAL_TF[coin]?.includes(timeframe))throw Error("Metal uses timeframe "+(coin==="XAU"?"30m, 1h or 4h":"15m, 30m, 1h or 4h"));
 const [candles,status]=await Promise.all([
  get("/metals/api/candles?coin="+coin+"&tf="+timeframe,fetcher),
  get("/metals/api/status",fetcher)
 ]);
 return metalChartPayload(coin,timeframe,engine,candles,
   coin==="XAU"&&goldForward?{...status,goldChallenger:goldForward}:status);
}
