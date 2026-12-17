import {parentPort,workerData} from 'node:worker_threads'
import {readFile,writeFile,rename,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {evaluate,validate,HOUR} from './model.mjs'

export async function download({dir,symbol,now,days},request=fetch) {
  const end=Math.floor(now/HOUR)*HOUR
  const start=end-days*24*HOUR
  const file=join(dir,symbol+'.json')
  await mkdir(dir,{recursive:true})
  let rows=[]
  try {
    const cached=JSON.parse(await readFile(file,'utf8')).filter(r=>r[0]>=start && r[0]<end)
    validate(cached)
    if(cached[0]?.[0]===start) rows=cached
  } catch { /* Missing or invalid cache is rebuilt from public data. */ }
  const initial=rows.length
  while (rows.length<days*24) {
    const cursor=start+rows.length*HOUR
    const url=new URL('https://fapi.binance.com/fapi/v1/klines')
    url.search=new URLSearchParams({symbol,interval:'1h',startTime:cursor,endTime:end-1,limit:499})
    const response=await request(url,{signal:AbortSignal.timeout(12000)})
    if(!response.ok) throw Error('Binance HTTP '+response.status)
    const batch=(await response.json()).map(r=>r.slice(0,6).map(Number))
    validate(batch)
    if(batch[0]?.[0]!==cursor || batch.at(-1)[0]>=end) throw Error('Incomplete candle history')
    rows.push(...batch)
  }
  if(rows.length!==initial) {
    await writeFile(file+'.tmp',JSON.stringify(rows))
    await rename(file+'.tmp',file)
  }
  return rows
}
if(parentPort && workerData?.lab) {
  const rows=await download(workerData)
  parentPort.postMessage(evaluate(rows,workerData))
}
