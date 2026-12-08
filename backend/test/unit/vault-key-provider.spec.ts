import { generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  configureCrypto,
  decryptField,
  encryptField,
  loadSuiteConfig,
  resetCryptoForTests,
  shredKey,
  signPayload,
  verifySignature,
  VaultClient,
  VaultKeyProvider,
} from '../../src/security/crypto';

// A fake Vault that implements just the endpoints the provider uses, so the client's
// request handling and the provider's fail-closed behaviour are tested without a server.

const USER = '0b9e1c2a-4f5d-4e6a-8b7c-1d2e3f4a5b6c';
const ctx = { table: 'users', column: 'email', ownerId: USER };

class FakeVault {
  transitKeys = new Map<string, Buffer>(); // owner-<id> -> wrapping key (unused, presence only)
  kv = new Map<string, string>();
  dataKeys = new Map<string, Buffer>(); // wrapped ciphertext -> plaintext DEK
  signing = generateKeyPairSync('ed25519');
  logins = 0;
  down = false;
  expireNextToken = false;
  /** Simulates another process creating the same owner's key at the same moment. */
  raceOwner: string | null = null;

  handle = async (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const href = typeof url === 'string' ? url : url instanceof URL ? url.href : url.url;
    if (this.down) throw new TypeError('fetch failed');
    const path = href.replace('http://vault.test:8200/v1/', '');
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {};
    const json = (status: number, payload: unknown) => Promise.resolve(new Response(JSON.stringify(payload), { status }));
    const headers = new Headers(init?.headers);

    if (path === 'auth/approle/login') {
      this.logins += 1;
      if (body.secret_id === 'odd-shape') return json(200, { auth: { client_token: 42 } });
      return body.role_id === 'role' && body.secret_id === 'secret'
        ? json(200, { auth: { client_token: `t${this.logins}`, lease_duration: 3600 } })
        : json(400, { errors: ['invalid role or secret id'] });
    }
    if (headers.get('x-vault-token') === null) return json(403, {});
    if (this.expireNextToken) {
      this.expireNextToken = false;
      return json(403, { errors: ['permission denied'] });
    }

    let m: RegExpExecArray | null;
    if ((m = /^kv\/data\/finatrack\/deks\/(.+)$/.exec(path))) {
      const owner = m[1] ?? '';
      if (method === 'GET') {
        const wrapped = this.kv.get(owner);
        return wrapped ? json(200, { data: { data: { wrapped } } }) : json(404, {});
      }
      const cas = (body.options as { cas?: number } | undefined)?.cas;
      if (cas === 0 && this.kv.has(owner)) return json(400, { errors: ['check-and-set failed'] });
      this.kv.set(owner, (body.data as { wrapped: string }).wrapped);
      return json(200, { data: {} });
    }
    if ((m = /^kv\/metadata\/finatrack\/deks\/(.+)$/.exec(path)) && method === 'DELETE') {
      this.kv.delete(m[1] ?? '');
      return Promise.resolve(new Response(null, { status: 204 }));
    }
    if ((m = /^transit\/keys\/(owner-[^/]+)$/.exec(path))) {
      const name = m[1] ?? '';
      // Like Vault: GET and DELETE of a missing key are 404 and 400.
      if (method === 'GET') return this.transitKeys.has(name) ? json(200, { data: { name } }) : json(404, {});
      if (method === 'DELETE') {
        if (!this.transitKeys.delete(name)) return json(400, { errors: ['could not delete key; not found'] });
      } else this.transitKeys.set(name, randomBytes(32));
      return Promise.resolve(new Response(null, { status: 204 }));
    }
    if (/^transit\/keys\/owner-[^/]+\/config$/.test(path)) return Promise.resolve(new Response(null, { status: 204 }));
    if ((m = /^transit\/datakey\/wrapped\/(owner-.+)$/.exec(path))) {
      if (!this.transitKeys.has(m[1] ?? '')) return json(400, {});
      const wrapped = `vault:v1:${randomBytes(12).toString('base64')}`;
      this.dataKeys.set(`${m[1] ?? ''}|${wrapped}`, randomBytes(32));
      if (this.raceOwner && `owner-${this.raceOwner}` === m[1]) {
        const theirs = `vault:v1:${randomBytes(12).toString('base64')}`;
        this.dataKeys.set(`${m[1]}|${theirs}`, randomBytes(32));
        this.kv.set(this.raceOwner, theirs);
      }
      return json(200, { data: { ciphertext: wrapped } });
    }
    if ((m = /^transit\/decrypt\/(owner-.+)$/.exec(path))) {
      if (!this.transitKeys.has(m[1] ?? '')) return json(400, { errors: ['encryption key not found'] });
      const key = this.dataKeys.get(`${m[1] ?? ''}|${String(body.ciphertext)}`);
      return key ? json(200, { data: { plaintext: key.toString('base64') } }) : json(400, {});
    }
    if (path === 'transit/sign/sig-audit-checkpoint') {
      const signature = sign(null, Buffer.from(String(body.input), 'base64'), this.signing.privateKey);
      return json(200, { data: { signature: `vault:v1:${signature.toString('base64')}` } });
    }
    if (path === 'transit/keys/sig-audit-checkpoint') {
      const raw = this.signing.publicKey.export({ format: 'der', type: 'spki' }).subarray(12);
      return json(200, { data: { keys: { '1': { public_key: raw.toString('base64') } } } });
    }
    return json(404, {});
  };
}

