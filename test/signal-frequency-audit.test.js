import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";
import {COINS,defaultCoinConfig} from "../src/config.js";
import {savedSignalFrequencyAudit} from "../src/signal-frequency-audit.js";

const now=Date.parse("2026-11-15T15:00:00.000Z"),tf=1800000;
const evt=(type,hoursAgo,side="LONG")=>({type,side,time:new Date(now-hoursAgo*3600000).toISOString()});
const book=(events=[],extras={})=>({
 coin:"DOGE",timeframe:"30m",lastProcessedTime:now-tf,
 lastScanAt:new Date(now-10000).toISOString(),position:null,
 pendingSignal:0,events,trades:[],...extras
});
const original=()=>{
 const coins=Object.fromEntries(COINS.map(c=>[c,defaultCoinConfig(c)]));
 // Live saved TON profile has scanning disabled; defaults elsewhere may differ.
 coins.TON={...coins.TON,enabled:false};
 return {coins,paper:Object.fromEntries(COINS.filter(c=>
  !["XAU","XAG","SUI","NIGHT","TON"].includes(c)).map(c=>[c,book([])]))};
};
test("31 asset signal audit never interprets TON/metal/SUI as ordinary Spot entries",()=>{
 const a=savedSignalFrequencyAudit(original(),{coins:{}},null,null,now);
 assert.equal(a.coins,31);
 assert.equal(a.rows.length,31);
 assert.equal(new Set(a.rows.map(x=>x.coin)).size,31);
 assert.equal(a.rows.find(x=>x.coin==="TON").code,"SCANNER_DISABLED");
 assert.equal(a.rows.find(x=>x.coin==="XAU").code,"INDEPENDENT_FUTURES_SOURCE");
 assert.equal(a.rows.find(x=>x.coin==="XAG").engines.length,0);
 assert.equal(a.rows.find(x=>x.coin==="SUI").engines[0].code,"NO_SAVED_LEDGER");
 assert.equal(a.rows.find(x=>x.coin==="NIGHT").kind,"DEDICATED_4H_PAPER");
 assert.equal(a.autoChangedProfiles,false);
 assert.equal(a.liveOrders,false);
});
test("saved signals, actual entries, unfilled next bar windows and open position remain different",()=>{
 const s=original();
 s.paper.DOGE=book([
  evt("CLOSED_BAR_SIGNAL",4),evt("CLOSED_BAR_SIGNAL",3,"SHORT"),
  evt("PAPER_ENTRY",2),evt("CLOSED_SIGNAL_UNFILLED",1),
  evt("PAPER_ENTRY",200),evt("CLOSED_BAR_SIGNAL",195)
 ],{position:{side:1,entry:0.2},trades:[
  {exitTime:new Date(now-3600000).toISOString()},
  {exitTime:new Date(now-11*86400000).toISOString()}
 ]});
 const shadow={coins:{DOGE:{book:book([evt("CLOSED_BAR_SIGNAL",5)]),
  profile:{...defaultCoinConfig("DOGE"),timeframe:"30m"}}}};
 const result=savedSignalFrequencyAudit(s,shadow,null,null,now);
 const [o,c]=result.rows.find(x=>x.coin==="DOGE").engines;
 assert.equal(o.code,"ALREADY_OPEN");
 assert.equal(o.savedSignals7d,2);
 assert.equal(o.savedLongSignals7d,1);
 assert.equal(o.savedShortSignals7d,1);
 assert.equal(o.savedEntries7d,1);
 assert.equal(o.unfilledSignalWindows7d,1);
 assert.equal(o.savedExits7d,1);
 assert.equal(c.code,"SIGNALS_WITHOUT_SAVED_ENTRY");
 assert.equal(c.savedSignals7d,1);
 assert.equal(c.savedEntries7d,0);
});
test("no retained signal events is distinct from stale candle scanner",()=>{
 const s=original();
 s.paper.BTC=book([],{lastProcessedTime:now-5*86400000});
 const r=savedSignalFrequencyAudit(s,{coins:{}},null,null,now);
 assert.equal(r.rows.find(x=>x.coin==="BTC").engines[0].code,"SCAN_BEHIND");
 assert.equal(r.rows.find(x=>x.coin==="ETH").engines[0].code,"NO_SAVED_SIGNALS_7D");
});
test("1–3 retained signals without open position are flagged LOW, not treated as a scanner failure",()=>{
 const s=original();
 s.paper.LTC=book([evt("CLOSED_BAR_SIGNAL",36),evt("CLOSED_BAR_SIGNAL",24),
  evt("CLOSED_BAR_SIGNAL",12),evt("PAPER_ENTRY",10)]);
 const r=savedSignalFrequencyAudit(s,{coins:{}},null,null,now);
 const a=r.rows.find(x=>x.coin==="LTC").engines[0];
 assert.equal(a.savedSignals7d,3);
 assert.equal(a.savedEntries7d,1);
 assert.equal(a.code,"LOW_SAVED_SIGNALS");
 assert.match(a.reason,/descriptive alert/);
});
test("independent SUI and NIGHT frequency only reads dedicated books",()=>{
 const s=original();
 s.paper.SUI=book([evt("CLOSED_BAR_SIGNAL",2),evt("PAPER_ENTRY",1)]);
 const sui=book([evt("CLOSED_BAR_SIGNAL",4),evt("CLOSED_SIGNAL_UNFILLED",3)],
   {timeframe:"4h",lastProcessedTime:now-4*3600000});
 const night=book([], {timeframe:"4h",lastProcessedTime:now-4*3600000});
 const a=savedSignalFrequencyAudit(s,{coins:{}},sui,night,now);
 const [suiRow]=a.rows.find(x=>x.coin==="SUI").engines;
 assert.equal(suiRow.engine,"sui_volume_4h");
 assert.equal(suiRow.savedSignals7d,1);
 assert.equal(suiRow.savedEntries7d,0);
 assert.equal(suiRow.unfilledSignalWindows7d,1);
 const [nightRow]=a.rows.find(x=>x.coin==="NIGHT").engines;
 assert.equal(nightRow.savedSignals7d,0);
 assert.equal(nightRow.code,"NO_SAVED_SIGNALS_7D");
});
test("terminal shows signal audit with no write controls and allows coin navigation",async()=>{
 const code=await readFile(new URL("../public/app.js",import.meta.url),"utf8");
 const html=await readFile(new URL("../public/index.html",import.meta.url),"utf8");
 const start=code.indexOf("function renderSignalFrequencyAudit(){"),
   end=code.indexOf("function renderMonitor(){",start);
 assert.ok(start>0&&end>start);
 const ui={innerHTML:"",querySelectorAll:()=>[]},count={textContent:""};
 const elements={monitorSignalAudit:ui,signalAuditCount:count,
  signalAuditFilter:{value:"all"},signalAuditSearch:{value:""}};
 const model={signalFrequency:savedSignalFrequencyAudit(original(),{coins:{}},null,null,now)};
 const show=runInNewContext(code.slice(start,end)+"\nrenderSignalFrequencyAudit",{
  el:id=>elements[id]??null,model,html:String,num:Number,Date,Number,Array,
  openCoinChartFromTrade:()=>{}
 });
 show();
 assert.match(ui.innerHTML,/Saved event window:/);
 assert.match(ui.innerHTML,/BTC/);
 assert.match(ui.innerHTML,/TON/);
 assert.match(ui.innerHTML,/NO RETAINED SIGNAL/);
 assert.match(html,/Coin signals &amp; why trades are scarce/);
 assert.match(code,/renderLossDiagnostics\(\);renderSignalFrequencyAudit\(\)/);
 assert.doesNotMatch(ui.innerHTML, /Apply strategy|Live order/);
});
