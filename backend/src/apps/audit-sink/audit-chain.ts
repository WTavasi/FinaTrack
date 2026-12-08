import { z } from 'zod';
import { chainHash, encodeEnvelope, parseEnvelope, signPayload, verifySignature, decodeEnvelope } from '../../security/crypto';

// ADR-0011: hash-chained, signed audit events with pseudonymous actors and no personal data.
// Pure functions here; database access is in audit-store.ts.

const pseudonym = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

/** What a service may record. Anything else (names, emails, amounts, tokens) has no field. */
export const auditEventInput = z.strictObject({
  type: z.string().regex(/^[a-z][a-z0-9_.]{0,63}$/),
  result: z.enum(['success', 'failure', 'denied', 'error']),
  actorPseudonym: pseudonym.optional(),
  devicePseudonym: pseudonym.optional(),
  ruleId: z.string().regex(/^[a-z][a-z0-9_.-]{0,63}$/).optional(),
  requestId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/).optional(),
  country: z.string().regex(/^[A-Z]{2}$/).optional(),
});

export type AuditEventInput = z.infer<typeof auditEventInput>;

export interface StoredEvent {
  readonly id: bigint;
  readonly at: Date;
  readonly type: string;
  readonly result: string;
  readonly actorPseudonym: string | null;
  readonly devicePseudonym: string | null;
  readonly ruleId: string | null;
  readonly requestId: string | null;
  readonly country: string | null;
  readonly prevHash: string;
  readonly hash: string;
}

/** Fixed field order, explicit nulls: the same event always serialises the same way. */
export function canonicalEvent(event: Omit<StoredEvent, 'prevHash' | 'hash'>): string {
  return JSON.stringify([
    'v1',
    event.id.toString(),
    event.at.toISOString(),
    event.type,
    event.result,
    event.actorPseudonym,
    event.devicePseudonym,
    event.ruleId,
    event.requestId,
    event.country,
  ]);
}

export const GENESIS = 'genesis';

export function linkHash(prevHash: string, event: Omit<StoredEvent, 'prevHash' | 'hash'>): string {
  return chainHash(prevHash === GENESIS ? null : prevHash, canonicalEvent(event));
}

export interface ChainProblem {
  readonly eventId: string;
  readonly problem: 'wrong_previous_hash' | 'wrong_hash' | 'gap_in_ids';
}

/**
 * Re-checks a run of events in id order. `previous` is the last event before the run (or
 * null at the start of the log). Returns the first problem found, or null.
 */
export function findChainProblem(previous: StoredEvent | null, events: readonly StoredEvent[]): ChainProblem | null {
  let prev = previous;
  for (const event of events) {
    const expectedId = prev ? prev.id + 1n : 1n;
    if (event.id !== expectedId) return { eventId: event.id.toString(), problem: 'gap_in_ids' };
    if (event.prevHash !== (prev ? prev.hash : GENESIS)) return { eventId: event.id.toString(), problem: 'wrong_previous_hash' };
    if (event.hash !== linkHash(event.prevHash, event)) return { eventId: event.id.toString(), problem: 'wrong_hash' };
    prev = event;
  }
  return null;
}

function checkpointMessage(lastEventId: bigint, hash: string): Uint8Array {
  return new TextEncoder().encode(`finatrack-audit-checkpoint|v1|${lastEventId.toString()}|${hash}`);
}

export async function signCheckpoint(lastEventId: bigint, hash: string): Promise<string> {
  return encodeEnvelope(await signPayload(checkpointMessage(lastEventId, hash), 'audit-checkpoint'));
}

export async function checkpointIsValid(lastEventId: bigint, hash: string, signature: string): Promise<boolean> {
  let envelope;
  try {
    envelope = parseEnvelope(decodeEnvelope(signature));
  } catch {
    return false;
  }
  return verifySignature(checkpointMessage(lastEventId, hash), envelope, 'audit-checkpoint');
}
