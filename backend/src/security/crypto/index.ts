// ADR-0007: the ONLY place in the backend that touches cryptographic primitives.
// Business code imports from 'src/security/crypto' and nothing else; ESLint enforces it.
//
// Phase 0 skeleton: the interface is final, but operations that need Vault keys are not
// wired yet and FAIL CLOSED (throw CryptoError('not_configured')). Never replace a throw
// below with a placeholder that "works" (e.g. returning the plaintext): ADR-0010.

import { randomBytes } from 'node:crypto';
import type { Envelope } from './envelope';
import { CryptoError } from './errors';

export { CryptoError } from './errors';
export type { CryptoErrorReason } from './errors';
export { decodeEnvelope, encodeEnvelope, parseEnvelope } from './envelope';
export type { Envelope } from './envelope';
export { loadSuiteConfig, parseSuiteConfig, requireActiveSuite } from './suites';
export type { Purpose, Suite, SuiteConfig, SuiteId } from './suites';

/** Context binds a ciphertext to where it belongs (additional authenticated data). */
export interface FieldContext {
  readonly table: string;
  readonly column: string;
  readonly ownerId: string;
}

export type SignaturePurpose = 'audit-checkpoint' | 'service-token' | 'export' | 'webhook';
export type KeyedHashPurpose = 'email-lookup' | 'session-token' | 'audit-actor' | 'recovery-code';

const MIN_TOKEN_BYTES = 16;
const MAX_TOKEN_BYTES = 64;

/** Cryptographically random token, base64url without padding. Sessions use 32 bytes (ADR-0004). */
export function randomToken(bytes: number): string {
  if (!Number.isInteger(bytes) || bytes < MIN_TOKEN_BYTES || bytes > MAX_TOKEN_BYTES) {
    throw new CryptoError('invalid_argument');
  }
  return randomBytes(bytes).toString('base64url');
}

function notConfigured(): never {
  throw new CryptoError('not_configured');
}

/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/no-unused-vars --
   Phase 0 stubs keep the final async signatures so callers do not change in Phase 1. */

export async function encryptField(plaintext: string, context: FieldContext): Promise<Envelope> {
  return notConfigured();
}

export async function decryptField(envelope: Envelope, context: FieldContext): Promise<string> {
  return notConfigured();
}

export async function signPayload(data: Uint8Array, purpose: SignaturePurpose): Promise<Envelope> {
  return notConfigured();
}

/** Phase 0: throws rather than returning false, so no caller can mistake "unknown" for "invalid". */
export async function verifySignature(
  data: Uint8Array,
  signature: Envelope,
  purpose: SignaturePurpose,
): Promise<boolean> {
  return notConfigured();
}

export async function hashPassword(password: string): Promise<string> {
  return notConfigured();
}

export async function verifyPassword(password: string, encodedHash: string | null): Promise<boolean> {
  return notConfigured();
}

export async function keyedHash(value: string, purpose: KeyedHashPurpose): Promise<string> {
  return notConfigured();
}

export async function shredKey(keyId: string): Promise<void> {
  return notConfigured();
}

/* eslint-enable @typescript-eslint/require-await, @typescript-eslint/no-unused-vars */
