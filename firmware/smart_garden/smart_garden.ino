/*
 * smart_garden.ino — Firmware Smart Garden (ESP32 DevKit V1)
 *
 * - Đọc 3 cảm biến đất, mực nước, AHT20 + BMP280, BH1750
 * - Tự tưới theo ngưỡng riêng từng vùng: xung tưới -> chờ ngấm -> đo lại (tối đa maxPulses lần/lượt)
 * - Nhận lệnh tưới / dừng và cấu hình từ backend qua MQTT (xem PROTOCOL.md)
 * - Công tắc AUTO (GPIO23): BẬT = cho phép tự tưới, TẮT = không tự tưới (lệnh tưới tay vẫn chạy).
 *   Trạng thái lấy đúng vị trí công tắc, kể cả lúc khởi động.
 * - An toàn: cạn nước là dừng mọi bơm và từ chối mọi lần bơm, mỗi lần bật bơm tối đa vài giây
 *   (đếm trên board), chỉ 1 bơm chạy, lệnh cũ không chạy lại sau khi khởi động
 *
 * Thư viện (Library Manager): PubSubClient (Nick O'Leary), ArduinoJson (Benoit Blanchon, v7),
 *   Adafruit AHTX0, Adafruit BMP280 Library, BH1750 (Christopher Laws)
 * Board: "ESP32 Dev Module". Serial Monitor 115200.
 */

#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include <Preferences.h>
#include <Wire.h>
#include <Adafruit_AHTX0.h>
#include <Adafruit_BMP280.h>
#include <BH1750.h>
#include <sys/time.h>
#include <math.h>
#include "config.h"
#include "ca_cert.h"

#define FW_VERSION "1.1.0"  // 1.1.0: công tắc GPIO23 thành công tắc AUTO

// ---------------- Chân ----------------
const int SOIL_PINS[3]   = {34, 35, 32};  // Đọc độ ẩm đất vùng 1, 2, 3
const int WATER_S_PIN    = 33;  // Đọc tín hiệu mực nước
const int WATER_PWR_PIN  = 19;  // Cấp điện cho cảm biến mực nước (chống ăn mòn điện cực)
const int RELAY_PINS[3]  = {25, 26, 27};  // Điều khiển 3 relay (vùng 1, 2, 3)
// Mức điện áp làm relay ĐÓNG (bơm chạy): 2 kênh kích thấp, 1 kênh (GPIO27) kích cao
const int RELAY_ON_LEVEL[3] = {LOW, LOW, HIGH};
// Công tắc AUTO (tên cũ: ARM): một đầu vào GPIO23, đầu kia vào GND. Gạt BẬT = chân xuống LOW = cho phép tự tưới.
const int ARM_PIN = 23; 

// ---------------- Thời gian ----------------
const unsigned long SOIL_READ_MS   = 2000;  // Chu kỳ đọc độ ẩm đất 
const unsigned long WATER_READ_MS  = 2000;  // Chu kỳ kiểm tra mực nước
const unsigned long ENV_READ_MS    = 10000;  // Chu kỳ đọc nhiệt độ, độ ẩm, áp suất, ánh sáng
const unsigned long AUTO_COOLDOWN_MS = 30UL * 60UL * 1000UL;  // nghỉ sau khi tưới tối đa mà đất vẫn khô
const unsigned long ARM_DEBOUNCE_MS = 60;  // Thời gian chống dội khi đọc công tắc AUTO (GPIO23)

// ---------------- Kiểu dữ liệu ----------------
struct ZoneCfg {
  uint8_t threshold;     // 0..100 - Độ ẩm đất ngưỡng để tự tưới
  bool autoMode;         // Vùng có tham gia tự tưới hay không  
  uint8_t pulseSeconds;  // 1..3 - Thời gian bật bơm mỗi xung tưới
  uint16_t soakSeconds;  // 60..600 - Thời gian chờ ngấm sau mỗi xung tưới
  uint8_t maxPulses;     // 1..3 - Số xung tưới tối đa mỗi lượt tự động (sau đó nghỉ 30 phút)
};

