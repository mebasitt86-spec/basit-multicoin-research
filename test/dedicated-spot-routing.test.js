import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {shouldObserveSpotCoin,quotePaperPosition} from "../src/dedicated-spot-routing.js";

test("SUI and NIGHT independent quote feeds ignore retired Original enabled settings",()=>{
 const cfg={SUI:{enabled:false},NIGHT:{enabled:false},BTC:{enabled:true},DOGE:{enabled:false}};
 assert.equal(shouldObserveSpotCoin("SUI",cfg,{suiEnabled:true}),true);
 assert.equal(shouldObserveSpotCoin("SUI",{SUI:{enabled:true}},{suiEnabled:false}),false);
 assert.equal(shouldObserveSpotCoin("NIGHT",cfg,{nightEnabled:true}),true);
 assert.equal(shouldObserveSpotCoin("NIGHT",cfg,{nightEnabled:false}),false);
 assert.equal(shouldObserveSpotCoin("BTC",cfg),true);
 assert.equal(shouldObserveSpotCoin("DOGE",cfg),false);
});
test("quote-touch telemetry reads independent positions and never an archived SUI book",()=>{
 const books={SUI:{position:{side:-1,entryTime:10}},NIGHT:{position:{side:1}},
   BTC:{position:{side:1,entryTime:30}}};
 const sui={position:{side:1,entryTime:50}},night={position:null};
 assert.equal(quotePaperPosition("SUI",books,sui,night),sui.position);
 assert.equal(quotePaperPosition("NIGHT",books,sui,night),null);
 assert.equal(quotePaperPosition("BTC",books,sui,night),books.BTC.position);
 assert.equal(quotePaperPosition("SUI",books,null,night),null);
});
test("manual SUI and NIGHT paper scans route before obsolete enabled flag guard",async()=>{
 const code=await readFile(new URL("../src/server.js",import.meta.url),"utf8");
 assert.match(code,/shouldObserveSpotCoin\(c,store\.state\?\.coins,\{/);
 assert.match(code,/getPosition:coin=>quotePaperPosition\(coin,store\.state\?\.paper,/);
 assert.match(code,/if\(suiCanary\)\{/);
 assert.doesNotMatch(code,/DISABLED_SPOT_PROFILE/);
 const route=code.indexOf('if(req.method==="POST"&&url.pathname==="/api/paper/scan")');
 const slice=code.slice(route,route+1950);
 assert.ok(route>0);
 assert.ok(slice.indexOf('if(coin==="NIGHT")')<slice.indexOf("if(!p.enabled)throw"));
 assert.ok(slice.indexOf('if(legacySui(coin))')<slice.indexOf("if(!p.enabled)throw"));
 assert.match(code,/archivedOriginalSuiUnchanged:true,autoPromote:false,liveOrders:false/);
});
