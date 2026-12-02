# Khảo sát bộ lọc danh mục Sapo — 03/12/2026

Phạm vi: chỉ khảo sát, không sửa theme. Số liệu từ `data/products-data.json` (5.586 SP) và `data/collections-data.json` (456 danh mục) — là **ảnh chụp trong repo**, có thể lệch so với dữ liệu sống trên Sapo.
Mức tin cậy: "ĐÃ ĐỌC" = thấy trong file; "CHƯA XÁC MINH" = repo không có bằng chứng, cần thử trên site Sapo thật.

## 1. Bộ lọc hoạt động thế nào

**Luồng (ĐÃ ĐỌC):** tick ô → `filter.addValue(group, field, value, operator)` → `Bizweb.SearchFilter` dựng URL `/search?q=<field>:<value> AND <field>:<value> …&view=…&page=…&sortby=…` (`assets/search_filter.js:148-163`, `assets/col.js.bwt:243-258`) → AJAX `$.get` nhét kết quả vào `#ajax-result` (`col.js.bwt:283-285`).
- Các nhóm khác nhau nối bằng ` AND `; nhiều giá trị trong cùng một nhóm nối ` OR ` và bọc ngoặc (`search_filter.js:46-66`, `:155`).
- Danh mục hiện tại được ghép vào `q` dưới dạng `collections:<id>` bằng AND (`.clinerules/02-du-an-pharma-cosmetics.md:428-429`, từ `footer_script.bwt`).
- Trường theme gửi: `product_type.filter_key`, `vendor`, `tags`, `price_min` (`aside-filter.bwt:18,36,55,73,89`; `col.js.bwt:63-68`).
- Tài liệu Sapo trong repo: `.clinerules/02:424-439` (trích từ trang hướng dẫn tìm kiếm của Sapo + theme demo) nêu trường hợp lệ `name, price_min, alias, vendor, product_type, collections, tags, sku`; `Rule&HDKTXD.md:127` chỉ nêu `field` (name, vendor, sku, tags…) và `sortby price_min:asc`. **`product_type.filter_key` không có trong tài liệu nào của repo** (`.clinerules/02:427` ghi "theme dùng thêm"). Nó đến từ bộ lọc cũ của theme Sapo gốc, nên khả năng cao là biến thể Sapo hỗ trợ (CHƯA XÁC MINH ý nghĩa chính xác, ví dụ có chuẩn hoá hoa-thường/dấu hay không).

### Bản cũ vs bản hiện tại

| Nhóm | Bản cũ (theme gốc) | Bản hiện tại | Làm lọc sai? |
|---|---|---|---|
| Giá | Các mốc tick từ `settings.filter_price_node`, value `(<x)`, `(>=a AND <=b)`, `(>x)` | Thanh kéo `#afw-price-min/max` (0–5.000.000đ, bước 50.000), JS dựng `price_min:(>X AND <Y)` (`col.js.bwt:28-33`) | Cú pháp `>`/`<` là dạng Sapo có tài liệu (`.clinerules/02:430`), nên **không sai cú pháp**. Nhưng: (a) trần cứng 5.000.000đ trong khi cấu hình cũ có mốc tới 8.000.000đ (`settings_data.json:154`, ô này nay mồ côi — không có trong `settings_schema.json`, không snippet nào đọc); (b) kéo hết thanh = bỏ giới hạn trên, SP > 5 triệu vẫn hiện — chấp nhận được. (c) Dạng `>=`/`<=` của bản cũ **CHƯA XÁC MINH** có chạy trên Sapo hay không; bản mới tránh dùng là đúng hướng. |
| Loại / Hãng | `value="(x)"` không ngoặc kép (suy ra từ cách bản cũ viết tag) | `value="(&#34;x&#34;)"` = `("x")` | Ngoặc kép **đúng hơn** cho giá trị nhiều chữ ("Hyaluronic Acid", "NƯỚC TẨY TRANG"): không có kép, Sapo có thể hiểu là `Hyaluronic` AND `Acid`. Không phải nguyên nhân lọc sai. |
| Tag1/2/3 | `value="({{tag}})"` | `("tag")` | Như trên. Lưu ý: `snippets/filter-cate-col.bwt:40` vẫn dùng dạng cũ `({{ tag }})` không kép. |
| Khôi phục từ URL | — | `col.js.bwt:332` so khớp regex `field:[^)]*text[^)]*\)` không phân biệt hoa-thường | Có thể tick nhầm ô khác chứa cùng đoạn chữ (vd "Retinol" khớp "TINH CHẤT RETINOL"). Lỗi nhỏ, hiển thị. |

