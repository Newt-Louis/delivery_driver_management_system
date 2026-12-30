import { Request, RequestHandler, Response } from 'express';
import { ZodError } from 'zod';
import { RateLimiterMemory, RateLimiterRedis, RateLimiterRes} from "rate-limiter-flexible";
import { isDomainError } from '../modules/shared/domainError';
import { getRateLimitRedis } from "../services/rateLimitRedis";

// Giá trị khởi đầu. Trung biình 400-500 lượt/ngày/location xấp xỉ 1 lượt/phút;
// Chưa có số liệu giờ cao điểm nên cần đo log thật rồi chỉnh lại.
const USER_POINTS = 20;
const USER_DURATION_SECONDS = 60;
const LOCATION_POINTS = 150;
const LOCATION_DURATION_SECONDS = 60;
// Chống dò mã đăng ký/biển số: cho phép 10 lượt tra cứu thất bại trong 5 phút,
// lượt thất bại thứ 11 kích hoạt chặn user đó 5 phút.
const FAILURE_POINTS = 10;
const FAILURE_DURATION_SECONDS = 300;
const FAILURE_BLOCK_SECONDS = 300;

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
    failure: RateLimiterRedis;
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
            failure: createLimiter({
                keyPrefix: 'rl:checkin:fail',
                points: FAILURE_POINTS,
                duration: FAILURE_DURATION_SECONDS,
                blockDuration: FAILURE_BLOCK_SECONDS,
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

/**
 * Bước A của limiter thất bại: chỉ đọc bộ đếm, không trừ điểm.
 * User đã bị chặn thì trả 429 ngay, không chạm DB. Đặt sau checkInVolumeLimiter.
 */
export const checkInFailureGuard: RequestHandler = async (req, res, next) => {
    const userId = req.user?.id;
    if (!userId) {
        next();
        return;
    }

    let state: RateLimiterRes | null;
    try {
        state = await getCheckInLimiters().failure.get(userId);
    } catch (error) {
        console.error('[rate-limit] check-in failure limiter error, bỏ qua giới hạn:', error);
        next();
        return;
    }

    // consumedPoints > points nghĩa là lượt thất bại vượt ngưỡng đã kích hoạt blockDuration.
    if (state && state.consumedPoints > FAILURE_POINTS && state.msBeforeNext > 0) {
        console.warn('[rate-limit] check-in blocked', {
            limiter: 'failure',
            userId,
            role: req.user?.role,
            businessLocationId: req.scope?.businessLocationId ?? null,
            ip: req.ip,
            retryAfterMs: state.msBeforeNext,
        });
        sendTooManyRequests(res, state.msBeforeNext);
        return;
    }

    next();
};

/**
 * Chỉ tính lỗi cho thấy đang dò dữ liệu: input sai định dạng (ZodError) và không tìm thấy (404).
 * Lỗi nghiệp vụ 400/409 (sai trạng thái, sai ngày, ngoài khung giờ, mã đã bị thay thế)
 * cần mã thật nên không tính.
 */
function isCountedCheckInFailure(error: unknown): boolean {
    if (error instanceof ZodError) return true;
    return isDomainError(error) && error.kind === 'not_found';
}

/**
 * Bước B của limiter thất bại: chạy action, nếu thất bại thuộc nhóm được tính thì trừ 1 điểm
 * rồi ném lại lỗi gốc. Request hiện tại vẫn nhận response lỗi gốc; lệnh chặn áp dụng từ request sau.
 */
export async function trackCheckInFailures<T>(req: Request, action: () => Promise<T>): Promise<T> {
    try {
        return await action();
    } catch (error) {
        const userId = req.user?.id;
        if (userId && isCountedCheckInFailure(error)) {
            try {
                await getCheckInLimiters().failure.consume(userId);
            } catch (rejection) {
                // RateLimiterRes ở đây nghĩa là vừa vượt ngưỡng và key đã bị chặn; không đổi response hiện tại.
                if (rejection instanceof RateLimiterRes) {
                    console.warn('[rate-limit] check-in failure threshold reached', {
                        limiter: 'failure',
                        userId,
                        role: req.user?.role,
                        businessLocationId: req.scope?.businessLocationId ?? null,
                        ip: req.ip,
                        retryAfterMs: rejection.msBeforeNext,
                    });
                } else {
                    console.error('[rate-limit] check-in failure limiter error, bỏ qua giới hạn:', rejection);
                }
            }
        }
        throw error;
    }
}