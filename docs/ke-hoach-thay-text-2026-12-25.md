# Kế hoạch thay chữ toàn website theo báo cáo 21/12/2026

- Căn cứ: báo cáo "Lỗi nội dung cần sửa gửi IT" ngày 21/12/2026 (bảng thay từ và bảng câu cụ thể).
- Số liệu sản phẩm, danh mục: quét trực tiếp trên pharmacosmetics-vn.com ngày 25/12/2026.
- Trạng thái: BẢN ĐỀ XUẤT. Câu mới cần pháp chế duyệt; nhóm thuốc cần dược sĩ xác nhận hoạt chất, hàm lượng.
- Cấu hình thuốc kê đơn (`product_rx_collection`) giữ nguyên theo quyết định của chủ dự án ngày 25/12/2026.

## 1. Khối lượng thật cần làm

| Nơi chứa chữ | Đang có | Cần làm | Ai làm |
| :-- | --: | --: | :-- |
| Theme (mã và cấu hình trong repo) | 18 chỗ khách nhìn thấy | 18 | Dev |
| Tên sản phẩm | 137 / 5.386 | 108 (giữ 29) | Quản trị Sapo |
| Mô tả sản phẩm | 2.344 sản phẩm có từ trong danh sách quét | Rà theo mục 6 | Quản trị Sapo |
| Tên danh mục | 2 / 416 | 1 (giữ 1) | Quản trị Sapo |
| Mô tả danh mục | 120 / 416 | Rà theo mục 6 | Quản trị Sapo |
| Tiêu đề bài viết | 5 / 114 (dữ liệu repo, cần soát lại) | 5 | Quản trị Sapo |
| Trang tĩnh | 4 (dữ liệu repo, cần soát lại) | 4 | Quản trị Sapo |
| Menu "Mua sắm theo thành phần" | 6 tên thuốc | 6 | Quản trị Sapo |

Số 2.344 lớn vì gồm cả câu cảnh báo an toàn. Riêng chữ "chữa" có 1.347 lần thì 1.321 lần nằm trong cụm kiểu
"không thay thế thuốc chữa bệnh" hoặc "sửa chữa", không phải lời quảng cáo.

## 2. Bảng quy tắc thay từ

| Từ đang dùng | Thay bằng | Ghi chú |
| :-- | :-- | :-- |
| điều trị / liệu trình điều trị | chăm sóc / liệu trình chăm sóc chuyên sâu | Theo báo cáo |
| mục tiêu điều trị | mục tiêu chăm sóc da | Theo báo cáo |
| phác đồ điều trị | phác đồ chăm sóc / lộ trình chăm sóc | Theo báo cáo |
| đặc trị | chuyên biệt / dành cho | Theo báo cáo |
| trị mụn / diệt mụn | dành cho da mụn | Ưu tiên hơn "hỗ trợ giảm mụn" vì ít hàm ý công dụng |
| trị nám / trị thâm | dành cho da nám / dành cho da thâm mụn | Bổ sung cùng nguyên tắc |
| chuẩn y khoa / y khoa | bỏ hẳn | Theo báo cáo |
| đào thải độc tố | làm sạch sâu | Theo báo cáo |
| kích hoạt tuần hoàn mao mạch | bỏ, hoặc "da hồng hào, tươi tắn hơn" | Theo báo cáo |
| tái sinh collagen trung bì sâu | hỗ trợ da săn chắc, mịn màng | Theo báo cáo |
| tái sinh làn da / tế bào | phục hồi làn da | Bổ sung cùng nguyên tắc |
| căng bóng tức thì | da trông căng bóng hơn sau liệu trình | Theo báo cáo |
| lâm sàng / thẩm mỹ lâm sàng | kỹ thuật chăm sóc da | Theo báo cáo, chỉ dùng cho chức danh và dịch vụ |
| chuyên gia da liễu / bác sĩ da liễu | chuyên gia chăm sóc da | Chỉ khi nói về đội ngũ của cửa hàng |

### Không được thay

1. Câu miễn trừ: "không phải chẩn đoán y khoa", "chưa được thẩm định lâm sàng", "không thay thế thuốc chữa bệnh".
2. Lời khuyên an toàn: "tham khảo ý kiến bác sĩ", "nên được bác sĩ thăm khám" (xem quyết định Q1 ở mục 8).
3. "Da giãn mao mạch" khi mô tả loại da. Báo cáo chỉ cấm "kích hoạt tuần hoàn mao mạch".
4. Đường dẫn (alias) sản phẩm, danh mục, bài viết. Đổi alias làm hỏng link cũ và thứ hạng tìm kiếm.
5. Tên thương hiệu, tên tiếng Anh in trên bao bì, từ khoá dò sản phẩm trong `snippets/quiz_results_data.bwt`.