struct ZoneState {
  int raw = 0;
  int moisture = -1;                 // -1 = cảm biến lỗi
  unsigned long nextAutoAt = 0;      // millis() sớm nhất được tự tưới tiếp (đang chờ ngấm / nghỉ)
  uint8_t roundPulses = 0;           // số xung đã tưới trong lượt tự động hiện tại
};

ZoneCfg cfg[3];
ZoneState zs[3];

// Bơm đang chạy
int runningZone = -1;
unsigned long pumpStartMs = 0, pumpDurMs = 0;
bool pumpIsAuto = false;
String pumpCmdId = "";

bool armed = false;   // = công tắc AUTO đang BẬT: cho phép tự tưới. Gửi lên backend trong state.armed
bool waterOk = true;
int waterRaw = 0;
int waterLowCount = 0, waterOkCount = 0;

float envT = NAN, envH = NAN, envP = NAN, envLux = NAN;

// Công tắc AUTO (chống dội)
int armStable = HIGH, armLastRead = HIGH;
unsigned long armChangedAt = 0;

// ---------------- Thư viện ----------------
#if MQTT_TLS
WiFiClientSecure netClient;   // MQTT qua TLS (broker cloud, cổng 8883)
#else
WiFiClient netClient;         // MQTT thường (broker trong mạng LAN, cổng 1883)
#endif
PubSubClient mqtt(netClient);
Preferences prefs;
Adafruit_AHTX0 aht;
Adafruit_BMP280 bmp;
BH1750 lightMeter;
bool ahtOk = false, bmpOk = false, bhOk = false;

String topicBase = String("sg/") + DEVICE_ID + "/";
unsigned long lastSoilMs = 0, lastWaterMs = 0, lastEnvMs = 0, lastTelemetryMs = 0, lastMqttTryMs = 0, lastPrintMs = 0;
bool stateDirty = true;

// ========================================================= tiện ích

// Kiểm tra board đã có giờ để gửi dữ liệu hoặc kết nối TLS.
bool timeSynced() { return time(nullptr) > 1700000000; }

// Lấy thời gian theo mili giây để gắn vào bản tin.
uint64_t epochMs() {
  struct timeval tv;
  gettimeofday(&tv, nullptr);
  return (uint64_t)tv.tv_sec * 1000ULL + tv.tv_usec / 1000;
}

// Điều khiển relay theo mức kích của từng vùng.
void relayWrite(int z, bool on) {
  digitalWrite(RELAY_PINS[z], on ? RELAY_ON_LEVEL[z] : !RELAY_ON_LEVEL[z]);
}

// Tắt toàn bộ relay khi cần đưa bơm về trạng thái an toàn.
void allRelaysOff() {
  for (int z = 0; z < 3; z++) relayWrite(z, false);
}

// Đóng gói và gửi JSON lên topic MQTT của thiết bị.
bool publishJson(const char *sub, JsonDocument &doc, bool retain = false) {
  if (!mqtt.connected()) return false;
  String out;
  serializeJson(doc, out);
  return mqtt.publish((topicBase + sub).c_str(), out.c_str(), retain);
}

// Báo sự kiện để backend ghi nhật ký.
void sendEvent(int zone, const char *status, const String &message) {
  Serial.printf("[event] vung %d %s: %s\n", zone, status, message.c_str());
  JsonDocument doc;
  doc["ts"] = timeSynced() ? epochMs() : 0;
  if (zone >= 1) doc["zoneId"] = zone; else doc["zoneId"] = nullptr;
  doc["status"] = status;
  doc["message"] = message;
  publishJson("event", doc);
}

