import json, collections, datetime, random, statistics, math
from pathlib import Path
rows=[r for r in json.load(open("paired32.json")) if r["side"]==-1]
assert len(rows)==253
def stats(rows):
    if not rows:return {"n":0,"net6":0,"net32":0,"meanR32":None,"wins32":0}
    return {"n":len(rows),"net6":round(sum(r["s"]["pnlUSDT"] for r in rows),6),"net32":round(sum(r["s32"]["pnlUSDT"] for r in rows),6),"meanR32":round(statistics.mean(r["s32"]["netR"] for r in rows),5),"wins32":sum(r["s32"]["pnlUSDT"]>0 for r in rows)}
def cohort(rows,key):
    groups=collections.defaultdict(list)
    for r in rows: groups[key(r)].append(r)
    return {k:stats(v) for k,v in sorted(groups.items())}
def describe(e,l,by,min_n):
    x=cohort(e,by);y=cohort(l,by)
    eligible=[k for k,v in x.items() if v["n"]>=min_n and v["meanR32"]>0]
    select=sorted(eligible,key=lambda k:x[k]["meanR32"],reverse=True)
    return {"earlier":x,"later":y,"earlier_positive_selected":select,"selected_earlier":stats([r for r in e if by(r) in select]),"selected_later":stats([r for r in l if by(r) in select])}
early=[r for r in rows if r["group"]=="earlier"];late=[r for r in rows if r["group"]=="later"]
clusters=collections.Counter(r["at"] for r in rows)
def cluster(r):return "single" if clusters[r["at"]]==1 else "2-3" if clusters[r["at"]]<=3 else "4+"
out={"total":stats(rows),"signal_clusters":{"distinct_boundaries":len(clusters),"largest":max(clusters.values()),"signals_at_multi_market_boundary":sum(v for v in clusters.values() if v>1),"cluster_size_counts":dict(collections.Counter(clusters.values())),"earlier":cohort(early,cluster),"later":cohort(late,cluster)}}
out["markets"]=describe(early,late,lambda r:r["coin"],3)
out["time_windows_utc"]=describe(early,late,lambda r:f"{int(r['at'][11:13])//6*6:02d}-{int(r['at'][11:13])//6*6+6:02d}",10)
out["setup_type"]=describe(early,late,lambda r:r["policy"],10)
# Fixed 2-day circular blocks preserve same-day and much adjacent-day correlation; illustrative, not a confidence guarantee.
dates=[(datetime.date(2026,11,21)+datetime.timedelta(days=i)).isoformat() for i in range(30)]
day=collections.defaultdict(list)
for r in rows:day[r["at"][:10]].append(r)
out["day_summary"]={d:stats(day[d]) for d in dates}
out["positive_days32"]=sum(stats(day[d])["net32"]>0 for d in dates)
out["negative_days32"]=sum(stats(day[d])["net32"]<0 for d in dates)
out["flat_days32"]=30-out["positive_days32"]-out["negative_days32"]
out["largest_loss_days"]=sorted(((d,stats(day[d])["net32"]) for d in dates),key=lambda x:x[1])[:5]
out["largest_gain_days"]=sorted(((d,stats(day[d])["net32"]) for d in dates),key=lambda x:-x[1])[:5]
rng=random.Random(20261223)
boot=[]
for _ in range(20000):
    starts=[rng.randrange(30) for _ in range(15)]
    sample=[r for i in starts for j in (i,(i+1)%30) for r in day[dates[j]]]
    if sample:boot.append(statistics.mean(r["s32"]["netR"] for r in sample))
boot.sort()
out["bootstrap2day"]={"draws":len(boot),"p025":round(boot[int(len(boot)*.025)],5),"p975":round(boot[int(len(boot)*.975)],5),"positive_fraction":round(sum(x>0 for x in boot)/len(boot),5),"warning":"Descriptive resampling of already explored 30 days, not independent validation."}
Path("concentration.json").write_text(json.dumps(out,indent=2)+"\n")
for k in ["total","signal_clusters","time_windows_utc","setup_type","positive_days32","negative_days32","flat_days32","largest_loss_days","largest_gain_days","bootstrap2day"]:print(k,json.dumps(out[k]))
print("market selection",out["markets"]["earlier_positive_selected"],out["markets"]["selected_earlier"],out["markets"]["selected_later"])
