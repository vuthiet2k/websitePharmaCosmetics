# Rubric nghiệm thu (spec 10.0.0)

Mỗi mục: PASS / FAIL + bằng chứng. Một FAIL ở mục 1–4 → REJECT.

| # | Tiêu chí | FAIL khi |
|---|---|---|
| 1 | Đáp ứng acceptance | Tiêu chí nào thiếu code hoặc thiếu test chứng minh |
| 2 | Tái sử dụng | Viết lại logic đã có trong `uses`/`capabilities.json`; không gọi service đã chỉ định |
| 3 | Không dữ liệu giả | Hardcode dữ liệu nghiệp vụ, mock trá hình trong code chạy thật, script phụ |
| 4 | Không lách luật | One-liner nhồi nhét, ternary lồng, tách file vụn, đổi test cho khớp code, tắt lint bằng comment |
| 5 | Phạm vi | File đổi ngoài kế hoạch, thay đổi không liên quan task |
| 6 | Dễ bảo trì | Tên không phản ánh domain; hàm > 60 dòng; logic nghiệp vụ nằm trong lớp view |
| 7 | Xử lý lỗi & biên | Thiếu trạng thái rỗng/lỗi/biên mà acceptance hoặc domain đòi hỏi |
| 8 | Quyết định kiến trúc | Vi phạm mục `## Active` trong `.agent/decisions.md` |

Tiêu chí riêng của dự án: khai báo trong `harness.overrides.json` → `"+rubricExtra": ["..."]`; harness nối vào brief của Evaluator.
