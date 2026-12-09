# Màn Hình Vận Hành: Waiting Screen Và Dock Management

## Mục Tiêu

Ngoài register/check-in/dashboard, hệ thống có các màn hình vận hành để hiển thị hàng đợi và trạng thái slot.

## Waiting Screen

Frontend:

- `frontend/src/pages/WaitingScreen.tsx`: route presentation: unit Tabs/Carousel và responsive layout.
- `frontend/src/features/waiting-screen/hooks/useWaitingScreen.ts`: đọc public scope, tải board `GET /api/waiting-screen/board`, nhận `waiting_board_updated` và highlight xe vừa gọi; không sở hữu âm báo/overlay.
- `frontend/src/features/waiting-screen/components/bright/UnitPanel.tsx`: panel đơn vị gồm khung "Tình trạng vị trí" và "Đã check-in / Đang chờ".
- `components/dark/*` không còn được render (nợ kỹ thuật, chưa xoá).

Route:

- `/waiting-screen`
- Public read-only route, dùng `GlobalHeader` chung với các public route.
- Có thể truyền scope bằng query:
  - `?businessLocationId=<id>` để TV hiển thị một khu vực kinh doanh cụ thể.
  - `?unitConfigId=<id>` nếu muốn giới hạn vào một unit cụ thể.
- `SocketContext` lấy `businessLocationId` từ `PublicBusinessLocationContext` rồi join realtime room tương ứng. Khi public scope chưa được chọn, waiting screen không join room hoặc tải queue.
- Chọn khu vực qua tên khu vực trên GlobalHeader. Khi public scope đổi, SocketContext join lại room và các request `GET /api/brand`/`GET /api/waiting-screen/board` tự lấy dữ liệu theo location mới.

Backend/API:

- `GET /api/waiting-screen/board` (public, `publicReadLimiter`, bắt buộc `businessLocationId` hoặc `unitConfigId`; thiếu scope trả `400 MissingScope`). Backend: `backend/src/routes/waitingScreen.ts`, `backend/src/modules/waitingScreen/waitingBoardService.ts`.
- `GET /api/brand`
- `GET /api/units/public/business-locations`
- `GET /api/deliveries/queue` vẫn tồn tại cho app cũ; web waiting screen không còn dùng.

Realtime:

- Join waiting screen room qua `SocketContext`.
- Lắng nghe events:
  - `waiting_board_updated`: cả board, phát vào phòng `waiting-screen:{businessLocationId}`, gom 400 ms theo khu vực (`waitingBoardRealtime.ts`), kích hoạt từ `emitQueueUpdated()`/`emitSlotUpdated()`.
  - `delivery_called`: chỉ để highlight dòng của xe vừa gọi trong 14 giây.
  - `connect`: tải lại board sau khi kết nối lại.

Mục đích:

- TV/khu chờ hiển thị xe đang chờ, xe được gọi, thông tin ticket/slot.
- Mỗi panel đơn vị có hai khung, mỗi khung tách xe tải/xe máy:
  - **"Tình trạng vị trí"**: theo quy tắc R1 (`business-location-unit-zone-slot.md`), mỗi chỗ của mỗi slot là một dòng. Bảng có ba cột: Vị trí, Số thứ tự / Biển số xe và Trạng thái. Cột giữa hiển thị số thứ tự bỏ tiền tố đơn vị (ví dụ T016) ở dòng trên và biển số xe ở dòng dưới. Cột Trạng thái hiển thị một khung màu cho từng dòng, với tên trạng thái bằng chữ trắng căn giữa khung: Trống = `colorSuccess`, Đang gọi = `colorPrimary`, Đang nhận = `colorError`, Mượn slot = `gold`, Tạm ngưng = `colorTextQuaternary`. Chú giải màu nằm ngay dưới tên đơn vị. Không phân trang.
  - Xe đơn vị khác mượn chỗ (panel cho mượn) luôn tô Gold, không đổi màu theo trạng thái. Panel đi mượn có thêm dòng Gold ở cuối, cột vị trí ghi "tên slot · đơn vị cho mượn". Khi xe mượn rời đi, dòng thêm biến mất và chỗ ở bên cho mượn trở lại Trống.
  - **"Đã check-in / Đang chờ"**: chỉ hiện **10 xe đầu hàng chờ** cho mỗi loại xe (backend giới hạn), không phân trang; tiêu đề hiện tổng thật (`waitingTotal`).
