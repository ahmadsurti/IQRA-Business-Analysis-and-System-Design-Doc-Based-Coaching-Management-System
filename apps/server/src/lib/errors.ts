import type { ApiErrorBody } from '@iqra/shared';
import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';

export class HttpError extends Error {
  constructor(
    public status: ContentfulStatusCode,
    public code: string,
    message: string,
    public fields?: Record<string, string>,
  ) {
    super(message);
  }
}

export const badRequest = (
  message: string,
  code = 'BAD_REQUEST',
  fields?: Record<string, string>,
) => new HttpError(400, code, message, fields);
export const unauthorized = (message = 'Please sign in', code = 'UNAUTHORIZED') =>
  new HttpError(401, code, message);
export const forbidden = (message = 'You do not have permission to do that', code = 'FORBIDDEN') =>
  new HttpError(403, code, message);
export const notFound = (message = 'Not found', code = 'NOT_FOUND') =>
  new HttpError(404, code, message);
export const conflict = (message: string, code = 'CONFLICT') => new HttpError(409, code, message);
export const tooMany = (message: string, code = 'RATE_LIMITED') =>
  new HttpError(429, code, message);

export function errorHandler(err: Error, c: Context) {
  if (err instanceof HttpError) {
    const body: ApiErrorBody = {
      error: { code: err.code, message: err.message, fields: err.fields },
    };
    return c.json(body, err.status);
  }
  console.error(
    JSON.stringify({ level: 'error', msg: err.message, stack: err.stack, rid: c.get('requestId') }),
  );
  const body: ApiErrorBody = {
    error: { code: 'INTERNAL', message: 'Something went wrong. Please try again.' },
  };
  return c.json(body, 500);
}
