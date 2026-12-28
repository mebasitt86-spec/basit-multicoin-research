import {ACTIVE_V4_COINS,ACTIVE_V4_UNIVERSE_EXPANSION_ID} from "./active-regime-v4-paper.js";
// Independent alert delivery for the NEW V4 paper ledger only.
// Never opens orders, changes balances/positions or imports archived records.
// The message dedup/recipient record lives on the existing persistent /data.
// Delivery is at-least-once: a crash between Telegram accepting the message and
// the local acknowledgement may cause a duplicate; no false "exactly once" claim.
import {mkdir,readFile,writeFile,rename} from "node:fs/promises";
import {join,resolve} from "node:path";
import {randomUUID} from "node:crypto";

const NOTIFIER_FILE="v4-telegram-notifier-state.json";
const initial=()=>({version:1,offset:0,chatId:null,baseline:false,
 seen:{},lastScanAt:null,delivered:0,tradeAlertsSent:0,lastDeliveryAt:null,lastPollAt:null,
 lastError:null,firstConnectedSent:false,baselineAt:null,
 lastPollError:null,pollFailures:0,lastTradeError:null,
 pollRetryAttempts:0,pollRetryRecoveries:0,lastPollFailureAt:null,
 lastPollFailureCode:null,lastPollFailureName:null,lastPollDurationMs:null,
 v5TradeAlertsSent:0,failedLongTradeAlertsSent:0,goldTradeAlertsSent:0,goldBaselineAt:null,researchBaselines:{},researchTradeAlertsSent:{},lastHeartbeatAt:null,heartbeatCount:0,spotLeverageBaselineAt:null,spotLeverageTradeAlertsSent:0,v8LeverageChallengerBaselineAt:null,v8LeverageChallengerTradeAlertsSent:0,v4BestPolicyUpdatesSent:0});
const epoch=x=>typeof x==="number"&&Number.isSafeInteger(x)&&x>0?x:
 typeof x==="string"&&x.length>0&&Number.isFinite(Date.parse(x))?Date.parse(x):null;
const iso=x=>epoch(x)===null?"UNRECORDED":new Date(epoch(x)).toLocaleString(
 "en-GB",{timeZone:"Asia/Riyadh",hour12:false})+" Riyadh";
const num=(n,d=6)=>Number.isFinite(Number(n))&&n!=null?
 Number(n).toLocaleString("en-US",{maximumFractionDigits:d}):"N/A";
const validSide=x=>x==="LONG"||x==="SHORT";
const identifier=parts=>parts.map(x=>String(x??"")).join("|");
const redact=x=>String(x??"UNKNOWN").replace(/\d{8,}:[A-Za-z0-9_-]{30,}/g,"[REDACTED_BOT_TOKEN]").slice(0,150);
const safeAtom=x=>typeof x==="string"&&/^[A-Za-z0-9_.:-]{1,48}$/.test(x)?x:null;

export const V4_BEST_POLICY_RULES=Object.freeze({
 minQuoteVerifiedClosed:20,minAffectedCoins:5,minWinRatePct:40,
 minProfitFactor:1.25,requirePositiveNet:true
});
const V4_POLICY_NAMES=Object.freeze([
 "V4_TREND_RECLAIM_LONG","V4_TREND_RECLAIM_SHORT"
]);
const v4Round=(n,p=4)=>Number.isFinite(n)?Number(n.toFixed(p)):null;
const validV4Metric=(value,min=0)=>typeof value==="number"&&
 Number.isFinite(value)&&value>=min;

/**
 * Rank policy families using complete saved forward trades only. Both entry
 * and exit must have observed Spot provenance, fresh recorded quote ages,
 * spreads and fees. This never grades a coin's current setup.
 */
export function rankV4BestHistoricalPolicy(books){
 const accum=new Map(V4_POLICY_NAMES.map(policy=>[policy,{
  policy,closed:0,wins:0,losses:0,flats:0,net:0,grossWin:0,grossLoss:0,
  affectedCoins:new Set(),duplicateRows:0
 }]));
 const seen=new Set();let excluded=0;
 for(const [coin,book] of Object.entries(books??{})){
  if(!book||!Array.isArray(book.trades))continue;
  for(const trade of book.trades){
   const policy=trade?.signalPolicy;
   if(!accum.has(policy))continue;
   if((policy.endsWith("_SHORT")&&trade.side!=="SHORT")||
      (policy.endsWith("_LONG")&&trade.side!=="LONG")){excluded++;continue;}
   const entryAt=Date.parse(trade.entryTime??"");
   const exitAt=Date.parse(trade.exitTime??"");
   const net=trade.netPnl;
   const verified=
    trade.entryExecutionSource==="OBSERVED_SPOT_BOOK"&&
    trade.executionSource==="BINANCE_SPOT_BEST_BID_ASK"&&
    validV4Metric(trade.entryFee)&&validV4Metric(trade.exitFee)&&
    validV4Metric(trade.entrySpreadBps)&&validV4Metric(trade.exitSpreadBps)&&
    validV4Metric(trade.entryQuoteAgeMs)&&trade.entryQuoteAgeMs<=1500&&
    validV4Metric(trade.exitQuoteAgeMs)&&trade.exitQuoteAgeMs<=1500&&
    Number.isFinite(entryAt)&&Number.isFinite(exitAt)&&exitAt>=entryAt&&
    typeof net==="number"&&Number.isFinite(net);
   if(!verified){excluded++;continue;}
   const key=[coin,policy,trade.entryTime,trade.exitTime,trade.side,
    trade.entryPrice,trade.exitPrice,trade.qty].join("|");
   if(seen.has(key)){accum.get(policy).duplicateRows++;continue;}
   seen.add(key);
   const row=accum.get(policy);
   row.closed++;row.net+=net;row.affectedCoins.add(coin);
   if(net>0){row.wins++;row.grossWin+=net;}
   else if(net<0){row.losses++;row.grossLoss+=Math.abs(net);}
   else row.flats++;
  }
 }
 const policies=[...accum.values()].map(row=>{
  const winRatePct=row.closed?v4Round(row.wins/row.closed*100,2):null;
  const expectancyUSDT=row.closed?v4Round(row.net/row.closed,6):null;
  const pf=row.grossLoss>0?v4Round(row.grossWin/row.grossLoss,4):
   row.grossWin>0?"INF":null;
  const pfValue=pf==="INF"?Number.POSITIVE_INFINITY:pf;
  const qualifies=row.closed>=V4_BEST_POLICY_RULES.minQuoteVerifiedClosed&&
   row.affectedCoins.size>=V4_BEST_POLICY_RULES.minAffectedCoins&&
   winRatePct>=V4_BEST_POLICY_RULES.minWinRatePct&&
   (pfValue===Number.POSITIVE_INFINITY||
    (typeof pfValue==="number"&&pfValue>=V4_BEST_POLICY_RULES.minProfitFactor))&&
   row.net>0&&expectancyUSDT>0;
  return {policy:row.policy,closed:row.closed,affectedCoins:row.affectedCoins.size,
   wins:row.wins,losses:row.losses,flats:row.flats,winRatePct,
   netUSDT:v4Round(row.net,6),expectancyUSDT,profitFactor:pf,
   qualifies,duplicateRows:row.duplicateRows,provenProfitability:false};
 });
 const pfValue=x=>x==="INF"?Number.POSITIVE_INFINITY:
  (typeof x==="number"?x:Number.NEGATIVE_INFINITY);
 const qualified=policies.filter(x=>x.qualifies).sort((a,b)=>
  b.expectancyUSDT-a.expectancyUSDT||pfValue(b.profitFactor)-pfValue(a.profitFactor)||
  b.closed-a.closed||a.policy.localeCompare(b.policy));
 return {
  mode:"V4_TREND_RECLAIM_FORWARD_POLICY_RANK",asOf:new Date().toISOString(),
  paperOnly:true,realOrders:false,thresholds:{...V4_BEST_POLICY_RULES},
  topPolicy:qualified.length?{...qualified[0],rank:1}:null,
  policies:policies.sort((a,b)=>
   (b.expectancyUSDT??-Infinity)-(a.expectancyUSDT??-Infinity)||
   b.closed-a.closed||a.policy.localeCompare(b.policy)),
  eligiblePolicyTrades:policies.reduce((n,x)=>n+x.closed,0),
  excludedOrUnverifiedRows:excluded,policyRankingOnly:true,
  calibratedWinProbability:false,
  note:"Ranks only V4 Trend Reclaim LONG versus SHORT from saved paper trades. Entry and exit must both be Spot-quote verified, quote ages fresh, and spreads/fees recorded. Sweep Reclaim is outside this ranking. Not a rating of this coin's live setup, not a win probability, and not a real exchange fill."
 };
}
function v4PolicyRankLines(policy,ranking){
 if(!V4_POLICY_NAMES.includes(policy))
  return ["Policy status: OUTSIDE TREND RECLAIM RANKING — this is not a V4 Trend Reclaim policy."];
 if(!ranking?.topPolicy)
  return ["Policy status: UNRANKED — no policy met the verified sample thresholds."];
 const top=ranking.topPolicy;
 const pf=top.profitFactor==="INF"?"∞":num(top.profitFactor,2);
 if(policy===top.policy)return [
  "⭐ BEST HISTORICAL V4 TREND RECLAIM POLICY — "+top.policy,
  "Verified Spot trades: "+top.closed+" across "+top.affectedCoins+
   " coins | Wins: "+top.wins+" / Losses: "+top.losses,
  "Win rate: "+num(top.winRatePct,1)+"% | PF: "+pf+
   " | Net: "+num(top.netUSDT,4)+" USDT | Avg: "+num(top.expectancyUSDT,4)+" USDT",
  "Policy-level historical ranking only; it does not score this coin's current entry or predict its outcome."
 ];
 return [
  "Policy status: NOT THE TOP HISTORICAL POLICY",
  "Current policy: "+String(policy??"NOT_RECORDED")+
   " | Top ranked: "+top.policy+" ("+top.closed+" quote-verified closes)",
  "The historical rank does not grade this individual entry or predict its outcome."
 ];
}
export function v4TelegramPolicyRankUpdateText(coin,p,ranking){
 const policy=String(p.policy??p.signalPolicy??"NOT_RECORDED");
 return [
  "📌 V4 TREND RECLAIM RANK UPDATE — "+coin+"USDT",
  "Existing saved V4 position: "+p.side+" | Policy: "+policy,
  ...v4PolicyRankLines(policy,ranking),
  "REAL-MONEY COPY STATUS: NOT VALIDATED",
  "This is a historical policy label only, not a new entry signal. Check the current chart and saved SL/TP before making any decision.",
  "V4 PAPER LEDGER · NOT A REAL EXCHANGE ORDER"
 ].join("\n");
}
function pollErrorDetails(error){
 const causes=[error,error?.cause,...(Array.isArray(error?.cause?.errors)?error.cause.errors:[])].filter(Boolean);
 const name=safeAtom(error?.name)??"Error";
 const code=causes.map(x=>safeAtom(x?.code)).find(Boolean)??null;
 const syscall=causes.map(x=>safeAtom(x?.syscall)).find(Boolean)??null;
 const message=String(error?.message??"");
 const http=message.match(/^TELEGRAM_getUpdates_HTTP_(\d{3})_/);
 const category=http?"TELEGRAM_getUpdates_HTTP_"+http[1]:
  code||/fetch failed|network error|socket|timeout|aborted/i.test(message)||
  ["AbortError","TimeoutError"].includes(error?.name)?"NETWORK":"APPLICATION";
 const safeMessage=[category,"name="+name,...(code?["code="+code]:[]),
  ...(syscall?["syscall="+syscall]:[])].join(" ");
 return {category,name,code,syscall,message:safeMessage.slice(0,140)};
}
function retryablePollError(error){
 const details=pollErrorDetails(error);
 return details.category==="NETWORK"||
  /^TELEGRAM_getUpdates_HTTP_(502|503|504)_/.test(String(error?.message??""));
}
const pollDelay=ms=>new Promise(resolve=>setTimeout(resolve,ms));


