# Giao thức ESP32 ↔ backend (MQTT)

ESP32 và backend đều là client của một broker MQTT: broker trên cloud (HiveMQ Cloud, TLS cổng 8883, có tài khoản) để board chạy độc lập với laptop, hoặc Mosquitto trong `docker compose` (cổng 1883, board và laptop cùng mạng).
Mọi topic bắt đầu bằng `sg/<deviceId>/`, ví dụ `sg/SG-014/telemetry`. Payload là JSON UTF-8.
Thời gian dùng **epoch milliseconds (UTC)**.

## Thiết bị → backend

| Topic | QoS / retain | Khi nào gửi | Nội dung |
|---|---|---|---|
| `online` | 1 / retain | Khi kết nối: `"1"`. Last Will: `"0"` | Báo thiết bị online/offline |
| `telemetry` | 0 | Mỗi `TELEMETRY_SEC` giây (mặc định 60) | Số đo |
| `state` | 1 / retain | Khi kết nối và ngay khi công tắc AUTO, nước, bơm hoặc cấu hình thay đổi | Trạng thái + cấu hình đang áp dụng |
| `cmd/ack` | 1 | Khi nhận, bắt đầu, xong hoặc từ chối lệnh | Phản hồi lệnh |
| `config/ack` | 1 | Sau khi áp dụng (hoặc từ chối) cấu hình | Xác nhận cấu hình |
| `event` | 1 | Sự kiện cho nhật ký: tưới xong, tự tưới, công tắc AUTO, cạn nước… | Nhật ký |

### telemetry
```json
{
  "ts": 1765005600000,
  "env": { "t": 28.9, "h": 58.8, "p": 1003.8, "lux": 300.8, "light": 62 },
  "zones": [
    { "id": 1, "moisture": 45, "raw": 2490 },
    { "id": 2, "moisture": null, "raw": 4095 },
    { "id": 3, "moisture": 60, "raw": 2210 }
  ],
  "water": { "raw": 750, "ok": true }
}
```
`moisture` là thang tương đối 0–100 (0 = khô như ngoài không khí, 100 = ngập nước), `null` khi cảm biến lỗi.
`light` là thang tương đối 0–100 quy đổi từ lux. Giá trị môi trường lỗi gửi `null`.

### state
```json
{
  "ts": 1765005600000,
  "armed": true,
  "waterOk": true,
  "pumps": [ { "id": 1, "running": false }, { "id": 2, "running": false }, { "id": 3, "running": false } ],
  "config": [
    { "id": 1, "threshold": 35, "mode": "auto", "pulseSeconds": 3, "soakSeconds": 60, "maxPulses": 3 }
  ],
  "fw": "1.0.0"
}
```
`armed` = công tắc AUTO đang **BẬT** (cho phép tự tưới). Tên trường giữ như cũ để web không phải đổi kiểu dữ liệu.

### cmd/ack
```json
{ "id": "c0a8…", "status": "completed", "seconds": 3.0 }
```
`status`: `running` (bơm đã bật), `completed` (đã tắt bơm / đã dừng), `failed` (từ chối hoặc lỗi; `message` ghi lý do tiếng Việt).
`seconds` (tuỳ chọn) là thời gian bơm chạy thật, để web ghi "dừng sớm" khi bị dừng giữa chừng.

### config/ack
```json
{ "reqId": "9f1e…", "ok": true, "config": { "id": 2, "threshold": 40, "mode": "auto", "pulseSeconds": 2, "soakSeconds": 120, "maxPulses": 3 } }
```
Khi `ok` là `false` thì có thêm `message`.

### event
```json
{ "ts": 1765005600000, "zoneId": 1, "status": "success", "message": "Tự động tưới 3 giây (lần 1/3)" }
```
`zoneId` là `null` cho sự kiện hệ thống. `status`: `success`, `failed`, `info`.
Thiết bị **không** gửi `event` cho lệnh từ web (backend tự ghi nhật ký từ `cmd/ack`), chỉ gửi cho việc board tự làm: tự tưới, gạt công tắc AUTO, cạn/đủ nước.

## Backend → thiết bị

| Topic | QoS / retain | Nội dung |
|---|---|---|
| `cmd` | 1 / không retain | Lệnh tưới hoặc dừng |
| `config/set` | 1 / không retain | Cấu hình tưới của một vùng |

### cmd
```json
{ "id": "c0a8…", "zoneId": 1, "action": "water", "expiresAt": 1765005605000 }
```
- `water`: chạy **một xung** dài `pulseSeconds` của vùng đó. Thiết bị kiểm tra nước, cảm biến và chỉ một bơm. **Không** phụ thuộc công tắc AUTO.
- `stop`: tắt bơm vùng đó ngay, huỷ lượt tự tưới đang chờ. Luôn được thực hiện.
- Thiết bị bỏ qua lệnh có `expiresAt` đã qua (nếu đồng hồ đã đồng bộ NTP).

### config/set
```json
{ "reqId": "9f1e…", "zoneId": 2, "threshold": 40, "mode": "auto", "pulseSeconds": 2, "soakSeconds": 120, "maxPulses": 3 }
```
Giới hạn: `threshold` 0–100, `pulseSeconds` 1–3, `soakSeconds` 60–600, `maxPulses` 1–3. Thiết bị lưu vào bộ nhớ flash (NVS) rồi gửi `config/ack`.

## Quy tắc an toàn tại thiết bị

1. Khởi động: cả 3 relay tắt. Lệnh cũ không chạy lại.
2. Công tắc **AUTO** nối giữa **GPIO23** và **GND** chỉ bật/tắt **tự tưới**. Trạng thái lấy đúng vị trí công tắc,
   kể cả lúc khởi động (không cần gạt lại). Gạt về TẮT: dừng xung tự tưới đang chạy, board không tự tưới nữa.
   Lệnh tưới tay từ web vẫn chạy dù công tắc TẮT.
3. Bình cạn: dừng mọi bơm và từ chối mọi lần bơm (tay và tự động) để bơm chìm không chạy khô. Đủ nước lại là tưới được.
4. Mỗi lần bật bơm tối đa `pulseSeconds` (≤ 3 giây), đếm bằng đồng hồ trên board nên vẫn tắt đúng hạn khi mất Wi-Fi.
5. Chỉ một bơm chạy tại một thời điểm.
6. Tự tưới (chế độ auto) chạy tại board, không cần mạng.
7. **Công tắc AUTO chỉ bật/tắt bằng tay trên thiết bị.** Không có lệnh MQTT hay API web để đổi nó;
   `armed` chỉ đi một chiều thiết bị → backend → web để hiển thị. Lệnh dừng luôn được thực hiện.
   Công tắc không còn là nút dừng khẩn cấp cho lệnh tay: muốn chặn hẳn bơm thì tắt nguồn (SW1).
