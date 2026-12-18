import {
  M,
  H,
  Q,
  endOf,
  universe,
  cleanBars,
  parseFeed,
  newsFor,
  scan,
  chartFor,
  LargeFlow
} from './evidence.mjs'
import { LocalTeam } from './models.mjs'

const sources = [
  ['Cointelegraph', 'https://cointelegraph.com/rss'],
  ['Decrypt', 'https://decrypt.co/feed'],
  ['CryptoSlate', 'https://cryptoslate.com/feed/']
]
const opposite = (view, side) => ['LONG', 'SHORT'].includes(view) && view !== side
export function chairRule({ proposal, chart, news, flow, scout, lab }) {
  const side = proposal.side
  const wait = (note) => ({ view: 'WAIT', note })
  if (chart.view === 'UNKNOWN') return wait(chart.note)
  if (!['LONG', 'SHORT'].includes(side)) return wait('Chưa có thiết lập giá 1H')
  if (chart.view !== side) return wait('1H và 4H chưa cùng xác nhận râu nến 15m theo hướng đề xuất')
  if (news.view === 'UNKNOWN') return wait('Không kiểm tra được nguồn tin')
  if (news.view === 'WAIT' || opposite(news.view, side)) return wait('Tin mâu thuẫn với đề xuất')
  if (flow.view === 'UNKNOWN') return wait(flow.note)
  if (opposite(flow.view, side)) return wait('Giao dịch lớn đang ngược hướng')
  if (opposite(scout.view, side)) return wait('Altcoin đang bứt phá ngược hướng')
  if (lab && opposite(lab.side, side)) return wait('Mô hình cây dự báo ngược hướng')
  // News and a news-driven scanner are deliberately never counted twice.
  const confirms = []
  if (flow.view === side) confirms.push('dòng tiền')
  if (news.view === side) confirms.push('tin theo mã')
  if (!confirms.length) return wait('Chờ dòng tiền lớn hoặc tin theo mã xác nhận độc lập')
  return { view: side, note: 'Ba khung giá được xác nhận bởi ' + confirms.join(' và ') }
}

export class Council {
  constructor(db, symbols, { team = new LocalTeam(), request = fetch, clock = () => Date.now() } = {}) {
    Object.assign(this, { db, symbols, team, request, clock })
    this.quarter = {}
    this.hour = {}
    this.books = new LargeFlow()
    this.reports = {}
    this.records = new Map()
    this.radar = []
    this.queue = new Map()
    this.votes = new Map()
    this.holdings = {}
    db.exec(`CREATE TABLE IF NOT EXISTS council_log(
      id TEXT PRIMARY KEY, symbol TEXT NOT NULL, at INTEGER NOT NULL, packet TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS council_time ON council_log(at DESC)`)
    this.save = db.prepare('INSERT OR REPLACE INTO council_log VALUES(?,?,?,?)')
    this.prune = db.prepare('DELETE FROM council_log WHERE at<?')
  }

  async refreshNews() {
    const now = this.clock()
    const results = await Promise.allSettled(
      sources.map(async ([source, url]) => {
        const r = await this.request(url, {
          signal: AbortSignal.timeout(7000),
          headers: { accept: 'application/rss+xml, application/xml' }
        })
        if (!r.ok) throw Error('RSS')
        const xml = await r.text()
        const dated = [...xml.matchAll(/<pubDate>([^<]+)<\/pubDate>/gi)].some((m) => {
          const age = now - Date.parse(m[1])
          return age >= 0 && age < 24 * H
        })
        if (!/<item\b/i.test(xml) || !dated) throw Error('Invalid or outdated RSS')
        return parseFeed(xml, source, now)
      })
    )
    const valid = results.filter((r) => r.status === 'fulfilled')
    if (!valid.length) return
    const dedup = new Map()
    for (const a of valid.flatMap((r) => r.value).sort((a, b) => b.time - a.time)) {
      const key = a.title.toLowerCase().replace(/[^a-z0-9]/g, '')
      if (!dedup.has(key)) dedup.set(key, a)
    }
    this.feed = { items: [...dedup.values()], at: now, count: valid.length }
  }

