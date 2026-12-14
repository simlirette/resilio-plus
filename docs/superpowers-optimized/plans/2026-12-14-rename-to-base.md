# Rename the project to BASE Implementation Plan

> **ON HOLD (athlete, 2026-12-14): not worth it for now. Do not start without a new request.** Only the iPhone app is called BASE.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-optimized:executing-plans (recommended here: the tasks are sequential) or superpowers-optimized:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The project is called BASE everywhere the athlete or the coach sees it, the command is `base`, and the repo and folder are `base-project`.

**Architecture:** Three parts, each working on its own. A: one pull request (second command name, live coach docs and messages). B: GitHub repo rename. C: local folder rename, done by the athlete with Claude closed. The Python package stays `resilio`, and the `resilio` command keeps working for good.

**Tech Stack:** Poetry entry points, Typer, pytest, GitHub CLI, PowerShell 5.1, pnpm, Docker Compose.

**Assumptions:**
- Both commands run the same app (`resilio.cli:app`). Will NOT work if a machine-wide `base` program comes first on PATH; none exists today.
- `poetry install` is run after Part A; before that, `base` does not exist and the docs would name a missing command.
- Vercel follows the GitHub repo by its id, not its name. Task 6 checks this with a real build before Part C.
- Nothing is running from the folder during Part C. Windows refuses the rename otherwise.

**Checked while planning (2026-12-14):** the conversion script of Task 2 was run on the real tree and then reverted: 1644 tests of `tests/unit` + `tests/integration` passed, 9 skipped. `simlirette/base-project` and `C:\Users\simon\base-project` are both free.

---

## Left out, on purpose

| What | Why |
|---|---|
| Python package `resilio/`, `from resilio ...` (182 files), `RESILIO_*` variables, `@resilio/*` npm names | Never visible; large change with no benefit. `apps/hyrox/vercel.json` builds by the npm name. |
| Google calendar "Resilio Training", `apps/site` (home + privacy page), Google consent screen | They name each other and Google checks the app name. Change the three together in a separate plan. The code finds the calendar by name, so changing only the code would create a second calendar. |
| Hevy folder "Resilio" and routine titles | They must match what is stored in Hevy. Hevy is off. |
| `backend/`, `apps/web`, `apps/mobile`, `apps/desktop` | Frozen or unused. |
| `apps/hyrox` code names, web address, phone storage keys | A new address or key means signing in again and can lose unsynced logs. |
| Old plans, specs, audits, session reports, `session-log.md` | History. |
| Other folders: `C:\resilio-plus`, `~/resilio-app`, `~/resilio-plus-backups`, ... | Not this repo. |

---

# Part A: one pull request

### Task 1: `base` command + automation permissions

The Sunday automation refuses commands by exact text (`poetry run resilio lift push`, `approvals approve-week`, ...). A second command name must get the same refusals in the same commit, or it would be a way around them.

**Files:**
- Modify: `pyproject.toml` (`[project.scripts]`)
- Modify: `scripts/automation/claude_settings.json`
- Test: `tests/unit/test_base_command.py`

**Does NOT cover:** new permissions. Each `base` rule is a copy of an existing `resilio` rule.

- [ ] **Step 1: Write the failing test** — `tests/unit/test_base_command.py`:

```python
"""`base` is the project's command; `resilio` stays as the old name of the same app."""

import json
import tomllib
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]


def test_base_and_resilio_run_the_same_app():
    scripts = tomllib.loads((REPO / "pyproject.toml").read_text(encoding="utf-8"))["project"]["scripts"]
    assert scripts["base"] == scripts["resilio"] == "resilio.cli:app"


@pytest.mark.parametrize("kind", ["allow", "deny"])
def test_automation_rules_exist_for_both_names(kind):
    settings = json.loads((REPO / "scripts/automation/claude_settings.json").read_text(encoding="utf-8"))
    rules = settings["permissions"][kind]
    old = {r.replace("poetry run resilio ", "") for r in rules if "poetry run resilio " in r}
    new = {r.replace("poetry run base ", "") for r in rules if "poetry run base " in r}
    assert old and old == new
```

- [ ] **Step 2: Run** `poetry run pytest -q tests/unit/test_base_command.py` — Expected: 3 FAILED (`KeyError: 'base'`, then the two rule sets differ).

- [ ] **Step 3: Implement.** In `pyproject.toml`, above the `resilio = ...` line:

```toml
base = "resilio.cli:app"
```

Then copy the rules:

```bash
poetry run python - <<'PY'
import json
p = "scripts/automation/claude_settings.json"
d = json.load(open(p, encoding="utf-8"))
for kind in ("allow", "deny"):
    out = []
    for rule in d["permissions"][kind]:
        out.append(rule)
        if "poetry run resilio " in rule:
            out.append(rule.replace("poetry run resilio ", "poetry run base "))
    d["permissions"][kind] = out
with open(p, "w", encoding="utf-8", newline="\n") as f:
    f.write(json.dumps(d, indent=2, ensure_ascii=False) + "\n")
PY
poetry install
```

- [ ] **Step 4: Run** `poetry run pytest -q tests/unit/test_base_command.py tests/unit/test_weekly_automation.py` — Expected: PASS. `poetry run base dates today` and `poetry run resilio dates today` — Expected: the same JSON.

- [ ] **Step 5: Commit**

```bash
git add pyproject.toml scripts/automation/claude_settings.json tests/unit/test_base_command.py
git commit -m "feat(cli): base command (resilio stays as the old name)"
```

`poetry.lock` must not change. If it does, stop and look.

### Task 2: live docs, skills and messages say BASE

**Files:**
- Modify (script, about 190 files): `CLAUDE.md`, `AGENTS.md`, `README.md`, `docs/coaching/`, `.claude/skills/`, `.claude/agents/`, `.agents/skills/`, `scripts/automation/`, `templates/`, command names in `resilio/**` messages and `tests/**`

**Does NOT cover:** bare mentions such as `command -v resilio` or `RESILIO_CMD="resilio"` in the setup skill. They still work.

- [ ] **Step 1: Save the script** in the session scratchpad (not in the repo) as `rename_to_base.py`:

```python
"""One-off: live coach files say BASE / `base <command>`. Dry run by default; --write applies.

Left alone: the Python package (`resilio/`, `from resilio`), Hevy and Google Calendar names, history.
"""
import re
import subprocess
import sys

from resilio.cli import app

sys.stdout.reconfigure(encoding="utf-8")
LIVE = ["CLAUDE.md", "AGENTS.md", "README.md", "docs/coaching", ".claude/skills", ".claude/agents",
        ".agents/skills", "scripts/automation", "templates", "resilio", "tests"]
SKIP = ("docs/coaching/methodology_expert_feedback/", "resilio/dashboard/static/", "scripts/automation/claude_settings.json")
BRAND = ("CLAUDE.md", "AGENTS.md", "README.md", "docs/coaching/", ".claude/", ".agents/", "scripts/automation/",
         "templates/", "resilio/cli/__init__.py")
COMMANDS = sorted({c.name for c in app.registered_commands if c.name} | {g.name for g in app.registered_groups if g.name})

command = re.compile(r"(?<![\w./@-])resilio(?=(?: +(?:" + "|".join(COMMANDS) + r")\b| --help| \.\.\.|`))")
script_path = re.compile(r"(?<=Scripts/)resilio\b")
# Names inside Hevy ("Resilio" folder, Resilio · Upper A) and Google ("Resilio Training") must keep matching them.
brand = re.compile(r'(?:[Tt]he (?=Resilio (?:stores|on)\b))?Resilio(?: Plus|\+|-plus)?(?!"? folder| ·|"\)|-Sync| Training)(?![\w])')

total = changed = 0
for path in subprocess.run(["git", "ls-files", *LIVE], capture_output=True, text=True, check=True).stdout.splitlines():
    if path.startswith(SKIP) or not path.endswith((".md", ".py", ".json", ".ps1", ".yaml", ".toml")):
        continue
    with open(path, encoding="utf-8", newline="") as f:
        old = f.read()
    new, n1 = command.subn("base", old)
    new, n2 = script_path.subn("base", new)
    n3 = 0
    if path.startswith(BRAND):
        new, n3 = brand.subn("BASE", new)
    if new != old:
        changed += 1
        total += n1 + n2 + n3
        if "--write" in sys.argv:
            with open(path, "w", encoding="utf-8", newline="") as f:
                f.write(new)
        elif "--show" in sys.argv:
            for a, b in zip(old.splitlines(), new.splitlines()):
                if a != b and (brand.search(a) or script_path.search(a)):
                    print(f"{path}: {b.strip()[:150]}")