Không dùng tìm và thay hàng loạt. Thay từng câu theo bảng dưới.

## 3. Theme (Dev)

Việc này trùng task `ST-9349e2f3` đang ở trạng thái AWAITING_HUMAN_APPROVAL. Task ghi đã làm xong ngày 23/12/2026,
nhưng mã hiện tại vẫn là chữ cũ và không nhánh nào trong repo này có phần sửa đó. Cần tìm lại hoặc làm lại.

| # | File | Đang dùng | Thay bằng |
| --: | :-- | :-- | :-- |
| 1 | `configs/settings_data.json` `footer_types_title` (2 nơi) | GIẢI PHÁP ĐIỀU TRỊ BÁN CHẠY | GIẢI PHÁP CHĂM SÓC DA BÁN CHẠY |
| 2 | `configs/settings_data.json` `footer_search_menu` (2 nơi) | Trị mụn nội tiết | Da mụn nội tiết |
| 3 | như trên | Trị nám cho da nhạy cảm | Da nám nhạy cảm |
| 4 | như trên | Trị thâm mụn | Da thâm mụn |
| 5 | `configs/settings_schema.json` `home_spa_desc` | công nghệ y khoa tân tiến nhất; lộ trình điều trị riêng biệt | công nghệ chăm sóc da hiện đại; lộ trình chăm sóc riêng biệt |
| 6 | `configs/settings_schema.json` `footer_cate_group_1_title` | DANH MỤC ĐIỀU TRỊ | DANH MỤC CHĂM SÓC DA |
| 7 | `layouts/theme.bwt` dòng 148 | #BHA trị mụn ẩn | #BHA da mụn (có chữ "ẩn" thì tìm không ra sản phẩm) |
| 8 | `snippets/ui_search_empty.bwt` dòng 15 | Trị mụn;Trị nám | Da mụn;Da nám |
| 9 | `snippets/section_collection_cta.bwt` dòng 17 | nhận phác đồ điều trị cá nhân hóa trong vòng 24 giờ | nhận phác đồ chăm sóc cá nhân hóa trong vòng 24 giờ |
| 10 | `snippets/quiz_questions_data.bwt` dòng 262 | có dùng serum đặc trị/hoạt chất mạnh | có dùng serum chuyên biệt/hoạt chất mạnh |
| 11 | `snippets/quiz_questions_data.bwt` dòng 275 | nồng độ điều trị | nồng độ cao |
| 12 | `snippets/quiz_questions_data.bwt` dòng 322 | Đã làm để trị nám/tăng sắc tố | Đã làm để chăm sóc da nám/tăng sắc tố |
| 13 | `snippets/quiz_questions_data.bwt` dòng 341 | khi nhận phác đồ điều trị là gì? | khi nhận phác đồ chăm sóc là gì? |
| 14 | `templates/article.truoc-va-sau.bwt` dòng 158–159 | Trước điều trị / Sau điều trị | Trước chăm sóc / Sau chăm sóc |
| 15 | `templates/page.loyalty.bwt` dòng 21, 101 | mua sắm hoặc điều trị; Mua sắm & Điều trị | mua sắm hoặc chăm sóc da; Mua sắm & Chăm sóc da |
| 16 | `templates/page.seo-directory.bwt` dòng 35, 84 | Giải Pháp Điều Trị Bán Chạy; Trị mụn…, Trị nám…, Trị thâm… | Giải Pháp Chăm Sóc Da Bán Chạy; dùng từ ở dòng 2–4 |
| 17 | `assets/skin-camera.js.bwt` dòng 544 | để kích thích tái sinh tế bào | để hỗ trợ da săn chắc, mịn màng |
| 18 | `templates/page.chuyen-gia-detail.bwt` dòng 80 | Bệnh nhân phục hồi | Khách hàng đã chăm sóc |

**Đã sửa đủ 18 dòng trong mã ngày 26/12/2026**, chưa commit. Dòng 18 nằm ngoài `files_allowed` của task,
sửa theo yêu cầu trực tiếp của chủ dự án.

Lưu ý khi làm:

