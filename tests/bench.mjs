// Run explicitly, never on daemon startup. No exchange requests.
import {mkdtempSync,rmSync,mkdirSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {monitorEventLoopDelay} from 'node:perf_hooks'
import {Lab} from '../backend/server/lab/controller.mjs'
import {HOUR} from '../backend/server/lab/model.mjs'

const dir=mkdtempSync(join(tmpdir(),'kt-bench-'))
process.env.KT_DATA_DIR=dir
const lab=new Lab()
const now=lab.days*24*HOUR
const lag=monitorEventLoopDelay({resolution:10})
try {
  mkdirSync(join(dir,'lab'))
  const rows=Array.from({length:lab.days*24},(_,i)=>{
    const o=100+Math.sin(i/100)*3
    const c=o+Math.sin(i*5.7)*0.32
    return [i*HOUR,o,o+1,o-1,c,100+Math.cos(i)]
  })
  const jobs=['BTCUSDT','ETHUSDT','SOLUSDT','SUIUSDT']
  for(const s of jobs) writeFileSync(join(dir,'lab',s+'.json'),JSON.stringify(rows))
  const start=performance.now()
  lag.enable()
  await Promise.all(Array.from({length:lab.limit},async()=>{
    while(jobs.length) await lab.train({symbol:jobs.shift(),now,feeBps:5,slipBps:2})
  }))
  lag.disable()
  console.log({data:'synthetic',symbols:4,days:lab.days,workers:lab.limit,
    seconds:(performance.now()-start)/1000,peakMiB:process.resourceUsage().maxRSS/1024,
    loopP99Ms:lag.percentile(99)/1e6})
} finally {rmSync(dir,{recursive:true,force:true})}
