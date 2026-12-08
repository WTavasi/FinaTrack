import { Inject, Module, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import { createPrisma, type PrismaClient } from '../../common/db/prisma';
import { HealthModule } from '../../common/health/health.controller';
import { JsonLogger } from '../../common/logging/json-logger';
import { AuditStore } from './audit-store';
import { EventsController } from './events.controller';

const PRISMA = Symbol('PRISMA');
const HOUR_MS = 60 * 60 * 1000;

/**
 * ADR-0011: every hour, sign a checkpoint of the latest chain hash and re-verify the whole
 * chain. A failed verification is logged as `audit_chain_invalid` (an alert for §12.3).
 */
class AuditScheduler implements OnModuleInit, OnApplicationShutdown {
  private timer: NodeJS.Timeout | undefined;
  private readonly logger = new JsonLogger('audit-sink');

  constructor(
    private readonly store: AuditStore,
    @Inject(PRISMA) private readonly db: PrismaClient,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => void this.run(), HOUR_MS);
    this.timer.unref();
  }

  async onApplicationShutdown(): Promise<void> {
    clearInterval(this.timer);
    await this.db.$disconnect();
  }

  private async run(): Promise<void> {
    try {
      const lastEventId = await this.store.checkpoint();
      const report = await this.store.verify();
      this.logger.event(report.ok ? 'info' : 'error', report.ok ? 'audit_chain_verified' : 'audit_chain_invalid', {
        events: report.events,
        checkpoints: report.checkpoints,
        lastEventId: lastEventId?.toString() ?? null,
        problem: report.problem?.problem,
        eventId: report.problem?.eventId,
      });
    } catch (error) {
      this.logger.event('error', 'audit_checkpoint_failed', { errorName: error instanceof Error ? error.name : 'unknown' });
    }
  }
}

/**
 * Z5 Audit – audit-sink: append-only, hash-chained audit store (ADR-0011).
 * Events arrive only through EventsController, from callers holding a service token
 * (ADR-0008). Every other route except health is denied (ADR-0010).
 */
@Module({
  imports: [HealthModule],
  controllers: [EventsController],
  providers: [
    { provide: PRISMA, useFactory: () => createPrisma('audit_svc') },
    { provide: AuditStore, useFactory: (db: PrismaClient) => new AuditStore(db), inject: [PRISMA] },
    AuditScheduler,
  ],
})
export class AuditSinkModule {}
