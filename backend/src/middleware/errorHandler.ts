import { Request, Response, NextFunction } from 'express';
import { AuthSessionError } from '../services/authSession';
import { ZodError } from 'zod';

const INTERNAL_ERROR_MESSAGE = 'Hệ thống đang gặp sự cố. Vui lòng thử lại sau.';

type HttpLikeError = Error & { statusCode?: number; status?: number; type?: string; expose?: boolean };

/** Lỗi do Express/body-parser (http-errors) sinh ra mang `type`, ví dụ 'entity.parse.failed'. */
function isLibraryHttpError(err: HttpLikeError): boolean {
  return typeof err.type === 'string' || typeof err.expose === 'boolean';
}

function libraryHttpErrorMessage(statusCode: number): string {
  if (statusCode === 413) return 'Dữ liệu gửi lên quá lớn.';
  if (statusCode === 400) return 'Dữ liệu gửi lên không hợp lệ.';
  return 'Yêu cầu không hợp lệ.';
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof AuthSessionError) {
    res.status(err.statusCode).json({ error: err.code, message: err.message });
    return;
  }

  if (err instanceof ZodError) {
    const messages = [...new Set(err.errors.map((e) => e.message.trim()).filter(Boolean))];
    res.status(400).json({
      error: 'Validation Error',
      message: messages.join(' ') || 'Dữ liệu nhập không hợp lệ.',
    });
    return;
  }

  if (err instanceof Error) {
    const httpError = err as HttpLikeError;
    const libraryError = isLibraryHttpError(httpError);
    const statusCode = httpError.statusCode ?? (libraryError ? httpError.status : undefined);
    if (statusCode && statusCode >= 400 && statusCode < 500) {
      if (libraryError) {
        const message = libraryHttpErrorMessage(statusCode);
        res.status(statusCode).json({ error: message, message });
        return;
      }
      // *FormRequest và service nội bộ ném Error kèm statusCode với câu tiếng Việt hiển thị được.
      res.status(statusCode).json({ error: err.message, message: err.message });
      return;
    }

    console.error('Unhandled error:', err.stack ?? err.message);
    res.status(statusCode && statusCode >= 500 && statusCode < 600 ? statusCode : 500).json({
      error: 'Internal Server Error',
      message: INTERNAL_ERROR_MESSAGE,
    });
    return;
  }

  console.error('Unhandled non-Error value:', err);
  res.status(500).json({ error: 'Internal Server Error', message: INTERNAL_ERROR_MESSAGE });
}
