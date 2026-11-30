# SPEC-CHAT-AI-2-2026-11-30 — Chatbot /chat-ai, đợt hai: thẻ sản phẩm, nút liên hệ, mẫu trả lời, gợi ý đúng nhóm nhu cầu

Trạng thái: **ĐÃ XÁC NHẬN** (30/11/2026, chủ dự án xác nhận bản hiểu `UNDERSTANDING-CHAT-AI-2-2026-11-30.md` và chọn «làm theo đề xuất của BA» cho Q1–Q4).
Nối tiếp đợt một `SPEC-CHAT-AI-2026-11-30.md` (timeout, Thử lại, lịch sử, lọc trùng dung tích): **giữ nguyên, không làm lại**; mọi thay đổi đợt hai không được làm hỏng CH-01…CH-11.
Rule áp dụng (trích mã, không chép lại): UI-0, UI-2.9, UI-BRAND, icon theo UI-STANDARD (`ui_icon`), vùng chạm ≥ 44px, RULE-P0-02 («Chuyên gia», không «bác sĩ»), ANTI-FAB, GIT-1.
**Không commit/push** khi chưa nghiệm thu và chưa có lệnh gọi tên nhánh — push `hugopc_dev` làm máy chủ chat lên production.

## 1. Quyết định của chủ dự án (không hỏi lại)
| Mã | Quyết định |
|---|---|
| Q1 | Chip = bộ đợt hai: `Da dầu mụn dùng gì?;KCN cho da nhạy cảm;Routine tối giản;Đặt lịch soi da 1:1`, cấu hình ở `ai_chat_chips`. |
| Q2 | Nội dung y dược (dòng lý do trên thẻ, 2–3 gạch tư vấn, hướng dẫn từng bước routine, lời giải thích thai kỳ/Retinoids, lời dặn khi kích ứng): đội soạn **bản nháp thận trọng** (chỉ nguyên tắc chung, «Chuyên gia», không «bác sĩ», không số liệu/công dụng bịa), đặt trong cấu hình, có công tắc «đã duyệt» **mặc định TẮT**. Tắt ⇒ web **không hiện** các đoạn này, chỉ hiện thẻ SP + nút. Chuyên gia bật sau khi duyệt. |
| Q3 | «Đặt lịch trị liệu 1:1» mở **trang đặt lịch hiện có** của web. |
| Q4 | Không lấy được giá thật (lỗi mạng, hết hàng, ngừng bán) ⇒ **ẩn giá**, giữ nút «Xem chi tiết». |

Quyết định bổ sung 30/11/2026 (phiên chính quyết thay chủ dự án, cho 3 điểm đội hỏi):
| Mã | Quyết định |
|---|---|
| Q5 | Nhãn «Sáng»/«Tối» của khối routine để **chữ cố định** trong template (không thêm trường). |
| Q6 | SP kê toa (danh mục `product_rx_collection`) ⇒ **ẩn giá và ẩn «Thêm vào giỏ»**, chỉ «Xem chi tiết». |
| Q7 | 3 SP kê đơn lọt bộ lọc `RX_RE` của máy chủ (Melacare Forte, Neo-Maxx Acne T20, Advanced BHA đặc trị mụn) và bài demo «mụn 1» ⇒ **chờ chủ dự án quyết**, đội không tự sửa (mục 8, OQ4–OQ5). |

Điểm dừng schema: chủ dự án đã duyệt việc đưa chip và nội dung Q2 vào cấu hình ⇒ các trường ở mục 4 được phép thêm. Trường **ngoài** bảng mục 4 ⇒ dừng, báo BA.

## 2. Baseline (nhìn từ người dùng — đội ghi baseline mã vào «Nhật ký thẻ» trước khi sửa)
- B1. SP trong khung chat hiện dạng chữ/đường dẫn, kèm dòng «(xem giá và thành phần chi tiết…)»; không ảnh, không giá, không nút giỏ.
- B2. Câu hỏi cửa hàng/đặt lịch/kích ứng chưa có nhóm 3 nút cố định; nút Gọi/Zalo hiện chỉ có ở bong bóng lỗi (đợt một).
- B3. Chưa có dạng trả lời routine Sáng/Tối; thai kỳ và kích ứng dùng chung một kiểu cảnh báo.
- B4. Đo máy chủ thật 30/11 (1 lần): «viên uống chống nắng nội sinh» ⇒ SP thứ 3 là viên uống trị nám; 2 bài viết về Mesopeel và nội tiết (lệch nhóm).
- B5. Chip đang là bộ đợt một (`Da dầu mụn dùng gì?;Tìm kem chống nắng;Quy trình phục hồi da;Soi da bằng ảnh`).

