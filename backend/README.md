# Backend Smart Garden

```
Web (React)  ──HTTP/JSON──>  Backend (Python FastAPI)  ──MQTT──>  Mosquitto  <──MQTT──  ESP32
                                   │
                               PostgreSQL (lịch sử, lệnh, cảnh báo, cấu hình)
```

- API theo đúng [hợp đồng API](../API_CONTRACT.md) mà frontend đang gọi.
- Giao thức với ESP32: [PROTOCOL.md](../PROTOCOL.md).
- Firmware: [firmware/README.md](../firmware/README.md).

## 1. Chạy backend

### Cách nhanh: Docker

Cài Docker Desktop, rồi **ở thư mục gốc của repo**:

```sh
docker compose up -d --build
```

- API: `http://localhost:3000/api` (kiểm tra: `http://localhost:3000/api/health`)
- MQTT broker: cổng `1883` trên máy tính → ESP32 kết nối vào **IP LAN của máy tính**
- Tài khoản web mặc định: `nhom14` / `vuon14` (đổi bằng biến `ADMIN_PASSWORD` trước buổi demo)

### Không dùng Docker

Cần Python 3.11+, PostgreSQL 14+ và Mosquitto đã cài.

```sh
cd backend
python -m venv .venv && .venv\Scripts\activate      # Windows  (macOS/Linux: source .venv/bin/activate)
pip install -r requirements.txt
copy .env.example .env                               # sửa DATABASE_URL, mật khẩu...
uvicorn app.main:app --host 0.0.0.0 --port 3000
```

Bảng trong CSDL được tạo tự động lần chạy đầu.

## 2. Nối frontend

Ở thư mục gốc của repo, tạo `.env.local`:

```dotenv
VITE_DATA_MODE=api
VITE_API_BASE_URL=http://localhost:3000/api
```

Chạy `npm run dev`, mở **http://localhost:5173** (dùng `localhost`, không dùng `127.0.0.1`, để cookie đăng nhập hoạt động).

- Mở web từ điện thoại trong cùng Wi-Fi: đặt `VITE_API_BASE_URL=http://<IP-máy-tính>:3000/api`, thêm `http://<IP-máy-tính>:5173` vào `ALLOWED_ORIGINS` của backend rồi mở web bằng địa chỉ IP đó.
- Web trên Vercel (HTTPS) chỉ gọi được backend có **HTTPS công khai** (ví dụ qua Cloudflare Tunnel). Khi đó đặt `COOKIE_CROSS_SITE=true` và thêm domain Vercel vào `ALLOWED_ORIGINS`.

## 3. Thử khi chưa có board

Từ thư mục gốc của repo:

```sh
pip install -r tools/requirements.txt
python tools/sim_device.py --arm          # thiết bị giả lập, công tắc AUTO BẬT
python tools/e2e_check.py                 # chạy 24 bước kiểm tra API
```

Trong lúc giả lập chạy có thể gõ: `dry 2` (vùng 2 khô), `empty` (bình cạn), `fill`, `arm` / `disarm` (bật/tắt công tắc AUTO), `broken 3`, `fix 3`.

## 4. Kiểm tra trước buổi demo

Xem bảng "Kiểm thử chung trước buổi demo" trong [README chính](../README.md). Các mục đã chạy được với thiết bị giả lập: đăng nhập, số đo, lịch sử, tưới/dừng từ web, một bơm tại một thời điểm, cấu hình theo vùng, cạn nước, mất kết nối, cảnh báo và lịch sử cảnh báo. Cần thử lại trên board thật.

**Công tắc AUTO:** công tắc trên thiết bị (`armed`) chỉ bật/tắt tự tưới. Backend không từ chối tưới tay khi công tắc tắt; chỉ từ chối khi mất kết nối, bình cạn, cảm biến lỗi hoặc đang có bơm khác chạy. Xem `PROTOCOL.md`.