// Báo tiến độ hoặc kết quả lệnh tưới về backend.
void sendCmdAck(const String &id, const char *status, const String &message = "", float seconds = -1) {
  if (id.length() == 0) return;
  Serial.printf("[ack] %s %s %s\n", id.c_str(), status, message.c_str());
  JsonDocument doc;
  doc["id"] = id;
  doc["status"] = status;
  if (message.length()) doc["message"] = message;
  if (seconds >= 0) doc["seconds"] = roundf(seconds * 10) / 10.0f;
  publishJson("cmd/ack", doc);
}

// Đóng gói cấu hình một vùng cho bản tin MQTT.
void cfgToJson(int z, JsonObject o) {
  o["id"] = z + 1;
  o["threshold"] = cfg[z].threshold;
  o["mode"] = cfg[z].autoMode ? "auto" : "manual";
  o["pulseSeconds"] = cfg[z].pulseSeconds;
  o["soakSeconds"] = cfg[z].soakSeconds;
  o["maxPulses"] = cfg[z].maxPulses;
}

// Đồng bộ công tắc AUTO, mực nước, bơm và cấu hình lên backend.
void sendState() {
  JsonDocument doc;
  doc["ts"] = timeSynced() ? epochMs() : 0;
  doc["armed"] = armed;
  doc["waterOk"] = waterOk;
  JsonArray pumps = doc["pumps"].to<JsonArray>();
  for (int z = 0; z < 3; z++) {
    JsonObject p = pumps.add<JsonObject>();
    p["id"] = z + 1;
    p["running"] = (runningZone == z);
  }
  JsonArray c = doc["config"].to<JsonArray>();
  for (int z = 0; z < 3; z++) cfgToJson(z, c.add<JsonObject>());
  doc["fw"] = FW_VERSION;
  if (publishJson("state", doc, true)) stateDirty = false;
}

// ===================================================== cấu hình (NVS)

// Kiểm tra thông số tưới trước khi áp dụng lên board.
bool validCfg(int threshold, const char *mode, int pulse, int soak, int maxP) {
  return threshold >= 0 && threshold <= 100 && mode &&
         (strcmp(mode, "auto") == 0 || strcmp(mode, "manual") == 0) &&
         pulse >= 1 && pulse <= 3 && soak >= 60 && soak <= 600 && maxP >= 1 && maxP <= 3;
}

// Nạp cấu hình đã lưu hoặc dùng mặc định khi chưa có dữ liệu.
void loadConfig() {
  prefs.begin("sg", true);
  for (int z = 0; z < 3; z++) {
    ZoneCfg def = {PRESET_THRESHOLD[z], PRESET_AUTO[z], PRESET_PULSE_S[z], PRESET_SOAK_S[z], PRESET_MAX_PULSES[z]};
    String key = "z" + String(z + 1);
    if (prefs.getBytesLength(key.c_str()) == sizeof(ZoneCfg)) {
      prefs.getBytes(key.c_str(), &cfg[z], sizeof(ZoneCfg));
      if (!validCfg(cfg[z].threshold, cfg[z].autoMode ? "auto" : "manual", cfg[z].pulseSeconds,
                    cfg[z].soakSeconds, cfg[z].maxPulses)) cfg[z] = def;
    } else {
      cfg[z] = def;
    }
  }
  prefs.end();
}

// Lưu cấu hình vùng vào flash để dùng lại sau khi khởi động.
void saveConfig(int z) {
  prefs.begin("sg", false);
  String key = "z" + String(z + 1);
  prefs.putBytes(key.c_str(), &cfg[z], sizeof(ZoneCfg));
  prefs.end();
}

// ========================================================= cảm biến

// Lọc nhiễu ADC bằng trung vị của năm lần đọc.
int readMedian5(int pin) {
  int v[5];
  for (int i = 0; i < 5; i++) { v[i] = analogRead(pin); delayMicroseconds(300); }
  for (int i = 1; i < 5; i++) { int k = v[i], j = i - 1; while (j >= 0 && v[j] > k) { v[j + 1] = v[j]; j--; } v[j + 1] = k; }
  return v[2];
}

