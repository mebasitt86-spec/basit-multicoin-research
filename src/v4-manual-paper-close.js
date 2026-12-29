// A nonsecret, explicit one-time paper-only close authorization.
// Never opens a position, never modifies risk or uses broker/order APIs.
export function parseManualPaperCloseRequest(raw,now,coins){
 try{
  if(typeof raw!=='string'||raw.length>256||!Number.isSafeInteger(now))return null;
  const x=JSON.parse(raw);
  if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).sort().join(',')!=='coin,entryAt,expiresAt,paperOnly,realOrders'||
     !coins.includes(x.coin)||x.paperOnly!==true||x.realOrders!==false||!Number.isSafeInteger(x.entryAt)||x.entryAt<=0||x.entryAt>now||
     !Number.isSafeInteger(x.expiresAt)||x.expiresAt<now||x.expiresAt-now>30*60000)return null;
  return Object.freeze({coin:x.coin,entryAt:x.entryAt,expiresAt:x.expiresAt,paperOnly:true,realOrders:false});
 }catch{return null}
}
