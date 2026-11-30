# Chat AI đợt hai: bản nháp nội dung tư vấn (thẻ T1)

Trạng thái: **bản nháp, chờ Chuyên gia duyệt**. Mặc định công tắc `ai_chat_med_approved` = TẮT, nên web chưa hiện các đoạn dưới đây.
Nguồn: SPEC-CHAT-AI-2-2026-11-30 mục 4, tiêu chí C2-12, quyết định Q2. Không có tài liệu số liệu nào được dùng; mọi đoạn chỉ là nguyên tắc chăm sóc da chung (inferred từ kiến thức chăm sóc da phổ thông, không trích nguồn số liệu).

Quy ước khi T2 áp vào cấu hình:
- Mỗi dòng trong khối mã là một dòng giá trị (textarea: mỗi dòng = một gạch hoặc một lời dặn).
- Khối «Ghi chú» không đưa vào cấu hình.
- Không có tên sản phẩm, số liệu, %, thời gian hiệu quả hay cam kết công dụng.
- Danh xưng duy nhất: «Chuyên gia».

---

## 1. `ai_chat_tips_<need>` (2–3 gạch tư vấn, 5 nhóm)

### 1.1 `ai_chat_tips_mun` — bản nháp — chờ Chuyên gia duyệt
```
Làm sạch nhẹ nhàng, tránh chà xát mạnh hoặc nặn mụn bằng tay.
Chọn sản phẩm dịu nhẹ, không gây bí da, bổ sung từng món một để dễ theo dõi phản ứng của da.
Nếu tình trạng nặng hoặc kéo dài, nên trao đổi với Chuyên gia để được hướng dẫn phù hợp.
```
Ghi chú: nguyên tắc dựa vào: làm sạch dịu nhẹ, thêm từng sản phẩm một, chuyển Chuyên gia khi nặng. Không có số liệu.

### 1.2 `ai_chat_tips_nam` — bản nháp — chờ Chuyên gia duyệt
```
Bảo vệ da khỏi ánh nắng hằng ngày là nguyên tắc nền tảng khi chăm sóc vùng da sạm màu.
Ưu tiên sản phẩm dịu nhẹ, tránh kích ứng vì da bị kích ứng có thể sạm màu hơn.
Tình trạng da sạm màu có nhiều nguyên nhân khác nhau, nên được Chuyên gia thăm khám trước khi chọn hướng chăm sóc.
```
Ghi chú: nguyên tắc dựa vào: chống nắng, tránh kích ứng, thăm khám nguyên nhân. Không hứa kết quả.

### 1.3 `ai_chat_tips_phuc_hoi` — bản nháp — chờ Chuyên gia duyệt
```
Giai đoạn da đang yếu, ưu tiên làm sạch dịu nhẹ và giữ ẩm để hỗ trợ hàng rào bảo vệ da.
Tạm tránh các sản phẩm có tính tẩy tế bào chết mạnh hoặc gây kích ứng cho đến khi da ổn định.
Luôn bảo vệ da khỏi nắng và theo dõi phản ứng của da; nếu bất thường hãy liên hệ Chuyên gia.
```
Ghi chú: nguyên tắc dựa vào: hàng rào bảo vệ da, tránh tác nhân mạnh, chống nắng. Không nêu thời gian phục hồi.

### 1.4 `ai_chat_tips_chong_nang` — bản nháp — chờ Chuyên gia duyệt
```
Chống nắng là bước nên có mỗi ngày vào buổi sáng, kể cả khi trời râm hoặc ở trong nhà.
Thoa đủ lượng và thoa lại khi cần, nhất là khi đi ngoài trời lâu hoặc ra nhiều mồ hôi.
Chọn kết cấu phù hợp loại da của bạn để dễ duy trì thói quen sử dụng.
```
Ghi chú: nguyên tắc dựa vào: thói quen chống nắng chung. Không nêu chỉ số, không so sánh sản phẩm.

### 1.5 `ai_chat_tips_nhay_cam` — bản nháp — chờ Chuyên gia duyệt
```
Giữ quy trình đơn giản, ưu tiên sản phẩm dịu nhẹ và ít thành phần.
Thử sản phẩm mới ở một vùng nhỏ trước, thêm từng món một để dễ nhận biết món nào không hợp.
Nếu da đỏ, rát hoặc ngứa kéo dài, hãy ngừng sản phẩm nghi ngờ và liên hệ Chuyên gia.
```
Ghi chú: nguyên tắc dựa vào: đơn giản hoá, thử vùng nhỏ, ngừng khi kích ứng.

---

## 2. `ai_chat_reason_<need>` (1 dòng lý do trên thẻ, 5 nhóm)

Câu hạn chế, không khẳng định công dụng; chỉ nói sản phẩm thuộc nhóm nhu cầu.

