import concurrent.futures, urllib.request, urllib.parse, urllib.error, json, pathlib, datetime, threading, time
coins="BTC ETH SOL BNB XRP DOGE ADA LINK AVAX SUI NIGHT NEAR UNI AAVE PEPE TRX LTC BCH XLM HBAR ETC DOT ATOM FIL ICP SHIB OP ARB FET RENDER APT".split()
root=pathlib.Path(__file__).parent/'data'; root.mkdir(exist_ok=True)
def ms(s): return int(datetime.datetime.fromisoformat(s.replace('Z','+00:00')).timestamp()*1000)
step=1800000;start=ms('2026-11-10T00:00:00Z');end=ms('2026-12-21T03:00:00Z');abort=threading.Event()
def one(coin):
 p=root/(coin+'.json')
 if p.exists(): return coin,'cached',len(json.loads(p.read_text()))
 rows=[];cursor=start
 try:
  while cursor<end and not abort.is_set():
   url='https://data-api.binance.vision/api/v3/klines?'+urllib.parse.urlencode(dict(symbol=coin+'USDT',interval='30m',startTime=cursor,endTime=end-1,limit=1000))
   with urllib.request.urlopen(url,timeout=20) as r: data=json.load(r)
   if not isinstance(data,list): return coin,'non-list',0
   if not data: break
   if rows and data[0][0]<=rows[-1][0]: return coin,'noncontiguous page',0
   rows+=data;cursor=data[-1][0]+step
   if len(data)<1000: break
  if not rows: return coin,'no history',0
  if any(b[0]!=a[0]+step for a,b in zip(rows,rows[1:])): return coin,'gapped',len(rows)
  if rows[-1][0]+step!=end: return coin,'truncated',len(rows)
  for x in rows:
   o,h,l,c,v=map(float,x[1:6])
   if not (0<l<=min(o,c)<=max(o,c)<=h and v>=0 and x[6]==x[0]+step-1): return coin,'invalid',len(rows)
  p.write_text(json.dumps(rows,separators=(',',':')))
  return coin,'ok',len(rows)
 except urllib.error.HTTPError as e:
  if e.code in (418,429): abort.set()
  return coin,'HTTP '+str(e.code),len(rows)
 except Exception as e: return coin,type(e).__name__,len(rows)
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
 for future in concurrent.futures.as_completed([pool.submit(one,c) for c in coins]):
  print(*future.result(),flush=True)
print('DONE',flush=True)

