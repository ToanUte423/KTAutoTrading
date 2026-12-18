import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as settle } from 'node:timers/promises'
import Database from 'better-sqlite3'
import { Council, chairRule } from '../backend/server/council/desk.mjs'
import { LocalTeam } from '../backend/server/council/models.mjs'
import {
  M,
  H,
  Q,
  chartFor,
  cleanBars,
  endOf,
  LargeFlow,
  parseFeed,
  newsFor,
  scan,
  universe
} from '../backend/server/council/evidence.mjs'

const now = Date.UTC(2025, 1, 1, 0, 1),
  symbol = 'BTCUSDT'
const signal = { action: 'BUY', confidence: 80, stopLoss: 97, takeProfit1: 104, takeProfit2: 107 }
const xml = (title, time = now - M) =>
  '<item><title><![CDATA[' + title + ']]></title><pubDate>' + new Date(time).toUTCString() + '</pubDate></item>'
const feed = (items) => ({ items: parseFeed(items, 'test', now), count: 1, at: now })
function bars(n, step) {
  return Array.from({ length: n }, (_, i) => ({
    t: endOf(now, step) + (i - n) * step,
    o: 101,
    h: 102,
    l: 100,
    c: 101,
    v: 10
  }))
}
function data() {
  const h = bars(721, H),
    q = bars(26, Q)
  for (const i of [300, 500]) h[i].l = 98
  Object.assign(q.at(-1), { o: 100, h: 101, l: 98, c: 101 })
  return { h, q }
}
function fills(books, maker = false) {
  for (let i = 0; i < 8; i++) books.observe(symbol, 50000, 6, maker, now - (7 - i) * 10000, i)
}
function setup(t, team = new LocalTeam({ mode: 'rules' })) {
  const db = new Database(':memory:')
  t.after(() => db.close())
  const desk = new Council(db, [symbol], { clock: () => now, team })
  const { h, q } = data()
  desk.hour[symbol] = h
  desk.quarter[symbol] = q
  desk.feed = feed(xml('No updates'))
  fills(desk.books)
  return desk
}

test('one verdict from 15m trigger and separate old 1H and 4H reactions, long and short', () => {
  const { h, q } = data()
  const r = chartFor(q, h, now)
  assert.equal(r.view, 'LONG')
  assert.equal(r.one.count, 2)
  assert.equal(r.four.count, 2)
  const flip = ({ o, h, l, c, ...rest }) => ({ ...rest, o: 200 - o, h: 200 - l, l: 200 - h, c: 200 - c })
  assert.equal(chartFor(q.map(flip), h.map(flip), now).view, 'SHORT')
  h[300].l = h[500].l = 100
  h.at(-1).l = 98
  assert.equal(chartFor(q, h, now).view, 'WAIT')
  assert.equal(chartFor(q, h, now + Q).view, 'UNKNOWN')
  assert.equal(chartFor(q, undefined, now).view, 'UNKNOWN')
})

test('exclude open bars and reject gaps, malformed candles and stale endpoints', () => {
  const raw = bars(27, Q).map((r) => [r.t, r.o, r.h, r.l, r.c, r.v, r.t + Q - 1])
  assert.equal(cleanBars(raw.concat([[endOf(now, Q)]]), Q, now).length, 27)
  assert.throws(() => cleanBars(raw.slice(0, -1), Q, now), /GAP/)
  assert.throws(() => cleanBars(raw.toSpliced(9, 1), Q, now), /GAP/)
  raw[2][2] = 2
  assert.throws(() => cleanBars(raw, Q, now), /OHLC/)
})

test('news skip is distinct from outage, contradictory, speculative or unrelated headlines', () => {
  const f = feed(
    xml('Bitcoin may rally') +
      xml('Bitcoin ETF approval', now - 7 * H) +
      xml('BTC drops', now + M) +
      xml('Solana launches upgrade') +
      xml('Bitcoin price analysis')
  )
  assert.equal(newsFor(f, symbol, now).view, 'SKIP')
  assert.equal(newsFor(f, 'SOLUSDT', now).view, 'LONG')
  assert.equal(newsFor(f, 'SOLUSDT', now + 6 * M).view, 'UNKNOWN')
  assert.equal(newsFor(null, symbol, now).view, 'UNKNOWN')
  assert.equal(newsFor(feed(xml('Bitcoin exchange hacked')), symbol, now).view, 'SHORT')
  assert.equal(newsFor(feed(xml('BTC surges') + xml('Bitcoin drops')), symbol, now).view, 'WAIT')
})

