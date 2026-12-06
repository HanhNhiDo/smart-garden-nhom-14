# Smart Garden frontend

Web app giao diện tiếng Việt cho mô hình Smart Garden ba vùng tưới của Nhóm 14. Phạm vi dự án này là frontend; không bao gồm firmware hoặc backend.

## Chạy dự án

Yêu cầu Node.js 22 trở lên và npm.

```powershell
npm install
npm run dev
```

Mở địa chỉ Vite in ra (mặc định http://localhost:5173). Để mở trên điện thoại, kết nối cùng Wi-Fi rồi dùng địa chỉ IPv4 máy tính với cổng 5173. Máy tính cần cho phép kết nối vào cổng này.

```powershell
npm run build
npm run preview
npm test
```

## Đăng nhập

Tài khoản mô phỏng là nhom14, mật khẩu vuon14. Phiên demo được lưu trong tab đang dùng. Chế độ API dùng cookie phiên của backend theo API_CONTRACT.md.

## Nguồn dữ liệu

Mặc định chạy mock, không gửi lệnh đến phần cứng. Thanh màu kem luôn ghi rõ dữ liệu mô phỏng. “Thử tình huống” có bình cạn, offline, chưa ARM, lỗi cảm biến và phản hồi lệnh thất bại. Chế độ tự động trong demo là trạng thái cấu hình, không tự chạy lịch hoặc giả lập bộ điều khiển ngưỡng của firmware.

Cấu hình vùng demo lưu tại localStorage `sg-config-v1`; lịch sử cảnh báo và trạng thái đã đọc lưu tại sg-alerts-v1. Nhật ký điều khiển và lệnh demo chỉ tồn tại trong phiên mở trang. Reload tạo lại dữ liệu mẫu. Biểu đồ mock sinh dữ liệu theo khoảng chọn, tối đa khoảng 121 điểm mỗi vùng.

Để nối backend, sao chép `.env.example` thành `.env.local`:

```dotenv
VITE_DATA_MODE=api
VITE_API_BASE_URL=http://localhost:3000/api
```

Khởi động lại Vite sau khi sửa env. Chế độ API không tự rơi về dữ liệu mock khi gặp lỗi. Backend cần cung cấp hợp đồng trong [API_CONTRACT.md](./API_CONTRACT.md), cấu hình CORS cho origin frontend và triển khai xác thực phù hợp trước khi mở ra Internet. Biến `VITE_` công khai trong trình duyệt; không đặt khóa bí mật thiết bị ở đây.

## Màn hình

- Tổng quan: trạng thái kết nối/ARM/nước, môi trường, ba thẻ vùng, điều khiển một xung, biểu đồ và hoạt động mới.
- Lịch sử: chọn vùng, chỉ số, 24 giờ/7 ngày/30 ngày hoặc khoảng tùy chọn; bảng phân trang; tải CSV các điểm đang truy vấn; nhật ký điều khiển.
- Cảnh báo: lọc chưa xem/đã xem/tất cả, đánh dấu đã xem.
- Cài đặt: đổi tên, ngưỡng, chế độ và giới hạn tưới từng vùng; thông tin thiết bị.

Thời gian lưu/truyền ISO 8601 UTC; trình bày theo Asia/Ho_Chi_Minh. Khoảng ngày giờ tùy chọn được hiểu là giờ Việt Nam. Ẩm đất và sáng là chỉ số tương đối 0–100. Không hiển thị lượng nước đã tưới, % bình hoặc lux.

Frontend polling trạng thái mỗi 3 giây và phản hồi lệnh mỗi 800 ms. Giao diện khóa khi dữ liệu cũ hơn 10 phút, mất kết nối hoặc request trạng thái lỗi. Những khóa này hỗ trợ UX; kiểm tra an toàn và thời hạn lệnh bắt buộc thực hiện lại ở backend/firmware.

## Thiết kế

Tham khảo ngày 06/12/2026:

- [Planta](https://getplanta.com/): ngữ cảnh chăm cây và cách gắn cây với hoạt động chăm sóc.
- [Blynk Web Console](https://www.blynk.io/platform/web-console): tổ chức theo dõi và điều khiển thiết bị.
- [Arduino Cloud dashboards](https://docs.arduino.cc/arduino-cloud/dashboards/dashboards/): dữ liệu dưới dạng widget và bố cục mobile.

Thiết kế riêng dùng nền kem, xanh lá, minh họa cây SVG nội bộ, Lucide icons và biểu đồ Recharts. Giao diện dùng Segoe UI và phông hệ thống dự phòng, cỡ chữ nội dung 16 px và nhãn 14 px. Không cần dịch vụ hình ảnh bên ngoài.

## Cấu trúc

`src/App.tsx`: màn hình và tương tác; `src/api.ts`: interface API, HTTP adapter, mock adapter; `src/types.ts`: dữ liệu; `src/Plant.tsx`: minh họa; `src/styles.css`: responsive; `src/api.test.ts`: kiểm thử các tình huống điều khiển.

## Kiểm tra đã thực hiện

- Build TypeScript và bản production thành công; 11 kiểm thử Vitest đạt.
- Kiểm tra Chromium: tưới/dừng, khóa khi cạn nước, lưu cấu hình qua tải lại, lọc lịch sử, tải CSV, xem cảnh báo, menu và hộp thoại điện thoại.
- Kiểm tra bố cục không tràn ngang ở 390, 768 và 1024 px; kiểm tra ảnh desktop 1440 px.
- Kiểm tra HTTP adapter bằng response giả lập ở lớp mạng: gửi lệnh, nhận xác nhận; lỗi API không tự chuyển sang mock. Chưa kiểm thử với backend hoặc phần cứng thật.
- Kiểm tra mã yêu cầu vẫn tạo được trên HTTP mạng nội bộ, nơi `crypto.randomUUID` có thể không có.

Script `scripts/verify-ui.mjs` kiểm tra hai Vite server: mock tại cổng 5173 và API tại cổng 5174 (API response được Playwright giả lập). Cần cài Chromium bằng `npx playwright install chromium`. Trong môi trường hiện tại, browser được cài vào `.playwright`; đặt `PLAYWRIGHT_BROWSERS_PATH` thành đường dẫn thư mục đó trước khi chạy script. Ảnh kiểm tra nằm trong `qa/`, không nằm trong bản build.
