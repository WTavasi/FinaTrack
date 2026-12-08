# 0006. Argon2id password hashing with dummy-hash verification

- Status: accepted
- Date: 2026-12-08
- Deciders: Wyclef Tavasi
- Design document sections: §5.7, §7

## Context and problem statement

Passwords remain a fallback sign-in method ([ADR-0005](0005-telecom-independent-mfa.md)).
How do we store and verify them so that a database leak does not reveal them, and so that
the login endpoint does not reveal which emails have accounts?

## Decision drivers

- Resistance to GPU and ASIC cracking.
- No user enumeration through error messages, status codes or response timing.
- Memory-safe implementation ([ADR-0003](0003-technology-stack.md)).
- Parameters must be upgradeable without forcing resets.

## Considered options

1. Argon2id, through the crypto layer, with dummy-hash verification for unknown users
2. bcrypt
3. PBKDF2-SHA-256

## Decision outcome

Chosen option: **Argon2id**.

- **Parameters (initial):** memory 64 MiB, iterations 3, parallelism 1, 16-byte random salt,
  32-byte output. This is above the OWASP Password Storage minimums. Parameters are stored
  in the encoded hash string, and a hash with outdated parameters is re-hashed on the next
  successful login.
- **Implementation:** Node's built-in `crypto` Argon2 support if available in the Node LTS
  in use; otherwise a Rust-based (napi-rs) package. Called only through the crypto layer's
  `hashPassword()` / `verifyPassword()` ([ADR-0007](0007-crypto-agility-layer.md)).
- **Verification is constant-time** (the library's comparison or `timingSafeEqual`).
- **Unknown users:** the login handler always runs `verifyPassword()`. If no user exists, it
  verifies against a fixed dummy hash with the current parameters, so the timing matches.
- **One generic error** for every failed login: "Email or password is incorrect." Same HTTP
  status (401) and same response shape whether the email exists, the password is wrong, the
  account is locked or MFA failed.
- **Password policy:** at least 12 characters, no composition rules, checked against a
  local list of common and breached passwords. Maximum 128 characters, to bound hashing cost.
- **Rate limits:** per IP and per account identifier (design document §9.4), with
  progressive delays. Lockout notices go to the account's email, never in the response.
- Passwords, hashes and MFA codes are **never logged**.

### Consequences

- Good: memory-hard hashing raises the cost of offline cracking sharply.
- Good: no enumeration through the login endpoint.
- Bad: 64 MiB per login attempt; login concurrency must be limited to protect memory.

### Confirmation

- Unit test: login for a non-existent email and for a wrong password return byte-identical
  bodies and the same status.
- Timing test in CI: median response times for the two cases differ by less than 10%.
- Lint rule: no direct imports of hashing libraries outside `src/security/crypto/`.
