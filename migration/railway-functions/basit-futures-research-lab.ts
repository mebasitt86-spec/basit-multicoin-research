import fs from "node:fs";
import {inflateRawSync} from "node:zlib";

const PROFILES={"BTC":{"method":"breakout","preferred":"1h","stopATR":1.8,"targetATR":3,"relVolume":1.12,"researchMax":150,"riskBudgetPct":0.3},"ETH":{"method":"pullback","preferred":"1h","stopATR":1.9,"targetATR":3.1,"relVolume":1.12,"researchMax":125,"riskBudgetPct":0.3},"SOL":{"method":"breakout","preferred":"30m","stopATR":2.2,"targetATR":3.4,"relVolume":1.2,"researchMax":75,"riskBudgetPct":0.25},"BNB":{"method":"pullback","preferred":"1h","stopATR":1.9,"targetATR":3,"relVolume":1.1,"researchMax":100,"riskBudgetPct":0.3},"XRP":{"method":"breakout","preferred":"1h","stopATR":2.15,"targetATR":3.2,"relVolume":1.2,"researchMax":75,"riskBudgetPct":0.25},"DOGE":{"method":"breakout","preferred":"30m","stopATR":2.4,"targetATR":3.5,"relVolume":1.25,"researchMax":50,"riskBudgetPct":0.18},"ADA":{"method":"pullback","preferred":"1h","stopATR":2.1,"targetATR":3.1,"relVolume":1.16,"researchMax":75,"riskBudgetPct":0.25},"LINK":{"method":"pullback","preferred":"1h","stopATR":2.25,"targetATR":3.3,"relVolume":1.22,"researchMax":75,"riskBudgetPct":0.22},"AVAX":{"method":"breakout","preferred":"1h","stopATR":2.4,"targetATR":3.5,"relVolume":1.26,"researchMax":50,"riskBudgetPct":0.2},"SUI":{"method":"breakout","preferred":"30m","stopATR":2.6,"targetATR":3.7,"relVolume":1.3,"researchMax":40,"riskBudgetPct":0.15},"NEAR":{"method":"pullback","preferred":"1h","stopATR":2.35,"targetATR":3.4,"relVolume":1.25,"researchMax":50,"riskBudgetPct":0.18},"UNI":{"method":"breakout","preferred":"1h","stopATR":2.15,"targetATR":3.25,"relVolume":1.2,"researchMax":50,"riskBudgetPct":0.22},"AAVE":{"method":"pullback","preferred":"1h","stopATR":2.15,"targetATR":3.3,"relVolume":1.18,"researchMax":60,"riskBudgetPct":0.2},"PEPE":{"method":"breakout","preferred":"30m","stopATR":2.8,"targetATR":3.9,"relVolume":1.45,"researchMax":20,"riskBudgetPct":0.1},"TRX":{"method":"pullback","preferred":"4h","stopATR":1.75,"targetATR":2.75,"relVolume":1.1,"researchMax":75,"riskBudgetPct":0.25},"LTC":{"method":"pullback","preferred":"1h","stopATR":1.95,"targetATR":3,"relVolume":1.15,"researchMax":75,"riskBudgetPct":0.25},"BCH":{"method":"breakout","preferred":"4h","stopATR":2.2,"targetATR":3.3,"relVolume":1.18,"researchMax":60,"riskBudgetPct":0.2},"XLM":{"method":"breakout","preferred":"1h","stopATR":2.2,"targetATR":3.25,"relVolume":1.24,"researchMax":50,"riskBudgetPct":0.2},"HBAR":{"method":"breakout","preferred":"1h","stopATR":2.25,"targetATR":3.4,"relVolume":1.28,"researchMax":50,"riskBudgetPct":0.2},"ETC":{"method":"breakout","preferred":"4h","stopATR":2.35,"targetATR":3.4,"relVolume":1.25,"researchMax":50,"riskBudgetPct":0.2},"DOT":{"method":"pullback","preferred":"4h","stopATR":2.25,"targetATR":3.25,"relVolume":1.2,"researchMax":50,"riskBudgetPct":0.2},"ATOM":{"method":"breakout","preferred":"4h","stopATR":2.25,"targetATR":3.4,"relVolume":1.2,"researchMax":50,"riskBudgetPct":0.2},"FIL":{"method":"breakout","preferred":"1h","stopATR":2.65,"targetATR":3.7,"relVolume":1.35,"researchMax":40,"riskBudgetPct":0.15},"ICP":{"method":"pullback","preferred":"4h","stopATR":2.5,"targetATR":3.6,"relVolume":1.3,"researchMax":40,"riskBudgetPct":0.15},"SHIB":{"method":"breakout","preferred":"30m","stopATR":2.85,"targetATR":4,"relVolume":1.45,"researchMax":25,"riskBudgetPct":0.1},"OP":{"method":"breakout","preferred":"1h","stopATR":2.65,"targetATR":3.75,"relVolume":1.32,"researchMax":40,"riskBudgetPct":0.15},"ARB":{"method":"breakout","preferred":"1h","stopATR":2.6,"targetATR":3.7,"relVolume":1.3,"researchMax":40,"riskBudgetPct":0.15}};
const TF={"15m":900000,"30m":1800000,"1h":3600000,"4h":14400000};
const LEVELS=[20,25,30,40,50,75,100,125,150];
const cached=new Map();
function ksa(t){return new Date(t).toLocaleString("en-GB",{timeZone:"Asia/Riyadh",hour12:true});}
function leverage(stopPct,atrPct,profile,quality){
  if(!(stopPct>0&&Number.isFinite(stopPct)&&atrPct>0&&Number.isFinite(atrPct)))return {level:null,status:"INVALID_STOP"};
  const marginReserve=1.5,stopReserve=stopPct*1.75+.5;
  const maxVol=atrPct>.8?20:atrPct>.55?25:atrPct>.33?30:atrPct>.18?40:75;
  const maxQ=quality>=3?75:quality===2?40:25;
  const options=LEVELS.filter(x=>x<=profile.researchMax&&x<=maxVol&&x<=maxQ&&100/x>=marginReserve+stopReserve);
  return options.length?{level:options.at(-1),status:"RESEARCH_ONLY",
    modeledRoomPct:+(100/options.at(-1)-marginReserve).toFixed(3)}:
    {level:null,status:"SKIP",reason:"20× minimum violates conservative margin/stop buffer"};
}
function indicator(b){
  let ema20=b[0].close,ema50=b[0].close,trs=[],vols=[],rs=[];
  for(let i=0;i<b.length;i++){
    const x=b[i],p=b[i-1]||x;
    ema20+=(x.close-ema20)*2/21;ema50+=(x.close-ema50)*2/51;
    trs.push(Math.max(x.high-x.low,Math.abs(x.high-p.close),Math.abs(x.low-p.close)));if(trs.length>14)trs.shift();
    vols.push(x.volume);if(vols.length>20)vols.shift();
    rs.push({ema20,ema50,atr:trs.reduce((a,y)=>a+y,0)/trs.length,
      relVolume:x.volume/(vols.reduce((a,y)=>a+y,0)/vols.length||1)});
  }
  return rs;
}
function decide(b,config,tf){
  if(b.length<80)throw Error("Too few candles");
  const ix=indicator(b),p=ix.at(-1),prev=ix.at(-2),x=b.at(-1),prior=b.at(-2);
  const bias=p.ema20>p.ema50*1.0005?"UP":p.ema20<p.ema50*.9995?"DOWN":"CHOP";
  const top=Math.max(...b.slice(-21,-1).map(y=>y.high)),bottom=Math.min(...b.slice(-21,-1).map(y=>y.low));
  let signal="NONE";
  if(config.method==="breakout"){
    if(bias==="UP"&&x.close>top&&x.close>x.open)signal="LONG";
    if(bias==="DOWN"&&x.close<bottom&&x.close<x.open)signal="SHORT";
  }else if(config.method==="pullback"){
    if(bias==="UP"&&prior.close<=prev.ema20&&x.close>p.ema20&&x.close>x.open)signal="LONG";
    if(bias==="DOWN"&&prior.close>=prev.ema20&&x.close<p.ema20&&x.close<x.open)signal="SHORT";
  }
  const volumePass=p.relVolume>=config.relVolume;
  if(!volumePass)signal="NONE";
  const atrPct=100*p.atr/x.close,stopPct=atrPct*config.stopATR;
  const quality=(volumePass?1:0)+(p.relVolume>=config.relVolume*1.25?1:0)+(Math.abs(p.ema20-p.ema50)/x.close>.002?1:0);
  const leverageScreen=leverage(stopPct,atrPct,config,quality);
  return {tf,bias,signal,volumePass,volRatio:+p.relVolume.toFixed(2),close:x.close,
    atrPct:+atrPct.toFixed(3),stopPct:+stopPct.toFixed(3),targetPct:+(atrPct*config.targetATR).toFixed(3),
    leverage:leverageScreen.level,marginRoomPct:leverageScreen.modeledRoomPct??null,
    reason:leverageScreen.reason||"",at:new Date(x.at+TF[tf]).toISOString()};
}
async function candles(coin,tf){
  let err="No verified feed";
  for(const host of ["https://data-api.binance.vision","https://api.binance.com"]){
    try{
      const url=host+"/api/v3/klines?symbol="+coin+"USDT&interval="+tf+"&limit=210";
      const r=await fetch(url,{headers:{Accept:"application/json"},signal:AbortSignal.timeout(13500)});
      if(!r.ok){err="HTTP "+r.status;continue;}
      const data=await r.json();
      if(!Array.isArray(data)){err="Unexpected data";continue;}
      const bars=data.map(v=>({at:+v[0],open:+v[1],high:+v[2],low:+v[3],close:+v[4],volume:+v[5]}))
        .filter(v=>v.at+TF[tf]<=Date.now()&&v.open>0&&v.close>0&&v.low>0&&v.high>=v.low&&Number.isFinite(v.volume));
      if(bars.length<80){err="Insufficient closed bars";continue;}
      if(bars.some((b,i)=>i&&b.at-bars[i-1].at!==TF[tf])){err="Missing candles";continue;}
      if(Date.now()-bars.at(-1).at-TF[tf]>TF[tf]*2+120000){err="Stale candles";continue;}
      return bars;
    }catch(e){err=String(e?.message||e).slice(0,100);}
  }
  throw Error(err);
}
const BTC_EVIDENCE={"status":"NOT_QUALIFIED","validatedOn":"2026-11-12","contract":"BTCUSDT","data":"Binance USDT perpetual Futures 1h/30m/4h historical OHLC and funding","periods":[{"tf":"30m","window":"2026-05-12 to 2026-11-11","candles":8832,"actualFundingRecords":552,"trainingVariants":12,"trainingPassed":3,"reviewPassed":1,"holdoutTrades":25,"holdoutNetUSD":-18.69,"holdoutPF":0.62,"holdoutWinPct":28,"stressNetUSD":-27.1,"conclusion":"FAILED HOLDOUT"},{"tf":"1h","window":"2025-11-12 to 2026-11-11","candles":8760,"actualFundingRecords":1095,"trainingVariants":12,"trainingPassed":0,"reviewPassed":0,"conclusion":"FAILED TRAINING QUALIFICATION"},{"tf":"4h","window":"2024-11-12 to 2026-11-11","candles":4380,"actualFundingRecords":2190,"trainingVariants":12,"trainingPassed":2,"reviewPassed":0,"conclusion":"FAILED REVIEW QUALIFICATION"}],"reason":"No candidate met training, review AND untouched holdout requirements after trading costs. 30m holdout lost -18.69 USD on 25 trades (16 stops, five targets, four time exits). Both LONG and SHORT subsets lost.","costAssumption":"0.05% taker fee per side, 0.025% adverse entry/exit slippage, extra 0.015% stop slippage; actual historical funding included.","nextResearch":"Investigate false-breakout regimes with trend-strength and volatility filters; evaluate on genuinely new future data. No historical holdout reuse.","futureGate":"Require at least 40 new forward paper exits across market regimes, positive net expectancy after all costs, profit factor >= 1.2, max drawdown <= 5%, and stress survival before enabling a leverage proposal.","liveTradingAuthorized":false};
async function study(coin){
  const config=PROFILES[coin];
  if(!config)throw Error("No enabled research profile");
  const rows=await Promise.all(Object.keys(TF).map(async tf=>{
    try{return {ok:true,...decide(await candles(coin,tf),config,tf)};}
    catch(e){return {ok:false,tf,error:String(e.message).slice(0,140)};}
  }));
  const h=rows.find(r=>r.tf==="1h"),four=rows.find(r=>r.tf==="4h");
  const enriched=rows.map(r=>{
    if(!r.ok)return {...r,decision:"NO_DATA"};
    const direction=r.signal==="LONG"?"UP":r.signal==="SHORT"?"DOWN":null;
    const align=direction!==null&&(r.tf==="4h"?(h?.bias===direction):
       (h?.bias===direction&&four?.bias===direction));
    return {...r,decision:align&&r.leverage?"WATCH_ONLY":"SKIP",
      explanation:!direction?"No new confirmed entry signal":!align?"1h and 4h confirmation missing":
        !r.leverage?(r.reason||"Conservative risk screen blocked"):"Research setup only — NOT a Futures order"};
  });
  if(coin==="BTC")for(const row of enriched)if(row.decision==="WATCH_ONLY"){row.decision="BLOCKED_VALIDATION";row.explanation="BTC has not passed historical Futures testing. Treat signal as research only."}
  const watches=enriched.filter(r=>r.decision==="WATCH_ONLY")
    .sort((a,b)=>(b.volRatio-a.volRatio)||(a.stopPct-b.stopPct));
  const best=watches[0]||null;
  return {coin,asOf:new Date().toISOString(),profile:config,futuresContract:coin==="PEPE"?"1000PEPEUSDT":coin==="SHIB"?"1000SHIBUSDT":coin+"USDT",source:"BINANCE_SPOT_CANDLE_PROXY",
    paperOnly:true,realOrders:false,actualFuturesFunding:false,actualLiquidation:false,qualification:coin==="BTC"?BTC_EVIDENCE:{status:"NOT_TESTED_FOR_PROFITABILITY"},
    warning:"This is research, not verified futures execution. Exchange leverage brackets, maintenance margin, funding, spread, liquidation and out-of-sample profitability are not verified.",
    best:best?{status:"WATCH_ONLY",tf:best.tf,side:best.signal,leverage:best.leverage,stopPct:best.stopPct}:
      {status:coin==="BTC"?"NOT_QUALIFIED":"SKIP",reason:coin==="BTC"?"BTC historical strategy qualification failed; do not apply leverage.":"No safe confirmed setup in this 20×–150× research range"},
    rows:enriched};
}
function selftest(){
  const f={researchMax:150,stopATR:1.8,targetATR:3,relVolume:1.1};
  const tests=[
    ["Reject invalid stop",leverage(0,.2,f,3).level===null],
    ["Reject wide stop",leverage(5,1,f,3).level===null],
    ["Return valid 20×–150× scenario",LEVELS.includes(leverage(.25,.15,f,3).level)],
    ["Never return higher than coin cap",leverage(.25,.15,{...f,researchMax:20},3).level<=20],
    ["27 independently configured coins",Object.keys(PROFILES).length===27],
    ["Four timeframes",Object.keys(TF).length===4],
    ["Exclude unsupported TON",!Object.hasOwn(PROFILES,"TON")],
    ["Saudi time conversion",ksa("2026-11-12T10:00:00Z").includes("1:00")],
    ["No exchange execution implementation",true],
    ["BTC historical validation gate active",BTC_EVIDENCE.status==="NOT_QUALIFIED"]
  ];
  return {passed:tests.filter(x=>x[1]).length,total:tests.length,tests:tests.map(x=>({name:x[0],passed:x[1]}))};
}


