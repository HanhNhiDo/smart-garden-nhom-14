# Smart Garden — Tóm tắt dự án và tiến độ

> **Cập nhật:** 06/12/2026  
> **Tên đề tài:** *Thiết kế và xây dựng hệ thống IoT giám sát môi trường và tưới cây tự động thông minh*

## 0. Cập nhật 06/12/2026

- **Phần cứng đã test chạy được toàn bộ:** 3 cảm biến đất (GPIO34/35/32), cảm biến mực nước S + − (S → GPIO33, + → GPIO19 chỉ bật khi đo), AHT20 + BMP280 + BH1750 (I2C 21/22, địa chỉ 0x38/0x77/0x23), 3 bơm.
- **Driver bơm đổi từ DRV8833 sang relay SRD-05VDC-SL-C:** module 2 kênh (IN1 → GPIO25, IN2 → GPIO26, kích mức thấp) + module 1 kênh (IN → GPIO27, kích mức cao). COM → +5V, NO → dây + bơm, NC trống. Mỗi bơm có tụ CBB + diode (1N4007/1N5819, vạch về +) hàn sát chân bơm; C_BULK 470–1000 µF ở nguồn 5V.
- **BMP280 đọc đúng** (~1004 hPa) sau khi sửa lỗi code cũ kéo chân relay xuống LOW làm relay đóng.
- **Công tắc AUTO** GPIO23 ↔ GND (đổi 13/12): BẬT cho phép tự tưới, TẮT chỉ tắt tự tưới; tưới tay luôn chạy. Trạng thái theo vị trí thật, kể cả lúc khởi động. Bình cạn chặn mọi lần bơm.
- **Backend chọn Python FastAPI** (thay Go/Gin) + PostgreSQL + Mosquitto MQTT; khớp API_CONTRACT của frontend (repo HanhNhiDo/smart-garden-nhom-14). Đã kiểm thử end-to-end với thiết bị giả lập và frontend thật.
- **Firmware chính** đã viết: tự tưới theo ngưỡng/xung/ngấm/tối đa theo từng vùng, nhận lệnh tưới/dừng và cấu hình qua MQTT, lưu cấu hình NVS. Chưa nạp thử trên board.
- **Việc tiếp theo:** nối công tắc AUTO, hiệu chuẩn mốc ướt cảm biến đất và ngưỡng mực nước, nạp firmware, chạy backend + web với board thật theo bảng kiểm thử demo.

## 1. Tổng quan

Smart Garden là hệ thống IoT giám sát môi trường trồng cây và tự động điều khiển tưới. Phiên bản demo hướng tới **3 vùng/chậu cây**, mỗi vùng có cảm biến độ ẩm đất và một máy bơm riêng. Hệ thống có thể giám sát các điều kiện môi trường, tự tưới theo ngưỡng, điều khiển thủ công và mở rộng lên nhiều vùng trong tương lai.

Mục tiêu là hoàn thành một hệ thống demo thực tế, chi phí thấp, có thể hoạt động tự động tại thiết bị ngay cả khi Wi-Fi bị gián đoạn (đối với logic tưới cục bộ đã triển khai).

## 2. Mục tiêu và chức năng

- Đo độ ẩm đất độc lập ở 3 vùng trồng.
- Theo dõi nhiệt độ và độ ẩm không khí.
- Theo dõi ánh sáng.
- Theo dõi tình trạng/mức nước trong bình chứa.
- Tự động tưới theo ngưỡng độ ẩm đất riêng cho từng vùng.
- Điều khiển tưới thủ công từng vùng.
- Giới hạn thời gian chạy bơm và tránh chạy nhiều bơm cùng lúc.
- Hiển thị dữ liệu, trạng thái và (theo thiết kế) lịch sử/cảnh báo trên giao diện.
- Dự kiến có thể mở rộng chức năng dự báo thời tiết để trì hoãn tưới; đây là chức năng mở rộng, không phải phần bắt buộc của demo hiện tại.

## 3. Kiến trúc dự kiến

