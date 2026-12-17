"""Reproducible hourly-to-weekly paper research. Python 3.11+, pandas 2.2, numpy."""
from pathlib import Path
import sys
import numpy as np
import pandas as pd

STEP=900000
FRAMES={'15m':1,'1h':4,'4h':16,'1d':96}
SYMS=['BTCUSDT','ETHUSDT','SOLUSDT','SUIUSDT']
COST=.0007 # fee + slip per side
UNIT=50.0 # 4 equal fixed sleeves, 1000 USDT initial, no compounding
def ts(y): return int(pd.Timestamp(f'{y}-01-01',tz='UTC').timestamp()*1000)

def load(folder,symbol):
    start=ts(2021) if symbol!='SUIUSDT' else int(pd.Timestamp('2023-06-01',tz='UTC').timestamp()*1000)
    def read(kind,count):
        files=sorted(folder.glob(f'{symbol}-{kind}-*.zip'))
        data=pd.concat([pd.read_csv(f,header=None,usecols=range(count),dtype=str) for f in files])
        return data[data[0].str.isnumeric()].astype(float).drop_duplicates().sort_values(0).to_numpy()
    a=read('15m',5)
    t=a[:,0].astype('int64')
    if not np.array_equal(t,np.arange(start,ts(2026),STEP)):
        missing=np.setdiff1d(np.arange(start,ts(2026),STEP),t)
        raise ValueError((symbol,'bar mismatch',len(missing),pd.to_datetime(missing[:5],unit='ms')))
    assert np.isfinite(a).all() and (a[:,3]>0).all()
    assert (a[:,2]>=np.maximum(a[:,1],a[:,4])).all() and (a[:,3]<=np.minimum(a[:,1],a[:,4])).all()
    f=read('fundingRate',3)
    ft=np.rint(f[:,0]/STEP).astype('int64')*STEP
    assert np.isfinite(f).all() and np.min(np.diff(ft))>0
    assert max(np.diff(ft).max(),ft[0]-start,ts(2026)-ft[-1])<=8*3600000,(symbol,'missing funding')
    funding=np.zeros(len(t))
    ids=np.searchsorted(t,ft)
    valid=(ft>=start)&(ft<ts(2026))
    funding[ids[valid]]=f[valid,2]*a[ids[valid],1]
    print(symbol,len(a),'candles',len(f),'funding settlements')
    return t,a[:,1],a[:,2],a[:,3],a[:,4],funding.cumsum()