print(f"{len(COMMANDS)} commands; {total} replacements in {changed} files" + ("" if "--write" in sys.argv else " (dry run)"))
```

- [ ] **Step 2: Dry run** `poetry run python <scratchpad>/rename_to_base.py --show` — Expected: about 2170 replacements in about 190 files. No printed line may name a Hevy folder, a Hevy routine or "Resilio Training".

- [ ] **Step 3: Apply** with `--write`, then in `CLAUDE.md` and `AGENTS.md`, under "CLI Essentials", after the "Command runner rule" block, add:

```markdown
> `base` is the command; `resilio` is its old name and runs the same program. The Python package is still `resilio/`.
```

- [ ] **Step 4: Run** `poetry run pytest -q tests/unit tests/integration` — Expected: all pass (1647 passed, 9 skipped with Task 1's tests).

- [ ] **Step 5: Commit**

```bash
git add -u
git commit -m "docs: the project is BASE and the command is base in all live coach files"
```

### Task 3: dashboard title, README, database name in Docker

Docker names the database volume after the folder. Without the pinned name, Part C would start an empty database (the old one would still exist, unused).

**Files:**
- Modify: `apps/dashboard/index.html:7`, `apps/dashboard/src/App.tsx:27`, `resilio/dashboard/static/` (built), `docker-compose.yml:1`, `package.json:2`, `README.md`

- [ ] **Step 1: Edit**

```bash
sed -i 's#<title>Resilio+</title>#<title>BASE</title>#' apps/dashboard/index.html
sed -i 's#<div className="brand">Resilio+</div>#<div className="brand">BASE</div>#' apps/dashboard/src/App.tsx
sed -i 's#"name": "resilio-plus-monorepo"#"name": "base-project"#' package.json
sed -i 's#git clone <repo-url> resilio-plus \&\& cd resilio-plus#git clone <repo-url> base-project \&\& cd base-project#' README.md
sed -i '1i # Pinned: Docker names the volumes after it. Changing it hides the existing database.\nname: resilio-plus\n' docker-compose.yml
cd apps/dashboard && npx vite build && cd ../..
```

- [ ] **Step 2: Verify**

```bash
docker compose config --volumes && docker compose config | grep -E '^name:'
grep -rn "Resilio+" apps/dashboard/index.html apps/dashboard/src resilio/dashboard/static
poetry run pytest -q tests/unit -k dashboard
```

Expected: `name: resilio-plus`; no "Resilio+" left; tests pass.

- [ ] **Step 3: Commit**

```bash
git add apps/dashboard resilio/dashboard/static docker-compose.yml package.json README.md
git commit -m "chore: dashboard and README say BASE; pin the Docker project name"
```

### Task 4: permissions on this PC, then the pull request

- [ ] **Step 1 🧑 (OK needed: it edits the athlete's own permission file):** in `.claude/settings.local.json` (not in git), copy each `resilio` rule to a `base` rule, refusals included, so the coach does not ask again for every command:

```bash
cp .claude/settings.local.json .claude/settings.local.json.bak
poetry run python - <<'PY'
import json, re
p = ".claude/settings.local.json"
d = json.load(open(p, encoding="utf-8"))
for kind, rules in d.get("permissions", {}).items():
    if isinstance(rules, list):
        twins = [re.sub(r"(?<![\w./\\-])resilio (?=[a-z-])", "base ", r) for r in rules]
        d["permissions"][kind] = rules + [t for t in dict.fromkeys(twins) if t not in rules]
with open(p, "w", encoding="utf-8", newline="\n") as f:
    f.write(json.dumps(d, indent=2, ensure_ascii=False) + "\n")
