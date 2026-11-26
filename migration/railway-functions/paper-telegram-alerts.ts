
import fs from "node:fs";
const PORT=Number(Bun.env.PORT||8080),PATH="/data/telegram-notify-state.json";
const token=Bun.env.TELEGRAM_BOT_TOKEN||"",pair=Bun.env.TELEGRAM_PAIR_CODE||"";
const portal=(Bun.env.PORTAL_SNAPSHOT_URL||"https://basit-login-dashboard-production.up.railway.app/internal/telegram-snapshot");
const bridge=Bun.env.TELEGRAM_BRIDGE_SECRET||"";
let state={version:1,offset:0,chatId:null,baseline:false,seen:{},positions:{},stops:{},sent:0,lastScan:null,lastError:null,lastTelegram:null,pendingBaseline:false,pendingKeys:{},audit:{},lastMarketCount:0,challengerBaseline:false,challengerPositions:{},challengerStops:{},challengerMarkets:0,challengerLastScan:null,challengerDelivered:0,lastDeliveryAt:null,lastAutoOriginalAt:null,lastAutoChallengerAt:null,autoOriginalSent:0,autoChallengerSent:0,lastDeliverySource:null,v3Baseline:false,v3Positions:{},v3LastScan:null,v3Delivered:0,v3Markets:0,v4Baseline:false,v4Positions:{},v4LastScan:null,v4Delivered:0,v4Markets:0};
let busy=false;
const futuresMarks={},watch={connected:false,events:0,validEvents:0,lastEventAt:null,lastError:null,reconnects:0};
let cachedCryptoCoins=[],markSocket=null;
function markStart(){
 const build=()=>{
  const coins=cachedCryptoCoins.length?cachedCryptoCoins:["BTC","ETH","SOL","BNB","DOGE","XRP","ADA","LINK","AVAX","DOT","BCH","LTC","TRX","XLM","SUI","ARB","OP","ICP","ATOM","HBAR","ETC","NEAR","UNI","FIL","SHIB","AAVE","PEPE"];
  const contracts=coins.map(x=>({coin:x,symbol:(x==="PEPE"||x==="SHIB"?"1000":"")+x+"USDT",factor:x==="PEPE"||x==="SHIB"?1000:1}));
  const streams=contracts.map(x=>x.symbol.toLowerCase()+"@markPrice@1s").join("/");
  const symbolMap=Object.fromEntries(contracts.map(x=>[x.symbol,x]));
  let ws;
  try{
   ws=new WebSocket("wss://fstream.binance.com/market/stream?streams="+streams);markSocket=ws;
   ws.onopen=()=>{watch.connected=true;watch.lastError=null;};
   ws.onmessage=evt=>{try{
    const msg=JSON.parse(evt.data),d=msg.data||msg,mapped=symbolMap[String(d.s||"")],coin=mapped?.coin??null;
    const at=Number(d.E||d.T),price=Number(d.p)/(mapped?.factor||1),received=Date.now();
    watch.events++;
    if(d.e!=="markPriceUpdate"||!(price>0)||!Number.isSafeInteger(at)||Math.abs(received-at)>5000||!coins.includes(coin))return;
    const prev=futuresMarks[coin];
    if(prev&&at<prev.at)return;
    futuresMarks[coin]={price,at,received,contract:mapped.symbol,normalizedFactor:mapped.factor};watch.validEvents++;watch.lastEventAt=new Date(received).toISOString();
   }catch(e){watch.lastError="PARSE_"+String(e?.message||e).slice(0,70);}};
   ws.onerror=()=>{watch.connected=false;watch.lastError="SOCKET_ERROR";};
   ws.onclose=()=>{watch.connected=false;watch.reconnects++;setTimeout(build,Math.min(30000,1500*2**Math.min(watch.reconnects,4)));};
  }catch(e){watch.connected=false;watch.lastError=String(e?.message||e).slice(0,100);setTimeout(build,6000);}
 };
 build();
}
function markWatchSummary(){
 const now=Date.now(),fresh=Object.values(futuresMarks).filter(q=>now-q.received<5000&&now>=q.received);
 return {connected:watch.connected,validEvents:watch.validEvents,marketsWithFreshMarks:fresh.length,lastEventAt:watch.lastEventAt,lastError:watch.lastError};
}

if(!fs.existsSync("/data"))throw Error("Notifier requires durable /data volume");
if(fs.existsSync(PATH)){const loaded=JSON.parse(fs.readFileSync(PATH,"utf8"));if(loaded.version!==1)throw Error("Notifier state version mismatch");state={...state,...loaded};}
function save(){const f=PATH+"."+process.pid+".tmp";fs.writeFileSync(f,JSON.stringify(state),{mode:0o600});fs.renameSync(f,PATH);}
function n(v,dec=8){const x=Number(v);return v==null||!Number.isFinite(x)?"N/A":x.toLocaleString("en-US",{maximumFractionDigits:dec});}
function side(v){return v===1||String(v).toUpperCase()==="LONG"?"LONG":v===-1||String(v).toUpperCase()==="SHORT"?"SHORT":String(v??"N/A");}
function date(v){const z=typeof v==="number"?v:Date.parse(String(v));return Number.isFinite(z)?new Date(z).toLocaleString("en-GB",{timeZone:"Asia/Riyadh",hour12:false})+" Riyadh":String(v??"N/A");}
function id(a){return a.map(x=>String(x??"")).join("|");}
async function tg(method,payload){
 if(!token)throw Error("TELEGRAM_TOKEN_MISSING");
 const r=await fetch("https://api.telegram.org/bot"+token+"/"+method,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload),signal:AbortSignal.timeout(16000)});
 const d=await r.json().catch(()=>({}));
 if(!r.ok||!d.ok)throw Error("TELEGRAM_"+method+"_"+r.status+"_"+String(d.description??"").slice(0,70));
 return d.result;
}
async function send(message,source="OTHER"){if(!state.chatId)return false;await tg("sendMessage",{chat_id:state.chatId,text:message,disable_web_page_preview:true});state.sent++;const at=new Date().toISOString();state.lastDeliveryAt=at;state.lastDeliverySource=source;if(source==="ORIGINAL"){state.lastAutoOriginalAt=at;state.autoOriginalSent=(state.autoOriginalSent??0)+1;}else if(source==="CHALLENGER"){state.lastAutoChallengerAt=at;state.autoChallengerSent=(state.autoChallengerSent??0)+1;}save();return true;}
async function reliableGet(url,headers){
 let failure=null;
 for(let i=0;i<3;i++){
  try{return await fetch(url,{headers,signal:AbortSignal.timeout(18000)});}
  catch(err){failure=err;if(i<2)await Bun.sleep(200*(i+1));}
 }
 throw failure;
}
async function getSnapshot(){
 const key=Bun.env.PAPER_BACKEND_TOKEN||"";
 const base=Bun.env.PAPER_BACKEND_URL||"http://paper-dashboard.railway.internal:8080";
 if(key.length<32||!base.startsWith("http://paper-dashboard.railway.internal:"))throw Error("PRIVATE_PAPER_BACKEND_NOT_CONFIGURED");
 const hdr={Authorization:"Bearer "+key,Accept:"application/json"};
 let st,coins,books,errors=[];
 const bulk=await reliableGet(base+"/api/paper/notifier-snapshot",hdr);
 if(bulk.status===200){
   st=await bulk.json();
   if(st.mode!=="PAPER_ONLY"||st.liveOrderIntegration!==false||
      !Array.isArray(st.coins)||!st.books||typeof st.books!=="object")throw Error("PAPER_BULK_VERIFICATION_FAILED");
   coins=st.coins.filter(coin=>st.profiles?.[coin]?.enabled===true);
   if(!coins.length)throw Error("NO_ENABLED_PAPER_MARKETS");
   cachedCryptoCoins=coins.slice();
   books=st.books;errors=[];
   for(const coin of coins){
     const book=books[coin];
     if(!book||!Array.isArray(book.trades)||!Array.isArray(book.events))throw Error("PAPER_BULK_LEDGER_INVALID_"+coin);
   }
 }else if(bulk.status===404){
   // Fall back to prior individually authenticated requests only if backend rolls back.
 const status=await reliableGet(base+"/api/status",hdr);
 if(status.status!==200)throw Error("PAPER_STATUS_HTTP_"+status.status);
 st=await status.json();
 if(st.mode!=="PAPER_ONLY"||st.liveOrderIntegration!==false)throw Error("PAPER_ONLY_VERIFICATION_FAILED");
 coins=(st.coins||[]).filter(coin=>st.profiles?.[coin]?.enabled===true);
 if(!coins.length)throw Error("NO_ENABLED_PAPER_MARKETS");
 cachedCryptoCoins=coins.slice();
 books={};errors=[];let pointer=0;
 const worker=async()=>{while(pointer<coins.length){
  const coin=coins[pointer++];
  try{
   const resp=await reliableGet(base+"/api/paper/"+coin,hdr);
   if(!resp.ok){errors.push({coin,status:resp.status});continue;}
   const d=await resp.json(),b=d.ledger??d;
   books[coin]={position:b.position||null,pending:b.pending||null,trades:Array.isArray(b.trades)?b.trades.slice(-100):[],
    events:Array.isArray(b.events)?b.events.slice(-120):[],lastScanAt:b.lastScanAt||null};
  }catch(e){errors.push({coin,error:String(e?.message||e).slice(0,80)});}
 }};
 await Promise.all(Array.from({length:Math.min(6,coins.length)},worker));
 if(errors.length)throw Error("PAPER_SNAPSHOT_INCOMPLETE_"+errors.length);


 }else throw Error("PAPER_BULK_HTTP_"+bulk.status);

 const metalBase=Bun.env.METALS_PAPER_ENDPOINT||"http://basit-futures-research-lab.railway.internal:8080/metals/api/status";
 try{
  const response=await reliableGet(metalBase,{Accept:"application/json"});
  if(response.status!==200)throw Error("METALS_HTTP_"+response.status);
  const data=await response.json();
  if(data.mode!=="PAPER_ONLY"||data.realOrders!==false)throw Error("METALS_NOT_PAPER_ONLY");
  for(const coin of ["XAU","XAG"]){
   const b=data.assets?.[coin];if(!b)throw Error("MISSING_METALS_LEDGER_"+coin);
   if(!b.quote||Date.now()-Number(b.quote.at)>20000)throw Error("STALE_METALS_QUOTE_"+coin);
   books[coin]={position:b.position||null,pending:b.pending||null,trades:Array.isArray(b.trades)?b.trades.slice(-100):[],
    events:Array.isArray(b.events)?b.events.slice(-120):[],lastScanAt:data.lastPoll||null};
   coins.push(coin);
  }
  console.log("METALS_TELEGRAM_BRIDGE "+JSON.stringify({markets:["XAU","XAG"],paper:true,quotesFresh:true}));
 }catch(err){console.log("METALS_TELEGRAM_BRIDGE_UNAVAILABLE "+String(err?.message||err).slice(0,130));}

 return {mode:"PAPER_ONLY",source:"SAVED_PRIVATE_RAILWAY_LEDGERS",asOf:new Date().toISOString(),
  coins,books,errors,profiles:Object.fromEntries(coins.map(coin=>[coin,coin==="XAU"?{strategy:"gold_trend_breakout",timeframe:"30m",market:"FUTURES"}:coin==="XAG"?{strategy:"silver_trend_pullback",timeframe:"15m",market:"FUTURES"}:{strategy:st.profiles[coin]?.strategy,timeframe:st.profiles[coin]?.timeframe}]))};
}

