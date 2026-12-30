# Chuẩn phát triển giao diện

Dùng hướng dẫn này khi thêm màn hình, sửa một thao tác hoặc thay đổi component dùng chung. Đọc tài liệu của luồng nghiệp vụ trong [mục lục](README.md) để xác định ai thao tác, trên dữ liệu nào và kết quả cần hiển thị.

## Component, màu sắc và nhận diện

- Dùng `antd` cho form, bảng, nút, menu, modal, drawer và phản hồi trạng thái. Dùng `@ant-design/icons` cho biểu tượng. Tìm trong [components](../frontend/src/components/) và feature liên quan trước khi viết component mới.
- Lấy token từ theme Ant Design. [antTheme.ts](../frontend/src/theme/antTheme.ts) định nghĩa nền và chữ trung tính, kích thước control và thuật toán sáng/tối. Dùng font Be Vietnam Pro của ứng dụng. Có thể dùng Tailwind cho bố cục và khoảng cách.
- Dùng primary cho hành động chính, danger cho hủy hoặc xóa, warning cho cảnh báo hoặc trạng thái chờ, processing cho đang xử lý, success cho kết quả thành công. Đi kèm màu bằng chữ hoặc biểu tượng có nghĩa. Thao tác có hậu quả lớn cần xác nhận và phản hồi trong khi gửi.
- Hiển thị tên, logo và màu nhấn của đơn vị theo metadata qua [unitPresentation.ts](../frontend/src/lib/unitPresentation.ts). Giữ ý nghĩa màu trạng thái ở cả hai chế độ sáng/tối. Thay đổi nhận diện tập đoàn, favicon, biểu tượng PWA hoặc tên ứng dụng cần sự đồng ý riêng.

## Bố cục và tương tác

- Dùng [PublicShell, StaffShell và GlobalHeader](../frontend/src/components/layout/) theo nhóm route. Trang đăng nhập và chi tiết tracking có bố cục toàn màn hình riêng. Điều hướng nhân sự lọc theo quyền. Backoffice và Superadmin dùng điều hướng ngữ cảnh cho các mục cấu hình. Phân biệt khu vực công khai của tài xế với khu vực vận hành của tài khoản.
- Với danh sách thẻ co giãn, dùng [AdaptiveGrid](../frontend/src/components/AdaptiveGrid.tsx). Với bảng nhiều cột, giới hạn cuộn ngang trong khung bảng hoặc dùng danh sách thu gọn trên điện thoại. [Bảng điều phối](../frontend/src/features/dashboard/components/QueueTable.tsx) là ví dụ về cách giữ thao tác đúng quyền ở cả hai kích thước.
- Mỗi trường form có một nơi quản lý giá trị và lỗi. Với nhóm thẻ bắt buộc chọn một, chọn thẻ khác sẽ chuyển lựa chọn, bấm lại thẻ đang chọn vẫn giữ giá trị. Phân biệt lựa chọn hiện tại với focus bàn phím. Với công tắc bật/tắt, dùng Switch.
- Hiển thị trạng thái tải, rỗng, lỗi, thử lại và đang gửi theo luồng thực tế. Nút chỉ có biểu tượng cần tên truy cập được. Giữ focus khi mở/đóng hộp thoại, vùng chạm chính tối thiểu 44 × 44 px. Cho phép đọc đủ biển số, số thẻ, mã đăng ký và thời gian. Ảnh có kích thước hiển thị ổn định, mô tả phù hợp và phương án dự phòng cho logo lỗi.
- Thông báo cho người dùng viết bằng tiếng Việt có dấu, không hiện tên trường hay mã enum. Lỗi từ API đọc qua `getErrorMessage(err, fallback)` ở [lib/errorMessage.ts](../frontend/src/lib/errorMessage.ts): helper chỉ lấy `message` hoặc `error` khi đó là câu tiếng Việt, còn mã máy như `NotFound` sẽ dùng câu dự phòng. Giá trị enum hiển thị qua bảng nhãn trong `constants.ts` của feature.

## Khi sửa hoặc thêm giao diện

1. Mở màn hình gần nhất có cùng nghiệp vụ. Kiểm tra route, quyền, khu vực/đơn vị, API và cách dữ liệu được làm mới. Đặt component riêng trong feature sử dụng nó. Khi sửa theme hoặc component dùng chung, xác định các màn hình cũng dùng phần đó.
2. Thử luồng qua thao tác thực tế, kể cả lúc đang gửi, lỗi và sau khi dữ liệu cập nhật. Ví dụ ở Dashboard, tài khoản nhận hàng thấy **Bắt đầu nhận** khi chuyến thuộc khu vực và đơn vị được cấp quyền đã được gọi vào một slot, rồi thấy **Hoàn tất** khi xe đang nhận. Kiểm tra cả bảng desktop và danh sách trên điện thoại. [Quyền điều phối](receiving-dashboard-lifecycle.md)
3. Kiểm tra giao diện ở 360, 768, 1024 và 1440 px, thêm 1920 px cho màn hình chờ TV. Kiểm tra nội dung dài, cuộn, bàn phím, focus và màu ở hai chế độ. Khi đổi component dùng chung, thử thêm các màn hình chịu ảnh hưởng.
4. Chạy `npm run ui:check` trong `frontend/` để lint, rà token trên file thay đổi và build. Kiểm tra trực tiếp những hành vi phụ thuộc trình duyệt như drawer, cuộn và socket. Khi bàn giao, ghi rõ luồng và thiết bị hoặc kích thước đã thử.
