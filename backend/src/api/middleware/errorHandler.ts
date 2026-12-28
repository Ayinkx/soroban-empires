import { Request, Response, NextFunction } from 'express';
import { log } from '../../logger';

const GENERIC_MESSAGE = 'Internal server error';

export interface AppError extends Error {
  statusCode?: number;
}

export function errorHandler(
  err: AppError,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  const statusCode = toErrorStatus(err.statusCode);
  const isServerError = statusCode >= 500;

  // log() adds the request's correlationId itself.
  log('error', err.message || GENERIC_MESSAGE, {
    statusCode,
    ...(isServerError && { stack: err.stack }),
  });

  res.status(statusCode).json({
    // A 5xx message can carry database or driver details, so clients never see it.
    error: isServerError ? GENERIC_MESSAGE : err.message || GENERIC_MESSAGE,
    ...(process.env.NODE_ENV === 'development' && { stack: err.stack }),
  });
}

/** Returns a 4xx or 5xx status unchanged; anything else is an unexpected error, so 500. */
function toErrorStatus(status: number | undefined): number {
  const isErrorStatus = Number.isInteger(status) && status! >= 400 && status! <= 599;
  return isErrorStatus ? status! : 500;
}
