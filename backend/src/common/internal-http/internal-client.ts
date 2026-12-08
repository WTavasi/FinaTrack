import { AppError } from '../errors/app-error';
import { isErrorCode } from '../errors/error-codes';
import { issueServiceToken, type Service } from '../../security/crypto';

// ADR-0008, ADR-0026: the one way services call each other. Only private-range IPv4
// addresses from configuration, never a redirect, a short timeout, and a service token on
// every call. This is the only module outside integrations and the Vault client that may use
// fetch; ESLint and Semgrep exempt this folder alone.

const INTERNAL_BASE = /^http:\/\/(10\.\d{1,3}|172\.(1[6-9]|2\d|3[01])|192\.168)\.\d{1,3}\.\d{1,3}:\d{2,5}$/;
const INTERNAL_PATH = /^\/internal\/[a-z0-9/-]{1,100}$/;
const MAX_RESPONSE_BYTES = 64 * 1024;

export interface InternalCall {
  readonly body?: unknown;
  /** The end user the call acts for; becomes the token's `sub`. */
  readonly userId?: string;
  readonly headers?: Readonly<Record<string, string>>;
}

export class InternalClient {
  constructor(
    private readonly baseUrl: string,
    private readonly audience: Service,
    private readonly timeoutMs = 3000,
  ) {
    if (!INTERNAL_BASE.test(baseUrl)) throw new AppError('internal_error', 'internal_base_url_not_private');
  }

  /**
   * Returns the parsed JSON body of a 2xx answer. A safe-shaped error from the other service
   * is re-raised with the same code; anything else is `service_unavailable` (fail closed).
   */
  async call<T>(method: 'GET' | 'POST', path: string, op: string, call: InternalCall = {}): Promise<T> {
    if (!INTERNAL_PATH.test(path)) throw new AppError('internal_error', 'internal_path_invalid');
    const headers: Record<string, string> = {
      ...call.headers,
      'x-service-token': issueServiceToken(this.audience, op, call.userId),
    };
    const init: RequestInit = { method, headers, redirect: 'error', signal: AbortSignal.timeout(this.timeoutMs) };
    if (call.body !== undefined) {
      headers['content-type'] = 'application/json';
      init.body = JSON.stringify(call.body);
    }

    let response: Response;
    let text: string;
    try {
      response = await fetch(`${this.baseUrl}${path}`, init);
      text = await response.text();
    } catch {
      throw new AppError('service_unavailable', 'internal_call_failed');
    }
    if (Buffer.byteLength(text) > MAX_RESPONSE_BYTES) throw new AppError('service_unavailable', 'internal_response_too_large');

    let parsed: unknown;
    try {
      parsed = text === '' ? {} : JSON.parse(text);
    } catch {
      throw new AppError('service_unavailable', 'internal_response_not_json');
    }
    if (response.ok) return parsed as T;
    const code = (parsed as { error?: { code?: unknown } }).error?.code;
    throw new AppError(isErrorCode(code) && code !== 'internal_error' ? code : 'service_unavailable', 'internal_call_refused');
  }
}
