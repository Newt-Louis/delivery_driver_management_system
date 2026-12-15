# Kiểm kê loại hàng giao và phương án chuyển sang master data toàn hệ thống

> Bản kiểm kê lịch sử. Phương án master data động đã dừng. Nghiệp vụ hiện hành được mô tả trong [NCC Ưu tiên](priority-vendor.md).

Ngày rà soát 14/12/2026, trên working tree có HEAD `8d9334e`. Phần danh mục dưới đây là đề xuất để duyệt. Thay đổi đã thực hiện trong lượt này chỉ thuộc dashboard ngày hiện tại.

## Kết quả kiểm kê

**45 tệp** trong code, schema, migration và công cụ chứa ít nhất một trong bốn mã đầy đủ `FRESH_FOOD`, `GENERAL_GOODS`, `THI_CONG`, `AUTO_WAREHOUSE`. **6 tệp khác** ràng buộc trực tiếp với tập giá trị của enum qua validator hoặc ép kiểu SQL. Như vậy có **51 tệp** theo hai tiêu chí này. Từng tên tệp, vị trí và dấu hiệu đầu tiên xuất hiện trong phụ lục.

| Phạm vi | Viết tên ít nhất một mã | Validator/SQL phụ thuộc enum, ngoài cột trước |
|---|---:|---:|
| Frontend (gồm phần legacy) | 22 | 0 |
| Backend ứng dụng, tách riêng seeding | 7 | 5 |
| Prisma schema | 1 | 0 |
| Migration đã có | 3 | 1 |
| Seed, mô phỏng, test và công cụ | 12 | 0 |
| **Tổng** | **45** | **6** |

Có **4 tệp khác** chỉ dấu rõ phụ thuộc cột dành riêng từng loại như `freshFoodEnabled`, ngoài hai nhóm trên (gồm một migration cũ). Cộng cả các nơi tiêu thụ dữ liệu, trạng thái nghiệp vụ liên quan, fixture và cấu hình tích hợp, phạm vi tìm thấy là **152 tệp kỹ thuật**. Thêm **27 tài liệu**, trong đó 10 tài liệu viết trực tiếp ít nhất một mã. Phần phụ lục phân nhóm để người thực hiện biết tệp nào cần sửa, tệp nào cần kiểm tra tương thích. Ví dụ một màn hình dùng chung nhãn hàng, đoạn chú thích ở seed, migration cũ và một API đang vận hành có ý nghĩa khác nhau khi lập kế hoạch.

Cách tái lập số 45 từ thư mục gốc:

```bash
rg -l '\b(FRESH_FOOD|GENERAL_GOODS|THI_CONG|AUTO_WAREHOUSE)\b' backend frontend | sort
```

Đếm theo tệp duy nhất. Ví dụ `AUTO_WAREHOUSE_RECEIVING` là trạng thái nhận hàng nên riêng chuỗi này không tính vào số 45. Phạm vi rộng dùng các tệp Git quản lý và tệp mới không bị ignore đang hiện diện, gồm SQL, config, Markdown và phần văn bản trong DOCX. Loại trừ bản build, dependency, lockfile package, cấu hình/memory riêng của agent và chính báo cáo. Đã tra cứu cả type/validator, SQL, field, flags, labels, alias, thao tác mượn slot và chính sách cửa sổ check-in. Đây là số liệu của repo tại thời điểm rà soát; app PDA, client ngoài repo và hệ thống PO cần đối chiếu hợp đồng khi rollout.

## Hệ thống hiện tại

**Đã có dữ liệu trong PostgreSQL ở hai tầng.** Loại cơ sở là PostgreSQL/Prisma enum, đồng thời frontend có union bốn mã. Bảng `unit_goods_types` lưu tên, emoji, thứ tự, trạng thái và `baseType` vẫn thuộc enum. Từng bản ghi gắn với một `unitConfigId` có thể null, có unique theo đơn vị, base và tên. Seed tạo các bản sao theo đơn vị. Đơn giao luôn có `goodsType`; liên kết loại tùy chỉnh là tùy chọn. Vì vậy đổi tên một dòng trong bảng hiện tại không đổi được bộ loại cơ sở của các màn hình. [Schema](../backend/prisma/schema.prisma) · [Seed](../backend/prisma/seed.ts) · [Type frontend](../frontend/src/lib/types.ts)

**Quản trị hiện tại.** Superadmin có tab “Loại hàng” dạng danh sách chỉ đọc và API GET. Các handler GET/POST/PATCH/DELETE loại hàng theo đơn vị đang trả 403 vì tính năng tạm khóa, dù repository/service còn giữ CRUD. Form đăng ký thủ công cũng tạm ngưng tải danh mục tùy chỉnh. Dashboard đọc trực tiếp danh mục theo các đơn vị được phép, lọc qua `unitGoodsTypeId`; một lượt có enum hợp lệ vẫn có thể thiếu ID này. Khi triển khai global master phải chuyển cả nguồn ghi và nguồn đọc. [Routes đơn vị](../backend/src/routes/units.ts) · [Tab Superadmin](../frontend/src/features/superadmin/tabs/GoodsTypesTab.tsx) · [Đăng ký thủ công](../frontend/src/features/register-manual/hooks/useRegisterForm.ts) · [Dispatch](../backend/src/routes/dashboard.ts)

