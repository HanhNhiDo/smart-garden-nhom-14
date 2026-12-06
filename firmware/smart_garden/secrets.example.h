// Sao chép file này thành secrets.h (cùng thư mục) rồi điền thông tin thật.
// secrets.h đã nằm trong .gitignore nên không bị commit lên GitHub.
#pragma once

// Wi-Fi (ESP32 chỉ bắt được Wi-Fi 2.4 GHz)
#define WIFI_SSID     "TEN_WIFI"
#define WIFI_PASSWORD "MAT_KHAU_WIFI"

// Để trống nếu Mosquitto cho phép ẩn danh
#define MQTT_USER     ""
#define MQTT_PASS     ""
