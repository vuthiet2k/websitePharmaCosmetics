# SPEC-TEAM-REVIEW-2026-11-29 — Kiểm quy chuẩn việc đồng đội + bộ thẻ việc đang treo

- Người soạn: `ba-lead` · Ngày: 29/11/2026 · Nhánh khảo sát: `hugopc_dev` (HEAD `8f159c7`, đi trước `origin/hugopc_dev` 5 commit, chưa push).
- Trạng thái: **WAITING_INPUT** — chỉ đọc + soạn. Chưa thẻ nào được làm. Không sửa mã theme, không commit/push.
- Yêu cầu chủ dự án (explicit): «cho BA soạn trước các công việc với tôi; team tự kiểm tra xem các mục bên team khác làm đã ok chưa, có đang sai quy chuẩn gì không».

## Quy tắc làm việc bắt buộc cho MỌI thẻ dưới đây (explicit — chủ dự án đã nhắc nhiều lần)

1. **Không đoán.** Chỗ nào mơ hồ (bố cục, nội dung, nguồn dữ liệu, thứ tự, nhãn chữ) ⇒ ghi thành câu hỏi `OQ-x`, dừng thẻ ở trạng thái `WAITING_INPUT`, không tự quyết.
2. **Thẻ giao diện phải kiểm trình duyệt thật ở 1440px và 390px** (`npm run audit:ui` + ảnh chụp/ghi chú từng viewport) — thiếu 1 trong 2 viewport ⇒ FAIL.
3. Không bịa: tên khách, tuổi, %, số tuần, lời chứng thực, ngày đăng (ANTI-FAB, RULE-P0-06). Dùng «Chuyên gia» (RULE-P0-02).
4. Việc trên nhánh của người khác (`hugo_dev`, `hugomac_dev`) ⇒ **chỉ đề xuất**; người sở hữu nhánh tự sửa (GIT-1).

---

## 1. Kết quả kiểm quy chuẩn (Phần A)

### 1.1 Lệnh đã chạy (29/11/2026, máy Windows, HEAD `8f159c7`)

| Lệnh | Exit | Kết quả |
|---|---|---|
| `node -e "JSON.parse(...schema...);JSON.parse(...data...)"` | 0 | PASS |
| `npm run lint:config` | **1** | FAIL — 4 trường không được code đọc: `mobile_nav_home_enable`, `mobile_nav_products_enable`, `mobile_nav_blog_enable`, `mobile_nav_account_enable` |
| `node scripts/lint-guardrails.js --strict` | **1** | FAIL — `snippets/mobile_bottom_nav.bwt: inlineSvg 0 → 4 (+4)` vượt baseline |
| `npm run lint:liquid-globals` | 0 | PASS (231 file) |
| `node scripts/compliance-lint.js` | 0 | PASS — vi phạm cứng 0, cảnh báo «Bác sĩ» 0 |
| `npm run build:pc`, `npm run audit:ui` | — | **Chưa chạy** (build ghi `assets/` — ngoài quyền ghi của BA; sẽ chạy khi nghiệm thu từng thẻ) |

### 1.2 Bảng vi phạm (chỉ nêu điều có bằng chứng)

Mức: **P0** = chặn push/sai luật cứng hoặc nội dung y dược bịa · **P1** = sai rule cứng giao diện/cấu hình · **P2** = lệch chuẩn nhỏ, nợ kỹ thuật.

