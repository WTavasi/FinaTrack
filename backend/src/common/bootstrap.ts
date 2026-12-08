import 'reflect-metadata';
import type { INestApplication, Type } from '@nestjs/common';
import { NestFactory, Reflector } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { ConfigError, loadConfig, type ServiceName } from './config/env';
import { configureCryptoFromEnv, configureGatewayCrypto } from './crypto-setup';
import { SafeExceptionFilter } from './errors/safe-exception.filter';
import { requestIdMiddleware } from './http/request-id';
import { configureServiceIdentityFromSecrets } from './service-identity';
import { JsonLogger } from './logging/json-logger';
import type { Service } from '../security/crypto';
import { DefaultDenyGuard } from '../security/policy/default-deny.guard';

const MAX_JSON_BODY = '64kb';

/** Applies the cross-cutting controls every service shares. Used by tests too. */
export function configureApp(app: INestApplication, logger: JsonLogger): void {
  const express = app as NestExpressApplication;
  express.disable('x-powered-by');
  express.set('etag', false);
  const filter = new SafeExceptionFilter(logger);
  express.use(requestIdMiddleware);
  // DESIGN.md §9.2: bounded bodies, JSON objects and arrays only.
  express.useBodyParser('json', { limit: MAX_JSON_BODY, strict: true });
  // Errors raised by Express middleware (e.g. malformed or oversized JSON) never reach
  // Nest's filters, so route them through the same safe shape here (ADR-0010).
  express.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    filter.catchHttp(err, req, res);
  });
  express.useGlobalFilters(filter);
  express.useGlobalGuards(new DefaultDenyGuard(express.get(Reflector)));
}

export async function createServiceApp(name: ServiceName, rootModule: Type<unknown>, logger: JsonLogger) {
  const app = await NestFactory.create<NestExpressApplication>(rootModule, {
    logger,
    bodyParser: false,
    // The gateway hashes the exact body bytes a device signed (ADR-0004).
    rawBody: true,
    abortOnError: false,
  });
  configureApp(app, logger);
  app.enableShutdownHooks();
  logger.event('info', 'service_configured', { service: name });
  return app;
}

/** Entry point for every service. Any start-up failure exits non-zero (fail closed). */
export interface StartOptions {
  /**
   * Where keys come from: `vault` (ADR-0024), or `gateway-local` for the gateway's one local
   * hashing key (ADR-0020). Without it, key operations fail closed.
   */
  readonly crypto?: 'vault' | 'gateway-local';
  /**
   * Load this service's signing key for service tokens, and the public keys of the services
   * allowed to call it (ADR-0008, ADR-0026). Only for services that call or are called.
   */
  readonly serviceIdentity?: { readonly callers: readonly Service[] };
}

export async function startService(name: ServiceName, rootModule: Type<unknown>, options: StartOptions = {}): Promise<void> {
  const logger = new JsonLogger(name);
  process.on('unhandledRejection', (reason) => {
    logger.event('error', 'unhandled_rejection', { errorName: reason instanceof Error ? reason.name : typeof reason });
    process.exit(1);
  });
  try {
    const config = loadConfig(process.env, name);
    if (options.crypto === 'vault') configureCryptoFromEnv();
    if (options.crypto === 'gateway-local') configureGatewayCrypto();
    if (options.serviceIdentity) configureServiceIdentityFromSecrets(name, options.serviceIdentity.callers);
    const app = await createServiceApp(name, rootModule, logger);
    await app.listen(config.port, config.host);
    logger.event('info', 'service_started', { status: 'listening', dataRegion: config.dataRegion });
  } catch (error) {
    logger.event('error', 'service_start_failed', {
      errorName: error instanceof Error ? error.name : typeof error,
      variables: error instanceof ConfigError ? error.variables.join(',') : undefined,
    });
    process.exit(1);
  }
}
