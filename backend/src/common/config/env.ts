import { z } from 'zod';

export const SERVICE_NAMES = ['gateway', 'identity', 'portfolio', 'integrations', 'audit-sink'] as const;
export type ServiceName = (typeof SERVICE_NAMES)[number];

const region = z.string().regex(/^(local|[a-z]{2}-[a-z0-9-]{2,40})$/);

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']),
  SERVICE_NAME: z.enum(SERVICE_NAMES),
  // ADR-0008: each service binds only to its own zone address, never 0.0.0.0 by default.
  HOST: z.union([z.ipv4(), z.literal('127.0.0.1')]),
  PORT: z.coerce.number().int().min(1024).max(65535),
  // ADR-0013: region is one setting; every data store must be in it.
  DATA_REGION: region,
  // "postgres=local,redis=local,vault=local" – the region each configured data store is in.
  DATA_STORE_REGIONS: z.string().max(500).default(''),
});

export type ServiceConfig = Readonly<{
  nodeEnv: 'development' | 'test' | 'production';
  serviceName: ServiceName;
  host: string;
  port: number;
  dataRegion: string;
  dataStoreRegions: ReadonlyMap<string, string>;
}>;

/** Thrown when configuration is invalid. Lists variable names only, never values. */
export class ConfigError extends Error {
  readonly variables: readonly string[];

  constructor(variables: readonly string[]) {
    super(`invalid configuration: ${variables.join(', ')}`);
    this.name = 'ConfigError';
    this.variables = variables;
  }
}

function parseStoreRegions(raw: string): Map<string, string> {
  const map = new Map<string, string>();
  if (raw.trim() === '') return map;
  for (const pair of raw.split(',')) {
    const [store, value, ...rest] = pair.split('=').map((s) => s.trim());
    if (!store || !value || rest.length > 0 || !/^[a-z]+$/.test(store) || !region.safeParse(value).success) {
      throw new ConfigError(['DATA_STORE_REGIONS']);
    }
    if (map.has(store)) throw new ConfigError(['DATA_STORE_REGIONS']);
    map.set(store, value);
  }
  return map;
}

/**
 * Validates the environment for a service. Throws ConfigError; the caller exits.
 * A service never starts with partial or guessed configuration (ADR-0010, ADR-0013).
 */
export function loadConfig(env: NodeJS.ProcessEnv, expected: ServiceName): ServiceConfig {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    const names = [...new Set(result.error.issues.map((i) => String(i.path[0] ?? 'unknown')))];
    throw new ConfigError(names);
  }
  const e = result.data;
  if (e.SERVICE_NAME !== expected) throw new ConfigError(['SERVICE_NAME']);
  if (e.HOST === '0.0.0.0') throw new ConfigError(['HOST']);

  const stores = parseStoreRegions(e.DATA_STORE_REGIONS);
  // ADR-0013: refuse to start if any data store is outside DATA_REGION.
  for (const value of stores.values()) {
    if (value !== e.DATA_REGION) throw new ConfigError(['DATA_STORE_REGIONS']);
  }

  return Object.freeze({
    nodeEnv: e.NODE_ENV,
    serviceName: e.SERVICE_NAME,
    host: e.HOST,
    port: e.PORT,
    dataRegion: e.DATA_REGION,
    dataStoreRegions: stores,
  });
}
