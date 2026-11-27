// Independent alert delivery for the NEW V4 paper ledger only.
// Never opens orders, changes balances/positions or imports archived records.
// The message dedup/recipient record lives on the existing persistent /data.
// Delivery is at-least-once: a crash between Telegram accepting the message and
// the local acknowledgement may cause a duplicate; no false "exactly once" claim.
import {mkdir,readFile,writeFile,rename} from "node:fs/promises";
import {join,resolve} from "node:path";
import {randomUUID} from "node:crypto";

const NOTIFIER_FILE="v4-telegram-notifier-state.json";
const initial=()=>({version:1,offset:0,chatId:null,baseline:false,
 seen:{},lastScanAt:null,delivered:0,tradeAlertsSent:0,lastDeliveryAt:null,lastPollAt:null,
 lastError:null,firstConnectedSent:false});
const epoch=x=>typeof x==="number"&&Number.isSafeInteger(x)&&x>0?x:
 typeof x==="string"&&x.length>0&&Number.isFinite(Date.parse(x))?Date.parse(x):null;
const iso=x=>epoch(x)===null?"UNRECORDED":new Date(epoch(x)).toLocaleString(
 "en-GB",{timeZone:"Asia/Riyadh",hour12:false})+" Riyadh";
const num=(n,d=6)=>Number.isFinite(Number(n))&&n!=null?
 Number(n).toLocaleString("en-US",{maximumFractionDigits:d}):"N/A";
const validSide=x=>x==="LONG"||x==="SHORT";
const identifier=parts=>parts.map(x=>String(x??"")).join("|");
const redact=x=>String(x??"UNKNOWN").replace(/\d{8,}:[A-Za-z0-9_-]{30,}/g,"[REDACTED_BOT_TOKEN]").slice(0,150);

export function v4TelegramEntryText(coin,p){
 return ["🟢 V4 PAPER TRADE OPENED — "+coin+"USDT",
  "Side: "+p.side+" | 30m confirmed signal",
  "Policy: "+String(p.policy??"NOT_RECORDED"),
  "Entry: "+num(p.entry)+" | Qty: "+num(p.qty,8),
  "Saved SL: "+num(p.stop)+" | Saved TP: "+num(p.target),
  "Paper notional: "+num(Number(p.entry)*Number(p.qty),4)+" USDT",
  "Saved risk budget: "+num(p.riskBudgetUSDT,4)+" USDT",
  "Opened: "+iso(p.enteredAt),
  p.experimentalPilot?.id?"Experimental third SHORT slot at half risk":"Standard V4 paper entry",
  "NEW V4 LEDGER ONLY · NOT A REAL EXCHANGE ORDER"].join("\n");
}
export function v4TelegramExitText(coin,t){
 const isStop=String(t.reason??"").toUpperCase().includes("STOP");
 const isTarget=String(t.reason??"").toUpperCase().includes("TARGET")||
  String(t.reason??"").toUpperCase().includes("TP");
 return [(isStop?"🔴":isTarget?"🎯":"⚪")+" V4 PAPER TRADE CLOSED — "+coin+"USDT",
  "Side: "+t.side+" | Reason: "+String(t.reason??"UNKNOWN"),
  "Policy: "+String(t.policy??t.signalPolicy??"NOT_RECORDED"),
  "Entry: "+num(t.entryPrice)+" | Exit: "+num(t.exitPrice),
  "Quantity: "+num(t.qty,8),
  "Saved SL: "+num(t.savedStopAtExit)+" | Saved TP: "+num(t.savedTargetAtExit),
  "Modeled fees: "+num((Number(t.entryFee)||0)+(Number(t.exitFee)||0),5)+" USDT",
  "SAVED NET PnL: "+num(t.netPnl,5)+" USDT",
  "Exit evidence: "+String(t.executionSource??"NOT_RECORDED"),
  "Opened: "+iso(t.entryTime)+" | Closed: "+iso(t.exitTime),
  "NEW V4 LEDGER ONLY · PAPER FILL, NOT A REAL ORDER"].join("\n");
}
export function v4TelegramRecoveredEntryText(coin,t){
 return ["🟠 V4 PAPER ENTRY RECOVERED AFTER CLOSE — "+coin+"USDT",
  "Side: "+t.side+" | Policy: "+String(t.policy??t.signalPolicy??"NOT_RECORDED"),
  "Saved entry: "+num(t.entryPrice)+" | Qty: "+num(t.qty,8),
  "Originally opened: "+iso(t.entryTime),
  "Already closed. A separate saved exit alert follows.",
  "NOT a newly opened trade · PAPER ONLY"].join("\n");
}

