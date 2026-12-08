import { generateKeyPairSync, sign } from 'node:crypto';
import {
  CryptoError,
  configureCrypto,
  decryptField,
  encryptField,
  hashPassword,
  isDevicePublicKey,
  keyedHash,
  loadSuiteConfig,
  needsRehash,
  parseSuiteConfig,
  resetCryptoForTests,
  shredKey,
  signPayload,
  verifyDeviceSignature,
  verifyPassword,
  verifySignature,
  type Envelope,
} from '../../src/security/crypto';
import { MemoryKeyProvider } from '../support/memory-key-provider';

const USER = '0b9e1c2a-4f5d-4e6a-8b7c-1d2e3f4a5b6c';
const OTHER = '7f6e5d4c-3b2a-4190-8f7e-6d5c4b3a2918';
const ctx = { table: 'users', column: 'email', ownerId: USER };

let provider: MemoryKeyProvider;

beforeEach(() => {
  provider = new MemoryKeyProvider();
  configureCrypto(provider, loadSuiteConfig());
});

afterEach(() => {
  resetCryptoForTests();
});

describe('passwords (ADR-0006)', () => {
  it('hashes in PHC format with the current parameters and verifies', async () => {
    const hash = await hashPassword('correct horse battery staple');
    expect(hash).toMatch(/^\$argon2id\$v=19\$m=65536,t=3,p=1\$/);
    expect(await verifyPassword('correct horse battery staple', hash)).toBe(true);
    expect(await verifyPassword('correct horse battery stapl', hash)).toBe(false);
    expect(needsRehash(hash)).toBe(false);
  });

  it('uses a new salt every time', async () => {
    expect(await hashPassword('same password here')).not.toBe(await hashPassword('same password here'));
  });

  it('returns false for an unknown user (dummy hash), never throws', async () => {
    await expect(verifyPassword('anything at all', null)).resolves.toBe(false);
  });

  it('treats malformed or hostile stored hashes as a mismatch', async () => {
    for (const stored of ['', 'plaintext', '$argon2id$v=19$m=99999999,t=3,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA']) {
      await expect(verifyPassword('anything at all', stored)).resolves.toBe(false);
      expect(needsRehash(stored)).toBe(true);
    }
  });

  it('flags older parameters for rehashing', () => {
    expect(needsRehash('$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA')).toBe(true);
  });

  it('refuses new work when too many hashes are queued (memory protection)', async () => {
    const results = await Promise.allSettled(Array.from({ length: 72 }, () => hashPassword('queued password 1')));
    expect(results.some((r) => r.status === 'rejected' && (r.reason as CryptoError).reason === 'busy')).toBe(true);
    expect(results.filter((r) => r.status === 'fulfilled').length).toBeGreaterThanOrEqual(68);
  }, 30_000);

  it('refuses empty and over-long passwords when hashing', async () => {
    await expect(hashPassword('')).rejects.toBeInstanceOf(CryptoError);
    await expect(hashPassword('a'.repeat(129))).rejects.toBeInstanceOf(CryptoError);
  });

  it('an over-long password never verifies', async () => {
    const hash = await hashPassword('a'.repeat(128));
    await expect(verifyPassword('a'.repeat(129), hash)).resolves.toBe(false);
  });
});

describe('field encryption (ADR-0007, ADR-0012)', () => {
  it('round-trips and is non-deterministic', async () => {
    const a = await encryptField('amina@example.com', ctx);
    const b = await encryptField('amina@example.com', ctx);
    expect(a.ct).not.toBe(b.ct);
    expect(a).toMatchObject({ v: 1, suite: 'fld-aes256gcm-v1', kid: `dek:${USER}:1` });
    expect(await decryptField(a, ctx)).toBe('amina@example.com');
    expect(JSON.stringify(a)).not.toContain('amina');
  });

  it('fails when the ciphertext is altered', async () => {
    const envelope = await encryptField('secret', ctx);
    const ct = Buffer.from(envelope.ct, 'base64url');
    ct[0] = (ct[0] ?? 0) ^ 1;
    await expect(decryptField({ ...envelope, ct: ct.toString('base64url') }, ctx)).rejects.toMatchObject({ reason: 'decryption_failed' });
  });

  it.each([
    ['another column', { ...ctx, column: 'preferred_name' }],
    ['another table', { ...ctx, table: 'devices' }],
  ])('fails in %s (context is bound)', async (_name, other) => {
    const envelope = await encryptField('secret', ctx);
    await expect(decryptField(envelope, other)).rejects.toMatchObject({ reason: 'decryption_failed' });
  });

  it("cannot be decrypted as another user's data", async () => {
    await encryptField('theirs', { ...ctx, ownerId: OTHER });
    const mine = await encryptField('mine', ctx);
    await expect(decryptField(mine, { ...ctx, ownerId: OTHER })).rejects.toBeInstanceOf(CryptoError);
  });

  it('is unreadable after the owner is shredded', async () => {
    const envelope = await encryptField('gone', ctx);
    await shredKey(USER);
    await expect(decryptField(envelope, ctx)).rejects.toMatchObject({ reason: 'key_unavailable' });
  });

  it('refuses to shred the global key or a malformed owner', async () => {
    await expect(shredKey('global')).rejects.toMatchObject({ reason: 'invalid_argument' });
    await expect(shredKey('../etc')).rejects.toMatchObject({ reason: 'invalid_argument' });
  });

  it('refuses odd table or column names (they become part of the AAD)', async () => {
    await expect(encryptField('x', { ...ctx, table: 'Users; DROP' })).rejects.toMatchObject({ reason: 'invalid_argument' });
  });

  it('refuses an envelope made under a different key id', async () => {
    const envelope = await encryptField('x', ctx);
    await expect(decryptField({ ...envelope, kid: `dek:${USER}:2` }, ctx)).rejects.toMatchObject({ reason: 'decryption_failed' });
  });

  it('rejects envelopes without a nonce or with another suite', async () => {
    const envelope = await encryptField('x', ctx);
    const noNonce: Envelope = { v: envelope.v, suite: envelope.suite, kid: envelope.kid, ct: envelope.ct };
    await expect(decryptField(noNonce, ctx)).rejects.toMatchObject({ reason: 'invalid_envelope' });
    await expect(decryptField({ ...envelope, suite: 'sig-ed25519-v1' }, ctx)).rejects.toMatchObject({ reason: 'unsupported_suite' });
  });

  it('fails closed when the key store is down', async () => {
    provider.failing = true;
    await expect(encryptField('x', ctx)).rejects.toMatchObject({ reason: 'key_unavailable' });
  });

  it('refuses a planned (not yet active) default suite', () => {
    const config = loadSuiteConfig();
    const planned = parseSuiteConfig({
      ...config,
      defaults: {},
      suites: config.suites.map((s) => (s.id === 'fld-aes256gcm-v1' ? { ...s, status: 'planned' } : s)),
    });
    expect(() => {
      configureCrypto(provider, planned);
    }).toThrow(CryptoError);
  });
});

