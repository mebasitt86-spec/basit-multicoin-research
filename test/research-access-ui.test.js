import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

const html=await readFile(new URL("../public/index.html",import.meta.url),"utf8");
const js=await readFile(new URL("../public/app.js",import.meta.url),"utf8");
const css=await readFile(new URL("../public/style.css",import.meta.url),"utf8");

test("production landing clearly offers username/password login, not a mandatory API-token prompt",()=>{
 assert.match(html,/class="btn primary portal-link" href="https:\/\/basit-login-dashboard-production\.up\.railway\.app\//);
 assert.match(html,/id="authHelp" class="access-banner hidden"/);
 assert.match(html,/Sign in to Trading OS/);
 assert.doesNotMatch(html,/placeholder="Admin token"/);
 assert.match(html,/<details class="advanced-access"><summary>Advanced research access<\/summary>/);
 assert.match(html,/id="token"[^>]*type="password"/);
});
test("unauthorized research responses show portal sign-in, but valid advanced API token still works",()=>{
 assert.match(js,/const signInRequired=\/auth\|token\|401\|403\|unauthorized\|sign in\/i\.test\(error\)/);
 assert.match(js,/help\.classList\.toggle\("hidden",!signInRequired\)/);
 assert.match(js,/signInRequired\?"SIGN IN":"RECONNECTING"/);
 assert.match(js,/bootstrapRetries<3/);
 assert.match(js,/sessionStorage\.setItem\("basitAdminToken",typed\)/);
 assert.match(js,/model=await request\("\/api\/status"\)/);
 assert.match(js,/help\.classList\.add\("hidden"\)/);
});
test("mobile advanced research login remains usable and collapsed by default",()=>{
 assert.match(css,/@media\(max-width:760px\)/);
 assert.match(css,/\.advanced-inline\{position:static/);
 assert.match(css,/\.access-banner\{flex-direction:column/);
});
