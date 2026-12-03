# Booking GAS — Lịch hẹn tư vấn (dự án Apps Script độc lập)

Tạo 03/12/2026 theo yêu cầu chủ dự án. Nhận lịch từ **trang /dat-lich-tu-van** và ghi vào Google Sheet riêng, kèm 2 email:
báo cho cửa hàng và xác nhận «đã nhận yêu cầu» cho khách. Form Sapo vẫn gửi email cửa hàng như cũ, chạy song song,
nên GAS lỗi hoặc chưa cài thì vẫn không mất lịch.

**Không dùng lại** project, Sheet, Script Property hay URL của `crm-gas/` và `mops-gas/`.

## Cài đặt (làm 1 lần, cần tài khoản Google của cửa hàng)

1. Vào https://script.google.com → **Dự án mới**. Đặt tên «Pharma Cosmetics — Đặt lịch».
2. Dán toàn bộ `booking_service.js` vào file `Code.gs`.
3. Bấm ⚙ **Cài đặt dự án**:
   - Tick «Hiện tệp kê khai appsscript.json», rồi dán nội dung `appsscript.json`.
   - Ở mục **Thuộc tính tập lệnh (Script Properties)**, thêm:
     - `BOOKING_NOTIFY_EMAIL` = email nhận báo lịch mới. Nhiều email thì cách nhau bằng dấu phẩy.
     - `BOOKING_HOTLINE` = hotline in trong email gửi khách (tuỳ chọn).
     - `BOOKING_CUSTOMER_EMAIL` = `off` nếu muốn tắt email xác nhận cho khách. Bỏ trống thì email này được bật.
4. Chọn hàm `setupBookingSpreadsheet` → **Chạy** → cấp quyền.
   - Hàm tạo Sheet «Pharma Cosmetics — Lịch hẹn tư vấn» với 2 tab:
     - `Lich_hen`: có cột Trạng thái dạng chọn (Mới / Đã gọi / Đã xác nhận / Đã đến / Huỷ).
     - `Nhat_ky`: ghi lỗi và các lần bị chặn spam.
   - Link Sheet hiện trong **Nhật ký thực thi**.
5. Chọn hàm `testBooking` → **Chạy**.
   - Kiểm tra: Sheet có 1 dòng thử, hộp thư nhận 2 email (báo cửa hàng + xác nhận gửi về chính email của anh).
   - Xoá dòng thử sau khi kiểm.
6. **Triển khai › Tuỳ chọn triển khai mới › Ứng dụng web**:
   - Thực thi dưới dạng: **Tôi**.
   - Người có quyền truy cập: **Bất kỳ ai**.
   - Bấm Triển khai, rồi sao chép URL kết thúc bằng `/exec`.
7. Vào Sapo admin › Giao diện › Tuỳ chỉnh › **Đặt lịch tư vấn** › ô «Link GAS đặt lịch (…/exec)» → dán URL → Lưu.
   - Ô để trống thì trang đặt lịch chạy như cũ.

## Cập nhật code sau này

Dán lại file → **Triển khai › Quản lý triển khai › Sửa (bút chì) › Phiên bản: Phiên bản mới › Triển khai**.
Giữ nguyên URL `/exec`, **không** tạo triển khai mới.

## Hành vi

- Chỉ nhận `action: create_booking`. Endpoint công khai nên **không bao giờ trả dữ liệu khách** ra ngoài; `doGet` chỉ báo trạng thái sống.
- Bắt buộc có họ tên, SĐT Việt Nam (0xxxxxxxxx; +84 tự đổi về 0) và `consent: true`. Email không bắt buộc nhưng phải đúng định dạng.
- Chống spam:
  - Mỗi SĐT tối đa 3 lần trong 10 phút.
  - Khách bấm gửi 2 lần (trùng `submission_id`) thì chỉ ghi 1 dòng.
  - Có ô bẫy bot `website`.
- Không chặn trùng khung giờ (theo quyết định của chủ dự án): nhân viên gọi xác nhận rồi cập nhật cột Trạng thái.
- Email gửi khách ghi rõ «Lịch hẹn chưa được chốt», không cam kết giờ.
- Hạn mức gửi email của Google (MailApp): khoảng 100 email/ngày với tài khoản Gmail thường, 1.500 email/ngày với Google Workspace.