| # | Mức | Vi phạm | Rule | Bằng chứng | Sở hữu |
|---|---|---|---|---|---|
| A-01 | P0 | 6 ca «demo» có **tên + tuổi + tỉnh + số tuần bịa**, không có nguồn: «Bạn Minh Anh 24», «Chị Thanh Hương 38», «Chị Thảo Vy 28», «Anh Quốc Tuấn 26», «Chị Bảo Ngọc 30», «Bạn Gia Hân 22» | ANTI-FAB, RULE-P0-06, AGENTS «không bịa dữ liệu» | `c87c223` `data/articles-data.json` (+149 dòng, các bài alias `ca-mun-an-day-...`, `ca-nam-mang-...`, `ca-phuc-hoi-...`, `ca-seo-ro-...`, `ca-ca-nhan-hoa-...`, `ca-mun-viem-...`) | hugo_dev (vuthie2k) |
| A-02 | P0 | Số liệu kết quả bịa: «cải thiện **90%** sau 6 tuần» | ANTI-FAB | `c87c223` `data/articles-data.json`, summary bài `ca-mun-an-day-nhan-khong-sung-sau-6-tuan` | hugo_dev |
| A-03 | P0 | **Cả 6 ca dùng chung 1 cặp ảnh** `anhtruoc` `z7233756369641…` / `anhsau` `z7233756397466…` cho 6 tình trạng khác nhau (mụn ẩn, nám, sẹo rỗ…) ⇒ ảnh «trước/sau» không phải của ca đó — gây hiểu nhầm. Tiêu đề không có `[DEMO]` nên bộ lọc `pc_ba_case_card.bwt:38` **không ẩn** các ca này | ANTI-FAB | `c87c223` `data/articles-data.json`; `snippets/pc_ba_case_card.bwt:38` | hugo_dev |
| A-04 | P0 (cần chuyên môn xác nhận) | Phác đồ demo nêu hoạt chất thuốc «Adapalene», «Tranexamic Acid» — cần xác nhận có thuộc nhóm phải kê đơn/không được quảng cáo hay không (compliance-lint không bắt) | RULE-P0-06 | `c87c223` `data/articles-data.json` (bài `ca-mun-an-day-…`, `ca-nam-mang-…`) | hugo_dev → OQ-03 |
| A-05 | P0 | **Đổi mode 979/981 file 644→755** trong 1 commit tên «human push code» (không conventional, trộn với thay đổi mã). Hiện `git ls-files -s`: 981 file `100755`, 0 file `100644` | 02 (quy ước commit), GIT-1 | `8f159c7` (`old mode 100644 / new mode 100755`); `core.fileMode=false` trên máy Windows nên lỗi chỉ lộ ở Mac/Linux | hugomac_dev (Minh Phạm) |
| A-06 | P0 | **Dựng lại `.project-agent/`** (`.project-agent/evidence/visual/report/index.html` — báo cáo Playwright). Nguyên nhân gốc: `playwright.config.js:21` ghi report vào `.project-agent/evidence/visual/report`, `.gitignore:9-11` còn ghi chú «giữ report evidence» | AGENTS.md («Không dựng lại `.project-agent/`»), `.clinerules/02:89` | `8f159c7`; `playwright.config.js:21`; `.gitignore:9-11` | hugomac_dev + cấu hình chung |
| A-07 | P0 | **Mâu thuẫn luật nhánh**: AGENTS.md GIT-1 gọi `hugopc_dev` là «nhánh của người khác»; file chưa track `.clinerules/04-quy-dinh-nhanh-va-luu-tru.md:4` nói «mọi commit và push DUY NHẤT trên `hugopc_dev`». Phiên này đang ở `hugopc_dev` với 2 merge (hugo_dev + hugomac_dev) chưa push | GIT-1 | `AGENTS.md:45-51`; `.clinerules/04…:4` (untracked) | Chủ dự án → OQ-01 |
| A-08 | P1 | Menu đáy **ghi cứng 4 mục** (nhãn, href `/tin-tuc`, `/truoc-va-sau`), bỏ đọc 4 ô `mobile_nav_*_enable` và các ô `mobile_nav_*_label/_icon/_url` vẫn được `assign` nhưng không dùng (biến chết) | UI-0 («màu/nội dung theo cấu hình»), 01 (cấu hình hoá), lint:config FAIL | `ff24a28` `snippets/mobile_bottom_nav.bwt:80,84,88,94,98,106`; biến chết dòng 50-65 | hugo_dev |
| A-09 | P1 | **4 SVG viết tay** thay `ui_icon` | UI-STANDARD (icon qua `ui_icon`), lint:guardrails FAIL | `snippets/mobile_bottom_nav.bwt` (4 `<svg`) — `ff24a28` | hugo_dev |
| A-10 | P1 | Nhãn menu **`text-[10px]`** (< 12px; px ghi cứng ngoài token `--fs-*`) | UI-STANDARD (chữ mobile ≥ 12px), UI-2.9 | `snippets/mobile_bottom_nav.bwt:80,88,98,106` | hugo_dev |
| A-11 | P1 | Thứ tự menu trong comment ≠ markup: comment «Trang chủ · Trước và sau · Tin tức · Tài khoản», markup «Trang chủ · Tin tức · Trước & sau · Tài khoản» | — (mơ hồ yêu cầu) | `snippets/mobile_bottom_nav.bwt:23` vs `:84-98`; comment đầu file `:2-3` vẫn ghi «5 tab, admin bật/tắt» (sai sự thật) | hugo_dev → OQ-08 |
| A-12 | P1 | **`@media` mới** trong CSS nguồn (hero video mobile) | UI-0.3 («không viết `@media` mới») | `c87c223` `ui-src/css/components.css` (+`@media (max-width: 767px)` cho `.portal-hero__video iframe`). Commit tên «fix(truoc-va-sau)» nhưng chứa CSS hero — sai phạm vi commit | hugo_dev |
| A-13 | P1 (điểm dừng) | **Thêm 5 trường schema** `home_hero_video_mobile`, `_2…_5` — thuộc điểm dừng «thêm trường settings_schema phải hỏi chủ dự án»; chưa thấy bằng chứng duyệt trong commit | Điểm dừng BA, 01 | `ff24a28` `configs/settings_schema.json` (+30 dòng); `728a6a7` `settings_data.json:1522` | hugo_dev → OQ-09 |
| A-14 | P1 (điểm dừng) | `/truoc-va-sau`: thẻ nhóm ca **đổi khung media sang `aspect-video` + `object-contain`** (trước: `aspect-[4/5]` video, `aspect-square` cặp ảnh) — đổi bố cục không thấy mockup trong `design/`; ảnh bìa 9:16 trong khung 16:9 ⇒ dải đen 2 bên | Điểm dừng «đổi bố cục khi chưa có mockup» | `8f159c7` `snippets/pc_ba_case_card.bwt:62,68,96` | hugomac_dev → OQ-10 |
| A-15 | P2 | Thẻ ca video ở `/truoc-va-sau` **vẫn có icon ▶ giữa thẻ** trong khi trang chủ đã bỏ theo chủ dự án | Nhất quán (cần chốt) | `snippets/pc_ba_case_card.bwt:63` | hugomac_dev → OQ-10 |
| A-16 | P2 | URL đặt lịch ghi cứng `/dat-lich-tu-van` trong khi đã có ô `portal_booking_url`; nhánh `else` này là hành vi mới (trước: không Zalo ⇒ không có nút) | 01 (cấu hình hoá) | `snippets/pc_ba_case_card.bwt:120`; schema `portal_booking_url` (`settings_schema.json:585`) | hugomac_dev |
| A-17 | P2 | Dùng màu palette thô `bg-slate-900` (không phải token) | UI-0 | `snippets/pc_ba_case_card.bwt:60`; `snippets/section_testimonials.bwt` (thẻ reels, dòng ~109) — có từ trước | hugomac_dev / chung |
| A-18 | P2 | Commit không đúng chuẩn: «update herro mobile» (`728a6a7`), «human push code» (`8f159c7`) — không conventional, không tiếng Việt có dấu mô tả; `728a6a7` trộn 13 ảnh JPG (~1,8 MB) vào `phase/` + 1 dòng cấu hình hero + 1 file docs | 02 (quy ước commit), AGENTS (phase là không gian tạm) | `728a6a7`, `8f159c7` | hugo_dev, hugomac_dev |
| A-19 | P2 | Email tác giả commit là địa chỉ máy (`minh@192.168.2.34`) — chưa cấu hình `git user.email` | Truy vết | `e8469e4`, `8f159c7` | hugomac_dev |
| A-20 | P2 (ghi nhận, ngoài 6 commit) | Chữ hiển thị ghi cứng ở trang đặt lịch: «Miễn phí», «Dịch vụ:», «Tư vấn da cùng Chuyên gia», «Chuyên gia phân tích tình trạng da…» | 01 (cấu hình hoá) | `templates/page.dat_lich_tu_van.bwt:24-27` | chung → T-07 |

