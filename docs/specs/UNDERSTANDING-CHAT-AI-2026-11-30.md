# UNDERSTANDING-CHAT-AI-2026-11-30 — Cập nhật chatbot /chat-ai

Trạng thái: WAITING_CONFIRM (chưa giao thẻ). Nguồn: tin nhắn chủ dự án 30/11/2026 (nguyên văn ở phiên chính).
Code đã đọc: `templates/page.chat.bwt` (toàn bộ), `PHARMA COSMETIC AI/cloudflare/src/index.js` (toàn bộ), `cloudflare/src/llm.js:36-60`,
`cloudflare/wrangler.toml`, `app/main.py:295-320`, `configs/settings_schema.json` (khối Chat AI ~7060-7130), `data/knowledge_base.json` (lọc tiêu đề).

## Hiện trạng (đã đọc / đã đo)
- H1 fetch chat: `page.chat.bwt:249` — `fetch(ENDPOINT, …)` **không** có timeout/AbortController. Có `.catch` báo lỗi + nút Gọi/Zalo (`errorBubble`, `addContact` dòng 204-237), **không** có nút «Thử lại».
- H2 Worker: tầng LLM `wrangler.toml` `AI_LLM="on"`, `AI_TIMEOUT_MS=6000`; mỗi lần gọi LLM tối đa 6 s (`llm.js:39-58`). Luồng `index.js:325-359`: có thể gọi **2 lần** LLM nối tiếp (`llmRewrite` rồi `llmChoose`) ⇒ tới ~12 s + đọc mảnh chỉ mục tuần tự (`search` dòng 184-209, `await` từng từ khoá).
- H3 Đo thật 30/11 (curl, Origin pharmacosmetics-vn.com): câu dài → 200 sau **6,5 s / 6,7 s / 12,2 s**, `X-Answer-Source: static` (LLM quá hạn rồi rơi về bản tĩnh); câu ngắn → 6,3 s. Một lần GET `/` treo hết 20 s (lần sau 0,24 s). ⇒ chưa tái hiện treo vô hạn; có độ trễ 6–12 s và lúc chập chờn.
- H4 Lịch sử: biến `history` trong bộ nhớ (`page.chat.bwt:137`), **không** lưu sessionStorage/localStorage; **không** có nút cuộc trò chuyện mới (header dòng 35-42 chỉ có nút đóng khi nhúng iframe).
- H5 Trùng dung tích: `pick()` `index.js:318-322` và `main.py:304-318` lấy `hits[:k]` không lọc trùng. Dữ liệu: 2 bản «DERMAFIRM PURIFYING AC EXOSOME CLEANSER … 250ML» và «… 1000ml» là 2 sản phẩm/URL riêng; dung tích viết lẫn «250ML», «1000ml», «( 1000ML)», hoặc không ghi. 615/5586 tiêu đề SP có dung tích. Đo thật câu «sữa rửa mặt cho da dầu mụn» ⇒ 2/3 gợi ý đầu trùng dòng (khớp lời chủ dự án). `main.py` không có tầng LLM — lọc trùng phải đặt **trước** `llmChoose` ở JS (trên 8 ứng viên) và trước `[:k]` ở Python.
- H6 Chip: **đã có** — `page.chat.bwt:47-54`, ô `ai_chat_chips` (schema ~7108, commit e922a01), mặc định 5 chip «Bạn có thể làm gì?;Soi da bằng ảnh;Làm quiz loại da;Địa chỉ và giờ mở cửa;Đặt lịch với chuyên gia»; `settings_data.json` không ghi đè. Chip nằm dưới lời chào, biến mất sau câu hỏi đầu. Nội dung chip hiện là câu chức năng, không phải câu về da như chủ dự án ví dụ ⇒ có thể chủ dự án thấy theme cũ, hoặc nhìn không ra là chip.
- H7 Escape: chữ khách dùng `textContent` (dòng 241); trả lời API dựng bằng DOM (`inline`/`renderReply` 169-191), link chỉ nhận `/` hoặc `https://` ⇒ thiết kế an toàn; **chưa kiểm** trên trình duyệt.
- H8 Deploy: Worker gắn Workers Builds, production branch `hugopc_dev` (`HUONG-DAN-CAI-DAT-CLOUDFLARE.md:42`) ⇒ push là lên production.

