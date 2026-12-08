# 8 kịch bản test tìm kiếm (chạy trên bản xem thử Sapo thật)

Bản xem thử: https://pharmacosmetics-vn.com/?previewThemeId=1187422
Mỗi kịch bản đo bằng script trên trang thật, không dựa vào dữ liệu giả của dev.

| # | Truy vấn | Kỳ vọng |
|---|----------|---------|
| 1 | `query=kem` | h1 «Kết quả tìm kiếm cho “kem”», có thẻ sản phẩm, số đếm khớp, phân trang đều |
| 2 | `query=name:("Dầu tẩy trang")` | h1 chỉ còn «Dầu tẩy trang», không lộ `name:(` |
| 3 | `query=name:(*serum*)` | h1 chỉ còn «serum», có kết quả |
| 4 | `query=zzqxw` (không có kết quả) | hiện trạng thái rỗng, không lặp redirect vô hạn |
| 5 | `query=dau tay trang` (không dấu) | không lỗi, h1 đúng từ khoá |
| 6 | `query=a"b<c>&d` (ký tự đặc biệt) | h1 không vỡ HTML, JS `var kw` không lỗi cú pháp |
| 7 | trang 2 của kịch bản 1 | giữ từ khoá, không ra cả cửa hàng |
| 8 | Bài viết liên quan có dấu tiếng Việt hoa | tiêu đề không còn `&#NNN;` hay `&amp;#NNN;` trên thẻ |

## Kết quả chạy 08/12/2026 (bản xem thử thật, chưa có commit 66c8e11)

- 1 đạt (h1 đúng, 12 thẻ + phân trang; tiêu đề bài viết vẫn lỗi entity ⇒ xem 8).
- 2 đạt ở lượt kiểm trước (h1 «Dầu tẩy trang»); lượt này chưa chạy lại.
- 3, 4, 5, 7 đạt (4: lùi về `broad=1&query=zzqxw` rồi hiện trạng thái rỗng, không lặp).
- 6 đạt ở nhánh 0 kết quả (h1 escape đúng); nhánh có kết quả chưa thử.
- 8 CHƯA đạt trên bản thật: `Đ&#202;M`, `L&#253;`… còn nguyên, chờ push 66c8e11.

Ghi chú: kịch bản 6 nghi ngờ lỗi từ `var kw = "{{ pc_search_keyword }}"` trong `templates/search.bwt`.