**Kết luận mục 1: khác biệt giá/ngoặc kép không phải nguyên nhân chính khiến bộ lọc "linh tinh".** Nguyên nhân nằm ở nguồn dữ liệu (mục 3) và danh sách tag gõ tay (mục 2, 3).

**Phân biệt hoa-thường khi Sapo lọc tag/loại: CHƯA XÁC MINH.** Repo không có tài liệu hay mã Sapo thật. Chỉ có dev-server giả lập `preview-mock.js:371-376` so sánh không phân biệt hoa-thường — đó là **mock do repo tự viết, không phải bằng chứng về Sapo**. Cần thử trên site thật: gõ `/search?q=tags:("retinol")` và `tags:("RETINOL")`, so số kết quả.

## 2. Liquid có cho danh sách tag của danh mục không?

- `Rule&HDKTXD.md` liệt kê object `collection` nhưng **không có** `collection.all_tags` hay `collection.tags` (grep `all_tags|collection.tags` toàn repo: 0 kết quả ngoài tài liệu này). Chỉ thấy `collection.all_types` và `collection.all_vendors` (`aside-filter.bwt:11,15,82,86`; mock `data/collections.js:32,53`).
- Kết luận: **trong phạm vi tài liệu repo, KHÔNG có cách tự sinh nhóm tag theo danh mục**. (Có thể Sapo có thuộc tính khác chưa được ghi lại — CHƯA XÁC MINH; nên thử `{{ collection.all_tags | json }}` trên trang preview Sapo thật trước khi chốt.)
- Hiện có 2 cách tag được nhập tay:
  1. `settings.filter_tag1/2/3_list` tách `;` — một danh sách chung cho **mọi** danh mục (`aside-filter.bwt:31,50,68`).
  2. `snippets/filter-cate-col.bwt` — đọc **mô tả danh mục** (`collection.description`): mỗi tiêu đề `<h5>` là một nhóm, chữ bên dưới tách dấu phẩy là các tag (`filter-cate-col.bwt:3-34`). Đây là cơ chế **tag riêng cho từng danh mục** đã có sẵn, chỉ cần nhập trong Sapo admin. Cần kiểm xem `collection.description` các danh mục thật có `<h5>` chưa (`grep -c "<h5>" ` trên `data/collections-data.json` — chưa chạy, mô tả nhiều mục đang để trống).
- Lưu ý lệch cấu hình: `settings_data.json` có hai khối, `filter_tag2_list` khác nhau — dòng 203 `"Mụn & Thâm;Lão hóa;Nhạy cảm;Sắc tố"` và dòng 1013 `"Mụn trứng cá;Lão hóa;Nhạy cảm;Sắc tố"` (một khối là mặc định/preset, một là giá trị đang chạy; chưa xác định khối nào Sapo đọc — hỏi fe-core).

## 3. Dữ liệu thật

### product_type (`t`)
- 5.586 SP, **451 giá trị riêng**, 8 SP để trống.
- Trùng hoa-thường: **5 cặp** (Tinh chất/TINH CHẤT, kem dưỡng/KEM DƯỠNG, peel/PEEL, Tretinoin/TRETINOIN, AMPOULE/Ampoule). Ít, nhưng gây hiển thị đôi ngay trong `all_types`. Không có khoảng trắng thừa, không có dấu ngoặc/nháy.
- Vấn đề lớn hơn là **trùng nghĩa/quá chi tiết**: 451 giá trị; top: "kem dưỡng" 1.112, "Tinh chất" 730, "MẶT NẠ" 391, "SERUM" 365, "SỮA RỬA MẶT" 326, "KEM DƯỠNG" 101; "TẨY TRANG" 61 vs "NƯỚC TẨY TRANG" 40; "peel" 71 vs "DUNG DỊCH PEEL" 85; "Tẩy tế bào chết" 69 vs "tẩy da chết" 40; "SERUM" vs "HUYẾT THANH" 62.
- Vendor: 421 giá trị, 68 SP trống, 4 cặp trùng hoa-thường (Vivant/VIVANT, Webber Naturals/WEBBER NATURALS, SKINDERMA/Skinderma, SPA TREATMENT/Spa Treatment).

