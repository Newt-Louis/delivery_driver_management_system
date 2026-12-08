# BusinessLocation, UnitConfig, Zone Và Slot

## Mục Tiêu

Cây vận hành chuẩn:

`BusinessLocation -> UnitConfig -> Zone -> Slot`

Ý nghĩa:

- `BusinessLocation`: khu vực/cơ sở vật lý.
- `UnitConfig`: đơn vị nhận hàng trong khu vực. `unit` là code động do Superadmin tạo, không còn bị giới hạn bởi enum `EMART`/`THISKYHALL`/`TENANT` trong nghiệp vụ mới.
- `Zone`: khu/khu vực vận hành thuộc một unit.
- `Slot`: vị trí nhận hàng/dock, có loại xe, sức chứa và trạng thái.

## Database

Models:

- `BusinessLocation`
  - `code`, `locationName`, `address`, `avatarUrl`, `logoUrl`, `isActive`.
  - `avatarUrl`/`logoUrl` là URL ảnh đang được location sử dụng; file vật lý và metadata upload nằm trong `datafile`/`uploaded_files`.
- `UnitConfig`
  - `businessLocationId`, `unit`, `isActive`.
  - Cấu hình loại hàng: `freshFoodEnabled`, `generalGoodsEnabled`, `thiCongEnabled`.
  - Rule Chủ nhật: `sundayFreshFoodOnly`.
  - `truckSlotMinutes`, `motorbikeSlotMinutes`: phút nhận hàng ước tính mỗi xe, chỉ làm fallback cho thời gian chờ trên trang track khi chưa có `ReceivingTimeConfig`. Cột `truckMaxPerSlot`, `motorbikeMaxPerSlot` còn trong DB nhưng không còn được dùng hay hiển thị.
  - Cấu hình auto-cancel xe đã gọi không vào: `autoCancelCalledEnabled`, `autoCancelCalledAfterMinutes`.
  - Branding và API vendor/PO.
  - `logoUrl` là URL ảnh đang được đơn vị sử dụng; file vật lý và metadata upload nằm trong `datafile`/`uploaded_files`.
- `UploadedFile`
  - Metadata file upload, scope theo `BusinessLocation` hoặc `UnitConfig`.
  - File vật lý nằm dưới `DATAFILE_ROOT/uploads/<locationCode>/<unitCode?>/<yyyy>/<mm>/<dd>/`.
- `Zone`
  - `unitConfigId`, `code`, `name`.
  - Unique theo `[unitConfigId, code]`.
- `Slot`
  - `zoneId`, `code`, `name`, `assignedUnit`, `vehicleType`, `acceptedGoods`, `goodsPriority`, `autoAssign`, `maxCapacity`, `status`, `isActive`.
  - Unique theo `[zoneId, code]`.
  - `name` (ví dụ `T1`, `T10`) là nhãn duy nhất hiển thị trên mọi giao diện: TV, track, dashboard, docks, backoffice, báo cáo, lịch sử và nội dung thông báo cho tài xế.
  - `code` là mã nội bộ do hệ thống tự sinh, client không gửi lên và giao diện không hiển thị. IT dùng `code` để tra cứu audit, lịch sử, database.

Các bảng nghiệp vụ vẫn giữ cột text snapshot như `receivingUnit`, `assignedUnit`, `unit` để đọc lịch sử/report dễ hơn, nhưng source of truth quan hệ mới là `unitConfigId` khi model có field này.

Ví dụ `AutoWarehouseVendor` vẫn có cột `unit` để public register và dữ liệu cũ đọc được mã unit, nhưng route quản trị và unique nghiệp vụ dùng `unitConfigId + vendorCode`. Không dùng unique hoặc filter theo `unit + vendorCode` cho dữ liệu runtime mới, vì hai `BusinessLocation` khác nhau có thể có cùng mã unit.

## Backend APIs

Unit config:

- `GET /api/units/configs`
- `GET /api/units/:unit/config`
- `PATCH /api/units/:unit/config`

Custom goods type:

- `GET /api/units/:unit/goods-types`
- `POST /api/units/:unit/goods-types`
- `PATCH /api/units/goods-types/:id`
- `DELETE /api/units/goods-types/:id`

Time windows:

- `GET /api/units/:unit/time-windows`
- `POST /api/units/:unit/time-windows`
- `PATCH /api/units/time-windows/:id`
- `DELETE /api/units/time-windows/:id`

Vehicle/slot availability public:

- `GET /api/units/:unit/vehicle-availability`

Mock order code public:

- `GET /api/units/order-codes`
  - Tạm trả 20 mã `PO##########` và 20 mã `TC##########` trong lúc chưa có API thật từ hệ thống ngoài.
  - Endpoint cũ vẫn tồn tại để tương thích, nhưng luồng thủ công `/register-manual` hiện không còn dùng danh sách này để gợi ý hoặc đối chiếu Số PO/Mã số thi công.

