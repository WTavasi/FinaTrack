import type { LoggerService } from '@nestjs/common';

// DESIGN.md §12.1: structured JSON, one event per line, never personal data, secrets,
// tokens, amounts or account numbers. Fields with sensitive-looking names are redacted
// even if a caller passes them by mistake.

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';
export type LogFields = Readonly<Record<string, string | number | boolean | null | undefined>>;

const SENSITIVE_KEY =
  /pass|secret|token|auth|cookie|session|email|phone|name|amount|balance|account|number|iban|card|otp|totp|code|key|signature|address|body|payload|query|message|stack/i;

// Explicitly safe field names that would otherwise match the pattern above.
const SAFE_KEYS = new Set(['event', 'service', 'level', 'ts', 'requestId', 'errorCode', 'errorName', 'status', 'durationMs', 'method', 'route', 'context']);

const MAX_VALUE_LENGTH = 200;

export function sanitiseFields(fields: LogFields): Record<string, string | number | boolean | null> {
  const out: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) continue;
    if (!SAFE_KEYS.has(key) && SENSITIVE_KEY.test(key)) {
      out[key] = '[redacted]';
    } else if (typeof value === 'string') {
      out[key] = value.length > MAX_VALUE_LENGTH ? `${value.slice(0, MAX_VALUE_LENGTH)}…` : value;
    } else {
      out[key] = value;
    }
  }
  return out;
}

export class JsonLogger implements LoggerService {
  private readonly service: string;
  private readonly write: (line: string) => void;

  constructor(service: string, write: (line: string) => void = (line) => process.stdout.write(`${line}\n`)) {
    this.service = service;
    this.write = write;
  }

  event(level: LogLevel, event: string, fields: LogFields = {}): void {
    this.write(
      JSON.stringify({
        ts: new Date().toISOString(),
        level,
        service: this.service,
        event,
        ...sanitiseFields(fields),
      }),
    );
  }

  // Nest framework messages (route mapping, start-up) are fixed strings without user data.
  // Arbitrary objects are never serialised.
  log(message: unknown, context?: unknown): void {
    this.framework('info', message, context);
  }
  error(message: unknown, _trace?: unknown, context?: unknown): void {
    this.framework('error', message, context);
  }
  warn(message: unknown, context?: unknown): void {
    this.framework('warn', message, context);
  }
  debug(message: unknown, context?: unknown): void {
    this.framework('debug', message, context);
  }
  verbose(message: unknown, context?: unknown): void {
    this.framework('debug', message, context);
  }

  private framework(level: LogLevel, message: unknown, context: unknown): void {
    this.event(level, 'framework', {
      context: typeof context === 'string' ? context : undefined,
      detail: typeof message === 'string' ? message : '[non-string message dropped]',
    });
  }
}
