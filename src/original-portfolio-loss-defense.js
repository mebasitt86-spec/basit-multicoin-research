// ORIGINAL SPOT paper portfolio-only defensive sizing.
// Evidence is the saved, independently recorded paper exits, NOT backtests or
// a forecast. No saved profiles, trades, signals or open positions are mutated.
import {originalLossRiskProfile} from "./original-loss-risk-guard.js";
import {originalDirectionalLossDefense,effectiveDirectionalEntryLimits} from "./original-directional-loss-defense.js";

const LOOKBACK_MS=72*3600000;
const EXCLUDE=new Set(["SUI","NIGHT","XAU","XAG","TON"]);
const LIMITS=Object.freeze({minVerifiedExits:25,minDistinctCoins:5,
 lossRate:0.62,minNetLossUSDT:20,lookbackHours:72,
 defensiveMinNetReferenceR:1.20,
 maxRiskPct:0.25,maxExposurePct:7.5,
 criticalMinVerifiedExits:50,criticalMinDistinctCoins:8,
 criticalLossRate:0.82,criticalMinNetLossUSDT:75,
 criticalMaxRiskPct:0.10,criticalMaxExposurePct:3,
 criticalMinNetReferenceR:1.35});
const finite=n=>typeof n==="number"&&Number.isFinite(n);
const round=n=>Math.round(n*1000)/1000;
const validTime=n=>Number.isFinite(n)&&n>0;
export function originalPortfolioLossDefense(state,now=Date.now()){
 const defaults={mode:"ORIGINAL_RECENT_PORTFOLIO_DEFENSIVE_PAPER_ONLY",
  paperOnly:true,realOrders:false,lookbackHours:LIMITS.lookbackHours,
  verifiedExits:0,distinctCoins:0,losses:0,wins:0,netUSDT:0,
  lossRate:null,active:false,criticalActive:false,
  tier:"NONE",entryLimits:{},reason:"INSUFFICIENT_VERIFIED_EVIDENCE",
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
 // Large, widespread VERIFIED net losses warrant a defensive cap even when
 // several profitable exits keep the loss COUNT just below a fixed ratio.
 // A high win rate never cancels actual negative net expectancy.
 const active=enough&&net<=-LIMITS.minNetLossUSDT;
 const criticalActive=active&&count>=LIMITS.criticalMinVerifiedExits&&
  unique>=LIMITS.criticalMinDistinctCoins&&lossRate>=LIMITS.criticalLossRate&&
  net<=-LIMITS.criticalMinNetLossUSDT;
 const tier=criticalActive?"CRITICAL_DRAWDOWN":active?"DEFENSIVE":"NONE";
 const cap=criticalActive?
  {riskPct:LIMITS.criticalMaxRiskPct,maxExposurePct:LIMITS.criticalMaxExposurePct}:
  {riskPct:LIMITS.maxRiskPct,maxExposurePct:LIMITS.maxExposurePct};
 const entryLimits=criticalActive?{minNetReferenceR:LIMITS.criticalMinNetReferenceR}:
   active?{minNetReferenceR:LIMITS.defensiveMinNetReferenceR}:{};
 const reason=!enough?"INSUFFICIENT_VERIFIED_EVIDENCE":
  active?"WIDESPREAD_RECENT_VERIFIED_PORTFOLIO_LOSSES":
  "PORTFOLIO_DRAWDOWN_THRESHOLD_NOT_MET";
 return {...defaults,verifiedExits:count,distinctCoins:unique,losses,wins,
  netUSDT:net,lossRate:lossRate===null?null:round(lossRate),
  active,criticalActive,tier,reason,cap,entryLimits,
  activationBasis:"VERIFIED_NEGATIVE_NET_ACROSS_AT_LEAST_5_COINS_AND_25_EXITS",
  lossCountRatioIsDiagnosticOnly:true,
  evidence:"SAVED_QUOTES_BOTH_SIDES_WITH_FINITE_ENTRY_AND_EXIT_FEES"};
}

export function effectiveOriginalPaperRisk(book,profile,state,now=Date.now()){
 const local=originalLossRiskProfile(book,profile,now);
 const portfolio=originalPortfolioLossDefense(state,now);
 let effective=local.profile,entryLimits={};
 // Existing verified portfolio loss protection remains the first cap.
 if(portfolio.active){
  effective={...effective,
   riskPct:Math.min(effective.riskPct,portfolio.cap.riskPct),
   maxExposurePct:Math.min(effective.maxExposurePct,portfolio.cap.maxExposurePct)};
  entryLimits={...portfolio.entryLimits};
 }
 // A new pending LONG can only be sized using previous REALIZED LONG exits.
 // An existing position is NEVER changed, and a bad LONG never flips SHORT.
 const pending=book?.position?null:
  Number(book?.pendingSignal)===1?"LONG":
  Number(book?.pendingSignal)===-1?"SHORT":null;
 const sideAudit=originalDirectionalLossDefense(state,now);
 const directional=effectiveDirectionalEntryLimits(effective,entryLimits,
  sideAudit,pending);
 effective=directional.profile;
 entryLimits=directional.entryLimits;
 const active=local.active||effective.riskPct<profile.riskPct||
  effective.maxExposurePct<profile.maxExposurePct;
 const reason=[local.active?local.reason:null,
  portfolio.active?"PORTFOLIO_"+portfolio.tier+"_CAP":null,
  directional.active?"VERIFIED_"+pending+"_SIDE_LOSS_DEFENSE":null]
  .filter(Boolean).join("+")||local.reason;
 return {...local,profile:effective,active,reason,
  portfolioActive:portfolio.active,portfolioCritical:portfolio.criticalActive,
  portfolioTier:portfolio.tier,portfolioReason:portfolio.reason,
  portfolioVerifiedExits:portfolio.verifiedExits,
  directionalActive:directional.active,directionalSide:directional.side,
  directionalEvidence:pending?sideAudit.directions[pending]:null,
  entryLimits};
}
