// V5 independent historical audit: real Binance 1h candles, no paper trades.
import {writeFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import {fetchCandles} from "../src/market.js";
import {ACTIVE_V4_COINS} from "../src/active-regime-v4-paper.js";
import {v5ResearchAudit} from "../src/v5-1h-expansion-research.js";
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const rows=[],errors=[],round=v=>Math.round(v*10000)/10000;
for(const coin of ACTIVE_V4_COINS){
 let success=false;
 for(let attempt=0;attempt<3&&!success;attempt++){
  try{
   const bars=await fetchCandles(coin,"1h",3000,{noCache:true});
   if(bars.length!==3000)throw Error("Expected 3000 contiguous 1h bars, got "+bars.length);
   const data={...v5ResearchAudit(bars),coin,first:new Date(bars[0].time).toISOString(),
    last:new Date(bars.at(-1).time+3600000).toISOString()};
   rows.push(data);
   console.log("V5_1H_RESEARCH_COIN "+JSON.stringify(data));
   success=true;
  }catch(err){
   if(attempt<2)await wait(800*(attempt+1));
   else{errors.push({coin,error:String(err?.message??err).slice(0,165)});
    console.warn("V5_1H_SOURCE_WARNING "+coin+" "+String(err));}
  }
 }
}
function total(phase,field){return round(rows.reduce((s,x)=>s+Number(x[phase]?.[field]??0),0))}
const qualified=rows.filter(x=>x.qualified).map(x=>x.coin);
const summary={coinsRequested:ACTIVE_V4_COINS.length,coinsFetched:rows.length,
 missing:errors,qualified,
 trainExits:total("train","exits"),trainNetUSDT:total("train","netUSDT"),
 reviewExits:total("review","exits"),reviewNetUSDT:total("review","netUSDT"),
 holdoutExits:total("holdout","exits"),holdoutNetUSDT:total("holdout","netUSDT"),
 stressHoldoutNetUSDT:total("stressedHoldout","netUSDT"),
 holdoutPositiveCoins:rows.filter(x=>x.holdout.netUSDT>0).length,
 holdoutNegativeCoins:rows.filter(x=>x.holdout.netUSDT<0).length,
 holdoutNoExitCoins:rows.filter(x=>x.holdout.exits===0).length,
 allExitsHypothetical:true,eligibleForAutomaticLivePromotion:false,
 note:"No V5 forward ledger. Historical 1h next-open OHLC assumptions, not verified executable quotes or futures fills. Samples broadly overlap historically inspected V4 periods, so the V5 holdout is not pristine from research-selection bias. Require fresh future walk-forward paper evidence."
};
const report={model:"V5_1H_CHANNEL_EXPANSION_RESEARCH_ONLY",at:new Date().toISOString(),
 costs:{base:{feePerSideBps:10,slippagePerSideBps:5},
  stress:{feePerSideBps:15,slippagePerSideBps:12}},
 results:rows,summary,
 archivedV4OriginalDataIncluded:false,newPaperEntriesCreated:false,
 realOrdersPlaced:false,autoPromoted:false,provenProfitable:false};
console.log("V5_1H_RESEARCH_SUMMARY "+JSON.stringify(summary));
await writeFile("v5-1h-research-audit.json",JSON.stringify(report,null,2));
if(errors.length)process.exitCode=1;
