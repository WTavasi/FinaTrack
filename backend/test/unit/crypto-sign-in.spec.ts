import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import {
  checkNewPassword,
  checkServiceToken,
  configureCrypto,
  configureServiceIdentity,
  issueServiceToken,
  keyedHash,
  LocalKeyProvider,
  isDevicePublicKey,
  loadSuiteConfig,
  newRecoveryCode,
  newTotpSecret,
  randomDigits,
  randomId,
  requestSigningInput,
  openQueueMessage,
  resetCryptoForTests,
  sealQueueMessage,
  signPayload,
  verifyDeviceSignature,
  verifyTotp,
  type AllowedCall,
} from '../../src/security/crypto';
import { codeAt } from '../../src/security/crypto/totp';
import { MemoryKeyProvider } from '../support/memory-key-provider';

// Crypto added for sign-up and sign-in (ADR-0005, ADR-0006, ADR-0008, ADR-0026).

const pem = () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  return {
    privateKeyPem: privateKey.export({ format: 'pem', type: 'pkcs8' }),
    publicKeyPem: publicKey.export({ format: 'pem', type: 'spki' }),
  };
};
const gateway = pem();
const identity = pem();
const USER = '0b9e1c2a-4f5d-4e6a-8b7c-1d2e3f4a5b6c';

beforeEach(() => {
  configureCrypto(new MemoryKeyProvider(), loadSuiteConfig());
});
afterEach(() => {
  resetCryptoForTests();
});

describe('TOTP (RFC 6238, otp-totp-sha1-v1)', () => {
  // RFC 6238 appendix B, SHA-1 secret "12345678901234567890", last 6 of the 8-digit codes.
  const RFC_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'; // gitleaks:allow (public RFC 6238 test vector)
  it.each([
    [59, '287082'],
    [1111111109, '081804'],
    [1234567890, '005924'],
    [2000000000, '279037'],
  ])('matches the RFC vector at t=%i', (t, code) => {
    expect(codeAt(RFC_SECRET, Math.floor(t / 30))).toBe(code);
  });

  it('accepts the current and adjacent steps, then never the same step again', () => {
    const { secret, uri } = newTotpSecret('amina@example.com');
    expect(uri).toMatch(/^otpauth:\/\/totp\/FinaTrack%3Aamina%40example\.com\?secret=[A-Z2-7]{32}&issuer=FinaTrack/);
    const now = 1_800_000_000_000;
    const step = Math.floor(now / 30_000);
    expect(verifyTotp(secret, codeAt(secret, step), null, now)).toBe(step);
    expect(verifyTotp(secret, codeAt(secret, step - 1), null, now)).toBe(step - 1);
    expect(verifyTotp(secret, codeAt(secret, step), step, now)).toBeNull();
    expect(verifyTotp(secret, codeAt(secret, step - 2), null, now)).toBeNull();
    expect(verifyTotp(secret, '12345', null, now)).toBeNull();
    expect(verifyTotp(secret, 'abcdef', null, now)).toBeNull();
  });
});

describe('new-password policy (ADR-0006, ADR-0026)', () => {
  it('refuses short, over-long and breached passwords, whatever their case', () => {
    expect(checkNewPassword('short pass')).toBe('too_short');
    expect(checkNewPassword('x'.repeat(129))).toBe('too_long');
    expect(checkNewPassword('password1234')).toBe('breached');
    expect(checkNewPassword('PassWord1234')).toBe('breached');
    for (const common of ['qwertyuiop123', '1q2w3e4r5t6y', 'iloveyou1234']) expect(checkNewPassword(common)).toBe('breached');
    expect(checkNewPassword('orange tractor wobbles quietly')).toBeNull();
  });
});