**Điểm đạt (không vi phạm):** `e8469e4` — bỏ `style="display:none"` → class `hidden`, 3 SVG tay → `ui_icon`, `text-red-*` → token `text-sale`/`border-sale` (đúng UI-0); kiểm tra các class bị loại khỏi `pc-legacy-tw.css` (`h-[460px]`, `sm:h-[500px]`, `max-[991px]:border-b`, `min-h-[46px]`) không còn được dùng ⇒ không hồi quy. `3334b1e` — tắt «Tiếp thị liên kết» bằng ô cấu hình `btnaction_3` (đúng cấu hình hoá). `pc_ba_case_card.bwt` — nút/chấm điều hướng ≥ 44px, ảnh có `alt`/`width`/`height`/`lazy`, H3 không trùng H1. Menu đáy: vùng chạm `min-h-11` = 44px đạt.

---

## 2. Bộ thẻ việc (Phần B) — thứ tự ưu tiên đề xuất

Chú thích cột «Song song»: hai thẻ chạy song song không bao giờ chung file. `configs/settings_data.json`/`settings_schema.json` là file dùng chung ⇒ các thẻ chạm config chạy **tuần tự** theo thứ tự đánh số.

| Thẻ | Tiêu đề | Owner | File ghi | Phụ thuộc | Song song |
|---|---|---|---|---|---|
| T-01 | Chốt mô hình nhánh + dọn `8f159c7` | Chủ dự án + người sở hữu nhánh (không phải agent) | `AGENTS.md`, `.clinerules/04-…`, chỉ mục git (mode), `.project-agent/**`, `playwright.config.js`, `.gitignore` | — | Chặn mọi push |
| T-02 | Gỡ/ẩn 6 ca demo bịa | data-engineer | `data/articles-data.json` | T-01, OQ-02/03 | Có (≠ file khác) |
| T-03 | Menu đáy mobile về đúng quy chuẩn (đề xuất cho hugo_dev) | fe-core | `snippets/mobile_bottom_nav.bwt` (+ `configs/settings_data.json` nếu chọn phương án B) | T-01, OQ-08 | Có, trừ khi chạm config |
| T-04 | Hero `/truoc-va-sau` khung 1:1 | fe-feature | `templates/blog.truoc-va-sau.bwt` | OQ-04, OQ-05 | Có |
| T-05 | Thẻ nhóm ca `/truoc-va-sau` (khung, ▶, URL đặt lịch) | fe-feature | `snippets/pc_ba_case_card.bwt` | OQ-10 | Có (khác file T-04) — cùng owner nên làm nối tiếp T-04 |
| T-06 | Khối «Trước & Sau» trang chủ — dải dưới thẻ + khách/tuổi | fe-feature + data-engineer | `snippets/section_testimonials.bwt` (fe-feature); tag bài trên Sapo (chủ dự án/Claude Chrome) | OQ-06, OQ-07 | Có |
| T-07 | Bài video T&S: nhãn/tác giả, 5 short mới, ảnh bìa, ngày đăng | data-engineer (+ Claude Chrome thao tác Sapo) | `docs/claude-chrome-nhap-bai-truoc-sau.md`; `configs/settings_data.json` (chỉ khi OQ-11 chốt đổi giá trị) | OQ-11, OQ-12 | Có (trừ phần config: sau T-03) |
| T-08 | Hero video mobile bỏ `@media` mới | fe-core | `ui-src/css/components.css` (+ `assets/pc-ui.css` sinh lại) | OQ-09 | Không song song với thẻ khác có build `pc-ui.css` |
| T-09 | Trang đặt lịch — kiểm 390px + cấu hình hoá chữ | BA nghiệm thu; sửa (nếu FAIL) fe-feature | `templates/page.dat_lich_tu_van.bwt` | OQ-13 | Có |
| T-10 | Tầng AI/Worker — kiểm sau deploy + hạn mức Workers AI | data-engineer (BA chỉ định) | chỉ đọc + `docs/specs/` báo cáo; không sửa `PHARMA COSMETIC AI/**` trừ khi FAIL | OQ-14 | Có |

