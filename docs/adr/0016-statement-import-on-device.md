# 0016. Statements are parsed on the device and never uploaded

- Status: accepted
- Date: 2026-12-08
- Deciders: Wyclef Tavasi
- Design document sections: §10.2

## Context and problem statement

M-Pesa has no API that lets a third-party app read a person's own transaction history.
The practical route is the statement the user can request from Safaricom: a
password-protected PDF. Many banks also offer PDF or CSV statements. A statement contains
far more than FinaTrack needs (the full names and phone numbers of everyone the user paid or
received money from), and parsing complex files is a classic attack surface.

## Decision drivers

- Data minimisation: third parties' names and numbers should not reach our servers.
- Parser risk should be contained.
- The statement password must never leave the device.

## Considered options

1. Parse on the device, upload only minimised, normalised transactions
2. Upload the file and parse it on the server
3. Ask users to type transactions manually

## Decision outcome

Chosen option: **Parse on the device**.

- The user picks the file through the system document picker (or the share sheet from Mail).
  The app opens it with PDFKit using the password the user types. The password is held in
  memory only.
- A parser for each supported statement format (a versioned `StatementParser`) extracts:
  date and time, amount, direction, balance after, a category hint, and a **counterparty
  label reduced to what the user needs** (for example a business name or "Person ••• 678";
  phone numbers are masked to the last three digits and individuals' full names are
  dropped unless the user chooses to keep them).
- Parsing runs with limits: maximum file size, page count and parse time. Any failure or
  unknown layout stops the import with a clear message and imports **nothing**
  ([ADR-0010](0010-fail-closed-error-model.md)).
- The user reviews a summary (count, date range, totals) before anything is uploaded.
- Only the normalised transactions are uploaded, as one idempotent batch. The original
  file is never copied into the app's storage, and the import record keeps only a hash of
  the file to prevent duplicates.

### Consequences

- Good: FinaTrack's servers never hold the statement or its password.
- Good: a parser bug affects one user's own device rather than a shared server.
- Bad: parsers live in the app, so a statement format change needs an app update.

### Confirmation

- Parser tests with fixture statements (synthetic, never real customer data), malformed
  files, oversized files and wrong passwords.
- A UI test asserts no file is written to the app container during import.
