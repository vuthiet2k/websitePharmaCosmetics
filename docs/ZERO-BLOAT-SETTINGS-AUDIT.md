# Kiểm toán Theme Settings — Zero-Bloat (Giai đoạn 2, 13/12/2026)

> **ĐÍNH CHÍNH (Lô A, 13/12/2026):** cột "Key chết" bên dưới **sai** — bản đo đầu chỉ khớp tên nguyên văn.
> Cả 295 key đều được snippet đọc qua tên **ghép động** (`clinical_step_{{ i }}_title`,
> `footer_payment_{{ i }}_enable`, `'lt_step_' | append: i | append: '_text'`…). Sau khi lint nhận diện
> key ghép động: **key chết thật = 0** ⇒ Lô A không có gì để xoá. Các key này thuộc diện **slot đánh số**
> (Lô C), phải chuyển sang object Sapo chứ không xoá thẳng. `MAX_DEAD_KEYS` đã hạ về 0.

Nguồn: `configs/settings_schema.json` (19 nhóm, 1.442 trường có `id`). Phiên này **chỉ kiểm toán**,
chưa xoá/chuyển dữ liệu. Chốt chặn: `scripts/lib/config-bloat.mjs` (gọi từ `lint:config-health`).

## Phương pháp đo

| Cột | Cách đếm |
|---|---|
| Key chết | `id` không xuất hiện nguyên từ trong `templates/`, `snippets/`, `layouts/`, `assets/` |
| Trùng native | ô text/textarea/image/url có tên `title/name/desc/image/icon/url/link…` cùng tiền tố với một pointer `link_list/collection/blog/page` trong nhóm |
| Slot đánh số | `id` khớp `/_\d+(_\|$)/` |
| Micro-copy | text/textarea tên `label/btn/button/placeholder/empty/_text/view_all/more…`, default ≤ 60 ký tự |
| Đề xuất giữ | trường không rơi vào cột nào ở trên (cận trên — cần duyệt tay từng lô) |

Các cột có thể chồng nhau (một slot đánh số cũng có thể là key chết), nên không cộng ngang.
Heuristic "trùng native" và "micro-copy" là ước lượng; lô dọn phải đối chiếu snippet trước khi xoá.

## Bảng kiểm toán

| Nhóm | Tổng | Key chết | Trùng native | Slot `_N` | Micro-copy | Đề xuất giữ | Pointer | Ảnh |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Theme & Màu sắc | 47 | 6 | 0 | 7 | 0 | 40 | 1 | 3 |
| Header & Điều hướng | 70 | 0 | 1 | 0 | 18 | 51 | 2 | 7 |
| Khuyến mãi, Voucher & Popup | 57 | 48 | 0 | 48 | 0 | 9 | 1 | 7 |
| Trang chủ — Bố cục, Hero & Portal | 109 | 58 | 1 | 69 | 18 | 29 | 1 | 10 |
| Trang chủ — Các khối nội dung | 120 | 6 | 15 | 9 | 21 | 69 | 7 | 8 |
| Trang danh mục | 79 | 9 | 5 | 17 | 14 | 46 | 10 | 1 |
| Trang sản phẩm | 77 | 0 | 7 | 4 | 9 | 57 | 6 | 2 |
| Giỏ hàng | 58 | 0 | 6 | 3 | 23 | 27 | 7 | 0 |
| Blog & Video | 96 | 0 | 2 | 0 | 35 | 59 | 3 | 1 |
| Mobile | 23 | 0 | 0 | 0 | 5 | 18 | 0 | 0 |
| Chân trang | 72 | 20 | 12 | 19 | 3 | 38 | 10 | 7 |
| Liên hệ, Cửa hàng & Đặt lịch | 25 | 0 | 0 | 0 | 0 | 25 | 1 | 1 |
| Skin Healthy — Cấu hình Theme | 108 | 48 | 2 | 64 | 3 | 39 | 6 | 26 |
| Trang liệu trình (Sản phẩm) | 59 | 10 | 0 | 15 | 12 | 32 | 0 | 5 |
| Trợ lý Chat AI & CRM | 51 | 0 | 0 | 0 | 12 | 39 | 0 | 0 |
| Soi da AI & Khảo sát làn da | 180 | 0 | 5 | 8 | 54 | 118 | 9 | 2 |
| Trang Về chúng tôi | 90 | 44 | 1 | 46 | 15 | 32 | 1 | 7 |
| Trang chuyên khoa | 101 | 46 | 4 | 46 | 21 | 34 | 6 | 2 |
| Tài khoản, SEO & Hệ thống | 20 | 0 | 0 | 0 | 0 | 20 | 1 | 2 |
| **Tổng** | **1.442** | **295** | **61** | **355** | **263** | **782** | **72** | **91** |

