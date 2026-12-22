// Trigger V4 at the next fully closed 30-minute candle, never on an open one.
// The regular scan still handles retries and reconciliation.
export const V4_CANDLE_MS = 30 * 60 * 1000;
export const V4_CLOSE_GRACE_MS = 2500;
export function v4DueClosedBoundary(now, lastBoundary) {
  if (!Number.isSafeInteger(now) || now < V4_CLOSE_GRACE_MS) return null;
  const boundary = Math.floor((now - V4_CLOSE_GRACE_MS) / V4_CANDLE_MS) * V4_CANDLE_MS;
  return boundary > (lastBoundary ?? 0) ? boundary : null;
}

// Bitget gold uses a slower periodic probe as a fallback. Prioritize the new
// fully closed 30m bar when the prior consecutive bar is already saved.
// Short bounded retries handle exchange publication lag without historical replay.
export function bitgetGoldBoundaryAttempt(now,lastBar,previous=null){
 const boundary=v4DueClosedBoundary(now,null);
 if(boundary===null||now-boundary>45000||
    !Number.isSafeInteger(lastBar)||lastBar!==boundary-2*V4_CANDLE_MS)return null;
 const p=previous?.boundary===boundary?previous:null;
 if(p&&(p.attempts>=3||now-p.at<6000))return null;
 return {boundary,attempts:(p?.attempts??0)+1,at:now};
}
