// Isolated V4 ACTIVE paper ledger. Old engines stay on disk as archives.
// Only NEW forward 30m candle signals are saved; no historical paper fills.
import {mkdir,readFile,writeFile,rename} from "node:fs/promises";
import {resolve,join} from "node:path";
import {randomUUID} from "node:crypto";
import {COINS,NON_BINANCE,V4_EXPANSION_SPOT_COINS,defaultCoinConfig} from "./config.js";
import {advancePaper} from "./paper.js";
import {applySpotPaperEntry} from "./spot-paper-entry.js";
import {applySpotPaperExit,applyManualSpotPaperExit} from "./spot-paper-exit.js";
import {summarizePaperBook} from "./paper-performance.js";
import {hasUnprocessedClosedBar} from "./scan-schedule.js";
import {activeRegimeV4Signals,v4RetestSignals,v4TrendShortVolumeFrequencyCanary,V4_RETEST_REVISION} from "./active-regime-v4-signals.js";
import {v4SweepShortQualityShadowEvidence,V4_SWEEP_SHORT_QUALITY_SHADOW} from "./v4-sweep-short-quality-shadow.js";
import {v4AnchoredEntryPlan,anchoredEntryCohorts,v4ObservedAnchorEvidence} from "./v4-anchored-entry.js";
import {selectiveV3Mark} from "./selective-v3-mark.js";
import {v4PolicyEntryGate,v4PolicyEntryGuardStatus} from "./v4-entry-policy.js";
import {v4SavedForwardAttribution} from "./v4-forward-attribution.js";
import {v4PortfolioOverlapResearch} from "./v4-portfolio-overlap-research.js";
import {v4LossDefense,applyV4LossDefense} from "./v4-loss-defense.js";
import {v4SignalFunnel,recordV4QuoteGate,v4BlockedPolicyEvents} from "./v4-signal-funnel.js";
import {v4AnnotateUnfilledFirstDenial} from "./v4-unfilled-denial-evidence.js";
import {auditV4PortfolioPositions} from "./v4-position-integrity.js";
import {v4PortfolioEntrySlot,v4EntryAdmissionForSlot,
 V4_NORMAL_MAX_SAME_SIDE,V4_MAX_TOTAL,V4_SWEEP_SHORT_PILOT_MAX_SAME_SIDE,
 V4_SWEEP_SHORT_PILOT_ID,V4_TREND_SHORT_PILOT_ID,V4_SWEEP_SHORT_PILOT_RISK_PCT,
 V4_SWEEP_SHORT_PILOT_MAX_EXPOSURE_PCT,
 V4_SWEEP_SHORT_PILOT_MIN_NET_REFERENCE_R,
 V4_STANDARD_MIN_NET_REFERENCE_R} from "./v4-portfolio-entry-slots.js";

