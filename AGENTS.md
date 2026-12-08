# Rules for coding assistants and contributors

FinaTrack is a financial app. Before changing anything, read:

1. [`docs/design/DESIGN.md`](docs/design/DESIGN.md), the key reference for every design decision
2. [`docs/adr/`](docs/adr/README.md), the Architecture Decision Records

## Non-negotiable

- **Never remove, weaken, bypass or "simplify" a control described in an accepted ADR.** If a
  control looks unusual (dummy password hashes, signed requests, an egress proxy, fail-closed
  guards), it is deliberate. Look for the `ADR-NNNN` comment next to it. Changing it requires a
  new ADR that supersedes the old one, written first.
- **Fail closed.** Any error, timeout, null or failed validation in an authentication,
  authorisation or policy path must deny. Never return stack traces, internal ids or secrets.
- **Authenticate, then authorise from the database.** Never trust roles, user ids or owner ids
  from tokens, headers or request bodies. Enforce ownership in the query itself.
- **No SMS** for sign-in, step-up or recovery, ever.
- **Cryptography only through the crypto layer** (`backend/src/security/crypto/`,
  `ios/FinaTrack/Security/Crypto/`). Never call algorithms directly in business code.
- **Parameterised queries only.** `$queryRawUnsafe` and `$executeRawUnsafe` are banned.
- **Outbound HTTP only from the integrations service, through `SafeHttpClient` and the egress
  allowlist.** Never fetch a URL taken from input.
- **Money is integer minor units plus an ISO 4217 code.** Never `Double` or `Float`.
- **Every database field has `@purpose` and `@retention`.** No field without a purpose.
- **No personal data, secrets, tokens or amounts in logs.**
- **Memory-safe code only** (Swift, TypeScript). No new native add-ons without a
  dependency-register entry.

## Every feature ships with

1. A threat and trust-boundary summary (`docs/security/threat-models/<feature>.md`, STRIDE)
2. A typed implementation that follows every ADR
3. Unit tests and the security tests in DESIGN.md §16: auth bypass, IDOR, injection, CSRF
   (web console), SSRF (integrations) and fail-closed error handling
4. Updates to the data inventory, transfer register and this documentation where affected

The full checklist is in DESIGN.md §17.
