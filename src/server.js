import http from "node:http";
import {readFile,writeFile,rename} from "node:fs/promises";
import {join,dirname} from "node:path";
import {fileURLToPath} from "node:url";
import {randomUUID,timingSafeEqual} from "node:crypto";
import {COINS,TIMEFRAMES,EXIT_MODES,NON_BINANCE,STRATEGIES,validateCoinConfig} from "./config.js";
import {Store} from "./storage.js";
import {GoldSweepForwardPaper} from "./gold-forward-paper.js";
import {fetchCandles} from "./market.js";
import {backtest,compareOnBars,DEFAULT_COSTS} from "./backtest.js";
import {compareOriginalExitModes} from "./original-exit-comparison.js";
import {advancePaper} from "./paper.js";
import {SelectiveReversalPaper,SELECTIVE_V3_COINS} from "./selective-reversal-paper.js";
import {ActiveRegimeV4Paper,ACTIVE_V4_COINS,ACTIVE_V4_EXPANSION_COINS,ACTIVE_V4_UNIVERSE_EXPANSION_ID} from "./active-regime-v4-paper.js";
import {V4FrequencyChallenger,V4ShortFrequencyChallenger,V4_FREQUENCY_COINS} from "./v4-frequency-challenger.js";
import {V4TelegramPaperAlerts} from "./v4-telegram-paper-alerts.js";
import {V4ManualCopyObserver,V4_MANUAL_COPY_REVISION} from "./v4-manual-copy-observer.js";
import {WeexCopyObserver,WEEX_COPY_REVISION} from "./weex-copy-observer.js";
import {parseManualPaperCloseRequest} from "./v4-manual-paper-close.js";
import {V5ForwardShadow,V5_FORWARD_COINS} from "./v5-forward-shadow.js";
import {V8ForwardShadow,V9ForwardShadow,V10ForwardShadow,V11ForwardShadow,
 V8_FORWARD_COINS,V8_EXPANSION_COINS} from "./v8-forward-paper.js";
import {sourceEntryCapacity} from "./shared-entry-capacity.js";
import {V8_COSTS,V8_PROFILE} from "./v8-market-retest.js";
import {V5_PROFILE} from "./v5-1h-expansion-research.js";
import {v10IndependentSignalSeries} from "./v10-adaptive.js";
import {classifyEntryContext,summarizeEntryContext} from "./v4-entry-context-review.js";
import {recentClosed,auditClosedCoin,summarizeClosedReview} from "./v4-closed-trade-review.js";
import {v11SignalSeries} from "./v11-structure-reversal.js";
import {compareSavedExits,summarizeExitComparisons} from "./v11-exit-comparison.js";
import {FailedLongForwardPilot,FAILED_LONG_PILOT_COINS} from "./failed-long-forward-pilot.js";
import {FAILED_LONG_PROFILE} from "./failed-long-pilot-signals.js";
import {probeDirectMetals} from "./metals-direct-probe.js";
import {restoreMetalsArchive} from "./metals-public-archive.js";
import {probeBitgetMetals,sampleBitgetGoldQuote} from "./bitget-metals-probe.js";
import {auditBlockedCoin,savedBlockedLongEvents,summarizeBlockedAudit,savedUnfilledShortEvents,auditUnfilledShortCoin,summarizeUnfilledShortAudit} from "./v4-blocked-outcome-audit.js";
import {assertLatestClosedBars,candleCoverage} from "./candle-coverage.js";
import {archivePriorPaperStrategies} from "./active-v4-archive.js";
import {activeTradeDesk,deskLiveCoverage} from "./active-trade-desk.js";
import {ExpansionObserver} from "./expansion-observer.js";
import {V7AdaptiveResearch} from "./v7-adaptive-research.js";
import {FastResearch,compactFastResearchReport,STRUCTURAL_PROFILES} from "./fast-market-research.js";
import {ObservedStructuralExecution} from "./observed-structural-execution.js";
import {SharedEntryExecutionResearch,EXECUTION_STEP_MS} from "./shared-entry-execution.js";
import {sharedEntryHealthLogLines} from "./shared-entry-health-log.js";
import {BitgetEntryMarketStream,fetchBitgetExecutionCandles} from "./bitget-entry-market-stream.js";
import {SpotVenueObserver,ExactExitDepthObserver} from "./spot-venue-depth-research.js";
import {SpotVenueEvidence} from "./spot-venue-evidence.js";
import {activeCorrelationRisk} from "./active-correlation-risk.js";
import {MetalsResearchObserver} from "./metals-research-observer.js";
import {BitgetGoldPaper,goldBitgetSignal,validGoldInstrument,
 BITGET_GOLD_MAX_CANDLE_LATENESS_MS} from "./bitget-gold-paper.js";
import {BitgetSilverPaper} from "./bitget-silver-paper.js";
import {BitgetGoldStream} from "./bitget-gold-stream.js";
import {GoldH1Forward} from "./bitget-gold-h1-forward.js";
import {DerivativeContext} from "./derivative-context.js";
import {OIReversalObserver} from "./oi-reversal-observer.js";
import {IsolatedEventSweepResearch} from "./event-sweep-isolated-worker.js";
import {readDailyMacro} from "./daily-macro-context.js";
import {SpotQuoteObserver,selectV4SpotRestRefresh} from "./spot-quotes.js";
import {v4TenSecondDecision,v4TenSecondResearchSnapshot} from "./v4-ten-second-research.js";
import {V4TenSecondPaper} from "./v4-ten-second-paper.js";
import {v4OneMinutePullbackDecision,v4OneMinutePullbackResearchSnapshot} from "./v4-one-minute-pullback.js";
import {V4OneMinutePullbackPaper} from "./v4-one-minute-pullback-paper.js";
import {BinanceDepthObserver} from "./binance-depth-observer.js";
import {SpotLeverageOverlay} from "./spot-leverage-overlay.js";
import {SpotLeverageFlowExitShadow} from "./spot-leverage-flow-exit-shadow.js";
import {V8SpotStructureLeverageChallenger} from "./v8-leverage-challenger.js";
import {V4HighConvictionLeverageWallet} from "./v4-high-conviction-leverage.js";
import {applySpotPaperExit} from "./spot-paper-exit.js";
import {applySpotPaperEntry} from "./spot-paper-entry.js";
import {originalLossRiskReport} from "./original-loss-risk-guard.js";
import {effectiveOriginalPaperRisk,originalPortfolioLossDefense} from "./original-portfolio-loss-defense.js";
import {originalDirectionalLossDefense} from "./original-directional-loss-defense.js";
import {paperEngineAdmission} from "./paper-admission.js";
import {buildNotifierSnapshot} from "./notifier-snapshot.js";
import {buildChallengerNotifierSnapshot} from "./challenger-notifier-snapshot.js";
import {summarizePaperBook} from "./paper-performance.js";
import {SpotLeadLagResearch} from "./leadlag-shadow.js";
import {paperPortfolioSnapshot} from "./portfolio-observability.js";
import {buildPaperSystemAudit} from "./portfolio-supervision.js";
import {portfolioRiskRadar} from "./portfolio-risk-radar.js";
import {auditPaperStopGates} from "./stop-gate-audit.js";
import {paperMarkToMarket} from "./paper-mark-to-market.js";
import {RestQuoteShadow,activeQuoteWatch} from "./rest-quote-shadow.js";
import {v4DueClosedBoundary,bitgetGoldBoundaryAttempt} from "./v4-close-boundary.js";
import {fetchChartCandles,validateChartQuery,spotChartProvenance} from "./chart-market.js";
import {chartTradingData,chartIndependentSuiCanary,chartIndependentNightPaper,chartIndependentSelectiveV3} from "./trade-chart.js";
import {savedTradeHistory,archivedSuiTradeHistory} from "./paper-trade-history.js";
import {buildCoinHistory} from "./coin-terminal-history.js";
import {paperCoinCoverageRow,paperCoinCoverageReport} from "./coin-coverage.js";
import {ForwardChallengerStore,limitsForEntry as challengerEntryLimits} from "./challenger-engine.js";
import {rankPaperQuoteEntries} from "./paper-entry-ranking.js";
import {SuiVolumeCanary,SUI_CANARY_PROFILE} from "./sui-volume-canary.js";
import {shouldObserveSpotCoin,quotePaperPosition} from "./dedicated-spot-routing.js";
import {NightVolumePaper,NIGHT_PAPER_PROFILE} from "./night-volume-paper.js";
import {ShortRegimePaper,SHORT_REGIME_COINS} from "./short-regime-paper.js";
import {compareShortRegimeHistory} from "./short-regime-research.js";
import {multifactorTradeAudit} from "./multifactor-research.js";
import {perCoinStrategyHealth} from "./coin-strategy-health.js";
import {savedSignalFrequencyAudit} from "./signal-frequency-audit.js";
import {OriginalEntryGateObservations} from "./original-entry-gate-observations.js";
import {BTC_PILOT_RESULTS} from "./btc-pilot-results.js";
import {buildForwardLossDiagnostics} from "./forward-loss-diagnostics.js";
import {originalPerformanceDrift} from "./original-performance-drift.js";
import {fetchMetalsChart,fetchMetalsStatus,fetchYieldCorrelationEvidence,fetchMetalsPaperTradeHistory} from "./metals-terminal-feed.js";
import {readCryptoMarketContext} from "./macro-context.js";
import {readDailyTreasuryYield} from "./daily-treasury-yield.js";
import {spotMarketQuoteSnapshot} from "./market-quote-snapshot.js";
import {validateScanMinutes,hasUnprocessedClosedBar} from "./scan-schedule.js";
import {pineResearchDraft} from "./pine.js";
import {alignedRange,requestedBars,cropToRange,validateDays} from "./research-window.js";

const ROOT=join(dirname(fileURLToPath(import.meta.url)),"..");
const PROD=process.env.NODE_ENV==="production";
const TOKEN=process.env.ADMIN_TOKEN??"";
const AUTO_PAPER_SCAN=PROD&&process.env.AUTO_PAPER_SCAN==="true";
const AUTO_RESEARCH_ONCE=PROD&&process.env.AUTO_RESEARCH_ONCE==="true";
const PAPER_SPOT_QUOTE_OBSERVER=PROD&&process.env.PAPER_SPOT_QUOTE_OBSERVER==="true";
const PAPER_SPOT_INTRABAR_EXIT=PROD&&process.env.PAPER_SPOT_INTRABAR_EXIT==="true";
const PAPER_SPOT_QUOTE_ENTRIES=PROD&&process.env.PAPER_SPOT_QUOTE_ENTRIES==="true";
if(PAPER_SPOT_INTRABAR_EXIT&&!PAPER_SPOT_QUOTE_OBSERVER)throw Error("Spot paper exit requires Spot quote observer");
if(PAPER_SPOT_QUOTE_ENTRIES&&(!PAPER_SPOT_INTRABAR_EXIT||!PAPER_SPOT_QUOTE_OBSERVER))
  throw Error("Forward paper entries require quote observer and forward paper exits");
const SCAN_INTERVAL_MINUTES=validateScanMinutes(process.env.AUTO_SCAN_INTERVAL_MINUTES??60);
const FORWARD_CHALLENGERS=PROD&&AUTO_PAPER_SCAN&&PAPER_SPOT_QUOTE_ENTRIES&&
  process.env.CHALLENGER_FORWARD_PAPER!=="false";
const SUI_CANARY_ENABLED=PROD&&AUTO_PAPER_SCAN&&PAPER_SPOT_QUOTE_ENTRIES&&
  process.env.SUI_FACTOR_CANARY_ENABLED==="true";
const SHORT_REGIME_ENABLED=PROD&&AUTO_PAPER_SCAN&&PAPER_SPOT_QUOTE_ENTRIES&&
  process.env.SHORT_REGIME_FORWARD_CANARY!=="false";
// Only the new independent V4 ledger may open NEW Spot entries after cutover.
const V4_CUTOVER=PROD&&AUTO_PAPER_SCAN&&PAPER_SPOT_QUOTE_ENTRIES;
if(PROD && TOKEN.length<32)throw new Error("Production requires ADMIN_TOKEN with at least 32 characters");
if(PROD && !process.env.DATA_DIR)throw new Error("Production requires DATA_DIR pointing at a mounted persistent Railway volume");
const store=await new Store(process.env.DATA_DIR??join(ROOT,"data")).init();
const goldForward=new GoldSweepForwardPaper(process.env.DATA_DIR??join(ROOT,"data"));
try{await goldForward.init();}
catch(err){
 // Fail closed for this isolated paper strategy; never take down ORIGINAL ledgers.
 goldForward.disabled=true;goldForward.lastError="INIT_FAILED_"+String(err?.message??err).slice(0,150);
 console.error("GOLD_FORWARD_INIT_ERROR "+goldForward.lastError);
}
const challengers=await new ForwardChallengerStore(process.env.DATA_DIR??join(ROOT,"data")).init();
const suiCanary=SUI_CANARY_ENABLED?
  await new SuiVolumeCanary(process.env.DATA_DIR??join(ROOT,"data")).init():null;
// User-selected main SUI PAPER strategy: the existing independent 4h
// volume/channel/ATR-trail ledger. Original and challenger SUI are archives,
// never reset, never reused for new entries or promoted to real orders.
const SUI_PRIMARY_VOLUME_PAPER=!!suiCanary;
// NIGHT starts on the next completed 4h candle: independent research PAPER ONLY.
// NIGHT exact audit: 24 hypotheses, 1 TRAIN pass but negative HOLDOUT.
// Active volume/ATR model had negative TRAIN, no forward profitability proof.
const NIGHT_PAPER_ENABLED=PROD&&AUTO_PAPER_SCAN&&PAPER_SPOT_QUOTE_ENTRIES;
const nightPaper=NIGHT_PAPER_ENABLED?
  await new NightVolumePaper(process.env.DATA_DIR??join(ROOT,"data")).init():null;
// Lower-risk LINK/NEAR strict-SHORT accounts use their own independent file.
const shortRegimePaper=SHORT_REGIME_ENABLED?
  await new ShortRegimePaper(process.env.DATA_DIR??join(ROOT,"data")).init(store.state.coins):null;
let selectiveV3Paper=null;
if(PROD&&AUTO_PAPER_SCAN&&PAPER_SPOT_QUOTE_ENTRIES){
 try{
  selectiveV3Paper=await new SelectiveReversalPaper(process.env.DATA_DIR??join(ROOT,"data")).init(store.state.coins);
  console.log("SELECTIVE_V3_CANARY_READY "+JSON.stringify({coins:Object.keys(selectiveV3Paper.state.profiles),
    separateLedgers:true,originalUntouched:true,noAutoPromotion:true,realOrders:false}));
 }catch(err){selectiveV3Paper=null;console.warn("SELECTIVE_V3_INIT_FAILED_SAFE "+
  String(err?.message??err).slice(0,150));}
}
// Fail closed before enabling V4 if the immutable original paper archive fails.
const v4Archive=V4_CUTOVER?
 await archivePriorPaperStrategies(process.env.DATA_DIR):null;
const activeV4Paper=V4_CUTOVER?
 await new ActiveRegimeV4Paper(process.env.DATA_DIR,{retestEntries:true,anchoredEntries:true}).init():null;
// Separate experimental long-only frequency hypothesis; never mutates the active V4 books.
let v4FrequencyChallenger=null,v4FrequencyChallengerInitError=null;
if(activeV4Paper&&PAPER_SPOT_QUOTE_OBSERVER&&PAPER_SPOT_INTRABAR_EXIT){
 try{v4FrequencyChallenger=await new V4FrequencyChallenger(process.env.DATA_DIR,{entriesEnabled:false}).init();}
 catch(err){v4FrequencyChallengerInitError=String(err?.message??err).slice(0,150);
  console.warn("V4_FREQUENCY_CHALLENGER_INIT_WARNING "+v4FrequencyChallengerInitError);}
}
// Separate SHORT-only frequency test; independent of active V4 and the long challenger.
let v4ShortFrequencyChallenger=null,v4ShortFrequencyChallengerInitError=null;
if(activeV4Paper&&PAPER_SPOT_QUOTE_OBSERVER&&PAPER_SPOT_INTRABAR_EXIT){
 try{v4ShortFrequencyChallenger=await new V4ShortFrequencyChallenger(process.env.DATA_DIR,{entriesEnabled:false}).init();}
 catch(err){v4ShortFrequencyChallengerInitError=String(err?.message??err).slice(0,150);
  console.warn("V4_SHORT_FREQUENCY_CHALLENGER_INIT_WARNING "+v4ShortFrequencyChallengerInitError);}
}
// Explicit opt-in, separate research only. A shadow-init fault must not stop V4.
let v5Shadow=null,v5ShadowInitError=null;
const V5_SHADOW_ENABLED=!!activeV4Paper&&PAPER_SPOT_QUOTE_OBSERVER&&
 PAPER_SPOT_INTRABAR_EXIT&&process.env.V5_FORWARD_SHADOW_ENABLED==="true";
if(V5_SHADOW_ENABLED){
 try{v5Shadow=await new V5ForwardShadow(process.env.DATA_DIR,{reclaim:true,entriesEnabled:process.env.V5_FORWARD_SHADOW_ENTRIES_ENABLED!=="false"}).init();}
 catch(err){v5ShadowInitError=String(err?.message??err).slice(0,150);
  console.warn("V5_SHADOW_INIT_WARNING "+v5ShadowInitError);}
}
let v8Paper=null,v8InitError=null;
if(activeV4Paper&&PAPER_SPOT_QUOTE_OBSERVER&&PAPER_SPOT_INTRABAR_EXIT){try{v8Paper=await new V8ForwardShadow(process.env.DATA_DIR,{expand:true,entriesEnabled:process.env.V8_FORWARD_PAPER_ENTRIES_ENABLED==="true"}).init();}catch(err){v8InitError=String(err?.message??err).slice(0,120);console.warn("V8_INIT_WARNING "+v8InitError);}}
// New V4 + baseline V8 leverage overlay: Spot quotes only, separate persisted state.
let spotLeverageOverlay=null,spotLeverageOverlayInitError=null;
if(activeV4Paper&&v8Paper){
 try{spotLeverageOverlay=await new SpotLeverageOverlay(process.env.DATA_DIR).init();}
 catch(err){spotLeverageOverlayInitError=String(err?.message??err).slice(0,150);
  console.warn("SPOT_LEVERAGE_OVERLAY_INIT_WARNING "+spotLeverageOverlayInitError);}
}
let spotLeverageFlowExitShadow=null,spotLeverageFlowExitShadowInitError=null;
if(spotLeverageOverlay){
 try{spotLeverageFlowExitShadow=await new SpotLeverageFlowExitShadow(process.env.DATA_DIR).init(spotLeverageOverlay.state);}
 catch(err){spotLeverageFlowExitShadowInitError=String(err?.message??err).slice(0,150);
  console.warn("SPOT_LEVERAGE_FLOW_EXIT_SHADOW_INIT_WARNING "+spotLeverageFlowExitShadowInitError);}
}
let v8aPaper=null,v8aInitError=null;
const V8A_FORWARD_PAPER_ENABLED=!!activeV4Paper&&PAPER_SPOT_QUOTE_OBSERVER&&PAPER_SPOT_INTRABAR_EXIT&&process.env.V8A_FORWARD_PAPER_ENABLED==="true";
if(V8A_FORWARD_PAPER_ENABLED){try{v8aPaper=await new V8ForwardShadow(process.env.DATA_DIR,{variant:"V8A",entriesEnabled:process.env.V8A_FORWARD_PAPER_ENTRIES_ENABLED==="true"}).init();}catch(err){v8aInitError=String(err?.message??err).slice(0,150);console.warn("V8A_INIT_WARNING "+v8aInitError);}}
let v8bPaper=null,v8bInitError=null;
const V8B_FORWARD_PAPER_ENABLED=!!activeV4Paper&&PAPER_SPOT_QUOTE_OBSERVER&&PAPER_SPOT_INTRABAR_EXIT&&process.env.V8B_FORWARD_PAPER_ENABLED==="true";
if(V8B_FORWARD_PAPER_ENABLED){try{v8bPaper=await new V8ForwardShadow(process.env.DATA_DIR,{variant:"V8B",entriesEnabled:process.env.V8B_FORWARD_PAPER_ENTRIES_ENABLED==="true"}).init();}catch(err){v8bInitError=String(err?.message??err).slice(0,150);console.warn("V8B_INIT_WARNING "+v8bInitError);}}
let v9Paper=null,v9InitError=null;
if(activeV4Paper&&PAPER_SPOT_QUOTE_OBSERVER&&PAPER_SPOT_INTRABAR_EXIT){try{v9Paper=await new V9ForwardShadow(process.env.DATA_DIR,{entriesEnabled:process.env.V9_FORWARD_PAPER_ENTRIES_ENABLED==="true"}).init();}catch(err){v9InitError=String(err?.message??err).slice(0,120);console.warn("V9_INIT_WARNING "+v9InitError);}}
let v10Paper=null,v10InitError=null;
if(activeV4Paper&&PAPER_SPOT_QUOTE_OBSERVER&&PAPER_SPOT_INTRABAR_EXIT){try{v10Paper=await new V10ForwardShadow(process.env.DATA_DIR,{signalFn:v10IndependentSignalSeries,entriesEnabled:process.env.V10_FORWARD_PAPER_ENTRIES_ENABLED==="true"}).init();}catch(err){v10InitError=String(err?.message??err).slice(0,120);console.warn("V10_INIT_WARNING "+v10InitError);}}
let v11Paper=null,v11InitError=null;
if(activeV4Paper&&PAPER_SPOT_QUOTE_OBSERVER&&PAPER_SPOT_INTRABAR_EXIT){try{
 v11Paper=await new V11ForwardShadow(process.env.DATA_DIR,{signalFn:(b,btc,at,coin,now)=>{
 const model=v11SignalSeries(b,btc,at),q=quoteObserver.quotes.get(coin);
 const fresh=q&&q.receivedAt<=now&&now-q.receivedAt<=1500&&Number.isFinite(q.bidQty)&&Number.isFinite(q.askQty)&&q.bidQty>=0&&q.askQty>=0&&q.bidQty+q.askQty>0;
 model.decision.evidence={...model.decision.evidence,derivativesAtClose:derivativeContext?.contextAt(coin+"USDT",at)??null,
  observedBookAfterClose:fresh?{receivedAt:q.receivedAt,imbalance:(q.bidQty-q.askQty)/(q.bidQty+q.askQty),spreadBps:q.spreadBps}:null,
  contextResearchOnly:true};
 return model;
 }}).init();
}catch(err){v11InitError=String(err?.message??err).slice(0,120);console.warn("V11_INIT_WARNING "+v11InitError);}}
let failedLongPilot=null,failedLongInitError=null;
if(activeV4Paper&&PAPER_SPOT_QUOTE_OBSERVER&&PAPER_SPOT_INTRABAR_EXIT){
 try{failedLongPilot=await new FailedLongForwardPilot(process.env.DATA_DIR).init();}
 catch(err){failedLongInitError=String(err?.message??err).slice(0,150);console.warn("FAILED_LONG_PILOT_INIT_WARNING "+failedLongInitError);}
}
let expansionObserver=null,expansionInitError=null;
if(activeV4Paper){
 try{expansionObserver=await new ExpansionObserver(process.env.DATA_DIR,{contextAt:(symbol,cutoff)=>derivativeContext?.contextAt(symbol,cutoff)??null}).init();}
 catch(err){expansionInitError=String(err?.message??err).slice(0,150);console.warn("EXPANSION_INIT_WARNING "+expansionInitError);}
}
let v7Research=null,v7InitError=null;
if(activeV4Paper){try{v7Research=await new V7AdaptiveResearch(process.env.DATA_DIR).init();}catch(err){v7InitError=String(err?.message??err).slice(0,120);console.warn("V7_INIT_WARNING "+v7InitError);}}
let venueEvidence=null,venueEvidenceInitError=null;
if(activeV4Paper){try{venueEvidence=await new SpotVenueEvidence(process.env.DATA_DIR).init();}catch(err){venueEvidenceInitError=String(err?.message??err).slice(0,120);console.warn("VENUE_EVIDENCE_INIT_WARNING "+venueEvidenceInitError);}}
const spotVenueObserver=activeV4Paper?new SpotVenueObserver({evidence:venueEvidence}):null;
let fastResearch=null,fastResearchInitError=null;
if(activeV4Paper){try{fastResearch=await new FastResearch(process.env.DATA_DIR).init();}catch(err){fastResearchInitError=String(err?.message??err).slice(0,120);console.warn("FAST_RESEARCH_INIT_WARNING "+fastResearchInitError);}}
let extendedResearch=null,extendedResearchInitError=null;
if(activeV4Paper){try{extendedResearch=await new FastResearch(process.env.DATA_DIR,{extended:true}).init();}catch(err){extendedResearchInitError=String(err?.message??err).slice(0,120);console.warn("EXTENDED_RESEARCH_INIT_WARNING "+extendedResearchInitError);}}
let structuralResearch=null,structuralResearchInitError=null;
if(activeV4Paper){try{structuralResearch=await new FastResearch(process.env.DATA_DIR,{structural:true}).init();}catch(err){structuralResearchInitError=String(err?.message??err).slice(0,120);console.warn("STRUCTURAL_RESEARCH_INIT_WARNING "+structuralResearchInitError);}}
let executionResearch=null,executionResearchInitError=null;
if(structuralResearch){try{executionResearch=await new ObservedStructuralExecution(process.env.DATA_DIR).init();}catch(err){executionResearchInitError=String(err?.message??err).slice(0,120);console.warn("EXECUTION_RESEARCH_INIT_WARNING "+executionResearchInitError);}}
let sharedEntryExecution=null,sharedEntryExecutionInitError=null;
if(activeV4Paper){try{sharedEntryExecution=await new SharedEntryExecutionResearch(process.env.DATA_DIR).init();}
 catch(err){sharedEntryExecutionInitError=String(err?.message??err).slice(0,150);console.warn("SHARED_ENTRY_EXECUTION_INIT_WARNING "+sharedEntryExecutionInitError);}}
let derivativeContext=null,derivativeContextInitError=null;
if(activeV4Paper){
 try{derivativeContext=await new DerivativeContext(process.env.DATA_DIR).init();}
 catch(err){derivativeContextInitError=String(err?.message??err).slice(0,120);console.warn("DERIVATIVE_CONTEXT_INIT_WARNING "+derivativeContextInitError);}
}
let dailyMacro=null,dailyMacroBusy=false;
async function refreshDailyMacro(){
 if(!activeV4Paper||dailyMacroBusy)return;
 dailyMacroBusy=true;
 try{dailyMacro=await readDailyMacro();console.log("DAILY_MACRO_CONTEXT "+JSON.stringify(dailyMacro));}
 finally{dailyMacroBusy=false;}
}
const operatorPaperCloseRequest=parseManualPaperCloseRequest(process.env.V4_MANUAL_PAPER_CLOSE_REQUEST,Date.now(),ACTIVE_V4_COINS);
if(operatorPaperCloseRequest)console.log("V4_MANUAL_PAPER_CLOSE_REQUEST_READY "+JSON.stringify({coin:operatorPaperCloseRequest.coin,entryAt:operatorPaperCloseRequest.entryAt,expiresAt:operatorPaperCloseRequest.expiresAt,paperOnly:true,realOrders:false}));
const manualCopyObserver=activeV4Paper?new V4ManualCopyObserver({getPosition:coin=>activeV4Paper.state.books[coin]?.position,getQuote:coin=>quoteObserver.quotes.get(coin),emit:event=>console.log("V4_MANUAL_COPY_OBSERVATION "+JSON.stringify(event))}):null;
if(manualCopyObserver)console.log("V4_MANUAL_COPY_OBSERVER_READY "+JSON.stringify({revision:V4_MANUAL_COPY_REVISION,paperOnly:true,realOrders:false,changesTradingRules:false}));
const weexCopyObserver=activeV4Paper?new WeexCopyObserver({getPosition:coin=>activeV4Paper.state.books[coin]?.position,getQuote:coin=>quoteObserver.quotes.get(coin),emit:event=>console.log("V4_WEEX_COPY_OBSERVATION "+JSON.stringify(event))}):null;
if(weexCopyObserver)console.log("V4_WEEX_COPY_OBSERVER_READY "+JSON.stringify({revision:WEEX_COPY_REVISION,paperOnly:true,realOrders:false,changesTradingRules:false}));
const v4Telegram=activeV4Paper?
 await new V4TelegramPaperAlerts({
  dir:process.env.DATA_DIR,
  getSnapshot:()=>activeV4Paper.snapshot(),
  getBooks:()=>activeV4Paper.state.books,
  onTradeAck:event=>{try{manualCopyObserver?.acknowledge(event)}catch{}try{weexCopyObserver?.acknowledge(event)}catch{}},
  getV5Snapshot:()=>v5Shadow?.snapshot(Date.now(),quoteObserver.quotes)??null,
  getV5Books:()=>v5Shadow?.state.books??null,
  getFailedLongSnapshot:()=>failedLongPilot?.snapshot(Date.now(),quoteObserver.quotes)??null,
  getFailedLongBooks:()=>failedLongPilot?.state.books??null,
  getGoldSnapshot:()=>bitgetGoldPaper?.report()??null,
  getResearchSnapshots:()=>Object.fromEntries([["V8",v8Paper],["V8A",v8aPaper],["V8B",v8bPaper],["V9",v9Paper],["V10",v10Paper],["V11",v11Paper]].map(([k,v])=>[k,v?.snapshot(Date.now(),quoteObserver.quotes)??null])),
  getResearchBooks:()=>Object.fromEntries([["V8",v8Paper],["V8A",v8aPaper],["V8B",v8bPaper],["V9",v9Paper],["V10",v10Paper],["V11",v11Paper]].map(([k,v])=>[k,v?.state?.books??null])),
  getSilverSnapshot:()=>bitgetSilverPaper?.report()??null,
  getSpotLeverageSnapshot:()=>spotLeverageOverlay?.snapshot({quotes:quoteObserver.quotes,now:Date.now()})??null,
  getV8LeverageChallengerSnapshot:()=>v8LeverageChallenger?.snapshot({quotes:quoteObserver.quotes,now:Date.now()})??null,
  statusIntervalMinutes:process.env.TELEGRAM_STATUS_INTERVAL_MINUTES??"0",
  token:process.env.TELEGRAM_BOT_TOKEN,
  pairCode:process.env.TELEGRAM_PAIR_CODE,
  chatId:process.env.TELEGRAM_CHAT_ID
 }).init():null;
if(V4_CUTOVER)console.log("ACTIVE_V4_ARCHIVE_BOOT "+JSON.stringify(v4Archive));
if(activeV4Paper)console.log("ACTIVE_V4_BOOT "+JSON.stringify({
 strategy:activeV4Paper.state.experiment,coins:ACTIVE_V4_COINS.length,
 independentForwardPaper:true,oldHistoryImported:false,
 originalEntryDisabled:true,challengerEntryDisabled:true,brokerOrders:false}));
const shortRegimeResearch=new Map();
console.log("SHORT_REGIME_FORWARD_ISOLATION "+JSON.stringify({
 enabled:!!shortRegimePaper,coins:shortRegimePaper?
  Object.keys(shortRegimePaper.state?.profiles??{}):[],
 originalUntouched:true,challengerUntouched:true,
 separateStateFile:"short-regime-link-near-v1.json",liveOrders:false,
 provenProfit:false,autoPromotion:false
}));
const suiArchiveBootAudit=archivedSuiTradeHistory(store.state.paper?.SUI,
  challengers.state.coins?.SUI?.book);
console.log("SUI_HISTORY_LAYER_AUDIT "+JSON.stringify({
 oldOriginalClosed:suiArchiveBootAudit.original,
 oldChallengerClosed:suiArchiveBootAudit.challenger,
 oldArchiveTotal:suiArchiveBootAudit.total,
 new4hForwardClosed:suiCanary?.state?.book?.trades?.length??0,
 oldEnginesInactive:true,oldOpenPositionsNeverImported:true,
 historicalBacktestSeparate:true,brokerOrders:false
}));
function nightStrategyRoute(){
 return {coin:"NIGHT",active:!!nightPaper,activeEngine:"night_volume_4h",
  timeframe:"4h",strategy:"channel_breakout + RELATIVE_VOLUME + atr_trail",
  simulated:true,liveOrders:false,qualified:false,trainingPassed:false,
  reason:"NIGHT 24 audited models: 1 TRAIN pass lost HOLDOUT; active volume+ATR model lost TRAIN. No qualification.",
  separateCapitalUSDT:1000,riskPct:0.15,maxExposurePct:8,
  originalEntryEngineDisabled:true,challengerDisabled:true,
  forwardOnly:true,backtestIsNotForwardTrades:true};
}
const legacySui=coin=>coin==="SUI";
function visibleBaseline(raw=store.state){
 const paper={...(raw?.paper??{})};delete paper.SUI;delete paper.NIGHT;
 const research={...(raw?.research??{})};delete research.SUI;delete research.NIGHT;
 return {...raw,paper,research,coins:{...(raw?.coins??{}),SUI:{
  ...SUI_CANARY_PROFILE,enabled:!!suiCanary},NIGHT:{...NIGHT_PAPER_PROFILE,enabled:!!nightPaper}}};
}
function visibleChallengers(raw=challengers.state){
 const coins={...(raw?.coins??{})};delete coins.SUI;delete coins.NIGHT;
 return {...raw,coins};
}
function visibleChallengerSnapshot(){
 const snap=challengers.snapshot(),old=snap.coins.SUI;
 if(old){
  delete snap.coins.SUI;snap.markets=Math.max(0,snap.markets-1);
  snap.initialized=Math.max(0,snap.initialized-(old.initialized?1:0));
  snap.openCount=Math.max(0,snap.openCount-(old.open?1:0));
  snap.closedTrades=Math.max(0,snap.closedTrades-(old.performance?.trades??0));
  snap.trailArmed=Math.max(0,snap.trailArmed-(old.open?.trailArmed?1:0));
 }
 return snap;
}
// Read-only snapshot using actual recorded per-ledger seed and cumulative equity.
// The saved trade tail is capped at 300 exits per account. Never infer that a
// partial tail is the full lifetime P&L or combine independent funded wallets.
function coinPaperEvidence(coin){
 const saved=savedTradeHistory(visibleBaseline(),visibleChallengers(),suiCanary,nightPaper);
 const rows=[...saved.trades];
 const initialCapitalByEngine={},realizedEquityByEngine={};
 // ONLY include active record-bearing engine balances belonging to THIS coin.
 // Legacy SUI/NIGHT original/challenger books are archived, not active.
 if(coin==="SUI"){
  const b=suiCanary?.state?.book;
  if(b){initialCapitalByEngine.sui_volume_4h=b.capital??null;
   realizedEquityByEngine.sui_volume_4h=b.realizedEquity??null;}
 }else if(coin==="NIGHT"){
  const b=nightPaper?.state?.book;
  if(b){initialCapitalByEngine.night_volume_4h=b.capital??null;
   realizedEquityByEngine.night_volume_4h=b.realizedEquity??null;}
 }else{
  const first=store.state.paper?.[coin],second=challengers.state.coins?.[coin]?.book;
  if(first){initialCapitalByEngine.baseline=first.capital??null;
   realizedEquityByEngine.baseline=first.realizedEquity??null;}
  if(second){initialCapitalByEngine.challenger=second.capital??null;
   realizedEquityByEngine.challenger=second.realizedEquity??null;}
  // Independent V3 forward paper exits. Do not relabel or change ORIGINAL.
  const v3=selectiveV3Paper?.state?.books?.[coin];
  if(v3&&selectiveV3Paper.state.profiles?.[coin]){
   initialCapitalByEngine.selective_v3_forward=v3.capital??null;
   realizedEquityByEngine.selective_v3_forward=v3.realizedEquity??null;
   for(const t of v3.trades??[])rows.push({
    engine:"selective_v3_forward",coin,side:t.side,
    entryAt:t.entryTime,exitAt:t.exitTime,entryPrice:t.entryPrice,
    exitPrice:t.exitPrice,quantity:t.qty,netPnl:t.netPnl,
    reason:t.reason,signalPolicy:t.signalPolicy??null,
    entryExecutionSource:t.entryExecutionSource??null,
    executionSource:t.executionSource??null,
    entryFee:t.entryFee??null,exitFee:t.exitFee??null,simulated:true});
  }
 }
 return buildCoinHistory(coin,rows,{
  initialCapitalByEngine,realizedEquityByEngine});
}
async function allCoinPaperCoverage(){
      const rows=await Promise.all(COINS.map(async coin=>{
       const futures=NON_BINANCE.has(coin);
       const kind=futures?"FUTURES_PAPER":
        coin==="SUI"||coin==="NIGHT"?"DEDICATED_4H":"SPOT";
       const scannerEnabled=futures?null:
        coin==="SUI"?SUI_CANARY_ENABLED:
        coin==="NIGHT"?NIGHT_PAPER_ENABLED:
        store.state.coins?.[coin]?.enabled===true;
       try{
        if(futures){
         const m=await fetchMetalsPaperTradeHistory(coin);
         const history=buildCoinHistory(coin,m.trades,{
          source:m.source,providerClosedCount:m.providerClosedCount,
          historyComplete:m.historyComplete,
          initialCapitalByEngine:{metals_futures_paper:m.initialCapitalUSDT},
          realizedEquityByEngine:{metals_futures_paper:m.realizedEquityUSDT}});
         return paperCoinCoverageRow(coin,kind,history,{scannerEnabled});
        }
        return paperCoinCoverageRow(coin,kind,coinPaperEvidence(coin),
          {scannerEnabled});
       }catch(e){
        return paperCoinCoverageRow(coin,kind,null,{
         scannerEnabled,error:String(e?.message??e).slice(0,150)});
       }
      }));
      return paperCoinCoverageReport(COINS,rows);
}
// One-time FULL 31-asset read-only audit also verifies independent XAU/XAG
// Futures paper sources. External failures stay explicit, never false zero.
if(PROD)void allCoinPaperCoverage().then(report=>{
 console.log("PAPER_ALL_ASSET_COVERAGE_AUDIT "+JSON.stringify({
  at:report.asOf,configured:report.configured,checked:report.checked,
  unavailable:report.unavailable,
  assetsWithSavedPaperLedgers:report.withSavedLedgers,
  checkedCrypto:report.rows.filter(r=>r.kind!=="FUTURES_PAPER"&&r.historyVerified).length,
  futures:report.rows.filter(r=>r.kind==="FUTURES_PAPER").map(r=>({
   coin:r.coin,state:r.state,retainedExits:r.records,
   savedRealizedNet:r.engines.metals_futures_paper?.realizedNetPnlUSDT??null,
   error:r.error
  })),
  originalByCoin:report.rows.filter(r=>r.kind==="SPOT").map(r=>({
   coin:r.coin,realizedNetUSDT:r.engines.baseline?.realizedNetPnlUSDT??null,
   closed:r.engines.baseline?.closed??null
  })),
  noRealBrokerOrders:true,ledgerDataChanged:false
 }));
}).catch(e=>console.warn("PAPER_ALL_ASSET_COVERAGE_AUDIT_ERROR "+
 String(e?.message??e).slice(0,180)));
