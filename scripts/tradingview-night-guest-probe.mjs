// Public TradingView guest probe. This CANNOT compile a private Pine strategy
// without a genuine TradingView editor session. No automated login or credentials.
import {chromium} from "playwright";
import {mkdir,writeFile} from "node:fs/promises";
await mkdir("reports/tradingview-guest",{recursive:true});
const browser=await chromium.launch({channel:"chrome",headless:true,args:["--no-sandbox"]});
const pages=[
 {name:"night",url:"https://www.tradingview.com/chart/?symbol=BINANCE%3ANIGHTUSDT"},
 {name:"us10y",url:"https://www.tradingview.com/symbols/TVC-US10Y/"},
 {name:"dxy",url:"https://www.tradingview.com/symbols/TVC-DXY/"}
];
const rows=[];
try{
 for(const p of pages){
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  let status=null,error=null;
  try{
   const r=await page.goto(p.url,{waitUntil:"domcontentloaded",timeout:30000});
   status=r?.status()??null;
   await page.waitForTimeout(1800);
  }catch(e){error=String(e?.message??e).slice(0,200);}
  const state=await page.evaluate(()=>({
   title:document.title,
   text:document.body?.innerText.slice(0,650)??"",
   editorLabel:[...document.querySelectorAll("button,a")]
    .filter(el=>/Pine Editor|Strategy Tester/.test(el.textContent??""))
    .slice(0,10).map(el=>({label:el.textContent?.trim().slice(0,70),
     visible:!!el.getClientRects().length})),
   editorVisible:!!document.querySelector('[aria-label="Pine Editor"]'),
   loginMention:/sign in|log in|create account/i.test(document.body?.innerText??""),
   chartCanvas:document.querySelectorAll("canvas").length
  }));
  try{await page.screenshot({path:"reports/tradingview-guest/"+p.name+".png",
    fullPage:false,timeout:8000});}catch(e){error=(error??"")+" screenshot: "+String(e?.message??e).slice(0,120);}
  const result={name:p.name,status,error,title:state.title,
   editorButtons:state.editorLabel,editorVisible:state.editorVisible,
   loginMention:state.loginMention,canvas:state.chartCanvas,
   publicSymbolVisible:p.name==="us10y"?/US10Y/i.test(state.text):
    p.name==="dxy"?/DXY/i.test(state.text):/NIGHT/i.test(state.text),
   sample:state.text.slice(0,260)};
  console.log("TRADINGVIEW_PUBLIC_GUEST_PROBE "+JSON.stringify(result));
  rows.push(result);await page.close();
 }
}finally{await browser.close();}
await writeFile("reports/tradingview-guest/status.json",JSON.stringify({
 at:new Date().toISOString(),mode:"PUBLIC_GUEST_ONLY_NO_TRADINGVIEW_LOGIN",
 pineCompilerVerified:false,strategyTesterExecuted:false,
 warning:"Visiting a public symbol chart is NOT the same as compiling or running a Pine strategy.",
 results:rows},null,2));
