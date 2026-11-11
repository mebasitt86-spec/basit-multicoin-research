// Shared conservative exit logic for historical and forward paper simulation.
// The current candle's high/low may improve the stop only AFTER that bar closes.
// Consequently a raised stop is not eligible to fill during the same candle.
export function exitDecision(position,bar){
  const p=position;
  const hitStop=p.side===1?bar.low<=p.stop:bar.high>=p.stop;
  const fixed=p.exitMode!=="atr_trail";
  const hitTarget=fixed && (p.side===1?bar.high>=p.target:bar.low<=p.target);
  if(hitStop){
    const raw=p.side===1?Math.min(bar.open,p.stop):Math.max(bar.open,p.stop);
    return {rawPrice:raw,reason:p.trailActive?"TRAIL_STOP":"STOP"};
  }
  if(hitTarget){
    const raw=p.side===1?Math.max(bar.open,p.target):Math.min(bar.open,p.target);
    return {rawPrice:raw,reason:"TARGET"};
  }
  return null;
}

export function updateTrailAfterClose(position,bar,closedAtr,profile){
  if(position.exitMode!=="atr_trail" || !Number.isFinite(closedAtr) || closedAtr<=0)return false;
  const p=position;
  const initial=p.riskDistance;
  if(!Number.isFinite(initial)||initial<=0)return false;
  const activated=p.trailActive||p.side*(bar.close-p.entry)>=(p.trailActivateR??profile.trailActivateR??1.5)*initial;
  if(!activated)return false;
  p.trailActive=true;
  p.favorableExtreme=p.favorableExtreme===undefined?(p.side===1?bar.high:bar.low):
    (p.side===1?Math.max(p.favorableExtreme,bar.high):Math.min(p.favorableExtreme,bar.low));
  const raw=p.favorableExtreme-p.side*(p.trailAtr??profile.trailAtr??2.2)*closedAtr;
  // Avoid creating a stop already on the wrong side of the closing price.
  const eligible=p.side===1?Math.min(raw,bar.close*(1-0.0001)):Math.max(raw,bar.close*(1+0.0001));
  const improved=p.side===1?Math.max(p.stop,eligible):Math.min(p.stop,eligible);
  p.stop=improved;
  return true;
}
