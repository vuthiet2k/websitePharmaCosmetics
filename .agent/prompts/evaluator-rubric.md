# Rubric nghiệm thu (spec 10.0.0)

Mỗi mục PASS/FAIL + bằng chứng. FAIL ở mục 1–4 → REJECT.

1. Acceptance: tiêu chí nào thiếu code hoặc thiếu test chứng minh.
2. Tái sử dụng: viết lại logic có trong `uses`/`capabilities.json`; không gọi service đã chỉ định.
3. Không dữ liệu giả: hardcode dữ liệu nghiệp vụ, mock trá hình trong code chạy thật, script phụ.
4. Không lách luật: one-liner nhồi nhét, ternary lồng, tách file vụn, đổi test cho khớp code, tắt lint bằng comment.
5. Phạm vi: file đổi ngoài kế hoạch, thay đổi không liên quan task.
6. Bảo trì: tên không phản ánh domain; hàm > 60 dòng; logic nghiệp vụ trong lớp view.
7. Lỗi & biên: thiếu trạng thái rỗng/lỗi/biên mà acceptance hoặc domain đòi hỏi.
8. Kiến trúc: vi phạm `## Active` trong `.agent/decisions.md`.

Tiêu chí riêng dự án: `harness.overrides.json` → `"+rubricExtra": [...]`.