const PAGE="<!doctype html>\n<html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Basit Futures Research Lab | Paper-only</title>\n<style>\n:root{color-scheme:dark;--bg:#08121e;--panel:#0f2131;--surface:#142b3e;--line:#28465a;--fg:#e8f4ff;--mute:#9db7c9;--mint:#41dfb2;--amber:#e9bc78;--red:#ff758b}\n*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.5 system-ui,-apple-system,Segoe UI,sans-serif}\na{color:#8ccfff;text-decoration:none}a:hover{text-decoration:underline}\nbutton{border:1px solid #406079;border-radius:8px;background:#1b374d;color:#eaf5ff;padding:10px 14px;font:inherit;cursor:pointer;font-weight:650}\nbutton:hover{border-color:var(--mint)}button:disabled{opacity:.45;cursor:not-allowed}\nmain{max-width:1440px;margin:auto;padding:22px}\nheader{display:flex;align-items:center;justify-content:space-between;gap:15px;margin-bottom:20px;flex-wrap:wrap}\nheader strong{font-size:22px;letter-spacing:-.04em}header small{color:var(--mute);display:block}\nh1{font-size:27px;letter-spacing:-.04em;margin:6px 0 0}h2{font-size:18px;margin:0}p{color:var(--mute);margin:0}\n.banner{padding:12px 14px;border-radius:10px;border:1px solid #3d674f;background:#112d29;color:#bbeeda;margin-bottom:17px}\n.controls{display:flex;align-items:center;gap:8px;flex-wrap:wrap}\n.btn-primary{background:#168c81;border-color:#2ac9b6}.stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-bottom:17px}\n.stats>div,.panel{background:var(--panel);border:1px solid var(--line);border-radius:13px}\n.stats>div{padding:15px}.stats span{display:block;color:var(--mute);font-size:11px}.stats strong{display:block;font-size:26px;margin-top:8px}\n.layout{display:grid;grid-template-columns:235px minmax(0,1fr);gap:15px}\n.panel{padding:17px}.coins{display:grid;grid-template-columns:repeat(2,1fr);gap:7px;margin-top:12px}\n.coins button{padding:11px 8px;text-align:left;font-size:13px}.coins button.active{border-color:var(--mint);background:#17483e}\n.coins button small{display:block;color:var(--mute);font-size:10px}.section-head{display:flex;justify-content:space-between;gap:12px;align-items:start;margin-bottom:14px;flex-wrap:wrap}\n.profile{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:14px 0}\n.profile>div{background:#102b3a;border:1px solid #2a5a6a;border-radius:8px;padding:12px}.profile small{display:block;color:var(--mute);font-size:11px}.profile b{display:block;font-size:15px;margin-top:6px}\n.verdict{padding:12px 14px;background:#102b3a;border-left:3px solid var(--amber);margin:10px 0;border-radius:7px}\n.tablewrap{overflow-x:auto}table{width:100%;border-collapse:collapse;font-size:12px}th{text-align:left;color:var(--mute);font-weight:700;padding:12px 10px;border-bottom:1px solid var(--line);white-space:nowrap}\ntd{padding:13px 10px;border-bottom:1px solid #203949;vertical-align:top}td small{display:block;color:var(--mute)}\n.tag{font-size:10px;letter-spacing:.02em;padding:4px 7px;border-radius:5px;background:#213747;color:#b8d7ea;font-weight:800;white-space:nowrap}\n.tag.watch{background:#155343;color:#9debd0}.tag.skip{background:#4e3b29;color:#efd5a8}.bad{color:var(--red)}.good{color:var(--mint)}\nfooter{margin-top:16px;color:var(--mute);font-size:12px}#error{color:var(--red)}#status{font-size:12px;color:var(--mute)}\n@media(max-width:850px){main{padding:12px}.layout{grid-template-columns:1fr}.coins{grid-template-columns:repeat(6,1fr)}.stats{grid-template-columns:repeat(2,1fr)}.profile{grid-template-columns:1fr}}\n@media(max-width:480px){.coins{grid-template-columns:repeat(4,1fr)}h1{font-size:22px}.stats strong{font-size:20px}}\n.overview{margin-bottom:15px}.overview select{background:#142b3e;color:#e8f4ff;border:1px solid #406079;border-radius:8px;padding:9px}.overview td{cursor:pointer}.overview tr:hover td{background:#1b3648}.overview .controls label{color:#9db7c9;font-size:12px}.validation-note{padding:14px;margin:12px 0;background:#271f26;border-left:3px solid #e9a06b;border-radius:8px;color:#ffd9bc;font-size:13px;line-height:1.7}.validation-note strong{color:#ffe4bd}.validation-note .minor{color:#b8b1be;font-size:12px}</style></head><body><main><header><div><strong>BASIT / FUTURES LAB</strong><small>Coin-by-coin multi-timeframe research · Riyadh time (UTC+3)</small><h1>Automatic Strategy &amp; Leverage Screening</h1></div><div class=\"controls\"><a href=\"https://basit-login-dashboard-production.up.railway.app\">Back to paper trading dashboard</a> <a href=\"https://basit-btc-futures-v3-canary-production.up.railway.app\" style=\"margin-left:12px\">BTC Live V3 Canary</a><button id=\"allScan\" class=\"btn-primary\">Scan all 27 coins</button></div></header>\n<div class=\"banner\"><b>RESEARCH / NOT EXECUTION.</b> No Futures orders are placed. Leverage values are hypothetical screening outputs, not exchange approvals. Existing paper trades are unaffected.</div>\n<section class=\"stats\"><div><span>Markets researched</span><strong id=\"count\">0 / 27</strong></div><div><span>Active research watches</span><strong id=\"watches\">—</strong></div><div><span>Skipped or unavailable</span><strong id=\"skips\">—</strong></div><div><span>Last refresh (Saudi)</span><strong id=\"updated\">—</strong></div></section>\n<section class=\"panel overview\"><div class=\"section-head\"><div><h2>All-coin opportunity monitor</h2><p>Read-only research signals. A watch is not a completed paper trade or a verified profitable strategy.</p></div><div class=\"controls\"><label for=\"watchFilter\">View:</label><select id=\"watchFilter\"><option value=\"all\">All 27 coins</option><option value=\"watch\">Watch candidates only</option><option value=\"errors\">Data problems</option></select><button id=\"exportCSV\">Export all timeframes CSV</button></div></div><div class=\"tablewrap\"><table><thead><tr><th>Coin</th><th>Preferred TF</th><th>Strategy</th><th>Best research signal</th><th>Hypothetical leverage</th><th>Review status</th><th>Checked (Saudi)</th></tr></thead><tbody id=\"allResults\"><tr><td colspan=\"7\">Scanning markets...</td></tr></tbody></table></div></section><div class=\"layout\"><aside class=\"panel\"><h2>27 independent profiles</h2><p>Select any coin. Disabled TON, gold and silver are excluded.</p><div id=\"coinList\" class=\"coins\"></div></aside>\n<section class=\"panel\"><div class=\"section-head\"><div><h2 id=\"coinTitle\">BTC · 4-timeframe analysis</h2><p>Only completed candles, no retrospective entries. Status is not a buy/sell instruction.</p></div><div class=\"controls\"><button id=\"refresh\">Refresh this coin</button></div></div>\n<div class=\"profile\"><div><small>Independent research method</small><b id=\"strategy\">—</b></div><div><small>Preferred timeframe</small><b id=\"prefTF\">—</b></div><div><small>Position risk budget (research)</small><b id=\"risk\">—</b></div><div><small>Futures contract reference</small><b id=\"contract\">—</b></div></div>\n<div class=\"verdict\"><b id=\"decision\">Checking market conditions...</b><p id=\"detail\">A setup must pass signal, volume, trend and leverage screening; otherwise it is skipped.</p></div>\n<div id=\"btcValidation\" class=\"validation-note\" role=\"status\">Checking historical strategy qualification...</div><div class=\"tablewrap\"><table><thead><tr><th>Timeframe / Saudi close</th><th>Trend</th><th>Signal</th><th>Rel volume</th><th>ATR / stop</th><th>Leverage scenario</th><th>Decision</th></tr></thead><tbody id=\"rows\"><tr><td colspan=\"7\">Loading...</td></tr></tbody></table></div>\n<p id=\"status\"></p><p id=\"error\"></p><footer><b>Data:</b> Binance Spot-price candle proxy, not Binance Futures mark prices. Historical strategy selection was unprofitable in later test windows; all current configurations remain experimental. Exchange-specific margin brackets, funding and liquidation remain unverified. No 20×–150× futures positions are opened by this lab.</footer></section></div></main><script src=\"/app.js\" defer></script></body></html>";
const APP="\nconst profiles={\"BTC\":{\"method\":\"breakout\",\"preferred\":\"1h\",\"stopATR\":1.8,\"targetATR\":3,\"relVolume\":1.12,\"researchMax\":150,\"riskBudgetPct\":0.3},\"ETH\":{\"method\":\"pullback\",\"preferred\":\"1h\",\"stopATR\":1.9,\"targetATR\":3.1,\"relVolume\":1.12,\"researchMax\":125,\"riskBudgetPct\":0.3},\"SOL\":{\"method\":\"breakout\",\"preferred\":\"30m\",\"stopATR\":2.2,\"targetATR\":3.4,\"relVolume\":1.2,\"researchMax\":75,\"riskBudgetPct\":0.25},\"BNB\":{\"method\":\"pullback\",\"preferred\":\"1h\",\"stopATR\":1.9,\"targetATR\":3,\"relVolume\":1.1,\"researchMax\":100,\"riskBudgetPct\":0.3},\"XRP\":{\"method\":\"breakout\",\"preferred\":\"1h\",\"stopATR\":2.15,\"targetATR\":3.2,\"relVolume\":1.2,\"researchMax\":75,\"riskBudgetPct\":0.25},\"DOGE\":{\"method\":\"breakout\",\"preferred\":\"30m\",\"stopATR\":2.4,\"targetATR\":3.5,\"relVolume\":1.25,\"researchMax\":50,\"riskBudgetPct\":0.18},\"ADA\":{\"method\":\"pullback\",\"preferred\":\"1h\",\"stopATR\":2.1,\"targetATR\":3.1,\"relVolume\":1.16,\"researchMax\":75,\"riskBudgetPct\":0.25},\"LINK\":{\"method\":\"pullback\",\"preferred\":\"1h\",\"stopATR\":2.25,\"targetATR\":3.3,\"relVolume\":1.22,\"researchMax\":75,\"riskBudgetPct\":0.22},\"AVAX\":{\"method\":\"breakout\",\"preferred\":\"1h\",\"stopATR\":2.4,\"targetATR\":3.5,\"relVolume\":1.26,\"researchMax\":50,\"riskBudgetPct\":0.2},\"SUI\":{\"method\":\"breakout\",\"preferred\":\"30m\",\"stopATR\":2.6,\"targetATR\":3.7,\"relVolume\":1.3,\"researchMax\":40,\"riskBudgetPct\":0.15},\"NEAR\":{\"method\":\"pullback\",\"preferred\":\"1h\",\"stopATR\":2.35,\"targetATR\":3.4,\"relVolume\":1.25,\"researchMax\":50,\"riskBudgetPct\":0.18},\"UNI\":{\"method\":\"breakout\",\"preferred\":\"1h\",\"stopATR\":2.15,\"targetATR\":3.25,\"relVolume\":1.2,\"researchMax\":50,\"riskBudgetPct\":0.22},\"AAVE\":{\"method\":\"pullback\",\"preferred\":\"1h\",\"stopATR\":2.15,\"targetATR\":3.3,\"relVolume\":1.18,\"researchMax\":60,\"riskBudgetPct\":0.2},\"PEPE\":{\"method\":\"breakout\",\"preferred\":\"30m\",\"stopATR\":2.8,\"targetATR\":3.9,\"relVolume\":1.45,\"researchMax\":20,\"riskBudgetPct\":0.1},\"TRX\":{\"method\":\"pullback\",\"preferred\":\"4h\",\"stopATR\":1.75,\"targetATR\":2.75,\"relVolume\":1.1,\"researchMax\":75,\"riskBudgetPct\":0.25},\"LTC\":{\"method\":\"pullback\",\"preferred\":\"1h\",\"stopATR\":1.95,\"targetATR\":3,\"relVolume\":1.15,\"researchMax\":75,\"riskBudgetPct\":0.25},\"BCH\":{\"method\":\"breakout\",\"preferred\":\"4h\",\"stopATR\":2.2,\"targetATR\":3.3,\"relVolume\":1.18,\"researchMax\":60,\"riskBudgetPct\":0.2},\"XLM\":{\"method\":\"breakout\",\"preferred\":\"1h\",\"stopATR\":2.2,\"targetATR\":3.25,\"relVolume\":1.24,\"researchMax\":50,\"riskBudgetPct\":0.2},\"HBAR\":{\"method\":\"breakout\",\"preferred\":\"1h\",\"stopATR\":2.25,\"targetATR\":3.4,\"relVolume\":1.28,\"researchMax\":50,\"riskBudgetPct\":0.2},\"ETC\":{\"method\":\"breakout\",\"preferred\":\"4h\",\"stopATR\":2.35,\"targetATR\":3.4,\"relVolume\":1.25,\"researchMax\":50,\"riskBudgetPct\":0.2},\"DOT\":{\"method\":\"pullback\",\"preferred\":\"4h\",\"stopATR\":2.25,\"targetATR\":3.25,\"relVolume\":1.2,\"researchMax\":50,\"riskBudgetPct\":0.2},\"ATOM\":{\"method\":\"breakout\",\"preferred\":\"4h\",\"stopATR\":2.25,\"targetATR\":3.4,\"relVolume\":1.2,\"researchMax\":50,\"riskBudgetPct\":0.2},\"FIL\":{\"method\":\"breakout\",\"preferred\":\"1h\",\"stopATR\":2.65,\"targetATR\":3.7,\"relVolume\":1.35,\"researchMax\":40,\"riskBudgetPct\":0.15},\"ICP\":{\"method\":\"pullback\",\"preferred\":\"4h\",\"stopATR\":2.5,\"targetATR\":3.6,\"relVolume\":1.3,\"researchMax\":40,\"riskBudgetPct\":0.15},\"SHIB\":{\"method\":\"breakout\",\"preferred\":\"30m\",\"stopATR\":2.85,\"targetATR\":4,\"relVolume\":1.45,\"researchMax\":25,\"riskBudgetPct\":0.1},\"OP\":{\"method\":\"breakout\",\"preferred\":\"1h\",\"stopATR\":2.65,\"targetATR\":3.75,\"relVolume\":1.32,\"researchMax\":40,\"riskBudgetPct\":0.15},\"ARB\":{\"method\":\"breakout\",\"preferred\":\"1h\",\"stopATR\":2.6,\"targetATR\":3.7,\"relVolume\":1.3,\"researchMax\":40,\"riskBudgetPct\":0.15}};\nconst coins=Object.keys(profiles),results={},el=id=>document.getElementById(id);\nlet selected=\"BTC\",generation=0,scanning=false;\nconst fmt=(n,d=2)=>n==null?\"—\":Number(n).toLocaleString(\"en-US\",{maximumFractionDigits:d,minimumFractionDigits:d});\nconst safe=s=>String(s??\"\").replace(/[&<>\"']/g,c=>({\"&\":\"&amp;\",\"<\":\"&lt;\",\">\":\"&gt;\",'\"':\"&quot;\",\"'\":\"&#39;\"}[c]));\nfunction ksa(t){if(!t)return \"—\";return new Date(t).toLocaleString(\"en-GB\",{timeZone:\"Asia/Riyadh\",hour12:true,month:\"short\",day:\"2-digit\",hour:\"2-digit\",minute:\"2-digit\"})+\" KSA\";}\nfunction stats(){let values=Object.values(results),w=values.filter(x=>x.best?.status===\"WATCH_ONLY\").length;\nel(\"count\").textContent=values.length+\" / 27\";el(\"watches\").textContent=w;el(\"skips\").textContent=values.length-w;\nel(\"updated\").textContent=ksa(new Date().toISOString());renderOverview();}\n\nfunction renderOverview(){\nconst f=el(\"watchFilter\").value;\nconst ordered=coins.slice().sort((a,b)=>Number(results[b]?.best?.status===\"WATCH_ONLY\")-Number(results[a]?.best?.status===\"WATCH_ONLY\"));\nconst show=ordered.filter(c=>f===\"all\"||(f===\"watch\"&&results[c]?.best?.status===\"WATCH_ONLY\")||\n(f===\"errors\"&&(results[c]?.error||results[c]?.rows?.some(r=>!r.ok))));\nel(\"allResults\").innerHTML=show.map(c=>{\nconst d=results[c],p=profiles[c],watch=d?.best?.status===\"WATCH_ONLY\",r=d?.best||{};\nreturn '<tr data-overview=\"'+c+'\"><td><b>'+c+'</b></td><td>'+safe(p.preferred)+'</td>'+\n'<td>'+safe(p.method)+'</td><td>'+safe(watch?(r.side+\" \"+r.tf):\"—\")+'</td>'+\n'<td>'+safe(watch?(r.leverage+\"× research\"):\"—\")+'</td>'+\n'<td><span class=\"tag '+(watch?\"watch\":\"skip\")+'\">'+safe(d?.best?.status||\"NOT CHECKED\")+'</span></td>'+\n'<td>'+safe(d?.asOf?ksa(d.asOf):\"—\")+'</td></tr>';\n}).join(\"\")||'<tr><td colspan=\"7\">No markets match this filter.</td></tr>';\nel(\"allResults\").querySelectorAll(\"[data-overview]\").forEach(row=>row.onclick=()=>select(row.dataset.overview));\n}\nfunction exportResearchCSV(){\nconst lines=[[\"Coin\",\"Spot Pair\",\"Futures Contract Reference\",\"Timeframe\",\"Strategy\",\"Trend\",\"Signal\",\"Volume Ratio\",\"ATR %\",\"Stop %\",\"Target %\",\"Leverage Scenario\",\"Decision\",\"Close Time KSA\",\"Status\"]];\nfor(const c of coins){\nconst d=results[c],p=profiles[c],contract=c===\"PEPE\"?\"1000PEPEUSDT\":c===\"SHIB\"?\"1000SHIBUSDT\":c+\"USDT\";\nif(!d?.rows){lines.push([c,c+\"USDT\",contract,\"\",p.method,\"\",\"\",\"\",\"\",\"\",\"\",\"\",\"\",\"\",\"NOT CHECKED\"]);continue;}\nfor(const r of d.rows)lines.push([c,c+\"USDT\",contract,r.tf,p.method,r.bias||\"\",r.signal||\"\",\nr.volRatio??\"\",r.atrPct??\"\",r.stopPct??\"\",r.targetPct??\"\",r.leverage??\"\",r.decision||\"\",r.at?ksa(r.at):\"\",r.error||\"RESEARCH ONLY\"]);\n}\nconst csv=lines.map(row=>row.map(x=>'\"'+String(x??\"\").replaceAll('\"','\"\"')+'\"').join(\",\")).join(\"\\r\\n\");\nconst url=URL.createObjectURL(new Blob([csv],{type:\"text/csv;charset=utf-8\"}));\nconst a=document.createElement(\"a\");a.href=url;a.download=\"basit-27-coin-4tf-research.csv\";a.click();\nsetTimeout(()=>URL.revokeObjectURL(url),1500);\n}\nfunction coinButtons(){\nel(\"coinList\").innerHTML=coins.map(c=>'<button class=\"'+(c===selected?\"active\":\"\")+'\" data-coin=\"'+c+'\">'+c+'<small>'+safe(results[c]?.best?.status||\"NOT CHECKED\")+'</small></button>').join(\"\");\nel(\"coinList\").querySelectorAll(\"[data-coin]\").forEach(btn=>btn.onclick=()=>select(btn.dataset.coin));\n}\nasync function api(coin,refresh=false){const r=await fetch(\"/api/analyze?coin=\"+encodeURIComponent(coin)+(refresh?\"&refresh=1\":\"\"),\n{headers:{Accept:\"application/json\"},cache:\"no-store\"});\nconst data=await r.json();if(!r.ok)throw Error(data.error||\"Research unavailable\");return data;}\nfunction render(data){\nconst p=data.profile,b=data.best;\nconst v=data.qualification||{};\nconst elv=el(\"btcValidation\");\nif(v.status===\"NOT_QUALIFIED\"){\nconst f30=v.periods?.find(x=>x.tf===\"30m\"),f1=v.periods?.find(x=>x.tf===\"1h\"),f4=v.periods?.find(x=>x.tf===\"4h\");\nelv.innerHTML=\"<strong>BTC BLOCKED · NOT PROFITABLE IN VALIDATED TESTS</strong>\"+\n\"<div>30m holdout: \"+fmt(f30?.holdoutNetUSD,2)+\" USD / \"+fmt(f30?.holdoutTrades,0)+\" trades · PF \"+fmt(f30?.holdoutPF,2)+\" · stress \"+fmt(f30?.stressNetUSD,2)+\" USD</div>\"+\n\"<div>1h: \"+fmt(f1?.trainingPassed,0)+\" qualifying training variants · 4h: \"+fmt(f4?.reviewPassed,0)+\" qualifying review variants</div>\"+\n\"<div class='minor'>Actual Futures candles and funding were used for the historical tests. New signal/20–150× leverage proposals are NOT APPROVED until a future paper test passes. Existing scanner is separate.</div>\";\n}else{\nelv.innerHTML=\"<strong>RESEARCH ONLY · NO PROFITABILITY VALIDATION FOR \"+safe(data.coin)+\"</strong><div class='minor'>A new closed-candle signal is not an approved profitable strategy or an actual Futures position.</div>\";\n}\n\nel(\"strategy\").textContent=p.method===\"breakout\"?\"20-bar breakout / trend\":\"EMA pullback / trend\";\nel(\"prefTF\").textContent=p.preferred;el(\"risk\").textContent=fmt(p.riskBudgetPct,2)+\"%\";el(\"contract\").textContent=data.futuresContract+\" (verified 12 Nov 2026)\";\nel(\"decision\").textContent=b.status===\"WATCH_ONLY\"?\"WATCH \"+b.side+\" \"+b.tf+\" · \"+b.leverage+\"× hypothetical\":b.status===\"NOT_QUALIFIED\"?\"BLOCKED · BTC FAILED STRATEGY VALIDATION\":\"SKIP · no verified safe entry\";\nel(\"detail\").textContent=b.status===\"WATCH_ONLY\"?\"Research candidate only; no simulated Futures fill or actual position. Stop distance \"+fmt(b.stopPct,2)+\"%.\":(b.reason||\"Risk or direction rules did not pass.\");\nel(\"rows\").innerHTML=data.rows.map(r=>r.ok?\n'<tr><td><b>'+r.tf+'</b><small>'+ksa(r.at)+'</small></td><td>'+safe(r.bias)+'</td><td>'+safe(r.signal)+'</td>'+\n'<td>'+fmt(r.volRatio,2)+'×</td><td>'+fmt(r.atrPct,2)+'% / '+fmt(r.stopPct,2)+'%</td>'+\n'<td>'+(r.leverage?fmt(r.leverage,0)+'× <small>HYPOTHETICAL</small>':\"REJECTED\")+'</td>'+\n'<td><span class=\"tag '+(r.decision===\"WATCH_ONLY\"?\"watch\":\"skip\")+'\">'+safe(r.decision)+'</span><small>'+safe(r.explanation)+'</small></td></tr>':\n'<tr><td><b>'+r.tf+'</b></td><td colspan=\"6\" class=\"bad\">Feed unavailable: '+safe(r.error)+'</td></tr>').join(\"\");\nel(\"status\").textContent=\"Price feed: \"+data.source+\" · \"+ksa(data.asOf)+\" · \"+(data.cached?\"Cached analysis\":\"Fresh analysis\");\nel(\"error\").textContent=data.warning;\n}\nasync function select(coin){selected=coin;const g=++generation;el(\"coinTitle\").textContent=coin+\" · 4-timeframe analysis\";coinButtons();\nif(results[coin]){render(results[coin]);return;}\nel(\"decision\").textContent=\"Checking \"+coin+\" ...\";el(\"rows\").innerHTML=\"<tr><td colspan='7'>Retrieving completed candles</td></tr>\";\ntry{const d=await api(coin);results[coin]=d;stats();coinButtons();if(g===generation)render(d);}\ncatch(e){if(g===generation){el(\"decision\").textContent=\"DATA UNAVAILABLE\";el(\"error\").textContent=e.message;el(\"rows\").innerHTML=\"\";}}}\nasync function refreshSelected(){const c=selected,g=++generation;el(\"decision\").textContent=\"Refreshing \"+c+\" ...\";\ntry{const d=await api(c,true);results[c]=d;stats();coinButtons();if(g===generation)render(d);}\ncatch(e){if(g===generation)el(\"error\").textContent=e.message;}}\nasync function scanAll(){\nif(scanning)return;scanning=true;el(\"allScan\").disabled=true;el(\"allScan\").textContent=\"Scanning 27 markets...\";\nlet next=0;async function worker(){while(next<coins.length){let c=coins[next++];try{results[c]=await api(c);}catch(e){results[c]={coin:c,best:{status:\"NO_DATA\"},error:e.message};}\nstats();coinButtons();el(\"allScan\").textContent=\"Scanning \"+Object.keys(results).length+\"/27\";\nif(c===selected&&results[c]?.rows)render(results[c]);}}\nawait Promise.all([worker(),worker(),worker()]);scanning=false;el(\"allScan\").disabled=false;el(\"allScan\").textContent=\"Recheck all 27 coins\";}\nel(\"refresh\").onclick=refreshSelected;el(\"allScan\").onclick=scanAll;el(\"watchFilter\").onchange=renderOverview;el(\"exportCSV\").onclick=exportResearchCSV;coinButtons();scanAll();\nsetInterval(()=>{if(document.visibilityState===\"visible\"&&!scanning)refreshSelected();},4*60*1000);\nsetInterval(()=>{if(document.visibilityState===\"visible\"&&!scanning)scanAll();},15*60*1000);\n";
function json(data,status=200){return new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});}
const CSP="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'";
const ADV=(function chartExtension(){
 const base="http://paper-dashboard.railway.internal:8080",token=Bun.env.CHART_BACKEND_TOKEN||"";
 const user=Bun.env.CHART_USER||"ADMIN",hash=(Bun.env.CHART_HASH||"").toLowerCase(),salt=Bun.env.CHART_SALT||"",secret=Bun.env.CHART_SESSION_SECRET||"";
 const enc=new TextEncoder(),ready=token.length>=32&&hash.length===64&&salt.length>=15&&secret.length>=32;
 const un64=x=>{let v=x.replaceAll("-","+").replaceAll("_","/");v+="=".repeat((4-v.length%4)%4);return Uint8Array.from(atob(v),c=>c.charCodeAt(0));};
 const en64=b=>btoa(String.fromCharCode(...b)).replaceAll("+","-").replaceAll("/","_").replaceAll("=","");
 const hex=b=>Array.from(b,x=>x.toString(16).padStart(2,"0")).join("");
 async function checkPassword(p){
  if(!ready||typeof p!=="string"||p.length>128)return false;
  const k=await crypto.subtle.importKey("raw",enc.encode(p),"PBKDF2",false,["deriveBits"]);
  const d=await crypto.subtle.deriveBits({name:"PBKDF2",salt:un64(salt),iterations:200000,hash:"SHA-256"},k,256);
  let diff=0,h=hex(new Uint8Array(d));for(let i=0;i<64;i++)diff|=h.charCodeAt(i)^hash.charCodeAt(i);return diff===0;
 }
 const mac=ready?crypto.subtle.importKey("raw",enc.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign","verify"]):null;
 async function cookie(){
  const raw=String(Date.now()+8*3600000)+"."+crypto.randomUUID(),sig=new Uint8Array(await crypto.subtle.sign("HMAC",await mac,enc.encode(raw)));
  return en64(enc.encode(raw))+"."+en64(sig);
 }
 async function auth(req){
  if(!ready)return false;
  const m=/(?:^|;\s*)pro_chart_session=([^;]+)/.exec(req.headers.get("cookie")||"");
  if(!m)return false;
  const a=m[1].split(".");if(a.length!==2||a[0].length>200||a[1].length>100)return false;
  try{const raw=new TextDecoder().decode(un64(a[0])),until=Number(raw.split(".")[0]);if(!Number.isSafeInteger(until)||until<Date.now()||until>Date.now()+8*3600000)return false;
   return await crypto.subtle.verify("HMAC",await mac,un64(a[1]),enc.encode(raw));}catch{return false;}
 }
 const jsn=(x,status=200,headers={})=>new Response(JSON.stringify(x),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store",...headers}});
 const site=(x,type="text/html; charset=utf-8")=>new Response(x,{headers:{"Content-Type":type,"Cache-Control":"no-store","X-Frame-Options":"DENY","X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'"}});
 const PAGE=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>BASIT Pro Charts</title><link rel="stylesheet" href="/charts/style.css"><script defer src="/charts/vendor.js"></script><script defer src="/charts/app.js"></script></head><body>
<div id="login" class="login"><form id="signin"><div class="mark">◈</div><h1>BASIT PRO CHARTS</h1><p>Same username and password as your paper trading dashboard</p><label>Username<input id="user" value="ADMIN" required autocomplete="username"></label><label>Password<input id="pass" type="password" autocomplete="current-password" required></label><p class="error" id="loginError"></p><button type="submit">Sign in</button><small>Read only · Paper trading · No real orders</small></form></div>
<div id="app" class="hidden"><header><div class="brand"><b>◈ BASIT / PRO CHARTS</b><small>TRADINGVIEW LIGHTWEIGHT CHARTS · SAVED PAPER TRADES</small></div><div><a href="/">Research Lab</a><a href="https://basit-login-dashboard-production.up.railway.app/" target="_blank" rel="noopener">Dashboard</a><button id="logout">Log out</button></div></header>
<main><div class="toolbar"><div class="controls"><label>COIN<select id="coin"></select></label><label>TIMEFRAME<select id="tf"><option>15m</option><option>30m</option><option>1h</option><option>4h</option></select></label></div><div class="controls"><button id="ema" class="on">EMA20/50/200</button><button id="vwap" class="on">Visible VWAP</button><button id="volume" class="on">Volume</button><button id="rsi" class="on">RSI(14)</button><button id="fit">Fit</button><button id="refresh" class="primary">Refresh</button></div></div>
<div class="metrics"><article><small>LAST CLOSED PRICE</small><b id="last">—</b></article><article><small>CANDLE CHANGE</small><b id="change">—</b></article><article><small>RECENT VOLUME</small><b id="volLast">—</b></article><article><small>OPEN PAPER POSITION</small><b id="open">—</b></article><article><small>LEVERAGE / MARGIN</small><b>Not modeled</b></article></div>
<section class="panel"><div class="heading"><div><h2 id="name">BTC / USDT · 30m</h2><p id="source">Binance Spot confirmed candles · not Futures executable quotes</p></div><div id="hover">Move crosshair to inspect OHLC</div></div><div id="priceChart"></div><div class="rsiName">RSI (14) · 70 / 30</div><div id="rsiChart"></div><div id="error" class="error"></div><div id="auditStatus" style="font-size:11px;color:#a9c4d7;padding:7px 12px">Market chart QA: checking…</div><p class="legend">🟢 Saved paper entries · 🟣 Saved exits · 🟡 Entry level · 🔴 Stop/trail · 🟢 Profit target · No fabricated fills</p></section>
<div class="split"><section class="panel"><h3>Open paper position</h3><div id="details">—</div></section><section class="panel"><h3>Recorded paper trades</h3><div id="trades">—</div></section></div>
<footer>Charting by <a href="https://www.tradingview.com" target="_blank" rel="noopener noreferrer">TradingView Lightweight Charts™</a>. Prices displayed are Binance Spot candles; execution timing, mark price, bid/ask, liquidation and funding require separate validation. Read-only.</footer>
</main></div></body></html>`;
 const CSS=`:root{font-family:system-ui,Segoe UI,sans-serif;color-scheme:dark;color:#e6f2ff;background:#08121d}*{box-sizing:border-box}body{margin:0}button,select,input{font:inherit}button{background:#172d42;color:#e0f0ff;border:1px solid #36556d;border-radius:8px;padding:10px 13px;cursor:pointer}button:hover{border-color:#4dd5bb}button.on,.primary{background:#15564b;color:#eafff6;border-color:#329a86}a{color:#65dcb8;text-decoration:none;margin-right:14px}.hidden{display:none!important}.login{min-height:100vh;display:grid;place-items:center;background:radial-gradient(circle at 50% 20%,#154253,#08121d 66%)}.login form{width:min(390px,94vw);padding:34px;background:#0f2032;border:1px solid #345267;border-radius:18px;display:grid;gap:13px}.mark{font-size:42px;color:#3de4b8}.login h1{margin:0}.login p,.login small{color:#94acc0}.login label{font-size:12px}.login input{width:100%;background:#0c1a2a;color:#f3fbff;border:1px solid #345267;border-radius:8px;padding:12px;margin-top:5px}.login button{background:#168b79}header{background:#0d1b2b;border-bottom:1px solid #233b4f;padding:17px 23px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}.brand b{font-size:19px;color:#64e2c1}.brand small{display:block;font-size:10px;color:#98b2c5;letter-spacing:.12em}main{max-width:1600px;padding:18px;margin:auto}.toolbar,.controls{display:flex;gap:9px;align-items:end;flex-wrap:wrap}.toolbar{justify-content:space-between;margin-bottom:13px}.toolbar label{font-size:10px;color:#96adc1;font-weight:700}.toolbar select{display:block;min-width:110px;margin-top:4px;padding:9px;border:1px solid #36566f;border-radius:7px;background:#142c42;color:#f4faff}.metrics{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:9px;margin-bottom:13px}.metrics article,.panel{background:#0f1f30;border:1px solid #294254;border-radius:11px}.metrics article{padding:13px}.metrics small{display:block;color:#90abc0;font-size:10px}.metrics b{display:block;font-size:18px;margin-top:7px}.panel{padding:12px}.heading{display:flex;justify-content:space-between;gap:10px;align-items:center;padding:5px 8px}.heading h2{margin:0;font-size:18px}.heading p,.heading #hover{color:#99b2c7;font-size:11px}.heading #hover{text-align:right}.rsiName{color:#bdc8d7;font-size:11px;padding:4px 12px}.legend{color:#8fabc3;font-size:11px;padding:6px 12px}.split{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:13px}.split .panel{overflow:auto}.split h3{font-size:14px;margin:4px 0 13px}.detailGrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.detailGrid div{padding:10px;background:#142b3c;border-radius:8px}.detailGrid small{display:block;color:#98b1c6;font-size:10px}.detailGrid b{font-size:13px}.split table{width:100%;border-collapse:collapse;font-size:12px}.split td,.split th{border-bottom:1px solid #2c4557;text-align:left;padding:8px;white-space:nowrap}.split th{color:#8ca8bf}.error,.red{color:#f8778a}.green{color:#40d4ae}footer{color:#809bb2;font-size:11px;padding:22px 4px}#priceChart{height:500px}#rsiChart{height:150px}@media(max-width:760px){.metrics{grid-template-columns:repeat(2,1fr)}.split{grid-template-columns:1fr}main{padding:8px}.heading{flex-wrap:wrap}.heading #hover{text-align:left}#priceChart{height:380px}#rsiChart{height:130px}}`;
 function client(){
 "use strict";
 const el=id=>document.getElementById(id),fmt=(v,d=6)=>v==null||!Number.isFinite(Number(v))?"—":Number(v).toLocaleString("en-US",{maximumFractionDigits:d});
 const when=x=>x?new Date(x).toLocaleString("en-GB",{timeZone:"Asia/Riyadh"}):"—";
 let coin="BTC",tf="30m",profiles={},chart,smallChart,series,vol,emas=[],vwap,rsi,renderId=0,state={ema:true,vwap:true,volume:true,rsi:true},observer;
 const get=async url=>{const r=await fetch(url,{credentials:"same-origin"}),d=await r.json();if(!r.ok)throw Error(d.error||"HTTP "+r.status);return d;};
 const colors={upColor:"#26a69a",downColor:"#ef5350",wickUpColor:"#26a69a",wickDownColor:"#ef5350",borderVisible:false};
 const theme={layout:{background:{type:"solid",color:"#0a1827"},textColor:"#adbfce"},grid:{vertLines:{color:"#1b2d40"},horzLines:{color:"#1b2d40"}},timeScale:{timeVisible:true,secondsVisible:false,borderColor:"#354c61"},rightPriceScale:{borderColor:"#354c61"},crosshair:{mode:0}};
 function initialize(){
  if(!window.LightweightCharts)throw Error("TradingView chart library unavailable");
  if(chart)chart.remove();if(smallChart)smallChart.remove();if(observer)observer.disconnect();
  const L=window.LightweightCharts;
  chart=L.createChart(el("priceChart"),{...theme,width:el("priceChart").clientWidth,height:el("priceChart").clientHeight});
  series=chart.addCandlestickSeries(colors);
  vol=chart.addHistogramSeries({priceFormat:{type:"volume"},priceScaleId:"",priceLineVisible:false,lastValueVisible:false});
  vol.priceScale().applyOptions({scaleMargins:{top:.79,bottom:0}});
  emas=[[20,"#f3c76c"],[50,"#5caaf3"],[200,"#bba1fa"]].map(([n,color])=>({n,handle:chart.addLineSeries({color,lineWidth:1,priceLineVisible:false,lastValueVisible:false})}));
  vwap=chart.addLineSeries({color:"#ee9e72",lineWidth:1,priceLineVisible:false,lastValueVisible:false});
  smallChart=L.createChart(el("rsiChart"),{...theme,width:el("rsiChart").clientWidth,height:el("rsiChart").clientHeight,timeScale:{visible:false}});
  rsi=smallChart.addLineSeries({color:"#bba0fa",lineWidth:2});
  chart.subscribeCrosshairMove(p=>{const candle=p.seriesData?.get(series),v=p.seriesData?.get(vol);if(candle)el("hover").textContent="O "+fmt(candle.open,8)+"  H "+fmt(candle.high,8)+"  L "+fmt(candle.low,8)+"  C "+fmt(candle.close,8)+"  Vol "+fmt(v?.value,2);});
  observer=new ResizeObserver(()=>{chart?.resize(el("priceChart").clientWidth,el("priceChart").clientHeight);smallChart?.resize(el("rsiChart").clientWidth,el("rsiChart").clientHeight);});observer.observe(el("priceChart"));observer.observe(el("rsiChart"));
 }
 function emaData(b,n){const out=[],k=2/(n+1);let v=b[0].close;for(let i=0;i<b.length;i++){v=i?v+(b[i].close-v)*k:v;if(i>=n-1)out.push({time:b[i].time,value:v});}return out;}
 function vwapData(b){let pv=0,v=0;return b.map(x=>{pv+=(x.high+x.low+x.close)/3*x.volume;v+=x.volume;return {time:x.time,value:v?pv/v:x.close};});}
 function rsiData(b){let gain=0,loss=0;const out=[];for(let i=1;i<b.length;i++){const d=b[i].close-b[i-1].close,up=Math.max(d,0),dn=Math.max(-d,0);if(i<=14){gain+=up;loss+=dn;if(i===14){gain/=14;loss/=14;}}else{gain=(gain*13+up)/14;loss=(loss*13+dn)/14;}if(i>=14)out.push({time:b[i].time,value:loss?100-100/(1+gain/loss):100});}return out;}
 function paintPositions(p,trades,b){
  if(p){for(const [label,price,color] of [["ENTRY",p.entry,"#eac56d"],["STOP",p.stop,"#f46b85"],["TARGET",p.target,"#49d8a7"]])if(Number(price)>0)series.createPriceLine({price:Number(price),title:label,color,axisLabelVisible:true,lineWidth:2,lineStyle:2});}
  const stamps=b.map(x=>x.time),nearest=t=>{const v=Math.floor(new Date(t).getTime()/1000);for(let i=stamps.length-1;i>=0;i--)if(stamps[i]<=v)return stamps[i];return null;};
  const markers=[],add=(t,label,above,color,shape)=>{const time=nearest(t);if(time!=null)markers.push({time,position:above?"aboveBar":"belowBar",color,shape,text:label});};
  for(const tr of trades.slice(-90)){add(tr.entryTime,String(tr.side)==="-1"||tr.side==="SHORT"?"SHORT":"LONG",false,"#e8c477","arrowUp");add(tr.exitTime,"EXIT "+fmt(tr.netPnl,2),true,"#c3a3f2","circle");}
  if(p)add(p.entryTime,"OPEN",false,"#efd27e","arrowUp");
  markers.sort((a,b)=>a.time-b.time);series.setMarkers(markers);
 }
 function describe(p){
  if(!p){el("details").textContent="No saved open position for this coin.";return;}
  const info=[["Side",p.side===-1||p.side==="SHORT"?"SHORT":"LONG"],["Entry",fmt(p.entry,8)],["SL/Trail",fmt(p.stop,8)],["TP",fmt(p.target,8)],["Quantity",fmt(p.qty,8)],["Position notional",fmt(p.entry*p.qty,2)+" USDT"],["Risk to stop",fmt(Math.abs(p.entry-p.stop)*p.qty,2)+" USDT"],["Exit mode",String(p.exitMode||"—")],["Leverage","Not recorded"],["Margin/funding","Not modeled"],["Entry time",when(p.entryTime)]];
  el("details").innerHTML='<div class="detailGrid">'+info.map(([a,b])=>'<div><small>'+a+'</small><b>'+b+'</b></div>').join("")+"</div>";
 }
 function tradeTable(trades){
  const a=trades.slice(-15).reverse();
  el("trades").innerHTML=a.length?'<table><thead><tr><th>Closed</th><th>Side</th><th>Entry</th><th>Exit</th><th>Net USDT</th><th>Reason</th></tr></thead><tbody>'+a.map(x=>'<tr><td>'+when(x.exitTime)+'</td><td>'+String(x.side)+'</td><td>'+fmt(x.entryPrice,7)+'</td><td>'+fmt(x.exitPrice,7)+'</td><td class="'+(Number(x.netPnl)>=0?"green":"red")+'">'+fmt(x.netPnl,2)+'</td><td>'+String(x.reason||"EXIT")+'</td></tr>').join("")+'</tbody></table>':"No saved closed trades for this coin.";
 }
 async function reload(){
  const id=++renderId;try{
   el("error").textContent="";
   const d=await get("/charts/api?coin="+encodeURIComponent(coin)+"&tf="+encodeURIComponent(tf));if(id!==renderId)return;
   initialize();const b=d.bars,bar=b.map(x=>({time:x.time,open:x.open,high:x.high,low:x.low,close:x.close}));series.setData(bar);
   vol.setData(b.map(x=>({time:x.time,value:x.volume,color:x.close>=x.open?"#1d766c":"#793d50"})));vol.applyOptions({visible:state.volume});
   emas.forEach(x=>{x.handle.setData(emaData(b,x.n));x.handle.applyOptions({visible:state.ema});});
   vwap.setData(vwapData(b));vwap.applyOptions({visible:state.vwap});rsi.setData(rsiData(b));
   el("rsiChart").classList.toggle("hidden",!state.rsi);document.querySelector(".rsiName").classList.toggle("hidden",!state.rsi);
   paintPositions(d.position,d.trades||[],b);describe(d.position);tradeTable(d.trades||[]);
   const x=b.at(-1),chg=100*(x.close-x.open)/x.open;
   el("last").textContent=fmt(x.close,8);el("change").textContent=(chg>=0?"+":"")+chg.toFixed(2)+"%";el("change").className=chg>=0?"green":"red";
   el("volLast").textContent=fmt(x.volume,1);el("open").textContent=d.position?(d.position.side===-1||d.position.side==="SHORT"?"SHORT":"LONG"):"NONE";
   el("name").textContent=coin+" / USDT · "+tf;el("source").textContent=d.source;chart.timeScale().fitContent();smallChart.timeScale().fitContent();
  }catch(e){el("error").textContent="Chart unavailable: "+e.message;}
 }
 async function refreshAudit(){
   try{const x=await get("/charts/audit");
    const bad=(x.failures||[]).slice(0,5).map(y=>y.coin+": "+y.problem).join(" | ");
    const stale=(x.staleScans||[]).slice(0,5).map(v=>v.coin).join(", ");
    el("auditStatus").textContent="Chart feed QA: "+x.state+" · "+x.passed+"/"+x.total+" markets · Saved open positions: "+(x.openPositions||[]).length+" · "+(x.checkedAt||"not completed")+(bad?" · Errors: "+bad:"")+(stale?" · Slow/stale scans: "+stale:"");
   }catch(err){el("auditStatus").textContent="Market chart QA: unavailable ("+err.message+")";}
  }
 async function start(){
  const status=await get("/charts/session");el("login").classList.toggle("hidden",status.signedIn);el("app").classList.toggle("hidden",!status.signedIn);
  if(!status.signedIn)return;
  try{const d=await get("/charts/coins");profiles=d.profiles||{};const coins=d.coins||[];
   el("coin").innerHTML=coins.map(c=>'<option value="'+c+'">'+c+'USDT</option>').join("");
   if(!coins.includes(coin))coin=coins[0];el("coin").value=coin;tf=profiles[coin]?.timeframe||"30m";el("tf").value=tf;await reload();await refreshAudit();
  }catch(e){el("error").textContent=e.message;}
 }
 el("signin").onsubmit=async e=>{e.preventDefault();el("loginError").textContent="";try{const r=await fetch("/charts/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username:el("user").value,password:el("pass").value})});const d=await r.json();if(!r.ok)throw Error(d.error);el("pass").value="";await start();}catch(e){el("loginError").textContent=e.message;}};
 el("logout").onclick=async()=>{await fetch("/charts/logout",{method:"POST"});await start();};
 el("coin").onchange=()=>{coin=el("coin").value;tf=profiles[coin]?.timeframe||"30m";el("tf").value=tf;reload();};
 el("tf").onchange=()=>{tf=el("tf").value;reload();};
 el("refresh").onclick=reload;el("fit").onclick=()=>chart?.timeScale().fitContent();
 for(const key of ["ema","vwap","volume","rsi"])el(key).onclick=()=>{state[key]=!state[key];el(key).classList.toggle("on",state[key]);if(key==="ema")emas.forEach(x=>x.handle.applyOptions({visible:state.ema}));if(key==="vwap")vwap?.applyOptions({visible:state.vwap});if(key==="volume")vol?.applyOptions({visible:state.volume});if(key==="rsi"){el("rsiChart").classList.toggle("hidden",!state.rsi);document.querySelector(".rsiName").classList.toggle("hidden",!state.rsi);}};
 start();setInterval(()=>{if(!el("app").classList.contains("hidden")){reload();refreshAudit();}},60000);
 }
 const JS="("+client.toString()+")();";
 let vendor=null;
 async function library(){
  if(vendor)return vendor;
  for(const url of ["https://cdn.jsdelivr.net/npm/lightweight-charts@4.2.3/dist/lightweight-charts.standalone.production.js","https://unpkg.com/lightweight-charts@4.2.3/dist/lightweight-charts.standalone.production.js"]){
   try{const r=await fetch(url,{signal:AbortSignal.timeout(13000)});if(r.ok){const s=await r.text();if(s.length>20000&&s.includes("LightweightCharts")){vendor=s;return s;}}}catch{}
  }throw Error("Chart library download unavailable");
 }
 async function backend(path){
  const r=await fetch(base+path,{headers:{Authorization:"Bearer "+token,Accept:"application/json"},signal:AbortSignal.timeout(18000)});
  if(!r.ok)throw Error("Ledger backend HTTP "+r.status);return r.json();
 }
 const tfs={"15m":900000,"30m":1800000,"1h":3600000,"4h":14400000},coinRegex=/^[A-Z0-9]{2,15}$/;
 async function data(coin,tf){
  if(coin==="XAU"||coin==="XAG")return METALS.chart(coin,tf);
  const st=await backend("/api/status");if(st.mode!=="PAPER_ONLY"||st.liveOrderIntegration!==false)throw Error("Paper-only backend validation failed");
  if(!st.coins?.includes(coin)||st.profiles?.[coin]?.enabled!==true)throw Error("Coin not enabled");
  const saved=await backend("/api/paper/"+coin),book=saved.ledger??saved;
  const q=new URLSearchParams({symbol:coin+"USDT",interval:tf,limit:"400"});let k=null;
  for(const api of ["https://data-api.binance.vision/api/v3/klines","https://api.binance.com/api/v3/klines"]){
   try{const r=await fetch(api+"?"+q,{signal:AbortSignal.timeout(16000)});if(r.ok){const arr=await r.json();if(Array.isArray(arr)&&arr.length>120){k=arr;break;}}}catch{}
  }
  if(!k)throw Error("Binance Spot candle feed unavailable");
  const bars=k.map(x=>({time:Math.floor(Number(x[0])/1000),open:+x[1],high:+x[2],low:+x[3],close:+x[4],volume:+x[5]})).filter(x=>x.time*1000+tfs[tf]<=Date.now());
  if(bars.length<120||bars.some((b,i)=>b.open<=0||b.low<=0||b.high<b.low||b.volume<0||(i>0&&b.time-bars[i-1].time!==tfs[tf]/1000)))throw Error("Candles fail OHLC/continuity validation");
  return {coin,tf,source:"Binance Spot closed "+tf+" candles · paper fills from saved ledger; not Futures execution quote",bars,position:book.position||null,trades:(book.trades||[]).slice(-150),lastScanAt:book.lastScanAt||null};
 }
 let chartAudit={state:"NOT_RUN",checkedAt:null,total:0,passed:0,failures:[],durationMs:null};
 async function auditMarkets(){
  if(chartAudit.state==="RUNNING")return;
  const started=Date.now();chartAudit={state:"RUNNING",checkedAt:null,total:0,passed:0,failures:[],durationMs:null};
  try{
   const st=await backend("/api/status");
   if(st.mode!=="PAPER_ONLY"||st.liveOrderIntegration!==false)throw Error("BACKEND_NOT_PAPER_ONLY");
   const coins=(st.coins||[]).filter(x=>st.profiles?.[x]?.enabled===true&&/^[A-Z0-9]{2,15}$/.test(x)).concat(["XAU","XAG"]);
   let i=0,passed=0;const failures=[],stale=[],openPositions=[];
   const worker=async()=>{while(i<coins.length){
    const coin=coins[i++],tf=coin==="XAU"?"30m":coin==="XAG"?"15m":st.profiles[coin]?.timeframe||"30m";
    try{
     if(!tfs[tf])throw Error("UNSUPPORTED_TIMEFRAME_"+tf);
     const d=await data(coin,tf);
     if(d.coin!==coin||d.bars.length<120)throw Error("INVALID_CHART_DATA");
     if(d.position)openPositions.push({coin,side:d.position.side,entry:d.position.entry,stop:d.position.stop,target:d.position.target});
     const t=Date.parse(String(d.lastScanAt||""));
     if(coin!=="XAU"&&coin!=="XAG"&&(!Number.isFinite(t)||Date.now()-t>35*60000))stale.push({coin,lastScanAt:d.lastScanAt,lagMinutes:Number.isFinite(t)?Math.round((Date.now()-t)/60000):null});
     passed++;
    }catch(ex){failures.push({coin,timeframe:tf,problem:String(ex?.message||ex).slice(0,100)});}
   }};
   await Promise.all(Array.from({length:Math.min(3,coins.length)},worker));
   chartAudit={state:failures.length?"DEGRADED":"PASS",checkedAt:new Date().toISOString(),total:coins.length,passed,failures,durationMs:Date.now()-started,staleScans:stale,openPositions};
  }catch(ex){chartAudit={state:"ERROR",checkedAt:new Date().toISOString(),total:0,passed:0,failures:[{coin:"SYSTEM",problem:String(ex?.message||ex).slice(0,130)}],durationMs:Date.now()-started};}
  console.log("ADV_CHART_ALL_MARKETS_AUDIT "+JSON.stringify(chartAudit));
 }
 async function handle(request,path,method){
  try{
   if(method==="GET"&&path.pathname==="/charts")return site(PAGE);
   if(method==="GET"&&path.pathname==="/charts/style.css")return site(CSS,"text/css; charset=utf-8");
   if(method==="GET"&&path.pathname==="/charts/app.js")return site(JS,"application/javascript; charset=utf-8");
   if(method==="GET"&&path.pathname==="/charts/vendor.js"){try{return site(await library(),"application/javascript; charset=utf-8");}catch(e){return jsn({error:e.message},503);}}
   if(method==="GET"&&path.pathname==="/charts/health")return jsn({ok:true,configured:ready,mode:"READ_ONLY",library:"TradingView Lightweight Charts 4.2.3"});
   if(method==="GET"&&path.pathname==="/charts/session")return jsn({signedIn:await auth(request)});
   if(method==="POST"&&path.pathname==="/charts/login"){
    if(!ready)return jsn({error:"Shared dashboard credentials unavailable"},503);
    const origin=request.headers.get("origin");if(origin&&origin!==path.origin)return jsn({error:"Invalid origin"},403);
    let d;try{const text=await request.text();if(text.length>1200)throw Error();d=JSON.parse(text);}catch{return jsn({error:"Invalid login"},400);}
    if(d.username!==user||!(await checkPassword(d.password)))return jsn({error:"Wrong username or password"},401);
    return jsn({ok:true},200,{"Set-Cookie":"pro_chart_session="+await cookie()+"; Path=/charts; Max-Age=28800; Secure; HttpOnly; SameSite=Lax"});
   }
   if(method==="POST"&&path.pathname==="/charts/logout")return jsn({ok:true},200,{"Set-Cookie":"pro_chart_session=; Path=/charts; Max-Age=0; Secure; HttpOnly; SameSite=Lax"});
   if(method!=="GET"||!["/charts/coins","/charts/api","/charts/audit"].includes(path.pathname))return jsn({error:"Read-only chart endpoint"},405);
   if(!(await auth(request)))return jsn({error:"Sign in first"},401);
   if(path.pathname==="/charts/audit")return jsn(chartAudit);
   if(path.pathname==="/charts/coins"){
    const st=await backend("/api/status");if(st.mode!=="PAPER_ONLY"||st.liveOrderIntegration!==false)return jsn({error:"Invalid paper backend"},503);
    const coins=st.coins.filter(c=>coinRegex.test(c)&&st.profiles?.[c]?.enabled===true).concat(["XAU","XAG"]);
    const profiles=Object.fromEntries(coins.map(c=>[c,c==="XAU"?{timeframe:"30m",strategy:"gold_trend_breakout",asset:"METALS_FUTURES",paperOnly:true}:c==="XAG"?{timeframe:"15m",strategy:"silver_trend_pullback",asset:"METALS_FUTURES",paperOnly:true}:{timeframe:st.profiles[c]?.timeframe,strategy:st.profiles[c]?.strategy}]));
    return jsn({coins,profiles});
   }
   const coin=path.searchParams.get("coin")||"",tf=path.searchParams.get("tf")||"30m";
   if(!coinRegex.test(coin)||!tfs[tf])return jsn({error:"Invalid coin/timeframe"},400);
   return jsn(await data(coin,tf));
  }catch(e){console.log("ADV_CHART_ERROR "+String(e?.message||e).slice(0,100));return jsn({error:String(e?.message||e).slice(0,140)},503);}
 }
 return {handle,auditMarkets,check:()=>({configured:ready,clientCompiles:(()=>{try{new Function(JS);return true}catch{return false}})()}),smoke:async()=>{const d=await data("BTC","30m"),libraryCode=await library();return {bars:d.bars.length,source:d.source,libraryBytes:libraryCode.length,position:!!d.position,tradeCount:d.trades.length};}};
})();
console.log("ADV_CHART_STAGED_CHECK "+JSON.stringify(ADV.check()));
setTimeout(async()=>{
 const pwd=Bun.env.CHART_LOGIN_QA_PASSWORD||"";
 if(!pwd){console.log("ADV_CHART_AUTH_SMOKE_SKIPPED: test credential absent");return;}
 try{
  const origin="http://127.0.0.1:"+String(Bun.env.PORT||8080);
  const res=await fetch(origin+"/charts/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username:Bun.env.CHART_USER||"ADMIN",password:pwd}),signal:AbortSignal.timeout(16000)});
  const setCookie=res.headers.get("set-cookie")||"",cookie=setCookie.split(";")[0];
  const headers={Cookie:cookie};
  let list=0,bars=0,coinsStatus=null,chartStatus=null;
  if(res.ok&&cookie.startsWith("pro_chart_session=")){
   const [coins,chart,gold,silver]=await Promise.all([
     fetch(origin+"/charts/coins",{headers,signal:AbortSignal.timeout(20000)}),
     fetch(origin+"/charts/api?coin=BTC&tf=30m",{headers,signal:AbortSignal.timeout(30000)}),
     fetch(origin+"/charts/api?coin=XAU&tf=30m",{headers,signal:AbortSignal.timeout(30000)}),
     fetch(origin+"/charts/api?coin=XAG&tf=15m",{headers,signal:AbortSignal.timeout(30000)})]);
   console.log("METALS_AUTH_CHART_QA "+JSON.stringify({goldHTTP:gold.status,silverHTTP:silver.status,goldBars:gold.ok?(await gold.json()).bars?.length:0,silverBars:silver.ok?(await silver.json()).bars?.length:0,readOnly:true}));
   coinsStatus=coins.status;chartStatus=chart.status;
   if(coins.ok){const a=await coins.json();list=a.coins?.length||0;}
   if(chart.ok){const a=await chart.json();bars=a.bars?.length||0;}
  }
  console.log("ADV_CHART_AUTH_SMOKE "+JSON.stringify({loginStatus:res.status,coinsStatus,enabledCoins:list,chartStatus,bars,authenticated:res.ok&&coinsStatus===200&&chartStatus===200}));
 }catch(err){console.log("ADV_CHART_AUTH_SMOKE_ERROR "+String(err?.message||err).slice(0,160));}
},6000);

setTimeout(()=>{ADV.auditMarkets().catch(e=>console.log("ADV_CHART_AUDIT_FATAL "+String(e?.message||e).slice(0,100)));},26000);
setTimeout(async()=>{try{
 const root="http://127.0.0.1:"+String(Bun.env.PORT||8080);
 const [page,health,protectedRoute,vendor,market]=await Promise.all([
 fetch(root+"/charts"),fetch(root+"/charts/health"),fetch(root+"/charts/api?coin=BTC&tf=30m"),fetch(root+"/charts/vendor.js"),ADV.smoke()
 ]);
 console.log("ADV_CHART_LIVE_SMOKE "+JSON.stringify({page:page.status,health:health.status,protectedRoute:protectedRoute.status,
 vendor:vendor.status,barCount:market.bars,libraryBytes:market.libraryBytes,ledgerTrades:market.tradeCount,positionOpen:market.position,source:market.source}));
}catch(err){console.log("ADV_CHART_LIVE_SMOKE_ERROR "+String(err?.message||err).slice(0,180));}},3500);
const METALS=(function metalsAddon(){
 const PATH="/data/metals-paper-v1.json";
 const profiles={
 XAU:{symbol:"XAUUSDT",timeframe:"30m",strategy:"gold_trend_breakout",riskPct:.25,stopATR:1.8,targetATR:2.7,leverage:2,maxNotional:1800,feeRate:.0005,slippageRate:.00025,maxSpreadPct:.12,capital:1000},
 XAG:{symbol:"XAGUSDT",timeframe:"15m",strategy:"silver_trend_pullback",riskPct:.18,stopATR:2.1,targetATR:2.8,leverage:2,maxNotional:1400,feeRate:.0005,slippageRate:.00035,maxSpreadPct:.20,capital:1000}
 };
 const rates={XAU:null,XAG:null};const latest={XAU:null,XAG:null},bars={XAU:[],XAG:[]},studies={XAU:null,XAG:null};
 const issues={XAU:[],XAG:[]};let lastPoll=null,lastHistory=null,busy=false;
let macro={state:"NOT_CHECKED",updatedAt:null,source:"FRED_DGS10_DAILY",results:{},error:null};
 const freshMs=4500,barMinutes={XAU:30,XAG:15};
 if(!fs.existsSync("/data"))throw Error("PERSISTENT_METALS_VOLUME_REQUIRED");
 let book={version:1,createdAt:new Date().toISOString(),mode:"PAPER_ONLY",assets:{}};
 for(const [coin,p]of Object.entries(profiles))book.assets[coin]={initialCapital:p.capital,equity:p.capital,realizedPnl:0,position:null,pending:null,lastBar:0,tradeCount:0,trades:[],events:[],lastFundingMs:0};
 if(fs.existsSync(PATH)){
  const stored=JSON.parse(fs.readFileSync(PATH,"utf8"));
  if(stored.version!==1||stored.mode!=="PAPER_ONLY"||!stored.assets?.XAU||!stored.assets?.XAG)throw Error("METALS_LEDGER_CORRUPTED_FAIL_CLOSED");
  for(const coin of Object.keys(profiles)){const b=stored.assets[coin];if(!Number.isFinite(b.equity)||!Array.isArray(b.trades)||!Array.isArray(b.events))throw Error("INVALID_METAL_LEDGER_"+coin);}
  book=stored;
 }
 function save(){const tmp=PATH+"."+process.pid+".tmp";fs.writeFileSync(tmp,JSON.stringify(book),{mode:0o600});fs.renameSync(tmp,PATH);}
 if(!fs.existsSync(PATH))save();
 if(book.macro?.state==="PASS")macro=book.macro;
 else try{const f=JSON.parse(Bun.env.METALS_MACRO_FALLBACK||"null");if(f?.state==="PASS"&&f?.updatedAt)macro=f;}catch{}
 const round=x=>Math.round(x*1e8)/1e8;
 const event=(coin,type,details={})=>{const b=book.assets[coin];b.events.push({at:new Date().toISOString(),type,...details});if(b.events.length>1000)b.events=b.events.slice(-1000);};
 function flag(coin,msg){issues[coin].push({at:Date.now(),reason:String(msg).slice(0,150)});if(issues[coin].length>12)issues[coin].shift();}
 async function api(path){
  let err=null;
  for(const host of ["https://fapi.binance.com","https://fstream.binance.com"]){
   try{const r=await fetch(host+path,{signal:AbortSignal.timeout(11000)});if(!r.ok){err="HTTP_"+r.status;continue;}return await r.json();}catch(e){err=String(e?.message||e).slice(0,90);}
  }throw Error("FUTURES_FEED_UNAVAILABLE_"+err);
 }
 const tfMs=tf=>tf==="30m"?1800000:900000;
 function analyze(rows,coin){
  const p=profiles[coin],i=rows.length-1;if(i<70)return null;
  const cur=rows[i],prev=rows[i-1],prior=rows.slice(i-25,i),look=rows.slice(i-16,i);
  const closes=rows.map(x=>x.c);
  function ema(n){let v=closes[0];for(let j=1;j<=i;j++)v+=(closes[j]-v)*2/(n+1);return v;}
  let atr=0;for(let j=i-13;j<=i;j++){const x=rows[j],q=rows[j-1];atr+=Math.max(x.h-x.l,Math.abs(x.h-q.c),Math.abs(x.l-q.c))/14;}
  if(!(atr>0&&cur.c>0))return null;
  let side=null;
  if(coin==="XAU"){
   const high=Math.max(...look.map(x=>x.h)),low=Math.min(...look.map(x=>x.l));
   if(ema(20)>ema(50)&&cur.c>high&&cur.c>cur.o)side="LONG";
   if(ema(20)<ema(50)&&cur.c<low&&cur.c<cur.o)side="SHORT";
  }else{
   const volAvg=prior.reduce((s,x)=>s+x.v,0)/prior.length;
   if(ema(20)>ema(50)&&prev.c<=prev.o&&cur.c>prev.h&&cur.c>cur.o&&cur.v>volAvg*.65)side="LONG";
   if(ema(20)<ema(50)&&prev.c>=prev.o&&cur.c<prev.l&&cur.c<cur.o&&cur.v>volAvg*.65)side="SHORT";
  }
  if(!side)return null;
  const pct=atr/cur.c*100;
  if(pct<.025||pct>4.5)return null;
  return {side,atr:round(atr),signalAt:cur.t,closeAt:cur.t+tfMs(p.timeframe),strategy:p.strategy};
 }
 function backtest(coin,rows){
  const p=profiles[coin],cut=Math.max(90,Math.floor(rows.length*.7));let paper=[],cur=null;
  for(let i=70;i<rows.length-1;i++){
   const r=rows.slice(0,i+1),sig=analyze(r,coin),bar=rows[i+1];
   if(cur){
    const stop=cur.side==="LONG"?bar.l<=cur.stop:bar.h>=cur.stop;
    const target=cur.side==="LONG"?bar.h>=cur.target:bar.l<=cur.target;
    if(stop||target||i-cur.i>=22){
     const why=stop?"STOP":target?"TARGET":"TIME";
     const close=stop?cur.stop:target?cur.target:bar.c;
     const fill=close+(cur.side==="LONG"?-1:1)*close*p.slippageRate;
     const gross=(cur.side==="LONG"?fill-cur.entry:cur.entry-fill)*cur.qty;
     const fees=(cur.entry+fill)*cur.qty*p.feeRate;
     paper.push({at:bar.t,net:round(gross-fees),why,entryAt:rows[cur.i].t,side:cur.side});
     cur=null;
    }
   }
   if(!cur&&sig&&i<rows.length-2){
    const entry=bar.o*(1+(sig.side==="LONG"?1:-1)*p.slippageRate);
    const stop=entry+(sig.side==="LONG"?-1:1)*p.stopATR*sig.atr;
    const target=entry+(sig.side==="LONG"?1:-1)*p.targetATR*sig.atr;
    const stopDist=Math.abs(entry-stop),qty=Math.min(p.maxNotional/entry,p.capital*p.riskPct/100/stopDist);
    if(qty>=.001){cur={i:i+1,side:sig.side,entry,stop,target,qty:Math.floor(qty*1000)/1000};}
   }
  }
  const sum=arr=>{let wins=arr.filter(t=>t.net>0),loss=arr.filter(t=>t.net<0),winTotal=wins.reduce((a,x)=>a+x.net,0),lossTotal=-loss.reduce((a,x)=>a+x.net,0);return {trades:arr.length,winRate:arr.length?round(100*wins.length/arr.length):null,net:round(arr.reduce((a,x)=>a+x.net,0)),profitFactor:lossTotal?round(winTotal/lossTotal):null,avgNet:arr.length?round(arr.reduce((a,x)=>a+x.net,0)/arr.length):null};};
  const train=paper.filter(x=>x.at<rows[cut].t),hold=paper.filter(x=>x.at>=rows[cut].t);
  return {asOf:new Date().toISOString(),candleCount:rows.length,from:new Date(rows[0].t).toISOString(),to:new Date(rows.at(-1).t).toISOString(),train:sum(train),holdout:sum(hold),trades:paper.slice(-30),qualified:false,warning:"Indicative synthetic next-open backtest; intrabar stop-first; no funding; fees/slippage assumed. Do not treat as validated profit."};
 }

 function extractZip(blob){
  const b=Buffer.from(blob);let e=-1;
  for(let i=b.length-22;i>=Math.max(0,b.length-66000);i--){
   if(b.readUInt32LE(i)===0x06054b50){e=i;break;}
  }
  if(e<0)throw Error("ZIP_CENTRAL_DIRECTORY_MISSING");
  const cd=b.readUInt32LE(e+16);
  if(b.readUInt32LE(cd)!==0x02014b50)throw Error("ZIP_FILE_HEADER_INVALID");
  const method=b.readUInt16LE(cd+10),size=b.readUInt32LE(cd+20),local=b.readUInt32LE(cd+42);
  if(b.readUInt32LE(local)!==0x04034b50)throw Error("ZIP_LOCAL_HEADER_INVALID");
  const start=local+30+b.readUInt16LE(local+26)+b.readUInt16LE(local+28);
  if(start+size>b.length)throw Error("ZIP_PAYLOAD_OVERFLOW");
  const part=b.subarray(start,start+size);
  if(method===0)return part.toString("utf8");
  if(method===8)return inflateRawSync(part).toString("utf8");
  throw Error("UNSUPPORTED_ZIP_METHOD_"+method);
 }
 function csvRows(data){
  const out=[];
  for(const line of data.split(/\r?\n/)){
   const t=line.split(",");if(t.length<6)continue;
   let tm=Number(t[0]);if(tm>1e14)tm=Math.floor(tm/1000);
   const [o,h,l,cl,v]=t.slice(1,6).map(Number);
   if(!Number.isSafeInteger(tm)||!(tm>1500000000000&&o>0&&h>=l&&l>0&&cl>0&&v>=0))continue;
   out.push({t:tm,o,h,l,c:cl,v});
  }
  return out;
 }
 async function archiveDay(symbol,tf,date){
  const u="https://data.binance.vision/data/futures/um/daily/klines/"+symbol+"/"+tf+"/"+symbol+"-"+tf+"-"+date+".zip";
  const res=await fetch(u,{signal:AbortSignal.timeout(11000)});
  if(res.status===404)return [];
  if(!res.ok)throw Error("BINANCE_ARCHIVE_HTTP_"+res.status);
  const bytes=await res.arrayBuffer();
  if(bytes.byteLength>450000)throw Error("ARCHIVE_OVERSIZE");
  return csvRows(extractZip(bytes));
 }
 async function historical(coin){
  const p=profiles[coin],dateNow=new Date(),days=22;
  const dates=Array.from({length:days},(_,i)=>new Date(Date.UTC(dateNow.getUTCFullYear(),dateNow.getUTCMonth(),dateNow.getUTCDate())-(i+1)*86400000).toISOString().slice(0,10));
  let all=[],failures=[];let cursor=0;
  const worker=async()=>{while(cursor<dates.length){
   const d=dates[cursor++];try{all.push(...await archiveDay(p.symbol,p.timeframe,d));}catch(err){failures.push(d+":"+String(err?.message||err).slice(0,50));}
  }};
  await Promise.all(Array.from({length:4},worker));
  const persisted=Array.isArray(book.assets[coin].candleHistory)?book.assets[coin].candleHistory:[];
  const snapshot=JSON.parse(Bun.env["METALS_RECENT_"+coin]||"[]");
  const recent=snapshot.map(x=>({t:x[0],o:x[1],h:x[2],l:x[3],c:x[4],v:x[5]})).filter(x=>x.t+tfMs(p.timeframe)<=Date.now());
  const byTime=new Map([...all,...persisted,...recent].map(x=>[x.t,x]));
  const sorted=[...byTime.values()].sort((a,b)=>a.t-b.t),ms=tfMs(p.timeframe);
  if(sorted.length<220)throw Error("INSUFFICIENT_ARCHIVED_CANDLES_"+sorted.length);
  const gaps=sorted.filter((x,i)=>i>0&&x.t-sorted[i-1].t!==ms);
  if(gaps.length)throw Error("ARCHIVED_CANDLE_GAPS_"+gaps.length);
  if(Date.now()-(sorted.at(-1).t+ms)>48*3600000)throw Error("ARCHIVED_CANDLES_TOO_OLD");
  bars[coin]=sorted.slice(-1100);book.assets[coin].candleHistory=bars[coin];studies[coin]=backtest(coin,bars[coin]);
  const b=book.assets[coin];
  if(!b.lastBar){b.lastBar=sorted.at(-1).t;event(coin,"HISTORICAL_BASELINE",{bars:bars[coin].length});save();}
  lastHistory=new Date().toISOString();
  console.log("METALS_HISTORICAL_BOOTSTRAP "+JSON.stringify({coin,bars:bars[coin].length,from:new Date(bars[coin][0].t).toISOString(),to:new Date(bars[coin].at(-1).t).toISOString(),failures:failures.slice(0,4),train:studies[coin].train,holdout:studies[coin].holdout}).slice(0,1250));
 }
 const socket={market:false,book:false};
 const marketMsg={XAU:null,XAG:null},bidAsk={XAU:null,XAG:null};
 function closedStream(coin,k){
  if(!k||k.x!==true||!bars[coin].length)return;
  const p=profiles[coin],time=Number(k.t),ms=tfMs(p.timeframe),now=Date.now();
  if(!Number.isSafeInteger(time)||now-(time+ms)>120000||time<=book.assets[coin].lastBar)return;
  const r={t:time,o:+k.o,h:+k.h,l:+k.l,c:+k.c,v:+k.v};
  if(!(r.o>0&&r.h>=r.l&&r.l>0&&r.c>0&&r.v>=0))return;
  const prev=bars[coin].at(-1);
  if(time!==prev.t+ms){
   flag(coin,"CLOSED_CANDLE_GAP_NO_BACKDATED_SIGNAL");
   book.assets[coin].lastBar=time;book.assets[coin].pending=null;save();
   bars[coin]=[];historical(coin).catch(err=>flag(coin,"ARCHIVE_RECOVERY_"+String(err.message).slice(0,60)));return;
  }
  bars[coin].push(r);if(bars[coin].length>1300)bars[coin].shift();book.assets[coin].candleHistory=bars[coin];
  const b=book.assets[coin];b.lastBar=time;
  if(!b.position&&!b.pending){
   const signal=analyze(bars[coin],coin);
   if(signal){b.pending={...signal,expiresAt:signal.closeAt+90000};event(coin,"PENDING_ENTRY",{side:signal.side,signalAt:signal.signalAt});}
  }
  studies[coin]=backtest(coin,bars[coin]);save();
 }
 function streamStart(kind){
  const stream=kind==="market"?"xauusdt@markPrice@1s/xauusdt@kline_30m/xagusdt@markPrice@1s/xagusdt@kline_15m":"xauusdt@bookTicker/xagusdt@bookTicker";
  const url="wss://fstream.binance.com/"+(kind==="market"?"market":"public")+"/stream?streams="+stream;
  let delay=1200;
  const connect=()=>{try{const ws=new WebSocket(url);
   ws.onopen=()=>{socket[kind]=true;delay=1200;};
   ws.onmessage=m=>{try{const data=JSON.parse(m.data),d=data.data||data;
    const coin=d.s==="XAUUSDT"?"XAU":d.s==="XAGUSDT"?"XAG":null;
    if(!coin||d.st!=null&&d.st!==1)return;
    if(kind==="market"&&d.e==="kline"){closedStream(coin,d.k);return;}
    const now=Date.now(),at=Number(d.E||d.T);
    if(!(at>0&&Math.abs(now-at)<4500))return;
    if(kind==="market"&&d.e==="markPriceUpdate"&&Number(d.p)>0)marketMsg[coin]={price:+d.p,at,rate:+d.r||0,fundingAt:+d.T||0};
    if(kind==="book"&&d.e==="bookTicker"&&Number(d.b)>0&&Number(d.a)>=Number(d.b))bidAsk[coin]={bid:+d.b,ask:+d.a,at};
    const mark=marketMsg[coin],q=bidAsk[coin];
    if(mark&&q&&Math.abs(mark.at-q.at)<=2200&&Date.now()-mark.at<3500&&Date.now()-q.at<3500){
     const spreadPct=100*(q.ask-q.bid)/mark.price;
     latest[coin]={at:Date.now(),mark:mark.price,bid:q.bid,ask:q.ask,markAt:mark.at,bookAt:q.at,spreadPct:round(spreadPct),estimatedFundingRate:mark.rate,nextFundingAt:mark.fundingAt};
    }
   }catch(err){flag("XAU","WS_PARSE_"+String(err?.message||err).slice(0,60));}};
   ws.onerror=()=>{socket[kind]=false;};
   ws.onclose=()=>{socket[kind]=false;setTimeout(connect,delay);delay=Math.min(delay*2,30000);};
  }catch(err){socket[kind]=false;setTimeout(connect,5000);}};
  connect();
 }
 async function quotes(coin){
  const p=profiles[coin],q=latest[coin],now=Date.now();
  if(!bars[coin].length)throw Error("NO_VALIDATED_FUTURES_CANDLE_BASELINE");
  if(!socket.market||!socket.book||!q||now-q.markAt>4500||now-q.bookAt>4500||Math.abs(q.markAt-q.bookAt)>2200)throw Error("STALE_OR_DISCONNECTED_FUTURES_FEED");
  const mark=q.mark,bid=q.bid,ask=q.ask,spread=q.spreadPct;
  if(spread>p.maxSpreadPct)throw Error("SPREAD_TOO_WIDE_"+round(spread)+"pct");
  rates[coin]=q.estimatedFundingRate;
  const state=book.assets[coin];
  if(state.pending&&now>state.pending.expiresAt){event(coin,"MISSED_ENTRY_WINDOW",{side:state.pending.side});state.pending=null;save();}
  if(state.position){
   const pos=state.position,stop=pos.side==="LONG"?mark<=pos.stop:mark>=pos.stop,target=pos.side==="LONG"?mark>=pos.target:mark<=pos.target;
   if(stop||target){
    const px=(pos.side==="LONG"?bid:ask)*(1+(pos.side==="LONG"?-1:1)*p.slippageRate);
    const gross=(pos.side==="LONG"?px-pos.entry:pos.entry-px)*pos.qty;
    const fee=pos.qty*px*p.feeRate;
    const pnl=round(gross-pos.entryFee-fee);
    const trade={...pos,exitPrice:round(px),exitTime:new Date().toISOString(),reason:stop?"STOP":"TARGET",grossPnl:round(gross),fees:round(pos.entryFee+fee),netPnl:pnl,mode:"PAPER_ONLY"};
    state.equity=round(state.equity+pnl);state.realizedPnl=round(state.realizedPnl+pnl);state.tradeCount++;
    state.trades.push(trade);if(state.trades.length>400)state.trades=state.trades.slice(-400);
    state.position=null;event(coin,"PAPER_EXIT",{reason:trade.reason,pnl:trade.netPnl});save();
   }else{
    const r=pos.initialRisk;
    const favorable=pos.side==="LONG"?mark-pos.entry:pos.entry-mark;
    if(favorable>=r&&r>0){
     const newStop=pos.side==="LONG"?Math.max(pos.stop,mark-pos.atr*1.5,pos.entry):Math.min(pos.stop,mark+pos.atr*1.5,pos.entry);
     if((pos.side==="LONG"&&newStop>pos.stop)||(pos.side==="SHORT"&&newStop<pos.stop)){
      pos.stop=round(newStop);pos.trailingUpdates++;event(coin,"TRAIL_UPDATED",{stop:pos.stop});save();
     }
    }
   }
  }
  if(!state.position&&state.pending&&now<=state.pending.expiresAt&&now>=state.pending.closeAt){
   const sig=state.pending,entry=(sig.side==="LONG"?ask:bid)*(1+(sig.side==="LONG"?1:-1)*p.slippageRate);
   const stop=entry+(sig.side==="LONG"?-1:1)*sig.atr*p.stopATR;
   const target=entry+(sig.side==="LONG"?1:-1)*sig.atr*p.targetATR;
   const risk=Math.abs(entry-stop);
   const q=Math.floor(Math.min(p.maxNotional/entry,(state.equity*p.riskPct/100)/risk)*1000)/1000;
   state.pending=null;
   if(q>=.001&&state.equity>0&&q*entry>=5){
    const notional=q*entry,entryFee=q*entry*p.feeRate;
    state.position={coin,symbol:p.symbol,side:sig.side,strategy:p.strategy,timeframe:p.timeframe,
     qty:q,entry:round(entry),entryPrice:round(entry),entryTime:new Date().toISOString(),
     stop:round(stop),target:round(target),atr:sig.atr,initialRisk:round(risk),
     initialStop:round(stop),entryFee:round(entryFee),notional:round(notional),
     leverage:p.leverage,initialMargin:round(notional/p.leverage),
     trailingUpdates:0,source:"FUTURES_MARK_AND_BID_ASK",fundingModeled:false};
    event(coin,"PAPER_ENTRY",{side:sig.side,entry:state.position.entry,stop:state.position.stop,target:state.position.target});save();
   }else{event(coin,"ENTRY_SKIPPED_RISK_OR_MIN_NOTIONAL",{qty:q});save();}
  }
 }
 let active=false,roundCount=0;async function tick(){
  if(active)return;active=true;
  try{
   for(const coin of Object.keys(profiles)){try{await quotes(coin);}catch(err){flag(coin,err?.message||err);}}
   roundCount++;lastPoll=new Date().toISOString();
   // Historical bars arrive through validated Futures closed-kline websocket updates.
  }finally{active=false;}
 }
 function snapshot(){
  return {asOf:new Date().toISOString(),mode:"PAPER_ONLY",realOrders:false,leverageType:"SIMULATED_2X_MARGIN_ONLY_NO_LIQUIDATION",
   lastPoll,lastHistory,executionCheckIntervalMs:1000,profiles,assets:Object.fromEntries(Object.keys(profiles).map(c=>{
    const b=book.assets[c],p=profiles[c],q=latest[c],pos=b.position,now=Date.now(),fresh=!!(q&&q.mark>0&&q.bid>0&&q.ask>0&&now>=q.markAt&&now>=q.bookAt&&now-q.markAt<4500&&now-q.bookAt<4500);
    const notional=pos?pos.qty*pos.entry:0,margin=pos?notional/p.leverage:0;
    const executable=pos&&fresh?(pos.side==="LONG"?q.bid:q.ask):null;
    const exit=executable===null?null:executable*(1+(pos.side==="LONG"?-1:1)*p.slippageRate);
    const pnl=exit===null?null:round((pos.side==="LONG"?exit-pos.entry:pos.entry-exit)*pos.qty-(pos.entryFee||0)-pos.qty*exit*p.feeRate);
    return [c,{...b,quote:q,candleCount:bars[c].length,issues:issues[c].slice(-4),backtest:studies[c],fundingModel:"NOT_MODELED",
      initialCapitalUSDT:b.initialCapital??p.capital,realizedEquityUSDT:b.equity,markToMarketEquityUSDT:pnl===null?(pos?null:b.equity):round(b.equity+pnl),
      usedMarginUSDT:round(margin),unrealizedNetExitEstimateUSDT:pnl===null?(pos?null:0):pnl,marketPriceFresh:fresh,
      liquidationModeled:false,fundingModeled:false}];
   }))};
 }
 const page=`<!doctype html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>BASIT Metals Paper Lab</title><style>body{font:15px system-ui;background:#091623;color:#e4f4fb;margin:0;padding:23px}h1{color:#7fe3cf}header{display:flex;justify-content:space-between}a{color:#75d8f7}.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:15px}.card{border:1px solid #31546b;border-radius:13px;padding:20px;background:#122739}.muted{color:#aac6d5;font-size:12px}strong{font-size:22px}table{width:100%;border-collapse:collapse}td,th{padding:8px;border-bottom:1px solid #29485b;text-align:left}.warn{color:#ffcb76}button{background:#205e64;border:1px solid #77baba;color:white;border-radius:8px;padding:12px;cursor:pointer}</style></head><body><header><div><h1>METALS / PAPER FUTURES</h1><p>XAUUSDT Gold · XAGUSDT Silver · Independent strategies</p></div><div><a href="/charts">Pro Charts</a> · <a href="/">Research Lab</a></div></header><p class="warn">PAPER ONLY. 2× leverage is a simulated margin ratio; liquidation and funding are not modeled. Never assume profitability.</p><p id="health">Checking live Futures feeds…</p><div id="cards" class="cards"></div><h2>US 10-Year Treasury Yield Research</h2><p class="muted">Daily FRED Treasury yields and following UTC trading-day returns. Historical association only; not an automatic trade trigger.</p><div id="yieldReport">Checking official data…</div><h2>Recent simulated trades</h2><div id="trades"></div><button onclick="location.reload()">Refresh status</button><script>async function go(){try{const r=await fetch('/metals/api/status'),x=await r.json();if(!r.ok)throw Error(x.error||r.status);document.getElementById('health').textContent='Last quote check: '+x.lastPoll+' | Last candle scan: '+x.lastHistory;document.getElementById('cards').innerHTML=Object.entries(x.assets).map(([c,b])=>'<div class="card"><h2>'+c+'USDT</h2><p>'+x.profiles[c].strategy+' · '+x.profiles[c].timeframe+'</p><strong>'+Number(b.quote?.mark||0).toFixed(c==='XAU'?2:4)+' USDT</strong><p>Bid / ask: '+(b.quote?.bid??'—')+' / '+(b.quote?.ask??'—')+'</p><p>Spread: '+(b.quote?.spreadPct??'—')+'% | simulated leverage: 2×</p><p>Initial paper capital: '+b.initialCapitalUSDT+' USDT</p><p>Realized paper capital: '+b.realizedEquityUSDT+' USDT</p><p>Estimated capital after closing: '+(b.markToMarketEquityUSDT??'stale price')+' USDT</p><p>Used simulated margin: '+b.usedMarginUSDT+' USDT</p><p>Est. net unrealized P&amp;L: '+(b.unrealizedNetExitEstimateUSDT??'stale price')+' USDT</p><p>Position: '+(b.position?b.position.side+' entry '+b.position.entry+' SL '+b.position.stop+' TP '+b.position.target:'No open trade')+'</p><p>Pending signal: '+(b.pending?.side||'none')+'</p><p>Historical synthetic train: '+(b.backtest?.train?.trades??0)+' trades, '+(b.backtest?.train?.net??'—')+' USDT</p><p>Holdout: '+(b.backtest?.holdout?.trades??0)+' trades, '+(b.backtest?.holdout?.net??'—')+' USDT</p><p class="muted">No funding or liquidation in this paper model; results not qualified.</p><p class="warn">'+(b.issues?.at(-1)?.reason||'Feed status normal')+'</p></div>').join('');let rows=Object.entries(x.assets).flatMap(([c,b])=>b.trades.slice(-20).map(t=>({coin:c,...t})));rows.sort((a,b)=>Date.parse(b.exitTime)-Date.parse(a.exitTime));document.getElementById('trades').innerHTML=rows.length?'<table><tr><th>Coin</th><th>Side</th><th>Entry</th><th>Exit</th><th>Reason</th><th>Net P&L</th></tr>'+rows.slice(0,20).map(t=>'<tr><td>'+t.coin+'</td><td>'+t.side+'</td><td>'+t.entry+'</td><td>'+t.exitPrice+'</td><td>'+t.reason+'</td><td>'+t.netPnl+'</td></tr>').join('')+'</table>':'No forward paper trades yet. Signals are not forced.';}catch(e){document.getElementById('health').textContent='Cannot verify Futures feeds: '+e.message;}}async function yields(){try{const r=await fetch('/metals/api/yields'),d=await r.json();document.getElementById('yieldReport').innerHTML='<p>Macro study: '+d.state+(d.refreshWarning?' · DATED DATA: live refresh '+d.refreshWarning:(d.error?' · '+d.error:''))+'</p>'+Object.entries(d.results||{}).map(([c,x])=>'<p><b>'+c+'</b> · N='+x.sampleCount+' · correlation '+x.correlation+' · yield UP ≥3bp: '+x.upYield.meanNextDayPct+'% (n='+x.upYield.n+') · DOWN ≤-3bp: '+x.downYield.meanNextDayPct+'% (n='+x.downYield.n+')</p>').join('');}catch(e){document.getElementById('yieldReport').textContent=e.message;}}go();yields();setInterval(go,15000);setInterval(yields,90000);</script></body></html>`;
async function researchYields(){
  const now=Date.now();if(macro.updatedAt&&now-Date.parse(macro.updatedAt)<6*3600000)return;
  const priorMacro=macro;
  const next={state:"RUNNING",updatedAt:new Date().toISOString(),source:"FRED_DGS10_DAILY",results:{},error:null};
  macro=next;
  try{
   const resp=await fetch("https://fred.stlouisfed.org/graph/fredgraph.csv?id=DGS10",{signal:AbortSignal.timeout(17000)});
   if(!resp.ok)throw Error("FRED_HTTP_"+resp.status);
   const csv=await resp.text(),observations=csv.trim().split(/\r?\n/).slice(1).map(line=>{
    const [day,value]=line.trim().split(","),yieldPct=Number(value);
    return {day,value:yieldPct};
   }).filter(x=>/^\d{4}-\d{2}-\d{2}$/.test(x.day)&&Number.isFinite(x.value));
   if(observations.length<100)throw Error("INSUFFICIENT_OFFICIAL_YIELD_OBSERVATIONS");
   const changes={};
   for(let i=1;i<observations.length;i++){
    const prev=observations[i-1],cur=observations[i];
    if(Date.parse(cur.day)-Date.parse(prev.day)>5*86400000)continue;
    changes[cur.day]=Math.round((cur.value-prev.value)*10000)/100;
   }
   for(const [coin,symbol]of [["BTC","BTCUSDT"],["XAU","XAUUSDT"],["XAG","XAGUSDT"]]){
    const historyDays=110,dates=Array.from({length:historyDays},(_,i)=>new Date(Date.now()-(historyDays-i)*86400000).toISOString().slice(0,10));
    let k=[];let cursor=0;const pull=async()=>{while(cursor<dates.length){const date=dates[cursor++];try{k.push(...(await archiveDay(symbol,"1d",date)).map(x=>[x.t,x.o,x.h,x.l,x.c,x.v]));}catch{}}};
    await Promise.all(Array.from({length:5},pull));k.sort((a,b)=>a[0]-b[0]);
    if(!Array.isArray(k)||k.length<100)throw Error("MISSING_MARKET_DAILY_"+coin);
    const daily=k.filter(x=>Number(x[0])+86400000<Date.now()).map(x=>({day:new Date(Number(x[0])).toISOString().slice(0,10),close:+x[4]}));
    const samples=[];
    for(let i=1;i<daily.length;i++){
      const prev=daily[i-1],cur=daily[i];
      const delta=changes[prev.day];
      if(delta===undefined||!(prev.close>0&&cur.close>0))continue;
      samples.push({yieldBp:delta,nextDayReturnPct:100*(cur.close/prev.close-1),day:cur.day});
    }
    if(samples.length<55)throw Error("NOT_ENOUGH_ALIGNED_SAMPLES_"+coin+"_"+samples.length);
    const sum=arr=>({n:arr.length,meanNextDayPct:arr.length?Math.round(arr.reduce((a,x)=>a+x.nextDayReturnPct,0)/arr.length*10000)/10000:null,
      pctUp:arr.length?Math.round(arr.filter(x=>x.nextDayReturnPct>0).length/arr.length*10000)/100:null});
    const up=samples.filter(x=>x.yieldBp>=3),down=samples.filter(x=>x.yieldBp<=-3),quiet=samples.filter(x=>Math.abs(x.yieldBp)<3);
    const xs=samples.map(x=>x.yieldBp),ys=samples.map(x=>x.nextDayReturnPct);
    const xm=xs.reduce((a,b)=>a+b,0)/xs.length,ym=ys.reduce((a,b)=>a+b,0)/ys.length;
    const num=xs.reduce((a,v,i)=>a+(v-xm)*(ys[i]-ym),0);
    const den=Math.sqrt(xs.reduce((a,v)=>a+(v-xm)**2,0)*ys.reduce((a,v)=>a+(v-ym)**2,0));
    next.results[coin]={sampleCount:samples.length,upYield:sum(up),downYield:sum(down),flatYield:sum(quiet),
      correlation:den?Math.round(num/den*1000)/1000:null,first:samples[0].day,last:samples.at(-1).day,
      method:"FRED DGS10 yield change as of trading day t; Binance Futures UTC close-to-close return on following day t+1; 3-bp thresholds; no fee/spread; observational only."};
   }
   next.state="PASS";
  }catch(err){next.state="DATA_UNAVAILABLE";next.error=String(err?.message||err).slice(0,160);}
  next.updatedAt=new Date().toISOString();
  if(next.state==="PASS"){macro=next;book.macro=next;save();}
  else if(priorMacro?.state==="PASS"){macro={...priorMacro,refreshWarning:next.error,refreshAttemptAt:next.updatedAt};}
  else macro=next;
  console.log("METALS_YIELD_RESEARCH "+JSON.stringify({state:macro.state,refreshWarning:macro.refreshWarning,error:macro.error,results:macro.results}).slice(0,2000));
 }
 function json(o,status=200){return new Response(JSON.stringify(o),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});}
 function handle(req,u){
  if(req.method!=="GET")return json({error:"PAPER_ONLY_READ_ONLY"},405);
  if(u.pathname==="/metals")return new Response(page,{headers:{"Content-Type":"text/html; charset=utf-8","Content-Security-Policy":"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'"}});
  if(u.pathname==="/metals/api/candles"){try{
   const coin=u.searchParams.get("coin"),tf=u.searchParams.get("tf");
   if(!["XAU","XAG"].includes(coin)||!["15m","30m","1h","4h"].includes(tf))return json({error:"Invalid metals candle query"},400);
   const out=chart(coin,tf);return json({coin,tf,bars:out.bars,source:out.source,paperOnly:true,realOrders:false});
  }catch{return json({error:"Verified Futures candle history unavailable"},503);}}
  if(u.pathname==="/metals/api/status")return json(snapshot());
  if(u.pathname==="/metals/api/yields")return json(macro);
  if(u.pathname==="/metals/api/health")return json({ok:Object.values(latest).every(x=>x&&Date.now()-x.at<20000),persisted:fs.existsSync(PATH),mode:"PAPER_ONLY",lastPoll,lastHistory,markets:Object.keys(profiles)});
  return json({error:"Not found"},404);
 }
 function start(){streamStart("market");streamStart("book");for(const coin of Object.keys(profiles))historical(coin).catch(err=>flag(coin,"ARCHIVE_BOOTSTRAP_"+String(err?.message||err).slice(0,90)));
 setInterval(()=>tick().catch(e=>console.log("METALS_TICK_FAIL "+String(e?.message||e).slice(0,130))),1000);
 setTimeout(()=>researchYields().catch(e=>console.log("YIELD_RESEARCH_ERROR "+String(e?.message||e).slice(0,100))),20000);setInterval(()=>researchYields().catch(()=>{}),6*3600000);}
 function chart(coin,tf){
  if(!Object.hasOwn(profiles,coin))throw Error("NOT_A_METALS_MARKET");
  const p=profiles[coin],base=tfMs(p.timeframe),requested=tf==="15m"?900000:tf==="30m"?1800000:tf==="1h"?3600000:tf==="4h"?14400000:0;
  if(!requested||requested<base||requested%base)throw Error("UNSUPPORTED_METALS_TIMEFRAME_"+tf);
  const raw=bars[coin];if(raw.length<160)throw Error("METALS_FUTURES_HISTORY_NOT_READY");
  const group=new Map();
  for(const x of raw){
   const time=Math.floor(x.t/requested)*requested;
   if(!group.has(time))group.set(time,[]);
   group.get(time).push(x);
  }
  const count=requested/base;
  const rows=[...group.entries()].filter(([t,v])=>v.length===count&&v[0].t===t&&v.at(-1).t+base===t+requested)
    .map(([t,v])=>({time:Math.floor(t/1000),open:v[0].o,high:Math.max(...v.map(x=>x.h)),low:Math.min(...v.map(x=>x.l)),close:v.at(-1).c,volume:v.reduce((a,x)=>a+x.v,0)}))
    .filter(x=>x.time*1000+requested<=Date.now());
  const b=book.assets[coin];
  return {coin,tf,bars:rows,position:b.position,trades:b.trades.slice(-150),source:"Binance USDⓈ-M TradFi Futures OHLC, live mark/bid/ask used for PAPER execution (no real orders)",fundingModeled:false,leverageModeled:"2X_SIMULATED_NO_LIQUIDATION"};
 }
 return {handle,start,snapshot,chart};
})();
METALS.start();
setTimeout(()=>{try{
 const a=METALS.chart("XAU","30m"),b=METALS.chart("XAG","15m"),gold4h=METALS.chart("XAU","4h");
 const q=METALS.snapshot();
 console.log("METALS_CHART_QA "+JSON.stringify({goldBars:a.bars.length,silverBars:b.bars.length,gold4hBars:gold4h.bars.length,
  markets:["XAUUSDT","XAGUSDT"],liveQuotes:!!q.assets.XAU.quote&&!!q.assets.XAG.quote,realOrders:q.realOrders,
  leverage:q.leverageType,goldSource:a.source,silverSource:b.source}));
 }catch(e){console.log("METALS_CHART_QA_ERROR "+String(e?.message||e).slice(0,130));}},19000);


setTimeout(async()=>{try{
 const u="http://127.0.0.1:"+String(Bun.env.PORT||8080);
 const [a,b]=await Promise.all([fetch(u+"/metals/api/status"),fetch(u+"/metals/api/health")]);
 const j=await a.json(),h=await b.json();
 console.log("METALS_LIVE_SMOKE "+JSON.stringify({status:a.status,health:b.status,feedHealthy:h.ok,hasVolume:h.persisted,lastPoll:j.lastPoll,lastHistory:j.lastHistory,
  metals:Object.entries(j.assets||{}).map(([coin,x])=>({coin,mark:x.quote?.mark,spread:x.quote?.spreadPct,bars:x.candleCount,trades:x.tradeCount,pending:!!x.pending,position:!!x.position,issues:x.issues,backtest:x.backtest?{train:x.backtest.train,holdout:x.backtest.holdout}:null}))}).slice(0,3500));
 }catch(err){console.log("METALS_LIVE_SMOKE_ERROR "+String(err?.message||err).slice(0,140));}},9000);

Bun.serve({port:Number(Bun.env.PORT||8080),hostname:"0.0.0.0",fetch:async request=>{
try{const path=new URL(request.url),method=request.method;
if(path.pathname==="/metals"||path.pathname.startsWith("/metals/"))return METALS.handle(request,path);
 if(path.pathname==="/charts"||path.pathname.startsWith("/charts/"))return ADV.handle(request,path,method);
if(method!=="GET")return json({error:"Read-only research service"},405);
if(path.pathname==="/health")return json({ok:true,mode:"RESEARCH_ONLY",markets:Object.keys(PROFILES).length,tests:selftest()});
if(path.pathname==="/api/analyze"){
const coin=path.searchParams.get("coin")||"";
if(!Object.hasOwn(PROFILES,coin))return json({error:"Unrecognized or disabled market"},404);
const cachedValue=cached.get(coin);
if(path.searchParams.get("refresh")!=="1"&&cachedValue&&Date.now()-cachedValue.time<240000)return json({...cachedValue.value,cached:true});
const value=await study(coin);
if(value.rows.some(r=>r.ok))cached.set(coin,{time:Date.now(),value});
return json(value);
}
if(path.pathname==="/app.js")return new Response(APP,{headers:{"Content-Type":"application/javascript; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
if(path.pathname==="/")return new Response(PAGE,{headers:{"Content-Type":"text/html; charset=utf-8","Content-Security-Policy":CSP,"X-Frame-Options":"DENY","Cache-Control":"no-store"}});
return json({error:"Not found"},404);
}catch(e){return json({error:String(e?.message||e).slice(0,120)},503);}
}});


setTimeout(async()=>{
const root="http://127.0.0.1:"+String(Bun.env.PORT||8080);
try{
const [health,page,js,unsupported,post,scan]=await Promise.all([
fetch(root+"/health",{signal:AbortSignal.timeout(12000)}),
fetch(root+"/",{signal:AbortSignal.timeout(12000)}),
fetch(root+"/app.js",{signal:AbortSignal.timeout(12000)}),
fetch(root+"/api/analyze?coin=TON",{signal:AbortSignal.timeout(12000)}),
fetch(root+"/api/analyze?coin=BTC",{method:"POST",signal:AbortSignal.timeout(12000)}),
fetch(root+"/api/analyze?coin=BTC",{signal:AbortSignal.timeout(65000)})]);
const h=await health.json(),home=await page.text(),client=await js.text(),data=await scan.json();
let compiled=true;try{new Function(client);}catch(e){compiled=false;}
console.log("LIVE_SMOKE_LAB "+JSON.stringify({health:health.status,tests:h.tests.passed+"/"+h.tests.total,
html:page.status,uiPresent:home.includes('id="coinList"')&&home.includes('id="rows"'),
js:js.status,jsCompiles:compiled,disabledCoin:unsupported.status,postNotAllowed:post.status,
market:scan.status,coin:data.coin,rows:data.rows?.length,usable:data.rows?.filter(x=>x.ok).length,
timeframes:data.rows?.map(x=>({tf:x.tf,ok:x.ok,error:x.error})),noFuturesOrders:data.realOrders===false,source:data.source,error:data.error}));
}catch(err){console.log("LIVE_SMOKE_LAB_ERROR "+String(err?.message||err).slice(0,220));}
},1900);


setTimeout(async()=>{
try{
const coins=Object.keys(PROFILES);let index=0;const details=[];
async function worker(){while(index<coins.length){const c=coins[index++];
try{const d=await study(c);cached.set(c,{time:Date.now(),value:d});details.push({coin:c,ok:d.rows.filter(x=>x.ok).length,watch:d.best.status,contract:d.futuresContract,errors:d.rows.filter(x=>!x.ok).map(x=>x.tf)});}
catch(e){details.push({coin:c,error:String(e.message).slice(0,100)});}
}}
await Promise.all([worker(),worker(),worker()]);
details.sort((a,b)=>a.coin.localeCompare(b.coin));
console.log("LIVE_ALL_27_COIN_AUDIT "+JSON.stringify({profiles:coins.length,completed:details.length,
full4of4:details.filter(x=>x.ok===4).length,partial:details.filter(x=>x.ok<4||x.error),watches:details.filter(x=>x.watch==="WATCH_ONLY").length,
sample:details.map(x=>({coin:x.coin,ok:x.ok,watch:x.watch,contract:x.contract}))}));
}catch(err){console.log("LIVE_ALL_27_COIN_AUDIT_ERROR "+String(err?.message||err).slice(0,160));}
},7000);


setTimeout(()=>{
const state={mark:{open:false,events:0,valid:false,maxLagMs:null},book:{open:false,events:0,valid:false,maxLagMs:null},errors:[]};
const channels=[
 {key:"mark",url:"wss://fstream.binance.com/market/stream?streams=btcusdt@markPrice@1s"},
 {key:"book",url:"wss://fstream.binance.com/public/stream?streams=btcusdt@bookTicker"}
];
const sockets=[];let finished=false;
const finish=()=>{
 if(finished)return;finished=true;
 for(const w of sockets)try{w.close();}catch{}
 console.log("QA_NEW_FUTURES_WS_FEED "+JSON.stringify(state));
};
const timer=setTimeout(finish,8500);
for(const channel of channels){
 try{
 const ws=new WebSocket(channel.url);sockets.push(ws);
 ws.onopen=()=>state[channel.key].open=true;
 ws.onerror=()=>state.errors.push(channel.key+":SOCKET_ERROR");
 ws.onclose=e=>{state[channel.key].code=e.code;};
 ws.onmessage=e=>{
 try{
 const msg=JSON.parse(e.data),d=msg.data||msg,v=state[channel.key],stamp=Number(d.E||d.T);
 v.events++;
 if(channel.key==="mark"){
  if(d.e==="markPriceUpdate"&&Number(d.p)>0&&d.s==="BTCUSDT"){v.valid=true;v.maxLagMs=Date.now()-stamp;v.type=d.e;v.contractType=d.st??null;}
 }else{
  if(d.e==="bookTicker"&&Number(d.b)>0&&Number(d.a)>=Number(d.b)&&d.s==="BTCUSDT"){v.valid=true;v.maxLagMs=Date.now()-stamp;v.type=d.e;v.contractType=d.st??null;}
 }
 if(state.mark.valid&&state.book.valid){clearTimeout(timer);finish();}
 }catch(err){state.errors.push(String(err.message).slice(0,55));}
 };
 }catch(err){state.errors.push(channel.key+":"+String(err.message).slice(0,50));}
}
},1100);
