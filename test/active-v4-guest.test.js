import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
const html=await readFile(new URL("../public/active-v4.html",import.meta.url),"utf8");
const css=await readFile(new URL("../public/active-v4.css",import.meta.url),"utf8");
const app=await readFile(new URL("../public/active-v4.js",import.meta.url),"utf8");
const qa=await readFile(new URL("../scripts/live-browser-qa.mjs",import.meta.url),"utf8");
test("V4 direct guest sees safe standalone Railway login, never old portal or Classic tabs",()=>{
 assert.match(html,/id="v4AuthNotice"/);
 assert.match(html,/id="v4LocalSignIn"/);
 assert.match(html,/id="v4LoginKey" type="password"/);
 assert.match(html,/Unlock Trading Terminal/);
 assert.doesNotMatch(html,/basit-login-dashboard-production/);
 assert.match(css,/\[hidden\]\{display:none!important\}/);
 assert.match(css,/\.v4-guest-signin/);
 assert.doesNotMatch(html,/data-tab="paper"|data-tab="profile"/);
});
test("V4 guest never attempts protected chart/history requests before signing in",()=>{
 assert.match(app,/if\(!portal&&!sessionStorage\.getItem\("basitAdminToken"\)\)/);
 assert.match(app,/showSignIn\(\)/);
 assert.match(app,/if\(authRequired\)throw Error\("SIGN_IN_REQUIRED"\)/);
 assert.match(app,/if\(r\.status===401\|\|r\.status===403\)/);
 assert.match(app,/if\(authRequired\|\|err\?\.noRetry\)throw err/);
 assert.match(app,/if\(force&&!authRequired&&model\.snapshot\)/);
 assert.match(app,/setInterval\(\(\)=>\{if\(!document\.hidden&&!authRequired\)void loadOverview\(\);\},4000\)/);
 assert.match(app,/setInterval\(\(\)=>\{if\(!document\.hidden&&!authRequired\)void loadChart\(\);\},16000\)/);
 assert.match(app,/clearSignIn\(\)/);
});
test("public visual QA targets new V4 sign-in and empty chart shell, not retired Classic UI",()=>{
 assert.match(qa,/v4GuestNoticeVisible/);
 assert.match(qa,/oldClassicTabsAbsent/);
 assert.match(qa,/guest401Responses!==0/);
 assert.match(qa,/v4ChartContainerVisible/);
 assert.match(qa,/V4_PUBLIC_GUEST_UX_REGRESSION/);
 assert.match(qa,/V4_PUBLIC_CHART_SHELL_MISSING/);
 assert.doesNotMatch(qa,/journalTabWithinViewport|LIVE_PAPER_LOGIN_LAYOUT_REGRESSION/);
});
