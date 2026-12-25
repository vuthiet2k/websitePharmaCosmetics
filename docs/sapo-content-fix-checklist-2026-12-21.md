# Checklist Sửa Dữ Liệu Sapo Admin — Báo Cáo Nội Dung 21/12/2026

> **Lưu ý pháp chế (BẮT BUỘC):** Toàn bộ nội dung thay thế cho sản phẩm, dịch vụ, bộ sưu tập, menu và bài viết trên Sapo Admin cần được **bộ phận pháp chế rà soát tuân thủ Luật Quảng cáo mỹ phẩm (Thông tư 06/2011/TT-BYT) và Luật Dược** trước khi xuất bản chính thức.

## 1. Tổng quan số liệu rà soát tự động (`node scripts/audit-sapo-content-fixes.mjs`)

| File dữ liệu Sapo (`data/`) | Tổng bản ghi | Từ CẤM | Từ rủi ro (`warn`) | 6 hoạt chất thuốc | Nhắc Adapalene (chờ chốt) |
| --- | ---: | ---: | ---: | ---: | ---: |
| `products-data.json` (Sản phẩm) | 5.586 | 28 | 792 | 35 | 14 |
| `collections-data.json` (Bộ sưu tập) | 456 | 39 | 58 | 26 | 14 |
| `articles-data.json` (Bài viết blog) | 114 | 32 | 47 | 2 | 2 |
| `sapo-menus.json` (Menu điều hướng) | 17 | 1 | 5 | 1 | 2 |
| `pages-data.json` (Trang tĩnh) | 33 | 3 | 8 | 0 | 0 |
| **Tổng cộng** | **6.206** | **103** | **910** | **64** | **32** |

Chạy lại kiểm tra bất kỳ lúc nào bằng lệnh:
```bash
node scripts/audit-sapo-content-fixes.mjs --limit=50
node scripts/compliance-lint.js --sapo
```

---

## 2. Trang `/dich-vu` (Sapo Admin → Sản phẩm / Bài viết Dịch vụ)

- [ ] **DMK Enzyme Therapy:**
  - **Cũ:** `"Đào thải độc tố – Kích hoạt tuần hoàn mao mạch Plasmatic Effect"`
  - **Đổi thành:** `"Làm sạch sâu – Da tươi sáng, hồng hào hơn"`
- [ ] **WiQo PRX-T33 (nội dung):**
  - **Cũ:** `"Tái sinh collagen trung bì sâu – Căng bóng tức thì không bong tróc"`
  - **Đổi thành:** `"Hỗ trợ da săn chắc, mịn màng – Da căng bóng, ít bong tróc"`
- [ ] **WiQo PRX-T33 (hình ảnh minh họa):**
  - **Bắt buộc thay ảnh** đang có ống tiêm sát mặt khách hàng bằng **ảnh thoa sản phẩm bằng tay hoặc cọ, tuyệt đối không xuất hiện kim tiêm / ống tiêm**.

---

## 3. Bộ sưu tập `/adapalene` và các trang hoạt chất khác (16 chỗ trên trang)

> **Quyết định chủ doanh nghiệp đối với Adapalene:** Tạm giữ mục `Adapalene` trong menu/hiển thị chờ quyết định cuối cùng từ Chủ doanh nghiệp; trước mắt cần làm sạch toàn bộ câu chữ mang tính kê đơn / chữa bệnh trên trang `/adapalene` và các trang hoạt chất liên quan.

- [ ] **Đoạn giới thiệu trang `/adapalene`:**
  - Chuẩn hóa mô tả theo hướng trung tính, không khẳng định chữa bệnh: `"Adapalene là hoạt chất được dùng phổ biến cho da mụn"`.
- [ ] **4 sản phẩm mẫu trên `/adapalene` cần rà soát tên & mô tả (tránh quảng cáo thuốc kê đơn như mỹ phẩm):**
  1. `DIFFERIN CREAM 0.1%`
  2. `Differin Adapalene Gel 0.1%`
  3. `ADAFERIN Adapalene Gel 0.1%`
  4. `ACNEDAP PLUS GEL`
- [ ] **Tổng hợp 16 vị trí trên trang `/adapalene` và các bộ sưu tập hoạt chất:**
  - Rà soát tiêu đề H1/SEO meta, mô tả ngắn, mô tả chi tiết và tên biến thể trong `collections-data.json` (39 bộ sưu tập có từ cấm `da-lieu` như `FLOSLEK`, `ZO SKIN HEALTH`, `SKINCEUTICALS`, `BIOTRADE`, `DERMEDIC`, `DUCRAY`… và 14 bộ sưu tập nhắc `Adapalene`).

