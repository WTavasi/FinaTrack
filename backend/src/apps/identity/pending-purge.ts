import type { OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import type { PrismaClient } from '../../common/db/prisma';
import { JsonLogger } from '../../common/logging/json-logger';
import { shredKey } from '../../security/crypto';
import type { AuditClient } from './audit-client';

const FIRST_RUN_MS = 60 * 1000;
const EVERY_MS = 60 * 60 * 1000;
/** A sign-up lasts at most 30 minutes; a day leaves a wide margin. */
const ABANDONED_AFTER_MS = 24 * 60 * 60 * 1000;
const MAX_PER_PASS = 100;

/**
 * DESIGN.md §8.3, ADR-0012: removes accounts whose sign-up was never finished, and shreds
 * their key, so the encrypted email and name they hold are unreadable in backups too.
 *
 * One account per transaction: lock the row (skipping rows a sign-up restart holds), shred
 * the key, delete the row (credentials cascade), commit. A failed shred rolls back and the
 * next pass tries again; shredding is safe to repeat. A restart that arrives after the row is
 * gone gets a new account and key (AuthService.restartPendingSignup).
 */
export class PendingPurge implements OnModuleInit, OnApplicationShutdown {
  private first: NodeJS.Timeout | undefined;
  private timer: NodeJS.Timeout | undefined;
  private running = false;
  private readonly logger = new JsonLogger('identity');

  constructor(
    private readonly db: PrismaClient,
    private readonly audit: AuditClient,
  ) {}

  onModuleInit(): void {
    this.first = setTimeout(() => void this.run(), FIRST_RUN_MS);
    this.timer = setInterval(() => void this.run(), EVERY_MS);
  }

  onApplicationShutdown(): void {
    clearTimeout(this.first);
    clearInterval(this.timer);
  }

  /** One pass. Returns how many accounts were removed. Public for tests. */
  async run(now = Date.now()): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    let purged = 0;
    try {
      const cutoff = new Date(now - ABANDONED_AFTER_MS);
      while (purged < MAX_PER_PASS && (await this.purgeOne(cutoff))) {
        purged += 1;
        await this.audit.record('account.pending_purged', 'success');
      }
      if (purged > 0) this.logger.event('info', 'pending_accounts_purged', { count: purged });
    } catch (error) {
      this.logger.event('error', 'pending_purge_failed', { errorName: error instanceof Error ? error.name : 'unknown' });
    } finally {
      this.running = false;
    }
    return purged;
  }

  private purgeOne(cutoff: Date): Promise<boolean> {
    return this.db.$transaction(
      async (tx) => {
        const [row] = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM identity.users
          WHERE status = 'pending_verification' AND created_at < ${cutoff}
          ORDER BY created_at
          LIMIT 1
          FOR UPDATE SKIP LOCKED`;
        if (!row) return false;
        await shredKey(row.id);
        await tx.user.delete({ where: { id: row.id } });
        return true;
      },
      { timeout: 15_000 },
    );
  }
}
