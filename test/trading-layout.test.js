import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
const html=await readFile(new URL("../public/index.html",import.meta.url),"utf8");
const css=await readFile(new URL("../public/style.css",import.meta.url),"utf8");

test("long selected-coin strategy evidence starts collapsed and stays available on demand",()=>{
 const start=html.indexOf('<details class="chart-evidence"');
 const end=html.indexOf("</details>",start);
 assert.ok(start>=0&&end>start,"strategy evidence uses accessible native disclosure");
 const evidence=html.slice(start,end+"</details>".length);
 const openingTag=evidence.slice(0,evidence.indexOf(">")+1);
 assert.ok(!openingTag.includes(" open"),"must start collapsed");
 assert.ok(evidence.includes('<summary id="chartEvidenceHeading">Detailed coin strategy evidence'));
 assert.ok(evidence.includes('id="chartStrategyEvidence"'));
 assert.ok(css.includes(".chart-evidence[open] #chartStrategyEvidence{max-height:420px;overflow-y:auto"));
 assert.ok(css.includes("@media(max-width:900px){.chart-evidence[open] #chartStrategyEvidence{max-height:min(42dvh,360px)"));
});
