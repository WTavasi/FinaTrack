import { Module } from '@nestjs/common';
import { HealthModule } from '../../common/health/health.controller';

/**
 * Z5 Audit – audit-sink: append-only, hash-chained audit store (ADR-0011).
 * Phase 0 skeleton: health endpoint only. Every other route is denied (ADR-0010).
 */
@Module({ imports: [HealthModule] })
export class AuditSinkModule {}
