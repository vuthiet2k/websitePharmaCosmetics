# Hướng dẫn cấu hình Trang thanh toán (Checkout) trên Sapo Admin

> **Lưu ý kỹ thuật Sapo (chốt 03/12/2026 — commit `80d14da`):**
> Trang thanh toán (`/checkout`) là trang hệ thống do Sapo quản lý. Theme **không được phép** khai báo các trường `checkout_*` trong `configs/settings_schema.json` (Sapo sẽ từ chối gói theme với lỗi trùng id hệ thống `checkout_logo`). Vì vậy sau mỗi lần upload một gói theme `.zip` mới lên Sapo, cần thiết lập lại Logo & Màu sắc trang thanh toán theo bảng chuẩn dưới đây.

## 1. Logo trang thanh toán

- **File ảnh chuẩn (đã xuất sẵn từ `assets/PharmaCosmetics.svg`):**
  `exports/checkout-logo-pharma-cosmetics.png` (960 × 197 px, nền trong suốt, ~28 KB).
- **Cách cài đặt:**
  1. Vào **Sapo Admin › Website › Giao diện › Tuỳ chỉnh (Thiết lập giao diện)** của theme cần áp dụng.
  2. Cuộn xuống mục hệ thống **Trang thanh toán** (do Sapo tự hiển thị).
  3. Tại mục **Logo trang thanh toán**, tải lên file `exports/checkout-logo-pharma-cosmetics.png`.

## 2. Bảng mã màu chuẩn thương hiệu Pharma Cosmetics (`UI-BRAND`)

| Mục trên Sapo Admin | Mã màu | Ghi chú |
| :--- | :--- | :--- |
| Màu nút thanh toán / Đặt hàng | `#3CB371` | Màu xanh thương hiệu duy nhất (`UI-BRAND`) |
| Màu chữ nút thanh toán | `#FFFFFF` | Trắng |
| Màu đường dẫn & điểm nhấn (Link / Accent) | `#3CB371` | Đồng bộ nút chính |
| Màu nền Banner đầu trang (nếu bật) | `#3CB371` | Hoặc `#FFFFFF` nếu dùng logo xanh trên nền trắng |
| Màu nền nội dung chính | `#FFFFFF` | Trắng |
| Màu nền cột tóm tắt đơn hàng | `#F4F8F6` | Xanh xám nhạt dịu mắt |
| Màu thông báo lỗi | `#EF4444` | Đỏ cảnh báo |

## 3. Kiểm tra sau khi lưu

1. Thêm 1 sản phẩm bất kỳ vào giỏ hàng → bấm **Đặt hàng ngay** để mở trang `/checkout`.
2. Kiểm tra trên cả **máy tính** và **điện thoại**:
   - Logo Pharma Cosmetics hiển thị rõ nét, không bị cắt hay vỡ nền.
   - Nút **Đặt hàng** và các liên kết dùng đúng màu `#3CB371`, chữ nút trắng rõ ràng.
   - Không còn màu xanh dương mặc định của Sapo.