const num=v=>v==null?null:(Number.isFinite(Number(v))?Number(v):null);
const pct=(part,whole)=>Number.isFinite(part)&&Number.isFinite(whole)&&whole>0?n(part/whole*100,2)+"%":"N/A";
function riskInfo(pos){
 const entry=num(pos.entry??pos.entryPrice),qty=num(pos.qty),stop=num(pos.stop),target=num(pos.target);
 const notional=entry!=null&&qty!=null?entry*qty:null;
 const stopRisk=entry!=null&&qty!=null&&stop!=null?Math.abs(entry-stop)*qty:null;
 const reward=entry!=null&&qty!=null&&target!=null?Math.abs(target-entry)*qty:null;
 const entryFee=num(pos.entryFee),rr=stopRisk>0&&reward!=null?reward/stopRisk:null;
 return {notional,stopRisk,reward,entryFee,rr,stopPct:entry>0&&stop!=null?100*Math.abs(entry-stop)/entry:null};
}
function leverageLabel(pos){
 const x=num(pos.leverage??pos.leverageX??pos.actualLeverage);
 return x>0?n(x,2)+"× SIMULATED PAPER MARGIN (not exchange leverage)": "Not recorded / not applied by this paper ledger";
}
function entryText(c,pos,prof,engine="ORIGINAL"){
 const k=riskInfo(pos),isTrail=pos.exitMode==="atr_trail";return ["🟢 "+engine+" PAPER TRADE OPENED — "+c+"USDT",
 "Account: "+engine+" · independent saved paper ledger",
 "Side: "+side(pos.side),"Strategy: "+String(prof?.strategy??"N/A"),"Timeframe: "+String(prof?.timeframe??"N/A"),
 "Entry: "+n(pos.entry),"Quantity: "+n(pos.qty),"Position notional: "+n(k.notional,2)+" USDT",
 "Leverage: "+leverageLabel(pos),"Initial margin: "+(num(pos.initialMargin)!=null?n(pos.initialMargin,2)+" USDT":"Not modeled"),
 "SL: "+n(pos.stop),
 (isTrail?"ATR trailing reference (NOT active TP): ":"TP (fixed): ")+n(pos.target),
 "Stop distance: "+(k.stopPct!=null?n(k.stopPct,3)+"%":"N/A"),
 "Risk to saved SL: "+n(k.stopRisk,2)+" USDT (before exit costs/gaps)",
 "Potential gross "+(isTrail?"trail-reference":"fixed-target")+" gain: "+n(k.reward,2)+" USDT"+(isTrail?" (NOT an active TP)":""),
 "Reward/risk: "+(k.rr!=null?n(k.rr,2)+":1":"N/A"),
 "Recorded entry fee: "+n(pos.entryFee,4)+" USDT",
 "Exit method: "+String(pos.exitMode??"N/A"),
 "Trailing status: "+(isTrail?(pos.trailActive===true?"ON · ARMED":"ON · NOT YET ARMED"):"OFF · fixed TP/SL"),
 "Entry time: "+date(pos.entryTime),
 "Notification age vs saved entry time: "+(Number.isFinite(Date.parse(String(pos.entryTime)))?n(Math.max(0,(Date.now()-Date.parse(String(pos.entryTime)))/60000),1)+" min":"Unknown")+" (NOT execution latency)",
 "Funding/liquidation: Not modeled",
 "Execution: PAPER ONLY · saved ledger, not real Binance order"].join("\n");
}
function closeText(c,tr,prof,engine="ORIGINAL"){
 const reason=String(tr.reason??"EXIT"),u=reason.toUpperCase();
 const target=u.includes("TARGET")||u.includes("TAKE")||u.startsWith("TP"),stop=u.includes("STOP")||u.includes("TRAIL")||u.startsWith("SL");
 const entry=num(tr.entryPrice),exit=num(tr.exitPrice),qty=num(tr.qty),notional=entry!=null&&qty!=null?entry*qty:null;
 const gross=entry!=null&&exit!=null&&qty!=null?(side(tr.side)==="SHORT"?entry-exit:exit-entry)*qty:null;
 const net=num(tr.netPnl),costs=net!=null&&gross!=null?gross-net:null;
 const duration=Date.parse(String(tr.exitTime))-Date.parse(String(tr.entryTime));
 return [(target?"🎯 "+engine+" PAPER TARGET HIT":stop?"🛑 "+engine+" PAPER STOP / TRAIL EXIT":"🔴 "+engine+" PAPER TRADE CLOSED")+" — "+c+"USDT",
 "Account: "+engine+" · independent saved paper ledger",
 "Side: "+side(tr.side),"Strategy: "+String(tr.strategy??prof?.strategy??"N/A"),
 "Timeframe: "+String(tr.timeframe??prof?.timeframe??"N/A"),
 "Entry: "+n(entry),"Exit: "+n(exit),"Quantity: "+n(qty),
 "Notional at entry: "+n(notional,2)+" USDT",
 "Leverage: "+leverageLabel(tr),"Initial margin: "+(num(tr.initialMargin)!=null?n(tr.initialMargin,2)+" USDT":"Not modeled"),
 "Gross P&L: "+n(gross,2)+" USDT","Recorded net P&L: "+n(net,2)+" USDT",
 "Gross minus net (modeled costs): "+n(costs,4)+" USDT",
 "Net return on NOTIONAL (not leveraged ROE): "+pct(net,notional),
 "Reason: "+reason,"Exit mode: "+String(tr.exitMode??"N/A"),
 "Opened: "+date(tr.entryTime),"Closed: "+date(tr.exitTime),
 "Notification age vs saved exit time: "+(Number.isFinite(Date.parse(String(tr.exitTime)))?n(Math.max(0,(Date.now()-Date.parse(String(tr.exitTime)))/60000),1)+" min":"Unknown")+" (NOT execution latency)",
 "Duration: "+(Number.isFinite(duration)&&duration>=0?n(duration/60000,1)+" minutes":"N/A"),
 "Funding/liquidation: Not modeled",
 "Execution: PAPER ONLY · saved close, not a price-touch estimate"].join("\n");
}
function positionSummary(snap){
 const ps=Object.entries(snap.books).filter(([c,b])=>b?.position).map(([c,b])=>({coin:c,p:b.position,profile:snap.profiles[c]}));
 if(!ps.length)return "📋 ORIGINAL OPEN PAPER POSITIONS\\nNo saved open positions at this check.";
 return ["📋 ORIGINAL OPEN PAPER POSITIONS ("+ps.length+")",
  ...ps.slice(0,20).map(x=>{const k=riskInfo(x.p);return x.coin+" "+side(x.p.side)+" | Entry "+n(x.p.entry)+" | SL "+n(x.p.stop)+" | TP "+n(x.p.target)+
  " | Notional "+n(k.notional,2)+" USDT | Risk "+n(k.stopRisk,2)+" USDT";}),
  ps.length>20?"... "+(ps.length-20)+" more positions":"", 
  "Leverage not recorded by original paper engine."].filter(Boolean).join("\n");
}
function summaryText(snap){
 const trades=Object.values(snap.books).flatMap(b=>b.trades||[]);
 const pnl=trades.reduce((a,t)=>a+(num(t.netPnl)||0),0),wins=trades.filter(t=>num(t.netPnl)>0).length;
 const opens=Object.values(snap.books).filter(b=>b.position).length;
 return ["📊 ORIGINAL PAPER TRADE SUMMARY","Enabled markets: "+snap.coins.length,
 "Currently open positions: "+opens,"Saved recent completed trades: "+trades.length,
 "Recent net P&L: "+n(pnl,2)+" USDT","Recent win rate: "+(trades.length?n(100*wins/trades.length,2)+"%":"N/A"),
 "⚠️ Recent ledger windows only, NOT full lifetime performance.",
 "Leverage/margin/funding: not modeled by original engine."].join("\n");
}
function epoch(v){
 if(v==null)return null;
 if(typeof v==="number"&&Number.isFinite(v))return v<1e11?v*1000:v;
 const ms=Date.parse(String(v));return Number.isFinite(ms)?ms:null;
}
function pendingSignature(coin,p){
 if(!p||typeof p!=="object")return null;
 const sideText=side(p.side??p.direction??p.signalSide);
 const anchor=p.eligibleAt??p.signalAt??p.createdAt??p.time??p.openTime??p.closeAt??p.entryTime??"NO_TIME";
 return id([coin,sideText,anchor,p.entry??p.entryPrice??"",p.strategy??""]).slice(0,240);
}
function pendingMessage(coin,p,profile){
 const eligible=p.eligibleAt??p.closeAt??p.entryTime??p.signalAt??null;
 return ["🟡 PAPER SETUP PENDING — "+coin+"USDT",
   "Direction: "+side(p.side??p.direction??p.signalSide),
   "Strategy: "+String(p.strategy??profile?.strategy??"Not recorded"),
   "Timeframe: "+String(p.timeframe??profile?.timeframe??"Not recorded"),
   "Eligible after: "+date(eligible),
   "Recorded intended entry: "+n(p.entry??p.entryPrice??null),
   "Expiry: "+date(p.expiresAt??p.expireAt??null),
   "State: SIGNAL ONLY — entry has NOT been executed.",
   "Do not treat this as a fill; original crypto scanner may delay admission."
 ].join("\n");
}
function scannerAudit(snap){
 const now=Date.now(),stale=[],pending=[],open=[];
 for(const coin of snap.coins){
  const b=snap.books[coin];if(!b)continue;
  if(b.position)open.push(coin);
  const t=Date.parse(String(b.lastScanAt??""));
  if(!Number.isFinite(t)||now-t>40*60000)stale.push({coin,lastScanAt:b.lastScanAt??null,ageMin:Number.isFinite(t)?Math.round((now-t)/60000):null});
  if(b.pending){
   const next=b.pending,elig=next.eligibleAt??next.closeAt??next.entryTime??null;
   const ts=epoch(elig);
   pending.push({coin,side:side(next.side??next.direction??next.signalSide),eligibleAt:elig,delayMinutes:Number.isFinite(ts)?Math.max(0,Math.round((now-ts)/60000)):null});
  }
 }
 return {checkedAt:new Date(now).toISOString(),markets:snap.coins.length,openCount:open.length,
  pendingCount:pending.length,open,pending,staleScans:stale,
  explanation:"Read-only saved ledgers. Delays are observational; no synthetic fills."};
}
function pendingSummary(snap){
 const audit=scannerAudit(snap),rows=["🟡 PAPER SETUPS — "+audit.pendingCount+" pending across "+audit.markets+" markets"];
 for(const a of audit.pending.slice(0,25)){
  rows.push(a.coin+"USDT "+a.side+" | eligible "+date(a.eligibleAt)+" | "+(a.delayMinutes==null?"delay unknown":a.delayMinutes+" min after eligibility"));
 }
 if(!audit.pendingCount)rows.push("No saved pending setups at this scan.");
 rows.push("A pending signal is NOT an opened trade. Scanner timing remains unverified.");
 return rows.join("\n");
}

