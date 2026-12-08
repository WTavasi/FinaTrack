# 0001. Record architecture decisions, and treat them as binding

- Status: accepted
- Date: 2026-12-08
- Deciders: Wyclef Tavasi
- Design document sections: §1, §3

## Context and problem statement

FinaTrack handles financial data, and many of its controls look unusual out of context: a
dummy password hash for unknown users, a proof-of-possession signature on every request,
an egress proxy that refuses most hosts. A future contributor or a coding assistant who
does not know why a control exists is likely to "simplify" it away. How do we keep these
decisions visible and stop them being eroded?

## Decision drivers

- Secure by design: controls must survive refactoring.
- One developer today, possibly more later; knowledge must not live only in one head.
- Coding assistants read the repository, so the reasons must be in the repository.

## Considered options

1. Architecture Decision Records in `docs/adr/`, in MADR format, declared binding
2. Comments in code only
3. A wiki outside the repository

## Decision outcome

Chosen option: **ADRs in MADR format, declared binding**, because they live next to the
code, are versioned with it, and can be linked from the code they protect.

Rules:

- Every security-critical or hard-to-reverse decision gets an ADR **before** it is built.
- Code that implements an ADR control carries a comment `// ADR-NNNN: <one line>` at the
  control, so anyone about to change it finds the reason.
- An accepted ADR is never edited to change its decision. A new ADR supersedes it.
- [`AGENTS.md`](../../AGENTS.md) at the repository root tells any coding assistant that
  ADR controls are non-negotiable.

### Consequences

- Good: decisions and their reasons are reviewable and survive turnover.
- Good: pull requests that touch a protected control are easy to spot.
- Bad: writing ADRs takes time, and they can go stale if not maintained.

### Confirmation

- The pull request template asks "Does this change touch a control named in an ADR?"
- A CI check fails if a file containing `ADR-` markers is changed without the pull request
  description mentioning that ADR number.

## More information

Template: [`template.md`](template.md). Index: [`README.md`](README.md).