"Đề xuất giữ" = 782 vẫn xa mục tiêu 150–250: phần còn lại phải giảm bằng gom nhóm (19 → 6–7) và
chuyển nội dung dài (FAQ, câu hỏi khảo sát, bài giới thiệu) sang Page/Blog.

## Phân loại xử lý

### A. Xoá an toàn 100% (không cần Admin chuyển dữ liệu)
- Key chết thật: **0** (xem đính chính đầu file).
- **263 micro-copy** (nhãn nút, placeholder, trạng thái rỗng): chuyển chuỗi thành văn bản cố định trong snippet
  rồi xoá trường. Nhiều nhất: Soi da AI (54), Blog & Video (35), Giỏ hàng (23), Chuyên khoa (21).
- Nhóm "Khuyến mãi, Voucher & Popup": 48 slot đánh số (coupon 1..6) vẫn đang đọc — xử lý ở Lô C.
- Không nhóm nào chết 100%: `Skin Healthy — Cấu hình Theme` vẫn có 60 key sống, dùng bởi
  `templates/page.indexskinhealthy.bwt`, `templates/page.spa-services.bwt`, `snippets/shb_sections_a|b.bwt`.
  Muốn xoá trọn nhóm này phải xoá/hợp nhất 2 template đó trước (cần chủ dự án quyết).

### B. Cần Admin chuyển dữ liệu sang object Sapo trước khi xoá
| Nội dung | Đích trên Sapo | Hướng dẫn ngắn |
|---|---|---|
| Slot banner/hero/portal trang chủ (`home_*_N_*`) | **Danh mục** (Sản phẩm › Danh mục) hoặc Menu | Mỗi slot = 1 danh mục: tên, ảnh đại diện, mô tả nhập ở danh mục; theme chỉ giữ 1 pointer `link_list` |
| Cột link chân trang, MXH đánh số (`footer_*_N`) | **Menu** (Website › Menu) | Tạo menu `footer-1..n`; tên/URL nhập ở menu; giữ hotline/địa chỉ/pháp lý làm brand token |
| Khối "Về chúng tôi", chuyên khoa, liệu trình (đoạn văn, timeline, chuyên gia) | **Trang nội dung** (Website › Trang) | Dán nội dung vào 1 Page, theme đọc `page.content`; ảnh chèn trong trình soạn thảo |
| Testimonial/ingredient/FAQ đánh số | **Blog** (Website › Bài viết) | Mỗi mục = 1 bài viết trong blog riêng; tiêu đề/ảnh/tóm tắt là field native |
| Ô tên/ảnh/mô tả nhập tay cạnh pointer (61 trường) | Object đang được trỏ | Kiểm tra object đã có dữ liệu tương ứng; nếu chưa, nhập vào object rồi mới xoá ô |

Quy trình mỗi lô: (1) Admin nhập dữ liệu vào object Sapo, (2) sửa snippet đọc object (mẫu
`snippets/section_solutions.bwt`), (3) xoá trường schema + data, (4) **hạ** `MAX_SCHEMA_FIELDS`,
`MAX_NUMBERED_SLOTS`, `MAX_DEAD_KEYS` trong `scripts/lib/config-bloat.mjs` về số mới.

## Đề xuất lô (chờ xác nhận)
- **Lô A** — ĐÃ CHẠY: 0 key chết thật, không xoá gì; lint đã nhận diện key ghép động.
- **Lô B** — micro-copy → chữ cố định trong snippet (263 trường).
- **Lô C** — slot đánh số + trùng native → pointer `link_list/collection/blog/page` (cần Admin nhập liệu).
- **Lô D** — gom 19 nhóm → 6–7 nhóm; quyết số phận nhóm Skin Healthy.

## Lô B — ĐÃ CHẠY (13/12/2026): micro-copy → chữ cố định

- Xoá **193** trường micro-copy khỏi `settings_schema.json` + `settings_data.json` (current & presets.default).
  Schema: 1.442 → **1.249** trường; `MAX_SCHEMA_FIELDS` hạ về 1249.
- Mỗi chỗ đọc `settings.<id>` (kèm `| default: '…'` nếu có) được thay bằng chuỗi cố định, giữ nguyên filter
  (`escape`, `json`…). Chuỗi lấy theo thứ tự: giá trị `current` → default trong snippet → default schema,
  nên chữ trên web **không đổi**. 62 file `.bwt` được sửa.
- Chỉ chọn trường `text` có tên nhãn/nút/placeholder/trạng thái rỗng, mọi chỗ dùng đều là `settings.<id>` trong
  thẻ Liquid. **Giữ lại** (cần duyệt tay): chuỗi có dấu `'`/xuống dòng, key ghép động (slot — Lô C),
  chuỗi `default: settings.x` lồng nhau, giá trị rỗng (đang cố ý ẩn), chuỗi dài > 60 ký tự, trường `_url/_title/_desc`.

