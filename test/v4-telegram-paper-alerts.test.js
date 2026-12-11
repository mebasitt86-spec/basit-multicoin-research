import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,readFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {ACTIVE_V4_COINS} from "../src/active-regime-v4-paper.js";
import {V4TelegramPaperAlerts,v4TelegramEvents,v5TelegramEvents,failedLongTelegramEvents,
 v4TelegramEntryText,v4TelegramExitText} from "../src/v4-telegram-paper-alerts.js";
const when=Date.UTC(2026,10,27,10),t=()=>when;
const base=()=>({mode:"ACTIVE_V4_ONLY_FORWARD_PAPER",version:4,
 paperOnly:true,liveOrders:false,oldDataVisible:false,historyImported:false,
 coins:ACTIVE_V4_COINS.map(coin=>({coin,open:null}))});
const ledger=()=>Object.fromEntries(ACTIVE_V4_COINS.map(coin=>[coin,{trades:[]}]));
const opened={side:"SHORT",entry:10,qty:2,stop:10.2,target:9.7,
 enteredAt:new Date(when+1000).toISOString(),
 policy:"V4_TREND_RECLAIM_SHORT",riskBudgetUSDT:.55};
const closed={side:"SHORT",entryTime:new Date(when+1000).toISOString(),
 exitTime:new Date(when+60000).toISOString(),entryPrice:10,exitPrice:10.3,
 qty:2,netPnl:-.61,reason:"STOP",signalPolicy:"V4_TREND_RECLAIM_SHORT",
 entryFee:.02,exitFee:.02,savedStopAtExit:10.2,savedTargetAtExit:9.7,
 executionSource:"BINANCE_SPOT_BEST_BID_ASK"};
