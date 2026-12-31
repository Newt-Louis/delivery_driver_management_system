# API Vận Hành (Cần Đăng Nhập)

Mọi request gửi `Authorization: Bearer <token>`. Quy ước chung, mã lỗi: xem [README.md](README.md). Dữ liệu tự lọc theo khu vực của tài khoản; role có giới hạn đơn vị chỉ thấy/thao tác đơn vị được cấp.

## Đăng Nhập Và Phiên

### `POST /api/auth/login`

Body `{ "email": "…", "password": "…", "deviceId": "…"?, "deviceName": "…"?, "force": false? }`.

```json
{
  "token": "<JWT>",
  "expiresAt": "…",
  "expiresInSeconds": 900,
  "user": { "id": "…", "name": "…", "email": "…", "role": "RECEIVING", "businessLocationId": "…" },
  "session": { "id": "…", "deviceId": "…", "deviceName": "…", "expiresInSeconds": 0 },
  "unitPermissions": [{ "id": "…", "unit": "EMART", "displayName": "Emart", "businessLocationId": "…" }],
  "authPolicy": { "staticIpEnabled": false, "faceIdEnabled": false }
}
```

- Mỗi tài khoản có thể bị giới hạn **một phiên**. Đang có phiên ở thiết bị khác thì trả `409 { "error": "ActiveSessionExists", "activeSessions": [...] }`; gửi lại với `"force": true` để đăng xuất phiên cũ. App nên gửi `deviceId` cố định cho mỗi thiết bị: đăng nhập lại trên cùng `deviceId` thay phiên cũ mà không cần `force`.
- Sai email/mật khẩu hoặc tài khoản bị khóa: `401 { "error": "InvalidCredentials", "message": "Email hoặc mật khẩu không đúng." }`.
- Face ID/WebAuthn đang tạm dừng. Khi phiên bị tiếp quản, API và renew trả 401 với mã `SessionReplaced`.

### `POST /api/auth/renew`

Header Bearer token hiện tại. Trả token mới (cùng dạng login).

### `GET /api/auth/me`, `POST /api/auth/logout`

Thông tin tài khoản hiện tại; đăng xuất (thu hồi phiên). **App nên gọi logout khi người dùng thoát**, để không bị chặn bởi giới hạn một phiên.

### `POST /api/auth/operational-context` (chỉ `SUPERADMIN`)

Body `{ "businessLocationId": "…" }`: chọn khu vực vận hành cho phiên Superadmin.

## Check-in (`SUPERADMIN`, `ADMIN_LOC`, `ADMIN_OPE`, `CHECKIN`)

### `PATCH /api/deliveries/check-in-lookup`

Body `{ "registrationCode": "…"? , "vehiclePlate": "…"?, "overrideDeliveryWindow": false? }` (một trong hai mã). `registrationCode` được trim và viết hoa; chỉ tra lượt của ngày VN hiện tại. Check-in lượt `REGISTERED` hôm nay: chuyển `WAITING`, cấp `ticketNumber`. Gọi lại cho lượt đã `WAITING` trả lại lượt đó (không cấp số mới). Ngoài khung giờ giao hàng: `ADMIN_OPE` trở lên có thể gửi `overrideDeliveryWindow: true`.

Khi không tìm thấy lượt, API trả `404 NotFound` với thông báo “Mã đăng ký không tồn tại.” hoặc “Không tìm thấy lượt đăng ký cho biển số xe này.” tùy theo trường được gửi. Mã đã bị thay thế trả `409 RegistrationSuperseded`.

## Dashboard Điều Phối (`SUPERADMIN`, `ADMIN_LOC`, `ADMIN_OPE`, `RECEIVING`)

### `GET /api/dashboard/summary`

Các con số tổng: `waiting`, `freshFoodWaiting`, `receiving`, `slotsOccupied`, `slotsAvailable`, `totalToday`, `completedToday`, `cancelledToday`, `noShowRisk`, `urgentFreshFood`, `registeredToday`, `expiredToday`, `totalRegisteredToday`, `totalCheckedInToday` (cùng alias cũ `docksOccupied`, `docksAvailable`).