PY
```

- [ ] **Step 2: Full check** `poetry run pytest -q` — Expected: no failure that `main` does not also have.
- [ ] **Step 3: Automation dry run** `.\scripts\automation\weekly_adjust.ps1 -DryRun` — Expected: a `YYYY-MM-DD.dry-run.md` report, and no refused `base` command in `data/plans/auto_runs/logs/`. A dry run pushes a preview of the week to the app: do it only with the athlete's OK.
- [ ] **Step 4 🧑:** push, open the pull request, merge on the athlete's word.

**Rollback:** revert the merge commit, then `poetry install`.

---

# Part B: GitHub

### Task 5 🧑: rename the repo

- [ ] **Step 1:** check that no pull request is open: `gh pr list`.
- [ ] **Step 2 (athlete's OK):**

```bash
gh repo rename base-project --yes
git remote set-url origin https://github.com/simlirette/base-project.git
git fetch origin && git remote -v
```

Expected: both lines show `base-project`. Old links redirect as long as no new repo takes the name `resilio-plus`.

### Task 6: check that Vercel still deploys

- [ ] **Step 1:** push a small docs branch (tick this plan's boxes) and open its pull request.
- [ ] **Step 2:** `gh pr view --json statusCheckRollup` — Expected: the Vercel check turns `SUCCESS`. If no check appears in 5 minutes: Vercel → project hyrox → Settings → Git → reconnect `base-project`.

**Rollback:** `gh repo rename resilio-plus --yes`, then set the remote back.

---

# Part C: the folder (the athlete, about 15 minutes)

### Task 7: prepare (Claude, in the last session in the old folder)

- [ ] **Step 1:** `git status --short` — only the known untracked folders; everything else committed and pushed.
- [ ] **Step 2:** stop what uses the folder. Data is kept.

```bash
(cd apps/hyrox && pnpm dlx supabase stop)
docker compose stop
```

- [ ] **Step 3:** save the script of Task 8 as `C:\Users\simon\rename-to-base.ps1`.

### Task 8 🧑: rename

- [ ] **Step 1:** close every Claude Code and Codex session, editor and terminal opened in the folder.
- [ ] **Step 2:** open a new PowerShell window and run `powershell -ExecutionPolicy Bypass -File C:\Users\simon\rename-to-base.ps1`:

```powershell
$ErrorActionPreference = "Stop"
Set-Location $env:USERPROFILE
$old = "$env:USERPROFILE\resilio-plus"; $new = "$env:USERPROFILE\base-project"
$claude = "$env:USERPROFILE\.claude\projects"
if (Test-Path $new) { throw "$new already exists. Nothing changed." }

Rename-Item $old "base-project"          # fails, changing nothing, if a program still uses the folder

# Claude keeps memory and past sessions per folder path. Copied, so the old one stays as a backup.
if (-not (Test-Path "$claude\C--Users-simon-base-project")) {
    Copy-Item "$claude\C--Users-simon-resilio-plus" "$claude\C--Users-simon-base-project" -Recurse
}

Set-Location $new
poetry install                            # Poetry ties its environment to the path: this makes a new one
if ($LASTEXITCODE -ne 0) { throw "poetry install failed" }
# pnpm's links hold the old full path, so they are rebuilt. rmdir does not follow links.
Get-ChildItem . -Directory -Filter node_modules | ForEach-Object { cmd /c rmdir /s /q $_.FullName }
Get-ChildItem apps, packages -Directory | ForEach-Object {
    $m = Join-Path $_.FullName "node_modules"
    if (Test-Path $m) { cmd /c rmdir /s /q $m }
}
pnpm install --frozen-lockfile
if ($LASTEXITCODE -ne 0) { throw "pnpm install failed" }
poetry run base dates today
Write-Host "Done. Open Claude Code in $new"
```

**Rollback:** `Rename-Item C:\Users\simon\base-project resilio-plus`, then `poetry install` and `pnpm install` there.

### Task 9: verify (Claude, first session in `base-project`)

- [ ] **Step 1:** the coach: `poetry run base auth status`, `poetry run base status`, `poetry run base week` — Expected: `ok: true`, same plan and data as before.
- [ ] **Step 2:** tests: `poetry run pytest -q tests/unit tests/integration`, then `cd apps/hyrox && npm test && npm run build` — Expected: all pass.
- [ ] **Step 3:** databases: `docker compose up -d db`, then `docker inspect resilio-plus-db-1` shows the volume `resilio-plus_postgres_data`. `pnpm dlx supabase start` in `apps/hyrox` starts with the local test data.
- [ ] **Step 4:** Claude's memory: the project memory index loads at session start. Update the paths in the memory files that name `resilio-plus`.
- [ ] **Step 5:** live docs that name the folder: `git grep -n "resilio-plus" -- CLAUDE.md AGENTS.md README.md docs/coaching .claude .agents`. Fix paths only.
- [ ] **Step 6:** after two weeks without trouble: delete `C:\Users\simon\rename-to-base.ps1`, the old Poetry environment (`resilio-xN2RUnV3-py3.13`) and the old Claude folder, with the athlete's OK.

---

## Related, not part of this plan

The Sunday automation has no scheduled task on this PC (2026-12-14). `register_task.ps1` stores the folder's full path, so register it after Part C, from `base-project`.

## Done when

- `base` works, `resilio` still works, and the automation refuses the same actions under both names.
- CLAUDE.md, the skills, the coach docs and the dashboard say BASE.
- The repo is `simlirette/base-project`, Vercel builds from it, and the folder is `C:\Users\simon\base-project`.
- The iPhone app is unchanged.