// Classify exact saved entry-time overlap; never change admission, alerts or keys.
export function v4SavedShortOverlap(coin,p,rows,books){
 if(p?.side!=="SHORT"||epoch(p.enteredAt)===null||!Array.isArray(rows))return null;
 const at=epoch(p.enteredAt);let count=0;
 for(const row of rows){
  if(row?.coin===coin)continue;
  const ts=books?.[row?.coin]?.trades;
  if(!Array.isArray(ts)||ts.length>=300)return null;
  const intervals=[];
  for(const t of ts){
   if(!validSide(t?.side)||epoch(t.entryTime)===null||epoch(t.exitTime)===null||epoch(t.exitTime)<epoch(t.entryTime))return null;
   if(t.side==="SHORT")intervals.push([epoch(t.entryTime),epoch(t.exitTime)]);
  }
  if(row.open){
   if(!validSide(row.open.side)||epoch(row.open.enteredAt)===null)return null;
   if(row.open.side==="SHORT")intervals.push([epoch(row.open.enteredAt),Infinity]);
  }
  // Same exact saved millisecond: there is no trustworthy order.
  if(intervals.some(([start])=>start===at))return null;
  const matching=intervals.filter(([start,end])=>start<at&&end>at);
  if(matching.length>1)return null;
  if(matching.length===1)count++;
 }
 return count;
}
export function v4TelegramFollowLines(p,engine="V4",overlap=null){
 const flag="REAL-MONEY COPY STATUS: NOT VALIDATED";
 if(engine!=="V4")return ["Paper follow: RESEARCH ONLY — independent experimental wallet.",flag];
 if(p?.side==="SHORT"&&Number.isSafeInteger(overlap)&&overlap>0)
  return ["Paper follow: RESEARCH ONLY — "+overlap+" other SHORT(s) already open at entry.",flag];
 if(p?.side==="SHORT"&&overlap===0&&(p.policy??p.signalPolicy)==="V4_SWEEP_RECLAIM_SHORT")
  return ["Paper follow: DEMO WATCH ONLY — non-overlapping sweep short; limited evidence.",flag];
 return ["Paper follow: RESEARCH ONLY — "+(overlap===null?"entry exposure not verified.":"policy is not validated for copying."),flag];
}
export function v4TelegramEntryText(coin,p,engine="V4",policyRanking=null,overlap=null){
 return ["🟢 "+engine+" PAPER TRADE OPENED — "+coin+"USDT",
  ...v4TelegramFollowLines(p,engine,overlap),
  "Side: "+p.side+" | "+(engine==="V5"?"1h research signal":"30m confirmed signal"),
  "Policy: "+String(p.policy??"NOT_RECORDED"),
  "Entry: "+num(p.entry)+" | Qty: "+num(p.qty,8),
  "Saved SL: "+num(p.stop)+" | Saved TP: "+num(p.target),
  "Paper notional: "+num(Number(p.entry)*Number(p.qty),4)+" USDT",
  "Saved risk budget: "+num(p.riskBudgetUSDT,4)+" USDT",
  ...(engine==="V4"?v4PolicyRankLines(p.policy??p.signalPolicy,policyRanking):[]),
  "Opened: "+iso(p.enteredAt),
  engine==="V5"?"INDEPENDENT V5 RESEARCH · NOT V4 PNL":
   engine==="FAILED LONG"?"INDEPENDENT FAILED LONG EXPERIMENT · NOT V4/V5 PNL":
    engine!=="V4"?"INDEPENDENT "+engine+" RESEARCH · NOT V4 PNL":
    p.universeExpansion?.id===ACTIVE_V4_UNIVERSE_EXPANSION_ID?"V4 universe expansion pilot · forward-only market addition":
    p.experimentalPilot?.id?"Experimental third SHORT slot at half risk":"Standard V4 paper entry",
  "NEW "+engine+" LEDGER ONLY · NOT A REAL EXCHANGE ORDER"].join("\n");
}
export function v4TelegramExitText(coin,t,engine="V4"){
 const isStop=String(t.reason??"").toUpperCase().includes("STOP");
 const isTarget=String(t.reason??"").toUpperCase().includes("TARGET")||
  String(t.reason??"").toUpperCase().includes("TP");
 return [(isStop?"🔴":isTarget?"🎯":"⚪")+" "+engine+" PAPER TRADE CLOSED — "+coin+"USDT",
  "Side: "+t.side+" | Reason: "+String(t.reason??"UNKNOWN"),
  "Policy: "+String(t.policy??t.signalPolicy??"NOT_RECORDED"),
  "Entry: "+num(t.entryPrice)+" | Exit: "+num(t.exitPrice),
  "Quantity: "+num(t.qty,8),
  "Saved SL: "+num(t.savedStopAtExit)+" | Saved TP: "+num(t.savedTargetAtExit),
  "Modeled fees: "+num((Number(t.entryFee)||0)+(Number(t.exitFee)||0),5)+" USDT",
  "SAVED NET PnL: "+num(t.netPnl,5)+" USDT",
  "Exit evidence: "+String(t.executionSource??"NOT_RECORDED"),
   ...(t.universeExpansion?.id===ACTIVE_V4_UNIVERSE_EXPANSION_ID?["V4 universe expansion pilot · forward-only market addition"]:[]),
  "Opened: "+iso(t.entryTime)+" | Closed: "+iso(t.exitTime),
  "NEW "+engine+" LEDGER ONLY · PAPER FILL, NOT A REAL ORDER"].join("\n");
}