Zones:

- `GET /api/zones`
- `POST /api/zones`
- `PATCH /api/zones/:id`
- `DELETE /api/zones/:id`

Slots:

- `GET /api/slots`
- `GET /api/slots/all`
- `POST /api/slots`
- `PATCH /api/slots/:id`
- `DELETE /api/slots/:id`
- `PATCH /api/slots/:id/status`
- `PATCH /api/slots/:id/assign`
- `POST /api/slots/:id/reconcile`
- `POST /api/slots/reconcile`

Superadmin master data:

- `GET/POST/PATCH/DELETE /api/superadmin/business-locations`
- `GET/POST/PATCH/DELETE /api/superadmin/unit-configs`
- `GET /api/superadmin/zones`
- `GET /api/superadmin/slots`
- `GET /api/superadmin/goods-types`
- `GET /api/superadmin/time-windows`
- `GET/POST/PATCH/DELETE /api/superadmin/auto-warehouse-vendors`
- `GET/POST/PATCH/DELETE /api/superadmin/devices`
- `GET/POST/PATCH/DELETE /api/superadmin/receiving-time-configs`

File storage:

- `POST /api/files/upload`
- Static public path `/datafile/uploads/*` phục vụ file đã upload.

Module backend:

- `backend/src/routes/zones.ts`: controller mỏng cho endpoint zone.
- `backend/src/modules/zones/zoneFormRequest.ts`: validate payload zone bằng Zod.
- `backend/src/modules/zones/zoneRepository.ts`: query `Zone`/`UnitConfig`.
- `backend/src/modules/zones/zoneService.ts`: rule tạo/sửa/xóa zone, scope decision và audit.
- `backend/src/routes/units.ts`: controller mỏng cho endpoint unit config, custom goods type, time window và availability public.
- `backend/src/modules/units/unitFormRequest.ts`: validate params/query/body của unit API bằng Zod.
- `backend/src/modules/units/unitRepository.ts`: query `BusinessLocation`, `UnitConfig`, `UnitGoodsType`, `DeliveryTimeWindow` và `Slot`.
- `backend/src/modules/units/unitService.ts`: rule scope location, CRUD unit settings, tính vehicle/slot availability, proxy vendor/PO và audit.
- `backend/src/routes/slots.ts`: controller mỏng cho endpoint slot.
- `backend/src/modules/slots/slotFormRequest.ts`: validate payload/status/query slot bằng Zod.
- `backend/src/modules/slots/slotRepository.ts`: query slot/zone/delivery/history.
- `backend/src/modules/slots/slotService.ts`: rule CRUD, assign trực tiếp, reconcile, audit và emit `slot_updated`.

## Hàm Quan Trọng

- `resolveLocationId(user, scope)` trong `modules/units/unitService.ts`.
- `assertUnitInLocation(unit, businessLocationId)` trong `modules/units/unitService.ts`.
- `listMatchingOperationalSlots()` trong `modules/units/unitRepository.ts`.
- `timeToMinutes()`, `minutesToTime()` và `unitAcceptsGoods()` trong `helperFunction.ts`.
- `validateZoneForUnit()` trong `modules/slots/slotRepository.ts`.
- `reconcileSlotState()` trong `services/slotState.ts`.
- `reconcileOneSlot()` và `reconcileAllSlots()` trong `services/slotState.ts`.

## Frontend

Backoffice:

- `frontend/src/pages/Backoffice.tsx`: shell page.
- `frontend/src/features/backoffice/tabs/UnitsTab.tsx`
- `frontend/src/features/backoffice/tabs/ZonesTab.tsx`
- `frontend/src/features/backoffice/tabs/SlotsTab.tsx`
- `frontend/src/features/backoffice/tabs/BrandTab.tsx`

Register:

- `frontend/src/pages/Register.tsx`
- `frontend/src/pages/RegisterManual.tsx`
- `frontend/src/features/register-manual/steps/UnitGoodsVehicleStep.tsx`
- `frontend/src/features/register-manual/steps/ScheduleStep.tsx`
- `frontend/src/features/register-manual/hooks/useRegisterForm.ts`

`Home.tsx` là trang chủ public tại `/`; `Register.tsx` xử lý đăng ký bằng mã PO/Thi Công tại `/register` và `RegisterManual.tsx` xử lý wizard thủ công tại `/register-manual`. Các API, component và helper trong `features/register-manual` có phần được dùng chung.

Shared presentation:

- `frontend/src/lib/unitPresentation.ts`
- `frontend/src/context/PublicBusinessLocationContext.tsx`: public-only `selectedBusinessLocationId`, loaded from active public `BusinessLocation` data and persisted independently in the browser.
- `frontend/src/components/PublicBusinessLocationSelector.tsx`: public header location name and dropdown for changing the public display scope, available to unauthenticated users and `SUPERADMIN`. Other signed-in roles cannot open the selector. The public selection remains independent of the superadmin operational location.

