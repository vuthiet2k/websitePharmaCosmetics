# UNDERSTANDING-CHAT-AI-2 — Chatbot /chat-ai, đợt yêu cầu thứ hai (30/11/2026)

Trạng thái: **CONFIRMED** (30/11/2026) — chủ dự án xác nhận bản hiểu, chọn «làm theo đề xuất của BA» cho Q1–Q4. SPEC + thẻ: `SPEC-CHAT-AI-2-2026-11-30.md`.
Chốt: Q1 bộ chip đợt hai (cấu hình `ai_chat_chips`) · Q2 đội soạn nháp thận trọng trong cấu hình, công tắc «đã duyệt» mặc định TẮT, tắt thì không hiện · Q3 mở trang đặt lịch hiện có · Q4 ẩn giá, giữ «Xem chi tiết».
Mở rộng đợt một (`docs/specs/SPEC-CHAT-AI-2026-11-30.md`, BA khác lập — không làm lại).
Theo dặn của chủ dự án (qua điều phối): BA chỉ chốt nghiệp vụ; hiện trạng mã do đội kiểm khi làm.

## Lời chủ dự án
Trích nguyên văn: xem tin nhắn 30/11/2026 «Yêu cầu nâng cấp UI/UX & Chất lượng trả lời Chatbot Pharma Cosmetics (/chat-ai)», mục 1–4.

## Bản hiểu theo hạng mục

| Mã | Nguồn | BA hiểu | Tiêu chí AC (dự kiến, chốt sau khi xác nhận) |
|---|---|---|---|
| 1a | explicit | Sản phẩm trong khung chat hiện thành thẻ: ảnh vuông, tên rút gọn, giá thật (giá giảm + giá gốc gạch khi đang khuyến mãi), 1 dòng lý do, nút «Xem chi tiết», «Thêm vào giỏ» (chỉ khi không phải chọn biến thể). Bỏ dòng «(xem giá và thành phần chi tiết…)». | AC-1a.1 ảnh/giá lấy từ dữ liệu sản phẩm thật của cửa hàng, không có thì không hiện (ANTI-FAB). AC-1a.2 SP có nhiều biến thể ⇒ chỉ «Xem chi tiết». AC-1a.3 SP kê đơn/không bán online ⇒ không có «Thêm vào giỏ» (inferred). AC-1a.4 dòng lý do chỉ hiện khi có nguồn/duyệt (xem Q2). |
| 1b | explicit | Câu trả lời về cửa hàng / đặt lịch / cảnh báo kích ứng kèm nhóm 3 nút: «Đặt lịch trị liệu 1:1», «Gọi <số>», «Chat Zalo». | AC-1b.1 số điện thoại, Zalo, đường đặt lịch lấy từ cấu hình cửa hàng, không ghi cứng (inferred). AC-1b.2 nút ≥ 44px, màu thương hiệu (UI-STANDARD, UI-BRAND). |
| 2a | explicit | Hỏi chu trình/routine ⇒ trả bước Sáng/Tối (Làm sạch → Dưỡng/Treatment → Chống nắng), mỗi bước kèm thẻ SP. | AC-2a.1 câu «chu trình skincare tối giản cho da hỗn hợp thiên dầu» ra 2 khối Sáng/Tối có thẻ SP. Chữ hướng dẫn từng bước cần duyệt (Q2). |
| 2b | explicit | Hỏi tìm SP theo vấn đề da ⇒ 2–3 gạch đầu dòng tư vấn ngắn rồi 3 thẻ SP. | AC-2b.1 với mụn, nám, phục hồi sau peel, chống nắng. Nội dung gạch đầu dòng là nội dung y dược ⇒ cần nguồn/duyệt (Q2, RULE-P0-02, ANTI-FAB). |
| 2c | explicit | Tách 2 mẫu cảnh báo: thai kỳ (giải thích nguyên tắc tránh Retinoids/hoạt chất rủi ro rồi mới mời liên hệ Chuyên gia) và kích ứng/đỏ rát (tạm ngừng, làm dịu, theo dõi dấu hiệu nặng, nút liên hệ). | AC-2c.1 «đang mang bầu có dùng được retinol không» ⇒ mẫu thai kỳ, không gợi ý SP. AC-2c.2 «da bị đỏ rát sau khi dùng BHA» ⇒ mẫu kích ứng + nhóm nút 1b. Lời giải thích thai kỳ cần duyệt (Q2). |
| 3 | explicit | 3 SP + 2 bài viết bám đúng nhóm nhu cầu. | AC-3.1 «viên uống chống nắng nội sinh» ⇒ không ra bài về peel/viên uống trị nám, SP thứ 3 cùng nhóm. Đội tự lập bộ câu thử chuẩn khi làm. |
| Trùng | explicit | Lọc trùng biến thể, timeout + «Thử lại», lưu lịch sử + «Cuộc trò chuyện mới», chip bấm nhanh: **đã nằm trong đợt một, giữ nguyên**. | Riêng chữ chip: đợt hai đề xuất khác đợt một ⇒ Q1. |

## Ghi chú cho đội (kiểm hiện trạng khi làm — không phải việc BA)
- Nguồn ảnh/giá cho thẻ: hai hướng (i) trang chat đọc dữ liệu sản phẩm thật của cửa hàng theo đường dẫn SP lúc hiển thị — giá luôn đúng, tốn thêm lượt tải; (ii) nhúng ảnh/giá vào chỉ mục — nhanh nhưng phải cập nhật lại mỗi khi giá đổi, dễ lệch. Mặc định đề xuất (i) vì giá phải là giá thật. Đội kiểm khả thi khi làm.
- «Thêm vào giỏ» từ trang chat (trang nhúng iframe, layout riêng): đội kiểm cách thêm giỏ hiện có của theme và cách báo giỏ ở trang cha.
- Đã gửi thử lên máy chủ thật 30/11 (một lần, để biết chất lượng gợi ý mục 3): «viên uống chống nắng nội sinh» ⇒ SP thứ 3 là viên uống trị nám, 2 bài viết về Mesopeel và nội tiết — đúng như chủ dự án phản ánh. Đội đo lại khi làm.
- Máy chủ chat tự lên production khi push `hugopc_dev` ⇒ không push khi chưa có lệnh riêng (GIT-1).

## Câu hỏi mơ hồ (open_questions)
- Q1. Chip: dùng bộ đợt hai («Da dầu mụn dùng gì?», «KCN cho da nhạy cảm», «Routine tối giản», «Đặt lịch soi da 1:1») hay bộ đợt một («Tìm kem chống nắng», «Quy trình phục hồi da», «Soi da bằng ảnh», …)?
- Q2. (Điểm dừng) Nội dung y dược — dòng lý do trên thẻ, 2–3 gạch tư vấn, các bước routine, lời giải thích thai kỳ/Retinoids: chủ dự án/Chuyên gia cung cấp hoặc duyệt chữ, hay đội soạn bản nháp thận trọng (chỉ nguyên tắc chung) để Chuyên gia duyệt trước khi lên? Chưa duyệt thì không hiện.
- Q3. Nút «Đặt lịch trị liệu 1:1» mở trang đặt lịch hiện có của web, đúng không?
- Q4. Khi không lấy được giá thật (lỗi mạng, SP hết hàng/ngừng bán): ẩn giá và chỉ giữ «Xem chi tiết», hay bỏ hẳn thẻ đó?
