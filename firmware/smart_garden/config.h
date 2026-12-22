// ===== Cấu hình riêng của từng nhóm: sửa file này trước khi nạp =====
#pragma once

// Wi-Fi, IP broker và tài khoản MQTT nằm trong secrets.h (không đưa lên Git).
// Lần đầu: sao chép secrets.example.h thành secrets.h rồi điền.
#include "secrets.h"

// Địa chỉ broker MQTT (MQTT_HOST, MQTT_PORT, MQTT_TLS, tài khoản) nằm trong secrets.h.
#ifndef MQTT_PORT
#define MQTT_PORT     1883
#endif
#ifndef MQTT_TLS
#define MQTT_TLS      0
#endif
// Broker không cần tài khoản (công cộng, Mosquitto trên laptop) thì bỏ trống.
#ifndef MQTT_USER
#define MQTT_USER     ""
#endif
#ifndef MQTT_PASS
#define MQTT_PASS     ""
#endif

// Mã thiết bị, cũng là tiền tố topic MQTT (sg/<DEVICE_ID>/...). Phải trùng DEVICE_ID của backend.
// Dùng broker công cộng thì đặt DEVICE_ID ngẫu nhiên, khó đoán trong secrets.h.
#ifndef DEVICE_ID
#define DEVICE_ID     "SG-014"
#endif

// Chu kỳ gửi số đo lên backend (giây). README của FE đề xuất ~300; demo nên để 60.
#define TELEMETRY_SEC 30

// ----- Hiệu chuẩn cảm biến độ ẩm đất (số thô ADC 0..4095) -----
// DRY: cảm biến để ngoài không khí (đo 13/12/2026: 3353–3380 / 3280–3295 / 3328–3343)
// WET: số ƯỚC LƯỢNG cho Capacitive Soil v1.2 cấp 3,3V (thường 1300–1600 khi nhúng nước tới vạch).
//      Nên đo lại: nhúng tới vạch giới hạn trên thân, đọc cột "tho" trên Serial, điền vào đây.
static const int SOIL_DRY_RAW[3] = {3370, 3290, 3340};
static const int SOIL_WET_RAW[3] = {1450, 1450, 1450};
// Ngoài khoảng này coi là cảm biến lỗi / rời dây
#define SOIL_RAW_MIN_VALID 300
#define SOIL_RAW_MAX_VALID 3900

// ----- Hiệu chuẩn cảm biến mực nước S + − (số thô, càng ngập càng lớn) -----
// Dưới EMPTY -> báo cạn, khóa bơm. Trên OK -> báo đủ nước. Ở giữa giữ trạng thái cũ.
#define WATER_EMPTY_RAW 300
#define WATER_OK_RAW    450

// ----- Cấu hình tưới đặt sẵn cho từng vùng (dùng khi board chưa lưu cấu hình nào) -----
// Sau khi chỉnh trên web, board lưu cấu hình mới vào flash (NVS) và dùng giá trị đó thay cho giá trị dưới đây.
// Muốn quay về giá trị đặt sẵn: Arduino IDE -> Tools -> Erase All Flash Before Sketch Upload: Enabled, rồi nạp lại.
// Ngưỡng theo thang 0–100 (sau hiệu chuẩn): vùng 1 húng quế (ưa ẩm), vùng 2 trầu bà (trung bình), vùng 3 lưỡi hổ (chịu hạn).
static const uint8_t  PRESET_THRESHOLD[3] = {45, 35, 20};
static const bool     PRESET_AUTO[3]      = {true, true, true};   // true = tự tưới theo ngưỡng
static const uint8_t  PRESET_PULSE_S[3]   = {3, 3, 3};            // 1..3 giây mỗi lần bật bơm
static const uint16_t PRESET_SOAK_S[3]    = {120, 120, 120};      // 60..600 giây chờ nước ngấm
static const uint8_t  PRESET_MAX_PULSES[3]= {3, 3, 3};            // 1..3 lần mỗi lượt
