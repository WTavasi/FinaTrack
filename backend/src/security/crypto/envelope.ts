import { z } from 'zod';
import { CryptoError } from './errors';
import { SUITE_IDS } from './suites';

// ADR-0007: every ciphertext and signature is self-describing, so a suite change never
// makes old data unreadable. Unknown fields are rejected, not ignored (ADR-0010).

const base64url = z.string().regex(/^[A-Za-z0-9_-]*$/);

const envelopeSchema = z.strictObject({
  v: z.literal(1),
  suite: z.enum(SUITE_IDS),
  kid: z.string().min(1).max(200).regex(/^[A-Za-z0-9:._/-]+$/),
  // Field ciphertexts always carry a nonce (checked by decryptField); signatures have none.
  nonce: base64url.min(1).max(64).optional(),
  ct: base64url.min(1),
  aad: base64url.max(1024).optional(),
});

export type Envelope = z.infer<typeof envelopeSchema>;

export function parseEnvelope(raw: unknown): Envelope {
  const result = envelopeSchema.safeParse(raw);
  if (!result.success) throw new CryptoError('invalid_envelope');
  return result.data;
}

export function decodeEnvelope(serialised: string): Envelope {
  let raw: unknown;
  try {
    raw = JSON.parse(serialised);
  } catch {
    throw new CryptoError('invalid_envelope');
  }
  return parseEnvelope(raw);
}

export function encodeEnvelope(envelope: Envelope): string {
  return JSON.stringify(parseEnvelope(envelope));
}
