import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException } from '@nestjs/common';
import type { Request, Response } from 'express';
import { getRequestId } from '../http/request-id';
import type { JsonLogger } from '../logging/json-logger';
import { AppError } from './app-error';
import { ERROR_CATALOGUE, type ErrorCode } from './error-codes';

// ADR-0010: every error leaves the service in one safe shape:
//   { "error": { "code", "message", "requestId" } }
// No stack traces, exception messages, SQL, file paths or internal ids ever reach the client.

function codeForHttpStatus(status: number): ErrorCode {
  switch (status) {
    case 400:
    case 415:
    case 422:
      return 'validation_failed';
    case 401:
      return 'unauthenticated';
    case 403:
      return 'forbidden';
    case 404:
    case 405:
      return 'not_found';
    case 413:
      return 'payload_too_large';
    case 429:
      return 'rate_limited';
    case 503:
      return 'service_unavailable';
    default:
      return 'internal_error';
  }
}

export function toErrorCode(exception: unknown): ErrorCode {
  if (exception instanceof AppError) return exception.code;
  if (exception instanceof HttpException) return codeForHttpStatus(exception.getStatus());
  // body-parser errors (malformed JSON, too large) carry a status but are not HttpExceptions.
  if (typeof exception === 'object' && exception !== null && 'status' in exception) {
    const status = exception.status;
    if (typeof status === 'number' && status >= 400 && status < 500) return codeForHttpStatus(status);
  }
  return 'internal_error';
}

@Catch()
export class SafeExceptionFilter implements ExceptionFilter {
  constructor(private readonly logger: JsonLogger) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    this.catchHttp(exception, ctx.getRequest<Request>(), ctx.getResponse<Response>());
  }

  catchHttp(exception: unknown, req: Request, res: Response): void {
    const requestId = getRequestId(req);
    const code = toErrorCode(exception);
    const { status, message } = ERROR_CATALOGUE[code];

    // Internal log: error class and code only. Exception messages can contain user input.
    this.logger.event(status >= 500 ? 'error' : 'warn', 'request_failed', {
      requestId,
      errorCode: code,
      errorName: exception instanceof Error ? exception.name : typeof exception,
      // AppError details are fixed internal codes (e.g. `nonce_replayed`), never user input.
      detail: exception instanceof AppError ? exception.detail : undefined,
      status,
    });

    if (res.headersSent) return;
    res
      .status(status)
      .setHeader('Cache-Control', 'no-store')
      .json({ error: { code, message, requestId } });
  }
}
