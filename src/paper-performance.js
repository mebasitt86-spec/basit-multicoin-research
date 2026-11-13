/** Analytics use ONLY saved, completed simulated trades. Never create or modify a fill. */
export function summarizePaperBook(book, profile={}){
  if(!book)return null;
  const items=Array.isArray(book.trades)?book.trades:[];
  const trades=items.filter(t=>t&&t.netPnl!=null&&
    (typeof t.netPnl!=="string"||t.netPnl.trim()!=="")&&
    Number.isFinite(Number(t.netPnl))&&t.exitTime);
  const initialCapital=Number(book.capital);
  const seed=Number.isFinite(initialCapital)&&initialCapital>0?initialCapital:1000;
  let net=0,wins=0,losses=0,flat=0,grossWin=0,grossLoss=0,peak=seed,equity=seed,maxDD=0;
  let stops=0,trailStops=0,targets=0,timeExits=0,opposite=0,fallback=0;
  const ordered=trades.slice().sort((a,b)=>Date.parse(a.exitTime)-Date.parse(b.exitTime));
  let durationSum=0,durationCount=0;
  for(const t of ordered){
    const pnl=Number(t.netPnl);net+=pnl;equity+=pnl;peak=Math.max(peak,equity);
    maxDD=Math.max(maxDD,peak-equity);
    if(pnl>0){wins++;grossWin+=pnl;}
    else if(pnl<0){losses++;grossLoss+=-pnl;}else flat++;
    const reason=String(t.reason??"").toUpperCase();
    if(reason.includes("TRAIL_STOP"))trailStops++;
    else if(reason.includes("STOP"))stops++;
    else if(reason.includes("TARGET"))targets++;
    else if(reason.includes("TIME"))timeExits++;
    else if(reason.includes("OPPOSITE"))opposite++;
    if(reason.includes("FALLBACK"))fallback++;
    const start=Date.parse(t.entryTime),end=Date.parse(t.exitTime);
    if(Number.isFinite(start)&&Number.isFinite(end)&&end>=start){
      durationSum+=(end-start)/60000;durationCount++;
    }
  }
  const n=ordered.length;
  const profitFactor=grossLoss>0?grossWin/grossLoss:null;
  const maxDrawdownPct=seed>0?100*maxDD/seed:null;
  const status=n<30?"INSUFFICIENT_FORWARD_TRADES":
    (net>0&&profitFactor!==null&&profitFactor>=1.2&&maxDrawdownPct<=10?
      "FORWARD_WATCH_ONLY":"NEGATIVE_OR_UNCERTAIN");
  return {trades:n,wins,losses,flat,winRatePct:n?100*wins/n:null,netPnl:net,
    avgWin:wins?grossWin/wins:null,avgLoss:losses?-grossLoss/losses:null,
    expectancy:n?net/n:null,profitFactor,maxClosedDrawdownPct:maxDrawdownPct,
    meanHoldMinutes:durationCount?durationSum/durationCount:null,
    initialCapital:seed,realizedEquity:book.realizedEquity!==null&&book.realizedEquity!==undefined&&
      String(book.realizedEquity).trim()!==""&&Number.isFinite(Number(book.realizedEquity))?
      Number(book.realizedEquity):null,
    open:!!book.position,exitMode:profile.exitMode??null,strategy:profile.strategy??null,
    timeframe:profile.timeframe??book.timeframe??null,
    exits:{stops,trailStops,targets,timeExits,opposite,fallback},
    sampleLimited:items.length>=300,
    status,note:"Read-only saved PAPER trade sample; no funding/borrow fees, true broker execution or unobserved slippage. No automatic strategy promotion."};
}
