import { CryptoError } from './errors';
import type { DataKey, KeyProvider, Owner, SigningKeyInfo } from './keys';

/**
 * ADR-0020, ADR-0026: the gateway cannot reach Vault. It holds exactly one key, a 32-byte
 * Docker secret, served as the `global` data key so keyed hashes of IP addresses and session
 * references work. Every other operation fails closed.
 */
export class LocalKeyProvider implements KeyProvider {
  private readonly key: DataKey;

  constructor(hashKey: Buffer) {
    if (hashKey.length !== 32) throw new CryptoError('invalid_argument');
    this.key = { kid: 'local:global:1', key: Buffer.from(hashKey) };
  }

  dataKey(owner: Owner): Promise<DataKey> {
    return owner === 'global' ? Promise.resolve(this.key) : Promise.reject(new CryptoError('key_unavailable'));
  }

  sign(): Promise<{ kid: string; signature: Buffer }> {
    return Promise.reject(new CryptoError('not_configured'));
  }

  publicKey(): Promise<SigningKeyInfo> {
    return Promise.reject(new CryptoError('not_configured'));
  }

  shred(): Promise<void> {
    return Promise.reject(new CryptoError('not_configured'));
  }

  seal(): Promise<string> {
    return Promise.reject(new CryptoError('not_configured'));
  }

  open(): Promise<Buffer> {
    return Promise.reject(new CryptoError('not_configured'));
  }
}