// Đo độ ẩm từng vùng và chuẩn hóa về thang 0–100.
void readSoil() {
  for (int z = 0; z < 3; z++) {
    int raw = readMedian5(SOIL_PINS[z]);
    zs[z].raw = raw;
    if (raw < SOIL_RAW_MIN_VALID || raw > SOIL_RAW_MAX_VALID) {
      zs[z].moisture = -1;
      continue;
    }
    long span = (long)SOIL_DRY_RAW[z] - SOIL_WET_RAW[z];
    long m = span > 0 ? ((long)SOIL_DRY_RAW[z] - raw) * 100L / span : 0;
    zs[z].moisture = constrain(m, 0, 100);
  }
}

void stopPump(const char *why, bool aborted);

// Đọc mực nước và cập nhật điều kiện chặn bơm khi cạn.
void readWater() {
  digitalWrite(WATER_PWR_PIN, HIGH);   // chỉ cấp điện lúc đo để chống ăn mòn
  delay(10);
  waterRaw = readMedian5(WATER_S_PIN);
  digitalWrite(WATER_PWR_PIN, LOW);

  if (waterRaw < WATER_EMPTY_RAW) { waterLowCount++; waterOkCount = 0; }
  else if (waterRaw > WATER_OK_RAW) { waterOkCount++; waterLowCount = 0; }
  else { waterLowCount = 0; waterOkCount = 0; }

  if (waterOk && waterLowCount >= 3) {
    waterOk = false;
    if (runningZone >= 0) stopPump("Bình cạn nước", true);
    sendEvent(0, "failed", "Bình cạn nước: đã dừng bơm, chặn mọi lần tưới");
    stateDirty = true;
  } else if (!waterOk && waterOkCount >= 3) {
    waterOk = true;
    sendEvent(0, "info", "Bình đã đủ nước: tưới lại được");
    stateDirty = true;
  }
}

float luxToRelative(float lux) {
  if (isnan(lux) || lux <= 0) return isnan(lux) ? NAN : 0;
  float r = log10f(lux + 1.0f) / log10f(10001.0f) * 100.0f;  // thang log: 300 lx ≈ 62, 10000 lx = 100
  return r > 100 ? 100 : r;
}

// Đọc nhiệt độ, độ ẩm không khí, áp suất và ánh sáng.
void readEnv() {
  if (ahtOk) {
    sensors_event_t hum, temp;
    if (aht.getEvent(&hum, &temp)) { envT = temp.temperature; envH = hum.relative_humidity; }
    else { envT = NAN; envH = NAN; }
  }
  if (bmpOk) {
    float p = bmp.readPressure() / 100.0f;
    envP = (p > 800 && p < 1100) ? p : NAN;
  }
  if (bhOk) {
    float lx = lightMeter.readLightLevel();
    envLux = lx >= 0 ? lx : NAN;
  }
}

// Đưa số đo hợp lệ hoặc giá trị null vào bản tin.
void setOrNull(JsonObject o, const char *key, float v, int decimals) {
  if (isnan(v)) o[key] = nullptr;
  else { float p = powf(10, decimals); o[key] = roundf(v * p) / p; }
}

// Gửi số đo cảm biến định kỳ để cập nhật web và lịch sử.
void sendTelemetry() {
  JsonDocument doc;
  doc["ts"] = timeSynced() ? epochMs() : 0;
  JsonObject env = doc["env"].to<JsonObject>();
  setOrNull(env, "t", envT, 1);
  setOrNull(env, "h", envH, 1);
  setOrNull(env, "p", envP, 1);
  setOrNull(env, "lux", envLux, 1);
  setOrNull(env, "light", luxToRelative(envLux), 0);
  JsonArray zones = doc["zones"].to<JsonArray>();
  for (int z = 0; z < 3; z++) {
    JsonObject o = zones.add<JsonObject>();
    o["id"] = z + 1;
    if (zs[z].moisture < 0) o["moisture"] = nullptr; else o["moisture"] = zs[z].moisture;
    o["raw"] = zs[z].raw;
  }
  JsonObject w = doc["water"].to<JsonObject>();
  w["raw"] = waterRaw;
  w["ok"] = waterOk;
  publishJson("telemetry", doc);
}