- Màn hình hiển thị một đơn vị mỗi lần qua Ant Carousel. Ant Tabs luôn cho phép chọn trực tiếp đơn vị; tab dài có thể cuộn/vuốt ngang, không có nút "..." của Ant và không bị cắt chữ ở tab đầu (CSS `.waiting-unit-tabs` trong `frontend/src/index.css`: selector phải có `.ant-tabs .ant-tabs-nav` để thắng style của Ant; căn giữa danh sách ngắn bằng `margin-inline: auto`, không dùng `justify-content: center` vì sẽ đẩy tab đầu ra ngoài vùng cuộn được). Từ 1025px, Carousel có nút chuyển và tự sang đơn vị kế tiếp sau 60 giây; trong mỗi trạng thái hai loại xe nằm cạnh nhau và Card đơn vị cuộn dọc nội bộ. `flex-1 min-h-0` phải đặt qua `rootClassName` (wrapper `.ant-carousel`, là flex item thật của `<main>`), không đặt ở `className` (slider bên trong); nếu đặt sai, Carousel cao theo nội dung, `<main>` (`overflow: hidden`) cắt mất phần dưới và Card không cuộn được. Đến 1024px, người dùng có thể vuốt giữa các đơn vị và chọn xe tải hoặc xe máy riêng trong từng khung; nội dung cuộn dọc tự nhiên.
- Bộ đếm hiển thị và chuyển tự động dùng cùng một mốc thời gian; khi người dùng chọn tab hoặc carousel bắt đầu chuyển bằng nút/vuốt, mốc được đặt lại 60 giây. Tab được đồng bộ lúc bắt đầu chuyển, không dùng callback kết thúc của animation cũ để ghi đè lựa chọn mới.
- Waiting screen không phát chime hoặc chặn màn hình khi xe được gọi; event realtime chỉ làm mới board và highlight tạm thời dòng của xe vừa được gọi.
- Cảnh báo cá nhân là feature toàn cục độc lập: nếu thiết bị đã chọn theo dõi một chuyến, overlay/âm báo của đúng chuyến vẫn xuất hiện khi xem waiting screen. TV không chọn theo dõi chuyến chỉ xem bảng hàng chờ. Xem `track-pwa-push.md`.

Quy ước dữ liệu:

- `GET /api/brand?businessLocationId=...` trả brand của `BusinessLocation` và danh sách `UnitConfig` active trong location đó ở object `units`.
- `WaitingScreen` sinh tab/cột unit từ `brand.units`; nếu brand chưa có dữ liệu thì fallback từ `board.units`. Panel lấy dữ liệu theo đơn vị của board (đơn vị của xe), không theo đơn vị của slot.
- Số thứ tự (`ticketCode`) do backend format bằng `domain/displayTicketCode.ts`, cùng quy tắc với `frontend/src/lib/unitPresentation.ts`.
- Board dựng bằng 3 query cho cả khu vực (unit config, slot, delivery đang hoạt động) rồi ghép trong bộ nhớ.
- Frontend không dùng danh sách `EMART`/`THISKYHALL`/`TENANT` làm source of truth nữa. Nhãn, màu, icon và ticket prefix đi qua `frontend/src/lib/unitPresentation.ts`; dữ liệu thiếu metadata được fallback generic từ mã unit.
- `GET /api/deliveries/queue` khi có `businessLocationId` hoặc `unitConfigId` phải lọc bằng `DeliveryRegistration.unitConfigId` và slot thuộc `Zone -> UnitConfig`. Không fallback lỏng theo `receivingUnit` vì unit code có thể trùng giữa nhiều `BusinessLocation`.
- Public queue vẫn là read-only; payload không chứa secret cấu hình unit.

