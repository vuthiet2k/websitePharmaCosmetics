# SPEC-TRUOC-SAU-2026-11-29 — Khối Trước & Sau trang chủ + trang /truoc-va-sau + bản đồ đặt lịch

- Nguồn: `docs/specs/UNDERSTANDING-2026-11-29.md` — chủ dự án xác nhận «đúng» (29/11/2026). Trạng thái: **READY** (giao team).
- Rule áp dụng (chỉ trích mã): UI-0, UI-2.9, UI-BRAND, UI-STANDARD R1–R10 (icon `ui_icon`, vùng chạm ≥ 44px, chữ mobile ≥ 12px), ANTI-FAB, RULE-P0-02, GIT-1.
- Ngoài phạm vi (chờ chủ dự án, KHÔNG làm): 6 ca demo bịa · nhãn «Trị liệu 1:1» · 5 short mới · đổi quyền file · menu đáy mobile (TS-10).

## Baseline hiện trạng (đã đọc 30/11/2026)

| Việc | File thật | Hiện trạng |
|---|---|---|
| Câu giới thiệu trang chủ | `configs/settings_data.json:13` và `:785` (`home_testi_subtitle`); default trong `snippets/section_testimonials.bwt:21`; default schema `configs/settings_schema.json:3619` | Đều ghi «… Nhấn vào video để xem đầy đủ trên YouTube», sau đó nối link kênh `@pharmacosmetics` (`section_testimonials.bwt:60`). Chú thích `section_testimonials.bwt:9` còn ghi «bấm/chạm thẻ ⇒ mở short trên YouTube» (sai so với `:100`). |
| Nút ▶ thẻ /truoc-va-sau | `snippets/pc_ba_case_card.bwt:63` | **Còn** `<span … rounded-full bg-white …>{% include 'ui_icon', name: 'play' %}</span>` giữa thẻ có video. Link thẻ `:61` đã trỏ `pc_bc_art.url` (đúng TS-04). |
| Hero /truoc-va-sau | `templates/blog.truoc-va-sau.bwt:100–106` | Ảnh đơn `:103` = `<figure>` không khung tỉ lệ, `<img class="block h-auto w-full" width="840" height="630">` ⇒ ảnh bìa dọc 9:16 làm hero cao ~1147px. Thứ tự nguồn `:56–78`: iframe Mô tả → ảnh Mô tả → cặp `clinical_hero_before/after` → ca đầu tiên. |
| Khối 4 bước | `templates/blog.truoc-va-sau.bwt:119–131` | `<div class="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">`, thẻ `rounded-2xl bg-white p-4`. Không Swiper. Trang đã include `pc_swiper_boot` (`:234`), mốc tắt desktop = `min-width: 1024px` (`pc_swiper_boot.bwt:13`). |
| Mẫu Swiper chung | `snippets/section_expert_team.bwt:19–23` | `swiper-container overflow-hidden lg:overflow-visible` + `data-pc-slider data-gap="16" data-desktop-off`; wrapper `swiper-wrapper lg:!grid lg:grid-cols-3`; slide `swiper-slide !h-auto !w-72 lg:!w-auto`. |

## Tiêu chí (AC)

