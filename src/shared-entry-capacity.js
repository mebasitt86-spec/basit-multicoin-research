// Read-only mirror of source-engine admission/capacity rules for shared research.
// Never reserves a position or mutates a strategy book.
import {v4PortfolioEntrySlot,V4_STANDARD_MIN_NET_REFERENCE_R,
 V4_SWEEP_SHORT_PILOT_MIN_NET_REFERENCE_R} from "./v4-portfolio-entry-slots.js";
import {v4PolicyEntryGate} from "./v4-entry-policy.js";

const POSITION_LIMITS=Object.freeze({
 V4_FREQ_LONG:{max:4,reason:"V4_FREQUENCY_MAX_OPEN_POSITIONS",scope:"V4_FREQUENCY_LONG_ALL_MARKETS",minimumNetReferenceR:1.15},
 V4_FREQ_SHORT:{max:4,reason:"V4_FREQUENCY_MAX_OPEN_POSITIONS",scope:"V4_FREQUENCY_SHORT_ALL_MARKETS",minimumNetReferenceR:1.15},
 V5:{max:2,reason:"V5_SHADOW_TWO_POSITION_LIMIT",scope:"V5_ALL_MARKETS",minimumNetReferenceR:1.2},
 SELECTIVE_REVERSAL_V3:{max:2,reason:"V3_FORWARD_CAPACITY_REACHED",scope:"V3_ALL_MARKETS",minimumNetReferenceR:1},
 FAILED_LONG_PILOT:{max:2,reason:"FAILED_LONG_PILOT_TWO_POSITION_LIMIT",scope:"FAILED_LONG_ALL_MARKETS",minimumNetReferenceR:1.25}
});
function limitedResult(books,cohort,max,reason,scope){
 const openPositions=cohort.filter(symbol=>books?.[symbol]?.position).length;
 return {scope,openPositions,maxOpenPositions:max,available:openPositions<max,reason,
  capacityBlocked:openPositions>=max};
}
export function sourceEntryCapacity({
 engine,coin,books={},book=null,expanded=false,baseCoins=[],expansionCoins=[],
 allowedSides=null
}={}){
 if(engine==="V4_ACTIVE"){
  const positions=Object.values(books??{}).map(x=>x?.position).filter(Boolean);
  if(coin&&books?.[coin]?.position)return {
   scope:"V4_ACTIVE_PER_MARKET_ONLY",openPositions:positions.length,
   sameSideOpenPositions:positions.filter(x=>Number(x.side)===Number(book?.pendingSignal)).length,
   maxOpenPositions:null,maxSameSidePositions:null,available:false,
   reason:"V4_MARKET_ALREADY_OPEN",pilot:false,policyAllowed:true,
   capacityBlocked:false,marketOccupied:true,minimumNetReferenceR:
    book?.pendingSignalPolicy==="V4_SWEEP_RECLAIM_SHORT"?
     V4_SWEEP_SHORT_PILOT_MIN_NET_REFERENCE_R:V4_STANDARD_MIN_NET_REFERENCE_R
  };
  const policy=v4PolicyEntryGate(book?.pendingSignal,book?.pendingSignalPolicy);
  if(!policy.allowed)return {scope:"V4_POLICY_ADMISSION",openPositions:positions.length,
   maxOpenPositions:null,available:false,reason:policy.reason,
   minimumNetReferenceR:book?.pendingSignalPolicy==="V4_SWEEP_RECLAIM_SHORT"?
    V4_SWEEP_SHORT_PILOT_MIN_NET_REFERENCE_R:V4_STANDARD_MIN_NET_REFERENCE_R,
   policyAllowed:false,capacityBlocked:false};
  const slot=v4PortfolioEntrySlot(positions,book);
  return {scope:"V4_ACTIVE_PER_MARKET_ONLY",openPositions:positions.length,
   sameSideOpenPositions:slot.sameSide??null,maxOpenPositions:null,
   maxSameSidePositions:null,available:true,reason:slot.reason,pilot:false,
   minimumNetReferenceR:slot.minimumNetReferenceR??V4_STANDARD_MIN_NET_REFERENCE_R,
   policyAllowed:true,capacityBlocked:false};
 }
 if(POSITION_LIMITS[engine]){
  const rule=POSITION_LIMITS[engine];
  return {...limitedResult(books,Object.keys(books??{}),rule.max,rule.reason,rule.scope),
   minimumNetReferenceR:rule.minimumNetReferenceR??1};
 }
 if(["V8","V8A","V8B","V9","V10","V11"].includes(engine)){
  const expansion=engine==="V8"&&expanded===true&&expansionCoins.includes(coin);
  return {...limitedResult(books,expansion?expansionCoins:baseCoins,
   expansion?1:2,expansion?"V8_EXPANSION_ONE_POSITION_LIMIT":"V8_SHADOW_TWO_POSITION_LIMIT",
   expansion?"V8_EXPANSION_COHORT":"V8_ORIGINAL_COHORT"),
   minimumNetReferenceR:1.3};
 }
 if(Array.isArray(allowedSides)&&!allowedSides.includes(Number(book?.pendingSignal))){
  return {scope:engine+"_DIRECTION",openPositions:0,maxOpenPositions:null,
   available:false,reason:"SOURCE_ENGINE_DIRECTION_NOT_ALLOWED",
   minimumNetReferenceR:1,capacityBlocked:false};
 }
 return {scope:"PER_MARKET_ONLY",openPositions:0,maxOpenPositions:null,
  available:true,reason:"NO_GLOBAL_POSITION_CAP",minimumNetReferenceR:1,
  capacityBlocked:false};
}
