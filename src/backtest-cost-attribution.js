// Read-only attribution for hypothetical OHLC backtests. This does not
// infer executable spread, borrow, funding, liquidation or real fills.
const round=(x)=>Math.round(x*1e6)/1e6;
export function attributeBacktestCosts(trades,slippageBps){
 if(!Array.isArray(trades)||!Number.isFinite(slippageBps)||slippageBps<0||slippageBps>=10000)
  throw Error("Invalid hypothetical trades or modeled slippage");
 const s=slippageBps/10000;
 const out={trades:trades.length,grossBeforeModeledCosts:0,
  modeledSlippageCost:0,modeledFees:0,netAfterModeledCosts:0,
  grossProfitableTrades:0,netProfitableTrades:0,costFlippedTrades:0,
  breakdownByExitReason:{}};
 for(const t of trades){
  const side=t.side==="LONG"?1:t.side==="SHORT"?-1:0;
  const vals=[t.qty,t.entryPrice,t.exitPrice,t.entryFee,t.exitFee,t.grossPnl,t.pnl];
  if(!side||vals.some(v=>typeof v!=="number"||!Number.isFinite(v))||
   t.qty<=0||t.entryPrice<=0||t.exitPrice<=0||t.entryFee<0||t.exitFee<0)
   throw Error("Invalid backtest trade attribution input");
  // Reverse exactly the adverse fill-price adjustments in backtest.js.
  const rawEntry=t.entryPrice/(1+side*s),rawExit=t.exitPrice/(1-side*s);
  const before=side*t.qty*(rawExit-rawEntry);
  const afterSlip=side*t.qty*(t.exitPrice-t.entryPrice);
  const fee=t.entryFee+t.exitFee,slip=before-afterSlip;
  if(slip< -1e-7||Math.abs(afterSlip-t.grossPnl)>1e-6||
   Math.abs(afterSlip-fee-t.pnl)>1e-6)throw Error("Unreconciled backtest execution costs");
  const reason=String(t.reason||"UNKNOWN");
  if(!out.breakdownByExitReason[reason])out.breakdownByExitReason[reason]=
   {trades:0,net:0,fees:0,slippage:0};
  const b=out.breakdownByExitReason[reason];
  b.trades++;b.net+=t.pnl;b.fees+=fee;b.slippage+=slip;
  out.grossBeforeModeledCosts+=before;out.modeledSlippageCost+=slip;
  out.modeledFees+=fee;out.netAfterModeledCosts+=t.pnl;
  if(before>0)out.grossProfitableTrades++;
  if(t.pnl>0)out.netProfitableTrades++;
  if(before>0&&t.pnl<=0)out.costFlippedTrades++;
 }
 // Reconcile at full precision BEFORE rounding each display figure.
 // Independently rounded monetary columns may differ by one micro-USDT.
 const rawReconciliation=out.grossBeforeModeledCosts-
   out.modeledSlippageCost-out.modeledFees-out.netAfterModeledCosts;
 for(const k of ["grossBeforeModeledCosts","modeledSlippageCost","modeledFees","netAfterModeledCosts"])
  out[k]=round(out[k]);
 for(const b of Object.values(out.breakdownByExitReason))
  for(const k of ["net","fees","slippage"])b[k]=round(b[k]);
 out.reconciliationError=round(rawReconciliation);
 out.source="SIMULATED_BINANCE_SPOT_OHLC_BACKTEST_NOT_EXECUTABLE_BID_ASK";
 out.limits="No live spread, depth, funding, short borrow, liquidation, broker fills or future performance proof";
 return out;
}
