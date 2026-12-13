// Sao chép file này thành secrets.h (cùng thư mục) rồi điền thông tin thật.
// secrets.h đã nằm trong .gitignore nên không bị commit lên GitHub.
#pragma once

// Wi-Fi (ESP32 chỉ bắt được Wi-Fi 2.4 GHz)
#define WIFI_SSID     "TEN_WIFI"
#define WIFI_PASSWORD "MAT_KHAU_WIFI"

// Mã thiết bị, cũng là tên topic MQTT. Phải trùng DEVICE_ID của backend.
// Dùng broker công cộng thì đặt chuỗi ngẫu nhiên, khó đoán.
#define DEVICE_ID     "SG-014-doi-chuoi-nay"

// ----- MQTT broker: chỉ để MỘT cách không bị comment -----
// Cách 1: broker công cộng, không cần tài khoản. Board chạy độc lập, chỉ cần Wi-Fi có Internet.
//   Ai cũng xem và gửi được tin trên broker công cộng: DEVICE_ID khó đoán; muốn chặn hẳn bơm thì tắt nguồn.
//   Backend phải dùng cùng DEVICE_ID và broker.
#define MQTT_HOST     "broker.hivemq.com"
#define MQTT_PORT     1883
#define MQTT_TLS      0
#define MQTT_USER     ""
#define MQTT_PASS     ""

// Cách 2: HiveMQ Cloud có tài khoản (an toàn hơn), xem firmware/README.md mục 0.
// #define MQTT_HOST  "xxxxxxxx.s1.eu.hivemq.cloud"
// #define MQTT_PORT  8883
// #define MQTT_TLS   1
// #define MQTT_USER  "esp32-sg014"
// #define MQTT_PASS  "mat-khau"

// Cách 3: Mosquitto trên laptop (docker compose). Board và laptop phải cùng mạng Wi-Fi.
// #define MQTT_HOST  "192.168.1.10"   // IP Wi-Fi của laptop (ipconfig)
// #define MQTT_PORT  1883
// #define MQTT_TLS   0
// (không cần MQTT_USER / MQTT_PASS: mặc định để trống)
