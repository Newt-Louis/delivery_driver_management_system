type ErrorResponseData = {
  message?: unknown;
  error?: unknown;
};

// Câu chữ tiếng Việt luôn có ký tự ngoài ASCII. Chuỗi chỉ gồm ASCII
// (ví dụ 'NotFound', 'Validation Error', 'Unauthorized') được coi là mã máy hoặc
// văn bản kỹ thuật, không hiển thị cho người dùng.
const NON_ASCII_PATTERN = /[\u0080-\uFFFF]/;

function readResponseData(err: unknown): ErrorResponseData | undefined {
  if (!err || typeof err !== 'object') return undefined;
  const response = (err as { response?: unknown }).response;
  if (!response || typeof response !== 'object') return undefined;
  const data = (response as { data?: unknown }).data;
  if (!data || typeof data !== 'object') return undefined;
  return data as ErrorResponseData;
}

export function isHumanErrorText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && NON_ASCII_PATTERN.test(value);
}

/**
 * Lấy thông báo lỗi tiếng Việt từ phản hồi API để hiển thị cho người dùng.
 * Ưu tiên `message`, sau đó `error` nếu là câu chữ cho người đọc; còn lại dùng `fallback`.
 */
export function getErrorMessage(err: unknown, fallback: string): string {
  const data = readResponseData(err);
  if (!data) return fallback;
  if (isHumanErrorText(data.message)) return data.message;
  if (isHumanErrorText(data.error)) return data.error;
  return fallback;
}
