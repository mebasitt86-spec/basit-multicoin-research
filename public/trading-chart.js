/* Interactive trading chart. No exchange credentials, no orders, no fabricated fills.
   Uses self-hosted TradingView Lightweight Charts 5.3 and authenticated /api/chart. */
(()=>{
"use strict";
const byId=id=>document.getElementById(id);
const showPrice=n=>{
  const v=Number(n);if(!Number.isFinite(v)||v<=0)return "—";
  const precision=v<0.0001?10:v<0.01?8:v<1?6:v<100?4:2;
  return v.toLocaleString(undefined,{maximumFractionDigits:precision});
};
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const isValidCoin=coin=>typeof coin==="string"&&/^[A-Z0-9]{2,16}$/.test(coin);
const state={coin:"BTC",timeframe:"5m",engine:"both",activity:"open",connected:false,loading:false,
 fetcher:null,chart:null,candles:null,volume:null,markers:null,lastKey:null,lastData:null,
 lines:[],quoteLine:null,quoteLineSource:null,currentBar:null,initialized:false,requestSeq:0,lastFetchAt:0,resizeObserver:null,queuedRefresh:false,pendingFocusAt:null,historyEndAt:null,suiHistorical:null,suiHistoricalFocus:false,selectedSuiBacktest:null,showSuiBacktest:true,liveMarks:null,liveMarketQuotes:null,liveMetals:null,onCoinChanged:null,
 liquidityEnabled:true,liquidityZones:[],liquidityLayer:null,liquiditySettings:{lookback:14,area:"wick",filter:"all",threshold:2,showBroken:true}};
const L=()=>window.LightweightCharts;
const isShown=()=>{const p=byId("overviewPanel");return !!p&&!p.classList.contains("hidden")&&!document.hidden;};
function notice(message,warning=false){
 const e=byId("chartError");if(e){e.textContent=String(message??"");e.classList.toggle("visible",!!message);
 e.classList.toggle("warning",warning);}
}
function initialize(){
 if(state.initialized)return;
 const host=byId("tvChart"),lib=L();
 if(!host||!lib?.createChart){notice("Interactive chart library did not load. Please refresh the website.",true);return;}
 try{
  state.chart=lib.createChart(host,{
   autoSize:true,height:455,
   layout:{background:{type:"solid",color:"#0b1926"},textColor:"#9cb8ca",fontFamily:"Inter, system-ui, sans-serif",fontSize:12},
   grid:{vertLines:{color:"#213344"},horzLines:{color:"#213344"}},
   crosshair:{mode:lib.CrosshairMode.Normal,
    vertLine:{color:"#7cacc0",style:lib.LineStyle.Dashed,labelBackgroundColor:"#304e61"},
    horzLine:{color:"#7cacc0",style:lib.LineStyle.Dashed,labelBackgroundColor:"#304e61"}},
   rightPriceScale:{borderColor:"#2e4758",scaleMargins:{top:0.08,bottom:0.24}},
   timeScale:{borderColor:"#2e4758",timeVisible:true,secondsVisible:false,
    rightOffset:7,barSpacing:7,minBarSpacing:3,fixLeftEdge:false},
   handleScroll:{mouseWheel:true,pressedMouseMove:true,horzTouchDrag:true,vertTouchDrag:false},
   handleScale:{axisPressedMouseMove:true,mouseWheel:true,pinch:true},
   localization:{locale:"en-US"}
  });
  state.candles=state.chart.addSeries(lib.CandlestickSeries,{
   upColor:"#44d9a9",downColor:"#f08087",wickUpColor:"#44d9a9",wickDownColor:"#f08087",
   borderVisible:false,priceLineVisible:true,lastValueVisible:true});
  state.volume=state.chart.addSeries(lib.HistogramSeries,{
   priceScaleId:"",priceFormat:{type:"volume"},lastValueVisible:false,priceLineVisible:false
  });
  state.candles.priceScale().applyOptions({scaleMargins:{top:0.08,bottom:0.22}});
  state.volume.priceScale().applyOptions({scaleMargins:{top:0.8,bottom:0.01}});
  state.markers=lib.createSeriesMarkers(state.candles,[]);
   if(document.createElement){
    state.liquidityLayer=document.createElement("div");
    state.liquidityLayer.className="chart-liquidity-overlay";
    state.liquidityLayer.setAttribute("aria-hidden","true");
    host.appendChild(state.liquidityLayer);
   }
   state.chart.timeScale().subscribeVisibleLogicalRangeChange?.(()=>renderLiquidityOverlay());
  state.chart.subscribeCrosshairMove(p=>{
   if(!p?.time||!p.seriesData){if(state.currentBar)updateOHLC(state.currentBar);return;}
   const bar=p.seriesData.get(state.candles);
   if(bar)updateOHLC(bar,p.time);
  });
  state.chart.subscribeClick(p=>{
   if(!p?.time||!state.lastData)return;
   const list=[...(state.lastData.markers??[]),...(state.lastData.suiCanary?.markers??[]),
    ...(state.lastData.nightPaper?.markers??[]),
    ...(state.lastData.selectiveV3?.markers??[]),
    ...suiBacktestLayer(state.lastData).markers]
     .filter(m=>m.time===p.time);
   if(list.length)notice(list.slice(0,4).map(m=>m.label+" · "+m.exactTime+" · "+m.detail).join(" | "));
  });
  if(typeof ResizeObserver!=="undefined"){
   state.resizeObserver=new ResizeObserver(()=>{
    try{const w=host.clientWidth;if(w>0)state.chart.resize(w,host.clientHeight);renderLiquidityOverlay();}catch{}});
   state.resizeObserver.observe(host);
  }
  state.initialized=true;notice("");
 }catch(error){
  notice("Could not initialize interactive chart: "+String(error?.message||error).slice(0,130),true);
 }
}
function updateOHLC(bar,time=null){
 const x=byId("chartOHLC");if(!x)return;
 x.textContent=state.coin+"/USDT  O "+showPrice(bar.open)+"  H "+showPrice(bar.high)+
  "  L "+showPrice(bar.low)+"  C "+showPrice(bar.close)+
  (time?" · "+new Date(Number(time)*1000).toLocaleString():"");
}
function removeLines(){
 if(!state.candles)return;
 for(const line of state.lines){try{state.candles.removePriceLine(line);}catch{}}
 state.lines=[];
}
function line(price,title,color,style=0,width=1){
 if(!(Number(price)>0)||!state.candles)return;
 try{
  state.lines.push(state.candles.createPriceLine({price:Number(price),color,lineWidth:width,
    lineStyle:style,axisLabelVisible:true,title}));
 }catch(error){notice("One chart price annotation could not be placed.",true);}
}
// Confirmed swing-area analysis from actual chart-timeframe OHLCV.
// Original implementation. These areas are NOT verified resting orders.
function inferLiquidityZones(points,settings={}){
 const n=Math.max(3,Math.min(30,Math.floor(Number(settings.lookback)||14)));
 const rows=(Array.isArray(points)?points:[]).filter(c=>!c.provisional&&
  [c.time,c.open,c.high,c.low,c.close].every(Number.isFinite)&&
  c.low>0&&c.high>=Math.max(c.open,c.close)&&c.low<=Math.min(c.open,c.close)).slice(-320);
 if(rows.length<2*n+3)return [];
 const zones=[];
 for(let i=n;i+n<rows.length;i++){
  const bar=rows[i],left=rows.slice(i-n,i),right=rows.slice(i+1,i+n+1);
  const hi=left.every(x=>bar.high>x.high)&&right.every(x=>bar.high>=x.high);
  const lo=left.every(x=>bar.low<x.low)&&right.every(x=>bar.low<=x.low);
  for(const kind of ["BSL","SSL"]){
   if(kind==="BSL"&&!hi||kind==="SSL"&&!lo)continue;
   const top=kind==="BSL"?bar.high:
    settings.area==="full"?bar.high:Math.min(bar.open,bar.close);
   const bottom=kind==="SSL"?bar.low:
    settings.area==="full"?bar.low:Math.max(bar.open,bar.close);
   if(top<=bottom)continue;
   let touches=0,volume=0,prior=false,brokenAt=null;
   // Only after n subsequent bars can this swing be known. No lookahead
   // when computing trading activity in its area.
   for(let j=i+n+1;j<rows.length;j++){
    const c=rows[j],hit=c.high>=bottom&&c.low<=top;
    if(hit){if(!prior)touches++;volume+=Math.max(0,Number(c.volume)||0);}
    prior=hit;
    if(kind==="BSL"?c.close>top:c.close<bottom){brokenAt=c.time;break;}
   }
   if(brokenAt!==null&&settings.showBroken===false)continue;
   const threshold=Math.max(0,Number(settings.threshold)||0);
   if(settings.filter==="count"&&touches<threshold||
     settings.filter==="volume"&&volume<threshold)continue;
   zones.push({kind,price:kind==="BSL"?top:bottom,top,bottom,
    touches,volume,broken:brokenAt!==null,breakTime:brokenAt,
    originTime:bar.time,confirmedTime:rows[i+n].time,
    endTime:brokenAt??rows.at(-1).time,index:i,lookback:n,
    timeframe:settings.timeframe??null,evidence:"CONFIRMED_CLOSED_PIVOT",
    source:"OHLC_WHOLE_BAR_VOLUME_NOT_ORDER_BOOK"});
  }
 }
 zones.sort((a,b)=>b.index-a.index);let b=0,l=0;
 return zones.filter(z=>z.kind==="BSL"?++b<=5:++l<=5)
  .sort((a,b)=>a.index-b.index);
}
function swingVolume(value){
 const n=Math.max(0,Number(value)||0);
 return n>=1e9?(n/1e9).toFixed(1)+"B":n>=1e6?(n/1e6).toFixed(1)+"M":
  n>=1e3?(n/1e3).toFixed(1)+"K":n.toFixed(0);
}
function renderLiquidityOverlay(){
 const layer=state.liquidityLayer,host=byId("tvChart"),chart=state.chart,candles=state.candles;
 if(!layer)return;layer.replaceChildren();
 if(!state.liquidityEnabled||!host||!chart||!candles)return;
 const scale=chart.timeScale(),maxX=host.clientWidth-70,maxY=host.clientHeight-28;
 if(maxX<=0||maxY<=0)return;
 for(const z of state.liquidityZones){
  // Do not draw the zone back onto candles before the required right-side
  // pivot bars had actually CLOSED. The pivot began at originTime, but it
  // only became actionable at confirmedTime; no look-ahead visuals.
  const start=scale.timeToCoordinate(z.confirmedTime),end=scale.timeToCoordinate(z.endTime);
  const top=candles.priceToCoordinate(z.top),bottom=candles.priceToCoordinate(z.bottom);
  if(![start,end,top,bottom].every(Number.isFinite))continue;
  const x=Math.min(maxX,Math.max(0,start)),right=Math.min(maxX,Math.max(0,end));
  const y=Math.min(maxY,Math.max(0,Math.min(top,bottom)));
  const bottomY=Math.min(maxY,Math.max(0,Math.max(top,bottom)));
  if(right-x<2)continue;
  const band=document.createElement("div");
  band.className="chart-liq-band "+(z.kind==="BSL"?"chart-liq-buy":"chart-liq-sell")+
   (z.broken?" chart-liq-broken":"");
  band.style.left=x+"px";band.style.top=y+"px";
  band.style.width=Math.max(2,right-x)+"px";
  band.style.height=Math.max(4,bottomY-y)+"px";
  layer.appendChild(band);
  if(right-x>90){
   const badge=document.createElement("div");
   badge.className="chart-liq-label "+(z.kind==="BSL"?"chart-liq-buy-label":"chart-liq-sell-label");
   badge.textContent=z.kind+" "+z.touches+"× · V "+swingVolume(z.volume)+(z.broken?" · BRK":"");
   badge.style.left=Math.max(x,Math.min(maxX-90,right-120))+"px";
   badge.style.top=Math.max(0,Math.min(maxY-17,y-17))+"px";
   layer.appendChild(badge);
  }
 }
}
function resetLiquidityPresentation(){
 state.liquidityZones=[];state.liquidityLayer?.replaceChildren();
 const host=byId("chartLiquidityStatus");
 if(host)host.textContent="Loading "+state.coin+" "+state.timeframe+" liquidity swings…";
}
function renderLiquidityLines(data){
 const host=byId("chartLiquidityStatus");
 if(!state.liquidityEnabled){
  state.liquidityZones=[];renderLiquidityOverlay();
  if(host)host.textContent="Liquidity swings are switched OFF.";
  return;
 }
 if(state.suiHistoricalFocus&&state.historyEndAt===null){
  state.liquidityZones=[];renderLiquidityOverlay();
  if(host)host.textContent="SUI historical trade focus: matching historical candles needed. Use Latest for current swings.";
  return;
 }
 const opts=state.liquiditySettings??{lookback:14,area:"wick",filter:"all",threshold:2,showBroken:true};
 const historical=state.historyEndAt!==null;
 const zones=inferLiquidityZones(data?.candles,{...opts,timeframe:state.timeframe});
 state.liquidityZones=zones;
 for(const z of zones){
  const color=z.kind==="BSL"?"#f9bf70":"#bea0f6";
  line(z.price,(historical?"HIST ":"")+(z.broken?"BROKEN ":"")+z.kind+
    " "+z.touches+"× V "+swingVolume(z.volume),color,
    z.broken?L().LineStyle.Dashed:L().LineStyle.Solid,1);
 }
 renderLiquidityOverlay();
 const recent=zones.slice().reverse().slice(0,6);
 if(host)host.innerHTML='<strong>'+(historical?'HISTORICAL':'CURRENT')+
  ' swing liquidity · '+esc(data?.coin??"")+' · '+esc(state.timeframe)+'</strong>'+
  '<span>BSL '+zones.filter(z=>z.kind==="BSL").length+
  ' · SSL '+zones.filter(z=>z.kind==="SSL").length+
  ' · '+zones.filter(z=>!z.broken).length+' active</span>'+
  '<div class="chart-liq-zone-summary">'+recent.map(z=>'<span class="'+
   (z.kind==="BSL"?"liquidity-bsl":"liquidity-ssl")+'">'+esc(z.kind)+
   ' '+showPrice(z.price)+' · '+z.touches+' revisits · V '+esc(swingVolume(z.volume))+
   (z.broken?' · BROKEN':' · ACTIVE')+'</span>').join("")+'</div>'+
  (!zones.length?'<span>No confirmed swing zones for this timeframe/filter; try pivot lookback 5.</span>':'')+
  '<small>Pivots confirmed '+opts.lookback+' CLOSED '+esc(state.timeframe)+
  ' candles later. Zone bands start at confirmation, NOT at the earlier swing candle. '+
  'Horizontal price lines are guides, not historical executable signals. Whole-candle '+
  'volume is NOT verified resting liquidity or intrabar volume.</small>';
}
function renderPositionLines(data){
 const lib=L();removeLines();
 // Historical trade price levels are research annotations, never active orders.
 if(data.coin==="SUI"&&state.suiHistoricalFocus){
  const t=state.selectedSuiBacktest,lib=L();
  if(t){
   line(t.entryPrice,"BACKTEST ENTRY · NOT LIVE","#6bbdf5",lib.LineStyle.Solid,2);
   line(t.exitPrice,"BACKTEST EXIT · "+(t.reason??"SIMULATED"),"#8cb6eb",lib.LineStyle.Dotted,2);
   line(t.initialStop,"BACKTEST INITIAL SL","#f28c8f",lib.LineStyle.Dashed,2);
   if(t.trailArmedAtExit&&Math.abs(Number(t.stopAtExit)-Number(t.initialStop))>1e-8)
    line(t.stopAtExit,"BACKTEST TRAILING SL","#edba7a",lib.LineStyle.Dashed,1);
   if(t.targetReference>0&&t.exitMode==="fixed")
    line(t.targetReference,"BACKTEST TARGET (SIMULATED)","#84dba6",lib.LineStyle.Dashed,1);
  }
  renderLiquidityLines(data);
  return;
 }
 // Never draw TODAY'S active open-position levels over older historical candles.
 if(state.historyEndAt!==null){renderLiquidityLines(data);return;}
 for(const p of (data.positions??[])){
  const label=data.assetClass==="METALS_FUTURES"?"METALS PAPER":p.engine==="baseline"?"ORIGINAL":"CHALLENGER",side=p.side==="LONG"?"LONG":"SHORT";
  line(p.entryPrice,label+" "+side+" ENTRY",p.engine==="baseline"?"#45dfb4":"#b8a4ff",lib.LineStyle.Solid,2);
  line(p.stop,label+" STOP LOSS","#f28c8f",lib.LineStyle.Dashed,2);
  if(p.targetActive&&p.target>0)line(p.target,label+" TAKE PROFIT","#84dba6",lib.LineStyle.Dashed,1);
  else if(p.target>0)line(p.target,label+" TRAIL REF ONLY","#a694cc",lib.LineStyle.Dotted,1);
 }
 // Independent SUI and NIGHT paper ledgers: never mix their positions or markers.
 const dedicated=data.coin==="NIGHT"?"NIGHT":data.coin==="SUI"?"SUI":null;
 const independent=dedicated&&state.engine==="both"?
   (data.nightPaper?.positions?.[0]??data.suiCanary?.positions?.[0]??
     (dedicated==="NIGHT"?state.liveNight:state.liveCanary)?.open):null;
 if(independent){
  const title=dedicated+" 4H PAPER";
  line(independent.entryPrice??independent.entry,title+" ENTRY",
    dedicated==="NIGHT"?"#dcbcff":"#f6c56c",lib.LineStyle.Solid,2);
  line(independent.stop,title+" STOP","#f28c8f",lib.LineStyle.Dashed,2);
 }
 const v3=state.engine==="both"?data.selectiveV3?.positions?.[0]:null;
 if(v3){
  line(v3.entryPrice,"V3 SELECTIVE PAPER ENTRY","#80caff",lib.LineStyle.Solid,2);
  line(v3.stop,"V3 STOP LOSS","#f28c8f",lib.LineStyle.Dashed,2);
  if(v3.targetActive&&v3.target>0)
   line(v3.target,"V3 TAKE PROFIT","#84dba6",lib.LineStyle.Dashed,1);
 }
 renderLiquidityLines(data);
}
// Activity buttons carry ISO timestamps for saved entries/exits; backtests may
// carry an epoch-millisecond string. Parse both instead of Number(ISO) -> NaN.
function activityTimestamp(raw){
 const value=String(raw??"");
 if(/^[0-9]{13}$/.test(value)){
  const ms=Number(value);return Number.isSafeInteger(ms)&&ms>0?ms:null;
 }
 const ms=Date.parse(value);
 return Number.isFinite(ms)&&ms>0?ms:null;
}
function jumpTo(at){
 const interval={"1m":60,"5m":300,"15m":900,"30m":1800,"1h":3600,"4h":14400,"1d":86400}[state.timeframe];
 const t=Math.floor(at/1000/interval)*interval,first=state.lastData?.candles?.[0]?.time,
 last=state.lastData?.candles?.at(-1)?.time;
 if(!Number.isFinite(t)||t<first||t>last){
  if(!["XAU","XAG","TON"].includes(state.coin)&&Number.isFinite(at)&&
     at>Date.UTC(2020,0,1)&&at<=Date.now()){
   const end=Math.min(Date.now(),at+interval*1000*45);
   if(state.historyEndAt!==null&&Math.abs(state.historyEndAt-end)<interval*1000){
    notice("No verified Binance candles cover this saved trade. No price bar invented.",true);
    return false;
   }
   state.historyEndAt=end;state.pendingFocusAt=at;
   // Fail closed IMMEDIATELY when switching from current to old candles.
   // A previous fresh-quote label must never survive the history transition,
   // even briefly while the bounded provider-candle request is in flight.
   updateLiveQuote(state.liveMarks,null,state.liveMetals,state.liveCanary,state.liveNight);
   const connection=byId("chartConnection");
   if(connection)connection.textContent="LOADING HISTORICAL CANDLES · NOT LIVE";
   notice("Loading actual older Binance candles around this saved trade. History is NOT live.");
   void refresh(true);return true;
  }
  notice("Trade is outside returned real candles; no price bar is invented.",true);return false;
 }
 try{
  state.chart.timeScale().setVisibleRange({from:t-interval*16,to:t+interval*12});
  notice("Focused on saved simulated trade; exact time is in the trade list.");return true;
 }catch{return false;}
}
function focusTrade(coin,at,engine=null,historyKind=null){
 if(!isValidCoin(coin)||!Number.isFinite(Number(at)))return;
 // SUI uses only its new independent 4H paper strategy and matching backtest.
 if(coin==="SUI"||coin==="NIGHT")engine="both";
 if(engine==="selective_v3_forward")engine="both";
 if(["both","baseline","challenger"].includes(engine)){
  state.engine=engine;
  if(byId("chartEngine"))byId("chartEngine").value=engine;
 }
 const diff=Math.max(0,Date.now()-Number(at));
 const options=[["1m",60000],["5m",300000],["15m",900000],["30m",1800000],
  ["1h",3600000],["4h",14400000],["1d",86400000]];
 const match=options.find(([tf,ms])=>diff<270*ms)??options.at(-1);
 state.timeframe=coin==="SUI"?"4h":match[0];
 if(byId("chartTimeframe"))byId("chartTimeframe").value=state.timeframe;
 setCoin(coin,true);
 if(coin==="SUI"&&historyKind==="backtest"){
  state.suiHistoricalFocus=true;state.activity="closed";
  state.selectedSuiBacktest=historyKind==="backtest"?
    (state.suiHistorical?.trades??[]).find(t=>Date.parse(t.exitAt)===Number(at))??null:null;
  if(state.lastData?.coin==="SUI"&&state.initialized)draw(state.lastData,state.lastKey,false);
 }
 state.pendingFocusAt=Number(at);
}

function renderLivePositions(){
 const host=byId("chartLivePositions");if(!host)return;
 const now=Date.now(),coin=state.coin,metal=coin==="XAU"||coin==="XAG";
 const freshAt=(value,ms)=>{const t=typeof value==="number"?value:Date.parse(value??"");
   return Number.isFinite(t)&&t>0&&now>=t&&now-t<=ms;};
 // Quote-age at the server snapshot is NOT the full wall-clock age.
 // Refuse stale prices instead of presenting them as executable live P&L.
 const quoteFresh=(asOf,ageMs,ttl=1500)=>{
  const stamp=typeof asOf==="number"?asOf:Date.parse(asOf??"");
  const elapsed=now-stamp;
  return Number.isFinite(stamp)&&stamp>0&&elapsed>=0&&
    Number.isFinite(ageMs)&&ageMs>=0&&elapsed+ageMs<=ttl;
 };
 const selected=engine=>state.engine==="both"||state.engine===engine;
 if(state.historyEndAt!==null||coin==="SUI"&&state.suiHistoricalFocus){
  host.innerHTML='<div class="chart-live-empty">HISTORICAL SUI CANDLE WINDOW · NOT LIVE. '+
   'Saved entries/exits and hypothetical backtests (where available) are historical. '+
   'Current forward paper positions and their live P&L are intentionally hidden on this older date. '+
   'Tap Latest or Return to live SUI chart to view today\'s paper marks.</div>';
  return;
 }
 if(metal){
  const snapshot=state.liveMetals,m=snapshot?.metals?.[coin];
  if(!m?.open){host.innerHTML='<div class="chart-live-empty">'+esc(coin)+' · No open saved metals paper trade.</div>';return;}
  const valid=!!m.quoteFresh&&freshAt(snapshot?.asOf,12000)&&freshAt(m.quoteAt,15000)&&Number.isFinite(m.unrealizedNet);
  const value=valid?(m.unrealizedNet>=0?"+":"")+m.unrealizedNet.toFixed(3)+" USDT":"NOT PRICED";
  const price=valid?showPrice(m.side==="SHORT"?m.ask:m.bid):"UNVERIFIED";
  const cls=!valid?"chart-live-pnl-unknown":m.unrealizedNet<0?"chart-live-pnl-down":"chart-live-pnl-up";
  host.innerHTML='<div class="chart-live-position"><div class="chart-live-position-top"><b>METALS PAPER · '+esc(m.side??"OPEN")+
   '</b><strong class="'+cls+'">'+esc(value)+'</strong></div><small>Entry '+esc(showPrice(m.entry))+
   ' · Exit quote '+esc(price)+' · SL '+esc(showPrice(m.stop))+' · TP '+esc(showPrice(m.target))+
   '</small><small>'+(valid?'FRESH FUTURES MARK ESTIMATE':'FUTURES QUOTE NOT VERIFIED')+
   ' · Separate simulated ledger; funding and fills not modeled</small></div>';return;
 }
 // Third independent forward-paper experiment never merged into the existing two ledgers.
 const canary=state.engine==="both"?
   coin==="SUI"?state.liveCanary:coin==="NIGHT"?state.liveNight:null:null;
 const canaryCard=canary?.enabled?(()=>{
   const p=canary.open,m=canary.mark;
   const valid=!!p&&m?.status==="FRESH_EXECUTABLE_SIDE_ESTIMATE"&&
     Number.isFinite(m.estimatedNetPnlUSDT)&&quoteFresh(m.asOf,m.quoteAgeMs);
   const val=!p?"NO OPEN TRADE":valid?
     (m.estimatedNetPnlUSDT>=0?"+":"")+m.estimatedNetPnlUSDT.toFixed(3)+" USDT":"NOT PRICED";
   const cls=!valid?"chart-live-pnl-unknown":m.estimatedNetPnlUSDT<0?"chart-live-pnl-down":"chart-live-pnl-up";
   // Only saved independent forward exits; never infer a trade from a candle/backtest.
   const exits=Array.isArray(canary.lastExits)?canary.lastExits.slice(-3).reverse():[];
   const history=exits.map(t=>{
    const raw=t?.netPnl,pnl=raw==null||typeof raw==="string"&&!raw.trim()?null:Number(raw);
    const net=pnl!==null&&Number.isFinite(pnl)?(pnl>=0?"+":"")+pnl.toFixed(3)+" USDT":"NET NOT VERIFIED";
    const side=t.side===1||t.side==="LONG"?"LONG":t.side===-1||t.side==="SHORT"?"SHORT":"UNKNOWN";
    const at=Date.parse(t.exitTime??"");
    return '<small>'+(coin==="SUI"?"SAVED CANARY EXIT":"SAVED NIGHT FORWARD EXIT")+' · '+esc(side)+' · '+esc(t.reason??"REASON NOT VERIFIED")+
      ' · '+esc(net)+' · '+esc(Number.isFinite(at)?new Date(at).toLocaleString():"TIME NOT VERIFIED")+
      ' · '+esc(t.executionSource??"SOURCE NOT VERIFIED")+'</small>';
   }).join("");
   const closed=Number.isSafeInteger(canary.performance?.trades)&&canary.performance.trades>=0?
     canary.performance.trades:exits.length;
   const capital=Number.isFinite(canary.realizedEquityUSDT)?
     canary.realizedEquityUSDT.toFixed(2)+" USDT":"NOT VERIFIED";
   return '<div class="chart-live-position"><div class="chart-live-position-top"><b>'+esc(coin)+' · SEPARATE 4H '+(coin==="SUI"?"CANARY":"PAPER")+
     (p?' · '+esc(p.side):'')+'</b><strong class="'+cls+'">'+esc(val)+'</strong></div>'+
     (p?'<small>Entry '+esc(showPrice(p.entry))+' · SL '+esc(showPrice(p.stop))+
       ' · '+(valid?'Exit-side quote '+esc(showPrice(m.referencePrice)):'Quote not verified')+'</small>':
       '<small>Waiting for a fully closed 4h signal and fresh observed quote</small>')+
     '<small>Volume-confirmed breakout + ATR trail · 0.15% risk · '+esc(m?.status??"NO POSITION")+
     ' · Own simulated 1,000 USDT ledger · no real orders</small>'+
     '<small>'+(coin==="NIGHT"?"UNQUALIFIED EXPERIMENT · FORWARD PAPER HISTORY":"FORWARD CANARY HISTORY")+' · '+esc(closed)+' saved exits · Initial 1,000 USDT · Realized '+esc(capital)+'</small>'+
     (history||'<small>No independent '+esc(coin)+' forward exits saved yet.</small>')+'</div>';
 })():"";
 const snapshot=state.liveMarks,live=freshAt(snapshot?.at,12000);
 const livePositions=(snapshot?.positions??[]).filter(p=>p?.coin===coin&&selected(p.engine));
 const fallback=state.lastData?.coin===coin?(state.lastData.positions??[]).filter(p=>selected(p.engine)):[];
 const rows=live?livePositions:(livePositions.length?livePositions:fallback);
 if(!rows.length){host.innerHTML='<div class="chart-live-empty">'+esc(coin)+'/USDT · '+
  (live?'No open saved position in the selected paper engine.':'Quote snapshot unavailable: open P&L not verified.')+
  ' Scanner runs independently of the browser.</div>'+canaryCard;return;}
 host.innerHTML=rows.map(p=>{
   const reliable=live&&p.markStatus==="FRESH_EXECUTABLE_SIDE_ESTIMATE"&&Number.isFinite(p.netUnrealizedUSDT)&&
     quoteFresh(snapshot?.at,p.quoteAgeMs);
   const value=reliable?(p.netUnrealizedUSDT>=0?"+":"")+p.netUnrealizedUSDT.toFixed(3)+" USDT":"NOT PRICED";
   const cls=!reliable?"chart-live-pnl-unknown":p.netUnrealizedUSDT<0?"chart-live-pnl-down":"chart-live-pnl-up";
   const engine=p.engine==="baseline"?"ORIGINAL":"CHALLENGER",entry=p.entry??p.entryPrice;
   const quote=reliable?showPrice(p.observedExitQuote):"UNVERIFIED",target=p.target??p.targetReference;
   const status=!live?"EXPIRED SNAPSHOT":!p.markStatus?"MARK NOT YET AVAILABLE":
     p.markStatus==="FRESH_EXECUTABLE_SIDE_ESTIMATE"?
     (reliable?"FRESH EXIT-SIDE ESTIMATE":"QUOTE EXPIRED AT DISPLAY"):p.markStatus.replaceAll("_"," ");
   return '<div class="chart-live-position '+(p.engine==="challenger"?"challenger":"")+'">'+
    '<div class="chart-live-position-top"><b>'+engine+' · '+esc(p.side)+'</b>'+
    '<strong class="'+cls+'">'+esc(value)+'</strong></div>'+
    '<small>Entry '+esc(showPrice(entry))+' · '+esc(p.side==="SHORT"?"Ask to exit ":"Bid to exit ")+
    esc(quote)+' · SL '+esc(showPrice(p.stop))+' · '+(p.target==null?"Trail ref ":"TP ")+esc(showPrice(target))+'</small>'+
    '<small>'+esc(status)+' · '+(live&&Number.isFinite(p.quoteAgeMs)?
      'Quote '+Math.round(p.quoteAgeMs+Math.max(0,now-Date.parse(snapshot?.at??"")))+' ms old at display':"Price freshness unverified")+
    ' · Simulated net after modeled fees/slippage</small></div>';
 }).join("")+canaryCard;
}

// Historical backtest is NEVER a saved forward paper fill. We align each
// hypothetical event to an already-returned genuine Binance price candle.
function suiBacktestLayer(data){
 const empty={markers:[],trades:[],unplacedMarkers:0};
 if(data?.coin!=="SUI"||!state.showSuiBacktest||
   !Array.isArray(state.suiHistorical?.trades)||!Array.isArray(data.candles))return empty;
 const intervals={"1m":60,"5m":300,"15m":900,"30m":1800,"1h":3600,"4h":14400,"1d":86400};
 const interval=intervals[data.timeframe];if(!interval)return empty;
 const real=new Set(data.candles.map(c=>c.time));
 const markers=[],trades=[];let unplaced=0;
 for(const t of state.suiHistorical.trades){
  const entry=Date.parse(t?.entryAt??""),exit=Date.parse(t?.exitAt??"");
  if(!Number.isFinite(entry)||!Number.isFinite(exit)||exit<entry||
    !["LONG","SHORT"].includes(t.side)||!(t.entryPrice>0&&t.exitPrice>0))continue;
  trades.push(t);
  for(const [ms,kind] of [[entry,"ENTRY"],[exit,"EXIT"]]){
   const candle=Math.floor(ms/1000/interval)*interval;
   if(!real.has(candle)){unplaced++;continue;}
   markers.push({engine:"sui_4h_historical_backtest",kind,time:candle,
    exactTime:new Date(ms).toISOString(),side:t.side,
    position:kind==="ENTRY"?(t.side==="LONG"?"belowBar":"aboveBar"):(t.side==="LONG"?"aboveBar":"belowBar"),
    shape:kind==="ENTRY"?"circle":"square",
    color:kind==="ENTRY"?"#6bbdf5":"#7c9bec",
    label:kind==="ENTRY"?"BT IN":"BT OUT",
    detail:"HYPOTHETICAL SUI 4H OHLC BACKTEST · "+(t.period??"UNKNOWN")+
     " · "+(t.reason??"")+
     " · net "+(Number.isFinite(t.netPnl)?t.netPnl+" USDT":"unverified")+
     " · NOT a saved forward fill"});
  }
 }
 return {markers,trades,unplacedMarkers:unplaced};
}

function renderActivities(data){
 const positions=state.historyEndAt!==null?[]:(data.positions??[]),trades=data.trades??[],
  backtest=suiBacktestLayer(data),
  canary=state.engine==="both"&&state.historyEndAt===null&&!state.suiHistoricalFocus?
   (data.coin==="SUI"?data.suiCanary:data.coin==="NIGHT"?data.nightPaper:data.selectiveV3??null):null,
  name=data.coin==="NIGHT"?"NIGHT 4H EXPERIMENT":
    data.coin==="SUI"?"SUI 4H CANARY":"V3 SELECTIVE REVERSAL · UNQUALIFIED",
  count=byId("chartEventCount"),
  area=byId("chartActivity"),summary=byId("chartPositionDetails"),unplaced=byId("chartUnplaced");
 if(count)count.textContent=data.coin==="SUI"?
  "NEW SUI 4H HISTORICAL: "+(state.suiHistorical?.trades?.length??0)+
  " hypothetical closed trades · "+backtest.markers.length+
  " arrows on verified candles · FORWARD: "+(data.suiCanary?.trades?.length??0)+
  " saved closed paper trades":
  positions.length+" open · "+trades.length+" closed · "+(data.markers?.length??0)+
  " chart arrows"+(canary?" · "+name+": "+canary.positions.length+
  " open, "+canary.trades.length+" saved exits":"");
 if(summary)summary.innerHTML=positions.length?positions.map(p=>
  '<div class="chart-active-level"><strong>'+esc(data.assetClass==="METALS_FUTURES"?"METALS PAPER":p.engine==="baseline"?"ORIGINAL":"CHALLENGER")+
  ' '+esc(p.side)+'</strong><span>Entry: '+esc(showPrice(p.entryPrice))+
  '</span><span>Stop loss: '+esc(showPrice(p.stop))+'</span><span>'+
  (p.targetActive?"Take profit: ":"ATR trailing reference: ")+esc(showPrice(p.target))+'</span>'+
  '<small>Trail: '+(p.trailArmed?"ARMED":"Not armed")+
  (p.riskBudgetUSDT!=null?" · Planned risk "+esc(p.riskBudgetUSDT)+" USDT":"")+'</small></div>').join(""):
  '<p class="monitor-empty">'+(data.coin==="SUI"?"Historical trade levels are shown when you select a backtested entry/exit. New forward paper position: none saved.":"No saved open trades in this selected engine.")+'</p>';
 if(summary&&canary?.positions?.length){
  summary.innerHTML+=canary.positions.map(p=>
   '<div class="chart-active-level"><strong>'+esc(name)+' · '+esc(p.side)+
   ' · INDEPENDENT PAPER</strong><span>Entry: '+esc(showPrice(p.entryPrice))+
   '</span><span>Stop loss: '+esc(showPrice(p.stop))+
   '</span><small>Separate 1,000 USDT simulated ledger; no real orders</small></div>').join("");
 }
 if(area){
  if(state.activity==="open"){
   area.innerHTML=positions.length?positions.map(p=>
    '<button class="chart-event" type="button" data-jump="'+esc(p.entryAt)+'">'+
    '<strong>'+esc(p.side)+' OPEN · '+esc(data.assetClass==="METALS_FUTURES"?"METALS PAPER":p.engine.toUpperCase())+'</strong>'+
    '<small>Entry '+esc(showPrice(p.entryPrice))+' · '+esc(p.entryAt?new Date(p.entryAt).toLocaleString():"time unverified")+'</small></button>').join(""):
    '<p class="monitor-empty">No open paper trades for this coin/engine.</p>';
  }else{
   area.innerHTML=trades.length?trades.slice(0,35).map(t=>
    '<button class="chart-event" type="button" data-jump="'+esc(t.exitAt)+'">'+
    '<strong>'+esc(t.side)+' CLOSED · '+esc(data.assetClass==="METALS_FUTURES"?"METALS PAPER":t.engine.toUpperCase())+'</strong>'+
    '<small>'+esc(t.reason)+' · Net '+esc(t.netPnl==null?"Unknown":t.netPnl.toFixed(4)+" USDT")+
    ' · '+esc(new Date(t.exitAt).toLocaleString())+'</small></button>').join(""):
    '<p class="monitor-empty">No saved closed paper trades for this coin/engine.</p>';
  }
  if(canary){
   const items=state.activity==="open"?
    canary.positions.map(p=>'<button class="chart-event" type="button" data-jump="'+esc(p.entryAt)+
     '"><strong>'+esc(name)+' · '+esc(p.side)+' OPEN</strong><small>Saved forward-paper entry '+
     esc(showPrice(p.entryPrice))+' · separate ledger</small></button>'):
    canary.trades.slice(0,20).map(t=>'<button class="chart-event" type="button" data-jump="'+esc(t.exitAt)+
     '"><strong>'+esc(name)+' · '+esc(t.side)+' CLOSED</strong><small>'+
     esc(t.reason)+' · net '+esc(Number.isFinite(t.netPnl)?t.netPnl.toFixed(4)+" USDT":"NOT VERIFIED")+
     ' · separate saved forward-paper exit</small></button>');
   area.innerHTML='<div class="chart-canary-activity"><strong>'+esc(name)+' · SEPARATE PAPER HISTORY</strong>'+
    (items.join("")||'<p class="monitor-empty">No independent canary '+(state.activity==="open"?"position":"exits")+
      ' saved yet.</p>')+'</div>'+area.innerHTML;
  }
  if(data.coin==="SUI"&&state.activity==="closed"){
   const btRows=backtest.trades.map(t=>
    '<button class="chart-event" type="button" data-sui-backtest="1" data-jump="'+esc(Date.parse(t.exitAt))+'">'+
    '<strong>NEW SUI 4H · '+esc(t.period??"UNKNOWN")+' · '+esc(t.side)+
    ' BACKTEST ONLY</strong><small>Entry '+esc(t.entryAt?.slice(0,16)??"UNKNOWN")+
    ' @ '+esc(showPrice(t.entryPrice))+' · Initial SL '+esc(showPrice(t.initialStop))+
    ' · Exit '+esc(t.exitAt?.slice(0,16)??"UNKNOWN")+' @ '+esc(showPrice(t.exitPrice))+
    ' · '+esc(t.reason??"EXIT")+' · hypothetical net '+
    esc(Number.isFinite(t.netPnl)?t.netPnl.toFixed(4)+" USDT":"UNKNOWN")+
    ' · not a saved forward fill</small></button>').join("");
   area.innerHTML='<div class="chart-canary-activity"><strong>NEW SUI 4H HISTORICAL BACKTEST · NOT PAPER FILLS</strong>'+
     (btRows||'<p class="monitor-empty">Historical backtest loading or no simulated exits.</p>')+
     '</div>'+area.innerHTML;
  }
  area.querySelectorAll("[data-jump]").forEach(button=>button.addEventListener("click",()=>{
   const at=activityTimestamp(button.dataset.jump);
   if(at===null)return;
   if(button.dataset.suiBacktest==="1")showSuiHistoricalTrade(at);
   else jumpTo(at);
  }));
 }
 if(unplaced){
  const missing=(data.unplacedMarkers??0)+(canary?.unplacedMarkers??0)+
   backtest.unplacedMarkers;
  unplaced.textContent=missing?missing+
    " recorded entry/exit annotations are outside this verified candle window. Select an older trade to load its genuine Binance candles (except metals); no synthetic price bar was created.":"";}
 byId("chartOpenTab")?.classList.toggle("selected",state.activity==="open");
 byId("chartClosedTab")?.classList.toggle("selected",state.activity==="closed");
}
function draw(data,key,reset){
 if(!state.initialized||!state.candles)return;
 const points=data.candles??[];
 if(!points.length)throw Error("No verified provider candles were returned");
 const candles=points.map(c=>({time:c.time,open:c.open,high:c.high,low:c.low,close:c.close}));
 const last=candles.at(-1),lastKey=state.lastKey;
 if(reset||lastKey!==key||state.lastData?.candles?.length!==points.length||
    state.lastData?.candles?.[0]?.time!==points[0].time){
  const price=last.close;
  const precision=price<0.00001?10:price<0.001?8:price<0.1?6:price<100?4:2;
  state.candles.applyOptions({priceFormat:{type:"price",precision,minMove:10**(-precision)}});
  state.candles.setData(candles);
  state.volume.setData(points.map(c=>({time:c.time,value:c.volume,
    color:c.close>=c.open?"#255f53":"#633d4f"})));
  state.chart.timeScale().fitContent();
  // Initial view shows a manageable number of candles, not every historical bar shrunk into a tiny picture.
  state.chart.timeScale().setVisibleLogicalRange({from:Math.max(0,points.length-105),to:points.length+6});
 }else{
  state.candles.update(last);
  state.volume.update({time:last.time,value:points.at(-1).volume,
    color:last.close>=last.open?"#255f53":"#633d4f"});
 }
 if(state.quoteLine){try{state.candles.removePriceLine(state.quoteLine);}catch{}state.quoteLine=null;}
 const markers=[...(data.markers??[]),...(data.suiCanary?.markers??[]),
  ...(data.nightPaper?.markers??[]),...(data.selectiveV3?.markers??[]),
  ...suiBacktestLayer(data).markers]
   .sort((a,b)=>a.time-b.time||a.label.localeCompare(b.label)).slice(-120).map(m=>({
  time:m.time,position:m.position,shape:m.shape,color:m.color,text:m.label,size:1.2
 }));
 state.markers.setMarkers(markers);
 renderPositionLines(data);
 state.lastKey=key;state.lastData=data;state.currentBar=last;
 // Candle redraw removes custom price-line objects. Recreate one only from
 // recently observed verified quote evidence; otherwise label the most recent
 // candle close DELAYED. Do this for both live and historical chart views.
 // A valid quote must never leave "FRESH" metadata without an actual line.
 updateLiveQuote(state.liveMarks,state.liveMarketQuotes,state.liveMetals,
  state.liveCanary,state.liveNight);
 updateOHLC(last);
 renderActivities(data);
 renderLivePositions();
 if(Number.isFinite(state.pendingFocusAt)){
  const focusAt=state.pendingFocusAt;state.pendingFocusAt=null;
  jumpTo(focusAt);
 }
 const at=byId("chartUpdateTime"),link=byId("chartConnection");
 if(at)at.textContent=(data.assetClass==="METALS_FUTURES"?"Futures":"Spot")+
   " candles checked "+new Date().toLocaleTimeString()+" · "+(state.historyEndAt!==null||state.suiHistoricalFocus?"HISTORICAL BACKTEST · NOT LIVE · ":"")+
    (points.at(-1).provisional?"current candle is STILL FORMING":"last candle CLOSED")+
    (data.assetClass==="METALS_FUTURES"&&!data.feedFresh?" · FUTURES QUOTE NOT VERIFIED FRESH":"");
 const source=byId("chartPriceSource");
 if(source)source.textContent=data.assetClass==="METALS_FUTURES"?
   "Binance USD-M TradFi Futures OHLC · separate metals paper ledger · no real orders":
   data.coin==="SUI"?
   "SUI: new forward 4h paper (gold) and new 4H historical OHLC backtest (blue) — separate SIMULATED records":
   data.coin==="NIGHT"?
   "NIGHT 4h unqualified volume breakout · saved forward paper ONLY":
   data.selectiveV3?"Binance Spot public OHLC · ORIGINAL / Challenger plus distinct V3 SAVED forward paper arrows (V3 is NOT profit-qualified)":
   "Binance Spot public OHLC · separately simulated original/challenger paper fills";
 if(link){link.textContent=state.historyEndAt!==null||state.suiHistoricalFocus?"HISTORICAL · NOT LIVE":data.assetClass==="METALS_FUTURES"?
     (data.feedFresh?"METALS FUTURES · PAPER":"METALS · QUOTE STALE"):
     (data.paperScannerEnabled===false?"SPOT OBSERVATION · NO TRADES":"SPOT · PAPER ONLY");
    link.classList.toggle("monitor-state-danger",data.assetClass==="METALS_FUTURES"&&!data.feedFresh);}
}
async function refresh(force=false){
 if(!state.connected||!state.fetcher)return;
 if(!force&&!isShown())return;
 if(state.loading){state.requestSeq++;state.queuedRefresh=true;return;}
 initialize();
 if(!state.initialized)return;
 state.loading=true;
 const seq=++state.requestSeq;
 const key=state.coin+"|"+state.timeframe+"|"+state.engine,old=state.lastKey;
 const link=byId("chartConnection");if(link)link.textContent="UPDATING...";
 try{
  const query="/api/chart?coin="+encodeURIComponent(state.coin)+"&tf="+encodeURIComponent(state.timeframe)+
   "&engine="+encodeURIComponent(state.engine)+"&bars=320"+
   (state.historyEndAt!==null?"&before="+encodeURIComponent(state.historyEndAt):"");
  const data=await state.fetcher(query);
  if(seq!==state.requestSeq||key!==state.coin+"|"+state.timeframe+"|"+state.engine)return;
  if(data.mode!=="PAPER_ONLY_INTERACTIVE_CANDLE_CHART"||data.coin!==state.coin||
     data.engine!==state.engine||data.timeframe!==state.timeframe||!Array.isArray(data.candles))
   throw Error("Chart data did not match selected coin and engine");
  draw(data,key,force&&old!==key);
  const goldNote=byId("chartGoldReview"),goldReview=data.goldEntryReview;
  if(goldNote){
   const isGold=state.coin==="XAU"&&state.timeframe==="30m"&&state.engine!=="challenger";
   goldNote.hidden=!isGold||!goldReview;
   goldNote.textContent=!isGold||!goldReview?"":(
    "GOLD ORIGINAL · SAVED PAPER ENTRY REVIEW · "+
    (goldReview.riskFlags?.includes("LOWER_SWEEP_REJECTION_AGAINST_SHORT")?
      "Lower-price sweep rejected; SHORT had reversal risk. ":"")+
    (goldReview.riskFlags?.includes("UPPER_SWEEP_REJECTION_AGAINST_LONG")?
      "Upper-price sweep rejected; LONG had reversal risk. ":"")+
    (goldReview.riskFlags?.includes("WEAK_EMA20_EMA50_SEPARATION")?
      "EMA20/50 trend separation was weak. ":"")+
    "Wick "+goldReview.lowerWickPct+"% lower / "+goldReview.upperWickPct+"% upper; "+
    "relative volume "+(goldReview.relativeVolume??"unknown")+"x. "+
    "Read-only candle evidence, NOT confirmed pending orders or a new buy/sell signal."
   );
  }
  const candidateNote=byId("chartGoldChallenger"),g=data.goldChallenger;
  if(candidateNote){
   candidateNote.hidden=state.coin!=="XAU"||!g;
   candidateNote.textContent=!g?"":(
     "GOLD CHALLENGER · ACTIVE FORWARD PAPER STRATEGY (NOT PROVEN PROFITABLE) · "+
     "Sweep + completed-candle confirmation · "+
     "Closed "+(g.closed??"unknown")+" · Net realized "+(g.realizedPnl??"unknown")+" USDT · "+
     (g.open?"OPEN "+g.side+" entry "+g.entry+" SL "+g.stop+" TP "+g.target:
      g.pending?"PENDING "+g.pending:"No open trade")+
     " · Fresh exit quote: "+(g.quoteFresh?"YES":"NO")+
     " · New entry quote: "+(g.entryQuoteEligible?"ELIGIBLE":"BLOCKED")+
     (typeof g.observedSpreadPct==="number"?
       " · Spread "+g.observedSpreadPct.toFixed(4)+"%":"")+
     (g.waitingForSafeSpread?" · Waiting for safer spread before signal expiry":"")+
     ". Independent paper ledger; no live exchange orders."
   );
  }
  const flowNote=byId("chartGoldOrderflow"),flow=data.goldChallenger?.orderflow;
  if(flowNote){
   const show=state.coin==="XAU"&&!!data.goldChallenger;
   flowNote.hidden=!show;
   if(show){
    const d=flow?.depth,t=flow?.taker60s,m=data.goldChallenger.forwardEvidence;
    const fmt=n=>typeof n==="number"&&Number.isFinite(n)?n.toFixed(3):"—";
    const depthText=d?"Visible Binance XAU top-"+d.levels+" order-book levels (not hidden stops): "+
      "buy-limit qty "+fmt(d.bidQty20)+" / sell-limit qty "+fmt(d.askQty20)+
      " · depth imbalance "+fmt(d.imbalance20):
      "No verified fresh order-book depth available";
    const takerText=t&&t.evidenceReady?"Executed 60s taker BUY "+
      fmt(t.buyQty)+" / SELL "+fmt(t.sellQty)+" · delta "+fmt(t.aggressiveDelta):
      "Taker-flow sample not yet reliable";
    const forwardText=m?"Saved forward trades "+m.includedVerifiedClosed+
      " · Net/trade "+fmt(m.overall?.expectancyUSDT)+" USDT"+
      " · Profit factor "+fmt(m.overall?.profitFactor)+
      " · Max closed-trade drawdown "+fmt(m.overall?.maxClosedEquityDrawdownUSDT)+" USDT"+
      " · "+m.evidenceStatus:"";
    const guard=data.goldChallenger.lastRiskReview;
    const gate=guard?.allowed===false?" · Last paper entry blocked: "+
      (guard.reasons??[]).join(", "):"";
    flowNote.textContent="GOLD ORDER FLOW · "+depthText+" · "+takerText+
      " · "+forwardText+gate+
      " · Observational exchange data; no prediction or proven profitability.";
   }else flowNote.textContent="";
  }
  const signalNote=byId("chartGoldSignalAudit");
  if(signalNote){
   const candidate=state.coin==="XAU"?data.goldChallenger:null;
   signalNote.hidden=!candidate;
   const a=candidate?.signalAudit,r=candidate?.goldRegime;
   if(candidate){
    const historical=candidate.historicalFunnel;
    const stages=a?.stages??{},rejects=(
     (stages.SWEEP_WICK_REJECTED??0)+(stages.NO_CONFIRMATION??0)+
     (stages.ATR_OUTSIDE_RANGE??0)+(stages.VOLUME_TOO_LOW??0)+
     (stages.CONFIRMATION_EXTENDED??0)+(stages.OPPOSING_STRONG_TREND??0));
    const newest=(a?.recent??[]).at(-1);
    const reasons={
     NO_CONFIRMATION:"No second-candle direction confirmation",
     SWEEP_WICK_REJECTED:"Wick rejection insufficient",
     ATR_OUTSIDE_RANGE:"Volatility outside allowed range",
     VOLUME_TOO_LOW:"Confirmation volume insufficient",
     CONFIRMATION_EXTENDED:"Confirmation already overextended",
     OPPOSING_STRONG_TREND:"Proposed trade opposes a strong trend",
     QUALIFIED:"Setup passed candle checks, then quote/risk gates apply"
    };
    const lastText=newest?" · Latest examined "+(newest.side??"")+
     " setup: "+(reasons[newest.stage]??newest.stage)+
     " ("+newest.candleAt+")":"";
    const hs=historical?.stages??{};
    const historicalText=historical?" · Historic review "+
      historical.candles+" closed 30m bars: "+
      (hs.NO_SWEEP??0)+" no sweep, "+
      (hs.SWEEP_WICK_REJECTED??0)+" weak rejections, "+
      (hs.NO_CONFIRMATION??0)+" no confirmation, "+
      (hs.VOLUME_TOO_LOW??0)+" low volume, "+
      (hs.OPPOSING_STRONG_TREND??0)+" opposed strong trend, "+
      (hs.QUALIFIED??0)+" qualifying candle setups":"";
    signalNote.textContent="GOLD 30m DECISION AUDIT · Regime "+
      (r?.mode??"unknown")+
      historicalText+
      " · Since upgrade evaluated LIVE closed candles: "+(a?.processed??0)+
      " · Potential setups rejected: "+rejects+
      " · Qualified setups: "+(stages.QUALIFIED??0)+
      lastText+
      " · Rejections can protect capital; more signals do not imply higher profits.";
   }else signalNote.textContent="";
  }
  notice("");
 }catch(error){
  const signalNote=byId("chartGoldSignalAudit");
  if(signalNote){signalNote.hidden=true;signalNote.textContent="";}
  const flowNote=byId("chartGoldOrderflow");
  if(flowNote){flowNote.hidden=true;flowNote.textContent="";}
  const candidateNote=byId("chartGoldChallenger");if(candidateNote){candidateNote.hidden=true;candidateNote.textContent="";}
  const goldNote=byId("chartGoldReview");if(goldNote){goldNote.hidden=true;goldNote.textContent="";}
  if(link)link.textContent="CHART DATA UNAVAILABLE";
  notice("Chart could not refresh: "+String(error?.message||error).slice(0,160)+
    ". Existing chart (if any) is historic, not live.",true);
 }finally{
  state.loading=false;state.lastFetchAt=Date.now();
  if(state.queuedRefresh){state.queuedRefresh=false;setTimeout(()=>refresh(true),0);}
 }
}
function applyMarketCapabilities(coin){
 const metals=coin==="XAU"||coin==="XAG",sui=coin==="SUI"||coin==="NIGHT";
 const archiveControls=byId("suiHistoryControls");
 if(archiveControls)archiveControls.classList.toggle("hidden",coin!=="SUI");
 const tf=byId("chartTimeframe"),engine=byId("chartEngine");
 if(tf){
  const allowed=coin==="XAU"?new Set(["30m","1h","4h"]):
    coin==="XAG"?new Set(["15m","30m","1h","4h"]):null;
  for(const option of tf.options)option.disabled=!!allowed&&!allowed.has(option.value);
  if(allowed&&!allowed.has(state.timeframe)){
   state.timeframe=coin==="XAU"?"30m":"15m";tf.value=state.timeframe;
  }
 }
 if(engine){
  if(metals||sui){state.engine="both";engine.value="both";}
  engine.disabled=metals||sui;
  engine.title=sui?coin+" runs only its 4h volume breakout + ATR trailing paper research strategy":
    metals?"Separate metals paper ledger":"Choose paper engine";
  const all=[...engine.options].find(x=>x.value==="both");
  if(all)all.textContent=sui?coin+" 4H ACTIVE + HISTORY":"Original + challenger";
 }
}
function setCoin(coin,preserveFocusedEngine=false){
 if(!isValidCoin(coin)||!byId("chartCoin"))return;
 const options=[...byId("chartCoin").options];
 if(!options.some(o=>o.value===coin))return;
 const changed=state.coin!==coin;
 // Historical Challenger focus must never leak into a newly selected coin.
 if(changed&&!preserveFocusedEngine){
  state.engine="both";
  if(byId("chartEngine"))byId("chartEngine").value="both";
  window.BasitCoinLedger?.setEngine("both");
 }
 if(changed){state.historyEndAt=null;state.pendingFocusAt=null;
  state.suiHistoricalFocus=false;state.selectedSuiBacktest=null;}
 state.coin=coin;byId("chartCoin").value=coin;state.lastKey=null;if(changed)resetLiquidityPresentation();
 if((coin==="SUI"||coin==="NIGHT")&&changed){
  state.timeframe="4h";
  if(byId("chartTimeframe"))byId("chartTimeframe").value="4h";
 }
 // Selecting SUI always starts on LIVE forward-paper candles and open
 // positions. Backtests are opt-in using the dedicated history button.
 if(changed)state.activity="open";
 applyMarketCapabilities(coin);updateSuiHistorySummary();renderLivePositions();
 // Programmatic setCoin() previously changed the chart but left the selected
 // coin's independent P&L and journal on the PREVIOUS symbol.
 // The parent callback is guarded (it acts only if its coin differs), so
 // normal watchlist selections never recurse or change another ledger.
 if(changed&&typeof state.onCoinChanged==="function")state.onCoinChanged(coin);
 if(state.connected){refresh(true);}else notice("Connect to load this coin's protected chart.");
}
function init(fetcher,coins,preferredCoin=null,onCoinChanged=null){
 if(typeof fetcher!=="function"||!Array.isArray(coins))return;
 state.fetcher=fetcher;
 state.onCoinChanged=typeof onCoinChanged==="function"?onCoinChanged:null;
 const unique=[...new Set(coins)].filter(isValidCoin);
 const select=byId("chartCoin");
 if(select&&!select.dataset.ready){
  const preferred=unique.includes(preferredCoin)?preferredCoin:unique.includes("BTC")?"BTC":unique[0];
  if(!preferred){notice("No enabled Binance Spot coins for charting.",true);return;}
  select.innerHTML=unique.map(c=>'<option value="'+c+'">'+c+'/USDT'+
    (c==="XAU"?" · Gold Futures":c==="XAG"?" · Silver Futures":c==="TON"?" · Observation":"")+'</option>').join("");
  state.coin=preferred;select.value=preferred;select.dataset.ready="true";
  applyMarketCapabilities(preferred);
  select.addEventListener("change",()=>{
   const changed=state.coin!==select.value;
   // On manual coin selection restore both independent paper accounts.
   // Do not inherit an engine selected only to inspect an older saved exit.
   if(changed){
    state.engine="both";
    if(byId("chartEngine"))byId("chartEngine").value="both";
    window.BasitCoinLedger?.setEngine("both");
   }
   state.coin=select.value;state.lastKey=null;resetLiquidityPresentation();
   if(changed){state.historyEndAt=null;state.pendingFocusAt=null;
    state.suiHistoricalFocus=false;state.selectedSuiBacktest=null;}
   if(changed&&(state.coin==="SUI"||state.coin==="NIGHT")){
    state.timeframe="4h";
    if(byId("chartTimeframe"))byId("chartTimeframe").value="4h";
   }
   // Normal coin switching returns to active positions, including SUI.
   // Historical simulations are never opened automatically.
   if(changed)state.activity="open";
   applyMarketCapabilities(state.coin);updateSuiHistorySummary();renderLivePositions();
   // A chart coin change must update ALL selected-coin evidence, not only candles.
   // The parent callback calls setCoin -> refresh; avoid duplicate overlapping requests.
   if(state.onCoinChanged)state.onCoinChanged(state.coin);else refresh(true);});
  byId("chartTimeframe")?.addEventListener("change",e=>{
    state.timeframe=e.target.value;applyMarketCapabilities(state.coin);
    state.lastKey=null;resetLiquidityPresentation();refresh(true);});
  byId("chartShowLiquidity")?.addEventListener("change",e=>{
   state.liquidityEnabled=e.target.checked;
   if(state.lastData?.coin===state.coin)renderPositionLines(state.lastData);
  });
  for(const [id,key] of Object.entries({chartSwingLookback:"lookback",
   chartSwingArea:"area",chartLiquidityFilter:"filter",
   chartLiquidityThreshold:"threshold",chartLiquidityBroken:"showBroken"})){
   byId(id)?.addEventListener("change",e=>{
    state.liquiditySettings[key]=key==="showBroken"?e.target.checked:
     ["lookback","threshold"].includes(key)?Number(e.target.value):e.target.value;
    if(state.lastData?.coin===state.coin)renderPositionLines(state.lastData);
   });
  }
  byId("chartEngine")?.addEventListener("change",e=>{
   state.engine=e.target.value;state.lastKey=null;
   // Original-only must also filter the selected coin's saved trade rows/P&L
   // instead of showing challenger exits under an Original chart.
   window.BasitCoinLedger?.setEngine(state.engine);
   renderLivePositions();refresh(true);
  });
  byId("chartRefresh")?.addEventListener("click",()=>refresh(true));
  byId("chartFit")?.addEventListener("click",()=>{
   state.chart?.timeScale().fitContent();state.chart?.timeScale().scrollToRealTime();
  });
  byId("chartLatest")?.addEventListener("click",returnToLiveSui);
  byId("suiReturnLive")?.addEventListener("click",returnToLiveSui);
  byId("suiShowLatestBacktest")?.addEventListener("click",showLatestSuiHistoricalTrade);
  byId("chartZoomIn")?.addEventListener("click",()=>state.chart?.timeScale().setVisibleLogicalRange(zoom(0.7)));
  byId("chartZoomOut")?.addEventListener("click",()=>state.chart?.timeScale().setVisibleLogicalRange(zoom(1.4)));
  byId("chartOpenTab")?.addEventListener("click",()=>{state.activity="open";if(state.lastData)renderActivities(state.lastData);});
  byId("chartClosedTab")?.addEventListener("click",()=>{state.activity="closed";if(state.lastData)renderActivities(state.lastData);});
  byId("suiShowBacktest")?.addEventListener("change",e=>{
   state.showSuiBacktest=e.target.checked;
   if(state.lastData&&state.coin==="SUI")draw(state.lastData,state.lastKey,false);
  });
 }
 state.connected=true;
 initialize();
 if(isShown())refresh(true);
}
function zoom(factor){
 const range=state.chart?.timeScale().getVisibleLogicalRange();
 if(!range)return {from:0,to:100};
 const middle=(range.from+range.to)/2,span=(range.to-range.from)*factor;
 return {from:middle-span/2,to:middle+span/2};
}
function updateLiveQuote(marks,marketQuotes,metals,suiCanary=null,nightPaper=null){
 const previous=state.liveCanary?.open,priorNight=state.liveNight?.open;
 // Preserve the last observed quote snapshot for candle redraw only. Each
 // attempted re-use still passes the existing strict snapshot/quote-age gates.
 // Historical view passes null deliberately; do NOT promote that to live data.
 if(marketQuotes)state.liveMarketQuotes=marketQuotes;
 state.liveMarks=marks??null;state.liveMetals=metals??null;state.liveCanary=suiCanary;
 state.liveNight=nightPaper;
 renderLivePositions();
 // Keep independent SUI chart entry/stop levels synchronized with new forward paper positions.
 const current=suiCanary?.open;
 if(state.coin==="SUI"&&state.lastData&&state.initialized&&state.candles&&
    (previous?.entry!==current?.entry||previous?.stop!==current?.stop))
  renderPositionLines(state.lastData);
 if(state.coin==="NIGHT"&&state.lastData&&state.initialized&&state.candles&&
    (priorNight?.entry!==nightPaper?.open?.entry||priorNight?.stop!==nightPaper?.open?.stop))
  renderPositionLines(state.lastData);
 if(!state.initialized||!state.candles)return;
 if(state.quoteLine){try{state.candles.removePriceLine(state.quoteLine);}catch{}state.quoteLine=null;}
 state.quoteLineSource=null;
 // A dated historical close is useful chart context when the fresh market
 // feed is unavailable. Label it explicitly as DELAYED; never mark paper PnL.
 const delayedClose=()=>{
  const last=state.lastData?.candles?.at(-1);
  const price=Number(last?.close);
  if(!(price>0&&Number.isFinite(price)))return;
  try{
   state.quoteLine=state.candles.createPriceLine({price,color:"#8396a6",
    lineWidth:1,lineStyle:L().LineStyle.Dotted,axisLabelVisible:true,
    title:"LAST CLOSED · NOT LIVE"});
   state.quoteLineSource="LAST_CLOSED_CANDLE_DELAYED";
  }catch{state.quoteLine=null;}
 };
 if(state.historyEndAt!==null||state.suiHistoricalFocus){delayedClose();return;}
 const now=Date.now(),recent=(at,maxAgeMs=45000)=>{
  const ms=typeof at==="number"?at:Date.parse(at??"");
  return Number.isFinite(ms)&&ms<=now&&now-ms<=maxAgeMs;
 };
 const metal=(state.coin==="XAU"||state.coin==="XAG")?metals?.metals?.[state.coin]:null;
 if(metal){
  if(!metal.quoteFresh||!(metal.mark>0)||!recent(metals?.asOf)||!recent(metal.quoteAt,15000)){
   delayedClose();return;
  }
  state.quoteLine=state.candles.createPriceLine({price:metal.mark,color:"#b8a4ff",lineWidth:1,
   lineStyle:L().LineStyle.Dotted,axisLabelVisible:true,title:"FUTURES MARK · PAPER"});
  state.quoteLineSource="FRESH_INDICATIVE_FUTURES_MARK";
  return;
 }
 if(!recent(marks?.at,12000)||!recent(marketQuotes?.asOf,12000)){
  delayedClose();return;
 }
 const selected=marks?.positions?.filter(x=>x.coin===state.coin&&
   (state.engine==="both"||x.engine===state.engine))??[];
 const verified=selected.filter(x=>x.markStatus==="FRESH_EXECUTABLE_SIDE_ESTIMATE"&&
   Number.isFinite(x.quoteAgeMs)&&x.quoteAgeMs>=0&&x.quoteAgeMs<=1500);
 // With multiple saved positions, only show an INDICATIVE mid; do not pick a
 // single exit-side quote and misrepresent it as valid for opposing positions.
 const q=marketQuotes?.quotes?.[state.coin];
 // Quote age stored at the server snapshot is insufficient by itself; a
 // cached snapshot may be seconds old by the time Chrome displays the line.
 const qFresh=q?.fresh===true&&Number.isFinite(q.ageMs)&&q.ageMs>=0&&q.ageMs<=1500&&
   recent(q.receivedAt,1500);
 const position=qFresh&&selected.length===1&&verified.length===1?verified[0]:null;
 const price=position?.observedExitQuote>0?position.observedExitQuote:
   qFresh&&q.bid>0&&q.ask>=q.bid?(q.bid+q.ask)/2:null;
 if(!(price>0)){delayedClose();return;}
 state.quoteLine=state.candles.createPriceLine({price,color:"#70a7df",lineWidth:1,
   lineStyle:L().LineStyle.Dotted,axisLabelVisible:true,
   title:position?position.side+" EXIT BID/ASK":"SPOT INDICATIVE MID · NO FILL"});
 state.quoteLineSource=position?"FRESH_INDICATIVE_EXIT_SIDE":"FRESH_INDICATIVE_SPOT_MID";
}
function updateSuiHistorySummary(){
 const host=byId("suiBacktestSummary");if(!host)return;
 const study=state.suiHistorical,trades=Array.isArray(study?.trades)?study.trades:[];
 if(!study){host.textContent="SUI new 4H historical records: select SUI to load.";return;}
 const valid=trades.filter(t=>Number.isFinite(t.netPnl)),net=valid.reduce((n,t)=>n+t.netPnl,0);
 const wins=valid.filter(t=>t.netPnl>0).length,losses=valid.filter(t=>t.netPnl<0).length;
 host.textContent="NEW SUI 4H HISTORICAL · "+trades.length+" simulated closed trades · "+
  wins+" wins / "+losses+" losses · Net "+(net>=0?"+":"")+net.toFixed(2)+
  " USDT · "+String(study.firstCandle??"").slice(0,10)+" to "+
  String(study.lastClosedCandle??"").slice(0,10)+
  " · HISTORICAL ONLY, NOT FORWARD EXECUTIONS";
}
function showSuiHistoricalTrade(at=null){
 if(state.coin!=="SUI"){notice("Select SUI to view new 4H historical trades.",true);return false;}
 const trades=state.suiHistorical?.trades??[];
 const t=trades.find(t=>Date.parse(t.exitAt)===at)??trades[0];
 if(!t){notice("New SUI historical trade data is not yet available.",true);return false;}
 const time=Date.parse(t.exitAt);if(!Number.isFinite(time))return false;
 state.suiHistoricalFocus=true;state.selectedSuiBacktest=t;
 state.showSuiBacktest=true;
 if(byId("suiShowBacktest"))byId("suiShowBacktest").checked=true;
 state.activity="closed";state.timeframe="4h";
 if(byId("chartTimeframe"))byId("chartTimeframe").value="4h";
 if(state.lastData?.coin==="SUI"&&state.initialized){
  draw(state.lastData,state.lastKey,false);
  jumpTo(time);
 }else{
  state.pendingFocusAt=time;
  if(state.connected)void refresh(true);
 }
 return true;
}
function showLatestSuiHistoricalTrade(){return showSuiHistoricalTrade();}
function returnToLiveSui(){
 // Latest must return ALL crypto charts from bounded historical candles,
 // not just SUI. Otherwise old BTC/ETH trades leave a permanently delayed chart.
 const hadHistory=state.suiHistoricalFocus||state.historyEndAt!==null;
 state.suiHistoricalFocus=false;state.selectedSuiBacktest=null;
 state.historyEndAt=null;state.pendingFocusAt=null;
 if(hadHistory&&state.connected)void refresh(true);
 else state.chart?.timeScale().scrollToRealTime();
}
function setSuiHistory(history){
 state.suiHistorical=history?.historicalBacktest?.trades&&Array.isArray(history.historicalBacktest.trades)?
   history.historicalBacktest:null;
 updateSuiHistorySummary();
 // Loading historical research must not move a live selected coin into an
 // old candle window. Redraw only if the chart already exists.
 if(state.coin==="SUI"&&state.lastData&&state.initialized)
  draw(state.lastData,state.lastKey,false);
}
window.BasitTradeChart={init,refresh,setCoin,focusTrade,setSuiHistory,showSuiHistoricalTrade,showLatestSuiHistoricalTrade,returnToLiveSui,updateLiveQuote,getStatus:()=>({
 coin:state.coin,timeframe:state.timeframe,engine:state.engine,connected:state.connected,
 initialized:state.initialized,lastFetchAt:state.lastFetchAt,dataCoin:state.lastData?.coin??null,
 candles:state.lastData?.candles?.length??0,visibleTradeMarkers:state.lastData?.markers?.length??0,
 newSuiHistoricalTrades:state.suiHistorical?.trades?.length??0,
 suiHistoricalFocus:state.suiHistoricalFocus,
 selectedSuiHistoricalExit:state.selectedSuiBacktest?.exitAt??null,
 historicalModeledLevelLines:state.suiHistoricalFocus&&state.selectedSuiBacktest?state.lines.length:0,
 visibleSuiBacktestMarkers:suiBacktestLayer(state.lastData).markers.length,
 historicalCandleWindow:state.historyEndAt!==null,
 open:state.lastData?.positions?.length??0,closed:state.lastData?.trades?.length??0,
 // A delayed historic line is visible, but it is NOT a live price line.
 liquidityEnabled:state.liquidityEnabled,
 liquidityZones:state.liquidityZones.map(z=>({kind:z.kind,price:z.price,
  top:z.top,bottom:z.bottom,touches:z.touches,volume:z.volume,broken:z.broken,
  originTime:z.originTime,confirmedTime:z.confirmedTime,lookback:z.lookback,
  timeframe:z.timeframe,evidence:z.evidence,source:z.source})),
 liquiditySettings:{...state.liquiditySettings},
 liquidityOverlayAvailable:!!state.liquidityLayer,
 chartPriceLineVisible:!!state.quoteLine,
 livePriceLineVisible:!!state.quoteLine&&state.quoteLineSource!==null&&
  state.quoteLineSource.startsWith("FRESH_INDICATIVE_"),
 priceLineSource:state.quoteLineSource,
 livePositionPanelVisible:!!byId("chartLivePositions")
})};
})();
