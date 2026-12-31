# Giới Hạn Request Và Bảo Vệ Public API

## Mục Tiêu

Hệ thống có một số endpoint public hoặc nhạy cảm cần hạn chế request để tránh brute force, spam đăng ký và làm quá tải server.

## Backend

File:

- `backend/src/middleware/rateLimit.ts`

Hàm:

- `rateLimit(options)`
- `authLoginLimiter`
- `publicWriteLimiter`
- `publicLookupLimiter`
- `publicReadLimiter`

## Endpoint Đang Được Gắn Limiter

| Nhóm | Route | Hạn mức |
|---|---|---|
| Redis theo thiết bị | POST deliveries/quick-verify | 20/phút, 10 mã sai định dạng hoặc không tìm thấy/10 phút/thiết bị, 200/phút/IP, tối đa 4 lời gọi đồng thời mỗi tích hợp PO hoặc Thi Công trên các replica, timeout 5 giây |
| Redis theo thiết bị | POST deliveries/register | 30/phút, 300/phút/IP |
| Redis xác minh SĐT | POST track/:code/verify-phone | 25/10 phút/thiết bị, 250/10 phút/IP và 5 lần sai/10 phút/thiết bị/chuyến |
| RAM theo IP và email | POST auth/login, auth/renew | 10/phút |
| RAM theo IP | POST push/subscribe, deliveries/manual-registration-code | 180/phút dùng chung |
| RAM theo IP | GET track/search, track/:code và POST track/active-session | 120/phút dùng chung |
| RAM theo IP | Bảng TV, cấu hình và danh sách địa điểm public, vehicle-availability, priority-vendors/suggestions | 240/phút dùng chung |

Các đường dẫn trong bảng dùng tiền tố `/api/`. Redis nhận diện thiết bị bằng cookie `dqm_public_device`. Khi Redis limiter không khả dụng, ba route xác minh/ghi có limiter Redis trả 503. Hạn mức IP sử dụng `req.ip`; cần đối chiếu IP proxy và lưu lượng thực tế khi triển khai. Bộ đếm thất bại SĐT cập nhật sau khi kiểm tra, các yêu cầu đồng thời vẫn chịu hạn mức tổng.

## Rate Limit Check-in Lookup

Files:

- `backend/src/services/rateLimitRedis.ts`: client node-redis riêng cho limiter (`disableOfflineQueue: true`, luôn reconnect, log một lần mỗi đợt mất kết nối và log `Redis rate limiter reconnected` khi có lại).
- `backend/src/middleware/checkInRateLimit.ts`: `checkInVolumeLimiter`, `checkInFailureGuard`, `trackCheckInFailures`, `sendTooManyRequests`.

Thứ tự trên route:

```text
authenticate -> enforceScope -> requireRole -> checkInVolumeLimiter -> checkInFailureGuard -> handler
```

Hạn mức (giá trị khởi đầu, cần chỉnh theo log thực tế):

| Limiter | Key Redis | Khóa đếm | Hạn mức |
| --- | --- | --- | --- |
| Lưu lượng theo user | `rl:checkin:user:{userId}` | `req.user.id` | 20 request / 60 giây |
| Lưu lượng theo location | `rl:checkin:location:{businessLocationId}` | `req.scope.businessLocationId` | 150 request / 60 giây |
| Tra cứu thất bại | `rl:checkin:fail:{userId}` | `req.user.id` | 10 lượt thất bại / 5 phút; lượt thất bại thứ 11 chặn user 5 phút |

Limiter tra cứu thất bại:

- `checkInFailureGuard` chỉ đọc bộ đếm (`get`). Nếu user đang bị chặn thì trả 429 ngay, không truy vấn DB.
- `trackCheckInFailures` trừ 1 điểm sau khi handler thất bại, chỉ với lỗi định dạng (`ZodError`, 400) và không tìm thấy (`404 NotFound`).
- Không tính: lỗi nghiệp vụ 400/409 (sai trạng thái, sai ngày, ngoài khung giờ, `RegistrationSuperseded`, thiếu cả hai trường), 401/403 và request thành công.
- Request vượt ngưỡng vẫn nhận response lỗi gốc (400/404); lệnh chặn áp dụng từ request kế tiếp.
- `get` và `consume` không atomic, các request đồng thời có thể lọt quá ngưỡng một chút. Chấp nhận được.

Khi bị chặn: HTTP 429, header `Retry-After` (giây), body cùng format `middleware/rateLimit.ts`:

```json
{ "error": "Too many requests", "message": "Bạn thao tác quá nhanh. Vui lòng thử lại sau.", "retryAfterSeconds": 42 }
```

Backend log `console.warn('[rate-limit] check-in blocked', { limiter, userId, role, businessLocationId, ip, retryAfterMs })`. Không ghi AuditLog cho mỗi 429. Backend chưa bật `trust proxy` nên `ip` là IP của proxy, chỉ dùng để tham khảo.

Khi Redis lỗi (fail-open):

- Limiter dùng `rejectIfRedisNotReady: true` và `insuranceLimiter` trong RAM, nên Redis mất kết nối thì đếm tạm trong RAM từng tiến trình. Chạy nhiều replica thì mỗi replica đếm riêng trong lúc đó.
- Nếu cả insurance limiter cũng lỗi, middleware log lỗi và cho request đi tiếp để không chặn quầy check-in.
- `authenticate` cũng phụ thuộc phiên Redis, nên trong lúc Redis sập request có xác thực vẫn có thể bị từ chối ở bước xác thực.

Gỡ chặn thủ công trong môi trường dev:

```bash
docker compose exec redis sh -c 'redis-cli -a "$REDIS_PASSWORD" --scan --pattern "rl:checkin:*"'
docker compose exec redis sh -c 'redis-cli -a "$REDIS_PASSWORD" del rl:checkin:fail:<userId>'
```

## Response Headers

Limiter có thể trả:

- `X-RateLimit-Limit`
- `X-RateLimit-Remaining`
- `X-RateLimit-Reset`
- `Retry-After`

Khi bị chặn:

- HTTP 429.

## Lưu Ý Scale

Limiter trong `middleware/rateLimit.ts` là in-memory single-instance. Nếu scale nhiều backend container, cần đổi sang Redis/shared store để đồng bộ hạn mức. Limiter check-in lookup đã dùng Redis.

## Bảo Mật Khác

- JWT middleware verify token, kiểm tra Redis session/profile và fallback DB khi cache miss. User bị deactivate/delete sẽ bị chặn sau khi cache/session được refresh hoặc revoke.
- Thông tin xác thực API bên thứ ba được quản lý trong cấu hình tích hợp riêng. Không dùng `include: { unitConfig: true }` ở bất kỳ response, socket payload hay audit `before/after` nào; luôn `select` các trường cần.
- Payload public của delivery đi qua allow-list trong `backend/src/domain/publicDeliveryView.ts` (`toPublicDelivery`, `toPublicQueue`). Áp dụng cho `GET /api/deliveries/queue` và dòng `lentSlotRows` bị giới hạn của dispatch. Socket `queue_updated`/`slot_updated` chỉ báo dữ liệu cần tải lại. Không trả `registrationCode` (chìa khoá `/track/:code`), tên/SĐT tài xế, NCC, PO, note ra kênh public. Thêm trường mới vào allow-list phải xét trường đó có an toàn khi công khai không.
- Device API không trả `deviceSecretHash`.
- Audit log không ghi password/secret/token.
- Trên trang tracking, tài xế chỉ dùng các endpoint public read/search/subscribe.
