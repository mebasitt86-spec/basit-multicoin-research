// Run a frozen historical V6 selective-reversal vs blind-flip study.
import {writeFile} from "node:fs/promises";
import {ACTIVE_V4_COINS} from "../src/active-regime-v4-paper.js";
import {fetchCandles} from "../src/market.js";
import {v6FailedLongResearchAudit} from "../src/v6-failed-long-reversal-research.js";
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const rows=[],errors=[],round=n=>Number(n.toFixed(4));
for(const coin of ACTIVE_V4_COINS){
 let done=false;
 for(let k=0;k<3&&!done;k++){
  try{
   const bars=await fetchCandles(coin,"30m",3000,{noCache:true});
   if(bars.length!==3000)throw Error("Expected exactly 3000 complete candles");
   const row={coin,...v6FailedLongResearchAudit(bars)};
   rows.push(row);
   console.log("V6_COIN "+JSON.stringify({coin,confirmed:row.modes.CONFIRMED_FAILURE,
    blind:row.modes.BLIND_FLIP_CONTROL}));
   done=true;
  }catch(e){if(k<2)await sleep(900*(k+1));else{
   errors.push({coin,error:String(e?.message??e).slice(0,180)});
   console.error("V6_SOURCE_FAILED "+coin+" "+String(e));}}
 }
}
const modes={};
for(const key of ["CONFIRMED_FAILURE","BLIND_FLIP_CONTROL"]){
 const x=rows.map(r=>r.modes[key]);
 const sum=(stage,metric)=>round(x.reduce((n,r)=>n+(r[stage][metric]??0),0));
 modes[key]={trainExits:sum("train","exits"),trainNetUSDT:sum("train","netUSDT"),
  reviewExits:sum("review","exits"),reviewNetUSDT:sum("review","netUSDT"),
  holdoutExits:sum("holdout","exits"),holdoutNetUSDT:sum("holdout","netUSDT"),
  stressedHoldoutNetUSDT:sum("stressedHoldout","netUSDT"),
  historicallyQualifiedCoins:rows.filter(r=>r.modes[key].historicalQualified).map(r=>r.coin)};
}
const summary={marketsRequested:ACTIVE_V4_COINS.length,marketsAnalyzed:rows.length,errors,modes,
 previouslyInspectedHistoricalPeriods:true,realOrderCount:0,
 savedForwardTradesCreated:0,autoPromotion:false,
 conclusion:"No automatic selection. 28 independent historical counterfactual wallets with adverse slippage, stop-first exits, incomplete quote/depth/funding modelling. Forward sample necessary."};
console.log("V6_SUMMARY "+JSON.stringify(summary));
await writeFile("v6-failed-long-reversal-audit.json",JSON.stringify({summary,rows},null,2));
if(errors.length)process.exitCode=1;
