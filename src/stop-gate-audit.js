import {quoteIsFresh,detectSpotQuoteTouch} from "./spot-quotes.js";
import {applySpotPaperExit} from "./spot-paper-exit.js";

// Pure read-only diagnosis of whether the NEXT observed Spot quote could satisfy
// a saved paper exit gate. No market orders, no fake fills, no ledger mutation.
// A stale quote is an UNKNOWN outcome, NOT proof that a stop/target was hit.
export function auditPaperStopGates(baselineState,challengerState,quotes,costs={},now=Date.now()){
 const states=[],missing=[],blocked=[],ready=[],mismatches=[];
 let fresh=0,untouched=0;
 const observe=(engine,coin,book)=>{
  if(!book?.position)return;
  const p=book.position,q=quotes?.get?.(coin)??null;
  const side=Number(p.side)===1?"LONG":Number(p.side)===-1?"SHORT":"INVALID";
  const base={engine,coin,side,stop:p.stop??null,
    target:p.target??null,targetActive:p.exitMode!=="atr_trail",
    trailArmed:!!p.trailActive,qty:p.qty??null,
    quoteAgeMs:q&&Number.isSafeInteger(q.receivedAt)?now-q.receivedAt:null};
  if(!q||!quoteIsFresh(q,now,1500)){
   const x={...base,state:"QUOTE_UNCERTAIN",reason:q?"STALE_OR_FUTURE_QUOTE":"NO_QUOTE",
     observedExitQuote:null,quoteFresh:false};
   missing.push(x);states.push(x);return;
  }
  fresh++;
  if(q.coin!==coin||q.symbol!==coin+"USDT"){
   const x={...base,state:"INVALID_SOURCE",reason:"QUOTE_SYMBOL_MISMATCH",
     observedExitQuote:null,quoteFresh:true};
   mismatches.push(x);states.push(x);return;
  }
  const observedExitQuote=Number(p.side)===1?q.bid:q.ask;
  const touch=detectSpotQuoteTouch(p,q,now);
  if(!touch){
   untouched++;states.push({...base,state:"LEVEL_NOT_TOUCHED",reason:"NONE",
     observedExitQuote,quoteFresh:true});return;
  }
  const maxSpreadBps=engine==="challenger"?25:100;
  const decision=applySpotPaperExit(book,q,costs,now,{maxAgeMs:1500,maxSpreadBps});
  if(decision.changed){
   const x={...base,state:"TOUCH_READY_NOT_YET_SAVED",reason:touch.reason,
    observedExitQuote,spreadBps:q.spreadBps,quoteFresh:true};
   ready.push(x);states.push(x);return;
  }
  const x={...base,state:"TOUCH_BLOCKED",reason:decision.reason,
   observedExitQuote,spreadBps:q.spreadBps,
   visibleExitQuantity:Number(p.side)===1?q.bidQty:q.askQty,
   quoteFresh:true,observedAt:new Date(q.receivedAt).toISOString()};
  blocked.push(x);states.push(x);
 };
 for(const [coin,prof] of Object.entries(baselineState?.coins??{}))
  if(prof?.enabled===true)observe("baseline",coin,baselineState?.paper?.[coin]);
 for(const [coin,item] of Object.entries(challengerState?.coins??{}))
  if(baselineState?.coins?.[coin]?.enabled===true)
   observe("challenger",coin,item?.book);
 return {mode:"READ_ONLY_SIMULATED_STOP_GATE_AUDIT",liveOrders:false,
  at:new Date(now).toISOString(),openPositions:states.length,freshQuotes:fresh,
  untouched,quoteUncertain:missing.length,blockedTouchCount:blocked.length,
  readyTouchCount:ready.length,invalidSourceCount:mismatches.length,
  blockedTouches:blocked,quoteUncertainPositions:missing,
  touchesReadyButNotConfirmedSaved:ready,invalidSources:mismatches,
  warning:"A blocked touched stop is NOT an executed exit. Stale quotes imply unknown execution status. Binance Spot quote depth is not proof of derivatives liquidity; actual broker fills, gaps and slippage are unverified.",
  positions:states};
}
