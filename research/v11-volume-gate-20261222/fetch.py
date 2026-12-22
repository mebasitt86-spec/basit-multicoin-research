import json,time,urllib.request,concurrent.futures
coins='BTC ETH SOL XRP ADA UNI OP DOGE'.split()
end=1797969599999
def get(c):
 u=f'https://data-api.binance.vision/api/v3/klines?symbol={c}USDT&interval=30m&limit=346&endTime={end}'
 with urllib.request.urlopen(u,timeout=18) as f: x=json.load(f)
 assert len(x)==346,(c,len(x))
 assert all(int(x[i][0])-int(x[i-1][0])==1800000 for i in range(1,len(x)))
 return c,[dict(time=int(y[0]),open=float(y[1]),high=float(y[2]),low=float(y[3]),close=float(y[4]),volume=float(y[5]),takerBuyVolume=float(y[9])) for y in x]
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as ex:d=dict(ex.map(get,coins))
json.dump(d,open('candles.json','w')); print({c:(len(v),v[0]['time'],v[-1]['time']) for c,v in d.items()})
