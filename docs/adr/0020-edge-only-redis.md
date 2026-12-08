# 0020. A separate, edge-only Redis for gateway rate limits and request nonces

- Status: accepted
- Date: 2026-12-08
- Deciders: Wyclef Tavasi
- Design document sections: §4.2, §5.7, §8.2, §9.4
- Amends: [ADR-0008](0008-trust-zones-and-service-identity.md) (the Z1 row of its zone table)

## Context and problem statement

Two decisions need fast shared state at the gateway:

- [ADR-0004](0004-opaque-sessions-with-device-proof.md): every signed request carries a nonce
  that the gateway must reject if it has been seen before, within a ±60 s window.
- Design document §9.4: rate limits are enforced at the gateway with Redis counters.

But [ADR-0008](0008-trust-zones-and-service-identity.md) and §4.2 say the gateway (Z1) talks
only to `identity` and `portfolio`, and "cannot reach any database or secret". If the gateway
used the shared Redis in Z3, a compromised gateway would sit next to every service's sessions,
queues and caches, which is exactly what the zones exist to prevent.

Where does the gateway keep its counters and nonces?

## Decision drivers

- Containment: a gateway compromise must not reach Z3 (ADR-0008).
- Replay protection must be shared and fail closed (ADR-0004, ADR-0010).
- Rate limiting should stop floods before they reach the core services.
- No personal data in a store that the internet-facing tier can read (ADR-0012).

## Considered options

1. A separate Redis instance used only by the gateway, on its own internal network
2. Delegate nonce and rate-limit checks to `identity` on every request
3. Let the gateway use the shared Z3 Redis with an ACL user limited to its own key prefix

## Decision outcome

Chosen option: **a separate, edge-only Redis** (`edge-redis`).

- **Placement.** `edge-redis` runs on its own internal network (`edge-data`). The gateway is
  the only service attached to it. No other service can reach it, and the gateway still
  cannot reach anything in Z3.
- **Contents, and nothing else:**
  - request nonces (`nonce:<value>`), stored with `SET NX` and a 120-second expiry
  - rate-limit counters (`rl:<group>:<key>`), expiring with their window
- **No personal data.** IP addresses and session references in keys are stored only as keyed
  hashes made through the crypto layer ([ADR-0007](0007-crypto-agility-layer.md)), with a
  key the gateway holds (it cannot reach Vault Transit). Raw IP addresses, emails, account
  identifiers and tokens never go in.
- **Per-account limits move to `identity`.** The "5 failures per account identifier" rule
  (§9.4) needs the account, which the gateway must not handle. `identity` enforces it with its
  own Z3 Redis keys. The gateway enforces per-IP and per-session limits.
- **Never evict.** `maxmemory-policy noeviction`: evicting a nonce would re-open a replay. When
  memory is full, writes fail and the request is denied.
- **No persistence.** Counters and nonces live only for their window; there is nothing to
  back up or delete.
- **Access.** One ACL user `gateway`, limited to the `nonce:` and `rl:` prefixes and to the
  string and expiry commands it needs; the default user is disabled.

**Failure behaviour (ADR-0010).** If `edge-redis` is unreachable, slow or refuses a write:

- a nonce cannot be checked, so **every signed request is denied** with 503
  `service_unavailable`. Replay protection is never skipped.
- the anonymous sign-in endpoints are denied as well.

This replaces §9.4's "read-only endpoints continue with a conservative in-memory limit":
read-only endpoints are signed requests too, so they also need the nonce check.

### Consequences

- Good: a compromised gateway reaches only short-lived counters and random nonces.
- Good: floods are stopped at the edge without a call into the core.
- Bad: one more container and network to run and monitor.
- Bad: an `edge-redis` outage takes down every signed request. This is intended (fail closed);
  it needs health monitoring and, in production, a replicated deployment.

### Confirmation

- `infra/scripts/verify-zones.sh`: the gateway reaches `edge-redis`; no other service does; the
  gateway still cannot reach the Z3 Redis, Postgres or Vault; `edge-redis` refuses clients with
  no credentials and refuses the gateway user outside its key prefixes; `maxmemory-policy`
  is `noeviction`.
- Phase 1 security tests: with `edge-redis` stopped or timing out, signed requests and sign-in
  return 503 and never succeed; a replayed nonce is rejected; a log and key scan finds no raw
  IP address, email or token in `edge-redis`.

## Pros and cons of the options

### Delegate to `identity`

- Good: no new store; per-account rules sit next to the account.
- Bad: every request, including floods, costs a call into the core zone, so a flood at the
  edge becomes load on `identity`.

### Gateway on the shared Z3 Redis with a restricted ACL user

- Good: nothing new to run.
- Bad: puts the internet-facing tier on the data network, next to sessions and queues. One
  ACL or Redis bug away from breaking ADR-0008.
