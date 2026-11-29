// Independent persisted research counters, never an execution or trade ledger.
import {mkdir,readFile,writeFile,rename} from "node:fs/promises";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
const COINS=["LINK","OP","ETC","FIL"],ALTS=["BITGET","OKX"];
const keys=COINS.flatMap(c=>ALTS.map(v=>c+":"+v));
const blank=()=>({attempts:0,matched:0,excluded:0,cheaper:0,cheaperStress:0,sumSavingBps:0,sumStressSavingBps:0});
const valid=r=>r&&["attempts","matched","excluded","cheaper","cheaperStress"].every(k=>Number.isSafeInteger(r[k])&&r[k]>=0)&&r.attempts===r.matched+r.excluded&&r.cheaperStress<=r.cheaper&&r.cheaper<=r.matched&&["sumSavingBps","sumStressSavingBps"].every(k=>Number.isFinite(r[k]));
export class SpotVenueEvidence{
 constructor(dir,{clock=Date.now}={}){this.dir=dir;this.file=join(dir,"spot-venue-paired-research-v1.json");this.clock=clock;this.state=null;}
 async init(){
  await mkdir(this.dir,{recursive:true});
  try{this.state=JSON.parse(await readFile(this.file,"utf8"));}
  catch(e){if(e.code!=="ENOENT")throw e;this.state={version:1,startedAt:new Date(this.clock()).toISOString(),lastAt:null,rows:Object.fromEntries(keys.map(k=>[k,blank()]))};}
  if(this.state?.version!==1||!Number.isFinite(Date.parse(this.state.startedAt))||!keys.every(k=>valid(this.state.rows?.[k])))throw Error("INVALID_VENUE_EVIDENCE_STATE");
  return this;
 }
 async observe(coin,rows){
  if(!this.state||!COINS.includes(coin))return;
  const next=structuredClone(this.state),base=rows.find(r=>r.coin===coin&&r.venue==="BINANCE");
  const usable=(x,baseline)=>x&&!x.error&&x.depthComplete===true&&x.referenceUSDT===50&&x.modeledFeeBpsPerSide===10&&Number.isFinite(x.modeledImmediateRoundTripBps)&&x.modeledImmediateRoundTripBps>=0&&Number.isFinite(x.latencyMs)&&x.latencyMs>=0&&x.latencyMs<=1500&&Number.isFinite(x.receiptAgeMs)&&x.receiptAgeMs>=0&&x.receiptAgeMs<=1500&&(baseline?x.freshness==="SOURCE_TIME_UNVERIFIED":x.freshness==="FRESH_SNAPSHOT");
  for(const venue of ALTS){
   const alt=rows.find(r=>r.coin===coin&&r.venue===venue),c=next.rows[coin+":"+venue];
   c.attempts++;
   const mid=x=>(x.bid+x.ask)/2;
   if(!usable(base,true)||!usable(alt,false)||Math.abs(base.receiptAgeMs-alt.receiptAgeMs)>1000||!Number.isFinite(mid(base))||!Number.isFinite(mid(alt))||mid(base)<=0||Math.abs(mid(alt)/mid(base)-1)*10000>25){c.excluded++;continue;}
   const saving=base.modeledImmediateRoundTripBps-alt.modeledImmediateRoundTripBps,stress=saving-10;
   c.matched++;c.sumSavingBps+=saving;c.sumStressSavingBps+=stress;if(saving>0)c.cheaper++;if(stress>0)c.cheaperStress++;
  }
  next.lastAt=new Date(this.clock()).toISOString();
  const tmp=this.file+"."+randomUUID()+".tmp";await writeFile(tmp,JSON.stringify(next),{mode:0o600});await rename(tmp,this.file);this.state=next;
 }
 report(){
  return {mode:"PAIRED_SPOT_COST_RESEARCH_ONLY",startedAt:this.state?.startedAt??null,lastAt:this.state?.lastAt??null,referenceUSDT:50,assumedFeeBpsPerSide:10,alternativeExtraRoundTripStressBps:10,sourceTimeVerifiedForBinance:false,qualified:false,automaticRouting:false,rows:keys.map(k=>{const [coin,venue]=k.split(":"),c=this.state?.rows[k]??blank();return {coin,venue,...c,meanSavingBps:c.matched?c.sumSavingBps/c.matched:null,meanStressSavingBps:c.matched?c.sumStressSavingBps/c.matched:null};}),warning:"Same-sweep receipt-matched 50 USDT spot depth models, not executable short fills, PnL, or account-specific fees. Binance source timestamp unavailable. Positive savings are not proof of profitability."};
 }
}
