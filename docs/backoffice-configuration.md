# Cấu Hình Backoffice

## Mục Tiêu

Backoffice là khu cấu hình cho admin/operation theo role. Trang đã được refactor để `frontend/src/pages/Backoffice.tsx` chỉ còn shell route page, các tab nằm trong `frontend/src/features/backoffice`.

Từ phase dynamic unit/Superadmin, Backoffice và Superadmin là hai bề mặt khác nhau:

- Backoffice: cấu hình/vận hành theo `BusinessLocation` và theo quyền của tài khoản đang đăng nhập.
- Superadmin: master data toàn hệ thống ở `/superadmin`, chỉ tài khoản `SUPERADMIN` thấy và truy cập được.

Header Backoffice có nút **SEEDING** (dropdown chọn loại seed + popup xác nhận) để sinh dữ liệu mô phỏng trên local/UAT; chi tiết ở `simulation-seeding.md`.

## Frontend

Files:

- `frontend/src/pages/Backoffice.tsx`
- `frontend/src/features/backoffice/api.ts`
- `frontend/src/features/backoffice/constants.ts`
- `frontend/src/features/backoffice/types.ts`
- `frontend/src/features/backoffice/tabs/UnitsTab.tsx`
- `frontend/src/features/backoffice/tabs/ZonesTab.tsx`
- `frontend/src/features/backoffice/tabs/SlotsTab.tsx`
- `frontend/src/features/backoffice/tabs/BrandTab.tsx`
- `frontend/src/features/backoffice/tabs/StaffUsersTab.tsx`
- `frontend/src/features/backoffice/tabs/PriorityVendorTab.tsx`
- `frontend/src/features/backoffice/tabs/DevicesTab.tsx`
- `frontend/src/features/backoffice/components/SlotModal.tsx`
- `frontend/src/pages/Superadmin.tsx`
- `frontend/src/features/superadmin/api.ts`
- `frontend/src/features/superadmin/types.ts`
- `frontend/src/features/superadmin/tabs/*.tsx`

Tab và quyền:

- `Người dùng`: chỉ `SUPERADMIN` trong `/superadmin`; quản trị staff cấp dưới của `ADMIN_LOC` nằm ở tab nhân viên.
- `Cấu hình Đơn vị`: `SUPERADMIN`, `ADMIN_LOC`; thao tác config theo unit scope.
- `NCC Ưu tiên`: `SUPERADMIN`, `ADMIN_LOC`; vendor phải gắn với `unitConfigId`/location-aware.
- `Thiết bị`: `SUPERADMIN` (sau khi chọn BusinessLocation vận hành), `ADMIN_LOC`; đăng ký/sửa/vô hiệu hóa thiết bị qua `/api/devices`, luôn gắn với `businessLocationId` của tài khoản, không có ô chọn location.
- `Nhân viên`: `ADMIN_LOC` quản trị `RECEIVING` và `CHECKIN`, đồng thời được thấy/sửa unit scope của `ADMIN_OPE` trong location. Modal thêm/sửa chia 2 cột; `Bộ phận / Ca làm việc` nằm trước, `Đơn vị được phép` là Select multiple nằm cuối. `SUPERADMIN` cũng dùng được tab này sau khi chọn BusinessLocation vận hành, với đầy đủ quyền tạo/sửa/reset mật khẩu/vô hiệu hóa các tài khoản `ADMIN_OPE`, `RECEIVING` và `CHECKIN` của location đó.
- Zone/slot/goods types/time windows/receiving time config/unit brand: `SUPERADMIN`, `ADMIN_LOC` theo backend guard và unit operation scope.
- `ADMIN_OPE` không truy cập Backoffice để chỉnh cấu hình. Role này thuộc nhóm vận hành dashboard/docks/reports trong phạm vi unit được cấp.
- Link `Superadmin` trong Navbar và CTA trong Backoffice chỉ visible với `SUPERADMIN`.

Các tab cấu hình theo đơn vị không tự dựng danh sách unit ở frontend. Danh sách unit hợp lệ luôn lấy từ `GET /api/units/configs`, đã được backend lọc theo `BusinessLocation` hiện tại và `UserUnitPermission` của tài khoản đăng nhập. Các tab đang theo quy ước này:

- `BrandTab`: render card thương hiệu cho từng `UnitConfig`; lưu bằng `PATCH /api/units/:unit/config` để giữ contract cũ nhưng dữ liệu resolve trong scope hiện tại.
  - Logo upload đi qua `POST /api/files/upload`, file nằm trong `DATAFILE_ROOT/uploads/<locationCode>/<unitCode>/<yyyy>/<mm>/<dd>/`, sau đó `UnitConfig.logoUrl` lưu `publicUrl` đang được dùng.
