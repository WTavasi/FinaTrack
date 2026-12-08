# 0019. Any AI assistant sits behind a deterministic Policy Gateway

- Status: proposed (feature deferred; this records the constraints in advance)
- Date: 2026-12-08
- Deciders: Wyclef Tavasi
- Design document sections: §3, §19

## Context and problem statement

An AI assistant ("How much did I spend on transport last month?", "Summarise my
portfolio") is not planned for now, but is a likely future idea. Language models can be
manipulated through their inputs (prompt injection), including through data they read,
such as transaction descriptions, statements or news. If the design is settled now, the
feature cannot be added later in an unsafe shape.

## Decision outcome (to be accepted when the feature is built)

- **Assume the model will be fooled.** No security decision is made by the model or in a
  prompt.
- **Authorise first, then retrieve.** Application code selects only data the user is allowed
  to see, through the normal policy checks, before anything reaches the model. The model
  never gets database access or broad credentials.
- **Untrusted input.** Transaction descriptions, statements, documents and market news are
  marked as untrusted data in prompts and are never followed as instructions.
- **No secrets in prompts.** No keys, tokens, account numbers or credentials.
- **Policy Gateway.** Any tool the assistant can call goes through deterministic code that
  validates arguments against allowlists and schemas, enforces rate and value limits, uses
  narrowly scoped, short-lived tokens, and writes every call to the audit log
  ([ADR-0011](0011-tamper-evident-audit-log.md)).
- **Rule of Two.** A single assistant session never combines all three of: untrusted input,
  access to private data, and the ability to take an external or irreversible action.
- **Human in the loop.** Any outbound or irreversible action (sending money, sharing data,
  linking accounts) requires the user's explicit confirmation in the app's own UI, with
  step-up authentication, never the model's word.
- **Privacy.** A model provider that receives user data goes in the transfer register and the
  DPIA; automated decisions with significant effects get a human-review route (s. 35).
  An on-device model is preferred where it is good enough.
- **Regulation.** Anything that amounts to investment advice may need Capital Markets
  Authority licensing; the assistant explains and summarises, and does not recommend trades.

### Confirmation (when built)

Red-team tests with injected instructions in transaction descriptions and documents; tests
that the gateway rejects out-of-scope tool calls; tests that no response includes data from
another user.
