# 0007. One crypto abstraction layer, configurable suites, PQC path

- Status: accepted
- Date: 2026-12-08
- Deciders: Wyclef Tavasi
- Design document sections: §7

## Context and problem statement

Financial records are long-lived. Data encrypted or signed today may need to stay
confidential and verifiable for years, which makes "harvest now, decrypt later" attacks by a
future quantum computer a real concern. Algorithms will also be deprecated over time. If
algorithm calls are scattered through business code, migration becomes a rewrite.

## Decision drivers

- Crypto-agility: change algorithms by configuration and key rotation, not code edits.
- A clear path to NIST post-quantum standards: FIPS 203 (ML-KEM), FIPS 204 (ML-DSA),
  FIPS 205 (SLH-DSA).
- Central key lifecycle: generation, rotation, revocation, inventory.
- Use platform cryptography only (no hand-written primitives).

## Considered options

1. A single crypto layer on each side (backend and iOS) with versioned suites and an inventory
2. Call platform crypto directly where needed
3. A third-party "crypto-agility" product

## Decision outcome

Chosen option: **A single crypto layer per platform, with versioned suites**.

**Backend:** `backend/src/security/crypto/`. **iOS:** `ios/FinaTrack/Security/Crypto/`.
Business code may only call these interfaces:

| Interface | Purpose |
| --- | --- |
| `encryptField(plaintext, context)` / `decryptField(envelope, context)` | Field-level encryption of PII and financial data at rest |
| `signPayload(data, purpose)` / `verifySignature(data, signature, purpose)` | Audit checkpoints, webhooks, service tokens, exports |
| `hashPassword()` / `verifyPassword()` | [ADR-0006](0006-password-hashing-argon2id.md) |
| `keyedHash(value, purpose)` | Lookups without storing raw values (emails, session tokens) |
| `randomToken(bytes)` | Session tokens, nonces, recovery codes |
| `shredKey(keyId)` | Crypto-shredding for deletion ([ADR-0012](0012-data-minimisation-retention-deletion.md)) |

**Envelope format.** Every ciphertext and signature is self-describing:
`{ v: 1, suite: "fld-aes256gcm-v1", kid: "<key id>", nonce, ct, aad }`. The `suite` and
`kid` say how to decrypt or verify, so old data stays readable after a suite change and can
be re-encrypted in the background.

**Initial suites (configuration, `crypto-suites.yaml`):**

| Purpose | Suite id | Algorithms |
| --- | --- | --- |
| Field encryption | `fld-aes256gcm-v1` | AES-256-GCM data keys, wrapped by a key-encryption key in Vault Transit (envelope encryption). Per-user data keys allow crypto-shredding |
| Signatures (audit, exports, service tokens) | `sig-ed25519-v1` | Ed25519 |
| Post-quantum signatures (planned) | `sig-hybrid-ed25519-mldsa65-v1` | Ed25519 **and** ML-DSA-65 (FIPS 204); both must verify |
| Long-term archive signatures (planned) | `sig-slhdsa-v1` | SLH-DSA (FIPS 205) for yearly audit checkpoints |
| Key exchange for any app-layer encryption (planned) | `kem-x25519-mlkem768-v1` | Hybrid X25519 + ML-KEM-768 (FIPS 203) |
| Keyed hashing | `kh-hmacsha256-v1` | HMAC-SHA-256 with a Vault-held key |
| Passwords | `pw-argon2id-v1` | Argon2id, parameters in ADR-0006 |

Hybrid (classical plus post-quantum) is the default migration route, so security never
rests on a newer algorithm alone. Post-quantum suites become active once the platform
libraries in use (Apple CryptoKit on iOS 26; OpenSSL 3.5 or later in Node) are verified
against the inventory.

**In transit:** TLS 1.3 only, with hybrid post-quantum key exchange (X25519MLKEM768)
preferred where both ends support it. Certificate pinning in the app pins the public keys
of the issuing intermediates, with a backup pin.

**Key inventory** (`docs/security/key-inventory.md`, generated from configuration): every
key id, purpose, suite, location (Vault, Secure Enclave, Keychain), creation date, rotation
period and status. Rotation: data keys yearly or on suspicion; signing keys yearly; service
token keys every 30 days. Revoked keys can verify old data but never sign or encrypt new data.

### Consequences

- Good: an algorithm change is configuration plus re-encryption, not a code rewrite.
- Good: every piece of ciphertext says how it was made.
- Bad: one more layer to learn; envelopes are slightly larger.

### Confirmation

- ESLint and SwiftLint rules forbid importing `node:crypto`, `CryptoKit` or crypto packages
  outside the crypto layer folders.
- Unit tests: data encrypted under suite v1 still decrypts after the default suite changes;
  a revoked key cannot encrypt or sign.
- CI regenerates the key inventory and fails if it differs from the committed file.