| Nhóm | Trường đã gỡ |
|---|---:|
| Header & Điều hướng | 11 |
| Trang chủ — Bố cục, Hero & Portal | 7 |
| Trang chủ — Các khối nội dung | 18 |
| Trang danh mục | 13 |
| Trang sản phẩm | 5 |
| Giỏ hàng | 15 |
| Blog & Video | 32 |
| Mobile | 5 |
| Chân trang | 3 |
| Skin Healthy — Cấu hình Theme | 3 |
| Trang liệu trình (Sản phẩm) | 6 |
| Trợ lý Chat AI & CRM | 12 |
| Soi da AI & Khảo sát làn da | 41 |
| Trang Về chúng tôi | 5 |
| Trang chuyên khoa | 17 |

Danh sách trường đã gỡ → giá trị cố định:

- `header_topbar_account_label` → "Tài khoản"
- `header_topbar_label` → "Thông tin nổi bật"
- `delivery_alert_more_label` → "Xem thêm"
- `delivery_alert_hotline_label` → "Gọi hotline"
- `delivery_alert_zalo_label` → "Chat Zalo"
- `delivery_alert_page_label` → "Xem đầy đủ hướng dẫn phòng tránh lừa đảo"
- `delivery_alert_close_label` → "Đóng cảnh báo"
- `header_search_label_brand` → "Thương hiệu"
- `header_search_label_ing` → "Hoạt chất"
- `header_search_label_cat` → "Danh mục"
- `header_nav_loading_text` → "Đang tải danh mục…"
- `home_hero_btn_short_text` → "Đặt lịch"
- `portal_shop_btn_text` → "Vào cửa hàng"
- `portal_clinic_btn_text` → "Khám phá trị liệu"
- `portal_blog_viewall_text` → "Xem tất cả bài viết"
- `portal_blog_featured_label` → "Bài nổi bật"
- `portal_blog_empty_text` → "Bài viết đang được cập nhật."
- `portal_blog_by_label` → "Bởi"
- `home_ai_guide_cta_text` → "Bắt đầu khảo sát da"
- `home_ai_guide_menu_label` → "Quiz da cùng AI"
- `home_flashsale_viewall_text` → "Xem tất cả"
- `home_flashsale_empty_text` → "Danh mục đang cập nhật sản phẩm."
- `home_flashsale_finish_text` → "Hết hạn"
- `home_brand_viewall_text` → "Xem tất cả thương hiệu"
- `home_spa_btn_text` → "Về Skin Health Beauty"
- `home_spa_cta_text` → "Đặt lịch phân tích da"
- `home_why_cta_text` → "Đặt lịch tư vấn miễn phí"
- `home_testi_initial_label` → "Tình trạng ban đầu"
- `home_testi_products_label` → "Sản phẩm sử dụng"
- `home_testi_duration_label` → "Thời gian theo dõi"
- `home_testi_all_label` → "Tất cả"
- `home_testi_count_label` → "hành trình"
- `home_testi_viewall_text` → "Xem tất cả"
- `home_expert_viewall` → "Xem tất cả chuyên gia"
- `home_ing_count_label` → "hoạt chất"
- `home_featured_viewall_text` → "Xem tất cả"
- `card_add_label` → "Thêm vào giỏ"
- `collection_voucher_more_label` → "Xem tất cả"
- `collection_voucher_take_label` → "Lấy mã"
- `collection_voucher_freeship_label` → "FREESHIP"
- `collection_filter_clear_label` → "Xóa tất cả"
- `collection_filter_reset_label` → "Thiết lập lại"
- `collection_filter_apply_label` → "Tìm kiếm"
- `collection_quick_filter_default_label` → "Mặc định"
- `collection_products_label` → "Sản phẩm"
- `collection_card_voucher_label` → "Voucher"
- `collection_card_freeship_label` → "Freeship"
- `collection_bestseller_viewall` → "Xem tất cả"
- `collection_cta_btn1_text` → "Tư vấn miễn phí"
- `product_shopee_label` → "ĐẶT HÀNG TẠI SHOPEE MALL"
- `product_rx_badge_label` → "Kê toa"
- `product_rx_card_label` → "Liên hệ tư vấn"
- `product_article_more_label` → "Xem tất cả"
- `product_article_read_label` → "Đọc tiếp ..."
- `cart_continue_label` → "Tiếp tục mua hàng"
- `cart_shipping_label` → "Phí vận chuyển"
- `cart_coupon_label` → "Mã giảm giá"
- `cart_coupon_placeholder` → "Nhập mã giảm giá"
- `cart_coupon_apply_label` → "Áp dụng"
- `cart_total_label` → "Tổng thanh toán"
- `cart_checkout_label` → "Đặt hàng ngay"
- `cart_skin_profile_label` → "Xem hồ sơ da"
- `cart_skin_actives_label` → "Hoạt chất phù hợp"
- `cart_skin_in_cart_label` → "Đã có trong giỏ"
- `cart_skin_missing_label` → "Giỏ chưa có sản phẩm cho bước này — gợi ý:"
- `cart_skin_add_label` → "Thêm vào giỏ"
- `cart_skin_solution_label` → "Khám phá giải pháp"
- `cart_skin_scan_label` → "Soi da AI"
- `cart_skin_quiz_label` → "Khảo sát da"
- `video_youtube_label` → "Kênh YouTube"
- `video_facebook_label` → "Fanpage Facebook"
- `video_duration_label` → "Thời lượng"
- `video_tab_home_label` → "Trang chủ"
- `video_search_label` → "Tìm video"
- `video_filter_label` → "Lọc video theo chủ đề"
- `video_empty_text` → "Chuyên mục đang cập nhật video."
- `video_src_youtube_label` → "YouTube"
- `video_src_facebook_label` → "Facebook"
- `video_play_label` → "Phát video"
- `video_subscribe_label` → "Đăng ký kênh"
- `video_published_label` → "Đăng ngày"
- `video_open_youtube_label` → "Xem trên YouTube"
- `video_open_facebook_label` → "Xem trên Facebook"
- `video_share_label` → "Chia sẻ"
- `video_related_more_label` → "Xem tất cả"
- `video_cta_label` → "Đặt lịch tư vấn"
- `video_hub_more_label` → "Xem tất cả video"
- `video_inline_item_label` → "Video"
- `news_prev_label` → "Tin trước"
- `news_next_label` → "Tin sau"
- `news_more_label` → "Xem tất cả"
- `news_empty_text` → "Chuyên mục đang cập nhật bài viết."
- `news_cta_label` → "Đặt lịch tư vấn"
- `feed_story_label` → "Chuyên mục"
- `feed_new_label` → "Mới"
- `feed_like_label` → "Thích"
- `feed_comment_label` → "Bình luận"
- `feed_share_label` → "Chia sẻ"
- `feed_save_label` → "Lưu bài"
- `feed_more_text` → "xem thêm"
- `feed_empty_text` → "Chuyên mục đang cập nhật bài viết."
- `mobile_nav_home_label` → "Trang chủ"
- `mobile_nav_products_label` → "Danh mục"
- `mobile_nav_wishlist_label` → "Trước và sau"
- `mobile_nav_blog_label` → "Tin tức"
- `mobile_nav_account_label` → "Tài khoản"
- `footer_quick_viewall_text` → "Xem tất cả"
- `footer_help_hotline_label` → "Hotline"
- `footer_help_zalo_label` → "Tư vấn qua Zalo"
- `skinhealthy_hero_cta_text` → "Khám phá ngay"
- `skinhealthy_edit_cta_text` → "Đặt lịch tư vấn"
- `skinhealthy_clinic_video_label` → "Xem video giới thiệu không gian trị liệu"
- `lt_more_label` → "Tìm hiểu thêm"
- `lt_info_form_label` → "Hình thức"
- `lt_info_time_label` → "Thời gian thực hiện"
- `lt_info_sessions_label` → "Liệu trình"
- `lt_info_price_label` → "Giá dịch vụ"
- `lt_info_place_label` → "Địa điểm"
- `ai_chat_placeholder` → "Nhập câu hỏi của bạn…"
- `ai_chat_retry_label` → "Thử lại"
- `ai_chat_new_label` → "Cuộc trò chuyện mới"
- `ai_chat_label_detail` → "Xem chi tiết"
- `ai_chat_label_cart` → "Thêm vào giỏ"
- `ai_chat_label_booking` → "Đặt lịch trị liệu 1:1"
- `ai_chat_label_call` → "Gọi"
- `ai_chat_label_zalo` → "Chat Zalo"
- `ai_chat_menu_label` → "Thêm: tải ảnh da, soi da, quiz"
- `crm_consent_open_label` → "Lưu kết quả tư vấn"
- `crm_consent_accept_label` → "Đồng ý lưu kết quả"
- `crm_consent_cancel_label` → "Không lưu"
- `ai_skin_scan_quiz_recommendation_label` → "Hoạt chất và sản phẩm tham khảo:"
- `ai_skin_scan_quiz_detail_label` → "Xem gợi ý chi tiết"
- `ai_skin_scan_quiz_start_label` → "Bắt đầu khảo sát"
- `ai_skin_scan_quiz_info_label` → "Cách tạo gợi ý"
- `ai_skin_scan_modes_label` → "Chọn cách phân tích da"
- `ai_skin_scan_steps_label` → "Tiến độ chụp ảnh"
- `ai_skin_scan_video_label` → "Luồng camera soi da"
- `ai_skin_scan_start_label` → "Bắt đầu soi da"
- `ai_skin_scan_capture_label` → "Chụp góc này"
- `ai_skin_scan_switch_label` → "Đổi camera"
- `ai_skin_scan_upload_label` → "Tải 3 ảnh từ thiết bị"
- `ai_skin_scan_pick_label` → "Chọn ảnh"
- `ai_skin_scan_light_label` → "Bật/tắt đèn"
- `ai_skin_scan_more_label` → "Xem cách hoạt động"
- `ai_skin_scan_analyze_label` → "Phân tích 3 ảnh đã chụp"
- `ai_skin_scan_layers_label` → "Lớp đánh dấu"
- `skin_scan_product_cleanser_label` → "Sữa Rửa Mặt Tạo Bọt Amino Acid Dịu Nhẹ"
- `skin_scan_product_repair_label` → "Kem Phục Hồi Hàng Rào Da Ceramide + Niacinamide Chuyên Sâu"
- `skin_scan_product_sunscreen_label` → "Kem Chống Nắng Mineral SPF50+ PA++++ Không Nhờn"
- `skin_scan_product_hyaluronic_label` → "Kem Dưỡng Ẩm Hyaluronic Acid 3 Tầng Căng Mướt Suốt Ngày"
- `skin_scan_age_label` → "Tuổi da tham khảo: "
- `skin_result_stage_cta_label` → "Xem sản phẩm giai đoạn này"
- `quiz_blocked_step_label` → "Cần chuyên gia chỉ định riêng"
- `quiz_no_product_label` → "Tìm sản phẩm phù hợp"
- `quiz_zalo_cta_label` → "Liên hệ chuyên gia qua Zalo"
- `skin_consent_accept_label` → "Tôi hiểu và đồng ý lưu hồ sơ"
- `skin_profile_save_label` → "Lưu hồ sơ ngay"
- `skin_profile_login_label` → "Đăng nhập để lưu hồ sơ"
- `skin_result_clear_label` → "Xoá kết quả trên thiết bị này"
- `skin_result_details_label` → "Xem phân tích chi tiết"
- `skin_result_details_hide_label` → "Thu gọn phân tích chi tiết"
- `skin_result_empty_quiz_label` → "Khảo sát da chat"
- `skin_result_empty_scan_label` → "Bắt đầu ngay"
- `skin_result_empty_learn_label` → "Tìm hiểu thêm"
- `skin_result_empty_eyebrow` → "PHARMA COSMETICS"
- `skin_result_empty_headline` → "Hiểu làn da để chăm đúng cách"
- `skin_plan_view_all_label` → "Xem tất cả"
- `skin_plan_add_label` → "Thêm vào phác đồ"
- `skin_plan_added_label` → "Đã thêm vào giỏ"
- `skin_plan_detail_label` → "Xem chi tiết"
- `skin_plan_expert_label` → "Đặt lịch tư vấn ngay"
- `about_hero_btn1_text` → "Đặt lịch tư vấn & soi da miễn phí"
- `about_cta_btn1_text` → "NHẤN VÀO ĐÂY ĐỂ CHAT VỚI CHUYÊN GIA"
- `about_cta_btn2_text` → "Khám phá sản phẩm"
- `about_contact_btn_text` → "Gửi tin nhắn"
- `about_contact_zalo_label` → "Chat Zalo với chuyên gia tư vấn"
- `clinical_brands_search_placeholder` → "Tìm kiếm tên thương hiệu..."
- `clinical_brands_empty_text` → "Không tìm thấy thương hiệu phù hợp."
- `clinical_ing_search_placeholder` → "Tìm kiếm tên hoạt chất (Retinol, BHA, Niacinamide...)..."
- `clinical_ing_empty_text` → "Không tìm thấy hoạt chất phù hợp."
- `clinical_hero_cta_label` → "Nhận phân tích da miễn phí"
- `clinical_hero_cta2_label` → "Xem kết quả khách hàng"
- `clinical_case_cta_label` → "TƯ VẤN PHÁC ĐỒ QUA ZALO"
- `clinical_case_more_label` → "Xem chi tiết ca"
- `clinical_filter_label` → "Lọc theo vấn đề da"
- `clinical_card_before_label` → "Trước"
- `clinical_card_after_label` → "Sau"
- `clinical_article_plan_label` → "Phác đồ"
- `clinical_article_treatment_label` → "Liệu trình"
- `clinical_article_before_label` → "Trước điều trị"
- `clinical_article_after_label` → "Sau điều trị"
- `clinical_article_cta_label` → "Đặt lịch soi da & tư vấn 1:1"
- `clinical_article_sticky_label` → "Đặt lịch tư vấn 1:1"