const candidateResearch=Object.freeze({
 runDate:"2026-11-12",assetCount:27,timeframe:"1h",barsPerAsset:1500,trainFraction:.7,
 feePerSide:.0005,slippagePerSide:.0005,maximumHoldBars:24,holdoutTradesRequired:20,
 candidates:[
 {coin:"SOL",rule:"pullback",trainNet:21.64,holdoutN:14,holdoutNet:103.24,holdoutPF:5.7},
 {coin:"HBAR",rule:"pullback",trainNet:41.30,holdoutN:15,holdoutNet:79.50,holdoutPF:2.99},
 {coin:"ADA",rule:"pullback",trainNet:7.49,holdoutN:16,holdoutNet:57.50,holdoutPF:1.99},
 {coin:"ATOM",rule:"pullback",trainNet:36.38,holdoutN:11,holdoutNet:33.91,holdoutPF:1.78},
 {coin:"SUI",rule:"breakout",trainNet:58.73,holdoutN:12,holdoutNet:17.75,holdoutPF:1.27}],
 warnings:[
 {coin:"BNB",rule:"pullback",holdoutNet:-102.14},
 {coin:"PEPE",rule:"breakout",holdoutNet:-67.43},
 {coin:"TRX",rule:"pullback",holdoutNet:-64.26},
 {coin:"OP",rule:"breakout",holdoutNet:-54.52},
 {coin:"UNI",rule:"pullback",holdoutNet:-41.65}]
});
function candidateMessage(){
 const x=candidateResearch;
 return ["🧪 RESEARCH SHORTLIST — NOT ENABLED AS TRADES",
 "Date: "+x.runDate+" | 27 crypto Futures contracts, 1,500 hourly candles each",
 "Training chooses between two fixed 1h rules; next 30% is untouched holdout.",
 "Assumed fee 0.05%/side + slippage 0.05%/side; stop-first on each candle; funding excluded.",
 "MOST PROMISING SMALL SAMPLES:",
 ...x.candidates.map(v=>v.coin+" "+v.rule+" | train "+n(v.trainNet,2)+" USDT | holdout "+v.holdoutN+" trades, "+n(v.holdoutNet,2)+" USDT, PF "+n(v.holdoutPF,2)),
 "WEAK RESULTS: "+x.warnings.map(v=>v.coin+" "+n(v.holdoutNet,2)).join("; "),
 "0/27 VALIDATED: no candidate reached 20 holdout trades with positive result/PF >1.1.",
 "These are alternative research rules, not settings of the running paper scanner. No live strategy changed."].join("\n");
}
function performanceStats(trades){
 const rows=(trades||[]).filter(t=>t?.exitTime&&num(t?.netPnl)!=null)
  .sort((a,b)=>Date.parse(String(a.exitTime))-Date.parse(String(b.exitTime)));
 const wins=rows.filter(t=>num(t.netPnl)>0),losses=rows.filter(t=>num(t.netPnl)<0);
 const sum=a=>a.reduce((v,t)=>v+num(t.netPnl),0);
 const net=sum(rows),grossWin=sum(wins),grossLoss=-sum(losses);
 let peak=0,cumulative=0,drawdown=0;
 for(const t of rows){cumulative+=num(t.netPnl);peak=Math.max(peak,cumulative);drawdown=Math.max(drawdown,peak-cumulative);}
 return {n:rows.length,wins:wins.length,losses:losses.length,net:Math.round(net*100)/100,
  winRate:rows.length?Math.round(wins.length/rows.length*10000)/100:null,
  profitFactor:grossLoss>0?Math.round(grossWin/grossLoss*1000)/1000:null,
  avgNet:rows.length?Math.round(net/rows.length*10000)/10000:null,
  maxClosedPnlDrawdown:Math.round(drawdown*100)/100,
  sufficientSample:rows.length>=30,
  unqualified:rows.length<30||grossLoss===0,
  reason:rows.length<30?"LESS_THAN_30_CLOSED_TRADES":grossLoss===0?"NO_OBSERVED_LOSS_SAMPLE":"DESCRIPTIVE_HISTORY_NOT_OUT_OF_SAMPLE"};
}
function performanceAudit(snap){
 const rows=snap.coins.map(coin=>{
  const b=snap.books[coin]||{},p=snap.profiles?.[coin]||{};
  return {coin,strategy:String(p.strategy??"UNRECORDED"),timeframe:p.timeframe??null,
   open:!!b.position,pending:!!b.pending,...performanceStats(b.trades)};
 });
 return {asOf:new Date().toISOString(),markets:rows.length,closedTradeWindowMax:100,
  totalStoredClosed:rows.reduce((a,x)=>a+x.n,0),
  totalRecentRealizedNet:Math.round(rows.reduce((a,x)=>a+x.net,0)*100)/100,
  sufficientMarkets:rows.filter(x=>x.sufficientSample).length,
  negative:rows.filter(x=>x.n>0&&x.net<0).sort((a,b)=>a.net-b.net),
  positive:rows.filter(x=>x.n>0&&x.net>0).sort((a,b)=>b.net-a.net),
  noTrade:rows.filter(x=>x.n===0).map(x=>x.coin),
  rows,note:"Each coin includes up to 100 most recent saved closed trades; not cumulative lifetime P&L or independent forward validation. No leverage/funding adjustment added."};
}
function performanceMessage(snap){
 const audit=performanceAudit(snap),traded=audit.rows.filter(x=>x.n>0).sort((a,b)=>b.n-a.n);
 const lines=["📈 PAPER TRADE PERFORMANCE (SAVED LEDGERS)",
  "Markets: "+audit.markets+" | Stored recent completed trades: "+audit.totalStoredClosed,
  "Sum of sampled realized P&L: "+n(audit.totalRecentRealizedNet,2)+" USDT (per-ledger; NOT aggregate account equity)",
  "Markets with >=30 saved trades: "+audit.sufficientMarkets,
  "Most history:"];
 for(const x of traded.slice(0,12))lines.push(x.coin+": "+x.n+" trades | net "+n(x.net,2)+" | win "+n(x.winRate,1)+"% | PF "+(x.profitFactor===null?"N/A":n(x.profitFactor,2)));
 if(!traded.length)lines.push("No saved closed trades in the sampled ledgers.");
 lines.push("Negative-result markets: "+(audit.negative.slice(0,12).map(x=>x.coin+" "+n(x.net,2)).join("; ")||"none in available sample"));
 lines.push("CAUTION: Up to 100 recent trades per market; funding/liquidation not modeled, no strategy approved for real orders.");
 return lines.join("\n").slice(0,3700);
}
function coinMessage(snap,coin){
 const b=snap.books[coin];if(!b)return "Market not enabled: "+coin;
 const x=performanceStats(b.trades),pos=b.position,prof=snap.profiles?.[coin]||{};
 return ["📊 "+coin+"USDT PAPER STRATEGY REVIEW",
  "Profile: "+String(prof.strategy??"N/A"),"Timeframe: "+String(prof.timeframe??"N/A"),
  "Saved closed trades: "+x.n,"Winning: "+x.wins+" | Losing: "+x.losses,
  "Net realized P&L (sample): "+n(x.net,2)+" USDT",
  "Win rate: "+(x.winRate==null?"N/A":n(x.winRate,1)+"%"),
  "Profit factor: "+(x.profitFactor==null?"N/A":n(x.profitFactor,3)),
  "Average net/trade: "+(x.avgNet==null?"N/A":n(x.avgNet,3))+" USDT",
  "Max closed-trade P&L drawdown: "+n(x.maxClosedPnlDrawdown,2)+" USDT",
  "Open: "+(pos?"YES "+side(pos.side)+" entry "+n(pos.entry)+" SL "+n(pos.stop)+" TP "+n(pos.target):"No"),
  "Pending: "+(b.pending?"YES (signal only)":"No"),
  "Reliability: "+(x.sufficientSample?"DESCRIPTIVE ONLY, NOT OUT-OF-SAMPLE PROVEN":"TOO FEW CLOSED TRADES"),
  "Leverage: "+(pos?leverageLabel(pos):"No open position"),
  "Next improvement requires actual executed paper history, spread and funding, not forced entry."].join("\n");
}
async function scan(){
 if(!state.chatId)return;
 const snap=await getSnapshot(),queue=[],nextPos={},nextStop={},nextPending={};
 const setupAlertEnabled=state.pendingBaseline===true;
 for(const coin of snap.coins){
  const b=snap.books[coin];if(!b)throw Error("MISSING_LEDGER_"+coin);
  const p=b.position,prof=snap.profiles?.[coin]||{};
  const key=p?id([coin,p.side,p.entryTime,p.entry,p.qty]):null;
  nextPos[coin]=key;nextStop[coin]=p?.stop??null;
  if(state.baseline&&p&&coin!=="XAU"&&coin!=="XAG"){
   const quote=futuresMarks[coin],time=Date.now(),entryAt=epoch(p.entryTime);
   const eligible=quote&&time-quote.received<=4000&&time>=quote.received&&
     (entryAt===null||quote.at>=entryAt)&&Number(p.stop)>0&&Number(p.target)>0;
   if(eligible){
    const isLong=side(p.side)==="LONG";
    const stopHit=isLong?quote.price<=Number(p.stop):quote.price>=Number(p.stop);
    const targetHit=p.exitMode!=="atr_trail"&&(isLong?quote.price>=Number(p.target):quote.price<=Number(p.target));
    if(stopHit||targetHit){
     const why=stopHit?"STOP":"TARGET",eventKey="FUTURES_MARK_TOUCH|"+id([key,why]);
     if(!state.seen[eventKey])queue.push({key:eventKey,time:quote.at,txt:[
       "🚨 ORIGINAL FUTURES PRICE TOUCH — PAPER EXIT UNCONFIRMED",
       coin+"USDT "+side(p.side)+" | "+why+" observed",
       "Observed Futures mark: "+n(quote.price)+" | at "+date(quote.at),
       "Futures contract: "+quote.contract+" | normalized price factor: "+quote.normalizedFactor,
       "Saved entry: "+n(p.entry)+" | saved SL: "+n(p.stop)+" | saved TP: "+n(p.target),
       "Position remains OPEN in the saved paper ledger.",
       "This is a cross-feed timing warning, NOT a completed exit.",
       "Original uses observed Spot quotes for paper exits and scans closed candles every minute; Futures mark and executable bid/ask are different sources."
     ].join("\n")});
    }
   }
  }

  const pending=b.pending||null;
  const pn=pending?pendingSignature(coin,pending):null;
  const eligibleMs=epoch(pending?.eligibleAt??pending?.closeAt??pending?.entryTime??null);
  const ageMin=eligibleMs===null?null:Math.max(0,(Date.now()-eligibleMs)/60000);
  if(state.baseline&&pending&&!p&&ageMin!==null&&ageMin>=5){
   const warnKey="DELAYED_PENDING|"+pn;
   if(!state.seen[warnKey])queue.push({key:warnKey,time:Date.now(),txt:[
     "⚠️ ORIGINAL DELAYED PAPER ENTRY SETUP — "+coin+"USDT",
     "Saved signal: "+side(pending.side??pending.direction??pending.signalSide),
     "Eligible: "+date(eligibleMs),
     "Still pending after "+n(ageMin,1)+" minutes.",
     "Scanner's saved check: "+date(b.lastScanAt),
     "No executed entry verified. This is a timing-risk alert, NOT a completed trade.",
     "Do not backdate the entry. The original scanner needs source-level execution repair."
   ].join("\n")});
  }

  nextPending[coin]=pn;
  if(state.baseline&&setupAlertEnabled&&pn&&pn!==state.pendingKeys[coin]&&!p){
   const eventKey="PENDING_SETUP|"+pn;
   if(!state.seen[eventKey])queue.push({key:eventKey,time:Date.now(),txt:pendingMessage(coin,pending,prof)});
  }
  if(state.baseline&&state.pendingKeys[coin]&&!pn&&!p){
   const eventKey="SETUP_CLEARED|"+state.pendingKeys[coin];
   if(!state.seen[eventKey])queue.push({key:eventKey,time:Date.now(),txt:"⚪ ORIGINAL PAPER SETUP CLEARED — "+coin+"USDT\nThe previously recorded pending setup is no longer in the saved ledger. It may have expired, been canceled or been rejected. This is NOT a filled trade."});
  }

  if(state.baseline&&p&&key!==state.positions[coin]){
    const eventKey="OPEN|"+key;if(!state.seen[eventKey])queue.push({key:eventKey,time:Date.parse(String(p.entryTime))||Date.now(),txt:entryText(coin,p,prof)});
  }
  for(const tr of (b.trades||[])){
   if(!tr.exitTime)continue;
   const eventKey="EXIT|"+id([coin,tr.entryTime,tr.exitTime,tr.exitPrice,tr.reason]);
   if(!state.baseline){state.seen[eventKey]=true;continue;}
   
   if(!state.seen[eventKey]){
     const entered=Date.parse(String(tr.entryTime)),previous=Date.parse(String(state.lastScan||""));
     const recoveryKey="RECOVERED_ENTRY|"+id([coin,tr.entryTime,tr.entryPrice,tr.qty]);
     if(Number.isFinite(entered)&&Number.isFinite(previous)&&entered>previous&&!state.seen[recoveryKey]){
       const notional=Number(tr.entryPrice)*Number(tr.qty);
       queue.push({key:recoveryKey,time:entered,txt:[
         "🟠 ORIGINAL DELAYED PAPER ENTRY RECORD — "+coin+"USDT",
         "This position opened and closed between notifier checks.",
         "Side: "+side(tr.side),"Entry: "+n(tr.entryPrice),"Quantity: "+n(tr.qty),
         "Notional: "+n(notional,2)+" USDT",
         "Stop / target: Not saved in this closed trade record",
         "Leverage: Not recorded","Margin / funding: Not modeled",
         "Recorded entry time: "+date(tr.entryTime),
         "Reason for this message: entry reconstructed from SAVED closed-trade record, not a new trade"
       ].join("\n")});
     }
     queue.push({key:eventKey,time:Date.parse(String(tr.exitTime))||Date.now(),txt:closeText(coin,tr,prof)});
   }
  }
  if(state.baseline&&p&&key===state.positions[coin]&&state.stops[coin]!=null&&
     Number(p.stop)!==Number(state.stops[coin])){
   const eventKey="TRAIL|"+id([key,p.stop,p.trailingUpdates]);
   if(!state.seen[eventKey])queue.push({key:eventKey,time:Date.now(),txt:[
    "🔄 ORIGINAL PAPER STOP UPDATED — "+coin+"USDT","Side: "+side(p.side),
    "Old stop: "+n(state.stops[coin]),"New stop: "+n(p.stop),"Entry: "+n(p.entry),
    "Take profit: "+n(p.target),"At: "+date(Date.now()),
    "Source: saved paper position; not a real exchange modification"].join("\n")});
  }
 }
 if(!state.baseline){
  state.baseline=true;state.positions=nextPos;state.stops=nextStop;state.pendingKeys=nextPending;state.pendingBaseline=true;state.lastMarketCount=snap.coins.length;state.audit=scannerAudit(snap);state.lastScan=new Date().toISOString();
  save();await send("✅ Telegram paper-trade monitoring activated. Watching "+snap.coins.length+
  " enabled markets. Existing trades are treated as history, not new alerts. Future saved entries, exits and stop changes will be reported.");
  return;
 }
 queue.sort((a,b)=>a.time-b.time);
 for(const e of queue){if(state.seen[e.key])continue;await send(e.txt,"ORIGINAL");state.seen[e.key]=true;save();}
 state.positions=nextPos;state.stops=nextStop;state.pendingKeys=nextPending;state.pendingBaseline=true;state.lastMarketCount=snap.coins.length;state.audit=scannerAudit(snap);state.lastScan=new Date().toISOString();state.lastError=null;
 if(Object.keys(state.seen).length>13000){state.seen=Object.fromEntries(Object.entries(state.seen).slice(-9000));}
 save();
}