## 3. Hợp đồng dữ liệu Máy chủ chat → Trang chat (để T3 và T4 chạy song song)
Thêm vào phản hồi hiện có (không xoá trường cũ, không đổi nghĩa trường cũ). Cả Worker (`index.js`) và bản Python (`main.py`) trả **giống hệt**.

| Trường | Kiểu | Ý nghĩa |
|---|---|---|
| `kind` | `"products"` \| `"routine"` \| `"pregnancy"` \| `"irritation"` \| `"store"` \| `"other"` | Loại câu trả lời |
| `need` | `"mun"` \| `"nam"` \| `"phuc_hoi"` \| `"chong_nang"` \| `"nhay_cam"` \| `null` | Nhóm nhu cầu (dùng chọn SP/bài và dòng lý do) |
| `products` | mảng tối đa 3 `{ "url", "handle", "title" }` | SP gợi ý; **không** chứa giá/ảnh (giá/ảnh trang tự lấy lúc hiển thị — hướng (i)) |
| `articles` | mảng tối đa 2 `{ "url", "title" }` | Bài viết cùng nhóm |
| `routine` | `{ "am": [3 phần tử], "pm": [3 phần tử] }` hoặc `null`; mỗi phần tử `{ "step": 0..2, "product": {url,handle,title} \| null }` | Chỉ khi `kind = "routine"` |
| `contact` | `true` \| `false` | Hiện nhóm 3 nút liên hệ |

Quy định: `kind = "pregnancy"` ⇒ `products = []`, `routine = null`, `contact = true`. `kind = "irritation"` hoặc `"store"` ⇒ `contact = true`. Chữ y dược **không** do LLM sinh trong các khối mới — trang lấy từ cấu hình theo `kind`/`need`/`step`. Với `kind` = `products`/`routine`, câu dẫn hiển thị là câu trung tính từ cấu hình (mục 4), không dùng đoạn văn tư vấn tự sinh (inferred — để Q2 có hiệu lực). Muốn đổi tên/kiểu trường ⇒ báo BA sửa bảng này trước, không tự đổi một phía.

## 4. Diff cấu hình dự kiến (`configs/settings_schema.json` + cả 2 khối chat trong `settings_data.json`)
Đặt cạnh `ai_chat_chips`. Template đọc `settings.<id> | default:` đúng chuỗi default của schema.

| id | type | Có chịu công tắc duyệt? | default |
|---|---|---|---|
| `ai_chat_chips` (đổi default + giá trị) | text | không | `Da dầu mụn dùng gì?;KCN cho da nhạy cảm;Routine tối giản;Đặt lịch soi da 1:1` |
| `ai_chat_med_approved` | checkbox | — | `false` — label «Chuyên gia đã duyệt nội dung tư vấn (bật thì mới hiện trên web)» |
| `ai_chat_products_intro` | text | không | `Dưới đây là một số sản phẩm tại cửa hàng phù hợp với nhu cầu bạn hỏi:` |
| `ai_chat_routine_intro` | text | không | `Gợi ý chu trình tối giản theo buổi:` |
| `ai_chat_routine_am_steps` / `ai_chat_routine_pm_steps` | text (3 tên bước, cách nhau `;`) | không | Sáng `Làm sạch;Dưỡng/Treatment;Chống nắng` · Tối `Làm sạch;Dưỡng/Treatment;Dưỡng ẩm` (bước 3 buổi tối: inferred) |
| `ai_chat_routine_am_notes` / `ai_chat_routine_pm_notes` | textarea (mỗi dòng = lời dặn 1 bước) | **có** | bản nháp T1 |
| `ai_chat_tips_<need>` (5 trường: `mun`, `nam`, `phuc_hoi`, `chong_nang`, `nhay_cam`) | textarea (2–3 dòng = 2–3 gạch) | **có** | bản nháp T1 |
| `ai_chat_reason_<need>` (5 trường) | text (1 dòng lý do trên thẻ) | **có** | bản nháp T1 |
| `ai_chat_pregnancy_note` | textarea | **có** | bản nháp T1 |
| `ai_chat_irritation_note` | textarea | **có** | bản nháp T1 |
| `ai_chat_label_detail` / `ai_chat_label_cart` | text | không | `Xem chi tiết` / `Thêm vào giỏ` |
| `ai_chat_label_booking` / `ai_chat_label_call` / `ai_chat_label_zalo` | text | không | `Đặt lịch trị liệu 1:1` / `Gọi` / `Chat Zalo` |

