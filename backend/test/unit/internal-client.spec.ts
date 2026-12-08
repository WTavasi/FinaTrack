import { generateKeyPairSync } from 'node:crypto';
import { InternalClient } from '../../src/common/internal-http/internal-client';
import { configureCrypto, configureServiceIdentity, loadSuiteConfig, resetCryptoForTests } from '../../src/security/crypto';
import { MemoryKeyProvider } from '../support/memory-key-provider';

// ADR-0008, ADR-0026: service-to-service calls go only to private addresses from
// configuration, carry a service token, never follow redirects and fail closed.

const { privateKey } = generateKeyPairSync('ed25519');
let fetchMock: jest.SpyInstance;

beforeEach(() => {
  configureCrypto(new MemoryKeyProvider(), loadSuiteConfig());
  configureServiceIdentity({ self: 'gateway', privateKeyPem: privateKey.export({ format: 'pem', type: 'pkcs8' }), trustedCallers: {} });
  fetchMock = jest.spyOn(globalThis, 'fetch');
});
afterEach(() => {
  jest.restoreAllMocks();
  resetCryptoForTests();
});

const answer = (status: number, body: string) => fetchMock.mockResolvedValue(new Response(body === '' ? null : body, { status }));
const client = () => new InternalClient('http://172.31.2.11:3000', 'identity');

describe('InternalClient', () => {
  it.each(['https://identity.example.com', 'http://8.8.8.8:3000', 'http://172.32.0.1:3000', 'http://localhost:3000', 'http://172.31.2.11:3000/x'])(
    'refuses a base URL that is not a private address: %s',
    (base) => {
      expect(() => new InternalClient(base, 'identity')).toThrow(expect.objectContaining({ code: 'internal_error' }) as Error);
    },
  );

  it.each(['/v1/me', '/internal/../admin', '/internal/x?y=1', 'http://evil/internal/x', '/internal/%2e%2e'])('refuses the path %s', async (path) => {
    await expect(client().call('GET', path, 'op')).rejects.toMatchObject({ code: 'internal_error' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends a service token for the audience and operation, refuses redirects, and parses JSON', async () => {
    answer(200, '{"ok":true}');
    await expect(client().call('POST', '/internal/sign-in', 'auth.sign-in', { body: { a: 1 }, headers: { 'x-device-key': 'k' } })).resolves.toEqual({ ok: true });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(url).toBe('http://172.31.2.11:3000/internal/sign-in');
    expect(init.redirect).toBe('error');
    expect(init.body).toBe('{"a":1}');
    expect(headers['x-device-key']).toBe('k');
    expect(headers['x-service-token']).toMatch(/^st1\./);
  });

  it('a caller header cannot replace the service token', async () => {
    answer(204, '');
    await client().call('POST', '/internal/sign-out', 'auth.sign-out', { headers: { 'x-service-token': 'forged' } });
    const headers = (fetchMock.mock.calls[0] as [string, RequestInit])[1].headers as Record<string, string>;
    expect(headers['x-service-token']).not.toBe('forged');
  });

  it('re-raises safe error codes, and hides everything else as service_unavailable', async () => {
    answer(401, '{"error":{"code":"unauthenticated"}}');
    await expect(client().call('GET', '/internal/me', 'profile.read')).rejects.toMatchObject({ code: 'unauthenticated' });
    for (const [status, body] of [[500, '{"error":{"code":"internal_error"}}'], [400, '{"error":{"code":"made_up"}}'], [502, '<html>'], [200, 'x'.repeat(70_000)]] as const) {
      answer(status, body);
      await expect(client().call('GET', '/internal/me', 'profile.read')).rejects.toMatchObject({ code: 'service_unavailable' });
    }
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    await expect(client().call('GET', '/internal/me', 'profile.read')).rejects.toMatchObject({ code: 'service_unavailable' });
  });
});