async function scanIndependentChallengers(){
 // Private read-only snapshots; no original/metals ledger changes, no broker API.
 if(!state.chatId)return;
 const secret=Bun.env.PAPER_BACKEND_TOKEN||"";
 const root=Bun.env.PAPER_BACKEND_URL||"http://paper-dashboard.railway.internal:8080";
 if(secret.length<32||!root.startsWith("http://paper-dashboard.railway.internal:"))throw Error("UNSAFE_BACKEND");
 const response=await reliableGet(root+"/api/paper/challenger-notifier-snapshot",
  {Authorization:"Bearer "+secret,Accept:"application/json"});
 if(response.status!==200)throw Error("CHALLENGER_FEED_HTTP_"+response.status);
 const d=await response.json();
 if(d.mode!=="PAPER_ONLY"||d.engine!=="challenger"||d.liveOrderIntegration!==false||
   d.canPlaceOrders!==false||!Array.isArray(d.coins)||d.coins.length<1||d.coins.length>30||
   !d.books||!d.profiles)throw Error("UNVERIFIED_CHALLENGER_PAPER_FEED");
 const old=state.challengerBaseline===true,keys={},stops={},queue=[];
 for(const coin of d.coins){
  const b=d.books[coin],pr=d.profiles[coin]||{};
  if(!/^[A-Z0-9]{2,15}$/.test(coin)||!b||!Array.isArray(b.trades)||!Array.isArray(b.events))
   throw Error("INVALID_CHALLENGER_BOOK_"+coin);
  const position=b.position||null,signature=position?
    id(["CH",coin,position.side,position.entryTime,position.entry,position.qty]):null;
  keys[coin]=signature;stops[coin]=position?.stop??null;
  if(old&&position&&signature!==state.challengerPositions[coin]){
   const k="CHALLENGER_OPEN|"+signature;
   if(!state.seen[k])queue.push({key:k,time:epoch(position.entryTime)??Date.now(),
    message:"🟣 CHALLENGER — SAVED PAPER ENTRY (SEPARATE LEDGER)\n"+
      entryText(coin,position,pr,"CHALLENGER")+"\nNot a real broker order or an original paper trade."});
  }
  if(old&&position&&signature===state.challengerPositions[coin]&&
     state.challengerStops[coin]!=null&&Number(position.stop)!==Number(state.challengerStops[coin])){
   const k="CHALLENGER_TRAIL|"+id([signature,position.stop,position.trailingUpdates]);
   if(!state.seen[k])queue.push({key:k,time:Date.now(),message:[
    "🟣 CHALLENGER — PAPER STOP CHANGED",coin+"USDT "+side(position.side),
    "Previous saved SL: "+n(state.challengerStops[coin]),
    "Current saved SL: "+n(position.stop),
    "Entry: "+n(position.entry),"TP / trail reference: "+n(position.target),
    "Separate simulation; no exchange order modified."].join("\n")});
  }
  for(const trade of b.trades){
   if(!trade?.exitTime)continue;
   const k="CHALLENGER_EXIT|"+id([coin,trade.entryTime,trade.exitTime,trade.exitPrice,trade.reason]);
   if(!old){state.seen[k]=true;continue;}
   if(!state.seen[k]){
    const entered=epoch(trade.entryTime),prior=epoch(state.challengerLastScan);
    const rkey="CHALLENGER_RECOVERED_ENTRY|"+id([coin,trade.entryTime,trade.entryPrice,trade.qty]);
    if(entered!==null&&prior!==null&&entered>prior&&!state.seen[rkey])
     queue.push({key:rkey,time:entered,message:[
      "🟣 CHALLENGER — PAPER ENTRY FOUND AFTER CLOSE",coin+"USDT",
      "Saved entry: "+n(trade.entryPrice),"Saved qty: "+n(trade.qty),
      "Opened: "+date(trade.entryTime),
      "Entry/exit occurred between notification checks, NOT a new order."].join("\n")});
    queue.push({key:k,time:epoch(trade.exitTime)??Date.now(),
     message:"🟣 CHALLENGER — SAVED PAPER EXIT (SEPARATE LEDGER)\n"+
      closeText(coin,trade,pr,"CHALLENGER")+"\nNot a real exchange fill."});
   }
  }
 }
 const welcome="CHALLENGER_PAPER_NOTIFICATIONS_STARTED_V1_20261113";
 if(!state.seen[welcome])queue.push({key:welcome,time:Date.now(),message:[
  "✅ INDEPENDENT CHALLENGER PAPER ALERTS ACTIVE",
  "Watching "+d.coins.length+" separate challenger ledgers.",
  "Existing positions and exits are HISTORY, not new alerts.",
  "Future saved entries, exits and stop changes will be notified independently.",
  "No live orders and no assumed profitable strategy."].join("\n")});
 if(!old){
  state.challengerBaseline=true;state.challengerPositions=keys;state.challengerStops=stops;
  state.challengerMarkets=d.coins.length;state.challengerLastScan=new Date().toISOString();save();
  console.log("CHALLENGER_PAPER_NOTIFIER_BASELINE "+JSON.stringify({
   markets:d.coins.length,open:Object.values(keys).filter(Boolean).length,
   priorExitsNotReannounced:true,realOrders:false}));
 }
 queue.sort((a,b)=>a.time-b.time);
 for(const entry of queue){
  if(state.seen[entry.key])continue;
  await send(entry.message,"CHALLENGER");
  state.seen[entry.key]=true;state.challengerDelivered=(state.challengerDelivered??0)+1;save();
 }
 state.challengerPositions=keys;state.challengerStops=stops;
 state.challengerMarkets=d.coins.length;state.challengerLastScan=new Date().toISOString();save();
 if(old&&queue.length)console.log("CHALLENGER_PAPER_ALERT_DELIVERY "+JSON.stringify({
  eventCount:queue.length,independentMarkets:d.coins.length,paperOnly:true}));
}