- Từ khoá tìm kiếm (dòng 2–4, 7, 8, 16) phải bấm thử. Trang seo-directory tìm theo tag, nên cần có tag tương ứng.
- **Chữ trên web thật đã khác repo.** Trang chủ thật không còn chữ "điều trị", còn repo vẫn có. Nếu đóng gói ngay,
  chữ cũ có thể quay lại web. Phải chép cấu hình đang chạy trên Sapo về `settings_data.json` trước khi đóng gói.

## 4. Tên sản phẩm: nhóm thuốc và hoạt chất mạnh (64)

Nguyên tắc: tên thương hiệu + hoạt chất + hàm lượng + dạng dùng, không gắn công dụng. Không đổi sang giọng mỹ phẩm.
Hoạt chất chỉ ghi khi đã có trong tên hiện tại; chỗ ghi "(bổ sung hoạt chất)" cần dược sĩ điền.
Ghi chú hạn dùng như "( 12/2027)" nên chuyển khỏi tên sang mô tả hoặc biến thể.

| # | Tên hiện tại (rút gọn) | Tên đề xuất |
| --: | :-- | :-- |
| 1 | INTRACAN (Itraconazole 1%): … Điều Trị Nhiễm Trùng Da… | INTRACAN Gel – Itraconazole 1% |
| 2 | AKLIEF® Trifarotene … hỗ trợ điều trị mụn… | AKLIEF® Cream 30g – Trifarotene 0.005% |
| 3 | Clinobit Solution … Đặc Trị Mụn Viêm… | Clinobit Solution – Clindamycin 1% |
| 4 | Iverheal Cream 1%: … Điều Trị Trứng Cá Đỏ… | Iverheal Cream 1% (bổ sung hoạt chất) |
| 5 | Accufine 5mg – … điều trị mụn trứng cá nặng | Accufine 5mg – Isotretinoin, viên uống |
| 6 | ACNELYSE KREM TRETINOIN 20G: Kem Trị Mụn… | ACNELYSE Krem 20g – Tretinoin |
| 7 | Acnetop Gel: … Điều Trị Mụn Trứng Cá… | Acnetop Gel (bổ sung hoạt chất) |
| 8 | Acnewar Gel 15g: … Điều Trị Mụn Hiệu Quả | Acnewar Gel 15g (bổ sung hoạt chất) |
| 9 | ACNOTIN 10 / THUỐC ĐIỀU TRỊ… | ACNOTIN 10 (bổ sung hoạt chất) |
| 10 | ACNOTIN 20 / THUỐC ĐIỀU TRỊ… | ACNOTIN 20 (bổ sung hoạt chất) |
| 11 | Acuroff 20mg: Giải Pháp Đặc Trị… | Acuroff 20mg (bổ sung hoạt chất) |
| 12 | Acuroff-10: Giải Pháp Đặc Trị… | Acuroff-10 (bổ sung hoạt chất) |
| 13 | Adapex Gel 0.1%: Giải Pháp Trị Mụn… | Adapex Gel 0.1% (bổ sung hoạt chất) |
| 14 | AJU AKINOL 10MG: Thuốc Đặc Trị… (Isotretinoin) | AJU AKINOL 10mg – Isotretinoin |
| 15 | ALCOM DERMA FORTE AZELAIC ACID 20% / GEL TRỊ MỤN… | ALCOM DERMA FORTE Gel – Azelaic Acid 20% |
| 16 | Aldocont B Gel: … Điều Trị Mụn Viêm… | Aldocont B Gel (bổ sung hoạt chất) |
| 17 | Aldocont C Gel: … Từ Adapalene & Clindamycin | Aldocont C Gel – Adapalene, Clindamycin |
| 18 | Altreno Lotion 0.05%: … Tretinoin Trị Mụn… | Altreno Lotion – Tretinoin 0.05% |
| 19 | Azelaic Acid Cream 15% Azecont: Kem Điều Trị… | Azecont Cream – Azelaic Acid 15% |
| 20 | Azelaic Acid Cream 20% Azecont Forte: … Trị Mụn… | Azecont Forte Cream – Azelaic Acid 20% |
| 21 | AZELDERM 20% KREM … KEM TRỊ MỤN… | AZELDERM Krem 30g – Azelaic Acid 20% |
| 22 | Bailleu Tretin Cream 0.05%: … Điều Trị Mụn… | Bailleu Tretin Cream 0.05% (bổ sung hoạt chất) |
| 23 | Cipla Dapsone Gel IP 5% (Acnedap Gel 15g): … Đặc Trị… | Acnedap Gel 15g Cipla – Dapsone 5% |
| 24 | CLASCON CREAM (CLASCOTERONE 1%): … Điều Trị… | CLASCON Cream – Clascoterone 1% |
| 25 | Cliface Lotion (Clindamycin 1%): … Điều Trị… | Cliface Lotion – Clindamycin 1% |
| 26 | Cortifin SL Lotion: … Điều Trị Vảy Nến… | Cortifin SL Lotion (bổ sung hoạt chất) |
| 27 | DermaQuest Tretinoin Cream USP 0.1% – … Điều Trị… | DermaQuest Cream USP – Tretinoin 0.1% |
| 28 | EZANIC 10% CREAM: Kem Đặc Trị Mụn… | EZANIC Cream – Azelaic Acid 10% |
| 29 | EZANIC GEL 20% … GEL TRỊ MỤN… | EZANIC Gel 15g – Azelaic Acid 20% |
| 30 | Finpecia Tablets IP 1mg Cipla: … Điều Trị Rụng Tóc… | Finpecia Tablets IP 1mg Cipla (bổ sung hoạt chất) |
| 31 | Galderma Epiduo 0.1%/2.5% Gel 15g – … Điều Trị… | Galderma Epiduo 0.1%/2.5% Gel 15g (bổ sung hoạt chất) |
| 32 | GALDERMA RETACNYL … 0,025% / … ĐIỀU TRỊ MỤN CÁM | GALDERMA RETACNYL Cream – Tretinoin 0,025% |
| 33 | GALDERMA RETACNYL … 0,05% / … ĐIỀU TRỊ MỤN… | GALDERMA RETACNYL Cream – Tretinoin 0,05% |
| 34 | Galderma Tri-Luma Cream (15g) – Kem Trị Nám… | Galderma Tri-Luma Cream 15g (bổ sung hoạt chất) |
| 35 | Gel Trị Mụn Klenadap Plus: … | Klenadap Plus Gel (bổ sung hoạt chất) |
| 36 | GOESING (ISO 10MG): … Điều Trị Mụn… | GOESING ISO 10mg (bổ sung hoạt chất) |
| 37 | Goldampill 300: Thuốc Kháng Sinh Điều Trị… | Goldampill 300 (bổ sung hoạt chất) |
| 38 | ISOTISUN 10MG / THUỐC ĐIỀU TRỊ… | ISOTISUN 10mg (bổ sung hoạt chất) |
| 39 | ISOTISUN 20 MEDISUN / THUỐC ĐIỀU TRỊ… | ISOTISUN 20 Medisun (bổ sung hoạt chất) |
| 40 | Ketoconazole CREAM (2% w/w): Kem Đặc Trị Nấm Da… | Ketoconazole Cream 2% w/w |
| 41 | Klena Duo Forte Topical Gel: Gel Đặc Trị Mụn… | Klena Duo Forte Topical Gel (bổ sung hoạt chất) |
| 42 | Klenadap 7.5% Dapsone – Gel Trị Mụn… | Klenadap Gel – Dapsone 7.5% |
| 43 | Metrogyl Gel (Metronidazole 2%): … Trị Mụn… | Metrogyl Gel – Metronidazole 2% (soát lại hàm lượng) |
| 44 | Minoxytop – Minoxidil Tablets IP 5mg … (Cần Chỉ Định Bác Sĩ) | Giữ nguyên: đây là cảnh báo an toàn |
| 45 | MORR F 10% MINOXIDIL AND FINASTERIDE … THUỐC ĐIỀU TRỊ… | MORR F Topical Solution – Minoxidil 10%, Finasteride |
| 46 | MORR F AQUA PLUS 5% … XỊT ĐIỀU TRỊ RỤNG TÓC… | MORR F AQUA PLUS 5% Topical Solution (bổ sung hoạt chất) |
| 47 | Munderm Isotretinoin 0.05% & Eritromicin 2% Jel: … | Munderm Jel – Isotretinoin 0.05%, Erythromycin 2% |
| 48 | Nanomom Lotion: … Điều Trị Dị Ứng Da… | Nanomom Lotion (dược sĩ xác định loại sản phẩm) |
| 49 | Neo-Maxx Acne T20 – … Mụn Trứng Cá Nặng Và Khó Chữa | Neo-Maxx Acne T20 (bổ sung hoạt chất) |
| 50 | Permetron Lotion 50ml: Giải Pháp Đặc Trị Ghẻ Ngứa… | Permetron Lotion 50ml (bổ sung hoạt chất) |
| 51 | Peroclin Gel (Clindamycin-Benzoyl Peroxide Gel 5%): … | Peroclin Gel – Clindamycin, Benzoyl Peroxide 5% |
| 52 | Roza 0,75% Metronidazol: Giải Pháp Đặc Trị… | Roza – Metronidazol 0,75% |
| 53 | SILVER-GSV ISOTRETINOIN 20MG: Giải Pháp Đặc Trị… | SILVER-GSV – Isotretinoin 20mg |
| 54 | Skinoren Acidum Azelaicum: Kem Trị Mụn… | Skinoren Cream – Acidum Azelaicum (bổ sung hàm lượng) |
| 55 | SKINOREN GEL 15% AZELAIC ACID 30G: … ĐIỀU TRỊ MỤN… | SKINOREN Gel 30g – Azelaic Acid 15% |
| 56 | Tacrolix Forte Ointment 0.1%: … Điều Trị Viêm Da… | Tacrolix Forte Ointment 0.1% (bổ sung hoạt chất) |
| 57 | TAZAROTENE CREAM 0.1% (TAZRET FORTE CREAM): … | TAZRET FORTE Cream – Tazarotene 0.1% |
| 58 | TAZAROTENE GEL 0.05% (TAZRET GEL): Gel Trị Mụn… | TAZRET Gel – Tazarotene 0.05% |
| 59 | TRETINOIN MICROSPHERE MICRO RET GEL: … Trị Mụn… | MICRO RET Gel – Tretinoin Microsphere |
| 60 | TRETINOIN TARO CREAM USP: Liệu Pháp Đặc Trị Mụn… | TARO Cream USP – Tretinoin (bổ sung hàm lượng) |
| 61 | WINLEVI (Clascoterone 1%): Bước Ngoặt Điều Trị… | WINLEVI Cream – Clascoterone 1% |
| 62 | Winlevi Cream 1% Clascoterone: Đột Phá Điều Trị… | WINLEVI Cream – Clascoterone 1% (kiểm tra trùng với dòng 61) |
| 63 | RADIANCE BEAUVA TRETINOIN - TRANEXAMIC PEEL / PEEL TRỊ MỤN… | RADIANCE BEAUVA Peel – Tretinoin, Tranexamic |
| 64 | RADIANCE BEAUVA TRETINOIN HA PEEL / … TRỊ MỤN… | RADIANCE BEAUVA Peel – Tretinoin, HA |