// In số đo ra Serial mỗi 5 giây, kể cả khi chưa có Wi-Fi/MQTT (dùng để hiệu chuẩn)
// In nhanh trạng thái cảm biến và kết nối lên Serial Monitor.
void printStatus() {
  Serial.printf("[do] dat %d/%d/%d (tho %d/%d/%d)  nuoc %d(%s)  T=%.1f H=%.1f lux=%.0f  %s  wifi:%s gio:%s mqtt:%s\n",
                zs[0].moisture, zs[1].moisture, zs[2].moisture, zs[0].raw, zs[1].raw, zs[2].raw,
                waterRaw, waterOk ? "ok" : "CAN", envT, envH, envLux, armed ? "AUTO:bat" : "AUTO:tat",
                WiFi.status() == WL_CONNECTED ? "ok" : "--", timeSynced() ? "ok" : "--",
                mqtt.connected() ? "ok" : "--");
}

// ========================================================= bơm

// Bật bơm đã chọn và ghi mốc để giới hạn thời gian tưới.
void startPump(int z, int seconds, const String &cmdId, bool isAuto) {
  allRelaysOff();
  runningZone = z;
  pumpStartMs = millis();
  pumpDurMs = (unsigned long)seconds * 1000UL;
  pumpIsAuto = isAuto;
  pumpCmdId = cmdId;
  relayWrite(z, true);
  Serial.printf("[bom] BAT vung %d trong %d s (%s)\n", z + 1, seconds, isAuto ? "tu dong" : "lenh");
  stateDirty = true;
  sendCmdAck(cmdId, "running");
}

// aborted = bị ngắt vì mất điều kiện (cạn nước, tắt công tắc AUTO) chứ không phải hết giờ / bị dừng
// Tắt bơm, cập nhật trạng thái và báo kết quả tưới.
void stopPump(const char *why, bool aborted) {
  if (runningZone < 0) return;
  int z = runningZone;
  allRelaysOff();
  float secs = (millis() - pumpStartMs) / 1000.0f;
  if (secs > pumpDurMs / 1000.0f) secs = pumpDurMs / 1000.0f;
  runningZone = -1;
  Serial.printf("[bom] TAT vung %d sau %.1f s (%s)\n", z + 1, secs, why);
  if (pumpCmdId.length()) {
    if (aborted) sendCmdAck(pumpCmdId, "failed", String("Bơm dừng giữa chừng: ") + why, secs);
    else sendCmdAck(pumpCmdId, "completed", "", secs);
  }
  if (pumpIsAuto) {
    if (aborted) sendEvent(z + 1, "failed", String("Tự tưới bị dừng: ") + why);
    else sendEvent(z + 1, "success", String("Tự động tưới ") + String(secs, 1) + " giây (lần " +
                   zs[z].roundPulses + "/" + cfg[z].maxPulses + ")");
  }
  // Sau mỗi xung (tay hoặc tự động) chờ nước ngấm rồi mới xét tự tưới tiếp
  zs[z].nextAutoAt = millis() + (unsigned long)cfg[z].soakSeconds * 1000UL;
  pumpCmdId = "";
  pumpIsAuto = false;
  stateDirty = true;
}

// Dừng bơm khi hết thời gian hoặc điều kiện an toàn thay đổi.
void pumpWatchdog() {
  if (runningZone < 0) return;
  if (!waterOk) { stopPump("Bình cạn nước", true); return; }
  if (pumpIsAuto && !armed) { stopPump("công tắc AUTO tắt", true); return; }  // lệnh tưới tay không bị công tắc ngắt
  if (millis() - pumpStartMs >= pumpDurMs) stopPump("hết thời gian xung", false);
}

// ========================================================= tự tưới

