import type { ErrorCode } from './error-codes';

/**
 * The only error type that carries a client-visible code. `detail` is for the internal
 * log and must not contain personal data, secrets or amounts.
 */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly detail: string | undefined;

  constructor(code: ErrorCode, detail?: string) {
    super(code);
    this.name = 'AppError';
    this.code = code;
    this.detail = detail;
  }
}