Số điện thoại, Zalo, đường dẫn trang đặt lịch: **dùng trường cửa hàng đã có** (đội kiểm khi làm). Nếu nhãn Gọi/Zalo đã có trường từ trước ⇒ dùng lại, bỏ trường trùng. Nếu không có trường nào chứa đường dẫn trang đặt lịch ⇒ **dừng**, báo BA (không tự thêm).
Khi `ai_chat_med_approved` tắt: thai kỳ/kích ứng hiện câu cảnh báo an toàn **đang có** của đợt một + nhóm 3 nút; không hiện ô trống/tiêu đề rỗng.

## 5. Tiêu chí nghiệm thu
| ID | Nguồn | Mong đợi | Cách kiểm |
|---|---|---|---|
| C2-01 | explicit | SP hiện thành thẻ: ảnh vuông (`img_url`/ảnh SP thật, `alt` = tên SP, có `width`/`height`, `loading="lazy"`), tên cắt 2 dòng, giá thật của cửa hàng; đang khuyến mãi ⇒ giá giảm + giá gốc gạch ngang | 3 câu mẫu, so giá trên thẻ với trang SP (1440 + 390) |
| C2-02 | explicit (Q4) | Không lấy được giá/ảnh (lỗi mạng, hết hàng, ngừng bán) ⇒ ẩn giá (không hiện 0đ/NaN/ô trống), giữ «Xem chi tiết» | chặn route dữ liệu SP; SP hết hàng thật nếu có |
| C2-03 | explicit | Không còn dòng «(xem giá và thành phần chi tiết…)» ở cả Worker và Python | grep trong mã + chạy câu mẫu |
| C2-04 | explicit | «Thêm vào giỏ» chỉ khi SP 1 biến thể **và** còn hàng **và** không phải SP kê đơn/không bán online; ngược lại chỉ «Xem chi tiết». Bấm ⇒ SP vào giỏ thật, khách thấy báo đã thêm, số giỏ ở trang cha cập nhật (không cần F5) | thêm 1 SP, mở giỏ; thử SP nhiều biến thể |
| C2-05 | inferred | Không xác định được SP kê đơn từ dữ liệu ⇒ đội báo BA trong Nhật ký (không đoán) ; trong lúc chờ: SP thiếu thông tin ⇒ không hiện «Thêm vào giỏ» | Nhật ký thẻ T4 |
| C2-06 | explicit | `kind` ∈ {store, irritation, pregnancy} ⇒ nhóm 3 nút: «Đặt lịch trị liệu 1:1» (mở trang đặt lịch hiện có), «Gọi <số>» (`tel:`), «Chat Zalo»; số/Zalo/đường dẫn lấy từ cấu hình, không ghi cứng; mỗi nút ≥ 44px, màu thương hiệu qua class Tailwind | 1440 + 390, đo kích thước, bấm từng nút |
| C2-07 | explicit | «chu trình skincare tối giản cho da hỗn hợp thiên dầu» ⇒ 2 khối Sáng/Tối, mỗi khối 3 bước (tên bước từ cấu hình), mỗi bước có thẻ SP khi tìm được SP đúng bước; không có SP ⇒ chỉ tên bước, không thẻ trống | máy chủ cục bộ + trang |
| C2-08 | explicit | Tìm SP theo vấn đề (mụn, nám, phục hồi sau peel, chống nắng) ⇒ câu dẫn trung tính + [2–3 gạch tư vấn nếu đã duyệt] + 3 thẻ SP | 4 câu mẫu, chế độ tắt và bật duyệt |
| C2-09 | explicit | «đang mang bầu có dùng được retinol không» ⇒ `kind=pregnancy`, **0** thẻ SP, có nhóm 3 nút; bật duyệt ⇒ hiện thêm lời giải thích từ cấu hình trước nhóm nút | máy chủ + trang |
| C2-10 | explicit | «da bị đỏ rát sau khi dùng BHA» ⇒ `kind=irritation`, nhóm 3 nút; bật duyệt ⇒ hiện lời dặn (tạm ngừng, làm dịu, theo dõi dấu hiệu nặng) từ cấu hình | máy chủ + trang |
| C2-11 | explicit (Q2) | `ai_chat_med_approved` tắt (mặc định) ⇒ trên web **không** có dòng lý do, gạch tư vấn, lời dặn bước routine, lời giải thích thai kỳ/kích ứng; bật ⇒ hiện đúng chữ cấu hình | đổi công tắc ở dữ liệu dev, chụp 2 trạng thái |
| C2-12 | explicit (Q2) | Bản nháp y dược: chỉ nguyên tắc chung; dùng «Chuyên gia», 0 lần «bác sĩ»; không số liệu, %, thời gian hiệu quả, cam kết công dụng, tên SP; mỗi đoạn ghi «bản nháp — chờ Chuyên gia duyệt» trong file nháp | `compliance-lint` + BA đọc tay file nháp |
| C2-13 | explicit | «viên uống chống nắng nội sinh» ⇒ 3 SP cùng nhóm chống nắng (không có viên uống trị nám); 2 bài viết không về peel/nám/nội tiết | máy chủ cục bộ, Worker = Python |
| C2-14 | explicit | Bộ câu thử chuẩn ≥ 15 câu (≥ 2 câu/nhóm × 5 nhóm + routine + thai kỳ + kích ứng + cửa hàng): mỗi câu đúng `kind`, đúng `need`; với `kind=products`, ≥ 3/3 SP và 2/2 bài đúng nhóm theo quy tắc nhóm đội ghi rõ trong Nhật ký (từ khoá/thẻ dữ liệu, không chấm cảm tính) | test tự động, in bảng kết quả |
| C2-15 | explicit | Parity: Worker và Python cho cùng `kind`, `need`, `products`, `articles`, `routine`, `contact` trên toàn bộ câu thử; pytest + parity PASS; golden cập nhật bằng `UPDATE_GOLDEN=1` sau khi đã soát | lệnh thẻ T4, exit 0 |
| C2-16 | explicit (Q1) | Chip = bộ đợt hai, ở schema + template default + cả 2 khối `settings_data.json`; chip cao ≥ 44px; bấm gửi đúng câu | 1440 + 390 |
| C2-17 | inferred | Lịch sử đợt một (`pc_chat_v1`): F5 dựng lại thẻ SP và nhóm nút từ dữ liệu cấu trúc (không lưu HTML, không `innerHTML`), giá lấy lại lúc dựng; vẫn ≤ 30 lượt, không `data:image` | F5 sau câu có thẻ |
| C2-18 | inferred | Tên SP/bài/chữ cấu hình chèn bằng `textContent`/thuộc tính đã escape; tên SP chứa `<b>`/`<script>` hiện nguyên chữ | giả lập phản hồi chứa HTML |
| C2-19 | explicit | 390×844: thẻ không tràn ngang trang (hàng cuộn ngang trong bong bóng hoặc xếp dọc — đội chọn, ghi Nhật ký), chữ ≥ 12px, Console không lỗi; 1440 hiển thị gọn | `audit:ui` + Playwright 2 viewport, chụp ảnh và mở lại |
| C2-20 | explicit | Không hỏng đợt một: CH-01…CH-11 vẫn như nghiệm thu 30/11 | chạy lại bước T4 của SPEC đợt một |

