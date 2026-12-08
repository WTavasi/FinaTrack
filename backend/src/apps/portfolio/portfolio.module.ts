import { Module } from '@nestjs/common';
import { HealthModule } from '../../common/health/health.controller';

/**
 * Z2 Core – portfolio: accounts, transactions, holdings, goals and preferences (ADR-0008).
 * Phase 0 skeleton: health endpoint only. Every other route is denied (ADR-0010).
 */
@Module({ imports: [HealthModule] })
export class PortfolioModule {}
