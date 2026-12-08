# GitHub settings (ADR-0017)

`ruleset-main.json` is the protection for `main`, in the format of GitHub's rulesets API. It is
applied by the repository owner (settings cannot be changed from CI) and checked daily by
`.github/workflows/branch-protection-drift.yml`.

Apply or update it (needs the GitHub CLI and admin rights):

```bash
gh api -X POST repos/WTavasi/FinaTrack/rulesets --input infra/github/ruleset-main.json
```

To update an existing ruleset, use `-X PUT repos/WTavasi/FinaTrack/rulesets/<id>`.

The drift check needs a fine-grained token with **Administration: read** on this repository,
saved as the Actions secret `RULESET_READ_TOKEN`.

When a second reviewer joins, set `required_approving_review_count` to 1 and
`require_code_owner_review` to true, and supersede ADR-0017.