// Chọn vùng đủ điều kiện tự tưới và áp dụng thời gian chờ ngấm.
void autoWater() {
  if (runningZone >= 0 || !armed || !waterOk) return;
  static int rr = 0;  // xoay vòng để vùng nào cũng có lượt
  for (int k = 0; k < 3; k++) {
    int z = (rr + k) % 3;
    if (!cfg[z].autoMode || zs[z].moisture < 0) continue;
    if ((long)(millis() - zs[z].nextAutoAt) < 0) continue;  // đang chờ ngấm / đang nghỉ
    if (zs[z].moisture >= cfg[z].threshold) { zs[z].roundPulses = 0; continue; }
    if (zs[z].roundPulses >= cfg[z].maxPulses) {
      sendEvent(z + 1, "failed", String("Đã tưới tối đa ") + cfg[z].maxPulses +
                " lần nhưng đất vẫn khô (" + zs[z].moisture + "/100). Tạm nghỉ 30 phút, kiểm tra ống và bơm.");
      zs[z].roundPulses = 0;
      zs[z].nextAutoAt = millis() + AUTO_COOLDOWN_MS;
      continue;
    }
    zs[z].roundPulses++;
    rr = (z + 1) % 3;
    startPump(z, cfg[z].pulseSeconds, "", true);
    return;
  }
}

// ============================================================ công tắc AUTO

// Trạng thái tự tưới luôn bằng vị trí thật của công tắc (đã chống dội).
// Đọc công tắc AUTO và cập nhật quyền tự tưới.
void checkArmSwitch() {
  int r = digitalRead(ARM_PIN);
  if (r != armLastRead) { armLastRead = r; armChangedAt = millis(); }
  if (millis() - armChangedAt < ARM_DEBOUNCE_MS || r == armStable) return;
  armStable = r;
  armed = (r == LOW);
  if (armed) {     // vừa gạt sang BẬT
    for (int z = 0; z < 3; z++) zs[z].roundPulses = 0;
    sendEvent(0, "info", "Công tắc BẬT: cho phép tự tưới");
  } else {         // gạt về TẮT: dừng xung tự tưới đang chạy, lệnh tưới tay chạy tiếp
    if (runningZone >= 0 && pumpIsAuto) stopPump("công tắc AUTO tắt", true);
    sendEvent(0, "info", "Công tắc TẮT: không tự tưới, vẫn tưới tay được");
  }
  stateDirty = true;
}

// ============================================================ MQTT

// Kiểm tra lệnh tưới hoặc dừng nhận từ backend trước khi xử lý.
void handleCommand(JsonDocument &doc) {
  String id = doc["id"] | "";
  int zone = doc["zoneId"] | 0;
  String action = doc["action"] | "";
  uint64_t expiresAt = doc["expiresAt"] | (uint64_t)0;
  if (id.length() == 0) return;
  if (zone < 1 || zone > 3 || (action != "water" && action != "stop")) {
    sendCmdAck(id, "failed", "Lệnh không hợp lệ.");
    return;
  }
  int z = zone - 1;
  if (action == "stop") {  // luôn thực hiện, kể cả khi đã hết hạn
    if (runningZone == z) stopPump("người dùng dừng", false);
    zs[z].roundPulses = 0;
    zs[z].nextAutoAt = millis() + (unsigned long)cfg[z].soakSeconds * 1000UL;
    sendCmdAck(id, "completed");
    return;
  }
  if (timeSynced() && expiresAt > 0 && epochMs() > expiresAt) { sendCmdAck(id, "failed", "Lệnh đã hết hạn."); return; }
  if (!waterOk) { sendCmdAck(id, "failed", "Bình đã cạn nước."); return; }
  // Không kiểm tra công tắc AUTO: tưới tay luôn được khi đủ nước.
  if (zs[z].moisture < 0) { sendCmdAck(id, "failed", "Cảm biến vùng này lỗi."); return; }
  if (runningZone >= 0) { sendCmdAck(id, "failed", "Đang có bơm khác chạy."); return; }
  startPump(z, cfg[z].pulseSeconds, id, false);
}

