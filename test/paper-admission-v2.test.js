import test from "node:test";
import assert from "node:assert/strict";
import {paperEngineAdmission,MAX_PAPER_SAME_SIDE_POSITIONS_PER_ENGINE} from "../src/paper-admission.js";
const book=(side)=>({position:{side,entry:100,qty:1,stop:99,target:102}});
test("side-balanced v2 prevents fourth LONG with free fifth slot without mutating positions",()=>{
 const books={BTC:book(1),ETH:book(1),SOL:book(1),LINK:{position:null}};
 const untouched=structuredClone(books);
 const long=paperEngineAdmission(books,{candidateSide:1});
 assert.equal(long.allowed,false);
 assert.equal(long.reason,"ENGINE_LONG_CONCENTRATION_LIMIT");
 assert.equal(long.openCount,3);
 assert.equal(long.openLong,3);
 assert.equal(long.openShort,0);
 assert.equal(long.sideLimit,3);
 assert.equal(MAX_PAPER_SAME_SIDE_POSITIONS_PER_ENGINE,3);
 const short=paperEngineAdmission(books,{candidateSide:-1});
 assert.equal(short.allowed,true);
 assert.deepEqual(books,untouched);
});
test("fourth short refused but long eligible; total capacity still five",()=>{
 const books={BTC:book(-1),ETH:book(-1),SOL:book(-1)};
 assert.equal(paperEngineAdmission(books,{candidateSide:-1}).reason,"ENGINE_SHORT_CONCENTRATION_LIMIT");
 assert.equal(paperEngineAdmission(books,{candidateSide:1}).allowed,true);
 books.AAVE=book(1);books.ARB=book(1);
 const total=paperEngineAdmission(books,{candidateSide:-1});
 assert.equal(total.allowed,false);
 assert.equal(total.reason,"ENGINE_POSITION_CAP_REACHED");
 assert.equal(total.openCount,5);
});
test("legacy inactive SUI/NIGHT excluded; status unchanged with no candidate",()=>{
 const books={BTC:book(1),SUI:book(1),NIGHT:book(1),
  XAU:book(1),XAG:book(-1)};
 const state=paperEngineAdmission(books);
 assert.equal(state.allowed,true);
 assert.equal(state.openCount,1);
 assert.equal(state.openLong,1);
 assert.equal(state.candidateSide,null);
 assert.equal(state.paperOnly,true);
 assert.equal(state.realOrders,false);
});
test("invalid saved position or unknown proposed side fails closed",()=>{
 const books={BTC:book(2)};
 assert.equal(paperEngineAdmission(books,{candidateSide:1}).reason,"INVALID_SAVED_POSITION_SIDE_FAIL_CLOSED");
 assert.equal(paperEngineAdmission({BTC:book(1)},{candidateSide:"BUY"}).reason,"INVALID_CANDIDATE_SIDE");
 assert.equal(paperEngineAdmission(null,{candidateSide:1}).reason,"INVALID_ENGINE_BOOKS");
});
test("candidate-side cap respects independent engines without cross-ledger netting",()=>{
 const original={BTC:book(1),ETH:book(1),SOL:book(1)};
 const challenger={BTC:book(-1),ETH:book(-1)};
 assert.equal(paperEngineAdmission(original,{candidateSide:1}).allowed,false);
 assert.equal(paperEngineAdmission(challenger,{candidateSide:1}).allowed,true);
});