| id | Giá trị đề xuất (bản nháp — chờ Chuyên gia duyệt) |
|---|---|
| `ai_chat_reason_mun` | Sản phẩm thuộc nhóm chăm sóc da dầu, da mụn |
| `ai_chat_reason_nam` | Sản phẩm thuộc nhóm chăm sóc da sạm, nám |
| `ai_chat_reason_phuc_hoi` | Sản phẩm thuộc nhóm chăm sóc phục hồi da |
| `ai_chat_reason_chong_nang` | Sản phẩm thuộc nhóm bảo vệ da khỏi nắng |
| `ai_chat_reason_nhay_cam` | Sản phẩm thuộc nhóm chăm sóc da nhạy cảm |

Ghi chú: nguồn: tên nhóm nhu cầu theo SPEC mục 3 (`need`). Việc sản phẩm có đúng nhóm do T4 lọc theo thẻ/từ khoá dữ liệu, không do dòng này khẳng định.

---

## 3. `ai_chat_routine_am_notes` (3 dòng = lời dặn 3 bước Sáng) — bản nháp — chờ Chuyên gia duyệt
Thứ tự khớp `ai_chat_routine_am_steps` (Làm sạch; Dưỡng/Treatment; Chống nắng).
```
Làm sạch nhẹ nhàng, tránh chà xát mạnh.
Chọn một sản phẩm dưỡng hoặc treatment phù hợp loại da, thêm từng món một để theo dõi phản ứng.
Thoa chống nắng ở bước cuối mỗi buổi sáng, thoa đủ lượng.
```
Ghi chú: nguyên tắc dựa vào: thứ tự chăm sóc da cơ bản, chống nắng là bước cuối buổi sáng.

## 4. `ai_chat_routine_pm_notes` (3 dòng = lời dặn 3 bước Tối) — bản nháp — chờ Chuyên gia duyệt
Thứ tự khớp `ai_chat_routine_pm_steps` (Làm sạch; Dưỡng/Treatment; Dưỡng ẩm).
```
Làm sạch để loại bỏ bụi bẩn và kem chống nắng trong ngày, thao tác nhẹ nhàng.
Dùng treatment ở mức vừa phải; nếu da có dấu hiệu khó chịu, hãy giảm bớt hoặc ngừng.
Dưỡng ẩm để giữ da mềm mại và hỗ trợ hàng rào bảo vệ da.
```
Ghi chú: nguyên tắc dựa vào: làm sạch cuối ngày, dùng treatment vừa phải, dưỡng ẩm. Không nêu hoạt chất, tần suất hay nồng độ.

---

## 5. `ai_chat_pregnancy_note` — bản nháp — chờ Chuyên gia duyệt
```
Trong thai kỳ và giai đoạn cho con bú, da và cơ thể nhạy cảm hơn, nên thận trọng với một số hoạt chất, trong đó có nhóm Retinoids (như retinol).
Vì vậy, chúng tôi không đưa ra gợi ý sản phẩm cho trường hợp này khi chưa có tư vấn cá nhân.
Bạn nên trao đổi với Chuyên gia trước khi dùng bất kỳ sản phẩm chứa hoạt chất nào. Hãy dùng các nút bên dưới để liên hệ.
```
Ghi chú: nguyên tắc dựa vào: thận trọng hoạt chất trong thai kỳ, không gợi ý SP, chuyển Chuyên gia theo ý C2-09. Không nhắc chức danh nào khác ngoài «Chuyên gia».

---

## 6. `ai_chat_irritation_note` — bản nháp — chờ Chuyên gia duyệt
```
Nếu da đang đỏ, rát hoặc khó chịu, hãy tạm ngừng sản phẩm nghi ngờ gây kích ứng.
Làm sạch dịu nhẹ, dùng sản phẩm làm dịu và giữ ẩm, tránh chà xát hoặc thêm sản phẩm mới trong lúc da chưa ổn định.
Theo dõi tình trạng da; nếu sưng nhiều, đau, phồng rộp, lan rộng hoặc không cải thiện, hãy liên hệ Chuyên gia ngay.
```
Ghi chú: nguyên tắc dựa vào: tạm ngừng tác nhân, làm dịu, theo dõi dấu hiệu nặng, theo ý C2-10. Không nêu thời gian.

---

## 7. Đối chiếu C2-12 (tự kiểm)
| Kiểm | Kết quả |
|---|---|
| Chức danh bị cấm theo RULE-P0-02 | không có (lệnh grep ở SPEC mục 7 trả 0) |
| Số liệu, %, thời gian hiệu quả, tên sản phẩm | không có |
| Cụm pháp lý bị cấm (RULE-P0-06) | không có |
| Cam kết chữa khỏi | không có |
| Mỗi đoạn ghi «bản nháp — chờ Chuyên gia duyệt» | có (tips, reason, routine, pregnancy, irritation) |

## 8. Cần chủ dự án / Chuyên gia cung cấp
- Chuyên gia duyệt hoặc sửa toàn bộ văn bản trên trước khi bật `ai_chat_med_approved`.
- Quyết định có nhắc thêm chuyên khoa khác ngoài «Chuyên gia» trong lời thai kỳ hay không (hiện không nhắc).
- Nếu muốn dòng lý do cụ thể hơn (theo từng sản phẩm): cần nguồn thành phần/công dụng đã duyệt, hiện chưa có nên không viết.
