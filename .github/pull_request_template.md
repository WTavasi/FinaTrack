## What and why

<!-- One or two sentences. Link the DESIGN.md section or ADR this implements. -->

## ADRs

Does this change touch a control named in an ADR? <!-- yes / no -->

<!-- If yes, name every ADR (e.g. ADR-0004) and say why its control still holds.
     CI fails if a file with ADR markers changes and its ADR is not named here. -->

## Feature checklist (DESIGN.md §17)

- [ ] Threat and trust-boundary summary in `docs/security/threat-models/<feature>.md`
- [ ] Follows every ADR; `ADR-NNNN` markers at the controls
- [ ] Unit tests plus the DESIGN.md §16 security cases that apply (auth bypass, IDOR, injection, CSRF, SSRF, fail closed, logging)
- [ ] `@purpose` and `@retention` on new fields; data inventory (§8.2) updated
- [ ] Transfer register and DPIA updated if data leaves the system or new sensitive processing is added
- [ ] Tap budget, Dynamic Type, Dark Mode, VoiceOver, Reduce Motion; English and Swahili strings
- [ ] DESIGN.md and any new ADRs updated in this pull request

## Self-review (required for security-sensitive changes, ADR-0017)

- [ ] I re-read the diff at least 24 hours after the last commit
- [ ] Errors, timeouts and nulls in auth, authorisation and policy paths deny
- [ ] No personal data, secrets, tokens or amounts in logs or error responses
- [ ] Roles, user ids and owner ids come from the database, never from the request
