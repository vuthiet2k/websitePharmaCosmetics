# Kịch bản kiểm thử trên laptop — bản theme 03/12/2026

Gói theme: `exports/sapo-theme-1.0.0.zip` (2,10 MB, 349 file, validate PASS).

Thiết lập trước khi chạy:
- Tải gói lên Sapo bằng «Thêm mới theme», rồi bấm «Xem thử».
- Trong Sapo admin, chọn khung giao diện `hoat-chat` cho 1 danh mục hoạt chất (ví dụ Adapalene).
- **Bản xem thử luôn có thanh công cụ Sapo ở đáy màn hình. Đó không phải lỗi, không ghi nhận.**
- Chỉ test laptop: cửa sổ rộng khoảng 1280–1440px.

---

## A. Bảng liên hệ (robot góc phải dưới)
1. Lúc tải trang, robot GIF hiện và đang chuyển động.
2. Bấm robot: các mục liên hệ bật ra cạnh robot, chạy lần lượt kiểu Telegram, có lớp phủ mờ nhẹ. Bảng không nằm giữa màn hình.
3. Bấm lại robot, bấm ra ngoài, hoặc bấm nút X: bảng đóng, robot vẫn hiện.
4. Bấm từng mục (Zalo / Gọi / Messenger…): mở đúng đích (link hoặc tab mới).
5. Đang mở bảng thì bấm nút chat AI: bảng liên hệ tự đóng, khung chat mở.

## B. Trang chủ — khối «Trước & Sau»
1. Góc phải đầu khối có nút «Xem tất cả»; bấm thì sang `/blogs/truoc-va-sau`.
2. Hai mũi tên trái/phải nằm hai bên băng video, không nằm trên tiêu đề.
3. Bấm mũi tên phải/trái: băng video trượt đúng chiều.
4. Không còn nút «Xem tất cả» thứ hai ở chỗ khác trong khối.
5. Bấm 1 thẻ video: video phát hoặc mở đúng bài ca đó.

## C. Danh mục dùng khung `hoat-chat`
1. Đầu trang có thẻ: trái là dòng «Pharma Cosmetics · Hoạt chất», tên hoạt chất viết hoa (H1) và đoạn giới thiệu; phải là video.
2. Video lấy từ video đã nhúng trong mô tả danh mục và phát được.
3. Bấm «Đọc bài chi tiết về … ↓»: trang cuộn xuống khối bài chi tiết.
4. Khối chi tiết là thẻ, không có khoảng trắng thừa. Bài dài có nút «Xem thêm / Thu gọn» hoạt động.
5. Không có mã giảm giá, 4 ô cam kết hay banner. Bộ lọc và lưới sản phẩm vẫn hiện bên dưới. Trang chỉ có 1 thẻ H1.

## D. Bộ lọc danh mục (thử ở danh mục lớn, ví dụ Tẩy trang)
1. Có đủ các nhóm Loại sản phẩm, Vấn đề da, Thành phần, Thương hiệu, Giá. Sau vài giây, cạnh mỗi lựa chọn hiện số sản phẩm.
2. Không lựa chọn nào hiện số 0; nhóm không còn lựa chọn nào thì bị ẩn.
3. Không có 2 lựa chọn trùng tên chỉ khác chữ hoa/thường ở Loại sản phẩm.
4. Tick 1 «Vấn đề da»: số sản phẩm trả về khớp với số đã hiện cạnh lựa chọn đó.
5. Mức cao nhất của thanh giá bằng giá sản phẩm đắt nhất danh mục (làm tròn lên); lọc giá thì danh sách đổi theo. Kết hợp 2 tiêu chí rồi bỏ tick: danh sách trở lại như ban đầu.

## E. Chi tiết bài Trước & Sau (mở 1 bài trong `/blogs/truoc-va-sau`)
1. Đầu nội dung có khung video (dọc, căn giữa) và phát được. Bài không bị lặp video lần 2.
2. Cột phải (đặt lịch) vẫn còn, form đặt lịch hiện đủ. Nhãn và khối «Phác đồ» vẫn còn.
3. Cuối bài có nguồn và từ khoá (nếu bài có).
4. Có nút chia sẻ Facebook, Zalo, «Sao chép liên kết», «In bài viết»; bấm «Sao chép liên kết» thì có thông báo đã chép.
5. Có mục «Bài viết liên quan» tối đa 6 bài, không trùng bài đang xem; bấm vào 1 bài thì mở đúng bài. Trang chỉ có 1 thẻ H1, không bị tràn ngang.

---

## Prompt dán cho Claude in Chrome

