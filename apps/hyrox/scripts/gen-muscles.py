"""Regenerates src/lib/muscles.json (exercise template id -> primary muscle group) from the coach's catalog
(data/lifting/exercise_templates.yaml, gitignored). Run from the repo root: python apps/hyrox/scripts/gen-muscles.py"""
import json, pathlib, sys, yaml
root = pathlib.Path(__file__).resolve().parents[3]
data = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else root / "data"  # data/ is gitignored: pass the main checkout's data dir from a worktree
rows = yaml.safe_load((data / "lifting/exercise_templates.yaml").read_text(encoding="utf-8"))
out = {r["id"]: r["primary_muscle_group"] for r in rows if r.get("primary_muscle_group") and r["primary_muscle_group"] not in ("other", "cardio", "full_body")}
(root / "apps/hyrox/src/lib/muscles.json").write_text(json.dumps(out, separators=(",", ":"), sort_keys=True), encoding="utf-8")
print(len(out), "templates")
