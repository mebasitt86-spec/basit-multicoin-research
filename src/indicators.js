export function ema(values, length) {
  const out=Array(values.length).fill(null); if(values.length<length)return out;
  let sum=0;for(let i=0;i<length;i++)sum+=values[i];
  let last=sum/length;out[length-1]=last;
  const k=2/(length+1);
  for(let i=length;i<values.length;i++) {last=(values[i]-last)*k+last;out[i]=last;}
  return out;
}
export function rsi(closes,length=14) {
  const out=Array(closes.length).fill(null);if(closes.length<=length)return out;
  let gain=0,loss=0;
  for(let i=1;i<=length;i++){const d=closes[i]-closes[i-1];gain+=Math.max(d,0);loss+=Math.max(-d,0);}
  gain/=length;loss/=length;
  out[length]=loss===0?(gain===0?50:100):100-100/(1+gain/loss);
  for(let i=length+1;i<closes.length;i++) {
    const d=closes[i]-closes[i-1];gain=(gain*(length-1)+Math.max(d,0))/length;loss=(loss*(length-1)+Math.max(-d,0))/length;
    out[i]=loss===0?(gain===0?50:100):100-100/(1+gain/loss);
  }
  return out;
}
export function atr(candles,length=14) {
  const trs=candles.map((b,i)=>i===0?b.high-b.low:Math.max(b.high-b.low,Math.abs(b.high-candles[i-1].close),Math.abs(b.low-candles[i-1].close)));
  const out=Array(candles.length).fill(null);if(candles.length<length)return out;
  let a=trs.slice(0,length).reduce((x,y)=>x+y,0)/length;out[length-1]=a;
  for(let i=length;i<candles.length;i++){a=(a*(length-1)+trs[i])/length;out[i]=a;}return out;
}
