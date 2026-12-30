import { z, ZodIssueCode, ZodParsedType, type ZodErrorMap } from 'zod';

/**
 * Thông báo mặc định tiếng Việt cho lỗi validate của zod.
 * Chỉ áp dụng khi schema không tự khai báo message; message riêng của schema luôn được ưu tiên.
 * Không nhắc tên field hay giá trị enum để câu hiển thị được trực tiếp cho người dùng.
 */
export const vietnameseZodErrorMap: ZodErrorMap = (issue, ctx) => {
  switch (issue.code) {
    case ZodIssueCode.invalid_type:
      if (issue.received === ZodParsedType.undefined || issue.received === ZodParsedType.null) {
        return { message: 'Vui lòng nhập đầy đủ thông tin bắt buộc.' };
      }
      return { message: 'Dữ liệu nhập không đúng định dạng.' };
    case ZodIssueCode.invalid_literal:
    case ZodIssueCode.invalid_enum_value:
    case ZodIssueCode.invalid_union_discriminator:
      return { message: 'Giá trị đã chọn không hợp lệ.' };
    case ZodIssueCode.invalid_union:
    case ZodIssueCode.invalid_intersection_types:
    case ZodIssueCode.invalid_arguments:
    case ZodIssueCode.invalid_return_type:
      return { message: 'Dữ liệu nhập không hợp lệ.' };
    case ZodIssueCode.unrecognized_keys:
      return { message: 'Dữ liệu gửi lên có thông tin không được hỗ trợ.' };
    case ZodIssueCode.invalid_date:
      return { message: 'Ngày giờ không hợp lệ.' };
    case ZodIssueCode.invalid_string:
      if (issue.validation === 'email') return { message: 'Email không hợp lệ.' };
      if (issue.validation === 'url') return { message: 'Đường dẫn không hợp lệ.' };
      if (issue.validation === 'datetime') return { message: 'Ngày giờ không hợp lệ.' };
      return { message: 'Dữ liệu nhập không đúng định dạng.' };
    case ZodIssueCode.too_small: {
      const minimum = Number(issue.minimum);
      if (issue.type === 'string') {
        if (minimum <= 1) return { message: 'Vui lòng nhập đầy đủ thông tin bắt buộc.' };
        return { message: issue.exact ? `Nội dung phải có đúng ${minimum} ký tự.` : `Nội dung phải có ít nhất ${minimum} ký tự.` };
      }
      if (issue.type === 'array' || issue.type === 'set') {
        return { message: minimum <= 1 ? 'Vui lòng chọn ít nhất một mục.' : `Vui lòng chọn ít nhất ${minimum} mục.` };
      }
      if (issue.type === 'date') return { message: 'Ngày đã chọn sớm hơn mức cho phép.' };
      return { message: issue.inclusive ? `Giá trị phải từ ${minimum} trở lên.` : `Giá trị phải lớn hơn ${minimum}.` };
    }
    case ZodIssueCode.too_big: {
      const maximum = Number(issue.maximum);
      if (issue.type === 'string') {
        return { message: issue.exact ? `Nội dung phải có đúng ${maximum} ký tự.` : `Nội dung không được vượt quá ${maximum} ký tự.` };
      }
      if (issue.type === 'array' || issue.type === 'set') return { message: `Chỉ được chọn tối đa ${maximum} mục.` };
      if (issue.type === 'date') return { message: 'Ngày đã chọn muộn hơn mức cho phép.' };
      return { message: issue.inclusive ? `Giá trị không được vượt quá ${maximum}.` : `Giá trị phải nhỏ hơn ${maximum}.` };
    }
    case ZodIssueCode.not_multiple_of:
    case ZodIssueCode.not_finite:
      return { message: 'Giá trị số không hợp lệ.' };
    case ZodIssueCode.custom:
      return { message: 'Dữ liệu nhập không hợp lệ.' };
    default:
      return { message: ctx.defaultError };
  }
};

let registered = false;

/** Đăng ký error map tiếng Việt một lần khi khởi động backend. */
export function registerVietnameseZodErrorMap(): void {
  if (registered) return;
  z.setErrorMap(vietnameseZodErrorMap);
  registered = true;
}