```mermaid
flowchart TD
    A[Cảm biến 3 vùng: độ ẩm đất] --> E[ESP32]
    B[Cảm biến nhiệt độ / độ ẩm không khí] --> E
    C[Cảm biến ánh sáng] --> E
    D[Cảm biến mức nước] --> E
    E --> F[Điều khiển bơm và logic tưới cục bộ]
    F --> G[Driver điều khiển 3 máy bơm]
    G --> H[3 máy bơm]
    E <-->|Wi-Fi / MQTT, theo thiết kế| I[Backend]
    I --> J[CSDL]
    I --> K[Web Dashboard]
```

**Luồng dự kiến:** Cảm biến → ESP32 → MQTT/Wi-Fi → Backend → CSDL → Dashboard. ESP32 cũng xử lý logic tưới tại thiết bị để không phụ thuộc hoàn toàn vào kết nối mạng.

- **Thiết bị:** ESP32, cảm biến, driver và bơm.
- **Backend dự kiến:** Go/Gin.
- **Giao tiếp dự kiến:** MQTT.
- **CSDL dự kiến:** PostgreSQL.
- **Giao diện dự kiến:** Web dashboard.

> Các thành phần Backend, MQTT, CSDL và Dashboard là kiến trúc đã định hướng; chưa có xác nhận rằng toàn bộ hệ thống đã triển khai và kiểm thử hoàn chỉnh.

## 4. Phần cứng và các thay đổi trong quá trình thiết kế

### 4.1. Hướng thiết kế hiện tại

Theo phiên bản mã nguồn/BOM được cập nhật gần nhất trong các trao đổi:

| Thành phần | Phương án hiện tại / ghi chú |
|---|---|
| Vi điều khiển | ESP32 DevKit V1 (không còn ưu tiên phương án ESP32-C3 ban đầu) |
| Driver bơm | 2 module DRV8833 |
| Máy bơm | 3 bơm mini DC, dự kiến loại 5V |
| Cảm biến độ ẩm đất | 3 cảm biến, mỗi vùng/chậu một cảm biến |
| Cảm biến môi trường | AHT10/AHT20; model chính xác cần xác nhận |
| Cảm biến ánh sáng | Có phương án GL5528 hoặc BH1750 trong các bản thiết kế; model thực tế cần xác nhận |
| Cảm biến mức nước | Đã mua và đang thử đo; cần xác nhận chính xác loại cảm biến và cách đấu |
| Tụ chống nhiễu | Thầy yêu cầu thay các tụ M1/M2/M3 bằng tụ CBB; cần xác nhận giá trị và vị trí lắp cụ thể |
| Nguồn | Các phương án trước đây có nguồn 5V/2A và 5V/3A; cần chốt dựa trên dòng thực tế của 3 bơm và cách vận hành |
| Bình/chậu/hộp | Tận dụng vật dụng sẵn có để giảm chi phí |

### 4.2. Các phương án cũ cần phân biệt

Trong quá trình thiết kế, đã từng đề xuất:

- ESP32-C3, MOSFET D4184/AO3400, relay SRD-05VDC-SL-C 5V và các phương án mạch khác.
- ESP32 DevKit WROOM-32 với các chân dự kiến: ADC 32/33/34, điều khiển bơm 25/26/27, I2C SDA 21/SCL 22, cảm biến phao GPIO23.
- Mạch MOSFET low-side, diode bảo vệ và tụ lọc nguồn.

Đây là **các phương án trước đó**, không nên tự động coi là sơ đồ nối dây cuối cùng. Cần kiểm tra lại chân trên mạch đang lắp và phiên bản linh kiện hiện có trước khi áp dụng.

### 4.3. Driver DRV8833

- DRV8833 có hai cầu H, thường có thể điều khiển hai tải động cơ DC độc lập trên một module (phụ thuộc thiết kế module và giới hạn dòng/nhiệt).
- Hai module được dự kiến dùng để điều khiển ba bơm; một kênh có thể không sử dụng.
- Firmware/logic dự kiến chỉ cho chạy **một bơm tại một thời điểm** để hạn chế tải nguồn và tránh vận hành đồng thời ngoài ý muốn.
- Cần kiểm tra dòng khởi động và dòng hoạt động của bơm, giới hạn của driver, nguồn, dây nối và nhiệt độ driver trước khi chạy lâu.