describe('keyed hashes', () => {
  it('is deterministic per purpose and differs between purposes', async () => {
    const a = await keyedHash('amina@example.com', 'email-lookup');
    expect(await keyedHash('amina@example.com', 'email-lookup')).toBe(a);
    expect(await keyedHash('amina@example.com', 'session-token')).not.toBe(a);
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('audit pseudonyms become unlinkable after shredding (ADR-0011)', async () => {
    const before = await keyedHash(USER, 'audit-actor');
    expect(await keyedHash(USER, 'audit-actor')).toBe(before);
    await shredKey(USER);
    // A new key is created on next use, so the old pseudonym can no longer be recomputed.
    expect(await keyedHash(USER, 'audit-actor')).not.toBe(before);
  });

  it('rejects empty input', async () => {
    await expect(keyedHash('', 'email-lookup')).rejects.toBeInstanceOf(CryptoError);
  });
});

describe('signatures (audit checkpoints)', () => {
  const data = new TextEncoder().encode('checkpoint 42');

  it('signs and verifies', async () => {
    const signature = await signPayload(data, 'audit-checkpoint');
    expect(signature).toMatchObject({ suite: 'sig-ed25519-v1', kid: 'transit:sig-audit-checkpoint:1' });
    expect(await verifySignature(data, signature, 'audit-checkpoint')).toBe(true);
  });

  it('rejects altered data, another purpose and another suite', async () => {
    const signature = await signPayload(data, 'audit-checkpoint');
    expect(await verifySignature(new TextEncoder().encode('checkpoint 43'), signature, 'audit-checkpoint')).toBe(false);
    expect(await verifySignature(data, signature, 'export')).toBe(false);
    expect(await verifySignature(data, { ...signature, suite: 'sig-ecdsa-p256-v1' }, 'audit-checkpoint')).toBe(false);
  });

  it('fails closed for purposes without a key', async () => {
    await expect(signPayload(data, 'export')).rejects.toMatchObject({ reason: 'not_configured' });
  });
});

describe('device request signatures (ADR-0004)', () => {
  const device = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const spki = device.publicKey.export({ format: 'der', type: 'spki' }).toString('base64url');
  const message = new TextEncoder().encode('POST\n/v1/accounts\n...');
  const signature = sign('sha256', message, { key: device.privateKey, dsaEncoding: 'der' }).toString('base64url');

  it('accepts a valid signature from the registered key', () => {
    expect(isDevicePublicKey(spki)).toBe(true);
    expect(verifyDeviceSignature(message, signature, spki)).toBe(true);
  });

  it('rejects another message, another key and garbage', () => {
    const other = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).publicKey.export({ format: 'der', type: 'spki' }).toString('base64url');
    expect(verifyDeviceSignature(new TextEncoder().encode('GET\n/'), signature, spki)).toBe(false);
    expect(verifyDeviceSignature(message, signature, other)).toBe(false);
    expect(verifyDeviceSignature(message, 'not-a-signature', spki)).toBe(false);
    expect(verifyDeviceSignature(message, signature, 'not-a-key')).toBe(false);
  });

  it('only accepts P-256 keys', () => {
    const p384 = generateKeyPairSync('ec', { namedCurve: 'secp384r1' }).publicKey.export({ format: 'der', type: 'spki' }).toString('base64url');
    const ed = generateKeyPairSync('ed25519').publicKey.export({ format: 'der', type: 'spki' }).toString('base64url');
    expect(isDevicePublicKey(p384)).toBe(false);
    expect(isDevicePublicKey(ed)).toBe(false);
  });
});
