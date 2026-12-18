# KTAutoTrading · Futures Paper v2

Trình mô phỏng BTC, ETH, SOL và SUI trên dữ liệu công khai Binance USDⓈ-M Futures. **Chỉ dùng tiền giả**. Không có luồng gửi lệnh lên sàn. Không cần khóa Binance.

## Chạy trên Raspberry Pi 5

Dùng Raspberry Pi OS 64-bit và Node.js 24. Chạy tại thư mục gốc dự án. Nếu đang chạy phiên bản cũ, dừng tiến trình cũ và sao lưu toàn bộ thư mục `backend/server/data` trước khi thay mã. Chỉ chạy một tiến trình bot cho mỗi cơ sở dữ liệu. Không chép node_modules của máy khác lên Pi.

```bash
npm ci
npm test
npm run build
npm run server
```

Mở http://localhost:5001 trên Pi hoặc dùng địa chỉ LAN của Pi với cổng 5001. Backend phục vụ trực tiếp frontend/dist. Khi phát triển, chạy thêm `npm run dev` từ thư mục gốc để dùng Vite. Chỉ mở dashboard trong mạng tin cậy. Các API điều khiển hiện chưa có xác thực người dùng tích hợp.

Trong Auto Trade, kiểm tra tuổi giá từng cặp và Funding trước khi đọc kết quả. Khi Pi mất kết nối, trình duyệt không tự mở hay đóng lệnh. Nút dừng mở lệnh mới vẫn cho phép engine quản lý vị thế đang có. Kiểm tra JSON tại `GET /api/paper/health`.

## Hội đồng 5 vai trò trên Pi 5

Trong **Auto Trade → Hội đồng 5 vai trò**, chọn BTC, ETH, SOL hoặc SUI. Mở phần đánh giá để xem căn cứ, phản biện, đề xuất, quyết định cuối và trạng thái tài khoản. Một nhận định LONG/SHORT vẫn có thể bị khóa bởi giới hạn rủi ro. Xem giá khớp, đòn bẩy, SL và các phần chốt lời trong nhật ký khi có lệnh. Thẻ tín hiệu trên biểu đồ chỉ là thông tin tham khảo riêng.

| Vai trò | Căn cứ |
|---|---|
| 1. Biểu đồ | Dùng râu nến 15m vừa đóng để tìm vùng đáy hoặc đỉnh. Đếm lần bật lại ở cả 1H và 4H trong khoảng 30 ngày trước nến đó. Hiển thị tối đa 3 lần gần nhất mỗi khung. |
| 2. Tin tức | Đọc tiêu đề RSS Cointelegraph, Decrypt và CryptoSlate mỗi 90 giây. Lọc tin trong 6 giờ theo mã và từ khóa tiếng Anh. Bỏ qua nếu không có tin định hướng. Tin trái chiều hoặc nguồn mất quá 5 phút khiến bot chờ. Bộ lọc vĩ mô riêng tạm dừng 45 phút từ lúc bài đăng. |
| 3. Altcoin | Quét 17 mã trên nến 15m, đối chiếu biến động 1H, khối lượng và tin theo mã. Khi có AI, agent tin tức trao đổi với agent altcoin về ứng viên nổi bật. Mã ngoài danh sách 4 cặp chỉ dùng để quan sát. |
| 4. Giao dịch lớn | Tổng hợp mua/bán chủ động theo aggTrade trong tối đa 5 phút, theo nhóm 10 giây. Ngưỡng BTC 250.000, ETH 100.000, SOL 50.000 và SUI 25.000 USDT mỗi cụm. Đây là chỉ báo gián tiếp, không nhận diện được chủ ví, dòng tiền on-chain hay ý định của một người. |
| 5. Trưởng nhóm | Xem bằng chứng và phản biện rồi trả LONG, SHORT hoặc WAIT. Cần cùng hướng với đề xuất 1H, biểu đồ đa khung và ít nhất một nguồn độc lập từ tin hoặc giao dịch lớn. Không tính hai lần cùng tin từ hai vai trò. |

