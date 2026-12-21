# AGENTS.md — Chỉ dẫn cho AI agent làm việc trong repo này

<!-- harness:begin id=agents-pointer spec=10.0.0 -->
Dự án này dùng Local Agent Harness (spec 10.0.0).
Luật bắt buộc nằm trong `CLAUDE.md` — đọc toàn bộ file đó trước khi làm bất cứ việc gì.
Các công cụ không có hook (Codex, Gemini CLI, Cursor) vẫn bị kiểm bởi `node harness/bin/haness.mjs verify --mode full` (hoặc MCP server `node harness/bin/haness.mjs mcp`)
sau mỗi phiên; vi phạm sẽ bị loại bỏ toàn bộ thay đổi.
<!-- harness:end id=agents-pointer -->

Repo: **websitePharmaCosmetics** — theme giao diện **Sapo Web (.bwt)** cho Pharma Cosmetics
(nhánh làm việc: `hugo-theme-sept2026`; việc giao diện từ 24/10/2026 làm trên `ui-fix` — đi trước 186 commit, chưa merge
— đối soát 04/11/2026, xem README).

## Bắt buộc đọc trước khi sửa bất kỳ file theme nào

0. [`docs/UI-STANDARD.md`](./docs/UI-STANDARD.md) — **Chuẩn triển khai UX/UI (chốt 24/10/2026)**: nguồn duy nhất về
   giao diện — luật R1–R10, token, thư viện component `ui_*` / class `pc-*`, Do/Don't, lỗi L01–L44, vòng lặp tự sửa
   (`bash scripts/ui-loop.sh`, nhánh `ui-fix`). Mâu thuẫn với `.clinerules/03` về giao diện ⇒ UI-STANDARD thắng
   (vd icon SVG `ui_icon` thay Font Awesome UI-9; chữ mobile ≥ 12px; vùng chạm ≥ 44px).
1. [`Rule&HDKTXD.md`](./Rule&HDKTXD.md) — **Cẩm nang Quy chế, Rule & Hướng dẫn Kỹ thuật phát triển
   Theme Sapo Web** (nguồn chuẩn duy nhất: checklist review theme, quy chuẩn `theme.bwt`, Liquid,
   38 objects, `settings_schema.json`, kỹ thuật tính năng, hiệu năng/SEO, quy chế đối tác).
2. [`.clinerules/01-quy-chuan-theme-sapo.md`](./.clinerules/01-quy-chuan-theme-sapo.md) — bản chắt lọc
   **BẮT BUỘC** của cẩm nang (áp dụng cho mọi thay đổi `templates/`, `snippets/`, `layouts/`,
   `configs/`, `assets/`) + self-check trước khi báo hoàn thành.
3. [`.clinerules/02-du-an-pharma-cosmetics.md`](./.clinerules/02-du-an-pharma-cosmetics.md) — thực tế
   repo: lệnh dev/build/test, quy ước code & commit, giới hạn deploy Vercel, những việc phải tránh.
4. [`.clinerules/03-chuan-giao-dien-ui.md`](./.clinerules/03-chuan-giao-dien-ui.md) — **chuẩn giao diện storefront**
   (tiêu chí UI-x.y: khung, chữ, màu, nút, thẻ SP, ảnh, header/footer) + công cụ kiểm `npm run audit:ui`
   (trình duyệt thật 1440/390px). Lệnh `/goal` (`.claude/commands/goal.md`) chạy review + sửa theo bộ rule này.
5. [`README.md`](./README.md) — tổng quan dự án, cấu trúc thư mục, danh mục tài liệu.
6. **Đội agent (Claude Code, từ 20/11/2026):** `.claude/agents/` — `ba-lead` (phân tích + nghiệm thu), `fe-core`,
   `fe-feature`, `data-engineer`; giao việc bằng `/team <yêu cầu>`. Phạm vi ghi từng vai: `docs/TEAMWORK-WORKFLOW.md` chương 0.

## Tóm tắt nhanh (không thay thế 2 file rule ở trên)

- **Zero-Bloat Settings (SSOT + Native-First + Convention over Configuration, chốt 13/12/2026):**
  - CHỈ GIỮ 3 loại trường: (1) brand token & thông tin chung — logo, favicon, màu (`#3CB371`, UI-BRAND),
    font, hotline/địa chỉ/MXH/pháp lý; (2) object pointer — mỗi khối trỏ 1 `link_list`/`collection`/
    `blog`/`page`, tên/ảnh/link/mô tả đọc từ chính object; (3) toggle layout & campaign — bật/tắt section,
    số lượng hiển thị, banner chiến dịch, mã nhúng.
  - CẤM 4 loại: (1) trùng nguồn native object (ô tên/mô tả/ảnh nhập tay kèm `link_list`; mẫu đã dọn
    `snippets/section_solutions.bwt`); (2) slot đánh số `_1_.._N_`; (3) micro-copy UI cố định (nhãn nút,
    placeholder, trạng thái rỗng — viết thẳng trong snippet); (4) key chết/mồ côi/di sản.
  - `npm run lint:config-health` chặn vượt `MAX_SCHEMA_FIELDS`, slot đánh số vượt baseline, và báo dead key.