| Luồng | Ràng buộc đang dùng | Việc phải giữ khi thay enum |
|---|---|---|
| Đăng ký public, đăng ký thủ công, xác minh PO/Thi Công | API dùng Zod enum. Tích hợp PO ánh xạ `FRESH`, alias và giá trị mặc định. Luồng Thi Công còn có kiểu chứng từ `CONSTRUCTION`; giao diện public có trường hợp người dùng chọn loại hàng cho chứng từ này. Backend cấm người dùng tự gửi loại kho tự động. | Có ánh xạ từ dữ liệu đối tác sang ID nội bộ, quy tắc chọn tay, kiểm tra loại được phép ở server, đối chiếu token xác minh. Phân biệt loại chứng từ và loại hàng. |
| Đơn vị nhận hàng | Các cột `freshFoodEnabled`, `generalGoodsEnabled`, `thiCongEnabled`, `sundayFreshFoodOnly`. Hiện kho tự động dùng cờ tiếp nhận hàng thường khi kiểm tra cấu hình. | Quan hệ cấu hình tiếp nhận theo đơn vị và ID master; biểu diễn quy tắc Chủ nhật theo loại/thuộc tính. Tất cả đơn vị tham chiếu cùng một ID master. |
| Check-in và kho tự động | Kiểm tra vendor đang bật trong đúng đơn vị, phân loại lại khi check-in, lưu loại gốc và loại vận hành. Khung giờ dùng loại gốc, ưu tiên khung tùy chỉnh rồi fallback về loại cơ sở. Quyền override theo role. Đơn kho cũ có thể thiếu loại gốc. | Tách loại đăng ký, loại điều phối và cờ/quy trình kho tự động. Giữ lịch sử phân loại, giới hạn quyền, giao dịch check-in và hành vi cho bản ghi cũ thiếu dữ liệu. |
| Slot, auto-assign, mượn slot | Slot lưu hai mảng enum cho loại nhận và thứ tự. Danh sách trống dùng bộ mặc định trong `borrowPriority.ts`. Auto-assign lọc theo loại, thứ tự rồi FIFO và khóa PostgreSQL. API mượn slot kiểm tra lại lượt dưới khóa. Migration đã bỏ cột cũ `auto_warehouse_only`. | Bảng quan hệ slot–loại–thứ tự hoặc cấu trúc FK tương đương. Dùng chung phép tính thứ tự cho auto-assign và mượn slot. Giữ khóa, FIFO, sức chứa, loại xe và phân vùng đơn vị. Quy định rõ slot “nhận tất cả” có nhận ngay loại vừa thêm hay cần phê duyệt. |
| Dashboard, TV, theo dõi tài xế | Nhãn ngắn/dài, badge, legend, CSV; dashboard và TV có nhánh cảnh báo theo hàng bảo quản nhiệt độ với các ngưỡng theo màn hình. Một số mapping hiển thị khác tên cho cùng mã. | Lấy tên và metadata qua projection thích hợp cho từng màn hình; đưa tiêu chí cảnh báo vào chính sách. Giữ danh sách trường an toàn khi phát public/socket, đặc biệt dòng mượn slot chỉ đọc. |
| Lịch sử, báo cáo, phân tích | `DeliveryHistory`, `RegistrationHistory` ghi enum và ID tùy chỉnh. Report group theo `goodsType`; analytics dùng SQL GROUP BY và khóa thống kê; `ReceivingTimeConfig` có unique chứa đơn vị, loại xe và enum. Audit/event có metadata JSON. | Group theo ID ổn định, xác định tên hiện tại và tên tại thời điểm giao nhận, chuyển cả index/unique. Không diễn giải lại lịch sử dựa trên tên vừa sửa. |
| Seed, mô phỏng, API ngoài web | Seed và mô phỏng dựng tổ hợp loại cơ sở, vendor và test fixture; REST, TV, PDA, app có thể đang nhận mã cũ. | Seed global idempotent, chạy lại không nhân bản theo cơ sở. Có giai đoạn API đọc/ghi tương thích, test client cũ và xác định thời điểm ngừng mã cũ. |

Các điểm đối chiếu chính gồm [ánh xạ PO](../backend/src/modules/deliveries/quickRegistrationService.ts), [đăng ký](../backend/src/modules/deliveries/deliveryService.ts), [check-in](../backend/src/services/checkInDelivery.ts), [phân loại kho tự động](../backend/src/services/autoWarehousePolicy.ts), [khung giờ](../backend/src/services/deliveryWindowPolicy.ts), [thứ tự loại theo slot](../backend/src/services/borrowPriority.ts), [SQL điều phối](../backend/src/services/autoAssign.ts), [khóa khi gọi xe](../backend/src/services/manualCallDelivery.ts) và [truy vấn phân tích](../backend/src/modules/analytics/analyticsRepository.ts).

## Dữ liệu đã kiểm tra

Truy vấn tổng hợp, chỉ đọc, trên PostgreSQL local của dự án ngày 14/12/2026. Chưa kiểm tra UAT/production. `delivery_registrations` sau đây là toàn bộ dòng còn trong bảng vận hành, bao gồm nhiều trạng thái.

| Hạng mục local | Kết quả | Ý nghĩa cho migration |
|---|---:|---|
| Loại tùy chỉnh / đơn vị có loại | 18 / 6 | Có 3 nhóm cùng tên sau chuẩn hóa và cùng base xuất hiện ở nhiều đơn vị. Cần bảng ánh xạ nhiều ID đơn vị về một ID toàn hệ thống sau khi xác nhận ngữ nghĩa. |
| Loại tùy chỉnh thiếu unitConfigId | 0 | Schema vẫn cho phép null, phải kiểm tra riêng từng môi trường. |
| Dòng vận hành thiếu unitGoodsTypeId | 20 / 413 | Backfill từ enum; giữ loại gốc và loại hiệu lực riêng với chuyến kho tự động. |
| Dòng DeliveryHistory thiếu unitGoodsTypeId | 24 / 31 | Cần chiến lược backfill lịch sử độc lập với bảng vận hành. |
| Dòng RegistrationHistory thiếu unitGoodsTypeId | 8 / 8 | Việc chỉ đổi FK trong bảng đăng ký hiện hành sẽ bỏ sót nhật ký. |
| Dòng vận hành kho tự động thiếu loại gốc | 0 | Migration cũ chủ động để null nếu không thể suy ra. Trên môi trường khác cần giữ trạng thái chưa biết, không tự gán một loại tùy ý. |

## Thiết kế đề nghị

**Tính khả thi cao.** Không có đặc tính kỹ thuật nào buộc tên hàng, số loại hoặc ID loại hàng phải là enum. Phần cần thuật toán là chọn slot, xác minh chứng từ, xác định vendor, cảnh báo và chuyển trạng thái. SUPERADMIN có thể gán một loại mới vào các hành vi đã được hệ thống hỗ trợ bằng cấu hình. Tạo một hành vi hoàn toàn mới, ví dụ một bước duyệt chứng từ đặc thù, vẫn cần phát triển và kiểm thử hành vi đó.

