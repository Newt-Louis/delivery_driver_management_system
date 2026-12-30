import { RequestHandler, Response } from 'express';
import { RateLimiterMemory, RateLimiterRedis, RateLimiterRes} from "rate-limiter-flexible";
import { getRateLimitRedis } from "../services/rateLimitRedis";

// Giá trị khởi đầu. Trung biình 400-500 lượt/ngày/location xấp xỉ 1 lượt/phút;
// Chưa có số liệu giờ cao điểm nên cần đo log thật rồi chỉnh lại.
const USER_POINTS = 20;
const USER_DURATION_SECONDS = 60;
const LOCATION_POINTS = 150;
const LOCATION_DURATION_SECONDS = 60;

type LimiterConfig = {
    keyPrefix: string;
    points: number;
    duration: number;
    blockDuration?: number;
}

function createLimiter(config: LimiterConfig): RateLimiterRedis {
    return new RateLimiterRedis({
        ...config,
        storeClient: getRateLimitRedis(),
        useRedisPackage: true,
        // Redis chưa sẵn sàng thì chuyển ngay sang insuranceLimiter, không chờ.
        rejectIfRedisNotReady: true,
        // Đếm trong RAM của tiến trình khi Redis lỗi. Nếu chạy nhiều replica,
        // mỗi replica đếm riêng trong lúc Redis sập.
        insuranceLimiter: new RateLimiterMemory(config),
    });
}

type CheckInLimiters = {
    user: RateLimiterRedis;
    location: RateLimiterRedis;
}

let limiters: CheckInLimiters | null = null;

// Tạo lazy để import file này không tự mở kết nối Redis (ví dụ khi chạy test).
function getCheckInLimiters(): CheckInLimiters {
    if (!limiters) {
        limiters = {
            user: createLimiter({
                keyPrefix: 'rl:checkin:user',
                points: USER_POINTS,
                duration: USER_DURATION_SECONDS,
            }),
            location: createLimiter({
                keyPrefix: 'rl:checkin:location',
                points: LOCATION_POINTS,
                duration: LOCATION_DURATION_SECONDS,
            }),
        };
    }
    return limiters;
}

/** Cùng format 429 với middleware/rateLimit.ts để frontend xử lý thống nhất. */
export function sendTooManyRequests(res: Response, msBeforeNext: number): void {
    const retryAfterSeconds = Math.max(1, Math.ceil(msBeforeNext / 1000));
    res.setHeader('Retry-After', String(retryAfterSeconds));
    res.status(429).json({
        error: 'Too many requests',
        message: 'Bạn thao tác quá nhanh. Vui lòng thử lại sau.',
        retryAfterSeconds,
    });
}

/**
 * Giới hạn lưu lượng check-in theo user và theo businessLocation.
 * Bắt buộc đặt sau authenticate và enforceScope để có req.user và req.scope.
 */
export const checkInVolumeLimiter: RequestHandler = async (req, res, next) => {
    const userId = req.user?.id;
    const businessLocationId = req.scope?.businessLocationId;

    // authenticate đứng trước nên trường hợp này không xảy ra trên route check-in.
    // Không tự trả 401 ở đây để limiter không thay vai trò xác thực.
    if (!userId) {
        next();
        return;
    }

    const { user, location } = getCheckInLimiters();
    let blocked: { limiter: 'user' | 'location'; res: RateLimiterRes } | null = null;

    try {
        try {
            await user.consume(userId);
        } catch (rejection) {
            if (rejection instanceof RateLimiterRes) blocked = { limiter: 'user', res: rejection };
            else throw rejection;
        }

        // Chỉ áp limiter location khi đã xác định được location hợp lệ,
        // tránh gom mọi request vào chung key "undefined".
        if (!blocked && businessLocationId) {
            try {
                await location.consume(businessLocationId);
            } catch (rejection) {
                if (rejection instanceof RateLimiterRes) blocked = { limiter: 'location', res: rejection };
                else throw rejection;
            }
        }
    } catch (error) {
        // Chỉ xảy ra khi cả Redis lẫn insuranceLimiter đều lỗi. Cho qua để không chặn quầy check-in.
        console.error('[rate-limit] check-in limiter error, bỏ qua giới hạn:', error);
        next();
        return;
    }

    if (blocked) {
        console.warn('[rate-limit] check-in blocked', {
            limiter: blocked.limiter,
            userId,
            role: req.user?.role,
            businessLocationId: businessLocationId ?? null,
            ip: req.ip,
            retryAfterMs: blocked.res.msBeforeNext,
        });
        sendTooManyRequests(res, blocked.res.msBeforeNext);
        return;
    }

    next();
};