## Tiêu chí (dự kiến, chờ xác nhận)
| ID | Loại | Nguồn | Kết quả mong đợi | Cách kiểm |
|---|---|---|---|---|
| AC-1.1 | explicit | mục 1 | fetch chat có AbortController, quá 12 s thì hủy, gỡ 3 chấm | Playwright chặn route trả chậm 20 s ⇒ ≤ 13 s hiện bong bóng lỗi |
| AC-1.2 | explicit | mục 1 | Bong bóng lỗi/timeout có nút «Thử lại» gửi lại đúng câu đó + giữ nút Gọi/Zalo; chữ theo giọng «Dạ… em – bạn» | bấm Thử lại ⇒ gửi lại 1 lần, không nhân đôi bong bóng khách |
| AC-1.3 | inferred | mục 1, H2/H3 | Worker trả lời câu dài ≤ ~8 s ở p95: tổng ngân sách LLM có trần (vd bỏ rewrite khi đã hết ngân sách / giảm `AI_TIMEOUT_MS`), đọc mảnh chỉ mục song song | curl 10 lần câu dài trên preview, ghi thời gian |
| AC-2.1 | explicit | mục 2 | Lịch sử (bong bóng + `history`) lưu sessionStorage, F5/quay lại vẫn còn; ảnh soi da không lưu (riêng tư) | F5 trên 1440/390 |
| AC-2.2 | explicit | mục 2 | Nút «Cuộc trò chuyện mới» góc trên header, ≥44px, xoá lưu trữ + về lời chào + hiện lại chip | bấm ⇒ storage rỗng |
| AC-3.1 | explicit | mục 3 | Lọc trùng theo dòng gốc (bỏ dung tích/ngoặc trong tiêu đề) trước khi lấy top 3, ở **cả** `index.js` và `main.py` | câu «sữa rửa mặt cho da dầu mụn» ⇒ 3 SP khác dòng |
| AC-3.2 | explicit | quy trình | Cập nhật `tests/golden_replies.json`; `pytest` + `node test/parity.test.mjs` PASS | exit 0 |
| AC-4.1 | explicit | mục 4 | 3–4 chip câu về da, cấu hình qua `ai_chat_chips` (đổi default + giá trị) — **điểm dừng schema/data** | xem 390px |
| AC-5.1 | explicit | mục 5 | `<b>test</b>`, `<script>` hiện dạng chữ, không chạy | trình duyệt |
| AC-5.2 | explicit | mục 5 | 390×844 không tràn; Console không lỗi khi gửi câu dài | audit:ui + log |
| AC-5.3 | explicit | mục 5 | 2 luồng menu «+» (tải ảnh, camera) chạy được | thử tay, camera cần máy có webcam ⇒ có thể «chưa xác minh» |

Chữ hiển thị mới (thông báo quá hạn, nút Thử lại, nút Cuộc trò chuyện mới) — đề xuất thêm ô `ai_chat_*` ⇒ điểm dừng schema, chờ chủ dự án.

## Câu hỏi / giả định
- G1 timeout 12 s; G2 sessionStorage (đóng tab là mất — riêng tư hơn); G3 chip mặc định: «Da dầu mụn dùng gì?;Tìm kem chống nắng;Quy trình phục hồi da;Soi da bằng ảnh».
- Q1 Đồng ý thêm 3 ô cấu hình chữ mới + đổi chip mặc định?
- Q2 Anh/chị thử trên địa chỉ nào (domain thật hay preview)? — để đối chiếu bản theme đang chạy (chip).
- Q3 Cho phép push `hugopc_dev` (Worker lên production) sau khi nghiệm thu?
