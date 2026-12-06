# Prompt test triệt để — Đặt lịch tư vấn (chỉ màn máy tính)

Dán nguyên khối dưới đây cho agent có trình duyệt.

```text
Test form Đặt lịch tư vấn trên bản xem thử Sapo. URL: <DÁN_LINK_XEM_THỬ>/pages/dat-lich-tu-van
Viewport 1440x900. Bỏ qua thanh toolbar Sapo dưới đáy (không phải lỗi). Bỏ qua lỗi console "anSettings".
Tiết kiệm token: đọc DOM/text, chỉ chụp màn hình khi FAIL. Dữ liệu test: "Test QA", 0900000000,
qa@example.com. Mỗi ca mở lại trang sạch. Sau mỗi lần gửi ghi URL đích + thông báo hiển thị.

D1 Hợp lệ, ĐỂ TRỐNG ghi chú: điền tên/SĐT/email, chọn chi nhánh, ngày mai, khung giờ đầu, tick đồng ý → Gửi.
   PASS: không có "?error=true", không báo "Bạn chưa nhập nội dung", có thông báo thành công.
D2 Hợp lệ, CÓ ghi chú "Da dầu, muốn tư vấn mụn": như D1. PASS như D1.
D3 Chọn khung giờ thứ 2 + ngày khác: gửi. PASS như D1.
D4 Từ trang SP: mở /pages/dat-lich-tu-van?handle=<alias 1 SP bất kỳ>.
   PASS: thẻ dịch vụ trên cùng hiện tên SP; gửi thành công.
D5 Bỏ trống từng ô bắt buộc (tên, SĐT, email, chi nhánh, ngày) — 1 ô/lần.
   PASS: trình duyệt/JS chặn, báo đúng ô, URL không đổi.
D6 Sai định dạng: SĐT "123", email "abc", ngày trong quá khứ.
   PASS: bị chặn, báo lỗi đúng ô.
D7 Không tick đồng ý → Gửi. PASS: bị chặn.
D8 Bấm Gửi 2 lần nhanh. PASS: chỉ 1 lần gửi (nút bị khoá), 1 thông báo thành công.
D9 Giao diện: card dịch vụ thẳng hàng form; form trong card trắng bo góc; checkbox tick hiện icon;
   bản đồ nằm dưới cột trái; không khoảng trắng thừa trên/dưới. PASS nếu đúng cả.
D10 Network khi gửi D1: POST /contact trả 302/200; nếu có request tới script.google.com thì không lỗi đỏ
   làm chặn gửi. PASS nếu form Sapo vẫn gửi.

Báo cáo đúng dạng, không thêm gì khác:
| D | PASS/FAIL | Ghi chú ≤ 15 từ (URL đích + thông báo/lỗi) |
Cuối: tổng x/10; nếu FAIL ghi nguyên văn thông báo lỗi Sapo và request lỗi (tối đa 3 dòng).
Nhắc chủ shop: kiểm tra hộp thư cửa hàng có nhận email đặt lịch D1–D4 (nội dung có Ngày đến/Khung giờ).
```
