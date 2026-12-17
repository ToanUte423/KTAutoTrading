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
