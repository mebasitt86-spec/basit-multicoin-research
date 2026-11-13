import test from "node:test";
import assert from "node:assert/strict";
import {interpretCryptoMarketContext} from "../src/macro-context.js";
const at=Date.UTC(2026,10,13,16,0,0);
const input={data:{market_cap_percentage:{usdt:10.22,usdc:3,btc:55,eth:12},
 total_market_cap:{usd:3000000000000},
 market_cap_change_percentage_24h_usd:-2,
 updated_at:(at-30000)/1000}};
test("correctly identifies 10.22 as percentage of crypto value, not a dollar index",()=>{
 const r=interpretCryptoMarketContext(input,at);
 assert.equal(r.usdtDominancePct,10.22);
 assert.equal(r.totalCryptoMarketCapUSD,3000000000000);
 assert.equal(r.marketCap24hChangePct,-2);
 assert.equal(r.us10YearYield.value,null);assert.equal(r.dollarIndex.value,null);
 assert.equal(r.autoTradingSignal,false);assert.equal(r.tradesAuthorized,false);
 assert.match(r.interpretation,/even without money entering USDT/);
});
test("invalid/stale dominance is not displayed as fresh context",()=>{
 assert.throws(()=>interpretCryptoMarketContext({data:{...input.data,
 market_cap_percentage:{...input.data.market_cap_percentage,usdt:120}}},at));
 assert.throws(()=>interpretCryptoMarketContext({data:{...input.data,
 updated_at:(at-121*60000)/1000}},at));
});

test("slow CoinGecko snapshots show explicit delayed status instead of silent missing value",()=>{
 const delayed=interpretCryptoMarketContext(input,at+35*60000);
 assert.equal(delayed.usdtDominancePct,10.22);
 assert.equal(delayed.sourceStatus,"DELAYED_PROVIDER");
 assert.throws(()=>interpretCryptoMarketContext(input,at+121*60000),/Stale/);
});
