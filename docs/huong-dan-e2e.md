# Hướng dẫn chạy Smart Garden từ đầu đến cuối

Làm lần lượt từng giai đoạn. Mỗi giai đoạn có mục **✅ Đạt khi**. Chỉ chuyển sang giai đoạn sau khi đã đạt, vì lỗi ở giai đoạn trước sẽ làm giai đoạn sau khó tìm nguyên nhân.

| Giai đoạn | Việc | Cần board? |
|---|---|---|
| 1 | Chạy backend + web trên laptop với thiết bị giả lập | Không |
| 2 | Nạp firmware, ESP32 kết nối backend | Có, chỉ cắm USB |
| 3 | Hiệu chuẩn cảm biến | Có |
| 4 | Nối công tắc ARM | Có |
| 5 | Chuyển sang nguồn 5V thật | Có |
| 6 | Kiểm thử toàn bộ trên board thật | Có |
| 7 | Vận hành lâu dài và điều khiển từ xa | Có |

Sơ đồ nối dây: [so-do-tong.png](./so-do-tong.png). Giao thức: [PROTOCOL.md](../PROTOCOL.md).

---

## Giai đoạn 0. Chuẩn bị

**Phần mềm trên laptop**
- Docker Desktop (chạy PostgreSQL, Mosquitto, backend).
- Python: trên Windows dùng lệnh `py` (launcher chọn bản mới nhất). Lệnh `python` có thể trỏ vào bản cũ.
- Node.js 22 (để chạy web trên máy).
- Arduino IDE 2: Boards Manager cài **esp32 by Espressif Systems**. Library Manager cài **PubSubClient**, **ArduinoJson** (v7), **Adafruit AHTX0**, **Adafruit BMP280 Library**, **BH1750**.

**Dụng cụ**
- Đồng hồ vạn năng.
- Công tắc gạt (2 chân, hoặc 3 chân) và 2 đoạn dây.
- Adapter **5V ≥ 3A** jack DC, cầu chì T2A (theo sơ đồ).
- Cốc nước, bình chứa nước, chậu đất.

**Lấy code** (khi nhánh chưa được merge vào `main`):

```sh
git clone https://github.com/HanhNhiDo/smart-garden-nhom-14
cd smart-garden-nhom-14
git checkout backend-firmware
```

Mọi lệnh dưới đây chạy từ thư mục gốc của repo.

---

## Giai đoạn 1. Backend + web với thiết bị giả lập

**1.1. Đặt mật khẩu web trước lần chạy đầu tiên.** Tạo file `.env` ở thư mục gốc (đã được gitignore):

```dotenv
ADMIN_USERNAME=nhom14
ADMIN_PASSWORD=dat-mat-khau-moi
DEVICE_ID=SG-014
```

> Tài khoản chỉ được tạo **ở lần chạy đầu tiên**. Đổi `ADMIN_PASSWORD` sau đó sẽ không có tác dụng, trừ khi xóa sạch CSDL bằng `docker compose down -v` (mất toàn bộ lịch sử).

**1.2. Chạy backend.** Mở Docker Desktop, đợi biểu tượng chuyển xanh, rồi:

```sh
docker compose up -d --build
docker compose ps                 # db, mqtt, backend đều "running"
```

Mở <http://localhost:3000/api/health>. Kết quả đúng: `"ok": true, "mqtt": true`. `deviceOnline` lúc này là `false` vì chưa có thiết bị.

Xem log khi cần: `docker compose logs -f backend`.

**1.3. Chạy thiết bị giả lập và bài kiểm tra.**

```sh
py -m pip install -r tools/requirements.txt
py tools/sim_device.py --arm        # cửa sổ 1, để nguyên
py tools/e2e_check.py --password dat-mat-khau-moi   # cửa sổ 2
```

**1.4. Mở web nối vào backend.** Tạo `.env.local` ở thư mục gốc:

```dotenv
VITE_DATA_MODE=api
VITE_API_BASE_URL=http://localhost:3000/api
```

```sh
npm ci
npm run dev
```

Mở **http://localhost:5173** (không dùng `127.0.0.1`), đăng nhập. Thử **Tưới ngay** một vùng. Trong cửa sổ giả lập gõ `dry 2`, `empty`, `fill`, `arm` để xem web đổi theo.

