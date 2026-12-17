// Fixed horizon directional benchmark, independent of account and learning.
export class SignalAudit {
  constructor(db) {
    this.db = db
    db.exec(`CREATE TABLE IF NOT EXISTS signal_audit (
      symbol TEXT NOT NULL, candle INTEGER NOT NULL, started INTEGER NOT NULL,
      side INTEGER NOT NULL, entry REAL NOT NULL, score REAL NOT NULL,
      threshold REAL NOT NULL, outcome REAL, expired INTEGER DEFAULT 0,
      PRIMARY KEY(symbol,candle));
      CREATE INDEX IF NOT EXISTS audit_due ON signal_audit(symbol,started)
      WHERE outcome IS NULL AND expired=0`)
    this.record = db.prepare('INSERT OR IGNORE INTO signal_audit(symbol,candle,started,side,entry,score,threshold) VALUES(?,?,?,?,?,?,?)')
    this.resolve = db.prepare(`UPDATE signal_audit SET expired=(@time-started>3660000),
      outcome=CASE WHEN @time-started<=3660000 THEN side*(@price/entry-1)*100 END
      WHERE symbol=@symbol AND started<=@time-3600000 AND outcome IS NULL AND expired=0`)
    this.lastCheck = new Map()
  }

  sample(symbol,candle,quote,signal,threshold) {
    if (!['BUY','SELL'].includes(signal.action) || !Number.isFinite(signal.confidence)) return
    this.record.run(symbol,candle,quote.time,signal.action==='BUY'?1:-1,quote.price,signal.confidence,threshold)
  }

  observe(symbol,price,time) {
    if (time-(this.lastCheck.get(symbol) ?? -Infinity)<1000) return
    this.lastCheck.set(symbol,time)
    this.resolve.run({symbol,price,time})
  }

  summary() {
    return this.db.prepare(`SELECT score>=threshold AS passed, count(outcome) AS n,
      avg(outcome) AS meanPct, sum(expired) AS missed FROM signal_audit
      WHERE started>=? GROUP BY score>=threshold`).all(Date.now()-30*86400000)
  }
}
