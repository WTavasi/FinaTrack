import { readFileSync } from 'node:fs';
import { ConfigError } from './env';

// Secrets arrive as Docker secrets files (/run/secrets/<name>), never as environment
// variables, so they do not show up in `docker inspect` or process listings.

const SECRETS_DIR = '/run/secrets';

/** Reads a secret file; throws ConfigError naming the secret (never its value). */
export function readSecret(name: string, dir = SECRETS_DIR): string {
  if (!/^[a-z0-9_]+$/.test(name)) throw new ConfigError([name]);
  try {
    const value = readFileSync(`${dir}/${name}`, 'utf8').trim();
    if (value.length === 0) throw new ConfigError([name]);
    return value;
  } catch {
    throw new ConfigError([name]);
  }
}
