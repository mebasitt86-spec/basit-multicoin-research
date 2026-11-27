import test from "node:test";
import assert from "node:assert/strict";
import {probeBitgetMetals} from "../src/bitget-metals-probe.js";
const now=Date.UTC(2026,10,27,14,10);
function fake({stale=false,gap=false,denied=false}={}){
 return async(url,opts)=>{
  assert.equal(url.origin,"https://api.bitget.com");assert.equal(opts.method,"GET");
  assert.equal(url.searchParams.get("category"),"USDT-FUTURES");
  const symbol=url.searchParams.get("symbol");assert.ok(["XAUUSDT","XAGUSDT"].includes(symbol));
  if(denied&&symbol==="XAGUSDT")return {ok:false,status:451};
  const step=symbol==="XAUUSDT"?1800000:900000,end=Math.floor(now/step)*step;
  const data=url.pathname.endsWith("tickers")?[{symbol,category:"USDT-FUTURES",
   ts:String(now-(stale?60000:100)),bid1Price:"100",ask1Price:"100.01",bid1Size:"5",ask1Size:"5",markPrice:"100.005"}]:
   Array.from({length:100},(_,i)=>[String(end-(99-i)*step),"100","101","99","100","50"]).filter((_,i)=>!gap||i!==50).reverse();
  return {ok:true,json:async()=>({code:"00000",data})};
 };
}
test("separate Bitget metals samples verify exact completed candles and quotes",async()=>{
 const r=await probeBitgetMetals({fetcher:fake(),clock:()=>now});
 assert.ok(r.rows.every(x=>x.state==="SAMPLE_VERIFIED"&&x.venue==="BITGET"&&x.completedCandles===99));
 assert.equal(r.paperEntriesEnabled,false);assert.equal(r.realOrders,false);
});
test("stale or gapped feeds and restricted market fail closed without invented prices",async()=>{
 for(const opts of [{stale:true},{gap:true}]){
  const r=await probeBitgetMetals({fetcher:fake(opts),clock:()=>now});
  assert.ok(r.rows.every(x=>x.state==="UNAVAILABLE"&&x.bid===undefined));
 }
 const r=await probeBitgetMetals({fetcher:fake({denied:true}),clock:()=>now});
 assert.equal(r.rows[0].state,"SAMPLE_VERIFIED");assert.equal(r.rows[1].error,"BITGET_HTTP_451");
});
