// Only public observations. No order keys, model prompts or account state here.
export const M = 60000,
  Q = 15 * M,
  H = 4 * Q
export const endOf = (now, step) => Math.floor(now / step) * step
export const round = (v) => Number(v.toFixed(5))
const assets = {
  BTC: 'bitcoin',
  ETH: 'ethereum|ether',
  SOL: 'solana',
  SUI: 'sui',
  XRP: 'ripple',
  DOGE: 'dogecoin',
  BNB: 'bnb',
  LINK: 'chainlink',
  AVAX: 'avalanche',
  ADA: 'cardano',
  LTC: 'litecoin',
  DOT: 'polkadot',
  NEAR: 'near protocol',
  AAVE: 'aave',
  UNI: 'uniswap',
  TRX: 'tron',
  HYPE: 'hyperliquid',
  ZEC: 'zcash'
}
export const universe = Object.keys(assets).map((k) => k + 'USDT')
const aliases = universe.map((s) => {
  const ticker = s.slice(0, -4)
  const token = ['NEAR', 'LINK', 'DOT', 'HYPE'].includes(ticker) ? '[$]' + ticker : '\\b' + ticker
  return [s, new RegExp('(?:' + token + '|\\b(?:' + assets[ticker] + '))\\b', 'i')]
})
const good =
  /\b(approv(?:es?|ed|al)|inflows?|adoption|partners?|partnership|buyback|launches|listed|listing|acquires|upgrade|rall(?:y|ies)|surges?|soars?)\b/i
const bad =
  /\b(hack(?:ed|s)?|exploits?|breach|outflows?|sues?|lawsuit|ban(?:s|ned)?|delist(?:ed|ing|s)?|reject(?:ion|ed|s)?|denied|crash(?:es)?|plunges?|halts?|outage|stolen|liquidations?|drops?)\b/i
const macro =
  /\b(fomc|fed rate|interest rates?|rate cut|rate hike|cpi|inflation|non-?farm|payrolls?|powell|sec lawsuit|emergency meeting|crypto ban)\b/i

export function parseFeed(xml, source, now) {
  const items = []
  for (const item of xml.match(/<item\b[^>]*>[\s\S]*?<\/item>/gi)?.slice(0, 40) ?? []) {
    function read(key) {
      return (item.match(new RegExp('<' + key + '[^>]*>([\\s\\S]*?)</' + key + '>', 'i'))?.[1] || '')
        .replace(/<!\[CDATA\[|\]\]>/g, '')
        .replace(/<[^>]*>/g, '')
        .replace(/&amp;/g, '&')
        .replace(/\s+/g, ' ')
        .trim()
    }
    const title = read('title').slice(0, 200)
    const time = Date.parse(read('pubDate'))
    if (!title || !Number.isFinite(time) || time > now || now - time > 6 * H) continue
    const symbols = aliases.filter(([, re]) => re.test(title)).map(([s]) => s)
    const disputed =
      /\?|\b(no|not|may|could|rumor|rumour|might|prediction|forecast|if|will|would|denies|fake)\b/i.test(title)
    const tone = disputed ? 0 : Number(good.test(title)) - Number(bad.test(title))
    const keyword = (title + ' ' + read('description').slice(0, 500)).match(macro)?.[0]
    items.push({ time, title, source, symbols, tone, keyword })
  }
  return items
}

export function newsFor(feed, symbol, now) {
  if (!feed || now - feed.at > 5 * M || feed.at > now)
    return { view: 'UNKNOWN', items: [], note: 'Mất nguồn tin hoặc dữ liệu cũ' }
  const items = feed.items.filter(
    (a) => a.time <= now && now - a.time <= 6 * H && a.symbols.includes(symbol) && a.tone
  )
  if (!items.length) return { view: 'SKIP', items: [], note: 'Không có tin định hướng cho cặp này' }
  const mixed = items.some((a) => a.tone !== items[0].tone)
  const view = mixed ? 'WAIT' : items[0].tone > 0 ? 'LONG' : 'SHORT'
  const top = items.slice(0, 3)
  if (mixed && top.every((i) => i.tone === top[0].tone)) top[2] = items.find((i) => i.tone !== top[0].tone)
  return { view, items: top, note: mixed ? 'Các tin trái chiều' : items[0].title }
}