Dòng 44 giữ nguyên nên nhóm này sửa 63 tên. Các tên thuốc không dính từ cấm nhưng vẫn dùng giọng quảng cáo
(ví dụ "Giải Pháp Vàng") nên được dược sĩ rà trong cùng đợt.

## 5. Tên sản phẩm: mỹ phẩm và dụng cụ (45 sửa, 28 giữ)

Chỉ thay cụm ghi trong bảng, phần còn lại của tên giữ nguyên.

| # | Sản phẩm | Cụm đang dùng | Thay bằng |
| --: | :-- | :-- | :-- |
| 1 | ASAP SUPER B COMPLEX | Phục Hồi & Tái Sinh Làn Da Khỏe Mạnh | Phục Hồi Làn Da Khỏe Mạnh |
| 2 | Atache Soft Derm Soft Repair | Làm Dịu & Tái Sinh Làn Da Nhạy Cảm | Làm Dịu Làn Da Nhạy Cảm |
| 3 | COMFORT ZONE RENIGHT OIL | Nuôi Dưỡng & Tái Sinh Làn Da | Nuôi Dưỡng & Phục Hồi Làn Da |
| 4 | DERMAFIRM BIO EXOSOME AMPOULE MELAVITA-C | TÁI SINH LÀM SÁNG VÀ ỨC CHẾ SẮC TỐ | PHỤC HỒI, LÀM SÁNG DA |
| 5 | DERMAFIRM HYDRA EXOSOME CLEANSER | CẤP ẨM TÁI SINH LÀN DA | CẤP ẨM PHỤC HỒI LÀN DA |
| 6 | DERMAFIRM HYDRA EXOSOME CREAM | DƯỠNG ẨM SÂU TÁI SINH LÀN DA | DƯỠNG ẨM SÂU PHỤC HỒI LÀN DA |
| 7 | DERMAFIRM HYDRA EXOSOME TONER | CẤP ẨM TÁI SINH LÀN DA | CẤP ẨM PHỤC HỒI LÀN DA |
| 8 | DERMALOGICA BIOLUMIN-C NIGHT RESTORE | Tái Sinh Làn Da Qua Đêm | Phục Hồi Làn Da Qua Đêm |
| 9 | DERMALOGICA PHYTO NATURE OXYGEN CREAM | Kem Dưỡng Tái Sinh Làn Da | Kem Dưỡng Phục Hồi Làn Da |
| 10 | DERMAQUEST ADVANCED 3D HYDRAFIRM | Tái Sinh Làn Da Săn Chắc | Cho Làn Da Săn Chắc |
| 11 | DIEGO DALLA PALMA 24-HOUR INTENSIVE | DƯỠNG ẨM TÁI SINH | DƯỠNG ẨM PHỤC HỒI |
| 12 | DIEGO DALLA PALMA SKIN RENEWAL SERUM | HUYẾT THANH TÁI SINH CHO DA LÃO HÓA | SERUM PHỤC HỒI CHO DA LÃO HÓA |
| 13 | DR.BELTER CAVIAR ARCTICA | TÁI SINH LÀN DA | PHỤC HỒI LÀN DA |
| 14 | DR.BELTER INTENSA NO.8 VINO THERAPY | TÁI SINH, LÀM HỒNG HÀO DA | PHỤC HỒI, CHO DA HỒNG HÀO |
| 15 | DR.ESTHE HYAL-MOISTURE | Phục Hồi & Tái Sinh Làn Da Khô | Phục Hồi Làn Da Khô |
| 16 | DR.ESTHE REJUVENATING AMPOULE | Tái Sinh & Phục Hồi Làn Da | Phục Hồi Làn Da |
| 17 | DR.GRANDEL BEAUTY SLEEP | TÁI SINH LÀN DA BAN ĐÊM | PHỤC HỒI LÀN DA BAN ĐÊM |
| 18 | DR.GRANDEL SLEEPINGCREAM & MASK | PHỤC HỒI & TÁI SINH TẾ BÀO | PHỤC HỒI LÀN DA |
| 19 | ELLA BACHE TISSULEX 14% | TÁI SINH, PHỤC HỒI VÀ TRẺ HÓA DA | PHỤC HỒI VÀ TRẺ HÓA DA |
| 20 | ERICSON EYE ZONE NUTRI-REGENERATING | Tái Sinh Sức Sống | Tăng Sức Sống |
| 21 | ERICSON PPM GLOBAL DEFENSE SERUM | Tái Sinh Sức Sống | Tăng Sức Sống |
| 22 | ERICSON PRO-RECOVERY COMFORT CREAM | Tái Sinh Làn Da Khô | Phục Hồi Làn Da Khô |
| 23 | HISTOLAB PREMIUM RENEWAL ESSENCE | CUNG CẤP ĐỘ ẨM VÀ TÁI SINH TẾ BÀO | CUNG CẤP ĐỘ ẨM |
| 24 | INNOAESTHETICS RESTRUTURER | TÁI SINH TẾ BÀO, TRẮNG DA | PHỤC HỒI, LÀM SÁNG DA |
| 25 | JULIETTE ARMAND AHA PREPARATION LOTION | Tái Sinh & Dưỡng Ẩm | Làm Mới & Dưỡng Ẩm |
| 26 | JULIETTE ARMAND SIRTUIN HYALURONIC | Dưỡng Ẩm Sâu & Tái Sinh Làn Da | Dưỡng Ẩm Sâu & Phục Hồi Làn Da |
| 27 | MARTIDERM DSP-INTENSE BOOSTER | Tái Sinh Làn Da Tươi Sáng | Cho Làn Da Tươi Sáng |
| 28 | MartiDerm Essentials Blooming Toner | Dưỡng Ẩm & Tái Sinh Làn Da Rạng Rỡ | Dưỡng Ẩm Cho Làn Da Rạng Rỡ |
| 29 | MD:COCKTAIL SKINBOOSTER ANTI-AGE | TÁI SINH LÀN DA | PHỤC HỒI LÀN DA |
| 30 | NEOVA REVEAL 3 MED PEEL | GIÚP TÁI SINH LÀN DA & LÀM SÁNG DA SẠM MÀU | GIÚP LÀM MỚI VÀ SÁNG LÀN DA SẠM MÀU |
| 31 | PAYOT Collagène Firming | TRẺ HOÁ TÁI SINH LÀN DA SĂN CHẮC | TRẺ HOÁ CHO LÀN DA SĂN CHẮC |
| 32 | PAYOT Neo-serum | TÁI SINH NĂNG LƯỢNG LÀM SÁNG MỊN | LÀM SÁNG MỊN |
| 33 | SHISEIDO BENEFIANCE | Tái Sinh Làn Da Rạng Rỡ | Cho Làn Da Rạng Rỡ |
| 34 | SHISEIDO VITAL PERFECTION | Sữa Dưỡng Tái Sinh Làn Da Tươi Sáng | Sữa Dưỡng Cho Làn Da Tươi Sáng |
| 35 | SKINCLINIC VIAL HAIR PEPTIDE | Tái Sinh Tóc – Giải Pháp Hiệu Quả Cho Tóc Rụng | Dưỡng Tóc – Dành Cho Tóc Yếu, Dễ Rụng |
| 36 | TRANDMI PURE LUSTER CREAM | Tái Sinh Làn Da Rạng Rỡ | Cho Làn Da Rạng Rỡ |
| 37 | VALMONT CREME DE MASQUE MAJESTUEUSE | TÁI SINH TỐI ƯU | PHỤC HỒI CHUYÊN SÂU |
| 38 | VALMONT Creme Merveilleuse | TÁI SINH TỐI ƯU | PHỤC HỒI CHUYÊN SÂU |
| 39 | VALMONT FACE EXFOLIANT | Tẩy Tế Bào Chết Tái Sinh Da | Tẩy Tế Bào Chết Làm Mới Da |
| 40 | VALMONT FLUIDE MERVEILLEUX | TÁI SINH TỐI ƯU | PHỤC HỒI CHUYÊN SÂU |
| 41 | VALMONT MOISTURIZING WITH A CREAM | Phục Hồi & Tái Sinh Làn Da Mất Nước | Phục Hồi Làn Da Mất Nước |
| 42 | VALMONT PRIME B-CELLULAR | Serum Tái Sinh Chống Lão Hóa | Serum Phục Hồi, Chống Lão Hóa |
| 43 | VOLAYON INNOV GEL | Phục Hồi & Tái Sinh Làn Da | Phục Hồi Làn Da |
| 44 | ERICSON PREMEDIKL MICRO-NEEDLING ROLLER | Bộ Cây Lăn Kim Y Khoa Đa Năng | Bộ Cây Lăn Kim Đa Năng |
| 45 | STRATADERM GEL | Gel Silicone Y Khoa Chuyên Biệt Cho Sẹo | Gel Silicone Chuyên Biệt Cho Sẹo |

