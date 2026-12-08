# FinaTrack design document

**The key reference for every design decision in FinaTrack: product, security, data,
architecture and visual design.** If code and this document disagree, one of them is a bug.
Decisions that must never be quietly reversed are recorded as
[Architecture Decision Records](../adr/README.md) (ADRs) and linked from each section.

| | |
| --- | --- |
| Status | Draft 1, the baseline for Phases 0 and 1 |
| Owner | Wyclef Tavasi |
| Last updated | 2026-12-08 |
| Applies to | iOS app (SwiftUI, iOS 26+), backend services, infrastructure, documentation |

## Contents

1. [Purpose, scope and non-goals](#1-purpose-scope-and-non-goals)
2. [Users, roles and product scope](#2-users-roles-and-product-scope)
3. [Security principles](#3-security-principles)
4. [Architecture and trust zones](#4-architecture-and-trust-zones)
5. [Identity, authentication and sessions](#5-identity-authentication-and-sessions)
6. [Authorisation: RBAC and ABAC](#6-authorisation-rbac-and-abac)
7. [Cryptography and key management](#7-cryptography-and-key-management)
8. [Data model, minimisation and retention](#8-data-model-minimisation-and-retention)
9. [Application and API security](#9-application-and-api-security)
10. [Integrations](#10-integrations)
11. [DevSecOps and supply chain](#11-devsecops-and-supply-chain)
12. [Logging, audit, incident response and recovery](#12-logging-audit-incident-response-and-recovery)
13. [Privacy and legal compliance](#13-privacy-and-legal-compliance)
14. [Visual design and user experience](#14-visual-design-and-user-experience)
15. [Threat model (STRIDE)](#15-threat-model-stride)
16. [Testing strategy](#16-testing-strategy)
17. [Feature delivery checklist](#17-feature-delivery-checklist)
18. [Roadmap](#18-roadmap)
19. [Open items](#19-open-items)
20. [Glossary](#20-glossary)

---

## 1. Purpose, scope and non-goals

### 1.1 Purpose

FinaTrack is **one secure place for all of a person's money**. A user connects their
mobile money, bank, investment, SACCO and chama accounts, and sees their net worth, every
balance and every transaction together, in the currency they choose. Live prices show for
linked stock accounts, and the app hands off to each provider's own app when the user wants
to move money.

The product promise is: **seeing everything in one place is safer, not riskier, than having
every app separately.** Security and privacy are features users can see, not hidden costs.

### 1.2 Market

Kenya first, built to work globally:

- Kenyan account types are first-class: M-Pesa, Airtel Money, Kenyan banks, SACCOs, chamas,
  money market funds, Treasury bills and bonds, Nairobi Securities Exchange (NSE) shares,
  and mobile loans.
- Nothing is hard-wired to Kenya: every amount carries a currency, every provider is a
  plug-in connector, every user has a country, locale and display currency.

### 1.3 In scope (v1)

- Secure sign-up, sign-in (two factors), app lock, device management, account recovery
- Manual accounts; statement import (M-Pesa first); one bank API connector (sandbox first)
- Net worth, balances, transactions, categories, goals, upcoming payments
- Stocks: holdings, live prices (real-time where available, delayed and labelled for NSE)
- Multi-currency with a user-selected display currency and live exchange rates
- "Open in app" hand-off to providers' apps
- Optional on-device identity verification (Tier 1)
- Data export and account deletion

### 1.4 Non-goals for v1

- Moving money from inside FinaTrack ([ADR-0002](../adr/0002-product-scope-read-first-payments-isolated.md)).
  The architecture reserves a Payments zone for later.
- AI assistant ([ADR-0019](../adr/0019-ai-policy-gateway.md) records the constraints in advance).
- Customer web app. A web **admin console** follows once the mobile app is complete.
- Investment advice or recommendations.

---

## 2. Users, roles and product scope

### 2.1 People we design for

| Person | Situation | What they need at a glance |
| --- | --- | --- |
| **Amina, 27, Nairobi, young professional** | Salary in a bank, daily spending on M-Pesa, a money market fund, a Fuliza habit | "How much do I really have, and what do I owe this week?" |
| **Brian, 34, small business owner** | Several M-Pesa lines, two banks, a SACCO loan, a chama | "Where is my money spread, and when are repayments due?" |
| **Grace, 41, diaspora (UK)** | Earns in GBP, supports family and invests in Kenya | "What is everything worth in pounds, and in shillings?" |
| **Kevin, 23, new investor** | NSE shares through a broker, some US shares | "How is my portfolio doing today?" |

### 2.2 Roles

| Role | Who | Can do | Cannot do |
| --- | --- | --- | --- |
| **Owner** | Every end user | Everything on their own data, subject to the ABAC rules in §6 | See anyone else's data |
| **Admin** | Operations (initially only the developer) | Operational tasks through the admin console (later): service health, user account status, deletion queue, policy configuration | Read any user's financial data or PII by default. Break-glass access requires a reason, step-up with a hardware-backed passkey, and creates a high-priority audit event |

Roles are stored in the database and loaded on every request. They are never taken from a
token or a client-supplied header ([ADR-0004](../adr/0004-opaque-sessions-with-device-proof.md)).
Future roles (for example a read-only advisor the owner invites) are designed in §6.3 but
not built.

---

## 3. Security principles

These principles turn the security framework FinaTrack follows into rules. Every ADR and
every feature maps back to them.

| # | Principle | What it means in FinaTrack | Main ADRs |
| --- | --- | --- | --- |
| P1 | **Secure by design and by default** | Least privilege everywhere; optional data processing off by default; new features start closed | 0002, 0012 |
| P2 | **Fail closed** | Any check that cannot complete denies; errors never leak details; partial data is never shown as complete | 0010 |
| P3 | **Defence in depth** | No single control protects anything important (for example SSRF: egress proxy *and* safe HTTP client) | 0008, 0009 |
| P4 | **Authenticate, then authorise, from the database** | Identity first; permissions loaded from the database on every request | 0004 |
| P5 | **Telecom-independent MFA** | Passkeys and TOTP; never SMS; step-up and cooling-off for sensitive actions | 0005 |
| P6 | **Crypto-agility** | All cryptography behind one layer; suites are configuration; hybrid post-quantum path | 0007 |
| P7 | **Separate code from data** | Parameterised queries only; schema-validated input; context-aware output encoding | §9 |
| P8 | **Zero Trust and segmentation** | Trust zones; every service call authenticated with a short-lived, narrowly scoped identity | 0008 |
| P9 | **Memory-safe stack** | Swift and TypeScript only; native bindings avoided or isolated | 0003 |
| P10 | **Privacy as a requirement** | Purpose and retention for every field; deletion within 7 days including backups; region pinning | 0012, 0013 |
| P11 | **Tamper-evident accountability** | Signed, hash-chained audit log with no personal data | 0011 |
| P12 | **Automated gates and separation of duties** | SAST, scanning, SBOM and tests gate every merge; compensating controls while solo | 0017 |
| P13 | **Decisions are recorded and binding** | ADRs explain unusual controls; nobody removes one without a superseding ADR | 0001 |

---

## 4. Architecture and trust zones

### 4.1 Overview

```mermaid
flowchart LR
    subgraph Z0[Z0 Client - untrusted]
        APP[iOS app<br>Secure Enclave key<br>Keychain]
    end
    subgraph Z1[Z1 Edge]
        GW[gateway / BFF<br>TLS, signature check,<br>rate limits, schemas]
        ER[(edge Redis<br>nonces, counters)]
    end
    subgraph Z2[Z2 Core]
        ID[identity<br>users, MFA, devices,<br>sessions, policy engine]
        PF[portfolio<br>accounts, transactions,<br>holdings, goals]
    end
    subgraph Z2b[Z2b Integration]
        INT[integrations worker<br>connectors, prices, FX]
    end
    subgraph Z3[Z3 Data]
        PG[(PostgreSQL<br>schema per service)]
        RD[(Redis)]
        VT[(Vault<br>keys, Transit)]
    end
    subgraph Z4[Z4 Egress]
        EP[egress proxy<br>allowlist]
    end
    subgraph Z5[Z5 Audit]
        AS[audit-sink<br>append-only, signed]
    end
    EXT[Bank APIs, market data,<br>FX providers]

    APP -->|TLS 1.3 + device-signed requests| GW
    GW --> ER
    GW --> ID
    GW --> PF
    PF -->|policy decisions| ID
    PF -->|jobs via queue| RD
    INT -->|jobs| RD
    ID --> PG
    PF --> PG
    INT --> PG
    ID --> VT
    PF --> VT
    INT --> EP --> EXT
    ID -. events .-> AS
    PF -. events .-> AS
    INT -. events .-> AS
```

### 4.2 Trust zones

Defined in [ADR-0008](../adr/0008-trust-zones-and-service-identity.md):

| Zone | Contains | Inbound from | Outbound to | Compromise impact (contained) |
| --- | --- | --- | --- | --- |
| Z0 Client | iOS app | User | Z1 | One user's device |
| Z1 Edge | `gateway`, `edge-redis` (nonces and rate-limit counters only, [ADR-0020](../adr/0020-edge-only-redis.md)) | Internet | Z2; `edge-redis` | Cannot reach any Z3 database or secret; its own Redis holds no personal data |
| Z2 Core | `identity`, `portfolio` | Z1, each other (allowlisted) | Z3, Z5 | Limited to its own schema and keys |
| Z2b Integration | `integrations` | Queue only | Z3 (staging), Z4 | Cannot read credentials, sessions or other schemas |
| Z3 Data | PostgreSQL, Redis, Vault | Z2 / Z2b with per-service credentials | None | — |
| Z4 Egress | `egress-proxy` | Z2b | Allowlisted hosts | Cannot reach internal ranges |
| Z5 Audit | `audit-sink` | Z2, Z2b | Off-host checkpoint copy | Insert-only; tampering detectable |
| ZP Payments | Reserved, empty | — | — | — |

### 4.3 Payments zone (reserved)

Payments will live in their own service, schema, database role, keys and network, reachable
only from `portfolio` through the Policy Decision Point with step-up, Tier 2 identity,
limits and idempotency. Nothing runs there in v1
([ADR-0002](../adr/0002-product-scope-read-first-payments-isolated.md)).

### 4.4 Service identity

Every internal call carries a signed service token: issuer, single audience, allowed
operations, acting user (if any), and a 5-minute expiry. Receivers check signature, audience,
expiry and an explicit caller allowlist. Network location grants nothing. Mutual TLS is added
at deployment. See [ADR-0008](../adr/0008-trust-zones-and-service-identity.md).

### 4.5 Outbound traffic

Only `integrations` can reach the internet, only through `egress-proxy`, only over HTTPS to
allowlisted hostnames, and never to private, loopback, link-local or metadata addresses. See
[ADR-0009](../adr/0009-egress-allowlist-ssrf.md).

### 4.6 Hosting and region

The hosting decision is deferred until the app is complete. Region is one configuration value
(`DATA_REGION`); the service refuses to start if any data store is outside it. Cross-border
rules are in [ADR-0013](../adr/0013-region-pinning-cross-border.md).

### 4.7 Local development

Everything runs with Docker Compose: one network per zone (`edge`, `edge-data`, `core`,
`integration`, `data`, `egress`, `audit`). Every network except `edge` and `egress` is
`internal`. Development uses the
same zones, roles and proxy as production so the controls are tested from day one.

---

## 5. Identity, authentication and sessions

### 5.1 Sign-up and onboarding

What is collected at sign-up, and why (minimisation, §8.2):

| Field | Why | Required |
| --- | --- | --- |
| Email | Sign-in identifier, security notices, recovery | Yes |
| Preferred name | Greeting in the app ("Welcome, Amina") | Yes |
| Password | Fallback factor (Argon2id) | Yes until passkeys are enabled |
| TOTP secret | Second factor | Yes |
| Country and display currency | Formatting, providers shown, display currency | Yes (defaulted from locale, editable) |
| Phone number | **Not collected** (not needed; SMS is never used) | — |
| National ID, date of birth | **Not collected.** Identity verification is optional and on-device (Tier 1) or through a provider (Tier 2) | — |

Onboarding flow (each step is one screen, every step explains why it is needed):

```mermaid
flowchart TD
    W[Welcome<br>what FinaTrack is] --> E[Email + preferred name]
    E --> V[Verify email<br>6-digit code or link]
    V --> P[Create password<br>strength + breach check]
    P --> T[Set up authenticator<br>QR + manual key, confirm a code]
    T --> R[Save recovery codes<br>must confirm saved]
    R --> L[App lock<br>Face ID or 6-digit PIN]
    L --> C[Privacy choices<br>all optional items off]
    C --> CUR[Country and<br>display currency]
    CUR --> F[Add your first account<br>link, import or manual]
    F --> H[Home]
```

When passkeys are enabled ([ADR-0018](../adr/0018-apple-capabilities-feature-flags.md)),
steps P and T are replaced by "Create a passkey", and TOTP becomes optional as a backup.

### 5.2 Authenticators

From [ADR-0005](../adr/0005-telecom-independent-mfa.md):

1. **Passkey** (primary, when available)
2. **Sign in with Apple** plus passkey or TOTP (when available)
3. **Email and password plus TOTP** (available now)
4. **App lock** with Face ID, Touch ID or a 6-digit PIN protects the session on the device.
   It is not a sign-in factor on its own.

**Never SMS** for anything.

### 5.3 Sessions

From [ADR-0004](../adr/0004-opaque-sessions-with-device-proof.md):

- Opaque 256-bit token, new on every sign-in, stored server-side as a keyed hash
- Every request signed by the device's Secure Enclave key (method, path, body hash,
  timestamp, nonce)
- Idle expiry 7 days, absolute 30 days; rotated on step-up and role change
- Token in the Keychain, this device only, excluded from backups

**App lock timing:** the app locks immediately when sent to the background, and requires
Face ID or the PIN when returning after **2 minutes** or more. The app-switcher snapshot is
always blurred.

### 5.4 Step-up and cooling-off

| Rule | Value |
| --- | --- |
| Step-up freshness | A passkey or TOTP check within the last **5 minutes** |
| New device cooling-off | **24 hours** before it can link accounts, export data, change security settings or (later) pay |
| Notifications | Every device and the account email are told when a device is added, a factor changes or recovery is used |
| Cancel | Any older device can remove the new device during cooling-off |

### 5.5 Recovery

All three paths end in the 24-hour cooling-off with notifications:

1. Approve from a second registered device
2. One of ten single-use recovery codes plus the password
3. Email link plus TOTP code

A user who has lost every factor needs Tier 2 identity verification (§10.6). There is no SMS
path and no "support resets your MFA" path.

### 5.6 Device management

Each device record holds: public key, platform and app version, attestation status, created
time, last seen, coarse location of last use (country), and a user-editable name. Users see
and remove devices in the Security Centre (§14.8).

### 5.7 Hardened sign-in

- Argon2id; dummy-hash verification for unknown users; constant-time comparison
  ([ADR-0006](../adr/0006-password-hashing-argon2id.md))
- One generic error for every failed sign-in; same status and timing
- Rate limits (§9.4) per IP address and per account identifier, with progressive delays
- No passwords, codes, tokens or hashes in any log
- Lockout and suspicious sign-in alerts go to email and existing devices, never in the response

---

## 6. Authorisation: RBAC and ABAC

### 6.1 Order of checks (every request)

```mermaid
flowchart LR
    A[Request] --> B{Signature, timestamp,<br>nonce valid?}
    B -->|no| X[401]
    B -->|yes| C{Session valid?<br>from store}
    C -->|no / store error| X
    C -->|yes| D[Load user, role,<br>device, session attrs<br>from database]
    D --> E{RBAC: role allows<br>this action?}
    E -->|no| Y[403]
    E -->|yes| F{Ownership: resource<br>belongs to user?}
    F -->|no| Z[404, not 403<br>no existence leak]
    F -->|yes| G{ABAC rules<br>for this action}
    G -->|deny / error| Y
    G -->|step-up needed| S[403 step_up_required]
    G -->|allow| OK[Handle request]
```

- Ownership is enforced **in the query** (`WHERE owner_id = :userId`), not only in a check
  before it, so an insecure direct object reference (IDOR) cannot slip through.
- Resource ids are random UUIDs, never sequential.
- A resource that exists but belongs to someone else returns **404**, so it cannot be probed.

### 6.2 Policy table (v1)

`Fresh` means a passkey or TOTP check within 5 minutes. `Device ≥ 24h` means the device was
registered at least 24 hours ago. `Attested` applies once App Attest is enabled; until then
the rule is **deny** for actions marked "required" and is ignored for actions marked "if available"
([ADR-0018](../adr/0018-apple-capabilities-feature-flags.md)).

| Action | Role | Session | Fresh | Device ≥ 24h | Attested | Other conditions |
| --- | --- | --- | --- | --- | --- | --- |
| View dashboard, accounts, transactions | Owner | Valid | — | — | If available | — |
| Add or edit a manual account, goal or category | Owner | Valid | — | — | If available | — |
| Import a statement | Owner | Valid | — | — | If available | File and parse limits (§10.2) |
| Reveal a full account number | Owner | Valid | Yes | — | If available | Auto-hides after 30 s |
| Link a provider account | Owner | Valid | Yes | Yes | If available | Consent recorded |
| Unlink an account | Owner | Valid | Yes | — | — | — |
| Export data | Owner | Valid | Yes | Yes | If available | Max 3 per day |
| Change password, MFA, recovery codes | Owner | Valid | Yes | Yes | If available | All devices notified |
| Add a device | Owner | Valid on an existing device, or recovery | Yes | (existing device) | — | New device enters cooling-off |
| Remove a device or sign out everywhere | Owner | Valid | Yes | — | — | Always allowed from any verified device |
| Change display currency, language, appearance | Owner | Valid | — | — | — | — |
| Delete account | Owner | Valid | Yes | — | — | 7-day grace period (§8.3) |
| *(later)* Make a payment | Owner | Valid | Yes | Yes | **Required** | Identity Tier 2; limits; idempotency key |
| Admin: view service health, queues | Admin | Valid (console) | — | — | — | Hardware-backed passkey |
| Admin: break-glass user data access | Admin | Valid (console) | Yes | Yes | — | Written reason; high-priority audit alert |

**Contextual risk signals** that trigger step-up rather than an outright block:

- Sign-in from a new country compared with the last 30 days
- "Impossible travel" (two countries too far apart for the time between requests)
- A jailbreak signal on the device
- Many failed factor attempts recently

### 6.3 Future: invited advisor (design only)

An owner could grant a named person read-only access to chosen accounts for a fixed period
(at most 90 days), revocable at any time, with every view audited. This needs its own ADR
before it is built.

---

## 7. Cryptography and key management

Full rules in [ADR-0007](../adr/0007-crypto-agility-layer.md). In summary:

- **One layer per platform:** `backend/src/security/crypto/` and
  `ios/FinaTrack/Security/Crypto/`. Business code calls `encryptField`, `decryptField`,
  `signPayload`, `verifySignature`, `hashPassword`, `verifyPassword`, `keyedHash`,
  `randomToken` and `shredKey` only.
- **Self-describing envelopes** record suite and key id, so suites can change without breaking
  old data.
- **Suites:** AES-256-GCM field encryption with per-user data keys wrapped by Vault; Ed25519
  signatures; HMAC-SHA-256 keyed hashing; Argon2id passwords. Planned hybrid post-quantum
  suites: Ed25519 plus ML-DSA-65 (FIPS 204), X25519 plus ML-KEM-768 (FIPS 203), SLH-DSA
  (FIPS 205) for yearly audit checkpoints.
- **In transit:** TLS 1.3 only, hybrid post-quantum key exchange preferred, certificate
  pinning in the app with a backup pin.
- **Key inventory** generated from configuration, kept in `docs/security/key-inventory.md`
  from Phase 1, with rotation periods and status.

**What is encrypted at the field level** (in addition to encrypted disks and backups):
email, preferred name, provider tokens, TOTP secrets, account names and numbers, balances,
transaction descriptions and counterparties, holdings quantities and costs, goal names and
targets, identity verification results.

**What is never stored:** passwords (only Argon2id hashes), raw session tokens (only keyed
hashes), statement files and passwords, ID images, ID numbers, biometric data.

---

## 8. Data model, minimisation and retention

### 8.1 Money

From [ADR-0014](../adr/0014-money-representation-and-fx.md):

- Stored as **integer minor units** (`BIGINT`) plus an ISO 4217 currency code
- `Money` value types on both platforms; cross-currency arithmetic is an error
- Conversion only through `convert()` with an `FxRate` that carries source and time
- Display currency chosen by the user and changeable at any time
- Locale-aware formatting through platform formatters only

### 8.2 Data inventory

Every field has a purpose and every table a retention rule
([ADR-0012](../adr/0012-data-minimisation-retention-deletion.md)). The Prisma schema
repeats these as `@purpose` and `@retention` tags, and CI enforces them.

| Table | Key fields | Purpose | Lawful basis | Sensitivity | Retention | Field encryption |
| --- | --- | --- | --- | --- | --- | --- |
| `users` | id, email, email_lookup (keyed hash), preferred_name, country, locale, display_currency, role, status, created_at | Account, sign-in, personalisation | Contract | PII | Until deletion | email, preferred_name |
| `password_credentials` | user_id, argon2id_hash, updated_at | Fallback sign-in | Contract | Secret | Until replaced or deletion | (hash only) |
| `passkeys` | user_id, credential_id, public_key, sign_count, created_at | Sign-in | Contract | Low | Until removed or deletion | — |
| `totp_factors` | user_id, secret, last_used_step | Second factor | Contract | Secret | Until removed or deletion | secret |
| `recovery_codes` | user_id, code_hash, used_at | Recovery | Contract | Secret | Until used, regenerated or deletion | (hash only) |
| `devices` | id, user_id, public_key, name, attestation_status, created_at, last_seen_at, last_country | Session binding, cooling-off, device list | Contract / legitimate interest (security) | PII | Until removed; 90 days after last use | name |
| `sessions` | token_hash, user_id, device_id, aal, authenticated_at, expires_at | Authentication | Contract | Secret | Expiry + 30 days | — |
| `consents` | user_id, purpose, notice_version, granted, at | Proof of consent | Legal obligation | PII | Until deletion + period required by law | — |
| `institutions` | id, name, country, kind, app_link | Provider catalogue | Not personal | None | Indefinite | — |
| `account_links` | id, user_id, institution_id, provider_token, scopes, status, last_synced_at | Read-only access to provider | Consent | Secret | Until unlinked or deletion | provider_token |
| `accounts` | id, user_id, link_id, kind, name, number_masked, number_full, currency, balance_minor, balance_at, stale | Show balances | Contract | Financial (treated as sensitive) | Until removed + 90 days | name, number_full, balance_minor |
| `transactions` | id, account_id, posted_at, amount_minor, currency, description, counterparty_label, category, source | Activity, spending insight | Contract | Financial (sensitive) | While account linked + 90 days | description, counterparty_label, amount_minor |
| `holdings` | id, account_id, instrument_id, quantity, cost_minor | Portfolio | Contract | Financial (sensitive) | While account linked + 90 days | quantity, cost_minor |
| `instruments`, `prices`, `fx_rates` | symbol, exchange, price, time | Market data | Not personal | None | Prices 2 years; FX 2 years | — |
| `goals` | id, user_id, name, target_minor, currency, linked_account_id, due_date | Goals | Contract | Financial | Until removed or deletion | name, target_minor |
| `verification_results` | user_id, tier, checks, doc_type, doc_country, method_version, at, signature | Identity assurance | Consent | Sensitive (derived from biometric processing) | Until deletion; superseded results 30 days | checks |
| `notification_prefs`, `push_tokens` | user_id, channel, token | Security alerts | Contract / legitimate interest | PII | Until changed or deletion | token |
| `deletion_requests` | user_id_hash, requested_at, scheduled_for, completed_at | Prove deletion | Legal obligation | Low | 7 years | — |
| `edge-redis` `nonce:*` | random nonce (no user data) | Replay protection (ADR-0004) | Legitimate interest (security) | None | 120 seconds | — |
| `edge-redis` `rl:*` | keyed hash of IP address or session reference, count | Rate limiting (§9.4) | Legitimate interest (security) | Pseudonymous | The limit's window (at most 24 hours) | — (keyed hash, ADR-0020) |
| `audit.events` | actor_pseudonym, type, result, rule_id, request_id, country, at, prev_hash, hash | Security accountability | Legal obligation / legitimate interest | Pseudonymous | 7 years | — |

### 8.3 Deletion

From [ADR-0012](../adr/0012-data-minimisation-retention-deletion.md):

1. **Day 0:** step-up, then pending deletion. All sessions are revoked, providers unlinked
   and their tokens revoked, and an email confirmation sent.
2. **Days 0 to 7:** grace period. The user can cancel from a verified device.
3. **By day 7:** per-user keys are destroyed in Vault (crypto-shredding), rows deleted in every
   schema, Redis and queues purged, push tokens removed.
4. **Backups** now hold only undecryptable ciphertext for that user, and age out within 35 days.
5. A completion audit event is written and a completion email sent.

---

## 9. Application and API security

### 9.1 Injection

- All database access goes through Prisma's typed query API, which sends parameters bound
  separately from SQL text.
- `$queryRawUnsafe` and `$executeRawUnsafe` are **banned** by lint rule. Raw SQL, where
  needed, uses the tagged-template `$queryRaw` (parameterised) and needs a code comment
  explaining why.
- No string-built queries anywhere, including Redis keys built from unvalidated input.
- Statement parsers and import files are treated as untrusted input (§10.2).

### 9.2 Input validation

- Every request body, query and header is validated against a schema (`zod` or
  `class-validator`) at the gateway and again at the owning service. Unknown fields are
  rejected.
- Strings have maximum lengths; amounts are integers within range; currencies are ISO 4217;
  ids are UUIDs; dates are ISO 8601.

### 9.3 Errors and exceptional conditions

From [ADR-0010](../adr/0010-fail-closed-error-model.md): guards deny on any error, external
failures mark data stale instead of writing partial data, and every error response has the
same safe shape with a code from the catalogue ([`error-codes.md`](error-codes.md)) and a
random request id.

### 9.4 Rate limiting

Per-IP, per-session and per-user limits are enforced at the gateway with counters in its own
`edge-redis` ([ADR-0020](../adr/0020-edge-only-redis.md)). Limits per account identifier
(sign-in failures, recovery) are enforced by `identity`, which knows the account. Initial
limits:

| Endpoint group | Limit |
| --- | --- |
| Sign-in, per IP | 10 per minute, then progressive delay |
| Sign-in, per account identifier | 5 failures per 15 minutes, then 15-minute delay and email alert |
| TOTP or step-up attempts | 5 per 15 minutes per session |
| Recovery | 3 per day per account |
| Export | 3 per day per user |
| Statement import | 10 per day per user |
| General API | 300 per minute per session |

If `edge-redis` is unavailable, **every signed request and every sign-in is denied** with 503
(fail closed): without it, nonces cannot be checked (ADR-0004, ADR-0020). If the Z3 Redis is
unavailable, `identity` denies sign-in, step-up and recovery.

### 9.5 Web admin console (later)

Applies only to the browser-based console:

- Server-side session cookie: `__Host-` prefix, `HttpOnly`, `Secure`, `SameSite=Strict`;
  session id regenerated on sign-in and on privilege change
- Per-request CSRF token **and** `Origin` header validation on every state-changing request
  (SameSite is never the only CSRF defence)
- Strict Content Security Policy with nonces, `require-trusted-types-for 'script'`,
  `frame-ancestors 'none'`; no inline scripts
- Context-aware output encoding through the framework's templating; no `innerHTML` or
  `dangerouslySetInnerHTML`
- Separate admin hostname, passkey sign-in only, short session lifetime (8 hours absolute,
  15 minutes idle)

### 9.6 iOS app hardening

- App Transport Security on, with **no exceptions**; certificate pinning
- Keychain items use `WhenUnlockedThisDeviceOnly`; the device key lives in the Secure Enclave
- Files use `NSFileProtectionComplete`; the local cache (SwiftData) holds only what the
  screens need and is wiped on sign-out
- Blurred privacy snapshot whenever the app leaves the foreground
- Sensitive values marked `.privacySensitive()` so widgets and the lock screen redact them
- Copied account numbers go to the clipboard as local-only, expiring after 60 seconds
- Sensitive text fields: secure entry where relevant, no autocorrect, no predictive text
- No third-party analytics or advertising SDKs
- Logging uses `os.Logger` with private interpolation; no personal data in logs
- Jailbreak signals feed the risk engine as a step-up trigger rather than a hard block
- Paid-account capabilities (App Attest, passkeys) behind flags
  ([ADR-0018](../adr/0018-apple-capabilities-feature-flags.md))

---

## 10. Integrations

### 10.1 Connector model

Every provider is a **connector** implementing one interface:

```ts
interface Connector {
  id: string;                        // "mpesa-statement", "jenga-sandbox", "manual"
  kind: "api" | "statement" | "manual";
  scopes: readonly ReadScope[];      // read-only in v1 (ADR-0002)
  egressHosts: readonly string[];    // must match infra/egress/allowlist.yaml (ADR-0009)
  link(ctx, consent): Promise<LinkResult>;
  sync(ctx, link): Promise<SyncResult>;   // never writes partial data (ADR-0010)
  unlink(ctx, link): Promise<void>;       // revokes provider tokens
}
```

Planned connectors (candidates to evaluate; availability and terms to confirm):

| Kind | Kenya | Global |
| --- | --- | --- |
| Statement import (on device) | M-Pesa PDF; Airtel Money; bank PDF/CSV exports | Bank CSV/OFX exports |
| Bank API | Equity (Jenga), KCB (Buni), Co-operative Bank developer APIs, starting with sandboxes | Regional open-banking aggregators, evaluated per market |
| Manual | SACCOs, chamas, money market funds, Treasury bills and bonds, mobile loans, cash | Any account |
| Market data | NSE prices (delayed, labelled) | Real-time or near-real-time feeds such as Finnhub or Twelve Data |
| FX | Central Bank of Kenya indicative rates (reference) | A commercial FX rates API |

### 10.2 M-Pesa and statement import

On the device only ([ADR-0016](../adr/0016-statement-import-on-device.md)): the user picks the
PDF, types its password (held in memory only), a versioned parser extracts transactions,
counterparties are minimised (phone numbers masked, individuals' names dropped by default),
the user reviews a summary, and only normalised transactions are uploaded as one idempotent
batch. Limits: 20 MB, 200 pages, 30 seconds. Any failure imports nothing.

### 10.3 Bank APIs

- Read-only scopes only; consent screen shows exactly what is read and for how long
- OAuth-style flows open in `ASWebAuthenticationSession`, never an embedded web view
- Provider tokens are encrypted with the user's data key and never sent to the app
- Sync runs in `integrations` through the egress proxy, with timeouts and retry limits
- Webhooks (if a provider offers them) are verified by signature before processing, and
  replayed webhooks rejected

### 10.4 Market data and FX

- `integrations` subscribes to price feeds and caches the latest prices in Redis; the app
  receives prices from `portfolio` over an authenticated stream (WebSocket or server-sent
  events through the gateway)
- **No API keys in the app.** Only ticker symbols and currency pairs leave the system; no
  personal data
- Each price shows its time; delayed data (NSE) is labelled "Delayed 15 min" or as the
  provider specifies
- If prices stop updating, the app shows the last price with its time, never a blank or zero

### 10.5 Open in provider's app

- Each institution in the catalogue may have a universal link, a URL scheme and an App Store
  id. The app tries the universal link, then the URL scheme (declared in
  `LSApplicationQueriesSchemes`), then opens the App Store page.
- Only links from the signed institution catalogue are opened; never a link from a
  transaction description or other user-influenced text.
- Collecting the correct schemes and links per provider is an open item (§19).

### 10.6 Identity verification

Tiers from [ADR-0015](../adr/0015-identity-verification-tiers.md):

| Tier | Method | Stored | Unlocks |
| --- | --- | --- | --- |
| 0 | Verified email + MFA | Email | All read-only features |
| 1 | On-device ID scan: text recognition, MRZ check digits, consistency checks, depth-based liveness, on-device face match; signed result | Signed result only | Last-resort recovery, higher export limits, "Verified" badge |
| 2 | Authoritative check (IPRS through a licensed provider, or ePassport chip) | Provider reference and result | Payments (later), higher limits |

Tier 1 never unlocks money movement, because a compromised device can fake it.

---

## 11. DevSecOps and supply chain

### 11.1 Repository layout

```
/ios/                     SwiftUI app (Xcode project, Swift Testing, XCUITest)
/backend/
  src/apps/gateway/       Z1
  src/apps/identity/      Z2
  src/apps/portfolio/     Z2
  src/apps/integrations/  Z2b
  src/apps/audit-sink/    Z5
  src/security/crypto/    Crypto layer (ADR-0007)
  src/security/policy/    Policy engine (§6)
  src/common/             Errors, validation, logging, money
  config/                 Crypto suites (ADR-0007)
  prisma/                 Schema with @purpose/@retention tags, migrations
  scripts/ci/             Repository checks run by CI (ADR guard, purpose tags, registers)
  test/                   Unit, integration and security tests
/infra/
  docker-compose.yml      Zones as networks (ADR-0008)
  egress/allowlist.yaml   (ADR-0009), and the Smokescreen ACL generated from it
  postgres/, redis/       Per-service roles and ACL users
  vault/                  Development Vault configuration
  github/                 Exported branch protection settings (ADR-0017)
  scripts/                Development secrets and the zone verification script
compose.yaml              Includes infra/docker-compose.yml so `docker compose up` works from the root
/docs/
  design/                 This document, error codes
  adr/                    Decisions
  compliance/             DPIA, privacy notice, transfer register, breach runbook, records of processing
  security/               Per-feature threat models, key inventory
/legacy/uikit/            The original UIKit app, tagged v1-uikit
AGENTS.md                 Rules for coding assistants
```

### 11.2 Pipeline gates

| Stage | Gate | Tool (open source unless noted) |
| --- | --- | --- |
| Before commit | Secret scan, formatting, lint | gitleaks, ESLint, SwiftLint, SwiftFormat |
| Pull request | Static analysis (SAST) | Semgrep, CodeQL (free for public repositories) |
| Pull request | Unit, integration and security tests | Jest + Supertest, Testcontainers, Swift Testing |
| Pull request | Dependency vulnerabilities | npm audit / OSV-Scanner, Dependabot |
| Pull request | Dockerfile and Compose configuration checks | hadolint, Checkov |
| Pull request | ADR guard, `@purpose` tags, allowlist ↔ transfer register | Repository scripts |
| Build | SBOM in CycloneDX format, attached to the build | Syft or cdxgen |
| Build | Container image scan | Trivy |
| Pre-deploy | Dynamic scan of the API | OWASP ZAP (baseline and API scan) in Docker |
| Pre-deploy | Mobile app scan | MobSF in Docker |
| Release | Load and abuse tests on auth endpoints | k6 |
| Runtime | Metrics, logs, alerts; audit chain verification | Prometheus, Grafana, Loki; audit verifier job |

### 11.3 Separation of duties

Solo developer, so compensating controls apply
([ADR-0017](../adr/0017-solo-developer-separation-of-duties.md), amended by
[ADR-0021](../adr/0021-no-merge-wait-ssh-signed-commits.md)): protected `main`, pull requests
only, all gates required, a self-review checklist on security-sensitive changes, SSH-signed
commits, CI-only deployment with manual approval, `CODEOWNERS` ready for a second reviewer.
There is no waiting period before merging.

### 11.4 Dependency register

`docs/security/dependencies.md` lists every runtime dependency that has native code, install
scripts or network access, with why it is needed and its isolation. CI fails if a new
dependency of that kind is added without an entry.

### 11.5 Environments

| Environment | Data | Purpose |
| --- | --- | --- |
| `local` | Synthetic only | Docker Compose on the developer's Mac |
| `ci` | Synthetic only | Tests and scans |
| `staging` (later) | Synthetic only | Pre-release, dynamic scans |
| `production` (later) | Real | Region-pinned (ADR-0013) |

Real customer data never leaves production. Test fixtures are generated, including
synthetic M-Pesa statements.

---

## 12. Logging, audit, incident response and recovery

### 12.1 Application logs

Structured JSON, one event per line, with request id, service, level and event name.
Personal data, secrets, tokens, amounts and account numbers are never logged; a log-scanning
test enforces this. User references are pseudonyms.

### 12.2 Audit log

From [ADR-0011](../adr/0011-tamper-evident-audit-log.md): security and data-access events in an
insert-only store, hash-chained, with signed hourly checkpoints, pseudonymous actors,
7-year retention, verified hourly.

### 12.3 Breach response

The 72-hour clock under Data Protection Act s. 43 starts when a breach is detected.
`docs/compliance/breach-runbook.md` (written in Phase 1) will set out:

1. **Detect:** alerts on the audit stream and infrastructure metrics; anyone suspecting a
   breach opens an incident immediately
2. **Triage (within 4 hours):** what happened, which data, how many people, is it ongoing
3. **Contain:** revoke sessions or keys, block egress, isolate affected services, rotate secrets
4. **Assess risk to people:** decide whether notification is needed
5. **Notify the Data Commissioner within 72 hours** of becoming aware, with the facts known so
   far, and follow up as more is learned
6. **Notify affected users** without undue delay where there is real risk to them, saying what
   happened and what they should do
7. **Record** every incident in the incident register, including ones not notified, with reasons
8. **Review:** a written post-incident review and any new ADRs

Each step's timestamps are recorded so the timeline can be proven.

### 12.4 Backups and recovery

| Target | Value |
| --- | --- |
| Recovery point objective (most data lost) | 1 hour (continuous PostgreSQL write-ahead log archiving plus nightly base backups) |
| Recovery time objective (time to restore) | 4 hours |
| Backup retention | 35 days |
| Backup protection | Encrypted, immutable, stored separately from the database host |
| Vault | Separate encrypted backup of Vault data and unseal keys, with its own restore procedure |
| Testing | A scripted restore into a scratch environment, run in CI weekly; it must meet the 4-hour target and pass data checks |

A backup that has never been restored is not counted as a backup.

---

## 13. Privacy and legal compliance

*This section records the obligations FinaTrack designs for. It is not legal advice.*

| Requirement | Source | How FinaTrack meets it | Where |
| --- | --- | --- | --- |
| Data minimisation and limited retention | Data Protection Act 2019, s. 25 | Purpose and retention per field; nightly retention job; no phone, ID or DOB at sign-up | §8.2, ADR-0012 |
| Data protection impact assessment before high-risk processing | s. 31 | DPIA covering financial profiling, biometric processing (Tier 1) and cross-border transfers, completed before launch | `docs/compliance/dpia.md` |
| Rights over automated decisions | s. 35 | No automated decision with legal or significant effect in v1; any future one has a human review route | §1.4, ADR-0019 |
| Data protection by design and default | s. 41 | Optional processing off by default; privacy UI (§14.11); this document | §3, §14.11 |
| Breach notification within 72 hours | s. 43 | Detection, runbook, incident register | §12.3 |
| Rights of access, correction, deletion, portability | s. 26 and related | Export in JSON/CSV; edit profile; deletion within 7 days including backups | §8.3 |
| Cross-border transfers | s. 48–50 | Region pinning; transfer register; consent for sensitive data abroad | ADR-0013 |
| Registration with the Data Commissioner | Data Protection (Registration) Regulations | Register as a controller before processing real users' data | Launch checklist |
| Logs for investigations | Computer Misuse and Cybercrimes Act 2018 (as amended) | Tamper-evident audit log, 7 years | ADR-0011 |
| Critical Information Infrastructure readiness | CII regulations (2024) | Region pinning and annual risk assessment ready if ever designated | ADR-0013 |
| Payments licensing | National Payment System Act | No payments in v1; licensed partner before any payment feature | ADR-0002 |
| Investment advice | Capital Markets Act | No recommendations; information only | §1.4 |

Compliance documents to produce (in `docs/compliance/`): DPIA, privacy notice (plain English
and Swahili), records of processing, transfer register, breach runbook, incident register,
retention schedule (generated from §8.2).

---

## 14. Visual design and user experience

### 14.1 Principles

1. **Important information at a glance.** Home answers "How much do I have, what changed, and
   what needs my attention?" without a single tap.
2. **Detail is never more than 5 taps away** (§14.7 sets the tap budget).
3. **Human and calm.** Plain words, warm tone, no jargon, no alarm unless something is wrong.
4. **Honest numbers.** Every figure says when it was updated; converted figures say so; stale
   data is marked, never hidden.
5. **Native first.** Follow Apple's Human Interface Guidelines: system components, SF Symbols,
   Dynamic Type, Dark Mode, standard gestures (swipe back, swipe actions on rows).
6. **Security you can see.** Security is presented as reassurance ("Protected by Face ID",
   "Last sign-in: today, Nairobi"), not as friction.

### 14.2 Identity: what makes FinaTrack recognisable

The look keeps FinaTrack's **green and gold**, modernised, and drops the scattered illustrations
of v1. Inspired by the clarity of Apple Wallet and PayPal, but distinctly its own:

- **The FinaTrack card.** The signature element: a net worth card on Home with a deep
  evergreen gradient and a soft gold sheen along one edge, which shifts very slightly as the
  phone tilts (turned off with Reduce Motion). Account detail screens open with a smaller card
  in the same style, so every screen feels like part of one wallet.
- **Gold means "yours, achieved".** Gold is reserved for goals progress, verified status and
  the card sheen. It is never used for buttons or warnings, so it always feels special.
- **Account tiles.** Each account has a rounded-square tile with the provider's initials
  (for example "MP" for M-Pesa) in a colour the user can choose. Official logos are used only
  where permission is granted.
- **Logo and app icon.** The FinaTrack wallet mark is redrawn as a layered iOS 26 app icon in
  evergreen and gold, with light, dark and tinted variants.

### 14.3 Colour

Following Apple's guidance: system colours for backgrounds and text, brand colour as the app
accent, colour never the only way information is shown, and the same colour never used for
two meanings.

| Token | Use | Light | Dark | Contrast check |
| --- | --- | --- | --- | --- |
| `accent` (Evergreen) | Interactive elements: buttons, links, selected states | `#1F5A36` | `#4CC38A` | 8.2:1 on white; 7.7:1 on `#1C1C1E` |
| `cardBase` (Deep) | FinaTrack card background (with gradient to `accent`) | `#0E2F1E` | `#0E2F1E` | White text 14.5:1 |
| `gold` | Card sheen, goal rings, verified badge (non-text) | `#C9A23A` | `#E3C46A` | Decorative only (2.4:1 on white: not for text) |
| `goldText` | Gold text where needed (for example "Verified") | `#8A6A12` | `#E3C46A` | 5.1:1 on white; 10.0:1 on `#1C1C1E` |
| `growth` | Gains and money in, always with "+" and an up arrow | `#0B7A5A` | `#3DDC97` | 5.3:1 on white; 9.6:1 on `#1C1C1E` |
| `loss` | Losses and money out where emphasised, always with "−" and a down arrow | system red | system red | System-managed |
| `warning` | Stale data, due soon | system orange | system orange | Always with an icon and words |
| Backgrounds, text, separators | Everything else | System grouped background, label, secondary label, separator | Same (dynamic) | System-managed |

`growth` is deliberately bluer than `accent`, so "this is a button" and "this went up" never
look the same. Amounts in lists use the normal label colour with a sign; colour is reserved
for emphasis.

### 14.4 Typography

- **SF Pro** through system text styles only, so Dynamic Type works everywhere and text follows
  the device's text size setting.
- **SF Pro Rounded** for the big balance figures only (hero card and account headers), with
  monospaced digits so numbers do not jump when they change.
- Weights: Regular, Medium, Semibold, Bold. No light weights (hard to read when small).
- Hierarchy is kept at every text size. At accessibility text sizes, tile grids become a single
  column and rows stack amount below name instead of truncating.

### 14.5 Layout, materials and components

- **Liquid Glass** only on the functional layer: the system tab bar, toolbars, navigation
  buttons and sheets get it automatically. Custom glass is used for at most two floating
  controls (the balance privacy toggle and the currency chip). **The FinaTrack card and all
  content use solid colours and standard materials, never glass**, following Apple's rule
  that glass belongs to controls, not content.
- Content uses system grouped backgrounds with rounded "inset grouped" sections and cards
  (corner radius continuous, 20 pt for tiles, 28 pt for the hero card).
- Spacing scale: 4, 8, 12, 16, 20, 24, 32 pt. Screen margins 16 pt (20 pt on larger phones).
- Touch targets at least 44 × 44 pt. Primary actions sit in the lower half of the screen,
  within thumb reach.
- Components: `BalanceCard`, `AccountTile`, `InfoTile` (Wallet-style at-a-glance tile),
  `TransactionRow`, `GoalRing`, `StaleBadge`, `CurrencyChip`, `SecurityStatusRow`,
  `StepUpSheet`, `EmptyState`.

### 14.6 Motion and transitions

Motion should help people keep their place, never decorate. Following Apple's guidance:
purposeful, brief, cancellable, never the only signal, and absent from frequent interactions.

| Moment | Transition |
| --- | --- |
| Account tile → account detail | **Zoom transition** from the tile (`matchedTransitionSource` + `navigationTransition(.zoom)`); swipe down or back to return to the same place |
| Net worth card → breakdown | Zoom from the card |
| Balance or price changes | Numeric text transition (digits roll) |
| Refresh complete, goal reached | Short haptic plus an SF Symbol effect |
| Step-up sheet | Standard sheet presentation |
| Stock price tick | Brief colour pulse on the changed figure only, with an arrow |
| Reduce Motion on | Zooms become cross-fades; no tilt sheen; no pulses |

### 14.7 Navigation and tap budget

Four tabs plus the system search tab (Apple recommends few tabs, and that tabs are for
navigation, not actions):

| Tab | SF Symbol | Contains |
| --- | --- | --- |
| **Home** | `house.fill` | At-a-glance dashboard, goals, upcoming, recent activity |
| **Accounts** | `wallet.bifold.fill` | All accounts grouped by type; add or link |
| **Activity** | `list.bullet.rectangle.fill` | All transactions, search filters, spending by category |
| **Invest** | `chart.line.uptrend.xyaxis` | Portfolio, holdings, live prices, watchlist |
| Search (system) | `magnifyingglass` | Search transactions, accounts, holdings, settings |

**Profile and Security Centre** open from the profile button at the top of Home, as in Apple's
own apps.

**Tap budget** (counted from the unlocked app, at most 5):

| Task | Path | Taps |
| --- | --- | --- |
| See net worth, monthly change, upcoming payments | Home | 0 |
| See an account's balance | Home (account tiles) | 0 |
| See a transaction's details | Activity → transaction | 2 |
| Change display currency | Home currency chip → currency | 2 |
| See a stock's live price and chart | Invest → holding | 2 |
| Open M-Pesa | Accounts → M-Pesa → Open in M-Pesa | 3 |
| See goal progress detail | Home goals tile → goal | 2 |
| Import an M-Pesa statement | Accounts → Add → Import statement → choose file | 4 |
| Link a bank | Accounts → Add → bank → Continue (consent) → step-up | 5 |
| Sign out a lost phone | Profile → Security Centre → Devices → device → Sign out | 5 |
| Export my data | Profile → Privacy → Export → confirm with step-up | 4 |

### 14.8 Key screens

**Home** (at a glance):

```
┌──────────────────────────────────────┐
│ Good morning, Amina          (👤)    │  profile → Security Centre
│                                      │
│ ╭──────────────────────────────────╮ │
│ │ Net worth             KES ▾  👁  │ │  FinaTrack card (evergreen,
│ │ KSh 482,350.00                   │ │  gold sheen); currency chip;
│ │ ▲ KSh 12,400 this month          │ │  privacy toggle
│ │ Updated 2 min ago                │ │
│ ╰──────────────────────────────────╯ │
│ ╭──────────────╮ ╭──────────────╮    │
│ │ Spent (Dec)  │ │ Upcoming     │    │  Wallet-style tiles
│ │ KSh 38,200   │ │ Fuliza due   │    │
│ │ ▂▃▅▂▆▃       │ │ in 3 days    │    │
│ ╰──────────────╯ ╰──────────────╯    │
│ ╭──────────────╮ ╭──────────────╮    │
│ │ Goals    ◔   │ │ Markets      │    │
│ │ Laptop 64%   │ │ ▲ 1.2% today │    │
│ ╰──────────────╯ ╰──────────────╯    │
│ Accounts                    See all  │
│ [MP] M-Pesa          KSh 5,000.00    │
│ [EQ] Equity Bank     KSh 2,800.00    │
│ [KC] KCB             KSh 20,000.00   │
│ Recent activity             See all  │
│ (🛒) Naivas         −KSh 1,250.00    │
│ (↓)  Salary         +KSh 85,000.00   │
├──────────────────────────────────────┤
│  Home   Accounts   Activity  Invest 🔍│  Liquid Glass tab bar
└──────────────────────────────────────┘
```

**Other screens:**

| Screen | Purpose and main elements |
| --- | --- |
| **Accounts** | Grouped sections: Mobile money, Banks, Investments, SACCOs and chamas, Loans, Manual. Each row: tile, name, balance (native currency, converted below with ≈), freshness. "Add" button in the toolbar |
| **Account detail** | Small FinaTrack card with balance; "Open in M-Pesa" button; 30-day balance chart; transactions; account settings (rename, colour, unlink) |
| **Activity** | Searchable, filterable list grouped by day; category spending chart at top; swipe actions (re-categorise) |
| **Transaction detail** | Amount, date and time, account, counterparty, category, source (imported, synced, manual), note |
| **Invest** | Portfolio value and today's change, chart (1D, 1W, 1M, 1Y, All), holdings with live prices, "Delayed" labels where relevant, watchlist |
| **Holding detail** | Live price, chart, quantity, value, gain or loss, cost basis |
| **Goals** | Goal rings in gold, target, linked account, due date, projected completion |
| **Profile** | Name, verification badge, display currency, language, appearance, notifications, Privacy, Security Centre, Help, Sign out |
| **Security Centre** | Status summary ("Your account is well protected"), sign-in methods, devices, recent sign-ins, recovery codes, app lock settings, "Freeze FinaTrack" (signs out everywhere and pauses syncing) |
| **Privacy** | Consents and toggles (all optional ones off by default), export data, delete account, privacy notice |
| **Step-up sheet** | "Confirm it's you" with Face ID or passkey, or a TOTP code; explains why it is needed |

### 14.9 Main flows

```mermaid
flowchart LR
    subgraph Daily
        U[Unlock with Face ID] --> H[Home at a glance]
        H --> AD[Account detail]
        AD --> OA[Open in provider app]
        H --> TX[Activity] --> TD[Transaction detail]
    end
    subgraph Add an account
        AC[Accounts] --> ADD[Add]
        ADD --> LK[Link bank<br>consent + step-up]
        ADD --> IM[Import statement<br>on-device parse + review]
        ADD --> MN[Manual account]
    end
    subgraph Lost phone
        NP[New phone] --> RC[Recovery code<br>or second device]
        RC --> CO[24-hour cooling-off<br>all devices notified]
        CO --> SC[Security Centre<br>remove old phone]
    end
```

### 14.10 Accessibility and localisation

- VoiceOver labels everywhere; amounts read naturally ("five thousand Kenyan shillings");
  charts have accessibility descriptions and Audio Graphs (Swift Charts provides these)
- Dynamic Type up to the largest accessibility sizes, tested on every screen
- Bold Text, Increase Contrast, Reduce Transparency and Reduce Motion respected
- Contrast at least 4.5:1 for body text and 3:1 for large text and icons
- Colour never the only signal: signs, arrows, icons and words accompany it
- Languages: English and Swahili at launch, all strings localisable; numbers, dates and
  currencies formatted by locale
- Appearance follows the device (light or dark), with an in-app override

### 14.11 Privacy in the interface

- **Hide balances** toggle on Home, also settable to "hide by default"
- App-switcher snapshot always blurred; widgets and Lock Screen show values only when
  the user turns that on, and redact them when the phone is locked
- Notifications never include balances or amounts by default
- Plain-language explanations before every permission or consent; nothing pre-ticked

### 14.12 Voice and tone

Short sentences, everyday words, Kenyan English spelling. Say what happened and what to do:
"We couldn't refresh KCB. Your other accounts are up to date. Try again." Never blame the
user, never use error codes in the interface, never use fear to drive action.

---

## 15. Threat model (STRIDE)

### 15.1 Method

STRIDE is applied at each trust boundary at system level here, and again per feature in
`docs/security/threat-models/<feature>.md` as part of every feature's delivery (§17).

### 15.2 System-level threats

| Boundary | STRIDE | Threat | Main mitigations |
| --- | --- | --- | --- |
| App ↔ gateway | **S**poofing | Stolen session token replayed | Device-key signature per request, nonce, timestamp (ADR-0004) |
| App ↔ gateway | **S**poofing | SIM swap to take over account | No SMS anywhere; passkey/TOTP; cooling-off (ADR-0005) |
| App ↔ gateway | **T**ampering | Modified app or proxy alters requests | Request signing; server-side validation; App Attest when available |
| App ↔ gateway | **I**nformation disclosure | Interception | TLS 1.3, certificate pinning, ATS without exceptions |
| App ↔ gateway | **D**enial of service | Credential stuffing, request floods | Rate limits, progressive delays, generic errors |
| Gateway ↔ core | **E**levation of privilege | Client-supplied role or owner id | Roles and ownership from database only; ownership in queries |
| Gateway ↔ core | **S**poofing | Forged internal call | Signed, audience-bound, 5-minute service tokens; caller allowlists (ADR-0008) |
| Core ↔ data | **T**ampering / **I**nformation disclosure | SQL injection | Prisma parameterised queries; unsafe raw queries banned |
| Core ↔ data | **I**nformation disclosure | Database or backup theft | Field encryption with per-user keys in Vault; encrypted backups |
| Integrations ↔ internet | **I**nformation disclosure / **E**levation | SSRF to internal services | Egress proxy allowlist; private ranges blocked; safe HTTP client (ADR-0009) |
| Integrations ↔ providers | **T**ampering | Malformed or malicious provider data | Schema validation; fail closed to stale; no partial writes (ADR-0010) |
| Device storage | **I**nformation disclosure | Lost or stolen phone | Keychain this-device-only, Secure Enclave key, app lock, file protection, remote sign-out |
| Statement import | **T**ampering / **D**enial of service | Malicious PDF | On-device parse with size, page and time limits; imports nothing on failure (ADR-0016) |
| Audit | **R**epudiation | Attacker erases traces; user denies an action | Insert-only, hash-chained, signed checkpoints (ADR-0011) |
| Admin | **E**levation of privilege | Admin reads user data | No default access; break-glass with reason, step-up and alert |
| Supply chain | **T**ampering | Compromised dependency | SBOM, dependency and container scanning, lockfiles, dependency register |

### 15.3 Residual risk register

| Risk | Why it remains | Treatment |
| --- | --- | --- |
| No independent human reviewer | Solo developer | Compensating controls (ADR-0017); add reviewer when possible |
| No cooling-off before security changes merge | Removed to keep one developer moving (ADR-0021) | Required checks, self-review checklist, signed commits; required reviews when a second person joins |
| Tier 1 identity can be faked on a compromised device | Client-side checks are inherently forgeable | Tier 1 never unlocks money movement |
| No App Attest or passkeys until paid account | Free Apple account | Actions requiring attestation stay disabled (ADR-0018) |
| Provider API outages and format changes | Outside our control | Stale marking; versioned parsers; monitoring |
| User loses all factors | By design, no weak recovery | Clear onboarding warnings; Tier 2 recovery |
| NSE prices delayed | Data licensing | Labelled clearly |

---

## 16. Testing strategy

| Level | Tools | Scope |
| --- | --- | --- |
| Unit (backend) | Jest | Every function in `security/`, `policy/`, `common/money` at near-full coverage |
| Unit (iOS) | Swift Testing | View models, money and formatting, parsers, crypto layer |
| Integration | Jest + Supertest + Testcontainers (real PostgreSQL, Redis, Vault) | Every endpoint through the gateway, with real zones and roles |
| UI | XCUITest | Onboarding, sign-in, step-up, import, deletion flows; Dynamic Type and Dark Mode snapshots |
| Security (per feature) | Jest, XCUITest, scripted attacks | Mandatory cases below |
| Dynamic scanning | OWASP ZAP, MobSF | Pre-release |
| Load and abuse | k6 | Sign-in, step-up, sync endpoints |
| Recovery | Scripted restore | Weekly backup restore test (§12.4) |

**Mandatory security test cases for every feature** that adds or changes an endpoint:

| Category | Cases |
| --- | --- |
| Authentication bypass | No token; invalid token; expired, revoked or rotated token; missing, wrong or replayed device signature; stale timestamp |
| Authorisation / IDOR | Another user's resource id returns 404; role or owner id in body or header ignored; ABAC rule denies (no step-up, young device, missing attestation where required) |
| Injection | SQL metacharacters, overlong strings and unexpected types in every field are rejected or handled safely; unknown fields rejected |
| CSRF (web console) | Missing or wrong CSRF token, foreign `Origin` rejected |
| SSRF (integrations) | Internal, metadata, private-range, redirect and DNS-rebinding targets refused |
| Fail closed | Database, Redis, Vault, policy engine and provider failures and timeouts lead to deny or stale, never allow, never partial data; error bodies contain no stack traces or internal ids |
| Logging | Events contain no personal data or secrets |

---

## 17. Feature delivery checklist

Every feature is delivered with:

1. **Threat and trust-boundary summary** in `docs/security/threat-models/<feature>.md`:
   data flow diagram (Mermaid), trust boundaries crossed, STRIDE table, data inventory changes
2. **Implementation** that is clean, typed and follows every ADR, with `ADR-NNNN` markers at
   the controls
3. **Tests:** unit tests plus the mandatory security cases in §16
4. **Data changes:** `@purpose` and `@retention` on new fields; data inventory (§8.2) updated
5. **Privacy:** transfer register and DPIA updated if data leaves the system or new sensitive
   processing is added
6. **UX:** fits the tap budget; works with Dynamic Type, Dark Mode, VoiceOver and Reduce Motion;
   English and Swahili strings
7. **Documentation:** this document and any new ADRs updated in the same pull request

---

## 18. Roadmap

| Phase | Outcome | Done when |
| --- | --- | --- |
| **0. Foundations** | Repository reorganised (legacy app moved and tagged); SwiftUI app shell with design system, tabs and empty states; NestJS services skeleton per zone; Docker Compose with zone networks, PostgreSQL, Redis, Vault and egress proxy; crypto layer skeleton; CI with gates, SBOM and branch protection | `docker compose up` gives healthy services in separate zones; the app runs on the Mac's simulator; every CI gate runs on a pull request |
| **1. Identity and secure access** | Sign-up, email verification, password + TOTP, recovery codes, device keys and signed requests, sessions, app lock, step-up, cooling-off, device list, audit log, rate limits, breach runbook | Sign up, sign in, step-up, add and revoke a device, and recover, all with passing security tests |
| **2. Real data, manual first** | Data model with purpose tags, field encryption, manual accounts and transactions, goals, display currency and FX, new Home and Accounts screens | Data persists encrypted; totals convert correctly; deletion and export work end to end |
| **3. Linking and import** | Connector framework, M-Pesa statement import, first bank sandbox connector, categorisation, "Open in app" | A sandbox bank and an imported statement both appear on Home |
| **4. Investments and live prices** | Holdings, price streaming, Invest tab and charts | Portfolio updates live; delayed prices are labelled |
| **5. Identity verification (Tier 1)** | On-device ID scan pipeline; DPIA section for biometrics | Verified badge from an on-device check, with no ID data stored |
| **6. Hardening and release readiness** | ZAP, MobSF, k6, restore tests, Swahili, accessibility audit; paid-account features (passkeys, App Attest, push) when enrolled | All gates green; DPIA and privacy notice complete |
| **7. Admin console** | Web console under §9.5 rules | Admin tasks without access to user financial data |
| Later | Payments (licensed partner), advisor sharing, AI assistant | Each with its own ADR first |

---

## 19. Open items

| # | Item | Needed by |
| --- | --- | --- |
| 1 | Apple Developer Program enrolment (passkeys, App Attest, push, NFC, TestFlight) | Phase 6 |
| 2 | Bank API sandbox access (Equity Jenga first) | Phase 3 |
| 3 | Market-data and FX provider selection and terms | Phase 4 |
| 4 | On-device face-matching model: licence, accuracy, bias evaluation | Phase 5 |
| 5 | Tier 2 provider selection (IPRS access) | Before payments |
| 6 | URL schemes and universal links for Kenyan providers' apps | Phase 3 |
| 7 | Hosting provider and region | After Phase 6 |
| 8 | Legal review of DPIA, privacy notice, transfer register and registration | Before real users |
| 9 | Synthetic M-Pesa statement fixtures for parser tests | Phase 3 |
| 10 | Port restriction at the egress proxy: Smokescreen allowlists hostnames only, so "HTTPS (443) only" rests on `SafeHttpClient` | Before the first egress allowlist entry |

---

## 20. Glossary

| Term | Meaning |
| --- | --- |
| AAL | Authentication assurance level: how strongly the current session was authenticated |
| ABAC | Attribute-based access control: rules that look at context such as device age or session freshness |
| ADR | Architecture Decision Record |
| BFF | Backend for frontend: the gateway service the app talks to |
| Cooling-off | A waiting period before a new device can do high-risk actions |
| Crypto-shredding | Making data unreadable by destroying the key that encrypts it |
| DPIA | Data protection impact assessment |
| IDOR | Insecure direct object reference: reaching another user's data by changing an id |
| IPRS | Kenya's Integrated Population Registration System |
| MRZ | Machine-readable zone on an ID card or passport |
| ODPC | Office of the Data Protection Commissioner (Kenya) |
| PQC | Post-quantum cryptography |
| RBAC | Role-based access control |
| SBOM | Software bill of materials |
| SSRF | Server-side request forgery |
| Step-up | Asking the user to confirm their identity again before a sensitive action |
| TOTP | Time-based one-time password from an authenticator app |
