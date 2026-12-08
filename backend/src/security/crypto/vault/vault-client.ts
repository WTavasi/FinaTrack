import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CryptoError } from '../errors';

// ADR-0024: a minimal Vault HTTP client for the crypto layer only. Vault is an internal Z3
// service. Authenticates with the service's own AppRole; never sees the root token.
// Every failure is a CryptoError (fail closed); Vault's own error text is never passed on,
// because it can echo paths or values.

export interface VaultClientOptions {
  /** e.g. http://172.31.3.22:8200 */
  readonly address: string;
  /** Folder holding `role_id` and `secret_id`, mounted read-only for this service only. */
  readonly credentialsDir: string;
  readonly timeoutMs?: number;
}

interface Token {
  readonly value: string;
  readonly renewAt: number;
}

export class VaultClient {
  private token: Token | null = null;
  private readonly timeoutMs: number;

  constructor(private readonly options: VaultClientOptions) {
    if (!/^http:\/\/[0-9a-z.-]+:\d{2,5}$/.test(options.address)) throw new CryptoError('invalid_argument');
    this.timeoutMs = options.timeoutMs ?? 3000;
  }

  /** Returns the response body's `data`, `null` for 404, or throws. */
  async request(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown): Promise<Record<string, unknown> | null> {
    const token = await this.login();
    const response = await this.send(method, path, body, token);
    if (response.status === 403) {
      // Token expired or revoked: log in once more, then give up.
      this.token = null;
      return this.parse(await this.send(method, path, body, await this.login()));
    }
    return this.parse(response);
  }

  private async login(): Promise<string> {
    if (this.token && Date.now() < this.token.renewAt) return this.token.value;
    let roleId: string;
    let secretId: string;
    try {
      roleId = readFileSync(join(this.options.credentialsDir, 'role_id'), 'utf8').trim();
      secretId = readFileSync(join(this.options.credentialsDir, 'secret_id'), 'utf8').trim();
    } catch {
      throw new CryptoError('not_configured');
    }
    const response = await this.send('POST', 'auth/approle/login', { role_id: roleId, secret_id: secretId }, null);
    if (response.status !== 200) throw new CryptoError('key_unavailable');
    const auth = ((await response.json()) as { auth?: { client_token?: unknown; lease_duration?: unknown } }).auth;
    if (typeof auth?.client_token !== 'string' || typeof auth.lease_duration !== 'number') {
      throw new CryptoError('key_unavailable');
    }
    // Renew well before expiry.
    this.token = { value: auth.client_token, renewAt: Date.now() + auth.lease_duration * 500 };
    return this.token.value;
  }

  private async send(method: string, path: string, body: unknown, token: string | null): Promise<Response> {
    if (!/^[a-z0-9_/-]+$/.test(path)) throw new CryptoError('invalid_argument');
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (token) headers['x-vault-token'] = token;
    try {
      const init: RequestInit = { method, headers, redirect: 'error', signal: AbortSignal.timeout(this.timeoutMs) };
      if (body !== undefined) init.body = JSON.stringify(body);
      return await fetch(`${this.options.address}/v1/${path}`, init);
    } catch {
      throw new CryptoError('key_unavailable');
    }
  }

  private async parse(response: Response): Promise<Record<string, unknown> | null> {
    if (response.status === 404) return null;
    if (response.status === 204) return {};
    if (response.status !== 200) throw new CryptoError('key_unavailable');
    try {
      const json = (await response.json()) as { data?: unknown };
      return typeof json.data === 'object' && json.data !== null ? (json.data as Record<string, unknown>) : {};
    } catch {
      throw new CryptoError('key_unavailable');
    }
  }
}