export function cleanBars(raw, step, now) {
  const boundary = endOf(now, step)
  const rows = raw
    .filter((r) => Number(r[0]) < boundary)
    .map((r) => {
      const [t, o, h, l, c, v] = r.slice(0, 6).map(Number)
      if (
        ![t, o, h, l, c, v].every(Number.isFinite) ||
        t % step ||
        v < 0 ||
        l <= 0 ||
        h < Math.max(o, c) ||
        l > Math.min(o, c) ||
        +r[6] !== t + step - 1
      )
        throw Error('OHLC')
      return { t, o, h, l, c, v }
    })
  if (
    rows.length < 25 ||
    rows.at(-1).t !== boundary - step ||
    rows.some((r, i) => i && r.t !== rows[i - 1].t + step)
  )
    throw Error('GAP')
  return rows
}

function fourHours(rows) {
  const out = []
  for (let i = 0; i + 3 < rows.length; i++) {
    if (rows[i].t % (4 * H)) continue
    const group = rows.slice(i, i + 4)
    out.push({
      t: rows[i].t,
      o: rows[i].o,
      c: rows[i + 3].c,
      h: Math.max(...group.map((r) => r.h)),
      l: Math.min(...group.map((r) => r.l))
    })
  }
  return out
}
function atr(rows) {
  const a = rows.slice(-15)
  return a.slice(1).reduce((s, r, i) => s + Math.max(r.h, a[i].c) - Math.min(r.l, a[i].c), 0) / 14
}
function wick(r, d) {
  return (d === 1 ? Math.min(r.o, r.c) - r.l : r.h - Math.max(r.o, r.c)) / (r.h - r.l || 1)
}

// Count separate tests of a level. A pivot needs two later CLOSED bars to prove a bounce.
export function visits(rows, level, width, d) {
  let last = -4,
    count = 0,
    total = 0
  const recent = []
  const key = d === 1 ? 'l' : 'h'
  for (let i = 15; i + 2 < rows.length; i++) {
    const r = rows[i],
      z = r[key]
    if (
      Math.abs(z - level) > width ||
      wick(r, d) < 0.3 ||
      d * (z - rows[i - 1][key]) > 0 ||
      d * (z - rows[i - 2][key]) > 0
    )
      continue
    const bounce = d * (rows[i + 2].c - z)
    if (bounce < 0.5 * atr(rows.slice(i - 14, i + 1))) continue
    if (i - last >= 3) {
      count++
      total += (100 * bounce) / z
      recent.push({ t: r.t, price: z, bouncePct: round((100 * bounce) / z) })
      if (recent.length > 3) recent.shift()
    }
    last = i
  }
  return { count, recent, bouncePct: count ? round(total / count) : null }
}
export function chartFor(quarter, hour, now) {
  const trigger = quarter?.at(-1)
  if (
    !trigger ||
    quarter.length < 5 ||
    trigger.t + Q !== endOf(now, Q) ||
    hour?.at(-1)?.t + H !== endOf(now, H)
  )
    return { view: 'UNKNOWN', note: 'Chờ nến đã đóng 15m và 1H' }
  const h1 = hour.filter((r) => r.t + H <= trigger.t).slice(-720)
  const h4 = fourHours(h1)
  if (h4.length < 20) return { view: 'UNKNOWN', note: 'Thiếu lịch sử 4H' }
  const d = trigger.c >= trigger.o ? 1 : -1
  const level = d === 1 ? trigger.l : trigger.h
  const width = 0.18 * atr(h4)
  const one = visits(h1, level, width, d),
    four = visits(h4, level, width, d)
  const ratio = wick(trigger, d)
  const valid =
    trigger.o !== trigger.c &&
    width > 0 &&
    ratio >= 0.25 &&
    one.count &&
    four.count &&
    d * (quarter.at(-5).c - level) > 0
  return {
    view: valid ? (d === 1 ? 'LONG' : 'SHORT') : 'WAIT',
    level,
    width: round(width),
    one,
    four,
    candle: { m15: trigger, h1: h1.at(-1), h4: h4.at(-1) },
    wickPct: round(100 * ratio),
    close: trigger.c,
    bar: trigger.t,
    note:
      'Râu ' +
      (d === 1 ? 'dưới ' : 'trên ') +
      Math.round(100 * ratio) +
      '% · vùng ' +
      level +
      ' ± ' +
      round(width) +
      ' · 1H ' +
      one.count +
      ' lần · 4H ' +
      four.count +
      ' lần'
  }
}

