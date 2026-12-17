import test from 'node:test'
import assert from 'node:assert/strict'
import {openPaper,tick,fund,entryBlock} from '../backend/server/paperExecution.mjs'
const base = {id:'a',symbol:'BTCUSDT',side:'LONG',price:100,stopLoss:95,takeProfit:110,
  margin:10, leverage:10,time:100,tradeId:1,feeBps:5,slipBps:0}
const p=openPaper(base)
const evt=(price,tradeId=2)=>({symbol:p.symbol,price,tradeId,time:100+tradeId})
test('ignore pre-entry wicks',()=>assert.equal(tick(p,{...evt(101),high:120,low:90}).closed,false))
test('ignore stale trades',()=>assert.equal(tick(p,{...evt(90),time:99}),p))
test('isolate symbols',()=>assert.equal(tick(p,{...evt(90),symbol:'SOLUSDT'}),p))
test('duplicate tick',()=>assert.equal(tick(p,evt(90,1)),p))
test('gap fills at observed price',()=>assert.equal(tick(p,evt(92)).exitPrice,92))
test('both fees',()=>assert.equal(tick(p,evt(110)).pnlUsdt,10-0.105))
test('exit once',()=>{const closed=tick(p,evt(110));assert.equal(tick(closed,evt(90,3)),closed)})
test('short funding only once',()=>{
 const short=openPaper({...base,side:'SHORT',stopLoss:105,takeProfit:90})
 const e={symbol:p.symbol,time:101,rate:0.001,mark:100}
 const end=tick(fund(fund(short,e),e),evt(90))
 assert.equal(end.funding,-0.1);assert.equal(end.reason,'TP')
})
test('trailing activates on new trade',()=>{
 const a=tick(p,evt(104),{triggerRoe:20,lockRatio:0.5})
 assert.equal(a.stopLoss,102);assert.equal(tick(a,evt(101,3)).reason,'SL')
})
test('adverse slippage both sides',()=>{
 const a=openPaper({...base,slipBps:10})
 assert.ok(a.entryPrice>100 && tick(a,evt(110)).exitPrice<110)
})
test('invalid stop',()=>assert.throws(()=>openPaper({...base,stopLoss:101})))
const ok={now:200,lastTick:199,maxAge:5,dayPnl:0,lossLimit:10,synced:true,resumeAt:0}
for(const [name,params,result] of [['ready',{},null],['stale',{lastTick:190},'DATA'],
 ['offline',{synced:false},'DATA'],['loss',{dayPnl:-10},'DAILY_LOSS'],['pause',{resumeAt:201},'COOLDOWN']])
 test(name,()=>assert.equal(entryBlock({...ok,...params}),result))
import {staged,summarize,settlePaper} from '../backend/server/paperExecution.mjs'
test('short gap fills both targets, serializes and never repeats',()=>{
  const start=staged(openPaper({...base,side:'SHORT',takeProfit:95,stopLoss:110}),90)
  const half=tick(start,evt(89),{triggerRoe:25,lockRatio:0.6})
  assert.equal(half.legs.length,2)
  assert.equal(half.qty,0.2*start.qty)
  const restored=tick(JSON.parse(JSON.stringify(half)),evt(88,3))
  assert.equal(restored.credited,half.credited)
  const final=summarize(settlePaper(restored,88,'manual'))
  assert.ok(Math.abs(final.exitPrice-88.8)<1e-8)
  assert.ok(Math.abs(final.pnlUsdt-(final.gross-final.fees))<1e-8)
})
test('partial then stop allocates funding on remaining quantity',()=>{
  const start=staged(p,120)
  const half=tick(start,evt(110))
  const after=fund(half,{time:103,symbol:p.symbol,mark:100,rate:0.001})
  const final=summarize(tick(after,evt(90,4)))
  assert.equal(final.funding,0.05)
  assert.equal(final.legs.length,2)
})
