// Read-only cross-coin coverage. Never sum independent paper accounts,
// synthesize missing trades, or confuse 4H historical studies with saved fills.
const finite=v=>v!==null&&v!==undefined&&!(typeof v==="string"&&!v.trim())&&
 Number.isFinite(Number(v))?Number(v):null;
const OUTPUTS=["baseline","challenger","selective_v3_forward","sui_volume_4h","night_volume_4h","metals_futures_paper"];
const V3_COINS=new Set(["LINK","DOGE","XRP","ARB"]);
function record(x){
 if(!x)return null;
 const verified=finite(x.realizedNetFromEquityUSDT);
 const retained=finite(x.netPnl),realized=verified??retained;
 const closed=Number.isSafeInteger(x.closed)&&x.closed>=0?x.closed:null;
 const reconciliation=x.equityReconciliation??"NOT_AVAILABLE";
 // A positive paper P&L with fewer than 30 exits is NOT a qualified strategy.
 // This is descriptive audit evidence only; it never changes scanner settings.
 const reviewStatus=closed===null?"CLOSED_COUNT_UNVERIFIED":
  closed===0?"NO_SAVED_EXITS":
  reconciliation==="INCOMPLETE_OR_DUPLICATE_SAVED_EXITS"||
  reconciliation==="RETAINED_EXITS_DO_NOT_MATCH_LEDGER_EQUITY"?
   "RECONCILIATION_REVIEW":
  realized!==null&&realized<0?"NEGATIVE_SAVED_PNL":
  closed<30?"SMALL_FORWARD_SAMPLE":"FORWARD_VALIDATION_REQUIRED";
 return {engine:x.engine,closed,
  realizedNetPnlUSDT:realized,
  pnlSource:verified!==null?"SAVED_EQUITY_DELTA":
   retained!==null?"RETAINED_COMPLETED_EXITS":"NOT_VERIFIED",
  retainedExitNetUSDT:retained,
  equityReconciliation:reconciliation,
  wins:x.wins,losses:x.losses,unpricedClosed:x.unpricedClosed,
  duplicates:x.duplicateCandidateExits??0,
  winRatePct:finite(x.winRatePct),profitFactor:finite(x.profitFactor),
  expectancyUSDT:finite(x.expectancy),maxClosedDrawdownUSDT:finite(x.maxClosedDrawdownUSDT),
  stopExits:x.stops??null,observedSpotExitQuotes:x.recordedQuotes??null,
  reviewStatus,reviewMinimumExits:30,
  notQualifiedForLiveTrading:true};
}
export function paperCoinCoverageRow(coin,kind,history,{
 scannerEnabled=null,error=null}={}){
 if(!/^[A-Z0-9]{2,16}$/.test(coin)||
    !["SPOT","DEDICATED_4H","FUTURES_PAPER"].includes(kind))
  throw Error("Invalid per-coin coverage scope");
 if(history&&(history.coin!==coin||
   history.mode!=="READ_ONLY_COIN_PAPER_HISTORY"||
   !Array.isArray(history.engines)||!Array.isArray(history.trades)))
  throw Error("Wrong-coin or invalid saved paper history");
 const expected=kind==="SPOT"?["baseline","challenger",
   ...(V3_COINS.has(coin)?["selective_v3_forward"]:[])]:
  kind==="DEDICATED_4H"?[coin==="SUI"?"sui_volume_4h":"night_volume_4h"]:
   ["metals_futures_paper"];
 if(kind==="DEDICATED_4H"&&!["SUI","NIGHT"].includes(coin))
  throw Error("Unknown dedicated 4H coin");
 if(kind==="FUTURES_PAPER"&&!["XAU","XAG"].includes(coin))
  throw Error("Unknown Futures coin");
 if(kind==="SPOT"&&["SUI","NIGHT","XAU","XAG"].includes(coin))
  throw Error("Dedicated coin cannot appear in active original engine");
 const ledger={};
 for(const eng of expected)
  ledger[eng]=record(history?.engines?.find(x=>x.engine===eng));
 if(history?.engines?.some(x=>!OUTPUTS.includes(x.engine)||!expected.includes(x.engine)))
  throw Error("Unexpected paper engine in coin coverage: "+coin);
 const saved=history?.records??null;
 const state=error?"UNAVAILABLE":
  !history?"NOT_CHECKED":
  Object.values(ledger).some(Boolean)?"SAVED_LEDGER_EXISTS":"NO_SAVED_LEDGER";
 return {coin,kind,scannerEnabled,source:history?.source??null,
  state,records:saved,engines:ledger,historyVerified:!!history,
  error:error?String(error).slice(0,150):null,
  note:kind==="DEDICATED_4H"?
   "4H historical BACKTEST trades are separate, never included here":
   kind==="FUTURES_PAPER"?"Independent Futures research paper ledger":
   "Original, challenger and eligible V3 research paper accounts remain separate"};
}
export function paperCoinCoverageReport(orderedCoins,rows,at=new Date().toISOString()){
 if(!Array.isArray(orderedCoins)||!Array.isArray(rows)||
    new Set(orderedCoins).size!==orderedCoins.length||
    rows.length!==orderedCoins.length||
    orderedCoins.some((coin,i)=>coin!==rows[i]?.coin))
  throw Error("Missing, duplicated, or out-of-order coin coverage");
 const unavailable=rows.filter(x=>x.state==="UNAVAILABLE"||x.state==="NOT_CHECKED");
 return {mode:"READ_ONLY_ALL_COIN_PAPER_COVERAGE",paperOnly:true,liveOrders:false,
  asOf:at,configured:rows.length,checked:rows.length-unavailable.length,
  unavailable:unavailable.map(x=>x.coin),
  withSavedLedgers:rows.filter(x=>x.state==="SAVED_LEDGER_EXISTS").length,
  rows,
  warning:"All configured assets are listed, including disabled and unsupported scanners. Original, challenger and the four V3 research candidates are independent paper accounts, never netted. Gold and silver use a separate Futures provider. Missing ledger or unavailable provider does not mean zero P&L. Historical SUI/NIGHT backtests are separate, never added to forward P&L."};
}