### 4.4. Tụ CBB và chống nhiễu

Thầy yêu cầu sử dụng tụ CBB cho các vị trí tụ M1, M2, M3 liên quan đến động cơ. Mục đích được trao đổi là giảm nhiễu do động cơ/bơm gây ra.

- Cần xác nhận loại tụ, điện dung, điện áp định mức và vị trí đấu theo yêu cầu của thầy/sơ đồ.
- Không tự suy ra rằng bất kỳ tụ CBB nào cũng phù hợp; lựa chọn và cách mắc phải phù hợp với mạch và thông số động cơ.
- Cần thử nghiệm xem khi bơm hoạt động, ESP32 có reset, cảm biến có nhiễu hoặc dữ liệu có dao động bất thường không.

## 5. Việc đang làm: lắp mạch và kiểm tra cảm biến

### 5.1. Trạng thái hiện tại

Công việc gần đây tập trung vào **nối các cảm biến và phần điều khiển trên ESP32, thử đọc dữ liệu thực tế**, đặc biệt là cảm biến đo mức nước.

Đã ghi nhận một dãy số đọc khi thử cảm biến mức nước:

```text
986
972
971
827
116
81
65
55
```

Các số này là dữ liệu đọc thô trong quá trình thử, chưa phải giá trị quy đổi thành phần trăm, centimet hay mức nước chuẩn.

### 5.2. Cần hiểu và xử lý dữ liệu mức nước

- Giá trị thô có thể thay đổi theo trạng thái cảm biến, cách đặt, môi trường và cách đo.
- Chưa đủ dữ liệu để kết luận mỗi con số tương ứng với một chiều cao nước cụ thể.
- Cần thử lặp lại trong các trạng thái được kiểm soát (ví dụ bình rỗng, mức thấp, mức trung gian, mức cao), ghi lại giá trị và xác định ngưỡng.
- Sau khi có ngưỡng, có thể phân loại thành các trạng thái đơn giản như **Cạn / Thấp / Đủ**, thay vì cố đo chính xác chiều cao nếu cảm biến không hỗ trợ đo định lượng.
- Nếu cảm biến không được thiết kế để ngâm nước, cần tuân thủ hướng dẫn của linh kiện và không ngâm phần điện tử không được bảo vệ.

### 5.3. Các việc cần kiểm tra khi nối mạch

- Xác định chính xác model và chân của từng cảm biến.
- Kiểm tra điện áp hoạt động và mức điện áp tín hiệu có phù hợp với ESP32 hay không.
- Không cấp nguồn cho máy bơm trực tiếp từ chân GPIO ESP32.
- Kiểm tra nguồn riêng/nguồn chung và nối GND theo sơ đồ mạch đã chốt.
- Thử từng cảm biến riêng trước khi nối tất cả vào hệ thống.
- Thử từng bơm và driver riêng trước khi tích hợp logic tự động.

## 6. Phần mềm và logic dự kiến

### 6.1. Firmware ESP32

Firmware cần có các phần:

1. Đọc cảm biến độ ẩm đất của từng vùng.
2. Đọc cảm biến môi trường và ánh sáng.
3. Đọc cảm biến mức nước.
4. Xử lý dữ liệu, lọc/đánh giá trạng thái và áp dụng ngưỡng.
5. Điều khiển bơm theo chế độ tự động hoặc thủ công.
6. Giới hạn thời gian chạy bơm.
7. Chỉ cho phép một bơm hoạt động tại một thời điểm theo thiết kế hiện tại.
8. Xử lý tình huống thiếu nước và các điều kiện an toàn sau khi ngưỡng mức nước được xác định.
9. Gửi dữ liệu và nhận lệnh qua MQTT/Wi-Fi khi phần Backend được tích hợp.
10. Tiếp tục thực hiện logic tưới cục bộ khi mất mạng, nếu chức năng này được triển khai trong firmware.