def signals(data,n):
    t,o,h,l,c,_=data
    # UTC boundaries.
    first=(-int(t[0]//STEP))%n
    length=(len(t)-first)//n
    def blocks(v): return v[first:first+length*n].reshape(-1,n)
    x=pd.Series(blocks(c)[:,-1])
    high=pd.Series(blocks(h).max(axis=1))
    low=pd.Series(blocks(l).min(axis=1))
    index=first+np.arange(1,length+1)*n # next open only
    ema=lambda k:x.ewm(span=k,adjust=False,min_periods=k).mean()
    fast,slow=ema(8),ema(24)
    trend=np.sign(fast-slow)
    change=x.diff()
    up=change.clip(lower=0).rolling(14).sum()
    down=(-change.clip(upper=0)).rolling(14).sum()
    rsi=100*up/(up+down)
    z=(x-x.rolling(20).mean())/x.rolling(20).std()
    rules={'ema':trend,'momentum':np.sign(x.diff(12)),
      'breakout':np.select([x>high.rolling(20).max().shift(),x<low.rolling(20).min().shift()],[1,-1],0),
      'pullback':np.select([(trend>0)&(x<fast)&(x>slow),(trend<0)&(x>fast)&(x<slow)],[1,-1],0),
      'rsi':np.select([rsi<30,rsi>70],[1,-1],0),
      'zscore':np.select([z<-2,z>2],[1,-1],0)}
    return index,{k:np.nan_to_num(v).astype(int) for k,v in rules.items()}

def simulate(data,idx,direction,hold,start,end):
    t,o,h,l,c,f=data
    # Skip trades crossing period boundaries, including missing final open.
    candidates=idx[(direction!=0)&(idx>=np.searchsorted(t,start))&(idx+hold<np.searchsorted(t,end))]
    selected=[]
    free=0
    for i in candidates:
        if i>=free:
            selected.append(i)
            free=i+hold
    i=np.array(selected,dtype=int)
    j=i+hold
    side=direction[np.searchsorted(idx,i)]
    gross=UNIT*side*(o[j]/o[i]-1)
    fee=UNIT*COST*(1+o[j]/o[i])
    funding=UNIT*side*(f[j]-f[i])/o[i]
    return pd.DataFrame(dict(entry=t[i],exit=t[j],side=side,price=o[i],exit_price=o[j],
                             gross=gross,cost=fee,funding=funding,net=gross-fee-funding))

def metrics(d):
    groups=d.groupby('exit').net.sum().sort_index().cumsum()
    equity=np.r_[0,groups.to_numpy()]
    net=d.net.sum()
    dd=(np.maximum.accumulate(equity)-equity).max()
    loss=-d.net[d.net<0].sum()
    return dict(n=len(d),long=int((d.side==1).sum()),short=int((d.side==-1).sum()),
                win_pct=100*(d.net>0).mean(),net_pct=net/10,dd_pct=dd/10,
                double_cost_pct=(net-d.cost.sum())/10,pf=d.net[d.net>0].sum()/loss if loss else np.nan,
                long_usdt=d.loc[d.side==1,'net'].sum(),short_usdt=d.loc[d.side==-1,'net'].sum(),
                fees=d.cost.sum(),funding=d.funding.sum())

def equity_path(d,markets,y,z):
    # Mark all open trades at each 15m opening price. Deduct actual modeled costs on each side.
    pnl=np.zeros((ts(z)-ts(y))//STEP)
    for sym,group in d.groupby('symbol'):
        t,o,_,_,_,f=markets[sym]
        exposure=np.zeros(len(o))
        i=np.searchsorted(t,group.entry.to_numpy())
        j=np.searchsorted(t,group.exit.to_numpy())
        qty=UNIT*group.side.to_numpy()/o[i]
        np.add.at(exposure,i,qty)
        np.add.at(exposure,j,-qty)
        offset=(int(t[0])-ts(y))//STEP
        np.add.at(pnl,i+offset,-UNIT*COST)
        np.add.at(pnl,j+offset,-UNIT*COST*o[j]/o[i])
        increments=np.cumsum(exposure)[:-1]*(np.diff(o)-np.diff(f))
        lo=max(0,1+offset)
        hi=min(len(pnl),len(o)+offset)
        pnl[lo:hi]+=increments[lo-offset-1:hi-offset-1]
    assert np.isclose(pnl.sum(),d.net.sum(),atol=1e-6)
    equity=1000+pnl.cumsum()
    peak=np.maximum.accumulate(np.maximum(1000,equity))
    return equity,100*np.max(1-equity/peak)

def run(folder,out):
    out.mkdir(exist_ok=True,parents=True)
    markets={s:load(folder,s) for s in SYMS}
    cache={(s,k):signals(data,n) for s,data in markets.items() for k,n in FRAMES.items()}
    def portfolio(frame,rule,bars,y,z):
        trades=[]
        for sym,data in markets.items():
            idx,rules=cache[sym,frame]
            if rule=='alignment':
                votes=[]
                for k in FRAMES:
                    ends,other=cache[sym,k]
                    ix=np.searchsorted(ends,idx,side='right')-1
                    votes.append(np.where(ix>=0,other['ema'][np.maximum(ix,0)],0))
                vote=np.sum(votes,axis=0)
                direction=np.where(np.abs(vote)>=3,np.sign(vote),0).astype(int)
            else: direction=rules[rule]
            d=simulate(data,idx,direction,FRAMES[frame]*bars,ts(y),ts(z))
            d['symbol']=sym
            trades.append(d)
        return pd.concat(trades,ignore_index=True).sort_values(['entry','symbol'])
    rows=[]
    for frame in FRAMES:
        rules=list(cache[SYMS[0],frame][1])+(['alignment'] if frame=='15m' else [])
        for rule in rules:
            for bars in [2,4,8]:
                for period,y,z in [('train',2021,2024),('validation',2024,2025),('test',2025,2026)]:
                    d=portfolio(frame,rule,bars,y,z)
                    rows.append(dict(frame=frame,rule=rule,bars=bars,period=period,**metrics(d)))
    full=pd.DataFrame(rows)
    full.to_csv(out/'all.csv',index=False)
    train=full[full.period=='train']
    # Freeze one training winner per frame.
    picks=[]
    for frame in FRAMES:
        sub=train[train.frame==frame]
        pool=sub[sub.n>=100]
        winner=(pool if len(pool) else sub).sort_values(['net_pct','dd_pct'],ascending=[False,True]).iloc[0]
        picks.append(full[(full.frame==frame)&(full.rule==winner.rule)&(full.bars==winner.bars)])
    chosen=pd.concat(picks)
    chosen.to_csv(out/'by_frame.csv',index=False)
    val=chosen[(chosen.period=='validation')&(chosen.n>=100)]
    best=val.sort_values(['net_pct','dd_pct'],ascending=[False,True]).iloc[0]
    print(chosen[['frame','rule','bars','period','n','long','short','net_pct','dd_pct','double_cost_pct']].round(3).to_string(index=False))
    print('Validation leader:',best.frame,best.rule,best.bars)
    profiles=[('leader',best.frame,best.rule,best.bars),('multiframe','15m','alignment',4)]
    profiles.extend((r.frame,r.frame,r.rule,r.bars) for r in chosen[chosen.period=='test'].itertuples())
    paths=pd.DataFrame({'utc':pd.date_range('2025-01-01',periods=365*96,freq='15min',tz='UTC')})
    summary=[]
    for name,frame,rule,bars in profiles:
        d=portfolio(frame,rule,bars,2025,2026)
        paths[name],dd=equity_path(d,markets,2025,2026)
        summary.append(dict(name=name,frame=frame,rule=rule,bars=bars,marked_dd_pct=dd,**metrics(d)))
        d['adverse_pct']=0.
        d['stop_net']=0.
        d['stop_hit']=False
        for sym,group in d.groupby('symbol'):
            t,o,h,l,c,f=markets[sym]
            i=np.searchsorted(t,group.entry.to_numpy())
            j=np.searchsorted(t,group.exit.to_numpy())
            side=group.side.to_numpy()
            # Intrabar stop approximated on 15m OHLC, gap at open filled at worse price.
            loc=i[:,None]+np.arange(FRAMES[frame]*bars)
            adverse=(1-np.where(side[:,None]>0,l[loc],h[loc])/o[i,None])*side[:,None]
            d.loc[group.index,'adverse_pct']=100*adverse.max(axis=1)
            hit=adverse>=0.02
            stopped=hit.any(axis=1)
            k=np.where(stopped,i+hit.argmax(axis=1),j)
            target=o[i]*(1-side*0.02)
            fill=np.where(stopped,np.where(side>0,np.minimum(o[k],target),np.maximum(o[k],target)),o[j])
            d.loc[group.index,'stop_hit']=stopped
            d.loc[group.index,'stop_fill_price']=fill
            d.loc[group.index,'stop_bar_utc']=pd.to_datetime(t[k],unit='ms',utc=True).astype(str)
            d.loc[group.index,'stop_net']=UNIT*(side*(fill/o[i]-1)-COST*(1+fill/o[i])-side*(f[k]-f[i])/o[i])
        summary[-1].update(mae9=int((d.adverse_pct>=9).sum()),mae5=int((d.adverse_pct>=5).sum()),
                           worst_pct=d.adverse_pct.max(),stop2_pct=d.stop_net.sum()/10,stopped=int(d.stop_hit.sum()))
        print(name,metrics(d))
        print(d.groupby('symbol').net.agg(['count','sum']))
        for key in ('entry','exit'): d[key]=pd.to_datetime(d[key],unit='ms',utc=True)
        d.to_csv(out/(name+'.csv'),index=False)
    paths.to_csv(out/'equity.csv',index=False,float_format='%.6f')
    pd.DataFrame(summary).to_csv(out/'holdout.csv',index=False)
if __name__=='__main__':
    run(Path(sys.argv[1]),Path(sys.argv[2]))
