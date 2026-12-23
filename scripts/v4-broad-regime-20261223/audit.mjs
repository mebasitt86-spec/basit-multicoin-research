import fs from 'node:fs';
import {v4RetestSignals} from '../../src/active-regime-v4-signals.js';
import {scenario} from './scenario.js';
const STEP=1800000, start=Date.parse('2026-11-21T00:00Z'),split=Date.parse('2026-12-06T00:00Z'),end=Date.parse('2026-12-21T00:00Z');
const coins="BTC ETH SOL BNB XRP DOGE ADA LINK AVAX SUI NIGHT NEAR UNI AAVE PEPE TRX LTC BCH XLM HBAR ETC DOT ATOM FIL ICP SHIB OP ARB FET RENDER APT".split(' ');
function read(coin){try{return JSON.parse(fs.readFileSync('data/'+coin+'.json')).map(x=>({time:x[0],open:+x[1],high:+x[2],low:+x[3],close:+x[4],volume:+x[5],takerBuy:+x[9]}))}catch{return []}}
const histories=Object.fromEntries(coins.map(c=>[c,read(c)])), BTC=new Map(histories.BTC.map((b,i,a)=>[b.time,i>0?b.close/a[i-1].close-1:null]));
const all=[],coverage=[],parity=[];
const reference=JSON.parse(fs.readFileSync('runtime-parity.json'));
for(const coin of coins){
 const bars=histories[coin];let expected=0,scanned=0,missingWarm=0,missingMature=0,rawLong=0,shorts=0,unavailable=0;
 if(bars.length){
  const idx=new Map(bars.map((b,i)=>[b.time,i]));
  for(const r of reference.filter(r=>r.coin===coin)){
   const i=idx.get(Date.parse(r.processed));
   if(i===undefined||i<499)continue;
   const w=bars.slice(i-499,i+1),res=v4RetestSignals(w,1),d=res.latestDecision;
   const ok=d.reason===r.reason&&d.side===r.side&&d.policy===r.policy;
   parity.push({coin,processed:r.processed,ok,live:r.reason,replay:d.reason,liveSide:r.side,replaySide:d.side,atrDelta:d.atrPct-r.atrPct,volDelta:d.volumeVsMedian-r.volumeVsMedian});
  }
  for(let t=start;t<end;t+=STEP){
   expected++;
   // t is signal close, bar i opened one interval earlier.
   const i=idx.get(t-STEP);
   if(i===undefined||i<499){missingWarm++;continue}
   const w=bars.slice(i-499,i+1),res=v4RetestSignals(w,1),d=res.latestDecision;scanned++;
   const side=d.side;
   if(side!==-1&&side!==1)continue;
   if(side===-1&&d.reason!=="CONFIRMED_LEVEL_RETEST")throw Error("unconfirmed short");
   const group=t<split?'earlier':'later',last=group==='earlier'?split:end;
   if(t+6*STEP>last||i+6>=bars.length){missingMature++;continue}
   const atr=res.atr.at(-1);
   const n=scenario(bars,i+1,atr,side,false),s=scenario(bars,i+1,atr,side,true),rv=scenario(bars,i+1,atr,-side,false),rs=scenario(bars,i+1,atr,-side,true);
   if(!n||!s||!rv||!rs){unavailable++;continue}
   if(side===1)rawLong++;else shorts++;
   const btc=BTC.get(bars[i].time)??null;
   const retest=d.retestDiagnostics?.closeOffsetAtr??null,flow=bars[i].volume>0?bars[i].takerBuy/bars[i].volume:null;
   all.push({coin,at:new Date(t).toISOString(),group,side,policy:d.policy,offset:retest,volume:d.retestDiagnostics?.volumeVsMedian??d.volumeVsMedian,btc,flow,n,s,rv,rs});
  }
 }
 coverage.push({coin,bars:bars.length,first:bars[0]?.time?new Date(bars[0].time).toISOString():null,expected:1440,scanned,missingWarm,missingMature,rawLong,shorts,unavailable});
 console.log(coin,scanned,shorts,rawLong);
}
function stat(rows,field='s'){
 const p=rows.map(x=>x[field].pnlUSDT);
 const wins=p.filter(x=>x>0).length, net=p.reduce((a,b)=>a+b,0);
 const grossW=p.filter(x=>x>0).reduce((a,b)=>a+b,0),grossL=-p.filter(x=>x<0).reduce((a,b)=>a+b,0);
 return {n:p.length,wins,net:Number(net.toFixed(6)),avg:p.length?Number((net/p.length).toFixed(6)):null,pf:grossL?Number((grossW/grossL).toFixed(4)):null,targets:rows.filter(x=>x[field].reason==='TARGET').length,stops:rows.filter(x=>x[field].reason==='STOP').length,avgR:p.length?Number((rows.reduce((a,x)=>a+x[field].netR,0)/p.length).toFixed(5)):null};
}
const both=rows=>({normal:stat(rows,'n'),stress:stat(rows,'s')});
const rs={};for(const group of ['earlier','later','all']){const rows=all.filter(x=>group==='all'||x.group===group),short=rows.filter(x=>x.side===-1),long=rows.filter(x=>x.side===1);rs[group]={
 short:both(short),strong:both(short.filter(x=>x.offset<=-.5)),weak:both(short.filter(x=>x.offset>-.5)),btcUp:both(short.filter(x=>x.btc>0)),btcDownFlat:both(short.filter(x=>x.btc!==null&&x.btc<=0)),bothGates:both(short.filter(x=>x.offset<=-.5&&x.btc!==null&&x.btc<=0)),flowBuy:both(short.filter(x=>x.flow>.5)),flowSell:both(short.filter(x=>x.flow!==null&&x.flow<=.5)),trend:both(short.filter(x=>x.policy==='V4_TREND_RECLAIM_SHORT')),sweep:both(short.filter(x=>x.policy==='V4_SWEEP_RECLAIM_SHORT')),longFollow:both(long),longReverse:{normal:stat(long,'rv'),stress:stat(long,'rs')},longBtcUp:both(long.filter(x=>x.btc>0)),longBtcDownFlat:both(long.filter(x=>x.btc!==null&&x.btc<=0))};}
fs.writeFileSync('rows.json',JSON.stringify(all));fs.writeFileSync('results.json',JSON.stringify({coverage,parity:{n:parity.length,matches:parity.filter(x=>x.ok).length,mismatches:parity.filter(x=>!x.ok),maxAtrDelta:Math.max(...parity.map(x=>Math.abs(x.atrDelta||0))),maxVolDelta:Math.max(...parity.map(x=>Math.abs(x.volDelta||0)))},results:rs},null,2));console.log(JSON.stringify({coverage:coverage.map(x=>[x.coin,x.scanned,x.missingWarm]),parity:[parity.filter(x=>x.ok).length,parity.length],results:rs}));