  async refreshMarkets() {
    if (this.refreshing) return
    this.refreshing = true
    try {
      const now = this.clock()
      const jobs = []
      const add = (symbol, store, step, interval, limit) => {
        if (store[symbol]?.at(-1)?.t + step === endOf(now, step)) return
        jobs.push(async () => {
          const url =
            'https://fapi.binance.com/fapi/v1/klines?' + new URLSearchParams({ symbol, interval, limit })
          const r = await this.request(url, { signal: AbortSignal.timeout(10000) })
          if (!r.ok) throw Error('Kline error')
          store[symbol] = cleanBars(await r.json(), step, now)
        })
      }
      for (const s of this.symbols) add(s, this.hour, H, '1h', 725)
      for (const s of universe) add(s, this.quarter, Q, '15m', 100)
      const consume = async () => {
        while (jobs.length) {
          try {
            await jobs.shift()()
          } catch {
            /* Missing bars stay unavailable, retry next minute. */
          }
        }
      }
      await Promise.all([consume(), consume(), consume()])
      this.prune.run(now - 30 * 24 * H)
    } finally {
      this.refreshing = false
    }
  }

  start() {
    if (this.timer) return
    const refresh = () => this.refreshMarkets().catch(() => console.warn('Council refresh failed'))
    refresh()
    this.team.probe()
    this.timer = setInterval(refresh, M)
    this.probeTimer = setInterval(() => this.team.probe(), 5 * M)
  }

  snapshot(now = this.clock()) {
    this.radar = scan(this.quarter, this.feed, now)
    // One extra news/scout exchange per quarter for the leading watch-only idea.
    const leader = this.radar.find((r) => r.active && r.news !== 'UNKNOWN')
    const period = endOf(now, Q)
    if (
      !leader ||
      this.spotlight?.at !== period ||
      leader.symbol !== this.spotlight?.symbol ||
      leader?.headline !== this.spotlight?.headline
    )
      this.spotlight = null
    if (!this.team.ready || !leader || this.lastRadar === period || this.current) return
    this.lastRadar = period
    const news = newsFor(this.feed, leader.symbol, now)
    this.queue.set('radar', { leader, news, period, key: 'radar-' + period })
    this.drain()
  }

  review(symbol, signal, lab, now = this.clock()) {
    delete this.holdings[symbol]
    const chart = chartFor(this.quarter[symbol], this.hour[symbol], now)
    const news = newsFor(this.feed, symbol, now)
    const flow = this.books.report(symbol, now)
    const row = this.radar.find((r) => r.symbol === symbol)
    const scout = {
      view: symbol === 'BTCUSDT' ? 'SKIP' : !row ? 'UNKNOWN' : row.active ? 'LONG' : 'WAIT',
      note:
        symbol === 'BTCUSDT'
          ? 'Chỉ theo dõi altcoin, không bỏ phiếu cho BTC'
          : !row
            ? 'Chưa có dữ liệu'
            : '1H ' + row.move + '% · khối lượng ×' + row.volume + ' · tin ' + row.news,
      row
    }
    if (symbol === 'BTCUSDT') scout.market = this.radar.filter((r) => r.active).slice(0, 3)
    const proposal = {
      side: signal.action === 'BUY' ? 'LONG' : signal.action === 'SELL' ? 'SHORT' : 'WAIT',
      sl: signal.stopLoss,
      tp1: signal.takeProfit1,
      tp2: signal.takeProfit2,
      score: signal.confidence
    }
    const packet = {
      symbol,
      proposal,
      chart,
      news,
      flow,
      scout,
      lab: lab?.asOf === endOf(now, H) ? { side: lab.side, forecastBps: lab.forecastBps } : null
    }
    const initial = chairRule(packet)
    const key = JSON.stringify([
      symbol,
      chart.bar,
      proposal,
      news.view,
      news.items,
      flow.view,
      scout.view,
      packet.lab?.side
    ])
    const prev = this.votes.get(symbol)
    const cached = prev?.key === key && now >= prev.at && now - prev.at < 3 * M && now - prev.started < 6 * M
    if (!cached && prev && prev.key !== key) this.votes.delete(symbol)
    if (this.queue.get(symbol)?.key !== key) this.queue.delete(symbol)
    let final = initial,
      votes = null
    const preview =
      initial.view === 'WAIT' &&
      symbol === 'BTCUSDT' &&
      chart.bar != null &&
      flow.view !== 'UNKNOWN' &&
      news.view !== 'UNKNOWN' &&
      this.team.ready
    if (preview) {
      if (cached) votes = prev.votes
      else if (this.previewBar !== chart.bar && !this.current) {
        this.previewBar = chart.bar
        this.queue.set(symbol, { packet, key, at: now })
        this.drain()
      } else this.queue.delete(symbol)
    } else if (this.team.required && initial.view !== 'WAIT') {
      if (!this.team.ready) final = { view: 'WAIT', note: 'Chờ hai mô hình Ollama' }
      else if (cached) {
        votes = prev.votes
        if (!votes) final = { view: 'WAIT', note: 'Phiên AI lỗi hoặc quá hạn' }
        else if (
          votes.chair.view !== proposal.side ||
          votes.chart.view !== proposal.side ||
          (votes.reply && votes.reply.view !== proposal.side) ||
          !(
            (flow.view === proposal.side && votes.flow.view === proposal.side) ||
            (news.view === proposal.side && votes.news?.view === proposal.side)
          )
        )
          final = { view: 'WAIT', note: 'AI chưa xác nhận đủ bằng chứng' }
        else final = { view: votes.chair.view, note: votes.chair.note }
      } else {
        final = { view: 'WAIT', note: 'Đang hội ý với Ollama' }
        if (this.current !== key) this.queue.set(symbol, { packet, key, at: now })
        this.drain()
      }
    } else this.queue.delete(symbol)
    const report = {
      ...packet,
      initial,
      votes,
      final,
      at: now,
      mode: this.team.ready ? 'ollama' : this.team.required ? 'blocked' : 'rules',
      discussing: this.current === key || this.queue.get(symbol)?.key === key,
      id: symbol + '-' + endOf(now, Q),
      gate: 'Đang kiểm tra điều kiện tài khoản'
    }
    this.reports[symbol] = report
    return report
  }

