# 0013. Region-pinned deployment and cross-border transfer rules

- Status: accepted
- Date: 2026-12-08
- Deciders: Wyclef Tavasi
- Design document sections: §4.6, §13

## Context and problem statement

Hosting will be chosen once the app is complete. The question was raised: would hosting in
North America conflict with the Data Protection Act 2019? The app also sends data to third
parties (market-data and FX providers, Apple's push service), some of which are abroad.

*This ADR records our reading of the Act for design purposes. It is not legal advice; confirm
with a data protection professional before launch.*

## What the Act says, as we read it

- **Transfers out of Kenya are allowed, with conditions** (s. 48). The controller must be
  able to show appropriate safeguards for the data, or that the transfer is necessary for a
  listed reason (for example, to perform a contract with the data subject), or that the
  person has consented. Proof of the safeguards may need to be given to the Data Commissioner.
- **Sensitive personal data needs consent and safeguards** to go abroad (s. 49). The Act's
  definition of sensitive personal data includes "property details", which can reasonably be
  read to cover detailed financial holdings, and biometric data. FinaTrack therefore treats
  balances, holdings and transactions as sensitive.
- **In-country processing can be required** for some purposes (s. 50 and the Data Protection
  (General) Regulations 2021, regulation 26), and systems designated as Critical Information
  Infrastructure under the Computer Misuse and Cybercrimes Act can face localisation rules.
  A personal finance app is unlikely to be designated at the start, but the design should not
  rule it out.

**So: hosting in North America does not in itself breach the Act**, but it would require
explicit consent for the transfer of sensitive data, documented safeguards with the host,
a record in the DPIA, and a clear statement in the privacy notice. It also adds latency for
Kenyan users. Hosting in Kenya or nearby reduces that work.

## Decision drivers

- Keep the hosting decision open until the app is complete, without rework.
- Make every place where data leaves the region visible and deliberate.

## Decision outcome

- **Region is configuration.** One setting `DATA_REGION` (for example `ke-nairobi`,
  `za-capetown`, `us-east`) drives where the database, backups, Vault and object storage
  live. Startup fails if any data store is configured outside `DATA_REGION`.
- **Preferred order for production**, to be confirmed at launch: (1) a Kenyan data centre,
  (2) a nearby region such as South Africa, (3) elsewhere with consent and safeguards.
- **Transfer register** (`docs/compliance/transfer-register.md`): every processor or API that
  receives data, the data sent, its country, the legal basis and the safeguard. Market-data
  and FX calls send **no personal data** (only ticker symbols and currency pairs).
- **Consent screen** during onboarding lists any transfer of sensitive data abroad, with the
  countries involved, and cannot be pre-ticked.

### Consequences

- Good: moving region later is a configuration and migration task, not a redesign.
- Bad: the transfer register must be kept current with every new integration.

### Confirmation

- Startup check compares data-store endpoints with `DATA_REGION`.
- A pull request adding an egress allowlist entry must also update the transfer register
  (CI check).
