// Independent paper-only entry timing comparison. Setup is from completed bar;
// entry may use the next bar's open or strict break of the already closed bar.
export function entryTiming(setup,bar,mode){
 const s=setup.side,trigger=s===-1?setup.bar.l:setup.bar.h,stop=setup.stop??(s===-1?setup.bar.h:setup.bar.l);
 const anchor=mode==="NEXT_OPEN_CHASE_CAP"?setup.bar.c:trigger;
 let raw;
 if(mode==="NEXT_OPEN_CHASE_CAP")raw=bar.o;
 else {if(!(s===-1?bar.l<trigger:bar.h>trigger))return null;raw=s===-1?Math.min(bar.o,trigger):Math.max(bar.o,trigger);}
 if(mode!=="BREAK_BASELINE"){
  const distance=s*(anchor-stop);
  if(!(distance>0))return {reason:"INVALID_SETUP_ANCHOR_RISK"};
  if(s*(raw-anchor)>distance*.25)return {reason:"ADVERSE_CHASE_OVER_QUARTER_R"};
 }
 return {raw};
}
