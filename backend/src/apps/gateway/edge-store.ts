import { type Redis, redisCall } from '../../common/redis/redis';

// ADR-0020: the gateway's own Redis. Only `nonce:` and `rl:` keys; rate-limit keys hold a
// keyed hash, never a raw IP address or token. Any Redis failure denies (fail closed).

const NONCE_TTL_S = 120;

export class EdgeStore {
  constructor(private readonly redis: Redis) {}

  /** True the first time a nonce is seen within 120 seconds; false for a replay. */
  async claimNonce(nonce: string): Promise<boolean> {
    const result = await redisCall(() => this.redis.set(`nonce:${nonce}`, '1', { condition: 'NX', expiration: { type: 'EX', value: NONCE_TTL_S } }));
    return result === 'OK';
  }

  /** Counts one hit; true while the count is within `limit` for the window. */
  async withinLimit(group: string, keyHash: string, limit: number, windowS: number): Promise<boolean> {
    const key = `rl:${group}:${keyHash}`;
    const count = await redisCall(async () => {
      const value = await this.redis.incr(key);
      // NX: set the window once; repeating it every time means a crash between the two
      // commands can never leave a counter without an expiry.
      await this.redis.expire(key, windowS, 'NX');
      return value;
    });
    return count <= limit;
  }
}
