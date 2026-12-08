import { argon2, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CryptoError } from './errors';

// ADR-0006: Argon2id with Node's built-in implementation (no native add-on). Parameters are
// stored in the PHC-format hash, so they can be raised later; needsRehash() says when.

interface Argon2Params {
  readonly memory: number; // KiB
  readonly passes: number;
  readonly parallelism: number;
}

const CURRENT: Argon2Params = { memory: 64 * 1024, passes: 3, parallelism: 1 };
const SALT_BYTES = 16;
const TAG_BYTES = 32;
/** ADR-0006: at most 128 characters; bytes bound the hashing cost for multi-byte input. */
const MAX_PASSWORD_BYTES = 512;
const MAX_PASSWORD_CHARS = 128;

// Bounds for hashes read back from storage, so a tampered row cannot make us burn memory.
const LIMITS = { memory: 256 * 1024, passes: 10, parallelism: 4 };

// ADR-0006: logins hold 64 MiB each; cap concurrent hashing to protect memory.
const MAX_CONCURRENT = 4;
const MAX_QUEUED = 64;
let running = 0;
const queue: (() => void)[] = [];

async function withSlot<T>(work: () => Promise<T>): Promise<T> {
  if (running >= MAX_CONCURRENT) {
    if (queue.length >= MAX_QUEUED) throw new CryptoError('busy');
    await new Promise<void>((resolve) => queue.push(resolve));
  }
  running += 1;
  try {
    return await work();
  } finally {
    running -= 1;
    queue.shift()?.();
  }
}

function derive(password: string, salt: Buffer, params: Argon2Params): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    argon2(
      'argon2id',
      { message: password, nonce: salt, tagLength: TAG_BYTES, ...params },
      (error, key) => {
        if (error) reject(new CryptoError('invalid_argument'));
        else resolve(key);
      },
    );
  });
}

const b64 = (buf: Buffer): string => buf.toString('base64').replace(/=+$/, '');

function encode(params: Argon2Params, salt: Buffer, tag: Buffer): string {
  return `$argon2id$v=19$m=${params.memory},t=${params.passes},p=${params.parallelism}$${b64(salt)}$${b64(tag)}`;
}

interface Parsed {
  readonly params: Argon2Params;
  readonly salt: Buffer;
  readonly tag: Buffer;
}

const PHC = /^\$argon2id\$v=19\$m=(\d{1,7}),t=(\d{1,2}),p=(\d{1,2})\$([A-Za-z0-9+/]{16,64})\$([A-Za-z0-9+/]{16,128})$/;

function parse(encoded: string): Parsed | null {
  const m = PHC.exec(encoded);
  if (!m) return null;
  const params = { memory: Number(m[1]), passes: Number(m[2]), parallelism: Number(m[3]) };
  if (
    params.memory < 8 * params.parallelism ||
    params.memory > LIMITS.memory ||
    params.passes < 1 ||
    params.passes > LIMITS.passes ||
    params.parallelism < 1 ||
    params.parallelism > LIMITS.parallelism
  ) {
    return null;
  }
  return { params, salt: Buffer.from(m[4] ?? '', 'base64'), tag: Buffer.from(m[5] ?? '', 'base64') };
}

function acceptable(password: string): boolean {
  return (
    password.length > 0 &&
    password.length <= MAX_PASSWORD_CHARS &&
    Buffer.byteLength(password, 'utf8') <= MAX_PASSWORD_BYTES
  );
}

export async function hashPassword(password: string): Promise<string> {
  if (!acceptable(password)) throw new CryptoError('invalid_argument');
  const salt = randomBytes(SALT_BYTES);
  const tag = await withSlot(() => derive(password, salt, CURRENT));
  return encode(CURRENT, salt, tag);
}

// A fixed hash with the current parameters. Verifying against it costs the same as a real
// check, so an unknown email takes as long as a wrong password (ADR-0006).
const DUMMY: Parsed = { params: CURRENT, salt: Buffer.alloc(SALT_BYTES, 0x5a), tag: Buffer.alloc(TAG_BYTES, 0xa5) };

/**
 * Constant-time check. Pass `null` when the account does not exist: the same work is done
 * against a dummy hash and the result is always false. Never throws for a wrong password.
 */
export async function verifyPassword(password: string, encodedHash: string | null): Promise<boolean> {
  const stored = encodedHash === null ? null : parse(encodedHash);
  const target = stored ?? DUMMY;
  const candidate = acceptable(password) ? password : 'x'.repeat(MAX_PASSWORD_CHARS);
  const tag = await withSlot(() => derive(candidate, target.salt, target.params));
  const match = tag.length === target.tag.length && timingSafeEqual(tag, target.tag);
  return match && stored !== null && acceptable(password);
}

/** True when a stored hash uses older parameters and should be replaced after a successful login. */
export function needsRehash(encodedHash: string): boolean {
  const parsed = parse(encodedHash);
  if (!parsed) return true;
  const { memory, passes, parallelism } = parsed.params;
  return (
    memory !== CURRENT.memory ||
    passes !== CURRENT.passes ||
    parallelism !== CURRENT.parallelism ||
    parsed.tag.length !== TAG_BYTES
  );
}

// ADR-0006, ADR-0026: new passwords are 12–128 characters and not on the bundled list of
// breached passwords. The list holds SHA-256 hashes (hex) of lower-cased entries of 12+
// characters, one per line; shorter entries are refused by length anyway.
const MIN_PASSWORD_CHARS = 12;
let breached: ReadonlySet<string> | null = null;

function breachedHashes(): ReadonlySet<string> {
  if (breached) return breached;
  let raw: string;
  try {
    raw = readFileSync(join(__dirname, '../../../config/breached-passwords.sha256'), 'utf8');
  } catch {
    // Fail closed: without the list, no new password can be accepted.
    throw new CryptoError('not_configured');
  }
  const hashes = raw.split('\n').filter((line) => /^[0-9a-f]{64}$/.test(line));
  if (hashes.length === 0) throw new CryptoError('not_configured');
  breached = new Set(hashes);
  return breached;
}

export type NewPasswordProblem = 'too_short' | 'too_long' | 'breached';

/** Null when the password may be used; otherwise why not. */
export function checkNewPassword(password: string): NewPasswordProblem | null {
  // Characters as a person sees them (an emoji counts once).
  const chars = Array.from(new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(password)).length;
  if (chars < MIN_PASSWORD_CHARS) return 'too_short';
  // Same bound as hashPassword() (UTF-16 length), so an accepted password can always be hashed.
  if (password.length > MAX_PASSWORD_CHARS || Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES) return 'too_long';
  const digest = createHash('sha256').update(password.normalize('NFKC').toLowerCase(), 'utf8').digest('hex');
  return breachedHashes().has(digest) ? 'breached' : null;
}
