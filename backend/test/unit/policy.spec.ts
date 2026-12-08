import { generateKeyPairSync } from 'node:crypto';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import {
  configureCrypto,
  configureServiceIdentity,
  issueServiceToken,
  loadSuiteConfig,
  resetCryptoForTests,
} from '../../src/security/crypto';
import { DefaultDenyGuard } from '../../src/security/policy/default-deny.guard';
import { DEVICE_SIGNED_KEY, DeviceSigned } from '../../src/security/policy/device-signed.decorator';
import { Public } from '../../src/security/policy/public.decorator';
import { ServiceCall, serviceClaims } from '../../src/security/policy/service-call.decorator';
import { MemoryKeyProvider } from '../support/memory-key-provider';

// ADR-0008, ADR-0010: every route must declare its protection, and internal routes accept
// only a valid service token from the one caller allowed for that operation.

const keys = () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  return { priv: privateKey.export({ format: 'pem', type: 'pkcs8' }), pub: publicKey.export({ format: 'pem', type: 'spki' }) };
};
const gateway = keys();
const portfolio = keys();
const identity = keys();

class Routes {
  @ServiceCall('gateway', 'auth.sign-in')
  signIn(): void {}
  @Public()
  health(): void {}
  @DeviceSigned('session', class {
    canActivate(): boolean {
      return true;
    }
  })
  me(): void {}
  unmarked(): void {}
}

function contextFor(handler: keyof Routes, headers: Record<string, string> = {}): { ctx: ExecutionContext; req: Request } {
  const req = { headers } as unknown as Request;
  const ctx = {
    getHandler: () => Reflect.get(Routes.prototype, handler) as unknown,
    getClass: () => Routes,
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;
  return { ctx, req };
}

function tokenFrom(self: 'gateway' | 'portfolio', key: { priv: string }, op = 'auth.sign-in'): string {
  configureServiceIdentity({ self, privateKeyPem: key.priv, trustedCallers: {} });
  return issueServiceToken('identity', op);
}

const guard = new DefaultDenyGuard(new Reflector());
const denied = (code: string) => expect.objectContaining({ code: 'unauthenticated', detail: code }) as Error;

beforeEach(() => {
  configureCrypto(new MemoryKeyProvider(), loadSuiteConfig());
});
afterEach(() => {
  resetCryptoForTests();
});

function asIdentity(): void {
  configureServiceIdentity({
    self: 'identity',
    privateKeyPem: identity.priv,
    trustedCallers: { gateway: gateway.pub, portfolio: portfolio.pub },
  });
}

describe('DefaultDenyGuard with real route metadata', () => {
  it('lets public and device-signed routes through, and denies unmarked ones', () => {
    expect(guard.canActivate(contextFor('health').ctx)).toBe(true);
    expect(guard.canActivate(contextFor('me').ctx)).toBe(true);
    expect(Reflect.getMetadata(DEVICE_SIGNED_KEY, Reflect.get(Routes.prototype, 'me') as object)).toBe('session');
    expect(() => guard.canActivate(contextFor('unmarked').ctx)).toThrow(denied('route_not_protected'));
  });

  it('accepts a service call from the allowed caller and exposes its verified claims', () => {
    const token = tokenFrom('gateway', gateway);
    asIdentity();
    const { ctx, req } = contextFor('signIn', { 'x-service-token': token });
    expect(guard.canActivate(ctx)).toBe(true);
    expect(serviceClaims(req)).toMatchObject({ iss: 'gateway', op: 'auth.sign-in' });
  });

  it.each([
    ['no token', () => ({}), 'service_token_missing'],
    ['a forged token', () => ({ 'x-service-token': 'st1.e30.AAAA' }), 'service_token_invalid'],
    ['a trusted service that is not the allowed caller', () => ({ 'x-service-token': tokenFrom('portfolio', portfolio) }), 'service_token_invalid'],
    ['the allowed caller, for another operation', () => ({ 'x-service-token': tokenFrom('gateway', gateway, 'auth.sign-out') }), 'service_token_invalid'],
  ])('denies an internal call with %s', (_name, headers, detail) => {
    const h = headers();
    asIdentity();
    const { ctx, req } = contextFor('signIn', h);
    expect(() => guard.canActivate(ctx)).toThrow(denied(detail));
    expect(() => serviceClaims(req)).toThrow();
  });

  it('denies a header sent twice (an array), rather than picking one', () => {
    const token = tokenFrom('gateway', gateway);
    asIdentity();
    const { ctx } = contextFor('signIn', { 'x-service-token': [token, token] } as unknown as Record<string, string>);
    expect(() => guard.canActivate(ctx)).toThrow(denied('service_token_missing'));
  });
});