## 6. Thẻ việc
Ranh giới: **chỉ T4 được ghi trong `PHARMA COSMETIC AI/`**; T3 không đụng thư mục đó; T2 là thẻ duy nhất ghi `configs/`. BA chỉ định `data-engineer` cho `PHARMA COSMETIC AI/` (ngoài phạm vi mặc định) theo lệnh phiên chính; nếu quyền công cụ chặn ghi, phiên chính làm thay đúng thẻ T4.

| Thẻ | owner | File được ghi (duy nhất) | AC | Phụ thuộc | Song song |
|---|---|---|---|---|---|
| T1 | data-engineer | `docs/data/chat-ai-2-ban-nhap-tu-van.md` (bản nháp: `tips_*`, `reason_*`, `routine_*_notes`, `pregnancy_note`, `irritation_note`; mỗi đoạn ghi nguyên tắc dựa vào, không nguồn số liệu thì không viết số) | C2-12 | không | có, với T3/T4 |
| T2 | fe-core | `configs/settings_schema.json`, `configs/settings_data.json` (cả 2 khối chat) | C2-11 (phần cấu hình), C2-16, mục 4 | T1 (lấy default nháp) | có, với T3/T4 |
| T3 | fe-feature | `templates/page.chat.bwt`; snippet nhúng khung chat ở trang cha **chỉ khi** cần nhận báo giỏ (đội xác định đúng tên file, ghi Nhật ký trước khi sửa; không thẻ khác đụng file đó) | C2-01, 02, 04, 05, 06, 07 (phần hiển thị), 08 (phần hiển thị), 09/10 (phần hiển thị), 11, 16 (template default), 17, 18, 19 | hợp đồng mục 3 + 4; trước khi tự kiểm phải chép đúng default từ T1 | có, với T1/T2/T4 |
| T4 | data-engineer | `PHARMA COSMETIC AI/cloudflare/src/index.js`, `PHARMA COSMETIC AI/app/main.py`, `PHARMA COSMETIC AI/tests/test_app.py`, `PHARMA COSMETIC AI/tests/golden_replies.json`, `PHARMA COSMETIC AI/cloudflare/test/parity.test.mjs`, file mới `PHARMA COSMETIC AI/tests/test_need_groups.py` (bộ câu thử C2-14). Cần sửa file dựng chỉ mục ⇒ ghi tên vào Nhật ký trước khi sửa | C2-03, 05 (phần dữ liệu), 07, 08, 09, 10, 13, 14, 15 | hợp đồng mục 3 | có, với T1/T2/T3 |
| T5 | phiên chính (trình duyệt) + ba-lead nghiệm thu | không ghi mã | toàn bộ, đặc biệt C2-02, 04, 06, 11, 17, 19, 20 | T1–T4 | không |

