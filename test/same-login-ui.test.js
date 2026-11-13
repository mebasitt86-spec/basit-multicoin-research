import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
const js=await readFile(new URL("../public/app.js",import.meta.url),"utf8");
test("professional monitor can open behind existing signed-in Trading OS /desk route",()=>{
 assert.match(js,/const PORTAL_SESSION_DESK=location\.pathname===["']\/desk["']\|\|location\.pathname\.startsWith\(["']\/desk\/["']\)/);
 assert.match(js,/const API_BASE=PORTAL_SESSION_DESK\?["']\/desk["']:["']["']/);
 assert.match(js,/fetch\(API_BASE\+url,/);
 assert.match(js,/credentials:"same-origin"/);
 assert.match(js,/"X-Basit-UI":"1"/);
});
test("portal mode never requires separate ADMIN_TOKEN and supports safe logout",()=>{
 assert.match(js,/document\.querySelector\(["']\.advanced-access["']\)\?\.classList\.add\(["\x27]hidden["\x27]\)/);
 assert.match(js,/loginLink\?\.remove\(\)/);
 assert.doesNotMatch(js,/loginLink\.href=["']\/legacy["']/);
 assert.match(js,/fetch\(["']\/auth\/logout["']/);
 assert.match(js,/location\.assign\(["']\/["']\)/);
 assert.doesNotMatch(js,/document\.cookie\s*=/);
});
test("direct standalone research deployment retains original API paths without changing trading",()=>{
 assert.match(js,/PORTAL_SESSION_DESK\?["']\/desk["']:["']["']/);
 assert.match(js,/Paper.*only|PAPER.*ONLY/i);
 assert.doesNotMatch(js,/liveOrderIntegration\s*=\s*true/);
});