**Giữ nguyên 28 tên có "mao mạch"** (Angiopharm Couperose, Dr.Belter Couperosis, Dr.Grandel Couperose, Ziaja,
Purlés, Dermafirm R4…) vì mô tả loại da. Pháp chế nên xem riêng các tên ghi "giảm giãn mao mạch".

## 6. Mô tả sản phẩm và danh mục

| Từ | Sản phẩm | Danh mục | Cách xử lý |
| :-- | --: | --: | :-- |
| đặc trị | 38 | 6 | Sửa hết. Giữ câu hướng dẫn dùng chung với thuốc |
| trị mụn | 99 | 19 | Sửa hết |
| y khoa | 38 | 15 | Bỏ, trừ câu miễn trừ |
| độc tố | 103 | 2 | Đổi sang "làm sạch sâu" |
| tái sinh | 160 | 3 | Đổi sang "phục hồi" |
| điều trị | 268 | 69 | Sửa câu quảng cáo; giữ "không thay thế thuốc điều trị" |
| lâm sàng | 257 | 44 | Bỏ, hoặc giữ khi có tài liệu chứng minh của hãng |
| da liễu | 678 | 77 | Theo quyết định Q1 |
| bác sĩ | 760 | 56 | Theo quyết định Q1 |

Một sản phẩm có thể dính nhiều từ, nên không cộng dồn các số trên. Làm trước: sản phẩm bán chạy và 63 thuốc ở mục 4.

