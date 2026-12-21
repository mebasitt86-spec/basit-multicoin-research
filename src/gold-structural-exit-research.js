// Independent paper-only stop-management comparison. Stops may tighten only
// on a completed candle; execution applies to the next bar.
const M=60000;
export function feeAdjustedBreakEven(entry,side,fee,execution){
 if(!(entry>0&&(side===1||side===-1)&&fee>=0&&fee<1&&execution>=0&&execution<1))throw Error("INVALID_BREAK_EVEN");
 return (entry*(1+side*fee)/(1-side*fee))/(1-side*execution);
}
export function frozenSwingTargetsAtClose(input){
 const out=new Map();let bucket=[],groups=[],highs=[],lows=[],last=null;
 for(const b of input){
  if(last!==null&&b.t-last!==M){bucket=[];groups=[];highs=[];lows=[];}last=b.t;
  highs=highs.filter(x=>x.price>b.h&&b.t-x.at<6*60*M);
  lows=lows.filter(x=>x.price<b.l&&b.t-x.at<6*60*M);
  if(b.t%(5*M)===0)bucket=[];bucket.push(b);
  if((b.t+M)%(5*M)===0&&bucket.length===5&&bucket.every((x,i)=>x.t===bucket[0].t+i*M)){
   groups.push({h:Math.max(...bucket.map(x=>x.h)),l:Math.min(...bucket.map(x=>x.l)),at:b.t+M});
   if(groups.length>3)groups.shift();
   if(groups.length===3){const [a,p,c]=groups;
    if(p.h>a.h&&p.h>c.h)highs.push({price:p.h,at:c.at});
    if(p.l<a.l&&p.l<c.l)lows.push({price:p.l,at:c.at});
   }
  }
  out.set(b.t,{highs:highs.map(x=>x.price),lows:lows.map(x=>x.price)});
 }
 return out;
}
export function initialSwingTrigger(levels,side,entry,target){
 const prices=side===1?levels?.highs?.filter(x=>x>entry&&x<target):levels?.lows?.filter(x=>x<entry&&x>target);
 if(!prices?.length)return null;
 return side===1?Math.min(...prices):Math.max(...prices);
}
export function updateProtectiveStop(position,closedBar,fee,exec,mode){
 if(mode==="STATIC"||position.trailDone||closedBar.t<=position.at)return false;
 const {side,entry,stop,initialRiskDistance,swingTrigger}=position;
 const proposed=feeAdjustedBreakEven(entry,side,fee,exec);
 if(side*(proposed-stop)<=0||side*(closedBar.c-proposed)<=0)return false;
 const trigger=mode==="IMMEDIATE_1R"?entry+side*initialRiskDistance:swingTrigger;
 if(trigger===null||trigger===undefined||side*(closedBar.c-trigger)<=0)return false;
 position.stop=proposed;position.trailDone=true;return true;
}