## Lô C — Kế hoạch chuyển slot đánh số sang object Sapo (CHỜ ADMIN NHẬP LIỆU)

Số liệu đo 13/12/2026: 355 slot / 46 họ. Cột "Đã sửa" = số slot có giá trị `current` khác default schema;
phần còn lại đang hiển thị **default trong schema**, nên nội dung đó phải được Admin nhập sang object trước khi xoá.

| Họ slot | Slot | Đã sửa | Đích Sapo đề xuất | Admin cần làm |
|---|---:|---:|---|---|
| `promo_coupon_N_*` | 48 | 0 | Blog `ma-giam-gia` (1 bài = 1 mã; tag `code:`, `value:`) | Tạo 6 bài viết từ bảng mã hiện tại |
| `loyalty_tier_N_*` + `color_loyalty_tier_N` | 30 | 0 | Page `hang-thanh-vien` hoặc giữ (đây là cấu hình nghiệp vụ) | Chủ dự án quyết |
| `home_section_N` | 18 | 0 | Giữ — toggle bố cục (loại được phép) | — |
| `skinhealthy_*_N` | 64 | 16 | Phụ thuộc quyết định giữ/bỏ template Skin Healthy (Lô D) | Chờ Lô D |
| `about_*_N` (expert, stat, pillar, step, lab, story) | 46 | 11 | Page `gioi-thieu` (nội dung) + Blog `chuyen-gia` (1 bài = 1 chuyên gia) | Dán nội dung vào Page/Blog |
| `clinical_step/stat/time_N` | 22 | 0 | Page `chuyen-khoa` | Dán nội dung vào Page |
| `lt_step_N_*` | 15 | 0 | Mô tả sản phẩm liệu trình (metafield/tag) | Nhập vào từng sản phẩm |
| `footer_cate_group_N` | 8 | 8 | Đã là `link_list` — chỉ bỏ ô tiêu đề, lấy `linklist.title` | Đặt tên menu đúng tiêu đề cột |
| `footer_payment_N_*` | 10 | 5 | Giữ ảnh asset `payment_N.png`; gộp bật/tắt thành 1 danh sách | Không cần |
| `collection_subnav_N` | 9 | 3 | 1 `link_list` `danh-muc-phu` | Tạo menu từ 3 mục đang dùng |
| `home_hero_*_N` | 32 | 1 | Giữ — banner chiến dịch (loại được phép), gom thành 4 slide | — |
| `home_why/trust_N`, `portal_step/chapter_N`, `collection_hero_usp_N` | 36 | 6 | Page `vi-sao-chon-chung-toi` / giữ như micro-copy cố định | Chủ dự án quyết |
| Còn lại (`skin_plan_stage`, `product_rx_step`, `cart_freeship_text`…) | 17 | 0 | Chữ cố định trong snippet (như Lô B) | Không cần |

