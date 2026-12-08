import { JsonLogger, sanitiseFields } from '../../src/common/logging/json-logger';

describe('JsonLogger (DESIGN.md §12.1)', () => {
  it('writes one JSON object per line', () => {
    const lines: string[] = [];
    new JsonLogger('identity', (l) => lines.push(l)).event('info', 'service_started', { requestId: 'r1' });
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0] ?? '')).toMatchObject({ level: 'info', service: 'identity', event: 'service_started', requestId: 'r1' });
  });

  it.each(['password', 'email', 'sessionToken', 'balanceMinor', 'accountNumber', 'authorization', 'totpCode', 'phone', 'preferredName'])(
    'redacts %s',
    (key) => {
      expect(sanitiseFields({ [key]: 'sensitive-value' })[key]).toBe('[redacted]');
    },
  );

  it('truncates long values', () => {
    const out = sanitiseFields({ detail: 'x'.repeat(500) });
    expect(String(out.detail).length).toBeLessThanOrEqual(201);
  });

  it('drops non-string framework messages instead of serialising objects', () => {
    const lines: string[] = [];
    new JsonLogger('gateway', (l) => lines.push(l)).log({ email: 'a@example.com' });
    expect(lines[0]).not.toContain('a@example.com');
  });
});
