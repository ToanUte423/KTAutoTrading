const pct=v=>v.toFixed(2)+'%'
export default function ResearchPanel({lab}) {
  if (!lab?.enabled) return lab?.filter ? <p>AI đang tắt. Bộ lọc đã khóa lệnh mới.</p> : null
  return <section className="kt-lab">
    <div className="paper-row"><b>AI · {lab.filter?"LỌC LỆNH TIỀN GIẢ":"KIỂM THỬ SONG SONG"}</b>
      <span>{lab.active}/{lab.limit} luồng đang chạy</span></div>
    <small>RAM trống {lab.freeGiB.toFixed(1)}/{lab.totalGiB.toFixed(1)} GiB
      {lab.temp!=null && ' · '+lab.temp.toFixed(1)+' °C'} · {lab.days} ngày · Nến 1h</small>
    {!Object.keys(lab.results).length && <p>Đang chờ dữ liệu Futures và kết quả huấn luyện.</p>}
    {Object.entries(lab.results).sort(([a],[b])=>a.localeCompare(b)).map(([symbol,r])=>
      <details key={symbol}>
        <summary>{symbol} · {r.error?'Chưa đủ dữ liệu':<>
          {Date.now()>=r.asOf+3600000?'Hết hạn':r.side} · {r.trades} lệnh · Sau phí {pct(r.netPct)}</>}</summary>
        {r.error?<p>{r.error}</p>:<>
          <p>{r.trees} cây · {r.bars} nến · Dữ liệu đến {new Date(r.asOf).toLocaleString('vi-VN')}</p>
          <p>Kiểm thử {r.testedHours} giờ · Tỷ lệ thắng {r.winPct==null?'—':pct(r.winPct)} · Sụt giảm tối đa {pct(r.drawdownPct)}</p>
          <p>4 giai đoạn liên tiếp · {r.folds.map(pct).join(' / ')}</p>
          <p>Chi phí gấp đôi {pct(r.stressedPct)} · Đối chứng theo đà 24h {pct(r.trendPct)} ({r.trendTrades} lệnh)</p>
        </>}
      </details>)}
    <small>{lab.filter?"AI có thể từ chối lệnh mới.":"Dự báo độc lập, không đặt lệnh."} Lợi suất cộng dồn trên quy mô cố định, đã trừ phí và trượt giá giả định, chưa gồm Funding. Không phải PnL tài khoản.</small>
  </section>
}