## 7. Danh mục, bài viết, trang tĩnh, menu

| Nơi | Đang dùng | Thay bằng |
| :-- | :-- | :-- |
| Danh mục | Thuốc điều trị ghẻ ngứa và chấy rận | Sản phẩm cho da ghẻ ngứa, chấy rận (dược sĩ duyệt) |
| Danh mục | ROSACEA & GIÃN MAO MẠCH | Giữ nguyên |
| Bài viết | CHRISTINA NUANCE ĐẶC TRỊ NÁM ĐA TẦNG | CHRISTINA NUANCE DÀNH CHO DA NÁM |
| Bài viết | Kem dưỡng phục hồi dành cho da đang điều trị mụn (treatment) | Kem dưỡng phục hồi dành cho da mụn đang treatment |
| Bài viết | LIỆU TRÌNH THANH LỌC ĐỘC TỐ, ĐỐT MỠ ĐA TẦNG, THON GỌN VÓC DÁNG… | LIỆU TRÌNH CHĂM SÓC CƠ THỂ TỪ THẢO DƯỢC VÀ AXIT AMIN |
| Bài viết | NanoMD CYNTRA CYSTEAMINE ĐIỀU TRỊ NÁM CÓ TỐT KHÔNG? | NanoMD CYNTRA CYSTEAMINE CÓ PHÙ HỢP VỚI DA NÁM KHÔNG? |
| Bài viết | TRỊ LIỆU VOLAYON VERDOSO – GIẢI PHÁP ĐIỀU TRỊ CHUYÊN SÂU… | LIỆU TRÌNH VOLAYON VERDOSO – CHĂM SÓC CHUYÊN SÂU… |
| Trang tĩnh | Đội Ngũ Chuyên Gia Da Liễu | Đội Ngũ Chuyên Gia Chăm Sóc Da |
| Trang tĩnh | Đăng ký Liệu trình Trị Mụn | Đăng ký Liệu trình Chăm sóc Da Mụn |
| Trang tĩnh | Trang ứng dụng: "da liễu", "chuẩn y khoa", "lịch sử điều trị" | Bỏ "chuẩn y khoa"; "lịch sử chăm sóc" |
| Trang tĩnh | Trang ưu đãi hè: "lộ trình điều trị chuẩn y khoa" | lộ trình chăm sóc |
| Menu | MINOXIDIL, CLINDAMYCIN, DAPSONE, CLASCOTERONE, TAZAROTENE, TRIFAROTENE | Xoá 6 mục |
| Dịch vụ | Ảnh WiQo có ống tiêm | Ảnh thoa sản phẩm bằng tay hoặc cọ |

