# Threat and trust-boundary summary: Phase 0 foundations

| | |
| --- | --- |
| Scope | Repository layout, SwiftUI app shell, backend service skeletons, Docker Compose zones, egress proxy, crypto layer skeletons, CI gates |
| Design sections | §4, §7, §9, §11, §16, §18 (Phase 0) |
| ADRs | 0001, 0003, 0007, 0008, 0009, 0010, 0011, 0012, 0013, 0017, 0020 |
| Personal data handled | **None.** No sign-in, no accounts, no data model yet. Synthetic data only (§11.5) |

## Data flow

```mermaid
flowchart LR
    subgraph Host[Developer Mac]
        SIM[iOS simulator<br>app shell, no network calls]
        CURL[Browser / curl]
    end
    subgraph edge[edge network]
        GW[gateway<br>binds 172.31.1.10]
    end
    subgraph edgedata[edge-data network - internal]
        ER[(edge-redis<br>nonces, counters)]
    end
    subgraph core[core network - internal]
        ID[identity<br>binds 172.31.2.11]
        PF[portfolio<br>binds 172.31.2.12]
    end
    subgraph data[data network - internal]
        PG[(PostgreSQL<br>role per service)]
        RD[(Redis<br>ACL per service)]
        VT[(Vault dev)]
    end
    subgraph integration[integration network - internal]
        INT[integrations<br>loopback only]
    end
    subgraph egress[egress network]
        EP[Smokescreen<br>empty allowlist]
    end
    subgraph audit[audit network - internal]
        AS[audit-sink<br>binds 172.31.6.14]
    end
    CURL -->|127.0.0.1:8080| GW
    GW --> ID & PF
    GW --> ER
    ID & PF --> PG & RD & VT
    INT --> PG & RD
    INT -->|HTTPS_PROXY| EP -->|nothing allowed yet| X[Internet]
    ID & PF & INT -.-> AS
    AS --> PG
```

## Trust boundaries crossed

| Boundary | What crosses it in Phase 0 | Control |
| --- | --- | --- |
| Host ↔ gateway | `GET /health` | Published on `127.0.0.1` only; every other route denied (default-deny guard) |
| Gateway ↔ edge-redis | TCP only (used from Phase 1) | Internal `edge-data` network with only the gateway attached; ACL user limited to `nonce:` and `rl:` keys; `noeviction` (ADR-0020) |
| Gateway ↔ core | Nothing yet (reachable, no routes) | Separate network; identity and portfolio bind to their core address only |
| Core ↔ data | TCP only (no queries yet) | Internal network; one Postgres role and schema per service; Redis ACL users with key prefixes; default Redis user disabled |
| Integrations ↔ internet | Nothing (allowlist empty) | Only route out is Smokescreen; private, loopback, link-local, CGNAT, metadata and IPv6 ULA ranges refused |
| Services ↔ audit | Nothing yet | Internal `audit` network; `audit_svc` gets `INSERT` and `SELECT` only |
| CI ↔ repository | Code, PR text | Actions pinned by SHA; PR text passed via environment variables only; `contents: read` by default |

## STRIDE

