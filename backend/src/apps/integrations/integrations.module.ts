import { Module } from '@nestjs/common';
import { createPrisma, type PrismaClient } from '../../common/db/prisma';
import { HealthModule } from '../../common/health/health.controller';
import { MailpitTransport } from './mail-transport';
import { MailWorker } from './mail-worker';

const PRISMA = Symbol('PRISMA');

/**
 * Z2b Integration – integrations worker: connectors, prices, FX and outgoing email. No inbound
 * traffic except its queue; outbound only through the egress proxy, or to Mailpit in
 * development (ADR-0008, ADR-0009, ADR-0026). Every route except health is denied (ADR-0010).
 */
@Module({
  imports: [HealthModule],
  providers: [
    { provide: PRISMA, useFactory: () => createPrisma('integrations_svc') },
    {
      provide: MailWorker,
      inject: [PRISMA],
      useFactory: (db: PrismaClient) => {
        const url = process.env.MAILPIT_URL;
        if (!url) throw new Error('MAILPIT_URL is not set');
        return new MailWorker(db, new MailpitTransport(url, process.env.MAIL_FROM ?? 'no-reply@finatrack.local'));
      },
    },
  ],
})
export class IntegrationsModule {}