function telegramFake(){
 const calls=[],updates=[],results=[];
 return {
 calls,updates,results,
 async fetch(url,options){
  assert.match(url,/^https:\/\/api\.telegram\.org\/bot/);
  assert.equal(options.method,"POST");
  const method=url.split("/").at(-1),data=JSON.parse(options.body);
  calls.push({method,data});
  if(results.length){
   const response=results.shift();
   if(response instanceof Error)throw response;
   if(response===false)return {ok:false,status:502,json:async()=>({ok:false,description:"temporary gateway"})};
  }
  if(method==="getUpdates")return {ok:true,status:200,
   json:async()=>({ok:true,result:updates.splice(0)})};
  if(method==="sendMessage")return {ok:true,status:200,
   json:async()=>({ok:true,result:{message_id:calls.length}})};
  throw Error("Unexpected Telegram method "+method);
 }};
}
async function setup(options={}){
 const dir=await mkdtemp(join(tmpdir(),"v4-telegram-"));
 const snapshot=base(),books=ledger(),tg=telegramFake();
 const create=()=>new V4TelegramPaperAlerts({dir,getSnapshot:()=>snapshot,
  getBooks:()=>books,token:options.token??"12345678:AAThisIsAnExampleFakeBotTokenWithEnoughBytes",
  pairCode:options.pairCode??"",chatId:options.chatId??"123456789",
  fetchImpl:tg.fetch,clock:options.clock??t,
  getV5Snapshot:options.getV5Snapshot??null,getV5Books:options.getV5Books??null,
  getFailedLongSnapshot:options.getFailedLongSnapshot??null,getFailedLongBooks:options.getFailedLongBooks??null,
  statusIntervalMinutes:options.statusIntervalMinutes??0});
 const notifier=await create().init();
 return {dir,snapshot,books,tg,notifier,create,
  cleanup:()=>rm(dir,{recursive:true,force:true})};
}
test("V4 Telegram messages contain actual saved stop, target, net PnL and PAPER warning",()=>{
 const entry=v4TelegramEntryText("LINK",opened),exit=v4TelegramExitText("LINK",closed);
 assert.match(entry,/V4 PAPER TRADE OPENED/);
 assert.match(entry,/V4_TREND_RECLAIM_SHORT/);
 assert.match(entry,/Saved SL: 10.2/);
 assert.match(entry,/Saved TP: 9.7/);
 assert.match(entry,/NOT A REAL EXCHANGE ORDER/);
 assert.match(exit,/PAPER TRADE CLOSED/);
 assert.match(exit,/Reason: STOP/);
 assert.match(exit,/SAVED NET PnL: -0.61/);
 assert.match(exit,/BINANCE_SPOT_BEST_BID_ASK/);
 assert.match(exit,/PAPER FILL, NOT A REAL ORDER/);
});
test("strictly reject legacy, non-V4 or fake positions before Telegram can send",()=>{
 const s=base(),b=ledger();
 const rejects=[{...s,oldDataVisible:true},{...s,liveOrders:true},
  {...s,coins:s.coins.slice(1)},{...s,historyImported:true}];
 for(const wrong of rejects)assert.throws(()=>v4TelegramEvents(wrong,b),/SOURCE_ISOLATION_FAILED/);
 s.coins[0].open={...opened,entry:-1};
 assert.throws(()=>v4TelegramEvents(s,b),/INVALID_SAVED_POSITION/);
});
test("new volume notifier baseline never replays old positions or exits as new trades",async()=>{
 const env=await setup();try{
  env.snapshot.coins[0].open=opened;
  env.books.LINK.trades.push(closed);
  const r=await env.notifier.tick();
  assert.equal(r.baseline,true);
  const sent=env.tg.calls.filter(c=>c.method==="sendMessage");
  assert.equal(sent.length,1,"Only welcome, no old entry/exit replay");
  assert.match(sent[0].data.text,/notifications active/);
  assert.equal(env.notifier.state.baseline,true);
  assert.ok(Object.keys(env.notifier.state.seen).length>=2);
  assert.equal(env.notifier.health().delivered,1);
  const persisted=JSON.parse(await readFile(join(env.dir,"v4-telegram-notifier-state.json"),"utf8"));
  assert.equal(persisted.version,1);
  assert.equal(persisted.baseline,true);
 }finally{await env.cleanup();}
});
test("new trade sends one entry, one SL exit, persists successful keys across a restart",async()=>{
 const env=await setup();try{
  await env.notifier.tick();
  const old=env.tg.calls.length;
  env.snapshot.coins[0].open=opened;
  await env.notifier.tick();
  let msgs=env.tg.calls.slice(old).filter(c=>c.method==="sendMessage");
  assert.equal(msgs.length,1);assert.match(msgs[0].data.text,/TRADE OPENED/);
  await env.notifier.tick();
  assert.equal(env.tg.calls.filter(c=>c.method==="sendMessage").length,2);
  env.snapshot.coins[0].open=null;env.books[env.snapshot.coins[0].coin].trades.push(closed);
  await env.notifier.tick();
  msgs=env.tg.calls.filter(c=>c.method==="sendMessage");
  assert.equal(msgs.length,3);assert.match(msgs.at(-1).data.text,/Reason: STOP/);
  const restored=await env.create().init();
  assert.equal(restored.state.delivered,3);
  await restored.tick();
  assert.equal(env.tg.calls.filter(c=>c.method==="sendMessage").length,3);
  assert.equal(restored.health().paired,true);
 }finally{await env.cleanup();}
});
test("opening and closing between polls is labeled recovered, not falsely currently open",async()=>{
 const env=await setup();try{
  await env.notifier.tick();
  env.books.LINK.trades.push(closed);
  await env.notifier.tick();
  const msgs=env.tg.calls.filter(c=>c.method==="sendMessage").map(c=>c.data.text);
  assert.equal(msgs.length,3);
  assert.match(msgs[1],/ENTRY RECOVERED AFTER CLOSE/);
  assert.match(msgs[1],/NOT a newly opened trade/);
  assert.match(msgs[2],/TRADE CLOSED/);
  await env.notifier.tick();
  assert.equal(env.tg.calls.filter(c=>c.method==="sendMessage").length,3);
 }finally{await env.cleanup();}
});
test("temporary Telegram failure never marks paper EXIT delivered and next poll retries",async()=>{
 const env=await setup();try{
  await env.notifier.tick();
  env.snapshot.coins[0].open=opened;
  env.tg.results.push(false);
  const failed=await env.notifier.tick();
  assert.equal(failed.ok,false);
  assert.match(env.notifier.health().lastError,/TELEGRAM_sendMessage_HTTP_502/);
  assert.equal(env.notifier.state.delivered,1);
  assert.equal(Object.keys(env.notifier.state.seen).some(k=>k.startsWith("V4_OPEN")),false);
  const retry=await env.notifier.tick();
  assert.equal(retry.events,1);
  assert.equal(env.notifier.state.delivered,2);
  assert.equal(env.notifier.health().lastError,null);
 }finally{await env.cleanup();}
});
test("pairing requires exact private /start code, foreign users cannot get trade details",async()=>{
 const env=await setup({chatId:"",pairCode:"sufficiently-random-pair-code"});try{
  const tg=env.tg;
  tg.updates.push({update_id:10,message:{chat:{id:654321,type:"group"},text:"/start sufficiently-random-pair-code"}},
    {update_id:11,message:{chat:{id:222111,type:"private"},text:"/start WRONG"}},
    {update_id:12,message:{chat:{id:999888,type:"private"},text:"/start sufficiently-random-pair-code"}});
  await env.notifier.tick();
  assert.equal(env.notifier.state.chatId,"999888");
  assert.equal(env.notifier.health().paired,true);
  const msgs=tg.calls.filter(c=>c.method==="sendMessage");
  assert.equal(msgs.length,2,"private pairing confirmation plus baseline");
  assert.ok(msgs.every(x=>String(x.data.chat_id)==="999888"));
  tg.updates.push({update_id:13,message:{chat:{id:111222,type:"private"},text:"/status"}},
    {update_id:14,message:{chat:{id:999888,type:"private"},text:"/test"}});
  await env.notifier.tick();
  const messages=tg.calls.filter(c=>c.method==="sendMessage");
  assert.equal(messages.length,3);
  assert.match(messages.at(-1).data.text,/TEST DELIVERED/);
  assert.ok(messages.every(x=>String(x.data.chat_id)==="999888"));
 }finally{await env.cleanup();}
});
test("bot not configured sends nothing and health never leaks token or chatId",async()=>{
 const env=await setup({token:""});try{
  const r=await env.notifier.tick();
  assert.equal(r.disabled,true);
  assert.equal(env.tg.calls.length,0);
  assert.equal(env.notifier.health().ready,false);
  assert.doesNotMatch(JSON.stringify(env.notifier.health()),/123456789|AAThisIs/);
 }finally{await env.cleanup();}
});
test("explicit recipient changes are refused rather than redirecting private trade alerts",async()=>{
 const env=await setup();try{
  await assert.rejects(()=>new V4TelegramPaperAlerts({
   dir:env.dir,getSnapshot:()=>env.snapshot,getBooks:()=>env.books,
   chatId:"999999999",token:"token"}).init(),/CHAT_ID_MISMATCH/);
 }finally{await env.cleanup();}
});
test("entry/exit never mutates the saved V4 ledger",async()=>{
 const env=await setup();try{
  const before=JSON.stringify(env.books),snapBefore=JSON.stringify(env.snapshot);
  await env.notifier.tick();
  assert.equal(JSON.stringify(env.books),before);
  assert.equal(JSON.stringify(env.snapshot),snapBefore);
 }finally{await env.cleanup();}
});

