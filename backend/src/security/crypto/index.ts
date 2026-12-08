// ADR-0007: the ONLY place in the backend that touches cryptographic primitives.
// Business code imports from 'src/security/crypto' and nothing else; ESLint enforces it.
//
// Every operation that needs a key FAILS CLOSED until configureCrypto() has been called with
// a key provider (ADR-0010). Never replace a throw below with a placeholder that "works".

import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  createPublicKey,
  hkdfSync,
  randomBytes,
  verify as verifyAsymmetric,
  type KeyObject,
} from 'node:crypto';
import type { Envelope } from './envelope';
import { CryptoError } from './errors';
import { assertOwner, type KeyProvider } from './keys';
import { requireActiveSuite, type SuiteConfig } from './suites';

export { CryptoError } from './errors';
export type { CryptoErrorReason } from './errors';
export { decodeEnvelope, encodeEnvelope, parseEnvelope } from './envelope';
export type { Envelope } from './envelope';
export type { KeyProvider, DataKey, SigningKeyInfo, Owner } from './keys';
export { loadSuiteConfig, parseSuiteConfig, requireActiveSuite } from './suites';
export type { Purpose, Suite, SuiteConfig, SuiteId } from './suites';
export { hashPassword, needsRehash, verifyPassword } from './password';

/** Context binds a ciphertext to where it belongs (additional authenticated data). */
export interface FieldContext {
  readonly table: string;
  readonly column: string;
  readonly ownerId: string;
}

export type SignaturePurpose = 'audit-checkpoint' | 'service-token' | 'export' | 'webhook';
export type KeyedHashPurpose = 'email-lookup' | 'session-token' | 'audit-actor' | 'recovery-code';

interface CryptoState {
  readonly provider: KeyProvider;
  readonly suites: SuiteConfig;
}

let state: CryptoState | null = null;

/** Called once at service start-up. Until then, key operations throw `not_configured`. */
export function configureCrypto(provider: KeyProvider, suites: SuiteConfig): void {
  requireActiveSuite(suites, 'fld-aes256gcm-v1');
  requireActiveSuite(suites, 'kh-hmacsha256-v1');
  state = { provider, suites };
}

/** Test helper: back to the unconfigured (fail-closed) state. */
export function resetCryptoForTests(): void {
  state = null;
}

function current(): CryptoState {
  if (!state) throw new CryptoError('not_configured');
  return state;
}

const MIN_TOKEN_BYTES = 16;
const MAX_TOKEN_BYTES = 64;

/** Cryptographically random token, base64url without padding. Sessions use 32 bytes (ADR-0004). */
export function randomToken(bytes: number): string {
  if (!Number.isInteger(bytes) || bytes < MIN_TOKEN_BYTES || bytes > MAX_TOKEN_BYTES) {
    throw new CryptoError('invalid_argument');
  }
  return randomBytes(bytes).toString('base64url');
}

// ADR-0024: one data key per owner; purpose-specific subkeys are derived from it, so
// shredding the data key destroys every subkey too.
function subkey(dataKey: Buffer, info: string): Buffer {
  return Buffer.from(hkdfSync('sha256', dataKey, Buffer.alloc(0), `finatrack/${info}/v1`, 32));
}

const IDENTIFIER = /^[a-z][a-z0-9_]{0,62}$/;

function aadFor(context: FieldContext): Buffer {
  if (!IDENTIFIER.test(context.table) || !IDENTIFIER.test(context.column)) {
    throw new CryptoError('invalid_argument');
  }
  assertOwner(context.ownerId);
  return Buffer.from(`fld|${context.table}|${context.column}|${context.ownerId}`, 'utf8');
}

const FIELD_SUITE = 'fld-aes256gcm-v1';
const GCM_NONCE_BYTES = 12;
const GCM_TAG_BYTES = 16;
const MAX_FIELD_BYTES = 64 * 1024;

/** AES-256-GCM under the owner's data key, bound to table, column and owner. */
export async function encryptField(plaintext: string, context: FieldContext): Promise<Envelope> {
  const { provider, suites } = current();
  requireActiveSuite(suites, FIELD_SUITE);
  const aad = aadFor(context);
  const data = Buffer.from(plaintext, 'utf8');
  if (data.length > MAX_FIELD_BYTES) throw new CryptoError('invalid_argument');

  const dataKey = await provider.dataKey(context.ownerId, { create: true });
  const nonce = randomBytes(GCM_NONCE_BYTES);
  const cipher = createCipheriv('aes-256-gcm', subkey(dataKey.key, 'field-encryption'), nonce, {
    authTagLength: GCM_TAG_BYTES,
  });
  cipher.setAAD(aad);
  const ct = Buffer.concat([cipher.update(data), cipher.final(), cipher.getAuthTag()]);
  return { v: 1, suite: FIELD_SUITE, kid: dataKey.kid, nonce: nonce.toString('base64url'), ct: ct.toString('base64url') };
}