### Danh mục `tay-trang` ("TẨY TRANG", 140 SP, tất cả khớp được SP)
`all_types` ra **18 giá trị** (không phân biệt hoa-thường vẫn 18): TẨY TRANG 53, NƯỚC TẨY TRANG 36, SỮA RỬA MẶT 11, DẦU TẨY TRANG 11, SỮA TẨY TRANG 6, GEL TẨY TRANG 6, KEM TẨY TRANG 3, SÁP TẨY TRANG 2, LOTION 2, TẨY TRANG MẮT 2, và 8 giá trị lẻ 1 SP (vd "TẨY TRANG MẮT, MÔI", "TẨY TRANG MẮT MÔI", "TẨY TRANG VÀ LOTION", "MẶT NẠ", "kem dưỡng", "DẦU RỬA MẶT", "DUNG DỊCH LÀM SẠCH", "MIẾNG TẨY TRANG").
→ Lọc loại ở đây **hợp lý như chủ dự án nói** (nước/dầu/sữa/gel/kem/sáp), nhưng bị nhiễu bởi: nhóm chung "TẨY TRANG" 53 SP (không nói rõ dạng gì), các biến thể "TẨY TRANG MẮT / MẮT, MÔI / MẮT MÔI" trùng nghĩa, và loại lạc nhóm (SỮA RỬA MẶT, MẶT NẠ, kem dưỡng) có thể là SP xếp nhầm danh mục hoặc gõ loại sai.
Thương hiệu trong danh mục: 15+ hãng, tag chủ yếu là cụm câu dài ("TẨY TRANG CHO DA NHẠY CẢM" 19…) chứ không phải thành phần.

### Danh mục `adapalene` (15 SP)
`all_types`: "kem dưỡng" 10, "GEL DƯỠNG" 2, "KEM ĐẶC TRỊ MỤN" 1, "GEL TRỊ MỤN" 1, "GEL ĐẶC TRỊ MỤN" 1 — 5 giá trị, **66% (10/15) mang loại chung "kem dưỡng" không phản ánh công dụng**, và "GEL TRỊ MỤN"/"GEL ĐẶC TRỊ MỤN"/"KEM ĐẶC TRỊ MỤN" trùng nghĩa. Vendor: 5/15 SP để trống, "Differin"/"Galderma Laboratories, L.P."/"Klena"/"Klenadap" lẫn tên hãng và tên SP. (Đây là nhóm có thuốc/hoạt chất — nội dung hiển thị phải theo `docs/Danh mục Thuốc kê đơn…`; khảo sát này chỉ nói về dữ liệu.)

### Tag (`g`)
- 48.533 lượt tag, **23.163 giá trị riêng**; 1.149 SP không có tag nào. Sau khi gộp hoa-thường còn 21.053 giá trị; 17.154 tag chỉ gắn cho **1 SP** — phần lớn là cụm câu SEO, không dùng để lọc được.
- Trùng hoa-thường/biến thể: **1.736 nhóm** (vd "chống lão hóa" 274 / "CHỐNG LÃO HÓA" 218 / "Chống lão hóa"…; "PHARMACOSMETICS", "PHARMACOSMETICS.", "Pharmacosmetics" là tag nhãn, không phải thuộc tính SP). 16 tag chứa dấu ngoặc/nháy (làm vỡ cú pháp `q` nếu đưa vào lọc), 0 tag chứa `;`.

### Đối chiếu danh sách tag đang cấu hình với tag thật

| Tag cấu hình | Khớp đúng chữ | Khớp không phân biệt hoa-thường | Nhận xét |
|---|---|---|---|
| Retinol | 12 | 73 | Nếu Sapo phân biệt hoa-thường → mất 61 SP |
| Vitamin C | 25 | 176 | mất 151 SP |
| Hyaluronic Acid | 39 | 304 | mất 265 SP (đa số gõ HYALURONIC ACID) |
| Niacinamide | 58 | 257 | mất 199 SP |
| Mụn trứng cá | 3 | 32 | |
| Lão hóa | 0 | 2 | tag thật là "chống lão hóa" (501 SP), "CHỐNG LÃO HÓA DA" (81)… |
| Nhạy cảm | 0 | 0 | tag thật là "da nhạy cảm" (314 SP) |
| Sắc tố | 0 | 1 | tag thật là "sắc tố da" (11), "giảm sắc tố"… |
| Mụn & Thâm (khối cấu hình dòng 203) | 0 | 0 | không tồn tại trong dữ liệu |

