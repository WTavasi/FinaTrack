import { Inject, Module, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import { createPrisma, type PrismaClient } from '../../common/db/prisma';
import { HealthModule } from '../../common/health/health.controller';
import { InternalClient } from '../../common/internal-http/internal-client';
import { createRedis, type Redis } from '../../common/redis/redis';
import { AuditClient } from './audit-client';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { MailOutbox } from './mail-outbox';
import { PendingPurge } from './pending-purge';

const PRISMA = Symbol('PRISMA');
const REDIS = Symbol('REDIS');
const AUDIT = Symbol('AUDIT');

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

class Connections implements OnModuleInit, OnApplicationShutdown {
  constructor(
    @Inject(PRISMA) private readonly db: PrismaClient,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.redis.connect();
  }

  async onApplicationShutdown(): Promise<void> {
    await Promise.allSettled([this.db.$disconnect(), this.redis.close()]);
  }
}

/**
 * Z2 Core – identity: users, credentials, devices, sessions and the policy decision point
 * (ADR-0008). Reachable only by the gateway, with service tokens; health is public.
 */
@Module({
  imports: [HealthModule],
  controllers: [AuthController],
  providers: [
    { provide: PRISMA, useFactory: () => createPrisma('identity_svc') },
    {
      provide: REDIS,
      useFactory: () =>
        createRedis({ host: required('REDIS_HOST'), username: 'identity', passwordSecret: 'redis_identity_password' }),
    },
    { provide: AUDIT, useFactory: () => new AuditClient(new InternalClient(required('AUDIT_SINK_URL'), 'audit-sink')) },
    {
      provide: AuthService,
      inject: [PRISMA, REDIS, AUDIT],
      useFactory: (db: PrismaClient, redis: Redis, audit: AuditClient) => new AuthService(db, redis, new MailOutbox(db), audit),
    },
    {
      provide: PendingPurge,
      inject: [PRISMA, AUDIT],
      useFactory: (db: PrismaClient, audit: AuditClient) => new PendingPurge(db, audit),
    },
    Connections,
  ],
})
export class IdentityModule {}
