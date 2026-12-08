# 0004. Opaque server-side sessions bound to a device key, not JWTs

- Status: accepted
- Date: 2026-12-08
- Deciders: Wyclef Tavasi
- Design document sections: §5.3, §6, §9.5

## Context and problem statement

The framework calls for regenerating session IDs on login, deriving roles from the database
rather than from token claims, and revoking access immediately. The client is a native iOS
app, not a browser, so browser cookies are not the natural transport. A bearer token that
is stolen (from a backup, a log or a compromised device) can be replayed from anywhere.

How should the app hold and prove a session?

## Decision drivers

- Authentication before authorisation; authorisation from the database, never from claims.
- Immediate revocation (sign out a lost phone, kill all sessions on suspected compromise).
- A stolen token alone must not be enough to use the session.
- Fail closed if the session store is unavailable.

## Considered options

1. Opaque random session tokens stored server-side, plus a per-request signature from a
   device-bound key (proof of possession)
2. Signed JWT access tokens with refresh tokens
3. Opaque tokens without proof of possession

## Decision outcome

Chosen option: **Opaque server-side sessions with device proof of possession**.

How it works:

1. **Device key.** At registration each install creates a P-256 key pair in the **Secure
   Enclave** (non-exportable, usable only after first unlock on this device). The public key
   is registered with the server as part of the device record.
2. **Session token.** After successful authentication the server issues a new 256-bit random
   token (a fresh one on every login, so no session fixation is possible). The server stores
   only a keyed hash of the token, with the user, device, authentication strength
   (`aal`), `authenticated_at` time and expiry.
3. **Every request** carries the token and a signature by the device key over the method,
   path, body hash, timestamp and a nonce. The gateway rejects a request if the signature,
   timestamp window (±60 s) or nonce (single-use, held in Redis) fails.
4. **Authorisation** loads the user's role, ownership and session attributes from the
   database on every request. No permission is ever read from the token or a client header.
5. **Rotation and expiry:** idle expiry 7 days, absolute expiry 30 days, rotation on any
   change in authentication level (step-up) or role.
6. **Storage on the device:** the token is in the Keychain with
   `kSecAttrAccessibleWhenUnlockedThisDeviceOnly`, so it is excluded from backups and
   cannot be restored to another phone.

The web admin console (later) uses a server-side session cookie with `HttpOnly`, `Secure`,
`SameSite=Strict`, a `__Host-` prefix, a per-request CSRF token and `Origin` validation,
as set out in design document §9.5.

### Consequences

- Good: revocation is instant; a copied token is useless without the Secure Enclave key.
- Good: no long-lived signed tokens whose claims could be trusted by mistake.
- Bad: every request needs a session lookup (mitigated by Redis) and a signature check.
- Bad: if Redis and the database are unreachable, requests fail. This is intended (fail closed).

### Confirmation

Security tests (design document §16) must show that:

- a request with a valid token but no signature, a wrong signature, a replayed nonce or a
  stale timestamp is rejected with 401
- a role or `ownerId` supplied in a header or body is ignored
- a revoked session fails on the very next request
- a session-store outage returns 503 and never "allow"

## Pros and cons of the options

### JWT access and refresh tokens

- Good: stateless and widely documented.
- Bad: revocation needs a deny list anyway; claims invite trusting the token for
  authorisation; a stolen refresh token is a long-lived bearer credential.

### Opaque tokens without proof of possession

- Good: simpler.
- Bad: a leaked token is enough to impersonate the user until expiry.
