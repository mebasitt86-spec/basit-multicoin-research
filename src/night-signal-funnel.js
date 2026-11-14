// Read-only NIGHT forward paper signal funnel. Counts are restricted to
// the currently retained ledger events (at most 800), NOT lifetime totals.
// "Unfilled" means no saved simulated fill, not an executable missed order.
export function nightSignalFunnel(book){
 const events=Array.isArray(book?.events)?book.events:[];
 const summary={closedSignals:0,observedPaperEntries:0,savedPaperExits:0,
   unfilledNextBarSignals:0,retainedEvents:events.length,
   coverage:"RETAINED_EVENTS_ONLY",historyAtCapacity:events.length>=800,
   latestClosedSignalAt:null,latestClosedSignalSide:null,
   lastEntryAt:null,lastExitAt:null};
 for(const e of events){
  if(!e||typeof e!=="object")continue;
  const at=typeof e.time==="string"?e.time:null;
  if(e.type==="CLOSED_BAR_SIGNAL"){
   summary.closedSignals++;
   summary.latestClosedSignalAt=at;
   summary.latestClosedSignalSide=e.side==="LONG"||e.side==="SHORT"?e.side:null;
  }else if(e.type==="PAPER_ENTRY"){
   summary.observedPaperEntries++;summary.lastEntryAt=at;
  }else if(e.type==="PAPER_EXIT"){
   summary.savedPaperExits++;summary.lastExitAt=at;
  }else if(e.type==="CLOSED_SIGNAL_UNFILLED"){
   summary.unfilledNextBarSignals++;
  }
 }
 summary.openPaperPosition=!!book?.position;
 summary.pendingClosedSignal=book?.pendingSignal===1?"LONG":
   book?.pendingSignal===-1?"SHORT":null;
 summary.note="These are retained ledger events, not all-time counts. Unfilled means no saved paper entry, not a proven missed market opportunity.";
 return summary;
}