- `UnitsTab`: render cấu hình hàng hóa, khung giờ được check-in (bật/tắt từng khung; không có khung nào bật = check-in cả ngày), phút nhận hàng ước tính mỗi xe, auto-cancel no-show và công tắc nhận NCC Ưu tiên theo từng `UnitConfig`.
- `ZonesTab`: tạo/sửa zone bằng `unitConfigId`; nhãn đơn vị lấy từ `UnitConfig.displayName/shortName/unit`.
- `SlotsTab`: filter hiển thị slot bằng `slot.zone.unitConfig.id`, không bằng text `assignedUnit`; `SlotModal` cho ADMIN_LOC sắp xếp thứ tự ưu tiên loại hàng bằng kéo thả.
- `PriorityVendorTab`: filter/tạo vendor bằng `unitConfigId`; backend tự lưu snapshot `unit` để tương thích public register.

Các constant unit legacy như `EMART`, `THISKYHALL`, `TENANT` không còn là source of truth cho UI cấu hình mới. Khi cần presentation chung, frontend dùng `frontend/src/lib/unitPresentation.ts` để lấy label/icon/màu/prefix từ `UnitConfig` metadata và chỉ fallback generic khi payload thiếu metadata.

## Backend APIs

Users:

- `/api/users/*`
- `/api/users/location-staff/*`

Units:

- `/api/units/configs`
- `/api/units/:unit/config`
- `/api/units/:unit/goods-types`
- `/api/units/:unit/time-windows`

Zones:

- `/api/zones`

Slots:

- `/api/slots`

Brand:

- `/api/brand`
- `/api/brand/mall`

NCC Ưu tiên:

- `/api/priority-vendors`

Devices:

- `/api/devices`

Superadmin:

- `/api/superadmin/overview`
- `/api/superadmin/business-locations`
- `/api/superadmin/unit-configs`
- `/api/superadmin/zones`
- `/api/superadmin/slots`
- `/api/superadmin/goods-types`
- `/api/superadmin/time-windows`
- `/api/superadmin/priority-vendors`
- `/api/superadmin/devices`
- `/api/superadmin/app-configs`
- `/api/superadmin/receiving-time-configs`

Backend refactor hiện tại:

- `/api/units/*` dùng `backend/src/modules/units/*`.
- `/api/users/*` dùng `backend/src/modules/users/*`.
- `/api/zones` dùng `backend/src/modules/zones/*`.
- `/api/slots` dùng `backend/src/modules/slots/*`.
- `/api/devices` dùng `backend/src/modules/devices/*`.
- Các route tương ứng giữ vai trò controller mỏng: guard, parse request và trả response.

`/api/priority-vendors` hiện đi qua `authenticate + enforceScope` và chỉ cho `SUPERADMIN`/`ADMIN_LOC` quản trị. List/create/update/delete đều resolve `UnitConfig` trong scope hiện tại rồi kiểm tra unit operation permission. Public check `/api/priority-vendors/check` vẫn mở cho register, yêu cầu cả `businessLocationId` và `unitConfigId`; sau khi xác minh đơn vị thuộc khu vực thì vendor được match bằng `unitConfigId` để tránh lẫn dữ liệu giữa nhiều location có cùng mã unit.

Schema `PriorityVendor` giữ cột `unit` như snapshot tương thích, nhưng unique nghiệp vụ mới là `unitConfigId + vendorCode`. Vì vậy cùng một mã NCC có thể tồn tại ở hai `BusinessLocation` khác nhau nếu chúng thuộc hai `UnitConfig` khác nhau.

`UnitConfig` có thêm cấu hình tự động hủy xe đã gọi nhưng không vào:

- `autoCancelCalledEnabled`: bật/tắt theo từng unit.
- `autoCancelCalledAfterMinutes`: số phút tính từ lần gọi/nhắc lại/chuyển slot gần nhất, giới hạn UI/API hiện tại là 5 đến 999 phút.
- Khi quá hạn, scheduler chuyển delivery `CALLED` sang `CANCELLED` với lý do `Tài xế check-in rồi nhưng không vào`; row `CANCELLED` ở lại operational 120 phút rồi job archive xử lý như cancel thường.

## Lưu Ý Kiến Trúc

- Component chỉ dùng riêng cho Backoffice nên để trong `features/backoffice`.
- Component dùng lại toàn app mới đưa lên `frontend/src/components`.
- API helper riêng của Backoffice nằm trong `features/backoffice/api.ts`.
- Khi thêm tab mới, cần cập nhật cả UI role filter và backend route guard.
- Staff PIN và route `/api/staff-pins` đã bị loại khỏi luồng vận hành trong giai đoạn 3.

## Trang Superadmin

Trang `Superadmin` là master-data console, không phải dashboard vận hành. Các tab đang có:

