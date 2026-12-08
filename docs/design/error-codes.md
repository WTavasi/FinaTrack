# Error code catalogue

Every error response from every service has one shape
(ADR-0010):

```json
{ "error": { "code": "not_found", "message": "We couldn't find that.", "requestId": "c0f1…" } }
```

`requestId` is random per request and is never taken from the client. Details go only to
the internal log, without personal data. The app shows its own localised wording for each
code; the `message` is a safe English fallback.

The source of truth is `backend/src/common/errors/error-codes.ts`. A unit test fails if this
table and the code disagree. Add a code here and there in the same pull request.

| Code | HTTP status | Meaning |
| --- | --- | --- |
| `validation_failed` | 400 | The request failed schema validation, was malformed or had unknown fields |
| `password_not_allowed` | 400 | A new password is shorter than 12 characters, longer than 128, or on the breached-password list |
| `unauthenticated` | 401 | No valid session, signature or nonce; also every non-public route in Phase 0 |
| `forbidden` | 403 | Authenticated, but the role or an ABAC rule denies the action |
| `step_up_required` | 403 | A fresh passkey or TOTP check is needed (DESIGN.md §5.4) |
| `cooling_off` | 403 | The device is younger than 24 hours for this action (ADR-0005) |
| `not_found` | 404 | No such resource, **or it belongs to someone else** (no existence leak, DESIGN.md §6.1) |
| `payload_too_large` | 413 | The body is over the limit |
| `rate_limited` | 429 | A rate limit was hit (DESIGN.md §9.4) |
| `internal_error` | 500 | Anything unexpected. Never carries details |
| `service_unavailable` | 503 | A dependency the request needs is down; the request was denied, not half-done |
