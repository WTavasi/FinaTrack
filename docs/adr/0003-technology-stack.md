# 0003. SwiftUI on iOS 26, TypeScript (NestJS) backend, PostgreSQL, Redis

- Status: accepted
- Date: 2026-12-08
- Deciders: Wyclef Tavasi
- Design document sections: §4, §11

## Context and problem statement

The current app is UIKit with a storyboard and in-memory data. We need a stack for a
SwiftUI app, a backend and a database that is memory-safe, current, and realistic for one
developer to learn and maintain.

## Decision drivers

- Memory safety by design (no C/C++ in our own code; native bindings isolated).
- Current iOS standards, including post-quantum CryptoKit APIs.
- Developer familiarity (NestJS, Prisma, PostgreSQL and Redis were used in a previous project).
- Mature security libraries (WebAuthn, TOTP, Argon2id, rate limiting).

## Considered options

1. SwiftUI (iOS 26) + NestJS (TypeScript, Node.js LTS) + PostgreSQL + Redis
2. SwiftUI + Vapor (server-side Swift) + PostgreSQL
3. SwiftUI + Firebase or Supabase as the backend

## Decision outcome

Chosen option: **SwiftUI on iOS 26 + NestJS + PostgreSQL + Redis**.

| Part | Choice | Notes |
| --- | --- | --- |
| iOS app | Swift 6, SwiftUI, iOS 26 minimum | Strict concurrency checking on. Observation (`@Observable`), NavigationStack, Swift Charts, SwiftData for an encrypted local cache |
| Backend | NestJS on the current Node.js LTS, TypeScript `strict` | Modules map to trust zones (§4) |
| Database | PostgreSQL | Accessed only through Prisma's parameterised query API ([§9.1](../design/DESIGN.md)) |
| Cache, queues, sessions | Redis | Sessions, rate-limit counters, BullMQ job queues |
| Secrets and keys | HashiCorp Vault (Transit engine) in development and production | Keys never leave Vault where avoidable ([ADR-0007](0007-crypto-agility-layer.md)) |
| Containers | Docker and Docker Compose | One network per trust zone ([ADR-0008](0008-trust-zones-and-service-identity.md)) |

iOS 26 is the minimum version because it provides the Liquid Glass design language and
CryptoKit's post-quantum primitives. The cost is excluding phones that cannot run iOS 26.

Memory-safety rules:

- No C/C++ code of our own. Swift and TypeScript only.
- Native Node add-ons are avoided. Where one is unavoidable, prefer Rust-based (napi-rs) or
  WebAssembly packages, list it in the design document's dependency register (§11.4), and
  keep it out of the gateway zone.
- Platform cryptography (Apple CryptoKit, Node's OpenSSL-backed `crypto`) is acceptable: it
  is maintained by the platform vendors and is the same code that serves TLS.

### Consequences

- Good: familiar backend, strong typing on both ends, platform crypto everywhere.
- Good: Prisma's query API makes parameterised queries the default.
- Bad: two languages to maintain (Swift and TypeScript).
- Bad: iOS 26 minimum narrows the audience.

### Confirmation

- `tsconfig` has `strict: true`; the iOS target uses Swift 6 language mode.
- CI fails if a new dependency with an install script or native build step is added
  without a dependency-register entry.

## More information

Vapor remains a reasonable option for a future service if a shared Swift model layer
becomes valuable.