---

## 4. Sapo Navigation Menu (`mua-sam-theo-thanh-phan`)

Vào **Sapo Admin → Cấu hình / Menu điều hướng → `MUA SẮM THEO THÀNH PHẦN` (`mua-sam-theo-thanh-phan`)**:

- [ ] **Xóa hoàn toàn 6 mục hoạt chất thuốc cấm quảng bá như mỹ phẩm:**
  1. `MINOXIDIL`
  2. `CLINDAMYCIN`
  3. `DAPSONE`
  4. `CLASCOTERONE`
  5. `TAZAROTENE`
  6. `TRIFAROTENE`
- [ ] **Tạm giữ `ADAPALENE`** (chờ quyết định chính thức của Chủ doanh nghiệp — ghi chú đồng bộ với filter theme đã chặn 6 hoạt chất trên ở `snippets/page_about.bwt` và `snippets/page_hoat_chat.bwt`).
- [ ] **Sửa menu `Giải pháp điều trị bán chạy`:** đổi cụm `"chuẩn y khoa"` / `"điều trị"` sang `"Giải pháp chăm sóc da bán chạy"`.

---

## 5. Danh mục Sản phẩm, Bộ sưu tập, Bài viết Blog & Trang tĩnh cần sửa tay

### 5.1. Bộ sưu tập & Sản phẩm chứa 6 hoạt chất thuốc (61 bản ghi)
- [ ] Gỡ/ẩn hoặc chuyển kênh tư vấn dược riêng cho **35 sản phẩm** trong `products-data.json` và **26 bộ sưu tập** trong `collections-data.json` (gồm các bộ sưu tập riêng `MINOXIDIL`, `CLINDAMYCIN`, `DAPSONE`, `CLASCOTERONE`, `TAZAROTENE`, `TRIFAROTENE` và các danh mục `CHĂM SÓC TÓC`, `ĐIỀU TRỊ MỤN DA MẶT`, `ĐẶC TRỊ MỤN BÁN CHẠY`, `MỤN NỘI TIẾT`, `GEL/ LOTION TRỊ MỤN`).

### 5.2. Bài viết Blog (`articles-data.json` — 32 bài chứa từ CẤM, 2 bài chứa hoạt chất thuốc)
- [ ] Rà soát/ẩn 2 bài viết chứa hoạt chất thuốc:
  - *ĐẶT LÊN BÀN CÂN 3 "CHIẾN BINH" RETINOIDS THẾ HỆ MỚI: ADAPALENE, TAZAROTENE VÀ TRIFAROTENE*
  - *CLASCOTERONE 1%: CUỘC CÁCH MẠNG "KHÓA" MỤN NỘI TIẾT SAU 4 THẬP KỶ*
- [ ] Sửa từ cấm (`da-lieu`, `chuan-y-khoa`, `dao-thai-doc-to`, `cang-bong-tuc-thi`) trong 32 bài viết blog (vd: *Da không dung nạp hoạt chất*, *Da nhiễm corticoid và mỏng yếu*, *ORMEDIC LIFT CÂN BẰNG DA*, *ENZYME THERAPY*, *TIÊM DOUBLYX EVO*…).

### 5.3. Trang tĩnh (`pages-data.json` — 3 trang chứa từ CẤM)
- [ ] *Đội Ngũ Chuyên Gia Da Liễu* → đổi sang *Đội Ngũ Chuyên Gia Chăm Sóc Da*.
- [ ] *Chào Mừng Đến Với Ứng Dụng Pharma Cosmetics* → gỡ `da liễu` và `chuẩn y khoa`.
- [ ] *[ƯU ĐÃI HÈ] MÙA HÈ RỰC RỠ* → gỡ `chuẩn y khoa`.

---

## 6. Quy trình nghiệm thu & đóng gói sau khi sửa Sapo Admin
1. Chụp lại dữ liệu mới từ Sapo Admin vào `data/*.json`.
2. Chạy `node scripts/audit-sapo-content-fixes.mjs` để xác nhận số bản ghi từ CẤM và 6 hoạt chất thuốc về `0`.
3. Chạy `node scripts/compliance-lint.js --strict` và `npm run build:sapo`.
4. Trình **Pháp chế duyệt lần cuối** (Luật Quảng cáo mỹ phẩm & Luật Dược) trước khi đăng tải.
