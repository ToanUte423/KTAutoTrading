import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {evaluate,HOUR,features} from '../backend/server/lab/model.mjs'
import {Lab,shouldPause,permits} from '../backend/server/lab/controller.mjs'
import {download} from '../backend/server/lab/worker.mjs'

const costs={feeBps:5,slipBps:2,trees:3}
const bars=Array.from({length:2400},(_,i)=>[i*HOUR,100,101,99,100.3,120])
test('features cannot see future prices',()=>{
  assert.deepEqual(features(bars,180),features(bars.slice(0,181),180))
})
test('four expanding test periods and double-cost stress',()=>{
  const r=evaluate(bars,costs)
  assert.equal(r.folds.length,4)
  assert.equal(r.trades,r.testedHours)
  assert.ok(Math.abs(r.netPct-r.trades*0.16)<1e-6)
  assert.ok(Math.abs(r.stressedPct-r.trades*0.02)<1e-6)
  assert.equal(r.side,'LONG')
  assert.equal(evaluate(bars,{...costs,feeBps:20}).trades,0)
})
test('future changes cannot alter earlier fold',()=>{
  const altered=bars.map((r,i)=>i<2200?r:[r[0],100,101,99,99.5,100])
  assert.equal(evaluate(altered,costs).folds[0],evaluate(bars,costs).folds[0])
})
test('reject time gaps and short training sets',()=>{
  assert.throws(()=>evaluate([...bars.slice(0,20),...bars.slice(21)],costs))
  assert.throws(()=>evaluate(bars.slice(0,100),costs))
})
test('thermal and memory gates',()=>{
  assert.ok(shouldPause({temp:76,freeGiB:12}))
  assert.ok(shouldPause({temp:null,freeGiB:0.5}))
  assert.equal(shouldPause({temp:55,freeGiB:10}),false)
})
test('cache and real worker thread use only complete candles',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'kt-lab-'))
  const prev=process.env.KT_DATA_DIR
  process.env.KT_DATA_DIR=dir
  t.after(()=>{rmSync(dir,{recursive:true,force:true});if(prev===undefined) delete process.env.KT_DATA_DIR;else process.env.KT_DATA_DIR=prev})
  let calls=0
  const fake=async url=>{
    calls++
    const i=Number(url.searchParams.get('startTime'))/HOUR
    return {ok:true,json:async()=>bars.slice(i,i+499)}
  }
  const job={dir:join(dir,'lab'),symbol:'BTCUSDT',days:100,now:2400*HOUR+1000,...costs}
  assert.equal((await download(job,fake)).length,2400)
  await download(job,fake)
  assert.equal(calls,5)
  const lab=new Lab()
  lab.days=100
  assert.deepEqual(await lab.train(job),evaluate(bars,costs))
})
test('paper veto accepts only fresh, matching, sufficiently tested predictions',()=>{
  const good={asOf:HOUR,side:'LONG',trades:101,stressedPct:1,netPct:4,trendPct:2,folds:[1,1,3,-1]}
  assert.ok(permits(good,'BUY',HOUR))
  assert.equal(permits(good,'SELL',HOUR),false)
  for(const override of [{trades:99},{stressedPct:0},{trendPct:5},{asOf:0},{asOf:HOUR+1},{folds:[1,-1,-1,5]}])
    assert.equal(permits({...good,...override},'BUY',HOUR),false)
  assert.equal(permits(undefined,'BUY',HOUR),false)
})
