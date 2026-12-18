// Read-only Binance Spot aggregate-trade footprint observer.
// Aggressor side comes from Binance aggTrade buyer-is-maker flag:
// buyer-is-maker=true means the taker was a SELL; false means BUY.
// This is trade-print flow, NOT a full resting-order book or a broker fill.
const WINDOWS=Object.freeze({"1m":60000,"5m":300000,"15m":900000,"60m":3600000});
// Keep enough observed Spot trades to cover full 5m/15m footprint windows on busy symbols.
const MAX_TRADES_PER_COIN=36000;
const STALE_AFTER_MS=30000;
const MIN_TRADES=8;
const MIN_NOTIONAL_USDT=500;
const TEN_SECOND_MS=10000;
const MAX_TEN_SECOND_BARS=600;
const finite=Number.isFinite;

export function parseSpotAggTrade(payload,receivedAt=Date.now()){
 const d=payload?.data??payload;
 if(!d||typeof d!=="object"||d.e!=="aggTrade")return null;
 const symbol=String(d.s??"");
 if(!/^[A-Z0-9]{2,20}USDT$/.test(symbol))return null;
 const price=Number(d.p),qty=Number(d.q),tradeTime=Number(d.T),aggId=Number(d.a);
 if(![price,qty,tradeTime,aggId,receivedAt].every(finite)||
    !(price>0&&qty>0&&Number.isSafeInteger(tradeTime)&&tradeTime>0&&
      Number.isSafeInteger(aggId)&&aggId>=0&&Number.isSafeInteger(receivedAt)&&receivedAt>0)||
    typeof d.m!=="boolean")return null;
 // Reject severely future-dated exchange events but tolerate small clock skew.
 if(tradeTime>receivedAt+60000)return null;
 return {symbol,coin:symbol.slice(0,-4),price,qty,tradeTime,aggId,
  aggressorSide:d.m?"SELL":"BUY",buyerIsMaker:d.m,receivedAt};
}

