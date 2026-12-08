# 0018. Paid Apple capabilities behind feature flags until enrolment

- Status: accepted
- Date: 2026-12-08
- Deciders: Wyclef Tavasi
- Design document sections: §5.2, §9.6, §18

## Context and problem statement

Development starts with a free Apple account. Several planned controls need capabilities
that only a paid Apple Developer Program membership provides: Associated Domains (passkeys
and universal links), Sign in with Apple, App Attest, push notifications and the NFC tag
reading entitlement. Apps signed with a free account also expire on the device after 7 days.
How do we build without these, without weakening security when they arrive?

## Decision drivers

- No control may be silently skipped; anything missing must be visible.
- The design should not change when the capabilities become available.

## Considered options

1. Build every control behind a capability flag. Where a capability is missing, use the
   stronger available alternative or keep the dependent feature disabled. Never fall back
   to something weaker than the documented minimum
2. Wait for the paid account before building security features
3. Build without these controls and add them later

## Decision outcome

Chosen option: **Capability flags, failing closed**.

| Capability | Until available | When available |
| --- | --- | --- |
| Passkeys (Associated Domains) | Password + TOTP is the only sign-in (still two factors) | Passkeys become the primary method |
| Sign in with Apple | Hidden | Offered, always followed by a second factor |
| App Attest | The server marks devices `attestation: unavailable`. Actions that require attestation in the policy table stay **disabled**; nothing treats a missing attestation as a pass | Required for new devices |
| Push notifications | Security alerts go by email | Push plus email |
| NFC (ePassport) | Tier 2 by ePassport chip is unavailable | Enabled |
| Universal links | "Open in app" uses URL schemes or the App Store page | Universal links |

The server is the source of truth for which capabilities are enabled per environment; the
app reads them as part of signed configuration. The 7-day signing expiry is only a
development inconvenience.

### Consequences

- Good: Phase 1 can be built and tested now with real two-factor sign-in.
- Bad: passkeys and attestation are tested later; their code paths need tests that run when
  the flags turn on.

### Confirmation

- Policy tests: with `appAttest = unavailable`, every action requiring attestation is denied.
- A release checklist item: all flags reviewed before a public release.
