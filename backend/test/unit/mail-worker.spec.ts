import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '../../src/common/db/prisma';
import { MailWorker } from '../../src/apps/integrations/mail-worker';
import type { MailTransport, RenderedMail } from '../../src/apps/integrations/mail-transport';
import { configureCrypto, loadSuiteConfig, resetCryptoForTests, sealQueueMessage } from '../../src/security/crypto';
import { MemoryKeyProvider } from '../support/memory-key-provider';

// ADR-0026: queued mail is sent once, dropped if it cannot be opened or is not a known
// template, kept for a retry if the transport fails, and expired after an hour.

interface Row {
  id: string;
  payload: string;
  createdAt: Date;
}

class FakeDb {
  rows: Row[] = [];
  locked = true;
  fail = false;
  $transaction = async (fn: (tx: unknown) => Promise<void>): Promise<void> => {
    if (this.fail) throw new Error('db down');
    await fn({
      $queryRaw: () => Promise.resolve([{ locked: this.locked }]),
      mailOutbox: {
        findMany: () => Promise.resolve([...this.rows]),
        delete: ({ where }: { where: { id: string } }) => {
          this.rows = this.rows.filter((r) => r.id !== where.id);
          return Promise.resolve();
        },
      },
    });
  };
  $disconnect = () => Promise.resolve();
}

class FakeTransport implements MailTransport {
  sent: RenderedMail[] = [];
  down = false;
  send(mail: RenderedMail): Promise<void> {
    if (this.down) return Promise.reject(new Error('down'));
    this.sent.push(mail);
    return Promise.resolve();
  }
}

const NOW = Date.now();
let db: FakeDb;
let transport: FakeTransport;
let worker: MailWorker;

async function queue(message: unknown, ageMs = 0, id = randomUUID()): Promise<void> {
  db.rows.push({ id, payload: await sealQueueMessage('mail', id, JSON.stringify(message)), createdAt: new Date(NOW - ageMs) });
}

beforeEach(() => {
  configureCrypto(new MemoryKeyProvider(), loadSuiteConfig());
  db = new FakeDb();
  transport = new FakeTransport();
  worker = new MailWorker(db as unknown as PrismaClient, transport);
  jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
});
afterEach(() => {
  jest.restoreAllMocks();
  resetCryptoForTests();
});

describe('MailWorker', () => {
  it('sends and removes a valid message, without logging the address or code', async () => {
    await queue({ template: 'signup-code', to: 'amina@example.com', name: 'Amina', code: '123456' });
    await worker.tick(NOW);
    expect(transport.sent).toHaveLength(1);
    expect(transport.sent[0]?.to).toBe('amina@example.com');
    expect(transport.sent[0]?.text).toContain('123456');
    expect(db.rows).toHaveLength(0);
    const logged = (process.stdout.write as jest.Mock).mock.calls.join('');
    expect(logged).toContain('mail_sent');
    expect(logged).not.toMatch(/amina|123456/);
  });

  it('drops messages that cannot be opened or are not a known template, without sending', async () => {
    await queue({ template: 'free-text', to: 'amina@example.com', text: 'click here' });
    await queue({ template: 'signup-code', to: 'amina@example.com', name: 'Amina', code: '123456', extra: 'x' });
    const id = randomUUID();
    db.rows.push({ id, payload: await sealQueueMessage('mail', randomUUID(), '{}'), createdAt: new Date(NOW) }); // sealed for another id
    await worker.tick(NOW);
    expect(transport.sent).toHaveLength(0);
    expect(db.rows).toHaveLength(0);
  });

  it('keeps a message while the transport is down, and expires it after an hour', async () => {
    transport.down = true;
    await queue({ template: 'sign-in-locked', to: 'amina@example.com', name: 'Amina' });
    await worker.tick(NOW);
    expect(db.rows).toHaveLength(1);
    await worker.tick(NOW + 60 * 60 * 1000 + 1);
    expect(db.rows).toHaveLength(0);
    expect(transport.sent).toHaveLength(0);
  });

  it('does nothing while another worker holds the lock, and survives a database failure', async () => {
    await queue({ template: 'account-exists', to: 'amina@example.com' });
    db.locked = false;
    await worker.tick(NOW);
    expect(db.rows).toHaveLength(1);
    db.fail = true;
    await expect(worker.tick(NOW)).resolves.toBeUndefined();
    db.locked = true;
    db.fail = false;
    await worker.tick(NOW);
    expect(transport.sent).toHaveLength(1);
  });
});
