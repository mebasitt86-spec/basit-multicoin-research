// PAPER-only admission for each engine's independent saved ledgers.
// Existing open positions are never closed or modified by this gate.
export const MAX_PAPER_OPEN_POSITIONS_PER_ENGINE=5;

export function paperEngineAdmission(books,options={}){
 const excluded=new Set(options.excludedCoins??["SUI","NIGHT"]);
 if(!books||typeof books!=="object"||Array.isArray(books))
  return {allowed:false,reason:"INVALID_ENGINE_BOOKS",openCount:null,
   limit:MAX_PAPER_OPEN_POSITIONS_PER_ENGINE,openCoins:[],paperOnly:true};
 const openCoins=Object.entries(books).filter(([coin,book])=>
   !excluded.has(coin)&&book?.position!=null).map(([coin])=>coin).sort();
 const openCount=openCoins.length,allowed=openCount<MAX_PAPER_OPEN_POSITIONS_PER_ENGINE;
 return {allowed,reason:allowed?"ENGINE_CAPACITY_AVAILABLE":"ENGINE_POSITION_CAP_REACHED",
  openCount,limit:MAX_PAPER_OPEN_POSITIONS_PER_ENGINE,openCoins,paperOnly:true};
}
