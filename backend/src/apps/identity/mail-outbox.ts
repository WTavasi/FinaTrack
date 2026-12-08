import type { MailMessage } from '../../common/contracts/mail';
import type { PrismaClient } from '../../common/db/prisma';
import { randomId, sealQueueMessage } from '../../security/crypto';

/** ADR-0026: queues an email for integrations to send. Never sends anything itself. */
export class MailOutbox {
  constructor(private readonly db: PrismaClient) {}

  async send(message: MailMessage): Promise<void> {
    const id = randomId();
    const payload = await sealQueueMessage('mail', id, JSON.stringify(message));
    // createMany sends a plain INSERT; create() adds RETURNING, which needs SELECT, and
    // identity may only insert into the queue.
    await this.db.mailOutbox.createMany({ data: [{ id, payload }] });
  }
}
