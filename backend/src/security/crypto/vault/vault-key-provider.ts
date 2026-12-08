import { CryptoError } from '../errors';
import type { DataKey, KeyProvider, Owner, SigningKeyInfo } from '../keys';
import type { VaultClient } from './vault-client';

// ADR-0024: envelope encryption with Vault.
//   Transit key `owner-<id>` (AES-256-GCM) wraps the owner's data key.
//   KV `kv/finatrack/deks/<id>` holds only the wrapped data key.
//   Plaintext data keys stay in this process's memory for at most CACHE_MS.
// Signing keys are Transit Ed25519 keys; the private half never leaves Vault.

const CACHE_MS = 5 * 60 * 1000;
const DEK_VERSION = 1;
// DER prefix of an Ed25519 SubjectPublicKeyInfo (RFC 8410) before the 32-byte key.
const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

const str = (value: unknown): string => {
  if (typeof value !== 'string' || value.length === 0) throw new CryptoError('key_unavailable');
  return value;
};

export class VaultKeyProvider implements KeyProvider {
  private readonly cache = new Map<Owner, { dataKey: DataKey; expires: number }>();
  private readonly publicKeys = new Map<string, SigningKeyInfo>();

  constructor(private readonly vault: VaultClient) {}

  async dataKey(owner: Owner, options: { create: boolean }): Promise<DataKey> {
    const cached = this.cache.get(owner);
    if (cached && Date.now() < cached.expires) return cached.dataKey;

    let wrapped = await this.readWrapped(owner);
    if (wrapped === null) {
      if (!options.create || owner === 'global') throw new CryptoError('key_unavailable');
      wrapped = await this.createWrapped(owner);
    }
    const unwrapped = await this.vault.request('POST', `transit/decrypt/owner-${owner}`, { ciphertext: wrapped });
    if (unwrapped === null) throw new CryptoError('key_unavailable');
    const key = Buffer.from(str(unwrapped.plaintext), 'base64');
    if (key.length !== 32) throw new CryptoError('key_unavailable');

    const dataKey = { kid: `dek:${owner}:${DEK_VERSION}`, key };
    this.cache.set(owner, { dataKey, expires: Date.now() + CACHE_MS });
    return dataKey;
  }

  async sign(keyName: string, data: Uint8Array): Promise<{ kid: string; signature: Buffer }> {
    const result = await this.vault.request('POST', `transit/sign/${keyName}`, {
      input: Buffer.from(data).toString('base64'),
    });
    if (result === null) throw new CryptoError('not_configured');
    // Vault returns "vault:v<version>:<base64 signature>".
    const match = /^vault:v(\d+):([A-Za-z0-9+/=]+)$/.exec(str(result.signature));
    if (!match) throw new CryptoError('key_unavailable');
    return { kid: `transit:${keyName}:${match[1] ?? ''}`, signature: Buffer.from(match[2] ?? '', 'base64') };
  }

  async publicKey(kid: string): Promise<SigningKeyInfo> {
    const known = this.publicKeys.get(kid);
    if (known) return known;
    const match = /^transit:(sig-[a-z-]+):(\d+)$/.exec(kid);
    if (!match) throw new CryptoError('invalid_argument');
    const result = await this.vault.request('GET', `transit/keys/${match[1] ?? ''}`);
    const versions = result?.keys as Record<string, { public_key?: unknown } | undefined> | undefined;
    const raw = Buffer.from(str(versions?.[match[2] ?? '']?.public_key), 'base64');
    if (raw.length !== 32) throw new CryptoError('key_unavailable');
    const info = { kid, publicKeySpki: Buffer.concat([ED25519_SPKI_PREFIX, raw]) };
    this.publicKeys.set(kid, info);
    return info;
  }

  async seal(keyName: string, plaintext: Buffer, aad: Buffer): Promise<string> {
    const result = await this.vault.request('POST', `transit/encrypt/${keyName}`, {
      plaintext: plaintext.toString('base64'),
      associated_data: aad.toString('base64'),
    });
    const ciphertext = str(result?.ciphertext);
    if (!/^vault:v\d+:[A-Za-z0-9+/=]+$/.test(ciphertext)) throw new CryptoError('key_unavailable');
    return ciphertext;
  }

  async open(keyName: string, ciphertext: string, aad: Buffer): Promise<Buffer> {
    let result: Record<string, unknown> | null;
    try {
      result = await this.vault.request('POST', `transit/decrypt/${keyName}`, {
        ciphertext,
        associated_data: aad.toString('base64'),
      });
    } catch {
      // Vault answers 400 for tampered ciphertext or wrong associated data.
      throw new CryptoError('decryption_failed');
    }
    return Buffer.from(str(result?.plaintext), 'base64');
  }

  /**
   * Safe to repeat: a retry after a partial shred finishes the job. The Transit key goes first,
   * since without it the wrapped data key can never be unwrapped. Vault refuses to delete a
   * Transit key that does not exist, so its existence is checked first (metadata only).
   */
  async shred(owner: Owner): Promise<void> {
    this.cache.delete(owner);
    if ((await this.vault.request('GET', `transit/keys/owner-${owner}`)) !== null) {
      await this.vault.request('DELETE', `transit/keys/owner-${owner}`);
    }
    await this.vault.request('DELETE', `kv/metadata/finatrack/deks/${owner}`);
  }

  private async readWrapped(owner: Owner): Promise<string | null> {
    const entry = await this.vault.request('GET', `kv/data/finatrack/deks/${owner}`);
    const data = entry?.data as { wrapped?: unknown } | undefined;
    return data?.wrapped === undefined ? null : str(data.wrapped);
  }

  private async createWrapped(owner: Owner): Promise<string> {
    await this.vault.request('POST', `transit/keys/owner-${owner}`, { type: 'aes256-gcm96' });
    await this.vault.request('POST', `transit/keys/owner-${owner}/config`, { deletion_allowed: true });
    const generated = await this.vault.request('POST', `transit/datakey/wrapped/owner-${owner}`, { bits: 256 });
    const wrapped = str(generated?.ciphertext);
    // cas=0: write only if nobody else created this owner's key first; otherwise use theirs.
    try {
      await this.vault.request('POST', `kv/data/finatrack/deks/${owner}`, { options: { cas: 0 }, data: { wrapped } });
      return wrapped;
    } catch {
      const existing = await this.readWrapped(owner);
      if (existing === null) throw new CryptoError('key_unavailable');
      return existing;
    }
  }
}
