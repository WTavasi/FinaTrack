# 0009. All outbound calls through an allowlisted egress proxy

- Status: accepted
- Date: 2026-12-08
- Deciders: Wyclef Tavasi
- Design document sections: §4.5, §10

## Context and problem statement

FinaTrack fetches bank feeds, market prices and exchange rates, and may later receive
webhooks and logo or news URLs. Any feature that makes a server-side request to a URL
influenced by input is a Server-Side Request Forgery (SSRF) risk: it can be pointed at
internal services, Vault, Redis or a cloud metadata endpoint.

## Decision drivers

- Deny by default; allow only named, needed destinations.
- Protection must hold even if application code has a bug.
- DNS rebinding and redirects must not bypass the check.

## Considered options

1. Only the integrations zone can make outbound calls, and only through an egress proxy
   with a hostname allowlist and blocked private ranges; plus checks in code
2. Validate URLs in application code only
3. Unrestricted outbound access

## Decision outcome

Chosen option: **Egress proxy plus checks in code (defence in depth)**.

- Only `integrations` has a route out, and only to `egress-proxy`. Other containers have no
  outbound route at all.
- The proxy allows **HTTPS (443) only** to hostnames in `infra/egress/allowlist.yaml`, each
  with the connector that needs it and a reason. Everything else is refused and logged.
- The proxy resolves DNS itself and refuses any destination resolving to loopback, private
  (RFC 1918), link-local (169.254.0.0/16, including cloud metadata), carrier-grade NAT
  (100.64.0.0/10), unique local IPv6 (fc00::/7) or other reserved ranges.
- In code, connectors use a shared `SafeHttpClient` that accepts only URLs built from a
  connector's fixed base URL and typed path parameters (never a raw URL from input), disables
  automatic redirects, and sets connect, read and total timeouts.
- Any future "fetch this URL" feature (logos, news) must go through a separate allowlisted
  fetcher with content-type and size limits, and a new ADR.

### Consequences

- Good: an SSRF bug in a connector still cannot reach internal services.
- Bad: every new provider needs an allowlist change, which is intended friction.

### Confirmation

- Security tests: requests to `127.0.0.1`, `169.254.169.254`, `10.0.0.1`, `[::1]`, a host
  not on the list, a redirect to an internal address, and a hostname that resolves to a
  private address are all refused.
- CI checks that every allowlist entry names an owning connector.
