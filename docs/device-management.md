# Quản Lý Thiết Bị

## Mục Tiêu

`Device` là registry thiết bị thuộc một `BusinessLocation`. Quản trị viên đăng ký, cập nhật và ngừng sử dụng thiết bị trong phạm vi được cấp.

## Database

Model:

- `Device`
  - `code`
  - `name`
  - `businessLocationId`
  - `deviceType`: `FIXED_DEVICE`, `PDA`, `TABLET`, `TV`
  - `deviceSecretHash`
  - `isActive`
  - `lastSeenAt`

## Backend

File:

- `backend/src/routes/devices.ts`: controller mỏng cho endpoint thiết bị.
- `backend/src/modules/devices/deviceFormRequest.ts`: validate payload thiết bị bằng Zod.
- `backend/src/modules/devices/deviceRepository.ts`: query thiết bị với `DEVICE_SAFE_SELECT`, không select `deviceSecretHash`.
- `backend/src/modules/devices/deviceService.ts`: rule tạo/sửa/deactivate thiết bị, hash secret bằng bcrypt và audit.

API:

- `GET /api/devices`
- `POST /api/devices`
- `PATCH /api/devices/:id`
- `DELETE /api/devices/:id`

Quyền:

- `SUPERADMIN`: `/api/devices` quản lý trong selected operational context; quản lý thiết bị toàn hệ thống dùng route riêng dưới `/api/superadmin/devices`.
- `ADMIN_LOC`: chỉ được quản lý thiết bị trong `businessLocationId` của chính tài khoản.

Nguyên tắc bảo mật:

- Không bao giờ trả `deviceSecretHash` ra API response.
- Khi tạo/cập nhật secret, backend hash bằng bcrypt.

## Frontend

- Tab `Thiết bị` trong `/backoffice`: `frontend/src/features/backoffice/tabs/DevicesTab.tsx`, API helper trong `frontend/src/features/backoffice/api.ts`.
- Hiển thị cho `ADMIN_LOC` và `SUPERADMIN` (sau khi chọn khu vực vận hành), dùng `/api/devices`; không có ô chọn location, thiết bị mới luôn thuộc `businessLocationId` của tài khoản.
