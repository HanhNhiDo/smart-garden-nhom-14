# Hợp đồng tích hợp frontend Smart Garden

Repo đã triển khai các endpoint `/session` cho backend đăng nhập SQL Server. Các endpoint thiết bị và dữ liệu bên dưới là đề xuất để chốt với nhóm backend và firmware. Base URL cho dữ liệu lấy từ `VITE_API_BASE_URL`, ví dụ `http://localhost:3000/api`. Phản hồi có nội dung dùng JSON và thời gian ISO 8601 UTC. Vùng được định danh bằng số 1, 2, 3.

## GET /garden

```json
{
  "device": { "id": "SG-C3-014", "online": true, "armed": true, "waterOk": true, "lastSeen": "2026-12-06T07:00:00Z" },
  "environment": { "temperature": 28.4, "humidity": 72, "light": 68 },
  "zones": [
    { "id": 1, "name": "Vườn rau nhỏ", "plant": "Húng quế", "location": "Bệ cửa sổ", "moisture": 64, "threshold": 35, "mode": "auto", "pump": "idle", "lastWatered": "2026-12-06T06:30:00Z", "pulseSeconds": 3, "soakSeconds": 60, "maxPulses": 3 }
  ],
  "alerts": [
    { "id": "alert-001", "severity": "warning", "title": "Vùng 2 cần tưới", "description": "Chỉ số ẩm đất thấp hơn ngưỡng.", "timestamp": "2026-12-06T07:00:00Z", "acknowledged": false }
  ],
  "activities": [
    { "id": "event-001", "timestamp": "2026-12-06T06:30:00Z", "zoneId": 1, "message": "Hoàn tất một xung tưới · 3 giây", "status": "success" }
  ]
}
```

Trả đủ ba vùng; ví dụ rút gọn còn một vùng. `environment` cho phép giá trị null khi lỗi. `moisture` null khi cảm biến lỗi, `lastWatered` null nếu chưa tưới. `mode`: auto/manual. `pump`: idle/running, do thiết bị xác nhận. `severity`: info/warning/critical. `activities.status`: success/failed/info; `zoneId` null cho sự kiện hệ thống. Activities sắp mới nhất trước, tối đa 100. `lastSeen` là thời điểm nhận thiết bị gần nhất, không phải thời điểm request web.

## GET /readings

Query: `from`, `to` là ISO UTC; `zoneId` tùy chọn; `limit=360` là tổng số điểm tối đa trả về, chia hợp lý cho các vùng. Backend tổng hợp theo bucket cho khoảng dài, giữ cùng timestamp bucket giữa các vùng. Tổng hợp cần giữ lại khoảng trống cảm biến, không đổi null thành 0. Mỗi timestamp và zoneId là duy nhất.

```json
[
  { "timestamp": "2026-12-06T07:00:00Z", "zoneId": 1, "moisture": 64, "temperature": 28.4, "humidity": 72, "light": 68 }
]
```

Trả `[]` khi không có dữ liệu. Các chỉ số môi trường là dữ liệu dùng chung; lặp cùng giá trị cho cùng bucket. Khoảng truy vấn frontend tối đa 31 ngày. Backend cần giới hạn phạm vi và số điểm độc lập. CSV hiện tại xuất các điểm trả về, không phải toàn bộ bản ghi thô.

## POST /commands

```json
{ "zoneId": 1, "action": "water", "requestId": "uuid", "expiresAt": "2026-12-06T07:00:05Z" }
```

`action`: water (một xung theo cấu hình đã áp dụng) hoặc stop. Backend chống lặp bằng requestId, kiểm tra hết hạn, mực nước, cảm biến và một bơm (công tắc AUTO `armed` chỉ bật/tắt tự tưới, không chặn tưới tay) tại một thời điểm. Không xếp hàng tưới để chạy muộn khi người dùng không còn chờ. Stop phải được ưu tiên và vẫn cho phép khi không còn đủ điều kiện bắt đầu tưới.

HTTP 202 hoặc 200:

