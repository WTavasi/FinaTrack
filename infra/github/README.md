# GitHub settings (ADR-0017)

`ruleset-main.json` is the protection for `main`, in the format of GitHub's rulesets API. It is
applied by the repository owner (settings cannot be changed from CI). The rules are switched off
for now, and the daily drift check was removed with them (ADR-0022).

It requires three status checks, which are the job names in `.github/workflows/ci.yml`:
`Backend`, `Security scan` and `System`. Renaming a job means updating this file and the live
rules in the same change, or pull requests wait forever for a check that no longer reports.

Apply or update it (needs the GitHub CLI and admin rights):

```bash
gh api -X POST repos/WTavasi/FinaTrack/rulesets --input infra/github/ruleset-main.json
```

To update an existing ruleset, use `-X PUT repos/WTavasi/FinaTrack/rulesets/<id>`.

To check by hand that the live rules match this file:

```bash
gh api repos/WTavasi/FinaTrack/rulesets/<id> > /tmp/live.json
python3 infra/github/compare_ruleset.py infra/github/ruleset-main.json /tmp/live.json
```

When a second reviewer joins, set `required_approving_review_count` to 1 and
`require_code_owner_review` to true, and supersede ADR-0017.
