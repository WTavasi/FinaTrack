import { Module } from '@nestjs/common';
import { HealthModule } from '../../common/health/health.controller';

/**
 * Z1 Edge – gateway (BFF): TLS termination, request signature checks, rate limits, schema validation (ADR-0008).
 * Phase 0 skeleton: health endpoint only. Every other route is denied (ADR-0010).
 */
@Module({ imports: [HealthModule] })
export class GatewayModule {}