let vault: FakeVault;
let credentialsDir: string;

function credentials(roleId: string, secretId: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'vault-creds-'));
  writeFileSync(join(dir, 'role_id'), roleId);
  writeFileSync(join(dir, 'secret_id'), secretId);
  return dir;
}

function useProvider(dir = credentialsDir): VaultKeyProvider {
  const provider = new VaultKeyProvider(new VaultClient({ address: 'http://vault.test:8200', credentialsDir: dir }));
  configureCrypto(provider, loadSuiteConfig());
  return provider;
}

beforeEach(() => {
  vault = new FakeVault();
  credentialsDir = credentials('role', 'secret');
  jest.spyOn(globalThis, 'fetch').mockImplementation(vault.handle);
});

afterEach(() => {
  jest.restoreAllMocks();
  resetCryptoForTests();
});

describe('VaultKeyProvider (ADR-0024)', () => {
  it('creates a wrapped data key on first use, stores only the wrapped form, and decrypts', async () => {
    useProvider();
    const envelope = await encryptField('amina@example.com', ctx);
    expect(vault.kv.get(USER)).toMatch(/^vault:v1:/);
    expect(await decryptField(envelope, ctx)).toBe('amina@example.com');
  });

  it('reuses the key across provider instances (e.g. after a restart)', async () => {
    useProvider();
    const envelope = await encryptField('kept', ctx);
    useProvider();
    expect(await decryptField(envelope, ctx)).toBe('kept');
  });

  it('shreds: data becomes unreadable for a fresh process', async () => {
    useProvider();
    const envelope = await encryptField('gone', ctx);
    await shredKey(USER);
    expect(vault.kv.has(USER)).toBe(false);
    useProvider();
    await expect(decryptField(envelope, ctx)).rejects.toMatchObject({ reason: 'key_unavailable' });
  });

  it('can shred again after a partial shred, and shreds an owner that never had a key', async () => {
    useProvider();
    await encryptField('half', ctx);
    vault.transitKeys.delete(`owner-${USER}`); // the first attempt stopped after the Transit key
    await shredKey(USER);
    expect(vault.kv.has(USER)).toBe(false);
    await shredKey(USER);
    await shredKey('5f0c3d2e-1a2b-4c3d-8e4f-5a6b7c8d9e0f');
  });

  it('uses the key another process created first (check-and-set race)', async () => {
    vault.raceOwner = USER;
    useProvider();
    const envelope = await encryptField('raced', ctx);
    const theirs = vault.kv.get(USER);
    useProvider();
    expect(await decryptField(envelope, ctx)).toBe('raced');
    expect(vault.kv.get(USER)).toBe(theirs);
  });

  it('never creates the global key; it must be provisioned by vault-init', async () => {
    const provider = useProvider();
    await expect(provider.dataKey('global', { create: true })).rejects.toMatchObject({ reason: 'key_unavailable' });
  });

  it('signs through Transit and verifies with the public key', async () => {
    useProvider();
    const data = new TextEncoder().encode('checkpoint');
    const signature = await signPayload(data, 'audit-checkpoint');
    expect(signature.kid).toBe('transit:sig-audit-checkpoint:1');
    expect(await verifySignature(data, signature, 'audit-checkpoint')).toBe(true);
    expect(await verifySignature(new TextEncoder().encode('other'), signature, 'audit-checkpoint')).toBe(false);
  });

  it('fails closed for a signing key that does not exist', async () => {
    useProvider();
    await expect(signPayload(new Uint8Array([1]), 'export')).rejects.toMatchObject({ reason: 'not_configured' });
  });
});

