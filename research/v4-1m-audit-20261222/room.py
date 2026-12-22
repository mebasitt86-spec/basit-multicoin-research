import json, urllib.request, urllib.parse, time, concurrent.futures, datetime
from pathlib import Path
data=json.loads(Path('input.json').read_text())
def download(sym,interval,start,end,step):
 if end<start:return []
 url='https://data-api.binance.vision/api/v3/klines?'+urllib.parse.urlencode({'symbol':sym+'USDT','interval':interval,'startTime':start,'endTime':end,'limit':1000})
 for j in range(3):
  try:
   with urllib.request.urlopen(url,timeout=30) as r: raw=json.load(r)
   break
  except Exception:
   if j==2:raise
   time.sleep(1+j)
 if len(raw)!=(end+1-start)//step or any(b[0]!=start+i*step or b[6]!=b[0]+step-1 for i,b in enumerate(raw)):raise ValueError('gap in '+interval)
 return raw
def get(t):
 try:
  e=int(datetime.datetime.fromisoformat(t['logAt'].replace(' ','T')+'+00:00').timestamp()*1000)
  # Entry log follows accepted entry. Avoid boundary ambiguity by moving cutoff 1s earlier.
  e-=1000
  b=e//900000*900000
  end=b-1;start=b-48*3600000
  bars=download(t['coin'],'15m',start,end,900000)
  partial=download(t['coin'],'1m',b,e//60000*60000-1,60000)
  side=1 if t['side']=='LONG' else -1
  # Confirm pivot only after right bar closes. A touch after right confirmation invalidates the level.
  idx=2 if side==1 else 3; vals=[float(x[idx]) for x in bars]; part=[float(x[idx]) for x in partial]; levels=[]
  for i in range(1,len(vals)-1):
   p=vals[i]
   if side==1:
    valid=p>vals[i-1] and p>vals[i+1] and p>max(vals[i+2:]+part+[t['entry']])
   else:
    valid=p<vals[i-1] and p<vals[i+1] and p<min(vals[i+2:]+part+[t['entry']])
   if valid:levels.append(p)
  level=(min(levels) if side==1 else max(levels)) if levels else None
  room=(side*(level-t['entry'])/abs(t['entry']-t['stop'])) if level is not None else None
  closed=next((x for x in data['trades'] if x['coin']==t['coin'] and abs(x['entryAt']-e)<5000),None)
  return {**t,'nearestOpposingLevel':level,'roomR':room,'pass':room is not None and room>3.2,'closedNet':None if closed is None else closed['netPnlUSDT']}
 except Exception as exc:return {'error':str(exc),'coin':t['coin'],'logAt':t['logAt']}
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool: out=list(pool.map(get,data['entries']))
Path('room-result.json').write_text(json.dumps(out,indent=2))
good=[x for x in out if not x.get('error')]
print('coverage',len(good),'errors',[x for x in out if x.get('error')])
for p in [True,False]:
 t=[x for x in good if x['pass']==p];c=[x for x in t if x['closedNet'] is not None]
 print('room pass?',p,'entries',len(t),'closed',len(c),'wins',sum(x['closedNet']>0 for x in c),'net',sum(x['closedNet'] for x in c))
for x in good:print(x['coin'],x['logAt'],x['roomR'],x['pass'],x['closedNet'])
