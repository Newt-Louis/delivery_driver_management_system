# Nhật Ký Audit

## Mục Tiêu

Audit log ghi lại các thao tác quan trọng để truy vết sự cố vận hành, phân quyền và thay đổi cấu hình.

## Database

Model:

- `AuditLog`

Fields quan trọng:

- `actorType`: `USER`, `STAFF`, `DEVICE`, `SYSTEM`.
- `actorId`
- `actorLabel`
- `businessLocationId`
- `unitConfigId`
- `action`
- `targetType`
- `targetId`
- `before`
- `after`
- `metadata`
- `createdAt`

## Backend

File:

- `backend/src/services/auditLog.ts`
- `backend/src/routes/auditLogs.ts`

Hàm:

- `userActor(user)`
- `staffActor(staff)`
- `systemActor(label)`
- `recordAuditLog(input, client = prisma)`

API:

- `GET /api/audit-logs`
  - Role: `SUPERADMIN`, `ADMIN_LOC`.
  - Filter theo location, unit, action, target, actor, date.
  - Có phân trang cursor.

## Nơi Đã Ghi Audit

- Check-in delivery.
- Manual call.
- Auto assign.
- Start receiving.
- Complete.
- Cancel.
- Device CRUD.
- User/location staff CRUD/reset password/deactivate.
- Zone/slot/unit config/goods type/time window changes.

## Frontend

Tab **Nhật ký thao tác** ở `/histories` (`frontend/src/pages/Histories.tsx`) đọc `GET /api/histories/audit`.

- Nhãn tiếng Việt cho mã hành động và loại đối tượng nằm ở `frontend/src/features/histories/constants.ts` (`AUDIT_ACTION_LABEL`, `AUDIT_TARGET_LABEL`). Helper `auditActionLabel`, `auditTargetLabel`, `actorTypeLabel` ở `formatters.ts`.
- Bảng, hộp thoại chi tiết và bộ lọc không hiển thị mã thô. Hành động chưa có nhãn được dựng từ tiền tố đối tượng và động từ (`create`, `update`, `delete`, `deactivate`), nếu không dựng được thì hiện "Thao tác khác"; loại đối tượng chưa có nhãn hiện "Đối tượng khác".
- Khi backend ghi một `action` hoặc `targetType` mới, thêm nhãn tương ứng vào hai bảng trên.

## Nguyên Tắc Bảo Mật

- Không ghi password plaintext.
- Không ghi token.
- Không ghi device secret.
- Không ghi PIN.
- API key/secret cần được redact nếu đưa vào before/after.

## Lưu Ý

- `recordAuditLog` fail-safe: lỗi ghi audit không làm fail nghiệp vụ chính.
- Một số endpoint cũ cần tiếp tục soát actor cho đúng user thay vì system label.