**1.5.** Tắt thiết bị giả lập (Ctrl+C) trước khi sang giai đoạn 2, vì nó dùng cùng `DEVICE_ID` với board thật.

✅ **Đạt khi:** `e2e_check.py` in toàn bộ `PASS`, web hiện số đo của thiết bị giả lập, tưới/dừng chạy được.

---

## Giai đoạn 2. Nạp firmware và kết nối backend

Ở giai đoạn này board vẫn cắm USB laptop như lúc thử cảm biến. Chưa cần chạy bơm.

**2.1. Thông tin Wi-Fi.** Trong `firmware/smart_garden/`, sao chép `secrets.example.h` thành `secrets.h` rồi điền Wi-Fi. ESP32 **chỉ bắt được Wi-Fi 2.4 GHz** và phải cùng mạng với laptop.

**2.2. Địa chỉ backend.** Trên laptop chạy `ipconfig`, lấy **IPv4 của mục "Wireless LAN adapter Wi-Fi"** (bỏ qua các mục VirtualBox, WSL, vEthernet). Điền vào `secrets.h`:

```c
#define MQTT_HOST "192.168.x.y"
```

IP có thể đổi khi đổi mạng hoặc khởi động lại router. Muốn cố định thì đặt "DHCP reservation" cho laptop trong trang quản trị router.

**2.3. Tường lửa: thường không cần làm gì.** Broker chạy trong Docker, và lần đầu cài Docker Desktop, Windows đã hỏi cho phép `Docker Desktop Backend` (đã bấm Allow). Rule đó chỉ áp dụng cho đúng loại mạng (Public/Private) được chọn lúc bấm Allow, nên **để nguyên loại mạng** của Wi-Fi, đừng đổi. Chỉ khi board báo `mqtt:--` mà mọi thứ khác đúng thì mới kiểm tra: PowerShell chạy `Get-NetFirewallRule -DisplayName "Docker Desktop Backend" | Select Profile, Action`.

> Broker nằm trên laptop nên board phải tới được IP nội bộ của laptop, tức là **cùng một mạng Wi-Fi**. Mạng trường/công ty thường chặn các thiết bị gọi nhau trực tiếp, nên dùng Wi-Fi nhà hoặc hotspot điện thoại. Nếu muốn board và laptop ở hai mạng khác nhau, phải chuyển broker lên cloud (cần thêm TLS và tài khoản MQTT).

**2.4. Nạp.** Arduino IDE → Board **ESP32 Dev Module** → chọn cổng COM → Upload. Mở Serial Monitor **115200**. Cứ 5 giây board in một dòng:

```
[do] dat 45/38/60 (tho 2490/2700/2210)  nuoc 750(ok)  T=28.9 H=58.8 lux=301  khoa  wifi:ok mqtt:ok
```

| Thấy gì | Nguyên nhân thường gặp |
|---|---|
| `wifi:--` mãi | Sai tên/mật khẩu, hoặc Wi-Fi 5 GHz |
| `wifi:ok mqtt:--`, dòng `[mqtt] loi -2` | Sai `MQTT_HOST`, laptop và board khác mạng Wi-Fi, Docker chưa chạy, tường lửa (mục 2.3) |
| `[cam bien] ... LOI` | Dây I2C (SDA 21, SCL 22) hoặc sai địa chỉ cảm biến |

**2.5.** Mở lại <http://localhost:3000/api/health>, và tải lại web.

✅ **Đạt khi:** `deviceOnline: true`. Web hiện nhiệt độ, độ ẩm, ánh sáng, độ ẩm đất thật. Thẻ trạng thái báo **Tưới đang khóa** (đúng, vì chưa có công tắc).

---

## Giai đoạn 3. Hiệu chuẩn cảm biến

Dùng cột `tho` (số thô) trên Serial Monitor. Sau khi sửa `config.h`, nạp lại.

**3.1. Đối chiếu vùng.** Dán nhãn 1, 2, 3 lên từng cảm biến đất và ống bơm. Nhúng riêng cảm biến 1 vào nước: chỉ số thô **thứ nhất** phải giảm. Làm tương tự với 2 và 3. Nếu lệch, đổi dây AOUT cho đúng (vùng 1 → GPIO34, vùng 2 → GPIO35, vùng 3 → GPIO32).