Cách làm an toàn đề xuất cho mỗi họ: **C1** sửa snippet đọc object Sapo, nếu object chưa có thì dùng lại setting cũ
(không xoá gì, web không đổi) → **Admin nhập liệu** → **C2** xoá slot và hạ `MAX_NUMBERED_SLOTS`.

### Lô C1 — đợt 1 ĐÃ CHẠY (13/12/2026): `promo_coupon_N_*` (48 slot)

- Snippet mới `snippets/coupon_slot.bwt` chuẩn hoá mã thứ `idx` thành `cp_on/cp_code/cp_amount/cp_value/cp_cond/cp_time/cp_type/cp_image`.
  Blog `ma-giam-gia` có bài ⇒ đọc bài; chưa có bài ⇒ dùng lại `promo_coupon_N_*` (web không đổi).
- 3 nơi dùng chuyển sang snippet này: `snippets/collection_vouchers.bwt`, `snippets/coupon_products.bwt`
  (trang sản phẩm + flash sale), `templates/cart.bwt`.
- **Hướng dẫn Admin** (Website › Bài viết › tạo blog, đường dẫn `ma-giam-gia`), mỗi mã 1 bài, tối đa 6 bài theo thứ tự hiển thị:
  - Tiêu đề = mô tả ưu đãi (vd "Giảm 50K cho đơn từ 499K"); Tóm tắt = điều kiện áp dụng; Ảnh đại diện = ảnh mã (tuỳ chọn).
  - Tag: `code:ABC50` (bắt buộc — thiếu thì mã bị ẩn), `giam:50K` hoặc `giam:10%`, `het-han:31/12/2026`, `loai:freeship` (tuỳ chọn).
  - Lưu ý: khi blog đã có ≥ 1 bài thì **toàn bộ** mã lấy từ blog, setting cũ bị bỏ qua — nhập đủ các mã đang chạy cùng lúc.
