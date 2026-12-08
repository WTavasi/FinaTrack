import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { CryptoError } from './errors';

// ADR-0005, RFC 6238: time-based one-time passwords for authenticator apps. Suite
// `otp-totp-sha1-v1`; index.ts checks the suite is active before calling these.

const STEP_SECONDS = 30;
const DIGITS = 6;
/** Codes from one step before or after are accepted, for clock drift. */
const WINDOW = 1;
const SECRET_BYTES = 20;
const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Encode(bytes: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32.charAt((value >>> (bits - 5)) & 31);
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32.charAt((value << (5 - bits)) & 31);
  return out;
}

function base32Decode(text: string): Buffer {
  if (!/^[A-Z2-7]{16,64}$/.test(text)) throw new CryptoError('invalid_argument');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const char of text) {
    value = (value << 5) | BASE32.indexOf(char);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** A new 160-bit secret, base32 as authenticator apps expect. */
export function newSecret(): string {
  return base32Encode(randomBytes(SECRET_BYTES));
}

export function codeAt(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', base32Decode(secret)).update(counter).digest();
  const offset = (mac[mac.length - 1] ?? 0) & 15;
  const binary = mac.readUInt32BE(offset) & 0x7fffffff;
  return String(binary % 10 ** DIGITS).padStart(DIGITS, '0');
}

export function stepAt(nowMs: number): number {
  return Math.floor(nowMs / 1000 / STEP_SECONDS);
}

/**
 * Returns the matched step, or null. A step at or before `lastUsedStep` never matches, so a
 * code cannot be used twice. Every candidate is compared, in constant time.
 */
export function verify(secret: string, code: string, lastUsedStep: number | null, nowMs: number): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const current = stepAt(nowMs);
  let matched: number | null = null;
  for (let step = current - WINDOW; step <= current + WINDOW; step += 1) {
    const ok = timingSafeEqual(Buffer.from(codeAt(secret, step)), Buffer.from(code));
    if (ok && (lastUsedStep === null || step > lastUsedStep) && matched === null) matched = step;
  }
  return matched;
}

/** otpauth:// URI for the QR code. The label is shown only in the user's own app. */
export function uri(secret: string, accountLabel: string): string {
  const label = encodeURIComponent(`FinaTrack:${accountLabel}`);
  return `otpauth://totp/${label}?secret=${secret}&issuer=FinaTrack&algorithm=SHA1&digits=${DIGITS}&period=${STEP_SECONDS}`;
}
