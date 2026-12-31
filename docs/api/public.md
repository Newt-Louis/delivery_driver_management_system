# API Public (Không Cần Đăng Nhập)

Quy ước chung, mã lỗi, rate limit: xem [README.md](README.md).

## Khu Vực Và Brand

### `GET /api/units/public/business-locations`

Danh sách khu vực (`BusinessLocation`) đang hoạt động, để app cho người dùng chọn khu vực trước khi xem màn hình chờ, đăng ký hoặc tra cứu.

### `GET /api/brand?businessLocationId=…`

Brand của khu vực và các đơn vị đang hoạt động:

```json
{
  "mall": { "id": "…", "code": "…", "mallName": "THISO Phan Văn Trị", "logoUrl": null, "tagline": "…" },
  "units": {
    "EMART": { "id": "…", "unit": "EMART", "displayName": "Emart", "shortName": "Emart", "icon": "", "logoUrl": null, "primaryColor": "#…" }
  }
}
```

`units` có key là mã đơn vị (`unit`). Màn hình chờ dùng key này để ghép với `units[].unit` của board.

### `GET /api/units/public/configs?businessLocationId=…`

Cấu hình public của các đơn vị trong khu vực. Dùng cho form đăng ký.

### `GET /api/units/:unit/config?businessLocationId=…|unitConfigId=…`

Cấu hình public của một đơn vị.

### `GET /api/units/:unit/goods-types`

Loại hàng tuỳ biến của đơn vị.

### `GET /api/units/:unit/vehicle-availability?goodsType=…&unitGoodsTypeId=…&businessLocationId=…`

Đơn vị còn nhận loại xe nào cho loại hàng đã chọn (dùng ở bước chọn loại xe khi đăng ký). `goodsType` bắt buộc.

### `GET /api/units/:unit/vendors`, `GET /api/units/:unit/po`, `GET /api/units/order-codes`

Hai endpoint theo đơn vị giữ phản hồi tương thích `{ vendors: [], configured: false }` và `{ pos: [], configured: false }`. Endpoint `order-codes` trả mã mẫu. Xác thực PO và Thi Công trên form đăng ký dùng `/api/deliveries/quick-verify` và cấu hình API hệ thống.

## Đăng Ký Giao Hàng

### `POST /api/deliveries/quick-verify`

Body `{ "code": "<mã PO hoặc mã Thi Công>", "businessLocationId": "<khu vực tài xế đã chọn>" }`, cả hai bắt buộc (thiếu → `400 Validation Error`). Kiểm tra mã với API bên thứ 3; trả token xác minh dùng ở `quickVerificationToken` khi đăng ký.

- Khu vực của mã (từ bên thứ 3) khác `businessLocationId` → `404 { "error": "OrderCodeNotFoundInLocation", "message": "Mã PO không tồn tại." }` (hoặc "Mã Thi Công không tồn tại."). Không cấp token. App hiển thị `message`.
- App phải bắt tài xế chọn khu vực (`GET /api/units/public/business-locations`) trước khi cho kiểm tra mã.

### `POST /api/deliveries/manual-registration-code`

API nội bộ, yêu cầu Bearer token của CHECKIN, ADMIN_OPE, ADMIN_LOC hoặc SUPERADMIN trong khu vực vận hành. Không body. Trả `{ "code": "…", "deliveryDate": "YYYY-MM-DD" }`, mã tham chiếu cho một phiên đăng ký thủ công. HTTP 201.

### `POST /api/deliveries/register`

Đăng ký công khai cần `quickVerificationToken` hợp lệ. Yêu cầu thủ công (kể cả khi thiếu token xác minh và bỏ cờ `manualRegistration`) cần Bearer token cùng bốn role như API cấp mã. Hệ thống kiểm tra khu vực và quyền đơn vị. Thiếu phiên nhân sự trả 401, sai quyền trả 403.

App gửi `Idempotency-Key` dạng UUID cho mỗi lần xác nhận form. Giữ nguyên khóa và payload khi thử lại sau lỗi mạng. Trong 24 giờ, cùng khóa và nội dung trả mã cũ; đổi nội dung hoặc mã cũ đã bị thay thế trả 409. Tạo khóa mới khi chủ động đăng ký chuyến khác. Client cũ thiếu header vẫn được xử lý theo nghiệp vụ đăng ký lại.

HTTP 201. Body:

