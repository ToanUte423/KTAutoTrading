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
  if (sl || (tp && !p.targets)) {
    // Both exits are modeled as market orders at first observed price, including gaps.
    return settlePaper(next, price, sl?'SL':'TP')
  }
  if (p.targets) reduceAtTargets(next,price)
  if (p.sign*(price-p.peakPrice)>0) next.peakPrice = price
  if (trailing) {
    const {triggerRoe,lockRatio} = trailing
    positive(triggerRoe,lockRatio)
    if (lockRatio >= 1) throw new RangeError('Invalid trailing lock')
    const gain = price-p.entryPrice
    if (next.legs?.length || p.sign*gain/p.entryPrice*p.leverage*100 >= triggerRoe) {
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

// Opt in at entry. Positions saved by older releases keep their single target.
export function staged(p,second) {
  const fallback=p.takeProfit+(p.takeProfit-p.entryPrice)*0.5
  const tp2=Number.isFinite(second) && second>0 && (second-p.takeProfit)*p.sign>0
    ? second : (fallback>0?fallback:p.takeProfit/2)
  return {...p,targets:[p.takeProfit,tp2],legs:[],initialQty:p.qty,initialMargin:p.margin,credited:0}
}

function reduceAtTargets(p,price) {
  while (p.legs.length<2 && (price-p.targets[p.legs.length])*p.sign>=0) {
    const fraction=p.legs.length===0?0.5:0.3
    const qty=p.initialQty*fraction
    const allocated=p.funding*qty/p.qty
    const margin=p.initialMargin*fraction
    const {exitPrice,fees,gross,pnlUsdt}=settlePaper({...p,qty,margin,funding:allocated},price,'TP')
    p.legs=[...p.legs,{fraction,qty,exitPrice,fees,gross,funding:allocated,pnlUsdt,time:p.lastTime}]
    const left=p.legs.length===1?0.5:0.2
    p.qty=p.initialQty*left
    p.margin=p.initialMargin*left
    p.funding-=allocated
    p.takeProfit=p.targets[1]
    p.credited=+(p.initialMargin-p.margin+p.legs.reduce((s,l)=>s+l.pnlUsdt,0)).toFixed(2)
  }
}

export function summarize(p) {
  if (!p.legs?.length) return {...p,credited:0}
  const final={qty:p.qty,exitPrice:p.exitPrice,gross:p.gross,funding:p.funding,
    pnlUsdt:p.pnlUsdt,fees:p.fees,time:p.lastTime,fraction:p.qty/p.initialQty}
  const legs=[...p.legs,final]
  const total=key=>legs.reduce((s,l)=>s+l[key],0)
  const exitPrice=legs.reduce((s,l)=>s+l.fraction*l.exitPrice,0)
  return {...p,legs,exitPrice,margin:p.initialMargin,qty:p.initialQty,
    gross:total('gross'),fees:total('fees'),funding:total('funding'),pnlUsdt:total('pnlUsdt')}
}
