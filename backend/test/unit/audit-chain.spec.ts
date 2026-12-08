import { configureCrypto, loadSuiteConfig, resetCryptoForTests } from '../../src/security/crypto';
import {
  auditEventInput,
  checkpointIsValid,
  findChainProblem,
  GENESIS,
  linkHash,
  signCheckpoint,
  type StoredEvent,
} from '../../src/apps/audit-sink/audit-chain';
import { MemoryKeyProvider } from '../support/memory-key-provider';

function chain(n: number): StoredEvent[] {
  const events: StoredEvent[] = [];
  for (let i = 1; i <= n; i += 1) {
    const prevHash = events[i - 2]?.hash ?? GENESIS;
    const base = {
      id: BigInt(i),
      at: new Date(Date.UTC(2026, 11, 8, 12, 0, i)),
      type: 'sign_in',
      result: i % 2 === 0 ? 'failure' : 'success',
      actorPseudonym: 'A'.repeat(43),
      devicePseudonym: null,
      ruleId: null,
      requestId: `req_${String(i).padStart(8, '0')}`,
      country: 'KE',
    };
    events.push({ ...base, prevHash, hash: linkHash(prevHash, base) });
  }
  return events;
}

beforeEach(() => {
  configureCrypto(new MemoryKeyProvider(), loadSuiteConfig());
});
afterEach(() => {
  resetCryptoForTests();
});

describe('audit hash chain (ADR-0011)', () => {
  it('accepts an untouched chain, whole or from a midpoint', () => {
    const events = chain(5);
    expect(findChainProblem(null, events)).toBeNull();
    expect(findChainProblem(events[1] ?? null, events.slice(2))).toBeNull();
  });

  it('detects an altered field', () => {
    const events = chain(4);
    const third = events[2];
    if (!third) throw new Error('fixture');
    events[2] = { ...third, result: 'success' === third.result ? 'failure' : 'success' };
    expect(findChainProblem(null, events)).toEqual({ eventId: '3', problem: 'wrong_hash' });
  });

  it('detects a deleted event', () => {
    const events = chain(4);
    events.splice(1, 1);
    expect(findChainProblem(null, events)).toEqual({ eventId: '3', problem: 'gap_in_ids' });
  });

  it('detects a re-written tail (recomputed hashes do not match the next link)', () => {
    const events = chain(3);
    const second = events[1];
    if (!second) throw new Error('fixture');
    const forged = { ...second, type: 'sign_out' };
    events[1] = { ...forged, hash: linkHash(forged.prevHash, forged) };
    expect(findChainProblem(null, events)).toEqual({ eventId: '3', problem: 'wrong_previous_hash' });
  });
});

describe('audit checkpoints', () => {
  it('signs and verifies, and rejects a changed hash or id', async () => {
    const signature = await signCheckpoint(10n, 'abc');
    expect(await checkpointIsValid(10n, 'abc', signature)).toBe(true);
    expect(await checkpointIsValid(10n, 'abd', signature)).toBe(false);
    expect(await checkpointIsValid(11n, 'abc', signature)).toBe(false);
    expect(await checkpointIsValid(10n, 'abc', 'not json')).toBe(false);
  });
});

describe('audit event input has no room for personal data', () => {
  it.each([
    [{ type: 'sign_in', result: 'success', email: 'a@example.com' }],
    [{ type: 'sign_in', result: 'success', actorPseudonym: 'amina@example.com' }],
    [{ type: 'Sign In!', result: 'success' }],
    [{ type: 'sign_in', result: 'maybe' }],
    [{ type: 'sign_in', result: 'success', country: 'Kenya' }],
  ])('rejects %j', (input) => {
    expect(auditEventInput.safeParse(input).success).toBe(false);
  });
});
