import { CryptoError } from './errors';

// ADR-0024: where keys live. The crypto layer asks a KeyProvider for key material and never
// stores keys itself. The production provider is Vault (./vault); tests use an in-memory one.

/** An owner is a user id (UUID) or `global` for system-wide lookup keys. */
export type Owner = string;

const OWNER_PATTERN = /^(global|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

export function assertOwner(owner: string): asserts owner is Owner {
  if (!OWNER_PATTERN.test(owner)) throw new CryptoError('invalid_argument');
}

export interface DataKey {
  /** Key id recorded in envelopes, e.g. `dek:<owner>:1`. */
  readonly kid: string;
  /** 32 bytes. Never logged, never returned outside the crypto layer. */
  readonly key: Buffer;
}

export interface SigningKeyInfo {
  readonly kid: string;
  /** DER-encoded SubjectPublicKeyInfo. */
  readonly publicKeySpki: Buffer;
}

export interface KeyProvider {
  /** The owner's data-encryption key, created on first use if `create` is true. */
  dataKey(owner: Owner, options: { create: boolean }): Promise<DataKey>;
  /** Signs with a named signing key held by the provider; the private key never leaves it. */
  sign(keyName: string, data: Uint8Array): Promise<{ kid: string; signature: Buffer }>;
  /** Public key for a signing key id, for local verification. */
  publicKey(kid: string): Promise<SigningKeyInfo>;
  /** Destroys the owner's keys. Everything encrypted under them becomes unreadable. */
  shred(owner: Owner): Promise<void>;
  /**
   * Encrypts with a named key the provider holds (ADR-0026: the mail queue). The caller's
   * policy decides whether it may encrypt, decrypt or both; `aad` is authenticated, not stored.
   */
  seal(keyName: string, plaintext: Buffer, aad: Buffer): Promise<string>;
  open(keyName: string, ciphertext: string, aad: Buffer): Promise<Buffer>;
}
