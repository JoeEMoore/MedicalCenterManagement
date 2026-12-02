import { ZodError } from 'zod';
import { AppError } from '../utils/errors.js';

export function errorHandler(err, _req, res, _next) {
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        details: err.details,
      },
    });
  }

  if (err instanceof ZodError) {
    return res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Input validation failed',
        details: err.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      },
    });
  }

  // PostgreSQL constraint mappings
  if (err && err.code) {
    if (err.code === '23P01') {
      return res.status(409).json({
        error: {
          code: 'SCHEDULING_CONFLICT',
          message: 'The selected specialist or room already has an overlapping active appointment.',
          details: { constraint: err.constraint || null },
        },
      });
    }
    if (err.code === '23505') {
      return res.status(409).json({
        error: {
          code: 'DUPLICATE_CONFLICT',
          message: 'Operation violates uniqueness constraint.',
          details: { constraint: err.constraint || null, detail: err.detail || null },
        },
      });
    }
    if (err.code === '23514' || err.code === '23503' || err.code === '23502') {
      return res.status(400).json({
        error: {
          code: 'DATA_INTEGRITY_ERROR',
          message: err.message,
          details: { constraint: err.constraint || null },
        },
      });
    }
    if (err.code === 'P0001') {
      return res.status(422).json({
        error: {
          code: 'BUSINESS_RULE_VIOLATION',
          message: err.message,
        },
      });
    }
  }

  if (err?.name === 'MulterError') {
    return res.status(400).json({
      error: {
        code: 'UPLOAD_ERROR',
        message: err.message,
      },
    });
  }

  console.error('[errorHandler]', err);
  return res.status(500).json({
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected server error occurred.',
    },
  });
}