**3.2. Cảm biến đất.** Với mỗi cảm biến:
- Để ngoài không khí, đợi 30 giây, ghi số thô → `SOIL_DRY_RAW`.
- Nhúng vào cốc nước **tới vạch giới hạn trên thân** (không ngâm phần mạch), ghi số thô → `SOIL_WET_RAW`.

```c
static const int SOIL_DRY_RAW[3] = {3380, 3280, 3360};
static const int SOIL_WET_RAW[3] = {1450, 1450, 1450};   // thay bằng số đo được
```

Sau khi nạp lại, cắm cảm biến vào đất vừa tưới: độ ẩm hiển thị nên ở khoảng 60–90. Đất khô để lâu: khoảng 10–30.

**3.3. Cảm biến mực nước.** Gắn cố định cảm biến trong bình sao cho **đầu dưới của dải đo nằm ở mức "gần cạn"**.
- Bình cạn (nước dưới đầu dưới dải đo): ghi số thô. Số đã thử trước đây khoảng 55–116.
- Bình đủ nước: ghi số thô. Số đã thử trước đây khoảng 830–990.
- Đặt `WATER_EMPTY_RAW` cao hơn số lúc cạn một khoảng, `WATER_OK_RAW` cao hơn `WATER_EMPTY_RAW` để có vùng đệm. Mặc định 300 / 450 hợp với số đã đo.

Board chỉ báo cạn khi **3 lần đọc liên tiếp** (khoảng 6 giây) dưới `WATER_EMPTY_RAW`, để tránh báo nhầm khi nước gợn sóng.

**3.4. Ngưỡng tưới đặt sẵn** (cuối `config.h`): mặc định 45 / 35 / 20 cho húng quế / trầu bà / lưỡi hổ, chế độ tự động. Sửa nếu trồng cây khác. Các giá trị này chỉ dùng **khi board chưa lưu cấu hình nào**. Sau khi chỉnh trên web, board dùng giá trị đã lưu trong flash.

✅ **Đạt khi:** đúng cảm biến ứng với đúng vùng, độ ẩm khô/ướt hợp lý, rút cảm biến mực nước khỏi nước thì Serial chuyển `nuoc ...(CAN)` sau khoảng 6 giây và web báo **Bình cạn nước**.

---

## Giai đoạn 4. Nối công tắc ARM

**Rút hết nguồn** (USB và adapter) trước khi nối.

| Loại công tắc | Nối |
|---|---|
| 2 chân | Một chân → **GPIO23**, chân kia → **GND** |
| 3 chân | **Chân giữa** → GPIO23, **một chân bên** → GND, chân còn lại để trống |

Không cần điện trở (firmware bật điện trở kéo lên trong chip). Dán nhãn **TẮT / BẬT** cạnh công tắc. Đặt ở chỗ dễ với tay, xa chỗ nước có thể bắn vào.

Thử:
1. Gạt **TẮT**, cấp nguồn. Serial: `khoa`.
2. Gạt **BẬT**. Serial: `[event] ... Đã mở khóa tưới (ARM)` và `ARMED`. Web hết báo khóa.
3. Gạt **TẮT**. Serial: `Đã khóa tưới bằng công tắc ARM`.
4. Để **BẬT** rồi khởi động lại board (nút EN). Board phải vẫn `khoa` và in `cong tac dang BAT: gat TAT roi BAT lai`. Gạt tắt rồi bật thì mở khóa.

Không lắp được công tắc ngay thì dùng tạm một dây jumper: cắm GPIO23 vào GND là BẬT, rút ra là TẮT.

✅ **Đạt khi:** cả 4 bước đúng như trên.

---

## Giai đoạn 5. Chuyển sang nguồn 5V thật

Theo sơ đồ: adapter 5V ≥ 3A → jack J_DC → cầu chì F1 T2A → công tắc nguồn SW1 → đường **+5V** (cấp cho COM các relay, VCC các module relay, tụ C_BULK). Jumper **J_PWR** nối đường +5V vào chân **VIN** của ESP32.

### 5.1. Kiểm tra khi chưa cấp điện