- Locations: tạo/sửa/deactivate `BusinessLocation`.
  - Logo/avatar location upload đi qua `POST /api/files/upload`; file nằm trong `DATAFILE_ROOT/uploads/<locationCode>/<yyyy>/<mm>/<dd>/`, còn `BusinessLocation.logoUrl/avatarUrl` lưu `publicUrl` đang được dùng.
- Unit configs: tạo, sửa và tắt đơn vị theo khu vực. Form tạo và sửa có công tắc **Nhận NCC Ưu tiên**.
- Zones và Slots: dữ liệu vận hành cụ thể thuộc Backoffice/ADMIN_LOC. `/superadmin` có thể đọc/audit system-wide khi cần, nhưng không phải bề mặt chính để ADMIN_LOC cấu hình zone/slot hằng ngày.
- Users: đọc user system-wide qua `/api/users` nhưng backend loại tài khoản `SUPERADMIN` khỏi danh sách; Superadmin tạo/sửa `ADMIN_LOC`, `ADMIN_OPE`, `RECEIVING`, `CHECKIN` bằng modal riêng trong `UsersTab`, tiếp tục dùng user API để giữ rule hierarchy/cache/audit tập trung.
- Goods types và Time windows: dữ liệu vận hành theo `UnitConfig`; bề mặt cấu hình chính thuộc ADMIN_LOC trong Backoffice.
- Devices: không còn tab trong `/superadmin`; đăng ký thiết bị chuyển sang tab `Thiết bị` của Backoffice. Backend `/api/superadmin/devices` vẫn tồn tại nhưng frontend không còn gọi.
- App configs: chỉnh JSON runtime config khi `isRuntimeEditable = true`; sensitive value bị mask.
- Receiving time configs: CRUD cấu hình theo `unitConfigId + vehicleType + goodsType`; khi sửa chỉ đổi thời lượng cấu hình/đề xuất, không đổi unit/vehicle/goods để giữ unique key ổn định.

Trong tab Users:

- Nút `Tạo tài khoản` mở modal 2 cột theo thứ tự: Khu vực, Vai trò, Đơn vị được phép (multi-select, chỉ hiện và bắt buộc khi vai trò khác `Admin Khu Vực`), Họ và tên, Email, Mật khẩu, Bộ phận / Ghi chú, checkbox trạng thái hoạt động. Label vai trò: `Admin Khu Vực` (`ADMIN_LOC`), `Admin Điều Phối` (`ADMIN_OPE`), `Nhân viên nhận hàng` (`RECEIVING`), `Nhân viên Check-In` (`CHECKIN`). Đổi khu vực sẽ xóa các đơn vị đã chọn.
- Toolbar responsive dùng chung với Backoffice: filter location, unit, role, status và tìm tên/email trên dữ liệu đã load. Tìm kiếm được áp dụng khi nhấn tìm kiếm; sắp xếp tổng quát trong toolbar là placeholder vô hiệu.
- Role filter lấy các role có trong response `/api/users`; status filter được suy ra từ `isActive` và `deletedAt`.
- Danh sách dùng bảng từ breakpoint `lg`; dưới `lg` dùng Collapse theo từng tài khoản với action ở đầu dòng và thông tin còn lại bên trong. Cả hai có phân trang. Tiêu đề cột không còn select sắp xếp; trên màn hình nhỏ vẫn có vùng `Sắp xếp theo cột` với multi-sort hiện tại. Ô sắp xếp trong toolbar dành cho chức năng sẽ được bổ sung sau.
- Bảng phân trang client-side, cho chọn 20, 50 hoặc 100 dòng mỗi trang ở cuối danh sách.
- Nút `Edit` mở lại cùng modal ở chế độ chỉnh sửa cho mọi role trừ `SUPERADMIN`; ô `Mật khẩu mới` để trống thì giữ nguyên mật khẩu, nhập giá trị thì đổi mật khẩu cùng lần lưu.
- Cột `Status` hiển thị `Active`, `Disabled` hoặc `Deleted`.
- Các cột thời gian `Tạo mới`, `Cập nhật`, `Xóa` map lần lượt từ `createdAt`, `updatedAt`, `deletedAt`; giá trị null hiển thị `-`.
- Trạng thái `isActive` chỉnh bằng checkbox trong modal tạo/sửa (danh sách không còn nút `Active`/`Disable`); khi disable thì backend revoke session/cache của user đó.
- Nút `Delete` là soft delete: backend set `users.deleted_at` và `is_active = false`, không hard-delete user.
- Với dòng đã soft-delete, Superadmin vẫn nhìn thấy và nút `Delete` đổi thành `Regenerate`; thao tác này clear `deleted_at` và bật lại `isActive`.