export const ACTIVE_V4_EXPANSION_COINS=Object.freeze([...V4_EXPANSION_SPOT_COINS]);
export const ACTIVE_V4_UNIVERSE_EXPANSION_ID="V4_UNIVERSE_EXPANSION_20261213";
export const ACTIVE_V4_COINS=Object.freeze([
 ...COINS.filter(c=>!NON_BINANCE.has(c)&&c!=="TON"),
 ...V4_EXPANSION_SPOT_COINS
]);
export const ACTIVE_V4_EXPERIMENT="ACTIVE_REGIME_SWEEP_CONFIRMATION_V4_20261124";
const TF="30m";
const profileFor=coin=>({
 ...defaultCoinConfig(coin),enabled:true,timeframe:TF,
 strategy:"regime_adaptive",direction:"normal",
 riskPct:0.15,maxExposurePct:5,stopAtr:1.7,targetAtr:3.1,
 exitMode:"fixed",maxHoldingBars:32,
 comment:"V4: verified 30m closed trend reclaim or OHLC sweep rejection. Forward-only, unproven."
});
const create=()=>({
 version:1,experiment:ACTIVE_V4_EXPERIMENT,
 startedAt:new Date().toISOString(),paperOnly:true,realOrders:false,
 profiles:Object.fromEntries(ACTIVE_V4_COINS.map(coin=>[coin,profileFor(coin)])),
 books:Object.fromEntries(ACTIVE_V4_COINS.map(c=>[c,null])),
 universeExpansionAt:Date.now()
});
export class ActiveRegimeV4Paper{
 constructor(dir,{retestEntries=false,anchoredEntries=false}={}){this.retestEntries=retestEntries;this.anchoredEntries=anchoredEntries&&retestEntries;this.dir=resolve(dir);this.file=join(this.dir,"active-regime-v4-paper.json");
  this.state=null;this.queue=Promise.resolve();this.lastGate=new Map();this.gateStats=new Map();this.defenseCache=null; }
 async init(){
  await mkdir(this.dir,{recursive:true});let data;
  try{data=JSON.parse(await readFile(this.file,"utf8"));}
  catch(e){if(e.code!=="ENOENT")throw e;}
  if(!data)data=create();
  else {
   if(data.version!==1||data.experiment!==ACTIVE_V4_EXPERIMENT||
      !data.paperOnly||data.realOrders!==false||!data.profiles||!data.books)
    throw Error("V4 saved ledger incompatible; no reset or history import");
   // Append only approved markets. Existing profile and book objects are untouched.
   for(const coin of ACTIVE_V4_EXPANSION_COINS){
    if(!Object.hasOwn(data.profiles,coin))data.profiles[coin]=profileFor(coin);
    if(!Object.hasOwn(data.books,coin))data.books[coin]=null;
   }
   if(ACTIVE_V4_COINS.some(c=>!data.profiles[c]||
      data.profiles[c].coin!==c||data.profiles[c].timeframe!==TF||
      data.books[c]?.coin&&data.books[c].coin!==c||
      data.books[c]?.timeframe&&data.books[c].timeframe!==TF)||
      Object.keys(data.books).some(c=>!ACTIVE_V4_COINS.includes(c))){
    throw Error("V4 saved ledger incompatible; no reset or history import");
   }
   if(!Number.isSafeInteger(data.universeExpansionAt)||data.universeExpansionAt<=0)
    data.universeExpansionAt=Date.now();
  }
  if(this.retestEntries&&data.entryRevisionAt===undefined)data.entryRevisionAt=Date.now();
  if(data.entryRevisionAt!==undefined&&(!Number.isSafeInteger(data.entryRevisionAt)||data.entryRevisionAt<=0))throw Error("INVALID_V4_ENTRY_REVISION");
  if(this.anchoredEntries&&data.anchoredEntryAt===undefined)data.anchoredEntryAt=Date.now();
  if(data.anchoredEntryAt!==undefined&&(!Number.isSafeInteger(data.anchoredEntryAt)||data.anchoredEntryAt<data.entryRevisionAt))throw Error("INVALID_V4_ANCHORED_REVISION");
  this.state=data;await this.#save();return this;
 }
 async #save(state=this.state){
  const name=join(this.dir,".active-v4-"+randomUUID()+".tmp");
  await writeFile(name,JSON.stringify(state),{mode:0o600});
  await rename(name,this.file);
 }
 async #edit(change){
  const job=this.queue.then(async()=>{
   const draft=structuredClone(this.state),r=change(draft);
   if(r?.changed!==true)return r;
   // Readers (including the notifier) see only durable saved state.
   await this.#save(draft);this.state=draft;return r;
  });this.queue=job.catch(()=>{});return job;
 }
 needsScan(coin,now=Date.now()){
  return !!this.state?.profiles?.[coin]&&
   hasUnprocessedClosedBar(this.state.books[coin]?.lastProcessedTime??null,TF,now);
 }
 async scan(coin,bars,costs={},now=Date.now()){
  if(!this.state?.profiles?.[coin])return {changed:false,reason:"NOT_ACTIVE_V4_COIN"};
  return this.#edit(d=>{
   const previous=d.books[coin];
   if(previous?.lastProcessedTime!=null&&
      bars?.at(-1)?.time<=previous.lastProcessedTime)
    return {changed:false,reason:"NO_NEW_CLOSED_CANDLE"};
   if(!hasUnprocessedClosedBar(previous?.lastProcessedTime??null,TF,now))
    return {changed:false,reason:"ALREADY_PROCESSED"};
   const signals=this.retestEntries?v4RetestSignals(bars,d.entryRevisionAt):activeRegimeV4Signals(bars),p=d.profiles[coin];
   // Research-only latest-candle comparison. Never supplied to advancePaper.
   const frequencyCanary=this.retestEntries?
    v4TrendShortVolumeFrequencyCanary(bars,d.entryRevisionAt,signals):null;
   const sweepShortQualityShadow=this.retestEntries?
    v4SweepShortQualityShadowEvidence(bars,signals):null;
   // Historical evidence gate affects only NEW signals. It never changes
   // saved positions, original entry records or the underlying candles.
   const effectiveSignals=signals.signals.map((side,i)=>
    side&&v4PolicyEntryGate(side,signals.policies[i]).allowed?side:0);
   const next=advancePaper(previous,bars,p,costs,{
    quoteDrivenEntries:true,signals:effectiveSignals,
    signalPolicies:signals.policies});
   // Stamp a finished unfilled window using an actually observed first quote
   // rejection, if one exists. Unknown stays unknown across restarts.
   v4AnnotateUnfilledFirstDenial(next.book,previous,this.gateStats.get(coin));
   const blocked=v4BlockedPolicyEvents(bars,signals.signals,effectiveSignals,
    signals.policies,previous?.lastProcessedTime??null);
   if(blocked.length)
    next.book.events=[...(next.book.events??[]),...blocked].slice(-800);
   if(this.anchoredEntries){
    next.book.pendingEntryPlan=null;
    if(next.book.pendingSignal&&next.book.pendingSignalTime+1800000>d.anchoredEntryAt)
     next.book.pendingEntryPlan=v4AnchoredEntryPlan(bars,signals.latestDecision,next.book,p,now);
   }
   delete next.book.pendingSweepShortQualityShadow;
   if(sweepShortQualityShadow&&next.book.pendingSignal===-1&&
      next.book.pendingSignalPolicy===V4_SWEEP_SHORT_QUALITY_SHADOW.policy&&
      next.book.pendingSignalTime===bars.at(-1)?.time)
    next.book.pendingSweepShortQualityShadow=structuredClone(sweepShortQualityShadow);
   d.books[coin]=next.book;
   return {changed:true,kind:"CLOSED_CANDLE_SCAN",coin,
    processed:new Date(next.book.lastProcessedTime).toISOString(),
    savedBars:next.newCandles,blockedPolicySignals:blocked.length,
    pending:next.book.pendingSignal===1?"LONG":
      next.book.pendingSignal===-1?"SHORT":null,
    policy:next.book.pendingSignalPolicy??null,
    blockedLatestPolicy:signals.signals.at(-1)!==0&&
     effectiveSignals.at(-1)===0?signals.policies.at(-1):null,
    guard:v4PolicyEntryGuardStatus().version,
    frequencyCanary,sweepShortQualityShadow,
    latestDecision:signals.latestDecision?{...signals.latestDecision,
     policyAdmission:signals.latestDecision.side?v4PolicyEntryGate(signals.latestDecision.side,signals.latestDecision.policy):null,
     effectiveSide:effectiveSignals.at(-1)}:null,
    newPaperHistoryOnly:true,brokerOrders:false};
  });
 }
 lossDefense(now=Date.now()){
  // Cache only for a fixed saved state and monotonic time; future-dated rows must not become silently eligible.
  if(this.defenseCache?.state!==this.state||this.defenseCache.now!==now){
   this.defenseCache={state:this.state,now,value:v4LossDefense(this.state?.books,now)};
  }
  return this.defenseCache.value;
 }
 // One-time exact paper position close, separate from ordinary trading rules.
 // The caller must supply a previously authorized, expiring identity. Natural
 // stops/targets take priority and the serialized ledger write remains atomic.
 async closeRequestedPaperPosition(request,coin,quote,costs={},clock=Date.now){
  if(!request||request.coin!==coin||request.paperOnly!==true||request.realOrders!==false||
     !Number.isSafeInteger(request.entryAt)||!Number.isSafeInteger(request.expiresAt)||
     !ACTIVE_V4_COINS.includes(coin)||!this.state?.books?.[coin]?.position||
     this.state.books[coin].position.entryTime!==request.entryAt||clock()>request.expiresAt)
   return {changed:false,reason:"MANUAL_CLOSE_NOT_REQUESTED_FOR_POSITION"};
  return this.#edit(d=>{
   const now=clock(),book=d.books[coin];
   if(!book?.position||book.position.entryTime!==request.entryAt||now>request.expiresAt)
    return {changed:false,reason:"MANUAL_CLOSE_REQUEST_EXPIRED_OR_POSITION_CHANGED"};
   const r=applyManualSpotPaperExit(book,quote,costs,now,{maxAgeMs:1500,maxSpreadBps:18},request.entryAt);
   if(!r.changed)return r;
   d.books[coin]=r.book;this.lastGate.set(coin,{at:now,reason:r.reason});
   return {changed:true,coin,kind:"EXIT",side:r.trade.side,price:r.trade.exitPrice,netPnl:r.trade.netPnl,reason:r.trade.reason,
    policy:r.trade.signalPolicy,manualPaperClose:r.trade.manualPaperClose===true,independentV4:true,liveOrders:false};
  });
 }
 async observedQuote(coin,quote,costs={},now=Date.now()){
  const book=this.state?.books?.[coin],profile=this.state?.profiles?.[coin];
  if(!book||!profile)return {changed:false,reason:"WAITING_FOR_NEW_V4_CANDLE"};
  if(quote?.coin!==coin||quote?.symbol!==coin+"USDT")
   return {changed:false,reason:"QUOTE_SYMBOL_MISMATCH"};
  const limits={maxAgeMs:1500,maxSpreadBps:18,
   minNetReferenceR:V4_STANDARD_MIN_NET_REFERENCE_R};
  const anchorLimits=(b,d)=>this.anchoredEntries&&b.pendingSignal&&b.pendingSignalTime+1800000>d.anchoredEntryAt?{requireAnchoredPlan:true,anchoredEntryPlan:b.pendingEntryPlan}:{};
  const snapshot=this.state,active=Object.values(snapshot.books)
   .map(b=>b?.position).filter(Boolean);
  const side=Number(book.pendingSignal);
  // A persisted invalidation is terminal for this exact signal. Preserve the
  // pending record until candle expiry for ledger evidence, but do not count
  // every subsequent tick as a separate admission failure or retry the plan.
  const terminal=book.pendingEntryPlan;
  if(!book.position&&[-1,1].includes(side)&&terminal?.signalAt===book.pendingSignalTime&&
     terminal?.side===side&&Number.isSafeInteger(terminal?.invalidatedAt)){
   if(this.lastGate.get(coin)?.reason!=="ANCHOR_STRUCTURE_INVALIDATED")
    this.lastGate.set(coin,{at:terminal.invalidatedAt,reason:"ANCHOR_STRUCTURE_INVALIDATED"});
   return {changed:false,reason:"ANCHOR_PLAN_INVALID",terminal:true};
  }
  // Audit only actual pending V4 quote admission attempts.
  // The entry decision and saved ledger are unchanged.
  const denyEntry=(reason,hasSignal=true,signalBook=book)=>{
   if(hasSignal){
    this.lastGate.set(coin,{at:now,reason});
    recordV4QuoteGate(this.gateStats,coin,reason,now,signalBook);
   }
   return {changed:false,reason};
  };
  let preflightAdmission=null;
  if(!book.position){
   if([-1,1].includes(side)){
    const policyGate=v4PolicyEntryGate(side,book.pendingSignalPolicy);
    if(!policyGate.allowed)return denyEntry(policyGate.reason);
   }
   const slot=v4PortfolioEntrySlot(active,book);
   if(!slot.allowed)
    return denyEntry(slot.reason,[-1,1].includes(side));
   preflightAdmission=v4EntryAdmissionForSlot(profile,slot);
   if([-1,1].includes(side))preflightAdmission=applyV4LossDefense(preflightAdmission,this.lossDefense(now),book.pendingSignalPolicy);
  }
  const check=book.position?
   applySpotPaperExit(book,quote,costs,now,limits):
   applySpotPaperEntry(book,quote,preflightAdmission.profile,costs,now,
    {...limits,minNetReferenceR:preflightAdmission.minimumNetReferenceR,...anchorLimits(book,snapshot)});
  if(!check.changed){
   // Idle quote ticks must never erase a meaningful blocked-entry reason.
   if(check.reason!=="NO_VERIFIED_CLOSED_SIGNAL"&&
      check.reason!=="ALREADY_IN_POSITION"){
    this.lastGate.set(coin,{at:now,reason:check.reason});
    if([-1,1].includes(side)&&!book.position)
     recordV4QuoteGate(this.gateStats,coin,check.reason,now,book,check.entryQuality?{
      netR:check.entryQuality.referenceRewardRisk,
      minimumNetR:preflightAdmission?.minimumNetReferenceR,
      quoteAt:quote.receivedAt,bid:quote.bid,ask:quote.ask}:null);
   }
   if(check.reason==="ANCHOR_STRUCTURE_INVALIDATED")return this.#edit(d=>{
    const current=d.books[coin],plan=current?.pendingEntryPlan;
    if(current?.position||!plan||plan.invalidatedAt!==null||plan.signalAt!==book.pendingSignalTime)return check;
    const again=applySpotPaperEntry(current,quote,d.profiles[coin],costs,now,{...limits,...anchorLimits(current,d)});
    if(again.reason!=="ANCHOR_STRUCTURE_INVALIDATED")return check;
    const anchorEvidence=v4ObservedAnchorEvidence(plan,quote,now);
    plan.invalidatedAt=now;current.events=[...(current.events??[]),{time:new Date(now).toISOString(),type:"ANCHOR_ENTRY_INVALIDATED",signalTime:plan.signalAt,reason:check.reason,anchorEvidence}].slice(-800);
    return {changed:true,kind:"ENTRY_PLAN_INVALIDATED",coin,reason:check.reason,anchorEvidence};
   });
   return check;
  }
  return this.#edit(d=>{
   const current=d.books[coin];
   if(!current)return {changed:false,reason:"V4_BOOK_NOT_READY"};
   let committedSlot=null,committedAdmission=null,committedDefense=null;
   if(!current.position){
    // Recheck after serialized writes; the third-short permission and
    // HALF-risk sizing must be evaluated against the actual latest portfolio.
    if([-1,1].includes(Number(current.pendingSignal))){
     const gate=v4PolicyEntryGate(Number(current.pendingSignal),
       current.pendingSignalPolicy);
     if(!gate.allowed)return denyEntry(gate.reason,true,current);
    }
    const open=Object.values(d.books).map(b=>b?.position).filter(Boolean);
    committedSlot=v4PortfolioEntrySlot(open,current);
    if(!committedSlot.allowed)
     return denyEntry(committedSlot.reason,
      [-1,1].includes(Number(current.pendingSignal)),current);
    committedAdmission=v4EntryAdmissionForSlot(d.profiles[coin],committedSlot);
    if([-1,1].includes(Number(current.pendingSignal))){committedDefense=v4LossDefense(d.books,now);committedAdmission=applyV4LossDefense(committedAdmission,committedDefense,current.pendingSignalPolicy);}
   }
   const r=current.position?
    applySpotPaperExit(current,quote,costs,now,limits):
    applySpotPaperEntry(current,quote,committedAdmission.profile,costs,now,
     {...limits,minNetReferenceR:committedAdmission.minimumNetReferenceR,...anchorLimits(current,d)});
   if(!r.changed)return r;
   if(!current.position&&r.position){
     if(ACTIVE_V4_EXPANSION_COINS.includes(coin)){
      const expansion={id:ACTIVE_V4_UNIVERSE_EXPANSION_ID,coin,
       activatedAt:new Date(d.universeExpansionAt).toISOString(),
       forwardOnly:true,paperOnly:true,realOrders:false,autoPromotion:false};
      r.position.universeExpansion=expansion;
      r.book.position.universeExpansion=expansion;
      const entryEvent=r.book.events?.at(-1);
      if(entryEvent?.type==="PAPER_ENTRY")entryEvent.universeExpansion=expansion;
     }
    const shadow=current.pendingSweepShortQualityShadow;
    if(shadow&&r.book?.position?.signalPolicy===V4_SWEEP_SHORT_QUALITY_SHADOW.policy){
     r.book.position.sweepShortQualityShadow=structuredClone(shadow);
     const entryEvent=r.book.events?.at(-1);
     if(entryEvent?.type==="PAPER_ENTRY")entryEvent.sweepShortQualityShadow=structuredClone(shadow);
    }
    delete r.book.pendingSweepShortQualityShadow;
   }
   if(!current.position&&r.position&&committedDefense){
    const evidence={version:committedDefense.version,mode:committedDefense.mode,riskPct:committedAdmission.profile.riskPct,maxExposurePct:committedAdmission.profile.maxExposurePct,lossStreak:committedDefense.lossStreak};
    r.position.lossDefense=evidence;r.book.position.lossDefense=evidence;
    const event=r.book.events?.at(-1);if(event?.type==="PAPER_ENTRY")event.lossDefense=evidence;
    if(committedAdmission.policyRiskContainment){
     const containment=structuredClone(committedAdmission.policyRiskContainment);
     r.position.policyRiskContainment=containment;r.book.position.policyRiskContainment=containment;
     if(event?.type==="PAPER_ENTRY")event.policyRiskContainment=containment;
    }
   }
   if(committedSlot?.pilot&&r.position){
    // Only a fresh, cost-qualified observed quote can save a pilot entry.
    // Add explicit attribution; never change any existing saved trade.
    const pilot={id:committedSlot.reason,
     riskPct:V4_SWEEP_SHORT_PILOT_RISK_PCT,
     maxExposurePct:V4_SWEEP_SHORT_PILOT_MAX_EXPOSURE_PCT,
     minimumNetReferenceR:V4_SWEEP_SHORT_PILOT_MIN_NET_REFERENCE_R,
     forwardOnly:true,noRealOrders:true};
    r.position.experimentalPilot=pilot;
    r.book.position.experimentalPilot=pilot;
    const lastEvent=r.book.events?.at(-1);
    if(lastEvent?.type==="PAPER_ENTRY")lastEvent.experimentalPilot=pilot;
   }
   const anchorEvidence=!current.position&&r.position?v4ObservedAnchorEvidence(r.position.entryPlan,quote,now,r.position):null;
   if(anchorEvidence){const event=r.book.events?.at(-1);if(event?.type==="PAPER_ENTRY")event.anchorEvidence=anchorEvidence;}
   d.books[coin]=r.book;
   this.lastGate.set(coin,{at:now,reason:r.reason});
   return {changed:true,coin,kind:r.trade?"EXIT":"ENTRY",
    side:r.trade?.side??(r.position?.side===1?"LONG":"SHORT"),
    price:r.trade?.exitPrice??r.position?.entry??null,
    ...(anchorEvidence?{anchorEvidence}:{}),
    netPnl:r.trade?.netPnl??null,
    policy:r.trade?.signalPolicy??r.position?.signalPolicy??null,
    experimentalPilot:r.position?.experimentalPilot??r.trade?.experimentalPilot??null,
    sweepShortQualityShadow:r.position?.sweepShortQualityShadow??r.trade?.sweepShortQualityShadow??null,
    policyRiskContainment:r.position?.policyRiskContainment??r.trade?.policyRiskContainment??null,
    independentV4:true,liveOrders:false};
  });
 }
 coinHistory(coin){
  if(!ACTIVE_V4_COINS.includes(coin))return null;
  const book=this.state?.books?.[coin],p=this.state?.profiles?.[coin];
  return {mode:"ACTIVE_V4_ONLY_SAVED_COIN_HISTORY",coin,engine:"regime_v4_forward",
   timeframe:TF,policy:ACTIVE_V4_EXPERIMENT,
   paperOnly:true,liveOrders:false,oldRecordsIncluded:false,
   initialCapitalUSDT:book?.capital??1000,
   realizedEquityUSDT:book?.realizedEquity??1000,
   retainedClosed:book?.trades?.length??0,
   trades:(book?.trades??[]).map(t=>({...t,engine:"regime_v4_forward"})),
   historicalBacktestsIncluded:false,archiveAvailableInActiveAPI:false,
   warning:"Only saved V4 forward simulated exits. Older strategy data archived and omitted."};
 }

 sweepShortQualityShadowReport(){
  const trades=ACTIVE_V4_COINS.flatMap(coin=>(this.state?.books?.[coin]?.trades??[]))
   .filter(t=>t?.signalPolicy===V4_SWEEP_SHORT_QUALITY_SHADOW.policy);
  const tagged=trades.filter(t=>t?.sweepShortQualityShadow?.id===V4_SWEEP_SHORT_QUALITY_SHADOW.id);
  const metric=rows=>{
   const wins=rows.filter(t=>Number(t.netPnl)>0),losses=rows.filter(t=>Number(t.netPnl)<0);
   const net=rows.reduce((sum,t)=>sum+Number(t.netPnl??0),0);
   const grossWin=wins.reduce((sum,t)=>sum+Number(t.netPnl),0);
   const grossLoss=losses.reduce((sum,t)=>sum+Math.abs(Number(t.netPnl)),0);
   return {closed:rows.length,wins:wins.length,losses:losses.length,
    netUSDT:Number(net.toFixed(6)),
    expectancyUSDT:rows.length?Number((net/rows.length).toFixed(6)):null,
    profitFactor:grossLoss?Number((grossWin/grossLoss).toFixed(4)):null};
  };
  const passed=tagged.filter(t=>t.sweepShortQualityShadow.candidatePass===true);
  const filtered=tagged.filter(t=>t.sweepShortQualityShadow.candidatePass===false);
  const open=ACTIVE_V4_COINS.map(coin=>this.state?.books?.[coin]?.position)
   .filter(p=>p?.signalPolicy===V4_SWEEP_SHORT_QUALITY_SHADOW.policy&&
    p?.sweepShortQualityShadow?.id===V4_SWEEP_SHORT_QUALITY_SHADOW.id);
  const pending=ACTIVE_V4_COINS.map(coin=>this.state?.books?.[coin])
   .filter(b=>b?.pendingSignal===-1&&b?.pendingSignalPolicy===V4_SWEEP_SHORT_QUALITY_SHADOW.policy&&
    b?.pendingSweepShortQualityShadow?.id===V4_SWEEP_SHORT_QUALITY_SHADOW.id);
  return {...V4_SWEEP_SHORT_QUALITY_SHADOW,
   actualForwardSweepShortClosed:trades.length,
   taggedForwardClosed:tagged.length,
   unclassifiedForwardClosed:trades.length-tagged.length,
   candidatePass:{...metric(passed),open:open.filter(p=>p.sweepShortQualityShadow.candidatePass===true).length},
   candidateWouldFilter:{...metric(filtered),open:open.filter(p=>p.sweepShortQualityShadow.candidatePass===false).length},
   taggedOpen:open.length,pendingTaggedSetups:pending.length,
   sampleQualifiedForProfitClaims:false,
   paperOnly:true,realOrders:false,changesActiveSignals:false,
   note:"Compares outcomes of actual saved forward V4 sweep-short trades by whether the shadow 0.75x retest-volume rule would pass. Older untagged trades remain unclassified; no candidate trade is created."
  };
 }
 snapshot(now=Date.now(),quotes=null,costs={}){
  let closed=0,open=0,realizedNet=0,initialized=0,marked=0;
  // Transparent, separately attributed paper pilot results. An older saved
  // V4 sweep short can never be silently relabeled as a new pilot fill.
  const pilotTrades=ACTIVE_V4_COINS.flatMap(c=>
   (this.state?.books?.[c]?.trades??[]).filter(t=>
    t?.experimentalPilot?.id===V4_SWEEP_SHORT_PILOT_ID));
  const pilotOpen=ACTIVE_V4_COINS.filter(c=>
   this.state?.books?.[c]?.position?.experimentalPilot?.id===
    V4_SWEEP_SHORT_PILOT_ID).length;
  const trendPilotTrades=ACTIVE_V4_COINS.flatMap(c=>(this.state?.books?.[c]?.trades??[]).filter(t=>t?.experimentalPilot?.id===V4_TREND_SHORT_PILOT_ID));
  const trendPilotOpen=ACTIVE_V4_COINS.filter(c=>this.state?.books?.[c]?.position?.experimentalPilot?.id===V4_TREND_SHORT_PILOT_ID).length;
  const marksByCoin={};
  const coins=ACTIVE_V4_COINS.map(coin=>{
   const b=this.state?.books?.[coin],p=this.state?.profiles?.[coin];
   const stats=summarizePaperBook(b,p);
   if(b){initialized++;closed+=b.trades?.length??0;
    realizedNet+=b.realizedEquity-b.capital;}
   if(b?.position)open++;
   const mark=b?.position?
    selectiveV3Mark(coin,b.position,quotes?.get?.(coin),costs,now):null;
   if(mark?.markStatus==="FRESH_EXECUTABLE_SIDE_ESTIMATE")marked++;
   marksByCoin[coin]=mark;
   const pos=b?.position;
   return {coin,enabled:true,initialized:!!b,timeframe:TF,
    universeExpansion:ACTIVE_V4_EXPANSION_COINS.includes(coin)?{id:ACTIVE_V4_UNIVERSE_EXPANSION_ID,forwardOnly:true,paperOnly:true,realOrders:false,autoPromotion:false}:null,
    strategy:"v4_regime_pullback_or_sweep",currentPolicy:b?.pendingSignalPolicy??null,
    pending:b?.pendingSignal===1?"LONG":b?.pendingSignal===-1?"SHORT":null,
    lastProcessedAt:b?.lastProcessedTime!=null?new Date(b.lastProcessedTime).toISOString():null,
    lastGate:this.lastGate.get(coin)??null,
    open:pos?{side:pos.side===1?"LONG":"SHORT",
     entry:pos.entry,qty:pos.qty,stop:pos.stop,target:pos.target,
     enteredAt:new Date(pos.entryTime).toISOString(),policy:pos.signalPolicy,
     riskBudgetUSDT:pos.riskBudgetUSDT??null,
     experimentalPilot:pos.experimentalPilot??null,universeExpansion:pos.universeExpansion??null}:null,
    mark,
    initialCapitalUSDT:b?.capital??1000,recordedEquityUSDT:b?.realizedEquity??1000,
    realizedNetUSDT:b?b.realizedEquity-b.capital:0,
    closed:b?.trades?.length??0,profitFactor:stats?.profitFactor??null,
    winRatePct:stats?.winRatePct??null,
    lastExits:(b?.trades??[]).slice(-5).map(t=>({
     side:t.side,entryTime:t.entryTime,exitTime:t.exitTime,
     entryPrice:t.entryPrice,exitPrice:t.exitPrice,qty:t.qty,
     netPnl:t.netPnl,reason:t.reason,policy:t.signalPolicy,
     entryFee:t.entryFee,exitFee:t.exitFee,
     plannedStopLossAtEntryUSDT:t.plannedStopLossAtEntryUSDT??null,riskBudgetUSDT:t.riskBudgetUSDT??null,riskBudgetBreachedAtExit:t.riskBudgetBreachedAtExit??null,
     entrySpreadBps:t.entrySpreadBps??null,exitSpreadBps:t.exitSpreadBps??null,
     savedStopAtExit:t.savedStopAtExit??null,
     savedTargetAtExit:t.savedTargetAtExit??null,
     executionSource:t.executionSource,universeExpansion:t.universeExpansion??null}))};
  });
  return {mode:"ACTIVE_V4_ONLY_FORWARD_PAPER",version:4,
   entryPolicyGuard:v4PolicyEntryGuardStatus(),
   anchoredEntry:this.anchoredEntries?anchoredEntryCohorts(this.state.books,this.state.anchoredEntryAt):null,
   entryRevision:this.retestEntries?{id:V4_RETEST_REVISION,activatedAt:new Date(this.state.entryRevisionAt).toISOString(),existingPositionsUnchanged:true,legacyOrUnclassifiedHistoryInBefore:true,provenProfitable:false,cohorts:["BEFORE","AFTER"].map(cohort=>{const rows=Object.values(this.state.books).flatMap(b=>b?.trades??[]).filter(t=>{const at=Number.isSafeInteger(t.signalCandleStart)?t.signalCandleStart+1800000:null;return cohort==="AFTER"?at!==null&&at>this.state.entryRevisionAt:at===null||at<=this.state.entryRevisionAt;});return {cohort,closed:rows.length,netUSDT:rows.reduce((s,t)=>s+t.netPnl,0),wins:rows.filter(t=>t.netPnl>0).length};})}:null,
   lossDefense:this.lossDefense(now),
   savedForwardPolicyAttribution:v4SavedForwardAttribution(this.state?.books),
   portfolioOverlapResearch:v4PortfolioOverlapResearch(this.state?.books,now),
   forwardSignalFunnel:v4SignalFunnel(this.state?.books,this.gateStats,quotes,now),
   positionIntegrity:auditV4PortfolioPositions(this.state?.books,marksByCoin,now),
   asOf:new Date(now).toISOString(),startedAt:this.state?.startedAt??null,
   engine:"regime_v4_forward",strategy:"V4_REGIME_PULLBACK_OR_SWEEP_30M",
   paperOnly:true,liveOrders:false,provenProfitability:false,
   oldDataArchived:true,oldDataVisible:false,olderStrategiesActive:false,
   historyImported:false,coinsConfigured:coins.length,
   coinsInitialized:initialized,openPositions:open,closedTradesRetained:closed,
   allCoinIndependentRealizedNetUSDT:Math.round(realizedNet*10000)/10000,
   openPositionsMarked:marked,maxConcurrentPositions:null,
   maxSameSidePositions:null,
   portfolioCapacityMode:"UNLIMITED_GLOBAL_PER_MARKET_EXCLUSIVE",
   maxPossibleOpenPositions:coins.length,
   entryAdmission:{minimumNetReferenceR:V4_STANDARD_MIN_NET_REFERENCE_R,
    policyMinimumNetReferenceR:{V4_SWEEP_RECLAIM_SHORT:V4_SWEEP_SHORT_PILOT_MIN_NET_REFERENCE_R},
    thirdSameSideShortSlotEnabled:false,existingPositionsUnaffected:true,
     globalPositionCap:null,globalSameSideCap:null,
     ordinaryEntriesHaveNoSameSideCap:true,perMarketSinglePosition:true,
    paperOnly:true,realOrders:false},
   sweepShortQualityShadow:this.sweepShortQualityShadowReport(),
   experimentalTrendShortSlot:{policy:"V4_TREND_RECLAIM_SHORT",thirdSameSideLimit:null,thirdSlotEnabled:false,newEntriesEnabled:false,historicalPilotOnly:true,
    ordinaryEntriesHaveNoSameSideCap:true,perMarketSinglePosition:true,disabledReason:"V4_THIRD_SHORT_PILOT_DISABLED_AFTER_NEGATIVE_FORWARD_RESULTS",sharesThirdSlotWithSweep:true,riskPct:V4_SWEEP_SHORT_PILOT_RISK_PCT,maxExposurePct:V4_SWEEP_SHORT_PILOT_MAX_EXPOSURE_PCT,minimumNetReferenceR:V4_SWEEP_SHORT_PILOT_MIN_NET_REFERENCE_R,version:V4_TREND_SHORT_PILOT_ID,existingPositionsUnaffected:true,paperOnly:true,profitabilityProven:false,observedForward:{savedOpen:trendPilotOpen,savedClosed:trendPilotTrades.length,realizedNetUSDT:Math.round(trendPilotTrades.reduce((a,t)=>a+Number(t.netPnl??0),0)*10000)/10000,quoteObservedExits:trendPilotTrades.filter(t=>t.executionSource==="BINANCE_SPOT_BEST_BID_ASK").length}},
   experimentalSweepShortSlot:{
    policy:"V4_SWEEP_RECLAIM_SHORT",thirdSameSideLimit:null,
     ordinaryEntriesHaveNoSameSideCap:true,perMarketSinglePosition:true,
    thirdSlotEnabled:false,newEntriesEnabled:false,historicalPilotOnly:true,
    disabledReason:"V4_THIRD_SHORT_PILOT_DISABLED_AFTER_NEGATIVE_FORWARD_RESULTS",
    riskPct:V4_SWEEP_SHORT_PILOT_RISK_PCT,
    maxExposurePct:V4_SWEEP_SHORT_PILOT_MAX_EXPOSURE_PCT,
    minimumNetReferenceR:V4_SWEEP_SHORT_PILOT_MIN_NET_REFERENCE_R,
    version:V4_SWEEP_SHORT_PILOT_ID,existingPositionsUnaffected:true,
    paperOnly:true,profitabilityProven:false,
    observedForward:{
     savedOpen:pilotOpen,savedClosed:pilotTrades.length,
     realizedNetUSDT:Math.round(pilotTrades.reduce((a,t)=>a+Number(t.netPnl??0),0)*10000)/10000,
     quoteObservedExits:pilotTrades.filter(t=>
      t.executionSource==="BINANCE_SPOT_BEST_BID_ASK").length,
     note:"Historical third-slot pilot attribution only. Ordinary V4 entries now have no global or same-side count cap; the pilot-specific half-risk mode is not used."
    }},
   universeExpansion:{id:ACTIVE_V4_UNIVERSE_EXPANSION_ID,
    activatedAt:Number.isSafeInteger(this.state?.universeExpansionAt)?new Date(this.state.universeExpansionAt).toISOString():null,
    addedCoins:[...ACTIVE_V4_EXPANSION_COINS],activeMarkets:ACTIVE_V4_COINS.length,
    openPositions:coins.filter(c=>c.open?.universeExpansion?.id===ACTIVE_V4_UNIVERSE_EXPANSION_ID).length,
    closedTrades:ACTIVE_V4_EXPANSION_COINS.reduce((n,c)=>n+(this.state?.books?.[c]?.trades??[]).filter(t=>t.universeExpansion?.id===ACTIVE_V4_UNIVERSE_EXPANSION_ID).length,0),
    separateAttribution:true,forwardOnly:true,newBooksInitiallyEmpty:true,existingPositionsUnchanged:true,
    historyImported:false,paperOnly:true,realOrders:false,autoPromotion:false},
   coins,
   warning:"New strategy only; each coin has a separate 1,000 USDT simulated ledger. Aggregate realized PnL is a sum of separate hypothetical wallets, not one account. Funding/borrow costs not included."};
 }
}
