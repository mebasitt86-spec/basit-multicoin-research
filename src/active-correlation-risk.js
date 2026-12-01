// Descriptive risk context only, never an entry or exit gate.
// Uses matched completed 30m log returns; no future bars or causal inference.
const STEP=1800000,N=48;
const round=x=>Number.isFinite(x)?Math.round(x*1000)/1000:null;
const valid=x=>Number.isFinite(x)&&x>0;
function returns(bars,expected){
 if(!Array.isArray(bars)||bars.length<N+1)return null;
 const b=bars.slice(-(N+1));
 if(b.at(-1)?.time!==expected||b.some((x,i)=>!valid(x.close)||!Number.isSafeInteger(x.time)||x.time%STEP!==0||(i&&x.time-b[i-1].time!==STEP)))return null;
 return b.slice(1).map((x,i)=>Math.log(x.close/b[i].close));
}
export function pearson(a,b){
 if(!Array.isArray(a)||!Array.isArray(b)||a.length!==b.length||a.length<2||!a.every(Number.isFinite)||!b.every(Number.isFinite))return null;
 const ma=a.reduce((s,x)=>s+x,0)/a.length,mb=b.reduce((s,x)=>s+x,0)/b.length;
 let xx=0,yy=0,xy=0;for(let i=0;i<a.length;i++){const x=a[i]-ma,y=b[i]-mb;xx+=x*x;yy+=y*y;xy+=x*y;}
 return xx>0&&yy>0?Math.max(-1,Math.min(1,xy/Math.sqrt(xx*yy))):null;
}
export function activeCorrelationRisk(groups,barsByCoin,now=Date.now()){
 const expected=Math.floor(now/STEP)*STEP-STEP,rows=[],pairs=[];
 const btc=returns(barsByCoin?.get("BTC"),expected);
 let unavailable=0;
 for(const engine of ["V4","V5","FAILED LONG",...["V8","V9","V10","V11"].filter(k=>Object.hasOwn(groups??{},k))]){
  const books=groups?.[engine];
  if(!books){unavailable++;continue;}
  for(const [coin,b] of Object.entries(books)){
   const p=b?.position;if(!p)continue;
   if(b.coin!==coin||![-1,1].includes(p.side)||!valid(p.entry)||!valid(p.qty)){unavailable++;continue;}
   const r=returns(barsByCoin?.get(coin),expected),rho=pearson(r,btc);
   rows.push({engine,coin,side:p.side===1?"LONG":"SHORT",notional:p.entry*p.qty,btcCorrelation:round(rho),samples:rho==null?0:N,returns:r});
  }
 }
 for(let i=0;i<rows.length;i++)for(let j=i+1;j<rows.length;j++){
  const a=rows[i],b=rows[j],rho=pearson(a.returns,b.returns),signed=rho==null?null:rho*(a.side===b.side?1:-1);
  pairs.push({a:a.engine+"/"+a.coin,b:b.engine+"/"+b.coin,returnCorrelation:round(rho),directionAdjustedCorrelation:round(signed),sameSide:a.side===b.side,highConcentration:signed!=null&&signed>=.75});
 }
 const long=rows.filter(x=>x.side==="LONG"),short=rows.filter(x=>x.side==="SHORT"),sum=a=>a.reduce((s,x)=>s+x.notional,0);
 return {mode:"ACTIVE_PAPER_CORRELATION_READ_ONLY",asOf:new Date(now).toISOString(),windowEnd:new Date(expected+STEP).toISOString(),timeframe:"30m",returnSamples:N,open:rows.length,invalidOrMissingEngines:unavailable,long:long.length,short:short.length,longNotional:round(sum(long)),shortNotional:round(sum(short)),grossNotional:round(sum(rows)),btcAvailable:!!btc,pricedCorrelation:rows.filter(x=>x.btcCorrelation!==null).length,pairs,pairsWithHighConcentration:pairs.filter(x=>x.highConcentration).length,rows:rows.map(({returns,...r})=>r),realOrders:false,canChangeRisk:false,warning:"Correlation is descriptive, not predictive. Independent virtual wallets; gross notional is not a funded portfolio. 48 aligned completed 30m log returns; missing/stale/constant series stay unavailable."};
}
