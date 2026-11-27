import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {createContext,runInContext} from "node:vm";

const html=await readFile(new URL("../public/active-v4.html",import.meta.url),"utf8");
const app=await readFile(new URL("../public/active-v4.js",import.meta.url),"utf8");
const css=await readFile(new URL("../public/active-v4.css",import.meta.url),"utf8");

test("new Railway V4 guest login is standalone and does not link the retired portal",()=>{
 assert.match(html,/id="v4LocalSignIn"/);
 assert.match(html,/id="v4LoginKey" type="password"/);
 assert.match(html,/minlength="32"/);
 assert.match(html,/id="v4LoginError"/);
 assert.match(html,/ADMIN_TOKEN/);
 assert.doesNotMatch(html,/basit-login-dashboard-production/);
 assert.match(app,/\$\("v4LocalSignIn"\)\?\.addEventListener\("submit"/);
 assert.match(css,/\.v4-local-signin/);
});
test("local token entry rejects weak keys, stores valid keys in tab, and clears them on sign-out/401",()=>{
 const ids=[...html.matchAll(/id="([^"]+)"/g)].map(x=>x[1]);
 const nodes=Object.fromEntries(ids.map(id=>[id,{
  textContent:"",innerHTML:"",className:"",hidden:false,
  value:"",style:{},addEventListener(){},
  querySelectorAll(){return []}
 }]));
 let key=null;let fetchCalls=0;let lastAuth=null;
 const ctx=createContext({
  document:{getElementById:id=>nodes[id]??null,addEventListener(){},
   querySelectorAll:()=>[]},
  location:{pathname:"/",reload(){}},
  sessionStorage:{getItem:k=>k==="basitAdminToken"?key:null,
   setItem:(k,v)=>{if(k==="basitAdminToken")key=v;},
   removeItem:k=>{if(k==="basitAdminToken")key=null;}},
  window:{},setInterval(){},
  fetch:(url,options)=>{fetchCalls++;lastAuth=options?.headers?.Authorization;return new Promise(()=>{});}
 });
 runInContext(app,ctx);
 runInContext("showSignIn()",ctx);
 assert.equal(key,null);
 assert.equal(nodes.totalOpen.textContent,"SIGN IN TO VIEW");
 const weak=runInContext('connectV4LocalKey("short")',ctx);
 assert.equal(weak,false);
 assert.equal(key,null);
 assert.match(nodes.v4LoginError.textContent,/at least 32/);
 assert.equal(fetchCalls,0);
 const strong="A".repeat(48)+"safe";
 const success=runInContext("connectV4LocalKey("+JSON.stringify(strong)+")",ctx);
 assert.equal(success,true);
 assert.equal(key,strong);
 assert.equal(nodes.v4AuthNotice.hidden,true);
 assert.equal(nodes.logout.hidden,false);
 assert.equal(fetchCalls,1,"Only a valid key triggers a protected overview request");
 assert.equal(lastAuth,"Bearer "+strong);
 runInContext("showSignIn()",ctx);
 assert.equal(key,null);
 assert.equal(nodes.v4AuthNotice.hidden,false);
 assert.equal(nodes.logout.hidden,true);
 assert.equal(nodes.totalRealized.textContent,"SIGN IN TO VIEW");
});
test("guest sign-in form does not import old paper data or affect live trade strategy",()=>{
 assert.match(app,/sessionStorage\.removeItem\("basitAdminToken"\)/);
 assert.match(app,/if\(r\.status===401\|\|r\.status===403\)/);
 assert.match(app,/Access key not accepted/);
 assert.match(html,/no old trades or positions are imported/);
 assert.doesNotMatch(html,/action="https:\/\//);
 assert.match(app,/const portal=location\.pathname/);
 assert.match(html,/PAPER ONLY/);
});
