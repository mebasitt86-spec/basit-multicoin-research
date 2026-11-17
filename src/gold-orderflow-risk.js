// Observed Binance XAUUSDT Futures microstructure, research-only.
// L2 resting-limit-order snapshots are NOT hidden stops or all global gold liquidity.
// No signal or execution is authorized by this file.
const valid=n=>typeof n==="number"&&Number.isFinite(n);
const rounded=(n,d=5)=>Number(n.toFixed(d));

export function inspectGoldDepth(payload,now=Date.now()){
 const d=payload;
 const eventTime=Number(d?.E??d?.T);
 if(!Number.isSafeInteger(eventTime)||eventTime>now+1000||now-eventTime>3500||
   !Number.isSafeInteger(Number(d?.lastUpdateId??d?.u))||
   !Array.isArray(d?.bids??d?.b)||!Array.isArray(d?.asks??d?.a))return null;
 const extract=side=>{
  const a=d[side]??d[side==="bids"?"b":"a"];
  if(a.length<5||a.length>20)return null;
  const rows=a.map(x=>Array.isArray(x)&&x.length>=2?[Number(x[0]),Number(x[1])]:null);
  if(rows.some(x=>!x||!valid(x[0])||!valid(x[1])||x[0]<=0||x[1]<0))return null;
  return rows;
 };
 const bids=extract("bids"),asks=extract("asks");
 if(!bids||!asks||bids[0][0]>=asks[0][0]||
  bids.some((x,i)=>i>0&&x[0]>=bids[i-1][0])||
  asks.some((x,i)=>i>0&&x[0]<=asks[i-1][0]))return null;
 const sum=(a,n)=>a.slice(0,n).reduce((total,[p,q])=>total+q,0);
 const b5=sum(bids,5),a5=sum(asks,5),b20=sum(bids,bids.length),a20=sum(asks,asks.length);
 if(!(b20>0&&a20>0))return null;
 return {source:"BINANCE_XAUUSDT_FUTURES_VISIBLE_LIMIT_DEPTH",
  eventTime,updateId:Number(d.lastUpdateId??d.u),levels:Math.min(bids.length,asks.length),
  bestBid:bids[0][0],bestAsk:asks[0][0],
  bidQty5:rounded(b5),askQty5:rounded(a5),
  bidQty20:rounded(b20),askQty20:rounded(a20),
  imbalance5:rounded((b5-a5)/(b5+a5||1),4),
  imbalance20:rounded((b20-a20)/(b20+a20),4),
  strongestBid:bids.reduce((best,x)=>x[1]>best[1]?x:best,bids[0])[0],
  strongestAsk:asks.reduce((best,x)=>x[1]>best[1]?x:best,asks[0])[0],
  visibleOnly:true,canSeeHiddenStops:false};
}

export class GoldOrderflowResearch {
 constructor(){this.depth=null;this.lastUpdateId=0;this.tape=[];this.lastTradeId=-1;this.totalTrades=0;
  this.quality={invalidDepth:0,invalidTrades:0};this.lastDataAt=null;}
 ingestDepth(payload,now=Date.now()){
  const value=inspectGoldDepth(payload,now);
  if(!value||value.updateId<=this.lastUpdateId){this.quality.invalidDepth++;return false;}
  this.depth=value;this.lastUpdateId=value.updateId;this.lastDataAt=now;return true;
 }
 ingestAggTrade(payload,now=Date.now()){
  const d=payload;
  const at=Number(d?.E??d?.T),id=Number(d?.a),qty=Number(d?.q),px=Number(d?.p);
  if(!Number.isSafeInteger(at)||at>now+1000||now-at>3500||!Number.isSafeInteger(id)||
    id<=this.lastTradeId||!valid(qty)||qty<=0||!valid(px)||px<=0||
    typeof d.m!=="boolean"){
   this.quality.invalidTrades++;return false;
  }
  this.lastTradeId=id;
  this.tape.push({at,qty,side:d.m?"SELL":"BUY"});
  this.totalTrades++;this.lastDataAt=now;
  // Avoid O(n) filtering for every tick when trading activity surges.
  if(this.tape.length>30000)this.tape=this.tape.slice(-20000);
  if(!this.lastPruneAt||now-this.lastPruneAt>=2000){
   this.tape=this.tape.filter(t=>t.at>=now-300000);
   this.lastPruneAt=now;
  }
  return true;
 }
 snapshot(now=Date.now()){
  const depth=this.depth&&now>=this.depth.eventTime&&now-this.depth.eventTime<=3500?
   {...this.depth}:null;
  const summary=period=>{
   const trades=this.tape.filter(t=>t.at<=now&&t.at>=now-period);
   const b=trades.filter(t=>t.side==="BUY").reduce((s,t)=>s+t.qty,0),
    s=trades.filter(t=>t.side==="SELL").reduce((s,t)=>s+t.qty,0);
   const total=b+s;
   return {trades:trades.length,buyQty:rounded(b),sellQty:rounded(s),
    aggressiveDelta:total>0?rounded((b-s)/total,4):null,
    evidenceReady:trades.length>=30&&b>0&&s>0};
  };
  return {source:"BINANCE_XAUUSDT_FUTURES_FORWARD_OBSERVATIONS",
   depth,taker60s:summary(60000),taker5m:summary(300000),
   totalTrades:this.totalTrades,lastDataAt:this.lastDataAt,
   dataQuality:{...this.quality},
   useForAutoEntries:false,qualified:false,
   caveat:"Binance visible limit-order snapshots and executed taker trades, not all pending orders; do not treat imbalance as a guaranteed reversal."};
 }
}

