# 0005. Telecom-independent MFA: passkeys and TOTP, never SMS

- Status: accepted
- Date: 2026-12-08
- Deciders: Wyclef Tavasi
- Design document sections: §5.2, §5.4, §5.5, §6

## Context and problem statement

SIM-swap fraud is a well-known route into Kenyan mobile-money and bank accounts: an
attacker takes over a phone number and receives its one-time SMS codes. If FinaTrack used
SMS for sign-in or recovery, a single compromised SIM would expose a person's entire
financial picture. Which authenticators should FinaTrack accept?

## Decision drivers

- No single point of failure outside our control (the mobile network).
- Phishing resistance where possible.
- Must work without a paid Apple Developer account during development
  ([ADR-0018](0018-apple-capabilities-feature-flags.md)).
- Account recovery must not quietly reintroduce the weak channel.

## Considered options

1. Passkeys (WebAuthn) as primary; email and password plus TOTP as fallback; never SMS
2. Email and password plus SMS one-time codes
3. Passkeys only

## Decision outcome

Chosen option: **Passkeys primary, password plus TOTP fallback, no SMS anywhere**.

| Order | Method | Strength | Notes |
| --- | --- | --- | --- |
| 1 | Passkey (WebAuthn, platform authenticator) | Phishing-resistant, device-bound user verification | Needs the Associated Domains capability; enabled when the developer account exists |
| 2 | Sign in with Apple **plus** a second factor | One factor; must be followed by passkey or TOTP | Also needs the paid account |
| 3 | Email and password (Argon2id) **plus** TOTP | Two factors | Available from day one |
| — | App lock: Face ID / Touch ID or a 6-digit app PIN | Protects an existing session on the device | Not a sign-in factor on its own |

Rules:

- **SMS and voice codes are never used** for sign-in, step-up or recovery. A phone number,
  if collected at all, is contact information only.
- TOTP follows RFC 6238 (SHA-1 for authenticator-app compatibility, 6 digits, 30 s step,
  ±1 step tolerance). A used code is rejected if replayed in the same window. The TOTP secret
  is encrypted at rest through the crypto layer ([ADR-0007](0007-crypto-agility-layer.md)).
- **Step-up** (a fresh passkey assertion or TOTP code within the last 5 minutes) is required
  to: link or unlink an account, reveal full account numbers, export data, change any
  credential or MFA setting, add a device, delete the account, and (later) make any payment.
- **New-device cooling-off:** for 24 hours after a device is added, it cannot link accounts,
  export data, change security settings, or (later) make payments. All existing devices are
  notified when a device is added. The user can cancel the new device from any older device.
- **Recovery** (all paths end in a 24-hour cooling-off and notifications to every device):
  1. a second registered device approves the new one
  2. one of ten single-use recovery codes (stored as hashes) plus the password
  3. email link plus TOTP code

  There is no recovery path that relies on SMS or on support staff resetting MFA without
  identity verification.

### Consequences

- Good: SIM swap alone cannot take over an account.
- Good: passkeys remove password phishing for most users.
- Bad: a user who loses every device, their recovery codes and their authenticator app
  cannot get back in without full identity verification. This is a deliberate trade-off,
  explained clearly during onboarding.

### Confirmation

- No SMS provider SDK or API host is in the dependency list or the egress allowlist.
- Security tests: step-up-protected actions return 403 `step_up_required` without a fresh
  factor; a device younger than 24 hours gets 403 `cooling_off` on restricted actions;
  replaying a TOTP code fails.