export function v4TelegramEvents(snapshot,books,seen={},lastScanAt=null){
 if(snapshot?.mode!=="ACTIVE_V4_ONLY_FORWARD_PAPER"||snapshot.version!==4||
    snapshot.paperOnly!==true||snapshot.liveOrders!==false||
    snapshot.oldDataVisible!==false||snapshot.historyImported!==false||
    !Array.isArray(snapshot.coins)||snapshot.coins.length!==28)
  throw Error("V4_TELEGRAM_SOURCE_ISOLATION_FAILED");
 const previous=epoch(lastScanAt),out=[],baselines=[],coins=new Set();
 for(const row of snapshot.coins){
  const coin=row?.coin;
  if(typeof coin!=="string"||!/^[A-Z0-9]{2,15}$/.test(coin)||coins.has(coin))
   throw Error("V4_TELEGRAM_INVALID_COIN");
  coins.add(coin);
  const p=row.open;
  if(p){
   if(!validSide(p.side)||!(p.entry>0)||!(p.qty>0)||!(p.stop>0)||
      !(p.target>0)||epoch(p.enteredAt)===null)
    throw Error("V4_TELEGRAM_INVALID_SAVED_POSITION_"+coin);
   const key="V4_OPEN|"+identifier([coin,p.side,p.enteredAt,p.entry,p.qty]);
   baselines.push(key);
   if(!seen[key])out.push({key,at:epoch(p.enteredAt),
    message:v4TelegramEntryText(coin,p),kind:"ENTRY",coin});
  }
  // Read the authoritative saved V4 exit ledger, not a 5-row UI tail or
  // the old Original/Challenger/4H books. Saved V4 tail max is 300 per coin.
  const trades=books?.[coin]?.trades??[];
  if(!Array.isArray(trades)||trades.length>300)
   throw Error("V4_TELEGRAM_INVALID_SAVED_TRADES_"+coin);
  for(const t of trades){
   const openAt=epoch(t.entryTime),closeAt=epoch(t.exitTime);
   if(!validSide(t.side)||openAt===null||closeAt===null||closeAt<openAt||
      !(t.entryPrice>0)||!(t.exitPrice>0)||!(t.qty>0)||
      !Number.isFinite(t.netPnl))
    throw Error("V4_TELEGRAM_INVALID_SAVED_EXIT_"+coin);
   const exitKey="V4_EXIT|"+identifier([coin,t.entryTime,t.exitTime,
     t.exitPrice,t.reason]);
   baselines.push(exitKey);
   if(seen[exitKey])continue;
   const openKey="V4_OPEN|"+identifier([coin,t.side,new Date(openAt).toISOString(),
      t.entryPrice,t.qty]);
   // If entry and exit both happened between checks, label the opening as
   // RECOVERED rather than showing an already-closed trade as newly opened.
   if(!seen[openKey]&&previous!==null&&openAt>=previous-1500&&
      !out.some(e=>e.key===openKey)){
    out.push({key:openKey,at:openAt,message:v4TelegramRecoveredEntryText(coin,t),
     kind:"RECOVERED_ENTRY",coin});
    baselines.push(openKey);
   }
   out.push({key:exitKey,at:closeAt,message:v4TelegramExitText(coin,t),
    kind:"EXIT",coin});
  }
 }
 if(coins.size!==28)throw Error("V4_TELEGRAM_MARKETS_INCOMPLETE");
 out.sort((a,b)=>a.at-b.at||a.kind.localeCompare(b.kind));
 return {events:out,baselineKeys:baselines};
}

