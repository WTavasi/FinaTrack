# 0008. Trust zones and authenticated service-to-service calls

- Status: accepted; the Z1 row of the zone table is amended by [ADR-0020](0020-edge-only-redis.md)
- Date: 2026-12-08
- Deciders: Wyclef Tavasi
- Design document sections: §4.2, §4.4

## Context and problem statement

If every component shares one network and one database login, a single compromised
component (for example, a parser bug in a statement importer or an outbound integration)
can reach every user's data. How do we contain a compromise?

## Decision drivers

- Macro- and microsegmentation: public edge, application core and data tier must be separate.
- Zero Trust (NIST SP 800-207): network location grants nothing; every call is authenticated
  and authorised.
- Least privilege for every service and database role.
- Must run on one laptop with Docker Compose.

## Considered options

1. Separate services per trust zone, one Docker network per zone, signed short-lived service
   tokens on every internal call, one database role per service
2. A single modular monolith with one database role
3. A full service mesh (mTLS with SPIFFE identities)

## Decision outcome

Chosen option: **Separate services per zone, network-segmented, with signed short-lived
service tokens and per-service database roles**. Upgrading to mutual TLS (option 3) is
planned for deployment and does not change the application design.

| Zone | Components | Can talk to |
| --- | --- | --- |
| Z0 Client (untrusted) | iOS app | Z1 only, over TLS |
| Z1 Edge | `gateway` (BFF): TLS termination, request signature checks, rate limiting, schema validation | `identity`, `portfolio` |
| Z2 Core | `identity` (users, credentials, devices, sessions, policy decisions); `portfolio` (accounts, transactions, holdings, goals, preferences) | Z3 (own role only); `portfolio` → `identity` for policy decisions |
| Z2b Integration | `integrations` worker (bank connectors, market data, FX). No inbound traffic except from its queue | Z3 (own role only), Z4 |
| Z3 Data | PostgreSQL (one schema and role per service), Redis (ACL user per service), Vault | No outbound traffic |
| Z4 Egress | `egress-proxy` ([ADR-0009](0009-egress-allowlist-ssrf.md)) | Allowlisted external hosts only |
| Z5 Audit | `audit-sink` and its append-only store ([ADR-0011](0011-tamper-evident-audit-log.md)) | Receives only |
| ZP Payments (reserved) | Empty in v1 ([ADR-0002](0002-product-scope-read-first-payments-isolated.md)) | — |

**Service identity.** Each service has its own Ed25519 key, issued from Vault at start-up.
Every internal call carries a service token signed through the crypto layer with: issuer,
audience (the one service it may call), allowed operations, the end-user id when acting on
their behalf, and a 5-minute expiry. The receiving service checks signature, audience,
expiry and its **explicit allowlist of callers**. A request with no valid service token is
rejected even if it comes from inside the network.

**Policy Decision Point.** `identity` hosts the policy engine (design document §6). Other
services call it (or a cached, signed policy bundle) for every sensitive decision; they never
decide from local assumptions.

**Database roles.** `identity_svc` can read and write only the `identity` schema;
`portfolio_svc` only `portfolio`; `integrations_svc` can insert into staging tables and read
link metadata; `audit_svc` can only `INSERT` into `audit`. No service uses a superuser.

### Consequences

- Good: compromise of the integrations worker cannot read credentials or sessions.
- Good: the gateway cannot reach the database at all.
- Bad: more containers and more configuration than a monolith.

### Confirmation

- `docker-compose.yml` defines networks `edge`, `core`, `integration`, `data`, `egress`,
  `audit`; the `data` and `core` networks are `internal: true`.
- Integration tests: a call from `gateway` straight to `integrations` is refused; a call
  with an expired or wrong-audience token is refused; `portfolio_svc` cannot `SELECT` from
  `identity`.