| ID | Nguồn (lời chủ dự án) | Đầu vào | Kết quả mong đợi | Cách kiểm | Loại |
|---|---|---|---|---|---|
| TS-01 | Thanh lọc dịch vụ vuốt ngang, không thanh cuộn | `/` khối Trước & Sau | Tab lọc là Swiper (`data-pc-slider`, `section_testimonials.bwt:80`), vuốt/kéo ngang được, không thấy scrollbar | Trình duyệt 1440 + 390 | Kiểm lại |
| TS-02 | Link «Xem tất cả kết quả trước & sau» ở đầu khối | `/` | Link nằm ở đầu khối, trỏ tới trang Trước & Sau, trả 200 | Trình duyệt 1440 + 390, bấm link | Kiểm lại |
| TS-03 | Bỏ thanh chạy dưới dãy video | `/` | Không có thanh tiến trình/scrollbar dưới dãy thẻ video | Trình duyệt 1440 + 390 | Kiểm lại |
| TS-04 | Bấm thẻ mở trang chi tiết, không sang YouTube | `/` và `/blogs/truoc-va-sau` | (a) Thẻ trang chủ và thẻ /truoc-va-sau có `href` = URL bài viết, không `target="_blank"`, không trỏ youtube.com. (b) Câu giới thiệu **không còn** ý «nhấn video để xem trên YouTube»: giá trị `home_testi_subtitle` trong `settings_data.json` (cả 2 chỗ) + default `section_testimonials.bwt:21` đổi thành chữ ở mục «Giá trị chữ» dưới đây. Link kênh `@pharmacosmetics` giữ nguyên. Chú thích `:9` sửa cho khớp. | Lệnh: `grep -n "xem đầy đủ trên YouTube" configs/settings_data.json snippets/section_testimonials.bwt` ⇒ 0 dòng. Trình duyệt: bấm thẻ ⇒ ở cùng tab, URL `/blogs/...` | Kiểm lại + **SỬA (b)** |
| TS-05 | Rê chuột video tự phát; bỏ nút ▶ giữa thẻ | `/` và `/blogs/truoc-va-sau` | Trang chủ: hover thẻ ⇒ iframe youtube-nocookie phát tắt tiếng, không có nút ▶ giữa thẻ. /truoc-va-sau: **xoá** `<span>` nút ▶ (`pc_ba_case_card.bwt:63`), không thêm thay thế | Lệnh: `grep -n "name: 'play'" snippets/pc_ba_case_card.bwt` ⇒ 0. Trình duyệt 1440 hover | Kiểm lại + **SỬA** (/truoc-va-sau) |
| TS-06 | Dải dưới thẻ = tên bài; «tên · tuổi» chỉ khi có tag thật | `/` | Dải dưới thẻ = `article.title`; dòng khách/tuổi chỉ render khi bài có tag `khach:`/`tuoi:`; không có ⇒ không có phần tử rỗng/chữ bịa | Đọc HTML render + trình duyệt | Kiểm lại (ANTI-FAB) |
| TS-07 | Hero: ảnh từ Mô tả danh mục blog, khung vuông 1:1 cắt giữa; không có ⇒ ảnh ca đầu tiên | `/blogs/truoc-va-sau` | Ảnh hero (nguồn ảnh Mô tả, nếu không có ⇒ nhánh dự phòng hiện có `:69–78`) nằm trong khung `aspect-square overflow-hidden rounded-2xl`, `<img class="h-full w-full object-cover object-center">`, `width="840" height="840"`, giữ `fetchpriority="high"` + `alt`. Nhánh dự phòng là cặp Trước/Sau ⇒ bọc trong cùng khung vuông (`pc_ba_pair` với `ba_fill: true`). Chiều cao hero ở 1440 ≤ chiều rộng cột (không còn ~1147px); 390px: khung vuông bằng bề ngang container. Nhánh iframe (16:9) **giữ nguyên**. | Đọc HTML; trình duyệt 1440 + 390 đo `getBoundingClientRect()` của khung (cao ≈ rộng) | **LÀM MỚI** |
| TS-08 | 4 bước: điện thoại vuốt ngang bằng Swiper chung; máy tính 4 cột | `/blogs/truoc-va-sau` | Theo mẫu `section_expert_team.bwt:19–23`: vỏ `swiper-container overflow-hidden lg:overflow-visible` + `data-pc-slider data-gap="12" data-desktop-off`; wrapper `swiper-wrapper lg:!grid lg:grid-cols-4 lg:gap-3`; mỗi bước `swiper-slide !h-auto !w-64 lg:!w-auto rounded-2xl bg-white p-4`. < 1024px: kéo ngang, không scrollbar, thấy mép thẻ kế tiếp; ≥ 1024px: 4 cột 1 hàng. Không CSS/`style`/`@media` mới (UI-0). | Đọc HTML; trình duyệt 390 (vuốt) + 1440 (4 cột) | **LÀM MỚI** |
| TS-09 | Bản đồ ngay dưới khung «Đặt lịch tư vấn miễn phí» | `/pages/dat-lich-tu-van` | Ở 390px bản đồ nằm liền dưới khung form đặt lịch, không tràn ngang | Trình duyệt 390 + 1440 | Kiểm lại |
| TS-10 | Menu đáy mobile không đụng | toàn site | `git diff` không có file menu đáy | `git diff --stat` | Kiểm lại |

