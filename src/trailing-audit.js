/** Observe a trailing stop change after its signal candle CLOSES. No execution logic. */
export function trailingUpdateEvent(position,oldStop,closedBarStart,intervalMs){
  if(position?.exitMode!=="atr_trail"||position.trailActive!==true)return null;
  const side=Number(position.side),next=Number(position.stop),before=Number(oldStop);
  if(![-1,1].includes(side)||!Number.isFinite(before)||!Number.isFinite(next)||!Number.isSafeInteger(closedBarStart)||
     !Number.isSafeInteger(intervalMs)||intervalMs<=0)return null;
  const tolerance=Math.max(Math.abs(before)*1e-12,1e-12);
  const moved=side===1?next>before+tolerance:next<before-tolerance;
  if(!moved)return null;
  return {side:side===1?"LONG":"SHORT",previousStop:before,newStop:next,
    effectiveFrom:new Date(closedBarStart+intervalMs).toISOString(),
    note:"ATR trailing stop recalculated on CLOSED candle; no same-candle replay or real order."};
}