- [ ] Đo adapter riêng (chưa cắm vào mạch): **4,9–5,3 V**, cực **tâm dương**.
- [ ] Đồng hồ thang Ω giữa +5V và GND trên mạch: **không được gần 0 Ω** (lúc đầu có thể thấp rồi tăng dần do tụ đang nạp, như vậy là bình thường).
- [ ] Tụ C_BULK đúng cực: vạch trên vỏ tụ (cực âm) về GND.
- [ ] Diode ở mỗi bơm: **vạch về dây +** của bơm.
- [ ] Mọi GND (adapter, relay, cảm biến, ESP32) nối chung.

### 5.2. Quy tắc cấp nguồn cho ESP32

**Không cắm USB vào ESP32 khi đang cắm jumper J_PWR.** Hai nguồn 5V nối vào nhau có thể làm hỏng cổng USB laptop hoặc board.

| Chế độ | J_PWR | USB laptop | Dùng khi |
|---|---|---|---|
| Phát triển | **Rút** | Cắm (nạp code, xem Serial) | Đang thử, cần xem log |
| Chạy thật | **Cắm** | Rút | Demo, chạy hằng ngày |

Ở chế độ phát triển, ESP32 lấy điện từ USB, relay và bơm lấy điện từ adapter. GND vẫn chung qua mạch nên tín hiệu điều khiển relay vẫn đúng.

### 5.3. Bật lần đầu

1. Công tắc ARM **TẮT**. Đặt cả 3 bơm **trong bình nước** (bơm chạy khô sẽ nhanh hỏng), đầu ống hướng vào chậu hoặc cốc.
2. Chế độ phát triển (rút J_PWR, cắm USB). Bật SW1.
3. Lúc khởi động **không relay nào được đóng** (không nghe tiếng tách, không đèn relay sáng).
4. Đo đường +5V: khoảng 5 V.

### 5.4. Thử từng bơm từ web

Gạt ARM **BẬT**. Trên web bấm **Tưới ngay** lần lượt vùng 1, 2, 3:
- Đúng bơm của vùng đó chạy khoảng 3 giây rồi tắt.
- Web chuyển **Đang tưới**, rồi nhật ký ghi "Đã tưới trong 3 giây".
- Trong lúc bơm chạy, đường +5V **không xuống dưới 4,75 V**.

| Hiện tượng | Xử lý |
|---|---|
| Serial in lại `===== SMART GARDEN` ngay khi bơm bật (ESP32 khởi động lại vì sụt áp) | Dây nguồn ngắn và to hơn, tụ C_BULK đặt sát relay, kiểm tra adapter đủ 3A |
| Cảm biến đất nhảy số mạnh khi bơm chạy | Kiểm tra tụ CBB và diode hàn sát chân bơm. Firmware đã không đọc đất khi bơm đang chạy |
| Relay không nhả, bơm không tắt | **Tắt SW1 ngay**, kiểm tra dây IN của relay và mức kích (relay 2 kênh kích mức thấp, relay 1 kênh kích mức cao) |

### 5.5. Chuyển sang chạy thật

Tắt SW1 → rút USB → cắm J_PWR → bật SW1. Board tự kết nối Wi-Fi/MQTT, web hiện online sau vài giây. Board luôn khởi động ở trạng thái khóa, gạt ARM tắt rồi bật để cho phép tưới.

✅ **Đạt khi:** chạy bằng adapter, không cắm USB, tưới từ web được cả 3 vùng, không bị khởi động lại.

---

## Giai đoạn 6. Kiểm thử toàn bộ trên board thật

Ghi kết quả thực tế (thời gian, ảnh chụp) để đưa vào báo cáo.

