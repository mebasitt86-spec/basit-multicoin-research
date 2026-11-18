// ORIGINAL SPOT paper portfolio-only defensive sizing.
// Evidence is the saved, independently recorded paper exits, NOT backtests or
// a forecast. No saved profiles, trades, signals or open positions are mutated.
import {originalLossRiskProfile} from "./original-loss-risk-guard.js";

const LOOKBACK_MS=72*3600000;
const EXCLUDE=new Set(["SUI","NIGHT","XAU","XAG","TON"]);
const LIMITS=Object.freeze({minVerifiedExits:25,minDistinctCoins:5,
 lossRate:0.62,minNetLossUSDT:20,lookbackHours:72,
 maxRiskPct:0.25,maxExposurePct:7.5});
const finite=n=>typeof n==="number"&&Number.isFinite(n);
const round=n=>Math.round(n*1000)/1000;
const validTime=n=>Number.isFinite(n)&&n>0;
export function originalPortfolioLossDefense(state,now=Date.now()){
 const defaults={mode:"ORIGINAL_RECENT_PORTFOLIO_DEFENSIVE_PAPER_ONLY",
  paperOnly:true,realOrders:false,lookbackHours:LIMITS.lookbackHours,
  verifiedExits:0,distinctCoins:0,losses:0,wins:0,netUSDT:0,
  lossRate:null,active:false,reason:"INSUFFICIENT_VERIFIED_EVIDENCE",
  thresholds:{...LIMITS},existingPositionsUnchanged:true,
  savedProfilesUnchanged:true,noProvenProfitability:true};
 if(!validTime(now)||!state?.coins||typeof state.coins!=="object"||
   !state?.paper||typeof state.paper!=="object")return defaults;
 const verified=[];
 for(const [coin,profile] of Object.entries(state.coins)){
  if(EXCLUDE.has(coin)||profile?.enabled!==true)continue;
  const trades=state.paper[coin]?.trades;
  if(!Array.isArray(trades))continue;
  for(const trade of trades){
   const at=Date.parse(String(trade?.exitTime??""));
   if(!validTime(at)||at>now||at<now-LOOKBACK_MS||
     !finite(trade?.netPnl)||!finite(trade?.entryFee)||!finite(trade?.exitFee)||
     trade?.entryExecutionSource!=="OBSERVED_SPOT_BOOK"||
     trade?.executionSource!=="BINANCE_SPOT_BEST_BID_ASK"||
     !["LONG","SHORT"].includes(trade?.side))continue;
   verified.push({coin,net:trade.netPnl});
  }
 }
 const count=verified.length,unique=new Set(verified.map(x=>x.coin)).size;
 const losses=verified.filter(x=>x.net<0).length,wins=verified.filter(x=>x.net>0).length;
 const net=round(verified.reduce((n,x)=>n+x.net,0)),lossRate=count?losses/count:null;
 const enough=count>=LIMITS.minVerifiedExits&&unique>=LIMITS.minDistinctCoins;
 const active=enough&&lossRate>=LIMITS.lossRate&&net<=-LIMITS.minNetLossUSDT;
 const reason=!enough?"INSUFFICIENT_VERIFIED_EVIDENCE":
  active?"WIDESPREAD_RECENT_VERIFIED_PORTFOLIO_LOSSES":
  "PORTFOLIO_DRAWDOWN_THRESHOLD_NOT_MET";
 return {...defaults,verifiedExits:count,distinctCoins:unique,losses,wins,
  netUSDT:net,lossRate:lossRate===null?null:round(lossRate),
  active,reason,
  cap:{riskPct:LIMITS.maxRiskPct,maxExposurePct:LIMITS.maxExposurePct},
  evidence:"SAVED_QUOTES_BOTH_SIDES_WITH_FINITE_ENTRY_AND_EXIT_FEES"};
}

export function effectiveOriginalPaperRisk(book,profile,state,now=Date.now()){
 const local=originalLossRiskProfile(book,profile,now);
 const portfolio=originalPortfolioLossDefense(state,now);
 // Never raise risk/exposure. A portfolio loss signal cannot force a side,
 // stop, order, trade delay, or change a historical record.
 if(!portfolio.active)return {...local,portfolioActive:false,
  portfolioReason:portfolio.reason,portfolioVerifiedExits:portfolio.verifiedExits};
 const effective={...local.profile,
  riskPct:Math.min(local.profile.riskPct,LIMITS.maxRiskPct),
  maxExposurePct:Math.min(local.profile.maxExposurePct,LIMITS.maxExposurePct)};
 return {...local,profile:effective,
  active:local.active||effective.riskPct<profile.riskPct||
   effective.maxExposurePct<profile.maxExposurePct,
  portfolioActive:true,portfolioReason:portfolio.reason,
  portfolioVerifiedExits:portfolio.verifiedExits,
  reason:local.active?local.reason+"+PORTFOLIO_DEFENSIVE_CAP":
   "PORTFOLIO_DEFENSIVE_CAP_AFTER_VERIFIED_LOSSES"};
}
