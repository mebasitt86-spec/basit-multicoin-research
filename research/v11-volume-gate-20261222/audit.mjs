import fs from 'node:fs';
import assert from 'node:assert/strict';
import {v11StructureSignal as baseline} from '../../src/v11-structure-reversal.js';
import {v11StructureSignal as shadow} from './v11-volume-shadow.mjs';
const data=JSON.parse(fs.readFileSync(process.argv[2]??'candles.json','utf8'));
const counts={},shadowDenied={},added=[],baselineSignals=[],decisions=[];
for(const [coin,rows] of Object.entries(data)){
 assert.equal(rows.length,346);
 for(let i=299;i<rows.length;i++){
  const b=rows.slice(i-299,i+1),btc=data.BTC.slice(i-299,i+1),at=b.at(-1).time+1800000;
  assert.equal(btc.at(-1).time,b.at(-1).time);
  const a=baseline(b,btc,at),v=shadow(b,btc,at);
  counts[a.reason]=(counts[a.reason]??0)+1;
  decisions.push({coin,at:new Date(at).toISOString(),reason:a.reason,shadowReason:v.reason});
  if(a.reason==="VOLUME"){
   shadowDenied[v.reason]=(shadowDenied[v.reason]??0)+1;
   if(v.side)added.push({coin,at:new Date(at).toISOString(),side:v.side,policy:v.policy});
  }else assert.deepEqual(a,v);
  if(a.side)baselineSignals.push({coin,at:new Date(at).toISOString(),side:a.side});
 }
}
console.log(JSON.stringify({decisions:Object.values(counts).reduce((a,b)=>a+b,0),counts,shadowDenied,baselineSignals,added,rows:decisions},null,2));
