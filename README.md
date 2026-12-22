# Smart Garden · Nhóm 14

**[Mở bản demo Smart Garden](https://smart-garden-nhom-14.vercel.app)**

Ứng dụng web tiếng Việt để theo dõi và tưới ba vùng trồng. Mỗi vùng có một cảm biến độ ẩm đất, một bơm và ngưỡng tưới riêng. Cả vườn dùng chung cảm biến nhiệt độ, độ ẩm không khí, ánh sáng và phao báo cạn nước.

Repo này chứa **frontend React + TypeScript** và backend đăng nhập dùng SQL Server. Các màn hình tổng quan, lịch sử, cảnh báo và cài đặt đã chạy được bằng dữ liệu mô phỏng. Để điều khiển bơm thật, nhóm cần hoàn thiện firmware trên ESP32-C3 và backend quản lý thiết bị. Nên nối thử **một vùng từ đầu đến cuối** trước khi lắp và kiểm tra đủ ba vùng.

## Cấu trúc repo

Frontend nằm ở thư mục gốc (Vercel build từ đây). Backend, firmware và công cụ nằm trong các thư mục riêng.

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

Mở [Smart Garden](http://127.0.0.1:5174/) và dùng tài khoản web đã được cấp trong SQL Server. Bấm avatar để đăng xuất. Quản trị viên có thể chọn **Thêm tài khoản mới** để cấp tài khoản thành viên. Giữ cửa sổ chạy và nhấn Ctrl+C để dừng. Nếu muốn chạy hai phần riêng, chạy `npm.cmd ci` lần đầu, rồi dùng `npm.cmd run auth` cho backend và `npm.cmd run dev:auth` cho frontend. Backend nghe trên `127.0.0.1:3000`. Dữ liệu vườn vẫn được mô phỏng. Phiên đăng nhập hết hạn sau 8 giờ hoặc khi backend khởi động lại.

Khi triển khai qua HTTPS, đặt `VITE_AUTH_MODE=api` lúc build và đặt `AUTH_ORIGIN` bằng origin HTTPS của web lúc chạy backend. Chuyển tiếp `/api/session` và `/api/users` từ cùng origin về backend.

## Phần việc của nhóm phần cứng và firmware

1. **Đối chiếu từng vùng trên mô hình.** Dán nhãn 1, 2, 3 lên đầu dò và đường ống tương ứng. Hiệu chuẩn từng đầu dò với đất khô và ẩm. Khi thử vùng 1, ghi nhận đúng cảm biến thay đổi và chỉ bơm vùng 1 chạy.
2. **Gửi số đo và trạng thái.** Mỗi bản tin cần có mã thiết bị, mã vùng và thời điểm đo. Chu kỳ báo cáo số đo dự kiến khoảng 5 phút. Gửi thay đổi trạng thái bơm, phao và khóa tưới ngay để web kịp cập nhật. Độ ẩm đất và ánh sáng dùng thang tương đối 0–100. Khi cảm biến đất lỗi, báo giá trị thiếu để backend trả `null`.
3. **Áp dụng cấu hình theo vùng.** Ở chế độ tự động, so độ ẩm với ngưỡng của chính vùng đó. Bản mẫu dùng thời gian bật bơm 1–3 giây, chờ nước ngấm 60–600 giây và tối đa 1–3 lần bật mỗi lượt. Báo lại cấu hình đã áp dụng để backend trả kết quả cho web.
4. **Thực hiện lệnh và phản hồi.** Nhận mã lệnh, vùng, thao tác tưới hoặc dừng và hạn thực hiện. Ưu tiên lệnh dừng. Với lệnh tưới, kiểm tra điều kiện tại thiết bị, chạy tối đa một bơm rồi báo lúc bắt đầu, lúc dừng hoặc lý do từ chối.
5. **Kiểm tra khi có sự cố.** Khi khởi động, cả ba bơm phải tắt. Công tắc AUTO trên thiết bị chỉ bật/tắt tự tưới, tưới tay vẫn chạy khi công tắc tắt. Cảm biến mực nước báo cạn hoặc đứt dây phải làm bơm dừng và chặn mọi lần bơm. Khi mất Wi-Fi, bộ đếm trên board vẫn phải dừng bơm đúng hạn. Sau khi cấp điện lại, bỏ lệnh cũ.

**Bàn giao cho bạn làm backend:** bảng ánh xạ vùng với cảm biến và bơm, một bản tin số đo thật, một cặp lệnh–phản hồi thành công và một ví dụ lệnh bị từ chối. Hai bên cần chốt giao thức ESP32 ↔ backend, địa chỉ kết nối và định dạng bản tin. API dưới đây dành cho kết nối **web ↔ backend**.

## Phần việc của nhóm backend và cơ sở dữ liệu

Backend nhận số đo từ ESP32, lưu lịch sử, chuyển lệnh từ web đến đúng vùng và trả phản hồi của thiết bị về web. Các đường dẫn dưới đây tính từ URL gốc của API. Kiểu dữ liệu, ví dụ JSON và mã lỗi nằm trong [hợp đồng API](./API_CONTRACT.md).

| Chức năng | API frontend đang gọi | Việc backend cần hoàn thành |
|---|---|---|
| Đăng nhập | `POST /session`, `GET /session`, `DELETE /session` | Kiểm tra tài khoản, cấp cookie phiên HttpOnly, trả 401 khi phiên hết hạn và thu hồi phiên khi đăng xuất. |
| Tổng quan | `GET /garden` | Trả đủ ba vùng, số đo môi trường, trạng thái bơm, công tắc AUTO (`armed`), mực nước, cảnh báo và nhật ký. Lấy `lastSeen` từ lần liên lạc gần nhất của thiết bị. |
| Lịch sử và CSV | `GET /readings` | Lọc theo vùng và khoảng thời gian. Lưu thời gian UTC, trả tối đa 360 điểm theo yêu cầu của web. Khi gộp số liệu, dùng cùng mốc thời gian cho cả ba vùng. |
| Tưới và dừng | `POST /commands`, `GET /commands/:id` | Chống gửi trùng theo `requestId`, kiểm tra `expiresAt` và lưu kết quả. Khi vừa nhận yêu cầu, trả `pending`. Chỉ báo `running` hoặc `completed` sau phản hồi tương ứng từ board. |
| Cài đặt vùng | `PUT /zones/:id/config` | Lưu tên vùng, cây, vị trí và cấu hình tưới. Chờ board xác nhận áp dụng thông số tưới rồi mới trả thành công. |
| Cảnh báo | `GET /garden`, `POST /alerts/:id/acknowledge` | Mỗi lần phát sinh có ID riêng. Ghi thời điểm bắt đầu và kết thúc để giữ lịch sử. Thao tác đánh dấu đã đọc chỉ cập nhật `acknowledged`. |

**Bàn giao cho bạn làm frontend:** URL gốc của API, tài khoản thử nghiệm và mã thiết bị đã kết nối. Gửi thông tin đăng nhập thật cho nhóm qua kênh riêng. Nếu frontend và backend khác origin, cấu hình CORS cho đúng địa chỉ web và cho phép gửi cookie phiên.

## Chạy local với đăng nhập SQL Server và dữ liệu thiết bị

Chuẩn bị SQL Server và `.env.server.local` như mục đăng nhập ở trên. PostgreSQL và MQTT của thiết bị chạy cùng FastAPI trong Docker Compose. Đặt `DEVICE_ID` trong `.env` trùng với ESP32 và khai báo cùng MQTT broker. Trong file `.env` ở thư mục gốc, điền `ADMIN_USERNAME` và `ADMIN_PASSWORD` của tài khoản FastAPI. Docker Compose và backend Node.js cùng đọc file này. Khi PostgreSQL đã có tài khoản đó, hãy điền mật khẩu đang dùng vì FastAPI chỉ tạo tài khoản nếu chưa tồn tại. Git bỏ qua `.env`.

Mở Docker Desktop. Từ thư mục dự án, chạy FastAPI ở cổng `3001` để dành cổng `3000` cho backend tài khoản web.

```powershell
$env:BACKEND_PORT = '3001'
$env:BACKEND_BIND_ADDRESS = '127.0.0.1'
docker compose up -d --build
```

Trong hai cửa sổ PowerShell khác, chạy lần lượt `npm.cmd run auth` và `npm.cmd run dev:live`. Nếu đang mở `dev:auth` ở cổng `5174`, dừng frontend đó trước. Mở [Smart Garden](http://127.0.0.1:5174/) và đăng nhập một lần bằng tài khoản web SQL Server. Backend Node.js chỉ chuyển tiếp yêu cầu thiết bị từ phiên web hợp lệ. Nó dùng tài khoản FastAPI trong `.env` và tự đăng nhập lại khi phiên FastAPI hết hạn.

Kiểm tra [trạng thái thiết bị](http://127.0.0.1:3001/api/health). Cần thấy `mqtt: true`, `deviceOnline: true` và `lastSeen` cập nhật khi ESP32 gửi bản tin.

## Kết nối frontend trực tiếp với FastAPI

Sao chép `.env.example` thành `.env.local` tại thư mục gốc. Ví dụ khi chạy cả hai phần trên cùng máy:

```dotenv
VITE_DATA_MODE=api
VITE_API_BASE_URL=http://localhost:3000/api
```

Khởi động lại Vite và đăng nhập bằng tài khoản do backend cấp. Khi dùng web trên Vercel, đặt hai biến trong cấu hình dự án Vercel, thay URL bằng **địa chỉ HTTPS của backend** rồi triển khai lại frontend. Các biến bắt đầu bằng `VITE_` được đưa vào mã chạy trong trình duyệt.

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
