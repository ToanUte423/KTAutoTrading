import {Worker} from 'node:worker_threads'
import {availableParallelism,freemem,totalmem} from 'node:os'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {HOUR} from './model.mjs'

const bounded=(v,d,max)=>Math.max(1,Math.min(max,parseInt(v,10)||d))
function resources() {
  let temp=null
  try {temp=Number(readFileSync('/sys/class/thermal/thermal_zone0/temp','utf8'))/1000} catch {}
  return {temp,freeGiB:freemem()/2**30,totalGiB:totalmem()/2**30}
}

export class Lab {
  constructor() {
    this.results={}
    this.limit=bounded(process.env.KT_WORKERS,3,Math.max(1,Math.min(3,availableParallelism()-1)))
    this.days=Math.max(100,bounded(process.env.KT_DAYS,365,730))
    this.active=0
    this.enabled=process.env.KT_LAB!=='0'
  }
  status() {
    return {...resources(),active:this.active,limit:this.limit,days:this.days,
      enabled:this.enabled,results:this.results}
  }
  start(symbols,costs) {
    if(!this.enabled || this.timer) return
    const run=async()=>{
      if(this.running) return
      this.running=true
      try {
        const now=Date.now()
        if(now%HOUR<30000) return
        const queue=symbols.filter(s=>this.results[s]?.asOf!==Math.floor(now/HOUR)*HOUR)
        const consume=async()=>{
          while(queue.length) {
            const symbol=queue.shift()
            const {temp,freeGiB}=resources()
            if(shouldPause({temp,freeGiB})) {this.results[symbol]={error:'Tạm nghỉ do nhiệt độ hoặc RAM'};continue}
            this.active++
            try {this.results[symbol]=await this.train({symbol,now,...costs})}
            catch(e) {this.results[symbol]={error:e.message.slice(0,100)}}
            finally {this.active--}
          }
        }
        await Promise.all(Array.from({length:this.limit},consume))
      } finally {this.running=false}
    }
    this.timer=setInterval(run,120000)
    this.timer.unref()
    run()
  }
  train(job) {
    const root=process.env.KT_DATA_DIR || fileURLToPath(new URL('../data/',import.meta.url))
    return new Promise((resolve,reject)=>{
      const worker=new Worker(new URL('./worker.mjs',import.meta.url),{
        workerData:{...job,lab:true,dir:join(root,'lab'),days:this.days},
        resourceLimits:{maxOldGenerationSizeMb:384},execArgv:[]})
      const timeout=setTimeout(()=>{reject(Error('Training timeout'));worker.terminate()},300000)
      worker.once('message',resolve)
      worker.once('error',reject)
      worker.once('exit',()=>{clearTimeout(timeout);reject(Error('Worker exited before result'))})
    })
  }
}
export const shouldPause=({temp,freeGiB})=>temp>=75 || freeGiB<1

// Optional veto only. Cannot create a trade, raise leverage or override risk checks.
export function permits(result, action, now=Date.now()) {
  const needed=action==='BUY'?'LONG':action==='SELL'?'SHORT':null
  return !!needed && result?.side===needed && result.asOf<=now && now<result.asOf+HOUR &&
    result.trades>=100 && result.stressedPct>0 && result.netPct>result.trendPct &&
    result.folds.length===4 && result.folds.filter(p=>p>0).length>=3
}