---

### T-01 · Chốt mô hình nhánh + dọn commit `8f159c7`  (ưu tiên 1 — chặn push)
- **Owner:** chủ dự án quyết; thao tác git do **người sở hữu nhánh** (`hugomac_dev`) làm. Agent không tự sửa (GIT-1, điểm dừng «merge nhánh của agent khác»).
- **File:** `AGENTS.md` (mục GIT-1), `.clinerules/04-quy-dinh-nhanh-va-luu-tru.md` (track hay xoá), mode toàn repo, `.project-agent/evidence/visual/report/index.html`, `playwright.config.js:21`, `.gitignore:9-11`.
- **Đề xuất kỹ thuật (để chủ dự án duyệt):** (a) commit riêng trả mode: `git ls-files -z | xargs -0 git update-index --chmod=-x` rồi giữ `+x` chỉ cho script thực sự cần chạy (`scripts/*.sh`), người làm trên Mac đặt `git config core.fileMode false` hoặc sửa umask; (b) `git rm --cached -r .project-agent`, đổi `outputFolder` Playwright sang thư mục đã ignore (vd `playwright-report/`) và thêm vào `.gitignore`, sửa ghi chú `.gitignore:9-11`; (c) một bản luật nhánh duy nhất: hoặc sửa GIT-1 trong AGENTS.md, hoặc xoá `.clinerules/04`.
- **AC:**
  - AC-01.1 `git ls-files -s | awk '$1=="100755"' | wc -l` chỉ còn các script được liệt kê rõ (danh sách do chủ dự án duyệt).
  - AC-01.2 `git ls-files .project-agent` rỗng; chạy `npx playwright test` xong `git status --porcelain` không có `.project-agent/`.
  - AC-01.3 `grep -n hugopc_dev AGENTS.md .clinerules/*.md` không còn 2 câu mâu thuẫn.
  - AC-01.4 Không push nhánh nào khi chưa có lệnh push nêu tên nhánh (GIT-1).
- **Rủi ro:** commit trả mode chạm ~980 file ⇒ xung đột khi merge với `hugo_dev`/`hugomac_dev` nếu không làm đồng bộ; xoá `.project-agent` mà không đổi `playwright.config.js` ⇒ lần chạy sau tạo lại.
- **Câu hỏi:** OQ-01.

### T-02 · Gỡ/ẩn 6 ca «demo» có dữ liệu bịa  (ưu tiên 2 — P0 nội dung y dược)
- **Owner:** data-engineer (đề xuất cho hugo_dev — người tạo commit `c87c223` tự áp dụng, hoặc chủ dự án cho phép làm trên `hugopc_dev`).
- **File:** `data/articles-data.json` (chỉ 6 khối bài thêm ở `c87c223`).
- **Việc:** theo OQ-02: (A) xoá 6 khối; hoặc (B) giữ làm dữ liệu dev nhưng thêm `[DEMO]` vào `title` (bộ lọc `pc_ba_case_card.bwt:38` sẽ ẩn) và bỏ `khach:`/`tuoi:`/`tinh:`/`tuan:`/con số «90%».
- **AC:**
  - AC-02.1 `grep -nE "Minh Anh|Thanh Hương|Thảo Vy|Quốc Tuấn|Bảo Ngọc|Gia Hân|90%" data/articles-data.json` không còn kết quả (hoặc chỉ còn trong bài có `[DEMO]` nếu chọn B và chủ dự án cho phép).
  - AC-02.2 Preview `/truoc-va-sau` và trang chủ 1440px + 390px không hiện 6 ca này.
  - AC-02.3 `node scripts/compliance-lint.js` exit 0; JSON parse PASS.
- **Rủi ro:** file `data/` dùng cho preview Vercel — xoá có thể làm nhóm «Nám & Sắc tố», «Sẹo rỗ» trống ⇒ tab lọc mất (đúng thực tế, chấp nhận).
- **Câu hỏi:** OQ-02, OQ-03.

