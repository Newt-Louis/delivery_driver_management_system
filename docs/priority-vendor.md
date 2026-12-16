# NCC Ưu tiên

`PRIORITY_VENDOR` là loại hàng giao thứ tư. Mỗi `UnitConfig` có danh mục riêng trong `unit_goods_types`. PostgreSQL tạo đủ bốn loại cùng giao dịch tạo đơn vị. Bảng `priority_vendors` có khóa duy nhất theo đơn vị và mã NCC. Cùng một mã có thể bật ở đơn vị A và tắt ở đơn vị B, kể cả khi hai đơn vị cùng khu vực.

## Đăng ký và check-in

1. Tại `/register`, SAP trả mã NCC qua `LIFNR`. Backend đưa mã vào token xác thực PO và giữ số 0 đầu mã. Backend dùng mã trong token để tra NCC đang bật của đúng đơn vị. Mã ghi thêm trên form chỉ là thông tin của chuyến. API Thi Công chưa cung cấp mã NCC, tài xế chọn loại hàng thực tế.
   Tại `/register-manual`, nhân sự có thể nhập mã và tên độc lập. Backend dùng mã nhân sự nhập để tra danh sách đang bật của đúng đơn vị, giữ số 0 đầu mã. Tên được lưu kể cả khi thiếu mã.
2. Nếu khớp, backend ghi loại vận hành `PRIORITY_VENDOR`, cờ `priorityVendor` và ID loại hàng thuộc đơn vị. `originalGoodsType` giữ loại hàng gốc. Tài xế không tự chọn loại ưu tiên.
3. Check-in khóa lượt, kiểm tra lại mã do nhân sự nhập trên lượt `MANUAL` hoặc mã đã xác thực từ SAP, kể cả khi mã vừa được bổ sung vào danh sách, lấy khung đang bật trong `delivery_time_windows` theo **loại vừa chốt** rồi mới cấp số. NCC bị tắt thì khôi phục loại gốc. Với lượt cũ đã được phân loại ưu tiên trước migration, tiếp tục kiểm tra mã trong đơn vị; nếu mất ưu tiên và thiếu loại gốc thì báo cho nhân sự kiểm tra. Một lượt đã vào hàng chờ giữ nguyên loại.
4. Số thẻ vẫn theo ngày Việt Nam, đơn vị nhận và loại xe. Auto-assign xét các slot có cấu hình nhận loại hàng, thứ tự ưu tiên của slot rồi FIFO. Nhân viên tiếp tục gọi tay/mượn slot theo quyền vận hành. Xe bắt đầu nhận chuyển sang `RECEIVING`; hoàn tất giải phóng slot và kích hoạt điều phối tiếp.

## Cấu hình

- Trong Backoffice, `SUPERADMIN` và `ADMIN_LOC` quản lý tab **NCC Ưu tiên** theo khu vực và đơn vị. Đổi trạng thái của một mã trong một đơn vị chỉ tác động cấu hình của đơn vị đó.
- Công tắc **Nhận NCC Ưu tiên** của từng đơn vị mặc định bật. Khi tắt, đăng ký và check-in dùng loại hàng gốc. Danh sách NCC và khung giờ đã cấu hình được giữ lại cho lần bật sau. Các lượt đã vào hàng chờ giữ nguyên loại.
- Trong **Cấu hình đơn vị → NCC Ưu tiên**, quản trị viên thêm, sửa, bật hoặc tắt khung giờ check-in. Thiếu khung đang bật nghĩa là được check-in cả ngày.
- Trong cấu hình slot, thêm **NCC Ưu tiên** cho slot chuyên hoặc dùng chung. Danh sách hàng nhận rỗng mặc định gồm ba loại thông thường.
- API CRUD dùng `/api/priority-vendors`. Các điểm đọc public `/check` và `/suggestions` yêu cầu khu vực và đơn vị. API Superadmin dùng `/api/superadmin/priority-vendors`.

## Triển khai UAT

Sao lưu PostgreSQL bằng `pg_dump -Fc` và kiểm tra bản sao có thể phục hồi. Tạm dừng backend, scheduler và các client đang ghi. Triển khai frontend/backend cùng phiên bản, chạy `npx prisma migrate deploy` và `npx prisma generate` trong backend trước khi mở lại dịch vụ. Migration giữ các dòng NCC, số thẻ, thời điểm nhận và slot đã cấp. Dữ liệu sự kiện nhận hàng theo quy trình cũ có dấu `legacyWarehouseReceiving` trong metadata.

Sau migration, so sánh số NCC theo đơn vị, số chuyến và slot đang chiếm trước/sau. Kiểm tra mỗi đơn vị có bốn mã cơ sở, slot đã nhận cả bốn loại vẫn giữ thứ tự, xe đang nhận hoàn tất được. Thử PO có/không có mã khớp và một mã Thi Công. Nếu phải khôi phục, sử dụng bản sao trước migration cùng phiên bản ứng dụng tương ứng.
