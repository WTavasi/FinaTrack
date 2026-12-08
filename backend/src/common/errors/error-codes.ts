// ADR-0010: the fixed catalogue of error codes. Messages are safe to show users.
// Keep in step with docs/design/error-codes.md (a unit test checks this).

export const ERROR_CATALOGUE = {
  validation_failed: { status: 400, message: "Something in the request wasn't right. Check it and try again." },
  unauthenticated: { status: 401, message: 'Please sign in again.' },
  forbidden: { status: 403, message: "You can't do that." },
  step_up_required: { status: 403, message: "Confirm it's you to continue." },
  cooling_off: { status: 403, message: 'This device is new. You can do this 24 hours after it was added.' },
  password_not_allowed: {
    status: 400,
    message: 'Choose a different password: at least 12 characters, and not one that is common or has appeared in a data breach.',
  },
  not_found: { status: 404, message: "We couldn't find that." },
  payload_too_large: { status: 413, message: 'That request is too large.' },
  rate_limited: { status: 429, message: 'Too many attempts. Wait a moment and try again.' },
  internal_error: { status: 500, message: 'Something went wrong on our side. Try again.' },
  service_unavailable: { status: 503, message: "We can't do that right now. Try again shortly." },
} as const satisfies Record<string, { status: number; message: string }>;

export type ErrorCode = keyof typeof ERROR_CATALOGUE;

export function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === 'string' && Object.hasOwn(ERROR_CATALOGUE, value);
}