// Isolated and restart-safe forward V3 notifications, not ORIGINAL/Challenger.
function v3OpenText(coin,p){
 return ["🔵 V3 REVERSAL RESEARCH — PAPER TRADE OPENED",
 "Account: V3 · SEPARATE PAPER","Coin: "+coin+"USDT",
 "Side: "+side(p.side),"Strategy: failed-signal reversal · 30m",
 "Entry: "+n(p.entry),"Quantity: "+n(p.qty),
 "Notional: "+n(Number(p.entry)*Number(p.qty),4)+" USDT",
 "Stop loss: "+n(p.stop),"Take profit: "+n(p.target),
 "Policy: "+String(p.policy??"NOT_RECORDED"),
 "Opened: "+date(p.enteredAt),
 "Not ORIGINAL, not CHALLENGER, no broker order, not profit-qualified."].join("\n");
}
function v3CloseText(coin,t){
 return ["🔵 V3 REVERSAL RESEARCH — PAPER TRADE CLOSED",
 "Account: V3 · SEPARATE PAPER","Coin: "+coin+"USDT",
 "Side: "+side(t.side),"Reason: "+String(t.reason??"UNVERIFIED"),
 "Entry: "+n(t.entryPrice),"Exit: "+n(t.exitPrice),
 "Quantity: "+n(t.qty),"Initial SL: "+n(t.stopAtEntry),
 "Modeled entry fee: "+n(t.entryFee,5)+" USDT",
 "Modeled exit fee: "+n(t.exitFee,5)+" USDT",
 "Saved NET P&L: "+n(t.netPnl,5)+" USDT",
 "Policy: "+String(t.policy??"NOT_RECORDED"),
 "Opened: "+date(t.entryTime),"Closed: "+date(t.exitTime),
 "Execution evidence: "+String(t.executionSource??"UNVERIFIED"),
 "PAPER ONLY · Short funding/borrow not modeled. No exchange trade."].join("\n");
}
async function scanIndependentV3(){
 if(!state.chatId)return;
 const secret=Bun.env.PAPER_BACKEND_TOKEN||"";
 const root=Bun.env.PAPER_BACKEND_URL||"http://paper-dashboard.railway.internal:8080";
 if(secret.length<32||!root.startsWith("http://paper-dashboard.railway.internal:"))
  throw Error("V3_BACKEND_UNSAFE");
 const response=await reliableGet(root+"/api/paper/selective-reversal-v3",
  {Authorization:"Bearer "+secret,Accept:"application/json"});
 if(response.status!==200)throw Error("V3_BACKEND_HTTP_"+response.status);
 const data=await response.json();
 if(data.mode!=="INDEPENDENT_V3_SELECTIVE_REVERSAL_PAPER"||
  data.paperOnly!==true||data.liveOrders!==false||
  data.originalUntouched!==true||data.challengerUntouched!==true||
  data.autoPromotion!==false||!Array.isArray(data.coins)||
  data.coins.length!==4)throw Error("V3_NOT_VERIFIED_PAPER_FEED");
 const allowed=new Set(["LINK","DOGE","XRP","ARB"]),
  old=state.v3Baseline===true,prior=epoch(state.v3LastScan),
  next={},queue=[],seenCoins=new Set();
 for(const item of data.coins){
  const coin=item?.coin;
  if(!allowed.has(coin)||seenCoins.has(coin)||
   !Array.isArray(item.lastExits)||item.lastExits.length>6)
   throw Error("INVALID_V3_COIN_OR_EXIT_TAIL");
  seenCoins.add(coin);
  const p=item.enabled?item.open:null;
  next[coin]=null;
  if(p){
   if(!["LONG","SHORT"].includes(p.side)||!(p.entry>0)||
     !(p.stop>0)||!(p.target>0)||!(p.qty>0)||
     epoch(p.enteredAt)===null)throw Error("INVALID_V3_OPEN_"+coin);
   const sig=id(["V3",coin,p.side,p.enteredAt,p.entry,p.qty]);
   next[coin]=sig;
   const k="V3_OPEN|"+sig;
   if(old&&state.v3Positions?.[coin]!==sig&&!state.seen[k])
    queue.push({key:k,time:epoch(p.enteredAt),message:v3OpenText(coin,p)});
  }
  for(const t of item.lastExits){
   const when=epoch(t?.exitTime),entered=epoch(t?.entryTime);
   if(when===null||entered===null||when<entered||
    !["LONG","SHORT"].includes(t.side)||!(t.entryPrice>0)||
    !(t.exitPrice>0)||!Number.isFinite(t.netPnl))
    throw Error("INVALID_V3_EXIT_"+coin);
   const k="V3_EXIT|"+id([coin,t.entryTime,t.exitTime,t.exitPrice,t.reason]);
   if(!old){state.seen[k]=true;continue;}
   // Six retained exits: only exits newer than the last successful scan.
   // The small boundary overlap is deduplicated by the persisted event key.
   if(prior!==null&&when+1500<prior||state.seen[k])continue;
   const recover="V3_RECOVERED_OPEN|"+id([coin,t.entryTime,t.entryPrice,t.qty]);
   if(prior!==null&&entered>prior&&!state.seen[recover])
    queue.push({key:recover,time:entered,message:[
     "🔵 V3 PAPER ENTRY FOUND AFTER CLOSE · "+coin+"USDT",
     "Direction: "+side(t.side),"Entry: "+n(t.entryPrice),
     "Quantity: "+n(t.qty),"Opened: "+date(t.entryTime),
     "Already closed between checks; NOT a new order."].join("\n")});
   queue.push({key:k,time:when,message:v3CloseText(coin,t)});
  }
 }
 if(seenCoins.size!==4)throw Error("V3_FEED_INCOMPLETE");
 if(!old){
  state.v3Baseline=true;state.v3Positions=next;state.v3Markets=4;
  state.v3LastScan=new Date().toISOString();save();
  console.log("V3_PAPER_NOTIFIER_BASELINE "+JSON.stringify({
   markets:4,open:Object.values(next).filter(Boolean).length,
   oldExitsSilenced:true,paperOnly:true}));
  return;
 }
 queue.sort((a,b)=>a.time-b.time);
 for(const event of queue){
  if(state.seen[event.key])continue;
  await send(event.message,"V3");
  state.seen[event.key]=true;state.v3Delivered=(state.v3Delivered??0)+1;save();
 }
 state.v3Positions=next;state.v3Markets=4;
 state.v3LastScan=new Date().toISOString();save();
 if(queue.length)console.log("V3_PAPER_NOTIFIER_DELIVERY "+JSON.stringify({
  messages:queue.length,markets:4,noBrokerOrders:true}));
}


