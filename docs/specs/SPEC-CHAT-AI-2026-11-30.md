# SPEC-CHAT-AI-2026-11-30 — Cập nhật chatbot /chat-ai

Trạng thái: **ĐÃ XÁC NHẬN** (chủ dự án 30/11/2026: «ok xác nhận, làm đi»). Hiểu vấn đề: `UNDERSTANDING-CHAT-AI-2026-11-30.md`.
Đã duyệt: thêm 3 ô chữ mới + đổi chip (điểm dừng schema đã qua); timeout 12 s; lịch sử sessionStorage; ảnh da không lưu.
**Không commit/push** — chủ dự án ra lệnh riêng (push `hugopc_dev` = Worker lên production). Rule áp dụng: UI-0, UI-2.9, UI-9 (icon `ui_icon` theo UI-STANDARD), RULE-P0-02, ANTI-FAB.

## Baseline (đã đọc)
- B1 `templates/page.chat.bwt:249` `fetch(ENDPOINT, …)` **chưa có** timeout/AbortController; lỗi ⇒ `errorBubble()` (233-237) + `addContact()` Gọi/Zalo (208-232); **chưa có** nút «Thử lại».
- B2 `history` chỉ trong bộ nhớ (dòng ~137); header (35-42) chỉ có nút đóng `data-chat-close`; **chưa có** nút cuộc trò chuyện mới.
- B3 Chip: `page.chat.bwt:47-54` đọc `settings.ai_chat_chips | default: 'Bạn có thể làm gì?;Soi da bằng ảnh;Làm quiz loại da;Địa chỉ và giờ mở cửa;Đặt lịch với chuyên gia'`; schema `configs/settings_schema.json:7106-7112` cùng default; `settings_data.json` **không** ghi `ai_chat_chips` (2 khối có `ai_chat_enable`: dòng ~265 và ~1077).
- B4 Worker: `wrangler.toml` `AI_TIMEOUT_MS=6000`; `index.js:325-359` gọi nối tiếp `llmRewrite` rồi `llmChoose` (tới ~12 s); `search` 184-209 đọc mảnh chỉ mục tuần tự. Đo 30/11: câu dài 6,5 / 6,7 / 12,2 s, có lần 20 s.
- B5 `pick()` `index.js:318-322`, `app/main.py:304-318` lấy `hits[:k]` không lọc trùng ⇒ «sữa rửa mặt cho da dầu mụn» trả 2/3 gợi ý Dermafirm 250ML/1000ml.

## Hợp đồng chung (để T1 và T2 chạy song song)
3 ô chữ mới, `type: text`, đặt ngay sau `ai_chat_chips` trong schema; template đọc bằng `settings.<id> | default:` với **đúng** chuỗi default dưới đây:

| id | label (schema) | default |
|---|---|---|
| `ai_chat_timeout_msg` | Câu báo khi trả lời chậm (quá 12 giây) | `Dạ em đang phản hồi chậm hơn bình thường. Bạn bấm «Thử lại» hoặc liên hệ trực tiếp với cửa hàng giúp em nhé ạ:` |
| `ai_chat_retry_label` | Chữ nút «Thử lại» | `Thử lại` |
| `ai_chat_new_label` | Chữ nút «Cuộc trò chuyện mới» | `Cuộc trò chuyện mới` |

Chip mới (`ai_chat_chips`): `Da dầu mụn dùng gì?;Tìm kem chống nắng;Quy trình phục hồi da;Soi da bằng ảnh`.

