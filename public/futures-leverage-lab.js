/* Educational calculator only. Does not call any broker/exchange API. */
(function installFuturesLeverageLab(root){
 "use strict";
 const DEFAULT_LEVERAGE_STEPS=Object.freeze([1,2,3,5,10]);
 const finite=value=>typeof value==="number"&&Number.isFinite(value);
 function calculate(input={}){
  const equityUSDT=Number(input.equityUSDT);
  const marginBudgetUSDT=Number(input.marginBudgetUSDT);
  const entryPrice=Number(input.entryPrice);
  const stopPrice=Number(input.stopPrice);
  const roundTripFeeBps=input.roundTripFeeBps==null||input.roundTripFeeBps===""?0:Number(input.roundTripFeeBps);
  const holdingFundingBps=input.holdingFundingBps==null||input.holdingFundingBps===""?0:Number(input.holdingFundingBps);
  const leverageSteps=Array.isArray(input.leverageSteps)?input.leverageSteps:DEFAULT_LEVERAGE_STEPS;
  if(![equityUSDT,marginBudgetUSDT,entryPrice,stopPrice,roundTripFeeBps,holdingFundingBps].every(finite))
   throw new TypeError("All leverage-lab inputs must be finite numbers.");
  if(equityUSDT<=0||marginBudgetUSDT<=0||marginBudgetUSDT>equityUSDT)
   throw new RangeError("Virtual equity and margin budget must be positive; margin budget cannot exceed virtual equity.");
  if(entryPrice<=0||stopPrice<=0||entryPrice===stopPrice)
   throw new RangeError("Entry and stop must be positive and different.");
  if(roundTripFeeBps<0||holdingFundingBps<0)
   throw new RangeError("Fee and funding assumptions cannot be negative.");
  if(!leverageSteps.length||leverageSteps.some(x=>!finite(x)||x<1||x>125))
   throw new RangeError("Leverage scenarios must be between 1x and 125x.");
  const stopDistancePct=Math.abs(entryPrice-stopPrice)/entryPrice*100;
  const allInCostBps=roundTripFeeBps+holdingFundingBps;
  const costRate=allInCostBps/10000;
  const scenarios=leverageSteps.map(leverage=>{
   // Case A: keep the same position notional. Leverage only changes required
   // initial margin; gross stop loss and wallet loss do not change.
   const fixedNotionalUSDT=marginBudgetUSDT;
   const fixedNotionalMarginUSDT=fixedNotionalUSDT/leverage;
   const fixedNotionalGrossStopLossUSDT=fixedNotionalUSDT*stopDistancePct/100;
   const fixedNotionalCostUSDT=fixedNotionalUSDT*costRate;
   const fixedNotionalTotalStopLossUSDT=fixedNotionalGrossStopLossUSDT+fixedNotionalCostUSDT;

   // Case B: keep the same margin budget. Notional and stop-loss risk scale
   // linearly with leverage. This is the aggressive sizing case.
   const fixedMarginUSDT=marginBudgetUSDT;
   const fixedMarginNotionalUSDT=fixedMarginUSDT*leverage;
   const fixedMarginGrossStopLossUSDT=fixedMarginNotionalUSDT*stopDistancePct/100;
   const fixedMarginCostUSDT=fixedMarginNotionalUSDT*costRate;
   const fixedMarginTotalStopLossUSDT=fixedMarginGrossStopLossUSDT+fixedMarginCostUSDT;
   return {
    leverage,
    fixedNotional:{
     notionalUSDT:fixedNotionalUSDT,
     initialMarginUSDT:fixedNotionalMarginUSDT,
     grossStopLossUSDT:fixedNotionalGrossStopLossUSDT,
     estimatedCostsUSDT:fixedNotionalCostUSDT,
     totalStopLossUSDT:fixedNotionalTotalStopLossUSDT,
     equityLossPct:fixedNotionalTotalStopLossUSDT/equityUSDT*100,
     marginROEAtStopPct:fixedNotionalTotalStopLossUSDT/fixedNotionalMarginUSDT*100
    },
    fixedMargin:{
     initialMarginUSDT:fixedMarginUSDT,
     notionalUSDT:fixedMarginNotionalUSDT,
     grossStopLossUSDT:fixedMarginGrossStopLossUSDT,
     estimatedCostsUSDT:fixedMarginCostUSDT,
     totalStopLossUSDT:fixedMarginTotalStopLossUSDT,
     equityLossPct:fixedMarginTotalStopLossUSDT/equityUSDT*100,
     marginROEAtStopPct:fixedMarginTotalStopLossUSDT/fixedMarginUSDT*100
    }
   };
  });
  return {
   mode:"HYPOTHETICAL_FUTURES_MARGIN_SCENARIOS",
   paperOnly:true,realOrders:false,changesStrategySizing:false,
   equityUSDT,marginBudgetUSDT,entryPrice,stopPrice,stopDistancePct,
   roundTripFeeBps,holdingFundingBps,allInCostBps,
   liquidationPrice:null,maintenanceMarginRate:null,
   liquidationEstimateAvailable:false,
   scenarios,
   note:"Linear arithmetic only. No exchange leverage brackets, maintenance margin, mark-price liquidation, cross-wallet positions, contract multipliers, fee tier or live funding stream are applied. A liquidation price is intentionally not estimated."
  };
 }
 root.BasitFuturesLeverageLab=Object.freeze({calculate,leverageSteps:DEFAULT_LEVERAGE_STEPS});
})(window);