test('RSS deduplicates across providers, rejects stale feeds and ages out cached data', async (t) => {
  const desk = setup(t)
  desk.feed = null
  desk.request = async () => new Response(xml('BTC surges', now - 48 * H))
  await desk.refreshNews()
  assert.equal(desk.feed, null)
  desk.request = async () => new Response(xml('BTC surges'))
  await desk.refreshNews()
  assert.equal(desk.feed.count, 3)
  assert.equal(desk.feed.items.length, 1)
  desk.clock = () => now + 6 * M
  desk.request = async () => {
    throw Error('timeout')
  }
  await desk.refreshNews()
  assert.equal(desk.status().sources, 0)
  assert.equal(desk.review(symbol, signal).news.view, 'UNKNOWN')
})

test('scanner uses only relevant asset news, volume and closed-bar momentum', () => {
  const q = bars(26, Q)
  Object.assign(q.at(-1), { c: 101.5, v: 20 })
  const market = { SOLUSDT: q, BTCUSDT: q }
  assert.equal(scan(market, feed(xml('Bitcoin ETF approval')), now)[0].active, false)
  const rows = scan(market, feed(xml('Solana launches upgrade')), now)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].active, true)
  assert.equal(rows[0].volume, 2)
  Object.assign(q.at(-1), { c: 103, h: 103 })
  assert.equal(scan(market, feed(''), now)[0].active, true)
  assert.equal(scan(market, feed(xml('Solana outage')), now)[0].active, false)
  assert.equal(scan(market, feed(''), now + Q).length, 0)
  assert.equal(universe.length, 18)
})

test('taker direction, duplicate trades, small trades, gaps and reconnect', () => {
  const b = new LargeFlow()
  fills(b)
  b.observe(symbol, 50000, 50, true, now, 7)
  b.observe(symbol, 50000, 1, true, now, 8)
  assert.equal(b.report(symbol, now).view, 'LONG')
  assert.equal(b.report(symbol, now).n, 8)
  assert.equal(b.report(symbol, now + 16000).view, 'UNKNOWN')
  b.observe(symbol, 50000, 10, true, now + 20000, 9)
  assert.equal(b.report(symbol, now + 20000).view, 'UNKNOWN')
  b.reset()
  fills(b, true)
  assert.equal(b.report(symbol, now).view, 'SHORT')
})

test('chair vetoes conflicts and cannot double-count altcoin discovery as evidence', () => {
  const p = {
    proposal: { side: 'SHORT' },
    chart: { view: 'SHORT' },
    flow: { view: 'SHORT' },
    scout: { view: 'WAIT' },
    news: { view: 'SKIP' }
  }
  assert.equal(chairRule(p).view, 'SHORT')
  for (const patch of [
    { flow: { view: 'UNKNOWN' } },
    { chart: { view: 'WAIT' } },
    { scout: { view: 'LONG' } },
    { news: { view: 'LONG' } },
    { news: { view: 'WAIT' } },
    { news: { view: 'UNKNOWN' } },
    { lab: { side: 'LONG' } },
    { flow: { view: 'LONG' } },
    { flow: { view: 'WAIT' }, scout: { view: 'SHORT' } }
  ]) {
    assert.equal(chairRule({ ...p, ...patch }).view, 'WAIT')
  }
})

test('Ollama routes news to scout and dissent to chart, then larger chair, skips neutral news', async (t) => {
  const calls = []
  const request = async (url, opt) => {
    assert.ok(url.startsWith('http://127.0.0.1:11434/'))
    if (url.endsWith('tags')) return Response.json({ models: [{ name: 'qwen2.5:3b' }, { name: 'qwen2.5:7b' }] })
    const b = JSON.parse(opt.body)
    const data = JSON.parse(b.messages[1].content)
    calls.push({ model: b.model, data })
    assert.equal(b.stream, false)
    assert.equal(b.format.type, 'object')
    const vote = { view: data.scout && !data.votes ? 'SHORT' : 'LONG', note: 'note' + calls.length }
    return Response.json({ done: true, message: { content: JSON.stringify(vote) } })
  }
  const team = new LocalTeam({ mode: 'auto', request })
  await team.probe()
  assert.equal(team.ready, true)
  const report = setup(t).review(symbol, signal)
  const packet = { ...report, news: newsFor(feed(xml('BTC surges')), symbol, now) }
  await team.discuss(packet, new AbortController().signal)
  assert.equal(calls.length, 6)
  assert.equal(calls[2].data.news.note, 'note2')
  assert.equal(calls[4].data.objections[0].view, 'SHORT')
  assert.equal(calls[5].data.votes.reply.note, 'note5')
  assert.equal(calls[5].model, 'qwen2.5:7b')
  calls.length = 0
  await team.discuss(report, new AbortController().signal)
  assert.equal(calls[1].data.news, 'SKIP')
  assert.equal(calls.at(-1).data.votes.news, undefined)
  calls.length = 0
  await team.analyzeRadar(
    { symbol: 'SOLUSDT' },
    newsFor(feed(xml('Solana upgrade')), 'SOLUSDT', now),
    new AbortController().signal
  )
  assert.equal(calls[1].data.news.note, 'note1')
  team.request = async () => Response.json({ models: [] })
  await team.probe()
  assert.equal(team.required, true)
  assert.equal(team.ready, false)
})
test('unknown model responses and remote models cannot authorize an entry', async () => {
  const team = new LocalTeam({
    mode: 'ollama',
    request: async () =>
      Response.json({
        models: [{ name: 'qwen2.5:3b' }, { name: 'qwen2.5:7b', remote_host: 'remote' }],
        message: { content: '{"view":"BUY","note":"!"}' }
      })
  })
  await team.probe()
  assert.equal(team.ready, false)
  await assert.rejects(team.ask('chair', {}, new AbortController().signal), /Invalid agent/)
  assert.throws(() => new LocalTeam({ chair: 'model:cloud' }))
})

