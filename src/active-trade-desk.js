// Authenticated, read-only unified view of the three active paper ledgers.
// User watchlist is browser-local; no order routing, live-trade recommendations,
// historical imports, or changes to saved trades.
import {selectiveV3Mark} from "./selective-v3-mark.js";
const ENGINES=["V4","V5","FAILED LONG"];
const timestamp=v=>typeof v==="number"?v:typeof v==="string"&&v.trim()?Date.parse(v):NaN;
const positive=v=>typeof v==="number"&&Number.isFinite(v)&&v>0;
const finite=v=>typeof v==="number"&&Number.isFinite(v);
const safe=(v)=>finite(v)?v:null;
const tradeId=(engine,coin,side,t)=>[engine,coin,side,t].join("|");
export function activeTradeDesk(groups,quotes,now=Date.now()){
 const open=[],closed=[],engines=[],invalid=[];
 for(const engine of ENGINES){
  const group=groups?.[engine];
  const stats={engine,available:!!group?.books,open:0,closed:0,realizedNetUSDT:group?.books?0:null,markedOpen:0,unrealizedNetUSDT:group?.books?0:null,wins:0,losses:0};
  const seen=new Set();
  for(const [coin,b] of Object.entries(group?.books??{})){
   if(!b)continue;
   if(!/^[A-Z0-9]{2,16}$/.test(coin)||b.coin!==coin){invalid.push({engine,coin,reason:"BOOK_IDENTITY"});continue;}
   const p=b.position,t=timestamp(p?.entryTime),side=p?.side===1?"LONG":p?.side===-1?"SHORT":null;
   if(p){
    if(!side||!Number.isSafeInteger(t)||t<=0||t>now||![p.entry,p.qty,p.stop,p.target].every(positive)){
     invalid.push({engine,coin,reason:"INVALID_POSITION"});
    }else{
     const mark=selectiveV3Mark(coin,p,quotes?.get?.(coin),group.costs,now);
     open.push({id:tradeId(engine,coin,side,t),engine,coin,side,entryAt:new Date(t).toISOString(),
      timeframe:b.timeframe,policy:p.signalPolicy??null,entry:p.entry,qty:p.qty,notional:p.qty*p.entry,
      stop:p.stop,target:p.target,riskBudgetUSDT:safe(p.riskBudgetUSDT),entryFee:safe(p.entryFee),
      mark,experimental:!!p.experimentalPilot||engine!=="V4"});
     stats.open++;
     if(mark.markStatus==="FRESH_EXECUTABLE_SIDE_ESTIMATE"&&finite(mark.netUnrealizedUSDT))stats.markedOpen++;
    }
   }
   for(const v of b.trades??[]){
    const start=timestamp(v.entryTime),end=timestamp(v.exitTime),id=tradeId(engine,coin,v.side,start);
    if(!["LONG","SHORT"].includes(v.side)||!Number.isSafeInteger(start)||start<=0||!Number.isSafeInteger(end)||end<start||end>now||
      ![v.entryPrice,v.exitPrice,v.qty].every(positive)||!finite(v.netPnl)||seen.has(id)){
      invalid.push({engine,coin,reason:"INVALID_OR_DUPLICATE_EXIT"});continue;
    }
    seen.add(id);
    closed.push({id,engine,coin,side:v.side,entryAt:new Date(start).toISOString(),exitAt:new Date(end).toISOString(),
     timeframe:v.timeframe??b.timeframe,policy:v.signalPolicy??null,entry:v.entryPrice,exit:v.exitPrice,qty:v.qty,
     stop:safe(v.savedStopAtExit),target:safe(v.savedTargetAtExit),netPnl:v.netPnl,reason:v.reason??"UNKNOWN",
     entryFee:safe(v.entryFee),exitFee:safe(v.exitFee),executionSource:v.executionSource??"UNKNOWN",experimental:!!v.experimentalPilot||engine!=="V4"});
    stats.closed++;stats.realizedNetUSDT+=v.netPnl;if(v.netPnl>0)stats.wins++;if(v.netPnl<0)stats.losses++;
   }
  }
  const rows=open.filter(x=>x.engine===engine);
  if(stats.available)stats.unrealizedNetUSDT=stats.open===stats.markedOpen?rows.reduce((a,x)=>a+x.mark.netUnrealizedUSDT,0):null;
  engines.push(stats);
 }
 open.sort((a,b)=>b.entryAt.localeCompare(a.entryAt));
 closed.sort((a,b)=>b.exitAt.localeCompare(a.exitAt));
 return {mode:"ACTIVE_PAPER_TRADE_DESK",paperOnly:true,realOrders:false,historyImported:false,asOf:new Date(now).toISOString(),
  open,closed,engines,invalidCount:invalid.length,retainedHistoryOnly:true,
  note:"Independent simulated ledgers. No recommendation or WEEX execution; compare the actual exchange contract, quote, fees, leverage and risk separately. No proof of profitability."};
}