export function assessGoldCostAndRisk({equity,plan,signal,quote,trades,now=Date.now(),
 startingCapital=1000,feeRate=0.0005,slippageRate=0.00025,maxDailyLossPct=1,maxEntriesPerDay=5}){
 const reasons=[];
 if(!valid(equity)||equity<=0||!valid(startingCapital)||startingCapital<=0)
  return {allowed:false,reasons:["INVALID_EQUITY"],netRewardRisk:null,estimatedWorstLossUSDT:null};
 if(!plan||!signal||!["LONG","SHORT"].includes(plan.side)||plan.side!==signal.side)
  return {allowed:false,reasons:["INVALID_PLAN_OR_SIGNAL"],netRewardRisk:null,estimatedWorstLossUSDT:null};
 if(!quote||![quote.ask,quote.bid,quote.mark].every(valid)||
    !(quote.ask>=quote.bid&&quote.bid>0&&quote.mark>0))
  reasons.push("INVALID_QUOTE");
 const side=plan.side,open=plan.entry,stop=plan.stop,target=plan.target,qty=plan.qty;
 if(![open,stop,target,qty].every(valid)||qty<=0||!(side==="LONG"?stop<open&&target>open:stop>open&&target<open))
  return {allowed:false,reasons:["INVALID_STOP_OR_TARGET"],netRewardRisk:null,estimatedWorstLossUSDT:null};
 const stopDistance=Math.abs(open-stop),rewardDistance=Math.abs(target-open);
 const exitCostStop=stop*feeRate+stop*slippageRate;
 const entryCost=open*feeRate;
 const exitCostTarget=target*feeRate+target*slippageRate;
 const worstLossPerUnit=stopDistance+entryCost+exitCostStop;
 const netWinPerUnit=rewardDistance-entryCost-exitCostTarget;
 const maxLoss=worstLossPerUnit*qty;
 const rr=netWinPerUnit/worstLossPerUnit;
 const maxRisk=equity*.0025;
 if(maxLoss>maxRisk+.002)reasons.push("TOTAL_COST_ADJUSTED_RISK_OVER_0_25PCT");
 if(!(rr>=1.20))reasons.push("EXPECTED_NET_REWARD_RISK_BELOW_1_20");
 if(quote&&valid(quote.spreadPct)&&quote.spreadPct>.035)reasons.push("SPREAD_OVER_3_5_BPS");
 const today=new Date(now).toISOString().slice(0,10),records=(Array.isArray(trades)?trades:[])
  .filter(x=>Number.isFinite(Date.parse(x.exitTime))&&x.exitTime.slice(0,10)===today&&valid(x.netPnl));
 const todayNet=records.reduce((s,t)=>s+t.netPnl,0);
 if(todayNet<=-(startingCapital*maxDailyLossPct/100))reasons.push("DAILY_REALIZED_LOSS_LIMIT");
 if(records.length>=maxEntriesPerDay)reasons.push("DAILY_TRADE_LIMIT");
 if(records.length>=3&&records.slice(-3).every(x=>x.netPnl<0))
  reasons.push("THREE_CONSECUTIVE_LOSSES_TODAY");
 return {allowed:reasons.length===0,reasons,netRewardRisk:rounded(rr,3),
  estimatedWorstLossUSDT:rounded(maxLoss,4),
  estimatedNetTargetGainUSDT:rounded(netWinPerUnit*qty,4),
  dailyRealizedPnlUSDT:rounded(todayNet,3),
  dailyClosedCount:records.length,
  note:"Model estimate only: unexpected gaps, market dislocations and unmodeled funding can exceed the limit."};
}