- **Danh mục toàn hệ thống.** Bảng master có ID bất biến, mã tích hợp ổn định, tên hiển thị, thứ tự và trạng thái sử dụng. SUPERADMIN tạo/sửa/xóa qua API có kiểm tra role tại server và ghi audit. API public chỉ trả trường cần cho đăng ký. Đơn vị dùng cùng danh mục; chính sách tiếp nhận, khung giờ, slot và quyền xem chuyến vẫn theo khu vực/đơn vị.
- **Gán hành vi bằng dữ liệu.** Loại có thể chọn khi đăng ký, loại dành cho quy trình kho tự động, mức ưu tiên, cảnh báo chờ và ánh xạ chứng từ được mô hình hóa rõ. Ví dụ thêm “Hàng dễ vỡ” có thể dùng luồng tiêu chuẩn ngay sau khi cấu hình tiếp nhận và slot. Nếu yêu cầu ảnh kiểm tra trước khi nhận thì cần thêm bước nghiệp vụ tương ứng. Tránh biến bốn phép so sánh enum thành bốn phép so sánh tên hoặc ID cố định.
- **Quyền xóa và lịch sử.** Đề nghị SUPERADMIN được xóa hẳn loại chưa có tham chiếu. Với loại đã dùng, thao tác xóa đưa loại ra khỏi danh mục có thể chọn, giữ ID và snapshot cho hồ sơ cũ. Nếu còn xe đang chờ, slot/khung giờ đang tham chiếu hoặc loại là đích phân loại kho tự động, cần hoàn tất chuyến hoặc chuyển cấu hình sang loại thay thế trước khi dừng. Dùng giao dịch và FK để tránh phát sinh đăng ký mới trong lúc xóa. Nếu muốn xóa vật lý cả loại đã dùng, cần thiết kế lại snapshot và xác nhận tác động báo cáo trước.
- **Tên giống nhau và đổi tên.** Bảng đối chiếu lưu `oldUnitGoodsTypeId → masterId` và `legacy enum → masterId`. Duyệt các tên trùng nhưng khác quy trình; giữ mã cũ như alias tích hợp. Dashboard lọc theo masterId. Khi cùng một loại xuất hiện ở ba đơn vị, người dùng có thể lọc một lần trên tab Tất cả. Tab đơn vị đọc các loại master áp dụng cho đơn vị đó.
- **Ngày hiệu lực và cập nhật.** Thay đổi tên có thể áp dụng ngay cho danh mục; lịch sử giữ tên chụp tại thời điểm ghi. Với thay đổi chính sách điều phối, xác định áp dụng cho chuyến mới hay cho cả queue trước khi bật. Query/cache/socket phải làm mới sau khi lưu cấu hình, kể cả TV đang mở và các tiến trình backend khác.

Mô hình quan hệ để ước lượng công việc (tên bảng minh họa):

| Quan hệ | Mục đích |
|---|---|
| `GoodsCategory(id, code, displayName, active, sortOrder)` | Định danh thống nhất để UI, API và báo cáo cùng tham chiếu. |
| `UnitConfig × GoodsCategory` | Chính sách đơn vị tiếp nhận loại nào và điều kiện Chủ nhật nếu còn áp dụng. |
| `Slot × GoodsCategory(priority)` | Tập loại slot nhận và thứ tự xét; unique theo slot/loại. |
| `DeliveryTimeWindow(unitConfigId, goodsCategoryId)` và `ReceivingTimeConfig(unitConfigId, vehicleType, goodsCategoryId)` | Giữ khung giờ và số phút theo đơn vị với danh mục chung. |
| `DeliveryRegistration(registeredGoodsCategoryId, effectiveGoodsCategoryId)` | Loại ban đầu và loại thực tế dùng để điều phối. Lịch sử lưu các ID có bằng chứng, mã/tên snapshot và dữ liệu gốc có thể đối soát. |

## Trình tự triển khai đề nghị

1. **Chốt mapping và quy tắc xóa.** Chạy thống kê trên bản sao UAT/production, kiểm tra ID thiếu/mồ côi, trùng tên/base, chuyến kho tự động mất loại gốc, slot để trống danh sách nhận, mapping đối tác và client cũ. Chốt bộ ID chuẩn, cách áp dụng loại mới cho đơn vị/slot và người duyệt các ánh xạ chưa rõ.
2. **Thêm schema và backfill bằng migration mới.** Seed bốn loại tương thích ban đầu; thêm các FK song song cho vận hành, lịch sử, khung giờ, slot và thời gian nhận hàng. Chạy backfill lặp được, có nhật ký ngoại lệ. Đối chiếu tổng số chuyến theo ngày/khu vực, loại gốc/hiệu lực, thứ tự slot, khung giờ và thời gian đề xuất trước/sau. Giữ cột enum để có thể quay về cách đọc cũ.
3. **CRUD Superadmin và hợp đồng API.** Cho Superadmin quản lý danh mục; cập nhật API đọc theo business location/unit. Bản chuyển tiếp trả cả ID master, metadata và mã cũ khi biểu diễn được. Chỉ bật loại thứ năm cho đường vận hành sau khi các client ghi/đọc đã hiểu ID động. Giai đoạn còn cột enum bắt buộc phải xử lý giới hạn này trước khi cho dùng loại mới.
4. **Chuyển các đường ghi và điều phối.** Đăng ký public/thủ công, dữ liệu xác minh PO, check-in, phân loại lại vendor, chọn slot và mượn slot. Ghi song song khi còn ánh xạ cũ. So kết quả xếp hàng cũ/mới trên cùng dữ liệu trước khi chuyển nguồn quyết định. Kiểm tra chỉ mục mới và kế hoạch truy vấn dưới tải.
5. **Chuyển các bề mặt đọc và cấu hình.** Dashboard, check-in, docks, Backoffice, Superadmin, track, TV, in phiếu, CSV, báo cáo, lịch sử, phân tích, seeding và client ngoài repo. Áp dụng nhãn, quyền và projection theo API mới. Xác nhận tra lịch sử được sau đổi tên/ngừng sử dụng.
6. **Nghiệm thu và thu hồi phần cũ.** Test allow/deny cho SUPERADMIN và các role khác, hai location trùng mã unit, loại thứ năm không deploy lại, giao dịch xóa đồng thời với đăng ký, đổi vendor trước check-in, cửa sổ giờ/Chủ nhật, auto-assign/mượn slot đồng thời, realtime, báo cáo và replay seed. Đo sai lệch so với baseline. Khi các consumer đã chuyển và hết cửa sổ rollback, tạo migration riêng để bỏ enum/cột dư. Các migration đã áp dụng được giữ nguyên.

## Phụ lục kiểm kê từng tệp

Mỗi tệp chỉ xuất hiện một lần, theo nhóm dấu hiệu đầu tiên ở bảng dưới. Dòng dẫn chứng là vị trí một kết quả khớp, không phải toàn bộ các vị trí trong tệp. Với DOCX, đối chiếu theo đoạn văn.

