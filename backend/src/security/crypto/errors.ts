/**
 * Errors raised by the crypto layer. Callers must treat every CryptoError as a denial
 * (ADR-0010: fail closed). Messages never contain key material, plaintext or ciphertext.
 */
export type CryptoErrorReason =
  | 'not_configured'
  | 'invalid_argument'
  | 'invalid_envelope'
  | 'unsupported_suite'
  | 'suite_not_active'
  | 'key_unavailable'
  | 'decryption_failed'
  | 'busy'
  | 'invalid_token';

export class CryptoError extends Error {
  readonly reason: CryptoErrorReason;

  constructor(reason: CryptoErrorReason) {
    super(`crypto_${reason}`);
    this.name = 'CryptoError';
    this.reason = reason;
  }
}
