# Firmware ESP32 Smart Garden

Firmware tự tưới theo ngưỡng, nhận lệnh từ web qua MQTT và giữ các khóa an toàn tại board. Giao thức với backend: [PROTOCOL.md](../PROTOCOL.md).

## 1. Nạp firmware

1. Arduino IDE → Board **ESP32 Dev Module**. Library Manager cài: **PubSubClient**, **ArduinoJson** (v7), **Adafruit AHTX0**, **Adafruit BMP280 Library**, **BH1750**.
2. Trong `smart_garden/`, sao chép `secrets.example.h` thành `secrets.h` rồi điền Wi-Fi và `MQTT_HOST` (IP Wi-Fi của laptop chạy backend, cùng mạng với board). File `secrets.h` đã được gitignore, **không commit mật khẩu Wi-Fi**.
3. Kiểm tra `smart_garden/config.h`: `DEVICE_ID` trùng backend.
4. Nạp, mở Serial Monitor 115200 để xem số đo và trạng thái.

### Nối thêm công tắc ARM

Một chân công tắc vào **GPIO23**, chân kia vào **GND** (không cần điện trở, firmware bật pull-up). Các chân khác giữ như sơ đồ đã nối ([docs/so-do-tong.png](../docs/so-do-tong.png)).

- Khởi động hoặc vừa cạn nước: **khóa tưới**. Gạt công tắc **TẮT rồi BẬT** để mở khóa (ARM).
- Gạt về TẮT bất cứ lúc nào: bơm dừng ngay và khóa tưới.

### Hiệu chuẩn (sửa trong `config.h`)

| Hằng số | Cách lấy |
|---|---|
| `SOIL_DRY_RAW` | Số thô khi cảm biến để ngoài không khí (đã đo ~3380/3280/3360) |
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

**Ngưỡng gợi ý ban đầu** (thang 0–100 sau khi hiệu chuẩn, chỉnh lại theo thực tế): cây ưa ẩm như húng quế, bạc hà, xà lách **40–50**; cây trung bình như trầu bà, cà chua **30–40**; cây chịu hạn như lưỡi hổ, xương rồng **15–25**. Cách đặt chắc nhất: tưới đẫm một chậu, theo dõi biểu đồ vài ngày, đặt ngưỡng ở mức lúc đất bắt đầu khô khi sờ tay.

Tưới từ xa: nút **Tưới ngay** trên web chạy đúng **một xung** của vùng đó; nút dừng luôn được ưu tiên. Board từ chối nếu chưa ARM, bình cạn, cảm biến lỗi hoặc đang có bơm khác chạy, và web hiện lý do.

Khi mất kết nối MQTT, board không thử kết nối lại trong lúc bơm đang chạy, để bộ đếm trên board luôn tắt bơm đúng hạn.
