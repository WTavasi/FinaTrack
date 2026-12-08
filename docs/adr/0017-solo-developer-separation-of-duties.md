# 0017. Compensating controls for separation of duties with one developer

- Status: accepted; the waiting period and signing method are amended by [ADR-0021](0021-no-merge-wait-ssh-signed-commits.md)
- Date: 2026-12-08
- Deciders: Wyclef Tavasi
- Design document sections: §11.3

## Context and problem statement

Separation of duties means no single person can write, approve and deploy production code
alone. FinaTrack currently has one developer, and GitHub does not allow approving your own
pull request. True separation is impossible until a second person joins. What do we do
in the meantime?

## Decision drivers

- Keep the intent of the control: no change reaches production without independent checks.
- Be honest about the gap rather than pretend it is closed.

## Considered options

1. Compensating controls: protected `main`, pull requests only, automated gates as the
   independent check, a waiting period, signed commits, deployment only from CI with a
   manual approval step; a human reviewer as soon as one is available
2. Do nothing until there is a team
3. Use a second GitHub account to approve (rejected: it fakes the control)

## Decision outcome

Chosen option: **Compensating controls**, until a second reviewer exists.

- `main` is protected: no direct pushes, no force pushes, no deletion; linear history.
- Every change goes through a pull request whose **required status checks** all pass:
  build, unit and security tests, SAST, secret scanning, dependency and container scanning,
  SBOM generation and the ADR check ([ADR-0001](0001-record-architecture-decisions.md)).
- **Security-sensitive pull requests** (any change under `security/`, `infra/`, auth or
  policy code, or a file with an `ADR-` marker) wait **at least 24 hours** after the last
  commit before merging, and must include a completed self-review checklist.
- Commits are **signed** (SSH or GPG signing), and branch protection requires signed commits.
- **Deployment** happens only from CI, from `main`, to a GitHub Environment that requires a
  manual approval, with credentials that only the CI environment holds.
- A `CODEOWNERS` file lists security-sensitive paths, ready for a second reviewer.

When a second contributor or reviewer joins, required approving reviews (1, with
"dismiss stale approvals" and "require review from code owners") are switched on, and this
ADR is superseded.

### Consequences

- Good: no change bypasses automated security gates; risky changes get a cooling-off period.
- Bad: the human "second pair of eyes" is missing. This residual risk is recorded in the
  risk register (design document §15.3).

### Confirmation

- Branch protection settings are exported and checked into `infra/github/` and compared in
  a scheduled CI job.