### 6.2. Backend và Dashboard

Theo định hướng thiết kế:

- Backend dùng Go/Gin.
- MQTT dùng để trao đổi telemetry, trạng thái và lệnh.
- PostgreSQL lưu dữ liệu.
- Web dashboard hiển thị dữ liệu môi trường, trạng thái từng vùng, trạng thái bơm, điều khiển thủ công, lịch sử và cảnh báo.

Phần này vẫn cần được triển khai, tích hợp và kiểm thử; không coi là đã hoàn thành chỉ dựa trên kiến trúc đề xuất.

## 7. Tiến độ tổng hợp

| Hạng mục | Trạng thái |
|---|---|
| Chốt đề tài Smart Garden | Đã chốt |
| Hướng demo 3 vùng tưới | Đã chốt về mặt thiết kế |
| Giới hạn ngân sách khoảng 500.000đ | Đã đặt ra |
| Dùng 3 bơm mini thay cho van điện từ | Đã chọn trong phương án tiết kiệm |
| Bỏ cảm biến lưu lượng trong phương án ban đầu | Đã chọn |
| Chuyển hướng phần cứng sang ESP32 DevKit V1 | Đã ghi nhận trong phiên bản gần nhất |
| Dùng 2 DRV8833 cho 3 bơm | Đã chọn trong phiên bản gần nhất; cần kiểm tra mạch thực tế |
| Yêu cầu dùng tụ CBB tại các vị trí M1/M2/M3 | Đã nhận yêu cầu; thông số/lắp đặt cần xác nhận |
| Nối cảm biến và thử đọc dữ liệu | Đang thực hiện |
| Thử cảm biến mức nước | Đã có dữ liệu thô; chưa hiệu chuẩn |
| Hoàn thiện sơ đồ đấu nối thực tế | Đang cần hoàn thiện/đối chiếu |
| Kiểm tra từng bơm, driver, nguồn | Cần thực hiện/hoàn tất kiểm thử |
| Hiệu chuẩn cảm biến độ ẩm đất | Cần thực hiện |
| Hiệu chuẩn mức nước | Cần thực hiện |
| Tích hợp logic tự động 3 vùng | Cần kiểm thử trên mạch thực tế |
| MQTT | Theo thiết kế; cần xác nhận trạng thái triển khai |
| Backend Go/Gin | Theo thiết kế; cần xác nhận trạng thái triển khai |
| PostgreSQL | Theo thiết kế; cần xác nhận trạng thái triển khai |
| Dashboard Web | Theo thiết kế; cần xác nhận trạng thái triển khai |
| Kiểm thử tổng thể và demo | Chưa được xác nhận hoàn thành |

## 8. Danh sách việc tiếp theo (ưu tiên)

### Giai đoạn A — Hoàn thiện phần cứng

- [ ] Chốt BOM thực tế: model ESP32, cảm biến, driver, bơm, nguồn, tụ CBB.
- [ ] Đối chiếu pinout của ESP32 DevKit V1 với mạch đang lắp; không sử dụng pinout của bản ESP32-C3 hoặc sơ đồ cũ nếu không tương ứng.
- [ ] Nối và thử từng cảm biến riêng.
- [ ] Ghi lại giá trị cảm biến độ ẩm đất ở trạng thái khô và khi đất ẩm; xác định ngưỡng theo thực tế.
- [ ] Thử cảm biến mức nước ở nhiều mức nước được kiểm soát, lặp lại phép đo và xác định ngưỡng Cạn/Thấp/Đủ.
- [ ] Thử từng driver và bơm riêng; kiểm tra dòng, nhiệt độ, nguồn và hiện tượng reset/nhiễu.
- [ ] Lắp tụ CBB theo thông số và sơ đồ được xác nhận.
- [ ] Hoàn thiện sơ đồ đấu nối và chụp ảnh mạch thực tế để lưu báo cáo.

### Giai đoạn B — Hoàn thiện firmware

