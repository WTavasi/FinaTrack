# 0002. Read-only aggregation first; payments as an isolated later module

- Status: accepted
- Date: 2026-12-08
- Deciders: Wyclef Tavasi
- Design document sections: §2, §4.3, §13

## Context and problem statement

The long-term goal is that people can transact from inside FinaTrack. Moving money,
however, changes the system's risk and its legal position:

- In Kenya, a service that initiates or processes payments is likely to fall under the
  National Payment System Act and need authorisation from the Central Bank of Kenya, or to
  operate through a licensed partner.
- M-Pesa's Daraja API serves businesses receiving or sending payments from their own
  shortcodes. It does not let a third-party app move money out of a person's own wallet.
- Bank APIs (for example Equity's Jenga) can initiate payments, but only under a
  partnership agreement.
- A payment bug or a stolen session becomes a direct financial loss, not a privacy breach.

Should payments be part of the first version?

## Decision drivers

- Fail-safe defaults and least privilege: request only the access we need.
- Regulatory exposure for a personal project.
- The core value (seeing everything in one place) does not need payments.

## Considered options

1. Read-only aggregation in v1; design payments as a separate, isolated module for later
2. Payments in v1 through provider APIs
3. Never support payments

## Decision outcome

Chosen option: **Read-only first, payments isolated and later**, because it delivers the
core value with far lower risk, while keeping the door open.

What this means now:

- Linked accounts request **read-only scopes** wherever the provider offers them.
- To move money, the app hands off to the provider's own app ("Open in M-Pesa",
  "Open in Equity") through a universal link or URL scheme, falling back to its App Store
  page. FinaTrack never sees or relays the payment.
- The architecture reserves a **Payments trust zone** (design document §4.3) with its own
  service, database role and keys. Nothing in v1 runs there.

When payments are built, they must have, at minimum (to be expanded in a new ADR):

- a licensed partner or authorisation, recorded in the ADR
- step-up authentication with a fresh passkey or TOTP check for every payment
- the new-device cooling-off period from [ADR-0005](0005-telecom-independent-mfa.md)
- verified identity at Tier 2 ([ADR-0015](0015-identity-verification-tiers.md))
- per-payment and daily limits enforced on the server
- an idempotency key on every payment request, and a signed audit entry for every attempt

### Consequences

- Good: v1 cannot lose anyone's money directly.
- Good: no payment licensing is needed to launch.
- Bad: users leave the app to move money, which is less convenient.

### Confirmation

- Provider connectors declare their scopes in code; a unit test fails if any v1 connector
  requests a write or payment scope.
- No v1 database role has access to a payments schema.

## More information

Revisit when a licensed partner is available or the regulatory position is confirmed.
