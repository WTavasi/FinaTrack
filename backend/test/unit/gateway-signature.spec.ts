import { generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { DeviceSignatureGuard, verified } from '../../src/apps/gateway/device-signature.guard';
import type { EdgeStore } from '../../src/apps/gateway/edge-store';
import type { InternalClient } from '../../src/common/internal-http/internal-client';
import { configureCrypto, loadSuiteConfig, requestSigningInput, resetCryptoForTests } from '../../src/security/crypto';
import { DEVICE_SIGNED_KEY } from '../../src/security/policy/device-signed.decorator';
import { MemoryKeyProvider } from '../support/memory-key-provider';

// ADR-0004, ADR-0020: every gateway request is signed by the device key, fresh, single use and
// rate limited. These are the auth-bypass and replay cases; the happy path also runs end to
// end in infra/scripts/auth-flow.mjs.

const device = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const DEVICE_KEY = device.publicKey.export({ format: 'der', type: 'spki' }).toString('base64url');
const other = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const TOKEN = randomBytes(32).toString('base64url');

class FakeEdge {
  nonces = new Set<string>();
  counts = new Map<string, number>();
  limits: [string, number][] = [];
  down = false;
  claimNonce(nonce: string): Promise<boolean> {
    if (this.down) return Promise.reject(new Error('redis down'));
    const fresh = !this.nonces.has(nonce);
    this.nonces.add(nonce);
    return Promise.resolve(fresh);
  }
  withinLimit(group: string, keyHash: string, limit: number): Promise<boolean> {
    if (this.down) return Promise.reject(new Error('redis down'));
    const key = `${group}:${keyHash}`;
    const count = (this.counts.get(key) ?? 0) + 1;
    this.counts.set(key, count);
    this.limits.push([group, limit]);
    return Promise.resolve(count <= limit);
  }
}

interface Signed {
  method?: string;
  path?: string;
  body?: string;
  timestamp?: string;
  /** Seconds from now, worked out when the request is built (not when the table is). */
  skewS?: number;
  nonce?: string;
  key?: typeof device.privateKey;
  headers?: Record<string, string | undefined>;
  ip?: string;
}

function request(opts: Signed = {}): Request {
  const method = opts.method ?? 'POST';
  const path = opts.path ?? '/v1/sign-in';
  const body = Buffer.from(opts.body ?? '{"email":"amina@example.com"}');
  const timestamp = opts.timestamp ?? String(Math.floor(Date.now() / 1000) + (opts.skewS ?? 0));
  const nonce = opts.nonce ?? randomBytes(16).toString('base64url');
  const input = requestSigningInput({ method, path, timestamp, nonce, body });
  const signature = sign('sha256', input, opts.key ?? device.privateKey).toString('base64url');
  const all: Record<string, string | undefined> = {
    'x-jamo-timestamp': timestamp,
    'x-jamo-nonce': nonce,
    'x-jamo-signature': signature,
    'x-jamo-device-key': DEVICE_KEY,
    ...opts.headers,
  };
  const headers = Object.fromEntries(Object.entries(all).filter(([, v]) => v !== undefined));
  return {
    method,
    path: path.split('?')[0],
    originalUrl: path,
    headers,
    rawBody: body,
    socket: { remoteAddress: opts.ip ?? '203.0.113.9' },
  } as unknown as Request;
}

function contextFor(mode: unknown, req: Request): ExecutionContext {
  const handler = () => undefined;
  if (mode !== undefined) Reflect.defineMetadata(DEVICE_SIGNED_KEY, mode, handler);
  return {
    getHandler: () => handler,
    getClass: () => Object,
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;
}

let edge: FakeEdge;
let identityCalls: unknown[][];
let resolve: () => Promise<unknown>;
let guard: DeviceSignatureGuard;

beforeEach(() => {
  configureCrypto(new MemoryKeyProvider(), loadSuiteConfig());
  edge = new FakeEdge();
  identityCalls = [];
  resolve = () => Promise.resolve({ userId: 'u1', sessionId: 's1', devicePublicKey: DEVICE_KEY, aal: 2 });
  const identity = {
    call: (...args: unknown[]) => {
      identityCalls.push(args);
      return resolve();
    },
  } as unknown as InternalClient;
  guard = new DeviceSignatureGuard(new Reflector(), edge as unknown as EdgeStore, identity);
});
afterEach(() => {
  resetCryptoForTests();
});

const denied = (detail: string) => expect.objectContaining({ code: 'unauthenticated', detail }) as Error;

describe('DeviceSignatureGuard before sign-in (device-key)', () => {
  it('accepts a correctly signed request and records the device key', async () => {
    const req = request();
    await expect(guard.canActivate(contextFor('device-key', req))).resolves.toBe(true);
    expect(verified(req)).toEqual({ deviceKey: DEVICE_KEY });
  });

  it('refuses a replayed request, even within the clock window', async () => {
    const nonce = randomBytes(16).toString('base64url');
    await guard.canActivate(contextFor('device-key', request({ nonce })));
    await expect(guard.canActivate(contextFor('device-key', request({ nonce })))).rejects.toThrow(denied('nonce_replayed'));
  });

  it.each<[string, Signed, string]>([
    ['an old timestamp', { skewS: -120 }, 'timestamp_invalid'],
    ['a future timestamp', { skewS: 120 }, 'timestamp_invalid'],
    ['a timestamp that is not 10 digits', { timestamp: '1.8e9' }, 'timestamp_invalid'],
    ['no timestamp', { headers: { 'x-jamo-timestamp': undefined } }, 'timestamp_invalid'],
    ['a short nonce', { nonce: 'abc' }, 'signature_headers_invalid'],
    ['no signature', { headers: { 'x-jamo-signature': undefined } }, 'signature_headers_invalid'],
    ['no device key', { headers: { 'x-jamo-device-key': undefined } }, 'device_key_missing'],
    ['a signature from another key', { key: other.privateKey }, 'signature_invalid'],
  ])('refuses %s', async (_name, opts, detail) => {
    await expect(guard.canActivate(contextFor('device-key', request(opts)))).rejects.toThrow(denied(detail));
  });

  it('refuses when the body, path or method differs from what was signed', async () => {
    for (const change of [{ rawBody: Buffer.from('{"email":"eve@example.com"}') }, { originalUrl: '/v1/sign-in?x=1' }, { method: 'PUT' }]) {
      const req = Object.assign(request(), change);
      await expect(guard.canActivate(contextFor('device-key', req))).rejects.toThrow(denied('signature_invalid'));
    }
  });

  it('accepts timestamps just inside the window', async () => {
    for (const skewS of [-55, 55]) await expect(guard.canActivate(contextFor('device-key', request({ skewS })))).resolves.toBe(true);
  });

  it('claims the nonce only after the signature is valid', async () => {
    const nonce = randomBytes(16).toString('base64url');
    await expect(guard.canActivate(contextFor('device-key', request({ nonce, key: other.privateKey })))).rejects.toThrow();
    await expect(guard.canActivate(contextFor('device-key', request({ nonce })))).resolves.toBe(true);
  });

  it('limits sign-in to 10 a minute per address, sign-up separately to 30', async () => {
    for (let i = 0; i < 10; i += 1) await guard.canActivate(contextFor('device-key', request()));
    await expect(guard.canActivate(contextFor('device-key', request()))).rejects.toMatchObject({ code: 'rate_limited' });
    await expect(guard.canActivate(contextFor('device-key', request({ path: '/v1/signup/start' })))).resolves.toBe(true);
    await expect(guard.canActivate(contextFor('device-key', request({ ip: '198.51.100.7' })))).resolves.toBe(true);
    expect(edge.limits).toContainEqual(['sign-up-ip', 30]);
    // Only keyed hashes of addresses are stored.
    expect([...edge.counts.keys()].join()).not.toContain('203.0.113.9');
  });

  it('fails closed when the edge store is down, and for routes without a known mode', async () => {
    edge.down = true;
    await expect(guard.canActivate(contextFor('device-key', request()))).rejects.toThrow('redis down');
    edge.down = false;
    for (const mode of [undefined, 'public', true]) {
      await expect(guard.canActivate(contextFor(mode, request()))).rejects.toThrow(denied('signing_mode_unknown'));
    }
    expect(() => verified(request())).toThrow(denied('request_not_verified'));
  });
});

describe('DeviceSignatureGuard with a session', () => {
  const sessionRequest = (opts: Signed = {}) =>
    request({ path: '/v1/me', method: 'GET', body: '', ...opts, headers: { 'x-jamo-device-key': undefined, authorization: `Bearer ${TOKEN}`, ...opts.headers } });

  it('takes the device key from the session, never from the request', async () => {
    const req = sessionRequest({ headers: { 'x-jamo-device-key': other.publicKey.export({ format: 'der', type: 'spki' }).toString('base64url') } });
    await expect(guard.canActivate(contextFor('session', req))).resolves.toBe(true);
    expect(verified(req)).toMatchObject({ deviceKey: DEVICE_KEY, session: { userId: 'u1', token: TOKEN } });
    expect(identityCalls[0]).toEqual(['POST', '/internal/sessions/resolve', 'sessions.resolve', { headers: { 'x-session-token': TOKEN } }]);
  });

  it('refuses a stolen token used from another device', async () => {
    await expect(guard.canActivate(contextFor('session', sessionRequest({ key: other.privateKey })))).rejects.toThrow(denied('signature_invalid'));
  });

  it.each([['none', undefined], ['not bearer', `Basic ${TOKEN}`], ['too short', 'Bearer abc'], ['two tokens', `Bearer ${TOKEN} ${TOKEN}`]])(
    'refuses a malformed authorization header (%s) without asking identity',
    async (_name, authorization) => {
      await expect(guard.canActivate(contextFor('session', sessionRequest({ headers: { authorization } })))).rejects.toThrow(
        denied('session_token_missing'),
      );
      expect(identityCalls).toHaveLength(0);
    },
  );

  it('passes on identity refusing the session', async () => {
    resolve = () => Promise.reject(Object.assign(new Error('x'), { code: 'unauthenticated' }));
    await expect(guard.canActivate(contextFor('session', sessionRequest()))).rejects.toMatchObject({ code: 'unauthenticated' });
  });

  it('limits each session to 300 a minute', async () => {
    for (let i = 0; i < 300; i += 1) await guard.canActivate(contextFor('session', sessionRequest()));
    await expect(guard.canActivate(contextFor('session', sessionRequest()))).rejects.toMatchObject({ code: 'rate_limited', detail: 'session_limit' });
  });
});
