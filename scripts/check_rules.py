"""Offline sanity checks for rules/*.json against Cloudflare plan limits (docs, 2026-12-11)."""

import json
import pathlib
import re
import sys

RANK = {"free": 0, "pro": 1, "business": 2, "enterprise": 3}
CUSTOM_MAX = {"free": 5, "pro": 20, "business": 100, "enterprise": 1000}
RL_MAX = {"free": 1, "pro": 2, "business": 5, "enterprise": 100}
# Fields usable in rate-limiting expressions, per plan.
RL_FIELDS = {
    "free": {"http.request.uri.path"},
    "pro": {
        "http.request.uri.path",
        "http.host",
        "http.request.uri",
        "http.request.full_uri",
        "http.request.uri.query",
    },
}
RL_FIELDS["business"] = RL_FIELDS["pro"] | {
    "http.request.method",
    "ip.src",
    "http.user_agent",
}
FIELD = re.compile(r"\b(http\.[a-z_.]+|ip\.src|cf\.[a-z_.]+)")


def balanced(expr):
    depth, inq, esc = 0, False, False
    for ch in expr:
        if esc:
            esc = False
            continue
        if ch == "\\":
            esc = True
            continue
        if ch == '"':
            inq = not inq
            continue
        if inq:
            continue
        depth += ch == "("
        depth -= ch == ")"
        if depth < 0:
            return False
    return depth == 0 and not inq


errors = []
for f in sorted(pathlib.Path(sys.argv[1]).glob("*.json")):
    d = json.loads(f.read_text())
    refs = [r["ref"] for k in ("custom", "ratelimit") for r in d[k]]
    if len(refs) != len(set(refs)):
        errors.append(f"{f.name}: duplicate refs")
    for kind in ("custom", "ratelimit"):
        for r in d[kind]:
            e, plan = r["expression"], r["min_plan"]
            if not balanced(e):
                errors.append(f"{f.name}:{r['ref']}: unbalanced parens/quotes")
            if " matches " in e and RANK[plan] < 2:
                errors.append(f"{f.name}:{r['ref']}: regex needs business")
            if "http.request.body" in e and RANK[plan] < 3:
                errors.append(f"{f.name}:{r['ref']}: body fields need enterprise")
            if kind == "ratelimit":
                used = {m.group(1) for m in FIELD.finditer(e)}
                allowed = RL_FIELDS.get(plan, used)
                if not used <= allowed:
                    errors.append(
                        f"{f.name}:{r['ref']}: fields {sorted(used - allowed)} not allowed on {plan}"
                    )
    for plan, rank in RANK.items():
        for kind, cap in (("custom", CUSTOM_MAX), ("ratelimit", RL_MAX)):
            n = sum(
                1
                for r in d[kind]
                if RANK[r["min_plan"]] <= rank and r.get("enabled", True)
            )
            if n > cap[plan]:
                errors.append(
                    f"{f.name}: {n} {kind} rules exceed {plan} cap {cap[plan]}"
                )
    print(f"{f.name}: ok-checked {len(refs)} rules")
print("\n".join(errors) or "no errors")
sys.exit(1 if errors else 0)
