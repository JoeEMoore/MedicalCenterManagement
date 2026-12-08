export function httpError(status, code, message, details = undefined) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  err.details = details;
  return err;
}

export const badRequest = (message, details) => httpError(400, 'BAD_REQUEST', message, details);
export const unauthorized = (message = 'Unauthorized') => httpError(401, 'UNAUTHORIZED', message);
export const forbidden = (message = 'Forbidden') => httpError(403, 'FORBIDDEN', message);
export const notFound = (message) => httpError(404, 'NOT_FOUND', message);
export const conflict = (message) => httpError(409, 'CONFLICT', message);
export const lockedError = (message, details) => httpError(423, 'LOCKED', message, details);
