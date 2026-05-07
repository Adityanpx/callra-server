export class AppError extends Error {
  public statusCode: number;
  public code: string;
  public isOperational: boolean;

  constructor(message: string, statusCode: number = 500, code: string = 'INTERNAL_ERROR') {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

// Common pre-built errors
export const Errors = {
  UNAUTHORIZED: () => new AppError('Unauthorized', 401, 'UNAUTHORIZED'),
  FORBIDDEN: () => new AppError('Forbidden', 403, 'FORBIDDEN'),
  NOT_FOUND: (resource: string = 'Resource') =>
    new AppError(`${resource} not found`, 404, 'NOT_FOUND'),
  CONFLICT: (message: string) => new AppError(message, 409, 'CONFLICT'),
  VALIDATION: (message: string) => new AppError(message, 422, 'VALIDATION_ERROR'),
  LIMIT_EXCEEDED: (type: string) =>
    new AppError(`${type} limit exceeded for current billing period`, 403, 'LIMIT_EXCEEDED'),
  SUBSCRIPTION_REQUIRED: () =>
    new AppError('Active subscription required', 403, 'SUBSCRIPTION_REQUIRED'),
};
