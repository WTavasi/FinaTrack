# 0012. Purpose per field, retention per table, deletion in 7 days by crypto-shredding

- Status: accepted
- Date: 2026-12-08
- Deciders: Wyclef Tavasi
- Design document sections: §8.2, §8.3, §13

## Context and problem statement

The Data Protection Act 2019 requires data minimisation and limited retention (s. 25),
privacy by default (s. 41), and erasure on request. FinaTrack's own requirement is that a
user's personal data is erased from primary databases, caches **and backups** within 7 days
of a confirmed deletion request. Backups are deliberately immutable, so deleting rows from
them is impractical.

## Decision drivers

- Collect only what a feature needs; know why every field exists.
- Retention must be automatic, not a manual clean-up.
- Deletion must reach backups without weakening backup immutability.

## Considered options

1. Data inventory with a purpose and retention for every field; automated purge jobs;
   per-user encryption keys destroyed on deletion (crypto-shredding)
2. Delete rows and wait for backups to age out
3. Restore, edit and re-create backups on each deletion

## Decision outcome

Chosen option: **Inventory, automated retention and crypto-shredding**.

**Inventory.** Every table and field is listed in the data inventory (design document §8.2)
with: purpose, lawful basis, sensitivity, retention, and whether it is encrypted. A field
with no stated purpose is not created. Prisma schema comments carry the same purpose tag
(`/// @purpose …  @retention …`) and CI fails if any model field lacks one.

**Retention.** A nightly `retention` job deletes or anonymises rows past their retention
(for example, transactions 90 days after an account is unlinked; expired sessions after 30
days; identity-verification attempt records after 30 days). Each run writes an audit event
with counts only.

**Crypto-shredding.** Each user has a data-encryption key (DEK) held in Vault Transit. All
of the user's personal and financial fields are encrypted under it through `encryptField()`
([ADR-0007](0007-crypto-agility-layer.md)), and their audit pseudonym is derived from a
per-user key too. Backups therefore contain only ciphertext.

**Deletion service** (`DeletionOrchestrator`), started after step-up confirmation:

1. Day 0: mark the account `pending_deletion`, revoke all sessions and devices, unlink all
   providers (revoking their tokens with the provider), confirm by email.
2. Day 0 to 7: a grace period in which the user can cancel from a verified device.
   Notifications are disabled; the account is read-only.
3. Day 7 at the latest: destroy the user's DEK and pseudonym key in Vault (`shredKey()`), delete
   rows in every schema, purge Redis keys, delete queued jobs, delete push tokens.
4. Once the keys are destroyed, any copy of the data in backups is unreadable. Backups
   older than 35 days are deleted on their normal schedule.
5. Write a completion audit event and send a completion email to the address held for
   that purpose, which is then deleted.

Users can also export their data (s. 26 access, and portability) in JSON and CSV after step-up.

**Defaults (s. 41).** Optional processing (analytics, insights, marketing email, lock screen
balance previews) is **off** until the user turns it on. Consent records are kept with time,
version of the notice and the setting chosen, and can be withdrawn as easily as given.

### Consequences

- Good: deletion reaches backups within 7 days without breaking backup immutability.
- Good: a stolen backup without Vault keys is useless.
- Bad: losing Vault keys means losing data; Vault itself needs a tested, separate backup
  of its own (sealed, with its own recovery procedure).

### Confirmation

- End-to-end test: create a user with data, request deletion, run the orchestrator, then
  restore the most recent backup into a scratch database and assert no field for that user
  decrypts and no plaintext personal data remains.
- CI: every Prisma field has `@purpose` and `@retention` tags.