export function spotLeverageOpenText(p,recovered=false){
 const label=recovered?"PAPER ENTRY RECOVERED AFTER CLOSE":"LEVERAGE PAPER OVERLAY OPENED";
 return [
  (recovered?"🟠 ":"🟢 ")+p.engine+" "+label+" — "+p.coin+"USDT",
  "Side: "+p.side+" | Leverage: "+num(p.leverage,0)+"×",
  "Entry: "+num(p.entryPrice)+" | SL: "+num(p.stopPrice??p.initialStopPrice??p.stopPriceAtExit)+" | TP: "+num(p.targetPrice),
  "Margin: "+num(p.marginUSDT,4)+" USDT | Notional: "+num(p.notionalUSDT,4)+" USDT",
  "Planned stop risk: "+num(p.plannedStopRiskPctOfMargin,2)+"% of margin",
  "Spot footprint Δ5m / Δ15m: "+num(p.entryFootprint5mDeltaPct,2)+"% / "+num(p.entryFootprint15mDeltaPct,2)+"%",
  "Source "+p.engine+" entry: "+iso(p.sourceEntryAt),
  "Overlay opened: "+iso(p.entryAt),
  recovered?"Already closed; a separate saved close alert follows.":"Independent leverage overlay · saved separately from the source trade.",
  "REAL-MONEY COPY STATUS: NOT VALIDATED",
  "PAPER ONLY · Binance Spot quote simulation · NOT an exchange order or fill."
 ].join("\n");
}
export function spotLeverageExitText(t){
 const fees=(Number(t.entryFeeUSDT)||0)+(Number(t.exitFeeUSDT)||0);
 return [
  (Number(t.netPnlUSDT)<0?"🔴 ":Number(t.netPnlUSDT)>0?"🎯 ":"⚪ ")+t.engine+" LEVERAGE PAPER OVERLAY CLOSED — "+t.coin+"USDT",
  "Side: "+t.side+" | Leverage: "+num(t.leverage,0)+"× | Reason: "+String(t.sourceExitReason??"UNKNOWN"),
  "Entry: "+num(t.entryPrice)+" | Exit: "+num(t.exitPrice),
  "Initial SL: "+num(t.initialStopPrice??t.stopPriceAtExit)+" | Stop used at exit: "+num(t.stopPriceAtExit)+" | TP: "+num(t.targetPrice),
  "Margin: "+num(t.marginUSDT,4)+" USDT | Notional: "+num(t.notionalUSDT,4)+" USDT",
  "SAVED NET PnL: "+num(t.netPnlUSDT,6)+" USDT | Modeled fees: "+num(fees,6)+" USDT",
  "Break-even armed: "+(t.breakEvenArmed===true?"YES":"NO")+" | Entry footprint Δ5m / Δ15m: "+num(t.entryFootprint5mDeltaPct,2)+"% / "+num(t.entryFootprint15mDeltaPct,2)+"%",
  "Opened: "+iso(t.entryAt)+" | Closed: "+iso(t.exitAt),
  "Exit evidence: "+String(t.executionSource??"NOT_RECORDED")+" · quote age "+num(t.exitQuoteAgeMs,0)+" ms · spread "+num(t.exitSpreadBps,2)+" bps",
  "PAPER SIMULATION · no broker order, no real fill, and no change to the source V4/V8 trade."
 ].join("\n");
}
export function spotLeverageTelegramEvents(snapshot,seen={},baselineAt=null){
 if(snapshot?.mode!=="ACTIVE_SPOT_PRICE_LEVERAGE_OVERLAY"||
    snapshot.paperOnly!==true||snapshot.realOrders!==false||
    snapshot.futuresDataUsed!==false||snapshot.spotDataOnly!==true||
    !Array.isArray(snapshot.positions)||!Array.isArray(snapshot.closed))
  throw Error("SPOT_LEVERAGE_TELEGRAM_SOURCE_ISOLATION_FAILED");
 const previous=epoch(baselineAt),events=[],baselineKeys=[];
 const validOpen=p=>!!(p&&typeof p.id==="string"&&p.id&&["V4","V8"].includes(p.engine)&&
   typeof p.coin==="string"&&/^[A-Z0-9]{2,15}$/.test(p.coin)&&validSide(p.side)&&
   epoch(p.entryAt)!==null&&
   [p.entryPrice,p.stopPrice,p.targetPrice,p.leverage,p.marginUSDT,p.notionalUSDT].every(Number.isFinite)&&
   p.entryPrice>0&&p.stopPrice>0&&p.targetPrice>0&&p.leverage>=10&&p.leverage<=50&&
   p.marginUSDT>0&&p.notionalUSDT>0);
 const validClose=t=>!!(t&&typeof t.id==="string"&&t.id&&["V4","V8"].includes(t.engine)&&
   typeof t.coin==="string"&&/^[A-Z0-9]{2,15}$/.test(t.coin)&&validSide(t.side)&&
   epoch(t.entryAt)!==null&&epoch(t.exitAt)!==null&&epoch(t.exitAt)>=epoch(t.entryAt)&&
   [t.entryPrice,t.exitPrice,t.leverage,t.marginUSDT,t.notionalUSDT,t.netPnlUSDT].every(Number.isFinite)&&
   t.entryPrice>0&&t.exitPrice>0&&t.leverage>=10&&t.leverage<=50&&t.marginUSDT>0&&t.notionalUSDT>0);
 for(const p of snapshot.positions){
  // Old persisted rows are baseline-only. New rows must pass the full schema.
  if(!p||typeof p.id!=="string"||!p.id)continue;
  const key="SPOT_LEVERAGE_OPEN|"+p.id;
  baselineKeys.push(key);
  const entryAt=epoch(p.entryAt);
  if(previous===null||entryAt===null||entryAt<previous)continue;
  if(!validOpen(p))throw Error("SPOT_LEVERAGE_TELEGRAM_INVALID_OPEN_POSITION");
  if(!seen[key])events.push({key,at:entryAt,message:spotLeverageOpenText(p),kind:"ENTRY",coin:p.coin});
 }
 for(const t of snapshot.closed){
  // Existing rows may have been saved before the current diagnostic schema.
  // Keep identifiable legacy rows out of new alerts rather than breaking the scanner.
  if(!t||typeof t.id!=="string"||!t.id)continue;
  const openKey="SPOT_LEVERAGE_OPEN|"+t.id;
  const exitAt=epoch(t.exitAt);
  const exitKey="SPOT_LEVERAGE_EXIT|"+t.id+"|"+(t.exitAt??"LEGACY");
  baselineKeys.push(openKey,exitKey);
  if(previous===null||exitAt===null||exitAt<previous||seen[exitKey])continue;
  if(!validClose(t))throw Error("SPOT_LEVERAGE_TELEGRAM_INVALID_CLOSED_TRADE");
  const entryAt=epoch(t.entryAt);
  if(entryAt>=previous&&!seen[openKey]&&!events.some(e=>e.key===openKey))
   events.push({key:openKey,at:entryAt,message:spotLeverageOpenText(t,true),kind:"RECOVERED_ENTRY",coin:t.coin});
  events.push({key:exitKey,at:exitAt,message:spotLeverageExitText(t),kind:"EXIT",coin:t.coin});
 }
 events.sort((a,b)=>a.at-b.at||a.kind.localeCompare(b.kind));
 return {events,baselineKeys};
}
export function v8LeverageChallengerTelegramEvents(snapshot,seen={},baselineAt=null){
 if(snapshot?.mode!=="V8_SPOT_STRUCTURE_LEVERAGE_CHALLENGER"||
    snapshot.paperOnly!==true||snapshot.realOrders!==false||snapshot.futuresDataUsed!==false||
    snapshot.separateFromV4!==true||snapshot.separateFromExistingLeverageOverlay!==true||
    snapshot.historyImported!==false||snapshot.autoPromoted!==false||
    !Array.isArray(snapshot.positions)||!Array.isArray(snapshot.closed))
  throw Error("V8_LEVERAGE_CHALLENGER_TELEGRAM_SOURCE_ISOLATION_FAILED");
 const previous=epoch(baselineAt),events=[],baselineKeys=[];
 const valid=(p,closed)=>!!(p&&typeof p.id==="string"&&p.id&&p.engine==="V8"&&
  typeof p.coin==="string"&&/^[A-Z0-9]{2,15}$/.test(p.coin)&&
  validSide(p.side)&&epoch(p.entryAt)!==null&&
  [p.entryPrice,p.stopPrice,p.targetPrice,p.leverage,p.marginUSDT,p.notionalUSDT].every(Number.isFinite)&&
  p.entryPrice>0&&p.stopPrice>0&&p.targetPrice>0&&p.leverage>=10&&p.leverage<=20&&
  p.marginUSDT>0&&p.notionalUSDT>0&&
  (!closed||(epoch(p.exitAt)!==null&&epoch(p.exitAt)>=epoch(p.entryAt)&&
   Number.isFinite(p.netPnlUSDT)&&Number.isFinite(p.exitPrice)&&p.exitPrice>0)));
 const openMessage=p=>[
  "🟢 V8 STRUCTURE LEVERAGE CHALLENGER OPEN — "+p.coin+"USDT",
  "Side: "+p.side+" | "+num(p.leverage,0)+"× | Entry: "+num(p.entryPrice),
  "Structure SL: "+num(p.stopPrice)+" | 2R TP: "+num(p.targetPrice),
  "Pullback: "+num(p.pullbackPct,3)+"% | Stop risk: "+num(p.plannedStopRiskPctOfMargin,2)+"% margin",
  "Spot footprint Δ5m / 15m / 60m: "+num(p.entryFootprint5mDeltaPct,1)+"% / "+
   num(p.entryFootprint15mDeltaPct,1)+"% / "+num(p.entryFootprint60mDeltaPct,1)+"%",
  "Opened: "+iso(p.entryAt),
  "Independent V8 challenger ledger · Binance Spot only · PAPER ONLY · no live order."
 ].join("\n");
 const closeMessage=t=>[
  (t.netPnlUSDT<0?"🔴 ":t.netPnlUSDT>0?"🎯 ":"⚪ ")+
   "V8 STRUCTURE LEVERAGE CHALLENGER CLOSED — "+t.coin+"USDT",
  "Side: "+t.side+" | "+num(t.leverage,0)+"× | Reason: "+String(t.sourceExitReason??"UNKNOWN"),
  "Entry: "+num(t.entryPrice)+" | Exit: "+num(t.exitPrice),
  "Structure SL at exit: "+num(t.stopPriceAtExit)+" | TP: "+num(t.targetPrice),
  "SAVED NET PnL: "+num(t.netPnlUSDT,6)+" USDT",
  "Opened: "+iso(t.entryAt)+" | Closed: "+iso(t.exitAt),
  "Independent V8 challenger ledger · paper estimate, not an exchange fill."
 ].join("\n");
 for(const p of snapshot.positions){
  if(!p||typeof p.id!=="string"||!p.id)continue;
  const key="V8_LEVERAGE_CHALLENGER_OPEN|"+p.id;baselineKeys.push(key);
  const at=epoch(p.entryAt);
  if(previous===null||at===null||at<previous)continue;
  if(!valid(p,false))throw Error("V8_LEVERAGE_CHALLENGER_TELEGRAM_INVALID_OPEN");
  if(!seen[key])events.push({key,at,message:openMessage(p),kind:"ENTRY",coin:p.coin});
 }
 for(const t of snapshot.closed){
  if(!t||typeof t.id!=="string"||!t.id)continue;
  const openKey="V8_LEVERAGE_CHALLENGER_OPEN|"+t.id;
  const exitKey="V8_LEVERAGE_CHALLENGER_EXIT|"+t.id+"|"+(t.exitAt??"LEGACY");
  baselineKeys.push(openKey,exitKey);
  const at=epoch(t.exitAt);
  if(previous===null||at===null||at<previous||seen[exitKey])continue;
  if(!valid(t,true))throw Error("V8_LEVERAGE_CHALLENGER_TELEGRAM_INVALID_CLOSE");
  const entryAt=epoch(t.entryAt);
  if(entryAt>=previous&&!seen[openKey]&&!events.some(e=>e.key===openKey))
   events.push({key:openKey,at:entryAt,message:openMessage(t)+"\nAlready closed between notifier scans; a separate close alert follows.",
    kind:"RECOVERED_ENTRY",coin:t.coin});
  events.push({key:exitKey,at,message:closeMessage(t),kind:"EXIT",coin:t.coin});
 }
 events.sort((a,b)=>a.at-b.at||a.kind.localeCompare(b.kind));
 return {events,baselineKeys};
}

