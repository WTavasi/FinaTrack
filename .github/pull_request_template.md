## What and why

<!-- One or two sentences. -->

## Feature checklist (DESIGN.md §17)

- [ ] Threat and trust-boundary summary written (kept locally, not committed)
- [ ] Follows every ADR; `ADR-NNNN` markers at the controls
- [ ] Unit tests plus the DESIGN.md §16 security cases that apply (auth bypass, IDOR, injection, CSRF, SSRF, fail closed, logging)
- [ ] `@purpose` and `@retention` on new fields; data inventory (§8.2) updated
- [ ] Transfer register and DPIA updated if data leaves the system or new sensitive processing is added
- [ ] Tap budget, Dynamic Type, Dark Mode, VoiceOver, Reduce Motion; English and Swahili strings
- [ ] If `ios/` changed: iOS tests pass locally (Cmd + U, or `xcodebuild test`); CI does not run them
- [ ] DESIGN.md and any new ADRs updated in this pull request

## Self-review (required for security-sensitive changes, ADR-0017, ADR-0021)

- [ ] I re-read the whole diff before merging
- [ ] Errors, timeouts and nulls in auth, authorisation and policy paths deny
- [ ] No personal data, secrets, tokens or amounts in logs or error responses
- [ ] Roles, user ids and owner ids come from the database, never from the request
