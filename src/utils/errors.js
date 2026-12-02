export class AppError extends Error {
  constructor(statusCode, code, message, details = null) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (message, details = null, code = 'VALIDATION_ERROR') =>
  new AppError(400, code, message, details);

export const unauthorized = (message = 'Authentication required', code = 'UNAUTHORIZED') =>
  new AppError(401, code, message);

export const forbidden = (message = 'You do not have permission to perform this action', code = 'FORBIDDEN') =>
  new AppError(403, code, message);

export const notFound = (message = 'Resource not found', code = 'NOT_FOUND') =>
  new AppError(404, code, message);

export const conflict = (message, details = null, code = 'CONFLICT') =>
  new AppError(409, code, message, details);

export const unprocessable = (message, details = null, code = 'UNPROCESSABLE_ENTITY') =>
  new AppError(422, code, message, details);

export const lockedError = (message, details = null, code = 'RECORD_LOCKED') =>
  new AppError(423, code, message, details);
