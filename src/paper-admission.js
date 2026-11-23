// V2 paper-only admission: avoid putting every independent coin book on the
// same market side. These ledgers are NOT a single exchange-funded portfolio.
// Existing positions and exits are NEVER rejected by this entry-only gate.
export const MAX_PAPER_OPEN_POSITIONS_PER_ENGINE=5;
export const MAX_PAPER_SAME_SIDE_POSITIONS_PER_ENGINE=3;

export function paperEngineAdmission(books,options={}){
 const excluded=new Set(options.excludedCoins??["SUI","NIGHT","XAU","XAG"]);
 const requested=options.candidateSide;
 const hasCandidate=requested!==undefined&&requested!==null;
 const candidateSide=requested==="LONG"?1:requested==="SHORT"?-1:Number(requested);
 const empty={allowed:false,reason:"INVALID_ENGINE_BOOKS",openCount:null,
  limit:MAX_PAPER_OPEN_POSITIONS_PER_ENGINE,openCoins:[],
  sideLimit:MAX_PAPER_SAME_SIDE_POSITIONS_PER_ENGINE,openLong:null,openShort:null,
  candidateSide:hasCandidate?requested:null,paperOnly:true,realOrders:false};
 if(!books||typeof books!=="object"||Array.isArray(books))return empty;
 const live=Object.entries(books).filter(([coin,book])=>!excluded.has(coin)&&book?.position!=null);
 const openCoins=live.map(([coin])=>coin).sort();
 const openCount=live.length,openLong=live.filter(([,b])=>Number(b.position.side)===1).length,
  openShort=live.filter(([,b])=>Number(b.position.side)===-1).length;
 const invalidOpenSide=live.some(([,b])=>![-1,1].includes(Number(b.position.side)));
 const sideCount=candidateSide===1?openLong:openShort;
 let reason="ENGINE_CAPACITY_AVAILABLE",allowed=true;
 if(invalidOpenSide){allowed=false;reason="INVALID_SAVED_POSITION_SIDE_FAIL_CLOSED";}
 else if(openCount>=MAX_PAPER_OPEN_POSITIONS_PER_ENGINE){allowed=false;reason="ENGINE_POSITION_CAP_REACHED";}
 else if(hasCandidate&&![-1,1].includes(candidateSide)){allowed=false;reason="INVALID_CANDIDATE_SIDE";}
 else if(hasCandidate&&sideCount>=MAX_PAPER_SAME_SIDE_POSITIONS_PER_ENGINE){
  allowed=false;reason=candidateSide===1?"ENGINE_LONG_CONCENTRATION_LIMIT":"ENGINE_SHORT_CONCENTRATION_LIMIT";
 }
 return {allowed,reason,openCount,limit:MAX_PAPER_OPEN_POSITIONS_PER_ENGINE,
  sideLimit:MAX_PAPER_SAME_SIDE_POSITIONS_PER_ENGINE,openLong,openShort,openCoins,
  candidateSide:hasCandidate?candidateSide:null,
  paperOnly:true,realOrders:false,
  note:"Caps only NEW positions per independent simulated engine. It does not prove correlation, diversification or profitability; saved positions and exits remain active."};
}