- C2 (sau khi Admin xác nhận đã nhập): xoá 48 trường `promo_coupon_N_*`, hạ `MAX_NUMBERED_SLOTS` 355 → 307.
- Chưa kiểm tra render trên store Sapo thật (chỉ qua `build:sapo` + `lint:dotliquid`).

### Lô C1 — đợt 2 ĐÃ CHẠY (13/12/2026): `about_*` (`snippets/page_about.bwt`)

- `about_expert_N_*` (16 slot): blog chuyên gia (`settings.expert_blog_handle`, mặc định `chuyen-gia` — **đang dùng ở
  trang chủ**) có bài ⇒ 4 bài đầu thay 4 ô chuyên gia, qua `snippets/expert_fields.bwt`: vai trò = tag `chucdanh:` —
  `chuyenkhoa:`, mô tả = Tóm tắt bài, ảnh = ảnh bài. Vẫn chỉ hiện vai trò, không hiện tên (T-15). Blog trống ⇒ setting cũ.
  ⚠ Nếu blog này trên store thật đã có bài thì trang Giới thiệu **đổi ngay** sang dữ liệu blog — cần soát lại tag
  `chucdanh:` của 4 bài đầu.
- `about_story_body_1..2` (2 slot): nội dung trang Giới thiệu (Website › Trang › trang dùng mẫu `page.about` /
  `page.about-us`) có chữ ⇒ hiện `page.content` thay 2 đoạn. Trống ⇒ setting cũ. Tiêu đề/ảnh/trích dẫn vẫn là setting.
