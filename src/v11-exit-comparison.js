// Matched hypothetical exits using identical saved paper entry and quantity.
const STEP=1800000,HORIZON=12,fee=.001;
const finite=x=>typeof x==="number"&&Number.isFinite(x);
export function compareSavedExits(t,bars,now){
 const side=t.side==="LONG"?1:t.side==="SHORT"?-1:0;
 const e=t.entryPrice,q=t.qty,stop0=t.savedStopAtExit,target=t.savedTargetAtExit,entryFee=t.entryFee;
 const start=typeof t.entryTime==="number"?t.entryTime:Date.parse(t.entryTime);
 if(!(side&&[e,q,stop0,target,entryFee,start].every(finite)&&e>0&&q>0&&entryFee>=0&&stop0>0&&target>0&&side*(e-stop0)>0&&side*(target-e)>0&&t.exitMode==="fixed"))return {state:"INELIGIBLE"};
 const first=Math.ceil(start/STEP)*STEP,last=first+(HORIZON-1)*STEP;
 if(last+STEP>now)return {state:"PENDING"};
 const b=bars.filter(x=>x.time>=first&&x.time<=last).sort((a,b)=>a.time-b.time);
 if(b.length!==HORIZON||b.some((x,i)=>x.time!==first+i*STEP||![x.open,x.high,x.low,x.close].every(finite)||x.low<=0||x.high<Math.max(x.open,x.close)||x.low>Math.min(x.open,x.close)))return {state:"MISSING_BARS"};
 const r=side*(e-stop0);
 const simulate=(method,stress)=>{
  let stop=stop0,remaining=q,partialNet=0,partial=false,ref=null,reason=null,exitAt=null;
  const slip=stress?.0016:.0005;
  const entryCost=entryFee+(stress?.0011*e*q:0);
  const fill=(price,qty)=>{const x=price*(1-side*slip);return side*qty*(x-e)-qty*x*fee;};
  for(let i=0;i<b.length;i++){
   const x=b[i],stopHit=side===1?x.low<=stop:x.high>=stop;
   const targetHit=side===1?x.high>=target:x.low<=target;
   const partialHit=side===1?x.high>=e+r:x.low<=e-r;
   if(stopHit){ref=side===1?Math.min(stop,x.open):Math.max(stop,x.open);reason="STOP";}
   else if(method==="PARTIAL"&&!partial&&partialHit){partialNet+=fill(e+side*r,q/2);remaining=q/2;partial=true;
    // No target and partial fill on the same ambiguous candle. Stop moves next bar.
    const be=(e+side*entryCost/q)/(1-side*fee)/(1-side*slip);stop=side===1?Math.max(stop,be):Math.min(stop,be);
   }else if(method!=="TRAILING"&&targetHit){ref=target;reason="TARGET";}
   if(!reason&&i===b.length-1){ref=x.close;reason="TIME";}
   if(reason){exitAt=x.time+STEP;break;}
   if((method==="TRAILING"||method==="PARTIAL"&&partial)&&side*(x.close-e)>=r){const n=x.close-side*r;stop=side===1?Math.max(stop,n):Math.min(stop,n);}
  }
  return {net:partialNet+fill(ref,remaining)-entryCost,reason,exitAt};
 };
 return {state:"MATCHED",fixed:simulate("FIXED",false),trailing:simulate("TRAILING",false),partial:simulate("PARTIAL",false),stressFixed:simulate("FIXED",true),stressTrailing:simulate("TRAILING",true),stressPartial:simulate("PARTIAL",true)};
}
export function summarizeExitComparisons(rows){
 const matched=rows.filter(r=>r.state==="MATCHED");
 const methods=Object.fromEntries(["fixed","trailing","partial","stressFixed","stressTrailing","stressPartial"].map(k=>{const a=matched.map(r=>r[k].net),gain=a.filter(x=>x>0).reduce((s,x)=>s+x,0),loss=-a.filter(x=>x<0).reduce((s,x)=>s+x,0);return [k,{n:a.length,net:a.reduce((s,x)=>s+x,0),wins:a.filter(x=>x>0).length,profitFactor:loss?gain/loss:null,expectancy:a.length?a.reduce((s,x)=>s+x,0)/a.length:null}];}));
 return {mode:"SAVED_V4_MATCHED_EXIT_RESEARCH",matched:matched.length,states:Object.fromEntries(["MATCHED","PENDING","MISSING_BARS","INELIGIBLE"].map(k=>[k,rows.filter(r=>r.state===k).length])),methods,realOrders:false,automaticPromotion:false,warning:"Same saved fixed-mode entry and quantity; first full 30m candle after entry, 12 bars; entry candle excluded, stop first, gap-aware stop; modeled 10bps exit fee and 5/16bps exit slippage plus saved entry fee and 11bps entry stress surcharge. Not actual fills; no borrow/funding, depth or portfolio model."};
}
