// Defensive ORIGINAL-only new-entry sizing by RECENT VERIFIED EXIT DIRECTION.
// A losing LONG is NOT permission to open a SHORT, and historical wins are
// not proof of a future edge. No saved state, signals or positions are changed.
const LOOKBACK_MS=72*60*60*1000;
const EXCLUDE=new Set(["SUI","NIGHT","XAU","XAG","TON"]);
const RULES=Object.freeze({lookbackHours:72,minExitsPerSide:15,
 minCoinsPerSide:5,minUtcExitDaysPerSide:2,
 minLossRate:0.60,minNegativeNetUSDT:15,
 maxRiskPct:0.10,maxExposurePct:3,
 minNetReferenceR:1.35});
const round=v=>Math.round(v*1000)/1000;
const time=v=>typeof v==="string"?Date.parse(v):NaN;
function collect(state,now){
 const sides={LONG:[],SHORT:[]},seen=new Set();
 for(const [coin,profile] of Object.entries(state?.coins??{})){
  if(EXCLUDE.has(coin)||profile?.enabled!==true)continue;
  const trades=state.paper?.[coin]?.trades;
  if(!Array.isArray(trades))continue;
  for(const tr of trades){
   if(!["LONG","SHORT"].includes(tr?.side)||tr.coin!==coin)continue;
   const exitAt=time(tr.exitTime),entryAt=time(tr.entryTime);
   if(!Number.isFinite(exitAt)||exitAt>now||exitAt<now-LOOKBACK_MS||
     !Number.isFinite(entryAt)||entryAt>exitAt||
     !Number.isFinite(tr.netPnl)||
     !Number.isFinite(tr.entryFee)||tr.entryFee<0||
     !Number.isFinite(tr.exitFee)||tr.exitFee<0||
     tr.entryExecutionSource!=="OBSERVED_SPOT_BOOK"||
     tr.executionSource!=="BINANCE_SPOT_BEST_BID_ASK")continue;
   const key=coin+"|"+tr.side+"|"+entryAt+"|"+exitAt;
   if(seen.has(key))continue;seen.add(key);
   sides[tr.side].push({coin,net:tr.netPnl,
     utcDay:new Date(exitAt).toISOString().slice(0,10)});
  }
 }
 return sides;
}
export function originalDirectionalLossDefense(state,now=Date.now()){
 const empty=side=>({side,verifiedExits:0,distinctCoins:0,distinctUtcExitDays:0,
  losses:0,wins:0,netUSDT:0,lossRate:null,active:false,
  reason:"INSUFFICIENT_VERIFIED_DIRECTIONAL_EVIDENCE"});
 const report={mode:"ORIGINAL_RECENT_DIRECTIONAL_DEFENSE_PAPER_ONLY",
  paperOnly:true,liveOrders:false,lookbackHours:RULES.lookbackHours,
  thresholds:{...RULES},directions:{LONG:empty("LONG"),SHORT:empty("SHORT")},
  activeSides:[],newEntriesOnly:true,existingPositionsUnchanged:true,
  savedProfilesUnchanged:true,noCooldown:true,noReversal:true,
  challengerUntouched:true,selectiveV3Untouched:true,
  provenProfitability:false};
 if(!Number.isFinite(now)||now<=0||!state?.coins||!state?.paper)return report;
 const sides=collect(state,now);
 for(const side of ["LONG","SHORT"]){
  const rows=sides[side],verifiedExits=rows.length;
  const distinctCoins=new Set(rows.map(x=>x.coin)).size,
   distinctUtcExitDays=new Set(rows.map(x=>x.utcDay)).size;
  const losses=rows.filter(x=>x.net<0).length,
   wins=rows.filter(x=>x.net>0).length;
  const netUSDT=round(rows.reduce((a,x)=>a+x.net,0));
  const lossRate=verifiedExits?round(losses/verifiedExits):null;
  const enough=verifiedExits>=RULES.minExitsPerSide&&
   distinctCoins>=RULES.minCoinsPerSide&&
   distinctUtcExitDays>=RULES.minUtcExitDaysPerSide;
  const active=enough&&netUSDT<=-RULES.minNegativeNetUSDT&&
   losses/verifiedExits>=RULES.minLossRate;
  const reason=!enough?"INSUFFICIENT_VERIFIED_DIRECTIONAL_EVIDENCE":
   active?"RECENT_WIDESPREAD_VERIFIED_SIDE_LOSS":"DIRECTIONAL_DEFENSE_NOT_TRIGGERED";
  report.directions[side]={side,verifiedExits,distinctCoins,distinctUtcExitDays,
   losses,wins,netUSDT,lossRate,active,reason};
  if(active)report.activeSides.push(side);
 }
 return report;
}
export function effectiveDirectionalEntryLimits(profile,entryLimits={},report,side){
 if(!["LONG","SHORT"].includes(side)||report?.directions?.[side]?.active!==true)
  return {profile,entryLimits,active:false,side:null};
 return {profile:{...profile,
   riskPct:Math.min(Number(profile.riskPct),RULES.maxRiskPct),
   maxExposurePct:Math.min(Number(profile.maxExposurePct),RULES.maxExposurePct)},
  entryLimits:{...entryLimits,
   minNetReferenceR:Math.max(Number(entryLimits.minNetReferenceR??1),RULES.minNetReferenceR)},
  active:true,side,cap:{riskPct:RULES.maxRiskPct,
   maxExposurePct:RULES.maxExposurePct,minNetReferenceR:RULES.minNetReferenceR}};
}