### `GET /api/dashboard/dispatch`

Object theo mã đơn vị trong phạm vi người dùng:

```json
{
  "EMART": {
    "unitConfig": { "id": "…", "unit": "EMART", "displayName": "Emart", "shortName": "Emart", "icon": "", "logoUrl": null, "primaryColor": "#…", "businessLocationId": "…" },
    "active": [ /* chuyến WAITING/CALLED/RECEIVING của đơn vị */ ],
    "lentSlotRows": [ /* xe đơn vị khác đang ở slot của đơn vị này */ ],
    "upcoming": [ /* REGISTERED của ngày hôm nay (giờ Việt Nam) */ ],
    "insights": { "alerts": [], "recommendations": [], "stats": { "waiting": 0, "called": 0, "receiving": 0, "slotsTotal": 0, "slotsAvailable": 0, "…": 0 }, "nextHour": { "count": 0, "firstSlot": null } }
  }
}
```

`active[]`: `id`, `registrationCode`, `status`, `ticketNumber`, `vehiclePlate`, `vehicleType`, `goodsType`, `unitGoodsTypeId`, `receivingUnit`, `unitConfigId`, `assignedSlotId`, `vendorName`, `driverName`, `driverPhone`, `poNumber`, `requestedTime`, `checkinTime`, `calledTime`, `receivingStartTime`, `createdAt`, `callCount`, `slotBorrow`, `assignedSlot { id, name, vehicleType, zone { id, code, name, unitConfigId } }`.

- **Đơn vị của dòng:** dùng `unitConfig` của dòng nếu có, nếu không thì `[unit].unitConfig`. `unitConfig` (và `assignedSlot.zone.unitConfig`) **chỉ có trên dòng mượn slot** (`slotBorrow != null`), vì chỉ ở đó đơn vị của xe khác đơn vị của slot.
- `slotBorrow`: `{ lenderUnitConfigId, borrowerUnitConfigId }` khi xe đang ở slot đơn vị khác, ngược lại `null`.
- `hasManualCallSlot`: chỉ trả trên dòng `WAITING` của `SUPERADMIN`, `ADMIN_LOC` và `ADMIN_OPE`. Cho biết có slot cùng loại xe còn sức chứa trong khu vực hay không, tính cả slot khác đơn vị, theo cùng bộ lọc của `borrowable-slots`.
- `isBorrowTurn`: trả cùng `hasManualCallSlot`. Khi còn chỗ, chỉ bật nút “Mượn slot” nếu xe đến lượt theo ưu tiên slot hoặc FIFO của nhóm chưa có slot nhận hàng.
- `lentSlotRows[]`: thêm `isLentSlotRow: true` và `detailRestricted`. `detailRestricted: true` nghĩa là người dùng không có quyền trên đơn vị của xe: dòng chỉ có dạng rút gọn (không tài xế/NCC/PO/`registrationCode`), mọi thao tác bị chặn. Không tính vào `insights` của đơn vị cho mượn. App hiển thị chỉ đọc.
- `upcoming[]`: `id`, `registrationCode`, `status`, `ticketNumber`, `vehiclePlate`, `vehicleType`, `goodsType`, `unitGoodsTypeId`, `receivingUnit`, `unitConfigId`, `vendorName`, `requestedTime`, `createdAt`.

Khi nhận socket `queue_updated`/`slot_updated` (tín hiệu, xem [realtime.md](realtime.md)) thì gọi lại API này. Gộp các tín hiệu đến cùng lúc thành một lần gọi.

### `POST /api/dashboard/expire-stale` (`SUPERADMIN`, `ADMIN_LOC`, `ADMIN_OPE`)

Chạy thủ công việc đóng cuối ngày cho phạm vi người dùng.

## Vòng Đời Chuyến (`SUPERADMIN`, `ADMIN_LOC`, `ADMIN_OPE`, `RECEIVING`)