## Tiêu chí
| ID | Loại | Mong đợi | Cách kiểm |
|---|---|---|---|
| CH-01 | explicit | `fetch` chat dùng `AbortController`, hủy sau **12 000 ms**; gỡ 3 chấm; hiện bong bóng `ai_chat_timeout_msg` | Playwright `route` trả chậm 20 s ⇒ bong bóng lỗi xuất hiện ≤ 13 s |
| CH-02 | explicit | Mọi bong bóng lỗi (timeout, mạng, 5xx, 429) có nút `ai_chat_retry_label` (≥44px, Tailwind) **và vẫn giữ** Gọi/Zalo; bấm ⇒ gửi lại đúng câu, **không** thêm bong bóng khách lần 2, nút bị vô hiệu sau khi bấm | bấm Thử lại ⇒ 1 request mới, đếm bong bóng khách không đổi |
| CH-03 | inferred | Worker: tổng thời gian LLM có trần (bỏ `llmChoose`/`llmRewrite` còn lại khi đã dùng ngân sách, đề xuất ≤ 7 s tổng); đọc mảnh chỉ mục song song (`Promise.all`); câu mẫu «Mình bị da dầu mụn thì nên chăm sóc da và sản phẩm như thế nào?» trả ≤ 8 s | `wrangler dev` hoặc preview: curl 5 lần, ghi thời gian từng lần |
| CH-04 | explicit | Lịch sử (bong bóng chữ + `history`) lưu `sessionStorage` khoá `pc_chat_v1`; F5 vẫn còn; đóng tab là mất; **không** lưu ảnh/dataURL/kết quả soi da kèm ảnh; lỗi storage (chế độ riêng tư) không làm vỡ chat; giới hạn ≤ 30 lượt | F5 ở 1440 và 390; `JSON.stringify(sessionStorage)` không chứa `data:image` |
| CH-05 | explicit | Nút `ai_chat_new_label` ở header (góc trên, cạnh nút đóng), ≥44×44px, `aria-label`; bấm ⇒ xoá khoá storage, xoá log về lời chào + lưu ý + hiện lại chip | bấm ⇒ `sessionStorage.getItem('pc_chat_v1') === null`, chip hiện lại |
| CH-06 | explicit | Lọc trùng biến thể dung tích **trước** khi lấy top 3, cùng một quy tắc ở `index.js` và `main.py`: khoá = tiêu đề thường hoá (lowercase, bỏ nội dung trong ngoặc, bỏ cụm số+đơn vị `ml|l|g|gr|kg|oz|viên|miếng`, gộp khoảng trắng); giữ bản đứng trước. JS: lọc trên danh sách ứng viên **trước** `llmChoose` | câu «sữa rửa mặt cho da dầu mụn» ⇒ 3 SP khác dòng (cả Python lẫn Worker) |
| CH-07 | explicit | Có test đơn vị cho hàm khoá (250ML vs 1000ml, «( 1000ML)», không có dung tích); cập nhật `tests/golden_replies.json` bằng `UPDATE_GOLDEN=1`; pytest + parity (39 kiểm tra) PASS | lệnh ở thẻ T3, exit 0 |
| CH-08 | explicit | 3 ô mới có trong schema (đúng id/default ở bảng trên); `ai_chat_chips` default = 4 chip da ở **schema + template**, và ghi giá trị vào **cả 2 khối** `settings_data.json` (cạnh `ai_chat_enable` ~265 và ~1077) | parse JSON + `lint:config` + grep id |
| CH-09 | explicit | Gõ `<b>test</b>`, `<script>alert(1)</script>`, `<img src=x onerror=alert(1)>` ⇒ hiện nguyên chữ, không chạy, không in đậm (cả bong bóng khách và khi khôi phục từ sessionStorage) | trình duyệt, Console không có alert |
| CH-10 | explicit | 390×844: không tràn ngang, header đủ chỗ cho tiêu đề + 2 nút; Console không lỗi, Network request chat có status khi gửi câu dài | Playwright 390×844 + ghi log console/network |
| CH-11 | explicit | Menu «+»: tải ảnh chạy được; camera soi da chạy được — máy không có webcam ⇒ «chưa xác minh» | thử tay |

## Thẻ việc
| Thẻ | owner | File được ghi (duy nhất) | AC | Phụ thuộc | Song song |
|---|---|---|---|---|---|
| T1 | fe-feature | `templates/page.chat.bwt` | CH-01, CH-02, CH-04, CH-05, CH-08 (phần default template), CH-09 | không (dùng hợp đồng chung) | có, với T2/T3 |
| T2 | fe-core | `configs/settings_schema.json`, `configs/settings_data.json` | CH-08 | không | có, với T1/T3 |
| T3 | **phiên chính** (không vai nào có quyền ghi `PHARMA COSMETIC AI/` — thẻ do phiên chính thực hiện theo đúng SPEC) | `PHARMA COSMETIC AI/cloudflare/src/index.js`, `PHARMA COSMETIC AI/cloudflare/wrangler.toml` (nếu chỉnh `AI_TIMEOUT_MS`), `PHARMA COSMETIC AI/app/main.py`, `PHARMA COSMETIC AI/tests/test_app.py`, `PHARMA COSMETIC AI/tests/golden_replies.json`, `PHARMA COSMETIC AI/cloudflare/test/parity.test.mjs` (chỉ khi cần thêm ca) | CH-03, CH-06, CH-07 | không | có, với T1/T2 |
| T4 | phiên chính (kiểm trình duyệt) + ba-lead nghiệm thu | không ghi mã | CH-09, CH-10, CH-11, xác nhận CH-01/02/04/05 | T1, T2, T3 | không |

