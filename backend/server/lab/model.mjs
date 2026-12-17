// All timestamps are candle OPEN times in milliseconds. Forecast the next hour.
export const HOUR = 3600000
export function validate(rows) {
  for (let i=0;i<rows.length;i++) {
    const [t,o,h,l,c,v]=rows[i]
    if (!Number.isSafeInteger(t) || t%HOUR || (i && t!==rows[i-1][0]+HOUR) ||
        ![o,h,l,c,v].every(Number.isFinite) || l<=0 || v<0 || h<Math.max(o,c) || l>Math.min(o,c))
      throw Error('Invalid or discontinuous hourly data')
  }
}

export function features(rows,i) {
  const [,o,h,l,c,v]=rows[i]
  const x=[(c-o)/o,(h-l)/c,(c-l)/(h-l||1)]
  for (const n of [1,4,12,24,72,168]) {
    let variance=0, volume=0
    for (let j=i-n+1;j<=i;j++) {
      variance+=(rows[j][4]/rows[j-1][4]-1)**2
      volume+=rows[j][5]
    }
    x.push(c/rows[i-n][4]-1,Math.sqrt(variance/n),v*n/(volume||1))
  }
  return x
}

// Extremely randomized regression trees, seeded for reproducibility.
function forest(samples,end,trees) {
  let seed=1234567
  const random=()=> (seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296
  const train=samples.slice(Math.max(0,end-24*180),end)
  function grow(a,depth) {
    const sum=a.reduce((s,r)=>s+r.y,0)
    if (depth===0 || a.length<64) return sum/a.length
    let gain=0,best
    for (let k=0;k<12;k++) {
      const j=Math.floor(random()*a[0].x.length)
      const cut=a[Math.floor(random()*a.length)].x[j]
      let n=0,total=0
      for (const row of a) if (row.x[j]<cut) {n++; total+=row.y}
      if (n<24 || a.length-n<24) continue
      const score=total**2/n+(sum-total)**2/(a.length-n)-sum**2/a.length
      if (score>gain) {gain=score; best={j,cut}}
    }
    if (!best) return sum/a.length
    const left=[],right=[]
    for (const r of a) (r.x[best.j]<best.cut?left:right).push(r)
    return {...best,left:grow(left,depth-1),right:grow(right,depth-1)}
  }
  const roots=Array.from({length:trees},()=>grow(train,6))
  return x=>roots.reduce((s,node)=>{
    while (typeof node!=='number') node=x[node.j]<node.cut?node.left:node.right
    return s+node
  },0)/trees
}

export function evaluate(rows,{feeBps,slipBps,trees=32}) {
  validate(rows)
  if (rows.length<2400 || ![feeBps,slipBps].every(v=>Number.isFinite(v)&&v>=0&&v<10000)
    || !Number.isInteger(trees) || trees<1 || trees>128) throw Error('Insufficient bars or invalid settings')
  const cost=2*(feeBps+slipBps)
  const samples=[]
  for(let i=168;i<rows.length-1;i++) {
    const next=rows[i+1]
    samples.push({x:features(rows,i),y:10000*(next[4]/next[1]-1)})
  }
  const folds=[]
  let n=0,wins=0,net=0,peak=0,drawdown=0,trend=0,baselineN=0
  const start=Math.floor(samples.length*0.6)
  const size=Math.ceil((samples.length-start)/4)
  for(let end=start;end<samples.length;end+=size) {
    const predict=forest(samples,end,trees)
    const before=net
    for (const {x,y} of samples.slice(end,end+size)) {
      const momentum=Math.sign(x[12]) // trailing 24-hour return
      if(momentum) {trend+=momentum*y-cost; baselineN++}
      const forecast=predict(x)
      if (Math.abs(forecast)<=cost) continue
      const pnl=Math.sign(forecast)*y-cost
      net+=pnl; n++; wins+=Number(pnl>0)
      peak=Math.max(peak,net); drawdown=Math.max(drawdown,peak-net)
    }
    folds.push((net-before)/100)
  }
  const forecast=forest(samples,samples.length,trees)(features(rows,rows.length-1))
  return {bars:rows.length,trees,asOf:rows.at(-1)[0]+HOUR,forecastBps:forecast,
    side:Math.abs(forecast)<=cost?'WAIT':forecast>0?'LONG':'SHORT',costBps:cost,
    testedHours:samples.length-start,trades:n,winPct:n?100*wins/n:null,
    netPct:net/100,drawdownPct:drawdown/100,trendPct:trend/100,trendTrades:baselineN,
    stressedPct:(net-cost*n)/100,folds}
}