Trong danh mục `tay-trang`: 4 tag thành phần cấu hình khớp **0–5 SP** (Retinol 0, Niacinamide 0, Vitamin C 3, Hyaluronic Acid 5 nếu không phân biệt hoa-thường) và 4 tag vấn đề da (Lão hóa/Nhạy cảm/Sắc tố/Mụn trứng cá) khớp **0 SP** — tức khi vào "Tẩy trang", hai nhóm Thành phần/Vấn đề da gần như toàn tick ra kết quả rỗng. Đây là nguyên nhân thấy "linh tinh". Hai tag Lão hóa/Nhạy cảm/Sắc tố là **chuỗi không tồn tại như tag nguyên văn** nên chắc chắn rỗng bất kể Sapo có phân biệt hoa-thường hay không.

Chưa tính được: phân bố giá (khoá giá trong `products-data.json` chưa xác định — khoá có: `i,n,a,v,t,g,s,o,m,f,z,av`), nên chưa kiểm số SP > 5.000.000đ.

## 4. Đề xuất theo từng nhóm

| Nhóm | Đề xuất | Việc theme | Việc chuẩn hoá dữ liệu Sapo admin |
|---|---|---|---|
| Loại sản phẩm | **Giữ** `collection.all_types` + `product_type.filter_key` (đúng ý chủ dự án, đúng cơ chế Sapo). Có thể ẩn nhóm khi chỉ còn ≤ 1 giá trị. | (Tuỳ chọn) ẩn nhóm khi `all_types.size <= 1`; sắp xếp/gộp hiển thị không đổi được vì Liquid không chuẩn hoá dữ liệu. | **Chính ở đây:** thống nhất `product_type` (một cách viết, một hoa-thường: vd viết hoa toàn bộ hoặc Title Case); gộp biến thể trùng nghĩa ("TẨY TRANG MẮT/MẮT MÔI/MẮT, MÔI"); thay loại chung "TẨY TRANG"/"kem dưỡng" bằng dạng cụ thể (nước/dầu/sữa/gel/kem/sáp); sửa SP lạc nhóm trong danh mục. Ưu tiên danh mục lớn (tay-trang, serum, kem dưỡng). |
| Thương hiệu | Giữ `collection.all_vendors`. | Không đổi. | Hợp nhất 4 cặp hoa-thường; điền 68 SP trống vendor (với danh mục adapalene: 5/15); tách tên hãng khỏi tên SP ("Klenadap"). |
| Giá | Giữ thanh kéo (cú pháp `>`/`<` đã đúng chuẩn Sapo). Nếu muốn lại mốc tick như cũ: dùng `price_min:(>=a AND <=b)` **chỉ sau khi thử trên site thật** vì tài liệu Sapo chỉ nêu `>`/`<`; an toàn hơn dùng `(>a-1 AND <b+1)`. | Quyết định thanh kéo hay mốc tick (chủ dự án chọn); nếu tick: đọc lại `filter_price_node` (hiện mồ côi, chữ "3.000.000d" sai chính tả ở `settings_data.json:154`); đưa `PRICE_CAP` vào cấu hình nếu cần mốc > 5 triệu. | Không cần. |
| Thành phần (tag1) | Tag phải **nguyên văn có thật** trong từng danh mục và gần như luôn có kết quả. Ưu tiên: (A) dùng cơ chế `<h5>` trong mô tả danh mục (`filter-cate-col.bwt`) để mỗi danh mục tự có tag riêng; (B) giữ `settings.filter_tag1_list` nhưng chỉ cho danh mục tinh chất/serum, ẩn ở danh mục khác. Tạm thời nên bỏ tag không tồn tại. | Thêm tuỳ chọn ẩn theo danh mục hoặc thống nhất dùng `filter-cate-col`; có thể thử `collection.all_tags` (CHƯA XÁC MINH). Thống nhất cú pháp value có kép cho cả `filter-cate-col`. | **Chuẩn hoá tag thành phần**: một dạng viết duy nhất (vd "Retinol", "Vitamin C", "Hyaluronic Acid", "Niacinamide"); xoá biến thể ("RETINOL", "retinol", "TINH CHẤT RETINOL"…); đây mới là cách làm cho 12 → 73 SP khớp. |
| Vấn đề da (tag2) | Cấu hình lại bằng đúng tag thật: tag tồn tại nhiều là "da nhạy cảm" (314 SP, gộp hoa-thường), "chống lão hóa" (501), "mụn trứng cá" (32), "da dầu" (97), "da khô" (121). Tên hiển thị có thể khác giá trị lọc **nếu** theme cho nhập cặp "nhãn → tag" (hiện nhãn = giá trị lọc, `data-text` = `value`; cần thêm tách cặp — việc fe-feature). Câu "chữa/trị" phải qua rà soát y dược. | Thêm hỗ trợ cặp nhãn|tag nếu muốn nhãn đẹp; đồng bộ khối settings 203 vs 1013. | Gộp biến thể hoa-thường (1.736 nhóm trùng) cho ít nhất các tag đưa vào bộ lọc; chuẩn hoá "da nhạy cảm." (có dấu chấm cuối: 31 SP). Bỏ nhãn "PHARMACOSMETICS*" khỏi tag lọc. |

