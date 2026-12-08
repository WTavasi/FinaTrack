# Architecture Decision Records

Every security-critical or hard-to-reverse choice in FinaTrack is recorded here, in the
[MADR](https://adr.github.io/madr/) format. The design document
([`docs/design/DESIGN.md`](../design/DESIGN.md)) explains how the system works; these
records explain **why** it works that way.

> **Binding rule.** A control described in an accepted ADR must not be removed, weakened,
> bypassed or "simplified" by any change, by a person or by a coding assistant, unless a
> new ADR supersedes it first. If code looks unusual because of an ADR, the code is right.

## Index

| # | Decision | Status |
| --- | --- | --- |
| [0001](0001-record-architecture-decisions.md) | Record architecture decisions, and treat them as binding | Accepted |
| [0002](0002-product-scope-read-first-payments-isolated.md) | Read-only aggregation first; payments as an isolated later module | Accepted |
| [0003](0003-technology-stack.md) | SwiftUI on iOS 26, TypeScript (NestJS) backend, PostgreSQL, Redis | Accepted |
| [0004](0004-opaque-sessions-with-device-proof.md) | Opaque server-side sessions bound to a device key, not JWTs | Accepted |
| [0005](0005-telecom-independent-mfa.md) | Telecom-independent MFA: passkeys and TOTP, never SMS | Accepted |
| [0006](0006-password-hashing-argon2id.md) | Argon2id password hashing with dummy-hash verification | Accepted |
| [0007](0007-crypto-agility-layer.md) | One crypto abstraction layer, configurable suites, PQC path | Accepted |
| [0008](0008-trust-zones-and-service-identity.md) | Trust zones and authenticated service-to-service calls | Accepted (Z1 row amended by 0020) |
| [0009](0009-egress-allowlist-ssrf.md) | All outbound calls through an allowlisted egress proxy | Accepted |
| [0010](0010-fail-closed-error-model.md) | Fail closed, with a single safe error shape | Accepted |
| [0011](0011-tamper-evident-audit-log.md) | Hash-chained, signed audit log without personal data | Accepted |
| [0012](0012-data-minimisation-retention-deletion.md) | Purpose per field, retention per table, deletion in 7 days by crypto-shredding | Accepted |
| [0013](0013-region-pinning-cross-border.md) | Region-pinned deployment and cross-border transfer rules | Accepted |
| [0014](0014-money-representation-and-fx.md) | Money as integer minor units with ISO 4217 codes; explicit FX | Accepted |
| [0015](0015-identity-verification-tiers.md) | Identity verification in tiers, with on-device document checks | Accepted |
| [0016](0016-statement-import-on-device.md) | Statements are parsed on the device and never uploaded | Accepted |
| [0017](0017-solo-developer-separation-of-duties.md) | Compensating controls for separation of duties with one developer | Accepted (wait and signing amended by 0021) |
| [0018](0018-apple-capabilities-feature-flags.md) | Paid Apple capabilities behind feature flags until enrolment | Accepted |
| [0019](0019-ai-policy-gateway.md) | Any AI assistant sits behind a deterministic Policy Gateway | Proposed (deferred) |
| [0020](0020-edge-only-redis.md) | A separate, edge-only Redis for gateway rate limits and request nonces | Accepted (amends 0008) |
| [0021](0021-no-merge-wait-ssh-signed-commits.md) | No waiting period before merging; commits signed with SSH | Accepted (amends 0017) |

## Writing a new ADR

1. Copy [`template.md`](template.md) to `NNNN-short-title.md` with the next number.
2. Fill in every section. "Confirmation" must say how the decision is checked (a test, a
   lint rule, a CI gate or a review step).
3. Add it to the index above.
4. To change an accepted decision, write a new ADR, set the old one's status to
   `Superseded by NNNN`, and never edit the old decision text.
