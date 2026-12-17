# Tài Liệu Tổng Quan Hệ Thống

Thư mục này chia tài liệu theo từng tính năng đang có trong hệ thống quản lý đăng ký, check-in, điều phối và theo dõi giao hàng.

## Hướng dẫn sử dụng uat-v5.5.3

Chọn file Word theo công việc của bạn.

- [Tài xế và nhà cung cấp](user-manual/uat-v5.5.3/HDSD_Tai_xe_va_nha_cung_cap_uat-v5.5.3.docx)
- [Nhân viên Check-in](user-manual/uat-v5.5.3/HDSD_Nhan_vien_Check_in_uat-v5.5.3.docx)
- [Nhân viên nhận hàng](user-manual/uat-v5.5.3/HDSD_Nhan_vien_nhan_hang_uat-v5.5.3.docx)
- [Admin Điều Phối](user-manual/uat-v5.5.3/HDSD_Admin_Dieu_phoi_uat-v5.5.3.docx)
- [Admin Khu Vực](user-manual/uat-v5.5.3/HDSD_Admin_Khu_vuc_uat-v5.5.3.docx)
- [Quản trị toàn hệ thống](user-manual/uat-v5.5.3/HDSD_Quan_tri_toan_he_thong_uat-v5.5.3.docx)

## Tài liệu theo tính năng

Mỗi file tập trung vào một miền nghiệp vụ riêng:

- [auth-role-scope.md](auth-role-scope.md): đăng nhập, JWT, role và scope theo `BusinessLocation`.
- [redis-cache-debug.md](redis-cache-debug.md): Redis cache/session keys và cách xem Redis khi development.
- [multi-unit-permissions.md](multi-unit-permissions.md): phân quyền nhiều `UnitConfig` cho các role vận hành.
- [permission-toolkit.md](permission-toolkit.md): helper role/scope dùng chung cho backend và frontend.
- [app-config-advanced-auth.md](app-config-advanced-auth.md): cấu hình ứng dụng, IP nội bộ và Face ID/WebAuthn.
- [business-location-unit-zone-slot.md](business-location-unit-zone-slot.md): cây dữ liệu `BusinessLocation -> UnitConfig -> Zone -> Slot`.
- [driver-registration.md](driver-registration.md): trang chủ `/`, đăng ký bằng mã tại `/register` và đăng ký thủ công tại `/register-manual`.
- [check-in-flow.md](check-in-flow.md): luồng check-in chuẩn qua user role `CHECKIN` và route `/check-in`.
- [receiving-dashboard-lifecycle.md](receiving-dashboard-lifecycle.md): dashboard điều phối, bắt đầu nhận hàng, hoàn tất, hủy.
- [goods-master-data-audit.md](goods-master-data-audit.md): kiểm kê lịch sử trước khi chuyển sang NCC Ưu tiên. Phương án danh mục động trong tài liệu đã dừng.
- [auto-assign.md](auto-assign.md): logic tự động gọi xe vào slot.
- [realtime-socket.md](realtime-socket.md): Socket.IO rooms và realtime events.
- [track-pwa-push.md](track-pwa-push.md): trang tracking tài xế, web push, âm thanh và rung.
- [backoffice-configuration.md](backoffice-configuration.md): cấu trúc Backoffice và các tab cấu hình.
- [device-management.md](device-management.md): CRUD thiết bị và phạm vi quyền của `SUPERADMIN`/`ADMIN_LOC`.
- [operational-screens.md](operational-screens.md): waiting screen, dock management và màn hình vận hành.
- [priority-vendor.md](priority-vendor.md): phạm vi đơn vị, xác thực mã NCC, khung giờ và điều phối NCC Ưu tiên.
- [reports-analytics.md](reports-analytics.md): báo cáo và phân tích thời gian nhận hàng.
- [audit-log.md](audit-log.md): audit log thao tác quan trọng.
- [rate-limit-security.md](rate-limit-security.md): rate limit và bảo vệ public API.
- [timezone-expire.md](timezone-expire.md): timezone Việt Nam và expire stale deliveries.
- [seed-and-data-bootstrap.md](seed-and-data-bootstrap.md): bootstrap database mới và seed app config.
- [simulation-seeding.md](simulation-seeding.md): nút SEEDING ở Backoffice và `/api/seeding` sinh dữ liệu mô phỏng trên local/UAT.
- [testing-load-concurrency.md](testing-load-concurrency.md): concurrency test và load test Artillery.
- [delivery-history-scheduler.md](delivery-history-scheduler.md): scheduler, history snapshot và timeline chuyến giao hàng.
- [datafile-storage.md](datafile-storage.md): storage nội bộ cho logo/avatar và file upload theo `DATAFILE_ROOT`.
- [api/README.md](api/README.md): tài liệu API (REST + Socket.IO) cho người làm app điện thoại, TV, PDA; [api/CHANGELOG.md](api/CHANGELOG.md): nhật ký thay đổi hợp đồng.
- [ui-redesign/README.md](ui-redesign/README.md): governance, design-system approval và quy trình rebuild UI theo từng trang.

Lưu ý quan trọng:

- Luồng vận hành chuẩn hiện tại nên đi qua các endpoint rõ ràng trong `/api/deliveries/*`.
- Kiosk terminal và backend route `/api/checkin` đã bị loại khỏi luồng vận hành. Check-in chuẩn đi qua `/check-in` và `/api/deliveries/check-in-lookup`.
- Khi cần hiểu logic hệ thống, ưu tiên đọc tài liệu trong `docs/` theo miền nghiệp vụ trước khi mở code chi tiết.
- Khi sửa code, đọc thêm `AGENTS.md` vì file đó chứa quy tắc khởi tạo và các điểm cần nhớ cho coding agent.
- Từ giai đoạn 3, lịch sử gọi xe nằm trong `delivery_history_events`, không còn dùng `CallLog`; Staff PIN cũng đã bị loại khỏi luồng vận hành.
- `REPORT.md`, `PLAN.md`, `DETAIL_PLAN.md` là tài liệu điều phối tiến độ; không dùng chúng làm nguồn chính để hiểu trạng thái kỹ thuật nếu chưa được cập nhật sau một giai đoạn mới.