export function v4TelegramRecoveredEntryText(coin,t,engine="V4",policyRanking=null){
 return ["🟠 "+engine+" PAPER ENTRY RECOVERED AFTER CLOSE — "+coin+"USDT",
  "Side: "+t.side+" | Policy: "+String(t.policy??t.signalPolicy??"NOT_RECORDED"),
  ...(engine==="V4"?v4PolicyRankLines(t.policy??t.signalPolicy,policyRanking):[]),
  "Saved entry: "+num(t.entryPrice)+" | Qty: "+num(t.qty,8),
  "Originally opened: "+iso(t.entryTime),
  "Already closed. A separate saved exit alert follows.",
  "Paper follow: ALREADY CLOSED — do not copy a recovered entry.",
  "REAL-MONEY COPY STATUS: NOT VALIDATED",
  "NOT a newly opened trade · PAPER ONLY"].join("\n");
}

export function v4TelegramEvents(snapshot,books,seen={},lastScanAt=null){
 if(snapshot?.mode!=="ACTIVE_V4_ONLY_FORWARD_PAPER"||snapshot.version!==4||
    snapshot.paperOnly!==true||snapshot.liveOrders!==false||
    snapshot.oldDataVisible!==false||snapshot.historyImported!==false||
     !Array.isArray(snapshot.coins)||snapshot.coins.length!==ACTIVE_V4_COINS.length||
     snapshot.coins.map(x=>x.coin).sort().join(",")!==[...ACTIVE_V4_COINS].sort().join(","))
  throw Error("V4_TELEGRAM_SOURCE_ISOLATION_FAILED");
  const policyRanking=rankV4BestHistoricalPolicy(books);
  return savedEvents(snapshot.coins,books,seen,lastScanAt,"V4",ACTIVE_V4_COINS.length,policyRanking);
}
export function v5TelegramEvents(snapshot,books,seen={}){
 if(snapshot?.mode!=="V5_FOUR_COIN_FORWARD_SHADOW"||snapshot.paperOnly!==true||
    snapshot.realOrders!==false||snapshot.separateFromV4!==true||
    snapshot.historyImported!==false||snapshot.autoPromoted!==false||
    !Array.isArray(snapshot.coins)||snapshot.coins.length!==4||
    snapshot.coins.map(x=>x.coin).sort().join(",")!=="BTC,ETC,FIL,SOL"||
    epoch(snapshot.startedAt)===null||!books)
  throw Error("V5_TELEGRAM_SOURCE_ISOLATION_FAILED");
 const rows=snapshot.coins.map(row=>({...row,open:row.open?{...row.open,
  policy:books[row.coin]?.position?.signalPolicy??row.open.policy,
  riskBudgetUSDT:books[row.coin]?.position?.riskBudgetUSDT??null}:null}));
 return savedEvents(rows,books,seen,snapshot.startedAt,"V5");
}
export function failedLongTelegramEvents(snapshot,books,seen={}){
 if(snapshot?.mode!=="FAILED_LONG_FOUR_COIN_FORWARD_PILOT"||snapshot.paperOnly!==true||
    snapshot.realOrders!==false||snapshot.separateFromV4!==true||snapshot.historyImported!==false||
    snapshot.autoPromoted!==false||!Array.isArray(snapshot.coins)||snapshot.coins.length!==4||
    snapshot.coins.map(x=>x.coin).sort().join(",")!=="ICP,NEAR,SOL,UNI"||
    epoch(snapshot.startedAt)===null||!books)
  throw Error("FAILED_LONG_TELEGRAM_SOURCE_ISOLATION_FAILED");
 const start=epoch(snapshot.startedAt);
 const rows=snapshot.coins.map(row=>{
  const p=books[row.coin]?.position;
  if(row.open&&(!p||p.signalPolicy!=="FAILED_LONG_CONFIRMED_SHORT"||
    row.open.side!=="SHORT"||!(epoch(row.open.enteredAt)>=start)))
   throw Error("FAILED_LONG_TELEGRAM_INVALID_POSITION");
  if((books[row.coin]?.trades??[]).some(t=>t.signalPolicy!=="FAILED_LONG_CONFIRMED_SHORT"||
    t.side!=="SHORT"||!(epoch(t.entryTime)>=start)))
   throw Error("FAILED_LONG_TELEGRAM_INVALID_EXIT");
  return {...row,open:row.open?{...row.open,policy:p.signalPolicy,riskBudgetUSDT:p.riskBudgetUSDT}:null};
 });
 return savedEvents(rows,books,seen,snapshot.startedAt,"FAILED LONG");
}
function savedEvents(rows,books,seen,recoverySince,engine,expectedCount=engine==="V4"?28:4,policyRanking=null){
 const previous=epoch(recoverySince),out=[],baselines=[],coins=new Set();
 for(const row of rows){
  const coin=row?.coin;
  if(typeof coin!=="string"||!/^[A-Z0-9]{2,15}$/.test(coin)||coins.has(coin))
   throw Error("V4_TELEGRAM_INVALID_COIN");
  coins.add(coin);
  const p=row.open;
  if(p){
   if(!validSide(p.side)||!(p.entry>0)||!(p.qty>0)||!(p.stop>0)||
      !(p.target>0)||epoch(p.enteredAt)===null)
    throw Error("V4_TELEGRAM_INVALID_SAVED_POSITION_"+coin);
   const key=engine+"_OPEN|"+identifier([coin,p.side,new Date(epoch(p.enteredAt)).toISOString(),p.entry,p.qty]);
   baselines.push(key);
   if(!seen[key])out.push({key,at:epoch(p.enteredAt),
    message:v4TelegramEntryText(coin,p,engine,engine==="V4"?policyRanking:null,engine==="V4"?v4SavedShortOverlap(coin,p,rows,books):null),kind:"ENTRY",coin});
   else if(engine==="V4"&&previous!==null&&policyRanking?.topPolicy&&
    (p.policy??p.signalPolicy)===policyRanking.topPolicy.policy){
    const updateKey="V4_POLICY_BEST_LABEL_V1|"+identifier([
     coin,p.side,new Date(epoch(p.enteredAt)).toISOString(),p.entry,p.qty
    ]);
    baselines.push(updateKey);
    if(!seen[updateKey])out.push({key:updateKey,at:Date.now(),
     message:v4TelegramPolicyRankUpdateText(coin,p,policyRanking),
     kind:"POLICY_UPDATE",coin});
   }
  }
  // Read the authoritative saved V4 exit ledger, not a 5-row UI tail or
  // the old Original/Challenger/4H books. Saved V4 tail max is 300 per coin.
  const trades=books?.[coin]?.trades??[];
  if(!Array.isArray(trades)||trades.length>300)
   throw Error("V4_TELEGRAM_INVALID_SAVED_TRADES_"+coin);
  for(const t of trades){
   const openAt=epoch(t.entryTime),closeAt=epoch(t.exitTime);
   if(!validSide(t.side)||openAt===null||closeAt===null||closeAt<openAt||
      !(t.entryPrice>0)||!(t.exitPrice>0)||!(t.qty>0)||
      !Number.isFinite(t.netPnl))
    throw Error("V4_TELEGRAM_INVALID_SAVED_EXIT_"+coin);
   const exitKey=engine+"_EXIT|"+identifier([coin,t.entryTime,t.exitTime,
     t.exitPrice,t.reason]);
   const openKey=engine+"_OPEN|"+identifier([coin,t.side,new Date(openAt).toISOString(),
      t.entryPrice,t.qty]);
   baselines.push(exitKey,openKey);
   if(seen[exitKey])continue;
   // If entry and exit both happened between checks, label the opening as
   // RECOVERED rather than showing an already-closed trade as newly opened.
   if(!seen[openKey]&&previous!==null&&openAt>=previous-1500&&
      !out.some(e=>e.key===openKey)){
    out.push({key:openKey,at:openAt,message:v4TelegramRecoveredEntryText(coin,t,engine,engine==="V4"?policyRanking:null),
     kind:"RECOVERED_ENTRY",coin});
   }
   out.push({key:exitKey,at:closeAt,message:v4TelegramExitText(coin,t,engine),
    kind:"EXIT",coin});
  }
 }
 if(coins.size!==expectedCount)throw Error(engine+"_TELEGRAM_MARKETS_INCOMPLETE");
 out.sort((a,b)=>a.at-b.at||a.kind.localeCompare(b.kind));
 return {events:out,baselineKeys:baselines};
}

