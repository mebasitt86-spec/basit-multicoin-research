import fs from "node:fs";import {v4RetestSignals} from "../../src/active-regime-v4-signals.js";import {scenario} from "./scenario32.js";
const step=1800000,rows=JSON.parse(fs.readFileSync('rows.json')),split=Date.parse('2026-12-06T00:00Z'),end=Date.parse('2026-12-21T00:00Z');const hist=new Map();
const read=c=>JSON.parse(fs.readFileSync('data/'+c+'.json')).map(x=>({time:x[0],open:+x[1],high:+x[2],low:+x[3],close:+x[4],volume:+x[5]}));
const paired=[];
for(const r of rows){const t=Date.parse(r.at),last=r.group==='earlier'?split:end;if(t+32*step>last)continue;
 if(!hist.has(r.coin)){const b=read(r.coin);hist.set(r.coin,{b,index:new Map(b.map((x,i)=>[x.time,i]))})}
 const {b,index}=hist.get(r.coin),i=index.get(t-step);if(i==null||i<499||i+32>=b.length)throw Error("missing mature history");
 const a=v4RetestSignals(b.slice(i-499,i+1),1).atr.at(-1);
 const n32=scenario(b,i+1,a,r.side,false),s32=scenario(b,i+1,a,r.side,true),rn32=scenario(b,i+1,a,-r.side,false),rs32=scenario(b,i+1,a,-r.side,true);
 if(!n32||!s32||!rn32||!rs32)throw Error('invalid');
 paired.push({...r,n32,s32,rn32,rs32});
}
function stat(rows,k){const a=rows.map(x=>x[k].pnlUSDT);return {n:a.length,net:Number(a.reduce((s,v)=>s+v,0).toFixed(6)),wins:a.filter(x=>x>0).length,targets:rows.filter(x=>x[k].reason==="TARGET").length,stops:rows.filter(x=>x[k].reason==="STOP").length,avgR:Number((rows.reduce((s,x)=>s+x[k].netR,0)/rows.length).toFixed(5))}}
const stats={};for(const group of ['earlier','later','all']){const a=paired.filter(x=>group==='all'||x.group===group);stats[group]={};for(const [kind,arr] of [['allShort',a.filter(x=>x.side===-1)],['strongShort',a.filter(x=>x.side===-1&&x.offset<=-.5)],['weakShort',a.filter(x=>x.side===-1&&x.offset>-.5)],['btcDownFlat',a.filter(x=>x.side===-1&&x.btc<=0)],['btcUp',a.filter(x=>x.side===-1&&x.btc>0)],['long',a.filter(x=>x.side===1)]]){stats[group][kind]={normal6:stat(arr,'n'),stress6:stat(arr,'s'),normal32:stat(arr,'n32'),stress32:stat(arr,'s32')};if(kind==='long')stats[group][kind].reverse={normal6:stat(arr,'rv'),stress6:stat(arr,'rs'),normal32:stat(arr,'rn32'),stress32:stat(arr,'rs32')}}}
fs.writeFileSync('results32.json',JSON.stringify(stats,null,2));fs.writeFileSync('paired32.json',JSON.stringify(paired));console.log(JSON.stringify(stats));