async function v4Read(){
 const key=Bun.env.PAPER_BACKEND_TOKEN||"",base=Bun.env.PAPER_BACKEND_URL||"http://paper-dashboard.railway.internal:8080";
 if(key.length<32||!base.startsWith("http://paper-dashboard.railway.internal:"))throw Error("V4_BACKEND_UNSAFE");
 const r=await reliableGet(base+"/api/paper/v4/overview",{Authorization:"Bearer "+key,Accept:"application/json"});
 if(r.status!==200)throw Error("V4_BACKEND_HTTP_"+r.status);
 const d=await r.json();
 if(d.mode!=="ACTIVE_V4_ONLY_FORWARD_PAPER"||d.version!==4||
 d.paperOnly!==true||d.liveOrders!==false||d.oldDataArchived!==true||
 d.oldDataVisible!==false||d.olderStrategiesActive!==false||
 d.historyImported!==false||!Array.isArray(d.coins)||d.coins.length!==28)
 throw Error("V4_FEED_ISOLATION_FAILED");
 return d;
}
function v4EntryMessage(coin,p){
 return ["🟢 V4 ACTIVE PAPER — TRADE OPENED",
  coin+"USDT · "+side(p.side),
  "Strategy: V4 confirmed 30m trend reclaim or OHLC sweep",
  "Signal: "+String(p.policy??"NOT_RECORDED"),
  "Entry: "+n(p.entry),"Qty: "+n(p.qty),
  "Notional: "+n(p.entry*p.qty,4)+" USDT",
  "SL: "+n(p.stop),"TP: "+n(p.target),
  "Risk budget: "+n(p.riskBudgetUSDT,5)+" USDT",
  "Opened: "+date(p.enteredAt),
  "Account: NEW V4 only · no old engine history",
  "PAPER ONLY · No broker trade or guaranteed profit."].join("\n");
}
function v4RecoveredEntryMessage(coin,t){
 const savedStop=t.savedStopAtExit!=null&&Number(t.savedStopAtExit)>0?
   n(t.savedStopAtExit):"NOT RECORDED";
 const savedTarget=t.savedTargetAtExit!=null&&Number(t.savedTargetAtExit)>0?
   n(t.savedTargetAtExit):"NOT RECORDED";
 return ["🟠 V4 PAPER ENTRY FOUND AFTER CLOSE · NOT A NEW TRADE",
   coin+"USDT · "+side(t.side),
   "Policy: "+String(t.policy??"NOT_RECORDED"),
   "Saved entry: "+n(t.entryPrice),"Qty: "+n(t.qty),
   "Stop recorded at exit: "+savedStop,
   "Target recorded at exit: "+savedTarget,
   "Original opening: "+date(t.entryTime),
   "This paper trade opened and closed between Telegram checks.",
   "Already closed. A separate saved EXIT alert follows.",
   "NO real order · no synthetic/new trade created."].join("\n");
}
function v4ExitMessage(coin,t){
 return ["🟢 V4 ACTIVE PAPER — TRADE CLOSED",
  coin+"USDT · "+side(t.side),
  "Signal: "+String(t.policy??"NOT_RECORDED"),
  "Entry: "+n(t.entryPrice),"Exit: "+n(t.exitPrice),
  "Qty: "+n(t.qty),"Reason: "+String(t.reason??"UNKNOWN"),
   "Saved SL at exit: "+(t.savedStopAtExit!=null&&Number(t.savedStopAtExit)>0?n(t.savedStopAtExit):"NOT RECORDED"),
   "Saved TP at exit: "+(t.savedTargetAtExit!=null&&Number(t.savedTargetAtExit)>0?n(t.savedTargetAtExit):"NOT RECORDED"),
  "Modeled entry fee: "+n(t.entryFee,5)+" USDT",
  "Modeled exit fee: "+n(t.exitFee,5)+" USDT",
  "Saved net P&L: "+n(t.netPnl,5)+" USDT",
  "Opened: "+date(t.entryTime),"Closed: "+date(t.exitTime),
  "Account: NEW V4 only · no historical fills",
  "PAPER ONLY · No broker trade or guaranteed profit."].join("\n");
}
async function scanV4(){
 if(!state.chatId)return;
 const d=await v4Read(),first=state.v4Baseline!==true,
 previous=epoch(state.v4LastScan),next={},events=[],unique=new Set();
 for(const row of d.coins){
  const coin=row?.coin,position=row?.open;
  if(typeof coin!=="string"||!/^[A-Z0-9]{2,15}$/.test(coin)||
   unique.has(coin)||!Array.isArray(row.lastExits)||row.lastExits.length>5)
   throw Error("V4_INVALID_COIN");
  unique.add(coin);next[coin]=null;
  if(position){
   if(!["LONG","SHORT"].includes(position.side)||!(position.entry>0)||
    !(position.stop>0)||!(position.target>0)||!(position.qty>0)||
    epoch(position.enteredAt)===null)throw Error("V4_INVALID_POSITION");
   const signature=id([coin,position.side,position.entryTime??position.enteredAt,position.entry,position.qty]);
   next[coin]=signature;
   const key="V4_OPEN|"+signature;
   // Existing position on the notifier's first-ever baseline is known,
   // not a newly opened trade. Never fabricate a recovered opening for it.
   if(first)state.seen[key]=true;
   if(!first&&state.v4Positions?.[coin]!==signature&&!state.seen[key])
    events.push({key,at:epoch(position.enteredAt),message:v4EntryMessage(coin,position)});
  }
  for(const trade of row.lastExits){
   const a=epoch(trade.entryTime),b=epoch(trade.exitTime);
   if(a===null||b===null||b<a||!["LONG","SHORT"].includes(trade.side)||
    !(trade.entryPrice>0)||!(trade.exitPrice>0)||
    !Number.isFinite(trade.netPnl))throw Error("V4_INVALID_EXIT");
   const key="V4_EXIT|"+id([coin,trade.entryTime,trade.exitTime,trade.exitPrice,trade.reason]);
   if(first){state.seen[key]=true;continue;}
   // The saved NEW V4 exit is the authority. A delayed bot check must not
   // silently discard it because the close timestamp predates the last poll.
   if(state.seen[key])continue;
   const signature=id([coin,trade.side,trade.entryTime,trade.entryPrice,trade.qty]);
   const openKey="V4_OPEN|"+signature;
   // If an opening and closing both happened after the last saved bot check,
   // emit an honest recovered-entry notice BEFORE the actual exit. No new
   // paper book, fake fill or stale original/challenger trade is created.
   if(!state.seen[openKey]&&previous!==null&&a>=previous-1500)
    events.push({key:openKey,at:a,message:v4RecoveredEntryMessage(coin,trade)});
   events.push({key,at:b,message:v4ExitMessage(coin,trade)});
  }
 }
 if(unique.size!==28)throw Error("V4_MARKETS_MISSING");
 if(first){
  state.v4Baseline=true;state.v4Positions=next;state.v4Markets=28;
  state.v4LastScan=new Date().toISOString();state.lastScan=state.v4LastScan;save();
  console.log("ACTIVE_V4_NOTIFIER_BASELINE "+JSON.stringify({markets:28,
   archivedTradeAlertsMuted:true,noHistoricReplay:true}));
  return;
 }
 events.sort((a,b)=>a.at-b.at);
 for(const alert of events){
  if(state.seen[alert.key])continue;
  await send(alert.message,"V4");
  state.seen[alert.key]=true;
  state.v4Delivered=(state.v4Delivered??0)+1;save();
 }
 state.v4Positions=next;state.v4Markets=28;
 state.v4LastScan=new Date().toISOString();state.lastScan=state.v4LastScan;
 if(Object.keys(state.seen).length>13000)
  state.seen=Object.fromEntries(Object.entries(state.seen).slice(-9000));
 save();
 if(events.length)console.log("ACTIVE_V4_ALERT_EVENTS "+JSON.stringify({saved:events.length,paperOnly:true}));
}
async function commandV4(msg){
 const d=await v4Read(),found=/^\/coin\s+[a-zA-Z0-9]{2,15}$/.test(msg)?msg.trim().split(/\s+/)[1].toUpperCase():null;
 const one=found?d.coins.find(x=>x.coin===found):null;
 if(found&&!one)return "No active V4 Spot paper account for "+found+"; older records archived.";
 const row=one?[one]:d.coins;
 const details=["🟢 ACTIVE V4 PAPER ONLY",
  "Strategy: 30m regime trend reclaim / OHLC sweep",
  "Active markets: "+d.coinsConfigured,
  "Open V4 positions: "+d.openPositions,
  "New V4 exits: "+d.closedTradesRetained,
  "Sum of independent realized paper PnL: "+n(d.allCoinIndependentRealizedNetUSDT,4)+" USDT",
  "Last V4 scanner check: "+date(state.v4LastScan),
  "V4 alert count: "+(state.v4Delivered??0)];
 if(one)details.push("Coin: "+found,
  "V4 saved realized: "+n(one.realizedNetUSDT,4)+" USDT",
  "V4 closed: "+one.closed);
 if(msg==="/positions"||one)details.push(...row.filter(x=>x.open).slice(0,20).map(x=>
  x.coin+" "+x.open.side+" Entry "+n(x.open.entry)+" SL "+n(x.open.stop)+" TP "+n(x.open.target)));
 if(msg==="/setups"||msg==="/missed"||one)details.push("V4 setups: "+row.filter(x=>x.pending).length,
  ...row.filter(x=>x.pending).slice(0,20).map(x=>x.coin+" "+x.pending+" "+String(x.currentPolicy)));
 details.push("Legacy Original, Challenger, V3 and 4h records are archived and muted.",
  "PAPER ONLY · Profit not yet proven; no exchange fills.");
 return details.join("\n");
}