Ghi chú T1: chữ mới truyền vào JS qua `data-*` trên `#pc-chat` (`| escape`) — không ghi cứng chuỗi trong JS; icon nút mới qua `ui_icon` (vd `rotate-ccw`/`plus` nếu đã có trong `ui_icon`, không có thì chỉ chữ, ghi RFC cho fe-core); khôi phục lịch sử dựng DOM bằng `textContent`/`renderReply`, **cấm** `innerHTML` với dữ liệu storage. Không `style=""`/`<style>`.
Ghi chú T3: hàm khoá dòng sản phẩm đặt tên giống nhau ở 2 bản (`product_line_key` / `productLineKey`), giữ parity.

## Lệnh tự kiểm
```bash
# T1
node scripts/lint-guardrails.js --strict && npm run lint:liquid-globals && npm run build:pc && git status --porcelain
# T2
node -e "JSON.parse(require('fs').readFileSync('configs/settings_schema.json','utf8'));JSON.parse(require('fs').readFileSync('configs/settings_data.json','utf8'))"
npm run lint:config && grep -c "ai_chat_timeout_msg\|ai_chat_retry_label\|ai_chat_new_label" configs/settings_schema.json
# T3 (trong "PHARMA COSMETIC AI/")
UPDATE_GOLDEN=1 python -m pytest -k golden && python -m pytest -q
cd cloudflare && node --test test/parity.test.mjs test/llm.test.mjs   # 39 kiểm tra parity PASS
# Nghiệm thu chung
node scripts/compliance-lint.js && npm run audit:ui
```

## Việc phiên chính kiểm bằng trình duyệt (T4)
1. `/chat-ai` 1440 và 390×844: 4 chip da hiện, bấm chip gửi câu.
2. Chặn route API chậm 20 s ⇒ ≤ 13 s hiện câu chậm + «Thử lại» + Gọi/Zalo; bấm Thử lại ⇒ không nhân đôi bong bóng.
3. Gửi câu dài mẫu: ghi thời gian, Console, Network.
4. F5 giữ lịch sử; «Cuộc trò chuyện mới» xoá sạch; storage không có `data:image`.
5. Chuỗi HTML/script hiện dạng chữ (cả sau F5).
6. Menu «+» tải ảnh; camera (không webcam ⇒ «chưa xác minh»).

## open_questions
- Q2 (không chặn): chủ dự án thử trên domain thật hay preview.
- Push/deploy: chờ lệnh riêng của chủ dự án.

## Nghiệm thu
Ngày 30/11/2026 — BA đối chiếu bằng chứng phiên chính (localhost:3015, trình duyệt thật). BA không đọc mã.

| ID | Quan sát | Bằng chứng | Trạng thái |
|---|---|---|---|
| CH-01 | API treo ⇒ huỷ ở 12,018 s, gỡ 3 chấm, hiện câu chậm + Thử lại + Gọi/Zalo | giả lập API treo | đạt (phía trang) |
| CH-02 | Lỗi mạng hiện Thử lại (45px) + Gọi + Zalo | giả lập lỗi mạng | đạt phần hiển thị · **chưa xác minh** bấm Thử lại gửi lại đúng câu, không nhân đôi bong bóng, nút bị khoá |
| CH-03 | Mã đọc chỉ mục song song, trần LLM 7 s (theo phiên chính) | chưa đo được | **chưa xác minh** (chỉ đo sau khi máy chủ cập nhật) |
| CH-04 | Lưu pc_chat_v1, F5 dựng lại đủ, không data:image | sessionStorage | đạt · **chưa xác minh** giới hạn ≤30 lượt |
| CH-05 | Nút làm mới 44×45 (1440/390), bấm xoá storage, về lời chào, chip hiện lại | trình duyệt | đạt |
| CH-06/07 | 3 SP khác dòng; pytest 25 qua, parity 40 qua, Python = JS, file vàng cập nhật | lệnh test | đạt |
| CH-08 | 4 chip da 1440/390 cao 45px; 3 ô mới có schema + data; lint:config không báo 3 ô này | trình duyệt + lint | đạt |
| CH-09 | `<b>`/`<script>` hiện nguyên chữ, cả sau F5 | trình duyệt | đạt (chưa thử riêng chuỗi `<img onerror>`) |
| CH-10 | 390×844 không tràn, 1 H1, nút làm mới trong khung | trình duyệt | đạt |
| CH-11 | Tải ảnh, camera | — | **chưa xác minh** (máy không có webcam; chưa thử tải ảnh) |

Kết luận BA: phần chạy được tại máy cần bổ sung CH-02 (bấm Thử lại) và CH-04 (≤30 lượt) trước khi push; CH-03, độ trễ thật CH-01, CH-11 phụ thuộc máy chủ thật/webcam ⇒ không chặn, kiểm ngay sau push và báo chủ dự án.
