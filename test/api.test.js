import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";

test("local HTTP app exposes 30 profiles but no live-trading order route",async()=>{
  const dir=await mkdtemp(join(tmpdir(),"basit-lab-api-"));
  process.env.DATA_DIR=dir;process.env.NODE_ENV="development";process.env.PORT="31847";process.env.AUTO_SCAN_INTERVAL_MINUTES="1";
  const {server}=await import("../src/server.js");
  try{
    if(!server.listening)await new Promise(resolve=>server.once("listening",resolve));
    const origin="http://127.0.0.1:31847";
    const health=await (await fetch(origin+"/health")).json();
    assert.equal(health.paperOnly,true);
    assert.equal(health.scanIntervalMinutes,1);
    assert.equal(health.executionModel,"CLOSED_CANDLE_SIGNALS_PLUS_OBSERVED_SPOT_QUOTES");
    assert.equal(health.spotQuoteObserverEnabled,false);
    const root=await fetch(origin+"/");assert.equal(root.status,200);assert.match(await root.text(),/Paper Trading.*Control Center/);
    const css=await fetch(origin+"/style.css");assert.equal(css.status,200);
    const script=await fetch(origin+"/app.js");assert.equal(script.status,200);
    const spotQuotes=await (await fetch(origin+"/api/spot-quotes")).json();
    assert.equal(spotQuotes.canModifyLedgers,false);
    assert.equal(spotQuotes.canCreateTrades,false);
    assert.equal(spotQuotes.enabled,false);
    const leadLag=await (await fetch(origin+"/api/research/leadlag")).json();
    assert.equal(leadLag.liveOrders,false);
    assert.equal(leadLag.paperLedgerWrites,false);
    assert.deepEqual(leadLag.windowsSeconds,[5,10,30]);
    assert.equal(leadLag.signals,0,"no fabricated past signals when observer is disabled");
    const status=await (await fetch(origin+"/api/status")).json();
    assert.equal(status.coins.length,30);assert.equal(status.liveOrderIntegration,false);
    assert.equal(status.strategyHealth.coins.length,30);
    assert.equal(status.marketQuotes.mode,"READ_ONLY_SPOT_BEST_BID_ASK");
    assert.equal(status.marketQuotes.liveOrders,false);
    assert.equal(status.riskRadar.mode,"READ_ONLY_INDEPENDENT_PAPER_RISK_RADAR");
    assert.equal(status.riskRadar.liveOrders,false);
    assert.equal(status.strategyHealth.autoStrategyPromotion,false);
    assert.equal(status.lossDiagnostics.liveOrders,false);
    assert.equal(status.lossDiagnostics.perCoin.BTC.baseline.trades,0);
    const ticker=await (await fetch(origin+"/api/paper/live-ticker")).json();
    assert.equal(ticker.lossDiagnostics.mode,"READ_ONLY_SAVED_PAPER_LOSS_DIAGNOSTICS");
    const patch=await fetch(origin+"/api/coins/BTC",{method:"PATCH",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({timeframe:"1h",strategy:"rsi_reversion",direction:"reverse",exitMode:"atr_trail",trailAtr:2.4,trailActivateR:1.5,enabled:true})});
    assert.equal(patch.status,200);
    assert.equal((await patch.json()).profile.timeframe,"1h");
    const changed=await (await fetch(origin+"/api/status")).json();
    assert.equal(changed.profiles.BTC.timeframe,"1h");
    assert.equal(changed.profiles.BTC.exitMode,"atr_trail");
    assert.equal(changed.profiles.ETH.timeframe,"30m");
    assert.equal(changed.profiles.ETH.exitMode,"fixed");
    const blocked=await fetch(origin+"/api/coins/XAU",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({enabled:true})});
    assert.equal(blocked.status,400);
    const missing=await fetch(origin+"/api/orders/live",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"});
    assert.equal(missing.status,404);
    const invalidResearch=await fetch(origin+"/api/research/compare",{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({coin:"BTC",days:2})});
    assert.equal(invalidResearch.status,400);
    const invalidBatch=await fetch(origin+"/api/research/all",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({days:2,acknowledgePaperOnly:true})});
    assert.equal(invalidBatch.status,400);
    const blockedBatch=await fetch(origin+"/api/paper/scan-all",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"});
    assert.equal(blockedBatch.status,400);
  }finally{await new Promise(resolve=>server.close(resolve));await rm(dir,{recursive:true,force:true});}
});