Ghi chú T3: giá/ảnh lấy từ dữ liệu SP thật của cửa hàng theo `handle` lúc hiển thị (đội kiểm cách đọc của Sapo), gọi song song, có hạn thời gian, lỗi ⇒ C2-02; định dạng tiền theo định dạng cửa hàng. 100% class Tailwind, cỡ chữ `var(--fs-*)`, icon `ui_icon`, không `style=""`/`<style>`/`@media` mới. Chữ cấu hình đưa vào JS qua `data-*` hoặc khối JSON đã escape — không ghi cứng chuỗi trong JS. «Xem chi tiết» mở trang SP ở cửa sổ cha (không mở trong khung chat).
Ghi chú T4: hàm phân loại `kind`/`need` và lọc nhóm dùng cùng tên, cùng quy tắc ở 2 bản; giữ hàm lọc trùng dung tích đợt một; không đưa chữ y dược vào phản hồi mới.

## 7. Lệnh tự kiểm
```bash
# T1
node scripts/compliance-lint.js && grep -ci "bác sĩ" docs/data/chat-ai-2-ban-nhap-tu-van.md   # mong đợi 0
# T2
node -e "JSON.parse(require('fs').readFileSync('configs/settings_schema.json','utf8'));JSON.parse(require('fs').readFileSync('configs/settings_data.json','utf8'))"
npm run lint:config
# T3
node scripts/lint-guardrails.js --strict && npm run lint:liquid-globals && npm run build:pc && npm run audit:ui
# T4 (trong "PHARMA COSMETIC AI/")
python -m pytest -q && (cd cloudflare && node --test test/parity.test.mjs test/llm.test.mjs)
UPDATE_GOLDEN=1 python -m pytest -k golden   # chỉ sau khi soát kết quả bộ câu thử
# Mọi thẻ: git status --porcelain chỉ có file của thẻ
```

