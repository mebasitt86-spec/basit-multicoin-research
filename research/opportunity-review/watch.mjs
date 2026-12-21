function createWatch(fs){
// Closed spot bars only. Zero-capital research, no broker or ledger access.
const markets=["AAVE","ADA","APT","ARB","ATOM","AVAX","BCH","BNB","BTC","DOGE","DOT","ETC","ETH","FET","FIL","HBAR","ICP","LINK","LTC","NEAR","NIGHT","OP","PEPE","RENDER","SHIB","SOL","SUI","TRX","UNI","XLM","XRP"];
const M=60000,F=5*M,H=30*M,D=86400000,T=Date.parse("2026-12-20T21:00Z"),cut=T+1003*M;
const sum=a=>a.reduce((x,y)=>x+y,0),round=x=>Math.round(x*100)/100;
function bars(raw,start,end,step){
 const a=raw.filter(r=>+r[0]>=start&&+r[0]+step<=end).map(r=>[0,1,2,3,4,5,9].map(i=>Number(r[i])));
 if(a.length!==(end-start)/step||a.some(([t,o,h,l,c,v,b],i)=>t!==start+i*step||![o,h,l,c,v,b].every(Number.isFinite)||l<=0||h<Math.max(o,c)||l>Math.min(o,c)||v<0||b<0||b>v+1e-6))throw Error("GAP_OR_INVALID");
 return a;
}
// All context stops before the signal bar, on the previous half-hour boundary.
function setup(a,i){
 const [t,o,h,l,c,v,b]=a[i],j=i-t%H/F;
 if(j<72||v<=0||h<=l)return;
 const past=a.slice(j-36,j),hi=Math.max(...past.map(r=>r[2])),lo=Math.min(...past.map(r=>r[3]));
 const p=a[i-1][4],mid=(h+l)/2,vol=past.map(r=>r[5]).sort((a,b)=>a-b)[18];
 if(!vol||v<vol||p<lo||p>hi)return;
 let side=0,kind="",level=0;
 if(c>hi&&c>o&&c>mid){side=1;kind="break";level=hi}
 else if(c<lo&&c<o&&c<mid){side=-1;kind="break";level=lo}
 else if(c>=lo&&c<=hi&&l<lo&&c>mid&&c>o){side=1;kind="reclaim";level=lo}
 else if(c>=lo&&c<=hi&&h>hi&&c<mid&&c<o){side=-1;kind="reclaim";level=hi}
 if(!side)return;
 const trend=side*(a[j-1][4]-a[j-72][1])>0,flow=side*(b/v-.5)>0;
 return {at:t+F,side,level,kind,trend,flow,close:c,relVol:round(v/vol),buyPct:round(100*b/v)};
}
// One-hour markout. Following bar skipped for processing time. No fill inferred.
function replay(coin,a,m){
 const first=a[0][0],at=t=>a[(t-first)/F],min=t=>m[(t-T)/M],rows=[];
 let next=0;
 for(let i=78;i<a.length;i++){
  const x=setup(a,i);if(!x||x.at<next)continue;
  const t=x.at,end=t<T-7*D?T-7*D:t<T?T:cut;
  if(t<T-21*D)continue;
  next=t+3*H;
  const move=(o,c)=>round(x.side*(c/o-1)*10000-36);
  const early=t+F,late=Math.ceil(t/H)*H+F;
  const r={coin,...x,period:t>=T?"today":t>=T-7*D?"holdout":"prior"};
  if(late+2*H<=end){
   r.early=move(at(early)[1],at(early+2*H-F)[4]);
   r.late=move(at(late)[1],at(late+2*H-F)[4]);
  }
  if(t>=T&&t+62*M<=end&&m.length){
   const b=min(t);
   r.minute=x.side*(b[4]-x.level)>0&&x.side*(b[4]-b[1])>0;
   r.fast=move(min(t+2*M)[1],min(t+61*M)[4]);
  }
  rows.push(r)
 }
 const day=a.filter(r=>r[0]>=T),base=day[0][1];
 return {coin,rows,change:round((day.at(-1)[4]/base-1)*100),high:Math.max(...day.map(r=>r[2])),low:Math.min(...day.map(r=>r[3])),base,minutes:m.length}
}
function summary(rows,key="early"){
 const a=rows.filter(x=>Number.isFinite(x[key])).sort((x,y)=>x.at-y.at);
 if(!a.length)return {n:0};
 const values=a.map(r=>r[key]),mean=sum(values)/a.length;
 let high=0,dd=0,total=0;
 for(const t of new Set(a.map(x=>x.at))){total+=sum(a.filter(x=>x.at===t).map(r=>r[key]));high=Math.max(high,total);dd=Math.max(dd,high-total)}
 return {n:a.length,up:values.filter(x=>x>0).length,mean:round(mean),stress:round(mean-22),sumDD:round(dd)}
}
function report(all){
 const rows=all.flatMap(x=>x.rows),stats={};
 for(const period of ["prior","holdout","today"]){
  const a=rows.filter(x=>x.period===period),gap=a.filter(x=>x.at%H!==0);
  stats[period]={all:summary(a),flow:summary(a.filter(x=>x.flow)),trend:summary(a.filter(x=>x.trend)),both:summary(a.filter(x=>x.trend&&x.flow)),reclaim:summary(a.filter(x=>x.kind==="reclaim")),break:summary(a.filter(x=>x.kind==="break")),between:summary(gap),delayed:summary(gap,"late")};
  if(period==="today")Object.assign(stats[period],{oneMin:summary(a,"fast"),oneMinConfirmed:summary(a.filter(x=>x.minute),"fast"),oneMinRejected:summary(a.filter(x=>!x.minute),"fast")})
 }
 return {stats,moves:all.map(({rows,...x})=>({...x,signals:rows.filter(r=>r.period==="today").length})),today:rows.filter(x=>x.period==="today").sort((a,b)=>a.at-b.at)}
}
const dir="/data/opportunity-v1";fs.mkdirSync(dir,{recursive:true});
function save(name,x){
 const path=dir+"/"+name+".json";
 fs.writeFileSync(path+".tmp",JSON.stringify(x),{mode:0o600});fs.renameSync(path+".tmp",path)
}
function read(name,other){const path=dir+"/"+name+".json";return fs.existsSync(path)?JSON.parse(fs.readFileSync(path,"utf8")):other}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let blocked=0,source="data-api.binance.vision",calls=0;
async function get(route){
 if(Date.now()<blocked)throw Error("BACKOFF");
 for(let i=0;i<2;i++){
 const host=i?(source==="data-api.binance.vision"?"api.binance.com":"data-api.binance.vision"):source;
 try{
 calls++;
 const start=Date.now(),r=await fetch("https://"+host+"/api/v3/"+route,{redirect:"error",signal:AbortSignal.timeout(5000)});
 if(!r.ok){if([418,429,403,451].includes(r.status))blocked=Date.now()+Math.max(60000,(Number(r.headers.get("retry-after"))||300)*1000);throw Error("HTTP_"+r.status)}
 const data=await r.json();
 if(route.startsWith("ticker")&&Date.now()-start>1500)throw Error("STALE");
 source=host;return data
 }catch(e){if(i||blocked>Date.now()||route.startsWith("ticker"))throw e}
 }
}
async function series(coin,start,end,step,history=false){
 const all=[];
 for(let t=start;t<end;t+=1000*step){
 if(history){await sleep(260);while(scanning)await sleep(300)}
 const until=Math.min(end,t+1000*step);
 const rows=await get("klines?symbol="+coin+"USDT&interval="+step/M+"m&startTime="+t+"&endTime="+(until-1)+"&limit=1000");
 all.push(...bars(rows,t,until,step))
 }
 return all
}
let study=read("report",null),progress=0,scanning=false,running=false;
async function backfill(){
 if(running||study?.moves.length===markets.length&&study.moves.every(x=>x.minutes))return;
 running=true;
 try{
 const all=[];
 for(const coin of markets){
 if(Date.now()<blocked)break;
 try{
 let item=read(coin,null);
 if(!item||!item.minutes){
 const a=await series(coin,T-21*D-78*F,cut-3*M,F,true);
 const m=await series(coin,T,cut,M,true).catch(()=>[]);
 item=replay(coin,a,m);
 save(coin,item)
 }
 all.push(item);progress=all.length;
 console.log("WATCH_DAY "+JSON.stringify({coin,change:item.change,high:item.high,low:item.low,minutes:item.minutes,events:item.rows.filter(x=>x.period==="today").map(x=>[x.at,x.side,x.kind,x.flow,x.trend,x.close,x.early,x.late,x.fast,x.minute])}))
 }catch(e){console.log("WATCH_DATA_ERROR "+coin+" "+String(e.message).slice(0,80))}
 }
 if(all.length&&all.length>=(study?.moves.length||0)){
 const result=report(all);save("report",result);study=result;
 for(const [k,x] of Object.entries(study.stats))console.log("WATCH_REPLAY_"+k+" "+JSON.stringify(x))
 }
 }finally{running=false}
}
let state=read("forward",{seen:{},queue:[],open:[],log:[],last:0,paused:false,streak:0,net:0,totals:{}}),busy=false,storageError=false,issue=null;
function log(x,step,why,extra={}){
 const e={id:x.id,coin:x.coin,at:Date.now(),side:x.side,kind:x.kind,level:x.level,step,why,...extra};
 state.log.unshift(e);state.log.length=Math.min(500,state.log.length);
 state.totals[step]=(state.totals[step]||0)+1;
 console.log("WATCH_EVENT "+JSON.stringify(e))
}
function persist(){
 try{save("forward",state)}catch{storageError=true;throw Error("WATCH_STORAGE_ERROR")}
}
function finish(x,reason){
 state.queue=state.queue.filter(y=>x.id!==y.id);
 log(x,"REJECT",reason)
}
async function scan(end){
 scanning=true;
 const failed=[],ideas=[];
 try{
 for(let i=0;i<markets.length;i+=3){
 if(Date.now()-end>52000||Date.now()<blocked){failed.push(...markets.slice(i));break}
 await Promise.all(markets.slice(i,i+3).map(async coin=>{
 try{
 const b=await series(coin,end-79*F,end,F),x=setup(b,78);
 if(x)ideas.push({...x,coin,id:coin+"-"+end})
 }catch{failed.push(coin)}
 }));
 await sleep(90)
 }
 state.last=end;state.failed=failed;
 for(const x of ideas.sort((a,b)=>b.relVol-a.relVol||a.coin.localeCompare(b.coin))){
 const prev=state.seen[x.coin]||0;
 if(prev>=end)continue;
 log(x,"WATCH","Closed 5m crossing",{trend:x.trend,flow:x.flow,relVol:x.relVol,buyPct:x.buyPct});
 if(end-prev<3*H){log(x,"REJECT","90m cooldown");continue}
 state.seen[x.coin]=end;
 if(state.paused||!x.flow||!x.trend||Date.now()-end>60000){
 log(x,"REJECT",state.paused?"Risk pause":!x.flow?"Aggressor flow":!x.trend?"6h direction":"Late scan");continue
 }
 state.queue.push({...x,until:end+2*M,reason:"Waiting for closed minute"})
 }
 console.log("WATCH_SCAN "+JSON.stringify({end,valid:31-failed.length,failed,ideas:ideas.length,queued:state.queue.length,open:state.open.length,source,calls,realOrders:false}));
 persist()
 }finally{scanning=false}
}
async function confirm(x){
 if(Date.now()>x.until){finish(x,"Expired / "+x.reason);return}
 if(x.confirmed||Date.now()<x.at+M+2000)return;
 try{
 const b=(await series(x.coin,x.at,x.at+M,M))[0];
 if(x.side*(b[4]-x.level)<=0||x.side*(b[4]-b[1])<=0){finish(x,"1m did not hold");return}
 x.confirmed=true;x.reason="First executable quote";log(x,"CONFIRM","Closed 1m holds level",{price:b[4]})
 }catch{x.reason="Missing 1m data"}
}
function mark(p,q,now){
 if(!q||now<p.entered)return;
 const px=p.side===1?q.bid:q.ask;
 if(!(px>0)||!((p.side===1?q.bq:q.aq)*px>=10))return;
 const move=p.side*(px/p.price-1)*10000;
 const net=move-30;
 p.last=now;p.mark=round(net);
 const reason=move<=-80?"STOP":move>=160?"TARGET":now-p.entered>=2*H?"TIME":null;
 if(!reason)return;
 state.open=state.open.filter(x=>x.id!==p.id);
 state.net+=net;state.streak=net<0?state.streak+1:0;
 if(state.streak>=3||state.net<=-300)state.paused=true;
 log(p,"CLOSE",reason,{net:round(net),exit:px,entry:p.price,entered:p.entered,lag:now-p.entered})
}
function enter(x,q,now){
 if(!x.confirmed||now<x.at+M||!state.queue.some(p=>p.id===x.id)||state.open.some(p=>p.id===x.id))return;
 if(state.paused||state.open.length>=2)return finish(x,"Capacity or risk pause");
 if(now>x.until)return finish(x,"Expired / "+x.reason);
 if(!q){x.first=0;x.reason="Quote missing";return}
 const long=x.side===1,px=long?q.ask:q.bid,opposite=long?q.bid:q.ask;
 if(x.side*(opposite-x.level)<=0)return finish(x,"Level lost");
 const spread=(q.ask/q.bid-1)*10000;
 if(spread>10||Math.abs(px/x.close-1)>.002||!((long?q.aq:q.bq)*px>=10)){
 x.first=0;x.reason=spread>10?"Wide spread":Math.abs(px/x.close-1)>.002?"Entry drift":"Thin depth";return
 }
 if(!x.first||now-x.first>16000){x.first=now;x.reason="Waiting for second quote";return}
 if(now-x.first<8000)return;
 state.queue=state.queue.filter(y=>x.id!==y.id);
 state.open.push({...x,price:px,entered:now,last:now});
 log(x,"OPEN","Two quotes",{price:px,spread:round(spread),delay:now-x.at})
}
async function update(){
 for(const x of [...state.queue])await confirm(x);
 const candidates=state.queue.filter(x=>x.confirmed);
 const names=[...new Set([...state.open,...candidates].map(x=>x.coin+"USDT"))];
 if(!names.length)return;
 const q={};
 try{
 const rows=await get("ticker/bookTicker?symbols="+encodeURIComponent(JSON.stringify(names)));
 for(const r of rows)if(+r.bidPrice>0&&+r.askPrice>=+r.bidPrice&&Number.isFinite(+r.askPrice))q[r.symbol.slice(0,-4)]={bid:+r.bidPrice,ask:+r.askPrice,bq:+r.bidQty,aq:+r.askQty};
 }catch{issue="Feed delayed"}
 const now=Date.now();
 for(const p of [...state.open])mark(p,q[p.coin],now);
 for(const x of candidates)enter(x,q[x.coin],now)
}
async function tick(){
 if(busy||storageError)return;
 busy=true;issue=null;
 try{
 const end=Math.floor(Date.now()/F)*F;
 if(state.queue.length||state.open.length){await update();persist()}
 if(end>state.last&&Date.now()-end>=3000&&Date.now()-end<48000)await scan(end)
 }catch(e){issue=String(e.message).slice(0,90);console.log("WATCH_FAULT "+issue)}
 finally{busy=false}
}
function view(){
 return {paperOnly:true,realOrders:false,storageError,issue,source,blocked,progress,study,forward:{...state,log:state.log.slice(0,60)}}
}

function start(){const run=()=>void backfill().catch(e=>console.log("WATCH_BACKFILL_ERROR "+String(e.message).slice(0,90)));setTimeout(run,18000);setInterval(run,3600000);setInterval(tick,10000);setTimeout(tick,4500)}
return {start,view}
}

export { createWatch };
