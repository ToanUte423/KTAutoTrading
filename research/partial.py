"""Paired 15m intrabar sensitivity on identical entry schedules. Run after backtest.py."""
from backtest import load, SYMS, UNIT, COST, STEP
from pathlib import Path
import sys
import numpy as np
import pandas as pd

def replay(data,entry,exit,side,partial):
    t,o,h,l,c,f=data
    i,j=np.searchsorted(t,[entry,exit])
    base=o[i]
    stop=base*(1-side*.02)
    targets=[base*(1+side*x) for x in (.02,.04)]
    stage=0
    left=1.
    net=0.
    def realized(k,price,portion):
        return UNIT*portion*(side*(price/base-1)-COST*(1+price/base)-side*(f[k]-f[i])/base)
    for k in range(i,j):
        bad,good=(l[k],h[k]) if side==1 else (h[k],l[k])
        if side*(bad-stop)<=0:
            fill=min(o[k],stop) if side==1 else max(o[k],stop)
            return net+realized(k,fill,left),stage
        while stage<2 and side*(good-targets[stage])>=0:
            if not partial: return realized(k,targets[0],1.),1
            fraction=[.50,.30][stage]
            net+=realized(k,targets[stage],fraction)
            left-=fraction
            stage+=1
        # New trailing stop becomes active next bar to avoid guessing the intrabar path.
        if stage:
            updated=base+.60*(good-base)
            if side*(updated-stop)>0: stop=updated
    return net+realized(j,o[j],left),stage

def compare(folder,out):
    markets={s:load(folder,s) for s in SYMS}
    rows=[]
    for frame in ['15m','1h','4h','1d','multiframe']:
        d=pd.read_csv(out/(frame+'.csv'))
        for key in ['entry','exit']: d[key]=pd.to_datetime(d[key],utc=True).astype('int64')//1000000
        for name in ['single','staged']:
            results=[replay(markets[r.symbol],r.entry,r.exit,r.side,name=='staged') for r in d.itertuples()]
            d[name]=[r[0] for r in results]
        d['targets_hit']=[r[1] for r in results]
        for key in ['entry','exit']: d[key]=pd.to_datetime(d[key],unit='ms',utc=True)
        d[['symbol','entry','exit','side','single','staged','targets_hit']].to_csv(out/('tp_'+frame+'.csv'),index=False)
        rows.append(dict(frame=frame,n=len(d),tp1=(d.targets_hit>=1).sum(),tp2=(d.targets_hit==2).sum(),
                         single_pct=d.single.sum()/10,staged_pct=d.staged.sum()/10,
                         delta_pp=(d.staged-d.single).sum()/10))
    print(pd.DataFrame(rows).round(3))
    pd.DataFrame(rows).to_csv(out/'tp_summary.csv',index=False)
if __name__=='__main__': compare(Path(sys.argv[1]),Path(sys.argv[2]))