## 8. Việc cần chốt trước khi làm

| Mã | Câu hỏi | Đề xuất |
| :-- | :-- | :-- |
| Q1 | Lời khuyên an toàn có chữ "bác sĩ da liễu" xử lý thế nào? | Đổi "bác sĩ da liễu" thành "bác sĩ", giữ lời khuyên đi khám |
| Q2 | Có gỡ thêm Tretinoin, Isotretinoin, Hydroquinone khỏi menu không? | Có, cùng lý do với 6 thuốc kia |
| Q3 | Giữ hay gỡ Adapalene? | Chủ doanh nghiệp quyết, như báo cáo ghi |
| Q4 | "Phác đồ" có được dùng không? | Tạm giữ theo báo cáo; hỏi pháp chế |

## 9. Lộ trình

| Bước | Việc | Phụ thuộc | Xong khi |
| --: | :-- | :-- | :-- |
| 1 | Chốt Q1–Q4; pháp chế duyệt mục 2; dược sĩ duyệt mục 4 | — | Có bản duyệt |
| 2 | Xuất dữ liệu Sapo làm bản sao lưu | — | Có file để khôi phục |
| 3 | Sửa theme (mục 3), đồng bộ cấu hình đang chạy về repo | — | Lint, test quiz xanh; quét theme còn đúng câu miễn trừ |
| 4 | Xoá 6 mục menu, thay ảnh WiQo, sửa danh mục, bài viết, trang tĩnh | 1 | Mở từng trang không còn từ cấm |
| 5 | Sửa 63 tên thuốc | 1, 2 | Quét tên không còn từ cấm, trừ dòng 44 |
| 6 | Sửa 45 tên mỹ phẩm | 1, 2 | Quét tên không còn "tái sinh", "y khoa" |
| 7 | Sửa mô tả theo mục 6 | 1, 2 | Từ còn lại đều thuộc danh sách "không được thay" |
| 8 | Tải theme lên dạng xem trước, kiểm trên điện thoại, xuất bản | 3 | Footer, tìm kiếm, `/about-us` đúng chữ mới |
| 9 | Quét lại toàn site, cập nhật `data/*.json` | 4–8 | Báo cáo quét cuối được pháp chế ký |

Bước 3 làm được ngay. Bước 4 đến 7 chạy song song sau bước 1. Khi sửa tên sản phẩm, nhớ sửa cả tiêu đề và mô tả SEO
trong Sapo Admin; phần này chưa được quét.
