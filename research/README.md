# Kiểm thử Futures USD-M

Chạy từ thư mục gốc với Python 3.11+, NumPy và pandas 2.2.

```sh
python research/download.py market-cache
python research/test_backtest.py
python research/backtest.py market-cache reports
```

Nguồn công khai [Binance Data Vision](https://data.binance.vision/) theo tháng. Nến 15 phút và Funding của BTCUSDT, ETHUSDT, SOLUSDT từ tháng 1/2021 và SUIUSDT từ tháng 6/2023 đến hết 2025. Kiểm tra tính liên tục trước khi chạy. Nến ngày mở lúc 00:00 UTC. Bù 5 ngày thiếu của SOL bằng tệp ngày Binance. Các khung lớn được ghép từ nến 15 phút đã đóng.

Dùng 1.000 USDT ban đầu, mỗi cặp một vị thế tối đa 50 USDT danh nghĩa cố định, không tái đầu tư. Mỗi chiều trừ 5 điểm cơ bản phí và 2 điểm trượt giá. Funding theo tỷ lệ lịch sử, lấy giá mở 15 phút gần mốc thay cho Mark Price. Lệnh mở đúng mốc không chịu Funding kỳ đó, lệnh đóng đúng mốc chịu Funding. Đây là mô phỏng quy mô cố định, chưa xử lý thanh lý hay giới hạn ký quỹ khi vốn giảm.

Mở ở giá mở nến kế tiếp, giữ 2, 4 hoặc 8 nến, không dùng SL/TP, bỏ qua tín hiệu khi đang có vị thế trên cùng cặp. Bỏ lệnh vượt ranh giới từng giai đoạn. Các quy tắc gồm EMA 8/24, động lượng 12 nến, phá đỉnh/đáy 20 nến, hồi giữa EMA 8 và 24, RSI trung bình đơn 14 nến với ngưỡng 30/70 và độ lệch chuẩn 20 nến với ngưỡng ±2. Phương án alignment xét lại mỗi 15 phút, tổng phiếu EMA trên 4 khung từ +3 mua, từ −3 bán, khung chưa đủ dữ liệu bỏ phiếu 0.

Chọn mức lãi ròng cao nhất giai đoạn 2021–2023 từng khung trong nhóm từ 100 lệnh nếu có. Chọn tiếp trên năm 2024 giữa các khung có ít nhất 100 lệnh. Năm 2025 chỉ để đánh giá. Kết quả từng cấu hình trong all.csv không được dùng để chọn lại. Không cộng số lệnh giữa các cấu hình. Không tự đổi chiến lược trên bot.

## Kết quả kiểm chứng năm 2025

75 cấu hình, 4 khung, 616.608 nến 15 phút. Mỗi cặp chỉ mở một lệnh cùng lúc. Không cộng các kịch bản với nhau. Chuẩn hóa về 50 USDT mỗi lệnh trên 1.000 USDT để các kịch bản 2025 có thể so sánh theo cùng quy mô. Đây là giá trị danh nghĩa, chưa nhân thêm hệ số đòn bẩy. Các mức lỗ vượt vốn nếu có trong bảng sàng lọc là phép cộng theo quy mô cố định, không thể dùng làm mô phỏng tài khoản thực.

| Khung | Quy tắc được chọn | Lệnh | Ròng | Sụt giảm tối đa theo giá 15 phút | Ròng nếu SL 2% |
|---|---|---:|---:|---:|---:|
|15m|Đồng thuận, giữ 8 nến|5181|−27,84%|28,12%|−26,38%|
|1h|Hồi giá, giữ 8 nến|2292|−23,90%|24,75%|−17,62%|
|4h|Hồi giá, giữ 8 nến|580|−8,59%|14,51%|−4,66%|
|1d|EMA 8/24, giữ 8 nến|180|+10,27%|8,56%|−5,34%|

Kịch bản dừng lỗ là kiểm tra độ nhạy sau khi chọn, dùng cùng danh sách lệnh, không tái nhập sớm. Giả định khớp tại ngưỡng hoặc giá mở nến 15 phút nếu nhảy qua ngưỡng. Không có mô hình độ sâu sổ lệnh. 66/180 lệnh ngày từng đi ngược ít nhất 9%. Chưa đủ bằng chứng để bật chiến lược đòn bẩy cao. Dữ liệu 2025 đã được xem, cần giai đoạn kiểm chứng mới nếu tinh chỉnh tiếp.

## Tệp kết quả

- all.csv gồm 75 cấu hình × 3 giai đoạn. by_frame.csv giữ cấu hình chọn bằng giai đoạn huấn luyện. holdout.csv tổng hợp 2025. leader trùng với 1d. multiframe là cấu hình tham chiếu đồng thuận giữ 4 nến 15 phút.
- equity.csv ghi tài sản tại giá mở mỗi 15 phút. marked_dd_pct tính tỷ lệ sụt giảm so với đỉnh tài sản. dd_pct tính sụt giảm số dư đã chốt chia vốn ban đầu.
- Nhật ký từng khung dùng UTC. side = 1 cho Long, −1 cho Short. net = gross − cost − funding, tính bằng USDT. adverse_pct là mức giá đi ngược lớn nhất, không phải tỷ lệ thanh lý. mae5 và mae9 đếm lệnh đi ngược ít nhất 5% và 9%. stop_net là PnL thay thế khi thêm SL 2%, stop_bar_utc là nến thoát trong kịch bản này.

## So sánh chốt lời từng phần

Chạy `python research/partial.py market-cache reports` sau backtest.py. Đối chiếu cùng lịch vào lệnh năm 2025, SL cách giá vào 2%, chốt hết tại +2% theo chiều thuận so với chốt 50% tại +2%, 30% tại +4%, giữ 20% còn lại. Sau TP1, mức dừng giữ 60% biên độ có lợi và cập nhật cho nến 15 phút kế tiếp. Khi cùng nến chạm cả dừng và mục tiêu thì ưu tiên dừng. Đến hạn đóng phần còn lại. Không tái nhập sớm. Các tệp tp_*.csv ghi single và staged theo USDT, exit là hạn cuối theo lịch. tp_summary.csv dùng phần trăm trên vốn ban đầu. Không cộng kịch bản multiframe với 15m.

Đây là thử nghiệm bổ sung sau khi xem 2025. Khác với bot dùng mức TP động theo tín hiệu, cập nhật trailing theo tick và có thể thoát khi đảo chiều. Không mô phỏng thanh lý theo Mark Price. Các kết quả chỉ dùng để nghiên cứu.
