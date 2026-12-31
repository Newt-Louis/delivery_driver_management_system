# Realtime Bằng Socket.IO

## Mục Tiêu

Socket.IO dùng để đẩy thay đổi realtime xuống dashboard, waiting screen, dock management và trang track tài xế khi app đang mở.

## Backend

File:

- `backend/src/socket/index.ts`
- `backend/src/services/realtimeScope.ts`
- `backend/src/services/trackRealtime.ts`

Rooms:

- `business-location:{businessLocationId}`
- `unit-config:{unitConfigId}`
- `dashboard:{businessLocationId}`
- `waiting-screen:{businessLocationId}`
- `track:{registrationCode}`

Events client -> server:

- `realtime:join`
- `realtime:leave`
- `track:join` nhận `{ code, token }` của tab đã xác minh SĐT.
- `track:leave`

Events server -> client:

- `queue_updated`: **tín hiệu** `{ businessLocationId, unitConfigIds, at }`, không mang dữ liệu. Client tự gọi lại REST.
- `delivery_called`
- `slot_updated`: **tín hiệu** cùng dạng `queue_updated`.
- `waiting_board_updated`: board của waiting screen (`buildWaitingBoard`), chỉ phát vào `waiting-screen:{businessLocationId}`, gom 400 ms theo khu vực. `emitQueueUpdated()`/`emitSlotUpdated()` tự lên lịch phát, nên mọi luồng thay đổi queue/slot đều kích hoạt.
- `delivery_completed`
- `track_updated` gửi `{ registrationCode }`. Tab đã xác minh gọi lại API chi tiết.
- `driver_notification`: sự kiện cá nhân theo mã chuyến, gồm `deliveryCode/status/occurredAt/eventId/title/body`; emit trước I/O gửi Web Push.

Hàm chính:

- `initSocket(server)`
- `validateSocketScope(payload)`
- `businessLocationRoomName()`
- `unitConfigRoomName()`
- `dashboardRoomName()`
- `waitingScreenRoomName()`
- `emitQueueUpdated(scope)`
- `emitDeliveryCalled(data, scope)`
- `emitSlotUpdated(scope)`
- `emitDeliveryCompleted(id, scope)`
- `trackRoomName(registrationCode)`
- `emitTrackUpdated(registrationCode)`
- `emitTrackUpdatesForScope(scope)`: chỉ xét các phòng `track:{code}` đang có người nghe trên server này; một query lọc mã còn hoạt động trong đơn vị bị ảnh hưởng rồi phát `track_updated`. Không ai nghe thì không query.

## Frontend

File:

- `frontend/src/context/SocketContext.tsx`
- `frontend/src/pages/Dashboard.tsx` và `frontend/src/features/dashboard/*`
- `frontend/src/pages/WaitingScreen.tsx` + `frontend/src/features/waiting-screen/hooks/useWaitingScreen.ts`
- `frontend/src/pages/DockManagement.tsx` và `frontend/src/features/docks/*`
- `frontend/src/pages/Track.tsx` -> `frontend/src/features/track/hooks/useTrackContent.ts`
- `frontend/src/features/driver-notifications/DriverNotificationsProvider.tsx`: giữ room chuyến được chọn xuyên route.
- `frontend/src/lib/trackRoom.ts`: room lease chia sẻ giữa provider toàn cục và trang chi tiết; tự join lại sau reconnect.

`SocketContext`:

- Tạo socket singleton.
- Với dashboard/docks, lấy `businessLocationId` từ AuthContext (selected operational context của Superadmin hoặc location cố định của role khác); query không được ghi đè location này.
- Với waiting screen public, ưu tiên khu vực công khai đã chọn, sau đó đọc `businessLocationId`, `locationId` hoặc `unitConfigId` từ query. Khi thiếu cả hai nguồn, client chưa join phòng.
- Join room theo route hiện tại.
- Dashboard/docks gửi token hiện tại trong payload `realtime:join`, join lại sau reconnect và rejoin khi operational context thay đổi.

## Scope

- Mọi API vận hành được scope theo `businessLocationId` trong auth profile hiện tại, kể cả Superadmin.
- Với socket dashboard/docks, backend xác thực token rồi suy ra BusinessLocation từ session. Role có unit permission chỉ join các `unit-config:{id}` được cấp, không join room toàn location.
- Payload có BusinessLocation/UnitConfig khác auth scope bị từ chối. Event thiếu scope bị bỏ qua, không broadcast global.
- Track room public chỉ theo `registrationCode`; dashboard/docks room yêu cầu token hợp lệ khi join.
- Phòng `business-location:{id}` và `unit-config:{id}` join được **không cần đăng nhập** (waiting screen public dùng `realtime:join` không có token). Vì vậy mọi payload phát vào các phòng này phải là dữ liệu public. `queue_updated`/`slot_updated` chỉ là tín hiệu nên không chứa dữ liệu chuyến.
- Dashboard và docks dùng `queue_updated`/`slot_updated`/`delivery_called`/`delivery_completed` làm tín hiệu invalidate React Query với `cancelRefetch: false`, để các event đến cùng lúc dùng chung một request.
- Hợp đồng event cho app: `docs/api/realtime.md`.
- Xe mượn slot ("Mượn slot"): `getScopeForDelivery()` trả `unitConfigId` = đơn vị sở hữu slot và `unitConfigIds` = [đơn vị slot, đơn vị của xe], nên event phát vào phòng `unit-config` của **cả hai** đơn vị. Nhân sự chỉ có quyền một đơn vị (chỉ join phòng unit của mình) vẫn nhận realtime khi xe của mình ở slot đơn vị khác, hoặc khi slot của mình bị mượn.

## Lưu Ý

- Track tài xế có room riêng theo `registrationCode`, không dùng dashboard room.
- Khi mở chi tiết chuyến đang hoạt động, ứng dụng tự theo dõi chuyến đó. Provider giữ room ngay cả khi sang `/waiting-screen`; event queue toàn khu vực không kích hoạt cảnh báo cá nhân. Chi tiết: `track-pwa-push.md`.

## Tiếp quản phiên đăng nhập

Client đã đăng nhập gửi `auth:watch` với JWT sau khi kết nối hoặc kết nối lại, trên mọi trang. Sau khi xác thực, socket tham gia phòng riêng của phiên. Khi người dùng xác nhận đăng nhập trên thiết bị khác, server phát `auth_session_replaced` kèm ID phiên cho phòng cũ và ngắt socket của phòng đó. Trình duyệt xóa token, về `/login` và hiển thị “Đã đăng nhập ở thiết bị khác”.