// News is shared with the scanner. A news bonus never counts as another vote for a trade.
export function scan(markets, feed, now) {
  const rows = []
  for (const [symbol, bars] of Object.entries(markets)) {
    if (symbol === 'BTCUSDT' || bars.length < 25 || bars.at(-1).t + Q !== endOf(now, Q)) continue
    const recent = bars.at(-1)
    const avg = bars.slice(-25, -1).reduce((s, r) => s + r.v, 0) / 24
    if (!(avg > 0)) continue
    const volume = recent.v / avg,
      move = 100 * (recent.c / bars.at(-5).c - 1)
    const move15 = 100 * (recent.c / recent.o - 1)
    const news = newsFor(feed, symbol, now)
    const breakout = recent.c > Math.max(...bars.slice(-21, -1).map((r) => r.h))
    const active =
      move > 0 &&
      move15 > 0 &&
      volume >= 1.5 &&
      (breakout || news.view === 'LONG') &&
      !['WAIT', 'SHORT'].includes(news.view)
    rows.push({
      symbol,
      move: round(move),
      move15: round(move15),
      volume: round(volume),
      breakout,
      news: news.view,
      headline: news.items[0]?.title,
      active,
      score: round(
        Math.min(volume, 6) + Math.min(move, 5) + (breakout ? 1 : 0) + (news.view === 'LONG' ? 2 : 0)
      )
    })
  }
  return rows.sort((a, b) => Number(b.active) - Number(a.active) || b.score - a.score)
}

export class LargeFlow {
  constructor() {
    this.reset()
  }
  reset() {
    this.books = new Map()
  }
  observe(symbol, price, qty, maker, time, id) {
    if (
      typeof maker !== 'boolean' ||
      !Number.isSafeInteger(id) ||
      !Number.isSafeInteger(time) ||
      !(price > 0 && qty > 0 && Number.isFinite(price * qty))
    )
      return
    let book = this.books.get(symbol)
    if (book && (id <= book.id || time < book.last)) return
    if (!book || time - book.last > 15000) {
      book = { bins: new Map(), first: time, last: 0, id: -1 }
      this.books.set(symbol, book)
    }
    book.id = id
    book.last = time
    const key = Math.floor(time / 10000)
    if (!book.bins.has(key)) {
      for (const k of book.bins.keys()) if (k <= key - 30) book.bins.delete(k)
      book.bins.set(key, { buy: 0, sell: 0, n: 0 })
    }
    const limit = { BTCUSDT: 250000, ETHUSDT: 100000, SOLUSDT: 50000 }[symbol] ?? 25000
    book.limit = limit
    if (price * qty < limit) return
    const bin = book.bins.get(key)
    bin[maker ? 'sell' : 'buy'] += price * qty
    bin.n++
  }
  report(symbol, now) {
    const b = this.books.get(symbol)
    if (!b || b.last > now + 2000 || now - b.last > 15000 || now - b.first < M)
      return { view: 'UNKNOWN', note: 'Chờ tối thiểu 60 giây dữ liệu khớp lệnh mới' }
    let buy = 0,
      sell = 0,
      n = 0
    for (const [k, a] of b.bins)
      if (k > Math.floor(now / 10000) - 30) {
        buy += a.buy
        sell += a.sell
        n += a.n
      }
    const ratio = (buy - sell) / (buy + sell || 1)
    const view = n < 3 || Math.abs(ratio) < 0.25 ? 'WAIT' : ratio > 0 ? 'LONG' : 'SHORT'
    return {
      view,
      buy: Math.round(buy),
      sell: Math.round(sell),
      n,
      limit: b.limit,
      note: n + ' cụm ≥ ' + b.limit + ' USDT · mua ' + Math.round(buy) + ' · bán ' + Math.round(sell)
    }
  }
}
