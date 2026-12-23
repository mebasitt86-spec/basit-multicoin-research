import json, urllib.request, concurrent.futures, math, statistics, collections, time
from pathlib import Path
ROOT=Path(__file__).parent
events=json.loads((ROOT/'events.json').read_text())
rows=[e for e in events if len(e['fail'])==1 or e['reason']=='CONFIRMED_LEVEL_RETEST']
STEP=1800000
END=1798012800000 # overwritten below; latest observed 08:00 UTC closed boundary
import datetime
END=int(datetime.datetime.fromisoformat('2026-12-23T08:00:00+00:00').timestamp()*1000)
coins=sorted(set(e['coin'] for e in rows))
def fetch(c):
    es=[e for e in rows if e['coin']==c]
    start=min(e['time'] for e in es)
    u=f'https://data-api.binance.vision/api/v3/klines?symbol={c}USDT&interval=30m&startTime={start}&endTime={END-1}&limit=500'
    with urllib.request.urlopen(u,timeout=15) as f: raw=json.load(f)
    bars={int(x[0]):list(map(float,x[1:5])) for x in raw}
    return c,bars
data={}; errors={}
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
    futures={pool.submit(fetch,c):c for c in coins}
    for f in concurrent.futures.as_completed(futures):
        try:
            c,bars=f.result(); data[c]=bars
        except Exception as e: errors[futures[f]]=str(e)
(ROOT/'candles.json').write_text(json.dumps(data))
def scenario(bars,atr,stress):
    # Same cost, risk sizing, stop-first and six-bar horizon as V4 blocked-outcome audit.
    fee=.001; slip=.0019 if stress else .0008
    entry=bars[0][0]*(1-slip)
    distance=1.7*atr; stop=entry+distance; target=entry-3.1*atr
    if entry<=distance or target<=0:return None
    stopExit=stop*(1+slip)
    unit=stopExit-entry+fee*(entry+stopExit)
    qty=min(1.35/unit,50/(entry*(1+fee)))
    ref=bars[-1][3]; reason='TIME_6_BARS'
    for o,h,l,c in bars:
        if h>=stop:
            ref=max(stop,o);reason='STOP';break
        if l<=target:
            ref=target;reason='TARGET';break
    exit=ref*(1+slip); pnl=(entry-exit-fee*(entry+exit))*qty
    return {'pnl':pnl,'netR':pnl/(unit*qty),'reason':reason}
res=[]
for e in rows:
    b=data.get(e['coin'],{})
    obs=b.get(e['time'])
    tag=(e['fail'][0] if e['fail'] else 'CONFIRMED')
    r={**e,'group':tag}
    if obs!=e['ohlc']:
        r['status']='MISSING_OR_MISMATCHED_RETEST_OHLC'
    elif e['time']+7*STEP>END:
        r['status']='AWAITING_6_COMPLETE_BARS'
    elif any(e['time']+i*STEP not in b for i in range(1,7)):
        r['status']='MISSING_CONTIGUOUS_FORWARD_BARS'
    else:
        future=[b[e['time']+i*STEP] for i in range(1,7)]
        atr=e['atrPct']*obs[3]/100
        r.update(status='COMPARED',normal=scenario(future,atr,False),stress=scenario(future,atr,True))
    res.append(r)
def summarize(rr):
    compared=[x for x in rr if x['status']=='COMPARED']
    out={'total':len(rr),'states':dict(collections.Counter(x['status'] for x in rr))}
    for variant in ('normal','stress'):
        z=[r[variant] for r in compared]
        out[variant]={'net':round(sum(x['pnl'] for x in z),6),'wins':sum(x['pnl']>0 for x in z),'outcomes':dict(collections.Counter(x['reason'] for x in z)),'sumR':round(sum(x['netR'] for x in z),6)}
    return out
summary={g:summarize([r for r in res if r['group']==g]) for g in sorted(set(r['group'] for r in res))}
summary['single_failure_all']=summarize([r for r in res if r['group']!='CONFIRMED'])
(ROOT/'results.json').write_text(json.dumps({'errors':errors,'summary':summary,'rows':res},indent=2))
print(json.dumps({'errors':errors,'summary':summary},indent=2))