| Trường | Bắt buộc | Ghi chú |
|---|---|---|
| `driverPhone` | có | 10 số |
| `vehiclePlate` | có | biển số VN viết liền |
| `vehicleType` | có | `TRUCK` \| `MOTORBIKE` |
| `receivingUnit` | có | mã đơn vị |
| `goodsType` | có | `GoodsType` |
| `businessLocationId` | **có** | khu vực tài xế đã chọn. Đăng ký nhanh: phải trùng khu vực trong token, khác → `404 OrderCodeNotFoundInLocation` |
| `unitConfigId` | nên có | đơn vị thuộc khu vực trên |
| `driverName`, `vendorName`, `vendorCode`, `poNumber`, `note`, `unitGoodsTypeId` | không | |
| `deliveryDate` | không | `YYYY-MM-DD`; hệ thống chỉ vận hành trong ngày |
| `quickVerificationToken` | khi đăng ký nhanh | từ `quick-verify` |
| `manualRegistration` | không | `true` cho luồng thủ công |
| `clientDevice` | không | `{ "mobile": true }` |

Với đăng ký thủ công đã xác thực nhân sự, `vendorCode` và `vendorName` đều tùy chọn. Backend lưu tên độc lập và dùng mã để đối chiếu NCC ưu tiên của đơn vị. Với đăng ký nhanh, chỉ mã từ token xác thực được xét ưu tiên.

Response: chuyến vừa tạo, có `registrationCode` (mã để theo dõi/check-in). Lỗi thường gặp: 409 biển số đã có lượt trong ngày, 400 sai định dạng biển số/SĐT.

## Theo Dõi Chuyến (Tài Xế)

### `GET /api/track/search?plate=…&businessLocationId=…`

Tìm mã đăng ký theo biển số. Trả `{ "registrationCode": "…" }`. 404 không có lượt; 409 biển số có lượt ở nhiều khu vực (cần truyền `businessLocationId`).

### `GET /api/track/:code`

Trả đúng hai trường `{ registrationCode, vehiclePlate }`. QR chứa URL của mã đăng ký. Mã đã bị thay thế trả 404 và mã lỗi `RegistrationSuperseded`.

### `POST /api/track/:code/verify-phone`

Gửi `{ "phone": "<số điện thoại đã đăng ký>" }`. Nhập đúng trả `{ token }`. Giữ token trong tab hiện tại và tách riêng từng chuyến. SĐT sai trả 403. Sau năm lần sai trong mười phút trên cùng thiết bị và mã, lần kế tiếp trả 429 kèm `Retry-After`. Cả máy vừa đăng ký và máy quét QR đều phải xác minh.

### `GET /api/track/:code/details`

Gửi token qua header `X-Track-Access`. Quyền có hiệu lực tối đa 24 giờ ở server. Thiếu quyền hoặc dùng token của chuyến khác trả 403. Dữ liệu chi tiết gồm các trường sau.

`id`, `registrationCode`, `status`, `vehiclePlate`, `vehicleType`, `goodsType`, `priorityVendor`, `receivingUnit`, `unitConfigId`, `ticketNumber`, `vendorName`, `driverName`, `driverPhone`, `poNumber`, `note`, `requestedTime`, `checkinTime`, `calledTime`, `receivingStartTime`, `completedTime`, `createdAt`, `updatedAt`, `assignedSlotId`,
`unitConfig { id, unit, businessLocationId, displayName, shortName, icon, logoUrl, primaryColor, businessLocation { locationName } }`,
`assignedSlot { id, name, vehicleType, zone { id, code, name, unitConfig } } | null`,
`notificationCalledAt` (lần gọi/gọi lại gần nhất), `locationName`,
`queueInfo` (chỉ khi `WAITING`): `{ position } (vị trí dùng cho thông báo khi thứ tự thay đổi)`.

Realtime: join phòng `track:{code}` (xem [realtime.md](realtime.md)) để nhận tín hiệu `track_updated { registrationCode }`, sau đó tải lại chi tiết với token của tab.

### `POST /api/track/active-session`

Body `{ "codes": ["…"] }` tối đa 5 mã. Trả `{ "activeCode": "…" | null }`: chuyến còn hoạt động trong danh sách mã app đang lưu.

## Web Push