describe('service tokens (ADR-0008, ADR-0026)', () => {
  const allowed: AllowedCall[] = [{ caller: 'gateway', op: 'auth.sign-in' }];

  function as(self: 'gateway' | 'identity'): void {
    configureServiceIdentity({
      self,
      privateKeyPem: (self === 'gateway' ? gateway : identity).privateKeyPem,
      trustedCallers: self === 'identity' ? { gateway: gateway.publicKeyPem } : { identity: identity.publicKeyPem },
    });
  }

  it('accepts a token from an allowed caller for an allowed operation', () => {
    as('gateway');
    const token = issueServiceToken('identity', 'auth.sign-in', USER);
    as('identity');
    expect(checkServiceToken(token, allowed)).toMatchObject({ iss: 'gateway', aud: 'identity', op: 'auth.sign-in', sub: USER });
  });

  it.each([
    ['another operation', () => issueServiceToken('identity', 'auth.sign-out')],
    ['another audience', () => issueServiceToken('audit-sink', 'auth.sign-in')],
  ])('refuses %s', (_name, make) => {
    as('gateway');
    const token = make();
    as('identity');
    expect(() => checkServiceToken(token, allowed)).toThrow(expect.objectContaining({ reason: 'invalid_token' }) as Error);
  });

  it('refuses tampered, expired, untrusted and malformed tokens', () => {
    as('gateway');
    const token = issueServiceToken('identity', 'auth.sign-in');
    as('identity');
    const [prefix, payload, sig] = token.split('.') as [string, string, string];
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString()) as Record<string, unknown>;
    const forged = Buffer.from(JSON.stringify({ ...claims, op: 'auth.sign-in', sub: USER })).toString('base64url');
    for (const bad of [`${prefix}.${forged}.${sig}`, 'st1.x.y', 'nope', 'a'.repeat(3000), `${token}x`]) {
      expect(() => checkServiceToken(bad, allowed)).toThrow();
    }
    // identity's own key is not on its trusted list, so it cannot call itself as "gateway".
    configureServiceIdentity({ self: 'gateway', privateKeyPem: identity.privateKeyPem, trustedCallers: {} });
    const impostor = issueServiceToken('identity', 'auth.sign-in');
    as('identity');
    expect(() => checkServiceToken(impostor, allowed)).toThrow();

    jest.useFakeTimers({ now: Date.now() + 301_000 });
    try {
      expect(() => checkServiceToken(token, allowed)).toThrow();
    } finally {
      jest.useRealTimers();
    }
  });

  it('fails closed before configuration', () => {
    resetCryptoForTests();
    configureCrypto(new MemoryKeyProvider(), loadSuiteConfig());
    expect(() => issueServiceToken('identity', 'auth.sign-in')).toThrow(expect.objectContaining({ reason: 'not_configured' }) as Error);
  });
});

describe('queue messages (ADR-0026)', () => {
  it('round-trips, and is bound to its message id', async () => {
    const id = randomUUID();
    const sealed = await sealQueueMessage('mail', id, '{"to":"amina@example.com"}');
    expect(sealed).not.toContain('amina');
    expect(await openQueueMessage('mail', id, sealed)).toBe('{"to":"amina@example.com"}');
    await expect(openQueueMessage('mail', randomUUID(), sealed)).rejects.toMatchObject({ reason: 'decryption_failed' });
  });

  it('refuses empty messages and odd ids', async () => {
    await expect(sealQueueMessage('mail', randomUUID(), '')).rejects.toMatchObject({ reason: 'invalid_argument' });
    await expect(sealQueueMessage('mail', 'not-an-id', 'x')).rejects.toMatchObject({ reason: 'invalid_argument' });
  });
});

describe('gateway local key provider (ADR-0020, ADR-0026)', () => {
  it('serves keyed hashes only; everything else fails closed', async () => {
    resetCryptoForTests();
    configureCrypto(new LocalKeyProvider(Buffer.alloc(32, 7)), loadSuiteConfig());
    expect(await keyedHash('203.0.113.9', 'rate-limit')).toMatch(/^[A-Za-z0-9_-]{43}$/);
    await expect(keyedHash(USER, 'audit-actor')).rejects.toMatchObject({ reason: 'key_unavailable' });
    await expect(signPayload(new Uint8Array([1]), 'audit-checkpoint')).rejects.toMatchObject({ reason: 'not_configured' });
    await expect(sealQueueMessage('mail', randomUUID(), 'x')).rejects.toMatchObject({ reason: 'not_configured' });
    expect(() => new LocalKeyProvider(Buffer.alloc(16))).toThrow();
  });
});