- **Màu thương hiệu bất di bất dịch (RULE CỨNG UI-BRAND, chốt 14/11/2026):** `#3CB371` (MediumSeaGreen) là **MÀU XANH THƯƠNG HIỆU** duy nhất của Pharma Cosmetics. Dùng cho: Topbar (`header_topbar_bg`), nút CTA chính, icon chủ đạo, badge, viền nhấn, màu chủ đạo theme (`theme_main_color`). Tuyệt đối không tự ý đổi Topbar hay màu chính sang bất kỳ mã màu nào khác.
- **Class Tailwind + màu theo cấu hình (RULE CỨNG UI-0, chốt 14/11/2026 — thắng mọi mục giao diện khác):** markup mới/sửa dùng 100% class Tailwind (`bg-primary`, `bg-btn`, `bg-card`, `bg-flash`…), màu chỉ đổi ở Cấu hình theme › Màu sắc; không class CSS tự đặt, không `style=""`/`<style>`, không `@media` mới, không dark mode tự động; dữ liệu có trên object Sapo thì đọc object, không tạo ô nhập tay. Trang kiểm `/ui-kit`. Chi tiết: `.clinerules/03` mục UI-0.
- **Cỡ chữ = biến (RULE CỨNG UI-2.9):** mọi `font-size`/`font:` dùng `var(--fs-*)` (`snippets/design_tokens.bwt`) — cấm px/rem/pt ghi cứng; `npm run lint:guardrails` (trong `build:sapo`) FAIL nếu vi phạm. Cần cỡ mới thì thêm bậc token, không ghi số tại chỗ.
- **Icon = Font Awesome 6 Free (RULE CỨNG UI-9):** thư viện duy nhất, nạp 1 lần qua CDN trong `layouts/theme.bwt`; cú pháp `fa-solid fa-x` + `aria-hidden="true"`; cấm emoji/ký tự/ảnh làm icon, cấm cú pháp `fas`/`fa fa-`; không thêm SVG icon tự vẽ (`lint:guardrails` FAIL/baseline). MOPS admin là ngoại lệ (Material Symbols).
- Liquid: chuỗi rỗng là TRUE ⇒ kiểm tra bằng `!= blank`; ảnh phải qua `img_url` + `alt` riêng +
  `width`/`height`, `loading="lazy"` (trừ ảnh hero/LCP phải preload); mỗi trang 1 `<h1>`.
- Kiểm tra tối thiểu trước khi báo xong: parse JSON config, `npm run build` khi sửa asset,
  `npm run test:portal` khi sửa snippet Home Portal.
- Commit: **conventional commits + tiếng Việt có dấu**; comment tiếng Việt nêu lý do (kèm ngày/mã
  vấn đề khi có: `REOPEN`, `T-xxx`, `MOPS`).
- Deploy: push nhánh `hugo-theme-sept2026` chỉ tạo **Preview**; production alias
  `https://hugo-theme-sept2026-test.vercel.app` chỉ đổi khi deploy thủ công
  `npx vercel --prod --yes` (**cần token/login** — máy dev không lưu credential).
- **Nhánh & push (RULE CỨNG GIT-1, chốt 24/11/2026 — sau sự cố commit `02f9859`):**
  - **Agent không commit, push hay merge vào nhánh của người khác** — gồm `hugopc_dev` (nhánh của người khác,
    cũng là production branch của Cloudflare Worker), `hugomac_dev`, `main`, `gemini/*`… Chỉ làm trên nhánh
    đang checkout của phiên; không đẩy `nhánh-mình:nhánh-khác`. Việc cần lên nhánh khác ⇒ báo chủ dự án để
    người sở hữu nhánh tự làm.
  - **Chỉ push đúng nhánh chủ dự án gọi tên** trong tin nhắn; không push "kèm" nhánh khác (vd được bảo push
    `hugopc_dev` thì không push `hugo_dev`). Không có lệnh push rõ ràng ⇒ không push.
  - **Không commit/push trước khi cổng nghiệm thu PASS** (pytest + parity + nghiệm thu `ba-lead` khi chạy `/team`).
    Chủ dự án bảo push mà nghiệm thu chưa xong ⇒ báo trạng thái, chờ xong rồi mới push.
- Không dựng lại `.project-agent/`; không bịa dữ liệu (đánh giá, % đã bán, thống kê);
  không commit `dist/`, `vercel-dist/`, `node_modules/`, `.env*` thật, `.vercel/`.
- **Rule phải có sẵn từ đầu dự án trong `.clinerules/`/`Rule&HDKTXD.md` — không phải thứ đi "phát hiện
  dần" qua từng phase việc.** Rule là nguyên tắc đứng vững quanh năm bất kể đang làm việc gì: cấu hình
  hoá (không hardcode), dùng "Chuyên gia" chứ không "Bác sĩ" (RULE-P0-02), ảnh phải `img_url`+`alt`
  riêng, v.v. — những thứ này *phải* nằm trong rule chuẩn trước khi bắt tay code, không đợi một phase
  cụ thể "phát hiện" ra rồi mới ghi lại.
- `phase/<tên-việc>/` vẫn dùng được để chia việc theo từng đầu việc cụ thể (báo cáo QA cần đối chiếu,
  bản nháp thiết kế...) — nhưng đó là **không gian làm việc tạm, làm xong thì thôi**: xong việc thì dọn
  (xoá hoặc archive), không để tồn tại vĩnh viễn như một nguồn rule. Bất kỳ phát hiện nào trong lúc làm
  phase mà **đứng vững lâu dài** (vd một mapping kiến trúc, một quyết định thiết kế chốt) phải được chép
  thẳng vào `.clinerules`/`Rule&HDKTXD.md` trước khi đóng phase đó — không để nó chỉ tồn tại trong
  `phase/` rồi biến mất theo phase.