### T-03 · Menu đáy mobile đúng quy chuẩn, giữ đúng 4 mục chủ dự án đã xác nhận  (ưu tiên 3)
- **Đây là việc của đồng đội (`hugo_dev`, commit `ff24a28`).** BA chỉ đề xuất; người sở hữu nhánh tự sửa, hoặc chủ dự án cho phép fe-core làm trên nhánh phiên.
- **Owner đề xuất:** fe-core. **File:** `snippets/mobile_bottom_nav.bwt`; `configs/settings_data.json` (chỉ phương án B).
- **Giữ nguyên (explicit):** 4 mục Trang chủ · Tin tức · Trước & sau · Tài khoản (thứ tự chờ OQ-08); kiểu icon trên + chữ dưới (kiểu Facebook).
- **Phương án (chủ dự án chọn — OQ-08):**
  - A. Không đổi schema: dựng lại 5 ô cấu hình sẵn có; đổi **giá trị** trong `settings_data` (ô «products» tắt; ô «blog» = Tin tức `/tin-tuc` icon `newspaper`; ô «wishlist» = Trước & sau `/truoc-va-sau` icon `images`/`wand-sparkles`). Hạn chế: thứ tự ô cố định home→products→wishlist→blog→account ⇒ ra «Trang chủ · Trước & sau · Tin tức · Tài khoản».
  - B. Như A nhưng thêm/đổi trường schema để có ô «Trước & sau» riêng và đúng thứ tự — **đụng điểm dừng schema**, cần chủ dự án duyệt diff.
- **AC:**
  - AC-03.1 `npm run lint:config` exit 0 (mọi `mobile_nav_*` được đọc).
  - AC-03.2 `node scripts/lint-guardrails.js --strict` exit 0 (`inlineSvg` của file về 0, icon qua `ui_icon`).
  - AC-03.3 Không còn `text-[10px]`; nhãn ≥ 12px (`text-xs` = `--fs-xs`), đo bằng DevTools ở 390px.
  - AC-03.4 Không href/nhãn ghi cứng: `grep -nE 'href="/(tin-tuc|truoc-va-sau)"|>Trang chủ<|>Tin tức<' snippets/mobile_bottom_nav.bwt` rỗng.
  - AC-03.5 390px: đủ 4 mục đúng thứ tự đã chốt, mỗi mục vùng chạm ≥ 44×44px, mục đang ở được tô `text-primary` + `aria-current="page"` trên: `/`, `/tin-tuc`, 1 bài tin tức, `/truoc-va-sau`, 1 bài trước-sau, `/account`.
  - AC-03.6 1440px: menu đáy ẩn (`min-[992px]:hidden`).
  - AC-03.7 `npm run lint:liquid-globals`, `npm run build:pc` exit 0.
- **Rủi ro:** đổi giá trị `settings_data` chỉ là bản local — trên Sapo admin phải chỉnh tay ô cấu hình tương ứng (ghi vào hướng dẫn); comment đầu file phải cập nhật đúng thực tế.
- **Câu hỏi:** OQ-08.

### T-04 · Hero trang `/truoc-va-sau` — khung ảnh 1:1  (ưu tiên 4)
- **Owner:** fe-feature. **File:** `templates/blog.truoc-va-sau.bwt` (khối hero dòng ~100-106).
- **Hiện trạng:** nguồn ảnh theo thứ tự: iframe trong Mô tả danh mục → ảnh trong Mô tả → `clinical_hero_before/after` → ca đầu (`:44-80`). Nhánh 1 ảnh: `<img class="block h-auto w-full" … width="840" height="630">` (`:103`) ⇒ ảnh bìa dọc 9:16 làm hero cao ~1147px; `width/height` khai 4:3 sai tỉ lệ thật.
- **Yêu cầu:** explicit — «tỉ lệ ảnh 1:1». inferred — áp cho nhánh 1 ảnh; nhánh video (`aspect-video`) và cặp ảnh có áp 1:1 không ⇒ OQ-05.
- **AC:**
  - AC-04.1 Khung hero ảnh đơn có `aspect-square` + `<img>` `h-full w-full object-cover`, `width`/`height` khai 1:1 (vd 840×840), giữ `fetchpriority="high"`, không `loading="lazy"` (ảnh LCP).
  - AC-04.2 1440px: chiều cao khung hero = chiều rộng cột (±2px), không vượt 1 màn hình (≤ 900px).
  - AC-04.3 390px: khung vuông, rộng = chiều rộng nội dung, không tràn ngang (`scrollWidth == clientWidth`).
  - AC-04.4 Đúng 1 `<h1>`; `npm run audit:ui` không phát sinh lỗi mới; `build:pc` exit 0.
- **Rủi ro:** `object-cover` cắt ảnh dọc 9:16 còn phần giữa — có thể cắt mất mặt/chữ trên ảnh bìa ⇒ cần chủ dự án xem ảnh chụp trước khi duyệt.
- **Câu hỏi:** OQ-04, OQ-05.

