import {createClient, RedisClientType} from 'redis';
import {resolveRedisUrl} from './redis';

/** 
 * Client riêng cho rate limiter, tách khỏi client session (services/redis.ts):
   * disableOfflineQueue: khi Redis mất kết nối, lệnh bị reject ngay thay vì xếp hàng,
     để insuranceLimiter trong RAM đếm thay. Client session cần giữ offline queue nên không dùng chung.
   * Listener 'error' bắt buộc: node-redis emit 'error' mỗi lần kết nối lại thất bại,
     thiếu listener thì Node ném lỗi và tiến trình crash.
*/

let client: RedisClientType | null = null;
let unavailable = false;

export function getRateLimitRedis(): RedisClientType {
  if (client) return client;
  
  const created = createClient({
    url: resolveRedisUrl(),
    disableOfflineQueue: true,
    socket:{
        connectTimeout: 2_000,
        reconnectStrategy: (retries) => Math.min(retries * 200, 2_000),
    },
  }) as RedisClientType;

  // Chỉ log khi đổi trạng thái để tránh mỗi lần thử lại lại in 1 dòng.
  created.on('error', (err: Error) => {
    if (unavailable) return;
    unavailable = true;
    console.error('Redis rate limiter error:', err.message);
  });

  created.on('ready',()=>{
    if (unavailable) console.log('Redis rate limiter reconnected');
    unavailable = false;
  });

  //Không await; request đến khi client chưa sẵn sàng sẽ bị reject ngay và chuyển sang insuranceLimiter
  // connect() chỉ reject khi recconectStrategy trả về giá trị không phải số; strategy trên luôn trả số.
  created.connect().catch((err: Error) => {
    console.error('Redis rate limiter connect failed:', err.message);
  });

  client = created;
  return created;
}