## 8. open_questions (không chặn)
- OQ1. Không có trường chứa đường dẫn trang đặt lịch ⇒ dừng, hỏi chủ dự án có thêm trường không (C2-06).
- OQ2. Dữ liệu không có dấu hiệu SP kê đơn ⇒ hỏi chủ dự án cách nhận biết (C2-05).
- OQ3. Bật `ai_chat_med_approved` trên web thật: chỉ khi Chuyên gia duyệt chữ — ngoài phạm vi đội.
- OQ4 (chờ chủ dự án, Q7). 3 SP kê đơn lọt `RX_RE`: Melacare Forte, Neo-Maxx Acne T20, Advanced BHA đặc trị mụn — có loại khỏi gợi ý chat không, và nhận biết bằng gì (danh mục kê toa / thẻ dữ liệu)?
- OQ5 (chờ chủ dự án, Q7). Bài demo «mụn 1» đang có thể được gợi ý — giữ, ẩn hay xoá?
- OQ6 (chờ Chuyên gia, khi duyệt bản nháp). Lời dặn kích ứng: dấu hiệu nặng (sưng nhiều, phồng rộp, lan rộng) có cần thêm câu «đến cơ sở y tế» ngoài «liên hệ Chuyên gia ngay»? Cụm «Chuyên gia thăm khám» (tips nám) có phù hợp vai trò Chuyên gia không?
- Push/deploy: chờ lệnh riêng của chủ dự án (GIT-1).

## 9. Nhật ký thẻ
(Đội ghi: baseline mã trước khi sửa, quyết định bố cục 390px, quy tắc nhóm nhu cầu, tên file phát sinh.)

### T3 (fe-feature, 30/11/2026)
- Baseline mã `templates/page.chat.bwt`: trả lời API chỉ dùng `reply` + `needs_contact`; Gọi/Zalo chỉ ở bong bóng lỗi; chip bộ đợt một; lịch sử `pc_chat_v1` lưu `{r,t,c}`.
- File phát sinh: `snippets/ai_chat.bwt` (khung nổi ở trang cha) — chỉ thêm bộ nghe `postMessage` kiểu `pc-ai-chat:cart` để cập nhật số giỏ không cần F5.
- Đường dẫn trang đặt lịch: dùng trường sẵn có `portal_booking_url` → `home_hero_btn1_url` → `/dat-lich-tu-van` (không thêm trường). Số gọi/Zalo: giữ nguồn sẵn có (`store_phone`/`store.phone_number`, `contact_zalo`).
- Giá/ảnh: trang gọi `/products/<handle>.js` (đọc dữ liệu thật của Sapo) song song, hạn 6 giây, lỗi ⇒ ẩn giá, giữ «Xem chi tiết» (C2-02).
- C2-05 (SP kê toa): nhận diện được từ dữ liệu — `settings.product_rx_collection` ⇒ in danh sách alias như `layouts/theme.bwt` (`pcRxAliases`) ngay trong trang chat; SP kê toa ⇒ ẩn giá + không «Thêm vào giỏ» (theo quy ước theme hiện có). Không cần hỏi BA.
- Bố cục 390px: hàng thẻ cuộn ngang trong bong bóng (thẻ rộng 152px, `overflow-x-auto`), không tràn trang.
- Mặc định chữ y dược: `docs/data/chat-ai-2-ban-nhap-tu-van.md` chưa có lúc làm ⇒ template để rỗng (`| default: ''`); chữ chỉ hiện khi `ai_chat_med_approved` bật. Khi T2 thêm schema, template đọc `settings.<id>` nên không phải sửa lại.
- Nhãn «Sáng»/«Tối» của khối routine: SPEC mục 4 không có trường ⇒ để chữ cố định trong template (cần BA xác nhận hoặc thêm trường).

## 10. Nghiệm thu (ba-lead, 30/11/2026, nhánh `hugopc_dev`, chưa commit)
Nguồn quan sát: lệnh BA chạy dưới đây + đọc `templates/page.chat.bwt`, `snippets/ai_chat.bwt`, cấu hình + kết quả phiên chính kiểm trình duyệt **1440, dữ liệu giả lập** (thẻ SP cuộn ngang, routine Sáng/Tối 3 bước, thai kỳ 3 nút không SP, bài viết hiện). Chưa ai kiểm: 390px, giá gạch ngang với dữ liệu thật, máy chủ thật.

