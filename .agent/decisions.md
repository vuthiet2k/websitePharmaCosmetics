# Quyết định kiến trúc của dự án (ADR)

Mỗi quyết định: `### D-xxx | YYYY-MM-DD | Tiêu đề` rồi 3 dòng Bối cảnh / Quyết định / Hệ quả.
Quyết định bị thay thế → chuyển xuống `## Superseded` kèm `(superseded by D-yyy)`; archiver đẩy sang HDD.
Agent chỉ được **đề xuất** (thêm vào `## Proposed`); người hoặc Planner chuyển lên `## Active`.

## Active
### D-002 | 2026-10-24 | UI-STANDARD là nguồn duy nhất về giao diện
Bối cảnh: Nhiều tài liệu giao diện chồng chéo (.clinerules/03, bản nháp Hugo cũ).
Quyết định: docs/UI-STANDARD.md thắng khi mâu thuẫn về giao diện; Rule&HDKTXD.md + .clinerules là rule nền tảng Sapo.
Hệ quả: Mọi task UI phải trích luật R1–R10 / UI-x.y trong acceptance.

### D-003 | 2026-11-14 | Màu thương hiệu #3CB371 và 100% Tailwind (UI-BRAND, UI-0, UI-2.9)
Bối cảnh: Màu và CSS tự chế trôi dạt giữa các trang.
Quyết định: #3CB371 là màu chính duy nhất; markup mới chỉ class Tailwind, không style inline/@media mới; cỡ chữ qua var(--fs-*).
Hệ quả: lint:guardrails FAIL nếu vi phạm; ngoại lệ duy nhất là MOPS admin.

### D-004 | 2026-11-24 | Luật nhánh GIT-1
Bối cảnh: Sự cố commit 02f9859 lên nhánh người khác.
Quyết định: Agent không commit/push/merge vào nhánh người khác (hugopc_dev, hugomac_dev, main, gemini/*); chỉ push nhánh chủ dự án gọi tên, sau khi nghiệm thu PASS.
Hệ quả: Harness phải cấu hình nhánh chính và protectedPaths tương ứng; không auto-push.

### D-005 | 2026-12-06 | Áp dụng Local Agent Harness spec 1.0.0
Bối cảnh: Cần kỷ luật tất định cho agent chạy dài; đội agent .claude/agents đã tồn tại.
Quyết định: Hồ sơ L2 (.agent/) lập trước; kích hoạt đủ bằng prompt 01→03 sau khi máy có vault HDD.
Hệ quả: Mọi tuỳ biến harness đi qua harness.overrides.json và được ghi lại tại đây.

### D-008 | 2026-12-13 | Nâng harness 1.0.0 → 8.0.1
Bối cảnh: Brain có phiên bản mới.
Quyết định: Áp migrations 1.0.0 → 8.0.1 (xem CHANGELOG của brain).
Hệ quả: Render lại file managed/sections/generated.

### D-009 | 2026-12-21 | Nâng harness tại chỗ 8.0.1 → 10.0.0 và gắn vault máy HOANGTHIET2K
Bối cảnh: Brain lên spec 10.0.0 (Thin Kernel + Enterprise Studio); nhánh hugo_dev còn thay đổi đang làm dở nên nâng tại chỗ không tạo nhánh/commit, đồng thời chuyển vaultId sang hdd-main-c53146 của máy hiện tại.
Quyết định: Áp migrations 8.0.1 → 10.0.0 (render Thin Kernel + cập nhật lock/sections/config) và chạy relocate gắn vault E:.
Hệ quả: Giữ nguyên toàn bộ code đang sửa, overrides và .agent/*; dự án xuất hiện trong Fleet/Studio máy hiện tại.

### D-010 | 2026-12-24 | Nâng harness 8.0.1 → 10.0.0
Bối cảnh: Brain có phiên bản mới.
Quyết định: Áp migrations 8.0.1 → 10.0.0 (xem CHANGELOG của brain).
Hệ quả: Render lại file managed/sections/generated.

## Proposed
### D-006 | 2026-12-06 | Adapter harness cho theme Sapo
Bối cảnh: Thuật toán detect cho ra node-backend (có package.json, không vue/react), nhưng dự án là theme Liquid .bwt.
Quyết định: (đề xuất) dùng node-backend + overrides: verify = build:pc, lint:guardrails, lint:liquid-globals, test:portal; protectedPaths gồm configs/settings_data.json, templates/page.mops-admin.bwt, snippets/mops_admin_tab_*.
Hệ quả: Cần chủ dự án duyệt trước prompt 01.

### D-007 | 2026-12-09 | Bỏ quyền push hugopc_dev khỏi bashAllow
Bối cảnh: harness.overrides.json cho phép `git push origin hugopc_dev`, trái D-004 (GIT-1: hugopc_dev là nhánh người khác).
Quyết định: (đã làm theo lệnh chủ dự án) xoá mục push khỏi bashAllow trong overrides; push chỉ khi người dùng bảo, chạy tay.
Hệ quả: harness.config.json (generated, G01) cần người sinh lại hoặc sửa tay cho khớp overrides.

## Superseded