### Nhóm mã location cho xác thực PO / Thi Công

File `codeofconduct_location.json` ở root repo chứa object `tên nhóm: [các mã tương đương]`. Tên nhóm cũng là một mã được nhận diện, không bắt buộc trùng `business_locations.code`. Backend nạp file một lần lúc khởi động; mã được trim và chuyển chữ hoa, mã số nguyên từ response được đổi thành chuỗi. Mã không nằm trong nhóm được so khớp chính xác sau chuẩn hóa. Nếu không có location active khớp hoặc có nhiều location active trong cùng nhóm, xác thực dừng và báo lỗi; không tự chọn location. Unit vẫn được xử lý theo quy tắc hiện hữu.

Backend dùng biến `LOCATION_CODE_GROUPS_FILE` nếu được cấu hình; đường dẫn tương đối tính theo working directory. Khi chạy backend từ repo, mặc định là file ở root repo. File không tồn tại, JSON sai cấu trúc hoặc một mã thuộc nhiều nhóm sẽ làm backend không khởi động. Sửa file rồi restart backend để nạp lại; không dùng Redis cho danh mục này.

Image backend mặc định đọc `/app/config/codeofconduct_location.json`. Khi triển khai, đặt file cạnh Compose runtime trên server và thêm mount **vào service backend của Compose runtime**, ví dụ:

```yaml
services:
  backend:
    volumes:
      - type: bind
        source: ./codeofconduct_location.json
        target: /app/config/codeofconduct_location.json
        read_only: true
        bind:
          create_host_path: false
```

File phải tồn tại và container đọc được trước khi tạo container. Nếu chương trình sửa file trên host theo cách thay thế inode, cần tạo lại container để mount nhìn thấy file mới; restart container hiện tại có thể vẫn đọc bản cũ. Không mount toàn bộ thư mục chứa `.env` chỉ để chia sẻ file này. `docker-compose.prod.yml` trong repo chỉ build/push image; cập nhật Compose thực sự chạy trên server riêng.

Kiểm tra logic không cần database hoặc đối tác thật: `cd backend && npm run test:location-codes`. Các test luồng PO/Thi Công dùng dữ liệu mô phỏng trong bộ nhớ.

`unitPresentation.ts` là helper dùng chung để render label, short name, icon, color và ticket prefix từ `UnitConfig` metadata. Khi một payload chỉ còn dữ liệu legacy hoặc thiếu metadata, helper sinh fallback generic từ mã unit thay vì map cứng theo `EMART`/`THISKYHALL`/`TENANT`. Các màn hình runtime như register, check-in, dashboard, docks, waiting screen, track, receiving times và histories nên dùng helper này khi cần hiển thị đơn vị.

Các route page lớn của frontend giữ layout gốc trong `frontend/src/pages/*`, còn logic/API/component con nằm trong feature folder:

- `frontend/src/pages/Dashboard.tsx` và `frontend/src/features/dashboard/*`
- `frontend/src/pages/DockManagement.tsx` và `frontend/src/features/docks/*`
- `frontend/src/pages/CheckIn.tsx` và `frontend/src/features/check-in/*`
- `frontend/src/pages/WaitingScreen.tsx` và `frontend/src/features/waiting-screen/*`
- `frontend/src/features/track/Track.tsx`
- `frontend/src/features/reports/Reports.tsx`
- `frontend/src/pages/ReceivingTimes.tsx` và `frontend/src/features/receiving-times/*`
- `frontend/src/pages/DriverView.tsx` và `frontend/src/features/driver-view/*`

## Quy Tắc Hiện Tại

