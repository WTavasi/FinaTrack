# 0021. No waiting period before merging; commits signed with SSH

- Status: accepted
- Date: 2026-12-08
- Deciders: Wyclef Tavasi
- Design document sections: §11.3
- Amends: [ADR-0017](0017-solo-developer-separation-of-duties.md) (its waiting period and its
  commit-signing method)

## Context and problem statement

ADR-0017 makes every security-sensitive pull request wait 24 hours after its last commit before
it can merge, and allows commits to be signed with either SSH or GPG.

In practice almost every pull request is security-sensitive: any change under `infra/`, to auth
or policy code, or to a file with an `ADR-` marker counts. The waiting period therefore applies to
nearly every change, and with one developer it adds a day to each fix without adding a second
reviewer. ADR-0017 also leaves the signing method open (SSH or GPG); one method should be fixed
so that set-up, verification and key rotation are documented once.

## Decision drivers

- Keep the controls that check a change independently: the required status checks.
- Keep commits attributable to the developer.
- Do not slow down every change for a check that is a self-review either way.

## Considered options

1. Remove the waiting period; keep the self-review checklist; sign commits with SSH only
2. Keep the 24-hour wait, but only for a narrower set of paths
3. Keep ADR-0017 unchanged
4. Option 1, but sign with GPG (rejected: needs GnuPG and a separate key system, its keys
   have their own expiry and revocation tooling, and it adds nothing here that SSH signing lacks)

## Decision outcome

Chosen option: **Remove the waiting period; SSH signing.**

- The 24-hour wait and its CI job (`Security-sensitive wait (ADR-0017)`) are removed, and the
  job is no longer a required status check.
- The self-review checklist in the pull request template stays for security-sensitive changes,
  without the "re-read after 24 hours" item.
- Commits are signed with an **SSH key** (Ed25519) used only for signing. Git is configured with
  `gpg.format ssh`, the public key is added to GitHub as a *signing* key so commits show as
  verified, and an `allowed_signers` file lets `git log --show-signature` verify them locally.
  The private key has a passphrase and is held in the macOS keychain. GPG is not used.
- Branch protection keeps **required signatures** on `main`. Pull requests are merged with **Squash and
  merge** in the GitHub web interface; GitHub signs the resulting commit, so it meets the rule.
- Everything else in ADR-0017 stands: protected `main`, pull requests only, all required status
  checks, CI-only deployment with manual approval, `CODEOWNERS`, and replacement by required
  reviews when a second person joins.

### Consequences

- Good: changes merge as soon as every check passes.
- Good: one signing method, set up once, using tools already on macOS (OpenSSH); no GnuPG.
- Bad: no enforced cooling-off before security changes merge. A rushed or mistaken security
  change is caught only by the automated checks and the checklist. This residual risk is
  recorded in the risk register (design document §15.3).
- Bad: a stolen GitHub session could merge a security change straight away. Signed commits and
  the required checks remain; a second reviewer is the real fix.

### Confirmation

- `infra/github/ruleset-main.json` requires signatures and no longer lists the wait job; the
  scheduled drift check compares it with the live ruleset.
- `.github/workflows/ci.yml` has no waiting job.
- [`docs/security/commit-signing.md`](../security/commit-signing.md) documents the set-up; commits
  on `main` show as verified on GitHub.

## More information

- [ADR-0017](0017-solo-developer-separation-of-duties.md), the decision this amends
- [Signing commits with SSH](../security/commit-signing.md), the set-up guide
- GitHub documentation on signing commits with SSH keys