test('pending, denied, unavailable and expired AI reports fail closed, next candle cannot reuse votes', async (t) => {
  const agree = { view: 'LONG', note: 'OK' }
  const team = {
    required: true,
    ready: true,
    discuss: async () => ({ chart: agree, flow: agree, chair: agree })
  }
  const desk = setup(t, team)
  assert.equal(desk.review(symbol, signal).final.view, 'WAIT')
  await settle()
  assert.equal(desk.review(symbol, signal).final.view, 'LONG')
  desk.votes.get(symbol).votes.chair = { view: 'WAIT' }
  assert.equal(desk.review(symbol, signal).final.view, 'WAIT')
  desk.votes.get(symbol).votes.chair = agree
  team.ready = false
  assert.equal(desk.review(symbol, signal).final.view, 'WAIT')
  assert.equal(desk.status().mode, 'blocked')
  team.ready = true
  desk.votes.get(symbol).at = now - 4 * M
  team.discuss = async () => {
    throw Error('timeout')
  }
  assert.equal(desk.review(symbol, signal).final.view, 'WAIT')
  await settle()
  assert.equal(desk.review(symbol, signal).final.view, 'WAIT')
  assert.equal(desk.review(symbol, signal, null, now + Q).final.view, 'WAIT')
})

test('archive preserves separate executed order and latest review, survives a new council', (t) => {
  const desk = setup(t)
  const r = desk.review(symbol, signal)
  desk.record(r, 'pending')
  desk.record(r, 'opened', { id: 'pos', entryPrice: 101, paper: { targets: [104, 107] } })
  const newer = desk.review(symbol, signal)
  desk.record(newer, 'no second entry')
  const restart = new Council(desk.db, [symbol])
  assert.equal(restart.history(symbol).length, 2)
  assert.equal(restart.used(r.id), true)
  restart.holding(symbol, { id: 'pos', paper: { councilId: r.id } })
  assert.equal(restart.status().reports[symbol].position.id, 'pos')
})

test('an observational meeting cannot convert WAIT into an order and radar passes the matching headline', async (t) => {
  const yes = { view: 'LONG', note: 'OK' }
  const events = []
  const team = {
    ready: true,
    required: true,
    analyzeRadar: async (row, news) => {
      events.push([row.symbol, news.items[0]?.title])
      return { symbol: row.symbol, news: yes, scout: yes }
    },
    discuss: async () => ({ chart: yes, flow: yes, chair: yes })
  }
  const desk = setup(t, team)
  const q = bars(26, Q)
  Object.assign(q.at(-1), { v: 25, c: 101.6 })
  desk.quarter.SOLUSDT = q
  desk.feed = feed(xml('Solana launches upgrade'))
  desk.snapshot()
  await settle()
  desk.snapshot()
  assert.deepEqual(events, [['SOLUSDT', 'Solana launches upgrade']])
  assert.equal(desk.status().spotlight.symbol, 'SOLUSDT')
  desk.review(symbol, { action: 'WAIT' })
  await settle()
  const preview = desk.review(symbol, { action: 'WAIT' })
  assert.equal(preview.votes.chair.view, 'LONG')
  assert.equal(preview.final.view, 'WAIT')
  desk.feed = feed(xml('Solana outage'))
  desk.snapshot()
  assert.equal(desk.status().spotlight, null)
})

test('new evidence vetoes delayed model approval while an older meeting is in progress', async (t) => {
  const { promise, resolve } = Promise.withResolvers()
  const team = { ready: true, required: true, discuss: () => promise }
  const desk = setup(t, team)
  assert.equal(desk.review(symbol, signal).discussing, true)
  desk.feed = feed(xml('Bitcoin outage'))
  assert.equal(desk.review(symbol, signal).final.view, 'WAIT')
  const yes = { view: 'LONG', note: 'OK' }
  resolve({ chart: yes, flow: yes, chair: yes })
  await settle()
  const changed = desk.review(symbol, signal)
  assert.equal(changed.final.view, 'WAIT')
  assert.equal(changed.votes, null)
})
