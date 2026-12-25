import {signalSeries} from "./strategy.js";
import {validateCandles} from "./market.js";
import {validCosts} from "./backtest.js";
import {exitDecision,updateTrailAfterClose} from "./exits.js";
import {INTERVAL_MS} from "./config.js";
import {trailingUpdateEvent} from "./trailing-audit.js";

const PAPER_SEED=1000; // Independent simulated allocation for each coin.

// True while a quote-driven signal is still eligible for its configured number
// of complete entry candles. The default one-candle behavior is unchanged.
export function paperSignalWindowOpen(signalTime,candleStart,intervalMs,windowBars=1){
  if(!Number.isSafeInteger(signalTime)||signalTime<=0||
     !Number.isSafeInteger(candleStart)||candleStart<=0||
     !Number.isSafeInteger(intervalMs)||intervalMs<=0||
     !Number.isSafeInteger(windowBars)||windowBars<1||windowBars>2)
    throw Error("Invalid paper signal entry window");
  return candleStart<signalTime+intervalMs*windowBars;
}

export function advancePaper(current, bars, profile, assumptions={}, options={}) {
  const quoteDriven=options.quoteDrivenEntries===true;
  const entryWindowBars=options.entryWindowBars??1;
  if(!Number.isSafeInteger(entryWindowBars)||entryWindowBars<1||entryWindowBars>2)
    throw Error("Paper quote entry window must be one or two candles");
  const intervalMs=INTERVAL_MS[profile.timeframe];
  validateCandles(bars,profile.timeframe);
  const costs=validCosts(assumptions),fee=costs.feeBps/10000,slip=costs.slippageBps/10000;
  const generated=signalSeries(bars,profile);
  // Explicit causal signal overrides are accepted only for an independent paper CANARY.
  // Existing baseline and challenger callers provide no override and behave identically.
  const signals=options.signals??generated.signals,atr=generated.atr;
  if(!Array.isArray(signals)||signals.length!==bars.length||
     signals.some(v=>v!==0&&v!==1&&v!==-1))
    throw Error("Invalid independent canary signals");
  if(options.signalPolicies&&(!Array.isArray(options.signalPolicies)||
     options.signalPolicies.length!==bars.length||
     options.signalPolicies.some(v=>typeof v!=="string"||v.length>100)))
    throw Error("Invalid selective signal attribution");
  const book=current?structuredClone(current):{coin:profile.coin,timeframe:profile.timeframe,capital:PAPER_SEED,
    realizedEquity:PAPER_SEED,lastProcessedTime:null,pendingSignal:0,position:null,trades:[],events:[]};
  if(book.timeframe!==profile.timeframe)throw new Error("Changing a paper-traded coin's timeframe requires a new paper ledger. Existing ledger was preserved.");
  const last=book.lastProcessedTime;
  const newer=bars.filter(b=>last===null?b.time===bars.at(-1).time:b.time>last);
  if(last!==null && newer.length && newer[0].time-last!==(bars[1].time-bars[0].time))
    throw new Error("Paper history gap: resume with enough candles to cover every missed bar. No simulation was recorded.");
  const index=new Map(bars.map((b,i)=>[b.time,i]));
  const event=(b,type,details={})=>{book.events.push({time:new Date(quoteDriven?b.time+intervalMs:b.time).toISOString(),type,...details});};
  const exit=(price,b,reason)=>{
    const p=book.position,fill=price*(1-p.side*slip),exitFee=Math.abs(p.qty*fill)*fee;
    const pnl=p.side*p.qty*(fill-p.entry)-p.entryFee-exitFee;
    book.realizedEquity+=pnl;
    const trade={coin:profile.coin,timeframe:profile.timeframe,side:p.side===1?"LONG":"SHORT",
      entryTime:new Date(p.entryTime).toISOString(),
      exitTime:new Date(quoteDriven?b.time+intervalMs:b.time).toISOString(),
      entryPrice:p.entry,exitPrice:fill,qty:p.qty,netPnl:pnl,
      savedStopAtExit:Number.isFinite(p.stop)?p.stop:null,
      savedTargetAtExit:Number.isFinite(p.target)?p.target:null,
      entryExecutionSource:p.entryQuoteSource==="OBSERVED_SPOT_BOOK"?
        "OBSERVED_SPOT_BOOK":"LEGACY_OR_UNVERIFIED_ENTRY",
      entryFee:p.entryFee!=null&&Number.isFinite(Number(p.entryFee))?Number(p.entryFee):null,
      exitFee,entrySpreadBps:Number.isFinite(p.entrySpreadBps)?p.entrySpreadBps:null,
      entryQuoteAgeMs:Number.isFinite(p.entryQuoteAgeMs)?p.entryQuoteAgeMs:null,
      reason:quoteDriven?reason+"_BAR_CLOSE_FALLBACK":reason,exitMode:p.exitMode??"fixed",
      signalPolicy:p.signalPolicy??"ORIGINAL_CONFIGURED_SIGNAL",
      ...(Number.isSafeInteger(p.signalCandleStart)?{signalCandleStart:p.signalCandleStart}:{}),
      ...(p.entryPlan?{entryPlan:structuredClone(p.entryPlan),entryDelayMs:p.entryDelayMs??null}:{}),
      ...(p.experimentalPilot?{experimentalPilot:structuredClone(p.experimentalPilot)}:{}),
      ...(p.frequencyChallenger?{frequencyChallenger:structuredClone(p.frequencyChallenger)}:{}),
      ...(p.policyRiskContainment?{policyRiskContainment:structuredClone(p.policyRiskContainment)}:{}),
      ...(quoteDriven?{executionSource:"CLOSED_SPOT_OHLC_FALLBACK",simulated:true}:{} ),
      feeAwareRiskSizing:p.feeAwareRiskSizing===true,
      riskBudgetUSDT:p.feeAwareRiskSizing===true?Number(p.riskBudgetUSDT):null,
      plannedStopLossAtEntryUSDT:p.feeAwareRiskSizing===true?Number(p.plannedStopLossAtEntryUSDT):null,
      riskBudgetBreachedAtExit:p.feeAwareRiskSizing===true&&p.riskBudgetUSDT!=null?
        (-pnl>Number(p.riskBudgetUSDT)+0.00000001):null};
    book.trades.push(trade);event(b,"PAPER_EXIT",{side:trade.side,netPnl:pnl,reason});book.position=null;
  };
  for(const b of newer) {
    const i=index.get(b.time);
    if(!quoteDriven&&book.pendingSignal!==0){
      const side=book.pendingSignal;
      if(book.position && book.position.side!==side)exit(b.open,b,"OPPOSITE_SIGNAL");
      if(!book.position && atr[i-1]>0 && book.realizedEquity>0){
        const entry=b.open*(1+side*slip),stopDistance=profile.stopAtr*atr[i-1];
        const notional=Math.min(book.realizedEquity*profile.maxExposurePct/100,
          book.realizedEquity*profile.riskPct/100/(stopDistance/entry));
        if(stopDistance<entry && notional>=0.01){
          book.position={side,qty:notional/entry,entry,entryFee:notional*fee,entryTime:b.time,
            entryBarTime:b.time,entryIndex:i,stop:entry-side*stopDistance,target:entry+side*profile.targetAtr*atr[i-1],
            riskDistance:stopDistance,exitMode:profile.exitMode??"fixed",trailActive:false,
            trailAtr:profile.trailAtr??2.2,trailActivateR:profile.trailActivateR??1.5,
            maxHoldingBars:profile.maxHoldingBars};
          event(b,"PAPER_ENTRY",{side:side===1?"LONG":"SHORT",entryPrice:entry,notional});
        }
      }
    }
    if(book.position){
      const p=book.position;
      const enteredInsideBar=quoteDriven&&p.entryQuoteSource==="OBSERVED_SPOT_BOOK"&&p.entryTime>b.time;
      if(enteredInsideBar){
        event(b,"ENTRY_BAR_OHLC_NOT_REPLAYED",{note:"Earlier high/low may precede observed quote entry; no historical exit replay."});
      }else{
      const decision=exitDecision(p,b);
      if(decision)exit(decision.rawPrice,b,decision.reason);
      else if(Math.round((b.time-p.entryBarTime)/INTERVAL_MS[profile.timeframe])>=
        (p.maxHoldingBars??profile.maxHoldingBars))exit(b.close,b,"TIME_EXIT");
      else {
        const armed=p.trailActive,oldStop=p.stop;
        updateTrailAfterClose(p,b,atr[i],profile);
        if(!armed&&p.trailActive)event(b,"TRAIL_ARMED",{side:p.side===1?"LONG":"SHORT",stop:p.stop,note:"Trailing stop applies from NEXT candle."});
        const moved=trailingUpdateEvent(p,oldStop,b.time,intervalMs);
        if(moved)event(b,"TRAIL_STOP_UPDATED",moved);
      }
      }
    }
    // Keep a pending quote-driven signal alive for only its declared entry
    // window. Default callers still get exactly one next-candle window.
    const oldPendingSide=Number(book.pendingSignal),oldPendingTime=Number(book.pendingSignalTime);
    const oldPendingValid=quoteDriven&&!book.position&&[-1,1].includes(oldPendingSide)&&
      Number.isSafeInteger(oldPendingTime)&&oldPendingTime>0;
    const oldPendingWindowOpen=oldPendingValid&&
      paperSignalWindowOpen(oldPendingTime,b.time,intervalMs,entryWindowBars);
    if(oldPendingValid&&!oldPendingWindowOpen){
      event(b,"CLOSED_SIGNAL_UNFILLED",{
        side:oldPendingSide===1?"LONG":"SHORT",
        signalCandleAt:new Date(oldPendingTime).toISOString(),
        reason:"NO_SAVED_FORWARD_SPOT_PAPER_ENTRY",
        entryWindowBars,
        note:"No observed-quote paper entry was saved within this signal's complete entry window. This does not prove the quote was tradable."
      });
    }
    if(quoteDriven&&!book.position&&oldPendingWindowOpen){
      if(signals[i])event(b,"CLOSED_BAR_SIGNAL_DEFERRED",{
        side:signals[i]===1?"LONG":"SHORT",
        signalPolicy:options.signalPolicies?.[i]??"UNKNOWN",
        pendingSignalPolicy:book.pendingSignalPolicy??null,
        note:"A prior signal still owns this coin's bounded quote-entry window."
      });
    }else{
      book.pendingSignal=signals[i];
      if(quoteDriven){
        book.pendingSignalPolicy=signals[i]?
          (options.signalPolicies?.[i]??"ORIGINAL_CONFIGURED_SIGNAL"):null;
        book.pendingSignalTime=signals[i]?b.time:null;
        book.pendingSignalAtr=signals[i]&&atr[i]>0?atr[i]:null;
      }
    }
    if(signals[i])event(b,"CLOSED_BAR_SIGNAL",{side:signals[i]===1?"LONG":"SHORT",
      signalPolicy:options.signalPolicies?.[i]??"ORIGINAL_CONFIGURED_SIGNAL",
      ...(quoteDriven?{positionAlreadyOpenAtClose:!!book.position}:{}),
      note:quoteDriven?
       (book.position?"Same coin already has a paper position; no additional entry admitted.":
        "Waiting for fresh observed bid/ask after candle close; never a backdated fill."):
       "Eligible for simulated NEXT bar, not filled yet."});
    book.lastProcessedTime=b.time;
  }
  book.trades=book.trades.slice(-300);book.events=book.events.slice(-800);
  book.lastScanAt=new Date().toISOString();
  book.valuationCurrency="USDT (simulated)";
  book.warnings=["Paper ledger only; never routed to any broker.","Binance SPOT prices for hypothetical long/short; no funding/borrow costs.",
    ...(quoteDriven?["Entries require observed Spot bid/ask after a closed bar, no historical next-open fills.",
      "Intrabar exits use observed Spot bid/ask when available; closed-bar fallback remains hypothetical."]:
      ["No spread/order-book modelling; both-target-and-stop same bar assumes stop first."])];
  return {book,newCandles:newer.length};
}