- **Chưa chuyển** (28 slot, không có object Sapo tương ứng tự nhiên): `about_stat_N` (12), `about_pillar_N` (6),
  `about_step_N` (6), `about_lab_badge_N` (4). Đề xuất: viết cố định trong snippet như Lô B (cần chủ dự án duyệt nội
  dung vì đây là số liệu/cam kết thương hiệu, phải qua `lint:compliance`).
- C2 sau khi Admin xác nhận: xoá 18 slot (expert 16 + story_body 2), `MAX_NUMBERED_SLOTS` 307 → 289 (tính cả đợt 1).

### Lô C1 — đợt 3 ĐÃ CHẠY (13/12/2026): snippet dùng chung `snippets/blog_item.bwt`

Mỗi họ dưới đây: blog có ≥ 1 bài ⇒ bài thứ N thay mục thứ N (Tiêu đề, Tóm tắt, Ảnh đại diện, tag `giatri:`/`hauto:`/`icon:`);
blog trống ⇒ dùng setting cũ, web không đổi. **Admin tạo blog đúng đường dẫn rồi nhập bài theo thứ tự hiển thị.**

| Họ slot | Slot | File | Blog cần tạo | Bài viết = |
|---|---:|---|---|---|
| `about_stat_N` | 12 | `page_about.bwt` | `gioi-thieu-so-lieu` | Tiêu đề = nhãn; tag `giatri:10`, `hauto:+` |
| `about_pillar_N` | 6 | `page_about.bwt` | `gioi-thieu-tru-cot` | Tiêu đề + Tóm tắt |
| `about_step_N` | 6 | `page_about.bwt` | `gioi-thieu-quy-trinh` | Tiêu đề + Tóm tắt |
| `about_lab_badge_N` | 4 | `page_about.bwt` | `gioi-thieu-chung-nhan` | Tiêu đề = tên chứng nhận |
| `clinical_step_N` | 8 | `blog.truoc-va-sau.bwt` | `chuyen-khoa-quy-trinh` | Tiêu đề + Tóm tắt |
| `clinical_time_N` | 6 | `blog.truoc-va-sau.bwt` | `chuyen-khoa-moc-thoi-gian` | Tiêu đề + Tóm tắt |
| `clinical_stat_N` | 8 | `blog.truoc-va-sau.bwt` | `chuyen-khoa-so-lieu` | Tiêu đề = nhãn; tag `giatri:` |
| `lt_step_N` (chữ) | 10 | `lieu_trinh_steps.bwt` | `lieu-trinh-cac-buoc` | Tiêu đề + Tóm tắt (`[ten]` vẫn thay tên SP); ảnh bước vẫn là setting/ảnh SP |
| `home_why_N` | 9 | `section_why_us.bwt` | `vi-sao-chon-chung-toi` | Tiêu đề + Tóm tắt; tag `icon:` |
| `home_trust_N` | 8 | `ui_trust_badges.bwt` | `cam-ket-trang-chu` | Tiêu đề + Tóm tắt |
| `collection_hero_usp_N` | 8 | `ui_trust_badges.bwt` | `cam-ket-danh-muc` | Tiêu đề + Tóm tắt |
| `portal_step_N` | 8 | `section_spa.bwt` | `lo-trinh-4-buoc` | Tiêu đề + Tóm tắt |
| `skin_plan_stage_N` | 6 | `cart_skin_plan.bwt`, `page.ai-skin-quiz-results.bwt` | `lo-trinh-cham-soc` | Tiêu đề + Tóm tắt |
| `product_rx_step_N` | 3 | `pdp_rx_consult.bwt` | `quy-trinh-ke-don` | Tiêu đề |

Micro-copy (Lô B bổ sung, đã XOÁ khỏi config): `portal_chapter_1..3` ("Khám phá/Tin cậy/Đồng hành") và
`cart_freeship_text_1..3` (thông báo freeship trong `ajaxcartfunction.bwt`) → chữ cố định. Schema 1.249 → **1.243**,
slot 355 → **349**.

