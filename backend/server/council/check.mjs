// Synthetic exercise only. This process never loads the bot, account or Telegram.
import { LocalTeam } from './models.mjs'
const team = new LocalTeam({ mode: 'ollama' })
const start = Date.now()
await team.probe()
if (!team.ready) {
  console.error('Chưa tìm thấy đủ mô hình tại 127.0.0.1:11434. Kiểm tra dịch vụ Ollama và chạy ollama list.')
  console.error('Cần cả hai mô hình', team.analyst, team.chair)
  process.exitCode = 1
} else {
  const packet = {
    symbol: 'SOLUSDT',
    proposal: { side: 'LONG', sl: 96, tp1: 104, tp2: 108, score: 76 },
    chart: { view: 'LONG', level: 98, close: 100, wickPct: 42, one: { count: 3 }, four: { count: 2 } },
    news: { view: 'LONG', items: [{ source: 'DEMO', title: 'Solana launches upgrade', time: start }] },
    scout: { view: 'LONG', row: { symbol: 'SOLUSDT', volume: 2.2, move: 1.4, breakout: true, news: 'LONG' } },
    flow: { view: 'SHORT', n: 7, buy: 100000, sell: 500000, limit: 50000 }
  }
  console.log('Kiểm tra bằng dữ liệu giả có mâu thuẫn. Không mở lệnh.')
  try {
    const votes = await team.discuss(packet, AbortSignal.timeout(360000))
    for (const [role, opinion] of Object.entries(votes))
      console.log(role, opinion.model, opinion.view, opinion.note)
    console.log('Thời gian', Math.round((Date.now() - start) / 1000), 'giây')
  } catch (error) {
    console.error('Không hoàn tất phiên thử', error.message)
    process.exitCode = 1
  }
}
