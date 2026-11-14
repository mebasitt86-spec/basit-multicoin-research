import {signalSeries} from "./strategy.js";
import {TIMEFRAMES,EXIT_MODES,STRATEGIES} from "./config.js";
import {validateCandles} from "./market.js";
import {exitDecision,updateTrailAfterClose} from "./exits.js";

export const DEFAULT_COSTS=Object.freeze({feeBps:10,slippageBps:5,startingCapital:10000});

export function metrics(trades, capital=10000) {
  let equity=capital,peak=capital,drawdown=0,profit=0,loss=0,wins=0,losers=0;
  for(const t of trades){
    equity+=t.pnl;peak=Math.max(peak,equity);drawdown=Math.max(drawdown,peak-equity);
    if(t.pnl>0){profit+=t.pnl;wins++;}else if(t.pnl<0){loss+=-t.pnl;losers++;}
  }
  const n=trades.length,net=profit-loss;
  return {trades:n,wins,losers,winRatePct:n?100*wins/n:0,netPnl:net,
    returnPct:net/capital*100,avgWin:wins?profit/wins:0,avgLoss:losers?loss/losers:0,
    expectancy:n?net/n:0,profitFactor:loss?profit/loss:null,
    maxClosedDrawdownPct:drawdown/capital*100,
    start:n?new Date(trades[0].entryTime).toISOString():null,
    end:n?new Date(trades[n-1].exitTime).toISOString():null};
}

export function validCosts(costs) {
  const c={...DEFAULT_COSTS,...costs};
  for(const [key,lo,hi] of [["feeBps",0,100],["slippageBps",0,100],["startingCapital",100,1000000]]) {
    if(typeof c[key]!=="number"||!Number.isFinite(c[key])||c[key]<lo||c[key]>hi)throw new Error(`Invalid ${key}`);
  }
  return c;
}

export function backtest(bars, timeframe, profile, costs={}, options={}) {
  validateCandles(bars,timeframe);
  const c=validCosts(costs), generated=signalSeries(bars,profile);
  // Optional research-only closed-bar signal set. Defaults are unchanged.
  // Forward paper ledgers never call backtest() to generate real-time entries.
  const signals=options.signals??generated.signals,atr=generated.atr,blockers=generated.blockers;
  if(!Array.isArray(signals)||signals.length!==bars.length||
     signals.some(x=>x!==0&&x!==1&&x!==-1))
    throw new Error("Invalid research-only closed-bar signals");
  let cash=c.startingCapital,position=null,pending=0;
  const trades=[],balanceCurve=[];let peak=cash,maxMtMDD=0;
  const fee=c.feeBps/10000,slip=c.slippageBps/10000;
  let riskRejects=0,ignoredSameSide=0,stops=0,targets=0,trailingStops=0,trailActivations=0;
  const closePosition=(rawPrice,exitTime,reason)=>{
    const exit=rawPrice*(1-position.side*slip),exitFee=Math.abs(position.qty*exit)*fee;
    const pnl=position.side*position.qty*(exit-position.entry)-position.entryFee-exitFee;
    cash+=pnl;
    trades.push({side:position.side===1?"LONG":"SHORT",entryTime:position.entryTime,exitTime,
      entryPrice:position.entry,exitPrice:exit,qty:position.qty,entryFee:position.entryFee,exitFee,
      grossPnl:position.side*position.qty*(exit-position.entry),pnl,reason,
      notional:position.qty*position.entry,exitMode:position.exitMode,
      initialStop:position.initialStop,stopAtExit:position.stop,
      targetReference:position.target,trailArmedAtExit:!!position.trailActive});
    position=null;
  };
  for(let i=0;i<bars.length;i++){
    const b=bars[i];
    if(pending!==0 && i>0) {
      if(position && pending!==position.side)closePosition(b.open,b.time,"OPPOSITE_SIGNAL");
      if(!position) {
        const prevAtr=atr[i-1];
        if(prevAtr>0 && cash>0) {
          const side=pending,entry=b.open*(1+side*slip),stopDistance=profile.stopAtr*prevAtr;
          const cap=Math.min(cash*profile.maxExposurePct/100,cash*profile.riskPct/100/(stopDistance/entry));
          const qty=cap/entry;
          if(qty>0 && cap>0.01 && stopDistance<entry){
            position={side,entry,entryTime:b.time,entryFee:cap*fee,qty,
              stop:entry-side*stopDistance,target:entry+side*profile.targetAtr*prevAtr,entryIndex:i,
              initialStop:entry-side*stopDistance,
              riskDistance:stopDistance,exitMode:profile.exitMode??"fixed",trailActive:false,
              trailAtr:profile.trailAtr??2.2,trailActivateR:profile.trailActivateR??1.5};
          }else riskRejects++;
        }else riskRejects++;
      }else ignoredSameSide++;
    }
    if(position){
      const p=position,decision=exitDecision(p,b);
      if(decision){
        closePosition(decision.rawPrice,b.time,decision.reason);
        if(decision.reason==="TARGET")targets++;else if(decision.reason==="TRAIL_STOP")trailingStops++;else stops++;
      }else if(i-p.entryIndex>=profile.maxHoldingBars){closePosition(b.close,b.time,"TIME_EXIT");}
      else {
        const before=p.trailActive;
        updateTrailAfterClose(p,b,atr[i],profile);
        if(!before&&p.trailActive)trailActivations++;
      }
    }
    const unrealized=position?position.side*position.qty*(b.close-position.entry)-position.entryFee-Math.abs(position.qty*b.close)*fee:0;
    const mtm=cash+unrealized;peak=Math.max(peak,mtm);maxMtMDD=Math.max(maxMtMDD,(peak-mtm)/c.startingCapital*100);
    balanceCurve.push({time:b.time,equity:mtm});
    pending=signals[i];
  }
  // Do not look ahead or fabricate an exit. Mark open positions explicitly.
  const result={metrics:metrics(trades,c.startingCapital),trades,openPosition:position?
    {side:position.side===1?"LONG":"SHORT",entryTime:position.entryTime,entryPrice:position.entry,stop:position.stop,target:position.target}:null,
    blockers:{...blockers,riskRejects,ignoredSameSide,stops,targets,trailingStops,trailActivations},maxMarkToMarketDrawdownPct:maxMtMDD,
    model:"Next-bar open; stop before target; ATR trailing updates only after closed bar; no funding/borrow/spread feed; commission/slippage assumptions only",
    candleCount:bars.length,timeframe,profile:{coin:profile.coin,strategy:profile.strategy,direction:profile.direction,exitMode:profile.exitMode??"fixed"}};
  if(options.includeCurve)result.balanceCurve=balanceCurve;
  return result;
}