```json
{ "id": "cmd-001", "zoneId": 1, "action": "water", "status": "pending" }
```

## GET /commands/:id

```json
{ "id": "cmd-001", "zoneId": 1, "action": "water", "status": "running" }
```

Trạng thái: pending → running → completed hoặc failed. Stop có thể pending → completed. `message` là thông tin lỗi đọc được bằng tiếng Việt. Chỉ trả running/completed sau khi nhận xác nhận phù hợp từ thiết bị, không suy từ việc gửi MQTT/HTTP thành công. Khi hết hạn lệnh, trả failed. Frontend ngừng đợi nếu quá 15 giây và yêu cầu kiểm tra trạng thái; timeout không được xem là bơm đã dừng.

## PUT /zones/:id/config

```json
{ "name": "Góc xanh", "plant": "Trầu bà", "location": "Phòng khách", "threshold": 35, "mode": "manual", "pulseSeconds": 3, "soakSeconds": 60, "maxPulses": 3 }
```

Loại cây (plant) và vị trí (location) được lưu riêng cho từng vùng. Mỗi tên dài tối đa 40 ký tự. Vùng chưa khai báo vị trí có thể gửi location rỗng.

Ràng buộc bản mẫu: name 1–40 ký tự sau trim; threshold số nguyên 0–100; pulseSeconds số nguyên 1–3; soakSeconds số nguyên 60–600; maxPulses số nguyên 1–3. Backend kiểm tra giới hạn theo firmware thực tế. **Hợp đồng phiên bản này yêu cầu PUT trả thành công sau khi cấu hình đã được thiết bị xác nhận áp dụng**; GET /garden trả cấu hình đã áp dụng. Nếu đồng bộ bất đồng bộ, cần mở rộng hợp đồng và UI để hiển thị pending/applied/failed trước khi tích hợp.

Trả 204 hoặc JSON bất kỳ khi thành công. Trả lỗi khi chưa thể đồng bộ; không báo thành công cho cấu hình chỉ nằm ở máy chủ.

## POST /alerts/:id/acknowledge

Không cần body; trả 204 hoặc JSON. Chỉ ghi nhận đã xem, không xóa điều kiện cảnh báo và không đổi trạng thái thiết bị.

## Lỗi và kết nối

HTTP 400 dữ liệu sai, 404 không tồn tại, 409 xung đột/khóa an toàn, 503 thiết bị offline. Body `{ "message": "Lý do dễ hiểu" }`. CORS chỉ cho origin frontend phù hợp. Request frontend timeout 8 giây.

Frontend xác thực qua cookie phiên do backend cấp. `GET /session` trả 200 với `{ username, role }` khi còn phiên và 401 khi cần đăng nhập. `POST /session` nhận JSON gồm `username` và `password`, trả 200 với thông tin tài khoản cùng cookie HttpOnly khi thành công và 401 khi sai. `DELETE /session` thu hồi phiên và trả 204. Các API dữ liệu và điều khiển phải kiểm tra phiên và trả 401 khi hết hạn. Với hai origin khác nhau, backend phải cho phép credentials cho đúng origin frontend và bảo vệ các request ghi khỏi CSRF.

`POST /users` nhận JSON gồm `username` và `password` (ít nhất 8 ký tự). Backend kiểm tra phiên và quyền quản trị trước khi tạo tài khoản vai trò `member`, rồi trả 201. Mã 401 báo phiên không hợp lệ, 403 báo thiếu quyền, 400 báo dữ liệu sai và 409 báo trùng tên đăng nhập.

### Lịch sử cảnh báo

Mỗi lần phát sinh sự cố có id riêng. GET /garden trả cả cảnh báo đang xảy ra và lịch sử sự cố đã kết thúc, gồm timestamp (thời điểm phát sinh), resolvedAt (thời điểm kết thúc hoặc null) và acknowledged (người dùng đã đọc). Backend lưu các lần phát sinh và cập nhật resolvedAt khi điều kiện cảnh báo chấm dứt. Đánh dấu đã đọc chỉ thay đổi acknowledged.