function emptyWindow(name,startAt,now){
 return {window:name,startAt:new Date(startAt).toISOString(),endAt:new Date(now).toISOString(),
  coverageMs:0,coveragePct:0,complete:false,tradeCount:0,buyQty:0,sellQty:0,
  deltaQty:0,deltaPct:null,buySharePct:null,buyNotionalUSDT:0,sellNotionalUSDT:0,
  deltaNotionalUSDT:0,totalNotionalUSDT:0,vwap:null,firstPrice:null,lastPrice:null,
  high:null,low:null,priceChangePct:null,signal:"INSUFFICIENT_ACTIVITY",
  absorptionCandidate:null,levels:[]};
}
function summarizeWindow(rows,name,startAt,now,coverageStart){
 const out=emptyWindow(name,startAt,now);
 const effectiveStart=Math.max(startAt,coverageStart);
 out.coverageMs=Math.max(0,now-effectiveStart);
 out.coveragePct=Math.min(100,out.coverageMs/WINDOWS[name]*100);
 out.complete=effectiveStart<=startAt;
 const selected=rows.filter(t=>t.tradeTime>=startAt&&t.tradeTime<=now);
 if(!selected.length)return out;
 let buy=0,sell=0,buyNotional=0,sellNotional=0,high=-Infinity,low=Infinity;
 const levels=new Map();
 for(const t of selected){
  const notional=t.price*t.qty,side=t.aggressorSide;
  if(side==="BUY"){buy+=t.qty;buyNotional+=notional;}
  else{sell+=t.qty;sellNotional+=notional;}
  high=Math.max(high,t.price);low=Math.min(low,t.price);
  const key=t.price.toFixed(8);
  const level=levels.get(key)??{price:Number(key),buyQty:0,sellQty:0,buyNotionalUSDT:0,sellNotionalUSDT:0,trades:0};
  if(side==="BUY"){level.buyQty+=t.qty;level.buyNotionalUSDT+=notional;}
  else{level.sellQty+=t.qty;level.sellNotionalUSDT+=notional;}
  level.trades++;levels.set(key,level);
 }
 const total=buy+sell,notional=buyNotional+sellNotional;
 const first=selected[0].price,last=selected.at(-1).price;
 const delta=buy-sell,deltaPct=total>0?delta/total*100:null;
 const buyShare=total>0?buy/total*100:null;
 const changePct=first>0?(last/first-1)*100:null;
 const signal=classifyFlow({count:selected.length,notional,deltaPct,changePct});
 out.tradeCount=selected.length;out.buyQty=buy;out.sellQty=sell;out.deltaQty=delta;
 out.deltaPct=deltaPct;out.buySharePct=buyShare;
 out.buyNotionalUSDT=buyNotional;out.sellNotionalUSDT=sellNotional;
 out.deltaNotionalUSDT=buyNotional-sellNotional;out.totalNotionalUSDT=notional;
 out.vwap=total>0?notional/total:null;
 out.firstPrice=first;out.lastPrice=last;out.high=high;out.low=low;
 out.priceChangePct=changePct;out.signal=signal;
 out.absorptionCandidate=signal==="BUYERS_ABSORBED_CANDIDATE"||
  signal==="SELLERS_ABSORBED_CANDIDATE"?signal:null;
 out.levels=[...levels.values()].map(x=>{
  const totalLevel=x.buyQty+x.sellQty;
  const deltaLevel=x.buyQty-x.sellQty;
  const dominant=Math.max(x.buyQty,x.sellQty),minor=Math.min(x.buyQty,x.sellQty);
  return {...x,totalQty:totalLevel,deltaQty:deltaLevel,
   buySharePct:totalLevel>0?x.buyQty/totalLevel*100:null,
   imbalanceRatio:minor>0?dominant/minor:x.buyQty+x.sellQty>0?null:null};
 }).sort((a,b)=>b.totalQty-a.totalQty).slice(0,12);
 return out;
}
function classifyFlow({count,notional,deltaPct,changePct}){
 if(count<MIN_TRADES||notional<MIN_NOTIONAL_USDT||
    !finite(deltaPct)||!finite(changePct))return "INSUFFICIENT_ACTIVITY";
 const buy=deltaPct>=20,sell=deltaPct<=-20;
 if(buy&&changePct>=.04)return "BUY_PRESSURE";
 if(sell&&changePct<=-.04)return "SELL_PRESSURE";
 // Aggressive takers trade into the book but price fails to follow.
 if(buy&&changePct<=.02)return "BUYERS_ABSORBED_CANDIDATE";
 if(sell&&changePct>=-.02)return "SELLERS_ABSORBED_CANDIDATE";
 if(buy)return "BUY_DELTA_UNCONFIRMED";
 if(sell)return "SELL_DELTA_UNCONFIRMED";
 return "MIXED";
}
function assessmentForOneMinute(side,w1){
 if(![-1,1].includes(Number(side)))return {status:"NO_SIDE",label:"No directional setup"};
 if(!w1.complete)return {status:"WARMING",label:"Waiting for a complete 1m Spot footprint window"};
 const expected=side===-1?"SELL_PRESSURE":"BUY_PRESSURE";
 if(w1.signal===expected)return {status:"FLOW_CONFIRMED",label:side===-1?
  "1m aggressive selling supports SHORT":"1m aggressive buying supports LONG"};
 const adverse=new Set(side===-1?
  ["BUY_PRESSURE","SELLERS_ABSORBED_CANDIDATE"]:
  ["SELL_PRESSURE","BUYERS_ABSORBED_CANDIDATE"]);
 if(adverse.has(w1.signal))return {status:"FLOW_CONFLICT",label:side===-1?
  "1m buying / seller-absorption warning against SHORT":
  "1m selling / buyer-absorption warning against LONG"};
 return {status:"WAIT_FOR_FLOW",label:"1m trade flow does not yet confirm direction"};
}
function assessmentForSide(side,w5,w15){
 if(![-1,1].includes(Number(side)))return {status:"NO_SIDE",label:"No directional setup"};
 if(!w5.complete||!w15.complete)return {status:"WARMING",label:"Waiting for a complete Spot footprint window"};
 const aligned=side===-1?
  w5.signal==="SELL_PRESSURE"&&w15.signal==="SELL_PRESSURE":
  w5.signal==="BUY_PRESSURE"&&w15.signal==="BUY_PRESSURE";
 if(aligned)return {status:"FLOW_CONFIRMED",label:side===-1?
  "Selling pressure agrees with SHORT":"Buying pressure agrees with LONG"};
 const adverse=new Set(side===-1?
  ["BUY_PRESSURE","SELLERS_ABSORBED_CANDIDATE"]:
  ["SELL_PRESSURE","BUYERS_ABSORBED_CANDIDATE"]);
 if(adverse.has(w5.signal)||adverse.has(w15.signal))
  return {status:"FLOW_CONFLICT",label:side===-1?
   "Buying / seller-absorption warning against SHORT":"Selling / buyer-absorption warning against LONG"};
 return {status:"WAIT_FOR_FLOW",label:"Footprint does not yet confirm direction"};
}

