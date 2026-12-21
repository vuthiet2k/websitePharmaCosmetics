# pharma-cosmetics-preview — Hiến pháp agent (L0)

<!-- harness:begin id=core-rules spec=10.0.0 -->
<!-- Vùng này do harness quản lý. Không sửa tay — sẽ bị ghi đè khi nâng cấp. -->
## Quy trình bắt buộc
1. Mỗi phiên làm đúng 1 task trong `.agent/feature_list.json`. Không tự chọn task khác.
2. Discover-First: chạy `node harness/bin/haness.mjs discover --task <id>` và đọc mọi file trong `uses` trước khi sửa.
3. Tái sử dụng service/data/UI có sẵn trong `.agent/state/capabilities.json`. Không viết lại.
4. Chỉ sửa file trong `files_allowed` của task.
5. Xong: ghi 1 entry vào `.agent/progress.txt` (Summary / Files / Gotchas / Next). Không tự đánh dấu DONE.
6. Trước khi dừng: `node harness/bin/haness.mjs verify --mode full` phải xanh.

## Cấm tuyệt đối
- Sửa `tests/protected/**`, `harness/**`, `.claude/**`, `harness.config.json`, `harness.overrides.json`,
  `CLAUDE.md`, `.agent/feature_list.json`, `.agent/state/**`. Ghi bất kỳ file nào ngoài thư mục dự án.
- `git commit/push/reset/checkout`, `npm install`, `rm -rf`, `curl/wget`.
- Tạo script phụ hoặc dữ liệu giả để "cho test qua"; hardcode dữ liệu trong code chạy thật.
- Tên file rác (`utils2`, `chunk1`, `temp*`, `*.bak`, `helper.*`); file mới < 12 dòng.
- Đường dẫn tuyệt đối (ký tự ổ, `/mnt/`, `/home/`) trong bất kỳ file nào.

## Giới hạn
- Dòng mỗi file: .ts/.js/.mjs 200. Dòng ≤ 120 ký tự. Không ternary lồng nhau.
- Không né giới hạn bằng one-liner hay tách file vụn — Evaluator chấm điểm lách luật.

## Khi bị chặn
- Hook trả `[GUARDRAIL]`: đọc lý do, sửa đúng chỗ. Không tìm đường vòng qua shell.
- Lỗi môi trường (port, đĩa, mạng): dừng và báo, không sửa code để né.

## Tra cứu
- Bộ nhớ lạnh: `node harness/bin/haness.mjs memory search "<từ khoá>"`.
- Quyết định đang hiệu lực: `.agent/decisions.md` mục `## Active`.
- Độ tin cậy: Mã nguồn & Spec > Git log > capabilities.json > ghi chú agent.
<!-- harness:end id=core-rules -->

## Luật riêng của dự án
<!-- Phần dưới đây thuộc về dự án. Harness không bao giờ sửa. Giữ cả file ≤ 60 dòng. -->
- Luật riêng đầy đủ (theme Sapo, UI-0, GIT-1, màu thương hiệu…): xem phần dưới vùng harness trong `AGENTS.md`.