### T-05 · Thẻ nhóm ca trang `/truoc-va-sau` (`pc_ba_case_card.bwt`)  (ưu tiên 5)
- **Owner:** fe-feature (đề xuất cho hugomac_dev — file do `8f159c7` tạo). **File:** `snippets/pc_ba_case_card.bwt`.
- **Việc (chờ OQ-10):** khung media theo tỉ lệ chủ dự án chốt; icon ▶ giữ/bỏ; nút dự phòng đọc `settings.portal_booking_url | default: '/dat-lich-tu-van'` thay chuỗi cứng (`:120`); `bg-slate-900` → token nền tối nếu có.
- **AC:**
  - AC-05.1 Không chuỗi URL cứng: `grep -n '"/dat-lich-tu-van"' snippets/pc_ba_case_card.bwt` rỗng.
  - AC-05.2 1440px + 390px: ảnh bìa video không có dải đen/khoảng trống ngoài ý chủ dự án; các thẻ trong cùng hàng cao bằng nhau; nút CTA ghim đáy.
  - AC-05.3 Nút ‹ › và chấm ≥ 44px (giữ như hiện tại); `lint:guardrails --strict`, `build:pc` exit 0.
- **Câu hỏi:** OQ-10.

### T-06 · Khối «Trước & Sau» trang chủ — dải dưới thẻ + khách/tuổi  (ưu tiên 6)
- **Owner:** fe-feature (markup `snippets/section_testimonials.bwt`); dữ liệu tag trên Sapo do chủ dự án cung cấp, Claude Chrome nhập.
- **Đã xong (không làm lại):** tab lọc Swiper, «Xem tất cả» lên đầu, bỏ thanh tiến trình, bỏ ▶, dải dưới = tên bài + (khách · tuổi từ tag `khach:`/`tuoi:`, không tag ⇒ ẩn), bấm thẻ ⇒ trang chi tiết, rê chuột tự phát.
- **Treo:** (1) 13 bài chưa có tên khách/tuổi thật ⇒ **không nhập gì cho tới khi chủ dự án gửi dữ liệu thật** (dòng phụ tự ẩn — đúng); (2) nội dung dải dưới thẻ — chủ dự án nói «phía dưới để thông tin vào», chưa rõ bỏ hẳn hay đổi nội dung.
- **AC (chỉ áp khi OQ-06 đã chốt):**
  - AC-06.1 Dải dưới hiển thị đúng các trường chủ dự án chốt, lấy từ object `article` (title/tags/summary) — không ô nhập tay mới; chữ cố định qua `settings.*` + `| default:`.
  - AC-06.2 Bài không có tag `khach:`/`tuoi:` ⇒ không hiện chữ thay thế bịa (kiểm 3 thẻ bất kỳ).
  - AC-06.3 1440px (5 thẻ/hàng) và 390px (~1,6 thẻ): chữ dải dưới ≥ 12px, không tràn, không che quá 1/3 chiều cao thẻ.
  - AC-06.4 `npm run test:portal` exit 0 (snippet Home Portal); `build:pc`, `audit:ui` exit 0.
- **Câu hỏi:** OQ-06, OQ-07.

### T-07 · Bài video Trước & Sau: nhãn/tác giả, 5 short mới, ảnh bìa, ngày đăng  (ưu tiên 7)
- **Owner:** data-engineer (chuẩn bị dữ liệu + cập nhật `docs/claude-chrome-nhap-bai-truoc-sau.md`); Claude Chrome thao tác Sapo admin; đổi giá trị cấu hình chỉ sau OQ-11.
- **Hiện trạng:** nhãn `clinical_article_badges` = «Ca thực tế;Trị liệu 1:1 cùng chuyên gia» và `clinical_article_expert_label` = «Chuyên gia phụ trách» (đã cấu hình hoá — `settings_data.json:762-763`, render `templates/article.truoc-va-sau.bwt:117,128`) — áp cho **mọi** bài, kể cả 13 short không có mô tả ⇒ khẳng định «trị liệu 1:1 cùng chuyên gia» và «[tên người đăng bài] — Chuyên gia phụ trách» không có nguồn. Tên «Vũ Thiết» đến từ `article.author` (tài khoản đăng bài trên Sapo), nhãn «Chuyên gia phụ trách» do theme gắn.
- **Việc:**
  1. Theo OQ-11: đổi giá trị 2 ô cấu hình (hoặc để trống ⇒ cần sửa template để trống thì ẩn — hiện `| default:` sẽ hiện lại chữ mặc định; nếu chọn «ẩn» thì là thẻ fe-feature riêng trên `article.truoc-va-sau.bwt`).
  2. Nhập 5 short mới (`ZwwB9CnNZN0`, `63JCLYfhx4E`, `kCTvVYxvYeE`, `ihnQ9GuBFSo`, `1bNuJNp8joo`): cào trang từng short lấy tiêu đề/thời lượng/ngày đăng; chỉ dùng dữ liệu có trên YouTube (mô tả trống ⇒ không viết câu chuyện/kết quả).
  3. Tải 13 ảnh bìa ở `phase/truoc-sau-shorts/anh-dai-dien/` lên Sapo làm ảnh đại diện (đối chiếu tên file ↔ bài).
  4. Sửa ngày đăng trong tài liệu cho bài 1, 5, 6, 9, 12 theo YouTube (BA chưa tự xác minh lại — data-engineer phải ghi URL + ngày thấy trên trang làm bằng chứng).
