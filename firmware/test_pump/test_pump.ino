/*
 * test_pump.ino — Thử bơm THẬT và công tắc AUTO bằng Serial. Không cần Wi-Fi, backend hay web.
 *
 * ⚠️ BƠM CHÌM: thả cả 3 bơm vào bình nước trước khi thử. Chạy khô sẽ hỏng bơm.
 *
 * Logic giống firmware chính (smart_garden.ino):
 *   - Công tắc AUTO (GPIO23 <-> GND): BẬT = cho phép tự tưới, TẮT = không tự tưới.
 *     Trạng thái lấy đúng vị trí công tắc, kể cả lúc khởi động.
 *   - Lệnh tay (b1/b2/b3) chạy được dù công tắc TẮT. Gạt TẮT chỉ dừng xung TỰ TƯỚI.
 *   - Cảm biến mực nước báo cạn (3 lần đọc liên tiếp): tắt bơm ngay, chặn mọi lần bơm.
 *   - Mỗi lần bật tối đa 3 giây (đếm bằng millis), chỉ 1 bơm chạy một lúc.
 *   - Tự tưới (giả lập đơn giản): gõ "a1" = xung TỰ TƯỚI vùng 1, chỉ chạy khi công tắc BẬT.
 *
 * Serial Monitor 115200, chọn "New Line". Gõ:
 *   b1 / b2 / b3 : bơm tay vùng 1/2/3 trong 3 giây   (b1 1 = 1 giây, 1..3)
 *   a1 / a2 / a3 : xung tự tưới vùng 1/2/3 (cần công tắc BẬT)
 *   x            : tắt bơm ngay
 *   ?            : in trạng thái
 * Thử xong nạp lại firmware chính (firmware/smart_garden).
 */

// ---- Chân và mức kích relay: giống firmware chính ----
const int RELAY_PINS[3]     = {25, 26, 27};
const int RELAY_ON_LEVEL[3] = {LOW, LOW, HIGH};   // 2 kênh kích thấp, GPIO27 kích cao
const int SOIL_PINS[3]      = {34, 35, 32};
const int AUTO_PIN      = 23;
const int WATER_S_PIN   = 33;
const int WATER_PWR_PIN = 19;
#define WATER_EMPTY_RAW 300
#define WATER_OK_RAW    450

const unsigned long DEBOUNCE_MS = 60;
const int MAX_PULSE_S = 3;

bool autoOn = false;
bool waterOk = true;
int waterRaw = 0, waterLowCount = 0, waterOkCount = 0;
int swStable = HIGH, swLastRead = HIGH;
unsigned long swChangedAt = 0, lastWaterMs = 0, lastPrintMs = 0;

int runningZone = -1;
bool pumpIsAuto = false;
unsigned long pumpStartMs = 0, pumpDurMs = 0;

void relayWrite(int z, bool on) { digitalWrite(RELAY_PINS[z], on ? RELAY_ON_LEVEL[z] : !RELAY_ON_LEVEL[z]); }
void allRelaysOff() { for (int z = 0; z < 3; z++) relayWrite(z, false); }

int readMedian5(int pin) {
  int v[5];
  for (int i = 0; i < 5; i++) { v[i] = analogRead(pin); delayMicroseconds(300); }
  for (int i = 1; i < 5; i++) { int k = v[i], j = i - 1; while (j >= 0 && v[j] > k) { v[j + 1] = v[j]; j--; } v[j + 1] = k; }
  return v[2];
}

void stopPump(const char *why) {
  if (runningZone < 0) return;
  allRelaysOff();
  Serial.printf("[bom] TAT vung %d (%s) sau %.1f s (%s)\n", runningZone + 1, pumpIsAuto ? "tu tuoi" : "tay",
                (millis() - pumpStartMs) / 1000.0f, why);
  runningZone = -1;
  pumpIsAuto = false;
}

void startPump(int z, int seconds, bool isAuto) {
  if (!waterOk) { Serial.println("[bom] TU CHOI: binh can nuoc"); return; }
  if (isAuto && !autoOn) { Serial.println("[bom] TU CHOI tu tuoi: cong tac AUTO dang TAT"); return; }
  if (runningZone >= 0) { Serial.println("[bom] TU CHOI: dang co bom khac chay"); return; }
  seconds = constrain(seconds, 1, MAX_PULSE_S);
  allRelaysOff();
  runningZone = z;
  pumpIsAuto = isAuto;
  pumpStartMs = millis();
  pumpDurMs = (unsigned long)seconds * 1000UL;
  relayWrite(z, true);
  Serial.printf("[bom] BAT vung %d (%s) trong %d s (chan GPIO%d)\n", z + 1, isAuto ? "tu tuoi" : "tay", seconds, RELAY_PINS[z]);
}