export class V4TelegramPaperAlerts {
 constructor({dir,getSnapshot,getBooks,token="",pairCode="",chatId="",
   fetchImpl=fetch,clock=Date.now}){
  this.dir=resolve(dir);this.file=join(this.dir,NOTIFIER_FILE);
  this.getSnapshot=getSnapshot;this.getBooks=getBooks;
  this.token=String(token??"").trim();
  this.pairCode=String(pairCode??"").trim();
  this.explicitChatId=String(chatId??"").trim();
  this.fetch=fetchImpl;this.clock=clock;this.state=initial();
  this.inflight=null;this.started=false;
 }
 async save(){
  const file=join(this.dir,".v4-telegram-"+randomUUID()+".tmp");
  await writeFile(file,JSON.stringify(this.state),{mode:0o600});
  await rename(file,this.file);
 }
 async init(){
  await mkdir(this.dir,{recursive:true});
  try{
   const raw=JSON.parse(await readFile(this.file,"utf8"));
   if(raw.version!==1||!raw.seen||typeof raw.seen!=="object"||
      !Number.isSafeInteger(raw.offset)||raw.offset<0)
    throw Error("V4_TELEGRAM_PERSISTED_STATE_INCOMPATIBLE");
   this.state={...initial(),...raw};
  }catch(e){if(e.code!=="ENOENT")throw e;}
  if(this.explicitChatId){
   if(!/^-?\d{5,20}$/.test(this.explicitChatId))
    throw Error("V4_TELEGRAM_CHAT_ID_INVALID");
   if(this.state.chatId&&String(this.state.chatId)!==this.explicitChatId)
    throw Error("V4_TELEGRAM_CHAT_ID_MISMATCH_REFUSE_AUTO_REPAIR");
   this.state.chatId=this.explicitChatId;
  }
  await this.save();
  return this;
 }
 health(){
  return {configured:!!this.token,configuredForPairing:!!this.token&&!!this.pairCode,
   paired:!!this.state.chatId,ready:!!this.token&&!!this.state.chatId&&
    !!this.state.lastDeliveryAt,
   baselineEstablished:this.state.baseline===true,
   delivered:this.state.delivered,tradeAlertsSent:this.state.tradeAlertsSent,
   lastDeliveryAt:this.state.lastDeliveryAt,
   lastPollAt:this.state.lastPollAt,lastScanAt:this.state.lastScanAt,
   lastError:this.state.lastError,paperOnly:true,ordersEnabled:false,
   persistentDedup:true,oldStrategyRecordsIncluded:false,
   note:"Successful Telegram API send is not proof the mobile device showed a push. At-least-once retries may duplicate after a crash."};
 }
 async api(method,payload){
  if(!this.token)throw Error("TELEGRAM_BOT_TOKEN_NOT_CONFIGURED");
  const response=await this.fetch("https://api.telegram.org/bot"+
   encodeURIComponent(this.token)+"/"+method,{
   method:"POST",headers:{"Content-Type":"application/json"},
   body:JSON.stringify(payload),signal:AbortSignal.timeout(15000)});
  const data=await response.json().catch(()=>({}));
  if(!response.ok||data.ok!==true)
   throw Error("TELEGRAM_"+method+"_HTTP_"+response.status+"_"+
    redact(data.description));
  return data.result;
 }
 async send(message){
  if(!this.state.chatId)throw Error("TELEGRAM_CHAT_NOT_PAIRED");
  await this.api("sendMessage",{chat_id:this.state.chatId,text:message,
   disable_web_page_preview:true});
  this.state.delivered++;
  this.state.lastDeliveryAt=new Date(this.clock()).toISOString();
  await this.save();
 }
 async poll(){
  if(!this.pairCode)return;
  const updates=await this.api("getUpdates",{offset:this.state.offset,
   timeout:0,limit:20,allowed_updates:["message"]});
  if(!Array.isArray(updates))throw Error("TELEGRAM_UPDATES_INVALID");
  this.state.lastPollAt=new Date(this.clock()).toISOString();
  for(const u of updates){
   if(!Number.isSafeInteger(u.update_id)||u.update_id<this.state.offset)continue;
   this.state.offset=u.update_id+1;
   await this.save();
   const message=u.message,chat=message?.chat;
   if(!chat||!chat.id)continue;
   const cmd=String(message.text??"").trim();
   if(!this.state.chatId){
    if(chat.type!=="private"||cmd!=="/start "+this.pairCode)continue;
    this.state.chatId=String(chat.id);
    this.state.baseline=false;
    this.state.seen={};
    this.state.firstConnectedSent=false;
    await this.save();
    // Initial confirmation is real Telegram delivery; the snapshot baseline
    // follows and deliberately does NOT replay earlier paper trades.
    await this.send("✅ BASIT V4 PAPER BOT paired. Checking the fresh 28-coin ledger. Automatic open/SL/TP/close alerts will begin after the initial baseline. No live orders.");
    continue;
   }
   if(String(chat.id)!==String(this.state.chatId))continue;
   if(cmd==="/test"||cmd==="/start"){
    await this.send("✅ V4 PAPER TELEGRAM TEST DELIVERED\nMarkets: 28\nPaper-only: YES\nPaired: YES\nNo synthetic trade was opened.\n"+new Date(this.clock()).toISOString());
   }else if(cmd==="/status"){
    const h=this.health();
    await this.send("📡 BASIT V4 PAPER ALERT STATUS\nPaired: YES\nBaseline: "+
     (h.baselineEstablished?"READY":"INITIALIZING")+
     "\nDelivered: "+h.delivered+"\nLast saved scan: "+
     (h.lastScanAt??"NONE")+"\nLast delivery: "+
     (h.lastDeliveryAt??"NONE")+"\nNo broker orders.");
   }
  }
 }
 async scan(){
  const snap=this.getSnapshot(),books=this.getBooks();
  const {events,baselineKeys}=v4TelegramEvents(snap,books,
   this.state.seen,this.state.lastScanAt);
  if(!this.state.baseline){
   for(const key of baselineKeys)this.state.seen[key]=true;
   this.state.baseline=true;
   this.state.lastScanAt=new Date(this.clock()).toISOString();
   await this.save();
   if(!this.state.firstConnectedSent){
    await this.send("✅ BASIT V4 PAPER notifications active for 28 crypto markets.\nFuture saved paper ENTRY, STOP/TP and EXIT events will be sent here. Existing trades were not replayed.\nNo real orders.");
    this.state.firstConnectedSent=true;await this.save();
   }
   return {baseline:true,events:0};
  }
  const maxPerScan=30;
  let sent=0;
  for(const event of events){
   if(this.state.seen[event.key]||sent>=maxPerScan)continue;
   // HTTP 200 OK confirms Telegram accepted the message; persist its key.
   // Never mark as delivered before Telegram acknowledges the send.
   await this.send(event.message);
   this.state.seen[event.key]=true;
   this.state.tradeAlertsSent++;
   await this.save();
   sent++;
  }
  this.state.lastScanAt=new Date(this.clock()).toISOString();
  if(Object.keys(this.state.seen).length>9000)
   this.state.seen=Object.fromEntries(
    Object.entries(this.state.seen).slice(-7000));
  await this.save();
  return {baseline:false,events:sent};
 }
 async tick(){
  if(this.inflight)return this.inflight;
  if(!this.token)return {disabled:true,reason:"TELEGRAM_BOT_TOKEN_MISSING"};
  this.inflight=(async()=>{
   // Always yield once before work to avoid a synchronous early return
   // leaving a permanently cached, completed in-flight promise.
   await Promise.resolve();
   try{
    if(this.pairCode)await this.poll();
    if(!this.state.chatId)return {paired:false};
    const result=await this.scan();
    this.state.lastError=null;await this.save();
    return result;
   }catch(err){
    this.state.lastError=redact(err?.message);
    console.warn("V4_TELEGRAM_WARNING "+this.state.lastError);
    await this.save().catch(()=>{});
    return {ok:false,error:this.state.lastError};
   }finally{this.inflight=null;}
  })();
  return this.inflight;
 }
 start(){
  if(this.started)return;
  this.started=true;
  console.log("V4_TELEGRAM_START "+JSON.stringify(this.health()));
  if(!this.token)return;
  void this.tick();
  const timer=setInterval(()=>void this.tick(),12000);
  timer.unref?.();
 }
}
