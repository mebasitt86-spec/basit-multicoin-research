// Diagnostic only. No orders, signals, gate edits, notifier sends or ledger writes.
export const V4_MANUAL_COPY_REVISION="V4_MANUAL_COPY_OBSERVATION_20261228";
export const REACTION_DELAYS_MS=Object.freeze([15000,30000,60000]);
export function sampleManualCopy({coin,entryAt,deliveredAt,due,now,position,quote}){
 const result={revision:V4_MANUAL_COPY_REVISION,coin,entryAt,deliveredAt,due,observedAt:now,delayMs:due-deliveredAt,paperOnly:true,realOrders:false,changesTradingRules:false,copyValidated:false};
 const finish=(state,extra={})=>({...result,state,...extra});
 if(now<due||now-due>1000)return finish("TIMING_UNAVAILABLE");
 if(!position||position.entryTime!==entryAt)return finish("ORIGINAL_POSITION_NOT_OPEN");
 if(position.side!==-1||position.exitMode!=="fixed"||![position.qty,position.stop,position.target,position.entry,position.entryFee,position.defensiveMinimumNetReferenceR].every(Number.isFinite)||!(position.qty>0&&position.target>0&&position.target<position.stop&&position.entry>0&&position.entryFee>=0&&position.defensiveMinimumNetReferenceR>=1))return finish("PLAN_UNAVAILABLE");
 if(!quote||quote.coin!==coin||quote.symbol!==coin+"USDT"||!Number.isSafeInteger(quote.receivedAt)||quote.receivedAt<deliveredAt||quote.receivedAt>now||now-quote.receivedAt>1500||![quote.bid,quote.ask,quote.bidQty,quote.askQty].every(Number.isFinite)||!(quote.bid>0&&quote.ask>=quote.bid&&quote.bidQty>=0&&quote.askQty>=0))return finish("QUOTE_UNAVAILABLE");
 const {bid,ask,bidQty,askQty}=quote;
 const spreadBps=(ask-bid)/((bid+ask)/2)*10000;
 const extra={bid,ask,bidQty,askQty,spreadBps,quoteAt:quote.receivedAt,quoteAgeMs:now-quote.receivedAt,quoteSource:quote.source??null,originalEntry:position.entry,stop:position.stop,target:position.target,originalQty:position.qty,minimumNetR:position.defensiveMinimumNetReferenceR};
 if(ask>=position.stop||ask<=position.target)return finish("BRACKET_TOUCHED",extra);
 if(spreadBps>18)return finish("SPREAD_TOO_WIDE",extra);
 if(bidQty<position.qty||askQty<position.qty)return finish("INSUFFICIENT_TOP_BOOK",extra);
 const fee=position.entryFee/(position.entry*position.qty);
 const calc=slip=>{
  const entry=bid*(1-slip),stop=position.stop*(1+slip),target=position.target*(1+slip);
  const risk=stop-entry+fee*(entry+stop),reward=entry-target-fee*(entry+target);
  return risk>0&&Number.isFinite(risk)&&Number.isFinite(reward)?reward/risk:null;
 };
 const ordinaryR=calc(.0005),stressR=calc(.0019);
 return finish("OBSERVED_PAPER_QUOTE",{...extra,ordinaryR,stressR,ordinaryMeetsOriginalFloor:ordinaryR!==null&&ordinaryR>=extra.minimumNetR,stressMeetsOriginalFloor:stressR!==null&&stressR>=extra.minimumNetR});
}
export class V4ManualCopyObserver{
 constructor({getPosition,getQuote,emit,clock=Date.now,schedule=setTimeout}){
  Object.assign(this,{getPosition,getQuote,emit,clock,schedule});this.active=new Set();
 }
 acknowledge(event){
  if(event?.engine!=="V4"||event.kind!=="ENTRY"||!Number.isSafeInteger(event.entryAt)||!Number.isSafeInteger(event.deliveredAt)||event.entryAt>event.deliveredAt||!(/^[A-Z0-9]{2,16}$/.test(event.coin??"")))return;
  const key=event.coin+"|"+event.entryAt;
  if(this.active.has(key)||this.active.size>=31)return;
  this.active.add(key);
  let pending=REACTION_DELAYS_MS.length;
  for(const delay of REACTION_DELAYS_MS){
   const due=event.deliveredAt+delay;
   let rearmed=0,finished=false;
   const complete=sample=>{
    if(finished)return;
    finished=true;
    try{this.emit(sample);}catch{}
    finally{if(--pending===0)this.active.delete(key);}
   };
   const observerError=()=>complete({revision:V4_MANUAL_COPY_REVISION,coin:event.coin,entryAt:event.entryAt,deliveredAt:event.deliveredAt,due,observedAt:this.clock(),state:"OBSERVER_ERROR",paperOnly:true,realOrders:false,changesTradingRules:false,copyValidated:false});
   const arm=ms=>{
    try{this.schedule(observe,ms)?.unref?.();}catch{observerError();}
   };
   const observe=()=>{
    if(finished)return;
    try{
     const now=this.clock();
     // A wall-clock timer can run 1ms early. Do not sample or backdate.
     // Bound retries in case of a stalled or backwards wall clock.
     if(now<due&&rearmed<3){rearmed++;arm(Math.max(1,due-now));return;}
     if(now<due||now-due>1000){complete(sampleManualCopy({...event,due,now}));return;}
     complete(sampleManualCopy({...event,due,now,position:this.getPosition(event.coin),quote:this.getQuote(event.coin)}));
    }catch{observerError();}
   };
   arm(Math.max(0,due-this.clock()));
  }
 }
}
