import urllib.request,urllib.parse,json,concurrent.futures
from pathlib import Path
root=Path(__file__).parent; step=1800000
a=json.loads((root/'nov30m-history.json').read_text()); b=json.loads((root/'nov30m.json').read_text())
r={x['time']:x for x in a}; overlap=0
for x in b:
 if x['time'] in r:
  assert r[x['time']]==x, ('history/direct mismatch',x['time']);overlap+=1
 r[x['time']]=x
missing=[t for t in range(min(r),max(r)+step,step) if t not in r]
print('direct exact matches',overlap,'gaps to recover',len(missing),flush=True)
def fill(t):
 p={'category':'USDT-FUTURES','symbol':'XAUUSDT','interval':'30m','type':'market','limit':'5','endTime':str(t+3*step)}
 u='https://api.bitget.com/api/v3/market/history-candles?'+urllib.parse.urlencode(p)
 with urllib.request.urlopen(u,timeout=12) as f:j=json.load(f)
 if j.get('code')!='00000':raise ValueError(j)
 rows=[{'time':int(x[0]),'open':float(x[1]),'high':float(x[2]),'low':float(x[3]),'close':float(x[4])} for x in j['data']]
 assert t in [x['time'] for x in rows];return rows
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as p:
 for batch in p.map(fill,missing):
  for x in batch:
   if x['time'] in r: assert r[x['time']]==x,('overlap mismatch',x['time'])
   r[x['time']]=x
z=sorted(r.values(),key=lambda x:x['time']);assert all(y['time']-x['time']==step for x,y in zip(z,z[1:]))
(root/'nov30m-verified.json').write_text(json.dumps(z));print('verified contiguous',len(z))