- **AC:**
  - AC-07.1 Bảng 18 short trong tài liệu: mỗi dòng có URL, tiêu đề nguyên văn, ngày đăng khớp YouTube (bằng chứng: ngày + giờ cào).
  - AC-07.2 Không bài nào có nội dung/tag ngoài dữ liệu YouTube (`grep` tag `khach:|tuoi:|%` trong khối mới = rỗng).
  - AC-07.3 Trên preview 1440px + 390px: 18 bài có ảnh đại diện đúng, trang chi tiết nhúng đúng video, nhãn/dòng tác giả đúng như OQ-11 chốt.
  - AC-07.4 Sau khi nhập, xoá/archive `phase/truoc-sau-shorts/` (AGENTS: phase là không gian tạm).
- **Rủi ro:** ảnh JPG đã commit vào git ở `728a6a7` (~1,8 MB) — xoá thư mục không làm nhẹ lịch sử.
- **Câu hỏi:** OQ-11, OQ-12.

### T-08 · Hero video mobile — bỏ `@media` mới  (ưu tiên 8)
- **Owner:** fe-core (đề xuất cho hugo_dev). **File:** `ui-src/css/components.css` (khối `.portal-hero__video iframe`), `assets/pc-ui.css` (sinh lại bằng build).
- **AC:**
  - AC-08.1 `grep -n "@media" ui-src/css/components.css` không còn khối thêm ở `c87c223` (dùng biến/selector theo `data-*` hoặc tiền tố Tailwind `max-md:` qua `@apply`).
  - AC-08.2 390px: video hero dọc phủ kín khung, không viền đen; 1440px: video ngang như trước (so ảnh chụp trước/sau).
  - AC-08.3 `build:pc`, `lint:guardrails --strict`, `test:portal`, `audit:ui` exit 0.
- **Rủi ro:** `cqw/cqh` phụ thuộc container query — kiểm Safari iOS.
- **Câu hỏi:** OQ-09.

### T-09 · Trang đặt lịch — kiểm mobile 390px sau khi chuyển bản đồ  (ưu tiên 9)
- **Owner:** BA nghiệm thu; nếu FAIL ⇒ fe-feature sửa `templates/page.dat_lich_tu_van.bwt`.
- **Hiện trạng:** cột trái `col-12 col-lg-5` (nội dung trang + thẻ «Đặt lịch tư vấn miễn phí» có H1 + bản đồ) nằm **trên** cột form `col-12 col-lg-7` ở < 992px ⇒ bản đồ đẩy form xuống (`:12-70`).
- **AC:**
  - AC-09.1 1440px: bản đồ ngay dưới thẻ «Đặt lịch tư vấn miễn phí», form bên phải, không vỡ lưới.
  - AC-09.2 390px: ghi lại khoảng cách từ đầu trang tới ô «Họ và tên» (px) + ảnh chụp; chủ dự án quyết chấp nhận hay đổi thứ tự (OQ-13). Không tự đổi.
  - AC-09.3 390px: tab «Tiếp thị liên kết» không xuất hiện; mọi ô nhập ≥ 44px; đúng 1 `<h1>`.
  - AC-09.4 Nếu sửa: chữ «Miễn phí», «Dịch vụ:», «Tư vấn da cùng Chuyên gia», mô tả (`:24-27`) chuyển sang `settings.*` + `| default:` — **thêm trường schema ⇒ chờ chủ dự án duyệt**.
- **Câu hỏi:** OQ-13.

### T-10 · Tầng AI/Worker — kiểm sau deploy + hạn mức gói miễn phí  (ưu tiên 10)
- **Owner:** data-engineer (BA chỉ định; thư mục `PHARMA COSMETIC AI/` không thuộc phạm vi mặc định — chỉ đọc + gọi API, không sửa trừ khi có thẻ lỗi).
- **Hiện trạng:** `PHARMA COSMETIC AI/cloudflare/wrangler.toml` — `AI_LLM="on"`, model trả lời `@cf/google/gemma-4-26b-a4b-it`, model viết lại `@cf/meta/llama-3.2-3b-instruct`, `AI_TIMEOUT_MS=6000`, ghi chú «miễn phí 10.000 Neurons/ngày, reset 00:00 UTC», hết hạn mức ⇒ hạ cấp về bộ lõi tĩnh. Chặn thuốc kê đơn `RX_RE` ở `cloudflare/src/index.js` và `app/main.py` (OQ-6 cũ đã chốt).
- **AC:**
  - AC-10.1 Sau deploy: 10 câu hỏi kiểm có tên thuốc kê đơn (danh sách do chủ dự án duyệt) ⇒ 10/10 bị chặn, trả lời chuyển «Chuyên gia», không nêu liều/tên thuốc.
  - AC-10.2 10 câu thường ⇒ trả lời có nguồn từ chỉ mục, không chứa «Bác sĩ».
  - AC-10.3 Ước lượng Neurons/câu cho 2 model (đo trên Cloudflare dashboard) ⇒ số câu/ngày tối đa trong gói miễn phí; ghi vào báo cáo.
  - AC-10.4 Giả lập hết hạn mức/timeout (`AI_LLM="off"` trên môi trường thử) ⇒ Worker vẫn trả lời bằng bộ lõi tĩnh, HTTP 200, < 2s.
  - AC-10.5 CORS: gọi từ domain ngoài `ALLOWED_ORIGINS` bị chặn; vượt `RATE_LIMIT_PER_MIN=20` trả 429.
