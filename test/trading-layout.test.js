import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
const html=await readFile(new URL("../public/index.html",import.meta.url),"utf8");
const css=await readFile(new URL("../public/style.css",import.meta.url),"utf8");
test("long selected-coin strategy evidence starts collapsed and is still available on demand",()=>{
 const evidence=html.match(/<details class="chart-evidence"[^>]*>[\\s\\S]*?<\\/details>/);
 assert.ok(evidence,"strategy evidence should use a native, keyboard-accessible disclosure");
 assert.doesNotMatch(evidence[0],/<details[^>]*\\sopen(?:[\\s=>])/);
 assert.match(evidence[0],/<summary id="chartEvidenceHeading">Detailed coin strategy evidence/);
 assert.match(evidence[0],/id="chartStrategyEvidence"/);
 assert.match(css,/\\.chart-evidence\\[open\\] #chartStrategyEvidence\\{max-height:420px;overflow-y:auto/);
 assert.match(css,/@media\\(max-width:900px\\)\\{\\.chart-evidence\\[open\\] #chartStrategyEvidence\\{max-height:min\\(42dvh,360px\\)/);
});
