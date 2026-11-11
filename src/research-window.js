import {INTERVAL_MS} from "./config.js";

const DAY=86400000;
const FOUR_HOURS=4*60*60000;

export function validateDays(days){
  if(!Number.isInteger(days)||days<52||days>60)throw Error("days must be 52–60 (60 days recommended)");
  return days;
}

export function alignedRange(now,days){
  validateDays(days);
  // Every timeframe ends at the same completed 4-hour boundary in UTC.
  const endExclusive=Math.floor(now/FOUR_HOURS)*FOUR_HOURS;
  return {startInclusive:endExclusive-days*DAY,endExclusive};
}

export function requestedBars(timeframe,days){
  const interval=INTERVAL_MS[timeframe];
  if(!interval)throw Error("Invalid timeframe");
  validateDays(days);
  const required=Math.ceil(days*DAY/interval)+120;
  if(required>6000)throw Error("Requested lookback exceeds provider 6,000-bar safety cap");
  return required;
}

export function cropToRange(bars,timeframe,range){
  const interval=INTERVAL_MS[timeframe];
  if(!interval)throw Error("Invalid timeframe");
  return bars.filter(b=>b.time>=range.startInclusive && b.time+interval<=range.endExclusive);
}