### Có mã loại viết trực tiếp (45 tệp kỹ thuật)

| Tệp | Phạm vi | Dấu hiệu |
|---|---|---|
| [backend/src/helperFunction.ts](../backend/src/helperFunction.ts#L70) | Backend | `FRESH_FOOD` |
| [backend/src/modules/deliveries/deliveryService.ts](../backend/src/modules/deliveries/deliveryService.ts#L174) | Backend | `AUTO_WAREHOUSE` |
| [backend/src/modules/deliveries/quickRegistrationService.ts](../backend/src/modules/deliveries/quickRegistrationService.ts#L286) | Backend | `FRESH_FOOD` |
| [backend/src/modules/units/unitFormRequest.ts](../backend/src/modules/units/unitFormRequest.ts#L35) | Backend | `FRESH_FOOD` |
| [backend/src/routes/dashboard.ts](../backend/src/routes/dashboard.ts#L138) | Backend | `FRESH_FOOD` |
| [backend/src/services/autoWarehousePolicy.ts](../backend/src/services/autoWarehousePolicy.ts#L9) | Backend | `AUTO_WAREHOUSE` |
| [backend/src/services/borrowPriority.ts](../backend/src/services/borrowPriority.ts#L5) | Backend | `FRESH_FOOD` |
| [frontend/src/components/DockCard.tsx](../frontend/src/components/DockCard.tsx#L11) | Frontend | `FRESH_FOOD` |
| [frontend/src/components/GoodsBadge.tsx](../frontend/src/components/GoodsBadge.tsx#L4) | Frontend | `FRESH_FOOD` |
| [frontend/src/features/backoffice/components/SlotModal.tsx](../frontend/src/features/backoffice/components/SlotModal.tsx#L20) | Frontend | `FRESH_FOOD` |
| [frontend/src/features/backoffice/constants.ts](../frontend/src/features/backoffice/constants.ts#L24) | Frontend | `FRESH_FOOD` |
| [frontend/src/features/backoffice/slotGoods.ts](../frontend/src/features/backoffice/slotGoods.ts#L3) | Frontend | `FRESH_FOOD` |
| [frontend/src/features/backoffice/tabs/UnitsTab.tsx](../frontend/src/features/backoffice/tabs/UnitsTab.tsx#L32) | Frontend | `FRESH_FOOD` |
| [frontend/src/features/check-in/constants.ts](../frontend/src/features/check-in/constants.ts#L15) | Frontend | `FRESH_FOOD` |
| [frontend/src/features/dashboard/constants.ts](../frontend/src/features/dashboard/constants.ts#L15) | Frontend | `FRESH_FOOD` |
| [frontend/src/features/dashboard/utils.ts](../frontend/src/features/dashboard/utils.ts#L236) | Frontend | `FRESH_FOOD` |
| [frontend/src/features/driver-view/constants.ts](../frontend/src/features/driver-view/constants.ts#L12) | Frontend | `FRESH_FOOD` |
| [frontend/src/features/histories/constants.ts](../frontend/src/features/histories/constants.ts#L62) | Frontend | `FRESH_FOOD` |
| [frontend/src/features/receiving-times/constants.ts](../frontend/src/features/receiving-times/constants.ts#L7) | Frontend | `FRESH_FOOD` |
| [frontend/src/features/register-manual/constants.ts](../frontend/src/features/register-manual/constants.ts#L14) | Frontend | `FRESH_FOOD` |
| [frontend/src/features/register-manual/hooks/useRegisterForm.ts](../frontend/src/features/register-manual/hooks/useRegisterForm.ts#L107) | Frontend | `FRESH_FOOD` |
| [frontend/src/features/register-manual/steps/UnitGoodsVehicleStep.tsx](../frontend/src/features/register-manual/steps/UnitGoodsVehicleStep.tsx#L28) | Frontend | `FRESH_FOOD` |
| [frontend/src/features/reports/constants.ts](../frontend/src/features/reports/constants.ts#L4) | Frontend | `FRESH_FOOD` |
| [frontend/src/features/superadmin/tabs/ReceivingTimesTab.tsx](../frontend/src/features/superadmin/tabs/ReceivingTimesTab.tsx#L10) | Frontend | `FRESH_FOOD` |
| [frontend/src/features/track/constants.ts](../frontend/src/features/track/constants.ts#L14) | Frontend | `FRESH_FOOD` |
| [frontend/src/features/waiting-screen/components/dark/Cards.tsx](../frontend/src/features/waiting-screen/components/dark/Cards.tsx#L37) | Frontend | `FRESH_FOOD` |
| [frontend/src/features/waiting-screen/constants.ts](../frontend/src/features/waiting-screen/constants.ts#L2) | Frontend | `FRESH_FOOD` |
| [frontend/src/lib/types.ts](../frontend/src/lib/types.ts#L4) | Frontend | `FRESH_FOOD` |
| [frontend/src/pages/Register.tsx](../frontend/src/pages/Register.tsx#L49) | Frontend | `FRESH_FOOD` |
| [backend/prisma/migrations/20260615071847_init/migration.sql](../backend/prisma/migrations/20260615071847_init/migration.sql#L11) | Migration | `FRESH_FOOD` |
| [backend/prisma/migrations/20261104120000_unify_slot_goods_priority/migration.sql](../backend/prisma/migrations/20261104120000_unify_slot_goods_priority/migration.sql#L1) | Migration | `AUTO_WAREHOUSE` |
| [backend/prisma/migrations/20261105090000_delivery_original_goods_type/migration.sql](../backend/prisma/migrations/20261105090000_delivery_original_goods_type/migration.sql#L6) | Migration | `AUTO_WAREHOUSE` |
| [backend/prisma/schema.prisma](../backend/prisma/schema.prisma#L35) | Schema | `FRESH_FOOD` |
| [backend/load-test.yml](../backend/load-test.yml#L36) | Test / seed / công cụ | `GENERAL_GOODS` |
| [backend/prisma/seed.ts](../backend/prisma/seed.ts#L7) | Test / seed / công cụ | `FRESH_FOOD` |
| [backend/scripts/register-race.js](../backend/scripts/register-race.js#L25) | Test / seed / công cụ | `GENERAL_GOODS` |
| [backend/src/modules/seeding/deliveryRegisteredSeeding.ts](../backend/src/modules/seeding/deliveryRegisteredSeeding.ts#L40) | Test / seed / công cụ | `FRESH_FOOD` |
| [backend/src/modules/seeding/seedingData.ts](../backend/src/modules/seeding/seedingData.ts#L4) | Test / seed / công cụ | `AUTO_WAREHOUSE` |
| [backend/src/tests/autoWarehouseCheckIn.test.cjs](../backend/src/tests/autoWarehouseCheckIn.test.cjs#L10) | Test / seed / công cụ | `GENERAL_GOODS` |
| [backend/src/tests/autoWarehousePolicy.test.ts](../backend/src/tests/autoWarehousePolicy.test.ts#L7) | Test / seed / công cụ | `FRESH_FOOD` |
| [backend/src/tests/borrowableSlots.test.cjs](../backend/src/tests/borrowableSlots.test.cjs#L20) | Test / seed / công cụ | `GENERAL_GOODS` |
| [backend/src/tests/concurrency.test.ts](../backend/src/tests/concurrency.test.ts#L219) | Test / seed / công cụ | `GENERAL_GOODS` |
| [backend/src/tests/registrationSupersede.test.cjs](../backend/src/tests/registrationSupersede.test.cjs#L56) | Test / seed / công cụ | `GENERAL_GOODS` |
| [backend/src/tests/vehicleTypes.test.ts](../backend/src/tests/vehicleTypes.test.ts#L8) | Test / seed / công cụ | `GENERAL_GOODS` |
| [frontend/src/features/seeding/types.ts](../frontend/src/features/seeding/types.ts#L16) | Test / seed / công cụ | `FRESH_FOOD` |

### Validator hoặc SQL phụ thuộc enum (6 tệp kỹ thuật)

| Tệp | Phạm vi | Dấu hiệu |
|---|---|---|
| [backend/src/modules/deliveries/deliveryFormRequest.ts](../backend/src/modules/deliveries/deliveryFormRequest.ts#L15) | Backend | `nativeEnum(GoodsType` |
| [backend/src/modules/history/historyFormRequest.ts](../backend/src/modules/history/historyFormRequest.ts#L92) | Backend | `Object.values(GoodsType)` |
| [backend/src/modules/slots/slotFormRequest.ts](../backend/src/modules/slots/slotFormRequest.ts#L12) | Backend | `nativeEnum(GoodsType` |
| [backend/src/modules/superadmin/superadminFormRequest.ts](../backend/src/modules/superadmin/superadminFormRequest.ts#L143) | Backend | `nativeEnum(GoodsType` |
| [backend/src/services/autoAssign.ts](../backend/src/services/autoAssign.ts#L44) | Backend | `::"GoodsType"` |
| [backend/prisma/migrations/20260810090000_add_auto_cancel_and_goods_priority/migration.sql](../backend/prisma/migrations/20260810090000_add_auto_cancel_and_goods_priority/migration.sql#L6) | Migration | `::"GoodsType"` |

### Cột/cờ riêng từng loại (4 tệp kỹ thuật)

| Tệp | Phạm vi | Dấu hiệu |
|---|---|---|
| [backend/src/modules/units/unitRepository.ts](../backend/src/modules/units/unitRepository.ts#L14) | Backend | `freshFoodEnabled` |
| [backend/src/modules/units/unitService.ts](../backend/src/modules/units/unitService.ts#L31) | Backend | `freshFoodEnabled` |
| [frontend/src/features/superadmin/tabs/UnitConfigsTab.tsx](../frontend/src/features/superadmin/tabs/UnitConfigsTab.tsx#L24) | Frontend | `freshFoodEnabled` |
| [backend/prisma/migrations/20260615104809_add_new_database_for_feature_auto_ware_house_vendor/migration.sql](../backend/prisma/migrations/20260615104809_add_new_database_for_feature_auto_ware_house_vendor/migration.sql#L8) | Migration | `auto_warehouse_only` |

### Tham chiếu kiểu GoodsType (8 tệp kỹ thuật)

| Tệp | Phạm vi | Dấu hiệu |
|---|---|---|
| [backend/src/modules/deliveries/deliveryRepository.ts](../backend/src/modules/deliveries/deliveryRepository.ts#L2) | Backend | `GoodsType` |
| [backend/src/routes/units.ts](../backend/src/routes/units.ts#L65) | Backend | `GoodsType` |
| [backend/src/services/deliveryWindowPolicy.ts](../backend/src/services/deliveryWindowPolicy.ts#L1) | Backend | `GoodsType` |
| [frontend/src/features/histories/types.ts](../frontend/src/features/histories/types.ts#L1) | Frontend | `GoodsType` |
| [frontend/src/features/register-manual/api.ts](../frontend/src/features/register-manual/api.ts#L3) | Frontend | `GoodsType` |
| [frontend/src/features/register-manual/types.ts](../frontend/src/features/register-manual/types.ts#L1) | Frontend | `GoodsType` |
| [backend/prisma/migrations/20260707090000_add_delivery_history_scheduler/migration.sql](../backend/prisma/migrations/20260707090000_add_delivery_history_scheduler/migration.sql#L57) | Migration | `GoodsType` |
| [backend/prisma/migrations/20261116083927_add_registration_history/migration.sql](../backend/prisma/migrations/20261116083927_add_registration_history/migration.sql#L25) | Migration | `GoodsType` |

### Cờ, cảnh báo hoặc trạng thái nghiệp vụ liên quan (26 tệp kỹ thuật)

| Tệp | Phạm vi | Dấu hiệu |
|---|---|---|
| [backend/src/modules/history/archiveService.ts](../backend/src/modules/history/archiveService.ts#L131) | Backend | `autoWarehouse` |
| [backend/src/modules/registrationHistory/registrationHistoryRepository.ts](../backend/src/modules/registrationHistory/registrationHistoryRepository.ts#L24) | Backend | `autoWarehouse` |
| [backend/src/modules/scheduler/deliveryJobs.ts](../backend/src/modules/scheduler/deliveryJobs.ts#L63) | Backend | `AUTO_WAREHOUSE_RECEIVING` |
| [backend/src/modules/slots/slotRepository.ts](../backend/src/modules/slots/slotRepository.ts#L42) | Backend | `AUTO_WAREHOUSE_RECEIVING` |
| [backend/src/modules/waitingScreen/waitingBoardService.ts](../backend/src/modules/waitingScreen/waitingBoardService.ts#L19) | Backend | `AUTO_WAREHOUSE_RECEIVING` |
| [backend/src/routes/histories.ts](../backend/src/routes/histories.ts#L76) | Backend | `autoWarehouse` |
| [backend/src/routes/track.ts](../backend/src/routes/track.ts#L117) | Backend | `AUTO_WAREHOUSE_RECEIVING` |
| [backend/src/services/checkInDelivery.ts](../backend/src/services/checkInDelivery.ts#L97) | Backend | `autoWarehouse` |
| [backend/src/services/deliveryLifecycle.ts](../backend/src/services/deliveryLifecycle.ts#L10) | Backend | `AUTO_WAREHOUSE_RECEIVING` |
| [backend/src/services/slotState.ts](../backend/src/services/slotState.ts#L7) | Backend | `AUTO_WAREHOUSE_RECEIVING` |
| [backend/src/services/trackRealtime.ts](../backend/src/services/trackRealtime.ts#L28) | Backend | `autoWarehouse` |
| [frontend/src/components/StatusBadge.tsx](../frontend/src/components/StatusBadge.tsx#L9) | Frontend | `AUTO_WAREHOUSE_RECEIVING` |
| [frontend/src/features/dashboard/components/AllTabOverview.tsx](../frontend/src/features/dashboard/components/AllTabOverview.tsx#L49) | Frontend | `urgentFreshFood` |
| [frontend/src/features/dashboard/components/DashboardAlerts.tsx](../frontend/src/features/dashboard/components/DashboardAlerts.tsx#L5) | Frontend | `urgentFreshFood` |
| [frontend/src/features/dashboard/components/KpiSummary.tsx](../frontend/src/features/dashboard/components/KpiSummary.tsx#L5) | Frontend | `freshFoodWaiting` |
| [frontend/src/features/dashboard/components/QueueTable.tsx](../frontend/src/features/dashboard/components/QueueTable.tsx#L74) | Frontend | `AUTO_WAREHOUSE_RECEIVING` |
| [frontend/src/features/driver-notifications/model.ts](../frontend/src/features/driver-notifications/model.ts#L95) | Frontend | `AUTO_WAREHOUSE_RECEIVING` |
| [frontend/src/features/driver-view/components/DriverDeliveryCard.tsx](../frontend/src/features/driver-view/components/DriverDeliveryCard.tsx#L20) | Frontend | `AUTO_WAREHOUSE_RECEIVING` |
| [frontend/src/features/driver-view/utils.ts](../frontend/src/features/driver-view/utils.ts#L62) | Frontend | `AUTO_WAREHOUSE_RECEIVING` |
| [frontend/src/features/track/components/JourneyTimeline.tsx](../frontend/src/features/track/components/JourneyTimeline.tsx#L13) | Frontend | `AUTO_WAREHOUSE_RECEIVING` |
| [frontend/src/features/track/components/StatusCard.tsx](../frontend/src/features/track/components/StatusCard.tsx#L14) | Frontend | `AUTO_WAREHOUSE_RECEIVING` |
| [frontend/src/features/track/types.ts](../frontend/src/features/track/types.ts#L41) | Frontend | `autoWarehouse` |
| [frontend/src/features/waiting-screen/components/dark/UnitPanel.tsx](../frontend/src/features/waiting-screen/components/dark/UnitPanel.tsx#L18) | Frontend | `AUTO_WAREHOUSE_RECEIVING` |
| [backend/prisma/migrations/20260702093000_add_active_vehicle_plate_unique_index/migration.sql](../backend/prisma/migrations/20260702093000_add_active_vehicle_plate_unique_index/migration.sql#L3) | Migration | `AUTO_WAREHOUSE_RECEIVING` |
| [backend/processor.js](../backend/processor.js#L4) | Test / seed / công cụ | `AUTO_WAREHOUSE_RECEIVING` |
| [backend/src/tests/receivingRole.test.cjs](../backend/src/tests/receivingRole.test.cjs#L74) | Test / seed / công cụ | `AUTO_WAREHOUSE_RECEIVING` |

### Consumer, hợp đồng, hiển thị hoặc kiểm thử liên quan (63 tệp kỹ thuật)

| Tệp | Phạm vi | Dấu hiệu |
|---|---|---|
| [backend/src/domain/publicDeliveryView.ts](../backend/src/domain/publicDeliveryView.ts#L54) | Backend | `goodsType` |
| [backend/src/modules/analytics/analyticsRepository.ts](../backend/src/modules/analytics/analyticsRepository.ts#L28) | Backend | `goodsType` |
| [backend/src/modules/analytics/analyticsService.ts](../backend/src/modules/analytics/analyticsService.ts#L19) | Backend | `goodsType` |
| [backend/src/modules/analytics/analyticsTypes.ts](../backend/src/modules/analytics/analyticsTypes.ts#L7) | Backend | `goodsType` |
| [backend/src/modules/deliveries/externalVerificationError.ts](../backend/src/modules/deliveries/externalVerificationError.ts#L3) | Backend | `CONSTRUCTION` |
| [backend/src/modules/deliveries/quickRegistrationPolicy.ts](../backend/src/modules/deliveries/quickRegistrationPolicy.ts#L4) | Backend | `Construction` |
| [backend/src/modules/reports/reportRepository.ts](../backend/src/modules/reports/reportRepository.ts#L125) | Backend | `goodsType` |
| [backend/src/modules/reports/reportService.ts](../backend/src/modules/reports/reportService.ts#L33) | Backend | `byGoods` |
| [backend/src/modules/reports/reportTypes.ts](../backend/src/modules/reports/reportTypes.ts#L41) | Backend | `byGoods` |
| [backend/src/modules/superadmin/apiConfigUpdate.ts](../backend/src/modules/superadmin/apiConfigUpdate.ts#L8) | Backend | `thi_cong_verify` |
| [backend/src/modules/superadmin/superadminService.ts](../backend/src/modules/superadmin/superadminService.ts#L19) | Backend | `AutoWarehouse` |
| [backend/src/routes/awVendors.ts](../backend/src/routes/awVendors.ts#L68) | Backend | `autoWarehouse` |
| [backend/src/routes/superadmin.ts](../backend/src/routes/superadmin.ts#L77) | Backend | `goods-types` |
| [backend/src/services/manualCallDelivery.ts](../backend/src/services/manualCallDelivery.ts#L1) | Backend | `isBorrowTurn` |
| [frontend/src/features/backoffice/tabs/AWVendorTab.tsx](../frontend/src/features/backoffice/tabs/AWVendorTab.tsx#L33) | Frontend | `AutoWarehouse` |
| [frontend/src/features/backoffice/tabs/SlotsTab.tsx](../frontend/src/features/backoffice/tabs/SlotsTab.tsx#L7) | Frontend | `GOODS_` |
| [frontend/src/features/check-in/components/CheckInResultCard.tsx](../frontend/src/features/check-in/components/CheckInResultCard.tsx#L3) | Frontend | `GOODS_` |
| [frontend/src/features/check-in/components/WaitingListCard.tsx](../frontend/src/features/check-in/components/WaitingListCard.tsx#L3) | Frontend | `GOODS_` |
| [frontend/src/features/check-in/utils.ts](../frontend/src/features/check-in/utils.ts#L3) | Frontend | `GOODS_` |
| [frontend/src/features/dashboard/components/AllTabView.tsx](../frontend/src/features/dashboard/components/AllTabView.tsx#L10) | Frontend | `goods` |
| [frontend/src/features/dashboard/components/CallModal.tsx](../frontend/src/features/dashboard/components/CallModal.tsx#L7) | Frontend | `GOODS_` |
| [frontend/src/features/dashboard/components/DeliveryDetailPanel.tsx](../frontend/src/features/dashboard/components/DeliveryDetailPanel.tsx#L5) | Frontend | `GOODS_` |
| [frontend/src/features/dashboard/components/FilterBar.tsx](../frontend/src/features/dashboard/components/FilterBar.tsx#L5) | Frontend | `Goods` |
| [frontend/src/features/dashboard/components/UnitTabView.tsx](../frontend/src/features/dashboard/components/UnitTabView.tsx#L34) | Frontend | `goods` |
| [frontend/src/features/dashboard/components/UpcomingSection.tsx](../frontend/src/features/dashboard/components/UpcomingSection.tsx#L5) | Frontend | `GOODS_` |
| [frontend/src/features/dashboard/hooks/useDashboard.ts](../frontend/src/features/dashboard/hooks/useDashboard.ts#L145) | Frontend | `isBorrowTurn` |
| [frontend/src/features/driver-view/components/QueueContext.tsx](../frontend/src/features/driver-view/components/QueueContext.tsx#L3) | Frontend | `GOODS_` |
| [frontend/src/features/histories/api.ts](../frontend/src/features/histories/api.ts#L14) | Frontend | `goodsType` |
| [frontend/src/features/histories/components/DeliveryTable.tsx](../frontend/src/features/histories/components/DeliveryTable.tsx#L3) | Frontend | `GOODS_` |
| [frontend/src/features/histories/components/RegistrationTable.tsx](../frontend/src/features/histories/components/RegistrationTable.tsx#L3) | Frontend | `GOODS_` |
| [frontend/src/features/histories/hooks/useDeliveryHistory.ts](../frontend/src/features/histories/hooks/useDeliveryHistory.ts#L10) | Frontend | `goodsType` |
| [frontend/src/features/receiving-times/components/ReceivingTimesGroupTable.tsx](../frontend/src/features/receiving-times/components/ReceivingTimesGroupTable.tsx#L4) | Frontend | `GOODS_` |
| [frontend/src/features/receiving-times/components/ReceivingTimesInfo.tsx](../frontend/src/features/receiving-times/components/ReceivingTimesInfo.tsx#L2) | Frontend | `loại hàng` |
| [frontend/src/features/receiving-times/utils.ts](../frontend/src/features/receiving-times/utils.ts#L3) | Frontend | `GOODS_` |
| [frontend/src/features/register-manual/components/SuccessScreen.tsx](../frontend/src/features/register-manual/components/SuccessScreen.tsx#L7) | Frontend | `GOODS_` |
| [frontend/src/features/register-manual/quickVerifyErrors.ts](../frontend/src/features/register-manual/quickVerifyErrors.ts#L5) | Frontend | `Construction` |
| [frontend/src/features/register-manual/steps/ReviewSubmitStep.tsx](../frontend/src/features/register-manual/steps/ReviewSubmitStep.tsx#L5) | Frontend | `GOODS_` |
| [frontend/src/features/register-manual/steps/ScheduleStep.tsx](../frontend/src/features/register-manual/steps/ScheduleStep.tsx#L83) | Frontend | `hàng bảo quản nhiệt độ` |
| [frontend/src/features/reports/tabs/BreakdownTab.tsx](../frontend/src/features/reports/tabs/BreakdownTab.tsx#L6) | Frontend | `GOODS_` |
| [frontend/src/features/reports/types.ts](../frontend/src/features/reports/types.ts#L12) | Frontend | `byGoods` |
| [frontend/src/features/superadmin/api.ts](../frontend/src/features/superadmin/api.ts#L7) | Frontend | `AutoWarehouse` |
| [frontend/src/features/superadmin/tabs/ApiConfigsTab.tsx](../frontend/src/features/superadmin/tabs/ApiConfigsTab.tsx#L34) | Frontend | `thi_cong_verify` |
| [frontend/src/features/superadmin/tabs/AwVendorsTab.tsx](../frontend/src/features/superadmin/tabs/AwVendorsTab.tsx#L4) | Frontend | `AutoWarehouse` |
| [frontend/src/features/superadmin/tabs/GoodsTypesTab.tsx](../frontend/src/features/superadmin/tabs/GoodsTypesTab.tsx#L1) | Frontend | `GoodsType` |
| [frontend/src/features/superadmin/tabs/TimeWindowsTab.tsx](../frontend/src/features/superadmin/tabs/TimeWindowsTab.tsx#L4) | Frontend | `GoodsType` |
| [frontend/src/features/superadmin/types.ts](../frontend/src/features/superadmin/types.ts#L1) | Frontend | `AutoWarehouse` |
| [frontend/src/features/track/components/DeliveryInfoCard.tsx](../frontend/src/features/track/components/DeliveryInfoCard.tsx#L2) | Frontend | `GOODS_` |
| [frontend/src/features/waiting-screen/components/GoodsLegend.tsx](../frontend/src/features/waiting-screen/components/GoodsLegend.tsx#L1) | Frontend | `GOODS_` |
| [frontend/src/features/waiting-screen/types.ts](../frontend/src/features/waiting-screen/types.ts#L67) | Frontend | `goodsType` |
| [frontend/src/pages/Histories.tsx](../frontend/src/pages/Histories.tsx#L9) | Frontend | `GOODS_` |
| [frontend/src/pages/RegisterManual.tsx](../frontend/src/pages/RegisterManual.tsx#L12) | Frontend | `Goods` |
| [frontend/src/pages/Superadmin.tsx](../frontend/src/pages/Superadmin.tsx#L10) | Frontend | `GoodsTypes` |
| [backend/prisma/migrations/20260617104409_add_new_columns_showtime_unit_config/migration.sql](../backend/prisma/migrations/20260617104409_add_new_columns_showtime_unit_config/migration.sql#L4) | Migration | `goods` |
| [backend/prisma/migrations/20260619081559_remove_unit_config_time_cols/migration.sql](../backend/prisma/migrations/20260619081559_remove_unit_config_time_cols/migration.sql#L6) | Migration | `goods` |
| [backend/prisma/migrations/20260803090000_dynamic_units_permission_scope/migration.sql](../backend/prisma/migrations/20260803090000_dynamic_units_permission_scope/migration.sql#L14) | Migration | `goods_types` |
| [backend/src/tests/apiConfigUpdate.test.ts](../backend/src/tests/apiConfigUpdate.test.ts#L12) | Test / seed / công cụ | `thi_cong_verify` |
| [backend/src/tests/awVendorEdit.test.cjs](../backend/src/tests/awVendorEdit.test.cjs#L13) | Test / seed / công cụ | `autoWarehouse` |
| [backend/src/tests/deliveryWindowPolicy.test.ts](../backend/src/tests/deliveryWindowPolicy.test.ts#L8) | Test / seed / công cụ | `deliveryWindowPolicy` |
| [backend/src/tests/externalVerificationError.test.ts](../backend/src/tests/externalVerificationError.test.ts#L12) | Test / seed / công cụ | `CONSTRUCTION` |
| [backend/src/tests/quickLocationIntegration.test.cjs](../backend/src/tests/quickLocationIntegration.test.cjs#L5) | Test / seed / công cụ | `construction` |
| [backend/src/tests/quickRegistrationPolicy.test.ts](../backend/src/tests/quickRegistrationPolicy.test.ts#L3) | Test / seed / công cụ | `Construction` |
| [frontend/scripts/test-quick-verify-errors.mjs](../frontend/scripts/test-quick-verify-errors.mjs#L6) | Test / seed / công cụ | `Construction` |
| [frontend/src/features/seeding/constants.ts](../frontend/src/features/seeding/constants.ts#L13) | Test / seed / công cụ | `loại hàng` |

### Tài liệu liên quan

- [README.md](../README.md) — có mã loại viết trực tiếp.
- [REPORT.md](../REPORT.md) — có mã loại viết trực tiếp.
- [docs/README.md](../docs/README.md) — consumer, hợp đồng, hiển thị hoặc kiểm thử liên quan.
- [docs/api/CHANGELOG.md](../docs/api/CHANGELOG.md) — có mã loại viết trực tiếp.
- [docs/api/README.md](../docs/api/README.md) — có mã loại viết trực tiếp.
- [docs/api/operations.md](../docs/api/operations.md) — cờ, cảnh báo hoặc trạng thái nghiệp vụ liên quan.
- [docs/api/public.md](../docs/api/public.md) — có mã loại viết trực tiếp.
- [docs/app-config-advanced-auth.md](../docs/app-config-advanced-auth.md) — consumer, hợp đồng, hiển thị hoặc kiểm thử liên quan.
- [docs/audit-log.md](../docs/audit-log.md) — consumer, hợp đồng, hiển thị hoặc kiểm thử liên quan.
- [docs/auto-assign.md](../docs/auto-assign.md) — có mã loại viết trực tiếp.
- [docs/auto-warehouse.md](../docs/auto-warehouse.md) — có mã loại viết trực tiếp.
- [docs/backoffice-configuration.md](../docs/backoffice-configuration.md) — consumer, hợp đồng, hiển thị hoặc kiểm thử liên quan.
- [docs/business-location-unit-zone-slot.md](../docs/business-location-unit-zone-slot.md) — cột/cờ riêng từng loại.
- [docs/check-in-flow.md](../docs/check-in-flow.md) — consumer, hợp đồng, hiển thị hoặc kiểm thử liên quan.
- [docs/delivery-history-scheduler.md](../docs/delivery-history-scheduler.md) — cờ, cảnh báo hoặc trạng thái nghiệp vụ liên quan.
- [docs/driver-registration.md](../docs/driver-registration.md) — có mã loại viết trực tiếp.
- [docs/multi-unit-permissions.md](../docs/multi-unit-permissions.md) — consumer, hợp đồng, hiển thị hoặc kiểm thử liên quan.
- [docs/receiving-dashboard-lifecycle.md](../docs/receiving-dashboard-lifecycle.md) — cờ, cảnh báo hoặc trạng thái nghiệp vụ liên quan.
- [docs/reports-analytics.md](../docs/reports-analytics.md) — consumer, hợp đồng, hiển thị hoặc kiểm thử liên quan.
- [docs/seed-and-data-bootstrap.md](../docs/seed-and-data-bootstrap.md) — consumer, hợp đồng, hiển thị hoặc kiểm thử liên quan.
- [docs/simulation-seeding.md](../docs/simulation-seeding.md) — có mã loại viết trực tiếp.
- [docs/testing-load-concurrency.md](../docs/testing-load-concurrency.md) — có mã loại viết trực tiếp.
- [docs/timezone-expire.md](../docs/timezone-expire.md) — cờ, cảnh báo hoặc trạng thái nghiệp vụ liên quan.
- [docs/track-pwa-push.md](../docs/track-pwa-push.md) — cờ, cảnh báo hoặc trạng thái nghiệp vụ liên quan.
- [docs/ui-redesign/design-system.md](../docs/ui-redesign/design-system.md) — consumer, hợp đồng, hiển thị hoặc kiểm thử liên quan.
- [docs/ui-redesign/page-ledger.md](../docs/ui-redesign/page-ledger.md) — consumer, hợp đồng, hiển thị hoặc kiểm thử liên quan.
- [docs/user-manual/HDSD_He_thong_dieu_phoi_nhan_hang_uat-v5.2.1.docx](../docs/user-manual/HDSD_He_thong_dieu_phoi_nhan_hang_uat-v5.2.1.docx) — cờ, cảnh báo hoặc trạng thái nghiệp vụ liên quan.
