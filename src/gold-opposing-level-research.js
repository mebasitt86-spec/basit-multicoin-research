// Research-only causal opposing-level gate. No orders or active system integration.
const M=60000,D=86400000;
export function opposingLevelsAtClose(input,{ttlMs=2*D}={}){
 const out=new Map();let recent=[],bucket=[],highs=[],lows=[],last=null;
 for(const b of input){
  if(last!==null&&b.t-last!==M){recent=[];bucket=[];highs=[];lows=[];}last=b.t;
  // Once traversed, a historical level is not fresh; reset certified state on any gap.
  highs=highs.filter(x=>b.h<x.price&&b.t-x.at<ttlMs);
  lows=lows.filter(x=>b.l>x.price&&b.t-x.at<ttlMs);
  if(b.t%(15*M)===0)bucket=[];bucket.push(b);
  if((b.t+M)%(15*M)===0&&bucket.length===15&&bucket.every((x,i)=>x.t===bucket[0].t+i*M)){
   recent.push({h:Math.max(...bucket.map(x=>x.h)),l:Math.min(...bucket.map(x=>x.l)),at:b.t+M});
   if(recent.length>3)recent.shift();
   if(recent.length===3){const [a,p,c]=recent;
    if(p.h>a.h&&p.h>c.h)highs.push({price:p.h,at:c.at});
    if(p.l<a.l&&p.l<c.l)lows.push({price:p.l,at:c.at});
   }
  }
  out.set(b.t,{highs:highs.map(x=>x.price),lows:lows.map(x=>x.price)});
 }
 return out;
}
export function hasRoom(levels,side,entry,target){
 const beyond=side===1?levels?.highs?.filter(x=>x>entry):levels?.lows?.filter(x=>x<entry);
 if(!beyond?.length)return false;
 const opposing=side===1?Math.min(...beyond):Math.max(...beyond);
 // 1 tick buffer, contract pricePlace=2. No invented target in uncharted price.
 return side*(opposing-target)>=.01;
}