// Startup audit examines every supported Spot coin without altering ledger state.
try{
 const coins=COINS.filter(c=>!NON_BINANCE.has(c));
 const all=coins.map(c=>coinPaperEvidence(c));
 const engines=all.flatMap(x=>x.engines.map(e=>({coin:x.coin,...e})));
 const issues=engines.filter(e=>e.equityReconciliation==="RETAINED_EXITS_DO_NOT_MATCH_LEDGER_EQUITY"||
  e.equityReconciliation==="INCOMPLETE_OR_DUPLICATE_SAVED_EXITS");
 const ranked=engines.filter(e=>Number.isFinite(e.realizedNetFromEquityUSDT))
  .sort((a,b)=>a.realizedNetFromEquityUSDT-b.realizedNetFromEquityUSDT);
 console.log("PAPER_ALL_COIN_EQUITY_AUDIT "+JSON.stringify({
  at:new Date().toISOString(),coinsChecked:coins.length,
  savedExitRows:all.reduce((n,x)=>n+x.records,0),
  independentPaperEngines:engines.length,
  equityMatched:engines.filter(e=>e.equityReconciliation==="MATCHED").length,
  equityMissingOrNoSeed:engines.filter(e=>e.equityReconciliation==="NO_SAVED_EQUITY_OR_SEED").length,
  discrepancies:issues.map(e=>({coin:e.coin,engine:e.engine,reason:e.equityReconciliation,
   reportedNet:e.realizedNetFromEquityUSDT,retainedNet:e.retainedExitNetUSDT,
   difference:e.differenceAgainstRecordedEquityUSDT,duplicates:e.duplicateCandidateExits})),
  worstCumulativePaperEngines:ranked.slice(0,7).map(e=>({coin:e.coin,engine:e.engine,
   savedRealizedNetUSDT:e.realizedNetFromEquityUSDT,exitsRetained:e.closed})),
  bestCumulativePaperEngines:ranked.slice(-7).reverse().map(e=>({coin:e.coin,engine:e.engine,
   savedRealizedNetUSDT:e.realizedNetFromEquityUSDT,exitsRetained:e.closed})),
  brokerOrders:false,ledgerDataChanged:false,enginesNotNettable:true}));
}catch(err){console.warn("PAPER_ALL_COIN_EQUITY_AUDIT_ERROR "+
 String(err?.message??err).slice(0,180));}

let suiHistoricalCache=null;
async function suiHistoricalBacktest(){
 const now=Date.now();
 if(suiHistoricalCache&&now-suiHistoricalCache.calculatedAt<4*3600000)
  return suiHistoricalCache.result;
 const bars=await fetchCandles("SUI","4h",1800);
 if(bars.length<1100)throw Error("Insufficient complete SUI 4h candles for historical backtest");
 const trades=multifactorTradeAudit("SUI","4h",bars,SUI_CANARY_PROFILE,
  {strategy:"channel_breakout",filter:"RELATIVE_VOLUME",exitMode:"atr_trail"},
  null,{...DEFAULT_COSTS,startingCapital:1000});
 const periods=Object.fromEntries(["TRAIN","REVIEW","HOLDOUT"].map(period=>{
  const rows=trades.filter(t=>t.period===period),values=rows.map(t=>t.netPnL);
  const gain=values.filter(x=>x>0).reduce((a,b)=>a+b,0);
  const loss=-values.filter(x=>x<0).reduce((a,b)=>a+b,0);
  return [period,{trades:rows.length,wins:values.filter(x=>x>0).length,
   losses:values.filter(x=>x<0).length,netPnl:Number((gain-loss).toFixed(4)),
   profitFactor:loss>0?Number((gain/loss).toFixed(3)):null}];
 }));
 const result={mode:"SUI_4H_FIXED_MODEL_HISTORICAL_BACKTEST",paperOnly:true,
  historicalNotReal:true,activeModel:"4h CHANNEL_BREAKOUT + RELATIVE_VOLUME + ATR_TRAIL",
  studiedCandles:bars.length,firstCandle:new Date(bars[0].time).toISOString(),
  lastClosedCandle:new Date(bars.at(-1).time).toISOString(),
  assumptions:{...DEFAULT_COSTS,startingCapital:1000},periods,tradeCount:trades.length,
  trades:trades.slice().reverse().map(t=>({engine:"SUI_4H_HISTORICAL_BACKTEST",
   coin:"SUI",period:t.period,side:t.side,entryAt:t.entryAt,exitAt:t.exitAt,
   entryPrice:t.entryPrice,exitPrice:t.exitPrice,quantity:t.quantity,
   exitMode:t.exitMode,initialStop:t.initialStop,stopAtExit:t.stopAtExit,
   targetReference:t.targetReference,trailArmedAtExit:t.trailArmedAtExit,
   grossPnl:t.grossPnL,entryFee:t.entryFee,exitFee:t.exitFee,
   netPnl:t.netPnL,reason:t.exitReason,simulated:true,
   source:"HISTORICAL_OHLC_NEXT_BAR_NOT_EXECUTABLE_FILLS"})),
  warning:"Historical OHLC simulations, not executable trades. 10 bps fees and 5 bps slippage per side; no funding/borrow. Previously inspected data and model selection are not forward profit proof."};
 suiHistoricalCache={calculatedAt:now,result};return result;
}
// Warm the READ-ONLY research dataset, so selecting SUI does not start an
// unexpectedly long fetch. Never backfill the independent forward paper ledger.
if(SUI_CANARY_ENABLED)void suiHistoricalBacktest()
 .then(result=>console.log("SUI_4H_BACKTEST_AUDIT "+JSON.stringify({
  model:result.activeModel,closedBars:result.studiedCandles,
  start:result.firstCandle,end:result.lastClosedCandle,
  historicalSimulatedExits:result.tradeCount,periods:result.periods,
  latestHistoricalExit:result.trades[0]?.exitAt??null,
  lastTradeStop:result.trades[0]?.initialStop??null,
  forwardPaperTrades:suiCanary?.state?.book?.trades?.length??0,
  backtestIsNotForwardPaper:true
 })))
 .catch(e=>console.warn("SUI_4H_BACKTEST_AUDIT_ERROR "+
  String(e?.message??e).slice(0,220)));
let nightHistoricalCache=null;
async function nightHistoricalBacktest(){
 const now=Date.now();
 if(nightHistoricalCache&&now-nightHistoricalCache.at<4*3600000)
  return nightHistoricalCache.data;
 const bars=await fetchCandles("NIGHT","4h",1800);
 if(bars.length<1100)throw Error("Insufficient complete NIGHT 4h candles");
 const trades=multifactorTradeAudit("NIGHT","4h",bars,NIGHT_PAPER_PROFILE,
  {strategy:"channel_breakout",filter:"RELATIVE_VOLUME",exitMode:"atr_trail"},
  null,{...DEFAULT_COSTS,startingCapital:1000});
 const periods=Object.fromEntries(["TRAIN","REVIEW","HOLDOUT"].map(period=>{
  const rows=trades.filter(t=>t.period===period),values=rows.map(t=>t.netPnL);
  const gain=values.filter(v=>v>0).reduce((a,b)=>a+b,0);
  const loss=-values.filter(v=>v<0).reduce((a,b)=>a+b,0);
  return [period,{trades:rows.length,wins:values.filter(v=>v>0).length,
   losses:values.filter(v=>v<0).length,netPnl:Number((gain-loss).toFixed(4)),
   profitFactor:loss>0?Number((gain/loss).toFixed(3)):null}];
 }));
 const data={mode:"NIGHT_4H_UNQUALIFIED_HISTORICAL_BACKTEST",paperOnly:true,
  historicalNotReal:true,trainingPassed:false,approved:false,
  studiedCandles:bars.length,firstCandle:new Date(bars[0].time).toISOString(),
  lastClosedCandle:new Date(bars.at(-1).time).toISOString(),
  assumptions:{...DEFAULT_COSTS,startingCapital:1000},periods,tradeCount:trades.length,
  trades:trades.slice().reverse().map(t=>({engine:"NIGHT_4H_HISTORICAL_BACKTEST",
   coin:"NIGHT",period:t.period,side:t.side,entryAt:t.entryAt,exitAt:t.exitAt,
   entryPrice:t.entryPrice,exitPrice:t.exitPrice,quantity:t.quantity,
   netPnl:t.netPnL,reason:t.exitReason,simulated:true,
   source:"NEXT_BAR_OHLC_HYPOTHETICAL_NOT_VERIFIED_BROKER_FILL"})),
  warning:"NIGHT backtest TRAIN failed profitability. Simulated: 10 bps fee + 5 bps slippage per side; no margin, borrow, real fills or funding."};
 nightHistoricalCache={at:now,data};return data;
}
function suiStrategyRoute(){
 return {coin:"SUI",active:SUI_PRIMARY_VOLUME_PAPER,activeEngine:SUI_PRIMARY_VOLUME_PAPER?
   "sui_volume_4h":"SUI_4H_UNAVAILABLE",timeframe:SUI_PRIMARY_VOLUME_PAPER?"4h":null,
  strategy:SUI_PRIMARY_VOLUME_PAPER?"channel_breakout + RELATIVE_VOLUME + atr_trail":null,
  researchOnly:true,simulated:true,liveOrders:false,forwardProfitabilityProven:false,
  activePaperLedgerOnly:true,visibility:"NEW_SUI_4H_ONLY",noRealOrders:true};
}
// New SUI/NIGHT forward paper accounts cannot inherit a retired Original flag.
console.log("ORIGINAL_DEFENSIVE_ENTRY_RISK_GUARD "+JSON.stringify({
  appliesTo:"NEW_ORIGINAL_PAPER_ENTRIES_ONLY",
  requiredConsecutiveVerifiedLosses:3,
  riskCapPct:0.25,exposureCapPct:7.5,
  noEntryCooldown:true,noTradeSignalChanges:true,
  existingPositionsUnchanged:true,storedProfilesUnchanged:true,liveOrders:false
}));
console.log("ORIGINAL_DEFENSIVE_RISK_ACTIVE_AT_BOOT "+JSON.stringify(
  originalLossRiskReport(store.state)));
console.log("ORIGINAL_DIRECTIONAL_DEFENSE_BOOT "+JSON.stringify(
  originalDirectionalLossDefense(store.state)));
const oiReversalObserver=activeV4Paper&&derivativeContext&&PAPER_SPOT_QUOTE_OBSERVER?new OIReversalObserver({emit:event=>console.log("OI_REVERSAL_RESEARCH_EVENT "+JSON.stringify(event))}):null;
const eventSweepResearch=activeV4Paper&&PAPER_SPOT_QUOTE_OBSERVER?new IsolatedEventSweepResearch({coins:ACTIVE_V4_COINS.filter(c=>!NON_BINANCE.has(c)),emit:event=>console.log("EVENT_SWEEP_RESEARCH_EVENT "+JSON.stringify(event)),report:health=>console.log("EVENT_SWEEP_RESEARCH_HEALTH "+JSON.stringify(health)),warning:warning=>console.warn("EVENT_SWEEP_RESEARCH_TRANSPORT_WARNING "+JSON.stringify(warning))}):null;
const quoteObserver=new SpotQuoteObserver({
  observeAggTrade:(data,at)=>oiReversalObserver?.observeTrade(data,at),
  // V4 requires an observed quote for EVERY verified active Spot market,
  // including SUI/NIGHT even if their former standalone engines are archived.
   coins:activeV4Paper?
    ACTIVE_V4_COINS.filter(c=>!NON_BINANCE.has(c)):
    COINS.filter(c=>!NON_BINANCE.has(c)&&
      shouldObserveSpotCoin(c,store.state?.coins,{
        suiEnabled:!!suiCanary,nightEnabled:!!nightPaper
      })),
  getPosition:coin=>quotePaperPosition(coin,store.state?.paper,
    suiCanary?.state?.book,nightPaper?.state?.book)
});
let v4TenSecondPaper=null,v4TenSecondPaperInitError=null;
if(activeV4Paper&&PAPER_SPOT_QUOTE_OBSERVER){
 try{
  v4TenSecondPaper=await new V4TenSecondPaper(process.env.DATA_DIR,{
   entriesEnabled:false,
   entryPauseReason:"PAUSED_AFTER_36_CLOSED_FORWARD_TRADES_NET_MINUS_3_358943_USDT"
  }).init();
  const paper=v4TenSecondPaper.snapshot(Date.now(),quoteObserver.quotes);
  console.log("V4_10S_PAPER_READY "+JSON.stringify({
   enabled:paper.enabled,entriesEnabled:paper.entriesEnabled,
   entryPaused:paper.entryPaused,entryPauseReason:paper.entryPauseReason,
   id:paper.id,initialCapital:paper.initialCapital,
   entries:paper.entries,open:paper.openCount,closed:paper.exits,
   realizedNetUSDT:paper.realizedNetUSDT,stats:paper.stats,
   recentClosed:paper.closedTrades.slice(-8).map(t=>({
    coin:t.coin,side:t.sideName,reason:t.reason,netPnlUSDT:t.netPnlUSDT,
    entryAt:t.entryAt,exitAt:t.exitAt,durationMs:t.exitAt-t.entryAt
   })),
   separateFromActiveV4:true,paperOnly:true,realOrders:false
  }));
 }catch(err){
  v4TenSecondPaperInitError=String(err?.message??err).slice(0,150);
  console.warn("V4_10S_PAPER_INIT_WARNING "+v4TenSecondPaperInitError);
 }
}
let v4OneMinutePullbackPaper=null,v4OneMinutePullbackPaperInitError=null;
if(activeV4Paper&&PAPER_SPOT_QUOTE_OBSERVER){
 try{
  v4OneMinutePullbackPaper=await new V4OneMinutePullbackPaper(process.env.DATA_DIR).init();
  const paper=v4OneMinutePullbackPaper.snapshot(Date.now(),quoteObserver.quotes);
  console.log("V4_1M_PULLBACK_PAPER_READY "+JSON.stringify({id:paper.id,entries:paper.entries,open:paper.openCount,closed:paper.exits,realizedNetUSDT:paper.realizedNetUSDT,risk:paper.risk,separateFromActiveV4:true,separateFromPaused10sLedger:true,paperOnly:true,realOrders:false}));
 }catch(err){
  v4OneMinutePullbackPaperInitError=String(err?.message??err).slice(0,150);
  console.warn("V4_1M_PULLBACK_PAPER_INIT_WARNING "+v4OneMinutePullbackPaperInitError);
 }
}
const binanceDepthObserver=new BinanceDepthObserver({coins:quoteObserver.coins});
let v4SpotQuoteFallbackBusy=false,lastV4SpotQuoteFallbackAt=0;
let v4SpotQuoteFallbackError=null,v4SpotQuoteFallbackUpdatedAt=null;
let v4SpotQuoteFallbackPausedUntil=0,v4SpotQuoteFallbackRequests=0;
let v4SpotQuoteFallbackAccepted=0,v4SpotQuoteFallbackRoundTripMs=null;
async function refreshV4SpotQuoteFallback(){
 if(!activeV4Paper||!PAPER_SPOT_QUOTE_OBSERVER||v4SpotQuoteFallbackBusy)return;
 const now=Date.now();
 if(now<v4SpotQuoteFallbackPausedUntil)return;
 // Priority refresh only for pending/open V4 markets; the request cadence,
 // strict entry/exit quote age, ordering and existing risk controls stay unchanged.
 const {requested:stale,priority}=selectV4SpotRestRefresh(
  ACTIVE_V4_COINS,activeV4Paper.state.books,quoteObserver.quotes,now);
 const prioritySet=new Set(priority);
 if(!stale.length||now-lastV4SpotQuoteFallbackAt<750)return;
 v4SpotQuoteFallbackBusy=true;lastV4SpotQuoteFallbackAt=now;
 const requestStartedAt=Date.now();v4SpotQuoteFallbackRequests++;
 try{
  const url=new URL("https://data-api.binance.vision/api/v3/ticker/bookTicker");
  url.searchParams.set("symbols",JSON.stringify(stale.map(coin=>coin+"USDT")));
  const response=await fetch(url,{headers:{Accept:"application/json"},
    signal:AbortSignal.timeout(2500)});
  if(response.status===429||response.status===418){
    const retryAfter=response.headers.get("Retry-After");
    const seconds=Number(retryAfter);
    const retryAt=Number.isFinite(seconds)&&seconds>0?
      Date.now()+seconds*1000:
      Number.isNaN(Date.parse(retryAfter??""))?Date.now()+60000:
        Math.max(Date.now()+1000,Date.parse(retryAfter));
    v4SpotQuoteFallbackPausedUntil=retryAt;
    throw Error("BINANCE_SPOT_BOOKTICKER_RATE_LIMIT_"+response.status);
  }
  if(!response.ok)throw Error("BINANCE_SPOT_BOOKTICKER_HTTP_"+response.status);
  const rows=await response.json();
  if(!Array.isArray(rows))throw Error("BINANCE_SPOT_BOOKTICKER_INVALID_RESPONSE");
  const receivedAt=Date.now(),roundTripMs=receivedAt-requestStartedAt;
  v4SpotQuoteFallbackRoundTripMs=roundTripMs;
  // REST bookTicker has no exchange event timestamp. Reject slow HTTP responses;
  // local receipt time is used only after a timely response has been received.
  if(roundTripMs>1500)throw Error("BINANCE_SPOT_BOOKTICKER_RESPONSE_TOO_SLOW_"+roundTripMs+"MS");
  let accepted=0,priorityAccepted=0;
  for(const row of rows){
    const coin=String(row?.symbol??"").endsWith("USDT")?
      String(row.symbol).slice(0,-4):"";
    if(stale.includes(coin)&&quoteObserver.receiveRestTicker(row,receivedAt,{
      priority:prioritySet.has(coin),requestStartedAt})){
      accepted++;if(prioritySet.has(coin))priorityAccepted++;
    }
  }
  const missing=stale.filter(coin=>{
    const q=quoteObserver.quotes.get(coin);
    return !q||q.receivedAt>receivedAt||receivedAt-q.receivedAt>1500;
  });
  v4SpotQuoteFallbackAccepted+=accepted;
  v4SpotQuoteFallbackError=missing.length?
    "BINANCE_SPOT_BOOKTICKER_STILL_STALE_"+missing.join("_"):null;
  v4SpotQuoteFallbackUpdatedAt=new Date(receivedAt).toISOString();
  if(accepted)console.log("V4_SPOT_REST_QUOTES "+JSON.stringify({
    accepted,requested:stale.length,coins:stale,roundTripMs,
    priorityRequested:priority.length,priorityAccepted,priorityCoins:priority,
    refreshRevision:"V4_PRIORITY_QUOTE_REFRESH_20261222",
    source:"BINANCE_SPOT_REST_FALLBACK",websocketPreferred:true,
    paperOnly:true,realOrders:false
  }));
 }catch(err){
  v4SpotQuoteFallbackError=String(err?.message??err).slice(0,160);
  if(!v4SpotQuoteFallbackPausedUntil||v4SpotQuoteFallbackPausedUntil<=Date.now())
    v4SpotQuoteFallbackPausedUntil=Date.now()+5000;
 }finally{v4SpotQuoteFallbackBusy=false;}
}
let v8LeverageChallenger=null,v8LeverageChallengerInitError=null;
if(activeV4Paper&&v8Paper){
 try{v8LeverageChallenger=await new V8SpotStructureLeverageChallenger(process.env.DATA_DIR).init();}
 catch(err){v8LeverageChallengerInitError=String(err?.message??err).slice(0,150);
  console.warn("V8_LEVERAGE_CHALLENGER_INIT_WARNING "+v8LeverageChallengerInitError);}
}
let v4HighConvictionWallet=null,v4HighConvictionWalletInitError=null;
if(activeV4Paper){
 try{v4HighConvictionWallet=await new V4HighConvictionLeverageWallet(process.env.DATA_DIR).init();}
 catch(err){v4HighConvictionWalletInitError=String(err?.message??err).slice(0,150);
  console.warn("V4_HIGH_CONVICTION_WALLET_INIT_WARNING "+v4HighConvictionWalletInitError);}
}

console.log("DEDICATED_PAPER_SPOT_ROUTE_AUDIT "+JSON.stringify({
  suiCanaryEnabled:!!suiCanary,
  suiLegacyProfileEnabled:store.state?.coins?.SUI?.enabled===true,
  suiQuoteSubscribed:quoteObserver.coins.includes("SUI"),
  nightPaperEnabled:!!nightPaper,
  nightLegacyProfileEnabled:store.state?.coins?.NIGHT?.enabled===true,
  nightQuoteSubscribed:quoteObserver.coins.includes("NIGHT"),
  archivedOriginalSuiUnchanged:true,autoPromote:false,liveOrders:false
}));
const leadLagResearch=new SpotLeadLagResearch({coins:quoteObserver.coins,leader:"BTC"});
const btcMomentumResearch=new SpotLeadLagResearch({coins:["BTC"],leader:"BTC",btcMomentum:true});
const btcMomentumPath=join(process.env.DATA_DIR??join(ROOT,"data"),"btc-intrabar-shadow.json");
try{
 const saved=JSON.parse(await readFile(btcMomentumPath,"utf8"));
 if(!btcMomentumResearch.restore(saved))console.warn("BTC_INTRABAR_RESTORE_WARNING invalid research snapshot");
}catch(e){if(e.code!=="ENOENT")console.warn("BTC_INTRABAR_RESTORE_WARNING "+String(e?.message||e).slice(0,100));}
let btcMomentumSaveBusy=false;
async function persistBtcMomentum(){
 if(!btcMomentumResearch.dirty||btcMomentumSaveBusy)return;
 btcMomentumSaveBusy=true;
 try{
  const name=btcMomentumPath+"."+randomUUID()+".tmp";
  const snapshot=JSON.stringify(btcMomentumResearch.serialize());
  btcMomentumResearch.dirty=false;
  await writeFile(name,snapshot,{mode:0o600});await rename(name,btcMomentumPath);
 }catch(e){btcMomentumResearch.dirty=true;console.warn("BTC_INTRABAR_PERSIST_WARNING "+String(e?.message||e).slice(0,130));}
 finally{btcMomentumSaveBusy=false;}
}
const exactExitDepth=new ExactExitDepthObserver();
const restQuoteShadow=new RestQuoteShadow({maxPerSweep:6,minIntervalMs:10000,staleAfterMs:1500});
const allDeskGroups=()=>({V4:{books:activeV4Paper?.state?.books,costs:DEFAULT_COSTS},V5:{books:v5Shadow?.state?.books,costs:DEFAULT_COSTS},"FAILED LONG":{books:failedLongPilot?.state?.books,costs:DEFAULT_COSTS},V8:{books:v8Paper?.state?.books,costs:V8_COSTS},V8A:{books:v8aPaper?.state?.books,costs:V8_COSTS},V8B:{books:v8bPaper?.state?.books,costs:V8_COSTS},V9:{books:v9Paper?.state?.books,costs:V8_COSTS},V10:{books:v10Paper?.state?.books,costs:V8_COSTS},V11:{books:v11Paper?.state?.books,costs:V8_COSTS}});
let spotLeverageSyncBusy=false;
let lastSpotLeverageOutcomeSignature=null;
async function syncSpotLeverageOverlay(){
 if(spotLeverageSyncBusy||!activeV4Paper||
    (!spotLeverageOverlay&&!v8LeverageChallenger&&!v4HighConvictionWallet))return;
 spotLeverageSyncBusy=true;
 try{
  const now=Date.now();
  const footprints=new Map((quoteObserver.footprint?.coins??[]).map(coin=>[
   coin,quoteObserver.footprint.snapshot(coin,now,quoteObserver.quotes.get(coin)??null)
  ]));
  if(spotLeverageOverlay)try{
   await spotLeverageOverlay.sync({
    engines:{V4:activeV4Paper.state.books,V8:v8Paper.state.books},
    quotes:quoteObserver.quotes,footprints,now
   });
  }catch(err){console.warn("SPOT_LEVERAGE_OVERLAY_SYNC_WARNING "+String(err?.message??err).slice(0,150));}
  if(spotLeverageFlowExitShadow&&spotLeverageOverlay)try{
   const shadow=await spotLeverageFlowExitShadow.sync({
    overlayState:spotLeverageOverlay.state,quotes:quoteObserver.quotes,now
   });
   for(const row of shadow.started)console.log("SPOT_LEVERAGE_FLOW_EXIT_SHADOW_START "+JSON.stringify(row));
   for(const row of shadow.resolved)console.log("SPOT_LEVERAGE_FLOW_EXIT_SHADOW_OUTCOME "+JSON.stringify(row));
  }catch(err){console.warn("SPOT_LEVERAGE_FLOW_EXIT_SHADOW_WARNING "+String(err?.message??err).slice(0,150));}
  if(v8LeverageChallenger)try{
   await v8LeverageChallenger.sync({books:v8Paper.state.books,
    quotes:quoteObserver.quotes,footprints,now});
  }catch(err){console.warn("V8_LEVERAGE_CHALLENGER_SYNC_WARNING "+String(err?.message??err).slice(0,150));}
  if(v4HighConvictionWallet)try{
   const result=await v4HighConvictionWallet.sync({
    books:activeV4Paper.state.books,quotes:quoteObserver.quotes,footprints,now
   });
   if(result.changed)console.log("V4_HIGH_CONVICTION_WALLET_SYNC "+JSON.stringify({
    at:new Date(now).toISOString(),open:result.open,closed:result.closed,
    paperOnly:true,realOrders:false
   }));
  }catch(err){console.warn("V4_HIGH_CONVICTION_WALLET_SYNC_WARNING "+String(err?.message??err).slice(0,150));}
 }catch(err){console.warn("SPOT_LEVERAGE_OBSERVATION_WARNING "+String(err?.message??err).slice(0,150));}
 finally{spotLeverageSyncBusy=false;}
}
function printSpotLeverageAdmissionAudit(){
 if(!spotLeverageOverlay||!activeV4Paper||!v8Paper||!quoteObserver)return;
 try{
  const now=Date.now(),sourceOpen=[];
  for(const [engine,books] of [["V4",activeV4Paper.state.books],["V8",v8Paper.state.books]]){
   for(const [coin,book] of Object.entries(books??{})){
    const p=book?.position;
    if(!p)continue;
    const quote=quoteObserver.quotes.get(coin)??null;
    const fp=quoteObserver.footprint?.snapshot(coin,now,quote)??null;
    const side=p.side===1?"LONG":p.side===-1?"SHORT":"UNKNOWN";
    const entryMs=typeof p.entryTime==="number"?p.entryTime:Date.parse(p.entryTime??"");
    const window=(name)=>({
     complete:fp?.windows?.[name]?.complete===true,
     signal:fp?.windows?.[name]?.signal??"NO_DATA",
     tradeCount:fp?.windows?.[name]?.tradeCount??0,
     coveragePct:fp?.windows?.[name]?.coveragePct??0
    });
    sourceOpen.push({
     engine,coin,side,entryAt:p.entryTime??null,
     ageMinutes:Number.isFinite(entryMs)?Math.round((now-entryMs)/60000):null,
     quoteAgeMs:Number.isFinite(quote?.receivedAt)?now-quote.receivedAt:null,
     spreadBps:quote?.spreadBps??null,
     footprintStatus:fp?.status??"NO_FOOTPRINT_DATA",
     flowAgeMs:fp?.receiptAgeMs??null,
     bufferedTrades:fp?.bufferedTrades??0,droppedRows:fp?.droppedRows??0,
     directionStatus:fp?.assessment?.[side==="SHORT"?"SHORT":"LONG"]?.status??"UNKNOWN",
     w5:window("5m"),w15:window("15m")
    });
   }
  }
  const snap=spotLeverageOverlay.snapshot({quotes:quoteObserver.quotes,now});
  console.log("SPOT_LEVERAGE_ADMISSION_AUDIT "+JSON.stringify({
   at:new Date(now).toISOString(),
   open:snap.positions.map(p=>({engine:p.engine,coin:p.coin,side:p.side,entryAt:p.entryAt})),
   sourceOpen,
   denied:snap.denied.map(d=>({
    engine:d.engine,coin:d.coin,reason:d.reason,
    setupAgeMs:d.setupAgeMs,maximumSetupAgeMs:d.maximumSetupAgeMs,
    footprintStatus:d.footprintStatus,directionStatus:d.directionStatus,
    window5mSignal:d.window5mSignal,window15mSignal:d.window15mSignal,
    window5mComplete:d.window5mComplete,window15mComplete:d.window15mComplete
   }))
  }));
  const closed=(snap.closed??[]).filter(t=>t?.overlayOnly===true&&
   t.paperOnly===true&&t.realOrders===false&&Number.isFinite(t.netPnlUSDT));
  const groups=new Map(),overall={count:0,wins:0,losses:0,net:0,grossWin:0,grossLoss:0};
  const add=(g,pnl)=>{
   g.count++;g.net+=pnl;
   if(pnl>0){g.wins++;g.grossWin+=pnl;}
   else if(pnl<0){g.losses++;g.grossLoss+=Math.abs(pnl);}
  };
  for(const t of closed){
   const key=(t.engine??"UNKNOWN")+":"+(t.sourceExitReason??"UNKNOWN");
   if(!groups.has(key))groups.set(key,{count:0,wins:0,losses:0,net:0,grossWin:0,grossLoss:0});
   add(groups.get(key),t.netPnlUSDT);add(overall,t.netPnlUSDT);
  }
   const stats=g=>({count:g.count,wins:g.wins,losses:g.losses,
    winRatePct:g.count?Number((g.wins/g.count*100).toFixed(2)):null,
    netUSDT:Number(g.net.toFixed(6)),
    profitFactor:g.grossLoss?Number((g.grossWin/g.grossLoss).toFixed(4)):null});
   const auditSourceTime=value=>{
    if(typeof value==="number"&&Number.isFinite(value))return value;
    const parsed=Date.parse(String(value??""));
    return Number.isFinite(parsed)?parsed:null;
   };
   const sourceBooksByEngine={
    V4:activeV4Paper?.state?.books??{},
    V8:v8Paper?.state?.books??{}
   };
   const savedLeverageEntryEvents=spotLeverageOverlay?.state?.events??[];
   const matchedLeverageEntryEvent=t=>{
    const event=savedLeverageEntryEvents.find(e=>
     e?.type==="SPOT_LEVERAGE_PAPER_ENTRY"&&e.engine===t.engine&&
     e.coin===t.coin&&e.sourceEntryAt===t.sourceEntryAt);
    if(!event)return null;
    const source=matchedSourceTrade(t);
    const sourcePrice=source?.entryPrice;
    const side=t.side==="LONG"?1:-1;
    return {
     at:event.at,adoptedAtActivation:event.adoptedAtActivation===true,
     originalSpotEntryReused:event.adoptedAtActivation!==true,
     sourceEntryAt:event.sourceEntryAt,
     sourceEntryAgeMinutes:auditSourceTime(event.at)!==null&&auditSourceTime(event.sourceEntryAt)!==null?
      Number(((auditSourceTime(event.at)-auditSourceTime(event.sourceEntryAt))/60000).toFixed(2)):null,
     sourceEntryPrice:Number.isFinite(sourcePrice)?sourcePrice:null,
     overlayEntryPrice:event.entryPrice,
     marginUSDT:event.marginUSDT,notionalUSDT:event.notionalUSDT,
     favorableMoveFromSourcePct:Number.isFinite(sourcePrice)&&sourcePrice>0?
      Number((side*(event.entryPrice-sourcePrice)/sourcePrice*100).toFixed(4)):null,
     stopPrice:event.stopPrice,targetPrice:event.targetPrice,
     stopDistancePct:event.stopDistancePct,sourceStopDistancePct:event.sourceStopDistancePct,
     targetDistancePct:event.targetDistancePct,riskRewardMultiple:event.riskRewardMultiple,
     plannedStopLossUSDT:event.plannedStopLossUSDT,
     plannedStopRiskPctOfMargin:event.plannedStopRiskPctOfMargin,
     entryFootprint5mDeltaPct:event.entryFootprint5mDeltaPct,
     entryFootprint15mDeltaPct:event.entryFootprint15mDeltaPct,
     entryFootprint5mPriceChangePct:event.entryFootprint5mPriceChangePct,
     entryFootprint15mPriceChangePct:event.entryFootprint15mPriceChangePct,
     entrySpreadBps:event.entrySpreadBps,entryQuoteAt:event.entryQuoteAt
    };
   };
   const matchedSourceTrade=t=>{
    const book=sourceBooksByEngine[t.engine]?.[t.coin];
    const entryMs=auditSourceTime(t.sourceEntryAt);
    if(!book||entryMs===null)return null;
    const row=(book.trades??[]).find(x=>
     auditSourceTime(x?.entryTime)===entryMs&&x?.side===t.side);
    if(row)return {
     status:"CLOSED",entryAt:row.entryTime,exitAt:row.exitTime??null,
     entryPrice:row.entryPrice,exitPrice:row.exitPrice??null,
     stopPrice:row.savedStopAtExit??null,targetPrice:row.savedTargetAtExit??null,
     reason:row.reason??null,netPnlUSDT:Number.isFinite(row.netPnl)?row.netPnl:null,
     entryExecutionSource:row.entryExecutionSource??null,
     entrySpreadBps:row.entrySpreadBps??null,entryQuoteAgeMs:row.entryQuoteAgeMs??null,
     entryDelayMs:row.entryDelayMs??null,
     anchoredEvidence:row.entryAnchoredEvidence??null
    };
    const p=book.position;
    if(p&&auditSourceTime(p.entryTime)===entryMs&&
       (p.side===1?"LONG":"SHORT")===t.side)return {
     status:"OPEN",entryAt:p.entryTime,entryPrice:p.entry,
     stopPrice:p.stop??null,targetPrice:p.target??null,
     entryExecutionSource:p.entryQuoteSource??null,
     entrySpreadBps:p.entrySpreadBps??null,entryQuoteAgeMs:p.entryQuoteAgeMs??null,
     entryDelayMs:p.entryDelayMs??null,
     anchoredEvidence:p.entryAnchoredEvidence??null
    };
    return {status:"SOURCE_TRADE_NOT_FOUND"};
   };
  const signature=closed.length+"|"+(closed.at(-1)?.id??"")+"|"+(closed.at(-1)?.exitAt??"");
  if(signature!==lastSpotLeverageOutcomeSignature){
   lastSpotLeverageOutcomeSignature=signature;
   console.log("SPOT_LEVERAGE_OUTCOME_AUDIT "+JSON.stringify({
    at:new Date(now).toISOString(),closedRetained:closed.length,
    overall:stats(overall),byEngineReason:[...groups.entries()].map(([key,g])=>({group:key,...stats(g)})),
    exitPlanRecorded:closed.filter(t=>Number.isFinite(t.stopDistancePct)&&Number.isFinite(t.targetPrice)).length,
    exitPlanMissing:closed.filter(t=>!Number.isFinite(t.stopDistancePct)||!Number.isFinite(t.targetPrice)).length,
    open:snap.positions.map(t=>({engine:t.engine,coin:t.coin,side:t.side,leverage:t.leverage,
     entryAt:t.entryAt,entryPrice:t.entryPrice,stopPrice:t.stopPrice,targetPrice:t.targetPrice,
     stopDistancePct:t.stopDistancePct,sourceStopDistancePct:t.sourceStopDistancePct,
     entryFootprint5mDeltaPct:t.entryFootprint5mDeltaPct,entryFootprint15mDeltaPct:t.entryFootprint15mDeltaPct,
     plannedStopRiskPctOfMargin:t.plannedStopRiskPctOfMargin,breakEvenArmed:t.breakEvenArmed})),
     recent:closed.slice(-20).reverse().map(t=>({
      sourceEntryAt:t.sourceEntryAt??null,sourceTrade:matchedSourceTrade(t),
      overlayEntryEvent:matchedLeverageEntryEvent(t),
      engine:t.engine,coin:t.coin,side:t.side,leverage:t.leverage,
      marginUSDT:t.marginUSDT,notionalUSDT:t.notionalUSDT,
      netReturnOnMarginPct:Number.isFinite(t.netPnlUSDT)&&Number.isFinite(t.marginUSDT)&&t.marginUSDT>0?Number((t.netPnlUSDT/t.marginUSDT*100).toFixed(3)):null,
      entryAt:t.entryAt,exitAt:t.exitAt,
      durationMs:auditSourceTime(t.exitAt)!==null&&auditSourceTime(t.entryAt)!==null?
       auditSourceTime(t.exitAt)-auditSourceTime(t.entryAt):null,
      entryPrice:t.entryPrice,exitPrice:t.exitPrice,
      sourceEntryPrice:t.sourceEntryPrice??null,
      sourceStopPrice:t.sourceStopPrice??null,sourceTargetPrice:t.sourceTargetPrice??null,
      initialStopPrice:t.initialStopPrice??null,stopPriceAtExit:t.stopPriceAtExit??null,targetPrice:t.targetPrice??null,
      stopDistancePct:t.stopDistancePct??null,sourceStopDistancePct:t.sourceStopDistancePct??null,
      targetDistancePct:t.targetDistancePct??null,riskRewardMultiple:t.riskRewardMultiple??null,
      plannedStopLossUSDT:t.plannedStopLossUSDT??null,
      plannedStopRiskPctOfMargin:t.plannedStopRiskPctOfMargin??null,
      reason:t.sourceExitReason,netPnlUSDT:t.netPnlUSDT,breakEvenArmed:t.breakEvenArmed??false,
      breakEvenTriggerPrice:t.breakEvenTriggerPrice??null,breakEvenStopPrice:t.breakEvenStopPrice??null,
      entryFootprintAt:t.entryFootprintAt??null,
      entryFootprint5mDeltaPct:t.entryFootprint5mDeltaPct??null,
      entryFootprint15mDeltaPct:t.entryFootprint15mDeltaPct??null,
      entryFootprint5mPriceChangePct:t.entryFootprint5mPriceChangePct??null,
      entryFootprint15mPriceChangePct:t.entryFootprint15mPriceChangePct??null,
      flowExitCandidateSince:t.flowExitCandidateSince??null,
      flowExitConfirmMs:t.flowExitConfirmMs??null,
      flowExitEvidence:t.flowExitEvidence??null,
      entrySpotBid:t.entrySpotBid??null,entrySpotAsk:t.entrySpotAsk??null,
      exitSpotBid:t.exitSpotBid??null,exitSpotAsk:t.exitSpotAsk??null,
      exitExecutablePrice:t.exitExecutablePrice??null,
      entrySpreadBps:t.entrySpreadBps??null,exitSpreadBps:t.exitSpreadBps??null,
      exitQuoteAgeMs:t.exitQuoteAgeMs??null,executionSource:t.executionSource??null
     })),
    note:"Separate V4/V8 leverage overlay records only; legacy closed rows may predate full stop/footprint evidence. Paper simulations, not exchange fills."
   }));
  }
 }catch(err){
  console.warn("SPOT_LEVERAGE_ADMISSION_AUDIT_WARNING "+String(err?.message??err).slice(0,150));
 }
}
const leadLagPath=join(process.env.DATA_DIR??join(ROOT,"data"),"leadlag-shadow.json");
try{
  const saved=JSON.parse(await readFile(leadLagPath,"utf8"));
  if(!leadLagResearch.restore(saved))console.warn("LEAD_LAG_RESTORE_WARNING: unsupported or invalid saved research data");
}catch(e){if(e.code!=="ENOENT")console.warn("LEAD_LAG_RESTORE_WARNING: "+String(e?.message||e).slice(0,100));}
let leadLagSaveBusy=false;
async function persistLeadLag(){
  if(!leadLagResearch.dirty||leadLagSaveBusy)return;
  leadLagSaveBusy=true;
  try{
    const name=leadLagPath+"."+randomUUID()+".tmp";
    const snapshot=JSON.stringify(leadLagResearch.serialize());
    // Clear the saved snapshot's dirty flag BEFORE async I/O. New events during I/O stay dirty.
    leadLagResearch.dirty=false;
    await writeFile(name,snapshot,{mode:0o600});
    await rename(name,leadLagPath);
  }catch(e){leadLagResearch.dirty=true;
    console.warn("LEAD_LAG_PERSIST_WARNING: "+String(e?.message||e).slice(0,130));}
  finally{leadLagSaveBusy=false;}
}
const jobs=new Map();
const JOB_LIMIT=8;
const spotExitStats={checks:0,executed:0,errors:0,lastExitAt:null,lastError:null};
const spotEntryStats={executed:0,errors:0,lastEntryAt:null,lastError:null};
const originalEntryGateObservations=new OriginalEntryGateObservations();
let spotExitSweepBusy=false;