export function segments(bars){
  if(!Array.isArray(bars)||bars.length<300)throw new Error("Need at least 300 complete candles for train/review/holdout");
  const a=Math.floor(bars.length*0.5),b=Math.floor(bars.length*0.75),warm=75;
  return {train:bars.slice(0,a),review:bars.slice(a-warm,b),holdout:bars.slice(b-warm),
    reviewStart:bars[a].time,holdoutStart:bars[b].time};
}

function scoreCandidate(m){
  if(m.trades<8||m.profitFactor===null)return -Infinity;
  // Penalize tiny samples and large drawdown; this score ONLY selects using TRAIN.
  return m.expectancy/10 + Math.min(m.profitFactor,3) - m.maxClosedDrawdownPct/2 + Math.log1p(m.trades)/10;
}

export function compareOnBars(coin,timeframe,bars,baseProfile,costs={}){
  if(!TIMEFRAMES.includes(timeframe))throw new Error("Invalid timeframe");
  const split=segments(bars),candidates=[];
  for(const strategy of STRATEGIES){
    for(const direction of ["normal","reverse"])for(const exitMode of EXIT_MODES){
      const cfg={...baseProfile,coin,timeframe,strategy,direction,exitMode};
      const train=backtest(split.train,timeframe,cfg,costs);
      const review=backtest(split.review,timeframe,cfg,costs);
      const hold=backtest(split.holdout,timeframe,cfg,costs);
      // Exclude warm-up trades overlapping a segment boundary.
      const mReview=metrics(review.trades.filter(t=>t.entryTime>=split.reviewStart),validCosts(costs).startingCapital);
      const mHold=metrics(hold.trades.filter(t=>t.entryTime>=split.holdoutStart),validCosts(costs).startingCapital);
      candidates.push({strategy,direction,exitMode,train:train.metrics,review:mReview,holdout:mHold,
        trainScore:scoreCandidate(train.metrics),signals:train.blockers.signals+review.blockers.signals+hold.blockers.signals,
        diagnostics:{train:train.blockers,review:review.blockers,holdout:hold.blockers}});
    }
  }
  candidates.sort((a,b)=>b.trainScore-a.trainScore||a.strategy.localeCompare(b.strategy)||a.direction.localeCompare(b.direction)||a.exitMode.localeCompare(b.exitMode));
  const best=candidates[0];
  const reasons=[];
  if(!Number.isFinite(best.trainScore))reasons.push("No strategy has at least 8 training trades and a measurable profit factor.");
  if(best.review.trades<10)reasons.push(`Review contains ${best.review.trades} exits (require 10).`);
  if(best.holdout.trades<10)reasons.push(`Holdout contains ${best.holdout.trades} exits (require 10).`);
  for(const name of ["review","holdout"]){
    const m=best[name];if(m.netPnl<=0)reasons.push(`${name} net P&L is not positive.`);
    if(m.profitFactor===null||m.profitFactor<1.2)reasons.push(`${name} profit factor below 1.2 or unavailable.`);
    if(m.maxClosedDrawdownPct>5)reasons.push(`${name} drawdown over 5%.`);
  }
  return {coin,timeframe,period:{start:new Date(bars[0].time).toISOString(),end:new Date(bars.at(-1).time).toISOString(),
    reviewStart:new Date(split.reviewStart).toISOString(),holdoutStart:new Date(split.holdoutStart).toISOString()},
    winner:{...best,qualification:reasons.length?"RESEARCH_ONLY":"HISTORICAL_PAPER_CANDIDATE",reasons},
    candidates,notices:["Strategy selection used TRAIN only; review/holdout dates remained later.",
      "Trying "+(STRATEGIES.length*2*EXIT_MODES.length)+" strategy/direction/exit candidates on every timeframe creates selection bias; future paper results are still required.",
      "Shorts are derivatives research only. Binance spot market data cannot establish futures execution costs."]};
}
