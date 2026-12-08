# 0015. Identity verification in tiers, with on-device document checks

- Status: accepted
- Date: 2026-12-08
- Deciders: Wyclef Tavasi
- Design document sections: §5.1, §10.6, §13

## Context and problem statement

Proof of identity is wanted, ideally by scanning a national ID with the camera and verifying
it **on the device**, without FinaTrack collecting the ID image or number. Identity matters
most for money movement ([ADR-0002](0002-product-scope-read-first-payments-isolated.md)),
for account recovery as a last resort ([ADR-0005](0005-telecom-independent-mfa.md)), and
for preventing fake sign-ups.

There is a hard limit to keep in mind: **a check that runs only on the user's phone can be
faked by someone who controls that phone** (a modified app, a hooked camera feed). The server
cannot fully trust a result it did not compute. On-device checks are therefore strong for
privacy and for honest users, but they are not proof against a determined attacker.

## Decision drivers

- Data minimisation: avoid storing ID images, numbers or biometric templates.
- Biometric data is sensitive personal data; processing it needs explicit consent and a DPIA
  (s. 31).
- Assurance must match the risk of the action it unlocks.

## Considered options

1. Tiers: Tier 1 on-device document and liveness check (privacy-first, moderate assurance);
   Tier 2 authoritative check through a licensed provider (high assurance), required only
   for money movement
2. Always use a third-party KYC provider
3. No identity verification

## Decision outcome

Chosen option: **Tiered verification**.

| Tier | How | What FinaTrack stores | Unlocks |
| --- | --- | --- | --- |
| 0 | Verified email, MFA set up | Email (encrypted) | Everything read-only: manual accounts, linking, insights |
| 1 | **On-device** ID scan, document checks, liveness and face match | A signed result only: tier, checks passed, document type and country, `ageOver18: true`, method version, time | Recovery path of last resort; higher export limits; a "Verified" badge |
| 2 | **Authoritative** check of the ID against the national register (IPRS in Kenya) through a licensed verification provider, or an ePassport chip check | Provider reference, result, time. No images | Payments (later), raised limits |

**Tier 1 pipeline (all in memory on the device, nothing written to disk or the photo library):**

1. **Capture** the ID front and back with the camera, with live guidance (fit, glare, blur).
2. **Read text** with Apple's Vision framework (on-device text and document recognition).
3. **Machine-readable zone.** Where the document has one (the Maisha Card and passports
   follow the ICAO 9303 format), parse it and validate its **check digits**, which catches
   most altered or misread documents. Cross-check MRZ fields against the printed text.
4. **Consistency:** the name matches the profile name (tolerant of order and middle names),
   age is 18 or over, the document is not expired, and the document type is supported.
5. **Liveness:** a short selfie capture using the TrueDepth camera's depth data plus a
   random prompt (turn your head, blink) to reject a printed photo or a screen.
6. **Face match:** compare the selfie with the ID portrait using an on-device Core ML
   face-embedding model. Apple's Vision framework detects faces but does not match
   identities, so this needs a separately licensed model; choosing it is an open item
   (design document §19).
7. **Result:** the app builds the result record above and signs it with the device's Secure
   Enclave key, plus an App Attest assertion once available
   ([ADR-0018](0018-apple-capabilities-feature-flags.md)). Images, text, the ID number and
   face data are zeroed and released.

Because no ID number is stored, Tier 1 cannot detect one ID being used for several accounts.
That is accepted at Tier 1; Tier 2 handles uniqueness.

**Tier 2 options:**

- **Kenya:** a licensed provider that checks against IPRS. The provider does see the ID data,
  so it is listed in the transfer register ([ADR-0013](0013-region-pinning-cross-border.md))
  and the DPIA, and the user consents explicitly.
- **Global:** reading an ePassport's chip with NFC and verifying its issuing-country
  signature (ICAO "passive authentication") gives strong proof that the data is genuine. This
  needs the NFC entitlement (paid developer account).
- **Future:** platform digital IDs (for example Apple's Wallet-based ID verification) where
  they are offered in the user's country.

**Consent and DPIA:** the scan is optional, starts from a screen that explains exactly what
is processed and that nothing leaves the phone, and needs an explicit "I agree". The DPIA
covers biometric processing even though it is transient.

### Consequences

- Good: honest users get verified with no ID data held by FinaTrack.
- Good: high-risk actions still rest on an authoritative check.
- Bad: Tier 1 can be defeated on a compromised device, so it must never unlock money movement.
- Bad: a face-matching model with suitable licensing and accuracy must be found and evaluated
  for bias across skin tones before Tier 1 ships.

### Confirmation

- Policy table (design document §6): payments require `verification_tier >= 2`.
- Tests: a Tier 1 result with a bad signature, an unknown method version or a reused nonce is
  rejected; no file is written during a scan (checked with a file-system monitor in UI tests).