### 10.1 Cổng
| Lệnh | Exit | Kết quả |
|---|---|---|
| `python -m pytest -q` (trong `PHARMA COSMETIC AI/`) | 0 | 33 passed |
| `PYTHONIOENCODING=utf-8 python -m pytest -q tests/test_need_groups.py -s` | 0 | 8 passed; bảng 21 câu đều «đạt» (chạy `-s` không đặt UTF-8 trên Windows ⇒ lỗi in bảng `cp1252`, không phải lỗi logic) |
| `node --test test/parity.test.mjs test/llm.test.mjs` | 0 | 43 kiểm tra đạt (có: bộ 21 câu Worker == Python; «viên uống chống nắng nội sinh»; hợp đồng pregnancy/irritation/store) |
| parse JSON 2 file cấu hình | 0 | hợp lệ |
| `node scripts/lint-guardrails.js --strict` | 1 | **có sẵn từ trước, ngoài đợt này**: `snippets/mobile_bottom_nav.bwt` inlineSvg 0→4 (file không đổi trong working tree, commit `8f159c7`) |
| `npm run lint:liquid-globals` | 0 | PASS 231 file |
| `node scripts/compliance-lint.js` | 0 | P0-06: 0, P0-02: 0 |
| `npm run lint:config` | 1 | **có sẵn từ trước**: 4 trường `mobile_nav_*_enable` không có trong diff đợt này |
| grep «bác sĩ» trong `git diff` (dòng thêm) + file nháp | — | 0 / 0 |
| grep «xem giá và thành phần» trong `app/`, `cloudflare/src/`, template | 1 (không thấy) | 0 chỗ |

### 10.2 Đối chiếu tiêu chí
| ID | Mong đợi (tóm tắt) | Quan sát | Bằng chứng | Trạng thái |
|---|---|---|---|---|
| C2-01 | Thẻ: ảnh vuông alt/width/height/lazy, tên 2 dòng, giá thật, giá gốc gạch | Mã đủ (`aspect-square`, `alt`=tên, 300×300, `lazy`, `line-clamp-2`, `line-through` khi `compare_at_price` > giá); trình duyệt 1440 giả lập thấy thẻ | đọc mã dòng 355–403; phiên chính | chưa xác minh (giá thật + gạch ngang, 390) |
| C2-02 | Lỗi giá/ảnh ⇒ ẩn giá, giữ «Xem chi tiết» | Mã: hạn 6 giây, lỗi ⇒ `null` ⇒ không giá/ảnh, nút còn | đọc mã dòng 327–373 | chưa xác minh (chưa chặn route trên trình duyệt) |
| C2-03 | Bỏ dòng «(xem giá và thành phần…)» | 0 chỗ ở 2 máy chủ + template | grep exit 1 | đạt |
| C2-04 | «Thêm vào giỏ» chỉ 1 biến thể + còn hàng + không kê toa; giỏ trang cha tự cập nhật | Mã đúng điều kiện; `postMessage` có kiểm `origin` + `source` | đọc mã dòng 341–353, 391–399; `snippets/ai_chat.bwt` | chưa xác minh (chưa thêm giỏ thật, chưa thử SP nhiều biến thể) |
| C2-05 | SP kê đơn không hiện «Thêm vào giỏ» | Web: theo danh mục `product_rx_collection` ⇒ ẩn giá + nút (Q6). Máy chủ: 3 SP kê đơn lọt `RX_RE` | Nhật ký T3; Q7 | chưa xác minh — chờ chủ dự án (OQ4) |
| C2-06 | store/irritation/pregnancy ⇒ 3 nút, cấu hình, ≥ 44px, class Tailwind | Mã: `min-h-[44px]`, `bg-btn`/`border-primary`, link đặt lịch từ `portal_booking_url`; 1440 thấy 3 nút (thai kỳ) | phiên chính; đọc mã dòng 242–279 | chưa xác minh (390, bấm từng nút, store/irritation trên trang) |
| C2-07 | Routine: Sáng/Tối × 3 bước, thẻ khi có SP | Máy chủ trả đúng `kind=routine`; trang hiện 2 khối 3 bước | pytest bộ câu; phiên chính | đạt |
| C2-08 | 4 nhóm SP ⇒ câu dẫn trung tính + [gạch nếu duyệt] + 3 thẻ | Máy chủ 3/3 SP, 2/2 bài đúng nhóm; trang dùng `productsIntro`, không dùng văn tự sinh | bảng 21 câu; mã dòng 438–446 | chưa xác minh (chế độ bật duyệt chưa xem trên trang) |
| C2-09 | Thai kỳ ⇒ 0 SP + 3 nút; bật duyệt ⇒ lời giải thích | 2 câu thử đạt; trang 1440 thấy 3 nút, không SP | pytest; parity; phiên chính | đạt (phần bật duyệt: chỉ đọc mã) |
| C2-10 | Kích ứng ⇒ 3 nút; bật duyệt ⇒ lời dặn | 2 câu thử đạt `kind=irritation`, `contact=true` | pytest; parity | chưa xác minh (chưa xem trên trang) |
| C2-11 | Tắt duyệt ⇒ không chữ y dược; bật ⇒ đúng chữ | Mọi chỗ chữ y dược qua `approved()`; `ai_chat_med_approved=false` ở schema + 2 khối data | đọc mã dòng 428, 441–442, 459; node đọc cấu hình | chưa xác minh (chưa chụp 2 trạng thái) |
| C2-12 | Bản nháp: nguyên tắc chung, «Chuyên gia», 0 «bác sĩ», không số/%/thời gian/tên SP, ghi «bản nháp — chờ Chuyên gia duyệt» | BA đọc tay đủ 6 mục: không số, %, tên SP, cam kết; đủ nhãn bản nháp | grep 0; compliance-lint 0; đọc tay | đạt (2 góp ý cho Chuyên gia: OQ6) |
| C2-13 | «viên uống chống nắng nội sinh» ⇒ 3 SP chống nắng, bài không peel/nám/nội tiết | Đạt ở máy chủ cục bộ, Worker = Python | parity «30/11 viên uống…» | đạt (máy chủ thật chưa đo lại) |
| C2-14 | ≥ 15 câu, đúng kind/need, 3/3 SP + 2/2 bài | 21 câu, tất cả đạt; quy tắc nhóm = `in_need` (từ khoá tiêu đề) | `tests/test_need_groups.py` | đạt |
| C2-15 | Parity + pytest PASS, golden cập nhật | Cả hai exit 0; `golden_replies.json` đã cập nhật | lệnh 10.1 | đạt |
| C2-16 | Chip bộ đợt hai ở schema + template + 2 khối data, ≥ 44px | Chuỗi khớp ở cả 4 nơi | node đọc cấu hình; grep template dòng 54 | đạt (390 chưa xem) |
| C2-17 | F5 dựng lại thẻ/nút từ dữ liệu cấu trúc, không HTML, ≤ 30 lượt, không `data:image` | Mã lưu `d` (dữ liệu sạch qua `cleanData`), dựng lại bằng `renderData`, giá lấy lại; chặn `data:image` | đọc mã dòng 495–519 | chưa xác minh (chưa F5 trên trang) |
| C2-18 | Chữ động chèn bằng `textContent` | Chữ đi qua `el()`/`createTextNode`; `innerHTML` chỉ cho icon cố định | đọc mã dòng 750, 255–271, 395 | chưa xác minh (chưa giả lập tên chứa `<script>`) |
| C2-19 | 390×844 không tràn, chữ ≥ 12px, Console sạch | Chưa ai chạy 390 / `audit:ui` | — | chưa xác minh |
| C2-20 | CH-01…CH-11 không hỏng | Test máy chủ đợt một vẫn đạt (CH-06 khoá dòng dung tích); phần trình duyệt chưa chạy lại | parity | chưa xác minh |