export function goldTelegramEvents(g,seen={},baselineAt=null,metal="GOLD"){
 const symbol=metal==="SILVER"?"XAGUSDT":"XAUUSDT",coin=symbol.slice(0,3);
 if(g?.venue!=="BITGET"||g.symbol!==symbol||g.paperOnly!==true||g.realOrders!==false||!Array.isArray(g.trades))throw Error("GOLD_TELEGRAM_SOURCE_ISOLATION_FAILED");
 const cutoff=epoch(baselineAt);if(cutoff===null)return [];
 const out=[],ids=new Set();
 for(const p of [...g.trades,...(g.position?[g.position]:[])]){
  if(p.symbol!==symbol||p.venue!=="BITGET"||![1,-1].includes(p.side)||!Number.isSafeInteger(p.entryAt)||![p.entry,p.qty,p.stop,p.target].every(x=>Number.isFinite(x)&&x>0))throw Error("GOLD_TELEGRAM_INVALID_SAVED_ROW");
  const id="BITGET_"+metal+"|"+p.entryAt+"|"+p.side;
  if(ids.has(id))throw Error("GOLD_TELEGRAM_DUPLICATE_ROW");ids.add(id);
  const closed=Number.isSafeInteger(p.exitAt),side=p.side===1?"LONG":"SHORT";
  if(closed&&(!Number.isFinite(p.net)||!Number.isFinite(p.exit)||p.exit<=0||p.exitAt<p.entryAt))throw Error("GOLD_TELEGRAM_INVALID_EXIT");
  if(p.entryAt>=cutoff&&!seen[id+"|ENTRY"])out.push({key:id+"|ENTRY",coin,kind:closed?"RECOVERED_ENTRY":"ENTRY",at:p.entryAt,message:[(closed?"🟠":"🟢")+" BITGET "+metal+(closed?" PAPER ENTRY RECOVERED — ":" PAPER TRADE OPENED — ")+symbol,"Side: "+side+" | "+p.policy,"Entry: "+num(p.entry)+" | Qty: "+num(p.qty,8),"SL: "+num(p.stop)+" | TP: "+num(p.target),"Opened: "+iso(p.entryAt),closed?"Already closed; not a new signal.":"Independent paper wallet; not a live order.","REAL-MONEY COPY STATUS: NOT VALIDATED"].join("\n")});
  if(closed&&p.exitAt>=cutoff&&!seen[id+"|EXIT"])out.push({key:id+"|EXIT",coin,kind:"EXIT",at:p.exitAt,message:[(p.reason==="STOP"?"🔴":p.reason==="TARGET"?"🎯":"⚪")+" BITGET "+metal+" PAPER TRADE CLOSED — "+symbol,"Side: "+side+" | "+p.reason,"Entry: "+num(p.entry)+" | Exit: "+num(p.exit),"SL: "+num(p.stop)+" | TP: "+num(p.target),"SAVED NET PnL: "+num(p.net,5)+" USDT","Closed: "+iso(p.exitAt),"Independent BITGET paper wallet · not a live order."].join("\n")});
 }
 return out.sort((a,b)=>a.at-b.at);
}
export class V4TelegramPaperAlerts {
 constructor({dir,getSnapshot,getBooks,getV5Snapshot=null,getV5Books=null,
   getFailedLongSnapshot=null,getFailedLongBooks=null,getGoldSnapshot=null,getResearchSnapshots=null,getResearchBooks=null,getSilverSnapshot=null,
   getSpotLeverageSnapshot=null,getV8LeverageChallengerSnapshot=null,token="",pairCode="",chatId="",statusIntervalMinutes=0,
   fetchImpl=fetch,clock=Date.now,onTradeAck=null}){
  this.dir=resolve(dir);this.file=join(this.dir,NOTIFIER_FILE);
  this.getSnapshot=getSnapshot;this.getBooks=getBooks;this.onTradeAck=onTradeAck;
  this.getV5Snapshot=getV5Snapshot;this.getV5Books=getV5Books;
  this.getFailedLongSnapshot=getFailedLongSnapshot;this.getFailedLongBooks=getFailedLongBooks;this.getGoldSnapshot=getGoldSnapshot;this.getResearchSnapshots=getResearchSnapshots;this.getResearchBooks=getResearchBooks;this.getSilverSnapshot=getSilverSnapshot;
   this.getSpotLeverageSnapshot=getSpotLeverageSnapshot;
  this.getV8LeverageChallengerSnapshot=getV8LeverageChallengerSnapshot;
  const minutes=Number(statusIntervalMinutes);
  this.statusIntervalMs=Number.isFinite(minutes)&&minutes>=30&&minutes<=1440?minutes*60000:0;
  this.token=String(token??"").trim();
  this.pairCode=String(pairCode??"").trim();
  this.explicitChatId=String(chatId??"").trim();
  this.fetch=fetchImpl;this.clock=clock;this.state=initial();
  this.inflight=null;this.started=false;
 }
 async save(){
  const file=join(this.dir,".v4-telegram-"+randomUUID()+".tmp");
  await writeFile(file,JSON.stringify(this.state),{mode:0o600});
  await rename(file,this.file);
 }
 async init(){
  await mkdir(this.dir,{recursive:true});
  try{
   const raw=JSON.parse(await readFile(this.file,"utf8"));
   if(raw.version!==1||!raw.seen||typeof raw.seen!=="object"||
      !Number.isSafeInteger(raw.offset)||raw.offset<0)
    throw Error("V4_TELEGRAM_PERSISTED_STATE_INCOMPATIBLE");
   this.state={...initial(),...raw};
  }catch(e){if(e.code!=="ENOENT")throw e;}
  if(this.explicitChatId){
   if(!/^-?\d{5,20}$/.test(this.explicitChatId))
    throw Error("V4_TELEGRAM_CHAT_ID_INVALID");
   if(this.state.chatId&&String(this.state.chatId)!==this.explicitChatId)
    throw Error("V4_TELEGRAM_CHAT_ID_MISMATCH_REFUSE_AUTO_REPAIR");
   this.state.chatId=this.explicitChatId;
  }
  await this.save();
  return this;
 }
 health(){
  return {configured:!!this.token,configuredForPairing:!!this.token&&!!this.pairCode,
   paired:!!this.state.chatId,ready:!!this.token&&!!this.state.chatId&&
    !!this.state.lastDeliveryAt&&!this.state.lastTradeError,
   pollHealthy:!this.state.lastPollError, pollFailures:this.state.pollFailures,
   pollRetryAttempts:this.state.pollRetryAttempts,pollRetryRecoveries:this.state.pollRetryRecoveries,
   lastPollFailureAt:this.state.lastPollFailureAt,lastPollFailureCode:this.state.lastPollFailureCode,
   lastPollFailureName:this.state.lastPollFailureName,lastPollDurationMs:this.state.lastPollDurationMs,
   lastPollError:this.state.lastPollError,lastTradeError:this.state.lastTradeError,
   v5TradeAlertsSent:this.state.v5TradeAlertsSent,failedLongTradeAlertsSent:this.state.failedLongTradeAlertsSent,goldTradeAlertsSent:this.state.goldTradeAlertsSent,goldBaselineEstablished:!!this.state.goldBaselineAt,researchTradeAlertsSent:{...this.state.researchTradeAlertsSent},researchBaselines:{...this.state.researchBaselines},
   spotLeverageBaselineEstablished:!!this.state.spotLeverageBaselineAt,
   spotLeverageTradeAlertsSent:this.state.spotLeverageTradeAlertsSent,
   v8LeverageChallengerBaselineEstablished:!!this.state.v8LeverageChallengerBaselineAt,
   v8LeverageChallengerTradeAlertsSent:this.state.v8LeverageChallengerTradeAlertsSent,
   v4BestPolicyUpdatesSent:this.state.v4BestPolicyUpdatesSent,
   statusIntervalMinutes:this.statusIntervalMs/60000,
   lastHeartbeatAt:this.state.lastHeartbeatAt,heartbeatCount:this.state.heartbeatCount,
   baselineEstablished:this.state.baseline===true,
   delivered:this.state.delivered,tradeAlertsSent:this.state.tradeAlertsSent,
   lastDeliveryAt:this.state.lastDeliveryAt,
   lastPollAt:this.state.lastPollAt,lastScanAt:this.state.lastScanAt,
   lastError:this.state.lastError,paperOnly:true,ordersEnabled:false,
   persistentDedup:true,oldStrategyRecordsIncluded:false,
   note:"Successful Telegram API send is not proof the mobile device showed a push. At-least-once retries may duplicate after a crash."};
 }
 async api(method,payload){
  if(!this.token)throw Error("TELEGRAM_BOT_TOKEN_NOT_CONFIGURED");
  const response=await this.fetch("https://api.telegram.org/bot"+
   encodeURIComponent(this.token)+"/"+method,{
   method:"POST",headers:{"Content-Type":"application/json"},
   body:JSON.stringify(payload),signal:AbortSignal.timeout(method==="getUpdates"?8000:15000)});
  const data=await response.json().catch(()=>({}));
  if(!response.ok||data.ok!==true)
   throw Error("TELEGRAM_"+method+"_HTTP_"+response.status+"_"+
    redact(data.description));
  return data.result;
 }
 async send(message){
  if(!this.state.chatId)throw Error("TELEGRAM_CHAT_NOT_PAIRED");
  await this.api("sendMessage",{chat_id:this.state.chatId,text:message,
   disable_web_page_preview:true});
  this.state.delivered++;
  this.state.lastDeliveryAt=new Date(this.clock()).toISOString();
  await this.save();
 }
 statusMessage(label="V4 + V5 PAPER SYSTEM STATUS"){
  const snap=this.getSnapshot(),f=snap?.forwardSignalFunnel?.total??{};
  const count=x=>Number.isFinite(x)?String(x):"UNAVAILABLE";
  const exitEvidence=snap?.savedForwardPolicyAttribution?.exitEvidenceBreakdown??null;
  const v5=this.getV5Snapshot?.(),pilot=this.getFailedLongSnapshot?.(),gold=this.getGoldSnapshot?.();
  const blocked=Object.entries(snap?.forwardSignalFunnel?.coins??{})
   .filter(([,c])=>c.last24h?.policyBlockedSignals>0)
   .map(([coin,c])=>coin+" ("+c.last24h.policyBlockedSignals+")").join(", ");
  return ["📡 "+label,
   "V4 markets initialized: "+count(snap?.coinsInitialized)+" / "+count(snap?.coinsConfigured??snap?.coins?.length??28),
   "V4 open / closed: "+count(snap?.openPositions)+" / "+count(snap?.closedTradesRetained),
   "V4 realized net: "+num(snap?.allCoinIndependentRealizedNetUSDT,4)+" USDT",
   "REAL-MONEY COPY STATUS: NOT VALIDATED — all current engines are experimental paper wallets.",
   "DEMO WATCH ONLY: non-overlapping V4 sweep shorts; limited evidence, not a live recommendation.",
   "RESEARCH ONLY: trend shorts, overlapping shorts, or unverified exposure.",
   ...(exitEvidence?["V4 quote-observed exits: "+count(exitEvidence.observedQuoteExitCount)+" | "+num(exitEvidence.observedQuoteExitNetUSDT,4)+" USDT (not broker fills)",
    "V4 OHLC fallback exits: "+count(exitEvidence.closedOHLCFallbackExitCount)+" | "+num(exitEvidence.closedOHLCFallbackExitNetUSDT,4)+" USDT (candle estimates)"]:[]),
   "Last 24h V4 allowed signals: "+count(f.signals)+" | blocked: "+count(f.policyBlockedSignals),
   ...(blocked?["Policy-blocked markets: "+blocked]:[]),
   "Saved entries / exits: "+count(f.paperEntries)+" / "+count(f.paperExits),
   "Pending quote entries: "+count(f.pending),
   v5?.mode==="V5_FOUR_COIN_FORWARD_SHADOW"?
    "V5 RESEARCH (separate): "+count(v5.initialized)+"/4 initialized, "+count(v5.open)+" open, "+count(v5.closed)+" closed, "+num(v5.netUSDT,4)+" USDT realized":
    "V5 research: unavailable or disabled",
   pilot?.mode==="FAILED_LONG_FOUR_COIN_FORWARD_PILOT"?"FAILED LONG EXPERIMENT: "+count(pilot.initialized)+"/4 initialized, "+count(pilot.open)+" open, "+count(pilot.closed)+" closed, "+num(pilot.netUSDT,4)+" USDT realized":"Failed LONG pilot unavailable or disabled",
   ...[["V5",v5],["FAILED LONG",pilot]].filter(([,r])=>r?.open>0).map(([name,r])=>name+" open net: "+(Number.isFinite(r.unrealizedNetUSDT)?num(r.unrealizedNetUSDT,4)+" USDT":"UNAVAILABLE ("+count(r.unpricedOpen)+" unpriced)")),
   ...Object.entries(this.getResearchSnapshots?.()??{}).filter(([name,r])=>["V8","V8A","V9","V10","V11"].includes(name)&&r?.paperOnly===true&&r.realOrders===false).map(([name,r])=>name+" RESEARCH: "+count(r.open)+" open / "+count(r.closed)+" closed · "+num(r.netUSDT,4)+" USDT realized"),
   "Telegram V4 / V5 / FAILED LONG trade alerts: "+this.state.tradeAlertsSent+" / "+this.state.v5TradeAlertsSent+" / "+this.state.failedLongTradeAlertsSent,
   ...(gold?.venue==="BITGET"?["BITGET GOLD: "+(gold.position?"1":"0")+" open / "+count(gold.trades?.length)+" closed · "+num(gold.realizedPnl,4)+" USDT realized · "+this.state.goldTradeAlertsSent+" alerts"]:[]),
   "Research trade alerts: "+Object.entries(this.state.researchTradeAlertsSent).map(([k,v])=>k+" "+v).join(" / "),
   "Telegram polling: "+(this.state.lastPollError?"TEMPORARY ERROR":"OK"),
   snap?.openPositions===0&&f.paperEntries===0?"No saved V4 entries in the last 24 hours; no trade alert is expected.":"Only saved paper fills generate trade alerts.",
   "Status notification, NOT a trade. No broker orders.",
   iso(this.clock())].join("\n");
 }
 async poll(){
  if(!this.pairCode)return;
  const startedAt=this.clock(),payload={offset:this.state.offset,
   timeout:0,limit:20,allowed_updates:["message"]};
  let updates=null;
  for(let attempt=0;attempt<3;attempt++){
   try{
    updates=await this.api("getUpdates",payload);
    if(!Array.isArray(updates))throw Error("TELEGRAM_UPDATES_INVALID");
    if(attempt>0)this.state.pollRetryRecoveries++;
    this.state.lastPollAt=new Date(this.clock()).toISOString();
    this.state.lastPollDurationMs=Math.max(0,this.clock()-startedAt);
    this.state.lastPollFailureAt=null;this.state.lastPollFailureCode=null;
    this.state.lastPollFailureName=null;this.state.lastPollError=null;
    break;
   }catch(err){
    const details=pollErrorDetails(err),retry=attempt<2&&retryablePollError(err);
    if(!retry){
     this.state.lastPollDurationMs=Math.max(0,this.clock()-startedAt);
     this.state.lastPollFailureAt=new Date(this.clock()).toISOString();
     this.state.lastPollFailureCode=details.code;
     this.state.lastPollFailureName=details.name;
     this.state.lastPollError=details.message;
     throw Error(details.message);
    }
    this.state.pollRetryAttempts++;
    await pollDelay(attempt===0?350:900);
   }
  }
  for(const u of updates){
   if(!Number.isSafeInteger(u.update_id)||u.update_id<this.state.offset)continue;
   const message=u.message,chat=message?.chat,cmd=String(message?.text??"").trim();
   if(chat?.id){
    if(!this.state.chatId&&chat.type==="private"&&cmd==="/start "+this.pairCode){
     this.state.chatId=String(chat.id);
     this.state.baseline=false;this.state.seen={};this.state.firstConnectedSent=false;
     this.state.baselineAt=null;this.state.goldBaselineAt=null;this.state.researchBaselines={};
     this.state.spotLeverageBaselineAt=null;this.state.v8LeverageChallengerBaselineAt=null;
     await this.save();
     await this.send("✅ BASIT V4 PAPER BOT paired. Checking the fresh "+ACTIVE_V4_COINS.length+"-coin ledger. Automatic open/SL/TP/close alerts will begin after the initial baseline. No live orders.");
    }else if(String(chat.id)===String(this.state.chatId)){
     if(cmd==="/test"||cmd==="/start"||cmd==="/start "+this.pairCode){
      await this.send("✅ V4 PAPER TELEGRAM TEST DELIVERED\nMarkets: "+ACTIVE_V4_COINS.length+"\nPaper-only: YES\nPaired: YES\nNo synthetic trade was opened.\n"+new Date(this.clock()).toISOString());
     }else if(cmd==="/status")await this.send(this.statusMessage());
    }
   }
   // A failed command response must not acknowledge/discard the incoming update.
   this.state.offset=u.update_id+1;
   await this.save();
  }
 }
 async deliverEvents(events,engine){
  let sent=0;
  for(const event of events){
   if(this.state.seen[event.key]||sent>=30)continue;
   await this.send(event.message);
   this.state.seen[event.key]=true;
   if(engine==="V4"&&event.kind==="POLICY_UPDATE")this.state.v4BestPolicyUpdatesSent++;
   else if(engine==="V4")this.state.tradeAlertsSent++;
   else if(engine==="V5")this.state.v5TradeAlertsSent++;
   else if(engine==="FAILED LONG")this.state.failedLongTradeAlertsSent++;
   else if(engine==="BITGET GOLD")this.state.goldTradeAlertsSent++;
   else if(["V8","V8A","V9","V10","V11","BITGET SILVER"].includes(engine))this.state.researchTradeAlertsSent[engine]=(this.state.researchTradeAlertsSent[engine]??0)+1;
   else if(engine==="SPOT LEVERAGE")this.state.spotLeverageTradeAlertsSent++;
   else if(engine==="V8 LEVERAGE CHALLENGER")this.state.v8LeverageChallengerTradeAlertsSent++;
   else throw Error("UNKNOWN_TELEGRAM_ENGINE");
   await this.save();
   console.log(engine.replaceAll(" ","_")+"_TELEGRAM_TRADE_ACK "+JSON.stringify({
    coin:event.coin,kind:event.kind,at:new Date(event.at).toISOString(),
    deliveredAt:this.state.lastDeliveryAt,paperOnly:true}));
   if(engine==="V4"&&event.kind==="ENTRY"){try{this.onTradeAck?.({engine,kind:event.kind,coin:event.coin,entryAt:event.at,deliveredAt:Date.parse(this.state.lastDeliveryAt)});}catch{}}
   sent++;
  }
  return sent;
 }
 async scan(){
  const snap=this.getSnapshot(),books=this.getBooks();
  const {events,baselineKeys}=v4TelegramEvents(snap,books,this.state.seen,
   this.state.baselineAt??this.state.lastScanAt);
  if(!this.state.baseline){
   for(const key of baselineKeys)this.state.seen[key]=true;
   this.state.baseline=true;this.state.baselineAt=new Date(this.clock()).toISOString();
   this.state.lastScanAt=this.state.baselineAt;
   await this.save();
   // First connection is retried below if Telegram failed during the welcome.
  }
  if(!this.state.firstConnectedSent){
   await this.send("✅ BASIT V4 PAPER notifications active for "+(snap?.coinsConfigured??snap?.coins?.length??ACTIVE_V4_COINS.length)+" crypto markets.\nFuture saved paper ENTRY, STOP/TP and EXIT events will be sent here. Existing trades were not replayed.\nNo real orders.");
   this.state.firstConnectedSent=true;await this.save();
   return {baseline:true,events:0};
  }
  const sent=await this.deliverEvents(events,"V4");
  this.state.lastScanAt=new Date(this.clock()).toISOString();
  await this.save();
  return {baseline:false,events:sent};
 }
 async scanV5(){
  const s=this.getV5Snapshot?.();if(!s)return {events:0,disabled:true};
  const {events}=v5TelegramEvents(s,this.getV5Books?.(),this.state.seen);
  return {events:await this.deliverEvents(events,"V5")};
 }
 async scanFailedLong(){
  const s=this.getFailedLongSnapshot?.();if(!s)return {events:0,disabled:true};
  const {events}=failedLongTelegramEvents(s,this.getFailedLongBooks?.(),this.state.seen);
  return {events:await this.deliverEvents(events,"FAILED LONG")};
 }
 async scanGold(){
  const g=this.getGoldSnapshot?.();if(!g)return {events:0,disabled:true};
  if(!this.state.goldBaselineAt){goldTelegramEvents(g,{},null);this.state.goldBaselineAt=new Date(this.clock()).toISOString();await this.save();return {events:0,baseline:true};}
  return {events:await this.deliverEvents(goldTelegramEvents(g,this.state.seen,this.state.goldBaselineAt),"BITGET GOLD")};
 }
 async scanResearch(engine){
  const snapshots=this.getResearchSnapshots?.()??{},s=snapshots[engine],books=this.getResearchBooks?.()?.[engine];
  if(!s||!books)return;
  const modes={V8:"V8_MARKET_RETEST_FORWARD_PAPER",V8A:"V8_ANCHORED_MARKET_RETEST_FORWARD_PAPER",V9:"V9_TRANSITION_SWEEP_FORWARD_PAPER",V10:"V10_ADAPTIVE_FORWARD_PAPER",V11:"V11_STRUCTURE_FORWARD_PAPER"};
  const original=["BTC","ETH","SOL","XRP","ADA","UNI","OP","DOGE"],expanded=[...original,"LINK","LTC","AAVE","ETC","FIL","ATOM","BCH","NEAR"];
  const expected=engine==="V8"&&s.coins?.length===16?expanded:original;
  if(s.mode!==modes[engine]||s.paperOnly!==true||s.realOrders!==false||s.historyImported!==false||s.autoPromoted!==false||!Array.isArray(s.coins)||s.coins.map(c=>c.coin).sort().join(",")!==expected.sort().join(",")||Object.keys(books).sort().join(",")!==expected.sort().join(","))throw Error("RESEARCH_TELEGRAM_SOURCE_ISOLATION_FAILED");
  const rows=s.coins.map(r=>({...r,open:r.open?{...r.open,policy:books[r.coin]?.position?.signalPolicy,riskBudgetUSDT:books[r.coin]?.position?.riskBudgetUSDT}:null}));
  const prior=this.state.researchBaselines[engine],cutoff=prior??new Date(this.clock()).toISOString();
  const {events,baselineKeys}=savedEvents(rows,books,this.state.seen,cutoff,engine,expected.length);
  if(!prior){for(const key of baselineKeys)this.state.seen[key]=true;this.state.researchBaselines[engine]=cutoff;await this.save();return;}
  await this.deliverEvents(events,engine);
 }
 async scanSilver(){
  const g=this.getSilverSnapshot?.();if(!g)return;
  const key="BITGET SILVER",cutoff=this.state.researchBaselines[key];
  if(!cutoff){goldTelegramEvents(g,{},null,"SILVER");this.state.researchBaselines[key]=new Date(this.clock()).toISOString();await this.save();return;}
  await this.deliverEvents(goldTelegramEvents(g,this.state.seen,cutoff,"SILVER"),key);
 }
 async scanSpotLeverage(){
  const snapshot=this.getSpotLeverageSnapshot?.();
  if(!snapshot)return {events:0,disabled:true};
  if(!this.state.spotLeverageBaselineAt){
   const {baselineKeys}=spotLeverageTelegramEvents(snapshot,{},null);
   for(const key of baselineKeys)this.state.seen[key]=true;
   this.state.spotLeverageBaselineAt=new Date(this.clock()).toISOString();
   await this.save();
   return {events:0,baseline:true};
  }
  const {events}=spotLeverageTelegramEvents(snapshot,this.state.seen,this.state.spotLeverageBaselineAt);
  return {events:await this.deliverEvents(events,"SPOT LEVERAGE")};
 }
 async scanV8LeverageChallenger(){
  const snapshot=this.getV8LeverageChallengerSnapshot?.();
  if(!snapshot)return {events:0,disabled:true};
  if(!this.state.v8LeverageChallengerBaselineAt){
   const {baselineKeys}=v8LeverageChallengerTelegramEvents(snapshot,{},null);
   for(const key of baselineKeys)this.state.seen[key]=true;
   this.state.v8LeverageChallengerBaselineAt=new Date(this.clock()).toISOString();
   await this.save();
   return {events:0,baseline:true};
  }
  const {events}=v8LeverageChallengerTelegramEvents(snapshot,this.state.seen,
   this.state.v8LeverageChallengerBaselineAt);
  return {events:await this.deliverEvents(events,"V8 LEVERAGE CHALLENGER")};
 }
 async heartbeat(){
  if(!this.statusIntervalMs)return false;
  const last=epoch(this.state.lastHeartbeatAt),now=this.clock();
  if(last!==null&&now-last<this.statusIntervalMs)return false;
  await this.send(this.statusMessage("PAPER SYSTEM STATUS — NOT A TRADE"));
  this.state.lastHeartbeatAt=new Date(this.clock()).toISOString();
  this.state.heartbeatCount++;await this.save();
  console.log("V4_TELEGRAM_STATUS_ACK "+JSON.stringify({
   at:this.state.lastHeartbeatAt,statusMessages:this.state.heartbeatCount,paperOnly:true}));
  return true;
 }
 async tick(){
  if(this.inflight)return this.inflight;
  if(!this.token)return {disabled:true,reason:"TELEGRAM_BOT_TOKEN_MISSING"};
  this.inflight=(async()=>{
   await Promise.resolve();
   const errors=[],deliveryErrors=[];let result={paired:!!this.state.chatId};
   let primaryScanned=false;
   try{
    // Once paired and initialized, deliver already-saved primary V4 events
    // before polling chat commands. A slow getUpdates retry should not delay
    // an entry/exit that is already present at the beginning of this tick.
    // Keep the single serialized state writer and ordinary pairing baseline.
    if(this.state.chatId&&this.state.baseline&&this.state.firstConnectedSent){
     primaryScanned=true;
     try{result=await this.scan();}catch(err){deliveryErrors.push("V4: "+redact(err?.message));}
    }
    // Polling failures remain independent of saved trade delivery.
    if(this.pairCode)try{await this.poll();this.state.lastPollError=null;}
    catch(err){
     this.state.lastPollError=redact(err?.message);this.state.pollFailures++;
     errors.push("POLL: "+this.state.lastPollError);
    }
    if(this.state.chatId){
     if(!primaryScanned)try{result=await this.scan();}catch(err){deliveryErrors.push("V4: "+redact(err?.message));}
     try{await this.scanV5();}catch(err){deliveryErrors.push("V5: "+redact(err?.message));}
     try{await this.scanFailedLong();}catch(err){deliveryErrors.push("FAILED LONG: "+redact(err?.message));}
     try{await this.scanGold();}catch(err){deliveryErrors.push("BITGET GOLD: "+redact(err?.message));}
     for(const engine of ["V8","V8A","V9","V10","V11"])try{await this.scanResearch(engine);}catch(err){deliveryErrors.push(engine+": "+redact(err?.message));}
     try{await this.scanSilver();}catch(err){deliveryErrors.push("BITGET SILVER: "+redact(err?.message));}
     try{await this.scanSpotLeverage();}catch(err){deliveryErrors.push("SPOT LEVERAGE: "+redact(err?.message));}
     try{await this.scanV8LeverageChallenger();}catch(err){deliveryErrors.push("V8 LEVERAGE CHALLENGER: "+redact(err?.message));}
     this.state.lastTradeError=deliveryErrors.length?deliveryErrors.join("; "):null;
     errors.push(...deliveryErrors);
     if(!deliveryErrors.length)try{await this.heartbeat();}
      catch(err){errors.push("STATUS: "+redact(err?.message));}
    }
    this.state.lastError=errors.length?errors.join("; "):null;
    if(errors.length)console.warn("V4_TELEGRAM_WARNING "+this.state.lastError);
    await this.save();
    return errors.length?{...result,ok:false,error:this.state.lastError}:result;
   }catch(err){
    this.state.lastError=redact(err?.message);
    console.warn("V4_TELEGRAM_WARNING "+this.state.lastError);
    await this.save().catch(()=>{});
    return {ok:false,error:this.state.lastError};
   }finally{this.inflight=null;}
  })();
  return this.inflight;
 }
 start(){
  if(this.started)return;
  this.started=true;
  console.log("V4_TELEGRAM_START "+JSON.stringify(this.health()));
  if(!this.token)return;
  void this.tick();
  const timer=setInterval(()=>void this.tick(),12000);
  timer.unref?.();
 }
}
