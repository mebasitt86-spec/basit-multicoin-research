import json, urllib.request, urllib.parse, time, concurrent.futures, statistics, math
from pathlib import Path
data=json.loads(Path('input.json').read_text())
def get(t):
 t=dict(t); e=t['entryAt']; x=t['exitAt']; start=((e+59999)//60000)*60000; end=(x//60000)*60000-1
 p={'symbol':t['coin']+'USDT','interval':'1m','startTime':start,'endTime':end,'limit':1000}
 if end<start:return {'error':'no complete bars'}
 url='https://data-api.binance.vision/api/v3/klines?'+urllib.parse.urlencode(p)
 for j in range(3):
  try:
   with urllib.request.urlopen(url,timeout=30) as r: raw=json.load(r)
   break
  except Exception as exc:
   if j==2:return {'error':str(exc),'coin':t['coin'],'entryAt':e}
   time.sleep(1+j)
 expected=(end+1-start)//60000
 if len(raw)!=expected or any(b[0]!=start+i*60000 or b[6]!=b[0]+59999 for i,b in enumerate(raw)):
  return {'error':'incomplete bars','coin':t['coin'],'expected':expected,'count':len(raw)}
 stop=.0035*t['entry']
 low=min(float(b[3]) for b in raw);high=max(float(b[2]) for b in raw)
 if t['side']=='SHORT': fav=t['entry']-low;adv=high-t['entry'];best=low*1.001
 else: fav=high-t['entry'];adv=t['entry']-low;best=high*.999
 # Per-unit best theoretical exit after same estimated slippage & both fees; OHLC is not executable quote.
 sign=-1 if t['side']=='SHORT' else 1
 best_net=sign*(best-t['entry'])-.001*(best+t['entry'])
 t.update({'bars':len(raw),'mfeR':fav/stop,'maeR':adv/stop,'bestNetPct':100*best_net/t['entry'],'worstR':adv/stop})
 return t
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool: out=list(pool.map(get,data['trades']))
Path('result.json').write_text(json.dumps(out,indent=2))
good=[x for x in out if not x.get('error')]
print('coverage',len(good),'errors',[x for x in out if x.get('error')])
print('favorable median R',statistics.median(x['mfeR'] for x in good),'adverse median R',statistics.median(x['maeR'] for x in good))
for q in [0,.25,.5,1,1.5,2,3.2]: print('MFE >=',q,sum(x['mfeR']>=q for x in good))
print('possible positive after fee,slip',sum(x['bestNetPct']>0 for x in good))
for x in good:print(x['coin'],x['reason'],round(x['mfeR'],3),round(x['maeR'],3),round(x['bestNetPct'],4),x['bars'])
