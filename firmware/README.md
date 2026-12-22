# Firmware ESP32 Smart Garden

Firmware tự tưới theo ngưỡng, nhận lệnh từ web qua MQTT và giữ các khóa an toàn tại board. Giao thức với backend: [PROTOCOL.md](../PROTOCOL.md).

## 0. Chọn broker MQTT

Board gửi dữ liệu và nhận lệnh qua một broker MQTT trên Internet, nên **board chạy độc lập**: chỉ cần bắt được Wi-Fi có Internet, laptop chạy backend ở mạng nào cũng được. Chọn **một** trong 3 cách trong `secrets.h`:

| Cách | Broker | Ưu | Nhược |
|---|---|---|---|
| 1 (đang dùng) | `broker.hivemq.com:1883` công cộng | Không cần đăng ký | **Ai biết `DEVICE_ID` cũng gửi được lệnh tưới**. Đặt `DEVICE_ID` ngẫu nhiên, khó đoán |
| 2 | HiveMQ Cloud, TLS 8883, có tài khoản | An toàn | Phải tạo tài khoản |
| 3 | Mosquitto trên laptop (`docker compose`) | Không cần Internet | Board và laptop phải cùng Wi-Fi |

`.env` của backend (thư mục gốc repo) phải dùng **cùng broker và cùng `DEVICE_ID`** với board. Cách 1:

```dotenv
DEVICE_ID=<giống secrets.h>
MQTT_HOST=broker.hivemq.com
MQTT_PORT=1883
```

**Cách 2 (HiveMQ Cloud):**
1. Đăng ký tại <https://console.hivemq.cloud> → **Create New Cluster** → gói **Serverless (Free)**.
2. Tab **Overview**: chép **Cluster URL** (dạng `abc123.s1.eu.hivemq.cloud`), cổng `8883`.
3. Tab **Access Management** → **Credentials** → tạo 2 tài khoản quyền **Publish and Subscribe**: `esp32-sg014` cho board (`secrets.h`), `backend` cho backend. Mật khẩu riêng, dài, ngẫu nhiên.
4. `.env` của backend thêm:

```dotenv
MQTT_HOST=abc123.s1.eu.hivemq.cloud
MQTT_PORT=8883
MQTT_TLS=true
MQTT_USERNAME=backend
MQTT_PASSWORD=...
```

Đổi `.env` xong chạy `docker compose up -d`.

## 1. Nạp firmware

1. Arduino IDE → Board **ESP32 Dev Module**. Library Manager cài: **PubSubClient**, **ArduinoJson** (v7), **Adafruit AHTX0**, **Adafruit BMP280 Library**, **BH1750**.
2. Trong `smart_garden/`, sao chép `secrets.example.h` thành `secrets.h` rồi điền Wi-Fi (2,4 GHz, có Internet) và thông tin broker ở mục 0. File `secrets.h` đã được gitignore, **không commit mật khẩu**.
3. Kiểm tra `smart_garden/config.h`: `DEVICE_ID` trùng backend.
4. Nạp, mở Serial Monitor 115200 để xem số đo và trạng thái.

### Nối công tắc AUTO

Một chân công tắc vào **GPIO23**, chân kia vào **GND** (không cần điện trở, firmware bật pull-up). Các chân khác giữ như sơ đồ đã nối ([docs/so-do-tong.png](../docs/so-do-tong.png)).

- Công tắc **BẬT**: board tự tưới theo ngưỡng. **TẮT**: không tự tưới (đang tự tưới thì dừng ngay), nhưng **tưới tay từ web vẫn chạy**.
- Trạng thái lấy đúng vị trí công tắc, kể cả lúc khởi động. Serial in `AUTO:bat` / `AUTO:tat`.
- Bình cạn: chặn mọi lần bơm (tay và tự động) để bơm chìm không chạy khô. Thêm nước là tưới lại được.
- Công tắc **không** chặn được tưới tay. Muốn chặn hẳn bơm: tắt nguồn SW1.

### Thử bơm không cần Wi-Fi

`test_pump/test_pump.ino`: nạp rồi gõ trên Serial Monitor (115200, New Line): `b1`/`b2`/`b3` bơm tay 3 giây, `a1`/`a2`/`a3` giả lập tự tưới (cần công tắc BẬT), `x` dừng, `?` trạng thái. **Thả bơm vào nước trước.** Thử xong nạp lại `smart_garden`.

### Hiệu chuẩn (sửa trong `config.h`)

| Hằng số | Cách lấy |
|---|---|
| `SOIL_DRY_RAW` | Số thô khi cảm biến để ngoài không khí (đã đo ~3370/3285/3340) |
| `SOIL_WET_RAW` | Nhúng cảm biến vào cốc nước tới vạch giới hạn, ghi số thô |
| `WATER_EMPTY_RAW` / `WATER_OK_RAW` | Số thô mực nước khi bình gần cạn / khi đủ nước. Firmware báo cạn khi 3 lần đọc liên tiếp dưới `EMPTY` |

Độ ẩm đất trên web = `(DRY − raw) × 100 / (DRY − WET)`, giới hạn 0–100.

## 2. Tưới tự động hoạt động thế nào

Mỗi vùng có cấu hình riêng (chỉnh trên web → **Chỉnh ngưỡng**). Board chỉ lưu cấu hình khi đã xác nhận, nên web luôn hiện đúng cấu hình đang chạy.

| Thông số | Ý nghĩa | Giới hạn |
|---|---|---|
| Ngưỡng tưới | Độ ẩm đất dưới ngưỡng thì tự tưới (chế độ Tự động) | 0–100 |
| Mỗi lần bật bơm | Thời gian một xung tưới | 1–3 giây |
| Chờ nước ngấm | Sau mỗi xung chờ rồi đo lại | 60–600 giây |
| Số lần tối đa mỗi lượt | Tưới tối đa bao nhiêu xung; vẫn khô thì báo lỗi và nghỉ 30 phút | 1–3 |

Tự tưới chỉ chạy khi công tắc AUTO **BẬT**, vùng ở chế độ **Tự động**, cảm biến hợp lệ và đủ nước. Sau mỗi xung (kể cả tưới tay) vùng đó chờ hết thời gian ngấm rồi mới xét tiếp. Mỗi lúc chỉ một bơm chạy; các vùng khô được tưới lần lượt.

**Ngưỡng gợi ý ban đầu** (thang 0–100 sau khi hiệu chuẩn, chỉnh lại theo thực tế): cây ưa ẩm như húng quế, bạc hà, xà lách **40–50**; cây trung bình như trầu bà, cà chua **30–40**; cây chịu hạn như lưỡi hổ, xương rồng **15–25**. Cách đặt chắc nhất: tưới đẫm một chậu, theo dõi biểu đồ vài ngày, đặt ngưỡng ở mức lúc đất bắt đầu khô khi sờ tay.

Tưới từ xa: nút **Tưới ngay** trên web chạy đúng **một xung** của vùng đó; nút dừng luôn được ưu tiên. Board từ chối nếu bình cạn, cảm biến lỗi hoặc đang có bơm khác chạy, và web hiện lý do.

Khi mất kết nối MQTT, board không thử kết nối lại trong lúc bơm đang chạy, để bộ đếm trên board luôn tắt bơm đúng hạn.