test("failed Telegram polling does not prevent saved trade delivery and recovers separately",async()=>{
 const env=await setup({pairCode:"paired-code"});try{
  await env.notifier.tick();
  env.snapshot.coins[0].open=opened;
  // Three consecutive transient failures exhaust the bounded getUpdates retry.
  env.tg.results.push(false,false,false);
  const result=await env.notifier.tick();
  assert.equal(result.ok,false);
  assert.match(env.notifier.health().lastPollError,/getUpdates_HTTP_502/);
  assert.equal(env.notifier.health().pollFailures,1);
  assert.equal(env.notifier.health().pollRetryAttempts,2);
  assert.equal(env.notifier.health().lastTradeError,null);
  assert.equal(env.notifier.health().tradeAlertsSent,1);
  assert.equal(env.tg.calls.filter(c=>c.method==="sendMessage").length,2);
  await env.notifier.tick();
  assert.equal(env.notifier.health().lastError,null);
  assert.equal(env.notifier.health().lastPollError,null);
  assert.equal(env.notifier.health().tradeAlertsSent,1);
 }finally{await env.cleanup();}
});
test("failed reply leaves the update offset retryable",async()=>{
 const env=await setup({pairCode:"paired-code"});try{
  await env.notifier.tick();
  const update={update_id:19,message:{chat:{id:123456789,type:"private"},text:"/test"}};
  env.tg.updates.push(update);
  env.tg.results.push(true,false);
  const failed=await env.notifier.tick();
  assert.equal(failed.ok,false);
  assert.equal(env.notifier.state.offset,0);
  env.tg.updates.push(update); // Telegram retains unacknowledged updates
  await env.notifier.tick();
  assert.equal(env.notifier.state.offset,20);
  assert.match(env.tg.calls.filter(c=>c.method==="sendMessage").at(-1).data.text,/TEST DELIVERED/);
 }finally{await env.cleanup();}
});
test("initial welcome failure is retried without replaying baseline trades",async()=>{
 const env=await setup();try{
  env.snapshot.coins[0].open=opened;
  env.tg.results.push(false);
  assert.equal((await env.notifier.tick()).ok,false);
  assert.equal(env.notifier.state.baseline,true);
  assert.equal(env.notifier.state.firstConnectedSent,false);
  await env.notifier.tick();
  assert.equal(env.notifier.state.firstConnectedSent,true);
  assert.equal(env.notifier.health().delivered,1);
  assert.equal(env.notifier.health().tradeAlertsSent,0);
  await env.notifier.tick();
  assert.equal(env.notifier.health().delivered,1);
 }finally{await env.cleanup();}
});
test("hourly status is a real non-trade message, rate-limited and persisted across restart",async()=>{
 let now=when;
 const env=await setup({statusIntervalMinutes:60,clock:()=>now});try{
  Object.assign(env.snapshot,{coinsInitialized:28,openPositions:0,
   closedTradesRetained:0,allCoinIndependentRealizedNetUSDT:0,
   forwardSignalFunnel:{total:{signals:0,policyBlockedSignals:6,paperEntries:0,paperExits:0,pending:0}}});
  await env.notifier.tick();
  assert.equal(env.notifier.health().heartbeatCount,1);
  assert.equal(env.notifier.health().tradeAlertsSent,0);
  const status=env.tg.calls.filter(x=>x.method==="sendMessage").at(-1).data.text;
  assert.match(status,/STATUS — NOT A TRADE/);
  assert.match(status,/blocked: 6/);
  assert.match(status,/no trade alert is expected/);
  assert.doesNotMatch(status,/TRADE OPENED/);
  const restored=await env.create().init();
  now+=3599000;await restored.tick();
  assert.equal(restored.health().heartbeatCount,1);
  now+=1000;await restored.tick();
  assert.equal(restored.health().heartbeatCount,2);
  assert.equal(restored.health().tradeAlertsSent,0);
 }finally{await env.cleanup();}
});
test("V5 uses a separate namespace and counter, does not mix with V4 or historical data",async()=>{
 const v5={mode:"V5_FOUR_COIN_FORWARD_SHADOW",startedAt:new Date(when).toISOString(),
  paperOnly:true,realOrders:false,historyImported:false,separateFromV4:true,autoPromoted:false,
  coins:["BTC","ETC","FIL","SOL"].map(coin=>({coin,open:null}))};
 const books=Object.fromEntries(v5.coins.map(x=>[x.coin,{trades:[]}]));
 const env=await setup({getV5Snapshot:()=>v5,getV5Books:()=>books});try{
  await env.notifier.tick();
  v5.coins[0].open=opened;
  books.BTC.position={signalPolicy:"V5_1H_EXPANSION_SHORT",riskBudgetUSDT:1.2};
  env.snapshot.coins.find(x=>x.coin==="BTC").open=opened;
  await env.notifier.tick();
  assert.equal(env.notifier.health().tradeAlertsSent,1);
  assert.equal(env.notifier.health().v5TradeAlertsSent,1);
  assert.match(env.tg.calls.filter(x=>x.method==="sendMessage").at(-1).data.text,/V5 PAPER TRADE OPENED/);
  assert.match(env.tg.calls.filter(x=>x.method==="sendMessage").at(-1).data.text,/V5_1H_EXPANSION_SHORT/);
  v5.coins[0].open=null;books.BTC.position=null;
  books.BTC.trades.push({...closed,signalPolicy:"V5_1H_EXPANSION_SHORT"});
  await env.notifier.tick();
  assert.equal(env.notifier.health().v5TradeAlertsSent,2);
  assert.equal(env.notifier.health().tradeAlertsSent,1);
  const restored=await env.create().init();
  await restored.tick();assert.equal(restored.health().v5TradeAlertsSent,2);
  assert.throws(()=>v5TelegramEvents({...v5,historyImported:true},books),/SOURCE_ISOLATION_FAILED/);
  assert.throws(()=>v5TelegramEvents({...v5,coins:v5.coins.slice(1)},books),/SOURCE_ISOLATION_FAILED/);
 }finally{await env.cleanup();}
});

