# Cài đặt Listing Guard

## Cài hoặc cập nhật

1. Dùng Chrome 116 trở lên. Giải nén gói `listing-guard-extension-<phiên-bản>.zip` do nhóm cung cấp. Nếu build từ mã nguồn trên Windows, chạy `npm ci` rồi `npm run package` trong PowerShell.
2. Mở `chrome://extensions`, bật **Chế độ nhà phát triển** và chọn **Tải tiện ích đã giải nén**. Chọn thư mục chứa `manifest.json`.
3. Khi cập nhật, giải nén gói mới vào cùng thư mục đã tải và bấm nút **Tải lại** trên thẻ Listing Guard. Giữ cùng thư mục để Chrome tiếp tục dùng cấu hình đã lưu.

## Cấu hình API

1. Trong thẻ Listing Guard, mở **Chi tiết** rồi mở **Tùy chọn tiện ích**.
2. Nhập địa chỉ API được cấp và API key của chính bạn. Chỉ điền hai trường Cloudflare Access nếu nhóm đã cấp chúng.
3. Lưu cấu hình, chấp nhận quyền cho địa chỉ API khi Chrome hỏi, rồi bấm **Kiểm tra kết nối**.

## Xuất fixture Etsy

1. Trong PowerShell tại thư mục mã nguồn, chạy `npm ci` và `npm run build:dev`. Tải thư mục `dist` từ `chrome://extensions` hoặc tải lại bản phát triển đã cài ở đó.
2. Mở một bản nháp Etsy dùng dữ liệu tự tạo. Hiện các trường tiêu đề, mô tả, thẻ, danh mục, giá, số lượng, người làm và thời điểm làm. Bật cá nhân hóa và mở các câu hỏi, tùy chọn, chỉ dẫn và giới hạn nếu trang hỗ trợ.
3. Giữ tab editor đang hoạt động. Mở Side Panel, chọn **Trang hiện tại** rồi bấm **Xuất fixture**. Lưu tệp `listing-guard-fixture.html`.
4. Rà soát nội dung tệp trước khi gửi. Xóa tên shop, nội dung riêng tư và thông tin đăng nhập còn sót trong văn bản hoặc thuộc tính. Giữ cấu trúc trường để nhóm có thể kiểm tra selector.
