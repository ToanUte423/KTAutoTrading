"""Download Binance USD-M monthly archives. Reuse validated ZIPs."""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import subprocess,zipfile,sys
root=Path(sys.argv[1] if len(sys.argv)>1 else 'market-cache')
root.mkdir(exist_ok=True)
def get(item):
    sym,kind,month=item
    folder=f'klines/{sym}/15m' if kind=='15m' else f'fundingRate/{sym}'
    name=f'{sym}-{kind}-{month}.zip'
    url='https://data.binance.vision/data/futures/um/'+('daily/' if len(month)==10 else 'monthly/')+folder+'/'+name
    path=root/name
    if not path.exists():
        rc=subprocess.run(['curl','-fsL','--max-time','35','--retry','1',url,'-o',str(path)+'.part'])
        if rc.returncode: return name
        Path(str(path)+'.part').replace(path)
    try:
        with zipfile.ZipFile(path) as z:
            if z.testzip() is None: return
    except zipfile.BadZipFile: pass
    path.unlink()
    return name
jobs=[(s+'USDT',k,f'{y}-{m:02}') for y in range(2025,2020,-1) for m in range(1,13) for s in ('BTC','ETH','SOL','SUI') if s!='SUI' or (y,m)>=(2023,6) for k in ('15m','fundingRate')]
jobs += [('SOLUSDT','15m',day) for day in ['2022-02-26','2022-02-27','2022-02-28','2022-04-01','2022-04-02']]
with ThreadPoolExecutor(12) as pool:
    failed=[x for x in pool.map(get,jobs) if x]
print(len(jobs)-len(failed),'archives, failed:',len(failed),failed[:15])
