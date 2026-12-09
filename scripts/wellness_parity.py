"""Rollout gate (spec 2026-12-07-app-wellness-cloud-design.md): cloud wellness_days vs local resolved view.

Compares every local day before the local snapshot's last sync day, field by field (numbers compared as
floats, `_src` exactly). Prints differences; exit 1 when any. Read-only."""
from __future__ import annotations

import sys
from datetime import date

import yaml

from resilio.core.applink.client import connect
from resilio.core.config import get_repo_root


def main() -> int:
    root = get_repo_root() / "data" / "wellness"
    state = yaml.safe_load((root / "sync_state.yaml").read_text(encoding="utf-8")) or {}
    cutoff = str(state.get("last_sync_at") or date.today().isoformat())[:10]
    local: dict[str, dict] = {}
    for path in sorted(root.glob("[0-9]*.yaml")):
        local.update({str(k): v for k, v in ((yaml.safe_load(path.read_text(encoding="utf-8")) or {}).get("days") or {}).items()})
    db, athlete_id = connect()
    cloud = {str(r["day"]): r for r in db.select("wellness_days", {"select": "day,vals,src", "athlete_id": f"eq.{athlete_id}"})}
    diffs = []
    for day, row in sorted(local.items()):
        if day >= cutoff:
            continue
        vals = {k: v for k, v in row.items() if not k.startswith("_")}
        c = cloud.get(day)
        if c is None:
            diffs.append(f"{day}: missing in cloud")
            continue
        if set(vals) != set(c["vals"]) or any(float(vals[k]) != float(c["vals"][k]) for k in vals):
            diffs.append(f"{day}: vals local={vals} cloud={c['vals']}")
        if (row.get("_src") or {}) != (c.get("src") or {}):
            diffs.append(f"{day}: src local={row.get('_src')} cloud={c.get('src')}")
    checked = sum(1 for d in local if d < cutoff)
    print(f"checked {checked} days before {cutoff}; {len(diffs)} difference(s)")
    for line in diffs[:50]:
        print(line)
    return 1 if diffs else 0


if __name__ == "__main__":
    sys.exit(main())