```
Bạn là tester giao diện. Hãy mở tab đang hiển thị trang xem thử theme Sapo của tôi (domain pharmacosmetics-vn.com, chế độ preview_theme).
LƯU Ý: Ở đáy màn hình có thanh công cụ xem thử của Sapo — đó KHÔNG phải lỗi, bỏ qua. Chỉ test màn laptop (cửa sổ ~1280–1440px), không test mobile.
Không đăng nhập, không gửi form đặt lịch, không thêm vào giỏ, không bấm thanh toán. Chỉ xem, bấm, cuộn, và đọc DOM/console.

Tìm sẵn URL: trang chủ; 1 danh mục đang dùng khung hoat-chat (tôi điền: <DÁN URL DANH MỤC HOẠT CHẤT>); danh mục Tẩy trang; 1 bài trong /blogs/truoc-va-sau.
Giữ nguyên tham số preview của theme khi chuyển trang (nếu mất, quay lại tab gốc).

Chạy 25 kịch bản sau, mỗi kịch bản ghi PASS / FAIL / KHÔNG KIỂM ĐƯỢC + 1 dòng mô tả thực tế (nếu FAIL: điều thấy được, vị trí, lỗi console nếu có):

A. Bảng liên hệ (robot góc phải dưới)
A1 Robot GIF hiện, có chuyển động khi tải trang.
A2 Bấm robot: các mục liên hệ bật ra CẠNH robot, xuất hiện lần lượt, có lớp phủ mờ; không nằm giữa màn hình.
A3 Bấm lại robot / bấm ra ngoài / nút X: bảng đóng, robot vẫn hiện.
A4 Bấm từng mục liên hệ: mở đúng đích (ghi lại href từng mục).
A5 Đang mở bảng thì bấm nút chat AI: bảng tự đóng, khung chat mở.

B. Trang chủ – khối «Trước & Sau»
B1 Góc phải đầu khối có «Xem tất cả», dẫn tới /blogs/truoc-va-sau.
B2 Hai mũi tên nằm hai bên băng video (không ở trên tiêu đề).
B3 Bấm mũi tên phải/trái: băng trượt đúng chiều.
B4 Không có nút «Xem tất cả» thứ hai trong khối.
B5 Bấm 1 thẻ video: phát hoặc mở đúng bài.

C. Danh mục khung hoat-chat
C1 Thẻ đầu trang: trái = «Pharma Cosmetics · Hoạt chất» + tên hoạt chất viết hoa (H1) + đoạn giới thiệu; phải = video.
C2 Video phát được (ghi src iframe).
C3 Bấm «Đọc bài chi tiết về … ↓» thì cuộn xuống khối chi tiết.
C4 Khối chi tiết dạng thẻ, không khoảng trắng lớn; nút «Xem thêm/Thu gọn» hoạt động (nếu có).
C5 Không có mã giảm giá / 4 ô cam kết / banner; bộ lọc + lưới SP vẫn có; đếm số thẻ h1 (phải = 1).

D. Bộ lọc (danh mục Tẩy trang)
D1 Có nhóm Loại sản phẩm, Vấn đề da, Thành phần, Thương hiệu, Giá; chờ 5 giây, ghi số hiện cạnh vài lựa chọn.
D2 Không lựa chọn nào có số 0; ghi nhóm nào bị ẩn.
D3 Loại sản phẩm không có 2 mục trùng tên chỉ khác hoa/thường.
D4 Tick 1 lựa chọn Vấn đề da: số SP kết quả có khớp số hiện cạnh lựa chọn không (ghi 2 con số).
D5 Ghi giá cao nhất của thanh trượt giá; kéo/lọc giá thì danh sách đổi; tick 2 tiêu chí rồi bỏ hết thì danh sách trở về ban đầu.

E. Chi tiết bài Trước & Sau
E1 Đầu nội dung có khung video dọc căn giữa, phát được; không bị lặp video lần 2 trong bài.
E2 Cột phải đặt lịch còn, form hiện đủ; nhãn và khối «Phác đồ» còn.
E3 Cuối bài có nguồn / từ khoá (ghi rõ có hay không).
E4 Có Facebook, Zalo, «Sao chép liên kết», «In bài viết»; bấm Sao chép liên kết có thông báo.
E5 Có «Bài viết liên quan» (ghi số bài, ≤ 6, không trùng bài đang xem); bấm 1 bài mở đúng; đếm h1 (= 1); kiểm tra không tràn ngang (document.documentElement.scrollWidth <= innerWidth).

Cuối cùng, xuất kết quả DUY NHẤT trong 1 khối code để tôi copy, đúng định dạng:
KẾT QUẢ TEST LAPTOP – <ngày giờ> – độ rộng cửa sổ: <px>
URL đã dùng: trang chủ=..., hoạt chất=..., tẩy trang=..., bài T&S=...
A1 PASS – ...
...
E5 PASS – ...
LỖI CONSOLE (nếu có): ...
TỔNG: x PASS / y FAIL / z KHÔNG KIỂM ĐƯỢC
```
