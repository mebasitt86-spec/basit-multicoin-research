// Read-only explanation of a SAVED XAU paper entry from candles known at entry.
// This is not a strategy, order-book feed, reversal instruction, or profitability claim.
const TF_MS=30*60*1000;
const finite=n=>typeof n==="number"&&Number.isFinite(n);
const round=(n,d=4)=>Number(n.toFixed(d));

export function explainGoldPaperEntry(bars,trade){
 if(!Array.isArray(bars)||bars.length<26||!trade||!["SHORT","LONG"].includes(trade.side))return null;
 const entryAt=Date.parse(trade.entryTime??"");
 if(!Number.isFinite(entryAt))return null;
 // The independent metals engine enters after the last CLOSED 30m candle.
 const signalOpen=Math.floor(entryAt/TF_MS)*TF_MS-TF_MS;
 if(entryAt<signalOpen+TF_MS||entryAt-signalOpen-TF_MS>120000)return null;
 const i=bars.findIndex(x=>x.time===signalOpen);
 if(i<25)return null;
 const required=["open","high","low","close","volume"];
 if(bars.slice(0,i+1).some((b,j)=>!finite(b.time)||required.some(k=>!finite(b[k]))||
    b.high<Math.max(b.open,b.close)||b.low>Math.min(b.open,b.close)||b.low<=0||
    (j&&b.time<=bars[j-1].time)))return null;
 const b=bars[i],prior16=bars.slice(i-16,i),prior25=bars.slice(i-25,i);
 const priorLow=Math.min(...prior16.map(x=>x.low)),priorHigh=Math.max(...prior16.map(x=>x.high));
 const range=b.high-b.low;
 if(!(range>0))return null;
 const lowerWick=(Math.min(b.open,b.close)-b.low)/range;
 const upperWick=(b.high-Math.max(b.open,b.close))/range;
 const closePosition=(b.close-b.low)/range;
 const meanVol=prior25.reduce((s,x)=>s+x.volume,0)/25;
 let fast=bars[0].close,slow=fast;
 for(let j=1;j<=i;j++){fast+=(bars[j].close-fast)*2/21;slow+=(bars[j].close-slow)*2/51;}
 let atr=0;
 for(let j=i-13;j<=i;j++){const x=bars[j],p=bars[j-1];
  atr+=Math.max(x.high-x.low,Math.abs(x.high-p.close),Math.abs(x.low-p.close))/14;
 }
 const separationAtr=atr>0?(fast-slow)/atr:null;
 const lowerSweep=b.low<priorLow;
 const upperSweep=b.high>priorHigh;
 const lowerRejection=lowerSweep&&lowerWick>=0.40&&closePosition>=0.58;
 const upperRejection=upperSweep&&upperWick>=0.40&&closePosition<=0.42;
 const riskFlags=[];
 if(trade.side==="SHORT"&&lowerRejection)riskFlags.push("LOWER_SWEEP_REJECTION_AGAINST_SHORT");
 if(trade.side==="LONG"&&upperRejection)riskFlags.push("UPPER_SWEEP_REJECTION_AGAINST_LONG");
 if(separationAtr!==null&&Math.abs(separationAtr)<0.13)riskFlags.push("WEAK_EMA20_EMA50_SEPARATION");
 const originalBreakout=trade.side==="SHORT"?
  (b.close<priorLow&&fast<slow&&b.close<b.open):
  (b.close>priorHigh&&fast>slow&&b.close>b.open);
 return {
  source:"XAU_SAVED_PAPER_TRADE_AND_CLOSED_30M_CANDLES",
  paperOnly:true,orderBookObserved:false,tradeMayNotBeProfitable:true,canExecute:false,
  side:trade.side,entryTime:trade.entryTime,signalCandleTime:new Date(signalOpen).toISOString(),
  signalOpen:round(b.open),signalHigh:round(b.high),signalLow:round(b.low),signalClose:round(b.close),
  previous16Low:round(priorLow),previous16High:round(priorHigh),
  lowerWickPct:round(lowerWick*100,2),upperWickPct:round(upperWick*100,2),
  closePositionPct:round(closePosition*100,2),
  ema20MinusEma50:round(fast-slow,4),
  emaSeparationATR:separationAtr===null?null:round(separationAtr,4),
  relativeVolume:meanVol>0?round(b.volume/meanVol,2):null,
  lowerSweep,upperSweep,originalBreakout,riskFlags,
  advisoryOnly:true,
  verdict:riskFlags.length?"ENTRY_QUALITY_WARNING":"NO_FLAG_UNDER_THIS_LIMITED_CHECK",
  limitations:"Candles can highlight likely sweeps, not hidden stops or pending orders. No future prices used. No automatic entries or exits."
 };
}