describe('request signing (ADR-0004)', () => {
  const device = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const spki = device.publicKey.export({ format: 'der', type: 'spki' }).toString('base64url');
  const parts = { method: 'POST', path: '/v1/sign-in', timestamp: '1800000000', nonce: 'n'.repeat(22), body: Buffer.from('{}') };

  it('builds the exact string the device signs', () => {
    expect(requestSigningInput(parts).toString()).toBe(
      'FT-SIG-V1\nPOST\n/v1/sign-in\n1800000000\nnnnnnnnnnnnnnnnnnnnnnn\nRBNvo1WzZ4oRRq0W9-hknpT7T8If536DEMBg9hyq_4o',
    );
  });

  it('accepts a P-256 signature over that string and nothing else', () => {
    const data = requestSigningInput(parts);
    const signature = sign('sha256', data, device.privateKey).toString('base64url');
    expect(isDevicePublicKey(spki)).toBe(true);
    expect(verifyDeviceSignature(data, signature, spki)).toBe(true);
    expect(verifyDeviceSignature(requestSigningInput({ ...parts, path: '/v1/me' }), signature, spki)).toBe(false);
    expect(verifyDeviceSignature(data, 'AAAA', spki)).toBe(false);
  });

  it('refuses keys that are not P-256', () => {
    const ed = generateKeyPairSync('ed25519').publicKey.export({ format: 'der', type: 'spki' }).toString('base64url');
    expect(isDevicePublicKey(ed)).toBe(false);
    expect(isDevicePublicKey('not-a-key')).toBe(false);
    expect(verifyDeviceSignature(Buffer.from('x'), 'AAAA', ed)).toBe(false);
  });
});

describe('random codes', () => {
  it('makes numeric codes of 6 to 10 digits only', () => {
    expect(randomDigits(6)).toMatch(/^\d{6}$/);
    expect(randomDigits(10)).toMatch(/^\d{10}$/);
    for (const bad of [5, 11, 6.5]) expect(() => randomDigits(bad)).toThrow(expect.objectContaining({ reason: 'invalid_argument' }) as Error);
  });

  it('makes recovery codes without look-alike letters, and v4 ids', () => {
    const codes = new Set(Array.from({ length: 200 }, () => newRecoveryCode()));
    expect(codes.size).toBe(200);
    for (const code of codes) expect(code).toMatch(/^[0-9a-hjkmnp-tv-z]{5}-[0-9a-hjkmnp-tv-z]{5}$/);
    expect(randomId()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});

describe('fail-closed edges', () => {
  it('refuses a TOTP secret that is not base32', () => {
    expect(() => codeAt('lowercase-not-base32', 1)).toThrow(expect.objectContaining({ reason: 'invalid_argument' }) as Error);
  });

  it('refuses service identities with keys that are not Ed25519 PEM', () => {
    const ec = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ format: 'pem', type: 'pkcs8' });
    for (const privateKeyPem of ['not pem', ec]) {
      expect(() => {
        configureServiceIdentity({ self: 'gateway', privateKeyPem, trustedCallers: {} });
      }).toThrow();
    }
    expect(() => {
      configureServiceIdentity({ self: 'identity', privateKeyPem: identity.privateKeyPem, trustedCallers: { gateway: 'not pem' } });
    }).toThrow(expect.objectContaining({ reason: 'invalid_argument' }) as Error);
  });

  it('the gateway key provider refuses every operation but the global keyed hash', async () => {
    const local = new LocalKeyProvider(Buffer.alloc(32, 7));
    await expect(local.publicKey()).rejects.toMatchObject({ reason: 'not_configured' });
    await expect(local.shred()).rejects.toMatchObject({ reason: 'not_configured' });
    await expect(local.open()).rejects.toMatchObject({ reason: 'not_configured' });
  });
});
