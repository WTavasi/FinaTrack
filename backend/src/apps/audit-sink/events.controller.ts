import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { AppError } from '../../common/errors/app-error';
import { ServiceCall } from '../../security/policy/service-call.decorator';
import { auditEventInput } from './audit-chain';
import { AuditStore } from './audit-store';

/**
 * ADR-0011, ADR-0008: the only way to add an audit event. Callers are listed explicitly;
 * the body may hold only the fields of `auditEventInput` (no personal data has a field).
 */
@Controller('internal/events')
export class EventsController {
  constructor(private readonly store: AuditStore) {}

  @Post()
  @HttpCode(204)
  @ServiceCall('identity', 'audit.append')
  async append(@Body() body: unknown): Promise<void> {
    const event = auditEventInput.safeParse(body);
    if (!event.success) throw new AppError('validation_failed', 'audit_event_invalid');
    await this.store.append(event.data);
  }
}