test("failed LONG pilot delivers distinct saved entry and exit with restart dedup",async()=>{
 const p={mode:"FAILED_LONG_FOUR_COIN_FORWARD_PILOT",startedAt:new Date(when).toISOString(),
  paperOnly:true,realOrders:false,historyImported:false,separateFromV4:true,autoPromoted:false,
  coins:["SOL","NEAR","UNI","ICP"].map(coin=>({coin,open:null}))};
 const books=Object.fromEntries(p.coins.map(x=>[x.coin,{trades:[]}]));
 const env=await setup({getFailedLongSnapshot:()=>p,getFailedLongBooks:()=>books});
 try{
  await env.notifier.tick();
  p.coins[0].open=opened;
  books.SOL.position={signalPolicy:"FAILED_LONG_CONFIRMED_SHORT",riskBudgetUSDT:.5};
  await env.notifier.tick();
  assert.equal(env.notifier.health().failedLongTradeAlertsSent,1);
  assert.equal(env.notifier.health().tradeAlertsSent,0);
  assert.equal(env.notifier.health().v5TradeAlertsSent,0);
  assert.match(env.tg.calls.filter(c=>c.method==="sendMessage").at(-1).data.text,/FAILED LONG PAPER TRADE OPENED/);
  p.coins[0].open=null;books.SOL.position=null;
  books.SOL.trades.push({...closed,signalPolicy:"FAILED_LONG_CONFIRMED_SHORT"});
  env.tg.results.push(false);
  assert.equal((await env.notifier.tick()).ok,false);
  assert.equal(env.notifier.health().failedLongTradeAlertsSent,1);
  await env.notifier.tick();
  assert.equal(env.notifier.health().failedLongTradeAlertsSent,2);
  assert.match(env.tg.calls.filter(c=>c.method==="sendMessage").at(-1).data.text,/FAILED LONG PAPER TRADE CLOSED/);
  const restored=await env.create().init();await restored.tick();
  assert.equal(restored.health().failedLongTradeAlertsSent,2);
  assert.throws(()=>failedLongTelegramEvents({...p,historyImported:true},books),/SOURCE_ISOLATION/);
  assert.throws(()=>failedLongTelegramEvents({...p,startedAt:new Date(when+2000).toISOString()},books),/INVALID_EXIT/);
  assert.throws(()=>failedLongTelegramEvents({...p,coins:p.coins.slice(1)},books),/SOURCE_ISOLATION/);
 }finally{await env.cleanup();}
});