export class SpotFootprintObserver{
 constructor({coins=[],clock=Date.now,maxTradesPerCoin=MAX_TRADES_PER_COIN}={}){
  this.coins=coins.filter(c=>/^[A-Z0-9]{2,16}$/.test(c));
  this.clock=clock;
  this.maxTradesPerCoin=Number.isSafeInteger(maxTradesPerCoin)&&maxTradesPerCoin>=100?
   maxTradesPerCoin:MAX_TRADES_PER_COIN;
  this.startedAt=this.clock();this.rows=new Map(this.coins.map(c=>[c,[]]));
  this.lastAggId=new Map();this.lastReceivedAt=new Map();this.droppedRows=new Map();
  this.droppedThroughTradeTime=new Map();
  this.receivedCount=0;this.acceptedCount=0;this.duplicateCount=0;this.invalidCount=0;
  this.tenSecondCurrent=new Map();
  this.tenSecondClosed=new Map(this.coins.map(c=>[c,[]]));
  this.tenSecondLastFinalized=new Map();
 }
 receive(payload,receivedAt=this.clock()){
  const trade=parseSpotAggTrade(payload,receivedAt);
  if(!trade||!this.rows.has(trade.coin)){this.invalidCount++;return false;}
  const prior=this.lastAggId.get(trade.coin);
  if(prior!==undefined&&trade.aggId<=prior){this.duplicateCount++;return false;}
  const list=this.rows.get(trade.coin);
  this.addTenSecondTrade(trade);
  list.push(trade);this.lastAggId.set(trade.coin,trade.aggId);
  this.lastReceivedAt.set(trade.coin,receivedAt);
  this.receivedCount++;this.acceptedCount++;
  if(list.length>this.maxTradesPerCoin){
   // Batch-prune 10% of the bounded buffer to avoid an O(n) shift per trade.
   const remove=Math.max(list.length-this.maxTradesPerCoin,
    Math.ceil(this.maxTradesPerCoin*.1));
   const removed=list.splice(0,remove);
   const lastDropped=Math.max(...removed.map(x=>x.tradeTime));
   this.droppedThroughTradeTime.set(trade.coin,Math.max(
    this.droppedThroughTradeTime.get(trade.coin)??0,lastDropped));
   this.droppedRows.set(trade.coin,(this.droppedRows.get(trade.coin)??0)+remove);
  }
  return true;
 }
 closeTenSecondBucket(coin,b){
  if(!b||b.time<=Number(this.tenSecondLastFinalized.get(coin)??0))return false;
  const rows=this.tenSecondClosed.get(coin);
  if(!rows)return false;
  rows.push({...b,closeAt:b.time+TEN_SECOND_MS,complete:true});
  if(rows.length>MAX_TEN_SECOND_BARS)rows.splice(0,rows.length-MAX_TEN_SECOND_BARS);
  this.tenSecondLastFinalized.set(coin,b.time);
  return true;
 }
 addTenSecondTrade(t){
  const time=Math.floor(t.tradeTime/TEN_SECOND_MS)*TEN_SECOND_MS;
  const finalized=Number(this.tenSecondLastFinalized.get(t.coin)??0);
  if(time<=finalized)return false;
  let current=this.tenSecondCurrent.get(t.coin)??null;
  if(current&&time<current.time)return false;
  if(current&&time>current.time){
   this.closeTenSecondBucket(t.coin,current);
   this.tenSecondCurrent.delete(t.coin);current=null;
  }
  if(!current){
   current={time,open:t.price,high:t.price,low:t.price,close:t.price,
    volume:0,buyVolume:0,sellVolume:0,buyNotionalUSDT:0,
    sellNotionalUSDT:0,quoteVolumeUSDT:0,tradeCount:0};
   this.tenSecondCurrent.set(t.coin,current);
  }
  current.high=Math.max(current.high,t.price);
  current.low=Math.min(current.low,t.price);
  current.close=t.price;
  const notional=t.price*t.qty;
  current.volume+=t.qty;current.quoteVolumeUSDT+=notional;
  current.tradeCount++;
  if(t.aggressorSide==="BUY"){
   current.buyVolume+=t.qty;current.buyNotionalUSDT+=notional;
  }else{
   current.sellVolume+=t.qty;current.sellNotionalUSDT+=notional;
  }
  return true;
 }
 tenSecondBars(coin,now=this.clock()){
  if(!this.rows.has(coin)||!Number.isSafeInteger(now))
   return {bars:[],current:null,intervalMs:TEN_SECOND_MS,complete:false};
  const current=this.tenSecondCurrent.get(coin)??null;
  // Finalize only after the whole 10-second bucket has elapsed; no empty bars are made.
  if(current&&now>=current.time+TEN_SECOND_MS){
   this.closeTenSecondBucket(coin,current);
   this.tenSecondCurrent.delete(coin);
  }
  const recent=(this.tenSecondClosed.get(coin)??[]).slice(-MAX_TEN_SECOND_BARS).map(x=>({...x}));
  const gaps=recent.slice(1).filter((x,i)=>x.time-recent[i].time!==TEN_SECOND_MS).length;
  return {bars:recent,current:this.tenSecondCurrent.has(coin)?
   {...this.tenSecondCurrent.get(coin)}:null,intervalMs:TEN_SECOND_MS,
   complete:recent.length>0&&gaps===0,gaps,retained:recent.length,
   latestClosedAt:recent.length?new Date(recent.at(-1).closeAt).toISOString():null,
   note:"Locally aggregated 10-second OHLC and taker-volume bars from Binance Spot aggTrade prints. Empty intervals are not fabricated; gaps invalidate contiguous-window signals."};
 }
 snapshot(coin,now=this.clock(),quote=null){
  if(!this.rows.has(coin))return null;
  const rows=this.rows.get(coin),lastReceivedAt=this.lastReceivedAt.get(coin)??null;
  const age=lastReceivedAt===null?null:now-lastReceivedAt;
  const status=age===null?"WAITING_FOR_TRADES":age<0?"CLOCK_INVALID":
   age<=STALE_AFTER_MS?"FRESH":"STALE";
  const windows={};
  for(const [name,duration] of Object.entries(WINDOWS)){
   const start=now-duration;
   windows[name]=summarizeWindow(rows,name,start,now,this.startedAt);
   const droppedThrough=this.droppedThroughTradeTime.get(coin)??0;
   if(droppedThrough>start)windows[name].complete=false;
  }
  const mid=quote&&finite(quote.bid)&&finite(quote.ask)?(quote.bid+quote.ask)/2:null;
  const w1=windows["1m"],w5=windows["5m"],w15=windows["15m"];
  const unavailable=status==="FRESH"?null:
   {status:status==="STALE"?"STALE_DATA":"NO_FRESH_DATA",
    label:status==="STALE"?"Spot aggregate-trade stream is stale":"Waiting for fresh Spot trades"};
  const byPrice=[...new Set([1,-1])].map(side=>[side,
   unavailable??assessmentForSide(side,w5,w15)]);
  const entryFlow1m=Object.fromEntries([["LONG",1],["SHORT",-1]].map(([name,side])=>
   [name,unavailable??assessmentForOneMinute(side,w1)]));
  return {coin,status,source:"BINANCE_SPOT_AGGTRADE",stream:coin.toLowerCase()+"usdt@aggTrade",
   spotOnly:true,futuresDataUsed:false,canCreateTrades:false,canModifyLedgers:false,
   lastTradeAt:rows.length?new Date(rows.at(-1).tradeTime).toISOString():null,
   lastReceivedAt:lastReceivedAt?new Date(lastReceivedAt).toISOString():null,
   receiptAgeMs:age,bufferedTrades:rows.length,
   droppedRows:this.droppedRows.get(coin)??0,
   bufferCompleteFor60m:windows["60m"].complete,
   currentSpot:mid,windows,
   assessment:{LONG:byPrice.find(x=>x[0]===1)[1],SHORT:byPrice.find(x=>x[0]===-1)[1]},
   entryFlow1m,
   disclosure:"Aggressor-side trade prints only. The 1m entryFlow1m view is diagnostic evidence, not an active entry gate. Price-level volumes are executed trades, not resting bids/asks. Absorption labels are heuristic candidates, not verified hidden-liquidity or order-book proof."};
 }
 report(now=this.clock(),quotes=new Map()){
  const coins=Object.fromEntries(this.coins.map(c=>[c,this.snapshot(c,now,quotes?.get?.(c)??null)]));
  const available=Object.values(coins).filter(x=>x&&x.status==="FRESH").length;
  return {mode:"BINANCE_SPOT_AGGTRADE_FOOTPRINT_SHADOW",asOf:new Date(now).toISOString(),
   enabled:true,spotOnly:true,futuresDataUsed:false,canCreateTrades:false,canModifyLedgers:false,
   paperOnly:true,realOrders:false,canGatePaperLeverageOverlay:true,
   markets:this.coins.length,marketsFresh:available,receivedCount:this.receivedCount,
   acceptedCount:this.acceptedCount,duplicateCount:this.duplicateCount,invalidCount:this.invalidCount,
   windows:{...WINDOWS},staleAfterMs:STALE_AFTER_MS,minimumTrades:MIN_TRADES,
   minimumNotionalUSDT:MIN_NOTIONAL_USDT,coins,
   disclosure:"Spot trade-print flow is used only as an entry-confirmation and early-exit gate for the separate PAPER leverage overlay. It never creates, closes, sizes or modifies source V4/V8 positions or ledgers. Absorption labels remain heuristic candidates, not proof."};
 }
}