- `GET /api/push/vapid-public-key`: khoá VAPID public; chưa cấu hình trả `503 PushNotConfigured`.
- `POST /api/push/subscribe` cần header `X-Track-Access` của đúng chuyến. Body `{ "subscription": <PushSubscription JSON>, "deliveryCode": "<registrationCode>" }`. Sai subscription trả `400 InvalidSubscription`, thiếu mã trả `400 MissingDeliveryCode`, chuyến không còn nhận thông báo trả `409 DeliveryClosed`. Thành công trả `{ "ok": true, "message": "Đã bật nhận thông báo." }`.
- `DELETE /api/push/unsubscribe`: huỷ đăng ký; body sai trả `400 InvalidUnsubscribe`.

## Màn Hình Chờ (TV)

### `GET /api/waiting-screen/board?businessLocationId=…` (hoặc `?unitConfigId=…`)

**Dùng API này cho TV.** Thiếu scope trả `400 { "error": "MissingScope" }`. Không có dữ liệu cá nhân.

Quy tắc R1 (mỗi xe một dòng): mỗi chỗ của slot (theo sức chứa) là một phần tử `slotRows`; server tính sẵn trạng thái từng dòng.

```json
{
  "businessLocationId": "…",
  "generatedAt": "2026-11-18T02:00:00.000Z",
  "units": [
    {
      "unitConfigId": "…",
      "unit": "THISKYHALL",
      "slotRows": [
        { "slotId": "…", "slotName": "Vị trí T1", "vehicleType": "TRUCK", "capacity": 1, "overCapacity": false,
          "state": "FOREIGN",
          "occupant": { "deliveryId": "…", "ticketCode": "EMART-T007", "vehiclePlate": "1154", "status": "CALLED", "unit": "EMART", "unitConfigId": "…" } },
        { "slotId": "…", "slotName": "Vị trí T3", "vehicleType": "MOTORBIKE", "capacity": 5, "overCapacity": false,
          "state": "EMPTY", "occupant": null }
      ],
      "borrowedRows": [],
      "waiting": [
        { "deliveryId": "…", "ticketCode": "THISKYHALL-M001", "vehiclePlate": "…", "vehicleType": "MOTORBIKE", "goodsType": "FRESH_FOOD", "checkinTime": "…" }
      ],
      "waitingTotal": { "MOTORBIKE": 1 }
    }
  ]
}
```

| `state` | Ý nghĩa (nhìn từ đơn vị `unit`) | Màu web dùng |
|---|---|---|
| `EMPTY` | chỗ trống | xanh lá (success) |
| `CALLED` | xe của đơn vị đang được gọi vào | primary |
| `RECEIVING` | xe của đơn vị đang nhận hàng (gồm NCC Ưu tiên) | đỏ (error) |
| `FOREIGN` | xe đơn vị khác đang mượn chỗ (mọi trạng thái) | vàng gold |
| `UNAVAILABLE` | chỗ trống của slot đang bảo trì/đặt trước | xám, hiển thị "Tạm ngưng" |

- `slotRows` sắp theo slot; trong một slot dòng có xe trước (gọi trước đứng trước), dòng trống sau. Số dòng mỗi slot = `max(capacity, số xe)`; `overCapacity = true` khi số xe vượt sức chứa.
- `borrowedRows`: xe của đơn vị này đang ở slot đơn vị khác (`lenderUnitConfigId`, `lenderUnit`), luôn `FOREIGN`; hiển thị sau các dòng slot chính, ví dụ "T1 · Thiskyhall".
- `waiting`: tối đa 10 xe đầu hàng chờ **mỗi loại xe**; `waitingTotal` là tổng thật.
- Tên/logo/màu đơn vị lấy từ `GET /api/brand`, ghép theo `unit`.

Realtime: join phòng màn hình chờ, nhận `waiting_board_updated` (cùng payload) và `delivery_called` (làm nổi xe vừa gọi). Xem [realtime.md](realtime.md).

### `GET /api/deliveries/queue?businessLocationId=…`

Mảng chuyến đang hoạt động, dạng rút gọn public: `id`, `status`, `ticketNumber`, `vehiclePlate`, `vehicleType`, `goodsType`, `receivingUnit`, `unitConfigId`, `assignedSlotId`, `checkinTime`, `calledTime`, `receivingStartTime`, `createdAt`, `callCount`, `unitConfig`, `assignedSlot { id, name, vehicleType, zone }`. Không có tên/SĐT tài xế, NCC, PO, ghi chú, `registrationCode`.

App mới nên dùng `GET /api/waiting-screen/board`. Lưu ý: gọi không kèm `businessLocationId` hiện trả hàng chờ của mọi khu vực.