// Previews all eligible saved forward signals at observed executable prices.
// The same eligibility and cost assumptions are rechecked when a saved entry
// is made. Never ranks historical signals or simulates past order fills.
function originalEntryRanking(now=Date.now()){
 return {...rankPaperQuoteEntries(quoteObserver.coins,{
  books:store.state.paper,profiles:store.state.coins,
  quotes:quoteObserver.quotes,costs:DEFAULT_COSTS,now,
  riskResolver:(_coin,book,profile,at)=>
   effectiveOriginalPaperRisk(book,profile,store.state,at)}),
  entryCapacity:paperEngineAdmission(store.state.paper)};
}
function challengerEntryRanking(now=Date.now()){
 const items=challengers.state?.coins??{};
 const books=Object.fromEntries(Object.entries(items).map(([coin,item])=>[coin,item.book]));
 const profiles=Object.fromEntries(Object.entries(items).map(([coin,item])=>[coin,item.profile]));
 return {...rankPaperQuoteEntries(quoteObserver.coins,{books,profiles,
  quotes:quoteObserver.quotes,costs:DEFAULT_COSTS,now,
  limitsForCoin:(_coin,book,quote,profile)=>challengerEntryLimits(book,quote,profile)}),
  entryCapacity:challengers.entryCapacity()};
}

function pendingEntryGates(state, now=Date.now()){
  const pending=[];
  for(const coin of COINS){
    const book=state.paper[coin], profile=state.coins[coin];
    if(legacySui(coin)||!profile?.enabled||!book||book.position||
       ![-1,1].includes(Number(book.pendingSignal)))continue;
    const side=Number(book.pendingSignal), signalAt=Number(book.pendingSignalTime);
    const interval={"15m":900000,"30m":1800000,"1h":3600000,"4h":14400000}[profile.timeframe];
    const eligibleAt=Number.isSafeInteger(signalAt)&&signalAt>0&&interval?signalAt+interval:null;
    const expiresAt=eligibleAt==null?null:eligibleAt+interval;
    const quote=quoteObserver.quotes.get(coin);
    const capacity=paperEngineAdmission(state.paper,{
      candidateSide:[-1,1].includes(side)?side:undefined
    });
    const risk=effectiveOriginalPaperRisk(book,profile,state,now);
    const decision=PAPER_SPOT_QUOTE_ENTRIES?
      capacity.allowed?
        applySpotPaperEntry(book,quote,risk.profile,DEFAULT_COSTS,now,risk.entryLimits):
        {changed:false,reason:capacity.reason}:
      {changed:false,reason:"QUOTE_ENTRIES_DISABLED"};
    pending.push({coin,side:side===1?"LONG":"SHORT",timeframe:profile.timeframe,
      signalAt:eligibleAt==null?null:signalAt,eligibleAt,expiresAt,
      gate:decision.changed?"READY_ON_OBSERVED_QUOTE":decision.reason,
      quoteAgeMs:quote?now-quote.receivedAt:null,hasObservedQuote:!!quote});
  }
  return pending;
}

