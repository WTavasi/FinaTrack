import { InternalClient } from '../../common/internal-http/internal-client';
import { keyedHash } from '../../security/crypto';

export type AuditResult = 'success' | 'failure' | 'denied' | 'error';

/**
 * ADR-0011: records security events in the audit sink. The actor is a per-user keyed hash,
 * never the user id itself. A failed write throws, so the action it records fails too.
 */
export class AuditClient {
  constructor(private readonly client: InternalClient) {}

  async record(type: string, result: AuditResult, userId?: string, requestId?: string): Promise<void> {
    await this.client.call('POST', '/internal/events', 'audit.append', {
      body: {
        type,
        result,
        ...(userId === undefined ? {} : { actorPseudonym: await keyedHash(userId, 'audit-actor') }),
        ...(requestId === undefined ? {} : { requestId }),
      },
    });
  }
}
