# 0014. Money as integer minor units with ISO 4217 codes; explicit FX

- Status: accepted
- Date: 2026-12-08
- Deciders: Wyclef Tavasi
- Design document sections: §8.1, §10.4, §14

## Context and problem statement

The current app stores balances as `Double` and prints them as "Kshs 5000.0". Binary
floating point cannot represent most decimal amounts exactly, so sums drift. Users also hold
money in several currencies (KES, USD and others) and want to see everything in a display
currency they choose.

## Decision drivers

- Exact arithmetic for money.
- Every amount must say what currency it is in.
- Converted figures must be honest about the rate and its age.
- Locale-correct formatting.

## Considered options

1. Integer minor units plus an ISO 4217 code; Swift `Decimal` only for display and conversion
2. `Decimal` everywhere
3. `Double` (current)

## Decision outcome

Chosen option: **Integer minor units with a currency code**.

- **Storage:** `amount_minor BIGINT` plus `currency CHAR(3)`. KES 5,000.00 is
  `500000, "KES"`. Currencies with other minor-unit counts follow ISO 4217 (JPY has 0).
- **Types:** a `Money { minor: Int64, currency: CurrencyCode }` value type in Swift and a
  matching TypeScript type. Adding two `Money` values in different currencies is a compile
  or runtime error, never an implicit conversion.
- **Conversion:** a `convert(money, to:, rate:)` function using `Decimal` with banker's
  rounding, taking an `FxRate` that carries its source and timestamp.
- **Display currency:** each user chooses a display currency (default from their region,
  KES for Kenya) and can change it at any time in Settings. Each account keeps its native
  currency. Converted values are shown with "≈" and, on detail screens, the rate, its
  source and when it was fetched.
- **Stale rates:** a rate older than 24 hours is flagged in the UI. If no rate exists, the
  account is shown in its own currency and excluded from the converted total with a note
  ([ADR-0010](0010-fail-closed-error-model.md)).
- **Formatting:** always with the platform formatter for the user's locale and currency
  (`Decimal.FormatStyle.Currency` on iOS), for example "Ksh 5,000.00" in `en_KE` or
  "KES 5,000.00" where the symbol would be ambiguous. Never hand-built strings.
- **Sources:** a primary FX provider through the integrations worker, with the Central Bank
  of Kenya's published indicative rates as a reference for KES pairs where available.

### Consequences

- Good: totals are exact; currency mistakes are caught by the type system.
- Bad: conversion code must handle rounding explicitly.

### Confirmation

- Unit tests: 0.1 + 0.2 style cases sum exactly; cross-currency addition fails; formatting
  tests per locale; stale-rate and missing-rate behaviour.
- Lint rule: no `Double` or `Float` in any type named or containing `Money`, `Amount` or
  `Balance`.
