// Bounded, IN-MEMORY, read-only observations of ORIGINAL paper entry gates.
// Each sample is a scanner evaluation, NOT a rejected executable trade and
// NOT historical proof of a missed fill. Resets on service restart.
const validTime=n=>Number.isSafeInteger(n)&&n>0;
export class OriginalEntryGateObservations {
 constructor({sampleIntervalMs=1000,maxWindows=3,maxSamples=1000}={}){
  if(!validTime(sampleIntervalMs)||!validTime(maxWindows)||!validTime(maxSamples))
   throw Error("Invalid Original gate observation limits");
  this.sampleIntervalMs=sampleIntervalMs;
  this.maxWindows=maxWindows;this.maxSamples=maxSamples;this.windows=new Map();
 }
 observe(coin,book,reason,at=Date.now()){
  const signalAt=Number(book?.pendingSignalTime),side=Number(book?.pendingSignal);
  if(!/^[A-Z0-9]{2,16}$/.test(coin)||book?.position||
     !validTime(signalAt)||![-1,1].includes(side)||!validTime(at)||
     typeof reason!=="string"||!/^[-_A-Z0-9]{2,90}$/.test(reason))
   return false;
  const entries=this.windows.get(coin)??[];
  let record=entries.find(x=>x.signalAt===signalAt);
  if(!record){
   record={coin,signalAt,side:side===1?"LONG":"SHORT",firstSampleAt:null,
    lastSampleAt:null,samples:0,reasonSamples:{},savedEntryAt:null,capped:false};
   entries.push(record);
   while(entries.length>this.maxWindows)entries.shift();
   this.windows.set(coin,entries);
  }
  if(record.savedEntryAt||record.samples>=this.maxSamples){record.capped=true;return false;}
  if(record.lastSampleAt!==null&&at-record.lastSampleAt<this.sampleIntervalMs)return false;
  record.samples++;record.reasonSamples[reason]=(record.reasonSamples[reason]??0)+1;
  record.firstSampleAt??=at;record.lastSampleAt=at;
  return true;
 }
 saved(coin,signalAt,entryAt=Date.now()){
  if(!validTime(signalAt)||!validTime(entryAt))return false;
  const row=(this.windows.get(coin)??[]).find(x=>x.signalAt===signalAt);
  if(!row)return false;
  row.savedEntryAt=entryAt;return true;
 }
 snapshot(){
  return {mode:"READ_ONLY_ORIGINAL_ENTRY_GATE_OBSERVATIONS",ephemeral:true,
   liveOrders:false,sampleIntervalMs:this.sampleIntervalMs,
   maxWindowsPerCoin:this.maxWindows,
   rows:[...this.windows.entries()].map(([coin,windows])=>({coin,windows:windows.map(w=>({
    signalAt:w.signalAt,side:w.side,
    firstSampleAt:w.firstSampleAt,lastSampleAt:w.lastSampleAt,
    samples:w.samples,reasonSamples:{...w.reasonSamples},
    savedEntryAt:w.savedEntryAt,capped:w.capped
   }))})),
   note:"Observed Original quote/entry gate checks in this server process only. Sampling is bounded. Counts are quote checks, not individual missed trades, executable opportunities, or saved fills. No historical market depth was reconstructed."};
 }
}
