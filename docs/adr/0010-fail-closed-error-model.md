# 0010. Fail closed, with a single safe error shape

- Status: accepted
- Date: 2026-12-08
- Deciders: Wyclef Tavasi
- Design document sections: §9.3

## Context and problem statement

OWASP Top 10:2025 A10 (Mishandling of Exceptional Conditions) covers systems that "fail
open": an authorisation check that throws and is skipped, a timeout treated as success,
an error page that leaks a stack trace, or a partial result shown as if it were complete.
For a finance app, a partial balance shown as the full balance is also a correctness
problem.

## Decision drivers

- Any check that cannot complete reliably must deny.
- Errors must never expose stack traces, internal ids, queries, secrets or other users' data.
- Users must still be told something useful.

## Considered options

1. A single error model with explicit fail-closed rules, enforced by framework-level guards
2. Per-endpoint error handling

## Decision outcome

Chosen option: **One error model, enforced centrally**.

**Server rules:**

- Authentication, authorisation and policy guards return *deny* on any exception, timeout
  or missing data. There is no code path where an error leads to *allow*.
- Every external call has a timeout. A timeout, parse failure or unexpected shape from a
  provider marks that account's data as **stale** with the last good timestamp. It never
  writes partial data or zeros.
- Input is validated against a schema at the gateway and again at the owning service.
  Unknown fields are rejected, not ignored.
- A global exception filter converts everything to this shape:

```json
{ "error": { "code": "account_unavailable", "message": "We couldn't refresh this account. Your other accounts are up to date.", "requestId": "c0f1…" } }
```

  `code` comes from a fixed catalogue (`docs/design/error-codes.md`), `message` is safe for
  users, and `requestId` is a random correlation id (not a database id). Details go only to
  the internal log, with personal data removed.

**App rules:**

- If the app cannot verify a session, a policy decision or a certificate pin, it locks and
  asks the user to re-authenticate. It never continues with cached authority.
- Cached data is always shown with its "updated at" time. Stale or failed accounts are
  visibly marked and excluded from totals with a note, never silently counted.

### Consequences

- Good: errors cannot become authorisation bypasses or information leaks.
- Bad: outages are more visible to users (for example, "1 account couldn't refresh").
  This honesty is intended.

### Confirmation

- Tests inject exceptions, timeouts and nulls into each guard and assert *deny*.
- A test fails if any response body contains a stack frame, file path, SQL text or a value
  matching an internal id pattern.
- Connector tests: a malformed provider response leaves stored balances unchanged and sets
  the stale flag.
