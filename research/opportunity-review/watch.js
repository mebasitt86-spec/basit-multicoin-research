"use strict";
const el=id=>document.getElementById(id),time=t=>t?new Date(t).toLocaleTimeString("en-GB",{timeZone:"Asia/Riyadh",hour12:false}):"—";
function node(name,value){const n=document.createElement(name);if(value!=null)n.textContent=String(value);return n}
const side=x=>x.side===1?"Long":"Short",fmt=x=>Number.isFinite(x)?Number(x.toPrecision(7)):"—";
function table(id,headers,rows,colors=[],none="No records"){
 const root=el(id);if(!rows.length){root.replaceChildren(node("p",none));return}
 const shell=node("div"),tbl=node("table"),head=node("thead"),tr=node("tr"),body=node("tbody");
 shell.className="scroll";headers.forEach(x=>tr.append(node("th",x)));head.append(tr);
 for(const row of rows){const r=node("tr");row.forEach((v,i)=>{const c=node("td",v??"—");if(colors.includes(i)&&Number.isFinite(v))c.className=v>0?"pos":v<0?"neg":"";r.append(c)});body.append(r)}
 tbl.append(head,body);shell.append(tbl);root.replaceChildren(shell)
}
let study=null,liveKey="",busy=false;
function showMarket(){
 if(!study)return;
 const selected=el("asset").value,filter=r=>!selected||r.coin===selected;
 table("moves",["Coin","At midnight","High","Low","Change %","Setups"],study.moves.filter(filter).map(x=>[x.coin,x.base,x.high,x.low,x.change,x.signals]),[4]);
 table("events",["Time","Coin","Direction","Pattern","Close","Flow aligned","6h aligned","Early bp","Delayed bp"],study.today.filter(filter).map(x=>[time(x.at),x.coin,side(x),x.kind,x.close,x.flow?"Yes":"No",x.trend?"Yes":"No",x.early,x.late]),[7,8])
}
function showTests(s){
 const names={all:"All",flow:"Flow",trend:"Trend",both:"Trend and flow",break:"Breakouts",reclaim:"Reclaims",between:"Between closes",delayed:"Delayed",oneMin:"Minute sample",oneMinConfirmed:"Minute held",oneMinRejected:"Minute failed"};
 const times={prior:"30 Nov – 13 Dec",holdout:"14 – 20 Dec",today:"21 Dec"};
 const rows=[];
 for(const [period,stats] of Object.entries(s.stats))for(const [k,a] of Object.entries(stats))rows.push([times[period],names[k],a.n,a.up,a.mean,a.stress,a.sumDD]);
 table("results",["Period","Comparison","Samples","Positive","Mean bp","Stress bp","Drawdown bp"],rows,[4,5])
}
function draw(d){
 const f=d.forward,now=Date.now();
 const state=d.storageError?"Storage fault":d.blocked>now?"Feed on hold":d.issue||(!f.last?"Waiting for scan":now-f.last>390000?"Scan delayed":f.paused?"Simulation paused":"Monitoring");
 el("status").textContent=state+" · "+(f.last?31-f.failed.length+"/31 at "+time(f.last):"starting")+" · Riyadh"+(f.failed?.length?" · Missing "+f.failed.join(", "):"")+" · "+(d.study?.moves.length||d.progress)+"/31 replayed";
 const totals=f.totals;
 el("stats").replaceChildren(...[["Watched",totals.WATCH||0],["Rejected",totals.REJECT||0],["Monitoring",f.queue.length],["Open",f.open.length],["Closed",totals.CLOSE||0],["Sum, bp",f.net.toFixed(1)]].map(([k,v])=>{const n=node("article");n.append(node("small",k),node("strong",v));return n}));
 const rows=[...f.queue.map(x=>[time(x.at),x.coin,side(x),x.level,x.reason]),...f.open.map(x=>[time(x.entered),x.coin,side(x),x.level,"Entry "+fmt(x.price)+" · "+(now-x.last>25000?"Quote delayed":x.mark==null?"Waiting for mark":x.mark+" bp")])];
 table("pending",["Time","Market","Side","Level","State"],rows,[],"No setup waiting or open.");
 const key=JSON.stringify(f.log.slice(0,1));
 if(liveKey!==key){liveKey=key;table("journal",["Date / time","Coin","Side","Pattern","Stage","Net bp","Reason"],f.log.map(x=>[new Date(x.at+10800000).toISOString().slice(5,10)+" "+time(x.at),x.coin,side(x),x.kind,x.step,x.net,x.why]),[5],"Waiting for the first candidate.")}
 if(d.study&&(!study||study.moves.length!==d.study.moves.length)){
 study=d.study;el("asset").replaceChildren(new Option("All coins",""),...study.moves.map(x=>new Option(x.coin,x.coin)));showMarket();showTests(study)
 }
}
async function refresh(){
 if(document.hidden||busy)return;busy=true;
 try{
 const r=await fetch("/lab/api/watch",{cache:"no-store",signal:AbortSignal.timeout(12000)});
 if([401,403].includes(r.status)){location.replace("/");return}
 const d=await r.json();if(!r.ok||d.paperOnly!==true||d.realOrders!==false)throw Error();
 draw(d)
 }catch{el("status").textContent="Disconnected · last results may be stale";el("pending").replaceChildren(node("p","Live data unavailable."))}finally{busy=false}
}
for(const button of document.querySelectorAll("nav button"))button.onclick=()=>{
 for(const b of document.querySelectorAll("nav button")){el(b.dataset.tab).hidden=b!==button;b.setAttribute("aria-pressed",String(b===button))}
};
el("asset").onchange=showMarket;
document.addEventListener("visibilitychange",refresh);window.addEventListener("pageshow",refresh);refresh();setInterval(refresh,15000);
