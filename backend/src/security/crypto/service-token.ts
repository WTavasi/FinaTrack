import { createPrivateKey, createPublicKey, randomBytes, sign, verify, type KeyObject } from 'node:crypto';
import { z } from 'zod';
import { CryptoError } from './errors';

// ADR-0008, ADR-0026: signed, short-lived tokens for calls between services. Each service has
// its own Ed25519 key (a Docker secret) and accepts only the callers and operations it lists.
// Format: `st1.<payload base64url>.<signature base64url>`, signed over `st1.<payload>`.

export const SERVICES = ['gateway', 'identity', 'portfolio', 'integrations', 'audit-sink'] as const;
export type Service = (typeof SERVICES)[number];

const PREFIX = 'st1';
const LIFETIME_S = 300;
const CLOCK_SKEW_S = 30;
const MAX_TOKEN_LENGTH = 2048;
const OPERATION = /^[a-z][a-z0-9-]{0,40}\.[a-z][a-z0-9-]{0,40}$/;
const USER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const claimsSchema = z.strictObject({
  iss: z.enum(SERVICES),
  aud: z.enum(SERVICES),
  op: z.string().regex(OPERATION),
  sub: z.string().regex(USER_ID).optional(),
  iat: z.number().int(),
  exp: z.number().int(),
  jti: z.string().regex(/^[A-Za-z0-9_-]{16,32}$/),
});

export type ServiceTokenClaims = z.infer<typeof claimsSchema>;

/** One permitted (caller, operation) pair. Anything not listed is refused. */
export interface AllowedCall {
  readonly caller: Service;
  readonly op: string;
}

export interface ServiceIdentityConfig {
  readonly self: Service;
  /** PKCS#8 PEM of this service's own Ed25519 private key. */
  readonly privateKeyPem: string;
  /** SPKI PEM public keys of the services allowed to call this one. */
  readonly trustedCallers: Partial<Record<Service, string>>;
}

interface Identity {
  readonly self: Service;
  readonly privateKey: KeyObject;
  readonly trusted: ReadonlyMap<Service, KeyObject>;
}

let identity: Identity | null = null;

function ed25519(key: KeyObject): KeyObject {
  if (key.asymmetricKeyType !== 'ed25519') throw new CryptoError('invalid_argument');
  return key;
}

export function configure(config: ServiceIdentityConfig): void {
  let privateKey: KeyObject;
  const trusted = new Map<Service, KeyObject>();
  try {
    privateKey = ed25519(createPrivateKey(config.privateKeyPem));
    for (const [caller, pem] of Object.entries(config.trustedCallers) as [Service, string][]) {
      trusted.set(caller, ed25519(createPublicKey(pem)));
    }
  } catch {
    throw new CryptoError('invalid_argument');
  }
  identity = { self: config.self, privateKey, trusted };
}

export function reset(): void {
  identity = null;
}

function current(): Identity {
  if (!identity) throw new CryptoError('not_configured');
  return identity;
}

export function issue(audience: Service, op: string, userId?: string, nowMs = Date.now()): string {
  const { self, privateKey } = current();
  const iat = Math.floor(nowMs / 1000);
  const claims = claimsSchema.safeParse({
    iss: self,
    aud: audience,
    op,
    ...(userId === undefined ? {} : { sub: userId }),
    iat,
    exp: iat + LIFETIME_S,
    jti: randomBytes(16).toString('base64url'),
  });
  if (!claims.success || audience === self) throw new CryptoError('invalid_argument');
  const payload = Buffer.from(JSON.stringify(claims.data), 'utf8').toString('base64url');
  const signed = `${PREFIX}.${payload}`;
  return `${signed}.${sign(null, Buffer.from(signed), privateKey).toString('base64url')}`;
}

/** Returns the claims, or throws `invalid_token` for anything not exactly right. */
export function check(token: string, allowed: readonly AllowedCall[], nowMs = Date.now()): ServiceTokenClaims {
  const { self, trusted } = current();
  const invalid = new CryptoError('invalid_token');
  if (token.length > MAX_TOKEN_LENGTH) throw invalid;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== PREFIX) throw invalid;
  const [, payload = '', signature = ''] = parts;

  let claims: ServiceTokenClaims;
  try {
    const parsed = claimsSchema.safeParse(JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')));
    if (!parsed.success) throw invalid;
    claims = parsed.data;
  } catch {
    throw invalid;
  }
  const key = trusted.get(claims.iss);
  if (!key) throw invalid;
  let valid: boolean;
  try {
    valid = verify(null, Buffer.from(`${PREFIX}.${payload}`), key, Buffer.from(signature, 'base64url'));
  } catch {
    valid = false;
  }
  if (!valid) throw invalid;

  const now = Math.floor(nowMs / 1000);
  if (claims.aud !== self) throw invalid;
  if (claims.exp - claims.iat > LIFETIME_S || claims.iat > now + CLOCK_SKEW_S || claims.exp <= now) throw invalid;
  if (!allowed.some((a) => a.caller === claims.iss && a.op === claims.op)) throw invalid;
  return claims;
}
