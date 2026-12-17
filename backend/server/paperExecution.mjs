// Linear USDT paper contracts. No transport, exchange credentials or live orders.
// Feed ordered individual trades, never cumulative candle extrema.
// The caller persists returned state, funding IDs and settlements atomically.
function positive(...values) {
  if (!values.every(n => Number.isFinite(n) && n > 0)) throw new RangeError('Expected positive numbers')
}

export function openPaper({id, symbol, side, price, stopLoss, takeProfit, margin, leverage,
  time, tradeId, feeBps, slipBps}) {
  positive(price, stopLoss, takeProfit, margin, leverage, time)
  if (!id || !symbol || !['LONG','SHORT'].includes(side) || !Number.isSafeInteger(tradeId)
    || tradeId < 0 || leverage < 1 || ![feeBps, slipBps].every(v => Number.isFinite(v) && v >= 0 && v < 10000))
    throw new RangeError('Invalid paper order')
  const sign = side === 'LONG' ? 1 : -1
  const entryPrice = price * (1 + sign * slipBps / 10000)
  if ((price-stopLoss)*sign <= 0 || (takeProfit-entryPrice)*sign <= 0)
    throw new RangeError('Invalid SL/TP after slippage')
  const qty = margin * leverage / entryPrice
  positive(qty)
  return {id, symbol, side, sign, entryPrice, qty, margin, leverage, stopLoss, takeProfit,
    feeBps, slipBps, openedTimestamp:time, lastTime:time, lastId:tradeId,
    peakPrice:price, funding:0, lastFundingTime:time, closed:false}
}

// Signed cost, positive when paid. Pass actual settlement events only.
export function fund(p, {symbol, time, mark, rate}) {
  if (p.closed || symbol !== p.symbol || time <= p.lastFundingTime) return p
  positive(mark,time)
  if (!Number.isFinite(rate)) throw new RangeError('Invalid funding')
  return {...p, lastFundingTime:time, funding:p.funding + p.sign*p.qty*mark*rate}
}

export function tick(p, {symbol, price, time, tradeId}, trailing) {
  if (p.closed || symbol !== p.symbol || time < p.lastTime || tradeId <= p.lastId) return p
  positive(price,time)
  if (!Number.isSafeInteger(tradeId)) throw new RangeError('Invalid trade ID')
  const next = {...p, lastTime:time, lastId:tradeId}
  const sl = (price-p.stopLoss)*p.sign <= 0
  const tp = (price-p.takeProfit)*p.sign >= 0
  if (sl || tp) {
    // Both exits are modeled as market orders at first observed price, including gaps.
    return settlePaper(next, price, sl?'SL':'TP')
  }
  if (p.sign*(price-p.peakPrice)>0) next.peakPrice = price
  if (trailing) {
    const {triggerRoe,lockRatio} = trailing
    positive(triggerRoe,lockRatio)
    if (lockRatio >= 1) throw new RangeError('Invalid trailing lock')
    const gain = price-p.entryPrice
    if (p.sign*gain/p.entryPrice*p.leverage*100 >= triggerRoe) {
      const stop = p.entryPrice+gain*lockRatio
      if ((stop-p.stopLoss)*p.sign>0) next.stopLoss = stop
    }
  }
  return next
}

// Entry-only gate. Keep feeding open positions while paused.
export function entryBlock({now, lastTick, maxAge, resumeAt, dayPnl, lossLimit, synced}) {
  if (!synced || ![now,lastTick,maxAge,resumeAt,dayPnl,lossLimit].every(Number.isFinite)
    || maxAge <= 0 || lossLimit <= 0 || lastTick <= 0 || now < lastTick || now-lastTick > maxAge)
    return 'DATA'
  if (dayPnl <= -lossLimit) return 'DAILY_LOSS'
  if (now < resumeAt) return 'COOLDOWN'
  return null
}

export function settlePaper(p, price, reason) {
  positive(price)
  if (p.closed) throw new Error('Already settled')
  const exitPrice = price*(1-p.sign*p.slipBps/10000)
  const gross = p.sign*p.qty*(exitPrice-p.entryPrice)
  const fees = p.qty*(p.entryPrice+exitPrice)*p.feeBps/10000
  const pnlUsdt = Math.max(-p.margin, gross-fees-p.funding)
  return {...p, closed:true, closedTimestamp:p.lastTime, reason,
    exitPrice, gross, fees, pnlUsdt, roePercent:100*pnlUsdt/p.margin}
}