function json(res,code,value){const body=JSON.stringify(value);res.writeHead(code,{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"});res.end(body);}
function safeEq(a,b){const x=Buffer.from(a??""),y=Buffer.from(b??"");return x.length===y.length&&timingSafeEqual(x,y);}
function authorized(req){return !PROD&&!TOKEN || safeEq(req.headers.authorization,`Bearer ${TOKEN}`);}
async function bodyJson(req){
  let input="";
  for await (const c of req){input+=c;if(input.length>20000)throw new Error("Request body too large");}
  if(!input)throw new Error("Empty JSON body");
  let parsed;try{parsed=JSON.parse(input);}catch{throw new Error("Invalid JSON");}
  if(!parsed||typeof parsed!=="object"||Array.isArray(parsed))throw new Error("JSON object required");
  return parsed;
}
function spawnJob(kind,work){
  if([...jobs.values()].some(x=>x.status==="RUNNING"))throw new Error("One research/paper job is already running; wait for completion");
  const id=randomUUID();jobs.set(id,{id,kind,status:"RUNNING",progress:"Starting",startedAt:new Date().toISOString()});
  if(jobs.size>JOB_LIMIT){for(const [k,v] of jobs){if(v.status!=="RUNNING"){jobs.delete(k);break;}}}
  const update=progress=>{jobs.get(id).progress=progress;};
  Promise.resolve().then(()=>work(update)).then(result=>{Object.assign(jobs.get(id),{status:"DONE",result,finishedAt:new Date().toISOString(),progress:"Complete"});})
    .catch(err=>{Object.assign(jobs.get(id),{status:"ERROR",error:err.message,finishedAt:new Date().toISOString()});});
  return id;
}
function researchSummary(state){
  const out={};for(const coin of COINS){const r=state.research[coin];if(!r)continue;
    out[coin]={date:r.date,suggested:r.suggested,qualified:r.qualified,validTimeframes:r.validTimeframes,errors:r.errors};
  }return out;
}
async function researchCoin(coin,days,update){
  const base=store.snapshot().coins[coin],results={},errors={},range=alignedRange(Date.now(),days);
  for(const timeframe of TIMEFRAMES){
    update(`Fetching ${coin} ${timeframe}; ${STRATEGIES.length*2*EXIT_MODES.length} strategy/direction/exit candidates`);
    try{
      const candles=await fetchCandles(coin,timeframe,requestedBars(timeframe,days));
      const common=cropToRange(candles,timeframe,range);
      if(common.length<300)throw Error(`Only ${common.length} complete candles inside common window`);
      results[timeframe]=compareOnBars(coin,timeframe,common,base,DEFAULT_COSTS);
      results[timeframe].candles=common.length;
    }catch(e){errors[timeframe]=e.message;}
  }
  const eligible=Object.values(results).filter(x=>Number.isFinite(x.winner.trainScore));
  eligible.sort((a,b)=>b.winner.trainScore-a.winner.trainScore||TIMEFRAMES.indexOf(a.timeframe)-TIMEFRAMES.indexOf(b.timeframe));
  const recommended=eligible[0]??null;
  const summary={coin,date:new Date().toISOString(),days,calendarWindow:{start:new Date(range.startInclusive).toISOString(),
    endExclusive:new Date(range.endExclusive).toISOString()},validTimeframes:Object.keys(results).length,
    errors,suggested:recommended?{timeframe:recommended.timeframe,strategy:recommended.winner.strategy,
      direction:recommended.winner.direction,exitMode:recommended.winner.exitMode,status:recommended.winner.qualification}:null,
    qualified:!!recommended&&recommended.winner.qualification==="HISTORICAL_PAPER_CANDIDATE",
    timeframes:results,notices:["All timeframes use the same calendar dates.",
      "Strategy, direction, exit mode, and timeframe are selected using TRAIN only; later segments are held out.",
      `${STRATEGIES.length*2*EXIT_MODES.length*TIMEFRAMES.length} variants per coin raise multiple-testing and overfitting risk; forward paper results are still mandatory.`,
      "Spot OHLC cannot prove futures funding, spreads, or trade execution."]};
  await store.update(s=>{s.research[coin]=summary;});
  return summary;
}

async function sweepSpotPaperExits(){
  if(!PAPER_SPOT_INTRABAR_EXIT||spotExitSweepBusy||!quoteObserver.connected)return;
  spotExitSweepBusy=true;
  try{
    spotExitStats.checks++;
    // Process all EXISTING exits first, then prioritize fresh eligible entries
    // by after-cost modeled R rather than alphabetic/socket subscription order.
    const originalPriority=originalEntryRanking();
    for(const coin of originalPriority.order){
      if(legacySui(coin)||coin==="NIGHT")continue; // dedicated 4h books only
      const q=quoteObserver.quotes.get(coin),current=store.state?.paper?.[coin];
      if(!current||!q)continue;
      if(PAPER_SPOT_QUOTE_ENTRIES&&!current.position&&!V4_CUTOVER){
        if(legacySui(coin)||coin==="NIGHT")continue; // dedicated books do not use baseline entries
        const profile=store.state.coins[coin];
        const preAt=Date.now();
        const preRisk=effectiveOriginalPaperRisk(current,profile,store.state,preAt);
        const preCapacity=paperEngineAdmission(store.state.paper,{
          candidateSide:[-1,1].includes(Number(current.pendingSignal))?
            Number(current.pendingSignal):undefined
        });
        const preEntry=preCapacity.allowed?
          applySpotPaperEntry(current,q,preRisk.profile,DEFAULT_COSTS,preAt,preRisk.entryLimits):
          {changed:false,reason:preCapacity.reason};
        // Every sampled reason is an observed quote-gate evaluation, NOT a
        // missed fill. Telemetry cannot modify the strategy or saved books.
        originalEntryGateObservations.observe(coin,current,
          preEntry.changed?"ENTRY_GATE_ELIGIBLE":preEntry.reason,Date.now());
        if(preEntry.changed){
          try{
            const opened=await store.update(state=>{
              const liveProfile=state.coins[coin],liveBook=state.paper[coin];
              if(liveProfile?.enabled!==true||!liveBook)return null;
              // Serialized recheck prevents concurrent quotes exceeding cap.
              // Existing positions and exits remain untouched.
              const admission=paperEngineAdmission(state.paper,{
                candidateSide:[-1,1].includes(Number(liveBook.pendingSignal))?
                  Number(liveBook.pendingSignal):undefined
              });
              if(!admission.allowed)return null;
              const liveAt=Date.now();
              const effective=effectiveOriginalPaperRisk(liveBook,liveProfile,state,liveAt);
              const r=applySpotPaperEntry(liveBook,q,effective.profile,DEFAULT_COSTS,liveAt,effective.entryLimits);
              if(!r.changed)return null;
              state.paper[coin]=r.book;
              return {entryTime:r.position.entryTime,side:r.position.side,entryPrice:r.position.entry,
                signalCandle:r.position.signalCandleStart,notional:r.notional,
                defensiveRiskActive:effective.active,verifiedLosses:effective.verifiedLosses,
                portfolioDefensiveRiskActive:effective.portfolioActive,
                portfolioCriticalDefense:effective.portfolioCritical,
                directionalDefensiveRiskActive:effective.directionalActive,
                directionalRiskSide:effective.directionalSide,
                portfolioRiskTier:effective.portfolioTier,
                minimumNetReferenceR:effective.entryLimits?.minNetReferenceR??1,
                effectiveRiskPct:effective.profile.riskPct,
                effectiveExposurePct:effective.profile.maxExposurePct,
                configuredRiskPct:liveProfile.riskPct,
                configuredExposurePct:liveProfile.maxExposurePct};
            });
            if(opened){
              originalEntryGateObservations.saved(coin,Number(opened.signalCandle),opened.entryTime);
              spotEntryStats.executed++;spotEntryStats.lastEntryAt=new Date(opened.entryTime).toISOString();
              console.log("SPOT_FORWARD_PAPER_ENTRY "+JSON.stringify({
                coin,side:opened.side===1?"LONG":"SHORT",entryAt:spotEntryStats.lastEntryAt,
                price:opened.entryPrice,notional:opened.notional,signalCandle:opened.signalCandle,
                defensiveRiskActive:opened.defensiveRiskActive,
                verifiedLosses:opened.verifiedLosses,
                portfolioCriticalDefense:opened.portfolioCriticalDefense,
                portfolioRiskTier:opened.portfolioRiskTier,
                minimumNetReferenceR:opened.minimumNetReferenceR,
                effectiveRiskPct:opened.effectiveRiskPct,
                effectiveExposurePct:opened.effectiveExposurePct,
                configuredRiskPct:opened.configuredRiskPct,
                configuredExposurePct:opened.configuredExposurePct,
                simulated:true,noOrders:true}));
            }
          }catch(e){spotEntryStats.errors++;spotEntryStats.lastError=String(e?.message||e).slice(0,180);
            console.log("SPOT_FORWARD_PAPER_ENTRY_ERROR "+spotEntryStats.lastError);}
        }
        continue;
      }
      if(!current.position)continue;
      const pre=applySpotPaperExit(current,q,DEFAULT_COSTS,Date.now());
      if(!pre.changed)continue;
      const trade=await store.update(state=>{
        if(state.coins[coin]?.enabled!==true)return null;
        const currentBook=state.paper[coin],result=applySpotPaperExit(currentBook,q,DEFAULT_COSTS,Date.now());
        if(!result.changed)return null;
        state.paper[coin]=result.book;
        return result.trade;
      });
      if(trade){
        spotExitStats.executed++;spotExitStats.lastExitAt=trade.exitTime;
        console.log("SPOT_FORWARD_PAPER_EXIT "+JSON.stringify({coin,side:trade.side,
          reason:trade.reason,exitTime:trade.exitTime,exitPrice:trade.exitPrice,
          netPnl:trade.netPnl,source:trade.executionSource,simulated:true}));
      }
    }
    if(FORWARD_CHALLENGERS){
      const challengerPriority=challengerEntryRanking();
      for(const coin of challengerPriority.order){
        if(legacySui(coin)||coin==="NIGHT")continue; // archived challenger excluded
        if(store.state.coins[coin]?.enabled!==true)continue;
        const q=quoteObserver.quotes.get(coin);
        if(!q)continue;
        try{
          const observed=await challengers.observedQuote(coin,q,DEFAULT_COSTS,Date.now(),
            {exitOnly:V4_CUTOVER||legacySui(coin)});
          if(observed.changed)console.log("CHALLENGER_FORWARD_PAPER_"+observed.kind+" "+JSON.stringify({
            ...observed,simulated:true,liveOrders:false,
            independentLedger:true,source:"FRESH_SPOT_BID_ASK"}));
        }catch(e){console.warn("CHALLENGER_QUOTE_WARNING "+coin+" "+String(e?.message||e).slice(0,145));}
      }
    }
    // Separate NIGHT research experiment with strict quote/depth checks.
    if(nightPaper){
      const nightQuote=quoteObserver.quotes.get("NIGHT");
      if(nightQuote){
        try{
          const observed=await nightPaper.observedQuote(nightQuote,DEFAULT_COSTS,Date.now());
          if(observed.changed)console.log("NIGHT_FORWARD_PAPER_"+observed.kind+" "+JSON.stringify({
            ...observed,simulated:true,liveOrders:false,trainingApproved:false,
            separateLedger:true}));
        }catch(e){console.warn("NIGHT_PAPER_QUOTE_WARNING "+String(e?.message||e).slice(0,155));}
      }
    }
    // Isolated LINK/NEAR stricter SHORT forward canaries; no Original or
    // Challenger book reads or writes in the candidate execution path.
    if(shortRegimePaper){
      for(const coin of SHORT_REGIME_COINS){
        if(!shortRegimePaper.state?.profiles?.[coin])continue;
        const quote=quoteObserver.quotes.get(coin);if(!quote)continue;
        try{
          const result=await shortRegimePaper.observedQuote(coin,quote,DEFAULT_COSTS,Date.now());
          if(result.changed)console.log("STRICT_SHORT_CANARY_PAPER_"+result.kind+" "+JSON.stringify({
            ...result,account:"SHORT_REGIME_CANARY",originalUntouched:true,
            challengerUntouched:true,liveOrders:false
          }));
        }catch(err){console.warn("STRICT_SHORT_CANARY_QUOTE_WARNING "+coin+" "+
          String(err?.message??err).slice(0,155));}
      }
    }
    if(selectiveV3Paper&&!V4_CUTOVER){
      for(const coin of SELECTIVE_V3_COINS){
        if(!selectiveV3Paper.state.profiles?.[coin])continue;
        const quote=quoteObserver.quotes.get(coin);if(!quote)continue;
        try{
          const result=await selectiveV3Paper.observedQuote(coin,quote,DEFAULT_COSTS,Date.now());
          if(result.changed)console.log("SELECTIVE_V3_FORWARD_PAPER_"+result.kind+" "+
            JSON.stringify({...result,originalUntouched:true,challengerUntouched:true,realOrders:false}));
        }catch(err){console.warn("SELECTIVE_V3_QUOTE_WARNING "+coin+" "+
          String(err?.message??err).slice(0,155));}
      }
    }
    // Existing active V4 entries are still governed by the unchanged long-loss guard.
    if(activeV4Paper){
      for(const coin of ACTIVE_V4_COINS){
        const quote=quoteObserver.quotes.get(coin);
        if(!quote)continue;
        try{
          let result=await activeV4Paper.observedQuote(coin,quote,DEFAULT_COSTS,Date.now());
          if(!result.changed&&operatorPaperCloseRequest?.coin===coin){
            const manual=await activeV4Paper.closeRequestedPaperPosition(operatorPaperCloseRequest,coin,quote,DEFAULT_COSTS);
            if(manual.changed)result=manual;
          }
          if(result.changed){
            console.log("ACTIVE_V4_FORWARD_PAPER_"+result.kind+" "+JSON.stringify(result));
            if(result.kind==="ENTRY"||result.kind==="EXIT")void v4Telegram?.tick();
          }
        }catch(err){console.warn("ACTIVE_V4_QUOTE_WARNING "+coin+" "+
          String(err?.message??err).slice(0,165));}
      }
    }
    // Separate challenger book: only its own pending long signals can enter.
    if(v4FrequencyChallenger){
      for(const coin of V4_FREQUENCY_COINS){
        const quote=quoteObserver.quotes.get(coin);if(!quote)continue;
        try{
          const result=await v4FrequencyChallenger.observedQuote(coin,quote,DEFAULT_COSTS,Date.now());
          if(result.changed)console.log("V4_FREQUENCY_CHALLENGER_PAPER_"+result.kind+" "+
            JSON.stringify(result));
        }catch(err){console.warn("V4_FREQUENCY_CHALLENGER_QUOTE_WARNING "+coin+" "+
          String(err?.message??err).slice(0,150));}
      }
    }
    // Independent SHORT-frequency ledger; separate from original V4 and long challenger.
    if(v4ShortFrequencyChallenger){
      for(const coin of V4_FREQUENCY_COINS){
        const quote=quoteObserver.quotes.get(coin);if(!quote)continue;
        try{
          const result=await v4ShortFrequencyChallenger.observedQuote(coin,quote,DEFAULT_COSTS,Date.now());
          if(result.changed)console.log("V4_SHORT_FREQUENCY_CHALLENGER_PAPER_"+result.kind+" "+JSON.stringify(result));
        }catch(err){console.warn("V4_SHORT_FREQUENCY_CHALLENGER_QUOTE_WARNING "+coin+" "+
          String(err?.message??err).slice(0,150));}
      }
    }
    // V5 shadow is NOT a V4 position and never feeds the V4 notifier or totals.
    if(v5Shadow){
      for(const coin of V5_FORWARD_COINS){
        const quote=quoteObserver.quotes.get(coin);
        if(!quote)continue;
        try{
          const result=await v5Shadow.observedQuote(coin,quote);
          if(result.changed){console.log("V5_SHADOW_PAPER_"+result.kind+" "+JSON.stringify(result));if(result.kind==="ENTRY"||result.kind==="EXIT")void v4Telegram?.tick();}
        }catch(err){console.warn("V5_SHADOW_QUOTE_WARNING "+coin+" "+
          String(err?.message??err).slice(0,150));}
      }
    }
    for(const [label,engine] of [["V8",v8Paper],["V8A",v8aPaper],["V8B",v8bPaper],["V9",v9Paper],["V10",v10Paper],["V11",v11Paper]])if(engine)for(const coin of engine.coins){
      const q=quoteObserver.quotes.get(coin);if(!q)continue;
      try{const r=await engine.observedQuote(coin,q);if(r.changed){console.log(label+"_FORWARD_PAPER_"+r.kind+" "+JSON.stringify(r));void v4Telegram?.tick();}}
      catch(err){console.warn(label+"_QUOTE_WARNING "+coin+" "+String(err?.message??err).slice(0,120));}
    }
    if(failedLongPilot)for(const coin of FAILED_LONG_PILOT_COINS){
      const q=quoteObserver.quotes.get(coin);if(!q)continue;
      try{const result=await failedLongPilot.observedQuote(coin,q);
       if(result.changed){console.log("FAILED_LONG_PILOT_PAPER_"+result.kind+" "+JSON.stringify(result));void v4Telegram?.tick();}
      }catch(err){console.warn("FAILED_LONG_PILOT_QUOTE_WARNING "+coin+" "+String(err?.message??err).slice(0,150));}
    }
    // Third, independent research-only forward ledger for the SUI 4h candidate.
    if(suiCanary){
      if(!V4_CUTOVER){
      const suiQuote=quoteObserver.quotes.get("SUI");
      if(suiQuote){
        try{
          const observed=await suiCanary.observedQuote(suiQuote,DEFAULT_COSTS,Date.now());
          if(observed.changed)console.log("SUI_MULTIFACTOR_FORWARD_PAPER_"+observed.kind+" "+JSON.stringify({
            ...observed,simulated:true,liveOrders:false,separateLedger:true}));
        }catch(e){console.warn("SUI_CANARY_QUOTE_WARNING "+String(e?.message||e).slice(0,155));}
      }
      }
    }
  }catch(e){spotExitStats.errors++;spotExitStats.lastError=String(e?.message||e).slice(0,170);
    console.log("SPOT_FORWARD_PAPER_EXIT_ERROR "+spotExitStats.lastError);
  }finally{spotExitSweepBusy=false;}
}

async function scanAllChallengers(update){
 const summary={total:0,initialized:0,fetched:0,upToDate:0,errors:[]};
 for(const coin of Object.keys(challengers.state.coins)){
  if(legacySui(coin)||coin==="NIGHT")continue; // archived books never scanned
  if(store.state.coins[coin]?.enabled!==true)continue;
  if(V4_CUTOVER&&!challengers.state.coins[coin]?.book?.position)continue;
  summary.total++;
  const item=challengers.state.coins[coin],tf=item.profile.timeframe;
  if(legacySui(coin)&&!item.book?.position){
   summary.upToDate++;continue; // retained full historical SUI challenger ledger
  }
  if(!challengers.needsScan(coin)){summary.upToDate++;continue;}
  update(`Independent challenger ${coin}: closed ${tf} candle`);
  try{
   const previous=item.book;
   const interval={ "15m":15,"30m":30,"1h":60,"4h":240}[tf];
   const missed=previous?.lastProcessedTime==null?0:
     Math.ceil((Date.now()-previous.lastProcessedTime)/(interval*60000));
   if(missed>5900)throw Error("More than 5900 missed candles; challenger ledger preserved");
   const bars=await fetchCandles(coin,tf,Math.max(500,Math.min(6000,missed+110)),{noCache:true});
   const result=await challengers.scan(coin,bars,DEFAULT_COSTS,Date.now(),
     {exitOnly:V4_CUTOVER||legacySui(coin)});
   if(result.changed)summary.fetched++;
   else summary.upToDate++;
  }catch(e){summary.errors.push({coin,reason:String(e?.message||e).slice(0,170)});}
 }
 summary.initialized=visibleChallengerSnapshot().initialized;
 console.log("CHALLENGER_PAPER_SCAN "+JSON.stringify(summary));
 return summary;
}

async function scanSuiFactorCanary(update){
 if(V4_CUTOVER)return {status:"ARCHIVED_V4_CUTOVER"};
 if(!suiCanary)return null;
 // Dedicated 4h SUI scanner is gated only by the SUI canary flag above.
 // The archived old SUI profile may be disabled by design.
 if(!suiCanary.needsScan())return {status:"UP_TO_DATE"};
 update("SUI 4h independent volume breakout forward paper canary");
 try{
  const old=suiCanary.state.book,last=old?.lastProcessedTime;
  const missed=last==null?0:Math.ceil((Date.now()-last)/(4*3600000));
  if(missed>5900)throw Error("More than 5900 missed 4h candles; canary state safely retained");
  const bars=await fetchCandles("SUI","4h",Math.max(500,Math.min(6000,missed+285)),{noCache:true});
  const out=await suiCanary.scan(bars,DEFAULT_COSTS);
  console.log("SUI_MULTIFACTOR_CANARY_SCAN "+JSON.stringify({changed:out.changed,
   newCandles:out.newCandles??0,open:out.open??false,simulated:true}));
  return {status:out.changed?"SCANNED":"UP_TO_DATE",newCandles:out.newCandles??0};
 }catch(e){
  console.warn("SUI_CANARY_SCAN_WARNING "+String(e?.message??e).slice(0,170));
  return {status:"FAILED_SAFE_NO_LEDGER_RESET",error:String(e?.message??e).slice(0,160)};
 }
}

async function scanNightPaper(update){
 if(V4_CUTOVER)return {status:"ARCHIVED_V4_CUTOVER"};
 if(!nightPaper)return {status:"RESEARCH_ONLY_DISABLED"};
 if(!nightPaper.needsScan())return {status:"UP_TO_DATE"};
 update("NIGHT 4h independent experimental breakout + volume ATR paper scan");
 try{
  const last=nightPaper.state.book?.lastProcessedTime;
  const missed=last==null?0:Math.ceil((Date.now()-last)/(4*3600000));
  if(missed>5900)throw Error("NIGHT ledger too far behind: never reset/backfill fills");
  const bars=await fetchCandles("NIGHT","4h",Math.max(500,Math.min(6000,missed+285)),{noCache:true});
  const out=await nightPaper.scan(bars,DEFAULT_COSTS);
  console.log("NIGHT_4H_EXPERIMENTAL_SCAN "+JSON.stringify({changed:out.changed,
   newCandles:out.newCandles??0,open:out.open??false,simulated:true,
   trainingApproved:false}));
  return {status:out.changed?"SCANNED":"UP_TO_DATE",newCandles:out.newCandles??0};
 }catch(e){
  console.warn("NIGHT_PAPER_SCAN_WARNING "+String(e?.message??e).slice(0,160));
  return {status:"FAILED_SAFE_NO_RESET",error:String(e?.message??e).slice(0,160)};
 }
}
async function scanShortRegimePaper(update){
 if(V4_CUTOVER)return {status:"ARCHIVED_V4_CUTOVER"};
 if(!shortRegimePaper)return {enabled:false,coins:0};
 const report={enabled:true,coins:0,scanned:0,upToDate:0,errors:[]};
 for(const coin of SHORT_REGIME_COINS){
  const profile=shortRegimePaper.state?.profiles?.[coin];
  if(!profile)continue;report.coins++;
  try{
   if(!shortRegimePaper.needsScan(coin)){report.upToDate++;continue;}
   const last=shortRegimePaper.state.books[coin]?.lastProcessedTime;
   const missed=last==null?0:Math.ceil((Date.now()-last)/1800000);
   if(missed>5900)throw Error("More than 5900 missed 30m candles; separate paper ledger preserved");
   const bars=await fetchCandles(coin,"30m",
     Math.max(500,Math.min(6000,missed+120)),{noCache:true});
   const outcome=await shortRegimePaper.scan(coin,bars,DEFAULT_COSTS);
   if(outcome.changed){
    report.scanned++;
    console.log("STRICT_SHORT_CANARY_SCAN "+JSON.stringify({...outcome,
      independentPaper:true,originalUnchanged:true,challengerUnchanged:true,
      liveOrders:false}));
   }else report.upToDate++;
  }catch(err){const message=String(err?.message??err).slice(0,160);
   report.errors.push({coin,message});
   console.warn("STRICT_SHORT_CANARY_SCAN_WARNING "+coin+" "+message);}
 }
 return report;
}
async function scanSelectiveV3Paper(update){
 if(V4_CUTOVER)return {status:"ARCHIVED_V4_CUTOVER"};
 if(!selectiveV3Paper)return {enabled:false};
 const report={enabled:true,coins:0,scanned:0,upToDate:0,errors:[]};
 for(const coin of SELECTIVE_V3_COINS){
  if(!selectiveV3Paper.state.profiles?.[coin])continue;
  report.coins++;
  try{
   if(!selectiveV3Paper.needsScan(coin)){report.upToDate++;continue;}
   const last=selectiveV3Paper.state.books?.[coin]?.lastProcessedTime;
   const missed=last==null?0:Math.ceil((Date.now()-last)/1800000);
   if(missed>5900)throw Error("V3 scan gap too large: retained ledger never reset");
   update("V3 selective reversal "+coin+": completed 30m candles");
   const bars=await fetchCandles(coin,"30m",
     Math.max(500,Math.min(6000,missed+120)),{noCache:true});
   const out=await selectiveV3Paper.scan(coin,bars,DEFAULT_COSTS);
   if(out.changed){report.scanned++;
    console.log("SELECTIVE_V3_SCAN "+JSON.stringify({...out,
      separateLedger:true,retroactiveFills:false,originalUntouched:true,realOrders:false}));}
   else report.upToDate++;
  }catch(err){report.errors.push({coin,error:String(err?.message??err).slice(0,160)});}
 }
 if(report.errors.length)console.warn("SELECTIVE_V3_SCAN_WARNINGS "+JSON.stringify(report.errors));
 return report;
}
// This probe is intentionally not connected to any trading engine.
const METALS_DIRECT_ENABLED=!!activeV4Paper&&process.env.METALS_DIRECT_READONLY_ENABLED==="true";
let metalsDirect=null,metalsProbeBusy=false,metalsArchive=null,metalsArchiveBusy=false;
let bitgetMetals=null,bitgetProbeBusy=false,metalsResearchObserver=null,metalsResearchInitError=null;
if(METALS_DIRECT_ENABLED){try{metalsResearchObserver=await new MetalsResearchObserver(process.env.DATA_DIR).init();}catch(err){metalsResearchInitError=String(err?.message??err).slice(0,120);console.warn("METALS_RESEARCH_INIT_WARNING "+metalsResearchInitError);}}
let bitgetGoldPaper=null,bitgetGoldInitError=null;
if(METALS_DIRECT_ENABLED&&process.env.BITGET_GOLD_PAPER_ENABLED==="true"){try{bitgetGoldPaper=await new BitgetGoldPaper(process.env.DATA_DIR).init();}catch(err){bitgetGoldInitError=String(err?.message??err).slice(0,120);console.warn("BITGET_GOLD_INIT_WARNING "+bitgetGoldInitError);}}
// H1 forward pilot is explicitly independent/unproven. It runs only alongside
// the already enabled Bitget paper account and can be disabled independently.
let bitgetGoldH1=null,bitgetGoldH1InitError=null;
if(bitgetGoldPaper&&process.env.BITGET_GOLD_H1_FORWARD_ENABLED!=="false"){
 try{bitgetGoldH1=await new GoldH1Forward(process.env.DATA_DIR).init();}
 catch(err){bitgetGoldH1InitError=String(err?.message??err).slice(0,120);console.warn("BITGET_GOLD_H1_INIT_WARNING "+bitgetGoldH1InitError);}
}
let bitgetSilverPaper=null,bitgetSilverInitError=null;
if(METALS_DIRECT_ENABLED){try{bitgetSilverPaper=await new BitgetSilverPaper(process.env.DATA_DIR,{contextAt:(symbol,cutoff)=>derivativeContext?.contextAt(symbol,cutoff)??null}).init();}catch(err){bitgetSilverInitError=String(err?.message??err).slice(0,120);console.warn("BITGET_SILVER_INIT_WARNING "+bitgetSilverInitError);}}
const goldStream=new BitgetGoldStream(),silverStream=new BitgetGoldStream({symbol:"XAGUSDT"});let goldQuoteBusy=false,goldQuoteStats={samples:0,streamSamples:0,errors:0,lastError:null},lastGoldRestAt=0;
const bitgetEntryStream=new BitgetEntryMarketStream();
const sharedMetalSignals=new Map();
async function refreshFastGoldQuote(){
 if(!bitgetGoldPaper||bitgetGoldPaper.disabled||goldQuoteBusy||bitgetProbeBusy)return;
 goldQuoteBusy=true;
 try{let q=goldStream.fresh();if(q){goldQuoteStats.streamSamples++;}else{if(Date.now()-lastGoldRestAt<3000)return;lastGoldRestAt=Date.now();q=await sampleBitgetGoldQuote();goldQuoteStats.samples++;}await bitgetGoldPaper.observe(null,q,Date.now());goldQuoteStats.lastError=null;}
 catch(err){goldQuoteStats.errors++;goldQuoteStats.lastError=String(err?.message??err).slice(0,120);}
 finally{goldQuoteBusy=false;}
}
async function refreshBitgetMetals(){
 if(!METALS_DIRECT_ENABLED||bitgetProbeBusy)return;
 if(goldQuoteBusy){setTimeout(()=>void refreshBitgetMetals().catch(err=>console.warn("BITGET_METALS_WARNING "+String(err?.message??err).slice(0,120))),1000).unref();return;}
 bitgetProbeBusy=true;
 try{
  const samples={};
  bitgetMetals=await probeBitgetMetals({onValidatedBars:(symbol,bars,now)=>{samples[symbol]={bars,now};}});
  if(metalsResearchObserver){try{await metalsResearchObserver.observe(samples);console.log("METALS_FORWARD_RESEARCH "+JSON.stringify(metalsResearchObserver.report()));}catch(err){console.warn("METALS_RESEARCH_WARNING "+String(err?.message??err).slice(0,120));}}
  if(bitgetGoldPaper){try{
   const goldBars=samples.XAUUSDT?.bars,latestGold=goldBars?.at(-1),priorGold=bitgetGoldPaper.state?.lastBar;
   const goldBarsNow=Date.now();
   const goldLateByMs=latestGold?goldBarsNow-(latestGold.time+1800000):Infinity;
   const goldSourceWindowValid=latestGold&&priorGold!==null&&
    latestGold.time-priorGold===1800000&&goldLateByMs>=0&&
    goldLateByMs<=BITGET_GOLD_MAX_CANDLE_LATENESS_MS;
   if(goldSourceWindowValid&&latestGold.time!==priorGold){
    const sig=goldBitgetSignal(goldBars);
    if(sig?.side===1||sig?.side===-1){
     const signalId=["XAU_BITGET_GOLD",latestGold.time,sig.side,sig.policy??""].join("|");
     if(!bitgetGoldPaper.state.position){
      const meta=bitgetGoldPaper.instrument;
      sharedMetalSignals.set(signalId,{engine:"XAU_BITGET_GOLD",coin:"XAU",venue:"BITGET",
       timeframe:"30m",side:sig.side,signalAt:latestGold.time,eligibleAt:latestGold.time+1800000,
       expiresAt:latestGold.time+1800000+300000,horizonMs:8*3600000,atr:sig.atr,
       stopAtr:1.7,targetAtr:3.1,maxSpreadBps:3.5,entryEnabled:true,policy:sig.policy??null,
       feeBps:10,entrySlippageBps:8,exitSlippageBps:8,stressExitSlippageBps:19,
       plan:{observedAt:Date.now()},
       instrument:meta?{minQty:meta.minQty,step:meta.step,minNotional:meta.minNotional,
        maxQty:meta.maxQty,precision:meta.precision}:null,minimumNetReferenceR:1.3});
     }
    }
   }
   const q=bitgetMetals.rows.find(x=>x.symbol==="XAUUSDT");await bitgetGoldPaper.observe(goldBars,q,Date.now());const g=bitgetGoldPaper.report();console.log("BITGET_GOLD_PAPER "+JSON.stringify({enabled:g.enabled,quoteFresh:g.quoteFresh,instrumentReady:g.instrumentReady,instrumentError:g.instrumentError,
   contractMinQty:g.instrument?.minQty??null,contractStep:g.instrument?.step??null,minNotional:g.instrument?.minNotional??null,
   signals:g.signals,lastBar:g.lastBar,latestCandleClosedAt:latestGold?new Date(latestGold.time+1800000).toISOString():null,candleAgeMs:Number.isFinite(goldLateByMs)?goldLateByMs:null,open:!!g.position,closed:g.trades.length,realizedPnl:g.realizedPnl,unrealizedPnl:g.unrealizedPnl,lastDecision:g.decisions.at(-1)??null,paperOnly:true,realOrders:false}));}catch(err){console.warn("BITGET_GOLD_PAPER_WARNING "+String(err?.message??err).slice(0,120));}}
  if(bitgetSilverPaper){try{await bitgetSilverPaper.observe(samples.XAGUSDT?.bars,samples.XAUUSDT?.bars,silverStream.fresh(),Date.now());const g=bitgetSilverPaper.report();console.log("BITGET_SILVER_PAPER "+JSON.stringify({enabled:g.enabled,quoteFresh:g.quoteFresh,instrument:g.instrument,instrumentError:g.instrumentError,signals:g.signals,pending:!!g.pending,open:!!g.position,closed:g.trades.length,realizedPnl:g.realizedPnl,unrealizedPnl:g.unrealizedPnl,lastDecision:g.decisions.at(-1)??null,paperOnly:true,realOrders:false}));}catch(err){console.warn("BITGET_SILVER_PAPER_WARNING "+String(err?.message??err).slice(0,120));}}

  console.log("METALS_BITGET_READONLY "+JSON.stringify(bitgetMetals));
 }finally{bitgetProbeBusy=false;}
}

let sharedEntryCollectorDiagnostics=null;
function collectSharedEntryCandidates(now=Date.now()){
 const rows=[];
 const diagnostics=sharedEntryCollectorDiagnostics={
  asOf:new Date(now).toISOString(),pendingByEngine:{},eligibleByEngine:{},
  entryPausedByEngine:{},excludedByEngine:{},capacityBlockedByEngine:{},
  sameCoinPositionByEngine:{},alreadyFilledByEngine:{},
  capacityBlockedMarkets:[],admissionBlockedMarkets:[]
 };
 const addBooks=(engine,books,profiles,{timeframe="30m",venue="BINANCE_SPOT",
   entryWindowBars=1,entryEnabled=true,maxSpreadBps=18,defaultProfile={},
   expanded=false,allowedSides=null,dynamicSpread=null}={})=>{
  for(const [coin,book] of Object.entries(books??{})){
   const side=Number(book?.pendingSignal);
   if(!book||![-1,1].includes(side))continue;
   diagnostics.pendingByEngine[engine]=(diagnostics.pendingByEngine[engine]??0)+1;
   const profile={...defaultProfile,...(profiles?.[coin]??{})};
   const tf=profile.timeframe??timeframe,step=EXECUTION_STEP_MS[tf];
   const signalAt=Number(book.pendingSignalTime);
   const atr=Number(book.pendingSignalAtr??book.pendingEntryPlan?.atr);
   if(!step||!Number.isSafeInteger(signalAt)||!Number.isFinite(atr)||atr<=0){
    diagnostics.excludedByEngine[engine]??={};
    diagnostics.excludedByEngine[engine].INVALID_OR_MISSING_SIGNAL_DATA=
      (diagnostics.excludedByEngine[engine].INVALID_OR_MISSING_SIGNAL_DATA??0)+1;
    continue;
   }
   const plan=book.pendingEntryPlan??null;
   // The comparator models fixed stop/target exits. SUI/NIGHT source books use
   // close-updated ATR trails, so do not score a mismatched exit model.
   if(profile.exitMode==="atr_trail"){
    diagnostics.excludedByEngine[engine]??={};
    diagnostics.excludedByEngine[engine].SOURCE_EXIT_MODEL_UNSUPPORTED_ATR_TRAIL=
      (diagnostics.excludedByEngine[engine].SOURCE_EXIT_MODEL_UNSUPPORTED_ATR_TRAIL??0)+1;
    const detail={scope:"EXIT_MODEL",exitMode:profile.exitMode};
    diagnostics.admissionBlockedMarkets.push({engine,coin,side:side===1?"LONG":"SHORT",
      reason:"SOURCE_EXIT_MODEL_UNSUPPORTED_ATR_TRAIL",signalAt,...detail});
    rows.push({engine,coin,venue,timeframe:tf,side,signalAt,
      eligibleAt:signalAt+step,expiresAt:signalAt+step*(1+entryWindowBars),
      horizonMs:step*(profile.maxHoldingBars??32),atr,
      stopAtr:profile.stopAtr??1.7,targetAtr:profile.targetAtr??3.1,
      maxSpreadBps,entryEnabled,policy:book.pendingSignalPolicy??null,
      sourceAdmissionBlocked:true,sourceAdmissionReason:"SOURCE_EXIT_MODEL_UNSUPPORTED_ATR_TRAIL",
      sourceAdmission:detail});
    continue;
   }
   const requiresAnchoredPlan=(engine==="V4_ACTIVE"&&
     Number.isSafeInteger(activeV4Paper?.state?.anchoredEntryAt)&&
     signalAt+step>activeV4Paper.state.anchoredEntryAt)||
     (engine==="V5"&&v5Shadow?.reclaim===true&&
      Number.isSafeInteger(v5Shadow.state?.reclaimAt)&&
      signalAt+step>v5Shadow.state.reclaimAt)||
     engine==="V8A"||engine==="V8B";
   const window=entryWindowBars;
   let expiresAt=signalAt+step*(1+window);
   if((engine==="V8A"||engine==="V8B")&&Number.isSafeInteger(plan?.observedAt))
     expiresAt=Math.min(expiresAt,plan.observedAt+15*60*1000);
   const candidate={engine,coin,venue,timeframe:tf,side,signalAt,eligibleAt:signalAt+step,
    expiresAt,horizonMs:step*(profile.maxHoldingBars??32),
    atr,stopAtr:profile.stopAtr??1.7,targetAtr:profile.targetAtr??3.1,
    maxSpreadBps,entryEnabled,policy:book.pendingSignalPolicy??null,
    dynamicSpread:dynamicSpread?{...dynamicSpread}:null,
    plan:plan?{observedAt:plan.observedAt,stop:plan.stop,target:plan.target,
      referenceClose:plan.referenceClose,maxChase:plan.maxChase}:null};
   const block=(reason,detail={},capacity=false)=>{
    diagnostics.excludedByEngine[engine]??={};
    diagnostics.excludedByEngine[engine][reason]=(diagnostics.excludedByEngine[engine][reason]??0)+1;
    const row={engine,coin,side:side===1?"LONG":"SHORT",reason,signalAt,...detail};
    diagnostics.admissionBlockedMarkets.push(row);
    if(capacity){
     diagnostics.capacityBlockedByEngine[engine]=(diagnostics.capacityBlockedByEngine[engine]??0)+1;
     diagnostics.capacityBlockedMarkets.push(row);
    }
    rows.push({...candidate,sourceAdmissionBlocked:true,
      sourceAdmissionReason:reason,sourceAdmission:detail,
      sourceCapacityBlocked:capacity,
      ...(capacity?{capacityReason:reason,sourceCapacity:detail}:{})});
   };
   if(book.position){
    diagnostics.sameCoinPositionByEngine[engine]=(diagnostics.sameCoinPositionByEngine[engine]??0)+1;
    if(book.position.signalCandleStart===signalAt){
     diagnostics.alreadyFilledByEngine[engine]=(diagnostics.alreadyFilledByEngine[engine]??0)+1;
     continue;
    }
    block("SOURCE_COIN_POSITION_ALREADY_OPEN",{scope:"SAME_MARKET",openSide:book.position.side});
    continue;
   }
   if(!entryEnabled){
    diagnostics.entryPausedByEngine[engine]=(diagnostics.entryPausedByEngine[engine]??0)+1;
    block("SOURCE_ENGINE_NEW_ENTRIES_PAUSED",{scope:"ENGINE_ENTRY_SWITCH"});
    continue;
   }
   if(Array.isArray(allowedSides)&&!allowedSides.includes(side)){
    block("SOURCE_ENGINE_DIRECTION_NOT_ALLOWED",{scope:"ENGINE_DIRECTION",allowedSides});
    continue;
   }
   if(requiresAnchoredPlan&&!plan){
    block("SOURCE_ENTRY_PLAN_MISSING",{scope:"ANCHORED_ENTRY_PLAN"});
    continue;
   }
   if(plan&&plan.invalidatedAt!==null&&plan.invalidatedAt!==undefined){
    block("SOURCE_ENTRY_PLAN_INVALIDATED",{scope:"ANCHORED_ENTRY_PLAN",invalidatedAt:plan.invalidatedAt});
    continue;
   }
   const admission=sourceEntryCapacity({engine,coin,books,book,expanded,
    baseCoins:V8_FORWARD_COINS,expansionCoins:V8_EXPANSION_COINS,allowedSides});
   if(admission&&!admission.available){
    block(admission.reason,admission,admission.capacityBlocked===true);
    continue;
   }
   diagnostics.eligibleByEngine[engine]=(diagnostics.eligibleByEngine[engine]??0)+1;
   rows.push({...candidate,
    minimumNetReferenceR:admission?.minimumNetReferenceR??1,
    sourceAdmission:admission??{scope:"UNRESTRICTED",available:true}});
  }
 };
 addBooks("V4_ACTIVE",activeV4Paper?.state?.books,activeV4Paper?.state?.profiles,
  {entryEnabled:!!activeV4Paper,maxSpreadBps:18});
 addBooks("SELECTIVE_REVERSAL_V3",selectiveV3Paper?.state?.books,selectiveV3Paper?.state?.profiles,
  {entryEnabled:!!selectiveV3Paper,maxSpreadBps:15});
 addBooks("FAILED_LONG_PILOT",failedLongPilot?.state?.books,null,
  {timeframe:"30m",defaultProfile:{...FAILED_LONG_PROFILE,maxHoldingBars:32},
   entryEnabled:!!failedLongPilot,maxSpreadBps:12,allowedSides:[-1]});
 addBooks("STRICT_SHORT_REGIME",shortRegimePaper?.state?.books,shortRegimePaper?.state?.profiles,
  {entryEnabled:!!shortRegimePaper,maxSpreadBps:25,allowedSides:[-1]});
 if(suiCanary?.state?.book)addBooks("SUI_4H_VOLUME",{"SUI":suiCanary.state.book},
  {"SUI":SUI_CANARY_PROFILE},{timeframe:"4h",entryEnabled:true,maxSpreadBps:25,
   dynamicSpread:{multiplier:800,floorBps:4,capBps:25}});
 if(nightPaper?.state?.book)addBooks("NIGHT_4H_VOLUME",{"NIGHT":nightPaper.state.book},
  {"NIGHT":NIGHT_PAPER_PROFILE},{timeframe:"4h",entryEnabled:true,maxSpreadBps:25,
   dynamicSpread:{multiplier:800,floorBps:4,capBps:25}});
 addBooks("V4_FREQ_LONG",v4FrequencyChallenger?.state?.books,v4FrequencyChallenger?.state?.profiles,
  {entryEnabled:!!v4FrequencyChallenger?.entriesEnabled,entryWindowBars:2,maxSpreadBps:18,
   allowedSides:v4FrequencyChallenger?.allowedSides??[1]});
 addBooks("V4_FREQ_SHORT",v4ShortFrequencyChallenger?.state?.books,v4ShortFrequencyChallenger?.state?.profiles,
  {entryEnabled:!!v4ShortFrequencyChallenger?.entriesEnabled,entryWindowBars:2,maxSpreadBps:18,
   allowedSides:v4ShortFrequencyChallenger?.allowedSides??[-1]});
 addBooks("V5",v5Shadow?.state?.books,null,
  {timeframe:"1h",defaultProfile:V5_PROFILE,entryEnabled:!!v5Shadow?.entriesEnabled,
   maxSpreadBps:18});
 for(const [name,engine] of [["V8",v8Paper],["V8A",v8aPaper],["V8B",v8bPaper],
   ["V9",v9Paper],["V10",v10Paper],["V11",v11Paper]]){
  addBooks(name,engine?.state?.books,null,{timeframe:"30m",defaultProfile:V8_PROFILE,
   entryEnabled:!!engine?.entriesEnabled,maxSpreadBps:18,
   expanded:name==="V8"&&!!engine?.expanded});
 }
 if(!activeV4Paper){
  addBooks("ORIGINAL_BASELINE",store.state?.paper,store.state?.coins,
   {timeframe:"30m",entryEnabled:PAPER_SPOT_QUOTE_ENTRIES,maxSpreadBps:18});
 }
 const silver=bitgetSilverPaper?.state?.pending;
 if(silver&&Number.isSafeInteger(silver.signalAt)&&now<silver.expiresAt&&
   [1,-1].includes(Number(silver.side))&&Number.isFinite(Number(silver.atr))){
  const candidate={engine:"XAG_BITGET_RELATIVE",coin:"XAG",venue:"BITGET",timeframe:"15m",
   side:Number(silver.side),signalAt:silver.signalAt,eligibleAt:silver.signalAt+900000,
   expiresAt:silver.expiresAt,horizonMs:8*3600000,atr:Number(silver.atr),
   stopAtr:1.5,targetAtr:3.1,maxSpreadBps:8,entryEnabled:true,policy:silver.policy??null,
   feeBps:10,entrySlippageBps:8,exitSlippageBps:8,stressExitSlippageBps:19,
   plan:{observedAt:silver.observedAt,stop:silver.stop,target:silver.target,referenceClose:silver.reference},
   instrument:bitgetSilverPaper?.meta?{minQty:bitgetSilverPaper.meta.minQty,
    step:bitgetSilverPaper.meta.step,minNotional:bitgetSilverPaper.meta.minNotional,
    maxQty:Number.MAX_SAFE_INTEGER,precision:bitgetSilverPaper.meta.precision}:null,
   minimumNetReferenceR:1.3};
  const silverMeta=bitgetSilverPaper?.meta;
  let silverBlock=null;
  if(bitgetSilverPaper?.disabled)silverBlock="SOURCE_ENGINE_DISABLED";
  else if(bitgetSilverPaper?.state?.position)silverBlock="SOURCE_COIN_POSITION_ALREADY_OPEN";
  else if(!silverMeta||silverMeta.symbol!=="XAGUSDT"||silverMeta.category!=="USDT-FUTURES"||
    !Number.isSafeInteger(silverMeta.checkedAt)||now<silverMeta.checkedAt||
    now-silverMeta.checkedAt>6*3600000)silverBlock="SOURCE_INSTRUMENT_RULES_UNVERIFIED";
  else silverBlock="SOURCE_FUNDING_RESERVE_MODEL_UNSUPPORTED";
  if(silverBlock){
   diagnostics.excludedByEngine.XAG_BITGET_RELATIVE??={};
   diagnostics.excludedByEngine.XAG_BITGET_RELATIVE[silverBlock]=
    (diagnostics.excludedByEngine.XAG_BITGET_RELATIVE[silverBlock]??0)+1;
   const detail={scope:"XAG_BITGET_WALLET",instrumentCheckedAt:silverMeta?.checkedAt??null};
   diagnostics.admissionBlockedMarkets.push({engine:candidate.engine,coin:"XAG",
    side:candidate.side===1?"LONG":"SHORT",reason:silverBlock,signalAt:candidate.signalAt,...detail});
   rows.push({...candidate,sourceAdmissionBlocked:true,
    sourceAdmissionReason:silverBlock,sourceAdmission:detail});
  }else rows.push(candidate);
 }
 for(const [id,candidate] of sharedMetalSignals){
  if(now>=candidate.expiresAt){sharedMetalSignals.delete(id);continue;}
  // The gold paper wallet is a single-instrument ledger. A candidate can only
  // be registered while flat; a disabled ledger cannot accept a new paper entry.
  const goldState=bitgetGoldPaper?.state;
  const goldMeta=bitgetGoldPaper?.instrument;
  const utcDay=new Date(now).toISOString().slice(0,10);
  const todaysGoldTrades=(goldState?.trades??[]).filter(t=>
    Number.isFinite(Number(t.exitAt))&&new Date(Number(t.exitAt)).toISOString().slice(0,10)===utcDay);
  const dailyGoldNet=todaysGoldTrades.reduce((sum,t)=>sum+Number(t.net??0),0);
  const dailyGoldLosses=todaysGoldTrades.filter(t=>Number(t.net)<0).length;
  const goldRiskBlocked=todaysGoldTrades.length>=5||
    dailyGoldNet<=-Number(goldState?.initialCapital??1000)*.005||dailyGoldLosses>=3;
  const goldPositionMatchesSignal=!!goldState?.position&&
    goldState.lastBar===candidate.signalAt&&
    Number(goldState.position.entryAt)>=candidate.eligibleAt&&
    goldState.position.policy===candidate.policy;
  const goldBlock=bitgetGoldPaper?.disabled?"SOURCE_ENGINE_DISABLED":
    goldState?.position&&!goldPositionMatchesSignal?"SOURCE_COIN_POSITION_ALREADY_OPEN":
    !validGoldInstrument(goldMeta,now)?"SOURCE_INSTRUMENT_RULES_UNVERIFIED":
    goldRiskBlocked?"XAU_DAILY_RISK_LIMIT":null;
  if(goldBlock){
   diagnostics.excludedByEngine.XAU_BITGET_GOLD??={};
   diagnostics.excludedByEngine.XAU_BITGET_GOLD[goldBlock]=
    (diagnostics.excludedByEngine.XAU_BITGET_GOLD[goldBlock]??0)+1;
   const detail={scope:"XAU_BITGET_WALLET",instrumentCheckedAt:goldMeta?.checkedAt??null,
    dailyClosedTrades:todaysGoldTrades.length,dailyNetUSDT:Number(dailyGoldNet.toFixed(6)),
    dailyLosses:dailyGoldLosses};
   diagnostics.admissionBlockedMarkets.push({engine:candidate.engine,coin:"XAU",
    side:candidate.side===1?"LONG":"SHORT",reason:goldBlock,signalAt:candidate.signalAt,...detail});
   rows.push({...candidate,sourceAdmissionBlocked:true,
    sourceAdmissionReason:goldBlock,sourceAdmission:detail});
   // XAU source paper evaluates each closed candle once; a rejected setup is
   // not retried later when its instrument/daily-risk gate changes.
   sharedMetalSignals.delete(id);
  }else rows.push({...candidate,sourceAdmission:{scope:"XAU_BITGET_WALLET",
   instrumentReady:true,dailyClosedTrades:todaysGoldTrades.length,
   sourcePositionMatchesSignal:goldPositionMatchesSignal}});

 }
 return rows;
}
const sharedExecutionContextCache=new Map();
let sharedEntryRefreshBusy=false,lastSharedEntryLogAt=0,sharedEntryLastError=null;
async function loadSharedExecutionCandles(coin,venue,now){
 const key=venue+":"+coin,prior=sharedExecutionContextCache.get(key);
 if(prior&&now-prior.at<15000)return prior;
 if(prior?.busy)return prior.promise;
 const row={at:now,busy:true,oneMinuteBars:null,fiveMinuteBars:null,
  oneMinuteError:null,fiveMinuteError:null,error:null};
 row.promise=(async()=>{
  const requests=venue==="BITGET"?
   [fetchBitgetExecutionCandles(coin+"USDT","1m"),
    fetchBitgetExecutionCandles(coin+"USDT","5m")]:
   [fetchCandles(coin,"1m",100,{noCache:true,now}),
    fetchCandles(coin,"5m",100,{noCache:true,now})];
  const [oneMinute,fiveMinute]=await Promise.allSettled(requests);
  if(oneMinute.status==="fulfilled")row.oneMinuteBars=oneMinute.value;
  else row.oneMinuteError=String(oneMinute.reason?.message??oneMinute.reason).slice(0,140);
  if(fiveMinute.status==="fulfilled")row.fiveMinuteBars=fiveMinute.value;
  else row.fiveMinuteError=String(fiveMinute.reason?.message??fiveMinute.reason).slice(0,140);
  row.error=[row.oneMinuteError&&"1m: "+row.oneMinuteError,
    row.fiveMinuteError&&"5m: "+row.fiveMinuteError].filter(Boolean).join(" | ")||null;
  row.busy=false;row.at=Date.now();delete row.promise;sharedExecutionContextCache.set(key,row);
  return row;
 })();
 sharedExecutionContextCache.set(key,row);
 return row.promise;
}
async function refreshSharedEntryResearch(){
 if(!sharedEntryExecution||sharedEntryRefreshBusy)return;
 sharedEntryRefreshBusy=true;
 const now=Date.now();
 try{
  const candidates=collectSharedEntryCandidates(now);
  // Capacity-blocked pending setups are invalidation signals only; do not fetch
  // market data or count them as executable research opportunities.
  const feeds=candidates.filter(c=>!c.sourceCapacityBlocked&&!c.sourceAdmissionBlocked);
  for(const c of Object.values(sharedEntryExecution.state?.cases??{})){
   if(!["CLOSED","EXPIRED","INVALIDATED"].includes(c.status)&&now<c.expiresAt+c.horizonMs)
    feeds.push(c);
  }
  const keys=[...new Map(feeds.map(c=>[c.venue+":"+c.coin,{coin:c.coin,venue:c.venue}])).values()];
  for(let i=0;i<keys.length;i+=4)
   await Promise.all(keys.slice(i,i+4).map(x=>loadSharedExecutionCandles(x.coin,x.venue,now)));
  const marketData={};
  for(const {coin,venue} of keys){
   const cache=sharedExecutionContextCache.get(venue+":"+coin)??{};
   let quote=null,book=null,flowBySide={};
   if(venue==="BINANCE_SPOT"){
    const q=quoteObserver.quotes.get(coin);
    if(q)quote={...q,venue:"BINANCE_SPOT",depthLevels:1,depthMode:"BINANCE_BOOKTICKER_L1"};
    // Confirmation requires the separately streamed five-level partial book.
    book=binanceDepthObserver.snapshot(coin,now);
    const footprint=quoteObserver.footprint.snapshot(coin,now,q);
    const startAt=footprint?.windows?.["1m"]?.startAt??null;
    flowBySide={
     LONG:{...(footprint?.entryFlow1m?.LONG??{}),windowStartAt:startAt},
     SHORT:{...(footprint?.entryFlow1m?.SHORT??{}),windowStartAt:startAt}
    };
   }else{
    const symbol=coin+"USDT";quote=bitgetEntryStream.quote(symbol,now);book=quote;
    flowBySide={LONG:bitgetEntryStream.flow(symbol,1,now),
     SHORT:bitgetEntryStream.flow(symbol,-1,now)};
   }
   marketData[coin]??={};
   marketData[coin][venue]={quote,book,flowBySide,
    oneMinuteBars:cache.oneMinuteBars,fiveMinuteBars:cache.fiveMinuteBars,
    oneMinuteError:cache.oneMinuteError??null,
    fiveMinuteError:cache.fiveMinuteError??null,contextError:cache.error??null};
  }
  await sharedEntryExecution.tick(candidates,marketData,now);
  sharedEntryLastError=null;
  if(now-lastSharedEntryLogAt>=60000){
   lastSharedEntryLogAt=now;
   const feedHealthAt=Date.now();
   for(const line of sharedEntryHealthLogLines(sharedEntryExecution.report(now),{
     collector:sharedEntryCollectorDiagnostics,
     feedHealthAt:new Date(feedHealthAt).toISOString(),
     binanceDepth:binanceDepthObserver.health(feedHealthAt),
     bitget:bitgetEntryStream.health(feedHealthAt),
     lastError:sharedEntryLastError
   }))console.log(line);
  }
 }catch(err){
  sharedEntryLastError=String(err?.message??err).slice(0,150);
  console.warn("SHARED_ENTRY_EXECUTION_WARNING "+sharedEntryLastError);
 }finally{sharedEntryRefreshBusy=false;}
}
let matchedExitReview=null,closedTradeReview=null,blockedOutcomeAudit=null,unfilledShortAudit=null,blockedOutcomeBusy=false,lastBlockedOutcomeBoundary=null;
async function refreshBlockedOutcomeAudit(){
 if(!activeV4Paper||blockedOutcomeBusy)return;
 const now=Date.now(),boundary=Math.floor(now/1800000)*1800000;
 if(lastBlockedOutcomeBoundary===boundary)return;
 blockedOutcomeBusy=true;
 try{
  const books=activeV4Paper.state.books;
  const coins=ACTIVE_V4_COINS.filter(c=>savedBlockedLongEvents(books[c],now).length||savedUnfilledShortEvents(books[c],now).length||recentClosed(books[c],now).length);
  const results=[];
  let btcContext=[];try{btcContext=await fetchCandles("BTC","30m",500,{noCache:true,now});}catch(err){console.warn("V4_ENTRY_CONTEXT_WARNING "+String(err?.message??err).slice(0,120));}
  for(let i=0;i<coins.length;i+=4){
   const chunk=await Promise.all(coins.slice(i,i+4).map(async coin=>{
    try{
     const bars=await fetchCandles(coin,"30m",500,{noCache:true,now});
     return {entryContext:recentClosed(books[coin],now).map(t=>classifyEntryContext(coin,t,bars,btcContext)),exitComparisons:recentClosed(books[coin],now).map(t=>compareSavedExits(t,bars,now)),closed:auditClosedCoin(coin,books[coin],bars,now),blocked:auditBlockedCoin(coin,books[coin],bars,now),unfilled:auditUnfilledShortCoin(coin,books[coin],bars,now)};
    }catch(err){
     const error=String(err?.message??err).slice(0,140);
     return {entryContext:recentClosed(books[coin],now).map(t=>classifyEntryContext(coin,t,[],btcContext)),exitComparisons:recentClosed(books[coin],now).map(t=>compareSavedExits(t,[],now)),closed:auditClosedCoin(coin,books[coin],[],now),blocked:{coin,error,rows:savedBlockedLongEvents(books[coin],now).map(e=>({at:e.time,state:"UNAVAILABLE"}))},unfilled:{coin,error,rows:savedUnfilledShortEvents(books[coin],now).map(e=>({coin,at:e.signalCandleAt,state:"UNAVAILABLE",firstDenial:e.denialEvidence==="OBSERVED_FIRST_REJECTED_ENTRY_QUOTE"?e.observedFirstDenialReason:"UNKNOWN"}))}};
    }
   }));
   results.push(...chunk);
  }
  matchedExitReview=summarizeExitComparisons(results.flatMap(r=>r.exitComparisons));
  console.log("V4_MATCHED_EXIT_REVIEW "+JSON.stringify(matchedExitReview));
  closedTradeReview=summarizeClosedReview(results.flatMap(r=>r.closed),now);
  closedTradeReview.entryContext=summarizeEntryContext(results.flatMap(r=>r.entryContext));
  console.log("V4_SAVED_ENTRY_CONTEXT "+JSON.stringify(closedTradeReview.entryContext));
  console.log("V4_SAVED_TRADE_REVIEW "+JSON.stringify(closedTradeReview));
  blockedOutcomeAudit=summarizeBlockedAudit(results.map(r=>r.blocked),now);
  unfilledShortAudit=summarizeUnfilledShortAudit(results.map(r=>r.unfilled),now);
  if(!results.some(r=>r.blocked.error||r.unfilled.error))lastBlockedOutcomeBoundary=boundary;
  console.log("V4_UNFILLED_SHORT_AUDIT "+JSON.stringify(unfilledShortAudit));
  console.log("V4_BLOCKED_OUTCOME_AUDIT "+JSON.stringify(blockedOutcomeAudit));
 }finally{blockedOutcomeBusy=false;}
}
async function refreshMetalsArchive(){
 if(!METALS_DIRECT_ENABLED||metalsArchiveBusy)return;
 metalsArchiveBusy=true;
 try{
  metalsArchive=await restoreMetalsArchive({dir:process.env.DATA_DIR,days:7});
  console.log("METALS_PUBLIC_ARCHIVE "+JSON.stringify(metalsArchive));
 }finally{metalsArchiveBusy=false;}
}
async function refreshMetalsDirect(){
 if(!METALS_DIRECT_ENABLED||metalsProbeBusy)return;
 metalsProbeBusy=true;
 try{
  metalsDirect=await probeDirectMetals();
  console.log("METALS_DIRECT_READONLY "+JSON.stringify(metalsDirect));
 }finally{metalsProbeBusy=false;}
}
let v8ScanBusy=false;
async function scanV8(){
 const engines=[["V8",v8Paper],["V8A",v8aPaper],["V8B",v8bPaper],["V9",v9Paper],["V10",v10Paper],["V11",v11Paper]].filter(x=>x[1]);
 if(!engines.length||v8ScanBusy)return;v8ScanBusy=true;
 try{
  const now=Date.now(),due=[...new Set(engines.flatMap(([,e])=>e.coins))].filter(c=>engines.some(([,e])=>e.needsScan(c,now)));
  if(due.length){
   let btc=[];try{btc=await fetchCandles("BTC","30m",300,{noCache:true,now});assertLatestClosedBars(btc,"30m",now);}catch(err){btc=[];console.warn("V8_BTC_CONTEXT_WARNING "+String(err?.message??err).slice(0,120));}
   for(const coin of due){
    const pending=engines.filter(([,e])=>e.needsScan(coin,now));
    const ready=pending.filter(([label,e])=>{const last=e.state.books[coin]?.lastProcessedTime;if(last!=null&&Math.ceil((now-last)/1800000)>5400){e.errors[coin]=label+"_RECOVERY_GAP";return false;}return true;});
    if(!ready.length)continue;
    try{
     const missed=Math.max(0,...ready.map(([,e])=>e.state.books[coin]?.lastProcessedTime==null?0:Math.ceil((now-e.state.books[coin].lastProcessedTime)/1800000)));
     const bars=coin==="BTC"&&btc.length&&missed<40?btc:await fetchCandles(coin,"30m",Math.max(300,Math.min(6000,missed+250)),{noCache:true,now});
     assertLatestClosedBars(bars,"30m",now);
     for(const [label,e] of ready){try{const r=await e.scan(coin,bars,btc,Date.now());if(r.changed)console.log(label+"_CANDLE "+JSON.stringify(r));else if(r.contextDeferred)console.warn("V11_CONTEXT_RETRY "+JSON.stringify(r));}catch(err){e.errors[coin]=String(err?.message??err).slice(0,120);}}
    }catch(err){for(const [,e] of ready)e.errors[coin]=String(err?.message??err).slice(0,120);}
   }
  }
  if(v8bPaper){
   for(const coin of V8_FORWARD_COINS){
    const book=v8bPaper.state.books[coin];
    if(!book?.pendingSignal||book.position)continue;
    try{
     const requestAt=Date.now();
     const bars=await fetchCandles(coin,"5m",100,{noCache:true,now:requestAt});
     assertLatestClosedBars(bars,"5m",requestAt);
     v8bPaper.updateShortTermBars(coin,bars,requestAt);
    }catch(err){console.warn("V8B_5M_CONTEXT_WARNING "+coin+" "+String(err?.message??err).slice(0,120));}
   }
  }
  for(const [label,e] of engines)console.log(label+"_FORWARD_HEALTH "+JSON.stringify(e.snapshot(Date.now(),quoteObserver.quotes)));
 }finally{v8ScanBusy=false;}
}
let v5ScanBusy=false;
async function scanV5Shadow(){
 if(!v5Shadow||v5ScanBusy)return;
 v5ScanBusy=true;
 try{
  for(const coin of V5_FORWARD_COINS){
   if(!v5Shadow.needsScan(coin))continue;
   try{
    const last=v5Shadow.state.books[coin]?.lastProcessedTime;
    const missed=last==null?0:Math.ceil((Date.now()-last)/3600000);
    if(missed>5400)throw Error("V5 recovery gap exceeds safe bound");
    const requestAt=Date.now();
    const bars=await fetchCandles(coin,"1h",Math.max(500,Math.min(6000,missed+250)),{noCache:true,now:requestAt});
    assertLatestClosedBars(bars,"1h",requestAt);
    const result=await v5Shadow.scan(coin,bars);
    if(result.changed){console.log("V5_SHADOW_CANDLE "+JSON.stringify(result));void v4Telegram?.tick();}
   }catch(err){v5Shadow.errors[coin]=String(err?.message??err).slice(0,150);
    console.warn("V5_SHADOW_SCAN_WARNING "+coin+" "+v5Shadow.errors[coin]);}
  }
  console.log("V5_SHADOW_HEALTH "+JSON.stringify(v5Shadow.snapshot(Date.now(),quoteObserver.quotes)));
  console.log("V5_CANDLE_COVERAGE "+JSON.stringify(candleCoverage(V5_FORWARD_COINS,
   v5Shadow.state.books,"1h",Date.now(),quoteObserver.quotes,v5Shadow.errors)));
 }finally{v5ScanBusy=false;}
}
let failedLongBusy=false;
async function scanFailedLongPilot(){
 if(!failedLongPilot||failedLongBusy)return;failedLongBusy=true;
 try{for(const coin of FAILED_LONG_PILOT_COINS){
  if(!failedLongPilot.needsScan(coin))continue;
  try{const now=Date.now(),last=failedLongPilot.state.books[coin]?.lastProcessedTime;
   const missed=last==null?0:Math.ceil((now-last)/1800000);
   if(missed>5400)throw Error("PILOT_RECOVERY_GAP");
   const bars=await fetchCandles(coin,"30m",Math.max(500,Math.min(6000,missed+250)),{noCache:true,now});
   assertLatestClosedBars(bars,"30m",now);
   const r=await failedLongPilot.scan(coin,bars);if(r.changed)console.log("FAILED_LONG_PILOT_CANDLE "+JSON.stringify(r));
  }catch(err){failedLongPilot.errors[coin]=String(err?.message??err).slice(0,150);}
 }
 console.log("FAILED_LONG_PILOT_HEALTH "+JSON.stringify(failedLongPilot.snapshot(Date.now(),quoteObserver.quotes)));
 }finally{failedLongBusy=false;}
}
let v4FrequencyScanBusy=false;
async function scanV4FrequencyChallenger(update=()=>{}){
 if(!v4FrequencyChallenger)return {enabled:false,error:v4FrequencyChallengerInitError};
 if(!v4FrequencyChallenger.entriesEnabled){
  const snapshot=v4FrequencyChallenger.snapshot(Date.now(),quoteObserver.quotes,DEFAULT_COSTS);
  return {enabled:true,entriesEnabled:false,entryPaused:true,noNewSignals:true,
   universe:V4_FREQUENCY_COINS.length,scanned:0,upToDate:V4_FREQUENCY_COINS.length,
   errors:[],pendingSignals:snapshot.pendingSignals,openPositions:snapshot.openPositions,
   paperOnly:true,realOrders:false};
 }
 if(v4FrequencyScanBusy)return {enabled:true,busy:true};
 v4FrequencyScanBusy=true;
 const report={enabled:true,universe:V4_FREQUENCY_COINS.length,scanned:0,
   upToDate:0,errors:[],forwardOnly:true,paperOnly:true,realOrders:false};
 try{
  for(const coin of V4_FREQUENCY_COINS){
   if(!v4FrequencyChallenger.needsScan(coin)){report.upToDate++;continue;}
   try{
    const now=Date.now(),last=v4FrequencyChallenger.state.books[coin]?.lastProcessedTime;
    const missed=last==null?0:Math.ceil((now-last)/1800000);
    if(missed>5900)throw Error("V4_FREQUENCY_RECOVERY_GAP_LEDGER_PRESERVED");
    update("V4 frequency challenger closed 30m candle: "+coin);
    const bars=await fetchCandles(coin,"30m",
      Math.max(500,Math.min(6000,missed+250)),{noCache:true,now});
    assertLatestClosedBars(bars,"30m",now);
    const outcome=await v4FrequencyChallenger.scan(coin,bars,DEFAULT_COSTS,Date.now());
    if(outcome.changed){
      report.scanned++;
      if(outcome.signal)console.log("V4_FREQUENCY_CHALLENGER_SIGNAL "+JSON.stringify(outcome));
    }else report.upToDate++;
   }catch(err){
    const error=String(err?.message??err).slice(0,155);
    report.errors.push({coin,error});v4FrequencyChallenger.errors[coin]=error;
   }
  }
  const snapshot=v4FrequencyChallenger.snapshot(Date.now(),quoteObserver.quotes,DEFAULT_COSTS);
  console.log("V4_FREQUENCY_CHALLENGER_SCAN "+JSON.stringify({...report,
    pendingSignals:snapshot.pendingSignals,openPositions:snapshot.openPositions,
    entries:snapshot.entries,closedTrades:snapshot.closedTrades,
    realizedNetUSDT:snapshot.realizedNetUSDT,autoPromotion:false}));
  return report;
 }finally{v4FrequencyScanBusy=false;}
}
let v4ShortFrequencyScanBusy=false;
async function scanV4ShortFrequencyChallenger(update=()=>{}){
 if(!v4ShortFrequencyChallenger)return {enabled:false,error:v4ShortFrequencyChallengerInitError};
 if(!v4ShortFrequencyChallenger.entriesEnabled){
  const snapshot=v4ShortFrequencyChallenger.snapshot(Date.now(),quoteObserver.quotes,DEFAULT_COSTS);
  return {enabled:true,entriesEnabled:false,entryPaused:true,noNewSignals:true,
   universe:V4_FREQUENCY_COINS.length,scanned:0,upToDate:V4_FREQUENCY_COINS.length,
   errors:[],pendingSignals:snapshot.pendingSignals,openPositions:snapshot.openPositions,
   paperOnly:true,realOrders:false};
 }
 if(v4ShortFrequencyScanBusy)return {enabled:true,busy:true};
 v4ShortFrequencyScanBusy=true;
 const report={enabled:true,universe:V4_FREQUENCY_COINS.length,scanned:0,
   upToDate:0,errors:[],forwardOnly:true,paperOnly:true,realOrders:false};
 try{
  for(const coin of V4_FREQUENCY_COINS){
   if(!v4ShortFrequencyChallenger.needsScan(coin)){report.upToDate++;continue;}
   try{
    const now=Date.now(),last=v4ShortFrequencyChallenger.state.books[coin]?.lastProcessedTime;
    const missed=last==null?0:Math.ceil((now-last)/1800000);
    if(missed>5900)throw Error("V4_SHORT_FREQUENCY_RECOVERY_GAP_LEDGER_PRESERVED");
    update("V4 short frequency challenger closed 30m candle: "+coin);
    const bars=await fetchCandles(coin,"30m",
      Math.max(500,Math.min(6000,missed+250)),{noCache:true,now});
    assertLatestClosedBars(bars,"30m",now);
    const outcome=await v4ShortFrequencyChallenger.scan(coin,bars,DEFAULT_COSTS,Date.now());
    if(outcome.changed){
      report.scanned++;
      if(outcome.signal)console.log("V4_SHORT_FREQUENCY_CHALLENGER_SIGNAL "+JSON.stringify(outcome));
    }else report.upToDate++;
   }catch(err){
    const error=String(err?.message??err).slice(0,155);
    report.errors.push({coin,error});v4ShortFrequencyChallenger.errors[coin]=error;
   }
  }
  const snapshot=v4ShortFrequencyChallenger.snapshot(Date.now(),quoteObserver.quotes,DEFAULT_COSTS);
  console.log("V4_SHORT_FREQUENCY_CHALLENGER_SCAN "+JSON.stringify({...report,
    pendingSignals:snapshot.pendingSignals,openPositions:snapshot.openPositions,
    entries:snapshot.entries,closedTrades:snapshot.closedTrades,
    realizedNetUSDT:snapshot.realizedNetUSDT,autoPromotion:false}));
  return report;
 }finally{v4ShortFrequencyScanBusy=false;}
}
let activeV4ScanBusy=false;
const v4TenSecondContextBars=new Map();
const v4TenSecondLastScanned=new Map();
const v4TenSecondResearchState={marketsConfigured:ACTIVE_V4_COINS.length,marketsWithContext:0,barsScanned:0,longSignals:0,shortSignals:0,latestByCoin:{},asOf:null};
const v4OneMinutePullbackResearchState={marketsConfigured:ACTIVE_V4_COINS.length,marketsWithContext:0,barsScanned:0,longSignals:0,shortSignals:0,latestByCoin:{},asOf:null};
const correlationBars=new Map();
let correlationBusy=false;
const activeCorrelationGroups=()=>Object.fromEntries(Object.entries(allDeskGroups()).map(([k,g])=>[k,g.books]));
const correlationReport=()=>activeCorrelationRisk(activeCorrelationGroups(),correlationBars,Date.now());
async function refreshActiveCorrelation(){
 if(!activeV4Paper||correlationBusy)return;
 correlationBusy=true;
 try{
  const now=Date.now(),expected=Math.floor(now/1800000)*1800000-1800000,groups=activeCorrelationGroups(),coins=new Set(["BTC"]);
  for(const books of Object.values(groups))for(const [coin,b] of Object.entries(books??{}))if(b?.position&&ACTIVE_V4_COINS.includes(coin))coins.add(coin);
  for(const coin of [...correlationBars.keys()])if(!coins.has(coin))correlationBars.delete(coin);
  const missing=[...coins].filter(c=>correlationBars.get(c)?.at(-1)?.time!==expected);
  for(let i=0;i<missing.length;i+=2)await Promise.all(missing.slice(i,i+2).map(async coin=>{
   try{const bars=await fetchCandles(coin,"30m",100,{now});assertLatestClosedBars(bars,"30m",now);correlationBars.set(coin,bars);}
   catch(err){console.warn("ACTIVE_CORRELATION_FETCH_WARNING "+coin+" "+String(err?.message??err).slice(0,100));}
  }));
  console.log("ACTIVE_CORRELATION_RISK "+JSON.stringify(correlationReport()));
 }finally{correlationBusy=false;}
}
async function scanActiveV4Paper(update=()=>{}){
 if(!activeV4Paper)return {enabled:false,reason:"NOT_IN_V4_MODE"};
 if(activeV4ScanBusy)return {enabled:true,busy:true,noDuplicateFetch:true};
 activeV4ScanBusy=true;
 const summary={enabled:true,configured:ACTIVE_V4_COINS.length,
  scanned:0,upToDate:0,errors:[],newEntriesAreForwardOnly:true,
  oldHistoryImported:false,realOrders:false,
  v4TrendShortVolumeCanary:{
   id:"V4_TREND_SHORT_VOLUME_CANARY_060_20261213",
   baselineMinimumVolumeRatio:0.75,candidateMinimumVolumeRatio:0.60,
   candlesCompared:0,baselineTrendShortSetups:0,candidateTrendShortSetups:0,
   additionalTrendShortSetups:0,priorSetupVolumeInRelaxedBand:0,
   shadowOnly:true,changesActiveSignals:false,createsTrades:false,realOrders:false
  }};
 try{
  for(const coin of ACTIVE_V4_COINS){
    const needsV4Scan=activeV4Paper.needsScan(coin);
    if(!needsV4Scan&&v4TenSecondContextBars.has(coin)){summary.upToDate++;continue;}
   update("V4 closed 30m candle: "+coin);
   try{
    const last=activeV4Paper.state.books[coin]?.lastProcessedTime;
    const missed=last==null?0:Math.ceil((Date.now()-last)/1800000);
    if(missed>5900)throw Error("V4 candle gap exceeds safe 5900-bar recovery");
    const requestAt=Date.now();
    const bars=await fetchCandles(coin,"30m",
      Math.max(500,Math.min(6000,missed+165)),{noCache:true,now:requestAt});
    assertLatestClosedBars(bars,"30m",requestAt);
     v4TenSecondContextBars.set(coin,bars.slice(-220));
     eventSweepResearch?.context(coin,bars,Date.now());
     v4TenSecondResearchState.marketsWithContext=v4TenSecondContextBars.size;
     if(!needsV4Scan){summary.upToDate++;continue;}
    const result=await activeV4Paper.scan(coin,bars,DEFAULT_COSTS,Date.now());
    if(result.changed){summary.scanned++;
      if(result.latestDecision)console.log("ACTIVE_V4_CANDLE_DECISION "+JSON.stringify({coin,processed:result.processed,...result.latestDecision,pending:result.pending,readOnly:true}));
      if(result.sweepShortQualityShadow)
       console.log("V4_SWEEP_SHORT_QUALITY_SHADOW "+JSON.stringify({coin,processed:result.processed,...result.sweepShortQualityShadow}));
      if(result.frequencyCanary){
       const c=result.frequencyCanary,summaryCanary=summary.v4TrendShortVolumeCanary;
       summaryCanary.candlesCompared++;
       if(c.baseline.side===-1&&c.baseline.policy==="V4_TREND_RECLAIM_SHORT")summaryCanary.baselineTrendShortSetups++;
       if(c.candidate.side===-1&&c.candidate.policy==="V4_TREND_RECLAIM_SHORT")summaryCanary.candidateTrendShortSetups++;
       if(c.additionalTrendShortSetup)summaryCanary.additionalTrendShortSetups++;
       if(c.priorSetupVolumeInRelaxedBand)summaryCanary.priorSetupVolumeInRelaxedBand++;
       console.log("V4_TREND_SHORT_VOLUME_CANARY "+JSON.stringify({coin,processed:result.processed,...c}));
      }
      if(result.pending)console.log("ACTIVE_V4_CLOSED_SIGNAL "+JSON.stringify(result));}
    else summary.upToDate++;
   }catch(err){
    const error=String(err?.message??err).slice(0,160);
    summary.errors.push({coin,error});
    console.warn("ACTIVE_V4_SCAN_WARNING "+coin+" "+error);
   }
  }
  // Read-only summary of the ACTUAL saved V4 forward-paper signal funnel.
  // It must never pull archived ledgers, historical simulations, or quotes
  // from the V5 research alternative into the active PnL.
  const auditSnapshot=activeV4Paper.snapshot(Date.now(),quoteObserver.quotes,
    DEFAULT_COSTS);
  const funnel=auditSnapshot.forwardSignalFunnel;
  const coverage=candleCoverage(ACTIVE_V4_COINS,activeV4Paper.state.books,
   "30m",Date.now(),quoteObserver.quotes,Object.fromEntries(summary.errors.map(e=>[e.coin,e.error])));
  summary.candleCoverage={current:coverage.current,lagging:coverage.lagging,
   invalid:coverage.invalid,uninitialized:coverage.uninitialized};
  // A "no change" response can never disguise a missing latest candle.
  summary.upToDate=Math.max(0,coverage.current-summary.scanned);
  console.log("V4_CANDLE_COVERAGE "+JSON.stringify(coverage));
  const integrity=auditSnapshot.positionIntegrity;
  summary.v4ThirdSweepShortPilot=auditSnapshot.experimentalSweepShortSlot;
  summary.v4ThirdTrendShortPilot=auditSnapshot.experimentalTrendShortSlot;
  summary.openV4PositionIntegrity={
    open:integrity.total.open,validated:integrity.total.validatedOpen,
    invalid:integrity.total.invalidOpen,
    markFresh:integrity.total.freshMarked,
    markUnpriced:integrity.total.unpricedOpen,
    plannedRiskUSDT:integrity.total.plannedRiskUSDT,
    errors:integrity.total.errors,
    positions:Object.values(integrity.coins).filter(x=>x.opened)
      .map(x=>({coin:x.coin,status:x.status,side:x.side,
        entry:x.entry,stop:x.stop,target:x.target,
        enteredAt:x.enteredAt,entryQuoteSource:x.entryQuoteSource,
        budgetUSDT:x.riskBudgetUSDT,
        plannedStopLossUSDT:x.plannedStopLossAtEntryUSDT,
        markStatus:x.markStatus,markedPnlUSDT:x.modeledUnrealizedUSDT}))};
  summary.last24hPolicyBlockedClosedSignals=funnel.total.policyBlockedSignals;
  summary.last24hBlockedSignalPolicies=funnel.total.blockedByPolicy;
  summary.last24hBlockedMarkets=Object.entries(funnel.coins)
   .filter(([,c])=>c.last24h.policyBlockedSignals>0)
   .map(([coin,c])=>({coin,count:c.last24h.policyBlockedSignals,
    latest:c.mostRecentBlockedPolicySignal}));
  summary.last24hDistinctQuoteDeniedWindowsSinceRestart=funnel.total.distinctQuoteDeniedWindows24h;
  summary.last24hFirstQuoteDenialReasons=funnel.total.firstDenialByReason24h;
  summary.last24hActualSavedClosedSignals=funnel.total.signals;
  summary.last24hSignalsDuringExistingPosition=funnel.total.signalsWhilePositionOpen;
  summary.last24hSignalsWithoutOpenPosition=funnel.total.signalsWithoutPositionAtClose;
  summary.last24hSignalOccupancyUnknown=funnel.total.signalsOccupancyUnknown;
  summary.last24hActualSavedEntries=funnel.total.paperEntries;
  summary.last24hActualSavedExits=funnel.total.paperExits;
  summary.last24hSignalWindowsUnfilled=funnel.total.unfilled;
  summary.last24hUnfilledFirstQuoteDenials=funnel.total.persistedUnfilledObservedFirstDenials;
  summary.last24hUnfilledAnyObservedDenials=funnel.total.persistedUnfilledObservedAnyDenials;
  summary.last24hUnfilledWithoutWindowReasonCounts=funnel.total.persistedUnfilledFullWindowUnknown;
  summary.last24hUnfilledMissingDenialEvidence=funnel.total.persistedUnfilledDenialUnknown;
  // Actual primary V4 ledger evidence, not the separate execution challenger.
  summary.last24hUnfilledMarkets=Object.entries(funnel.coins)
   .filter(([,c])=>c.last24h.unfilledWindows>0)
   .map(([coin,c])=>({coin,count:c.last24h.unfilledWindows,latest:c.mostRecentUnfilled}));
  summary.currentPendingSignals=funnel.total.pending;
  summary.freshSpotQuoteMarkets=funnel.total.freshSpotQuotes;
  summary.signalPoliciesLast24h=funnel.total.last24hByPolicy;
  summary.latestMeaningfulDenials=Object.fromEntries(
    Object.entries(funnel.coins)
      .filter(([,c])=>c.lastMeaningfulQuoteGate)
      .slice(0,15).map(([coin,c])=>[coin,c.lastMeaningfulQuoteGate.reason]));
  // READ-ONLY: actual saved V4 paper exits, not historical model performance.
  summary.entryRevision=auditSnapshot.entryRevision;
  summary.anchoredEntry=auditSnapshot.anchoredEntry;
  const attribution=auditSnapshot.savedForwardPolicyAttribution;
  const byPolicy=Object.fromEntries(Object.entries(attribution.policies)
   .filter(([,row])=>row.closed>0)
   .map(([policy,row])=>[policy,{
    closed:row.closed,wins:row.wins,losses:row.losses,
    netUSDT:row.netUSDT,expectancyUSDT:row.expectancyUSDT,
    riskNormalized:row.riskNormalized,
    profitFactor:row.profitFactor,
    stopExits:row.stopExits,targetExits:row.targetExits,
    timeExits:row.timeExits,candleFallbackExits:row.candleFallbackExits,
    quoteObservedExits:row.quoteObservedExits,
     quoteObservedExitNetUSDT:row.quoteObservedExitNetUSDT,
     quoteObservedExitWins:row.quoteObservedExitWins,
     quoteObservedExitLosses:row.quoteObservedExitLosses,
     quoteObservedExitProfitFactor:row.quoteObservedExitProfitFactor,
     closedOHLCFallbackExitNetUSDT:row.closedOHLCFallbackExitNetUSDT,
     unverifiedExitSources:row.unverifiedExitSources,
     unverifiedExitSourceNetUSDT:row.unverifiedExitSourceNetUSDT,
     sourcePnlReconciled:row.sourcePnlReconciled
   }]));
  const recentExits=auditSnapshot.coins
   .flatMap(c=>(c.lastExits??[]).map(t=>({
    coin:c.coin,policy:t.policy,side:t.side,exitAt:t.exitTime,
    netPnlUSDT:t.netPnl,reason:t.reason,exitSource:t.executionSource,
    savedStopAtExit:t.savedStopAtExit,savedTargetAtExit:t.savedTargetAtExit,
    entryAt:t.entryTime,entryPrice:t.entryPrice,exitPrice:t.exitPrice,qty:t.qty,entryFee:t.entryFee??null,exitFee:t.exitFee??null,
    plannedStopLossAtEntryUSDT:t.plannedStopLossAtEntryUSDT,riskBudgetUSDT:t.riskBudgetUSDT,riskBudgetBreachedAtExit:t.riskBudgetBreachedAtExit,
    entrySpreadBps:t.entrySpreadBps,exitSpreadBps:t.exitSpreadBps
   })))
   .sort((a,b)=>Date.parse(b.exitAt)-Date.parse(a.exitAt)).slice(0,8);
  summary.savedV4ClosedPerformance={
   forwardSavedOnly:true,olderLedgersExcluded:true,
   closed:attribution.retainedClosedCount,
   realizedNetUSDT:auditSnapshot.allCoinIndependentRealizedNetUSDT,
   sampleQualifiedForProfitClaims:attribution.sampleQualifiedForProfitClaims,
   invalidExitCount:attribution.invalidCount,
   unknownPolicyCount:attribution.unknownPolicyCount,
   byPolicy,recentExits,
   riskNormalized:attribution.riskNormalized,
   sweepShortQualityShadow:auditSnapshot.sweepShortQualityShadow,
   exitEvidenceBreakdown:attribution.exitEvidenceBreakdown
  };
  // These are QUOTE ATTEMPTS, not counts of distinct missed trades.
  // The counters reset on every engine restart.
  const reasons={};
  for(const c of Object.values(funnel.coins))
   for(const [reason,count]of Object.entries(c.quoteDenials??{}))
    reasons[reason]=(reasons[reason]??0)+count;
  summary.quoteAdmissionDenialsSinceRestart=
   Object.fromEntries(Object.entries(reasons)
    .sort((a,b)=>b[1]-a[1]).slice(0,8));
  summary.portfolioOverlapResearch=auditSnapshot.portfolioOverlapResearch;
  summary.lossDefense=activeV4Paper.lossDefense();
  console.log("ACTIVE_V4_PAPER_SCAN "+JSON.stringify(summary));
  return summary;
 }finally{activeV4ScanBusy=false;}
}

async function scanV4TenSecondResearch(){
 if(!activeV4Paper||!PAPER_SPOT_QUOTE_OBSERVER)return null;
 const now=Date.now();
 let evaluated=0,newLong=0,newShort=0,oneMinuteCreated=0,oneMinutePausedCandidates=0;
 for(const coin of ACTIVE_V4_COINS){
  const contextBars=v4TenSecondContextBars.get(coin);
  if(!contextBars)continue;
  const micro=quoteObserver.footprint.tenSecondBars(coin,now);
  const last=micro.bars?.at(-1);
  if(!last||v4TenSecondLastScanned.get(coin)===last.time)continue;
  v4TenSecondLastScanned.set(coin,last.time);
  const evaluatedAt=Date.now();
  const quote=quoteObserver.quotes.get(coin);
  const decision=v4TenSecondDecision({contextBars,microBars:micro.bars,quote,now:evaluatedAt});
  evaluated++;v4TenSecondResearchState.barsScanned++;
  const row={...decision,coin,checkedAt:new Date(now).toISOString(),
    completed10sBarAt:new Date(last.closeAt).toISOString(),
    source:"BINANCE_SPOT_AGGTRADE_LOCAL_10S"};
  v4TenSecondResearchState.latestByCoin[coin]=row;
  if(decision.side===1){newLong++;v4TenSecondResearchState.longSignals++;}
  if(decision.side===-1){newShort++;v4TenSecondResearchState.shortSignals++;}
  if(decision.side!==0){
   console.log("V4_10S_SHADOW_SIGNAL "+JSON.stringify(row));
   if(v4TenSecondPaper){
    const paperResult=await v4TenSecondPaper.processDecision(
      coin,decision,quote,contextBars,evaluatedAt);
    if(paperResult?.created)
     console.log("V4_10S_PAPER_ENTRY "+JSON.stringify({
      coin,side:paperResult.position.sideName,policy:paperResult.position.policy,
      entry:paperResult.position.entry,qty:paperResult.position.qty,
      stop:paperResult.position.stop,target:paperResult.position.target,
      stressedNetR:paperResult.position.stressedNetR,
      riskBudgetUSDT:paperResult.position.riskBudgetUSDT,
      separateFromActiveV4:true,paperOnly:true,realOrders:false
     }));
    else if(paperResult?.reason&&paperResult.reason!=="DUPLICATE_OR_INVALID_SIGNAL_BAR")
     console.log("V4_10S_PAPER_REJECT "+JSON.stringify({
      coin,side:decision.side,policy:decision.policy,reason:paperResult.reason,
      details:paperResult,paperOnly:true,realOrders:false
     }));
   }
  }
  const oneMinuteDecision=v4OneMinutePullbackDecision({contextBars,microBars:micro.bars,quote,now:evaluatedAt});
  const oneMinuteRow={...oneMinuteDecision,coin,checkedAt:new Date(evaluatedAt).toISOString(),completed10sBarAt:new Date(last.closeAt).toISOString(),source:"BINANCE_SPOT_AGGTRADE_1M_FROM_6X10S"};
  v4OneMinutePullbackResearchState.latestByCoin[coin]=oneMinuteRow;
  v4OneMinutePullbackResearchState.barsScanned++;
  if(oneMinuteDecision.side===1)v4OneMinutePullbackResearchState.longSignals++;
  if(oneMinuteDecision.side===-1)v4OneMinutePullbackResearchState.shortSignals++;
  if(oneMinuteDecision.side!==0){
   console.log("V4_1M_PULLBACK_SIGNAL "+JSON.stringify(oneMinuteRow));
   if(v4OneMinutePullbackPaper&&process.env.V4_1M_ALLOW_NEW_ENTRIES!=="true"){
    oneMinutePausedCandidates++;
    console.log("V4_1M_PULLBACK_ENTRY_PAUSED "+JSON.stringify({coin,side:oneMinuteDecision.side,reason:"NEGATIVE_FORWARD_EXPECTANCY_REVIEW",paperOnly:true,realOrders:false}));
   }
   if(v4OneMinutePullbackPaper&&process.env.V4_1M_ALLOW_NEW_ENTRIES==="true"){
    const paperResult=await v4OneMinutePullbackPaper.processDecision(coin,oneMinuteDecision,quote,contextBars,evaluatedAt);
    if(paperResult?.created)oneMinuteCreated++;
    if(paperResult?.created)console.log("V4_1M_PULLBACK_PAPER_ENTRY "+JSON.stringify({coin,side:paperResult.position.sideName,policy:paperResult.position.policy,entry:paperResult.position.entry,qty:paperResult.position.qty,stop:paperResult.position.stop,target:paperResult.position.target,stressedNetR:paperResult.position.stressedNetR,riskBudgetUSDT:paperResult.position.riskBudgetUSDT,entryRevision:paperResult.position.entryRevision,dataIntegrityRevision:paperResult.position.dataIntegrityRevision??null,triggerAgeMs:paperResult.position.triggerAgeMs??null,contextContiguousBars:paperResult.position.contextContiguousBars??null,entryChaseR:paperResult.position.entryChaseR,contextAt:paperResult.position.contextAt,setupBarAt:paperResult.position.setupBarAt,separateFromActiveV4:true,separateFromPaused10sLedger:true,paperOnly:true,realOrders:false}));
    else if(paperResult?.reason&&paperResult.reason!=="DUPLICATE_OR_INVALID_SIGNAL_BAR")console.log("V4_1M_PULLBACK_PAPER_REJECT "+JSON.stringify({coin,side:oneMinuteDecision.side,policy:oneMinuteDecision.policy,reason:paperResult.reason,details:paperResult,paperOnly:true,realOrders:false}));
   }
  }
 }
 v4TenSecondResearchState.asOf=new Date(now).toISOString();
 v4OneMinutePullbackResearchState.asOf=new Date(now).toISOString();
 v4OneMinutePullbackResearchState.marketsWithContext=v4TenSecondContextBars.size;
 if(evaluated){
  const paper=v4TenSecondPaper?.snapshot(Date.now(),quoteObserver.quotes)??null;
  console.log("V4_10S_RESEARCH_SCAN "+JSON.stringify({
   asOf:v4TenSecondResearchState.asOf,evaluated,
   totalBarsScanned:v4TenSecondResearchState.barsScanned,
   newLong,newShort,totalLongSignals:v4TenSecondResearchState.longSignals,
   totalShortSignals:v4TenSecondResearchState.shortSignals,
   marketsWithContext:v4TenSecondContextBars.size,
   separatePaperLedgerEnabled:!!v4TenSecondPaper,
   paperEntries:paper?.entries??0,paperOpen:paper?.openCount??0,
   paperClosed:paper?.exits??0,paperRealizedNetUSDT:paper?.realizedNetUSDT??0,
   entriesCreated:false,ledgerModified:false,realOrders:false
  }));
  const fastPaper=v4OneMinutePullbackPaper?.snapshot(Date.now(),quoteObserver.quotes)??null;
  console.log("V4_1M_PULLBACK_SCAN "+JSON.stringify({asOf:v4OneMinutePullbackResearchState.asOf,evaluated,marketsWithContext:v4OneMinutePullbackResearchState.marketsWithContext,barsScanned:v4OneMinutePullbackResearchState.barsScanned,longSignals:v4OneMinutePullbackResearchState.longSignals,shortSignals:v4OneMinutePullbackResearchState.shortSignals,paperEntries:fastPaper?.entries??0,paperOpen:fastPaper?.openCount??0,paperClosed:fastPaper?.exits??0,paperRealizedNetUSDT:fastPaper?.realizedNetUSDT??0,entriesCreated:oneMinuteCreated>0,entriesCreatedCount:oneMinuteCreated,entryAdmissionEnabled:!!v4OneMinutePullbackPaper&&process.env.V4_1M_ALLOW_NEW_ENTRIES==="true",entryPausedCandidateCount:oneMinutePausedCandidates,activeV4LedgerModified:false,realOrders:false}));
 }
 return v4TenSecondResearchSnapshot(v4TenSecondResearchState);
}

async function scanAllEnabled(update){
  const summary={total:0,updated:0,fetched:0,upToDate:0,errors:[]};
  for(const coin of COINS.filter(c=>!NON_BINANCE.has(c)&&c!=="NIGHT"&&c!=="SUI")){
    const p=store.snapshot().coins[coin];if(!p.enabled)continue;
    if(V4_CUTOVER&&!store.snapshot().paper?.[coin]?.position)continue;
    update(`Scanning ${coin} on closed ${p.timeframe} candles`);
    summary.total++;
    try{
      const previous=store.snapshot().paper[coin]??null;
      if(legacySui(coin)&&!previous?.position){
        // Old SUI original stays stored for history only; canary scans below.
        summary.upToDate++;summary.updated++;continue;
      }
      if(previous && !hasUnprocessedClosedBar(previous.lastProcessedTime,p.timeframe)){
        summary.upToDate++;summary.updated++;continue;
      }
      const interval={"15m":15,"30m":30,"1h":60,"4h":240}[p.timeframe];
      const missed=previous?.lastProcessedTime===undefined||previous?.lastProcessedTime===null?0:
        Math.ceil((Date.now()-previous.lastProcessedTime)/(interval*60000));
      if(missed>5900)throw Error("More than 5900 missed candles; ledger preserved");
      const bars=await fetchCandles(coin,p.timeframe,Math.max(500,Math.min(6000,missed+110)),{noCache:true});
      const result=await store.update(s=>{
        const liveProfile=s.coins[coin],liveBook=s.paper[coin]??null;
        if(liveProfile?.timeframe!==p.timeframe)throw Error("Profile changed during scan; original ledger retained");
        if(liveBook && !hasUnprocessedClosedBar(liveBook.lastProcessedTime,p.timeframe))
          return {book:liveBook,newCandles:0,skipped:true};
        const exitOnly=legacySui(coin)||V4_CUTOVER;
        if(exitOnly&&!liveBook?.position)
          return {book:liveBook,newCandles:0,skipped:true};
        // Keep ORIGINAL configured signals untouched. V3 has a separate ledger.
        const next=advancePaper(liveBook,bars,liveProfile,DEFAULT_COSTS,{
          quoteDrivenEntries:PAPER_SPOT_QUOTE_ENTRIES,
          ...(exitOnly?{signals:bars.map(()=>0)}:{})});
        s.paper[coin]=next.book;return {...next,skipped:false};
      });
      if(result.skipped)summary.upToDate++;
      else summary.fetched++;
      summary.updated++;
    }catch(err){summary.errors.push({coin,reason:err.message});}
  }
  console.log(`Paper scan complete: ${summary.updated}/${summary.total} ledgers; ${summary.errors.length} errors; fetched=${summary.fetched}; upToDate=${summary.upToDate}`);
  const gates=pendingEntryGates(store.state);
  if(gates.length)console.log("PAPER_ENTRY_GATES "+JSON.stringify({count:gates.length,signals:gates}));
  const challenger=FORWARD_CHALLENGERS?await scanAllChallengers(update):null;
  const suiCandidate=await scanSuiFactorCanary(update);
  const nightCandidate=await scanNightPaper(update);
  const strictShortCandidate=await scanShortRegimePaper(update);
  const selectiveV3Candidate=await scanSelectiveV3Paper(update);
  const newActiveV4=await scanActiveV4Paper(update);
  const v4Frequency=await scanV4FrequencyChallenger(update);
  const v4ShortFrequency=await scanV4ShortFrequencyChallenger(update);
  return {summary,challenger,suiCandidate,nightCandidate,strictShortCandidate,
    selectiveV3Candidate,newActiveV4,v4Frequency,v4ShortFrequency,
    warning:"Separate paper research cannot modify Original, active V4 or live orders."};
}

function scheduleAutoScan(){
  if([...jobs.values()].some(x=>x.status==="RUNNING")){
    console.log("Automatic paper scan deferred: another job is still running");return;
  }
  try{spawnJob("SCHEDULED_PAPER_SCAN",scanAllEnabled);}catch(e){console.error("Automatic scan not started:",e.message);}
}

function scheduleInitialBootstrap(){
  if(!AUTO_RESEARCH_ONCE&&!AUTO_PAPER_SCAN)return;
  try{
    spawnJob("INITIAL_RESEARCH_AND_PAPER",async update=>{
      const summary={researched:0,failed:[],paper:null};
      if(AUTO_RESEARCH_ONCE){
        const missing=COINS.filter(c=>!NON_BINANCE.has(c)&&c!=="NIGHT"&&!store.snapshot().research[c]);
        for(const coin of missing){
          update(`Initial historical audit: ${coin} (${summary.researched+1}/${missing.length})`);
          try{await researchCoin(coin,60,update);summary.researched++;}
          catch(err){summary.failed.push({coin,error:err.message});}
        }
      }
      if(AUTO_PAPER_SCAN)summary.paper=(await scanAllEnabled(update)).summary;
      console.log(`Initial bootstrap finished: ${summary.researched} researched; paper=${summary.paper?.updated??0}`);
      return {summary,warning:"Historical candidates are not auto-applied. All execution remains simulated."};
    });
  }catch(e){console.error("Bootstrap not started:",e.message);}
}

// Research cache only; NEVER stores paper fills, open positions or new profiles.
const originalExitComparisonCache=new Map();
const server=http.createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,"http://localhost");
    if(url.pathname==="/health"&&req.method==="GET")return json(res,200,{ok:true,version:"0.3.0",paperOnly:true,
      autoPaperScan:AUTO_PAPER_SCAN,autoResearchOnce:AUTO_RESEARCH_ONCE,
      scanIntervalMinutes:SCAN_INTERVAL_MINUTES,executionModel:"CLOSED_CANDLE_SIGNALS_PLUS_OBSERVED_SPOT_QUOTES",
      spotQuoteObserverEnabled:PAPER_SPOT_QUOTE_OBSERVER,
      spotPaperIntrabarExitEnabled:PAPER_SPOT_INTRABAR_EXIT,
      spotPaperQuoteEntriesEnabled:PAPER_SPOT_QUOTE_ENTRIES,
      independentForwardChallengersEnabled:FORWARD_CHALLENGERS,
      independentShortRegimePaperEnabled:!!shortRegimePaper&&!V4_CUTOVER,
      activeStrategy:V4_CUTOVER?"V4_REGIME_PULLBACK_SWEEP_30M":"LEGACY_RESEARCH",
      oldRecordsVisible:!V4_CUTOVER,oldStrategiesNewEntryAllowed:!V4_CUTOVER,
      archiveVerified:v4Archive?.archiveReady===true,
      dailyMacro:dailyMacro?{asOf:dailyMacro.asOf,yieldStatus:dailyMacro.yieldDaily.status,dollarStatus:dailyMacro.dollar.status,intradaySynchronized:false}:null,
      derivativeContext:derivativeContext?(()=>{const r=derivativeContext.report();return {mode:r.mode,asOf:r.asOf,symbols:r.symbols,current:r.current,with15m:r.with15m,error:r.error,realOrders:false};})():{enabled:false,initError:derivativeContextInitError},
      expansionResearch:expansionObserver?(()=>{const r=expansionObserver.report();return {mode:r.mode,asOf:r.asOf,additionalCoins:r.additionalCoins,profiles:r.profiles,current:r.current,errors:r.errors,signals:r.signals,realOrders:false,paperEntriesCreated:false};})():{enabled:false,initError:expansionInitError},
      v4Telegram:v4Telegram?.health()??{
       configured:false,paired:false,ready:false,paperOnly:true,ordersEnabled:false},
       v4FrequencyChallenger:v4FrequencyChallenger?(()=>{
        const r=v4FrequencyChallenger.snapshot(Date.now(),quoteObserver.quotes,DEFAULT_COSTS);
        const processed=r.coins.map(x=>x.lastProcessedAt).filter(Boolean).sort();
        return {id:r.id,enabled:true,asOf:r.asOf,startedAt:r.startedAt,
         markets:r.markets,initialized:r.initialized,lastProcessedAt:processed.at(-1)??null,
         pendingSignals:r.pendingSignals,openPositions:r.openPositions,
         entries:r.entries,closedTrades:r.closedTrades,realizedNetUSDT:r.realizedNetUSDT,
         scanErrorCount:Object.keys(v4FrequencyChallenger.errors).length,
         entriesEnabled:r.entriesEnabled,entryPaused:r.entryPaused,
         existingPositionsContinueToExit:r.existingPositionsContinueToExit,
         risk:r.risk,forwardOnly:true,historyImported:false,autoPromotion:false,
         paperOnly:true,realOrders:false,profitabilityProven:false};
       })():{enabled:false,initError:v4FrequencyChallengerInitError,
         paperOnly:true,realOrders:false},
       v4ShortFrequencyChallenger:v4ShortFrequencyChallenger?(()=>{
        const r=v4ShortFrequencyChallenger.snapshot(Date.now(),quoteObserver.quotes,DEFAULT_COSTS);
        const processed=r.coins.map(x=>x.lastProcessedAt).filter(Boolean).sort();
        return {id:r.id,enabled:true,asOf:r.asOf,startedAt:r.startedAt,
         markets:r.markets,initialized:r.initialized,lastProcessedAt:processed.at(-1)??null,
         pendingSignals:r.pendingSignals,openPositions:r.openPositions,
         entries:r.entries,closedTrades:r.closedTrades,realizedNetUSDT:r.realizedNetUSDT,
         scanErrorCount:Object.keys(v4ShortFrequencyChallenger.errors).length,
         entriesEnabled:r.entriesEnabled,entryPaused:r.entryPaused,
         existingPositionsContinueToExit:r.existingPositionsContinueToExit,
         risk:r.risk,forwardOnly:true,historyImported:false,autoPromotion:false,
         paperOnly:true,realOrders:false,profitabilityProven:false};
       })():{enabled:false,initError:v4ShortFrequencyChallengerInitError,
         paperOnly:true,realOrders:false},
       bitgetGoldQuoteHealth:bitgetGoldPaper?(()=>{
        const r=bitgetGoldPaper.report();
        return {...goldQuoteStats,stream:goldStream.health(),quoteFresh:r.quoteFresh,
         quoteAt:r.quoteAt,lastBarAt:Number.isSafeInteger(r.lastBar)?
          new Date(r.lastBar).toISOString():null,open:!!r.position,
         closed:r.trades.length,realOrders:false};
       })():{enabled:false,initError:bitgetGoldInitError,realOrders:false},
       v4UniverseExpansion:activeV4Paper?{
        id:ACTIVE_V4_UNIVERSE_EXPANSION_ID,activeMarkets:ACTIVE_V4_COINS.length,
        quoteFallback:{source:"BINANCE_SPOT_BOOKTICKER_REST",enabled:true,updatedAt:v4SpotQuoteFallbackUpdatedAt,lastError:v4SpotQuoteFallbackError,busy:v4SpotQuoteFallbackBusy,requests:v4SpotQuoteFallbackRequests,accepted:v4SpotQuoteFallbackAccepted,roundTripMs:v4SpotQuoteFallbackRoundTripMs,pausedUntil:v4SpotQuoteFallbackPausedUntil>Date.now()?new Date(v4SpotQuoteFallbackPausedUntil).toISOString():null},
        addedCoins:ACTIVE_V4_EXPANSION_COINS.map(coin=>{
         const q=quoteObserver.quotes.get(coin),now=Date.now();
         return {
         coin,initialized:!!activeV4Paper.state.books[coin],
         lastProcessedAt:activeV4Paper.state.books[coin]?.lastProcessedTime!=null?new Date(activeV4Paper.state.books[coin].lastProcessedTime).toISOString():null,
         open:!!activeV4Paper.state.books[coin]?.position,
         closed:activeV4Paper.state.books[coin]?.trades?.filter(t=>t.universeExpansion?.id===ACTIVE_V4_UNIVERSE_EXPANSION_ID).length??0,
         quoteFresh:!!(q&&now>=q.receivedAt&&now-q.receivedAt<=1500),quoteAgeMs:q?now-q.receivedAt:null,
         quoteSource:q?.source??null,bid:q&&now-q.receivedAt<=1500?q.bid:null,ask:q&&now-q.receivedAt<=1500?q.ask:null
        };}),
        forwardOnly:true,newBooksInitiallyEmpty:true,existingPositionsUnchanged:true,
        historyImported:false,paperOnly:true,realOrders:false,autoPromotion:false
       }:null,
      v4SweepShortQualityShadow:activeV4Paper?.sweepShortQualityShadowReport?.()??null,
      spotLeverageFlowExitShadow:spotLeverageFlowExitShadow?.snapshot?.()??{
       enabled:false,initError:spotLeverageFlowExitShadowInitError,paperOnly:true,realOrders:false},
      metalsDirect:{enabled:METALS_DIRECT_ENABLED,asOf:metalsDirect?.asOf??null,
       states:metalsDirect?.rows?.map(x=>({symbol:x.symbol,state:x.state,error:x.error??null}))??[],
       readOnly:true,realOrders:false},
      bitgetMetals:{enabled:METALS_DIRECT_ENABLED,asOf:bitgetMetals?.asOf??null,
       venue:"BITGET",states:bitgetMetals?.rows?.map(x=>({symbol:x.symbol,state:x.state,error:x.error??null}))??[],
       paperEntriesEnabled:false,realOrders:false},
      bitgetGoldPaper:bitgetGoldPaper?(()=>{const r=bitgetGoldPaper.report(),decisionCounts={};
       for(const d of r.decisions??[])decisionCounts[d.reason]=(decisionCounts[d.reason]??0)+1;
       return {enabled:r.enabled,quoteFresh:r.quoteFresh,signals:r.signals,
        open:!!r.position,closed:r.trades.length,realizedPnl:r.realizedPnl,
        lastBarAt:Number.isSafeInteger(r.lastBar)?new Date(r.lastBar).toISOString():null,
        lastDecision:r.decisions.at(-1)??null,recentDecisionCounts:decisionCounts,
        paperOnly:true,realOrders:false};})():
       {enabled:false,initError:bitgetGoldInitError,paperOnly:true,realOrders:false},
      bitgetGoldH1Paper:bitgetGoldH1?(()=>{const r=bitgetGoldH1.report();return {enabled:r.enabled,engine:r.engine,timeframe:r.timeframe,
       quoteFresh:r.quoteFresh,instrumentReady:r.instrumentReady,signals:r.signals,open:!!r.position,closed:r.trades.length,realizedPnl:r.realizedPnl,
       lastBarAt:Number.isSafeInteger(r.lastBar)?new Date(r.lastBar).toISOString():null,lastDecision:r.decisions.at(-1)??null,
       candleError:r.candleError,observerError:r.observerError,researchOnly:true,qualified:false,autoPromotion:false,paperOnly:true,realOrders:false};})():
       {enabled:false,initError:bitgetGoldH1InitError,researchOnly:true,qualified:false,paperOnly:true,realOrders:false},
      blockedOutcomeAudit:blockedOutcomeAudit?{asOf:blockedOutcomeAudit.asOf,counts:blockedOutcomeAudit.counts,
       hypothetical:true,automaticPromotion:false}:null,
      metalsArchive:{enabled:METALS_DIRECT_ENABLED,busy:metalsArchiveBusy,
       asOf:metalsArchive?.asOf??null,rows:metalsArchive?.rows??[],
       historicalOnly:true,liveFeed:false,realOrders:false},
      v4Coverage:activeV4Paper?candleCoverage(ACTIVE_V4_COINS,activeV4Paper.state.books,
       "30m",Date.now(),quoteObserver.quotes):null,
      v5Coverage:v5Shadow?candleCoverage(V5_FORWARD_COINS,v5Shadow.state.books,
       "1h",Date.now(),quoteObserver.quotes,v5Shadow.errors):null,
      v5Shadow:{enabled:!!v5Shadow,requested:V5_SHADOW_ENABLED,
       initError:v5ShadowInitError,markets:V5_FORWARD_COINS.length,
       researchOnly:true,realOrders:false},
      goldSweepForwardPaper:{
       enabled:goldForward.running&&!goldForward.disabled,
       historyReady:goldForward.bars.length>=80,
       quoteFresh:!!goldForward.freshQuote(),
       source:"BINANCE_XAU_FUTURES",realOrders:false
      }});
    if((url.pathname==="/leverage-pro"||url.pathname==="/high-conviction-leverage")&&req.method==="GET"){
      const html=await readFile(join(ROOT,"public","high-conviction-leverage.html"));
      res.writeHead(200,{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store",
        "Content-Security-Policy":"default-src 'self'; script-src 'self'; style-src 'self'; style-src-elem 'self'; style-src-attr 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'",
        "X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"});
      return res.end(html);
    }
    if((url.pathname==="/leverage"||url.pathname==="/leverage-trading")&&req.method==="GET"){
      const html=await readFile(join(ROOT,"public","leverage.html"));
      res.writeHead(200,{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store",
        "Content-Security-Policy":"default-src 'self'; script-src 'self'; style-src 'self'; style-src-elem 'self'; style-src-attr 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'",
        "X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"});
      return res.end(html);
    }
    if(url.pathname==="/"&&req.method==="GET"){
      const html=await readFile(join(ROOT,"public",V4_CUTOVER?"active-v4.html":"index.html"));
      res.writeHead(200,{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","Content-Security-Policy":"default-src 'self'; script-src 'self'; style-src 'self'; style-src-elem 'self' 'sha256-3pRED1tOXas1FXFoPb9TGCjmYe9XQsmO9OV23khV2nY='; style-src-attr 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"});
      return res.end(html);
    }
    if(["/app.js","/coin-ledger.js","/style.css","/trading-chart.js","/vendor/lightweight-charts.js","/active-v4.js","/active-v4.css","/futures-leverage-lab.js","/leverage.js","/leverage-analytics.js","/leverage.css","/high-conviction-leverage.js","/high-conviction-leverage.css"].includes(url.pathname)&&req.method==="GET"){
      let asset;
      if(url.pathname==="/vendor/lightweight-charts.js"){
        // Self-hosted chart bundle. Nixpacks/build providers do not always run
        // package postinstall; fall back to the exact locally installed npm asset.
        try{asset=await readFile(join(ROOT,"public","vendor","lightweight-charts.js"));}
        catch(err){
          if(err.code!=="ENOENT")throw err;
          asset=await readFile(join(ROOT,"node_modules","lightweight-charts","dist",
            "lightweight-charts.standalone.production.js"));
        }
      }else asset=await readFile(join(ROOT,"public",url.pathname.slice(1)));
      res.writeHead(200,{"Content-Type":url.pathname.endsWith(".js")?"text/javascript; charset=utf-8":"text/css; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"});
      return res.end(asset);
    }
    if(!url.pathname.startsWith("/api/"))return json(res,404,{error:"Not found"});
    if(!authorized(req))return json(res,401,{error:"Authorization required: enter ADMIN_TOKEN in dashboard"});
    // Protected active V4-only API. It never includes archived records,
    // any Original/Challenger trade or any historical backtest fill.
    if(req.method==="GET"&&url.pathname==="/api/paper/v4/high-conviction-leverage"){
      if(!activeV4Paper||!v4HighConvictionWallet)
        return json(res,503,{error:"V4 high-conviction paper wallet is unavailable",
          initError:v4HighConvictionWalletInitError});
      await syncSpotLeverageOverlay();
      const now=Date.now();
      const wallet=v4HighConvictionWallet.snapshot({quotes:quoteObserver.quotes,now});
      if(wallet.mode!=="V4_HIGH_CONVICTION_LEVERAGE_WALLET"||
        wallet.executionMode!=="PAPER_ONLY"||wallet.paperOnly!==true||
        wallet.realOrders!==false||wallet.liveExecutionEnabled!==false||
        wallet.spotOnly!==true||wallet.calibratedWinProbability!==false||
        !Array.isArray(wallet.positions)||!Array.isArray(wallet.closed)||!Array.isArray(wallet.denied))
        return json(res,503,{error:"High-conviction wallet paper-only validation failed"});
      return json(res,200,{mode:"V4_HIGH_CONVICTION_LEVERAGE_PAGE",
        asOf:wallet.asOf,executionMode:"PAPER_ONLY",paperOnly:true,
        realOrders:false,liveExecutionEnabled:false,futuresDataUsed:false,wallet});
    }
    if(req.method==="GET"&&url.pathname==="/api/paper/v4/leverage"){
      if(!activeV4Paper||!v8Paper||!spotLeverageOverlay)
        return json(res,503,{error:"V4/V8 Spot leverage overlay is unavailable",
          initError:spotLeverageOverlayInitError,v8InitError});
      await syncSpotLeverageOverlay();
      const now=Date.now();
      const leverage=spotLeverageOverlay.snapshot({quotes:quoteObserver.quotes,now});
      const footprint=quoteObserver.footprint.report(now,quoteObserver.quotes);
      const v8LeverageChallengerSnapshot=v8LeverageChallenger?
       v8LeverageChallenger.snapshot({quotes:quoteObserver.quotes,now}):{
        mode:"V8_SPOT_STRUCTURE_LEVERAGE_CHALLENGER",enabled:false,active:false,
        sourceEngine:"V8",separateFromV4:true,separateFromExistingLeverageOverlay:true,
        historyImported:false,autoPromoted:false,provenProfitable:false,
        executionMode:"PAPER_ONLY",paperOnly:true,realOrders:false,
        spotDataOnly:true,futuresDataUsed:false,liveExecutionEnabled:false,
        open:0,positions:[],pending:[],denied:[],closedCount:0,closed:[],
        stats:{count:0,wins:0,losses:0,winRatePct:null,netUSDT:0,profitFactor:null},
        note:"Challenger unavailable: "+String(v8LeverageChallengerInitError??"not initialized")
       };
      if(leverage.mode!=="ACTIVE_SPOT_PRICE_LEVERAGE_OVERLAY"||
        leverage.paperOnly!==true||leverage.realOrders!==false||
        leverage.futuresDataUsed!==false||leverage.spotDataOnly!==true)
        return json(res,503,{error:"Spot-only leverage snapshot failed safety validation"});
      if(footprint.mode!=="BINANCE_SPOT_AGGTRADE_FOOTPRINT_SHADOW"||
        footprint.spotOnly!==true||footprint.futuresDataUsed!==false||
        footprint.canCreateTrades!==false||footprint.canModifyLedgers!==false)
        return json(res,503,{error:"Spot footprint shadow failed safety validation"});
      if(v8LeverageChallengerSnapshot.mode!=="V8_SPOT_STRUCTURE_LEVERAGE_CHALLENGER"||
          v8LeverageChallengerSnapshot.paperOnly!==true||v8LeverageChallengerSnapshot.realOrders!==false||
          v8LeverageChallengerSnapshot.futuresDataUsed!==false||
          !Array.isArray(v8LeverageChallengerSnapshot.positions)||
          !Array.isArray(v8LeverageChallengerSnapshot.pending)||
          !Array.isArray(v8LeverageChallengerSnapshot.closed))
        return json(res,503,{error:"V8 leverage challenger failed paper-only safety validation"});
      return json(res,200,{
        mode:"ACTIVE_SPOT_LEVERAGE_TRADING_PAGE",
        asOf:leverage.asOf,executionMode:"PAPER_ONLY",liveExecutionEnabled:false,
        paperOnly:true,realOrders:false,futuresDataUsed:false,
        engines:["V4","V8"],leverage,footprint,v8LeverageChallenger:v8LeverageChallengerSnapshot
      });
    }
    if(req.method==="GET"&&url.pathname==="/api/paper/v4/overview"){
      if(!activeV4Paper)return json(res,503,{error:"New V4 ledger unavailable"});
      await syncSpotLeverageOverlay();
      return json(res,200,{...activeV4Paper.snapshot(Date.now(),
        quoteObserver.quotes,DEFAULT_COSTS),
        v4FrequencyChallenger:v4FrequencyChallenger?.snapshot(Date.now(),
          quoteObserver.quotes,DEFAULT_COSTS)??{enabled:false,error:v4FrequencyChallengerInitError},
        v4FrequencyChallengerInitError,
        spotQuoteCoverage:(()=>{
          const q=quoteObserver.report();
          return {markets:q.markets,strictFresh:q.marketsStrictFresh,
            staleForExecution:q.staleForExecution,
            websocketValidCount:q.websocketValidCount,restValidCount:q.restValidCount,
            restFallback:{enabled:!!activeV4Paper,requests:v4SpotQuoteFallbackRequests,
              accepted:v4SpotQuoteFallbackAccepted,roundTripMs:v4SpotQuoteFallbackRoundTripMs,
              lastUpdatedAt:v4SpotQuoteFallbackUpdatedAt,
              pausedUntil:v4SpotQuoteFallbackPausedUntil>Date.now()?
                new Date(v4SpotQuoteFallbackPausedUntil).toISOString():null,
              lastError:v4SpotQuoteFallbackError}};
        })(),
        v4TenSecondResearch:v4TenSecondResearchSnapshot(v4TenSecondResearchState),
        v4TenSecondPaper:v4TenSecondPaper?.snapshot(Date.now(),quoteObserver.quotes)??{enabled:false,initError:v4TenSecondPaperInitError,paperOnly:true,realOrders:false},
        v4OneMinutePullbackResearch:v4OneMinutePullbackResearchSnapshot(v4OneMinutePullbackResearchState),
        v4OneMinutePullbackPaper:v4OneMinutePullbackPaper?.snapshot(Date.now(),quoteObserver.quotes)??{enabled:false,initError:v4OneMinutePullbackPaperInitError,paperOnly:true,realOrders:false},
        telegramNotifications:v4Telegram?.health()??null,
        activeSpotLeverage:spotLeverageOverlay?.snapshot({quotes:quoteObserver.quotes,now:Date.now()})??null,activeSpotLeverageInitError:spotLeverageOverlayInitError,
        v5ForwardResearch:v5Shadow?.snapshot(Date.now(),quoteObserver.quotes)??null,v8ForwardResearch:v8Paper?.snapshot(Date.now(),quoteObserver.quotes)??null,v8InitError,v8aForwardResearch:v8aPaper?.snapshot(Date.now(),quoteObserver.quotes)??null,v8aInitError,v8bForwardResearch:v8bPaper?.snapshot(Date.now(),quoteObserver.quotes)??null,v8bInitError,v9ForwardResearch:v9Paper?.snapshot(Date.now(),quoteObserver.quotes)??null,v9InitError,v10ForwardResearch:v10Paper?.snapshot(Date.now(),quoteObserver.quotes)??null,v10InitError,v11ForwardResearch:v11Paper?.snapshot(Date.now(),quoteObserver.quotes)??null,v11InitError,failedLongPilot:failedLongPilot?.snapshot(Date.now(),quoteObserver.quotes)??null,failedLongInitError,metalsDirectResearch:metalsDirect,
        metalsArchiveResearch:metalsArchive,bitgetMetalsResearch:bitgetMetals,
        matchedExitReview,closedTradeReview,blockedOutcomeResearch:blockedOutcomeAudit,unfilledShortResearch:unfilledShortAudit,expansionResearch:expansionObserver?.report()??null,expansionInitError,v7Research:v7Research?.report()??null,v7InitError,fastResearch:fastResearch?.report()??null,fastResearchInitError,extendedResearch:extendedResearch?.report()??null,extendedResearchInitError,structuralResearch:structuralResearch?.report()??null,structuralResearchInitError,executionResearch:executionResearch?.report()??null,executionResearchInitError,silverQuoteHealth:silverStream.health(),exactExitDepth:exactExitDepth.report(),spotVenueResearch:spotVenueObserver?.report()??null,venueEvidenceInitError,activeCorrelationRisk:correlationReport(),metalsForwardResearch:metalsResearchObserver?.report()??null,bitgetGoldPaper:bitgetGoldPaper?.report()??null,bitgetGoldH1Paper:bitgetGoldH1?.report()??null,bitgetGoldH1InitError,bitgetGoldQuoteHealth:{...goldQuoteStats,stream:goldStream.health()},bitgetGoldInitError,bitgetSilverPaper:bitgetSilverPaper?.report()??null,bitgetSilverInitError,metalsResearchInitError,oiReversalResearch:oiReversalObserver?.health()??null,derivativeContext:derivativeContext?.report()??null,derivativeContextInitError,dailyMacro});
    }
    if(req.method==="GET"&&url.pathname==="/api/paper/v4/frequency-challenger/short"){
      return v4ShortFrequencyChallenger?
        json(res,200,v4ShortFrequencyChallenger.snapshot(Date.now(),quoteObserver.quotes,DEFAULT_COSTS)):
        json(res,503,{enabled:false,error:v4ShortFrequencyChallengerInitError??"Short frequency challenger unavailable"});
    }
    if(req.method==="GET"&&url.pathname==="/api/paper/v4/frequency-challenger"){
      return v4FrequencyChallenger?
        json(res,200,v4FrequencyChallenger.snapshot(Date.now(),quoteObserver.quotes,DEFAULT_COSTS)):
        json(res,503,{enabled:false,error:v4FrequencyChallengerInitError??"Challenger unavailable"});
    }
    if(req.method==="GET"&&url.pathname==="/api/paper/v4/historical-audit"){
      if(!activeV4Paper)return json(res,503,{error:"New V4 ledger unavailable"});
      const file=await readFile(join(ROOT,"public","v4-historical-audit.json"),"utf8");
      const audit=JSON.parse(file);
      if(audit.mode!=="HISTORICAL_V4_RESEARCH_READ_ONLY"||
        audit.provenProfitability!==false||audit.noSavedV4PaperTradesIncluded!==true||
        audit.coins.length!==28)
        return json(res,503,{error:"V4 research audit source failed validation"});
      // Separate, explicitly unqualified V5 alternative research. Never
      // merge its hypothetical historical exits into saved V4 paper PnL.
      const candidate=JSON.parse(await readFile(
        join(ROOT,"public","v5-independent-research-audit.json"),"utf8"));
      if(candidate.mode!=="V5_1H_INDEPENDENT_HISTORICAL_RESEARCH"||
        candidate.coins.length!==28||
        candidate.actualForwardPaperExits!==0||
        candidate.noOlderStrategiesIncluded!==true||
        candidate.provenProfitable!==false||candidate.autoPromoted!==false)
        return json(res,503,{error:"V5 independent research failed source validation"});
      return json(res,200,{...audit,independentV5Research:candidate});
    }
    if(req.method==="GET"&&url.pathname==="/api/paper/active-trade-desk"){
      if(!activeV4Paper)return json(res,503,{error:"Active V4 ledger unavailable"});
      const includeResearch=url.searchParams.get("scope")==="all";
      const desk=activeTradeDesk(allDeskGroups(),quoteObserver.quotes,Date.now(),restQuoteShadow.latest,{includeResearch});
      if(url.searchParams.get("live")==="1"){const {closed,...live}=desk;return json(res,200,{...live,historyIncluded:false});}
      return json(res,200,{...desk,historyIncluded:true});
    }
    if(req.method==="GET"&&url.pathname==="/api/paper/v4/coin-history"){
      if(!activeV4Paper)return json(res,503,{error:"New V4 ledger unavailable"});
      const coin=String(url.searchParams.get("coin")??"").toUpperCase();
      if(!ACTIVE_V4_COINS.includes(coin))
       return json(res,400,{error:"No active V4 Spot strategy for this coin"});
      return json(res,200,activeV4Paper.coinHistory(coin));
    }
    if(req.method==="GET"&&url.pathname==="/api/paper/v4/chart"){
      if(!activeV4Paper)return json(res,503,{error:"New V4 ledger unavailable"});
      const coin=String(url.searchParams.get("coin")??"").toUpperCase(),
        timeframe=String(url.searchParams.get("tf")??"30m"),
        barsCount=Number(url.searchParams.get("bars")??300);
      validateChartQuery(coin,timeframe,barsCount);
      if(!ACTIVE_V4_COINS.includes(coin))
       return json(res,400,{error:"No active V4 Spot strategy for this coin"});
      const rawBefore=url.searchParams.get("before");
      const before=rawBefore===null?null:Number(rawBefore);
      if(rawBefore!==null&&(!Number.isSafeInteger(before)||
        before<Date.UTC(2020,0,1)||before>Date.now()+60000))
        return json(res,400,{error:"Invalid chart history range"});
      const candles=await fetchChartCandles(coin,timeframe,barsCount,
        before===null?{noCache:true}:{endTime:before});
      const market=spotChartProvenance(coin,timeframe,candles,Date.now(),before!==null);
      const raw=chartTradingData(coin,timeframe,candles,
        activeV4Paper.state.books[coin]??null,null,"baseline");
      const rename=v=>({...v,engine:"regime_v4_forward"});
      return json(res,200,{...raw,market,mode:"ACTIVE_V4_ONLY_SAVED_COIN_CHART",
       engine:"regime_v4_forward",activeStrategy:"V4_REGIME_PULLBACK_OR_SWEEP_30M",
       paperOnly:true,liveOrders:false,oldRecordsIncluded:false,
       trades:raw.trades.map(rename),positions:raw.positions.map(rename),
       trailingEvents:raw.trailingEvents.map(rename),
       markers:raw.markers.map(x=>({...rename(x),
        label:x.label.replace(/^O /,"V4 "),
        color:x.kind==="ENTRY"?"#59dcc6":"#ffa37b"})),
       unplacedRecent:raw.unplacedRecent.map(rename),
       warning:"Only actual saved V4 forward paper exits and real Binance candles; older strategy records are archived, never rendered."});
    }
    if(req.method==="GET"&&url.pathname==="/api/paper/notifier-snapshot")
      return json(res,200,buildNotifierSnapshot(visibleBaseline(store.snapshot())));
    if(req.method==="GET"&&url.pathname==="/api/paper/challenger-notifier-snapshot")
      return json(res,200,buildChallengerNotifierSnapshot(visibleChallengers()));
    if(req.method==="GET"&&url.pathname==="/api/research/spot-venue-depth")
      return spotVenueObserver?json(res,200,spotVenueObserver.report()):json(res,503,{error:"Spot venue research unavailable"});
    if(req.method==="GET"&&url.pathname==="/api/research/quote-rest-freshness")
      return json(res,200,restQuoteShadow.report());
    if(req.method==="GET"&&url.pathname==="/api/paper/all-trades")
      return json(res,200,savedTradeHistory(visibleBaseline(),visibleChallengers(),suiCanary,nightPaper));
    if(req.method==="GET"&&url.pathname==="/api/paper/coin-history"){
      const coin=String(url.searchParams.get("coin")??"").toUpperCase();
      if(!COINS.includes(coin))return json(res,400,{error:"Unknown coin"});
      if(NON_BINANCE.has(coin)){
       if(coin!=="XAU"&&coin!=="XAG")
        return json(res,200,{mode:"READ_ONLY_COIN_PAPER_HISTORY",coin,
         source:"NO_VERIFIED_PAPER_PROVIDER",records:0,trades:[],engines:[],
         providerClosedCount:null,historyComplete:null,paperOnly:true,liveOrders:false,
         warning:"No verified paper trade ledger exists for this symbol. A zero count is not a claim that no trading occurred elsewhere."});
       const metals=await fetchMetalsPaperTradeHistory(coin);
       return json(res,200,{...buildCoinHistory(coin,metals.trades,{
         source:metals.source,providerClosedCount:metals.providerClosedCount,
         historyComplete:metals.historyComplete,
         initialCapitalByEngine:{metals_futures_paper:metals.initialCapitalUSDT},
         realizedEquityByEngine:{metals_futures_paper:metals.realizedEquityUSDT}}),
        initialCapitalUSDT:metals.initialCapitalUSDT,
        realizedEquityUSDT:metals.realizedEquityUSDT,
        disclaimer:"Separate Futures research paper ledger; funding/liquidation and broker fills not verified."});
      }
      return json(res,200,coinPaperEvidence(coin));
    }
    if(req.method==="GET"&&url.pathname==="/api/paper/coin-coverage")
      return json(res,200,await allCoinPaperCoverage());
    if(req.method==="GET"&&url.pathname==="/api/paper/sui-strategy-history"){
      const forward=savedTradeHistory(visibleBaseline(),visibleChallengers(),suiCanary)
        .trades.filter(t=>t.coin==="SUI"&&t.engine==="sui_volume_4h");
      let historical=null,historyError=null;
      try{historical=await suiHistoricalBacktest();}
      catch(e){historyError=String(e?.message??e).slice(0,180);}
      return json(res,200,{mode:"READ_ONLY_NEW_SUI_4H_PAPER_AND_HISTORICAL_HISTORY",
        active:suiStrategyRoute(),paperOnly:true,liveOrders:false,
        historicalBacktest:historical,historyError,
        forwardPaper:{tradeCount:forward.length,trades:forward,
          initialCapitalUSDT:1000,
          realizedEquityUSDT:suiCanary?.state?.book?.realizedEquity??1000},
        warning:"Only the new SUI 4h paper and its separately labeled OHLC historical backtest are exposed. Earlier SUI strategy records remain retained internally but are excluded from all user-facing endpoints."});
    }
    if(req.method==="GET"&&url.pathname==="/api/paper/night-strategy-history"){
      const forward=savedTradeHistory(visibleBaseline(),visibleChallengers(),suiCanary,nightPaper)
        .trades.filter(t=>t.coin==="NIGHT"&&t.engine==="night_volume_4h");
      let historical=null,historyError=null;
      try{historical=await nightHistoricalBacktest();}
      catch(e){historyError=String(e?.message??e).slice(0,180);}
      return json(res,200,{mode:"READ_ONLY_NIGHT_4H_EXPERIMENTAL_PAPER_AND_BACKTEST",
        active:nightStrategyRoute(),paperOnly:true,liveOrders:false,approved:false,
        historicalBacktest:historical,historyError,
        forwardPaper:{tradeCount:forward.length,trades:forward,initialCapitalUSDT:1000,
          realizedEquityUSDT:nightPaper?.state?.book?.realizedEquity??1000},
        warning:"NIGHT active volume+ATR model lost TRAIN. Another candidate passed TRAIN but lost HOLDOUT. Backtests never counted as forward fills."});
    }
    if(req.method==="GET"&&url.pathname==="/api/markets/metals")
      return json(res,200,await fetchMetalsStatus(fetch,goldForward.snapshot()));
    if(req.method==="GET"&&url.pathname==="/api/markets/gold-challenger")
      return json(res,200,{...goldForward.snapshot(),ledger:"INDEPENDENT_XAU_FORWARD_PAPER_ONLY"});
    if(req.method==="GET"&&url.pathname==="/api/markets/macro-context"){
      const [macro,yieldDaily,yieldResearch]=await Promise.all([
        readCryptoMarketContext(),readDailyTreasuryYield(),fetchYieldCorrelationEvidence()]);
      return json(res,200,{...macro,us10YearYield:yieldDaily,
        historicalYieldCorrelation:yieldResearch});
    }
    if(req.method==="GET"&&url.pathname==="/api/chart"){
      const coin=String(url.searchParams.get("coin")??"").toUpperCase();
      const timeframe=String(url.searchParams.get("tf")??"5m");
      const engine=String(url.searchParams.get("engine")??"both");
      const bars=Number(url.searchParams.get("bars")??300);
      validateChartQuery(coin,timeframe,bars);
      if(!COINS.includes(coin))return json(res,400,{error:"Unknown coin"});
      if(!["both","baseline","challenger"].includes(engine))
        return json(res,400,{error:"Invalid paper engine"});
      if(NON_BINANCE.has(coin))
        return json(res,200,await fetchMetalsChart(coin,timeframe,engine,fetch,
          coin==="XAU"?goldForward.snapshot():null));
      const beforeRaw=url.searchParams.get("before");
      const before=beforeRaw===null?null:Number(beforeRaw);
      if(beforeRaw!==null&&(!Number.isSafeInteger(before)||
        before<Date.UTC(2020,0,1)||before>Date.now()+60000))
        return json(res,400,{error:"Invalid historical chart window"});
      const priceBars=await fetchChartCandles(coin,timeframe,bars,
        before===null?{}:{endTime:before});
      // Previous SUI engines cannot be selected as active; their closed exits are a read-only archive.
      if((coin==="SUI"||coin==="NIGHT")&&engine!=="both")
        return json(res,409,{error:"Only the independent 4h ACTIVE strategy is selectable; old paper exits are archive-only."});
      const activeSui=coin==="SUI"||coin==="NIGHT";
      const data=chartTradingData(coin,timeframe,priceBars,
        activeSui?null:store.state.paper[coin],
        activeSui?null:challengers.state.coins[coin]?.book,engine);
      const independentSui=coin==="SUI"&&engine==="both"&&suiCanary?.state?.book?
        chartIndependentSuiCanary(coin,timeframe,priceBars,suiCanary.state.book):null;
      const independentNight=coin==="NIGHT"&&nightPaper?.state?.book?
        chartIndependentNightPaper(coin,timeframe,priceBars,nightPaper.state.book):null;
      const v3Book=engine==="both"&&SELECTIVE_V3_COINS.includes(coin)?
        selectiveV3Paper?.state?.books?.[coin]:null;
      const independentV3=v3Book?
        chartIndependentSelectiveV3(coin,timeframe,priceBars,v3Book):null;
      const enabled=coin==="NIGHT"?!!nightPaper:store.state.coins[coin]?.enabled===true;
      return json(res,200,{...data,suiCanary:independentSui,
        nightPaper:independentNight,selectiveV3:independentV3,
        nightStrategyRouting:coin==="NIGHT"?nightStrategyRoute():null,
        suiStrategyRouting:coin==="SUI"?suiStrategyRoute():null,
        paperScannerEnabled:enabled,
        feedStatus:coin==="NIGHT"?"NIGHT_4H_UNQUALIFIED_PAPER_RESEARCH":activeSui?"ACTIVE_SUI_4H_VOLUME_CANARY_PAPER":
          enabled?"ACTIVE_SPOT_CANDLE_PAPER":"OBSERVATION_ONLY_DISABLED_PROFILE",
        warnings:enabled?data.warnings:[...data.warnings,
          "This coin's saved paper profile is disabled; market bars are observation-only and no new paper entries are created."]});
    }
    if(req.method==="GET"&&url.pathname==="/api/paper/live-ticker"){
      const st=visibleBaseline(store.snapshot()),cs=visibleChallengers(),when=Date.now();
      const systemAudit=buildPaperSystemAudit(st,cs,when);
      const paperMarks=paperMarkToMarket(st,cs,quoteObserver.quotes,DEFAULT_COSTS,when);
      const stopGateAudit=auditPaperStopGates(st,cs,quoteObserver.quotes,DEFAULT_COSTS,when);
      return json(res,200,{mode:"PAPER_ONLY_LIVE_SNAPSHOT",liveOrders:false,
        at:new Date(when).toISOString(),
        baselineRealizedNet:Object.values(st.paper??{}).filter(b=>b&&Number.isFinite(b.realizedEquity))
          .reduce((n,b)=>n+b.realizedEquity-(Number.isFinite(b.capital)?b.capital:1000),0),
        paperMarks,systemAudit,stopGateAudit,
        suiFactorCanary:suiCanary?.snapshot(when,quoteObserver.quotes.get("SUI"),DEFAULT_COSTS)??{enabled:false,mode:"INDEPENDENT_SUI_PAPER_CANARY_DISABLED"},
        suiStrategyRouting:suiStrategyRoute(),
        nightFactorPaper:nightPaper?.snapshot(when,quoteObserver.quotes.get("NIGHT"),DEFAULT_COSTS)??{enabled:false},
        nightStrategyRouting:nightStrategyRoute(),
        marketQuotes:spotMarketQuoteSnapshot(quoteObserver.coins,quoteObserver.quotes,when),
        riskRadar:portfolioRiskRadar(systemAudit,paperMarks,stopGateAudit,when),
        originalRiskGuards:originalLossRiskReport(st,when),
        originalPortfolioLossDefense:originalPortfolioLossDefense(st,when),
        originalDirectionalLossDefense:originalDirectionalLossDefense(st,when),
        pendingEntryGates:pendingEntryGates(st,when),
        // Keep the visible opportunity queue fresh on the terminal's fast
        // 4-second paper snapshot, never just the slow full-page refresh.
        originalEntryRanking:originalEntryRanking(when),
        challengerEntryRanking:challengerEntryRanking(when),
        originalEntryGateObservations:originalEntryGateObservations.snapshot(),
        selectiveReversalV3:selectiveV3Paper?.snapshot(when,quoteObserver.quotes,DEFAULT_COSTS)??{enabled:false},
        lossDiagnostics:buildForwardLossDiagnostics(st,cs,when),
        originalPerformanceDrift:originalPerformanceDrift(st),
        shortRegimePaper:shortRegimePaper?.snapshot(st.coins,when)??null,
        shortRegimeHistorical:{mode:"READ_ONLY_SHORT_REGIME_HISTORICAL_CACHE",
          at:new Date(when).toISOString(),results:Object.fromEntries(shortRegimeResearch),
          autoApply:false,liveOrders:false}});
    }
    if(req.method==="GET"&&url.pathname==="/api/paper/unrealized"){
      // Lightweight, authenticated, read-only mark + underlying market quote.
      // The identical receipt timestamp protects the chart against stale marks.
      const when=Date.now();
      return json(res,200,{...paperMarkToMarket(visibleBaseline(),visibleChallengers(),quoteObserver.quotes,DEFAULT_COSTS,when),
        marketQuotes:spotMarketQuoteSnapshot(quoteObserver.coins,quoteObserver.quotes,when)});
    }
    if(req.method==="GET"&&url.pathname==="/api/paper/stop-gates")
      return json(res,200,auditPaperStopGates(visibleBaseline(),visibleChallengers(),quoteObserver.quotes,DEFAULT_COSTS));
    if(req.method==="GET"&&url.pathname==="/api/paper/system-audit")
      return json(res,200,buildPaperSystemAudit(visibleBaseline(),visibleChallengers()));
    if(req.method==="GET"&&url.pathname==="/api/paper/challengers")
      return json(res,200,{enabled:FORWARD_CHALLENGERS,...visibleChallengerSnapshot()});
    if(req.method==="GET"&&url.pathname==="/api/paper/selective-reversal-v3")
      return json(res,200,selectiveV3Paper?.snapshot(Date.now())??{enabled:false});
    if(req.method==="GET"&&url.pathname==="/api/paper/sui-factor-canary")
      return json(res,200,suiCanary?.snapshot(Date.now(),quoteObserver.quotes.get("SUI"),DEFAULT_COSTS)??{enabled:false,mode:"INDEPENDENT_SUI_PAPER_CANARY_DISABLED"});
    if(req.method==="GET"&&url.pathname==="/api/paper/portfolio-observability")
      return json(res,200,paperPortfolioSnapshot(visibleBaseline()));
    if(req.method==="GET"&&url.pathname==="/api/research/btc-intrabar")
      return json(res,200,btcMomentumResearch.snapshot());
    if(req.method==="GET"&&url.pathname==="/api/research/leadlag")
      return json(res,200,leadLagResearch.snapshot());
    if(req.method==="GET"&&url.pathname==="/api/research/shared-entry-execution"){
      const report=sharedEntryExecution?.report(Date.now())??{
        mode:"SHARED_ENTRY_EXECUTION_FORWARD_RESEARCH",enabled:false,
        initError:sharedEntryExecutionInitError??"NOT_INITIALIZED",
        realOrders:false,paperEntriesCreated:false,activeEntryRulesChanged:false};
      return json(res,200,{...report,lastError:sharedEntryLastError,
        binanceDepth:binanceDepthObserver.health(Date.now()),
        bitget:bitgetEntryStream.health(Date.now()),
        sourceEngines:["V4_ACTIVE","V4_FREQ_LONG","V4_FREQ_SHORT","V5",
          "V8","V8A","V8B","V9","V10","V11","SELECTIVE_REVERSAL_V3",
          "FAILED_LONG_PILOT","STRICT_SHORT_REGIME","SUI_4H_VOLUME",
          "NIGHT_4H_VOLUME","XAU_BITGET_GOLD","XAG_BITGET_RELATIVE"],
        realOrders:false,activeEntryRulesChanged:false});
    }
    if(req.method==="GET"&&url.pathname==="/api/spot-quotes")return json(res,200,{...quoteObserver.report(),
      v4RestFallback:{enabled:!!activeV4Paper,busy:v4SpotQuoteFallbackBusy,
        requests:v4SpotQuoteFallbackRequests,accepted:v4SpotQuoteFallbackAccepted,
        lastUpdatedAt:v4SpotQuoteFallbackUpdatedAt,roundTripMs:v4SpotQuoteFallbackRoundTripMs,
        pausedUntil:v4SpotQuoteFallbackPausedUntil>Date.now()?new Date(v4SpotQuoteFallbackPausedUntil).toISOString():null,
        lastError:v4SpotQuoteFallbackError,source:"BINANCE_SPOT_REST_BOOKTICKER",
        exchangeEventTimestampAvailable:false},
      paperIntrabarExit:{enabled:PAPER_SPOT_INTRABAR_EXIT,...spotExitStats},
      paperObservedEntries:{enabled:PAPER_SPOT_QUOTE_ENTRIES,...spotEntryStats},
      note:"Only actual SPOT quote touches trigger synthetic exits; no market order is sent."});
    if(req.method==="GET"&&url.pathname==="/api/status"){
      const st=visibleBaseline(store.snapshot()),cs=visibleChallengers(),when=Date.now();
      const systemAudit=buildPaperSystemAudit(st,cs,when);
      const paperMarks=paperMarkToMarket(st,cs,quoteObserver.quotes,DEFAULT_COSTS,when);
      const stopGateAudit=auditPaperStopGates(st,cs,quoteObserver.quotes,DEFAULT_COSTS,when);
      return json(res,200,{name:"Basit Multi-Coin Lab",mode:"PAPER_ONLY",liveOrderIntegration:false,
        coins:COINS,allowedTimeframes:TIMEFRAMES,exitModes:EXIT_MODES,
        scheduler:{autoPaperScan:AUTO_PAPER_SCAN,autoResearchOnce:AUTO_RESEARCH_ONCE,intervalMinutes:SCAN_INTERVAL_MINUTES},
        forwardSpotPaperExits:{enabled:PAPER_SPOT_INTRABAR_EXIT,...spotExitStats},
        forwardSpotPaperEntries:{enabled:PAPER_SPOT_QUOTE_ENTRIES,...spotEntryStats},
        pendingEntryGates:pendingEntryGates(st),
        originalEntryCapacity:paperEngineAdmission(st.paper),
        originalEntryRanking:originalEntryRanking(when),
        challengerEntryRanking:challengerEntryRanking(when),
        originalEntryGateObservations:originalEntryGateObservations.snapshot(),
        selectiveReversalV3:selectiveV3Paper?.snapshot(when,quoteObserver.quotes,DEFAULT_COSTS)??{enabled:false},
        forwardChallengers:{enabled:FORWARD_CHALLENGERS,...visibleChallengerSnapshot()},
        suiFactorCanary:suiCanary?.snapshot(Date.now(),quoteObserver.quotes.get("SUI"),DEFAULT_COSTS)??{enabled:false,mode:"INDEPENDENT_SUI_PAPER_CANARY_DISABLED"},
        suiStrategyRouting:suiStrategyRoute(),
        nightFactorPaper:nightPaper?.snapshot(when,quoteObserver.quotes.get("NIGHT"),DEFAULT_COSTS)??{enabled:false},
        nightStrategyRouting:nightStrategyRoute(),
        strategyHealth:perCoinStrategyHealth(st,cs,when,
          {suiPrimaryProfile:SUI_CANARY_PROFILE,nightPrimaryProfile:NIGHT_PAPER_PROFILE}),
        signalFrequency:savedSignalFrequencyAudit(st,cs,
          suiCanary?.state?.book,nightPaper?.state?.book,when),
        btcResearchPilot:BTC_PILOT_RESULTS,
        lossDiagnostics:buildForwardLossDiagnostics(st,cs,when),
        originalPerformanceDrift:originalPerformanceDrift(st),
        v4FrequencyResearch:{
          long:v4FrequencyChallenger?.snapshot(when,quoteObserver.quotes,DEFAULT_COSTS)??{enabled:false,initError:v4FrequencyChallengerInitError,paperOnly:true,realOrders:false},
          short:v4ShortFrequencyChallenger?.snapshot(when,quoteObserver.quotes,DEFAULT_COSTS)??{enabled:false,initError:v4ShortFrequencyChallengerInitError,paperOnly:true,realOrders:false}
        },
        shortRegimePaper:shortRegimePaper?.snapshot(st.coins,when)??null,
        shortRegimeHistorical:{mode:"READ_ONLY_SHORT_REGIME_HISTORICAL_CACHE",
          at:new Date(when).toISOString(),results:Object.fromEntries(shortRegimeResearch),
          autoApply:false,liveOrders:false},
        systemAudit,paperMarks,stopGateAudit,
        marketQuotes:spotMarketQuoteSnapshot(quoteObserver.coins,quoteObserver.quotes,when),
        riskRadar:portfolioRiskRadar(systemAudit,paperMarks,stopGateAudit,when),
        originalRiskGuards:originalLossRiskReport(st,when),
        originalPortfolioLossDefense:originalPortfolioLossDefense(st,when),
        originalDirectionalLossDefense:originalDirectionalLossDefense(st,when),
        restQuoteFreshnessStudy:restQuoteShadow.report(),
        realtimeLeadLag:leadLagResearch.snapshot(),
        provider:"Binance SPOT PUBLIC OHLC (research)",
        dataLimits:"Separate XAU/XAG paper Futures charts; crypto Spot equity independent; disabled TON is observation-only. No real trading.",assumptions:DEFAULT_COSTS,
        profiles:st.coins,research:{...researchSummary(st),SUI:null,NIGHT:null},
        performance:Object.fromEntries(COINS.map(c=>[c,summarizePaperBook(c==="SUI"?suiCanary?.state?.book:c==="NIGHT"?nightPaper?.state?.book:st.paper[c],st.coins[c])])),
        paper:Object.fromEntries(COINS.map(c=>[c,c==="SUI"||c==="NIGHT"?null:st.paper[c]?{
          lastScanAt:st.paper[c].lastScanAt,tradeCount:st.paper[c].trades.length,
          realizedEquity:st.paper[c].realizedEquity,
          initialCapitalUSDT:Number.isFinite(Number(st.paper[c].capital))&&
            Number(st.paper[c].capital)>0?Number(st.paper[c].capital):null,
          realizedNetPnlUSDT:Number.isFinite(Number(st.paper[c].capital))&&
            Number(st.paper[c].capital)>0&&
            st.paper[c].realizedEquity!=null&&
            Number.isFinite(Number(st.paper[c].realizedEquity))?
            Number((Number(st.paper[c].realizedEquity)-Number(st.paper[c].capital)).toFixed(6)):null,
          open:!!st.paper[c].position,
          position:st.paper[c].position?{
            side:st.paper[c].position.side===1?"LONG":"SHORT",
            entryPrice:st.paper[c].position.entry,
            stopPrice:st.paper[c].position.stop,
            targetPrice:st.paper[c].position.target,
            targetActive:st.paper[c].position.exitMode!=="atr_trail",
            qty:st.paper[c].position.qty,
            entryTime:st.paper[c].position.entryTime,
            exitMode:st.paper[c].position.exitMode,
            trailActive:!!st.paper[c].position.trailActive
          }:null,
          pendingSignal:st.paper[c].pendingSignal??0,
          pendingSignalTime:st.paper[c].pendingSignalTime??null}:null]))});
    }
    const profileMatch=/^\/api\/coins\/([A-Z0-9]+)$/.exec(url.pathname);
    if(req.method==="PATCH"&&profileMatch){
      if(V4_CUTOVER)return json(res,409,{error:"Previous Original profiles are archived. Only new V4 strategy is active; old profiles cannot be changed."});
      const coin=profileMatch[1];if(!COINS.includes(coin))return json(res,404,{error:"Unknown asset"});
      if(legacySui(coin)||coin==="NIGHT")return json(res,409,{error:"Dedicated 4h independent paper strategy: original profile editing disabled, never overwrite saved ledgers."});
      const input=await bodyJson(req);const validated=validateCoinConfig(coin,input);
      if(validated.enabled&&!quoteObserver.coins.includes(coin))
        return json(res,409,{error:"This coin has no active verified forward quote subscription. Its scanner cannot be enabled safely while this engine is running; existing paper data is unchanged."});
      const current=store.snapshot().paper[coin];
      if(current && current.timeframe!==validated.timeframe)return json(res,409,{error:"This coin already has an active paper ledger on a different timeframe. Existing ledger is protected."});
      if(current?.position && ["strategy","direction","exitMode","trailAtr","trailActivateR","stopAtr","targetAtr","maxHoldingBars"].some(k=>
        (store.snapshot().coins[coin][k]??null)!==(validated[k]??null)))
        return json(res,409,{error:"Close this coin's existing paper position before changing its execution rules. No state was changed."});
      await store.update(s=>{s.coins[coin]=validated;});return json(res,200,{profile:validated});
    }
    if(req.method==="GET"&&url.pathname==="/api/research/original-exits"){
      const coin=String(url.searchParams.get("coin")??"").toUpperCase();
      if(!COINS.includes(coin))return json(res,400,{error:"Unknown research asset"});
      if(legacySui(coin)||coin==="NIGHT"||NON_BINANCE.has(coin)||coin==="TON")
       return json(res,409,{error:"This coin does not use an active Original Spot paper strategy. Use its independent paper audit."});
      const profile=visibleBaseline(store.snapshot()).coins[coin];
      if(profile?.enabled!==true)
       return json(res,409,{error:"Original paper scanner is disabled for this coin"});
      const cacheKey=coin+"|"+JSON.stringify(profile);
      const old=originalExitComparisonCache.get(coin);
      if(old?.key===cacheKey&&Date.now()-old.startedAt<300000){
       const snapshot=await old.promise;
       return json(res,200,snapshot);
      }
      const promise=(async()=>{
       const bars=await fetchCandles(coin,profile.timeframe,2400);
       return compareOriginalExitModes(bars,profile,{...DEFAULT_COSTS,startingCapital:1000});
      })();
      originalExitComparisonCache.set(coin,{key:cacheKey,startedAt:Date.now(),promise});
      try{return json(res,200,await promise);}
      catch(err){if(originalExitComparisonCache.get(coin)?.promise===promise)
        originalExitComparisonCache.delete(coin);
       throw err;}
    }
    if(req.method==="POST"&&url.pathname==="/api/research/compare"){
      const input=await bodyJson(req),coin=String(input.coin??"").toUpperCase();
      if(coin==="SUI"||coin==="NIGHT")return json(res,409,{error:"Dedicated 4h research model only; see coin-specific strategy history."});
      if(!COINS.includes(coin)||NON_BINANCE.has(coin))return json(res,400,{error:"Coin has no supported Binance spot research feed"});
      const days=validateDays(input.days??60);
      const id=spawnJob("COMPARE",update=>researchCoin(coin,days,update));
      return json(res,202,{jobId:id});
    }
    if(req.method==="POST"&&url.pathname==="/api/research/all"){
      const input=await bodyJson(req),days=validateDays(input.days??60);
      if(input.acknowledgePaperOnly!==true)throw new Error("Confirm paper-only multi-coin audit");
      const id=spawnJob("COMPARE_ALL",async update=>{
        const report={total:0,eligible:0,qualified:0,errors:[]};
        for(const coin of COINS.filter(c=>!NON_BINANCE.has(c)&&c!=="SUI"&&c!=="NIGHT")){
          update(`Coin ${report.total+1}/28: ${coin}; ${STRATEGIES.length*2*EXIT_MODES.length*TIMEFRAMES.length} model variations`);
          try{const r=await researchCoin(coin,days,update);if(r.suggested)report.eligible++;if(r.qualified)report.qualified++;
            if(!r.validTimeframes)report.errors.push({coin,reason:"No complete timeframe returned"});}
          catch(e){report.errors.push({coin,reason:e.message});}
          report.total++;
        }
        return {summary:report,warning:"NO strategy is automatically applied. Historical qualifications require forward paper results."};
      });return json(res,202,{jobId:id});
    }
    if(req.method==="GET"&&url.pathname==="/api/research"){
      const coin=url.searchParams.get("coin")?.toUpperCase();if(!COINS.includes(coin))throw new Error("Choose valid coin");
      return json(res,200,{research:coin==="SUI"||coin==="NIGHT"?null:store.snapshot().research[coin]??null,
        suiDedicatedHistory:coin==="SUI"?"/api/paper/sui-strategy-history":null,
        nightDedicatedHistory:coin==="NIGHT"?"/api/paper/night-strategy-history":null});
    }
    if(req.method==="POST"&&url.pathname==="/api/research/apply"){
      if(V4_CUTOVER)return json(res,409,{error:"Legacy strategy promotion disabled after V4 cutover."});
      const input=await bodyJson(req),coin=String(input.coin??"").toUpperCase();
      if(!COINS.includes(coin))throw new Error("Invalid coin");
      if(legacySui(coin)||coin==="NIGHT")return json(res,409,{error:"Dedicated 4h paper model is fixed; classic strategy promotion is blocked."});
      const state=store.snapshot(),r=state.research[coin];
      if(!r?.suggested)throw new Error("Run independent research for this coin first");
      if(!input.acknowledgePaperOnly)throw new Error("Confirm paper-only research and lack of forward verification");
      const p=validateCoinConfig(coin,{...state.coins[coin],timeframe:r.suggested.timeframe,
        strategy:r.suggested.strategy,direction:r.suggested.direction,exitMode:r.suggested.exitMode??"fixed"});
      const active=state.paper[coin];if(active && active.timeframe!==p.timeframe)return json(res,409,{error:"Different timeframe from existing paper ledger; preserved to avoid mixed histories"});
      if(active?.position)return json(res,409,{error:"Existing paper trade is open. Wait for closure before applying a new strategy."});
      await store.update(s=>{s.coins[coin]=p;});return json(res,200,{profile:p,warning:"Paper only. This does not certify profit."});
    }
    if(req.method==="POST"&&url.pathname==="/api/paper/scan"){
      if(V4_CUTOVER)return json(res,409,{error:"Old manual scanner is archived. V4 uses its own closed-bar scanner; old records are preserved."});
      const input=await bodyJson(req),coin=String(input.coin??"").toUpperCase();
      if(!COINS.includes(coin)||NON_BINANCE.has(coin))throw new Error("Unsupported coin for live data scan");
      const state=store.snapshot(),p=state.coins[coin];
      // Independent engines must not consult the retired Original enable flag.
      if(coin==="NIGHT"){
        if(!nightPaper)return json(res,409,{error:"Independent NIGHT paper engine disabled"});
        const id=spawnJob("NIGHT_4H_EXPERIMENTAL_PAPER_SCAN",async update=>scanNightPaper(update));
        return json(res,202,{jobId:id,activeStrategy:"NIGHT_4H_UNQUALIFIED_PAPER",qualified:false});
      }
      if(legacySui(coin)){
        if(!suiCanary)return json(res,409,{error:"Independent SUI paper engine disabled"});
        const id=spawnJob("SUI_VOLUME_4H_PAPER_SCAN",async update=>
          scanSuiFactorCanary(update));
        return json(res,202,{jobId:id,activeStrategy:"SUI_VOLUME_4H_ONLY",
          oldSuiLedgers:"ARCHIVED_NOT_SCANNED_FOR_NEW_SIGNALS"});
      }
      if(!p.enabled)throw new Error("Enable this coin profile before scanning");
      const id=spawnJob("PAPER_SCAN",async update=>{
        update(`Reading CLOSED ${coin} ${p.timeframe} candles`);
        const previous=store.snapshot().paper[coin]??null;
        const minuteLength={"15m":15,"30m":30,"1h":60,"4h":240}[p.timeframe];
        const missed=previous?.lastProcessedTime===null||previous?.lastProcessedTime===undefined?0:
          Math.ceil((Date.now()-previous.lastProcessedTime)/(minuteLength*60000));
        if(missed>5900)throw new Error("Paper ledger has been inactive too long for this adapter's 6,000-bar limit. It was preserved without recording any trades.");
        const bars=await fetchCandles(coin,p.timeframe,Math.max(500,Math.min(6000,missed+110)));
        const result=await store.update(s=>{
          const live=s.coins[coin];
          if(!live||!live.enabled||live.timeframe!==p.timeframe)throw Error("Profile changed during manual scan");
          const next=advancePaper(s.paper[coin]??null,bars,live,DEFAULT_COSTS,{quoteDrivenEntries:PAPER_SPOT_QUOTE_ENTRIES});
          s.paper[coin]=next.book;return next;
        });
        return {coin,timeframe:p.timeframe,newCandles:result.newCandles,ledger:result.book};
      });return json(res,202,{jobId:id});
    }
    if(req.method==="POST"&&url.pathname==="/api/paper/scan-all"){
      if(V4_CUTOVER)return json(res,409,{error:"Old all-coin scan archived. V4 scans automatically without importing old fills."});
      const input=await bodyJson(req);
      if(input.acknowledgePaperOnly!==true)throw new Error("Confirm paper-only all-coin scan");
      const id=spawnJob("PAPER_SCAN_ALL",scanAllEnabled);return json(res,202,{jobId:id});
    }
    const paperMatch=/^\/api\/paper\/([A-Z0-9]+)$/.exec(url.pathname);
    if(req.method==="GET"&&paperMatch){const coin=paperMatch[1];if(!COINS.includes(coin))throw new Error("Invalid coin");
      return json(res,200,{ledger:coin==="SUI"?suiCanary?.state?.book??null:
        coin==="NIGHT"?nightPaper?.state?.book??null:store.snapshot().paper[coin]??null});}
    const pineMatch=/^\/api\/pine\/([A-Z0-9]+)$/.exec(url.pathname);
    if(req.method==="GET"&&pineMatch){
      const coin=pineMatch[1];if(!COINS.includes(coin))return json(res,404,{error:"Unknown coin"});
      if(coin==="SUI"||coin==="NIGHT")return json(res,409,{error:"Independent 4h multi-factor Pine script has no verified indicator parity; not exposing inaccurate signals."});
      const p=store.snapshot().coins[coin];
      return json(res,200,{coin,filename:`Basit_${coin}_${p.timeframe}_RESEARCH_UNVERIFIED.pine`,source:pineResearchDraft(coin,p),
        warning:"Pine research draft, NOT TradingView-compiled or parity-verified. Do not use as a live trade signal."});
    }
    const jobMatch=/^\/api\/jobs\/([a-f0-9-]+)$/.exec(url.pathname);
    if(req.method==="GET"&&jobMatch){const job=jobs.get(jobMatch[1]);return job?json(res,200,job):json(res,404,{error:"Job not found or expired"});}
    return json(res,404,{error:"Unknown API route"});
  }catch(err){console.error("Request failed:",err.message);return json(res,/unsupported|unknown|invalid|require|bars must|days must|missing|not enough|no supported|gap|coin|no verified|feed/i.test(err.message)?400:500,{error:err.message});}
});

const PORT=Number(process.env.PORT??3000);
if(!Number.isInteger(PORT)||PORT<1||PORT>65535)throw new Error("Invalid PORT");
const HOST=PROD?"0.0.0.0":"127.0.0.1";
server.listen(PORT,HOST,()=>{
  console.log(`Basit Multi-Coin research server on ${HOST}:${PORT}; PAPER ONLY; coins=${COINS.length}`);
  // One notifier, one persistent volume, one Railway service. Never import
  // or notify from retired Original/Challenger or external Trading OS ledgers.
  v4Telegram?.start();
  if(activeV4Paper){
   const auditRun=()=>void refreshBlockedOutcomeAudit().catch(err=>
    console.warn("V4_BLOCKED_OUTCOME_WARNING "+String(err?.message??err).slice(0,150)));
   setTimeout(auditRun,55000).unref();setInterval(auditRun,300000).unref();
   const correlationRun=()=>void refreshActiveCorrelation().catch(err=>console.warn("ACTIVE_CORRELATION_WARNING "+String(err?.message??err).slice(0,120)));
   setTimeout(correlationRun,65000).unref();setInterval(correlationRun,120000).unref();
   const macroRun=()=>void refreshDailyMacro().catch(err=>console.warn("DAILY_MACRO_WARNING "+String(err?.message??err).slice(0,120)));setTimeout(macroRun,110000).unref();setInterval(macroRun,3600000).unref();
   if(derivativeContext){const run=()=>void derivativeContext.scan().then(()=>{const report=derivativeContext.report();console.log("DERIVATIVE_CONTEXT_HEALTH "+JSON.stringify(report));oiReversalObserver?.scan(report,Date.now());if(oiReversalObserver)console.log("OI_REVERSAL_RESEARCH_HEALTH "+JSON.stringify(oiReversalObserver.health()));}).catch(err=>console.warn("DERIVATIVE_CONTEXT_WARNING "+String(err?.message??err).slice(0,120)));setTimeout(run,95000).unref();setInterval(run,300000).unref();}
   if(oiReversalObserver)setInterval(()=>oiReversalObserver.tick(),1000).unref();
   if(spotVenueObserver){const run=()=>void spotVenueObserver.scan().then(changed=>{if(changed)console.log("SPOT_VENUE_RESEARCH "+JSON.stringify(spotVenueObserver.report()));}).catch(err=>console.warn("SPOT_VENUE_RESEARCH_WARNING "+String(err?.message??err).slice(0,120)));setTimeout(()=>{run();setInterval(run,15000).unref();},125000).unref();}
   if(fastResearch){const run=()=>void fastResearch.scan().then(()=>console.log("FAST_RESEARCH_HEALTH "+JSON.stringify(compactFastResearchReport(fastResearch.report())))).catch(err=>console.warn("FAST_RESEARCH_WARNING "+String(err?.message??err).slice(0,120)));setTimeout(run,115000).unref();setInterval(run,30000).unref();}
   if(extendedResearch){const run=()=>void extendedResearch.scan().then(()=>console.log("EXTENDED_RESEARCH_HEALTH "+JSON.stringify(compactFastResearchReport(extendedResearch.report())))).catch(err=>console.warn("EXTENDED_RESEARCH_WARNING "+String(err?.message??err).slice(0,120)));setTimeout(run,145000).unref();setInterval(run,60000).unref();}
   if(structuralResearch){const run=()=>void structuralResearch.scan().then(()=>console.log("STRUCTURAL_RESEARCH_HEALTH "+JSON.stringify(compactFastResearchReport(structuralResearch.report())))).catch(err=>console.warn("STRUCTURAL_RESEARCH_WARNING "+String(err?.message??err).slice(0,120)));setTimeout(run,175000).unref();setInterval(run,60000).unref();}
   if(executionResearch){
     silverStream.start();
     const observe=()=>void executionResearch.tick(STRUCTURAL_PROFILES,structuralResearch.state,c=>c.venue==="BITGET"?(c.coin==="XAU"?goldStream.fresh():silverStream.fresh()):quoteObserver.quotes.get(c.coin),Date.now()).catch(err=>console.warn("EXECUTION_RESEARCH_WARNING "+String(err?.message??err).slice(0,120)));
     setInterval(observe,1000).unref();
     setInterval(()=>{const {rows,...report}=executionResearch.report();console.log("OBSERVED_EXECUTION_HEALTH "+JSON.stringify({...report,silverQuoteHealth:silverStream.health()}));},60000).unref();
   }
   if(sharedEntryExecution){
     if(PAPER_SPOT_QUOTE_OBSERVER)binanceDepthObserver.start();
     if(METALS_DIRECT_ENABLED)bitgetEntryStream.start();
     const observeSharedEntry=()=>void refreshSharedEntryResearch();
     setTimeout(observeSharedEntry,65000).unref();
     setInterval(observeSharedEntry,1000).unref();
     console.log("SHARED_ENTRY_EXECUTION_RESEARCH_READY "+JSON.stringify({
       enabled:true,mode:"RESEARCH_ONLY",
       engines:["V4","V4_FREQUENCY","V5","V8","V8A","V8B","V9","V10","V11",
         "SELECTIVE_V3","FAILED_LONG","STRICT_SHORT","SUI_4H","NIGHT_4H","XAU_BITGET","XAG_BITGET"],
       activeEntryRulesChanged:false,realOrders:false
     }));
   }
   if(v8Paper||v8aPaper||v8bPaper||v9Paper||v10Paper||v11Paper){const run=()=>void scanV8().catch(err=>console.warn("V8_SCAN_WARNING "+String(err?.message??err).slice(0,120)));setTimeout(()=>{run();setInterval(run,30000).unref();},95000).unref();}
   if(v7Research){const run=()=>void v7Research.scan().then(()=>{const r=v7Research.report();console.log("V7_ADAPTIVE_HEALTH "+JSON.stringify(r));}).catch(err=>console.warn("V7_SCAN_WARNING "+String(err?.message??err).slice(0,120)));setTimeout(run,85000).unref();setInterval(run,60000).unref();}
   if(expansionObserver){const expansionRun=()=>void expansionObserver.scan().then(()=>{const r=expansionObserver.report();console.log("EXPANSION_RESEARCH_HEALTH "+JSON.stringify(r));}).catch(err=>console.warn("EXPANSION_SCAN_WARNING "+String(err?.message??err).slice(0,150)));setTimeout(expansionRun,75000).unref();setInterval(expansionRun,90000).unref();}
  }
  if(METALS_DIRECT_ENABLED){
   const run=()=>void refreshMetalsDirect().catch(err=>
    console.warn("METALS_DIRECT_WARNING "+String(err?.message??err).slice(0,150)));
   setTimeout(run,18000).unref();setInterval(run,120000).unref();
   const archiveRun=()=>void refreshMetalsArchive().catch(err=>
    console.warn("METALS_ARCHIVE_WARNING "+String(err?.message??err).slice(0,150)));
   setTimeout(archiveRun,25000).unref();setInterval(archiveRun,21600000).unref();
   const bitgetRun=()=>void refreshBitgetMetals().catch(err=>
    console.warn("BITGET_METALS_WARNING "+String(err?.message??err).slice(0,150)));
   setTimeout(bitgetRun,35000).unref();setInterval(bitgetRun,120000).unref();
   // The 120s probe remains the fallback; the active gold ledger gets the next
   // closed 30m bar promptly when its preceding bar exists. No overlapping probe.
   let lastGoldBoundaryAttempt=null;
   setInterval(()=>{
    if(!bitgetGoldPaper||bitgetGoldPaper.disabled||bitgetProbeBusy||goldQuoteBusy)return;
    const now=Date.now(),attempt=bitgetGoldBoundaryAttempt(now,bitgetGoldPaper.state?.lastBar,lastGoldBoundaryAttempt);
    if(!attempt)return;
    lastGoldBoundaryAttempt=attempt;
    console.log("BITGET_GOLD_30M_BOUNDARY_SCAN "+JSON.stringify({
     boundary:new Date(attempt.boundary).toISOString(),triggerDelayMs:now-attempt.boundary,
     attempt:attempt.attempts,closedBarsOnly:true,paperOnly:true,realOrders:false}));
    bitgetRun();
   },2000).unref();
   if(bitgetGoldPaper){
    void bitgetGoldPaper.refreshInstrument();
    setInterval(()=>void bitgetGoldPaper.refreshInstrument(),300000).unref();
    goldStream.start();const fast=()=>void refreshFastGoldQuote();setTimeout(fast,40000).unref();setInterval(fast,1000).unref();
    const health=()=>{const r=bitgetGoldPaper.report();console.log("BITGET_GOLD_QUOTE_HEALTH "+JSON.stringify({...goldQuoteStats,
     stream:goldStream.health(),quoteFresh:r.quoteFresh,instrumentReady:r.instrumentReady,
     instrumentError:r.instrumentError,minQty:r.instrument?.minQty??null,step:r.instrument?.step??null,
     minNotional:r.instrument?.minNotional??null,realOrders:false}));};setInterval(health,60000).unref();
   }
   if(bitgetGoldH1){
    const tick=()=>void bitgetGoldH1.tick(goldStream.fresh()??bitgetGoldPaper?.quote??null,bitgetGoldPaper?.instrument??null)
     .catch(err=>console.warn("BITGET_GOLD_H1_TICK_WARNING "+String(err?.message??err).slice(0,120)));
    setTimeout(tick,40000).unref();setInterval(tick,1000).unref();
    const health=()=>{const r=bitgetGoldH1.report();console.log("BITGET_GOLD_H1_FORWARD_PAPER "+JSON.stringify({
     enabled:r.enabled,engine:r.engine,timeframe:r.timeframe,quoteFresh:r.quoteFresh,instrumentReady:r.instrumentReady,
     lastBar:r.lastBar,signals:r.signals,open:!!r.position,closed:r.trades.length,realizedPnl:r.realizedPnl,unrealizedPnl:r.unrealizedPnl,
     lastDecision:r.decisions.at(-1)??null,candleAttempts:r.candleAttempts,candleError:r.candleError,observerError:r.observerError,
     researchOnly:true,qualified:false,autoPromotion:false,paperOnly:true,realOrders:false}));};
    setTimeout(health,45000).unref();setInterval(health,60000).unref();
   }
   if(bitgetSilverPaper){silverStream.start();void bitgetSilverPaper.refreshInstrument();setInterval(()=>void bitgetSilverPaper.refreshInstrument(),300000).unref();setInterval(()=>{if(!bitgetProbeBusy)void bitgetSilverPaper.observe(null,null,silverStream.fresh(),Date.now()).catch(err=>console.warn("BITGET_SILVER_QUOTE_WARNING "+String(err?.message??err).slice(0,120)));},1000).unref();}
  }
  if(PROD&&!V4_CUTOVER&&process.env.GOLD_SWEEP_FORWARD_ENABLED!=="false"&&!goldForward.disabled){
    goldForward.start().then(()=>console.log("GOLD_XAU_SWEEP_FORWARD_START "+JSON.stringify({
      enabled:goldForward.running,source:"BINANCE_XAU_FUTURES_CLOSED_30M_AND_LIVE_BID_ASK",
      strategy:"gold_sweep_confirmation_v1",independentState:"gold-sweep-forward-v1.json",
      originalUntouched:true,silverUntouched:true,realOrders:false,qualified:false
    }))).catch(err=>console.warn("GOLD_XAU_SWEEP_FORWARD_ERROR "+String(err.message).slice(0,150)));
    setInterval(()=>{
      const g=goldForward.snapshot();
      console.log("GOLD_XAU_SWEEP_PAPER_HEALTH "+JSON.stringify({
        enabled:g.enabled,quoteFresh:g.quoteFresh,
        entryQuoteEligible:g.entryQuoteEligible,spreadPct:g.observedSpreadPct,
        closed:g.tradeCount,net:g.realizedPnl,
        open:!!g.position,pending:!!g.pending,historyBars:goldForward.bars.length,
        lastSignal:g.lastSignal?.signalAt??null,
        visibleDepthLevels:g.orderflow?.depth?.levels??0,
        visibleDepthImbalance:g.orderflow?.depth?.imbalance20??null,
        observedTaker60s:g.orderflow?.taker60s?.trades??0,
        observedTakerDelta60s:g.orderflow?.taker60s?.aggressiveDelta??null,
        latestRiskGateReasons:g.lastRiskReview?.reasons??[],
        forwardEvidenceStatus:g.forwardEvidence?.evidenceStatus??null,
        issues:g.issues,realOrders:false
      }));
    },60000).unref();
  }
  if(PAPER_SPOT_QUOTE_OBSERVER){
    quoteObserver.start();console.log("Binance SPOT executable-quote observer enabled; observer never fills.");
    if(activeV4Paper){
     const runV4SpotQuotes=()=>void refreshV4SpotQuoteFallback();
     setTimeout(runV4SpotQuotes,250).unref();
     setInterval(runV4SpotQuotes,1000).unref();
    }
    if(spotLeverageOverlay){
      void syncSpotLeverageOverlay();
      setInterval(()=>void syncSpotLeverageOverlay(),1000).unref();
      console.log("V4 + V8 dynamic 10x-50x leverage overlay enabled; Binance Spot prices only; no Futures data or orders.");
      setTimeout(printSpotLeverageAdmissionAudit,15000).unref();
      setInterval(printSpotLeverageAdmissionAudit,60000).unref();
    }
    if(v4HighConvictionWallet&&!spotLeverageOverlay){
      void syncSpotLeverageOverlay();
      setInterval(()=>void syncSpotLeverageOverlay(),1000).unref();
      console.log("V4 HIGH-CONVICTION wallet auto-sync enabled; Binance Spot only; paper-only; no exchange orders.");
    }
    if(activeV4Paper){
      // Independently scan CLOSED 30m bars every 2.5 minutes. Quote fills remain
      // after-close Spot observations; the active V4 policy gate is unchanged.
       setTimeout(()=>{void scanActiveV4Paper().catch(err=>
        console.warn("ACTIVE_V4_BOOTSTRAP_WARNING "+String(err?.message??err).slice(0,160)));
       },12000).unref();
       setInterval(()=>{void scanActiveV4Paper().catch(err=>
        console.warn("ACTIVE_V4_SCAN_TIMER_WARNING "+String(err?.message??err).slice(0,160)));
       },150000).unref();
       // The periodic timer is a retry/health fallback. Avoid losing up to 150s
       // at the start of each entry window due solely to its phase.
       let lastV4CloseBoundary=v4DueClosedBoundary(Date.now(),null);
       setInterval(()=>{
        if(activeV4ScanBusy)return;
        const now=Date.now(),boundary=v4DueClosedBoundary(now,lastV4CloseBoundary);
        if(boundary===null)return;
        lastV4CloseBoundary=boundary;
        if(!ACTIVE_V4_COINS.some(coin=>activeV4Paper.needsScan(coin,now)))return;
        console.log("ACTIVE_V4_CLOSE_BOUNDARY_SCAN "+JSON.stringify({
         boundary:new Date(boundary).toISOString(),triggerDelayMs:now-boundary,
         closedBarsOnly:true,paperOnly:true,realOrders:false}));
        void scanActiveV4Paper().catch(err=>
         console.warn("ACTIVE_V4_BOUNDARY_WARNING "+String(err?.message??err).slice(0,160)));
       },2000).unref();
       setTimeout(()=>{void scanV4TenSecondResearch().catch(err=>
        console.warn("V4_10S_BOOTSTRAP_WARNING "+String(err?.message??err).slice(0,150)));
       },22000).unref();
       setInterval(()=>{void scanV4TenSecondResearch().catch(err=>
        console.warn("V4_10S_SCAN_WARNING "+String(err?.message??err).slice(0,150)));
       },10000).unref();
       if(v4TenSecondPaper){
        const manageV4TenSecondPaper=async()=>{
         try{
          const result=await v4TenSecondPaper.observeQuotes(quoteObserver.quotes,Date.now());
          for(const t of result?.closed??[])console.log("V4_10S_PAPER_EXIT "+JSON.stringify({
           coin:t.coin,side:t.sideName,reason:t.reason,entry:t.entry,exit:t.exitPrice,
           netPnlUSDT:t.netPnlUSDT,feesUSDT:t.totalEstimatedFeesUSDT,
           entryAt:t.entryAt,exitAt:t.exitAt,durationMs:t.exitAt-t.entryAt,
           exitSpreadBps:t.exitSpreadBps,quoteObservedExit:t.quoteObservedExit,
           paperOnly:true,realOrders:false
          }));
         }catch(err){console.warn("V4_10S_PAPER_EXIT_WARNING "+String(err?.message??err).slice(0,150));}
        };
        setTimeout(manageV4TenSecondPaper,5000).unref();
        setInterval(manageV4TenSecondPaper,1000).unref();
        const reportV4TenSecondPaper=()=>{
         const p=v4TenSecondPaper.snapshot(Date.now(),quoteObserver.quotes);
         console.log("V4_10S_PAPER_HEALTH "+JSON.stringify({
          entries:p.entries,open:p.openCount,closed:p.exits,
          realizedNetUSDT:p.realizedNetUSDT,unrealizedNetUSDT:p.unrealizedNetUSDT,
          stats:p.stats,rejectionCounts:p.rejectionCounts,disabled:!p.enabled,
          entriesEnabled:p.entriesEnabled,entryPaused:p.entryPaused,
          entryPauseReason:p.entryPauseReason,
          recentClosed:p.closedTrades.slice(-8).map(t=>({
           coin:t.coin,side:t.sideName,reason:t.reason,netPnlUSDT:t.netPnlUSDT,
           entryAt:t.entryAt,exitAt:t.exitAt,durationMs:t.exitAt-t.entryAt
          })),
          openPositions:p.openPositions.map(t=>({
           coin:t.coin,side:t.sideName,unrealizedNetUSDT:t.unrealizedNetUSDT,
           stop:t.stop,target:t.target,entryAt:t.entryAt
          })),
          paperOnly:true,realOrders:false
         }));
        };
        setTimeout(reportV4TenSecondPaper,45000).unref();
        setInterval(reportV4TenSecondPaper,60000).unref();
       }

       if(v4OneMinutePullbackPaper){
        const manageV4OneMinutePullbackPaper=async()=>{
         try{
          const result=await v4OneMinutePullbackPaper.observeQuotes(quoteObserver.quotes,Date.now());
          for(const t of result?.closed??[])console.log("V4_1M_PULLBACK_PAPER_EXIT "+JSON.stringify({coin:t.coin,side:t.sideName,reason:t.reason,entry:t.entry,exit:t.exitPrice,netPnlUSDT:t.netPnlUSDT,feesUSDT:t.totalEstimatedFeesUSDT,entryAt:t.entryAt,exitAt:t.exitAt,durationMs:t.exitAt-t.entryAt,exitSpreadBps:t.exitSpreadBps,quoteObservedExit:t.quoteObservedExit,entryRevision:t.entryRevision,dataIntegrityRevision:t.dataIntegrityRevision??null,triggerAgeMs:t.triggerAgeMs??null,excursionEvidence:t.excursionEvidence??null,paperOnly:true,realOrders:false}));
         }catch(err){console.warn("V4_1M_PULLBACK_PAPER_EXIT_WARNING "+String(err?.message??err).slice(0,150));}
        };
        setTimeout(manageV4OneMinutePullbackPaper,5000).unref();
        setInterval(manageV4OneMinutePullbackPaper,1000).unref();
        const reportV4OneMinutePullbackPaper=()=>{
         const p=v4OneMinutePullbackPaper.snapshot(Date.now(),quoteObserver.quotes);
         console.log("V4_1M_PULLBACK_PAPER_HEALTH "+JSON.stringify({entries:p.entries,open:p.openCount,closed:p.exits,realizedNetUSDT:p.realizedNetUSDT,unrealizedNetUSDT:p.unrealizedNetUSDT,markedOpen:p.markedOpen,unpricedOpen:p.unpricedOpen,unrealizedIncludesAllOpen:p.unrealizedIncludesAllOpen,stats:p.stats,rejectionCounts:p.rejectionCounts,disabled:!p.enabled,recentClosed:p.closedTrades.slice(-8).map(t=>({coin:t.coin,side:t.sideName,reason:t.reason,netPnlUSDT:t.netPnlUSDT,entryAt:t.entryAt,exitAt:t.exitAt,entryRevision:t.entryRevision??null,dataIntegrityRevision:t.dataIntegrityRevision??null,triggerAgeMs:t.triggerAgeMs??null,excursionEvidence:t.excursionEvidence??null})),openPositions:p.openPositions.map(t=>({coin:t.coin,side:t.sideName,unrealizedNetUSDT:t.unrealizedNetUSDT,markReason:t.markReason,stop:t.stop,target:t.target,entryAt:t.entryAt,dataIntegrityRevision:t.dataIntegrityRevision??null,triggerAgeMs:t.triggerAgeMs??null,excursionEvidence:t.excursionEvidence??null})),paperOnly:true,realOrders:false}));
        };
        setTimeout(reportV4OneMinutePullbackPaper,45000).unref();
        setInterval(reportV4OneMinutePullbackPaper,60000).unref();
       }
    }
    if(v4FrequencyChallenger?.entriesEnabled){
      setTimeout(()=>void scanV4FrequencyChallenger().catch(err=>
        console.warn("V4_FREQUENCY_BOOTSTRAP_WARNING "+String(err?.message??err).slice(0,150))),22000).unref();
      setInterval(()=>void scanV4FrequencyChallenger().catch(err=>
        console.warn("V4_FREQUENCY_SCAN_TIMER_WARNING "+String(err?.message??err).slice(0,150))),90000).unref();
    }
    if(v4ShortFrequencyChallenger?.entriesEnabled){
      setTimeout(()=>void scanV4ShortFrequencyChallenger().catch(err=>
        console.warn("V4_SHORT_FREQUENCY_BOOTSTRAP_WARNING "+String(err?.message??err).slice(0,150))),24000).unref();
      setInterval(()=>void scanV4ShortFrequencyChallenger().catch(err=>
        console.warn("V4_SHORT_FREQUENCY_SCAN_TIMER_WARNING "+String(err?.message??err).slice(0,150))),90000).unref();
    }
    if(v5Shadow){
      setTimeout(()=>void scanV5Shadow().catch(err=>
       console.warn("V5_SHADOW_TIMER_WARNING "+String(err?.message??err).slice(0,150))),20000).unref();
      setInterval(()=>void scanV5Shadow().catch(err=>
       console.warn("V5_SHADOW_TIMER_WARNING "+String(err?.message??err).slice(0,150))),180000).unref();
    }
    if(failedLongPilot){setTimeout(()=>void scanFailedLongPilot().catch(console.warn),22000).unref();
      setInterval(()=>void scanFailedLongPilot().catch(console.warn),90000).unref();}
    setInterval(()=>{try{leadLagResearch.tick(quoteObserver.quotes,Date.now());}
      catch(e){console.warn("LEAD_LAG_OBSERVER_WARNING: "+String(e?.message||e).slice(0,130));}},1000).unref();
    setInterval(persistLeadLag,60000).unref();
    setInterval(()=>{try{
      const prior=btcMomentumResearch.signals;
      btcMomentumResearch.tick(quoteObserver.quotes,Date.now());
      if(btcMomentumResearch.signals>prior){
        const ev=btcMomentumResearch.pending.at(-1);
        console.log("BTC_INTRABAR_SHADOW_SIGNAL "+JSON.stringify({at:new Date(ev.at).toISOString(),direction:ev.side===1?"UP":"DOWN",move60sBps:ev.movement,move300sBps:ev.movement5,entryQuote:ev.open.get("BTC"),researchOnly:true,paperOrders:false}));
        void persistBtcMomentum();
      }
    }catch(e){console.warn("BTC_INTRABAR_OBSERVER_WARNING "+String(e?.message||e).slice(0,130));}},1000).unref();
    setInterval(persistBtcMomentum,60000).unref();
    setInterval(()=>{const x=btcMomentumResearch.snapshot();console.log("BTC_INTRABAR_FORWARD_AUDIT "+JSON.stringify({mode:x.mode,signals:x.signals,active:x.active,resolved:x.resolved,unavailable:x.unavailable,interrupted:x.interruptedObservations,pendingObservations:x.pendingObservations,observationCountsReconciled:x.observationCountsReconciled,feedWarmupSeconds:x.feedWarmupSeconds,lastTickAt:x.lastTickAt,directional:x.directionalResults,liveOrders:false,paperLedgerWrites:false}));},300000).unref();
    console.log("BTC_INTRABAR_SHADOW_READY 60s+300s momentum; 1/3/5/15 minute forward evidence; NO TRADE ACTIONS");
    const summarizeLeadLag=()=>{
      try{
        const study=leadLagResearch.snapshot(),observations=study.results.flatMap(r=>
          (r.windows??[]).map(w=>({coin:r.coin,horizonSeconds:w.horizonSeconds,
            n:w.samples,grossBps:w.meanFollowerSignedGrossBps,netBps:w.meanHypotheticalNetBps,
            uncertaintyBps:w.estimated95PctIntervalBps,
            hypotheticalWinPct:w.hypotheticalNetPositivePct,
            approvedForTrading:false})));
        const nonempty=observations.filter(x=>x.n>0).sort((a,b)=>b.n-a.n);
        const directional=(study.directionalResults??[]).flatMap(r=>r.directions.flatMap(d=>
          d.windows.map(w=>({coin:r.coin,direction:d.direction,horizon:w.horizonSeconds,
            n:w.samples,grossBps:w.meanFollowerSignedGrossBps,
            netBps:w.meanHypotheticalNetBps,ci95Bps:w.estimated95PctIntervalBps
          })))).filter(x=>x.n>0).sort((a,b)=>b.n-a.n);
        console.log("LEAD_LAG_FORWARD_AUDIT "+JSON.stringify({
          at:new Date().toISOString(),source:study.source,leader:study.leader,
          observedBTCBursts:study.signals,validComparisons:study.resolved,
          unavailableObservations:study.unavailable,activeWindows:study.active,
          nonemptyCoinHorizons:nonempty.length,
          bestSampleSize:nonempty[0]?.n??0,
          mostObserved:nonempty.slice(0,8),
          directionStudyStarted:study.directionalSinceAt,
          btcBurstDirections:study.directionalSignals,
          mostObservedDirectional:directional.slice(0,12),
          observationGraceMs:1800,
          conclusions:"RESEARCH_ONLY_NO_PROVEN_EDGE_NO_US10Y_TICK_DATA_NO_AUTO_ENTRIES"
        }).slice(0,6200));
      }catch(err){console.warn("LEAD_LAG_AUDIT_WARNING "+String(err?.message||err).slice(0,130));}
    };
    setTimeout(summarizeLeadLag,14000).unref();
    setInterval(summarizeLeadLag,300000).unref();
    console.log("LEAD_LAG_SHADOW_READY BTC 5s move -> altcoin 5/10/30s observed response; NO TRADE ACTIONS");
    if(PAPER_SPOT_INTRABAR_EXIT){
      console.log("Forward SPOT PAPER exits enabled: bid/ask, top-of-book depth, costs and stop/target gates; NEVER live orders");
      if(PAPER_SPOT_QUOTE_ENTRIES)console.log("Forward SPOT PAPER ENTRIES enabled: closed signal, fresh observed quote and no historical next-open fills");
      setInterval(sweepSpotPaperExits,250).unref();
    }
    const probeRestShadow=async()=>{
      try{
        const watch=activeQuoteWatch({subscribed:quoteObserver.coins,cutover:V4_CUTOVER,
          books:Object.values(allDeskGroups()).map(g=>g.books),
          legacyBooks:[store.state.paper,Object.fromEntries(Object.entries(challengers.state.coins??{}).map(([coin,x])=>[coin,x?.book]))]});
        const openCoins=activeQuoteWatch({subscribed:quoteObserver.coins,cutover:V4_CUTOVER,books:Object.values(allDeskGroups()).map(g=>g.books).map(group=>Object.fromEntries(Object.entries(group??{}).filter(([,b])=>b?.position))),legacyBooks:[]});
        await restQuoteShadow.sweep(watch,quoteObserver.quotes,{openCoins});
      }catch(e){console.warn("REST_QUOTE_SHADOW_WARNING "+String(e?.message||e).slice(0,140));}
    };
    const logRestShadow=()=>{
      try{
        const a=restQuoteShadow.report();
        console.log("REST_QUOTE_FRESHNESS_SHADOW "+JSON.stringify({
          attempts:a.attempts,successes:a.successes,failures:a.failures,
          rateLimitEvents:a.rateLimitEvents,comparedSymbols:a.comparedSymbols,
          lastError:a.lastError,pausedUntil:a.pausedUntil,
          recoveryEvidence:a.recoveryEvidence,
          latest:a.rows.slice(0,18).map(x=>({coin:x.coin,restAgeMs:x.restAgeMs,
            restLatencyMs:x.restLatencyMs,wsAgeMs:x.streamQuoteAgeMsAtComparison,
            midDiffBps:x.midDifferenceFromLastStreamBps})),
          noPaperFillsOrWebSocketWrites:true
        }).slice(0,3700));
      }catch(e){console.warn("REST_QUOTE_SHADOW_LOG_WARNING "+String(e?.message||e).slice(0,120));}
    };
    // Use the same display valuation as the authenticated trade desk, not strict execution marks.
    const logDeskCoverage=()=>{
      if(!activeV4Paper)return;
      try{
        const d=activeTradeDesk({V4:{books:activeV4Paper.state.books,costs:DEFAULT_COSTS},
          V5:{books:v5Shadow?.state?.books,costs:DEFAULT_COSTS},
          "FAILED LONG":{books:failedLongPilot?.state?.books,costs:DEFAULT_COSTS}},
          quoteObserver.quotes,Date.now(),restQuoteShadow.latest);
        console.log("DESK_LIVE_DISPLAY_AUDIT "+JSON.stringify(deskLiveCoverage(d)));
        const all=activeTradeDesk(allDeskGroups(),quoteObserver.quotes,Date.now(),restQuoteShadow.latest,{includeResearch:true});
        console.log("ALL_PAPER_DESK_HEALTH "+JSON.stringify({...deskLiveCoverage(all),overlappingClosedGroups:all.overlappingClosedGroups,performance:all.engines.map(g=>({engine:g.engine,...g.performance}))}));
      }catch(e){console.warn("DESK_LIVE_DISPLAY_WARNING "+String(e?.message??e).slice(0,120));}
    };
    setTimeout(logDeskCoverage,22000).unref();setInterval(logDeskCoverage,60000).unref();
    if(activeV4Paper){setInterval(()=>void exactExitDepth.scan(allDeskGroups(),quoteObserver.quotes).catch(e=>console.warn("EXIT_DEPTH_RESEARCH_WARNING "+String(e?.message??e).slice(0,120))),15000).unref();setInterval(()=>console.log("EXACT_EXIT_DEPTH_HEALTH "+JSON.stringify(exactExitDepth.report())),60000).unref();}
    setTimeout(probeRestShadow,6000).unref();
    setInterval(probeRestShadow,2000).unref();
    setTimeout(logRestShadow,18000).unref();
    setInterval(logRestShadow,300000).unref();
    const printQuoteHealth=()=>{
      const q=quoteObserver.report(),sample=q.touches.slice(-3).map(t=>({coin:t.coin,reason:t.reason}));
      console.log("SPOT_QUOTE_HEALTH "+JSON.stringify({
        enabled:q.enabled,connected:q.connected,markets:q.markets,marketsFresh:q.marketsFresh,
        marketsStrictFresh:q.marketsStrictFresh,marketsDisplayFresh:q.marketsDisplayFresh,
        staleForExecution:q.staleForExecution,staleForDisplay:q.staleForDisplay,
        freshnessThresholdsMs:q.freshnessThresholdsMs,
        events:q.messageCount,valid:q.validCount,error:q.error,reconnects:q.reconnectCount,
        observedTouches:q.touches.length,sample
      }));
    };
    setTimeout(printQuoteHealth,12000).unref();
    setInterval(printQuoteHealth,300000).unref();
  }
  const printSignalFrequency=()=>{
    try{
      const report=savedSignalFrequencyAudit(visibleBaseline(),visibleChallengers(),
        suiCanary?.state?.book,nightPaper?.state?.book);
      const scope=report.rows.filter(x=>x.kind==="SPOT");
      const noSignals=scope.filter(x=>x.code==="NO_RETAINED_SIGNALS").map(x=>x.coin);
      const disabled=scope.filter(x=>x.code==="SCANNER_DISABLED").map(x=>x.coin);
      const few=scope.filter(x=>x.engines.some(e=>
        e.enabled===true&&e.savedSignals7d!==null&&e.savedSignals7d<=3))
        .map(x=>({coin:x.coin,engineSignals:x.engines.map(e=>({
          engine:e.engine,count:e.savedSignals7d,entries:e.savedEntries7d,
          unfilled:e.unfilledSignalWindows7d,open:e.open,code:e.code}))}));
      const original=scope.map(x=>({coin:x.coin,
        row:x.engines.find(e=>e.engine==="baseline")})).filter(x=>x.row?.enabled);
      const drift=originalPerformanceDrift(visibleBaseline());
      const defense=originalPortfolioLossDefense(visibleBaseline());
      const directionalDefense=originalDirectionalLossDefense(visibleBaseline());
      console.log("ORIGINAL_DIRECTIONAL_DEFENSE_AUDIT "+JSON.stringify({
        at:drift.at,activeSides:directionalDefense.activeSides,
        directions:directionalDefense.directions,
        thresholds:directionalDefense.thresholds,
        onlyNewEntries:true,noReversal:true,noCooldown:true,
        originalHistoricalLedgersUnchanged:true,challengerUntouched:true,
        liveOrders:false
      }));
      console.log("ORIGINAL_PORTFOLIO_DEFENSE_AUDIT "+JSON.stringify({
       at:drift.at,active:defense.active,reason:defense.reason,
       verifiedExits:defense.verifiedExits,distinctCoins:defense.distinctCoins,
       losses:defense.losses,lossRate:defense.lossRate,
       criticalActive:defense.criticalActive,tier:defense.tier,cap:defense.cap,
       entryLimits:defense.entryLimits,
       netUSDT:defense.netUSDT,thresholds:defense.thresholds,
       onlyNewEntries:true,existingPositionsUnchanged:true,
       historicalLedgersUnchanged:true,liveOrders:false
      }));
      console.log("PAPER_ORIGINAL_PERFORMANCE_DRIFT_AUDIT "+JSON.stringify({
        at:drift.at,checkpoint:drift.checkpoint,
        status:drift.comparisonStatus,comparisonMethod:drift.comparisonMethod,
        checkpointReconciled:drift.exactCheckpointReconciled,
        savedEquityReconciled:drift.independentLedgerEquityMatched,
        timestampCohort:{beforeCount:drift.timestampCohort.before.count,
          afterCount:drift.timestampCohort.after.count,
          afterNet:drift.timestampCohort.after.netUSDT},
        currentSavedNetUSDT:drift.currentSavedNetUSDT,currentOpen:drift.currentOpen,
        old:{count:drift.checkpointRetained.count,net:drift.checkpointRetained.netUSDT,
          long:drift.checkpointRetained.byDirection.LONG,
          short:drift.checkpointRetained.byDirection.SHORT},
        since:{count:drift.afterCheckpoint.count,net:drift.afterCheckpoint.netUSDT,
          long:drift.afterCheckpoint.byDirection.LONG,
          short:drift.afterCheckpoint.byDirection.SHORT,
          stops:drift.afterCheckpoint.stops,targets:drift.afterCheckpoint.targets,
          missingCosts:drift.afterCheckpoint.missingCostFields,
          sources:drift.afterCheckpoint.byExecutionSource,
          worst:drift.afterCheckpoint.byCoin.slice(0,10)},
        invalid:drift.invalidTradeRows,open:drift.currentOpen,
        checkpointForensics:drift.checkpointForensics,
        noStrategyChanges:true,autoChangeStrategy:false
      }));
      console.log("PAPER_ORIGINAL_TRAILING_AUDIT "+JSON.stringify({
        at:report.at,coinCount:original.length,
        configuredFixed:original.filter(x=>x.row.configuredExitMode==="fixed").length,
        configuredAtrTrail:original.filter(x=>x.row.configuredExitMode==="atr_trail").length,
        openFixed:original.filter(x=>x.row.openExitMode==="fixed").length,
        openAtrUnarmed:original.filter(x=>x.row.openExitMode==="atr_trail"&&
          x.row.openTrailArmed!==true).length,
        openAtrArmed:original.filter(x=>x.row.openExitMode==="atr_trail"&&
          x.row.openTrailArmed===true).length,
        savedArmEvents7d:original.reduce((n,x)=>n+(x.row.trailArmEvents7d??0),0),
        savedMoveEvents7d:original.reduce((n,x)=>n+(x.row.trailUpdateEvents7d??0),0),
        savedTrailExits7d:original.reduce((n,x)=>n+(x.row.trailStopExits7d??0),0),
        rows:original.map(x=>[x.coin,x.row.configuredExitMode,
          x.row.openExitMode,x.row.openTrailArmed,x.row.savedSignals7d,
          x.row.signalsDuringSavedOpenPosition7d,x.row.savedEntries7d,
          x.row.trailArmEvents7d,x.row.trailUpdateEvents7d,x.row.trailStopExits7d]),
        paperOnly:true,changedProfiles:false,quoteChecksAreNotMissedTrades:true
      }));
      console.log("PAPER_SAVED_SIGNAL_FREQUENCY_AUDIT "+JSON.stringify({
        at:report.at,windowDays:report.windowDays,coins:report.coins,
        noRetainedSignalsAcrossEngines:noSignals,disabled,
        lowSignalCoins:few,
        perSpotCoin:scope.map(x=>[x.coin,...x.engines.map(e=>[
          e.engine==="baseline"?"O":"C",e.savedSignals7d,e.savedEntries7d,
          e.unfilledSignalWindows7d,e.savedExits7d,e.open?1:0,e.code])]),
        sampledOriginalEntryGates:originalEntryGateObservations.snapshot().rows.filter(x=>x.windows.length)
          .map(x=>({coin:x.coin,latest:x.windows.at(-1)})).slice(-26),
        sampledEntryGates:[...challengers.entryGateWindows].map(([coin,windows])=>[
          coin,...windows.slice(-2).map(w=>({
            signalAt:w.signalAt,sampled:w.samples,reasons:w.reasonSamples,
            source:"BOUNDED_IN_MEMORY_ONLY"}))]),
        dedicated:report.rows.filter(x=>x.kind==="DEDICATED_4H_PAPER")
          .map(x=>({coin:x.coin,engines:x.engines.map(e=>({
            signals:e.savedSignals7d,entries:e.savedEntries7d,
            exits:e.savedExits7d,code:e.code}))})),
        source:"BOUNDED_RETAINED_SAVED_FORWARD_EVENTS_ONLY",noStrategyChanges:true
      }));
    }catch(err){console.warn("SIGNAL_FREQUENCY_AUDIT_WARNING "+String(err?.message||err).slice(0,170));}
  };
  setTimeout(printSignalFrequency,13000).unref();
  setInterval(printSignalFrequency,300000).unref();
  // Verify the real closed-candle historical comparison once after startup.
  // Strictly read-only: no strategy setting, position or paper ledger writes.
  setTimeout(async()=>{
    try{
      const profile=visibleBaseline(store.snapshot()).coins?.BTC;
      if(!profile?.enabled){console.log("ORIGINAL_EXIT_COMPARISON_SMOKE SKIPPED_DISABLED");return;}
      const bars=await fetchCandles("BTC",profile.timeframe,2400);
      const study=compareOriginalExitModes(bars,profile,
        {...DEFAULT_COSTS,startingCapital:1000});
      console.log("ORIGINAL_EXIT_COMPARISON_SMOKE "+JSON.stringify({
        at:study.at,coin:study.coin,timeframe:study.timeframe,
        candles:study.candles,currentExitMode:study.currentSavedExitMode,
        train:{fixed:study.runs.fixed.train.netPnlUSDT,
          trailing:study.runs.atr_trail.train.netPnlUSDT},
        review:{fixed:study.runs.fixed.review.netPnlUSDT,
          trailing:study.runs.atr_trail.review.netPnlUSDT,
          fixedExits:study.runs.fixed.review.trades,
          trailExits:study.runs.atr_trail.review.trades},
        holdout:{fixed:study.runs.fixed.holdout.netPnlUSDT,
          trailing:study.runs.atr_trail.holdout.netPnlUSDT,
          fixedExits:study.runs.fixed.holdout.trades,
          trailExits:study.runs.atr_trail.holdout.trades},
        decision:study.decision,model:study.mode,autoApply:study.autoApply,
        source:"REAL_CLOSED_SPOT_CANDLES_HISTORICAL_ONLY_NO_TRADES_CHANGED"
      }));
    }catch(err){console.warn("ORIGINAL_EXIT_COMPARISON_SMOKE_WARNING "+
      String(err?.message??err).slice(0,190));}
  },25000).unref();
  // Predeclared filter research is always READ-ONLY and NOT a live strategy switch.
  const auditShortRegimeHistory=async()=>{
   if(!shortRegimePaper)return;
   for(const coin of SHORT_REGIME_COINS){
    const cfg=shortRegimePaper.state.profiles?.[coin];if(!cfg)continue;
    try{
      const bars=await fetchCandles(coin,"30m",2400);
      const result=compareShortRegimeHistory(coin,bars,cfg,
        {...DEFAULT_COSTS,startingCapital:1000});
      shortRegimeResearch.set(coin,result);
      const {train,review,holdout}=result.periods;
      const summarize=x=>({unfilteredNet:x.unfiltered.netPnlUSDT,
        strictNet:x.strict.netPnlUSDT,unfilteredExits:x.unfiltered.trades,
        strictExits:x.strict.trades,rawSignals:x.shortSignalsBeforeFilter,
        acceptedSignals:x.shortSignalsAfterFilter});
      console.log("STRICT_SHORT_REGIME_HISTORY_AUDIT "+JSON.stringify({
        coin,at:result.at,candles:result.candles,train:summarize(train),
        review:summarize(review),holdout:summarize(holdout),
        decision:result.decision,autoApply:false,provenProfit:false
      }));
    }catch(err){console.warn("STRICT_SHORT_REGIME_HISTORY_WARNING "+coin+" "+
      String(err?.message??err).slice(0,165));}
   }
  };
  if(shortRegimePaper)setTimeout(auditShortRegimeHistory,20000).unref();
  const auditShortRegimeForward=()=>{
   if(!shortRegimePaper)return;
   const result=shortRegimePaper.snapshot(store.state.coins);
   console.log("STRICT_SHORT_REGIME_FORWARD_AUDIT "+JSON.stringify({
    at:result.asOf,enabled:result.enabled,coins:result.coins.map(x=>({
      coin:x.coin,initialized:x.initialized,closed:x.closed,net:x.netPnlUSDT,
      open:!!x.open,pending:x.pendingSignal,originalSettingsMatch:x.originalSettingsMatch,
      lastProcessedAt:x.lastProcessedAt,gate:x.lastGate?.reason??null
    })),noHistoryImported:true,baselineUntouched:true,liveOrders:false
   }));
  };
  if(shortRegimePaper){setTimeout(auditShortRegimeForward,28000).unref();
    setInterval(auditShortRegimeForward,300000).unref();}
  const printPaperMarks=()=>{
    try{
      const a=paperMarkToMarket(visibleBaseline(),visibleChallengers(),quoteObserver.quotes,DEFAULT_COSTS);
      console.log("PAPER_UNREALIZED_AUDIT "+JSON.stringify({
        at:a.at,positions:a.overallOpen,byEngine:a.byEngine,
        current:a.positions.map(x=>({
          engine:x.engine,coin:x.coin,side:x.side,mark:x.markStatus,
          net:x.markStatus==="FRESH_EXECUTABLE_SIDE_ESTIMATE"?x.netUnrealizedUSDT:null,
          quoteAgeMs:x.quoteAgeMs,spreadBps:x.spreadBps,
          topBookSufficient:x.topBookSufficient
        }))
      }).slice(0,5000));
    }catch(e){console.warn("PAPER_UNREALIZED_AUDIT_ERROR "+String(e?.message||e).slice(0,150));}
  };
  setTimeout(printPaperMarks,18000).unref();
  setInterval(printPaperMarks,300000).unref();
  const printStopGateAudit=()=>{
   try{
     const a=auditPaperStopGates(visibleBaseline(),visibleChallengers(),quoteObserver.quotes,DEFAULT_COSTS);
     console.log("PAPER_STOP_GATE_HEALTH "+JSON.stringify({
       at:a.at,open:a.openPositions,freshQuotes:a.freshQuotes,
       quoteUncertain:a.quoteUncertain,blockedTouchCount:a.blockedTouchCount,
       touchReadyCount:a.readyTouchCount,untouched:a.untouched,
       blocked:a.blockedTouches.map(x=>({coin:x.coin,engine:x.engine,reason:x.reason,
         side:x.side,observedExitQuote:x.observedExitQuote,stop:x.stop,
         spreadBps:x.spreadBps,visibleExitQuantity:x.visibleExitQuantity,qty:x.qty})),
       unknown:a.quoteUncertainPositions.map(x=>({coin:x.coin,engine:x.engine,reason:x.reason}))
     }).slice(0,5200));
   }catch(e){console.warn("PAPER_STOP_GATE_AUDIT_ERROR "+String(e?.message||e).slice(0,140));}
  };
  setTimeout(printStopGateAudit,16000).unref();
  setInterval(printStopGateAudit,60000).unref();
  const printSystemAudit=()=>{
    try{
      const a=buildPaperSystemAudit(visibleBaseline(),visibleChallengers());
      console.log("PAPER_SYSTEM_AUDIT "+JSON.stringify({
        at:a.asOf,baselineClosed:a.ledgerSets.baseline.closed,
        challengerClosed:a.challengerClosed,open:a.open,
        sides:a.sides,crowding:a.crowding,opposite:a.oppositeSameCoin,
        invalidPositions:a.invalidPositions,riskBudgetAudit:a.riskBudgetAudit,
        notionalAcrossIndependentLedgers:a.totalNotionalAcrossIndependentLedgersUSDT,
        stopLossAtRecordedStops:a.estimatedStopLossAcrossIndependentLedgersUSDT,
        newestExits:a.latestExits.slice(0,16),warnings:a.warnings
      }).slice(0,7800));
    }catch(e){console.warn("PAPER_SYSTEM_AUDIT_ERROR "+String(e?.message||e).slice(0,150));}
  };
  setTimeout(printSystemAudit,15000).unref();
  setInterval(printSystemAudit,300000).unref();
  // Actual recorded forward exits only. Aggregate cohorts; never change paper books.
  const printForwardConditions=()=>{
    try{
      const d=buildForwardLossDiagnostics(visibleBaseline(),visibleChallengers());
      const dims=["byDirection","byExitReason","byQuoteEvidence",
        "byExecutionRoundTrip","byEntryUTCSession","byHoldingDuration"];
      const groups={};
      for(const engine of ["baseline","challenger"]){
        groups[engine]={};
        for(const field of dims){
          const sums={};
          for(const row of Object.values(d.perCoin)){
            for(const [kind,stat] of Object.entries(row?.[engine]?.conditions?.[field]??{})){
              const x=sums[kind]??{trades:0,net:0,losses:0};
              x.trades+=stat.trades;x.net+=stat.net??0;x.losses+=stat.losses;
              sums[kind]=x;
            }
          }
          groups[engine][field]=Object.fromEntries(
            Object.entries(sums).map(([kind,x])=>[kind,{...x,
              net:Math.round(x.net*1000)/1000}]));
        }
      }
      const noProof=Object.values(d.perCoin).filter(r=>
        r.challenger.conditions.chronologicalHalves.status!=="BOTH_HALVES_POSITIVE_DESCRIPTIVE_ONLY").length;
      console.log("PAPER_FORWARD_CONDITION_AUDIT "+JSON.stringify({
        at:d.at,source:"SAVED_SIMULATED_EXITS_ONLY",autoPromotion:false,liveOrders:false,
        original:d.totals.baseline,challenger:d.totals.challenger,
        groups,worstOriginal:d.topLosingCoins.baseline,
        worstChallengers:d.topLosingCoins.challenger,
        challengerWithoutPositiveDescriptiveHalves:noProof,
        note:"Retrospective time/side/reason cohorts are NOT independently profitable signals."
      }).slice(0,11000));
    }catch(e){console.warn("PAPER_FORWARD_CONDITION_AUDIT_ERROR "+String(e?.message||e).slice(0,150));}
  };
  setTimeout(printForwardConditions,17000).unref();
  setInterval(printForwardConditions,300000).unref();
  const printPortfolio=()=>{
    try{
      const report=paperPortfolioSnapshot(visibleBaseline());
      console.log("PAPER_PORTFOLIO_SNAPSHOT "+JSON.stringify(report).slice(0,7500));
    }catch(e){console.warn("PAPER_PORTFOLIO_SNAPSHOT_ERROR "+String(e?.message||e).slice(0,140));}
  };
  setTimeout(printPortfolio,10000).unref();
  setInterval(printPortfolio,300000).unref();
  if(FORWARD_CHALLENGERS){
    const printChallengers=()=>{try{
      const snap=visibleChallengerSnapshot(),open=Object.values(snap.coins).filter(x=>x.open);
      console.log("CHALLENGER_PAPER_HEALTH "+JSON.stringify({
        initialized:snap.initialized,markets:snap.markets,openCount:snap.openCount,
        trailArmed:snap.trailArmed,closedTrades:snap.closedTrades,
        open:open.map(x=>({coin:x.coin,side:x.open.side,entry:x.open.entry,
          stop:x.open.stop,target:x.open.target,trailArmed:x.open.trailArmed}))}));
    }catch(e){console.warn("CHALLENGER_HEALTH_WARNING "+String(e?.message||e).slice(0,110));}};
    console.log("CHALLENGER_FORWARD_READY 27 per-coin isolated paper ledgers; no auto promotion; NO BROKER ORDERS");
    setTimeout(printChallengers,12000).unref();setInterval(printChallengers,300000).unref();
  }
  if(AUTO_PAPER_SCAN){console.log(`Automatic closed-candle paper scans every ${SCAN_INTERVAL_MINUTES} minutes`);
    setInterval(scheduleAutoScan,SCAN_INTERVAL_MINUTES*60000).unref();}
  if(AUTO_RESEARCH_ONCE||AUTO_PAPER_SCAN)setTimeout(scheduleInitialBootstrap,1500).unref();
});
export {server};