- Đăng ký không chọn ngày hoặc khung giờ và không có giới hạn công suất; ngày hiện tại do backend cung cấp.
- `DeliveryTimeWindow` chỉ dùng để chặn check-in theo `UnitConfig` + loại hàng (xem `check-in-flow.md`). Danh sách, tạo, sửa, xóa khung giờ luôn giới hạn theo `unitConfigId` của khu vực; giờ phải dạng `HH:mm` 00:00–23:59 và giờ bắt đầu sớm hơn giờ kết thúc.
- `UnitConfig` là master unit động. Seed chỉ là bootstrap/dev; production có thể tạo location/unit từ Superadmin.
- Ticket prefix ưu tiên `UnitConfig.shortName`, sau đó `displayName`, sau đó mã `unit`; frontend không tự giữ bảng prefix cố định theo ba unit demo.
- `Slot.zoneId` phải trỏ tới zone thuộc cùng unit với `Slot.assignedUnit`. Backend validate bằng `validateZoneForUnit()`.
- `Slot.code` tự sinh dạng `<Zone.code>-<số thứ tự>`, số thứ tự có ít nhất 2 chữ số (`KE-1-01`, `KE-1-02`, ...). Số thứ tự là số lớn nhất đang có trong zone + 1, không lấp số còn trống. Payload `POST /api/slots` không nhận `code`; nếu client gửi thì Zod bỏ qua. Khi `PATCH /api/slots/:id` đổi `zoneId`, slot được cấp mã mới trong zone đích theo cùng quy tắc. Định dạng nằm ở `backend/src/domain/slotCode.ts`, bản sao trong `backend/prisma/seed.ts` và migration `20261117090000_regenerate_slot_codes`.
- `Slot.name` được trim, gộp khoảng trắng, và không được trùng (không phân biệt hoa thường) với slot khác trong cùng `BusinessLocation`, kể cả slot đã vô hiệu hóa. Trùng thì trả `409 SlotNameExists`. Hai location khác nhau được dùng chung tên `T1`. Kiểm tra trùng và sinh mã chạy trong transaction có advisory lock `slot-write:<businessLocationId>`.
- Danh sách slot trả về (`/api/slots`, socket `slot_updated`, dashboard, zones, báo cáo hiệu suất slot) sắp theo đơn vị, loại xe (xe tải trước xe máy), rồi tên slot theo thứ tự tự nhiên (`T1`, `T2`, ..., `T10`). Khi auto-assign có nhiều slot còn trống ngang nhau, slot có tên đứng trước theo thứ tự tự nhiên được chọn trước.
- Non-`SUPERADMIN` phải đi qua `BusinessLocation` scope và `operationUnits` khi action resolve được `unitConfigId`.
- Public routes dùng `PublicBusinessLocationContext`, không dùng `user.businessLocationId` hoặc Superadmin operational context. Tên khu vực trên public header mở bộ chọn `BusinessLocation` active cho người chưa đăng nhập và `SUPERADMIN`; mỗi public feature dùng `selectedBusinessLocationId` khi dữ liệu phụ thuộc khu vực. Staff route chỉ đọc scope từ auth session; `SUPERADMIN` đổi operational context qua tên khu vực trên header nội bộ. Nếu chưa có khu vực, modal bắt buộc chọn vẫn được hiển thị.
- `Slot.goodsPriority` điều khiển thứ tự ưu tiên auto-assign trong phạm vi các loại hàng slot được phép nhận. Nếu cùng một loại hàng, xe có `checkinTime`/số thứ tự sớm hơn được gọi trước.
- `MAINTENANCE` và `RESERVED` là trạng thái manual.
- `AVAILABLE` và `OCCUPIED` nên được reconcile từ active deliveries.

## Quy Tắc R1 — Mỗi Xe Một Dòng (Áp Dụng Toàn Hệ Thống)

Khi một màn hình hiển thị tình trạng sức chứa của slot:

- Mỗi **chỗ** của slot (theo `maxCapacity`) là **một dòng**. Slot xe tải 2 chỗ là 2 dòng, slot xe máy 5 chỗ là 5 dòng, dù đang có bao nhiêu xe.
- Mỗi dòng chứa **tối đa một xe** và có **trạng thái riêng** của xe đó. Dòng không có xe là "Trống".
- Nhìn số dòng cùng tên slot là biết slot chứa được mấy xe. Tổng số dòng của một đơn vị là tổng sức chứa thật của đơn vị, không phải số slot.
- "Xe đang chiếm chỗ" = delivery `CALLED`, `RECEIVING` hoặc `AUTO_WAREHOUSE_RECEIVING` có `assignedSlotId` là slot đó (`ACTIVE_SLOT_DELIVERY_STATUSES`).
- Xe đơn vị khác mượn slot chiếm đúng một dòng ở slot đó (bên cho mượn), và có thêm một dòng riêng ở bên đi mượn. Khi gọi thủ công, các chỗ còn lại của slot có thể nhận thêm xe cùng đơn vị hoặc xe mượn slot từ đơn vị khác.
- Thứ tự dòng trong một slot chỉ để hiển thị, **không phải chỗ đỗ thật**: dòng có xe trước (xe được gọi trước đứng trước), dòng trống sau.
- Nếu số xe lớn hơn `maxCapacity` (admin hạ sức chứa khi đang có xe), vẫn hiện đủ mỗi xe một dòng, kèm cảnh báo vượt sức chứa (`overCapacity`).
- Chỗ trống của slot `MAINTENANCE`/`RESERVED` hiển thị là "Tạm ngưng"; slot `isActive = false` không hiển thị.
- Xe tải và xe máy luôn tách thành hai nhóm riêng.
- Nơi áp dụng: waiting screen (`GET /api/waiting-screen/board`, server trải sẵn từng dòng), xem `operational-screens.md`. Dashboard vốn mỗi xe một dòng nên không đổi.
