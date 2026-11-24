// READ-ONLY integrity proof for saved V4 FORWARD paper books.
// This never recalculates a fill, changes a stop, imports a legacy record,
// or calls any exchange. Missing quote is never treated as zero PnL.
import {INTERVAL_MS} from "./config.js";
const valid=n=>typeof n==="number"&&Number.isFinite(n);
const round=n=>valid(n)?Number(n.toFixed(6)):null;
const isTime=n=>Number.isSafeInteger(n)&&n>0;
export function auditV4Position(coin,book,mark=null,now=Date.now()){
 const faults=[],warnings=[];
 const pos=book?.position??null;
 const opened=!!pos;
 const capital=book?.capital,realized=book?.realizedEquity;
 if(!book)return {coin,opened:false,status:"NOT_INITIALIZED",faults:[],warnings:[],
  markStatus:"NO_OPEN_POSITION",verifiedQuotePnlUSDT:null,paperOnly:true};
 if(book.coin!==coin)faults.push("BOOK_COIN_MISMATCH");
 if(book.timeframe!=="30m")faults.push("BOOK_TIMEFRAME_MISMATCH");
 if(!valid(capital)||capital<=0)faults.push("INVALID_SEED_CAPITAL");
 if(!valid(realized)||realized<0)faults.push("INVALID_REALIZED_EQUITY");
 if(!Array.isArray(book.trades)||!Array.isArray(book.events))
  faults.push("INVALID_SAVED_HISTORY");
 // Only a complete retained V4 exit list can reconcile lifetime equity.
 // After the 300-trade retention cap, report uncertainty instead of
 // treating the missing oldest trades as zero.
 let equityReconciliation="NOT_VERIFIED";
 if(Array.isArray(book.trades)&&valid(capital)&&valid(realized)){
  if(book.trades.length>=300){
   warnings.push("RETAINED_EXIT_CAP_LIFETIME_EQUITY_NOT_RECONCILABLE");
   equityReconciliation="RETAINED_EXIT_CAP";
  }else{
   let total=0,okay=true;
   const seen=new Set();
   for(const trade of book.trades){
    if(!trade||!valid(trade.netPnl)||trade.coin!==coin||
       !Number.isFinite(Date.parse(trade.entryTime))||
       !Number.isFinite(Date.parse(trade.exitTime))||
       Date.parse(trade.exitTime)<Date.parse(trade.entryTime)){
     okay=false;faults.push("INVALID_SAVED_V4_EXIT");break;
    }
    const key=[trade.coin,trade.entryTime,trade.exitTime,trade.side,
     trade.entryPrice,trade.exitPrice,trade.qty].join("|");
    if(seen.has(key)){okay=false;faults.push("DUPLICATED_SAVED_EXIT");break;}
    seen.add(key);total+=trade.netPnl;
   }
   if(okay){
    const difference=capital+total-realized;
    if(Math.abs(difference)>1e-5){
     equityReconciliation="MISMATCH";faults.push("REALIZED_EQUITY_V4_EXIT_SUM_MISMATCH");
    }else equityReconciliation="MATCH";
   }
  }
 }
 if(!opened)return {coin,opened:false,equityReconciliation,
  status:faults.length?"INVALID_SAVED_LEDGER":"NO_OPEN_POSITION",
  faults,warnings,markStatus:"NO_OPEN_POSITION",
  verifiedQuotePnlUSDT:null,paperOnly:true};
 const side=pos.side,entry=pos.entry,stop=pos.stop,target=pos.target,qty=pos.qty;
 if(![1,-1].includes(side))faults.push("INVALID_POSITION_SIDE");
 if(!valid(entry)||entry<=0||!valid(qty)||qty<=0)
  faults.push("INVALID_ENTRY_PRICE_OR_QTY");
 if(!valid(stop)||!valid(target)||stop<=0||target<=0||
   (side===1&&!(stop<entry&&entry<target))||
   (side===-1&&!(target<entry&&entry<stop)))
  faults.push("INVALID_STOP_TARGET_ORIENTATION");
 const tf=INTERVAL_MS["30m"],signal=pos.signalCandleStart,t=pos.entryTime;
 if(!isTime(signal)||!isTime(t))faults.push("MISSING_ENTRY_SIGNAL_TIMESTAMP");
 else if(t<signal+tf||t>=signal+2*tf)
  faults.push("ENTRY_OUTSIDE_SIGNAL_NEXT_BAR");
 if(isTime(t)&&t>now+1000)faults.push("ENTRY_TIMESTAMP_FUTURE");
 if(pos.entryQuoteSource!=="OBSERVED_SPOT_BOOK")
  faults.push("ENTRY_OBSERVED_QUOTE_SOURCE_NOT_VERIFIED");
 if(pos.feeAwareRiskSizing!==true)
  faults.push("RISK_SIZING_FLAG_NOT_VERIFIED");
 if(!valid(pos.entryFee)||pos.entryFee<0)
  faults.push("ENTRY_FEE_NOT_RECORDED");
 const budget=pos.riskBudgetUSDT,planned=pos.plannedStopLossAtEntryUSDT;
 if(!valid(budget)||budget<=0||!valid(planned)||planned<=0)
  faults.push("PLANNED_RISK_NOT_RECORDED");
 else if(planned>budget+1e-7)
  faults.push("PLANNED_RISK_EXCEEDS_BUDGET");
 if(!valid(pos.entrySpreadBps)||pos.entrySpreadBps<0)
  warnings.push("ENTRY_SPREAD_NOT_VERIFIED");
 if(!valid(pos.entryQuoteAgeMs)||pos.entryQuoteAgeMs<0||pos.entryQuoteAgeMs>1500)
  warnings.push("ENTRY_QUOTE_AGE_UNVERIFIED");
 const markStatus=typeof mark?.markStatus==="string"?mark.markStatus:"QUOTE_UNAVAILABLE";
 const priced=markStatus==="FRESH_EXECUTABLE_SIDE_ESTIMATE"&&
  valid(mark?.netUnrealizedUSDT)&&valid(mark?.quoteAgeMs)&&
  mark.quoteAgeMs>=0&&mark.quoteAgeMs<=1500;
 if(!priced)warnings.push("OPEN_PNL_NOT_FRESHLY_PRICED");
 return {coin,opened:true,paperOnly:true,
  status:faults.length?"INVALID_SAVED_POSITION":priced?"VERIFIED_OPEN_PAPER_WITH_FRESH_MARK":"VERIFIED_OPEN_PAPER_MARK_UNAVAILABLE",
  faults,warnings,equityReconciliation,side:side===1?"LONG":side===-1?"SHORT":"UNKNOWN",
  entry:valid(entry)?entry:null,stop:valid(stop)?stop:null,
  target:valid(target)?target:null,qty:valid(qty)?qty:null,
  entryQuoteSource:pos.entryQuoteSource??null,
  enteredAt:isTime(t)?new Date(t).toISOString():null,
  originatingClosedSignalAt:isTime(signal)?new Date(signal+tf).toISOString():null,
  riskBudgetUSDT:round(budget),
  plannedStopLossAtEntryUSDT:round(planned),
  initialEntryFeeUSDT:round(pos.entryFee),
  entrySpreadBps:round(pos.entrySpreadBps),
  modeledUnrealizedUSDT:priced?round(mark.netUnrealizedUSDT):null,
  markStatus,quoteAgeMs:valid(mark?.quoteAgeMs)?mark.quoteAgeMs:null,
  noRealOrders:true,noHistoricalTradeImport:true,
  note:"Validation of SAVED paper position, not execution; a fresh top-book bid/ask mark is hypothetical and expires after 1.5 seconds. Stop fills may slip/gap or use OHLC fallback."};
}
export function auditV4PortfolioPositions(books,marksByCoin={},now=Date.now()){
 const coins={},total={configured:0,open:0,validatedOpen:0,invalidOpen:0,
  freshMarked:0,unpricedOpen:0,plannedRiskUSDT:0,errors:[]};
 for(const [coin,book]of Object.entries(books??{})){
  const row=auditV4Position(coin,book,marksByCoin[coin],now);
  total.configured++;coins[coin]=row;
  if(row.opened){
   total.open++;
   if(row.faults.length){total.invalidOpen++;total.errors.push({coin,faults:row.faults});}
   else total.validatedOpen++;
   if(row.modeledUnrealizedUSDT!==null)total.freshMarked++;
   else total.unpricedOpen++;
   if(valid(row.riskBudgetUSDT))total.plannedRiskUSDT+=row.riskBudgetUSDT;
  }
 }
 total.plannedRiskUSDT=round(total.plannedRiskUSDT);
 return {mode:"V4_SAVED_OPEN_POSITION_INTEGRITY",paperOnly:true,
  olderLedgerIncluded:false,forwardSavedV4Only:true,noRealOrders:true,
  total,coins,warning:"No trade history is imported. Missing executable quotes leave marks unpriced; plan-risk sums are NOT realized losses, and do not account for gaps/funding/borrow."};
}