| Threat | Example | Mitigation in Phase 0 | Verified by |
| --- | --- | --- | --- |
| **S**poofing | A container pretends to be `identity` on the data network | Services bind to their zone address, so `identity`'s HTTP port is not reachable from `data`. Service tokens arrive in Phase 1 (ADR-0008) | `verify-zones.sh`: integrations → identity refused |
| **T**ampering | A malicious dependency runs an install script | pnpm denies install scripts unless allowed in `pnpm-workspace.yaml` and listed in the dependency register; 1-day minimum release age; lockfile frozen in CI | `dependency-register.mts` in CI |
| **T**ampering | A hijacked GitHub Action tag | Every action pinned to a commit SHA; scanners run from images pinned by digest | Review; Dependabot proposes updates |
| **R**epudiation | An ADR control is changed quietly | ADR guard fails a PR that touches marked code without naming the ADR; self-review checklist for security-sensitive PRs; SSH-signed commits required (ADR-0021) | `adr-guard.mts`, ruleset |
| **I**nformation disclosure | Error response leaks a stack trace, SQL or email | Global safe error filter; body-parser errors routed through it; logger redacts sensitive keys; client request ids ignored | `http-safety.spec.ts`, `logger.spec.ts` |
| **I**nformation disclosure | App switcher shows balances | Opaque privacy cover whenever the scene is not active | Manual check; Phase 1 adds a UI test with app lock |
| **I**nformation disclosure | SSRF to Vault, Redis or cloud metadata | Only `integrations` has a route out, via Smokescreen; explicit deny ranges | `verify-zones.sh` egress section |
| **D**enial of service | Oversized or malformed JSON | 64 KB JSON limit, strict mode, safe 400/413 responses | `http-safety.spec.ts` |
| **E**levation of privilege | A route added without authorisation | Default-deny guard: only `@Public()` routes are reachable, and only `/health` is public | `http-safety.spec.ts`, `guard-and-errors.spec.ts` |
| **E**levation of privilege | A service reads another service's schema | Per-service roles; no `USAGE` on other schemas; no privileged service roles | `verify-zones.sh` data section |
| **E**levation of privilege | A service uses another service's Redis keys, or anyone uses the Redis `default` user | One ACL user per service, limited to its key prefix and a command allowlist; `default` is off and has a random password that is never stored | `verify-zones.sh` (via `redis-probe.cjs`): identity cannot read `portfolio:*`, `FLUSHALL` refused, gateway cannot touch Z3 keys |
| **E**levation of privilege | Crypto stubs silently "succeed" | Every key operation throws `not_configured` until Phase 1 wires Vault and the Secure Enclave | `crypto.spec.ts`, `FoundationTests.swift` |

## Data inventory changes

None. `backend/prisma/schema.prisma` has no models. The `@purpose`/`@retention` check is in
place for the first model in Phase 1.

## Known gaps and decisions needed

| # | Gap | Why | Treatment |
| --- | --- | --- | --- |
| 1 | **Gateway can reach the internet on Docker Desktop.** The edge network has IP masquerading off, which blocks outbound traffic on Linux, but Docker Desktop's userspace network forwards it anyway | Publishing a port needs a non-internal network | Enforced on Linux and in CI (`Zones` job fails if the gateway gets out). Locally `verify-zones.sh` warns. The gateway has no outbound code, and ESLint forbids HTTP clients and `fetch` outside integrations |
| 2 | **Smokescreen cannot restrict ports**, so "HTTPS (443) only" (ADR-0009) is not enforced at the proxy | Smokescreen's ACL is hostname-only | `SafeHttpClient` (Phase 3) builds URLs only from fixed `https://` base URLs; add a proxy-side port check or a superseding ADR before the first allowlist entry |
| 3 | ~~The gateway needs Redis, but Z1 must not reach Z3~~ | Resolved by [ADR-0020](../../adr/0020-edge-only-redis.md) | A separate `edge-redis` on an internal `edge-data` network that only the gateway joins; no eviction, no persistence, no personal data. Checked by `verify-zones.sh` |
| 4 | Service tokens and Vault AppRoles are not wired | Phase 1 scope | Zone binding and network separation in the meantime; no service has any data to protect yet |
| 5 | Vault runs in dev mode (in memory, root token) | Development only | Root token never given to services; production Vault decided with hosting (§4.6) |
| 6 | No cooling-off before security changes merge ([ADR-0021](../../adr/0021-no-merge-wait-ssh-signed-commits.md) removed the 24-hour wait) | One developer; the wait slowed every change without adding a reviewer | Required checks, the self-review checklist and signed commits remain; add required reviews when a second reviewer joins |
| 7 | CodeQL needs the repository to be public, or GitHub Advanced Security | Licensing | Semgrep stays as the SAST gate either way |
| 8 | Swahili strings are machine-drafted and marked `needs_review` | No reviewer yet | Native-speaker review before launch (Phase 6) |
| 9 | Bundle id `com.example.FinaTrack` is a placeholder carried over from v1 | Unchanged until enrolment | Choose the real reverse-DNS id with the Apple Developer account (§19, item 1) |
