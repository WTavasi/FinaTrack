import { createCipheriv, createDecipheriv, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { CryptoError, type DataKey, type KeyProvider, type SigningKeyInfo } from '../../src/security/crypto';

/**
 * Test double for the Vault key provider. Same contract: unknown owners fail unless
 * `create` is set, `global` is pre-created, and a shredded key is gone for good.
 * Lives in test/ only; production code has no in-memory key store.
 */
export class MemoryKeyProvider implements KeyProvider {
  private readonly keys = new Map<string, DataKey>([['global', { kid: 'dek:global:1', key: randomBytes(32) }]]);
  private readonly signing = generateKeyPairSync('ed25519');
  failing = false;

  dataKey(owner: string, options: { create: boolean }): Promise<DataKey> {
    if (this.failing) return Promise.reject(new CryptoError('key_unavailable'));
    const existing = this.keys.get(owner);
    if (existing) return Promise.resolve(existing);
    // Like Vault: after shredding, only a brand-new key can be created; old data stays unreadable.
    if (!options.create) return Promise.reject(new CryptoError('key_unavailable'));
    const created = { kid: `dek:${owner}:1`, key: randomBytes(32) };
    this.keys.set(owner, created);
    return Promise.resolve(created);
  }

  sign(keyName: string, data: Uint8Array): Promise<{ kid: string; signature: Buffer }> {
    if (keyName !== 'sig-audit-checkpoint') return Promise.reject(new CryptoError('not_configured'));
    return Promise.resolve({ kid: `transit:${keyName}:1`, signature: sign(null, data, this.signing.privateKey) });
  }

  publicKey(kid: string): Promise<SigningKeyInfo> {
    if (kid !== 'transit:sig-audit-checkpoint:1') return Promise.reject(new CryptoError('key_unavailable'));
    return Promise.resolve({ kid, publicKeySpki: this.signing.publicKey.export({ format: 'der', type: 'spki' }) });
  }

  private readonly sealing = new Map<string, Buffer>([['queue-mail', randomBytes(32)]]);

  seal(keyName: string, plaintext: Buffer, aad: Buffer): Promise<string> {
    const key = this.sealing.get(keyName);
    if (!key) return Promise.reject(new CryptoError('key_unavailable'));
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: 16 }).setAAD(aad);
    const sealed = Buffer.concat([iv, cipher.update(plaintext), cipher.final(), cipher.getAuthTag()]);
    return Promise.resolve(`vault:v1:${sealed.toString('base64')}`);
  }

  open(keyName: string, ciphertext: string, aad: Buffer): Promise<Buffer> {
    const key = this.sealing.get(keyName);
    if (!key) return Promise.reject(new CryptoError('key_unavailable'));
    try {
      const raw = Buffer.from(ciphertext.replace(/^vault:v1:/, ''), 'base64');
      const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12), { authTagLength: 16 }).setAAD(aad);
      decipher.setAuthTag(raw.subarray(raw.length - 16));
      return Promise.resolve(Buffer.concat([decipher.update(raw.subarray(12, raw.length - 16)), decipher.final()]));
    } catch {
      return Promise.reject(new CryptoError('decryption_failed'));
    }
  }

  shred(owner: string): Promise<void> {
    if (this.failing) return Promise.reject(new CryptoError('key_unavailable'));
    this.keys.delete(owner);
    return Promise.resolve();
  }
}
