# Dependency register

DESIGN.md §11.4 and [ADR-0003](../adr/0003-technology-stack.md). Every dependency that has
**native code**, **install scripts** or **network access** at run time is listed here, with
why it is needed and how it is contained. CI (`backend/scripts/ci/dependency-register.mts`)
fails if an installed package with an install script or native code has no row below.

Install scripts are **denied by default**: pnpm runs a package's scripts only if it is set to
`true` under `allowBuilds` in `backend/pnpm-workspace.yaml`, and that needs a row here first.

A trailing `*` in a name matches the per-platform builds of the same package.

## Backend

| Package | Scope | Native / scripts | Why it is needed | Containment |
| --- | --- | --- | --- | --- |
| `@parcel/watcher*` | Dev only (Jest watch mode) | Prebuilt native binary; install script **denied** | File watching for `jest --watch` | Never in the runtime image (`pnpm prune --prod`); install script not run |
| `@unrs/resolver-binding-*` | Dev only (Jest module resolution) | Prebuilt native binary (Rust, napi-rs) | Fast module resolution in Jest | Never in the runtime image; Rust implementation |

Runtime image contents are checked by the SBOM attached to every CI build (DESIGN.md §11.2).

## iOS

No third-party packages. Apple frameworks only (DESIGN.md §9.6: no third-party analytics or
advertising SDKs).

## Infrastructure images

| Image | Pinned by | Network access | Notes |
| --- | --- | --- | --- |
| `node:26-alpine` | Digest | Through zones only | Base for every backend service; npm and corepack removed from the runtime image |
| `postgres:18-alpine` | Digest | `data` network only | |
| `redis:8-alpine` | Digest | `data` network only | ACL users per service |
| `hashicorp/vault:2.2.2` | Digest | `data` network only | Development mode locally |
| Smokescreen v1.0.1 (built from source on `golang:1-alpine`, runs on `alpine:3`) | Release tag + base digests | The only container with a route out | [ADR-0009](../adr/0009-egress-allowlist-ssrf.md) |