### 10.3 Tồn đọng (không sửa trong lần nghiệm thu này)
- D1 (fe-feature, nhẹ): template để `| default: ''` cho chữ y dược, trong khi schema có default là bản nháp T1 — lệch mục 4 («template đọc đúng chuỗi default của schema»). Không ảnh hưởng hiện tại vì 2 khối data đều có giá trị và công tắc tắt.
- Cần phiên chính chạy tiếp ở 390×844 + 1440: C2-01 (giá thật, gạch ngang), C2-02 (chặn `/products/*.js`), C2-04 (thêm giỏ thật, SP nhiều biến thể), C2-06, C2-10, C2-11 (2 trạng thái), C2-17 (F5), C2-18, C2-19 (`npm run audit:ui`), C2-20.
- Chờ chủ dự án: OQ4, OQ5. Chờ Chuyên gia: OQ3, OQ6.
- 2 cổng FAIL có sẵn từ trước (`mobile_bottom_nav.bwt` SVG, `mobile_nav_*_enable`) — không thuộc đợt này, nhưng vẫn chặn «cổng sạch» nếu yêu cầu cổng toàn repo PASS trước khi push.

**Kết luận:** chưa đủ để đóng đợt. 8 đạt, 12 chưa xác minh, 0 không đạt. Không commit/push (GIT-1).
