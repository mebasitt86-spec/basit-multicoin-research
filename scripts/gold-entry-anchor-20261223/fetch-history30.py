import urllib.request, urllib.parse, json, datetime, time
from pathlib import Path
def ts(s): return int(datetime.datetime.fromisoformat(s+'+00:00').timestamp()*1000)
STEP=1800000
end=ts('2026-12-01T00:00:00')
rows={}
for k in range(20):
 p={'category':'USDT-FUTURES','symbol':'XAUUSDT','interval':'30m','type':'market','limit':'100','endTime':str(end-1)}
 u='https://api.bitget.com/api/v3/market/history-candles?'+urllib.parse.urlencode(p)
 with urllib.request.urlopen(u,timeout=15) as f: j=json.load(f)
 if j.get('code')!='00000' or not j.get('data'): raise ValueError(j)
 a=[{'time':int(x[0]),'open':float(x[1]),'high':float(x[2]),'low':float(x[3]),'close':float(x[4])} for x in j['data']]
 for x in a:
  if x['time'] in rows and rows[x['time']]!=x:raise ValueError('inconsistent duplicate')
  rows[x['time']]=x
 nextEnd=min(x['time'] for x in a)
 print(k+1,len(a),datetime.datetime.fromtimestamp(nextEnd/1000,datetime.timezone.utc).isoformat(),flush=True)
 if nextEnd>=end:raise ValueError('pagination stalled')
 end=nextEnd
 if len(a)<100:break
 time.sleep(.15)
a=sorted(rows.values(),key=lambda x:x['time'])
print('total',len(a),'gaps',sum(y['time']-x['time']!=STEP for x,y in zip(a,a[1:])))
Path(__file__).with_name('nov30m-history.json').write_text(json.dumps(a))
