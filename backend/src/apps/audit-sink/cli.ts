import { configureCryptoFromEnv } from '../../common/crypto-setup';
import { createPrisma } from '../../common/db/prisma';
import { JsonLogger } from '../../common/logging/json-logger';
import { AuditStore } from './audit-store';

// Operator commands, run inside the audit-sink container:
//   docker compose exec audit-sink node dist/apps/audit-sink/cli.js verify
//   ... checkpoint   sign a checkpoint of the latest event now
//   ... selfcheck    append a `system.selfcheck` event, checkpoint, then verify
// Exit code 0 only when the chain verifies.

async function main(command: string | undefined): Promise<number> {
  const logger = new JsonLogger('audit-sink');
  configureCryptoFromEnv();
  const db = createPrisma('audit_svc');
  const store = new AuditStore(db);
  try {
    if (command === 'selfcheck') await store.append({ type: 'system.selfcheck', result: 'success' });
    if (command === 'selfcheck' || command === 'checkpoint') await store.checkpoint();
    if (command !== 'verify' && command !== 'selfcheck' && command !== 'checkpoint') {
      logger.event('error', 'unknown_command', {});
      return 2;
    }
    const report = await store.verify();
    logger.event(report.ok ? 'info' : 'error', report.ok ? 'audit_chain_verified' : 'audit_chain_invalid', {
      events: report.events,
      checkpoints: report.checkpoints,
      problem: report.problem?.problem,
      eventId: report.problem?.eventId,
    });
    return report.ok ? 0 : 1;
  } finally {
    await db.$disconnect();
  }
}

main(process.argv[2]).then(
  (code) => process.exit(code),
  (error: unknown) => {
    new JsonLogger('audit-sink').event('error', 'audit_cli_failed', { errorName: error instanceof Error ? error.name : 'unknown' });
    process.exit(1);
  },
);
