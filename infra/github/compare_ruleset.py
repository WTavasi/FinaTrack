"""ADR-0017: compare the committed ruleset with the live one. Exits 1 on any difference."""
import json
import sys


def normalise(ruleset: dict) -> dict:
    rules = {}
    for rule in ruleset.get("rules", []):
        params = rule.get("parameters") or {}
        if rule["type"] == "required_status_checks":
            params = dict(params)
            params["required_status_checks"] = sorted(c["context"] for c in params.get("required_status_checks", []))
        if rule["type"] == "pull_request":
            params = {k: (sorted(v) if isinstance(v, list) else v) for k, v in params.items() if k != "automatic_copilot_code_review_enabled"}
        rules[rule["type"]] = params
    return {
        "enforcement": ruleset.get("enforcement"),
        "conditions": ruleset.get("conditions"),
        "bypass_actors": ruleset.get("bypass_actors", []),
        "rules": rules,
    }


expected, live = (normalise(json.load(open(path))) for path in sys.argv[1:3])
if expected != live:
    print("::error::Live ruleset differs from infra/github/ruleset-main.json")
    print(json.dumps({"expected": expected, "live": live}, indent=2, sort_keys=True))
    sys.exit(1)
print("Ruleset matches infra/github/ruleset-main.json")