Vai trò `RECEIVING` chỉ truy cập Dashboard trong nội bộ. Lượt `WAITING` chỉ xem. Với chuyến `CALLED` đã có slot, nhân viên chỉ được **Bắt đầu nhận**. Khi chuyến chuyển sang `RECEIVING`, thao tác tiếp theo duy nhất là **Hoàn tất**. Quyền áp dụng theo khu vực và đơn vị nhận của chuyến, kể cả khi xe mượn slot của đơn vị khác trong cùng khu vực. API gọi xe (kể cả gọi lại) và hủy chuyến thủ công trả `403` cho tài khoản nhân viên nhận hàng. API mượn slot, tự điều phối, quản lý slot, báo cáo và phân tích thời gian nhận hàng dành cho các vai trò quản trị tương ứng.

Người dùng phải có quyền trên **đơn vị của chuyến**. Chuyến khác khu vực hoặc ngoài đơn vị được cấp trả `403`.

### Quét QR để bắt đầu và hoàn tất nhận hàng

QR do web tạo chứa URL `/track/<registrationCode>`. Ứng dụng nhân viên gọi `GET /api/deliveries/by-code/:code` với Bearer token để lấy `{ id, status }` sau khi kiểm tra khu vực và đơn vị. Các vai trò có quyền gồm RECEIVING, ADMIN_OPE, ADMIN_LOC và SUPERADMIN. Client PDA dùng API tracking cũ cần chuyển sang endpoint này.

- Khi nhân viên chọn bắt đầu nhận và xe đang `CALLED`, gửi `PATCH /api/deliveries/:id/start-receiving`.
- Khi nhân viên xác nhận hoàn tất và xe đang `RECEIVING`, gửi `PATCH /api/deliveries/:id/complete`.

Hai PATCH không yêu cầu request body. Backend tự xác định khu vực và đơn vị từ lượt giao và kiểm tra quyền của tài khoản. Tra cứu mã là thao tác đọc; chính yêu cầu PATCH quyết định việc chuyển trạng thái. Một lần gửi lại cùng yêu cầu bắt đầu nhận không chuyển thành yêu cầu hoàn tất.

### `GET /api/deliveries/:id`

Chi tiết một chuyến: `id`, `registrationCode`, `status`, `ticketNumber`, `vehiclePlate`, `vehicleType`, `goodsType`, `unitGoodsTypeId`, `receivingUnit`, `unitConfigId`, `assignedSlotId`, `vendorName`, `driverName`, `driverPhone`, `poNumber`, `note`, `cancelReason`, `requestedTime`, `createdAt`, `checkinTime`, `calledTime`, `receivingStartTime`, `completedTime`, `callCount`, `unitConfig`, `assignedSlot { id, name, vehicleType, zone { id, code, name } }`. Không có timeline (xem `/api/histories`).

### `GET /api/deliveries/:id/borrowable-slots`

Chỉ cho chuyến `WAITING` (khác: `409 InvalidStatus`). Khi còn slot có thể mượn nhưng xe chưa đến lượt, trả `409 NotBorrowTurn`. Slot có thể gọi xe vào ("Mượn slot"), cùng loại xe, cùng khu vực, không lọc theo đơn vị người dùng được cấp:

```json
{
  "deliveryId": "…",
  "vehicleType": "TRUCK",
  "sameUnit": [ { "id": "…", "name": "Vị trí E4", "vehicleType": "TRUCK", "maxCapacity": 5, "activeCount": 0, "zone": { "id": "…", "code": "…", "name": "…" }, "unitConfig": { "id": "…", "unit": "EMART", "…": "…" } } ],
  "otherUnits": [ /* slot đơn vị khác còn chỗ */ ]
}
```

Cả `sameUnit` và `otherUnits` đều yêu cầu còn chỗ (`activeCount < maxCapacity`). `activeCount` tính các xe `CALLED`, `RECEIVING`.

### `PATCH /api/deliveries/:id/call`

Vai trò được phép: `SUPERADMIN`, `ADMIN_LOC`, `ADMIN_OPE`.