describe('VaultKeyProvider rejects malformed Vault answers', () => {
  type Answer = Record<string, unknown> | null;
  function stubbed(answers: Record<string, Answer>): VaultKeyProvider {
    const request = (_method: string, path: string): Promise<Answer> => Promise.resolve(answers[path] ?? null);
    return new VaultKeyProvider({ request } as unknown as VaultClient);
  }
  const wrappedAt = { [`kv/data/finatrack/deks/${USER}`]: { data: { wrapped: 'vault:v1:abc' } } };

  it.each<[string, Answer]>([
    ['no answer', null],
    ['a non-string plaintext', { plaintext: 7 }],
    ['a key of the wrong length', { plaintext: randomBytes(16).toString('base64') }],
  ])('refuses an unwrap with %s', async (_name, answer) => {
    const provider = stubbed({ ...wrappedAt, [`transit/decrypt/owner-${USER}`]: answer });
    await expect(provider.dataKey(USER, { create: false })).rejects.toMatchObject({ reason: 'key_unavailable' });
  });

  it('refuses when the check-and-set write fails and no key is stored', async () => {
    const request = (method: string, path: string): Promise<Answer> => {
      if (path.startsWith('transit/datakey/')) return Promise.resolve({ ciphertext: 'vault:v1:abc' });
      if (method === 'POST' && path.startsWith('kv/data/')) return Promise.reject(new Error('check-and-set failed'));
      return Promise.resolve(null);
    };
    const provider = new VaultKeyProvider({ request } as unknown as VaultClient);
    await expect(provider.dataKey(USER, { create: true })).rejects.toMatchObject({ reason: 'key_unavailable' });
  });

  it('refuses a signature in an unexpected format', async () => {
    const provider = stubbed({ 'transit/sign/sig-audit-checkpoint': { signature: 'not-a-vault-signature' } });
    await expect(provider.sign('sig-audit-checkpoint', new Uint8Array([1]))).rejects.toMatchObject({ reason: 'key_unavailable' });
  });

  it('refuses odd key ids and missing or short public keys', async () => {
    const provider = stubbed({
      'transit/keys/sig-audit-checkpoint': { keys: { '1': { public_key: randomBytes(16).toString('base64') } } },
    });
    await expect(provider.publicKey('owner-x')).rejects.toMatchObject({ reason: 'invalid_argument' });
    await expect(provider.publicKey('transit:sig-audit-checkpoint:1')).rejects.toMatchObject({ reason: 'key_unavailable' });
    await expect(provider.publicKey('transit:sig-export:1')).rejects.toMatchObject({ reason: 'key_unavailable' });
  });
});

