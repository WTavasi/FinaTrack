import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { z } from 'zod';
import { CryptoError } from './errors';

// ADR-0007: algorithms are configuration. Suites are declared in config/crypto-suites.yaml;
// business code never names an algorithm, only a purpose.

export const SUITE_IDS = [
  'fld-aes256gcm-v1',
  'sig-ed25519-v1',
  'sig-ecdsa-p256-v1',
  'sig-hybrid-ed25519-mldsa65-v1',
  'sig-slhdsa-v1',
  'kem-x25519-mlkem768-v1',
  'kh-hmacsha256-v1',
  'pw-argon2id-v1',
  'otp-totp-sha1-v1',
] as const;

export type SuiteId = (typeof SUITE_IDS)[number];

export const PURPOSES = [
  'field-encryption',
  'signature',
  'device-signature',
  'archive-signature',
  'key-exchange',
  'keyed-hash',
  'password',
  'one-time-password',
] as const;

export type Purpose = (typeof PURPOSES)[number];

const suiteSchema = z.strictObject({
  id: z.enum(SUITE_IDS),
  purpose: z.enum(PURPOSES),
  algorithms: z.array(z.string().min(1)).min(1),
  // planned suites are recognised (so old envelopes are understood) but never used.
  status: z.enum(['active', 'planned', 'retired']),
});

const configSchema = z.strictObject({
  version: z.literal(1),
  defaults: z.partialRecord(z.enum(PURPOSES), z.enum(SUITE_IDS)),
  suites: z.array(suiteSchema).min(1),
});

export type SuiteConfig = z.infer<typeof configSchema>;
export type Suite = z.infer<typeof suiteSchema>;

export function parseSuiteConfig(raw: unknown): SuiteConfig {
  const result = configSchema.safeParse(raw);
  if (!result.success) {
    throw new CryptoError('invalid_argument');
  }
  const config = result.data;
  const ids = new Set<string>();
  for (const suite of config.suites) {
    if (ids.has(suite.id)) throw new CryptoError('invalid_argument');
    ids.add(suite.id);
  }
  // A default must exist, serve the same purpose and be active.
  for (const [purpose, id] of Object.entries(config.defaults)) {
    const suite = config.suites.find((s) => s.id === id);
    if (suite?.purpose !== purpose || suite.status !== 'active') {
      throw new CryptoError('invalid_argument');
    }
  }
  return config;
}

export function loadSuiteConfig(path = join(__dirname, '../../../config/crypto-suites.yaml')): SuiteConfig {
  return parseSuiteConfig(parse(readFileSync(path, 'utf8')));
}

/** Returns the suite, or throws if it is unknown or may not be used to create new data. */
export function requireActiveSuite(config: SuiteConfig, id: string): Suite {
  const suite = config.suites.find((s) => s.id === id);
  if (!suite) throw new CryptoError('unsupported_suite');
  if (suite.status !== 'active') throw new CryptoError('suite_not_active');
  return suite;
}
