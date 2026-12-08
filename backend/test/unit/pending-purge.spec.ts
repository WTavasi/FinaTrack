import { randomUUID } from 'node:crypto';
import type { AuditClient } from '../../src/apps/identity/audit-client';
import { PendingPurge } from '../../src/apps/identity/pending-purge';
import type { PrismaClient } from '../../src/common/db/prisma';
import { configureCrypto, decryptField, encryptField, loadSuiteConfig, resetCryptoForTests } from '../../src/security/crypto';
import { MemoryKeyProvider } from '../support/memory-key-provider';

// DESIGN.md §8.3, ADR-0012: abandoned sign-ups are removed after a day, and their key shredded.

const HOUR = 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 8, 12);

interface User {
  id: string;
  status: 'pending_verification' | 'active';
  createdAt: Date;
}

class FakeDb {
  users: User[] = [];
  $transaction = async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
    const before = [...this.users];
    try {
      return await fn({
        $queryRaw: (_sql: TemplateStringsArray, cutoff: Date) =>
          Promise.resolve(
            this.users
              .filter((u) => u.status === 'pending_verification' && u.createdAt < cutoff)
              .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
              .slice(0, 1)
              .map(({ id }) => ({ id })),
          ),
        user: {
          delete: ({ where }: { where: { id: string } }) => {
            this.users = this.users.filter((u) => u.id !== where.id);
            return Promise.resolve();
          },
        },
      });
    } catch (error) {
      this.users = before; // rollback
      throw error;
    }
  };
}

let db: FakeDb;
let keys: MemoryKeyProvider;
let audited: string[];
let purge: PendingPurge;

async function user(status: User['status'], ageMs: number): Promise<{ id: string; email: string }> {
  const id = randomUUID();
  db.users.push({ id, status, createdAt: new Date(NOW - ageMs) });
  const email = JSON.stringify(await encryptField('amina@example.com', { table: 'users', column: 'email', ownerId: id }));
  return { id, email };
}
const readable = (u: { id: string; email: string }) =>
  decryptField(JSON.parse(u.email) as never, { table: 'users', column: 'email', ownerId: u.id }).then(
    () => true,
    () => false,
  );

beforeEach(() => {
  keys = new MemoryKeyProvider();
  configureCrypto(keys, loadSuiteConfig());
  db = new FakeDb();
  audited = [];
  const audit = { record: (type: string) => Promise.resolve(void audited.push(type)) } as unknown as AuditClient;
  purge = new PendingPurge(db as unknown as PrismaClient, audit);
  jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
});
afterEach(() => {
  jest.restoreAllMocks();
  resetCryptoForTests();
});

describe('PendingPurge', () => {
  it('removes only pending accounts older than a day, and makes their data unreadable', async () => {
    const abandoned = await user('pending_verification', 25 * HOUR);
    const inProgress = await user('pending_verification', 1 * HOUR);
    const active = await user('active', 90 * 24 * HOUR);
    expect(await purge.run(NOW)).toBe(1);
    expect(db.users.map((u) => u.id).sort()).toEqual([inProgress.id, active.id].sort());
    expect(await readable(abandoned)).toBe(false);
    expect(await readable(inProgress)).toBe(true);
    expect(await readable(active)).toBe(true);
    expect(audited).toEqual(['account.pending_purged']);
  });

  it('keeps the account when its key cannot be shredded, and finishes on the next pass', async () => {
    const abandoned = await user('pending_verification', 48 * HOUR);
    keys.failing = true;
    expect(await purge.run(NOW)).toBe(0);
    expect(db.users).toHaveLength(1);
    keys.failing = false;
    expect(await purge.run(NOW)).toBe(1);
    expect(db.users).toHaveLength(0);
    expect(await readable(abandoned)).toBe(false);
  });

  it('removes at most 100 accounts a pass', async () => {
    for (let i = 0; i < 105; i += 1) db.users.push({ id: randomUUID(), status: 'pending_verification', createdAt: new Date(NOW - 30 * HOUR - i) });
    expect(await purge.run(NOW)).toBe(100);
    expect(await purge.run(NOW)).toBe(5);
  });
});