## Track

Frontend:

- `frontend/src/pages/Track.tsx`: route wrapper.
- `frontend/src/features/track/hooks/useTrackContent.ts`: đọc dữ liệu và state trình bày; cảnh báo cá nhân thuộc global `DriverNotificationsProvider`.

Route:

- `/track`
- `/track/:code`
- Public, dành cho tài xế/NCC theo dõi một lượt đăng ký cụ thể.

Backend/API:

- `GET /api/track/search?plate=...`
- `GET /api/track/:code`
- `POST /api/track/active-session`

Realtime:

- Client join room `track:<registrationCode>` qua socket event `track:join`.
- Backend emit `track_updated` khi delivery thay đổi trạng thái hoặc queue liên quan thay đổi.

Quy ước dữ liệu:

- `GET /api/track/:code` trả `unitConfig` của delivery và `assignedSlot.zone.unitConfig` nếu delivery đã được gọi vào slot.
- Frontend ưu tiên `delivery.unitConfig.displayName/shortName/icon/logoUrl/primaryColor` để hiển thị đơn vị nhận hàng. Nếu delivery legacy chưa có `unitConfigId`, UI fallback generic từ snapshot `receivingUnit`.
- Queue estimate trong `backend/src/services/trackRealtime.ts` dùng `delivery.unitConfigId` để tính vị trí chờ, tổng waiting, thời gian nhận hàng cấu hình và slot còn trống. Nếu delivery legacy chưa có `unitConfigId`, service mới fallback theo `receivingUnit`.
- Ticket code format bằng `UnitConfig.shortName/displayName` khi payload có metadata, sau đó mới fallback sang snapshot `receivingUnit + vehicleType + ticketNumber` để tương thích mã thẻ đã cấp.

## Dock Management

Frontend:

- `frontend/src/pages/DockManagement.tsx`: page layout gốc, compose thống kê, nhóm slot và legend.
- `frontend/src/features/docks/api.ts`: API helper cho slot list và đổi trạng thái slot.
- `frontend/src/features/docks/hooks/useDockManagement.ts`: query, quyền edit, realtime invalidation và status action.
- `frontend/src/features/docks/components/*`: stats grid, unit group, vehicle section và legend.
- `frontend/src/features/docks/utils.ts`: tính thống kê và group slot theo unit/vehicle.
- `frontend/src/components/DockCard.tsx`

Route:

- `/docks`
- Protected roles: `SUPERADMIN`, `ADMIN_LOC`, `ADMIN_OPE`.

Backend/API:

- `GET /api/slots`
- `GET /api/dashboard/dispatch`
- `PATCH /api/slots/:id/status`
- `POST /api/slots/:id/reconcile`
- `POST /api/slots/reconcile`

Realtime:

- Lắng nghe `slot_updated`, `queue_updated`, `delivery_called`, `delivery_completed`.

Mục đích:

- Theo dõi trạng thái slot.
- Chuyển slot sang `MAINTENANCE`/`RESERVED`.
- Reconcile trạng thái slot khi cần sửa lệch dữ liệu vận hành.
- Slot list được backend lọc theo `businessLocationId` và `operationUnits` của user hiện tại.
- Frontend group slot theo `slot.zone.unitConfig` động, không dùng danh sách unit hardcode. Nếu dữ liệu legacy thiếu metadata thì UI fallback về `assignedUnit`.
- `DockCard` dùng chung `unitPresentation.ts` để hiển thị unit trên từng slot card, thay vì giữ map label riêng trong component.

## Lưu Ý

- Waiting screen là read/public surface, cần giữ payload an toàn.
- Dock management là protected surface, không mở cho `CHECKIN`.
- Với `SUPERADMIN`, Dock Management dùng selected operational context trong Redis session giống các route vận hành khác.
- Nếu thêm location mới, các màn hình này cần truyền/resolve scope đúng `businessLocationId` hoặc `unitConfigId`.
