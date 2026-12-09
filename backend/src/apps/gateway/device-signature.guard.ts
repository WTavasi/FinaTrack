import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { devicePublicKey, type ResolvedSession } from '../../common/contracts/auth';
import { AppError } from '../../common/errors/app-error';
import { InternalClient } from '../../common/internal-http/internal-client';
import { keyedHash, requestSigningInput, verifyDeviceSignature } from '../../security/crypto';
import { DEVICE_SIGNED_KEY, type DeviceSignedMode } from '../../security/policy/device-signed.decorator';
import { EdgeStore } from './edge-store';

// ADR-0004, ADR-0020, DESIGN.md §6.1 and §9.4. For every request, in order:
//   1. rate limit per IP address (keyed hash), before any expensive work;
//   2. timestamp within ±60 s and a well-formed nonce;
//   3. the device key: from the header before sign-in, or from the session (identity decides);
//   4. the signature over method, path, timestamp, nonce and body hash;
//   5. the nonce is claimed (single use), only after the signature is valid;
//   6. for sessions, a per-session rate limit.
// Every failure is `unauthenticated`; a Redis or identity failure is `service_unavailable`.

export const IDENTITY_CLIENT = Symbol('IDENTITY_CLIENT');

const CLOCK_WINDOW_S = 60;
const NONCE = /^[A-Za-z0-9_-]{22,64}$/;
const SIGNATURE = /^[A-Za-z0-9_-]{60,120}$/;
const BEARER = /^Bearer ([A-Za-z0-9_-]{43})$/;
// §9.4. Sign-in is 10 per minute per IP. Sign-up takes 6–7 requests, so its steps share a
// separate 30 per minute; it cannot be used to guess passwords (there is no account yet).
// Recovery checks passwords and codes, so its steps are as strict as sign-in (ADR-0027).
const LIMITS = {
  signIn: { group: 'sign-in-ip', limit: 10, windowS: 60 },
  signUp: { group: 'sign-up-ip', limit: 30, windowS: 60 },
  recovery: { group: 'recovery-ip', limit: 10, windowS: 60 },
  session: { group: 'api-ip', limit: 600, windowS: 60 },
  perSession: { group: 'api-session', limit: 300, windowS: 60 },
} as const;
const SIGN_IN_PATH = '/v1/sign-in';
const RECOVERY_PREFIX = '/v1/recover/';

export interface VerifiedRequest {
  readonly deviceKey: string;
  readonly session?: ResolvedSession & { readonly token: string };
}

const VERIFIED = Symbol('jamo.verified');
type WithVerified = Request & { [VERIFIED]?: VerifiedRequest; rawBody?: Buffer };

export function verified(req: Request): VerifiedRequest {
  const value = (req as WithVerified)[VERIFIED];
  if (!value) throw new AppError('unauthenticated', 'request_not_verified');
  return value;
}

function header(req: Request, name: string): string | undefined {
  const value = req.headers[name];
  return typeof value === 'string' ? value : undefined;
}

@Injectable()
export class DeviceSignatureGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(EdgeStore) private readonly edge: EdgeStore,
    @Inject(IDENTITY_CLIENT) private readonly identity: InternalClient,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const mode = this.reflector.getAllAndOverride<DeviceSignedMode | undefined>(DEVICE_SIGNED_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (mode !== 'device-key' && mode !== 'session') throw new AppError('unauthenticated', 'signing_mode_unknown');
    const req = context.switchToHttp().getRequest<WithVerified>();

    const ipLimit =
      mode === 'session'
        ? LIMITS.session
        : req.path === SIGN_IN_PATH
          ? LIMITS.signIn
          : req.path.startsWith(RECOVERY_PREFIX)
            ? LIMITS.recovery
            : LIMITS.signUp;
    const ip = req.socket.remoteAddress ?? 'unknown';
    if (!(await this.edge.withinLimit(ipLimit.group, await keyedHash(ip, 'rate-limit'), ipLimit.limit, ipLimit.windowS))) {
      throw new AppError('rate_limited', 'ip_limit');
    }

    const timestamp = header(req, 'x-jamo-timestamp');
    const nonce = header(req, 'x-jamo-nonce');
    const signature = header(req, 'x-jamo-signature');
    const now = Math.floor(Date.now() / 1000);
    if (!timestamp || !/^\d{10}$/.test(timestamp) || Math.abs(now - Number(timestamp)) > CLOCK_WINDOW_S) {
      throw new AppError('unauthenticated', 'timestamp_invalid');
    }
    if (!nonce || !NONCE.test(nonce) || !signature || !SIGNATURE.test(signature)) {
      throw new AppError('unauthenticated', 'signature_headers_invalid');
    }

    let deviceKey: string;
    let session: VerifiedRequest['session'];
    if (mode === 'device-key') {
      const parsed = devicePublicKey.safeParse(header(req, 'x-jamo-device-key'));
      if (!parsed.success) throw new AppError('unauthenticated', 'device_key_missing');
      deviceKey = parsed.data;
    } else {
      const token = BEARER.exec(header(req, 'authorization') ?? '')?.[1];
      if (!token) throw new AppError('unauthenticated', 'session_token_missing');
      const resolved = await this.identity.call<ResolvedSession>('POST', '/internal/sessions/resolve', 'sessions.resolve', {
        headers: { 'x-session-token': token },
      });
      deviceKey = resolved.devicePublicKey;
      session = { ...resolved, token };
    }

    const input = requestSigningInput({
      method: req.method,
      path: req.originalUrl,
      timestamp,
      nonce,
      body: req.rawBody ?? Buffer.alloc(0),
    });
    if (!verifyDeviceSignature(input, signature, deviceKey)) throw new AppError('unauthenticated', 'signature_invalid');
    if (!(await this.edge.claimNonce(nonce))) throw new AppError('unauthenticated', 'nonce_replayed');

    if (session) {
      const limit = LIMITS.perSession;
      const sessionHash = await keyedHash(session.token, 'rate-limit');
      if (!(await this.edge.withinLimit(limit.group, sessionHash, limit.limit, limit.windowS))) {
        throw new AppError('rate_limited', 'session_limit');
      }
    }
    req[VERIFIED] = session ? { deviceKey, session } : { deviceKey };
    return true;
  }
}
