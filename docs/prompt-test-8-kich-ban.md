# Prompt test nhanh — 8 kịch bản (chỉ màn máy tính)

Dán nguyên khối dưới đây cho agent có trình duyệt.

```text
Test E2E bản xem thử Sapo của Pharma Cosmetics. URL gốc: <DÁN_LINK_XEM_THỬ>.
Viewport cố định 1440x900 (desktop). KHÔNG test mobile.
Bỏ qua thanh toolbar dưới đáy trang — đó là thanh của Sapo preview, không phải lỗi.
Tiết kiệm token: đọc trang bằng text/DOM, chỉ chụp màn hình khi FAIL. Không giải thích dài.
Không thanh toán, không nhập thông tin thật; form dùng dữ liệu test: "Test QA", 0900000000, qa@example.com.

K1 Đặt lịch — hợp lệ: /pages/dat-lich-tu-van → điền đủ form, tick đồng ý, gửi.
   PASS nếu có thông báo thành công, không lỗi console.
K2 Đặt lịch — thiếu dữ liệu: gửi form trống / SĐT sai.
   PASS nếu báo lỗi đúng ô, không gửi đi.
K3 Tìm kiếm có kết quả: ô tìm trên header gõ "serum" → Enter.
   PASS nếu trang kết quả có ≥1 thẻ SP, tên/giá/ảnh hiển thị, bấm thẻ mở đúng trang SP.
K4 Tìm kiếm không kết quả: gõ "zzqqxx".
   PASS nếu có thông báo không tìm thấy, bố cục không vỡ.
K5 Chat AI theo nhu cầu: mở trang chat, hỏi "Da dầu mụn, nên dùng sản phẩm nào?".
   PASS nếu trả lời tiếng Việt, có gợi ý SP kèm link bấm được, link mở đúng SP.
K6 Chat AI hỏi tiếp: hỏi thêm "Có loại nào dưới 500.000đ không?".
   PASS nếu trả lời giữ ngữ cảnh, giá gợi ý ≤ 500.000đ. Nếu lỗi: có icon thử lại nhỏ cạnh tin.
K7 Trang chi tiết SP — gợi ý: mở 1 SP từ K3. Cuộn hết trang.
   PASS nếu thấy: thẻ thông tin + thẻ mô tả tách riêng; "Sản phẩm liên quan" và
   "Có thể bạn thích" mỗi khối 1 hàng Swiper, nút/kéo chuyển được; không chứa chính SP đang xem.
K8 SP đã xem + bài viết liên quan: mở SP thứ 2 khác.
   PASS nếu khối "Sản phẩm đã xem" có SP ở K7; khối bài viết liên quan có ≥1 bài, link mở được;
   tiêu đề các khối cùng màu/cỡ, nền các khối xen kẽ.

Báo cáo đúng dạng bảng, không thêm gì khác:
| K | PASS/FAIL | Ghi chú ≤ 15 từ (URL + lỗi nếu FAIL) |
Cuối bảng: tổng PASS x/8 và lỗi console (nếu có, tối đa 3 dòng).
```
