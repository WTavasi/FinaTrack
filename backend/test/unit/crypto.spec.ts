import {
  CryptoError,
  decodeEnvelope,
  decryptField,
  encodeEnvelope,
  encryptField,
  hashPassword,
  keyedHash,
  loadSuiteConfig,
  parseEnvelope,
  parseSuiteConfig,
  randomToken,
  requireActiveSuite,
  shredKey,
  signPayload,
  verifyPassword,
  verifySignature,
} from '../../src/security/crypto';

const validEnvelope = {
  v: 1,
  suite: 'fld-aes256gcm-v1',
  kid: 'vault:transit/user-dek/3',
  nonce: 'bm9uY2U',
  ct: 'Y2lwaGVydGV4dA',
} as const;

describe('randomToken', () => {
  it('returns base64url of the requested length', () => {
    const token = randomToken(32);
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(Buffer.from(token, 'base64url')).toHaveLength(32);
  });

  it('does not repeat', () => {
    const tokens = new Set(Array.from({ length: 1000 }, () => randomToken(16)));
    expect(tokens.size).toBe(1000);
  });

  it.each([0, 8, 15, 65, 1.5, Number.NaN, -1])('rejects %p bytes', (bytes) => {
    expect(() => randomToken(bytes)).toThrow(CryptoError);
  });
});

describe('operations that need keys fail closed in Phase 0 (ADR-0010)', () => {
  const ctx = { table: 'users', column: 'email', ownerId: 'u' };
  const cases: [string, () => Promise<unknown>][] = [
    ['encryptField', () => encryptField('x', ctx)],
    ['decryptField', () => decryptField(parseEnvelope(validEnvelope), ctx)],
    ['signPayload', () => signPayload(new Uint8Array([1]), 'export')],
    ['verifySignature', () => verifySignature(new Uint8Array([1]), parseEnvelope(validEnvelope), 'export')],
    ['hashPassword', () => hashPassword('correct horse battery')],
    ['verifyPassword', () => verifyPassword('correct horse battery', null)],
    ['keyedHash', () => keyedHash('a@example.com', 'email-lookup')],
    ['shredKey', () => shredKey('kid')],
  ];

  it.each(cases)('%s rejects with not_configured, never a value', async (_name, call) => {
    await expect(call()).rejects.toMatchObject({ name: 'CryptoError', reason: 'not_configured' });
  });
});

describe('envelopes (ADR-0007)', () => {
  it('round-trips', () => {
    expect(decodeEnvelope(encodeEnvelope(parseEnvelope(validEnvelope)))).toEqual(validEnvelope);
  });

  it.each([
    ['unknown suite', { ...validEnvelope, suite: 'fld-rot13-v1' }],
    ['unknown version', { ...validEnvelope, v: 2 }],
    ['extra field', { ...validEnvelope, plaintext: 'oops' }],
    ['missing ct', { ...validEnvelope, ct: undefined }],
    ['non-base64url nonce', { ...validEnvelope, nonce: 'a+b/' }],
    ['not an object', 'string'],
  ])('rejects %s', (_label, raw) => {
    expect(() => parseEnvelope(raw)).toThrow(CryptoError);
  });

  it('rejects malformed JSON', () => {
    expect(() => decodeEnvelope('{not json')).toThrow(CryptoError);
  });
});

describe('suite configuration', () => {
  const config = loadSuiteConfig();

  it('loads the committed crypto-suites.yaml', () => {
    expect(config.defaults['field-encryption']).toBe('fld-aes256gcm-v1');
  });

  it('allows active suites and refuses planned ones for new data', () => {
    expect(requireActiveSuite(config, 'sig-ed25519-v1').status).toBe('active');
    expect(() => requireActiveSuite(config, 'sig-hybrid-ed25519-mldsa65-v1')).toThrow(
      expect.objectContaining({ reason: 'suite_not_active' }) as Error,
    );
    expect(() => requireActiveSuite(config, 'nope')).toThrow(
      expect.objectContaining({ reason: 'unsupported_suite' }) as Error,
    );
  });

  const suite = { id: 'sig-ed25519-v1', purpose: 'signature', algorithms: ['Ed25519'], status: 'active' };

  it.each([
    ['a default pointing at a planned suite', { version: 1, defaults: { signature: 'sig-ed25519-v1' }, suites: [{ ...suite, status: 'planned' }] }],
    ['a default for the wrong purpose', { version: 1, defaults: { password: 'sig-ed25519-v1' }, suites: [suite] }],
    ['a duplicate suite', { version: 1, defaults: {}, suites: [suite, suite] }],
    ['an unknown key', { version: 1, defaults: {}, suites: [suite], extra: true }],
  ])('rejects %s', (_label, raw) => {
    expect(() => parseSuiteConfig(raw)).toThrow(CryptoError);
  });
});