Chung cho mọi trang: không lỗi console, đúng 1 `<h1>`, không tràn ngang 390px.

### Giá trị chữ TS-04(b) (chỉ đổi GIÁ TRỊ, không thêm/xoá/đổi trường — chủ dự án đã cho phép qua phiên chính)
`Mỗi video là một hành trình được theo dõi từ ảnh da ban đầu, qua phác đồ cá nhân hoá, đến kết quả sau nhiều tháng kiên trì tại nhà. Nhấn vào video để xem chi tiết hành trình của từng ca. Xem thêm trên kênh YouTube`
(link `@pharmacosmetics` + dấu «.» vẫn do `section_testimonials.bwt:60` nối sau.)
Default trong `configs/settings_schema.json:3619` **không đổi** ở lượt này (đụng schema = Điểm dừng) — ghi vào open_questions.

## Thẻ việc

| Thẻ | Owner | File được ghi (chính xác) | AC | Phụ thuộc | Song song |
|---|---|---|---|---|---|
| T1 | fe-feature | `templates/blog.truoc-va-sau.bwt` · `snippets/pc_ba_case_card.bwt` · `snippets/section_testimonials.bwt` (chỉ default chữ `:21` + chú thích `:9`) | TS-07, TS-08, TS-05 (xoá ▶ /truoc-va-sau), TS-04(b) phần snippet | — | Có (khác file T2) |
| T2 | fe-core | `configs/settings_data.json` — **chỉ** giá trị `home_testi_subtitle` dòng 13 và 785 | TS-04(b) phần cấu hình | — | Có (khác file T1) |

Ghi chú chung cho T1, T2:
- Agent triển khai **không có trình duyệt**: chỉ tự kiểm bằng lệnh + đọc HTML/Liquid. Phần kiểm hiển thị do phiên chính làm.
- Comment tiếng Việt kèm ngày + mã `TS-xx`. Không commit/push (GIT-1); trả diff cho BA nghiệm thu.
- Lệnh tự kiểm (exit 0, ghi kết quả thật vào báo cáo):
  ```bash
  node -e "JSON.parse(require('fs').readFileSync('configs/settings_schema.json','utf8'));JSON.parse(require('fs').readFileSync('configs/settings_data.json','utf8'))"
  node scripts/lint-guardrails.js --strict
  node scripts/compliance-lint.js
  npm run lint:liquid-globals
  npm run lint:config          # bắt buộc với T2
  npm run build:pc             # T1 (class Tailwind mới: !w-64, lg:!grid, aspect-square…)
  grep -n "xem đầy đủ trên YouTube" configs/settings_data.json snippets/section_testimonials.bwt   # 0 dòng
  grep -n "name: 'play'" snippets/pc_ba_case_card.bwt                                              # 0 dòng
  ```
- T1 lưu ý: không đụng JS lọc/phân trang/chuyển ca (`blog.truoc-va-sau.bwt:235–293`) và móc `data-ba-*`; giữ `{% if settings[...] != blank %}` của từng bước; thẻ bước rỗng không được sinh `swiper-slide` rỗng.