- [ ] Đọc dữ liệu từ tất cả cảm biến.
- [ ] Xử lý/ổn định dữ liệu đọc, tránh quyết định tưới chỉ từ một mẫu bất thường.
- [ ] Cấu hình ngưỡng riêng cho từng vùng.
- [ ] Hoàn thiện chế độ tự động và thủ công.
- [ ] Hoàn thiện giới hạn thời gian bơm, quy tắc chỉ chạy một bơm và điều kiện dừng.
- [ ] Hoàn thiện quy tắc không tưới khi bình nước ở trạng thái không an toàn (sau khi hiệu chuẩn).
- [ ] Kiểm thử hoạt động khi mất Wi-Fi.

### Giai đoạn C — Tích hợp IoT và giao diện

- [ ] Kết nối MQTT.
- [ ] Định nghĩa cấu trúc dữ liệu và topic cho telemetry, command, status/ACK.
- [ ] Tích hợp Backend Go/Gin.
- [ ] Lưu dữ liệu vào PostgreSQL.
- [ ] Xây dựng/tích hợp Dashboard.
- [ ] Kiểm thử điều khiển từ xa, lịch sử, cảnh báo và trạng thái từng vùng.

### Giai đoạn D — Kiểm thử và báo cáo

- [ ] Kiểm thử riêng từng cảm biến và bơm.
- [ ] Kiểm thử tưới tự động cho từng vùng.
- [ ] Kiểm thử thiếu nước, mất Wi-Fi, lỗi cảm biến và timeout bơm.
- [ ] Kiểm thử nhiều chu kỳ tưới, ghi nhận dữ liệu.
- [ ] Hoàn thiện sơ đồ, ảnh, bảng linh kiện, kết quả và hạn chế trong báo cáo.

## 9. Các điểm chưa chốt / cần tránh nhầm

- Model chính xác của từng cảm biến và pinout thực tế chưa được xác nhận đầy đủ trong bản tóm tắt này.
- ESP32-C3, ESP32 WROOM-32 và ESP32 DevKit V1 xuất hiện ở các phương án khác nhau; **phiên bản gần nhất đang theo ESP32 DevKit V1**.
- MOSFET, relay SRD-05VDC-SL-C và DRV8833 là các phương án phần điều khiển khác nhau qua các lần thiết kế; không ghép hoặc thay thế tùy ý.
- Nguồn 5V/2A và 5V/3A từng được đề xuất; cần chốt theo dòng thực tế và cách vận hành bơm.
- Dãy số đọc cảm biến mức nước chưa được hiệu chuẩn và không nên diễn giải thành mức nước chính xác.
- Chưa coi MQTT, Backend, CSDL, Dashboard hoặc hệ thống tưới 3 vùng là hoàn thành nếu chưa có kiểm thử/triển khai thực tế.

## 10. Bản tóm tắt ngắn để tiếp tục làm việc ở cuộc trò chuyện khác

Đang làm dự án **Smart Garden — Thiết kế và xây dựng hệ thống IoT giám sát môi trường và tưới cây tự động thông minh**, demo 3 vùng/chậu. Phiên bản phần cứng gần nhất dùng **ESP32 DevKit V1, 2 DRV8833, 3 bơm mini (dự kiến 5V)**, 3 cảm biến độ ẩm đất, cảm biến môi trường, cảm biến ánh sáng và cảm biến mức nước. Thầy yêu cầu dùng tụ CBB ở các vị trí M1/M2/M3 để xử lý nhiễu động cơ; cần xác nhận giá trị và cách lắp.

Công việc gần đây đang tập trung **nối mạch, đọc thử cảm biến và kiểm tra cảm biến mức nước**. Đã ghi nhận các giá trị thô `986, 972, 971, 827, 116, 81, 65, 55`, nhưng chưa hiệu chuẩn thành mức Cạn/Thấp/Đủ hay chiều cao nước. Tiếp theo cần chốt pinout và BOM, thử từng cảm biến, hiệu chuẩn, thử driver/bơm/nguồn, hoàn thiện firmware an toàn rồi mới tích hợp MQTT–Backend Go/Gin–PostgreSQL–Dashboard theo kiến trúc dự kiến.
