// Trigger V4 at the next fully closed 30-minute candle, never on an open one.
// The regular scan still handles retries and reconciliation.
export const V4_CANDLE_MS = 30 * 60 * 1000;
export const V4_CLOSE_GRACE_MS = 2500;
export function v4DueClosedBoundary(now, lastBoundary) {
  if (!Number.isSafeInteger(now) || now < V4_CLOSE_GRACE_MS) return null;
  const boundary = Math.floor((now - V4_CLOSE_GRACE_MS) / V4_CANDLE_MS) * V4_CANDLE_MS;
  return boundary > (lastBoundary ?? 0) ? boundary : null;
}