/** Throws `decryption_failed` for any tampering, wrong context or wrong key; never returns partial data. */
export async function decryptField(envelope: Envelope, context: FieldContext): Promise<string> {
  const { provider } = current();
  if (envelope.suite !== FIELD_SUITE) throw new CryptoError('unsupported_suite');
  const aad = aadFor(context);
  if (!envelope.nonce) throw new CryptoError('invalid_envelope');
  const nonce = Buffer.from(envelope.nonce, 'base64url');
  const sealed = Buffer.from(envelope.ct, 'base64url');
  if (nonce.length !== GCM_NONCE_BYTES || sealed.length < GCM_TAG_BYTES) {
    throw new CryptoError('invalid_envelope');
  }

  const dataKey = await provider.dataKey(context.ownerId, { create: false });
  if (dataKey.kid !== envelope.kid) throw new CryptoError('decryption_failed');
  try {
    const decipher = createDecipheriv('aes-256-gcm', subkey(dataKey.key, 'field-encryption'), nonce, {
      authTagLength: GCM_TAG_BYTES,
    });
    decipher.setAAD(aad);
    decipher.setAuthTag(sealed.subarray(sealed.length - GCM_TAG_BYTES));
    const plain = Buffer.concat([decipher.update(sealed.subarray(0, sealed.length - GCM_TAG_BYTES)), decipher.final()]);
    return plain.toString('utf8');
  } catch {
    throw new CryptoError('decryption_failed');
  }
}

const MAX_HASH_INPUT_BYTES = 4096;

/**
 * HMAC-SHA-256 for lookups without storing the raw value. `audit-actor` uses a per-user key
 * (the value is the user id), so shredding that user makes their audit pseudonym unlinkable
 * (ADR-0011, ADR-0012). The other purposes use global keys.
 */
export async function keyedHash(value: string, purpose: KeyedHashPurpose): Promise<string> {
  const { provider, suites } = current();
  requireActiveSuite(suites, 'kh-hmacsha256-v1');
  if (value.length === 0 || Buffer.byteLength(value, 'utf8') > MAX_HASH_INPUT_BYTES) {
    throw new CryptoError('invalid_argument');
  }
  const owner = purpose === 'audit-actor' ? value : 'global';
  assertOwner(owner);
  const dataKey = await provider.dataKey(owner, { create: purpose === 'audit-actor' });
  return createHmac('sha256', subkey(dataKey.key, `keyed-hash/${purpose}`)).update(value, 'utf8').digest('base64url');
}

const SIGNATURE_SUITE = 'sig-ed25519-v1';

/** Ed25519 signature by a key the provider holds (Vault Transit); the private key never leaves it. */
export async function signPayload(data: Uint8Array, purpose: SignaturePurpose): Promise<Envelope> {
  const { provider, suites } = current();
  requireActiveSuite(suites, SIGNATURE_SUITE);
  const { kid, signature } = await provider.sign(`sig-${purpose}`, data);
  return { v: 1, suite: SIGNATURE_SUITE, kid, ct: signature.toString('base64url') };
}

/** Returns false for any invalid signature. Throws only when the check itself cannot be made. */
export async function verifySignature(data: Uint8Array, signature: Envelope, purpose: SignaturePurpose): Promise<boolean> {
  const { provider } = current();
  if (signature.suite !== SIGNATURE_SUITE) return false;
  if (!signature.kid.startsWith(`transit:sig-${purpose}:`)) return false;
  const { publicKeySpki } = await provider.publicKey(signature.kid);
  const key = createPublicKey({ key: publicKeySpki, format: 'der', type: 'spki' });
  if (key.asymmetricKeyType !== 'ed25519') return false;
  try {
    return verifyAsymmetric(null, data, key, Buffer.from(signature.ct, 'base64url'));
  } catch {
    return false;
  }
}

function p256Key(publicKeySpki: string): KeyObject | null {
  try {
    const key = createPublicKey({ key: Buffer.from(publicKeySpki, 'base64url'), format: 'der', type: 'spki' });
    return key.asymmetricKeyType === 'ec' && key.asymmetricKeyDetails?.namedCurve === 'prime256v1' ? key : null;
  } catch {
    return null;
  }
}

/** True when `publicKeySpki` (base64url DER) is a valid P-256 public key, for device registration. */
export function isDevicePublicKey(publicKeySpki: string): boolean {
  return p256Key(publicKeySpki) !== null;
}

/**
 * ADR-0004: checks a request signature made by a device's Secure Enclave key
 * (`sig-ecdsa-p256-v1`: ECDSA P-256, SHA-256, DER). Malformed input is simply invalid.
 */
export function verifyDeviceSignature(data: Uint8Array, signatureDer: string, publicKeySpki: string): boolean {
  const { suites } = current();
  requireActiveSuite(suites, 'sig-ecdsa-p256-v1');
  const key = p256Key(publicKeySpki);
  if (!key) return false;
  try {
    return verifyAsymmetric('sha256', data, { key, dsaEncoding: 'der' }, Buffer.from(signatureDer, 'base64url'));
  } catch {
    return false;
  }
}

const CHAIN_GENESIS = 'genesis';

/**
 * ADR-0011: one link of the audit hash chain, SHA-256 over the previous hash and the
 * canonical event. `previous` is null for the first event. Needs no key.
 */
export function chainHash(previous: string | null, canonicalEvent: string): string {
  return createHash('sha256')
    .update(previous ?? CHAIN_GENESIS, 'utf8')
    .update('\n', 'utf8')
    .update(canonicalEvent, 'utf8')
    .digest('base64url');
}

/** ADR-0012: crypto-shredding. Everything encrypted for this owner becomes unreadable. */
export async function shredKey(ownerId: string): Promise<void> {
  const { provider } = current();
  assertOwner(ownerId);
  if (ownerId === 'global') throw new CryptoError('invalid_argument');
  await provider.shred(ownerId);
}

export { VaultClient } from './vault/vault-client';
export type { VaultClientOptions } from './vault/vault-client';
export { VaultKeyProvider } from './vault/vault-key-provider';