**Giữ lại có chủ đích** (thuộc 3 loại được phép): `home_section_N` (bật/tắt bố cục), `home_hero_*_N` (banner chiến dịch),
`footer_payment_N` (logo thanh toán), `loyalty_tier_N` + `color_loyalty_tier_N` (cấu hình nghiệp vụ),
`footer_cate_group_N` / `collection_subnav_N` (đã là pointer `link_list`; ô tiêu đề để trống ⇒ tự lấy tên menu).

**Chưa làm:** `skinhealthy_*` (64 slot — nhiều trường đặc thù quote/credential/tags/ảnh; phụ thuộc quyết định giữ hay
bỏ landing Skin Healthy), `about_expert`/`about_story` đã xong ở đợt 2.

## Lô D — ĐÃ CHẠY (13/12/2026): gom 19 → 7 nhóm

| Nhóm mới | Gồm nhóm cũ | Mục |
|---|---|---:|
| Thương hiệu, Màu sắc & Header | Theme & Màu sắc · Header & Điều hướng · Mobile | 157 |
| Trang chủ & Khuyến mãi | Trang chủ — Bố cục, Hero & Portal · Trang chủ — Các khối nội dung · Khuyến mãi, Voucher & Popup | 307 |
| Danh mục, Sản phẩm & Giỏ hàng | Trang danh mục · Trang sản phẩm · Trang liệu trình · Giỏ hàng | 295 |
| Blog & Trang nội dung | Blog & Video · Trang Về chúng tôi · Trang chuyên khoa · Skin Healthy | 383 |
| Chân trang, Liên hệ & Đặt lịch | Chân trang · Liên hệ, Cửa hàng & Đặt lịch | 103 |
| Trợ lý AI, Soi da & CRM | Trợ lý Chat AI & CRM · Soi da AI & Khảo sát làn da | 191 |
| Tài khoản, SEO & Hệ thống | (giữ nguyên) | 26 |

- Chỉ đổi vị trí hiển thị trong Admin — **id trường và `settings_data.json` không đổi**, giá trị đã lưu giữ nguyên.
- Header đầu mỗi nhóm cũ được gắn tiền tố "Tên nhóm cũ ›" để Admin vẫn tìm được mục quen thuộc.
- `lint-config-health.mjs`: `GROUP_PREFIXES`/`COLOR_GROUP` theo 7 nhóm mới; `config-bloat.mjs` thêm `MAX_SCHEMA_GROUPS = 7`.

## Trạng thái cuối & việc còn lại

- Schema: **1.442 → 1.243 trường**, **19 → 7 nhóm**, slot **355 → 349**, dead key **0**. Mục tiêu 150–250 trường chỉ đạt
  được sau **Lô C2** (xoá các slot đã có đường đọc native) — cần Admin nhập blog/trang ở bảng trên trước, nếu xoá ngay
  web sẽ mất nội dung.
- Ước tính sau C2 (xoá toàn bộ slot đã chuyển ở đợt 1–3): khoảng **−200 trường** ⇒ ~1.040; phần còn lại cần soát tiếp các
  ô text không đánh số (tiêu đề/mô tả khối) theo cùng cách.
- Chưa kiểm tra render trên store Sapo thật; mới qua `build:sapo` (guardrails, compliance, dotliquid, liquid-globals,
  config, validate:sapo).

## Bỏ landing Skin Healthy — ĐÃ CHẠY (13/12/2026, chủ dự án chốt: bỏ, khi cần sẽ làm mới)

- Xoá file: `templates/page.indexskinhealthy.bwt`, `snippets/shb_sections_a.bwt`, `snippets/shb_sections_b.bwt`.
- Xoá **101 trường `skinhealthy_*`** khỏi schema + `settings_data` (gồm 64 slot đánh số).
- Gỡ nhánh chết: `is_skinhealthy_content` (`layouts/theme.bwt`, `snippets/header.bwt`), thông báo topbar
  `skinhealthy_announce` (`snippets/site_topbar.bwt`), nhánh `hero_lead_*` (`snippets/section_hero.bwt`).
- **Giữ** `templates/page.spa-services.bwt` (trang Dịch vụ trị liệu, trường `spa_*`) — là trang dịch vụ riêng, không phải landing.
- ⚠ Trang Sapo nào đang gán mẫu `page.indexskinhealthy` sẽ tự về mẫu trang mặc định. Các link trỏ tới landing cũ
  (vd `about_hero_btn2_url` mặc định `/dich-vu-skin-healthy-beauty`, nút "Về Skin Health Beauty" ở khối Spa trang chủ)
  vẫn còn — Admin đổi link hoặc ẩn trang đó trên Sapo.
- Schema: 1.243 → **1.142 trường**, slot 349 → **285**; `MAX_SCHEMA_FIELDS`/`MAX_NUMBERED_SLOTS` đã hạ theo.

