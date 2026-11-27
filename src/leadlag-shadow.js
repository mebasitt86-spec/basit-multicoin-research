// Forward-only research on Binance Spot best bid/ask observations, using LOCAL receipt timestamps.
// Absolutely no exchange orders, paper orders, market claims, or synthetic historical fills.
export const LEAD_LAG_HORIZONS_MS=Object.freeze([5000,10000,30000]);
const LOOKBACK_MS=5000,MIN_LEADER_MOVE_BPS=8,COOLDOWN_MS=60000,MAX_AGE_MS=1800;
const FEE_BPS_PER_SIDE=10,SLIPPAGE_BPS_PER_SIDE=5;
const valid=(q,now)=>q&&Number.isSafeInteger(q.receivedAt)&&q.receivedAt<=now&&
 now-q.receivedAt<=MAX_AGE_MS&&Number.isFinite(q.bid)&&Number.isFinite(q.ask)&&
 q.bid>0&&q.ask>=q.bid&&Number.isFinite((q.bid+q.ask)/2);
const middle=q=>(q.bid+q.ask)/2;
const round=(v,p=3)=>Math.round(v*10**p)/10**p;
const utcDay=t=>new Date(t).toISOString().slice(0,10);
function completeTrade(side,opening,closing){
 const b0=middle(opening),b1=middle(closing);
 const signedGross=side*(b1/b0-1)*10000;
 // Executable Spot bid/ask proxy: shorting Spot is hypothetical; borrow/funding unavailable.
 const buySlip=1+SLIPPAGE_BPS_PER_SIDE/10000,sellSlip=1-SLIPPAGE_BPS_PER_SIDE/10000;
 const entry=side===1?opening.ask*buySlip:opening.bid*sellSlip;
 const exit=side===1?closing.bid*sellSlip:closing.ask*buySlip;
 const executableNet=side*(exit-entry)/entry*10000-2*FEE_BPS_PER_SIDE;
 return {gross:round(signedGross,6),net:round(executableNet,6)};
}
export class SpotLeadLagResearch{
 constructor({coins=[],leader="BTC",btcMomentum=false}={}){
  this.btcMomentum=btcMomentum===true;
  this.horizons=this.btcMomentum?Object.freeze([60000,180000,300000,900000]):LEAD_LAG_HORIZONS_MS;
  this.lookback=this.btcMomentum?60000:LOOKBACK_MS;
  this.threshold=this.btcMomentum?30:MIN_LEADER_MOVE_BPS;
  this.cooldown=this.btcMomentum?900000:COOLDOWN_MS;
  this.leader=leader;
  this.coins=[...new Set(coins.filter(c=>typeof c==="string"&&/^[A-Z0-9]{2,16}$/.test(c)))];
  this.samples=[];this.pending=[];this.aggregates={};this.directionalAggregates={};this.directionalStartedAt=null;
  this.directionalSignals={UP:0,DOWN:0};this.recent=[];this.lastSignalAt=null;
  this.signals=0;this.resolved=0;this.unavailable=0;this.interrupted=0;this.ticks=0;this.lastTickAt=null;this.dirty=false;
 }
 restore(raw){
  if(!raw||raw.version!==1||Boolean(raw.btcMomentum)!==this.btcMomentum||!raw.aggregates||typeof raw.aggregates!=="object")return false;
  const safe={};
  for(const [key,a] of Object.entries(raw.aggregates)){
   if(!/^\d{4}-\d{2}-\d{2}\|[A-Z0-9]{2,16}\|(5000|10000|30000|60000|180000|300000|900000)$/.test(key))continue;
   if(!this.horizons.includes(Number(key.split("|")[2]))||this.btcMomentum&&!this.coins.includes(key.split("|")[1]))continue;
   if(!a||!Number.isSafeInteger(a.n)||a.n<0||a.n>2000000)continue;
   if(![a.gross,a.net,a.netSq,a.wins].every(Number.isFinite))continue;
   safe[key]={n:a.n,gross:a.gross,net:a.net,netSq:a.netSq,wins:a.wins};
  }
  this.aggregates=safe;
  const directed={};
  for(const [key,a] of Object.entries(raw.directionalAggregates??{})){
   if(!/^\d{4}-\d{2}-\d{2}\|[A-Z0-9]{2,16}\|(5000|10000|30000|60000|180000|300000|900000)\|(UP|DOWN)$/.test(key))continue;
   if(!this.horizons.includes(Number(key.split("|")[2]))||this.btcMomentum&&!this.coins.includes(key.split("|")[1]))continue;
   if(!a||!Number.isSafeInteger(a.n)||a.n<0||a.n>2000000)continue;
   if(![a.gross,a.net,a.netSq,a.wins].every(Number.isFinite))continue;
   directed[key]={n:a.n,gross:a.gross,net:a.net,netSq:a.netSq,wins:a.wins};
  }
  this.directionalAggregates=directed;
  this.directionalStartedAt=Number.isSafeInteger(raw.directionalStartedAt)?raw.directionalStartedAt:null;
  this.directionalSignals={
   UP:Number.isSafeInteger(raw.directionalSignals?.UP)&&raw.directionalSignals.UP>=0?raw.directionalSignals.UP:0,
   DOWN:Number.isSafeInteger(raw.directionalSignals?.DOWN)&&raw.directionalSignals.DOWN>=0?raw.directionalSignals.DOWN:0
  };
  this.recent=Array.isArray(raw.recent)?raw.recent.slice(-80):[];
  this.signals=Number.isSafeInteger(raw.signals)&&raw.signals>=0?raw.signals:0;
  this.resolved=Number.isSafeInteger(raw.resolved)&&raw.resolved>=0?raw.resolved:0;
  this.unavailable=Number.isSafeInteger(raw.unavailable)&&raw.unavailable>=0?raw.unavailable:0;
  this.interrupted=this.btcMomentum&&Number.isSafeInteger(raw.interrupted)&&raw.interrupted>=0?raw.interrupted:0;
  const lost=this.btcMomentum&&Number.isSafeInteger(raw.pendingObservations)&&raw.pendingObservations>=0&&raw.pendingObservations<=4?raw.pendingObservations:0;
  this.interrupted+=lost;
  this.lastSignalAt=this.btcMomentum&&Number.isSafeInteger(raw.lastSignalAt)?raw.lastSignalAt:null;this.samples=[];this.pending=[];this.dirty=lost>0;
  return true;
 }
 pendingObservations(){
  return this.pending.reduce((total,ev)=>total+this.horizons.reduce((n,h)=>n+(ev.done.has(h)?0:ev.open.size-(ev.matched?.get(h)?.size??0)),0),0);
 }
 serialize(){
  return {version:1,btcMomentum:this.btcMomentum,source:"BINANCE_SPOT_BOOK_TICKER_LOCAL_RECEIPT_TIME",
    signals:this.signals,resolved:this.resolved,unavailable:this.unavailable,lastSignalAt:this.lastSignalAt,
    ...(this.btcMomentum?{interrupted:this.interrupted,pendingObservations:this.pendingObservations()}:{}),
    aggregates:this.aggregates,directionalAggregates:this.directionalAggregates,
    directionalSignals:this.directionalSignals,directionalStartedAt:this.directionalStartedAt,
    recent:this.recent.slice(-80)};
 }
 #record(event,coin,horizon,opening,closing){
  const outcome=completeTrade(event.side,opening,closing);
  const key=utcDay(event.at)+"|"+coin+"|"+horizon;
  const a=this.aggregates[key]??{n:0,gross:0,net:0,netSq:0,wins:0};
  a.n++;a.gross+=outcome.gross;a.net+=outcome.net;a.netSq+=outcome.net*outcome.net;
  if(outcome.net>0)a.wins++;
  this.aggregates[key]=a;this.resolved++;this.dirty=true;
  const direction=event.side===1?"UP":"DOWN",dk=key+"|"+direction;
  const d=this.directionalAggregates[dk]??{n:0,gross:0,net:0,netSq:0,wins:0};
  d.n++;d.gross+=outcome.gross;d.net+=outcome.net;d.netSq+=outcome.net*outcome.net;
  if(outcome.net>0)d.wins++;
  this.directionalAggregates[dk]=d;
  event.comparisons++;
  if(event.example.length<5)event.example.push({coin,horizonMs:horizon,receivedAfterHorizonMs:closing.receivedAt-(event.at+horizon),...outcome});
 }
 tick(quotes,now=Date.now()){
  if(!Number.isSafeInteger(now)||now<=0||!quotes||typeof quotes.get!=="function")return;
  this.ticks++;this.lastTickAt=now;
  const keep=[];
  for(const ev of this.pending){
   for(const h of this.horizons){
    if(ev.done.has(h)||now<ev.at+h)continue;
    const target=ev.at+h,deadline=target+1800;
    ev.matched??=new Map();
    const matched=ev.matched.get(h)??new Set();
    ev.matched.set(h,matched);
    for(const [coin,opening] of ev.open){
     if(matched.has(coin))continue;
     const q=quotes.get(coin);
     // A quote received before the requested future horizon is NOT a future observation.
     // Allow up to 1.8 s after that horizon for the NEXT valid update instead of
     // permanently marking that coin unavailable at the first sweep.
     if(valid(q,now)&&q.receivedAt>=target&&q.receivedAt<=deadline){
      this.#record(ev,coin,h,opening,q);
      matched.add(coin);
     }
    }
    if(matched.size===ev.open.size||now>=deadline){
     this.unavailable+=ev.open.size-matched.size;
     if(this.btcMomentum)this.dirty=true;
     ev.done.add(h);
    }
   }
   if(ev.done.size!==this.horizons.length)keep.push(ev);
   else{
    this.recent.push({at:new Date(ev.at).toISOString(),leader:this.leader,side:ev.side===1?"UP":"DOWN",
      ...(this.btcMomentum?{leaderPrevious60sMoveBps:round(ev.movement),leaderPrevious300sMoveBps:round(ev.movement5)}:{leaderPrevious5sMoveBps:round(ev.movement)}),comparisons:ev.comparisons,examples:ev.example});
    this.recent=this.recent.slice(-80);this.dirty=true;
   }
  }
  this.pending=keep;
  const leader=quotes.get(this.leader);
  if(!valid(leader,now)){this.samples=[];return;}
  this.samples.push({at:now,receivedAt:leader.receivedAt,mid:middle(leader)});
  this.samples=this.samples.filter(s=>now-s.at<=(this.btcMomentum?300000:this.lookback)+1600);
  const prev=this.samples.find(s=>Math.abs(now-this.lookback-s.at)<=850);
  if(!prev||now-prev.receivedAt>this.lookback+1800)return;
  const movement=(middle(leader)/prev.mid-1)*10000;
  let movement5=null;
  if(this.btcMomentum){
   const prev5=this.samples.find(s=>Math.abs(now-300000-s.at)<=850);
   if(!prev5||now-prev5.receivedAt>301800)return;
   movement5=(middle(leader)/prev5.mid-1)*10000;
   if(Math.abs(movement5)<50||Math.sign(movement5)!==Math.sign(movement))return;
   // Reject long sampling gaps: do not infer momentum across disconnects.
   const window=this.samples.filter(s=>s.at>=prev5.at);
   if(window.some((s,i)=>i>0&&s.at-window[i-1].at>2500))return;
  }
  if(Math.abs(movement)<this.threshold||
    this.lastSignalAt!==null&&now-this.lastSignalAt<this.cooldown)return;
  const open=new Map();
  for(const coin of this.coins){
   const q=quotes.get(coin);
   if(valid(q,now))open.set(coin,{bid:q.bid,ask:q.ask,receivedAt:q.receivedAt});
  }
  if(open.size<(this.btcMomentum?1:2)||this.btcMomentum&&!open.has(this.leader))return;
  const ev={at:now,side:Math.sign(movement),movement,movement5,open,done:new Set(),comparisons:0,example:[]};
  this.pending.push(ev);this.lastSignalAt=now;this.signals++;this.dirty=true;
  const direction=ev.side===1?"UP":"DOWN";
  this.directionalSignals[direction]++;
  if(this.directionalStartedAt===null)this.directionalStartedAt=now;
 }
 snapshot(now=Date.now()){
  const earliest=utcDay(now-30*86400000),table={};
  for(const [key,a] of Object.entries(this.aggregates)){
   const [day,coin,h]=key.split("|");
   if(day<earliest||day>utcDay(now))continue;
   const k=coin+"|"+h,t=table[k]??{n:0,gross:0,net:0,netSq:0,wins:0};
   t.n+=a.n;t.gross+=a.gross;t.net+=a.net;t.netSq+=a.netSq;t.wins+=a.wins;table[k]=t;
  }
  const results=this.coins.map(coin=>({
   coin,windows:this.horizons.map(h=>{
    const a=table[coin+"|"+h]??{n:0,gross:0,net:0,netSq:0,wins:0};
    const mean=a.n?a.net/a.n:null;
    const variance=a.n>1?Math.max(0,(a.netSq-a.net*a.net/a.n)/(a.n-1)):null;
    return {horizonSeconds:h/1000,samples:a.n,
      meanFollowerSignedGrossBps:a.n?round(a.gross/a.n):null,
      meanHypotheticalNetBps:mean===null?null:round(mean),
      estimated95PctIntervalBps:variance!==null?round(1.96*Math.sqrt(variance/a.n)):null,
      hypotheticalNetPositivePct:a.n?round(100*a.wins/a.n,1):null,
      qualifiedForTrading:false};
   })
  }));
  const directedTable={};
  for(const [key,a] of Object.entries(this.directionalAggregates)){
   const [day,coin,h,direction]=key.split("|");
   if(day<earliest||day>utcDay(now))continue;
   const dk=coin+"|"+h+"|"+direction,t=directedTable[dk]??{n:0,gross:0,net:0,netSq:0,wins:0};
   t.n+=a.n;t.gross+=a.gross;t.net+=a.net;t.netSq+=a.netSq;t.wins+=a.wins;
   directedTable[dk]=t;
  }
  const directionalResults=this.coins.map(coin=>({
   coin,directions:["UP","DOWN"].map(direction=>({
    direction,windows:this.horizons.map(h=>{
     const a=directedTable[coin+"|"+h+"|"+direction]??{n:0,gross:0,net:0,netSq:0,wins:0};
     const mean=a.n?a.net/a.n:null;
     const variance=a.n>1?Math.max(0,(a.netSq-a.net*a.net/a.n)/(a.n-1)):null;
     return {horizonSeconds:h/1000,samples:a.n,
      meanFollowerSignedGrossBps:a.n?round(a.gross/a.n):null,
      meanHypotheticalNetBps:mean===null?null:round(mean),
      estimated95PctIntervalBps:variance!==null?round(1.96*Math.sqrt(variance/a.n)):null,
      hypotheticalNetPositivePct:a.n?round(100*a.wins/a.n,1):null,
      qualifiedForTrading:false};
    })
   }))
  }));
  return {mode:this.btcMomentum?"READ_ONLY_FORWARD_BTC_INTRABAR_MOMENTUM":"READ_ONLY_FORWARD_SPOT_LEAD_LAG_RESEARCH",
   liveOrders:false,paperLedgerWrites:false,leveragedTrading:false,source:"Binance Spot best bid/ask; LOCAL receipt time, not exchange timestamp",
   leader:this.leader,leaderMoveThresholdBps:this.threshold,leaderLookbackSeconds:this.lookback/1000,
   ...(this.btcMomentum?{confirmationLookbackSeconds:300,confirmationThresholdBps:50}:{}),
   cooldownSeconds:this.cooldown/1000,quoteMaxAgeMs:MAX_AGE_MS,
   windowsSeconds:this.horizons.map(x=>x/1000),
   hypotheticalFeeBpsPerSide:FEE_BPS_PER_SIDE,hypotheticalSlippageBpsPerSide:SLIPPAGE_BPS_PER_SIDE,
   samplesPersistedSeparately:true,signals:this.signals,resolved:this.resolved,unavailable:this.unavailable,
   active:this.pending.length,lastTickAt:this.lastTickAt,results,
   ...(this.btcMomentum?{interruptedObservations:this.interrupted,pendingObservations:this.pendingObservations(),
     feedWarmupSamples:this.samples.length,feedWarmupSeconds:this.samples.length?Math.max(0,(this.samples.at(-1).at-this.samples[0].at)/1000):0,
     qualification:"RESEARCH_ONLY_NO_APPROVED_EDGE",observationCountsReconciled:this.signals*this.horizons.length===this.resolved+this.unavailable+this.interrupted+this.pendingObservations()}:{}),
   directionalSignals:this.directionalSignals,
   directionalSinceAt:this.directionalStartedAt===null?null:new Date(this.directionalStartedAt).toISOString(),
   directionalResults,recent:this.recent.slice(-20).reverse(),
   warnings:["There is NO real-time US10Y yield or CME ZN feed in this research engine.",
    "BTC/altcoin timing uses local server receipt timestamps. Exchange timestamps and network latency are unverified.",
    "BTC leader movement can be simultaneous with follower movement; these comparisons do not prove causality.",
    "Hypothetical shorts use Spot prices; borrow, funding, maker/taker market depth, taxes and liquidation are not modeled.",
    "Costs are approximated; no automatic signal-based entries or strategy promotion.",
    "UP vs DOWN directional splits start collecting only after the new code is deployed; prior aggregate observations are NOT retrospectively assigned.",
    "Each horizon requires a quote observed at/after the exact horizon, with a maximum 1.8-second observation grace; it is NOT guaranteed execution."]};
 }
}
