import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import path from 'node:path'
const dir=mkdtempSync(path.join(tmpdir(),'kt-paper-'))
process.env.KT_DATA_DIR=dir
process.env.PAPER_FEE_BPS='5'
process.env.PAPER_SLIP_BPS='2'
const {botEngine:bot}=await import('../backend/server/botEngine.js')
const {serverDb:db,sqliteDb}=await import('../backend/server/database.js')
const {telegramService}=await import('../backend/server/telegramService.js')
for(const k of ['sendMessage','notifyCircuitBreaker','notifyTradeOpened','notifyTradeClosed','notifyTrailingLock','notifyTrailingBreakeven']) telegramService[k]=()=>{}
test.after(()=>{sqliteDb.close();rmSync(dir,{recursive:true,force:true})})
const sym='BTCUSDT'
const signal={action:'BUY',stopLoss:98,takeProfit1:105,confidence:79}
const now=Date.now()
function open(){
  db.resetAccount()
  bot.metrics[sym]={fundingRate:0.0001,mark:100,updatedAt:Date.now(),nextFundingTime:now+100000}
  bot.quotes={}
  bot.lastTicks={}
  bot.handlePriceTick(sym,100,Date.now(),1)
  bot.executeAutonomousEntry(sym,signal)
  const [pos]=db.getSimulatorState().positions
  assert.ok(pos?.paper)
  return pos
}
test('settlement persists fees and account exactly once',()=>{
  open()
  bot.handlePriceTick(sym,106,Date.now(),2)
  bot.handlePriceTick(sym,106,Date.now(),2)
  const first=db.getSimulatorState()
  assert.equal(first.history.length,0)
  assert.equal(first.positions[0].paper.legs.length,1)
  bot.handlePriceTick(sym,110,Date.now(),3)
  const second=db.getSimulatorState()
  assert.equal(second.positions[0].paper.legs.length,2)
  assert.ok(second.balance>first.balance)
  bot.handlePriceTick(sym,104,Date.now(),4)
  const {balance,history,positions}=db.getSimulatorState()
  assert.equal(positions.length,0)
  assert.equal(history.length,1)
  assert.equal(history[0].reason,'Trailing Stop')
  assert.equal(history[0].legs.length,3)
  assert.ok(history[0].fees>0)
  assert.equal(balance,+(100+history[0].pnlUsdt).toFixed(2))
  assert.equal(db.riskSnapshot().dayPnl,history[0].pnlUsdt)
})
test('SQLite rolls back both account and position on history failure',()=>{
  const pos=open()
  sqliteDb.exec("CREATE TRIGGER fail BEFORE INSERT ON trade_history BEGIN SELECT RAISE(ABORT,'test fail'); END")
  try {assert.throws(()=>bot.handlePriceTick(sym,97,Date.now(),2),/test fail/)}
  finally {sqliteDb.exec('DROP TRIGGER fail')}
  assert.equal(db.getSimulatorState().positions[0].id,pos.id)
  assert.equal(db.getSimulatorState().balance,100-pos.margin)
})
test('disabled entry still manages exits, ignores client exit quote',()=>{
  const p=open()
  db.saveSimulatorState({...db.getSimulatorState(false),isAutoTradeActive:false})
  bot.handlePriceTick(sym,100,Date.now(),2)
  const trade=bot.closePositionManually(p.id,'manual',200)
  assert.ok(trade.exitPrice < 100 && trade.pnlUsdt<0)
  bot.executeAutonomousEntry(sym,signal)
  assert.equal(db.getSimulatorState().positions.length,0)
  db.saveSimulatorState({...db.getSimulatorState(false),isAutoTradeActive:true})
})
test('loss guard rebuilt from database, independently of browser',()=>{
  db.resetAccount()
  for(let i=0;i<3;i++) db.recordClosedTrade({id:String(i),side:'LONG',entryPrice:100,exitPrice:99,pnlUsdt:-0.1,closedTimestamp:Date.now()})
  assert.equal(bot.health().risk.reason,'COOLDOWN')
  db.recordClosedTrade({id:'four',side:'LONG',entryPrice:100,exitPrice:96,pnlUsdt:-3,closedTimestamp:Date.now()})
  assert.equal(bot.health().risk.reason,'DAILY_LOSS')
})
test('confidence audit deduplicates, excludes late samples and leaves account untouched',()=>{
  const before=db.getSimulatorState()
  const t=Date.now()
  bot.audit.sample(sym,1,{time:t,price:100},signal,70)
  bot.audit.sample(sym,1,{time:t,price:88},signal,70)
  bot.audit.sample('ETHUSDT',1,{time:t,price:100},{...signal,action:'SELL'},80)
  bot.audit.observe(sym,102,t+3600000)
  bot.audit.observe('ETHUSDT',92,t+3700000)
  const rows=bot.audit.summary()
  assert.equal(rows.find(r=>r.passed).n,1)
  assert.equal(rows.find(r=>r.passed).meanPct.toFixed(2),'2.00')
  assert.equal(rows.find(r=>!r.passed).missed,1)
  assert.deepEqual(db.getSimulatorState(),before)
})
test('reconnecting does not replay old quotes',()=>{
  open()
  bot.quotes={}
  bot.handlePriceTick(sym,85,Date.now(),1)
  assert.equal(bot.blockReason(sym),'DATA')
  assert.equal(db.getSimulatorState().positions.length,1)
})
test('estimated funding survives SQLite reopen of position state and settles once',()=>{
  const pos=open()
  const sim=db.getSimulatorState(false)
  sim.positions[0].paper.schedule.time=pos.openedTimestamp+1
  db.saveSimulatorState(sim)
  bot.handlePriceTick(sym,101,pos.openedTimestamp+2,2)
  bot.handlePriceTick(sym,106,pos.openedTimestamp+3,3)
  bot.handlePriceTick(sym,102,pos.openedTimestamp+4,4)
  const [trade]=db.getSimulatorState().history
  assert.equal(trade.funding,pos.paper.qty*100*0.0001)
})
test('partial profit is credited once before manual exit and persisted as one trade',()=>{
  const p=open()
  bot.handlePriceTick(sym,106,Date.now(),2)
  const {balance,positions:[pos]}=db.getSimulatorState()
  assert.equal(balance,+(100-p.margin+pos.paper.credited).toFixed(2))
  assert.equal(pos.margin,p.margin/2)
  bot.handlePriceTick(sym,106,Date.now(),3)
  assert.equal(db.getSimulatorState().balance,balance)
  const trade=bot.closePositionManually(p.id)
  assert.equal(trade.legs.length,2)
  assert.equal(db.getSimulatorState().balance,+(100+trade.pnlUsdt).toFixed(2))
  assert.equal(db.getSimulatorState().history.length,1)
  assert.ok(Math.abs(trade.gross-trade.fees-trade.funding-trade.pnlUsdt)<0.0051)
})

