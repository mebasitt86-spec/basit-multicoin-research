import http from "node:http";
import {readFile} from "node:fs/promises";
import {join,dirname} from "node:path";
import {fileURLToPath} from "node:url";
import {randomUUID,timingSafeEqual} from "node:crypto";
import {COINS,TIMEFRAMES,NON_BINANCE,defaultCoinConfig,validateCoinConfig} from "./config.js";
import {Store} from "./storage.js";
import {fetchCandles} from "./market.js";
import {backtest,compareOnBars,DEFAULT_COSTS} from "./backtest.js";
import {advancePaper} from "./paper.js";
import {pineResearchDraft} from "./pine.js";
import {alignedRange,requestedBars,cropToRange,validateDays} from "./research-window.js";

const ROOT=join(dirname(fileURLToPath(import.meta.url)),"..");
const PROD=process.env.NODE_ENV==="production";
const TOKEN=process.env.ADMIN_TOKEN??"";
if(PROD && TOKEN.length<32)throw new Error("Production requires ADMIN_TOKEN with at least 32 characters");
if(PROD && !process.env.DATA_DIR)throw new Error("Production requires DATA_DIR pointing at a mounted persistent Railway volume");
const store=await new Store(process.env.DATA_DIR??join(ROOT,"data")).init();
const jobs=new Map();
const JOB_LIMIT=8;