void pumpWatchdog() {
  if (runningZone < 0) return;
  if (!waterOk) { stopPump("binh can nuoc"); return; }
  if (pumpIsAuto && !autoOn) { stopPump("cong tac AUTO tat"); return; }
  if (millis() - pumpStartMs >= pumpDurMs) stopPump("het thoi gian");
}

void readWater() {
  digitalWrite(WATER_PWR_PIN, HIGH);
  delay(10);
  waterRaw = readMedian5(WATER_S_PIN);
  digitalWrite(WATER_PWR_PIN, LOW);
  if (waterRaw < WATER_EMPTY_RAW) { waterLowCount++; waterOkCount = 0; }
  else if (waterRaw > WATER_OK_RAW) { waterOkCount++; waterLowCount = 0; }
  else { waterLowCount = 0; waterOkCount = 0; }

  if (waterOk && waterLowCount >= 3) {
    waterOk = false;
    stopPump("binh can nuoc");
    Serial.println("[event] Binh can nuoc: da dung bom, chan moi lan bom");
  } else if (!waterOk && waterOkCount >= 3) {
    waterOk = true;
    Serial.println("[event] Binh da du nuoc: bom lai duoc");
  }
}

void checkAutoSwitch() {
  int r = digitalRead(AUTO_PIN);
  if (r != swLastRead) { swLastRead = r; swChangedAt = millis(); }
  if (millis() - swChangedAt < DEBOUNCE_MS || r == swStable) return;
  swStable = r;
  autoOn = (r == LOW);
  if (autoOn) Serial.println("[event] Cong tac BAT: cho phep tu tuoi");
  else {
    if (pumpIsAuto) stopPump("cong tac AUTO tat");
    Serial.println("[event] Cong tac TAT: khong tu tuoi, van bom tay duoc");
  }
}

void printStatus() {
  Serial.printf("[trang thai] AUTO:%s  nuoc %d(%s)  dat tho %d/%d/%d  bom:%s\n",
                autoOn ? "bat" : "tat", waterRaw, waterOk ? "ok" : "CAN",
                analogRead(SOIL_PINS[0]), analogRead(SOIL_PINS[1]), analogRead(SOIL_PINS[2]),
                runningZone >= 0 ? String("vung " + String(runningZone + 1)).c_str() : "tat");
}

void handleSerial() {
  if (!Serial.available()) return;
  String cmd = Serial.readStringUntil('\n');
  cmd.trim();
  if (cmd.length() >= 2 && (cmd[0] == 'b' || cmd[0] == 'a') && cmd[1] >= '1' && cmd[1] <= '3') {
    int secs = cmd.length() > 2 ? cmd.substring(2).toInt() : MAX_PULSE_S;
    startPump(cmd[1] - '1', secs > 0 ? secs : MAX_PULSE_S, cmd[0] == 'a');
  } else if (cmd == "x") {
    if (runningZone >= 0) stopPump("nguoi dung dung"); else Serial.println("[bom] khong co bom nao dang chay");
  } else if (cmd == "?") {
    printStatus();
  } else if (cmd.length()) {
    Serial.println("Lenh: b1 b2 b3 = bom tay (vd 'b1 1') | a1 a2 a3 = tu tuoi | x = dung | ? = trang thai");
  }
}

void setup() {
  // An toàn trước tiên: đặt mức TẮT trước và sau khi chuyển chân sang OUTPUT
  allRelaysOff();
  for (int z = 0; z < 3; z++) pinMode(RELAY_PINS[z], OUTPUT);
  allRelaysOff();
  pinMode(WATER_PWR_PIN, OUTPUT);
  digitalWrite(WATER_PWR_PIN, LOW);
  pinMode(AUTO_PIN, INPUT_PULLUP);

  Serial.begin(115200);
  delay(300);
  Serial.println("\n===== TEST BOM THAT (khong Wi-Fi) =====");
  Serial.println("!! Tha ca 3 bom vao binh nuoc truoc khi bom !!");
  analogReadResolution(12);
  analogSetAttenuation(ADC_11db);

  swStable = swLastRead = digitalRead(AUTO_PIN);
  autoOn = (swStable == LOW);   // lấy đúng vị trí công tắc lúc khởi động
  Serial.println(autoOn ? "[auto] cong tac BAT: cho phep tu tuoi" : "[auto] cong tac TAT: khong tu tuoi");

  readWater();
  waterOk = waterRaw >= WATER_EMPTY_RAW;
  Serial.println("Lenh: b1 b2 b3 = bom tay (vd 'b1 1') | a1 a2 a3 = tu tuoi | x = dung | ? = trang thai");
  printStatus();
}

void loop() {
  pumpWatchdog();
  checkAutoSwitch();
  if (millis() - lastWaterMs >= 2000) { lastWaterMs = millis(); readWater(); }
  if (millis() - lastPrintMs >= 5000) { lastPrintMs = millis(); printStatus(); }
  handleSerial();
  delay(5);
}