  async drain() {
    if (this.current) return
    while (this.queue.size) {
      const [symbol, job] = this.queue.entries().next().value
      this.queue.delete(symbol)
      const now = this.clock()
      if ((job.period ?? job.packet.chart.bar + Q) !== endOf(now, Q) || !this.team.ready) continue
      if (!job.leader && now - job.at > 30000) continue
      this.current = job.key
      try {
        if (job.leader) {
          const notes = await this.team.analyzeRadar(job.leader, job.news, AbortSignal.timeout(3 * M))
          if (
            endOf(this.clock(), Q) === job.period &&
            this.radar[0]?.symbol === job.leader.symbol &&
            this.radar[0].active &&
            this.radar[0].headline === job.leader.headline
          )
            this.spotlight = { ...notes, at: job.period, headline: job.leader.headline }
        } else {
          const votes = await this.team.discuss(job.packet, AbortSignal.timeout(6 * M))
          this.votes.set(symbol, { key: job.key, started: now, at: this.clock(), votes })
        }
      } catch {
        if (!job.leader) this.votes.set(symbol, { key: job.key, started: now, at: this.clock(), votes: null })
      } finally {
        this.current = null
      }
    }
  }

  used(id) {
    return !!this.db.prepare('SELECT 1 FROM council_log WHERE id=?').get('opened-' + id)
  }

  holding(symbol, position) {
    this.queue.delete(symbol)
    this.holdings[symbol] = position.id
    if (this.reports[symbol]?.position?.id === position.id) return
    const row = this.db
      .prepare('SELECT packet FROM council_log WHERE id=?')
      .get('opened-' + position.paper?.councilId)
    if (row) this.reports[symbol] = JSON.parse(row.packet)
    else delete this.reports[symbol]
  }

  record(report, gate, position = null) {
    report.gate = gate
    const fingerprint = JSON.stringify([
      report.id,
      gate,
      report.final.view,
      report.final.note,
      report.news.note,
      report.flow.view,
      report.votes?.chair,
      report.mode
    ])
    if (position) {
      report.position = {
        id: position.id,
        entry: position.entryPrice,
        leverage: position.leverage,
        margin: position.margin,
        sl: position.stopLoss,
        targets: position.paper.targets
      }
    }
    if (this.records.get(report.symbol) === fingerprint && !position) return
    const id = position ? 'opened-' + report.id : report.id
    this.save.run(id, report.symbol, report.at, JSON.stringify(report))
    if (position) this.holdings[report.symbol] = position.id
    this.records.set(report.symbol, fingerprint)
  }

  history(symbol) {
    return this.db
      .prepare('SELECT packet FROM council_log WHERE symbol=? ORDER BY at DESC LIMIT 20')
      .all(symbol)
      .map((r) => JSON.parse(r.packet))
  }
  status(positions) {
    if (positions) {
      for (const [symbol, id] of Object.entries(this.holdings)) {
        if (!positions.some((p) => p.id === id)) {
          delete this.holdings[symbol]
          delete this.reports[symbol]
        }
      }
    }
    const { ready, required, mode, analyst, chair } = this.team
    return {
      now: this.clock(),
      mode: ready ? 'ollama' : required ? 'blocked' : 'rules',
      config: mode,
      analyst,
      chair,
      sources: this.feed && this.clock() - this.feed.at <= 5 * M ? this.feed.count : 0,
      newsAt: this.feed?.at ?? null,
      scanned: this.radar.length,
      spotlight: this.spotlight,
      holdings: this.holdings,
      watch: this.radar.filter((r) => r.active).slice(0, 6),
      reports: this.reports
    }
  }
}