function json(res,code,value){const body=JSON.stringify(value);res.writeHead(code,{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"});res.end(body);}
function safeEq(a,b){const x=Buffer.from(a??""),y=Buffer.from(b??"");return x.length===y.length&&timingSafeEqual(x,y);}
function authorized(req){return !PROD&&!TOKEN || safeEq(req.headers.authorization,`Bearer ${TOKEN}`);}
async function bodyJson(req){
  let input="";
  for await (const c of req){input+=c;if(input.length>20000)throw new Error("Request body too large");}
  if(!input)throw new Error("Empty JSON body");
  let parsed;try{parsed=JSON.parse(input);}catch{throw new Error("Invalid JSON");}
  if(!parsed||typeof parsed!=="object"||Array.isArray(parsed))throw new Error("JSON object required");
  return parsed;
}
function spawnJob(kind,work){
  if([...jobs.values()].some(x=>x.status==="RUNNING"))throw new Error("One research/paper job is already running; wait for completion");
  const id=randomUUID();jobs.set(id,{id,kind,status:"RUNNING",progress:"Starting",startedAt:new Date().toISOString()});
  if(jobs.size>JOB_LIMIT){for(const [k,v] of jobs){if(v.status!=="RUNNING"){jobs.delete(k);break;}}}
  const update=progress=>{jobs.get(id).progress=progress;};
  Promise.resolve().then(()=>work(update)).then(result=>{Object.assign(jobs.get(id),{status:"DONE",result,finishedAt:new Date().toISOString(),progress:"Complete"});})
    .catch(err=>{Object.assign(jobs.get(id),{status:"ERROR",error:err.message,finishedAt:new Date().toISOString()});});
  return id;
}
function researchSummary(state){
  const out={};for(const coin of COINS){const r=state.research[coin];if(!r)continue;
    out[coin]={date:r.date,suggested:r.suggested,qualified:r.qualified,validTimeframes:r.validTimeframes,errors:r.errors};
  }return out;
}

const server=http.createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,"http://localhost");
    if(url.pathname==="/health"&&req.method==="GET")return json(res,200,{ok:true,version:"0.1.0",paperOnly:true});
    if(url.pathname==="/"&&req.method==="GET"){
      const html=await readFile(join(ROOT,"public","index.html"));
      res.writeHead(200,{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","Content-Security-Policy":"default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"});
      return res.end(html);
    }
    if(["/app.js","/style.css"].includes(url.pathname)&&req.method==="GET"){
      const asset=await readFile(join(ROOT,"public",url.pathname.slice(1)));
      res.writeHead(200,{"Content-Type":url.pathname.endsWith(".js")?"text/javascript; charset=utf-8":"text/css; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"});return res.end(asset);
    }
    if(!url.pathname.startsWith("/api/"))return json(res,404,{error:"Not found"});
    if(!authorized(req))return json(res,401,{error:"Authorization required: enter ADMIN_TOKEN in dashboard"});
    if(req.method==="GET"&&url.pathname==="/api/status"){
      const st=store.snapshot();
      return json(res,200,{name:"Basit Multi-Coin Lab",mode:"PAPER_ONLY",liveOrderIntegration:false,
        coins:COINS,allowedTimeframes:TIMEFRAMES,provider:"Binance SPOT PUBLIC OHLC (research)",
        dataLimits:"No XAU/XAG feed; no authenticated/real trading; derivative shorts are hypothetical",assumptions:DEFAULT_COSTS,
        profiles:st.coins,research:researchSummary(st),paper:Object.fromEntries(COINS.map(c=>[c,st.paper[c]?{
          lastScanAt:st.paper[c].lastScanAt,tradeCount:st.paper[c].trades.length,
          realizedEquity:st.paper[c].realizedEquity,open:!!st.paper[c].position}:null]))});
    }
    const profileMatch=/^\/api\/coins\/([A-Z0-9]+)$/.exec(url.pathname);
    if(req.method==="PATCH"&&profileMatch){
      const coin=profileMatch[1];if(!COINS.includes(coin))return json(res,404,{error:"Unknown asset"});
      const input=await bodyJson(req);const validated=validateCoinConfig(coin,input);
      const current=store.snapshot().paper[coin];
      if(current && current.timeframe!==validated.timeframe)return json(res,409,{error:"This coin already has an active paper ledger on a different timeframe. Existing ledger is protected."});
      await store.update(s=>{s.coins[coin]=validated;});return json(res,200,{profile:validated});
    }
    if(req.method==="POST"&&url.pathname==="/api/research/compare"){
      const input=await bodyJson(req),coin=String(input.coin??"").toUpperCase();
      if(!COINS.includes(coin)||NON_BINANCE.has(coin))return json(res,400,{error:"Coin has no supported Binance spot research feed"});
      const days=validateDays(input.days??60);
      const base=store.snapshot().coins[coin];
      const id=spawnJob("COMPARE",async update=>{
        const results={},errors={},range=alignedRange(Date.now(),days);
        for(const timeframe of TIMEFRAMES){
          update(`Fetching ${coin} ${timeframe} for same ${days}-day window and testing six candidates`);
          try{const candles=await fetchCandles(coin,timeframe,requestedBars(timeframe,days));
            const common=cropToRange(candles,timeframe,range);
            if(common.length<300)throw Error(`Only ${common.length} complete candles inside common window`);
            results[timeframe]=compareOnBars(coin,timeframe,common,base,DEFAULT_COSTS);
            results[timeframe].candles=common.length;
          }catch(e){errors[timeframe]=e.message;}
        }
        const eligible=Object.values(results).filter(x=>Number.isFinite(x.winner.trainScore));
        // Timeframe choice is also made from TRAIN only (not holdout P&L).
        eligible.sort((a,b)=>b.winner.trainScore-a.winner.trainScore||TIMEFRAMES.indexOf(a.timeframe)-TIMEFRAMES.indexOf(b.timeframe));
        const recommended=eligible[0]??null;
        const summary={coin,date:new Date().toISOString(),days,calendarWindow:{start:new Date(range.startInclusive).toISOString(),
          endExclusive:new Date(range.endExclusive).toISOString()},validTimeframes:Object.keys(results).length,
          errors,suggested:recommended?{timeframe:recommended.timeframe,strategy:recommended.winner.strategy,
            direction:recommended.winner.direction,status:recommended.winner.qualification}:null,
          qualified:!!recommended&&recommended.winner.qualification==="HISTORICAL_PAPER_CANDIDATE",
          timeframes:results,notices:["All four timeframes were compared over the same calendar dates; candle counts differ by timeframe.",
            "Both the engine and timeframe were chosen using TRAIN; later intervals were only used for evaluation.",
            "An historical pass is NOT a verified profitable system. Forward paper trading is required.",
            "Every strategy includes spread/slippage assumptions but not exchange-executable bid/ask or funding."]};
        await store.update(s=>{s.research[coin]=summary;});return summary;
      });return json(res,202,{jobId:id});
    }
    if(req.method==="GET"&&url.pathname==="/api/research"){
      const coin=url.searchParams.get("coin")?.toUpperCase();if(!COINS.includes(coin))throw new Error("Choose valid coin");
      return json(res,200,{research:store.snapshot().research[coin]??null});
    }
    if(req.method==="POST"&&url.pathname==="/api/research/apply"){
      const input=await bodyJson(req),coin=String(input.coin??"").toUpperCase();
      if(!COINS.includes(coin))throw new Error("Invalid coin");
      const state=store.snapshot(),r=state.research[coin];
      if(!r?.suggested)throw new Error("Run independent research for this coin first");
      if(!input.acknowledgePaperOnly)throw new Error("Confirm paper-only research and lack of forward verification");
      const p=validateCoinConfig(coin,{...state.coins[coin],timeframe:r.suggested.timeframe,
        strategy:r.suggested.strategy,direction:r.suggested.direction});
      const active=state.paper[coin];if(active && active.timeframe!==p.timeframe)return json(res,409,{error:"Different timeframe from existing paper ledger; preserved to avoid mixed histories"});
      await store.update(s=>{s.coins[coin]=p;});return json(res,200,{profile:p,warning:"Paper only. This does not certify profit."});
    }
    if(req.method==="POST"&&url.pathname==="/api/paper/scan"){
      const input=await bodyJson(req),coin=String(input.coin??"").toUpperCase();
      if(!COINS.includes(coin)||NON_BINANCE.has(coin))throw new Error("Unsupported coin for live data scan");
      const state=store.snapshot(),p=state.coins[coin];
      if(!p.enabled)throw new Error("Enable this coin profile before scanning");
      const id=spawnJob("PAPER_SCAN",async update=>{
        update(`Reading CLOSED ${coin} ${p.timeframe} candles`);
        const previous=store.snapshot().paper[coin]??null;
        const minuteLength={"15m":15,"30m":30,"1h":60,"4h":240}[p.timeframe];
        const missed=previous?.lastProcessedTime===null||previous?.lastProcessedTime===undefined?0:
          Math.ceil((Date.now()-previous.lastProcessedTime)/(minuteLength*60000));
        if(missed>5900)throw new Error("Paper ledger has been inactive too long for this adapter's 6,000-bar limit. It was preserved without recording any trades.");
        const bars=await fetchCandles(coin,p.timeframe,Math.max(500,Math.min(6000,missed+110)));
        const {book,newCandles}=advancePaper(previous,bars,p,DEFAULT_COSTS);
        await store.update(s=>{s.paper[coin]=book;});
        return {coin,timeframe:p.timeframe,newCandles,ledger:book};
      });return json(res,202,{jobId:id});
    }
    const paperMatch=/^\/api\/paper\/([A-Z0-9]+)$/.exec(url.pathname);
    if(req.method==="GET"&&paperMatch){const coin=paperMatch[1];if(!COINS.includes(coin))throw new Error("Invalid coin");
      return json(res,200,{ledger:store.snapshot().paper[coin]??null});}
    const pineMatch=/^\/api\/pine\/([A-Z0-9]+)$/.exec(url.pathname);
    if(req.method==="GET"&&pineMatch){
      const coin=pineMatch[1];if(!COINS.includes(coin))return json(res,404,{error:"Unknown coin"});
      const p=store.snapshot().coins[coin];
      return json(res,200,{coin,filename:`Basit_${coin}_${p.timeframe}_RESEARCH_UNVERIFIED.pine`,source:pineResearchDraft(coin,p),
        warning:"Pine research draft, NOT TradingView-compiled or parity-verified. Do not use as a live trade signal."});
    }
    const jobMatch=/^\/api\/jobs\/([a-f0-9-]+)$/.exec(url.pathname);
    if(req.method==="GET"&&jobMatch){const job=jobs.get(jobMatch[1]);return job?json(res,200,job):json(res,404,{error:"Job not found or expired"});}
    return json(res,404,{error:"Unknown API route"});
  }catch(err){console.error("Request failed:",err.message);return json(res,/unsupported|unknown|invalid|require|bars must|days must|missing|not enough|no supported|gap|coin|no verified|feed/i.test(err.message)?400:500,{error:err.message});}
});

const PORT=Number(process.env.PORT??3000);
if(!Number.isInteger(PORT)||PORT<1||PORT>65535)throw new Error("Invalid PORT");
const HOST=PROD?"0.0.0.0":"127.0.0.1";
server.listen(PORT,HOST,()=>console.log(`Basit Multi-Coin research server on ${HOST}:${PORT}; PAPER ONLY; coins=${COINS.length}`));
export {server};
