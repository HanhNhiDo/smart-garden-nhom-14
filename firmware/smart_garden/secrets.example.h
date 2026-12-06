// Sao chép file này thành secrets.h (cùng thư mục) rồi điền thông tin thật.
// secrets.h đã nằm trong .gitignore nên không bị commit lên GitHub.
#pragma once

// Wi-Fi (ESP32 chỉ bắt được Wi-Fi 2.4 GHz)
#define WIFI_SSID     "TEN_WIFI"
#define WIFI_PASSWORD "MAT_KHAU_WIFI"

// ----- MQTT broker -----
// Cách 1 (khuyên dùng): broker trên cloud, ví dụ HiveMQ Cloud. Board chạy độc lập, chỉ cần Wi-Fi có Internet.
#define MQTT_HOST     "xxxxxxxx.s1.eu.hivemq.cloud"   // Cluster URL, không có "https://" hay cổng
#define MQTT_PORT     8883
#define MQTT_TLS      1
#define MQTT_USER     "ten-dang-nhap-cho-esp32"
#define MQTT_PASS     "mat-khau"

// Cách 2: broker Mosquitto trên laptop (docker compose). Board và laptop phải cùng mạng Wi-Fi.
// #define MQTT_HOST  "192.168.1.10"   // IP Wi-Fi của laptop (ipconfig)
// #define MQTT_PORT  1883
// #define MQTT_TLS   0
// #define MQTT_USER  ""
// #define MQTT_PASS  ""