### Việc cần chủ dự án / BA chốt (chưa làm)
1. Thử trên site Sapo thật: (a) `tags:("retinol")` so `tags:("RETINOL")` — có phân biệt hoa-thường không; (b) `{{ collection.all_tags | json }}` có ra gì không; (c) `price_min:(>=…)` có chạy không; (d) `product_type.filter_key` khác `product_type` thế nào.
2. Chọn quy ước viết hoa/thường cho `product_type`, vendor, tag lọc.
3. Quyết định giữ thanh kéo hay quay lại mốc tick; hỏi khối `filter_tag2_list` nào là giá trị đang chạy.
4. Nội dung "Vấn đề da" hiển thị: nhãn và tag lọc phải do chủ dự án duyệt (không bịa công dụng).

### Cách chạy lại số liệu
Script tạm dùng cho báo cáo này nằm ngoài repo (scratchpad); nếu cần lưu lại làm `scripts/data-filter-audit.js`, báo để tạo.

## Bổ sung 03/12/2026 — thử trên web thật (pharmacosmetics-vn.com, `/search?view=data&q=…`, chỉ đọc)

| Truy vấn | Số SP |
|---|---|
| `tags:("retinol")` / `("RETINOL")` / `("Retinol")` | 200 / 200 / 200 |
| `tags:("chống lão hóa")` / `("CHỐNG LÃO HÓA")` / `("Chống lão hóa")` | 1227 / 1227 / 1227 |
| `tags:("Lão hóa")` | 1361 |
| `tags:("da nhạy cảm")` | 943 |
| `tags:("Mụn trứng cá")` | 92 |
| `tags:("Hyaluronic Acid")` | 383 |
| `product_type.filter_key:("TẨY TRANG")` / `("tẩy trang")` | 56 / 54 |
| `product_type.filter_key:("NƯỚC TẨY TRANG")` | 40 |
| `product_type:("TẨY TRANG")` | 132 |
| `price_min:(>=200000 AND <=500000)` / `(>200000 AND <500000)` | 440 / 414 |
| `collections:4281592 AND product_type.filter_key:("kem dưỡng")` | 10 |

Kết luận (thay cho các mục «chưa xác minh» ở trên):
1. Lọc tag trên Sapo **không phân biệt hoa-thường** và **khớp theo cụm chữ nằm trong tag** (`Lão hóa` 1361 > `chống lão hóa` 1227) — KHÔNG phải khớp nguyên văn. Nhận định «Lão hóa / Nhạy cảm / Sắc tố chắc chắn rỗng» ở mục 3 là SAI (dựa trên mock).
2. `product_type.filter_key` = khớp đúng giá trị loại (gần như nguyên văn); `product_type` (không filter_key) = khớp cụm chữ (132 gồm cả NƯỚC/DẦU/SỮA TẨY TRANG…).
3. Lọc giá dạng mốc `>=a AND <=b` của bản cũ **chạy được** trên Sapo.
4. `collection.all_tags`: chưa thử được (cần render Liquid trên Sapo thật).