test('council gates an actual paper entry, keeps risk locks, and consumes a decision once',t=>{
  t.mock.timers.enable({apis:["Date"],now:Date.UTC(2026,0,2,0,2)})
  const {council:c}=bot
  const saved={team:c.team,chart:c.quarter,hour:c.hour,feed:c.feed,requireAI:bot.requireAI}
  t.after(()=>{
    Object.assign(c,{team:saved.team,quarter:saved.chart,hour:saved.hour,feed:saved.feed})
    bot.requireAI=saved.requireAI
    c.books.reset()
    db.resetAccount()
  })
  db.resetAccount()
  bot.requireAI=false
  bot.checkCircuitBreakerConditions()
  bot.lastTradeTime=0
  bot.quotes={}
  bot.lastTicks={}
  c.team={mode:'rules',required:false,ready:false}
  const t0=Date.now(), H=3600000,Q=900000
  const rows=(n,step)=>Array.from({length:n},(_,i)=>({
    t:(Math.floor(t0/step)+i-n)*step,o:101,h:102,l:100,c:101,v:10
  }))
  c.hour={[sym]:rows(724,H)}
  c.hour[sym][300].l=98
  c.quarter={[sym]:rows(26,Q)}
  Object.assign(c.quarter[sym].at(-1),{o:100,l:98})
  bot.metrics[sym]={fundingRate:0,mark:101,updatedAt:t0,nextFundingTime:t0+H}
  for(let i=0;i<8;i++) bot.handlePriceTick(sym,101,t0-(7-i)*10000,i,4000,false)
  const attempt=()=>bot.considerEntry(sym,{...signal,confidence:95},db.getSimulatorState(false),12345)
  c.feed=null
  attempt()
  assert.equal(c.reports[sym].final.view,'WAIT')
  assert.equal(db.getSimulatorState().positions.length,0)
  c.feed={at:t0,count:1,items:[]}
  bot.macroNewsFilter.isBlocked=true
  attempt()
  assert.equal(c.reports[sym].final.view,'LONG')
  assert.equal(db.getSimulatorState().positions.length,0)
  bot.macroNewsFilter.isBlocked=false
  sqliteDb.exec("CREATE TRIGGER failure BEFORE INSERT ON council_log BEGIN SELECT RAISE(ABORT,'log fail'); END")
  try {assert.throws(attempt,/log fail/)}
  finally {sqliteDb.exec('DROP TRIGGER failure')}
  assert.equal(db.getSimulatorState().positions.length,0)
  attempt()
  const [pos]=db.getSimulatorState().positions
  assert.equal(pos.paper.councilId,c.reports[sym].id)
  assert.equal(pos.paper.targets.length,2)
  assert.equal(c.history(sym).find(r=>r.position)?.position.id,pos.id)
  t.mock.timers.tick(500)
  bot.handlePriceTick(sym,101.6,Date.now(),8,4000,false)
  assert.ok(bot.closePositionManually(pos.id,'test'))
  bot.lastTradeTime=0
  attempt()
  assert.equal(db.getSimulatorState().positions.length,0)
  assert.match(c.reports[sym].gate,/Đã dùng/)
})

test('no news sentiment is neutral and the macro block expires from publication',async t=>{
  const c=bot.council
  const original=c.request
  t.after(()=>{c.request=original})
  const published=Math.floor((Date.now()-35*60000)/1000)*1000
  c.request=async()=>new Response('<item><title>FOMC meeting</title><pubDate>'+
    new Date(published).toUTCString()+'</pubDate></item>')
  await bot.updateNewsContext()
  assert.equal(bot.newsContext.sentiment,'neutral')
  assert.equal(bot.newsContext.bullPercent,50)
  assert.equal(bot.macroNewsFilter.expiresAt,published+45*60000)
  await bot.updateNewsContext()
  assert.equal(bot.macroNewsFilter.expiresAt,published+45*60000)
})