// Kiểm tra, lưu và xác nhận cấu hình tưới mới.
void handleConfig(JsonDocument &doc) {
  String reqId = doc["reqId"] | "";
  int zone = doc["zoneId"] | 0;
  int threshold = doc["threshold"] | -1;
  const char *mode = doc["mode"] | "";
  int pulse = doc["pulseSeconds"] | 0, soak = doc["soakSeconds"] | 0, maxP = doc["maxPulses"] | 0;
  JsonDocument ack;
  ack["reqId"] = reqId;
  if (zone < 1 || zone > 3 || !validCfg(threshold, mode, pulse, soak, maxP)) {
    ack["ok"] = false;
    ack["message"] = "Cấu hình vượt giới hạn của thiết bị.";
    publishJson("config/ack", ack);
    return;
  }
  int z = zone - 1;
  cfg[z].threshold = threshold;
  cfg[z].autoMode = strcmp(mode, "auto") == 0;
  cfg[z].pulseSeconds = pulse;
  cfg[z].soakSeconds = soak;
  cfg[z].maxPulses = maxP;
  zs[z].roundPulses = 0;
  saveConfig(z);
  ack["ok"] = true;
  cfgToJson(z, ack["config"].to<JsonObject>());
  publishJson("config/ack", ack);
  Serial.printf("[cfg] vung %d: nguong %d, %s, xung %ds, ngam %ds, toi da %d\n", zone, threshold, mode, pulse, soak, maxP);
  stateDirty = true;
}

// Giải mã bản tin MQTT và chuyển tới hàm xử lý lệnh hoặc cấu hình.
void onMqttMessage(char *topic, byte *payload, unsigned int len) {
  String t(topic);
  JsonDocument doc;
  if (deserializeJson(doc, payload, len)) return;
  if (t == topicBase + "cmd") handleCommand(doc);
  else if (t == topicBase + "config/set") handleConfig(doc);
}

// Khôi phục kết nối MQTT khi Wi-Fi sẵn sàng và bơm đang rảnh.
void ensureConnections() {
  if (WiFi.status() != WL_CONNECTED) return;  // WiFi tự kết nối lại (setAutoReconnect)
  if (mqtt.connected()) return;
  // mqtt.connect() chặn vòng lặp vài giây nếu không tới được broker: không thử khi bơm đang chạy
  // để pumpWatchdog() luôn tắt bơm đúng hạn.
  if (runningZone >= 0) return;
#if MQTT_TLS
  // TLS cần giờ đúng để kiểm tra hạn chứng chỉ: chờ đồng bộ NTP xong mới kết nối
  if (!timeSynced()) return;
#endif
  if (millis() - lastMqttTryMs < 5000) return;
  lastMqttTryMs = millis();
  String clientId = String(DEVICE_ID) + "-" + String((uint32_t)ESP.getEfuseMac(), HEX);
  String willTopic = topicBase + "online";
  const char *user = strlen(MQTT_USER) ? MQTT_USER : nullptr;
  const char *pass = strlen(MQTT_PASS) ? MQTT_PASS : nullptr;
  Serial.printf("[mqtt] ket noi %s:%d%s ...\n", MQTT_HOST, MQTT_PORT, MQTT_TLS ? " (TLS)" : "");
  if (mqtt.connect(clientId.c_str(), user, pass, willTopic.c_str(), 1, true, "0")) {
    Serial.println("[mqtt] da ket noi");
    mqtt.publish(willTopic.c_str(), "1", true);
    mqtt.subscribe((topicBase + "cmd").c_str(), 1);
    mqtt.subscribe((topicBase + "config/set").c_str(), 1);
    stateDirty = true;
    lastTelemetryMs = 0;  // gửi số đo ngay
  } else {
    // -2: không kết nối được (sai host/cổng, mạng không ra Internet, lỗi TLS); 4: sai tài khoản; 5: không có quyền
    Serial.printf("[mqtt] loi %d, thu lai sau 5 s\n", mqtt.state());
#if MQTT_TLS
    char err[100];
    if (netClient.lastError(err, sizeof(err)) != 0) Serial.printf("[mqtt] TLS: %s\n", err);
#endif
  }
}