| # | Thử | Cách làm | Kết quả đúng |
|---|---|---|---|
| 1 | Số đo khớp | So Serial (chế độ phát triển) với web | Cùng giá trị, giờ Việt Nam đúng |
| 2 | Lịch sử | Để chạy ≥ 1 giờ, mở trang Lịch sử, xuất CSV | Có đường biểu đồ theo từng vùng |
| 3 | Tưới từ xa | Tưới ngay vùng 1 | Chỉ bơm 1 chạy, web nhận xác nhận trong khoảng 5 giây |
| 4 | Một bơm một lúc | Tưới vùng 1, ngay sau đó tưới vùng 2 | Web báo đang tưới vùng khác, bơm 2 không chạy |
| 5 | Dừng | Bấm dừng khi bơm đang chạy | Bơm tắt ngay, nhật ký ghi "dừng sớm" |
| 6 | Chỉnh ngưỡng | Đổi ngưỡng vùng 2, tải lại trang, rồi bấm nút EN trên board | Web và board (`[cfg] vung 2`) giữ ngưỡng mới, 2 vùng còn lại giữ nguyên |
| 7 | Tự tưới | Vùng 1 chế độ Tự động, rút cảm biến 1 ra để khô, ARM | Bơm 1 chạy 3 giây, chờ 120 giây, lặp tối đa 3 lần rồi báo lỗi và nghỉ 30 phút. Cắm cảm biến vào đất ẩm thì ngừng tưới |
| 8 | Cạn nước | Nhấc cảm biến mực nước khỏi nước | Khoảng 6 giây sau: báo cạn, khóa tưới, web cảnh báo. Thêm nước + gạt ARM tắt/bật thì tưới lại được, cảnh báo cũ vẫn còn trong lịch sử |
| 9 | Khóa giữa chừng | Gạt ARM TẮT khi bơm đang chạy | Bơm tắt ngay |
| 10 | Mất Wi-Fi | Tắt router/hotspot khi bơm đang chạy | Bơm vẫn tắt đúng 3 giây. Web báo mất kết nối. Tự tưới vẫn chạy khi mất mạng |
| 11 | Mất điện | Rút adapter khi bơm đang chạy, cắm lại | Board khởi động ở trạng thái khóa, lệnh cũ không chạy lại |
| 12 | Cảm biến hỏng | Rút dây AOUT cảm biến 3 | Web báo cảm biến vùng 3 lỗi, tưới vùng 3 bị từ chối |

---

## Giai đoạn 7. Vận hành lâu dài và điều khiển từ xa

### 7.1. Laptop làm máy chủ

Backend chạy trên laptop, nên laptop phải luôn bật khi muốn xem web.
- Docker Desktop → Settings → General → bật **Start Docker Desktop when you sign in**. Các container đã có `restart: unless-stopped` nên tự chạy lại.
- Windows → Power → khi cắm sạc: **Sleep = Never**.
- Board vẫn **tự tưới khi laptop tắt**. Chỉ mất phần web, lịch sử và điều khiển từ xa trong thời gian đó.

### 7.2. Dùng web từ điện thoại trong cùng Wi-Fi

Trong `.env` ở thư mục gốc thêm IP laptop vào danh sách origin, rồi `docker compose up -d`:

```dotenv
ALLOWED_ORIGINS=http://localhost:5173,http://192.168.x.y:5173
```

Trong `.env.local` đặt `VITE_API_BASE_URL=http://192.168.x.y:3000/api`, chạy lại `npm run dev`. Mở trên điện thoại: `http://192.168.x.y:5173`.

### 7.3. Điều khiển từ bất cứ đâu (qua Internet)

Backend cần một địa chỉ **HTTPS công khai**. Cách nhanh nhất là Cloudflare Tunnel (không cần mở cổng router):

```sh
winget install Cloudflare.cloudflared
cloudflared tunnel --url http://localhost:3000
```

Lệnh in ra địa chỉ dạng `https://xxxx.trycloudflare.com`. Địa chỉ này **đổi mỗi lần chạy**. Muốn cố định cần tài khoản Cloudflare và tên miền riêng (named tunnel).

Trong `.env` ở thư mục gốc:

```dotenv
COOKIE_CROSS_SITE=true
ALLOWED_ORIGINS=http://localhost:5173,https://smart-garden-nhom-14.vercel.app
```

Chạy `docker compose up -d`. Sau đó chủ dự án Vercel đặt 2 biến môi trường rồi deploy lại:

```
VITE_DATA_MODE=api
VITE_API_BASE_URL=https://xxxx.trycloudflare.com/api
```

Lưu ý:
- Khi Vercel đã chuyển sang `api`, bản demo công khai **chỉ chạy khi laptop và tunnel đang bật**. Bản mô phỏng (mock) sẽ không còn.
- Web và backend khác tên miền nên cookie đăng nhập là cookie bên thứ ba. Safari (iPhone) chặn mặc định nên có thể không đăng nhập được. Dùng Chrome, hoặc tắt "Prevent Cross-Site Tracking" khi demo.