## Việc phiên chính kiểm bằng trình duyệt (sau khi T1+T2 xong)
Preview `http://localhost:3015`, viewport 1440 và 390, mỗi trang: console 0 lỗi, `document.querySelectorAll('h1').length === 1`, `scrollWidth <= innerWidth` ở 390, chụp ảnh và mở lại.
- `/`: TS-01, TS-02, TS-03, TS-04 (bấm thẻ ⇒ cùng tab, URL bài; đọc câu giới thiệu), TS-05 (hover 1440, không ▶), TS-06.
- `/blogs/truoc-va-sau`: TS-04 (bấm thẻ video), TS-05 (không ▶), TS-07 (đo khung hero cao ≈ rộng; ảnh không méo), TS-08 (390 vuốt ngang không scrollbar; 1440 đủ 4 cột 1 hàng).
- `/pages/dat-lich-tu-van`: TS-09 (390 + 1440).
- TS-10: `git diff --stat` không chứa file menu đáy.

## open_questions (không chặn thẻ)
- OQ-1: Có đồng bộ default `home_testi_subtitle` trong `configs/settings_schema.json:3619` với chữ mới không? (đụng schema ⇒ cần chủ dự án duyệt; hiện để nguyên).
- OQ-2: Chữ mới TS-04(b) do BA đề xuất — chủ dự án muốn câu khác thì chỉ cần thay giá trị ở T2.

## Nghiệm thu
Ngày 30/11/2026 — BA đối chiếu bằng chứng phiên chính (localhost:3015, trình duyệt thật). BA không đọc mã.

| ID | Quan sát | Bằng chứng | Trạng thái |
|---|---|---|---|
| TS-01 | Thanh lọc là Swiper, không scrollbar | trình duyệt 1440 | đạt 1440 · **chưa xác minh 390** |
| TS-02 | Link nằm dưới tiêu đề, trên thanh lọc | trình duyệt 1440 | đạt 1440 · **chưa xác minh 390** (chưa bấm thử trả 200) |
| TS-03 | Không còn thanh tiến trình | đếm phần tử = 0 | đạt (390 chưa đo riêng) |
| TS-04 | 24/24 thẻ trang chủ + 13 thẻ /truoc-va-sau trỏ bài chi tiết, cùng tab, 0 YouTube; câu giới thiệu mới, câu cũ không còn | trình duyệt 1440 | đạt |
| TS-05 | Không còn nút ▶ (0 / 0) | đếm phần tử | đạt phần xoá nút · **chưa xác minh** rê chuột tự phát |
| TS-06 | Dải dưới = tên bài; 13 bài chưa có khách/tuổi ⇒ ẩn | trình duyệt | đạt (ANTI-FAB) |
| TS-07 | Hero 358×358 (390) và 590×590 (1440), 1 H1, không tràn | getBoundingClientRect | đạt |
| TS-08 | 390: Swiper 4 thẻ không scrollbar; 1440: 4 cột 1 hàng | trình duyệt 390/1440 | đạt |
| TS-09 | Bản đồ dưới khung đặt lịch ở 1280 | đo trước đó | đạt 1280 · **chưa xác minh 390** (đúng điều kiện AC) |
| TS-10 | Không đụng menu đáy | git diff | đạt |
| Chung | Console chỉ lỗi tài nguyên ngoài (môi trường không ra mạng), tài nguyên trang 200 | log console/network | đạt |

Cổng lệnh: lint:liquid-globals qua; compliance-lint 0 vi phạm, 0 «Bác sĩ»; build CSS qua; lint:guardrails/lint:config chỉ còn cảnh báo cũ của menu đáy (ngoài phạm vi).
Kết luận BA: **chưa đóng** — cần đo bổ sung tại máy (390px: TS-01, TS-02 bấm link, TS-09; thử rê chuột TS-05 bằng mouse.move). OQ-1, OQ-2 còn mở, không chặn.