Các thao tác delete với dữ liệu đã có liên kết lịch sử được service backend chuyển thành deactivate hoặc soft delete thay vì hard-delete. Riêng `User` hiện luôn soft-delete bằng `deleted_at` để giữ audit/history và cho phép regenerate.

## Data Loading Của Superadmin

`frontend/src/pages/Superadmin.tsx` không prefetch toàn bộ master data khi vào trang. Mỗi nhóm API chỉ được bật khi tab tương ứng đang active:

- Tab `Locations`: chỉ load `/api/superadmin/business-locations`.
- Tab `Unit configs`: load locations để chọn `BusinessLocation` và load `/api/superadmin/unit-configs`.
- Tab `Users`: load users, locations và toàn bộ unit configs để modal create/edit gán operation scope.
- Các tab có filter location/unit như zones, slots, goods types, time windows và receiving time configs chỉ load query dữ liệu của chính tab đó cộng với dữ liệu phụ trợ cho filter đang hiển thị.
- Tab `App configs` chỉ load `/api/superadmin/app-configs`.

Các callback refresh trong tab không invalidate cả namespace `['superadmin']`; chúng chỉ invalidate query key của tab hiện tại để tránh mỗi thao tác CRUD kéo lại toàn bộ API của các tab khác.

### Locations và Unit configs trong Superadmin

Hai tab dùng toolbar responsive chung: tìm tên chỉ áp dụng khi nhấn tìm kiếm, lọc trạng thái và lọc location cho unit; điều khiển sắp xếp hiện là placeholder vô hiệu giống Backoffice. Danh sách dùng bảng từ breakpoint `lg`; dưới `lg` dùng Collapse theo từng dòng, với thao tác ở đầu dòng và thông tin còn lại trong phần mở rộng. Hai chế độ đều phân trang và không có hàng thống kê. Tạo/sửa mở modal; các API, xác nhận deactivate và quy trình upload logo/avatar vẫn dùng luồng hiện có. Khi thay đổi location filter, danh sách unit hiển thị trạng thái tải trong khi query theo location mới chạy.

### Goods types và Time windows trong Superadmin

Hai tab chỉ đọc, dùng toolbar responsive chung với tìm kiếm theo tên và bộ lọc location/unit hiện có; sort vẫn là placeholder. Từ `lg` hiển thị bảng, dưới `lg` hiển thị Collapse từng dòng, cả hai có phân trang. Đổi bộ lọc tiếp tục dùng query API theo `businessLocationId`/`unitConfigId`; danh sách bị che trong khi dữ liệu phạm vi mới đang tải. Không có thao tác tạo, sửa hoặc xóa tại đây.

### Thiết bị trong Backoffice

Tab `Thiết bị` được chuyển từ Superadmin sang Backoffice. Query `['devices', userId, businessLocationId]` gọi `GET /api/devices` (backend lọc theo `businessLocationId` của tài khoản) và chỉ bật khi tài khoản có khu vực vận hành hiện tại. Toolbar responsive có tìm kiếm theo tên, không có lọc location. Từ `lg` danh sách là bảng, dưới `lg` là Collapse theo từng dòng; có phân trang. Tạo và sửa mở modal; ô khu vực kinh doanh chỉ hiển thị, `businessLocationId` khi tạo luôn lấy từ tài khoản. Nút vô hiệu hóa gọi `DELETE /api/devices/:id` (soft deactivate) và bị khóa với thiết bị đã inactive. Thiết bị chỉ gửi secret mới nếu có nhập.

NCC Ưu tiên và thiết bị đều được quản lý theo khu vực trong Backoffice, không có tab riêng trong Superadmin.

### API tích hợp và Receiving time configs trong Superadmin

Hai tab dùng toolbar responsive với tìm kiếm theo tên; Receiving time configs giữ thêm lọc location/unit ở toolbar và query theo cùng scope. Danh sách dùng bảng từ `lg`, Collapse từng dòng dưới `lg` và phân trang ở cả hai chế độ. Tạo/sửa mở modal và xóa có xác nhận; không có hàng thống kê. API config chỉ hiển thị loại xác thực trên danh sách, không hiển thị thông tin secret; thao tác cấu hình và xử lý sensitive vẫn theo API hiện có. Khi sửa receiving time config, unit, loại xe và loại hàng vẫn bị khóa.

## Loại hàng của slot

Slot có thể nhận và sắp ưu tiên bốn loại: hàng bảo quản nhiệt độ, hàng thường, thi công và NCC Ưu tiên. Danh sách ưu tiên đồng thời xác định loại hàng slot được nhận; các loại đã chọn được lưu tường minh trong `acceptedGoods`. Slot cũ được migration giữ phạm vi loại hàng trước đó, cần thêm NCC Ưu tiên vào danh sách nếu muốn nhận thêm.
