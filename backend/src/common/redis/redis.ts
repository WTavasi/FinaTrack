import { createClient } from '@redis/client';
import { readSecret } from '../config/secrets';
import { AppError } from '../errors/app-error';

// ADR-0008, ADR-0020: each service talks to Redis as its own ACL user, limited to its key
// prefix. Commands never queue while disconnected and time out quickly, so callers fail
// closed instead of waiting.

const COMMAND_TIMEOUT_MS = 1000;

export interface RedisSettings {
  readonly host: string;
  readonly username: string;
  readonly passwordSecret: string;
}

export function createRedis(settings: RedisSettings) {
  const client = createClient({
    username: settings.username,
    password: readSecret(settings.passwordSecret),
    disableOfflineQueue: true,
    // ACL users are limited to the commands they need; CLIENT SETINFO is not one of them.
    disableClientInfo: true,
    RESP: 2,
    socket: {
      host: settings.host,
      port: 6379,
      connectTimeout: 2000,
      reconnectStrategy: (retries: number) => Math.min(retries * 200, 2000),
    },
  });
  // Errors surface on each command; this only stops them crashing the process.
  client.on('error', () => undefined);
  return client;
}

export type Redis = ReturnType<typeof createRedis>;

/** Runs one Redis command; any failure or timeout is `service_unavailable`. */
export async function redisCall<T>(work: () => Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      work(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error('redis_timeout'));
        }, COMMAND_TIMEOUT_MS);
      }),
    ]);
  } catch {
    throw new AppError('service_unavailable', 'redis_unavailable');
  } finally {
    clearTimeout(timer);
  }
}