describe('VaultClient fails closed', () => {
  it('when Vault is unreachable', async () => {
    useProvider();
    vault.down = true;
    await expect(encryptField('x', ctx)).rejects.toMatchObject({ reason: 'key_unavailable' });
  });

  it('when the AppRole credentials are wrong', async () => {
    useProvider(credentials('role', 'wrong'));
    await expect(encryptField('x', ctx)).rejects.toMatchObject({ reason: 'key_unavailable' });
  });

  it('when the login response is malformed', async () => {
    useProvider(credentials('role', 'odd-shape'));
    await expect(encryptField('x', ctx)).rejects.toMatchObject({ reason: 'key_unavailable' });
  });

  it('when a response is not JSON', async () => {
    useProvider();
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      const response = await vault.handle(url, init);
      const href = typeof url === 'string' ? url : url instanceof URL ? url.href : url.url;
      return href.includes('kv/data') ? new Response('<html>', { status: 200 }) : response;
    });
    await expect(encryptField('x', ctx)).rejects.toMatchObject({ reason: 'key_unavailable' });
  });

  it('when the credentials files are missing', async () => {
    useProvider(join(tmpdir(), 'does-not-exist-vault'));
    await expect(encryptField('x', ctx)).rejects.toMatchObject({ reason: 'not_configured' });
  });

  it('logs in again once when the token has expired', async () => {
    useProvider();
    await encryptField('x', { ...ctx, column: 'preferred_name' });
    vault.expireNextToken = true;
    await expect(encryptField('y', { ...ctx, ownerId: '7f6e5d4c-3b2a-4190-8f7e-6d5c4b3a2918' })).resolves.toBeDefined();
    expect(vault.logins).toBe(2);
  });

  it('refuses a non-http or odd address', () => {
    expect(() => new VaultClient({ address: 'file:///etc/passwd', credentialsDir })).toThrow();
    expect(() => new VaultClient({ address: 'http://vault.test:8200/v1/../x', credentialsDir })).toThrow();
  });
});

describe('VaultKeyProvider queue sealing (ADR-0026)', () => {
  type Answer = Record<string, unknown> | null;
  const calls: [string, string, unknown][] = [];
  function stubbed(answer: () => Promise<Answer>): VaultKeyProvider {
    calls.length = 0;
    const request = (method: string, path: string, body?: unknown): Promise<Answer> => {
      calls.push([method, path, body]);
      return answer();
    };
    return new VaultKeyProvider({ request } as unknown as VaultClient);
  }
  const aad = Buffer.from('queue|mail|id');

  it('encrypts through Transit with the associated data, and checks the answer', async () => {
    const provider = stubbed(() => Promise.resolve({ ciphertext: 'vault:v1:QUJD' }));
    expect(await provider.seal('queue-mail', Buffer.from('hi'), aad)).toBe('vault:v1:QUJD');
    expect(calls[0]).toEqual(['POST', 'transit/encrypt/queue-mail', { plaintext: 'aGk=', associated_data: aad.toString('base64') }]);
  });

  it.each<[string, Answer]>([
    ['no answer', null],
    ['a plaintext echo', { ciphertext: 'hi' }],
    ['an injected suffix', { ciphertext: 'vault:v1:QUJD\nx' }],
  ])('refuses an encrypt answer with %s', async (_name, answer) => {
    await expect(stubbed(() => Promise.resolve(answer)).seal('queue-mail', Buffer.from('hi'), aad)).rejects.toMatchObject({
      reason: 'key_unavailable',
    });
  });

  it('decrypts with the associated data; any Vault refusal is decryption_failed', async () => {
    const provider = stubbed(() => Promise.resolve({ plaintext: 'aGk=' }));
    expect((await provider.open('queue-mail', 'vault:v1:QUJD', aad)).toString()).toBe('hi');
    expect(calls[0]).toEqual(['POST', 'transit/decrypt/queue-mail', { ciphertext: 'vault:v1:QUJD', associated_data: aad.toString('base64') }]);
    const refusing = stubbed(() => Promise.reject(new Error('400')));
    await expect(refusing.open('queue-mail', 'vault:v1:QUJD', aad)).rejects.toMatchObject({ reason: 'decryption_failed' });
  });
});
