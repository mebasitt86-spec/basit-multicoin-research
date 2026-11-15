import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";

const source=await readFile(new URL("../public/trading-chart.js",import.meta.url),"utf8");

test("liquidity zone begins at confirmation candle, not earlier pivot",()=>{
 const start=source.indexOf("function swingVolume(value){");
 const end=source.indexOf("function resetLiquidityPresentation(){",start);
 assert.ok(start>=0&&end>start);
 const created=[];
 const layer={
  children:created,
  replaceChildren(){this.children.length=0;},
  appendChild(child){this.children.push(child);}
 };
 const host={clientWidth:850,clientHeight:460};
 const calls=[];
 const chart={timeScale:()=>({timeToCoordinate(t){calls.push(t);return t;}})};
 const candles={priceToCoordinate:p=>p};
 const state={liquidityEnabled:true,liquidityLayer:layer,chart,candles,
  liquidityZones:[{
   kind:"BSL",originTime:120,confirmedTime:155,endTime:300,
   top:80,bottom:72,touches:2,volume:400,broken:false
  }]};
 const document={createElement:()=>({style:{},className:"",textContent:""})};
 const byId=id=>id==="tvChart"?host:null;
 const result=runInNewContext(
  source.slice(start,end)+"\n({renderLiquidityOverlay})",
  {state,byId,document,Math,Number});
 result.renderLiquidityOverlay();
 assert.equal(created.length,2);
 assert.deepEqual(calls,[155,300]);
 assert.equal(created[0].style.left,"155px");
 assert.equal(created[0].style.width,"145px");
 assert.ok(!calls.includes(120));
});

test("each confirmed zone keeps a separate origin and confirmation timestamp",()=>{
 const start=source.indexOf("function inferLiquidityZones(points,settings={}){");
 const end=source.indexOf("function swingVolume(value){",start);
 assert.ok(start>=0&&end>start);
 const infer=runInNewContext(
  source.slice(start,end)+"\ninferLiquidityZones",
  {Math,Number,Array});
 const points=Array.from({length:100},(_,i)=>{
  const x=100+Math.sin(i*0.42)*6;
  return {time:i*3600,open:x,close:x,high:x+1,low:x-1,
   volume:100+i,provisional:false};
 });
 const zones=infer(points,{lookback:5,area:"wick",filter:"all",showBroken:true,timeframe:"1h"});
 assert.ok(zones.length>0);
 for(const zone of zones){
  assert.ok(zone.confirmedTime>zone.originTime);
  assert.equal(zone.lookback,5);
  assert.equal(zone.timeframe,"1h");
  assert.match(zone.source,/NOT_ORDER_BOOK/);
 }
});
