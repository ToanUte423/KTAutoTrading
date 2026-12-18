import { useState } from 'react'
import { serverSync } from '../services/serverSync'

const roles = [
  ['chart', 'Biểu đồ'],
  ['news', 'Tin tức'],
  ['scout', 'Altcoin'],
  ['flow', 'Giao dịch lớn'],
  ['chair', 'Trưởng nhóm']
]
const labels = { LONG: 'LONG', SHORT: 'SHORT', WAIT: 'Chờ', UNKNOWN: 'Thiếu dữ liệu', SKIP: 'Bỏ qua' }
const stamp = (t) =>
  new Date(t).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
function Badge({ view }) {
  return (
    <span className="kt-stance" data-view={view}>
      {labels[view] || '—'}
    </span>
  )
}
function Meeting({ report: r }) {
  const p = r.position
  return (
    <>
      <div className="kt-members">
        {roles.map(([id, name], i) => {
          const opinion = r.votes?.[id]
          const facts = id === 'chair' ? r.final : r[id]
          return (
            <div className="kt-member" key={id}>
              <header>
                <b>
                  {i + 1} · {name}
                </b>
                <Badge view={facts.view} />
              </header>
              <div>{facts.note}</div>
              {id === 'chart' && facts.one?.count > 0 && facts.four?.count > 0 && (
                <small>
                  Phản ứng trung bình sau 2 nến · 1H {facts.one.bouncePct.toFixed(2)}% · 4H{' '}
                  {facts.four.bouncePct.toFixed(2)}%
                </small>
              )}
              {id === 'chart' &&
                ['one', 'four'].map(
                  (frame) =>
                    facts[frame]?.recent?.length > 0 && (
                      <small key={frame}>
                        {frame === 'one' ? '1H' : '4H'} gần nhất ·{' '}
                        {facts[frame].recent.map((v) => v.price + ' (' + stamp(v.t) + ')').join(' · ')}
                      </small>
                    )
                )}
              {id === 'news' &&
                facts.items.map((a, j) => (
                  <small key={j}>
                    {j > 0 || facts.view === 'WAIT' ? a.title + ' · ' : ''}
                    {a.source} · {stamp(a.time)}
                  </small>
                ))}
              {id === 'flow' && <small>Khớp chủ động trong tối đa 5 phút. Không xác định chủ ví.</small>}
              {opinion && !(id === 'chair' && facts.note === opinion.note) && (
                <div className="kt-opinion">
                  AI · {labels[opinion.view]} · {opinion.note}
                </div>
              )}
              {id === 'chart' && r.votes?.reply && (
                <div className="kt-opinion">
                  Phản hồi · {labels[r.votes.reply.view]} · {r.votes.reply.note}
                </div>
              )}
            </div>
          )
        })}
      </div>
      {p ? (
        <p>
          Khớp {p.entry} · {p.leverage}× · Ký quỹ {p.margin} USDT · SL {p.sl} · TP 50% tại {p.targets[0]} · 30%
          tại {p.targets[1]} · 20% trailing
        </p>
      ) : (
        r.proposal.side !== 'WAIT' && (
          <p>
            Đề xuất 1H · {r.proposal.side} · {r.proposal.score} điểm · SL {r.proposal.sl} · TP1 {r.proposal.tp1}{' '}
            · TP2 {r.proposal.tp2}
          </p>
        )
      )}
      <p>
        <b>{r.gate}</b> · {stamp(r.at)} ·{' '}
        {r.votes ? 'Có nhận xét AI' : r.discussing ? 'Đang hội ý' : 'Kiểm tra theo quy tắc'}
      </p>
    </>
  )
}

function Log({ symbol }) {
  const [rows, setRows] = useState()
  async function load(e) {
    if (e.target !== e.currentTarget || !e.currentTarget.open) return
    setRows(null)
    try {
      setRows(await serverSync.councilLog(symbol))
    } catch {
      setRows(false)
    }
  }
  return (
    <details onToggle={load}>
      <summary>Nhật ký quyết định · {symbol}</summary>
      {rows === false ? (
        <p>Không tải được nhật ký.</p>
      ) : rows == null ? (
        <p>Đang tải…</p>
      ) : !rows.length ? (
        <p>Chưa có phiên nào.</p>
      ) : (
        rows.map((r) => (
          <details key={r.position?.id || r.id}>
            <summary>
              {stamp(r.at)} · {labels[r.final.view]} · {r.gate}
            </summary>
            <Meeting report={r} />
          </details>
        ))
      )}
    </details>
  )
}

export default function CouncilPanel({ desk, symbol }) {
  if (!desk) return null
  const r = desk.reports[symbol]
  const holding = desk.holdings[symbol]
  const stale = r && !holding && desk.now - r.at > 45000
  const mode =
    desk.mode === 'ollama'
      ? desk.analyst + ' → ' + desk.chair
      : desk.mode === 'blocked'
        ? 'Thiếu mô hình · khóa lệnh mới'
        : 'Quy tắc · chưa dùng mô hình ngôn ngữ'
  const focus = desk.spotlight
  return (
    <section className="kt-council">
      <div className="paper-row">
        <b>Hội đồng 5 vai trò · {symbol.replace('USDT', '')}</b>
        {holding ? <b>Đang giữ vị thế</b> : <Badge view={stale ? 'UNKNOWN' : r?.final.view} />}
      </div>
      <small>
        {mode} · {desk.sources}/3 nguồn tin
      </small>
      {stale ? (
        <p>Phiên đã cũ. Đang chờ dữ liệu mới.</p>
      ) : r ? (
        <>
          <p>
            {holding ? 'Khi mở lệnh · ' : ''}
            {r.final.note}
          </p>
          {!holding && <small>{r.gate}</small>}
          <details>
            <summary>
              {r.discussing ? 'Đang hội ý' : r.votes ? 'Xem thảo luận AI' : 'Xem đánh giá từng vai trò'} ·{' '}
              {stamp(r.at)}
            </summary>
            <Meeting report={r} />
          </details>
        </>
      ) : (
        <p>
          {holding ? 'Vị thế chưa có biên bản mở lệnh.' : 'Đang thu thập nến đã đóng và dữ liệu khớp lệnh.'}
        </p>
      )}
      <details>
        <summary>
          Quét {desk.scanned} altcoin · {desk.watch.length} mã đáng chú ý
        </summary>
        <small>Danh sách theo dõi. Chỉ BTC, ETH, SOL và SUI được xét mở lệnh tiền giả.</small>
        {desk.watch.map((a) => (
          <div key={a.symbol} className="kt-watch">
            <b>{a.symbol.replace('USDT', '')}</b> · 1H +{a.move.toFixed(2)}% · Khối lượng 15m ×
            {a.volume.toFixed(2)}
            {a.breakout ? ' · Vượt đỉnh 20 nến' : ''}
            <small>
              {a.headline || (a.news === 'UNKNOWN' ? 'Chưa xác minh tin' : 'Không có tin định hướng')}
            </small>
            {focus?.symbol === a.symbol && (
              <>
                {focus.news && <div className="kt-opinion">Tin tức · {focus.news.note}</div>}
                <div className="kt-opinion">Altcoin · {focus.scout.note}</div>
              </>
            )}
          </div>
        ))}
      </details>
      <Log key={symbol} symbol={symbol} />
    </section>
  )
}