// ======================================================= setup / loop

// Đưa relay về trạng thái an toàn rồi khởi tạo cảm biến, Wi-Fi và MQTT.
void setup() {
  // An toàn trước tiên: tắt hết relay
  for (int z = 0; z < 3; z++) { pinMode(RELAY_PINS[z], OUTPUT); relayWrite(z, false); }
  pinMode(WATER_PWR_PIN, OUTPUT);
  digitalWrite(WATER_PWR_PIN, LOW);
  pinMode(ARM_PIN, INPUT_PULLUP);

  Serial.begin(115200);
  delay(200);
  Serial.printf("\n===== SMART GARDEN %s (%s) =====\n", FW_VERSION, DEVICE_ID);

  analogReadResolution(12);
  analogSetAttenuation(ADC_11db);

  // Lấy đúng vị trí công tắc lúc khởi động
  armStable = armLastRead = digitalRead(ARM_PIN);
  armed = (armStable == LOW);
  Serial.println(armed ? "[auto] cong tac BAT: cho phep tu tuoi" : "[auto] cong tac TAT: khong tu tuoi");

  loadConfig();

  Wire.begin(21, 22);
  ahtOk = aht.begin(&Wire);
  bmpOk = bmp.begin(0x77) || bmp.begin(0x76);  // module ghép AHT20+BMP280: 0x77, GY-BMP280 rời: 0x76
  bhOk = lightMeter.begin(BH1750::CONTINUOUS_HIGH_RES_MODE, 0x23, &Wire);
  Serial.printf("[cam bien] AHT20 %s, BMP280 %s, BH1750 %s\n", ahtOk ? "OK" : "LOI", bmpOk ? "OK" : "LOI", bhOk ? "OK" : "LOI");

  readSoil();
  readWater();
  readEnv();
  // Lần đọc đầu tiên quyết định ngay trạng thái nước
  waterOk = waterRaw >= WATER_EMPTY_RAW;

  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  configTime(0, 0, "pool.ntp.org", "time.google.com");

#if MQTT_TLS
  netClient.setCACert(MQTT_CA_CERT);
  netClient.setHandshakeTimeout(10);  // giây: không treo vòng lặp quá lâu khi mạng chập chờn
#endif
  mqtt.setServer(MQTT_HOST, MQTT_PORT);
  mqtt.setCallback(onMqttMessage);
  mqtt.setBufferSize(1024);
  mqtt.setKeepAlive(30);
  mqtt.setSocketTimeout(3);
}

// Luân phiên kiểm tra an toàn bơm, cảm biến, MQTT và tự tưới.
void loop() {
  unsigned long now = millis();

  // 1. An toàn bơm: luôn chạy, không phụ thuộc mạng
  pumpWatchdog();
  checkArmSwitch();

  // 2. Đọc cảm biến
  if (now - lastWaterMs >= WATER_READ_MS) { lastWaterMs = now; readWater(); }
  if (now - lastSoilMs >= SOIL_READ_MS && runningZone < 0) { lastSoilMs = now; readSoil(); }
  if (now - lastEnvMs >= ENV_READ_MS) { lastEnvMs = now; readEnv(); }
  if (now - lastPrintMs >= 5000) { lastPrintMs = now; printStatus(); }

  // 3. Tự tưới tại board
  autoWater();

  // 4. Mạng
  ensureConnections();
  if (mqtt.connected()) {
    mqtt.loop();
    if (stateDirty) sendState();
    if (lastTelemetryMs == 0 || now - lastTelemetryMs >= (unsigned long)TELEMETRY_SEC * 1000UL) {
      lastTelemetryMs = now ? now : 1;
      sendTelemetry();
    }
  }
  delay(5);
}
