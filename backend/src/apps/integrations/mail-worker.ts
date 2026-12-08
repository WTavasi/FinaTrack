import type { OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { mailMessage } from '../../common/contracts/mail';
import type { PrismaClient } from '../../common/db/prisma';
import { JsonLogger } from '../../common/logging/json-logger';
import { openQueueMessage } from '../../security/crypto';
import { render } from './mail-templates';
import type { MailTransport } from './mail-transport';

const POLL_MS = 2000;
const BATCH = 20;
const MAX_AGE_MS = 60 * 60 * 1000;
// One worker at a time (integrations has no UPDATE right, so no row locks).
const WORKER_LOCK = 7431021n;

/**
 * ADR-0026: sends queued emails. A message is deleted once sent, or after 1 hour unsent, or
 * at once if it cannot be decrypted or is not a known template. Logs never hold an address,
 * a name or a code.
 */
export class MailWorker implements OnModuleInit, OnApplicationShutdown {
  private timer: NodeJS.Timeout | undefined;
  private running = false;
  private readonly logger = new JsonLogger('integrations');

  constructor(
    private readonly db: PrismaClient,
    private readonly transport: MailTransport,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => void this.tick(), POLL_MS);
  }

  async onApplicationShutdown(): Promise<void> {
    clearInterval(this.timer);
    await this.db.$disconnect();
  }

  /** One pass over the queue. Public for tests. */
  async tick(now = Date.now()): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.db.$transaction(
        async (tx) => {
          const [lock] = await tx.$queryRaw<{ locked: boolean }[]>`SELECT pg_try_advisory_xact_lock(${WORKER_LOCK}) AS locked`;
          if (!lock?.locked) return;
          const batch = await tx.mailOutbox.findMany({ orderBy: { createdAt: 'asc' }, take: BATCH });
          for (const row of batch) {
            const outcome = await this.deliver(row.id, row.payload, now - row.createdAt.getTime() > MAX_AGE_MS);
            if (outcome !== 'retry') await tx.mailOutbox.delete({ where: { id: row.id } });
            this.logger.event(outcome === 'sent' ? 'info' : 'warn', `mail_${outcome}`, { messageId: row.id });
          }
        },
        // Worst case BATCH x mail-transport's SEND_TIMEOUT_MS (50 s) fits, so sent rows are never rolled back and resent.
        { timeout: 60_000 },
      );
    } catch (error) {
      this.logger.event('error', 'mail_queue_failed', { errorName: error instanceof Error ? error.name : 'unknown' });
    } finally {
      this.running = false;
    }
  }

  private async deliver(id: string, payload: string, expired: boolean): Promise<'sent' | 'expired' | 'dropped' | 'retry'> {
    if (expired) return 'expired';
    let message;
    try {
      message = mailMessage.parse(JSON.parse(await openQueueMessage('mail', id, payload)));
    } catch {
      return 'dropped';
    }
    try {
      await this.transport.send(render(message));
      return 'sent';
    } catch {
      return 'retry';
    }
  }
}
