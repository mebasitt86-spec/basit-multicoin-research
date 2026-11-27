// Independent historical research only. Binance Spot 15m OHLCV and taker-buy quote volume.
// No order placement, paper ledger writes, strategy promotion, or access to account data.
const STEP=900000;
export const FLOW_PROFILES=Object.freeze(["FLOW_CONTINUATION","FLOW_EXHAUSTION"]);
export function parseFlowBars(rows){
 if(!Array.isArray(rows)||rows.length<50)throw Error("FLOW_INSUFFICIENT_BARS");
 const b=rows.map(x=>({time:Number(x[0]),open:Number(x[1]),high:Number(x[2]),low:Number(x[3]),close:Number(x[4]),quoteVol:Number(x[7]),takerBuyQuote:Number(x[10]),closedAt:Number(x[6])+1}));
 for(let i=0;i<b.length;i++){
  const x=b[i];
  if(!Object.values(x).every(Number.isFinite)||!Number.isSafeInteger(x.time)||x.time%STEP!==0||
   x.closedAt!==x.time+STEP||x.low<=0||x.high<Math.max(x.open,x.close)||x.low>Math.min(x.open,x.close)||
   x.quoteVol<=0||x.takerBuyQuote<0||x.takerBuyQuote>x.quoteVol||
   (i>0&&x.time-b[i-1].time!==STEP))throw Error("FLOW_INVALID_OR_GAPPED_BARS");
 }
 return b;
}
export function flowSignal(b,i,profile){
 if(!FLOW_PROFILES.includes(profile))throw Error("FLOW_UNKNOWN_PROFILE");
 if(i<21||i>=b.length)return null;
 const x=b[i],prev=b.slice(i-20,i);
 const a=prev.reduce((s,p,j)=>s+Math.max(p.high-p.low,Math.abs(p.high-b[i-21+j].close),Math.abs(p.low-b[i-21+j].close)),0)/20;
 const avg=prev.reduce((s,p)=>s+p.quoteVol,0)/20,range=x.high-x.low;
 if(!(a>0&&avg>0&&range>0)||x.quoteVol<1.5*avg||range<a)return null;
 const buy=x.takerBuyQuote/x.quoteVol,body=x.close-x.open;
 const flow=buy>=.60?1:buy<=.40?-1:0;
 if(!flow)return null;
 let side=0;
 if(profile==="FLOW_CONTINUATION"&&flow*body>=.6*a&&
   (flow===1?(x.close-x.low)/range:(x.high-x.close)/range)>=.75)side=flow;
 if(profile==="FLOW_EXHAUSTION"){
  // Failed aggressive flow: price rejects the extreme and closes opposite to taker pressure.
  const hi=Math.max(...prev.map(p=>p.high)),lo=Math.min(...prev.map(p=>p.low));
  if(flow===1&&x.high>hi&&x.close<hi&&body<0&&(x.high-x.close)/range>=.65)side=-1;
  if(flow===-1&&x.low<lo&&x.close>lo&&body>0&&(x.close-x.low)/range>=.65)side=1;
 }
 return side?{side,atr:a,signalAt:x.closedAt,flowBuyFraction:buy,volumeRatio:x.quoteVol/avg}:null;
}
export function replayFlow(b,profile,{startAt,endAt,costBps=30}={}){
 if(!Number.isFinite(startAt)||!Number.isFinite(endAt)||startAt>=endAt||!Number.isFinite(costBps)||costBps<0||costBps>200)throw Error("FLOW_INVALID_PERIOD_OR_COST");
 const trades=[];let lastExit=-1;
 for(let i=21;i+12<b.length;i++){
  if(i<lastExit||b[i].closedAt<startAt||b[i+12].closedAt>endAt)continue;
  const signal=flowSignal(b,i,profile);if(!signal)continue;
  const {side,atr}=signal,entry=b[i+1].open,risk=1.5*atr;
  if(risk/entry<.0035||risk/entry>.025||entry-2*risk<=0)continue;
  const stop=entry-side*risk,target=entry+side*2*risk;
  let exit=b[i+12].close,reason="TIME",j=i+12;
  for(let k=i+1;k<=i+12;k++){
   const x=b[k],stopHit=side===1?x.low<=stop:x.high>=stop,targetHit=side===1?x.high>=target:x.low<=target;
   if(stopHit){exit=side===1?Math.min(stop,x.open):Math.max(stop,x.open);reason="STOP";j=k;break;}
   if(targetHit){exit=target;reason="TARGET";j=k;break;}
  }
  trades.push({...signal,entryAt:b[i+1].time,exitAt:b[j].closedAt,entry,exit,reason,
   netBps:side*(exit/entry-1)*10000-costBps});
  lastExit=j;
 }
 return trades;
}
export function summarizeFlow(trades){
 const win=trades.filter(x=>x.netBps>0),loss=trades.filter(x=>x.netBps<0),w=win.reduce((s,x)=>s+x.netBps,0),l=-loss.reduce((s,x)=>s+x.netBps,0);
 let equity=1,peak=1,dd=0;for(const x of trades){equity*=1+x.netBps/10000;peak=Math.max(peak,equity);dd=Math.max(dd,1-equity/peak);}
 return {trades:trades.length,wins:win.length,winRate:trades.length?win.length/trades.length:null,meanNetBps:trades.length?(w-l)/trades.length:null,profitFactor:l?w/l:null,netBps:w-l,drawdownPct:dd*100,qualifiedForTrading:false};
}
