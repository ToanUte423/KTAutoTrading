import CouncilPanel from './CouncilPanel'
import ResearchPanel from './ResearchPanel'
import { useEffect, useState } from 'react'
import { serverSync } from '../services/serverSync'
import './PaperMonitor.css'

const labels = {DATA:'Chờ dữ liệu', DAILY_LOSS:'Giới hạn lỗ', COOLDOWN:'Tạm nghỉ'}
export default function PaperMonitor({symbol, online, active, toggle, history}) {
  const [health,setHealth] = useState(null)
  useEffect(() => {
    let live = true
    async function check() {
      const data = await serverSync.paperHealth().catch(()=>null)
      if (live) setHealth(data)
    }
    if (!online) { setHealth(null); return }
    check()
    const timer = setInterval(check,5000)
    return () => {live=false; clearInterval(timer)}
  },[online])
  const sample = history.filter(t=>t.model==='paper-v2').slice(0,300)
  const sum = key => sample.reduce((total,t)=>total+t[key],0)
  const net = sum('pnlUsdt')
  const loss = sample.reduce((v,t)=>v+Math.max(0,-t.pnlUsdt),0)
  return <section className="paper-monitor">
    <div className="paper-row">
      <b>FUTURES · TIỀN GIẢ</b>
      <button disabled={!online} onClick={()=>toggle(!active)}>
        {active?'Dừng mở lệnh mới':'Bật mở lệnh tự động'}
      </button>
    </div>
    {!online || !health ? <p role="status">Chưa đồng bộ với Pi. Trình duyệt chỉ hiển thị dữ liệu đã lưu.</p> :
      <>
        <div className="paper-feeds">{health.feeds.map(f=>
          <div key={f.symbol} data-paused={!!f.blocked || !active}>
            <strong>{f.symbol.replace('USDT','')}</strong>
            <span>{!active?'Đã dừng':labels[f.blocked] || 'Dữ liệu mới'}</span>
            <small>{f.ageMs==null?'—':(f.ageMs/1000).toFixed(1)+'s'} · {f.funding==null?'—':(100*f.funding).toFixed(4)+'%'}</small>
          </div>)}</div>
        <p>PnL đã chốt hôm nay (UTC) <b>{health.risk.dayPnl.toFixed(2)} USDT</b> · Ngưỡng dừng −{health.risk.lossLimit.toFixed(2)} · Chuỗi thua {health.risk.losses}</p>
        <small>Tuổi giá và Funding từng cặp · Phí {health.costs.feeBps} bps · Trượt giá {health.costs.slipBps} bps mỗi chiều</small>
      </>}
    {online && <CouncilPanel desk={health?.council} symbol={symbol}/>}
    {online && !!health?.audit?.length && <details>
      <summary>Đánh giá ngưỡng AI · 30 ngày</summary>
      {health.audit.map(row=><p key={row.passed}>{row.passed?'Đạt ngưỡng':'Dưới ngưỡng'} · {row.n} mẫu · {row.meanPct==null?'Đang chờ':row.meanPct.toFixed(3)+'%'} · Lỡ {row.missed} mẫu</p>)}
      <small>Biến động trung bình theo hướng tín hiệu sau 1 giờ, trước phí và đòn bẩy. Chỉ tính tín hiệu đã qua các bộ lọc trước ngưỡng điểm.</small>
    </details>}
    {online && <ResearchPanel lab={health?.lab} />}
    {!!sample.length && <p>{sample.length} lệnh v2 gần nhất · Lãi ròng {net.toFixed(2)} USDT · Phí {sum('fees').toFixed(2)} · Trung bình {(net/sample.length).toFixed(3)} · Profit factor {loss ? (1+net/loss).toFixed(2) : '—'}</p>}
  </section>
}