- **Rủi ro:** deploy Worker/`--prod` là điểm dừng — chỉ chủ dự án làm; đo Neurons cần quyền dashboard.
- **Câu hỏi:** OQ-14.

---

## 3. Câu hỏi mở cho chủ dự án (`open_questions`)

| OQ | Câu hỏi | Chặn thẻ |
|---|---|---|
| OQ-01 | Mô hình nhánh chốt thế nào? (a) `hugopc_dev` là nhánh làm việc của phiên này (giữ `.clinerules/04`, sửa GIT-1 trong AGENTS.md) hay (b) `hugopc_dev` là nhánh người khác (xoá `.clinerules/04`)? Ai sửa commit `8f159c7` (trả mode 644, gỡ `.project-agent`) — người sở hữu `hugomac_dev` hay cho phép làm trên `hugopc_dev`? Report Playwright sau này để ở đâu? | T-01 (chặn push) |
| OQ-02 | 6 ca demo trong `data/articles-data.json`: xoá hẳn (A) hay giữ làm dữ liệu dev có `[DEMO]` và bỏ tên/tuổi/% (B)? | T-02 |
| OQ-03 | Phác đồ nêu «Adapalene», «Tranexamic Acid» — có được nêu tên hoạt chất này trên web không (thuộc danh mục kê đơn?) — cần người có chuyên môn xác nhận. | T-02 |
| OQ-04 | Hero `/truoc-va-sau`: khi ô Mô tả danh mục trống, nguồn ảnh là gì — cặp ảnh cấu hình `clinical_hero_before/after`, ca đầu tiên, hay 1 ảnh riêng anh/chị sẽ tải lên? | T-04 |
| OQ-05 | Tỉ lệ 1:1 áp cho cả hero dạng video (đang 16:9) và cặp ảnh Trước/Sau (đang 2 ô vuông cạnh nhau) hay chỉ hero 1 ảnh? Chấp nhận `object-cover` cắt bớt ảnh bìa dọc không? | T-04 |
| OQ-06 | Khối Trước & Sau trang chủ — «phía dưới để thông tin vào» nghĩa là: (a) giữ dải trắng, hiện tên bài + khách · tuổi (như hiện tại), (b) bỏ hẳn dải, hay (c) đổi sang nội dung khác (ghi rõ trường nào: nhóm, thời gian, tình trạng…)? | T-06 |
| OQ-07 | Tên khách/tuổi cho 13 bài: anh/chị có dữ liệu thật (đã được khách đồng ý công khai) không? Không có ⇒ để trống vĩnh viễn (dòng phụ ẩn). | T-06 |
| OQ-08 | Menu đáy: thứ tự đúng là «Trang chủ · Tin tức · Trước & sau · Tài khoản» hay «Trang chủ · Trước & sau · Tin tức · Tài khoản» (comment code ghi kiểu thứ hai)? Chọn phương án A (không đổi schema, thứ tự theo ô cố định) hay B (đổi schema để đúng thứ tự)? Ai sửa — đồng đội `hugo_dev` hay cho fe-core làm? | T-03 |
| OQ-09 | 5 trường mới `home_hero_video_mobile*` (thêm ở `ff24a28`) anh/chị đã duyệt chưa? Giữ lại? | T-08 |
| OQ-10 | Trang `/truoc-va-sau` — thẻ nhóm ca: khung media nên là tỉ lệ nào (16:9 hiện tại / 4:5 / 1:1)? Có giữ icon ▶ trên thẻ video ở trang này không (trang chủ đã bỏ)? Có mockup không? | T-05 |
| OQ-11 | Nhãn «Trị liệu 1:1 cùng chuyên gia» và dòng «<tên người đăng> — Chuyên gia phụ trách» trên bài video: bỏ hẳn, đổi chữ (ghi chữ mới), hay giữ? Người đứng tên chuyên môn của từng ca là ai (họ tên + chức danh thật)? | T-07 |
| OQ-12 | 5 short mới: nhập vào danh mục Trước & Sau với cùng quy tắc (chỉ dữ liệu YouTube) — đúng không? Ngày đăng hiển thị theo ngày YouTube hay ngày nhập lên Sapo? | T-07 |
| OQ-13 | Trang đặt lịch 390px: chấp nhận bản đồ nằm trên form (khách phải cuộn qua bản đồ) hay muốn form lên trước, bản đồ xuống dưới trên mobile? | T-09 |
| OQ-14 | Danh sách câu hỏi kiểm thuốc kê đơn để nghiệm thu AI; khi hết hạn mức miễn phí có chấp nhận chạy bộ lõi tĩnh hay muốn nâng gói trả phí? Ai deploy Worker? | T-10 |

## 4. Nghiệm thu
Chưa có — các thẻ chưa thực hiện. Nghiệm thu từng thẻ sẽ ghi PASS/FAIL + lệnh + exit code thật tại đây.
