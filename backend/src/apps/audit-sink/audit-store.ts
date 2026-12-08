import type { PrismaClient } from '../../common/db/prisma';
import {
  auditEventInput,
  checkpointIsValid,
  findChainProblem,
  GENESIS,
  linkHash,
  signCheckpoint,
  type AuditEventInput,
  type ChainProblem,
  type StoredEvent,
} from './audit-chain';

// ADR-0011: the only writer of audit.events. One append at a time (advisory lock), so the
// chain never forks. audit_svc can INSERT and SELECT only; triggers refuse UPDATE/DELETE.

const APPEND_LOCK = 7_431_011;
const VERIFY_BATCH = 1000;

export interface VerificationReport {
  readonly ok: boolean;
  readonly events: number;
  readonly checkpoints: number;
  readonly problem: ChainProblem | { readonly eventId: string; readonly problem: 'bad_checkpoint' } | null;
}

export class AuditStore {
  constructor(private readonly db: PrismaClient) {}

  /** Validates, chains and stores one event. Returns its id. */
  async append(input: AuditEventInput, now: Date = new Date()): Promise<bigint> {
    const event = auditEventInput.parse(input);
    return this.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${APPEND_LOCK})`;
      const last = await tx.auditEvent.findFirst({ orderBy: { id: 'desc' }, select: { id: true, hash: true } });
      const base = {
        id: last ? last.id + 1n : 1n,
        at: now,
        type: event.type,
        result: event.result,
        actorPseudonym: event.actorPseudonym ?? null,
        devicePseudonym: event.devicePseudonym ?? null,
        ruleId: event.ruleId ?? null,
        requestId: event.requestId ?? null,
        country: event.country ?? null,
      };
      const prevHash = last ? last.hash : GENESIS;
      await tx.auditEvent.create({ data: { ...base, prevHash, hash: linkHash(prevHash, base) } });
      return base.id;
    });
  }

  /** Signs the latest chain hash (ADR-0011: hourly and on demand). Null if the log is empty. */
  async checkpoint(): Promise<bigint | null> {
    const last = await this.db.auditEvent.findFirst({ orderBy: { id: 'desc' }, select: { id: true, hash: true } });
    if (!last) return null;
    const signature = await signCheckpoint(last.id, last.hash);
    await this.db.auditCheckpoint.create({ data: { lastEventId: last.id, hash: last.hash, signature } });
    return last.id;
  }

  /** Recomputes the whole chain and every checkpoint signature. */
  async verify(): Promise<VerificationReport> {
    let previous: StoredEvent | null = null;
    let count = 0;
    for (;;) {
      const batch: StoredEvent[] = await this.db.auditEvent.findMany({
        where: previous ? { id: { gt: previous.id } } : {},
        orderBy: { id: 'asc' },
        take: VERIFY_BATCH,
      });
      if (batch.length === 0) break;
      const problem = findChainProblem(previous, batch);
      if (problem) return { ok: false, events: count, checkpoints: 0, problem };
      count += batch.length;
      previous = batch[batch.length - 1] ?? null;
    }

    const checkpoints = await this.db.auditCheckpoint.findMany({ orderBy: { id: 'asc' } });
    for (const cp of checkpoints) {
      const event = await this.db.auditEvent.findUnique({ where: { id: cp.lastEventId }, select: { hash: true } });
      const valid = event?.hash === cp.hash && (await checkpointIsValid(cp.lastEventId, cp.hash, cp.signature));
      if (!valid) {
        return { ok: false, events: count, checkpoints: checkpoints.length, problem: { eventId: cp.lastEventId.toString(), problem: 'bad_checkpoint' } };
      }
    }
    return { ok: true, events: count, checkpoints: checkpoints.length, problem: null };
  }
}
