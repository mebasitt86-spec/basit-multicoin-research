// Verified source-engine entry capacity rules used only by the shared research observer.
// These checks mirror source engines; they do not reserve or change source positions.
export function sourceEntryCapacity({
  engine,coin,books={},expanded=false,baseCoins=[],expansionCoins=[]
}={}){
  let scope,maxOpenPositions,cohort,reason;
  if(engine==="V5"){
    scope="V5_ALL_MARKETS";
    maxOpenPositions=2;
    cohort=Object.keys(books??{});
    reason="V5_SHADOW_TWO_POSITION_LIMIT";
  }else if(["V8","V8A","V8B","V9","V10","V11"].includes(engine)){
    const expansion=engine==="V8"&&expanded===true&&expansionCoins.includes(coin);
    scope=expansion?"V8_EXPANSION_COHORT":"V8_ORIGINAL_COHORT";
    maxOpenPositions=expansion?1:2;
    cohort=expansion?expansionCoins:baseCoins;
    reason=expansion?"V8_EXPANSION_ONE_POSITION_LIMIT":"V8_SHADOW_TWO_POSITION_LIMIT";
  }else return null;
  const openPositions=cohort.filter(symbol=>books?.[symbol]?.position).length;
  return {
    scope,openPositions,maxOpenPositions,
    available:openPositions<maxOpenPositions,
    reason
  };
}