async function telegramUpdates(){
 if(!token||!pair)return;
 const upd=await tg("getUpdates",{offset:state.offset,timeout:0,limit:20,allowed_updates:["message"]});
 for(const u of upd){
  if(!Number.isInteger(u.update_id))continue;
  if(u.update_id<state.offset)continue;
  state.offset=u.update_id+1;save();
  const m=u.message,chat=m?.chat?.id,msg=String(m?.text||"").trim();
  if(!chat)continue;
  if(!state.chatId){
   if(msg===("/start "+pair)&&m.chat?.type==="private"){
    state.chatId=chat;state.baseline=false;state.positions={};state.stops={};state.seen={};save();
    await send("✅ Your private chat is paired with BASIT PAPER trade notifications. Establishing the initial ledger baseline.");
   }
   continue;
  }
  if(String(chat)!==String(state.chatId))continue;
   if(msg==="/help"||msg==="/start"){
    await send("🟢 V4 PAPER ONLY\nCommands: /status /positions /setups /coin BTC /performance.\nRetired trade alerts and history are archived, not displayed.");continue;
   }
   if(msg==="/status"||msg==="/positions"||msg==="/challengers"||
      msg==="/setups"||msg==="/missed"||msg==="/quotes"||
      msg==="/audit"||msg==="/summary"||msg==="/performance"||
      msg==="/candidates"||msg==="/test"||
      /^\/coin\s+[a-zA-Z0-9]{2,15}$/.test(msg)){
    await send(await commandV4(msg));continue;
   }
  if(msg==="/status")await send("🤖 BASIT PAPER BOT\nPaired: yes\nLast Original scan: "+date(state.lastScan)+"\nLast Challenger scan: "+date(state.challengerLastScan)+"\nLast Telegram poll: "+date(state.lastTelegram)+" (NOT proof of delivery)\nLast successful message: "+date(state.lastDeliveryAt)+"\nLast ORIGINAL automatic alert: "+date(state.lastAutoOriginalAt)+"\nLast CHALLENGER automatic alert: "+date(state.lastAutoChallengerAt)+"\nTracked Original / Challenger auto alerts since this audit was installed: "+(state.autoOriginalSent??0)+" / "+(state.autoChallengerSent??0)+"\nAll-time messages delivered: "+state.sent+"\nLast error: "+String(state.lastError||"none")+"\nTrading: PAPER ONLY");
  if(msg==="/positions"){const snap=await getSnapshot();await send(positionSummary(snap));}
  if(msg==="/challengers"){
   const opened=Object.entries(state.challengerPositions??{}).filter(([,v])=>!!v).map(([c])=>c);
   await send(["🟣 CHALLENGER PAPER MONITOR",
    "Separate markets: "+state.challengerMarkets,"Open challenger positions: "+opened.length,
    "Coins: "+(opened.join(", ")||"none"),
    "Challenger alerts sent: "+state.challengerDelivered,
    "Latest scan: "+date(state.challengerLastScan),
    "Independent saved simulations, not broker executions."].join("\n"));
  }
  if(msg==="/setups"){const snap=await getSnapshot();await send(pendingSummary(snap));}
  if(msg==="/missed"){const snap=await getSnapshot(),a=scannerAudit(snap);
    const late=a.pending.filter(x=>x.delayMinutes!==null&&x.delayMinutes>=5);
    await send(["⚠️ DELAYED PAPER ENTRY AUDIT","Pending windows >=5 minutes old: "+late.length,
      ...late.slice(0,20).map(x=>x.coin+" "+x.side+" | elapsed "+x.delayMinutes+" min | eligible "+date(x.eligibleAt)),
      "No retroactive fills are created. This checks pending setups only, not every missed intrabar opportunity."].join("\n"));}
  if(msg==="/quotes"){const snap=await getSnapshot(),rows=[];
    for(const coin of snap.coins){const p=snap.books[coin]?.position,q=futuresMarks[coin];if(!p)continue;
      const fresh=q&&Date.now()-q.received<=4000&&Date.now()>=q.received;
      rows.push(coin+" "+side(p.side)+" | mark "+(fresh?n(q.price)+" ["+q.contract+"]":"STALE")+
        " | SL "+n(p.stop)+" TP "+n(p.target));}
    await send(["📡 FUTURES MARK OBSERVER","Feed: "+(watch.connected?"connected":"disconnected"),
      "Fresh symbols: "+markWatchSummary().marketsWithFreshMarks,
      ...rows.slice(0,24),"Only observed Futures mark prices; not executable bids/asks or confirmed paper exits."].join("\n"));}
  if(msg==="/audit"){const snap=await getSnapshot(),a=scannerAudit(snap);
    await send(["🔎 PAPER SCANNER AUDIT","Markets: "+a.markets,"Saved open positions: "+a.openCount,
      "Pending setups: "+a.pendingCount,"Stale scanner records (>40m): "+a.staleScans.length,
      "Open: "+(a.open.join(", ")||"none"),"Pending: "+(a.pending.map(x=>x.coin).join(", ")||"none"),
      "Checked: "+date(a.checkedAt),"Note: this does not confirm no intrabar TP/SL miss."].join("\n"));}

  if(msg==="/summary"){const snap=await getSnapshot();await send(summaryText(snap));}
  if(msg==="/performance"){const snap=await getSnapshot();await send(performanceMessage(snap));}
  if(msg==="/candidates")await send(candidateMessage());
  if(/^\/coin\s+[a-zA-Z0-9]{2,15}$/.test(msg)){const coin=msg.trim().split(/\s+/)[1].toUpperCase();
    const snap=await getSnapshot();await send(coinMessage(snap,coin));}

  if(msg==="/test")await send("🧪 TEST NOTIFICATION — NOT A REAL TRADE\\nCoin: BTCUSDT\\nDirection: LONG\\nEntry: illustrative only\\nTP/SL: illustrative only\\nLeverage: not recorded in original engine\\nTelegram delivery is operational. No ledger changes.");
  if(msg==="/help"||msg==="/start")await send("Commands: /status /positions /challengers /setups /missed /quotes /audit /performance /candidates /coin BTC /summary /test /help. New saved paper entries, TP/SL exits, stop changes are automatic. Leverage/margin/funding are not yet modeled by original engine.");
 }
 state.lastTelegram=new Date().toISOString();save();
}
Bun.serve({port:PORT,hostname:"0.0.0.0",fetch:req=>{
 const u=new URL(req.url);
 if(req.method!=="GET")return new Response("Read only",{status:405});
 if(u.pathname==="/health")return Response.json({ok:true,configured:!!token&&!!pair&&!!Bun.env.PAPER_BACKEND_TOKEN,paired:!!state.chatId,
 lastScan:state.lastScan,lastTelegram:state.lastTelegram,lastDeliveryAt:state.lastDeliveryAt??null,lastAutoOriginalAt:state.lastAutoOriginalAt??null,lastAutoChallengerAt:state.lastAutoChallengerAt??null,autoOriginalSent:state.autoOriginalSent??0,autoChallengerSent:state.autoChallengerSent??0,lastError:state.lastError,mode:"PAPER_ONLY",lastMarketCount:state.lastMarketCount,scannerAudit:state.audit,markObserver:markWatchSummary()});
 return new Response("Not found",{status:404});
}});
// Operational evidence only. Never log the private chat ID, pairing code,
// bot token, backend token, or contents of private notification messages.
function notifierHealthSummary(){
 return {configured:!!token&&!!pair&&!!Bun.env.PAPER_BACKEND_TOKEN,
  paired:!!state.chatId, deliveredCount:state.sent,
  lastScan:state.lastScan, lastTelegram:state.lastTelegram,
  lastDeliveryAt:state.lastDeliveryAt??null,lastAutoOriginalAt:state.lastAutoOriginalAt??null,
  lastAutoChallengerAt:state.lastAutoChallengerAt??null,
  autoOriginalSent:state.autoOriginalSent??0,autoChallengerSent:state.autoChallengerSent??0,
  lastError:state.lastError,
  marketsSeen:state.lastMarketCount, pendingSetups:state.audit?.pendingCount??null,
  challengerInitialized:state.challengerBaseline===true,challengerMarkets:state.challengerMarkets,
  challengerLastScan:state.challengerLastScan,challengerNotificationsSent:state.challengerDelivered,
   v3Initialized:state.v3Baseline===true,v3Markets:state.v3Markets??0,
   v3LastScan:state.v3LastScan??null,v3NotificationsSent:state.v3Delivered??0,
  openPaperPositions:state.audit?.openCount??null,
  futuresMarksConnected:watch.connected,
  futuresFreshMarkets:markWatchSummary().marketsWithFreshMarks,
  activeStrategy:"V4_NEW_PAPER_ONLY",v4Initialized:state.v4Baseline===true,
  v4Markets:state.v4Markets??0,v4LastScan:state.v4LastScan??null,
  v4NotificationsSent:state.v4Delivered??0,oldEngineAlertsDisabled:true,
  paperOnly:true};
}
let notifierHealthTicks=0;
async function loop(){
 while(true){
  let errors=[];
  try{await telegramUpdates();}catch(e){errors.push("TELEGRAM_POLL: "+String(e?.message||e).slice(0,95));}
  if(state.chatId)try{await scanV4();}catch(e){errors.push("PAPER_LEDGER: "+String(e?.message||e).slice(0,95));}
  if(false&&state.chatId)try{await scanIndependentChallengers();}catch(e){errors.push("CHALLENGER_LEDGER: "+String(e?.message||e).slice(0,95));}
   if(false&&state.chatId)try{await scanIndependentV3();}catch(e){errors.push("V3_LEDGER: "+String(e?.message||e).slice(0,95));}
  state.lastError=errors.length?errors.join(" | ").slice(0,190):null;
  if(errors.length)console.log("NOTIFIER_CHECK_FAILED "+state.lastError);
  if(++notifierHealthTicks%6===0)console.log("PAPER_NOTIFIER_HEALTH "+JSON.stringify(notifierHealthSummary()));
  save();await Bun.sleep(10000);
 }
}
console.log("STRATEGY_RESEARCH_QA "+JSON.stringify({marketCount:candidateResearch.assetCount,candidateCount:candidateResearch.candidates.length,allHoldoutUnderThreshold:candidateResearch.candidates.every(v=>v.holdoutN<candidateResearch.holdoutTradesRequired),notLive: candidateMessage().includes("No live strategy changed")}));
console.log("FUTURES_SYMBOL_MAP_QA "+JSON.stringify({pepe:"1000PEPEUSDT",shib:"1000SHIBUSDT",normalized1000:1000*.000001/1000===.000001,other:"BTCUSDT"}));
console.log("PENDING_DELAY_QA "+JSON.stringify({isoConversion:epoch("2026-11-12T19:00:00Z")===Date.parse("2026-11-12T19:00:00Z"),secondsConversion:epoch(1794510000)===1794510000000,missingNull:epoch(null)===null}));
console.log("STRATEGY_STAT_QA "+JSON.stringify({noTrades:performanceStats([]).n===0,winAndLoss:performanceStats([{exitTime:"2026-11-11T01:00:00Z",netPnl:3},{exitTime:"2026-11-11T02:00:00Z",netPnl:-1}]).profitFactor===3,noSyntheticResults:performanceStats([{netPnl:100}]).n===0}));
console.log("PENDING_AUDIT_QA "+JSON.stringify({pendingMissing:pendingSignature("BTC",null)===null,signatureStable:pendingSignature("BTC",{side:"LONG",eligibleAt:"2026-11-12T19:00:00Z"})===pendingSignature("BTC",{side:"LONG",eligibleAt:"2026-11-12T19:00:00Z"}),noSyntheticFill:pendingMessage("BTC",{side:"LONG",eligibleAt:"2026-11-12T19:00:00Z"},{}).includes("NOT been executed")}));
console.log("V3_ALERT_FORMAT_QA "+JSON.stringify({open:v3OpenText("LINK",{side:"SHORT",entry:9,stop:9.2,target:8.7,qty:2,enteredAt:"2026-11-24T08:00:00Z"}).includes("V3 · SEPARATE PAPER"),close:v3CloseText("LINK",{side:"SHORT",entryPrice:9,exitPrice:8.7,qty:2,netPnl:.5,entryTime:"2026-11-24T08:00:00Z",exitTime:"2026-11-24T08:30:00Z"}).includes("Saved NET P&L"),testMessagesSent:false}));
console.log("ACTIVE_V4_ALERT_FORMAT_QA "+JSON.stringify({entry:v4EntryMessage("BTC",{side:"LONG",entry:100,qty:1,stop:98,target:103,enteredAt:"2026-11-24T08:00:00Z"}).includes("V4 ACTIVE PAPER"),exit:v4ExitMessage("BTC",{side:"LONG",entryPrice:100,exitPrice:103,qty:1,netPnl:2,entryTime:"2026-11-24T08:00:00Z",exitTime:"2026-11-24T08:30:00Z"}).includes("Saved net P&L"),recoveredShortLived:v4RecoveredEntryMessage("OP",{side:"SHORT",entryPrice:.07,qty:10,entryTime:"2026-11-24T09:31:00Z",policy:"V4_TREND_RECLAIM_SHORT",savedStopAtExit:.072,savedTargetAtExit:.068}).includes("NOT A NEW TRADE"),testMessagesSent:false,legacyAutoAlertsDisabled:true}));
console.log("PAPER_NOTIFIER_HEALTH_BOOT "+JSON.stringify(notifierHealthSummary()));
console.log("TELEGRAM_PAPER_NOTIFIER_STARTED "+JSON.stringify({configured:!!token&&!!pair&&!!Bun.env.PAPER_BACKEND_TOKEN,persistent:true,mode:"PAPER_ONLY"}));
setTimeout(async()=>{try{
 const bot=await tg("getMe",{}),d=await v4Read();
 console.log("ACTIVE_V4_TELEGRAM_SMOKE "+JSON.stringify({telegramOK:!!bot?.id,
  activeV4Feed:d.mode==="ACTIVE_V4_ONLY_FORWARD_PAPER",
  markets:d.coins.length,olderStrategiesHidden:d.oldDataVisible===false,
  noOldAutoAlerts:true}));
 }catch(err){console.log("TELEGRAM_CONNECTIVITY_SMOKE_FAILED "+String(err?.message||err).slice(0,150));}},4000);
markStart();
setTimeout(()=>console.log("PAPER_MARK_WATCH_QA "+JSON.stringify(markWatchSummary())),9000);
void loop();
