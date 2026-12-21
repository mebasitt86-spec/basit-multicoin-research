// Pass rows sorted by observed time [coin, engineIndex, timestampMs, side (+1/-1)].
// 0 standalone micro, 1 pullback, 2 approved V4, 3 entered 5m, 4 skipped 5m.
// Input excludes private trade history and credentials from this repository.
// Fixed audit of observed Dec 21 decisions. Only metadata known at observation.
export async function reviewObserved(events){
 const start=Date.parse("2026-12-20T21:00Z"),step=60000,end=start+1003*step;
 const observations=[];
 for(const coin of new Set(events.map(e=>e[0]))){
 try{
 const data=[];
 for(let t=start;t<end;t+=1000*step){
 const r=await fetch("https://data-api.binance.vision/api/v3/klines?symbol="+coin+"USDT&interval=1m&limit=1000&startTime="+t+"&endTime="+(Math.min(end,t+1000*step)-1),{redirect:"error",signal:AbortSignal.timeout(9000)});
 if([403,418,429,451].includes(r.status))return console.log("MICRO_REVIEW_BACKOFF "+r.status);
 if(!r.ok)throw Error("data");
 data.push(...await r.json());await new Promise(ok=>setTimeout(ok,300))
 }
 if(data.length!==1003||data.some((b,i)=>+b[0]!==start+i*step||!(+b[4]>0&&+b[1]>0)))throw Error("gap");
 const last={};
 for(const [name,k,seen,side] of events){
 if(name!==coin)continue;
 const i=Math.ceil((seen-start)/step)+1;
 if(i+60>data.length)continue;
 const independent=!last[k]||i>=last[k]+60;
 if(independent)last[k]=i;
 const price=+data[i][1];
 const net=side*(+data[i+59][4]/price-1)*10000-36;
 observations.push({coin,k,seen,independent,net});
 if(k===2)console.log("PRIMARY_TIMING "+JSON.stringify({coin,seen,price,net,low:Math.min(...data.slice(i).map(x=>+x[3])),high:Math.max(...data.slice(i).map(x=>+x[2]))}))
 }
 }catch{console.log("MICRO_GAP "+coin)}
 }
 for(const k of [0,1,2,3,4]){
 const calc=a=>({n:a.length,wins:a.filter(x=>x.net>0).length,meanBps:a.length?Math.round(a.reduce((v,x)=>v+x.net,0)/a.length*100)/100:null});
 const a=observations.filter(x=>x.k===k);
 console.log("MICRO_RESULT "+JSON.stringify({k,all:calc(a),nonoverlap:calc(a.filter(x=>x.independent))}))
 }
}
