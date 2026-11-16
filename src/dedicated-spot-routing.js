// Spot market subscription must follow the current independent paper engine,
// not archived Original profile settings. No ledger writes or broker actions.
export function shouldObserveSpotCoin(coin,profiles,{suiEnabled=false,nightEnabled=false}={}){
 if(coin==="SUI")return suiEnabled===true;
 if(coin==="NIGHT")return nightEnabled===true;
 return profiles?.[coin]?.enabled===true;
}
export function quotePaperPosition(coin,originalBooks,suiBook,nightBook){
 // Read-only touch auditing must never watch retired Original positions.
 return coin==="SUI"?suiBook?.position??null:
   coin==="NIGHT"?nightBook?.position??null:
   originalBooks?.[coin]?.position??null;
}
