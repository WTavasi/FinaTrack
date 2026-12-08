# 0011. Hash-chained, signed audit log without personal data

- Status: accepted
- Date: 2026-12-08
- Deciders: Wyclef Tavasi
- Design document sections: §12

## Context and problem statement

We must detect breaches quickly enough to notify the Data Commissioner within 72 hours
(Data Protection Act s. 43), keep records that can support an investigation (Computer
Misuse and Cybercrimes Act), and still minimise personal data. An attacker who gets into
the system will try to erase their tracks. How do we keep a trustworthy record?

## Decision drivers

- Tamper evidence: deletion or alteration must be detectable.
- No personal data or secrets in logs.
- Separation: the services that generate events cannot rewrite them.

## Considered options

1. Append-only audit store, hash chain per stream, signed checkpoints, pseudonymous ids
2. Ordinary application logs
3. A third-party managed audit service

## Decision outcome

Chosen option: **An append-only, hash-chained, signed audit log with pseudonymous ids**.

- **What is recorded:** security and data-access events: sign-in success and failure,
  MFA and step-up results, device added or removed, session revoked, account linked or
  unlinked, data exported, settings changed, policy denials, admin actions, deletion
  requests and completions, and identity verification outcomes.
- **Event shape:** event type, time, `actor` (a keyed hash of the user id through
  `keyedHash()`, not the id itself), device reference (also hashed), result, policy rule id,
  request id, coarse location (country only). **Never** names, emails, account numbers,
  amounts, tokens, passwords or codes.
- **Chain:** each event stores `prev_hash` and `hash = H(prev_hash || canonical_event)`.
- **Checkpoints:** every hour, and on demand, `audit-sink` signs the latest hash through
  `signPayload(…, "audit-checkpoint")`. Yearly checkpoints will also be signed with
  SLH-DSA once available ([ADR-0007](0007-crypto-agility-layer.md)).
- **Storage:** a separate `audit` schema where `audit_svc` holds `INSERT` only (no `UPDATE`,
  `DELETE` or `TRUNCATE`), with a copy of each checkpoint exported off the host.
- **Retention:** 7 years for security events. Because the actor is a keyed hash and the key
  is destroyed when a user is deleted ([ADR-0012](0012-data-minimisation-retention-deletion.md)),
  retained events can no longer be linked to the person.
- **Detection:** alert rules on the stream (repeated failures, impossible travel, many
  exports, admin actions outside hours) feed the breach runbook in design document §12.3.

### Consequences

- Good: alteration is detectable by re-verifying the chain against signed checkpoints.
- Good: logs remain useful without becoming a second store of personal data.
- Bad: investigating one user's events needs their keyed-hash value, which only exists
  while their account exists.

### Confirmation

- A verification job recomputes the chain hourly and alerts on any mismatch.
- Tests: `audit_svc` cannot update or delete rows; an altered row is detected; a log-scanning
  test fails if an event contains an email, phone number, token or account-number pattern.