Body `{ "slotId": "…", "waitingOnly": true }` khi xác nhận mượn từ dashboard. Trường `waitingOnly` tùy chọn; khi bật, trả 409 nếu xe đã rời hàng chờ.

- Chuyến `WAITING`: kiểm tra lượt trong transaction trước khi gọi vào slot (`CALLED`), gửi thông báo cho tài xế.
- Chuyến `CALLED` + **cùng slot đang gọi**: **gọi lại**, chỉ phát lại thông báo, không đổi trạng thái/slot. Chưa có chống spam phía server.
- Khi gọi vào slot, slot cùng đơn vị và khác đơn vị đều phải còn chỗ. Slot `MAINTENANCE`/`RESERVED` bị từ chối (400). Không cần quyền trên đơn vị sở hữu slot.

### `PATCH /api/deliveries/:id/start-receiving`

`CALLED` → `RECEIVING`. Chuyến không ở `CALLED` trả `400 InvalidDeliveryStatus` (vai trò `RECEIVING` nhận `403`).

### `PATCH /api/deliveries/:id/complete`

`RECEIVING` → `COMPLETED`, giải phóng slot, tự gọi xe chờ tiếp theo vào slot vừa trống (theo đơn vị sở hữu slot). Chuyến không ở `RECEIVING` trả `409 InvalidDeliveryStatus` (vai trò `RECEIVING` nhận `403`).

### `PATCH /api/deliveries/:id/cancel`

Vai trò được phép: `SUPERADMIN`, `ADMIN_LOC`, `ADMIN_OPE`.

Body `{ "reason": "…" }` (ít nhất 3 ký tự). Huỷ chuyến chưa kết thúc, giải phóng slot nếu có. Chuyến đã kết thúc trả `409 InvalidDeliveryStatus`.

### `POST /api/deliveries/auto-dispatch/:unit`

Chạy tự động điều xe ngay cho đơn vị.

### `GET /api/deliveries?unit=…&goodsType=…&status=…`

Danh sách chuyến trong phạm vi (dùng cho màn hình nội bộ khác).

## Slot

### `GET /api/slots` (`SUPERADMIN`, `ADMIN_LOC`, `ADMIN_OPE`), `GET /api/slots/all` (`SUPERADMIN`, `ADMIN_LOC`, gồm slot ngưng hoạt động)

Mỗi slot: `id`, `name`, `assignedUnit`, `vehicleType`, `acceptedGoods`, `goodsPriority`, `autoAssign`, `maxCapacity`, `status`, `isActive`, `lastUsedAt`, `zoneId`, `zone { id, code, name, unitConfig }`, `deliveries[]` (xe đang ở slot: `id`, `status`, `ticketNumber`, `vehiclePlate`, `vehicleType`, `goodsType`, `unitGoodsTypeId`, `receivingUnit`, `unitConfigId`, `assignedSlotId`, `vendorName`, `checkinTime`, `calledTime`, `receivingStartTime`, `createdAt`). Không trả `code`.

### `PATCH /api/slots/:id/status`

Body `{ "status": "AVAILABLE" | "OCCUPIED" | "RESERVED" | "MAINTENANCE" }`. `MAINTENANCE`/`RESERVED` là trạng thái thủ công; `AVAILABLE`/`OCCUPIED` được hệ thống tự tính lại theo xe trong slot.

### `PATCH /api/slots/:id/assign`

Body `{ "deliveryId": "…" }`: gán chuyến vào slot (Dashboard dùng `PATCH /api/deliveries/:id/call`).

### `POST /api/slots/:id/reconcile`, `POST /api/slots/reconcile`

Tính lại trạng thái slot theo xe đang chiếm (bảo trì dữ liệu).

### Bật/tắt tự động điều xe (`PATCH /api/slots/:id`, `SUPERADMIN`, `ADMIN_LOC`)

Body có `autoAssign: true|false`. Tắt có hiệu lực ngay cho lần gán tiếp theo; bật lại thì server tự gọi xe chờ vào slot trống ngay.
