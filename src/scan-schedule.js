import {INTERVAL_MS} from "./config.js";

/** A schedule controls how quickly completed candles are discovered; it does not invent intrabar fills. */
export function validateScanMinutes(value) {
  const n=Number(value);
  if(!Number.isInteger(n)||n<1||n>1440) {
    throw new Error("AUTO_SCAN_INTERVAL_MINUTES must be an integer from 1 to 1440");
  }
  return n;
}

/** If no new completed bar exists, there is nothing for the closed-candle engine to execute. */
export function hasUnprocessedClosedBar(lastProcessedTime,timeframe,now=Date.now()) {
  const interval=INTERVAL_MS[timeframe];
  if(!interval||!Number.isFinite(now))throw new Error("Invalid scan timeframe or clock");
  if(lastProcessedTime===null||lastProcessedTime===undefined)return true;
  if(!Number.isSafeInteger(lastProcessedTime)||lastProcessedTime<0)throw new Error("Invalid saved lastProcessedTime");
  const lastClosedStart=Math.floor(now/interval)*interval-interval;
  return lastClosedStart>lastProcessedTime;
}