Nến 4H được ghép từ 4 nến 1H đã đóng theo UTC. Vùng giá rộng ±0,18 ATR 4H. Râu cũ chiếm ít nhất 30% biên nến, phản ứng sau 2 nến đạt 0,5 ATR và các lần được tính cách nhau ít nhất 3 nến. Nến 15m cần râu ít nhất 25% và thân xác nhận hướng. Agent altcoin tìm nến tăng có khối lượng ít nhất 1,5 lần trung bình 24 nến trước và có phá đỉnh 20 nến hoặc tin tích cực. Agent giao dịch lớn cần ít nhất 60 giây quan sát, 3 cụm đạt ngưỡng và chênh lệch mua/bán đạt 25% tổng giá trị để nghiêng về một phía.

### Bật mô hình cục bộ

Cài [Ollama cho Linux ARM64](https://docs.ollama.com/linux) và kiểm tra dịch vụ trên chính Pi. Bốn vai trò đầu dùng chung một mô hình với ngữ cảnh riêng. Trưởng nhóm dùng mô hình lớn hơn. Không cần khóa dịch vụ AI. Chạy từ thư mục dự án đã cập nhật và cài phụ thuộc.

```bash
ollama pull qwen2.5:3b
ollama pull qwen2.5:7b
npm run council:check
```

Lệnh kiểm tra dùng dữ liệu giả mâu thuẫn, in từng nhận xét và thời gian. Không tải tài khoản hay mở lệnh. Khi kiểm tra thành công, chạy một trong hai cách sau.

- Nếu dùng PM2 và đã có tiến trình, chạy `KT_COUNCIL=ollama KT_WORKERS=1 npx pm2 restart kt1-bot --update-env`.
- Nếu chưa có tiến trình, chạy `KT_COUNCIL=ollama KT_WORKERS=1 npm run server`. Có thể thay `npm run server` bằng `npm run bot:start` để khởi tạo PM2.

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| KT_COUNCIL | auto | `rules` chỉ chạy quy tắc. `auto` dùng quy tắc đến khi tìm thấy cả hai mô hình, sau đó yêu cầu AI tới khi tiến trình dừng. `ollama` luôn yêu cầu AI và khóa mở lệnh khi thiếu mô hình hoặc phiên lỗi. |
| KT_ANALYST_MODEL | qwen2.5:3b | Tên mô hình cục bộ cho chuyên viên |
| KT_CHAIR_MODEL | qwen2.5:7b | Tên mô hình cục bộ cho trưởng nhóm |

Backend kiểm tra Ollama tại 127.0.0.1:11434 khi khởi động và mỗi 5 phút. Mỗi lần chỉ chạy một phiên, 2 luồng suy luận, ngữ cảnh 4096 token. Có thể thử với một worker AI Lab trước rồi đo nhiệt độ, RAM và độ trễ trên Pi. Hàng đợi chạy bất đồng bộ. Lệnh đang mở vẫn do engine tiền giả quản lý khi AI chậm hoặc ngắt kết nối.

- Quy tắc sàng lọc trước để giảm tải. Khi đủ dữ liệu, bot có thể chạy một phiên quan sát BTC và một phiên tìm altcoin mỗi nến 15m. Phiên quan sát BTC không thể thay đổi WAIT. Khi có ứng viên qua sàng lọc, các chuyên viên nhận dữ liệu theo vai trò. Nếu có nhận xét ngược chiều, agent biểu đồ phản hồi trước khi trưởng nhóm quyết định. Mô hình chỉ được xác nhận hoặc bác đề xuất. Không sửa đòn bẩy, giá, khối lượng hay giới hạn rủi ro.
- Một phiên tối đa 6 phút. Kết quả dùng lại dưới 3 phút kể từ phản hồi, trong vòng 6 phút từ khi bắt đầu và trong cùng nến. Mỗi chu kỳ 15 giây kiểm tra lại nguồn, hướng, tin, giá và giới hạn tài khoản. Bỏ qua nếu giá xuyên mức râu hoặc lệch quá nửa khoảng cách từ giá đóng 15m tới SL. Mỗi mã tối đa một lần mở trên một nến 15m.
- `GET /api/paper/health` có trường `council`. `GET /api/paper/council/BTCUSDT` trả tối đa 20 bản ghi gần nhất. SQLite giữ bản đánh giá khi quyết định thay đổi theo từng nến, lưu riêng phiên đã mở lệnh trong cùng giao dịch SQLite với vị thế. Dọn bản ghi sau 30 ngày. Đặt lại tài khoản không xóa nhật ký hội đồng.
- Lọc tiêu đề có thể bỏ sót, sai ngữ cảnh hoặc nhầm mã. Các vai trò dùng chung mô hình có thể mắc cùng lỗi. Chưa có kiểm định lợi nhuận của toàn hội đồng. Backtest chỉ dùng nến không tái tạo được tin tức, các cụm khớp và độ trễ AI tại thời điểm cũ.

## Tham số thử nghiệm

| Biến môi trường | Mặc định | Tác dụng |
|---|---|---|
| PAPER_FEE_BPS | 5 | Phí mô phỏng mỗi chiều, 1 bps bằng 0,01% |
| PAPER_SLIP_BPS | 2 | Trượt giá bất lợi mỗi chiều |
| PAPER_FREEZE_LEARNING | 0 | Đặt 1 để ngừng cập nhật tham số từ các lệnh mới |
| KT_DATA_DIR | backend/server/data | Đường dẫn lưu SQLite. Dùng thư mục trống riêng cho thử nghiệm mới |
| PORT | 5001 | Cổng backend |

Các ngưỡng ban đầu dùng để kiểm thử. Quy mô lệnh dựa trên ngân sách dự kiến 1% số dư khả dụng tới SL, có ước tính phí và trượt giá. Biến động nhảy giá và Funding có thể làm lỗ vượt dự kiến. Mặc định tạm khóa mở lệnh 2 giờ sau 3 lệnh thua liên tiếp, 12 giờ sau 5 lệnh, hoặc tới ngày UTC mới nếu lỗ ròng đã chốt trong ngày đạt 3% vốn ban đầu. Nếu hai điều kiện cùng xảy ra, áp dụng cả hai. Ngừng nhận lệnh mới khi giá trễ trên 15 giây hoặc dữ liệu Funding thiếu, cũ hay đã qua kỳ cập nhật.

## Đọc kết quả

- Tín hiệu backend dùng nến đã đóng. Khớp SL/TP theo thứ tự aggTrade quan sát được sau khi mở. Mark Price và Funding kỳ gần nhất trước mốc chỉ dùng để **ước tính** chi phí Funding. Giá thanh lý là xấp xỉ theo đòn bẩy và giá giao dịch. Lỗ tối đa trong sổ mô phỏng được giới hạn ở ký quỹ của lệnh.
- Vị thế cũ được giữ nguyên giá vào. Chênh lệch giữa Spot cũ và Futures mới có thể ảnh hưởng kết quả chuyển tiếp. Nên chọn KT_DATA_DIR mới để đánh giá độc lập. Lịch sử cũ không được tính lại.
- PnL đang mở hiển thị trước phí. PnL đã chốt v2 gồm chi phí, được làm tròn tới cent. Phần tổng kết v2 dùng tối đa 300 lệnh gần nhất trong lịch sử tải về.
- Bảng đánh giá ngưỡng AI lấy tín hiệu đầu tiên mỗi cặp trên từng nến 1H đã qua các bộ lọc trước ngưỡng điểm. So sánh mức thay đổi theo hướng dự báo sau một giờ. Bỏ mẫu nếu không có giá trong phút kế tiếp. Bảng này độc lập với tài khoản và vẫn giữ mẫu khi đặt lại số dư. Kết quả chưa phải bằng chứng về lợi nhuận hay tác động nhân quả của AI.
- Khi mất mạng, bot chưa tái dựng các tick bị lỡ hoặc toàn bộ các kỳ Funding đã qua. Không coi giao dịch qua khoảng mất kết nối là dữ liệu kiểm chứng chính xác.

## Vận hành

Kiểm tra `npm test` bằng SQLite tạm, không cần Internet. Dùng `npm run bot:start` thay cho `npm run server` nếu muốn PM2. Không chạy đồng thời hai lệnh. Đặt TELEGRAM_BOT_TOKEN và TELEGRAM_CHAT_ID ở môi trường riêng nếu cần thông báo. Không đưa dữ liệu runtime vào Git.

## AI Lab trên Raspberry Pi 5 16 GB

Trong Auto Trade, xem mục AI sau khi backend có dữ liệu. Chạy `npm run bench` để đo riêng thời gian huấn luyện, RAM đỉnh của tiến trình trên Linux và độ trễ vòng lặp chính bằng dữ liệu tổng hợp. Chạy khi bot đang nghỉ để tránh cạnh tranh tài nguyên. Không dùng số đo này để suy ra lợi nhuận.

- Mặc định `KT_LAB=1`, `KT_WORKERS=3` (1–3), `KT_DAYS=365` (100–730). Từng worker xử lý một cặp, giới hạn vùng nhớ old generation V8 ở 384 MiB. Bot kiểm tra trước khi bắt đầu mỗi việc, hoãn nếu cảm biến báo từ 75 °C hoặc RAM trống dưới 1 GiB. Việc đang chạy không bị hủy khi nhiệt tăng. Không có cảm biến thì chỉ kiểm tra RAM. Dữ liệu lưu tại thư mục lab bên trong KT_DATA_DIR. Lần đầu cần mạng để lấy nến, sau đó chỉ bổ sung phần thiếu ở cuối. Lỗi tải được thử lại theo chu kỳ hai phút.
- Cứ sang giờ mới, sau ít nhất 30 giây, mỗi cặp huấn luyện lại 32 cây hồi quy ngẫu nhiên từ tối đa 180 ngày gần nhất. Biến đầu vào gồm thân nến, biên độ, vị trí giá đóng, động lượng, biến động và khối lượng tương đối từ 1 đến 168 giờ. Dự báo biến động từ mở đến đóng của nến kế tiếp. WAIT khi biên độ dự báo không vượt chi phí hai chiều.
- Đánh giá tuần tự trên 40% mẫu cuối chia 4 đoạn. Mỗi đoạn chỉ học từ quá khứ. Đối chứng theo chiều biến động 24 giờ. Mỗi lệnh giữ một giờ với giá mở và đóng lịch sử, quy mô cố định, cộng lợi suất sau chi phí. Kịch bản chi phí gấp đôi giữ nguyên danh sách lệnh. Drawdown tính từ đỉnh đường lợi suất cộng dồn, đơn vị điểm phần trăm. Chưa tính Funding, độ trễ khớp, đòn bẩy hoặc SL/TP của bot. Dự báo thực tế có sau lúc mở nến. Đây là phép đo riêng của mô hình, chưa phải backtest chiến lược kết hợp.
- Mặc định `KT_AI_FILTER=0` để quan sát. Muốn thử lọc lệnh tiền giả, chạy `KT_AI_FILTER=1 npm run server` trong một phiên riêng khi tiến trình cũ đã dừng. AI chỉ được từ chối lệnh mới. Điều kiện thử nghiệm gồm cùng chiều, dự báo trong giờ hiện tại, ít nhất 100 lệnh ngoài mẫu, 3/4 đoạn dương, tổng sau phí cao hơn đối chứng và còn dương khi tăng gấp đôi chi phí. Thiếu dữ liệu, dự báo hết hạn hoặc tắt lab sẽ khóa lệnh mới trong chế độ lọc. Các ngưỡng này chưa được hiệu chỉnh trên thị trường thực. Quản lý vị thế đang mở vẫn hoạt động. Để so sánh độc lập nên dùng tài khoản mô phỏng riêng qua KT_DATA_DIR và đóng băng tham số bằng PAPER_FREEZE_LEARNING=1.

## Chốt từng phần trong tài khoản mô phỏng

Vị thế mới dùng hai mục tiêu từ tín hiệu. TP1 chốt 50% khối lượng gốc, TP2 chốt thêm 30%, 20% cuối theo trailing. Nếu TP2 thiếu hoặc sai phía, lấy khoảng cách TP1 nhân 1,5 (với Short, dùng nửa giá TP1 nếu phép tính cho giá không dương). Khi vượt cả hai mức trong cùng tick, cả hai phần được tính theo giá quan sát sau trượt giá. Trailing có thể kích hoạt sớm theo ngưỡng ROE và luôn bám từ TP1. SL, đảo chiều, thanh lý mô phỏng hoặc đóng thủ công vẫn có thể thoát toàn bộ phần đang giữ. Vị thế cũ giữ cách chốt cũ.

Số dư nhận lại ký quỹ và PnL của từng phần ngay khi chốt. Lịch sử, thống kê ngày UTC, ngưỡng lỗ theo lịch sử và học từ kết quả dùng một lệnh tổng hợp vào lúc đóng hết, với giá thoát bình quân gia quyền. Xem [kiểm thử lịch sử](research/README.md) để chạy lại các mô hình độc lập.
