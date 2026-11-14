import {chromium} from "playwright";
import {mkdir,writeFile,readFile} from "node:fs/promises";
await mkdir("reports/tradingview-editor",{recursive:true});
const browser=await chromium.launch({channel:"chrome",headless:true,args:["--no-sandbox"]});
let page=null;
try{
 page=await browser.newPage({viewport:{width:1440,height:900}});
 const url="https://www.tradingview.com/chart/?symbol=BINANCE%3ANIGHTUSDT&interval=240";
 const response=await page.goto(url,{waitUntil:"domcontentloaded",timeout:40000});
 await page.waitForTimeout(5200);
 const intervalButtons=await page.evaluate(()=>[...document.querySelectorAll("button,[role=button]")]
   .filter(x=>x.getBoundingClientRect().height>0&&
     /interval|timeframe|\b1D\b|\b4H\b|\b1 day\b/i.test(
      [x.getAttribute("data-name"),x.getAttribute("aria-label"),
       x.getAttribute("title"),x.textContent].join(" ")))
   .slice(0,18).map(x=>({data:x.getAttribute("data-name"),aria:x.getAttribute("aria-label"),
     title:x.getAttribute("title"),text:(x.textContent??"").slice(0,80)})));
 console.log("TRADINGVIEW_NIGHT_INTERVAL_DIAGNOSTIC "+JSON.stringify(intervalButtons));
 let editorState="NOT_ATTEMPTED",error=null;
 const info=await page.evaluate(()=>{
  const sel='[aria-label="Pine Editor"]';
  const el=document.querySelector(sel);
  const box=el?.getBoundingClientRect();
  return {title:document.title,buttons:[...document.querySelectorAll('[aria-label]')]
    .filter(x=>/Pine|Script|Editor|Strategy/i.test(x.getAttribute("aria-label")??""))
    .slice(0,30).map(x=>({tag:x.tagName,
       label:x.getAttribute("aria-label"),
       visible:x.getBoundingClientRect().width>0&&x.getBoundingClientRect().height>0,
       preview:x.outerHTML.slice(0,240)})),
    editorExists:!!el,editorVisible:!!box&&box.width>0&&box.height>0,
    body:document.body?.innerText.slice(-1000)??""};
 });
 if(info.editorVisible){
  try{
   const target=page.locator('[aria-label="Pine Editor"]').first();
   await target.click({timeout:5000});
   await page.waitForTimeout(1900);
   const visible=await page.evaluate(()=>({
    body:document.body?.innerText.slice(-1600)??"",
    editors:document.querySelectorAll(".monaco-editor").length,
    textareas:document.querySelectorAll("textarea").length,
    loginPrompt:[...document.querySelectorAll("button,a")]
      .filter(x=>/Sign in|Log in|Create account/i.test(x.textContent??""))
      .slice(0,8).map(x=>x.textContent.trim().slice(0,100))
   }));
   if(visible.editors>0){
    editorState="EDITOR_OPEN_GUEST_NO_STRATEGY_COMPILED";
    const diag=await page.evaluate(()=>{
      let models=[];
      try{models=window.monaco?.editor?.getModels?.().map(m=>({
        uri:String(m.uri),language:m.getLanguageId(),length:m.getValue().length,
        head:m.getValue().slice(0,110)}))??[];}catch{}
      return {monacoGlobal:!!window.monaco,models,
       toolbars:[...document.querySelectorAll("button,[role=button]")]
        .filter(el=>el.getBoundingClientRect().width>0&&el.getBoundingClientRect().height>0)
        .map(el=>({text:(el.textContent??"").trim().slice(0,60),
          label:el.getAttribute("aria-label"),title:el.getAttribute("title"),
          dataName:el.getAttribute("data-name")})).filter(x=>
          /add to chart|save|compile|update|publish|editor|strategy|indicator|run/i.test(
            [x.text,x.label,x.title,x.dataName].join(" "))).slice(0,45)};
    });
    console.log("TRADINGVIEW_NIGHT_EDITOR_DIAGNOSTIC "+JSON.stringify(diag));
    // Genuine Pine guest editor attempt, no secret, login or publication.
    // Only claim compilation when the real Strategy Tester supplies evidence.
    let editAttempt={pasteVerified:false,addClicked:false,compiled:false,
      strategyTesterVerified:false,warning:null};
    try{
      const source=await readFile("tradingview/night-us10y-dxy-hybrid-v6.pine","utf8");
      const editor=page.locator(".monaco-editor:visible").last();
      await editor.click({timeout:7000,position:{x:130,y:110}});
      await page.keyboard.press("ControlOrMeta+A");
      await page.keyboard.insertText(source);
      await page.waitForTimeout(1500);
      await page.keyboard.press("ControlOrMeta+Home");
      await page.waitForTimeout(350);
      const paste=await page.evaluate(()=>({
        codeText:[...document.querySelectorAll(".monaco-editor")].filter(e=>
          e.getBoundingClientRect().height>0).map(e=>e.textContent?.slice(0,500)??""),
        buttons:[...document.querySelectorAll("button,[role=button]")]
          .filter(e=>e.getBoundingClientRect().height>0&&e.getBoundingClientRect().width>0)
          .map(e=>({text:(e.textContent??"").trim().slice(0,75),
            label:e.getAttribute("aria-label"),title:e.getAttribute("title"),
            dataName:e.getAttribute("data-name")})).filter(x=>
            /add to chart|compile|update|strategy tester|save script|publish script/i.test(
              [x.text,x.label,x.title,x.dataName].join(" "))).slice(0,20)
      }));
      editAttempt.pasteVerified=paste.codeText.some(x=>x.includes("NIGHT")||x.includes("//@version=6"));
      editAttempt.editorControls=paste.buttons;
      const selector=[
        'button[aria-label*="Add to chart"]',
        'button[title*="Add to chart"]',
        'button:has-text("Add to chart")',
        'button:has-text("Update on chart")'
      ];
      for(const option of selector){
        const btn=page.locator(option).first();
        if(await btn.isVisible().catch(()=>false)){
          await btn.click({timeout:6000});
          editAttempt.addClicked=true;
          break;
        }
      }
      await page.waitForTimeout(3000);
      const state=await page.evaluate(()=>({
        body:document.body?.innerText.slice(-2400)??"",
        errorText:[...document.querySelectorAll('[role="alert"],[class*="error"]')]
          .filter(e=>e.getBoundingClientRect().height>0)
          .map(e=>(e.textContent??"").trim().slice(0,400)).filter(Boolean).slice(0,12),
        testerButtons:[...document.querySelectorAll("button,[role=button]")]
          .filter(e=>/Strategy Tester|Strategy Report/i.test(
            [e.getAttribute("aria-label"),e.textContent].join(" ")))
          .map(e=>({text:(e.textContent??"").slice(0,70),
            label:e.getAttribute("aria-label"),
            visible:e.getBoundingClientRect().height>0}))
      }));
      editAttempt.after=state;
      editAttempt.loginRequired=/\bLog in\b[\s\S]{0,250}\bEmail\b/i.test(state.body);
      editAttempt.compiled=false;editAttempt.strategyTesterVerified=false;
      console.log("TRADINGVIEW_NIGHT_POST_ADD_STATUS "+JSON.stringify({
        textHead:state.body.slice(0,900),errorText:state.errorText,
        tester:state.testerButtons,hasPineRuntimeError:/runtime error|compilation error|error at/i.test(state.body),
        chartTimeframe:intervalButtons
      }));
      editAttempt.warning=editAttempt.loginRequired?
        "TradingView required account sign-in after Add to chart; Pine was pasted but compiler and Strategy Tester did NOT run in this guest session.":
        "No Pine compilation/Strategy Tester proof unless an actual Strategy Report with valid NIGHT results is parsed.";
    }catch(e){editAttempt.warning=String(e?.message??e).slice(0,330);}
    console.log("TRADINGVIEW_NIGHT_PINE_GUEST_ATTEMPT "+JSON.stringify(editAttempt));
    info.editorCompile=editAttempt;
   }else if(/sign in|log in|create account/i.test(visible.body)){
    editorState="SIGN_IN_REQUIRED_TO_USE_PINE_EDITOR";
   }else editorState="EDITOR_CLICKED_BUT_NO_ACCESSIBLE_CODE_EDITOR";
   info.afterClick=visible;
  }catch(e){editorState="PINE_EDITOR_NOT_CLICKABLE_OR_AUTH_REQUIRED";
    error=String(e?.message??e).slice(0,250);}
 }else editorState="PINE_EDITOR_NOT_VISIBLE_TO_GUEST";
 await page.screenshot({path:"reports/tradingview-editor/night-editor-guest.png",
  fullPage:false,timeout:10000});
 const source=await readFile("tradingview/night-us10y-dxy-hybrid-v6.pine","utf8");
 const result={testedAt:new Date().toISOString(),url,httpStatus:response?.status()??null,
   sourceBytes:source.length,
   editorState,error,editorAccess:info,
   strategyTesterRun:false,pineCompiled:false,
   disclaimer:"Guest access cannot establish Pine code compiles or gives positive results. Do not claim actual TradingView Strategy Tester run."};
 console.log("TRADINGVIEW_NIGHT_EDITOR_GUEST "+JSON.stringify({
  status:result.httpStatus,state:editorState,error,buttons:info.buttons,
  editors:info.afterClick?.editors??0,loginPrompt:info.afterClick?.loginPrompt??[]}));
 await writeFile("reports/tradingview-editor/editor-access.json",JSON.stringify(result,null,2));
}finally{await browser.close();}