test("transient Telegram poll transport errors retry only getUpdates and recover",async()=>{
 const env=await setup({pairCode:"paired-code"});try{
  await env.notifier.tick();
  const before=env.tg.calls.length;
  const cause=Object.assign(new Error("socket hang up"),{code:"ECONNRESET",syscall:"connect",address:"149.154.166.110",port:443});
  env.tg.results.push(new TypeError("fetch failed",{cause}));
  await env.notifier.tick();
  const attempts=env.tg.calls.slice(before).map(x=>x.method);
  assert.deepEqual(attempts,["getUpdates","getUpdates"]);
  const health=env.notifier.health();
  assert.equal(health.pollHealthy,true);
  assert.equal(health.pollFailures,0);
  assert.equal(health.pollRetryAttempts,1);
  assert.equal(health.pollRetryRecoveries,1);
  assert.equal(health.lastPollError,null);
  assert.equal(health.lastPollFailureCode,null);
  assert.equal(health.lastTradeError,null);
  assert.doesNotMatch(JSON.stringify(health),/AAThisIsAnExample|123456789/);
 }finally{await env.cleanup();}
});

test("permanent Telegram poll transport failure exposes safe cause code and still scans saved trades",async()=>{
 const env=await setup({pairCode:"paired-code"});try{
  await env.notifier.tick();
  env.snapshot.coins[0].open=opened;
  const failures=Array.from({length:3},()=>new TypeError("fetch failed",{cause:
   Object.assign(new Error("socket reset"),{code:"UND_ERR_SOCKET",syscall:"connect"})}));
  env.tg.results.push(...failures);
  const result=await env.notifier.tick();
  assert.equal(result.ok,false);
  const health=env.notifier.health();
  assert.equal(health.pollHealthy,false);
  assert.equal(health.pollFailures,1);
  assert.equal(health.pollRetryAttempts,2);
  assert.equal(health.pollRetryRecoveries,0);
  assert.equal(health.lastPollFailureCode,"UND_ERR_SOCKET");
  assert.equal(health.lastPollFailureName,"TypeError");
  assert.match(health.lastPollError,/NETWORK name=TypeError code=UND_ERR_SOCKET syscall=connect/);
  assert.equal(health.lastTradeError,null);
  assert.equal(health.tradeAlertsSent,1);
  assert.equal(env.tg.calls.filter(x=>x.method==="sendMessage").length,2);
  assert.doesNotMatch(JSON.stringify(health),/AAThisIsAnExample|123456789/);
 }finally{await env.cleanup();}
});
