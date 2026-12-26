# Smart Garden · Nhóm 14

**[Mở bản demo Smart Garden](https://smart-garden-nhom-14.vercel.app)**

Ứng dụng web tiếng Việt để theo dõi và tưới ba vùng trồng. Mỗi vùng có một cảm biến độ ẩm đất, một bơm và ngưỡng tưới riêng. Cả vườn dùng chung cảm biến nhiệt độ, độ ẩm không khí, ánh sáng và phao báo cạn nước.

Repo có frontend **React + TypeScript**, dịch vụ đăng nhập và quản lý tài khoản **Node.js + SQL Server**, cùng API thiết bị **FastAPI + PostgreSQL + MQTT**. Firmware Arduino dành cho **ESP32 DevKit V1** (chọn **ESP32 Dev Module** trong Arduino IDE). Có thể dùng dữ liệu mô phỏng, kết nối web trực tiếp với FastAPI hoặc dùng chế độ `dev:live` để đăng nhập bằng SQL Server và điều khiển thiết bị trên cùng giao diện.

## Cấu trúc repo

Frontend nằm ở thư mục gốc (Vercel build từ đây). Backend, firmware và công cụ nằm trong các thư mục riêng.

```text
smart-garden-nhom-14/
├── src/                          # Giao diện React và tích hợp API
│   ├── App.tsx                   # Điều hướng, lịch sử, cài đặt và hướng dẫn
│   ├── GardenOverview.tsx        # Tổng quan vườn
│   ├── SignIn.tsx                # Đăng nhập, phiên web và tạo tài khoản
│   └── api.ts                    # Client API và dữ liệu mô phỏng
├── server/                       # Dịch vụ Node.js dùng SQL Server
│   ├── auth.mjs                  # Đăng nhập, phân quyền và tạo tài khoản
│   ├── device-api.mjs            # Chuyển yêu cầu thiết bị sang FastAPI
│   └── sqlserver-schema.sql      # Schema tài khoản web
├── backend/                      # FastAPI, PostgreSQL và cầu nối MQTT
│   ├── app/
│   │   ├── main.py               # Endpoint REST
│   │   ├── garden.py             # Số đo, trạng thái, lệnh và cảnh báo
│   │   ├── mqtt_bridge.py        # Gửi nhận bản tin MQTT
│   │   └── schema.sql            # Schema PostgreSQL
│   └── Dockerfile                # Image FastAPI
├── firmware/
│   ├── smart_garden/
│   │   ├── smart_garden.ino      # Đọc cảm biến và điều khiển bơm
│   │   ├── config.h              # Chu kỳ đo và ngưỡng mặc định
│   │   └── secrets.example.h     # Mẫu cấu hình Wi-Fi và MQTT
│   └── test_pump/                # Sketch thử bơm
├── mosquitto/mosquitto.conf       # Cấu hình broker MQTT nội bộ
├── tools/                        # Giả lập ESP32 và kiểm thử API đầu-cuối
├── scripts/                      # Khởi chạy chế độ SQL Server và kiểm tra UI
├── docs/                         # Hướng dẫn chạy và sơ đồ nối dây
├── docker-compose.yml            # Chạy FastAPI, PostgreSQL và Mosquitto
├── vite.config.ts                # Proxy cho các chế độ auth và live
├── .env.example                  # Mẫu biến môi trường frontend
├── .env.server.example           # Mẫu kết nối SQL Server
├── API_CONTRACT.md               # Hợp đồng REST API
└── PROTOCOL.md                   # Giao thức MQTT
```

| Đường dẫn | Nội dung | Hướng dẫn |
|---|---|---|
| `src/`, `index.html`, `package.json`… | Frontend React + TypeScript | README này |
| `backend/` | API Python FastAPI + PostgreSQL + cầu nối MQTT | [backend/README.md](./backend/README.md) |
| `firmware/smart_garden/` | Firmware ESP32 (Arduino) | [firmware/README.md](./firmware/README.md) |
| `tools/` | Thiết bị giả lập và kiểm tra API tự động | [backend/README.md](./backend/README.md#3-thử-khi-chưa-có-board) |
| `mosquitto/`, `docker-compose.yml` | MQTT broker và chạy toàn bộ backend bằng Docker | [backend/README.md](./backend/README.md) |
| `API_CONTRACT.md` | Hợp đồng API web ↔ backend | |
| `PROTOCOL.md` | Giao thức MQTT ESP32 ↔ backend | |
| `docs/` | Tổng quan dự án, tiến độ, sơ đồ nối dây | [docs/huong-dan-e2e.md](./docs/huong-dan-e2e.md): hướng dẫn chạy từ đầu đến cuối |

## Mở giao diện để thử

Cài Node.js 22 và npm. Từ thư mục gốc của repo, chạy lần lượt:

```sh
npm ci
npm run dev
```

Để chạy bản mô phỏng, đặt `VITE_DATA_MODE=mock` trong `.env.local` nếu máy đang dùng `VITE_DATA_MODE=api`. Trong Windows PowerShell, dùng `npm.cmd` nếu hệ thống chặn `npm.ps1`.

Mở địa chỉ Vite in ra, thường là [localhost:5173](http://localhost:5173). Đăng nhập bản demo bằng tài khoản **nhom14**, mật khẩu **vuon14**. Để mở trên điện thoại, kết nối cùng Wi-Fi với máy tính rồi dùng địa chỉ **Network** do Vite hiển thị.

Ở trang **Tổng quan**, chọn **Chỉnh ngưỡng** trên một vùng để đổi loại cây, vị trí, chế độ và ngưỡng tưới. Chọn **Thử tình huống → Bình cạn nước** để xem khi nào nút tưới bị khóa. Chuyển lại trạng thái bình thường rồi mở **Cảnh báo → Lịch sử cảnh báo** để xem thời điểm sự cố kết thúc. Các thao tác này chạy trên trình duyệt trong chế độ mô phỏng.

## Đăng nhập bằng SQL Server trên máy Windows

Chạy [schema SQL Server](./server/sqlserver-schema.sql) bằng tài khoản quản trị để tạo database `smart_garden` và bảng `dbo.users`. Tạo một tài khoản kết nối SQL Server riêng cho backend và cấp quyền `SELECT`, `INSERT` trên bảng này. Tài khoản web trong `dbo.users` dùng bản băm mật khẩu Argon2id.

Nếu chưa có `.env.server.local`, sao chép file mẫu ở thư mục gốc.

```powershell
Copy-Item .env.server.example .env.server.local
```

Điền `MSSQL_PASSWORD` và địa chỉ máy chủ trong `.env.server.local`. Git bỏ qua file này để chỉ file mẫu được đưa lên GitHub. Chỉ bỏ comment dòng `MSSQL_TRUST_SERVER_CERTIFICATE=true` khi kết nối tới SQL Server dùng chứng chỉ tự ký trên chính máy đang chạy backend. Với máy chủ SQL Server khác, dùng chứng chỉ TLS đáng tin cậy.

Với Node.js 22 trở lên và SQL Server đã sẵn sàng, chạy lệnh dưới đây trong PowerShell để cài thư viện khi cần và khởi động frontend cùng backend.

```powershell
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\run-project.ps1
```

Mở [Smart Garden](http://127.0.0.1:5174/) và dùng tài khoản web đã được cấp trong SQL Server. Quản trị viên có thể chọn **Thêm tài khoản mới** để cấp tài khoản thành viên. Giữ cửa sổ chạy và nhấn Ctrl+C để dừng. Nếu chạy riêng, dùng `npm.cmd run auth` cho backend ở `127.0.0.1:3000` và `npm.cmd run dev:auth` cho frontend. Để dùng dữ liệu vườn mô phỏng trong chế độ này, đặt `VITE_DATA_MODE=mock` hoặc tạo `.env.auth.local` với dòng đó để chỉ áp dụng cho `dev:auth`. Phiên đăng nhập hết hạn sau 8 giờ hoặc khi backend khởi động lại.

Khi triển khai qua HTTPS, đặt `VITE_AUTH_MODE=api` lúc build và đặt `AUTH_ORIGIN` bằng origin HTTPS của web lúc chạy backend. Chuyển tiếp `/api/session` và `/api/users` từ cùng origin về backend.

## Phần việc của nhóm phần cứng và firmware

1. **Đối chiếu từng vùng trên mô hình.** Dán nhãn 1, 2, 3 lên đầu dò và đường ống tương ứng. Hiệu chuẩn từng đầu dò với đất khô và ẩm. Khi thử vùng 1, ghi nhận đúng cảm biến thay đổi và chỉ bơm vùng 1 chạy.
2. **Gửi số đo và trạng thái.** Mã thiết bị nằm trong topic MQTT, còn bản tin số đo có thời điểm đo và mã vùng. Firmware gửi số đo mỗi **30 giây** khi MQTT kết nối và gửi trạng thái khi có thay đổi. Độ ẩm đất và ánh sáng dùng thang tương đối 0–100. Khi cảm biến đất lỗi, firmware báo giá trị thiếu để backend trả `null`.
3. **Áp dụng cấu hình theo vùng.** Ở chế độ tự động, so độ ẩm với ngưỡng của chính vùng đó. Bản mẫu dùng thời gian bật bơm 1–3 giây, chờ nước ngấm 60–600 giây và tối đa 1–3 lần bật mỗi lượt. Báo lại cấu hình đã áp dụng để backend trả kết quả cho web.
4. **Thực hiện lệnh và phản hồi.** Nhận mã lệnh, vùng, thao tác tưới hoặc dừng và hạn thực hiện. Ưu tiên lệnh dừng. Với lệnh tưới, kiểm tra điều kiện tại thiết bị, chạy tối đa một bơm rồi báo lúc bắt đầu, lúc dừng hoặc lý do từ chối.
5. **Kiểm tra khi có sự cố.** Khi khởi động, cả ba bơm phải tắt. Công tắc AUTO trên thiết bị chỉ bật/tắt tự tưới, tưới tay vẫn chạy khi công tắc tắt. Cảm biến mực nước báo cạn hoặc đứt dây phải làm bơm dừng và chặn mọi lần bơm. Khi mất Wi-Fi, bộ đếm trên board vẫn phải dừng bơm đúng hạn. Sau khi cấp điện lại, bỏ lệnh cũ.

**Bàn giao cho bạn làm backend:** bảng ánh xạ vùng với cảm biến và bơm, một bản tin số đo thật, một cặp lệnh–phản hồi thành công và một ví dụ lệnh bị từ chối. Hai bên cần chốt giao thức ESP32 ↔ backend, địa chỉ kết nối và định dạng bản tin. API dưới đây dành cho kết nối **web ↔ backend**.

## Phần việc của nhóm backend và cơ sở dữ liệu

Backend nhận số đo từ ESP32, lưu lịch sử, chuyển lệnh từ web đến đúng vùng và trả phản hồi của thiết bị về web. Các đường dẫn dưới đây tính từ URL gốc của API. Kiểu dữ liệu, ví dụ JSON và mã lỗi nằm trong [hợp đồng API](./API_CONTRACT.md).

| Chức năng | API frontend đang gọi | Xử lý phía backend |
|---|---|---|
| Đăng nhập | `POST /session`, `GET /session`, `DELETE /session` | Kiểm tra tài khoản, cấp cookie phiên HttpOnly, trả 401 khi phiên hết hạn và thu hồi phiên khi đăng xuất. |
| Tổng quan | `GET /garden` | Trả đủ ba vùng, số đo môi trường, trạng thái bơm, công tắc AUTO (`armed`), mực nước, cảnh báo và nhật ký. Lấy `lastSeen` từ lần liên lạc gần nhất của thiết bị. |
| Lịch sử và CSV | `GET /readings` | Lọc theo vùng và khoảng thời gian. Lưu thời gian UTC, trả tối đa 360 điểm theo yêu cầu của web. Khi gộp số liệu, dùng cùng mốc thời gian cho cả ba vùng. |
| Tưới và dừng | `POST /commands`, `GET /commands/:id` | Chống gửi trùng theo `requestId`, kiểm tra `expiresAt` và lưu kết quả. Khi vừa nhận yêu cầu, trả `pending`. Chỉ báo `running` hoặc `completed` sau phản hồi tương ứng từ board. |
| Cài đặt vùng | `PUT /zones/:id/config` | Lưu tên vùng, cây, vị trí và cấu hình tưới. Chờ board xác nhận áp dụng thông số tưới rồi mới trả thành công. |
| Cảnh báo | `GET /garden`, `POST /alerts/:id/acknowledge` | Mỗi lần phát sinh có ID riêng. Ghi thời điểm bắt đầu và kết thúc để giữ lịch sử. Thao tác đánh dấu đã đọc chỉ cập nhật `acknowledged`. |

**Bàn giao cho bạn làm frontend:** URL gốc của API, tài khoản thử nghiệm và mã thiết bị đã kết nối. Gửi thông tin đăng nhập thật cho nhóm qua kênh riêng. Nếu frontend và backend khác origin, cấu hình CORS cho đúng địa chỉ web và cho phép gửi cookie phiên.

## Hướng dẫn triển khai Smart Garden trên Windows với ESP32

Hướng dẫn này triển khai trên máy tính Windows để vận hành với ESP32 thật. Sau khi hoàn tất, mở web trên chính máy đó tại `http://127.0.0.1:5174/`.

| Ứng dụng | Việc cần làm |
|---|---|
| **Docker Desktop** | Mở ứng dụng và chờ Docker Engine sẵn sàng. Container chạy SQL Server, FastAPI, PostgreSQL và Mosquitto. |
| **PowerShell** | Chạy lệnh Docker, cài thư viện Node.js, mở dịch vụ đăng nhập và giao diện web. |
| **VS Code hoặc trình soạn thảo** | Điền `.env.server.local`, `.env` ở thư mục gốc và `firmware/smart_garden/secrets.h`. |
| **Arduino IDE** | Cài bộ board ESP32 và thư viện, chọn board/cổng COM, nạp firmware và xem Serial Monitor. |
| **Trình duyệt** | Kiểm tra API và đăng nhập giao diện quản lý vườn. |

### Bước 1. Chuẩn bị máy và thư viện

Cài Node.js 22 trở lên, mở Docker Desktop và chờ Docker Engine sẵn sàng. Nếu cần nạp firmware, chuẩn bị Arduino IDE. Mở PowerShell tại thư mục gốc của repo:

```powershell
cd D:\DATA\Visual\smart-garden-nhom-14
node --version
docker compose version
npm.cmd ci
```

Thay đường dẫn bằng vị trí repo trên máy bạn. Chỉ cần chạy `npm.cmd ci` khi mới tải repo hoặc khi cần cài lại dependencies.

### Bước 2. Bật SQL Server và kiểm tra cấu hình tài khoản

Nếu máy đã có container SQL Server của dự án, chạy:

```powershell
docker start smart-garden-sqlserver
Test-NetConnection 127.0.0.1 -Port 1433
```

Chờ tới khi `TcpTestSucceeded` là `True`. Nếu máy chưa có container đó, cần chuẩn bị một SQL Server Database Engine có TCP/IP, chạy [schema SQL Server](./server/sqlserver-schema.sql), cấp quyền `SELECT`, `INSERT` trên `dbo.users` cho tài khoản kết nối và chuẩn bị ít nhất một tài khoản web có vai trò `admin` với mật khẩu băm Argon2id. Xem mục [đăng nhập bằng SQL Server](#đăng-nhập-bằng-sql-server-trên-máy-windows) để tạo và điền `.env.server.local`.

Với container cục bộ, `MSSQL_HOST` thường là `127.0.0.1`, `MSSQL_PORT` là `1433` và `MSSQL_DATABASE` là `smart_garden`. `MSSQL_USER` và `MSSQL_PASSWORD` là thông tin để Node.js kết nối database. Khi vào web, dùng tài khoản trong `dbo.users`. Nếu máy đã có `.env.web-admin.local`, xem thông tin quản trị đã lưu trong file đó.

Mở **`.env.server.local`** bằng VS Code. Nếu chưa có file, chạy `Copy-Item .env.server.example .env.server.local` rồi điền theo mẫu sau. Thay giá trị trong dấu `<...>` trước khi chạy.

```dotenv
MSSQL_HOST=127.0.0.1
MSSQL_PORT=1433
MSSQL_DATABASE=smart_garden
MSSQL_USER=smart_garden_app
MSSQL_PASSWORD=<mật khẩu SQL của smart_garden_app>
MSSQL_TRUST_SERVER_CERTIFICATE=true
```

`MSSQL_TRUST_SERVER_CERTIFICATE=true` áp dụng khi SQL Server chạy trên máy này với chứng chỉ tự ký. Nếu dùng SQL Server trên máy khác, điền địa chỉ, cổng và tài khoản được cấp, rồi dùng chứng chỉ TLS đáng tin cậy.

### Bước 3. Cấu hình và chạy FastAPI, PostgreSQL, MQTT

Mở hoặc tạo **`.env` ở thư mục gốc** bằng VS Code. Mẫu dưới đây dùng Mosquitto trong Docker và giả định ESP32 cùng mạng LAN với máy tính:

```dotenv
BACKEND_PORT=3001
BACKEND_BIND_ADDRESS=127.0.0.1
DEVICE_ID=SG-014
MQTT_HOST=mqtt
MQTT_PORT=1883
MQTT_TLS=false
MQTT_USERNAME=
MQTT_PASSWORD=
ADMIN_USERNAME=nhom14
ADMIN_PASSWORD=<mật khẩu tài khoản FastAPI>
```

Đặt `DEVICE_ID` trùng với firmware. Đặt `MQTT_HOST`, `MQTT_PORT` và `MQTT_TLS` theo broker ESP32 đang dùng. Nếu dùng Mosquitto trong Compose, backend dùng hostname `mqtt` và ESP32 dùng địa chỉ IP LAN của máy chạy Docker, cùng cổng `1883`. Nếu dùng broker riêng bên ngoài, cả hai phải trỏ đến cùng broker.

Với broker ngoài có xác thực qua TLS, điền hostname do broker cấp, cổng TLS (thường là `8883`), `MQTT_TLS=true` và thông tin `MQTT_USERNAME`, `MQTT_PASSWORD`. Xem cấu hình chứng chỉ cho ESP32 trong [hướng dẫn firmware](./firmware/README.md). Broker Mosquitto mặc định cho phép kết nối ẩn danh, nên giữ trong mạng thử nghiệm và tránh chuyển tiếp cổng `1883` ra Internet.

Điền `ADMIN_USERNAME` và `ADMIN_PASSWORD` của tài khoản **FastAPI/PostgreSQL** vào `.env` để Node.js có thể gọi API thiết bị. Nếu tài khoản đã có trong PostgreSQL, dùng mật khẩu hiện hành. FastAPI chỉ tạo tài khoản khi chưa tồn tại.

```powershell
docker compose up -d --build
docker compose ps
Invoke-RestMethod http://127.0.0.1:3001/api/health
```

Chờ PostgreSQL báo `healthy`. Khi API trả về `ok: true`, có thể tiếp tục. `mqtt: false` nghĩa là backend chưa kết nối được broker.

### Bước 4. Chạy dịch vụ đăng nhập và web

Chế độ `dev:live` đã định tuyến yêu cầu qua proxy trong `vite.config.ts` và dùng cấu hình kết nối trong `.env`, `.env.server.local`. `.env.local` dùng để chọn dữ liệu mô phỏng hoặc URL FastAPI khi chạy `npm.cmd run dev`.

Mở PowerShell thứ hai tại thư mục dự án, chạy lệnh sau và chờ dòng `Authentication API ready`:

```powershell
npm.cmd run auth
```

Giữ cửa sổ đó mở. Dừng phiên `dev:auth` cũ nếu đang chiếm cổng `5174`. Mở PowerShell thứ ba tại thư mục dự án và chạy:

```powershell
npm.cmd run dev:live
```

Mở [Smart Garden](http://127.0.0.1:5174/) và đăng nhập bằng tài khoản web SQL Server. Quản trị viên có thể chọn **Thêm tài khoản mới**. Vite gửi yêu cầu đăng nhập đến Node.js cổng `3000`. Yêu cầu dữ liệu thiết bị đi qua Node.js đến FastAPI cổng `3001`.

### Bước 5. Kết nối và xác nhận ESP32

Nếu board đã nạp đúng firmware và cấu hình mạng, cấp nguồn và chuyển thẳng đến bước kiểm tra Serial Monitor. Nếu cần nạp firmware:

1. Trong **PowerShell**, chạy `ipconfig` để lấy IPv4 của card mạng đang kết nối cùng LAN với ESP32. Nếu chưa có file cấu hình board, chạy:

   ```powershell
   Copy-Item firmware\smart_garden\secrets.example.h firmware\smart_garden\secrets.h
   ```

2. Trong **VS Code**, mở `firmware/smart_garden/secrets.h` và điền Wi-Fi **2,4 GHz**. Ví dụ dưới đây tương ứng với cấu hình Mosquitto ở bước 3. Thay IP ví dụ bằng IP máy bạn và giữ đúng một bộ khai báo MQTT.

   ```cpp
   #define WIFI_SSID     "<tên Wi-Fi>"
   #define WIFI_PASSWORD "<mật khẩu Wi-Fi>"
   #define DEVICE_ID     "SG-014"
   #define MQTT_HOST     "192.168.1.10"
   #define MQTT_PORT     1883
   #define MQTT_TLS      0
   #define MQTT_USER     ""
   #define MQTT_PASS     ""
   ```

   Với broker ngoài, điền hostname/cổng tương ứng. Khi dùng TLS, đặt `MQTT_TLS 1` và điền `MQTT_USER`, `MQTT_PASS` theo tài khoản MQTT cấp cho board.

3. Trong **Arduino IDE**, cài bộ board **esp32 by Espressif Systems** qua Boards Manager. Qua Library Manager, cài **PubSubClient**, **ArduinoJson v7**, **Adafruit AHTX0**, **Adafruit BMP280 Library** và **BH1750**, cùng các phụ thuộc mà IDE đề nghị.
4. Cắm ESP32 qua USB, mở `firmware/smart_garden/smart_garden.ino`, chọn **ESP32 Dev Module** và đúng cổng COM trong **Tools**, rồi bấm **Verify** và **Upload**.
5. Mở **Serial Monitor** ở **115200 baud** và chờ `wifi:ok`, `mqtt:ok`. Trong **trình duyệt**, mở [trạng thái thiết bị](http://127.0.0.1:3001/api/health). Khi `mqtt` và `deviceOnline` đều là `true`, kiểm tra số đo trong **Tổng quan**.

### Lỗi thường gặp và cách dừng

- **`ESOCKET` khi chạy `auth`:** kiểm tra SQL Server đang chạy, cổng TCP và thông tin trong `.env.server.local`.
- **`ECONNREFUSED 127.0.0.1:3000` trên Vite:** xem lỗi ở cửa sổ chạy `npm.cmd run auth`. Chờ backend báo sẵn sàng rồi tải lại web.
- **Web đăng nhập được nhưng không tải dữ liệu vườn:** kiểm tra API ở cổng `3001` và tài khoản FastAPI trong `.env`.
- **`deviceOnline: false`:** kiểm tra Wi-Fi trên ESP32, broker MQTT và `DEVICE_ID` ở cả hai phía.

Để dừng, nhấn Ctrl+C trong hai cửa sổ chạy Node.js và Vite. Sau đó chạy `docker compose stop` và `docker stop smart-garden-sqlserver` nếu dùng container SQL Server của dự án. Dữ liệu vẫn nằm trong các volume.

## Kết nối frontend trực tiếp với FastAPI

Sao chép `.env.example` thành `.env.local` tại thư mục gốc. Ví dụ khi chạy cả hai phần trên cùng máy:

```dotenv
VITE_DATA_MODE=api
VITE_API_BASE_URL=http://localhost:3001/api
```

Cổng trong URL phải khớp với cổng FastAPI trên máy. Compose dùng `3000` mặc định hoặc `3001` theo cấu hình chạy kết hợp ở trên. Khởi động lại Vite và đăng nhập bằng tài khoản PostgreSQL do FastAPI cấp. Khi dùng web trên Vercel, đặt hai biến trong cấu hình dự án Vercel, thay URL bằng **địa chỉ HTTPS của backend** rồi triển khai lại frontend. Các biến bắt đầu bằng `VITE_` được đưa vào mã chạy trong trình duyệt.

## Kiểm thử chung trước buổi demo

| Thử trên mô hình | Kết quả cần đối chiếu |
|---|---|
| Làm ẩm đất ở vùng 1 | Số đo trên board, bản ghi trong cơ sở dữ liệu và số hiển thị trên web khớp nhau. Lịch sử hiển thị đúng vùng và giờ Việt Nam. |
| Đặt ngưỡng mới cho vùng 2 rồi tải lại trang | Web và board giữ đúng ngưỡng mới. Cấu hình hai vùng còn lại giữ giá trị ban đầu. |
| Gửi lệnh tưới một vùng, sau đó yêu cầu tưới vùng khác | Mục tiêu nhận xác nhận từ thiết bị trong 5 giây khi mạng ổn định. Chỉ một bơm chạy. Kiểm tra cả nút dừng và thời điểm bơm thực sự tắt. |
| Thử tưới tự động với đất dưới ngưỡng | Board tưới đúng vùng, chờ nước ngấm rồi đo lại và tuân thủ giới hạn của lượt tưới. |
| Nhấc cảm biến mực nước hoặc rút dây khi đang tưới | Bơm dừng tại board sau khoảng 6 giây (3 lần đọc). Web hiển thị cảnh báo. Sau khi thêm nước, sự cố đã kết thúc vẫn còn trong lịch sử. |
| Ngắt Wi-Fi rồi cấp nguồn lại | Bơm dừng đúng hạn khi mất mạng. Sau khi khởi động lại, bơm tắt và lệnh cũ không chạy lại. |

Các phép thử trên cần ghi kết quả thực tế khi có thiết bị. Để kiểm tra riêng frontend, chạy:

```sh
npm test
npm run build
npm run preview
```

`npm test` kiểm tra logic mô phỏng bằng Vitest. `npm run preview` mở bản vừa build để nhóm duyệt giao diện trước khi triển khai.
