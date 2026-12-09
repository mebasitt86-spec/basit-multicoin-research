// Fee-aware FORWARD simulated position sizing, not a predictive liquidation/risk guarantee.
// The entry is already an observed executable-side quote AFTER its initial slippage.
// Models exit slippage at the saved stop and entry/exit fees conservatively.
// Market gaps, depth changes, funding and liquidation are NOT modeled.
export function sizeObservedPaperPosition({side,entry,stopDistance,equity,riskPct,maxExposurePct,feeBps,slippageBps,riskReservePct=10}){
 const vals=[side,entry,stopDistance,equity,riskPct,maxExposurePct,feeBps,slippageBps];
 if(!vals.every(Number.isFinite)||![-1,1].includes(side)||!(entry>stopDistance&&stopDistance>0&&equity>0&&
 riskPct>0&&maxExposurePct>0&&feeBps>=0&&slippageBps>=0&&feeBps<=100&&slippageBps<=100&&Number.isFinite(riskReservePct)&&riskReservePct>=0&&riskReservePct<50))
  return null;
 const fee=feeBps/10000,slip=slippageBps/10000;
 const stopQuote=entry-side*stopDistance;
 const simulatedStopExit=stopQuote*(1-side*slip);
 const stopLossPerUnit=side*(entry-simulatedStopExit)+
   entry*fee+simulatedStopExit*fee;
 if(!(simulatedStopExit>0&&stopLossPerUnit>0))return null;
 const riskBudgetUSDT=equity*riskPct/100;
 // Keep a small part of the budget unused for stop gaps and quote movement.
 // It reduces size; it cannot guarantee a maximum loss during discontinuous gaps.
 const effectiveRiskBudgetUSDT=riskBudgetUSDT*(1-riskReservePct/100);
 const maxExposureUSDT=equity*maxExposurePct/100;
 const qty=Math.min(effectiveRiskBudgetUSDT/stopLossPerUnit,maxExposureUSDT/(entry*(1+fee)));
 const notional=qty*entry;
 const plannedStopLossAtEntryUSDT=qty*stopLossPerUnit;
 if(![qty,notional,plannedStopLossAtEntryUSDT].every(Number.isFinite)||notional<0.01)return null;
 return {qty,notional,stopQuote,simulatedStopExit,stopLossPerUnit,
   riskBudgetUSDT,effectiveRiskBudgetUSDT,riskReservePct,plannedStopLossAtEntryUSDT,
   plannedStopLossPct:100*plannedStopLossAtEntryUSDT/equity,
   entryFee:notional*fee,maxExposureUSDT,feeAwareRiskSizing:true,
   riskModelNote:`Simulated stop-level execution with assumed exit slippage + round-trip fees and ${riskReservePct}% unused gap reserve; gaps, changing depth, funding and liquidation excluded.`};
}
