import { Module } from '@nestjs/common';
import { HealthModule } from '../../common/health/health.controller';

/**
 * Z2b Integration – integrations worker: connectors, prices and FX. No inbound traffic except its queue; outbound only through the egress proxy (ADR-0008, ADR-0009).
 * Phase 0 skeleton: health endpoint only. Every other route is denied (ADR-0010).
 */
@Module({ imports: [HealthModule] })
export class IntegrationsModule {}
