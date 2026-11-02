# Personal Dashboard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-optimized:subagent-driven-development (recommended) or superpowers-optimized:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship a local read-only training dashboard on real data and two public pages that unblock Google OAuth publication.

**Architecture:** The CLI keeps syncing into `data/`. A new `resilio/dashboard/` package turns those files into page data and serves it with FastAPI on `127.0.0.1`. A React app in `apps/dashboard/` renders it. `apps/site/` is a separate static site with no data.

**Tech Stack:** Python 3.13, FastAPI, uvicorn, PyYAML, requests, pytest; Vite, React 19, TypeScript, recharts; Vercel for the public pages.

**Spec:** `docs/superpowers-optimized/specs/2026-11-02-personal-dashboard-design.md`

**Visual reference:** `.superpowers/dashboard-mockups-2026-11-02/` in the main checkout. These files contain real health data. Never copy them into the worktree, into git, or into any hosted page.

**Assumptions:**
- Assumes the race history in `profile.personal_bests` is the source for the 10K estimate. Will NOT pick up a race or test slower than an existing best, because the coach does not store those yet.
- Assumes one activity per sport per day when matching sessions. Will NOT match two planned runs to the right activities by time of day.
- Assumes `data/` layout as of 2 November 2026. Will NOT work if a plan has no `weeks` key.
- Assumes the worktree has no `data/`. Real-data checks run with the main checkout as the current directory and `PYTHONPATH` pointing at the worktree.
- Assumes Google accepts a `*.vercel.app` domain. If not, the fallback in Task 3 applies.

---

## Working rules

- Work only in `C:\Users\simon\resilio-plus\.worktrees\personal-dashboard` on branch `feat/personal-dashboard`.
- This is development work, so follow `backend/CLAUDE.md`, not the coach persona in the root `CLAUDE.md`.
- Tests never touch real data: they `chdir` to `tmp_path` with a `.git` marker. Do not use `freeze_time`.
- Never print secrets. Never push to Hevy. Use `127.0.0.1`, never `localhost`.
- Never write real training values in files that git tracks. Fixtures use the synthetic data below.

## Order

The spec lists the wellness sync after the UI. This plan builds it first (Task 10), because Progress and Sources read `data/wellness/` and Task 15 onward checks real data. The public pages still come first, so Google can be unblocked on its own.

## File map

| Path | Responsibility |
|---|---|
| `.gitignore` | Private data and build output |
| `apps/site/` | Public Home and Privacy pages |
| `resilio/dashboard/scores.py` | Score and ring rules |
| `resilio/dashboard/loaders.py` | Read `data/` files |
| `resilio/dashboard/sessions.py` | Match plan sessions to activities |
| `resilio/dashboard/read_model.py` | Data for each page |
| `resilio/dashboard/sync.py` | Sync run with lock |
| `resilio/dashboard/server.py` | API and security |
| `resilio/cli/commands/dashboard.py` | `resilio dashboard serve` |
| `resilio/core/intervals.py` | Read-only wellness client and store |
| `resilio/cli/commands/wellness.py` | `resilio wellness sync` |
| `apps/dashboard/` | React UI |
| `tests/unit/dashboard_helpers.py` | Synthetic fixture data |
| `tests/unit/test_dashboard_*.py`, `test_site_pages.py`, `test_intervals.py` | Tests |

---

### Task 0: Prepare the worktree

**Files:** none

**Security flag:** `none`

- [ ] **Step 1: Install Python dependencies on Python 3.13**

Run:
```bash
poetry env use 3.13
poetry install
poetry run python -c "import fastapi, uvicorn, yaml, requests; print('ok')"
```
Expected: prints `ok`.

- [ ] **Step 2: Confirm a baseline test passes**

Run: `poetry run pytest tests/unit/test_lifting_api.py -q`
Expected: all pass.

---

### Task 1: Protect private data

**Files:**
- Modify: `.gitignore`
- Test: `tests/unit/test_site_pages.py`

**Security flag:** `security`

**Does NOT cover:** removing data already in git history. `telegram_history/` was never committed, and `git ls-files telegram_history` must stay empty.

- [ ] **Step 1: Write failing test**

```python
"""Private data stays out of git, and public pages stay free of private data."""
from __future__ import annotations

import re
import subprocess
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
SITE = REPO_ROOT / "apps" / "site"


@pytest.mark.parametrize(
    "path",
    [
        "data/wellness/2030-01.yaml",
        "data/state/dashboard_sync.json",
        "telegram_history/result.json",
        "resilio/dashboard/static/index.html",
    ],
)
def test_private_paths_are_ignored(path):
    result = subprocess.run(
        ["git", "check-ignore", "-q", path], cwd=REPO_ROOT, check=False
    )
    assert result.returncode == 0, f"{path} is not ignored"
```

- [ ] **Step 2: Run test to verify it fails**

Run: `poetry run pytest tests/unit/test_site_pages.py -q`
Expected: FAIL for `data/wellness/2030-01.yaml`, `telegram_history/result.json`, and `resilio/dashboard/static/index.html`.

- [ ] **Step 3: Add ignore rules at the end of `.gitignore`**

```gitignore

# Personal dashboard: private data and build output
data/wellness/
telegram_history/
resilio/dashboard/static/
apps/dashboard/dist/
apps/site/.vercel/
```

- [ ] **Step 4: Run test to verify it passes**

Run: `poetry run pytest tests/unit/test_site_pages.py -q`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add .gitignore tests/unit/test_site_pages.py
git commit -m "chore(dashboard): ignore private wellness and chat data"
```

---

### Task 2: Public Home and Privacy pages

**Files:**
- Create: `apps/site/index.html`, `apps/site/privacy/index.html`, `apps/site/vercel.json`
- Test: `tests/unit/test_site_pages.py`

**Security flag:** `security`

**Does NOT cover:** the final contact address and app name. `[contact address]` remains until the athlete provides it in Task 3.

- [ ] **Step 1: Append failing tests to `tests/unit/test_site_pages.py`**

```python
def _pages() -> dict[str, str]:
    return {
        "home": (SITE / "index.html").read_text(encoding="utf-8"),
        "privacy": (SITE / "privacy" / "index.html").read_text(encoding="utf-8"),
    }


def test_home_meets_google_homepage_rules():
    home = _pages()["home"]
    assert "<h1>Resilio Plus</h1>" in home
    assert "Google Calendar" in home
    assert 'href="/privacy"' in home


def test_privacy_covers_required_topics():
    privacy = _pages()["privacy"]
    for phrase in (
        "auth/calendar",
        "auth/calendar.app.created",
        "How it uses that data",
        "How it stores that data",
        "How it shares that data",
        "Limited Use",
        "api-services-user-data-policy",
        "myaccount.google.com/permissions",
    ):
        assert phrase in privacy, phrase


@pytest.mark.parametrize("name", ["home", "privacy"])
def test_pages_load_nothing_external_and_show_no_private_data(name):
    html = _pages()[name]
    assert not re.search(r"<script|<link[^>]+stylesheet|<img|@import", html)
    assert "data/" not in html
    assert not re.search(r"\b(CTL|ATL|TSB|VDOT|bpm)\b", html)


def test_site_folder_holds_only_public_files():
    found = {
        p.relative_to(SITE).as_posix()
        for p in SITE.rglob("*")
        if p.is_file() and ".vercel" not in p.parts
    }
    assert found == {"index.html", "privacy/index.html", "vercel.json"}
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `poetry run pytest tests/unit/test_site_pages.py -q`
Expected: FAIL with `FileNotFoundError` for `apps/site/index.html`.

- [ ] **Step 3: Create `apps/site/vercel.json`**

```json
{
  "cleanUrls": true,
  "trailingSlash": false
}
```

- [ ] **Step 4: Create `apps/site/index.html`**

```html
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Resilio Plus</title>
<meta name="description" content="Resilio Plus is a personal training system that plans running and lifting and adds training sessions to Google Calendar.">
<style>
:root{--t:#111;--t2:#6b6b6b;--line:#e6e6e6}
*{box-sizing:border-box}body{margin:0;background:#fff;color:var(--t);font:17px/1.6 "Segoe UI",system-ui,-apple-system,sans-serif}
.page{max-width:680px;margin:0 auto;padding:0 24px 40px}
header{display:flex;justify-content:space-between;align-items:center;padding:18px 0;border-bottom:1px solid var(--line);font-size:15px}.brand{font-weight:600}header a{color:var(--t2);text-decoration:none}
h1{font-size:34px;line-height:1.2;font-weight:600;margin:48px 0 12px}.lead{font-size:19px;color:#333;margin:0 0 40px}
h2{font-size:18px;font-weight:600;margin:32px 0 8px}p{margin:0 0 12px}ul{margin:0 0 12px;padding-left:20px}li{margin-bottom:6px}a{color:var(--t)}
footer{margin-top:48px;padding-top:14px;border-top:1px solid var(--line);color:var(--t2);font-size:14px;display:flex;justify-content:space-between;gap:16px}footer a{color:inherit}
</style>
</head>
<body><div class="page">
<header><div class="brand">Resilio Plus</div><a href="/privacy">Privacy policy</a></header>
<h1>Resilio Plus</h1>
<p class="lead">A personal training system that plans running and lifting from training data, and adds the planned sessions to Google Calendar.</p>
<h2>What it does</h2>
<ul><li>Builds and adjusts a weekly running and lifting plan.</li><li>Adds each planned session to a dedicated Google Calendar.</li><li>Shows training load, plan, and progress on a private dashboard.</li></ul>
<h2>How it uses Google Calendar</h2>
<p>When connected, Resilio Plus creates a calendar for training and adds, updates, and removes its own training events there. It looks up calendar names only to find that calendar, and it does not read or change events it did not create.</p>
<p>Google data is never sold, used for advertising, or shared. Details are in the <a href="/privacy">privacy policy</a>.</p>
<h2>Who it is for</h2>
<p>Resilio Plus is a personal project used by its developer. There is no public sign-up, and training data is stored on the developer's own computer.</p>
<h2>Contact</h2>
<p>Simon, [contact address]</p>
<footer><span>Resilio Plus</span><a href="/privacy">Privacy policy</a></footer>
</div></body>
</html>
```

- [ ] **Step 5: Create `apps/site/privacy/index.html`**

```html
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Privacy policy · Resilio Plus</title>
<style>
:root{--t:#111;--t2:#6b6b6b;--line:#e6e6e6}
*{box-sizing:border-box}body{margin:0;background:#fff;color:var(--t);font:17px/1.6 "Segoe UI",system-ui,-apple-system,sans-serif}
.page{max-width:680px;margin:0 auto;padding:0 24px 40px}
header{display:flex;justify-content:space-between;align-items:center;padding:18px 0;border-bottom:1px solid var(--line);font-size:15px}.brand{font-weight:600;color:var(--t);text-decoration:none}header a.h{color:var(--t2);text-decoration:none}
h1{font-size:34px;line-height:1.2;font-weight:600;margin:48px 0 4px}.up{color:var(--t2);margin:0 0 32px}
h2{font-size:18px;font-weight:600;margin:32px 0 8px}p{margin:0 0 12px}ul{margin:0 0 12px;padding-left:20px}li{margin-bottom:6px}a{color:var(--t)}code{font:15px Consolas,"Cascadia Mono",monospace;word-break:break-all}
footer{margin-top:48px;padding-top:14px;border-top:1px solid var(--line);color:var(--t2);font-size:14px}footer a{color:inherit}
</style>
</head>
<body><div class="page">
<header><a class="brand" href="/">Resilio Plus</a><a class="h" href="/">Home</a></header>
<h1>Privacy policy</h1><p class="up">Last updated 2 November 2026</p>
<p>Resilio Plus is a personal training system used by its developer. This policy explains how it handles Google user data and other information.</p>
<h2>Google data it accesses</h2>
<p>Resilio Plus connects to Google Calendar through Google's authorization screen. It requests one of these permissions:</p>
<ul><li><code>https://www.googleapis.com/auth/calendar</code> for the command-line tool.</li><li><code>https://www.googleapis.com/auth/calendar.app.created</code> for the messaging coach.</li></ul>
<p>With them, it accesses:</p>
<ul><li>Calendar names, only to find its own "Resilio Training" calendar.</li><li>Events it created in that calendar.</li></ul>
<p>It does not read events in other calendars, and it does not request your Google profile or contacts.</p>
<h2>How it uses that data</h2>
<ul><li>To create the "Resilio Training" calendar.</li><li>To add, update, and remove planned training sessions in that calendar.</li><li>To avoid creating duplicate events.</li></ul>
<h2>How it stores that data</h2>
<p>Authorization tokens are stored on the developer's own computer and are not published. They are kept until access is revoked or the tokens are deleted. Training events remain in Google Calendar until they are removed by Resilio Plus or by the calendar owner.</p>
<h2>How it shares that data</h2>
<p>Google user data is not sold, not used for advertising, not shared with third parties, and not sent to AI models. It is not used to train AI models.</p>
<p>Resilio Plus's use and transfer to any other app of information received from Google APIs will adhere to the <a href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>, including the Limited Use requirements.</p>
<h2>Other training data</h2>
<p>Separately from Google data, Resilio Plus stores training data from Strava, Hevy, and Intervals.icu on the developer's computer. The developer may use Anthropic's Claude to analyze that training data. The public website does not display it.</p>
<h2>This website</h2>
<p>This website uses no cookies, analytics, or forms. It is hosted by Vercel, which may process standard technical request logs.</p>
<h2>Removing access and data</h2>
<ul><li>Revoke access at any time in your <a href="https://myaccount.google.com/permissions">Google Account permissions</a>.</li><li>Delete the "Resilio Training" calendar to remove its events.</li><li>Contact the developer to have any stored data deleted.</li></ul>
<h2>Changes</h2>
<p>Changes to this policy appear on this page, with a new date at the top.</p>
<h2>Contact</h2>
<p>Simon, [contact address]</p>
<footer><a href="/">Resilio Plus</a></footer>
</div></body>
</html>
```

- [ ] **Step 6: Run tests to verify they pass**

Run: `poetry run pytest tests/unit/test_site_pages.py -q`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add apps/site tests/unit/test_site_pages.py
git commit -m "feat(site): add public home and privacy pages"
```

---

### Task 3: Publish the public pages (needs the athlete)

**Files:**
- Modify: `apps/site/index.html`, `apps/site/privacy/index.html`

**Security flag:** `security`

**Does NOT cover:** Search Console, the Branding page, or publishing the Google app. Those are the athlete's own steps.

This task is a gate. Do not run it until the athlete has given the app name and contact address, and has approved the deployment in chat.

- [ ] **Step 1: Replace the placeholder and confirm the app name**

In both pages, replace `[contact address]` with the address from the athlete. If the app name differs from `Resilio Plus`, replace it in both files and in `tests/unit/test_site_pages.py`.

- [ ] **Step 2: Run tests**

Run: `poetry run pytest tests/unit/test_site_pages.py -q`
Expected: PASS.

- [ ] **Step 3: Deploy the site folder alone**

Run from the worktree root:
```bash
cd apps/site && vercel deploy --prod --yes
```
Expected: prints a production URL. Note the stable `*.vercel.app` alias.

Do not run `vercel link` at the repository root and do not connect the Git repository.

- [ ] **Step 4: Check from a logged-out request**

Run, replacing `SITE_URL`:
```bash
curl -s -o /dev/null -w "%{http_code}\n" SITE_URL/
curl -s -o /dev/null -w "%{http_code}\n" SITE_URL/privacy
curl -s SITE_URL/privacy | grep -c "Limited Use"
```
Expected: `200`, `200`, then `1`. If you see 401 or a Vercel login page, turn off Deployment Protection for production and repeat.

- [ ] **Step 5: Commit and hand over**

```bash
git add apps/site tests/unit/test_site_pages.py
git commit -m "feat(site): set public contact details"
```

Give the athlete the URLs and these steps:

1. Verify the domain in Google Search Console.
2. Add the domain under Authorized domains, and paste the two URLs on the Branding page. Do not add a logo.
3. Click Publish app.
4. Run `resilio calendar auth` once to get a production token.

**Fallback:** if Google refuses the domain, tell the athlete. Buy a domain only after they confirm the name and price, point it at this project, and repeat Steps 3 and 4.

---

### Task 4: Scores and rings

**Files:**
- Create: `resilio/dashboard/__init__.py`, `resilio/dashboard/scores.py`
- Test: `tests/unit/test_dashboard_scores.py`

**Security flag:** `none`

**Does NOT cover:** training interpretation beyond the spec's point tables. A full ring on Fatigue means not overloaded, not well trained.

- [ ] **Step 1: Write failing test**

```python
from datetime import date, timedelta

import pytest

from resilio.dashboard import scores

TODAY = date(2030, 1, 16)


@pytest.mark.parametrize(
    "fn,value,expected",
    [
        (scores.fitness_score, -7, 0),
        (scores.fitness_score, -6, 0),
        (scores.fitness_score, -3, 34),
        (scores.fitness_score, 0, 67),
        (scores.fitness_score, 3, 100),
        (scores.fitness_score, 9, 100),
        (scores.fatigue_score, 0.5, 100),
        (scores.fatigue_score, 1.3, 67),
        (scores.fatigue_score, 1.5, 34),
        (scores.fatigue_score, 2.0, 0),
        (scores.form_score, -40, 0),
        (scores.form_score, -25, 34),
        (scores.form_score, -10, 67),
        (scores.form_score, 5, 100),
        (scores.form_score, 15, 67),
        (scores.form_score, 25, 34),
        (scores.form_score, 40, 0),
        (scores.last_activity_score, 1, 100),
        (scores.last_activity_score, 3, 67),
        (scores.last_activity_score, 7, 34),
        (scores.last_activity_score, 14, 0),
        (scores.load_ratio_score, 0, 0),
        (scores.load_ratio_score, 0.8, 67),
        (scores.load_ratio_score, 1.05, 100),
        (scores.load_ratio_score, 1.3, 67),
        (scores.load_ratio_score, 1.5, 34),
        (scores.load_ratio_score, 2.0, 0),
    ],
)
def test_score_tables(fn, value, expected):
    assert fn(value) == expected


def test_interpolates_between_points():
    assert scores.fitness_score(-1.5) in (50, 51)


@pytest.mark.parametrize(
    "score,color",
    [(100, "green"), (67, "green"), (66, "yellow"), (34, "yellow"), (33, "red"), (0, "red")],
)
def test_colors(score, color):
    assert scores.color_for(score) == color


def series(values, end=TODAY):
    return [(end - timedelta(days=len(values) - 1 - i), v) for i, v in enumerate(values)]


def test_resting_hr_ring_scores_against_average():
    ring = scores.resting_hr_ring(series([60] * 10 + [55]), TODAY)
    assert ring["score"] == 100
    assert ring["raw"] == "55 bpm"


def test_resting_hr_needs_seven_values():
    ring = scores.resting_hr_ring(series([60] * 6), TODAY)
    assert ring["score"] is None
    assert ring["raw"] == "Last data 16 Jan"


def test_hrv_stale_shows_last_date():
    ring = scores.hrv_ring(series([60] * 10, TODAY - timedelta(days=4)), TODAY)
    assert ring["score"] is None
    assert ring["raw"] == "Last data 12 Jan"


def test_hrv_scores_percent_change():
    ring = scores.hrv_ring(series([100] * 10 + [110]), TODAY)
    assert ring["score"] >= 95


def test_sleep_uses_score_when_recent():
    assert scores.sleep_ring(series([72]), TODAY)["score"] == 72
    stale = scores.sleep_ring(series([72], TODAY - timedelta(days=4)), TODAY)
    assert stale["score"] is None


def test_vo2max_against_twelve_month_best():
    assert scores.vo2max_ring(series([50, 49]), TODAY)["score"] == 67
    old = TODAY - timedelta(days=91)
    assert scores.vo2max_ring([(old, 50.0)], TODAY)["score"] is None


def test_no_data_waits():
    ring = scores.vo2max_ring([], TODAY)
    assert ring == {"name": "VO2max", "raw": "Waiting for data", "score": None, "color": None}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `poetry run pytest tests/unit/test_dashboard_scores.py -q`
Expected: FAIL with `ModuleNotFoundError: No module named 'resilio.dashboard'`.

- [ ] **Step 3: Implement**

`resilio/dashboard/__init__.py`:
```python
"""Read-only personal dashboard over the coach's data directory."""
```

`resilio/dashboard/scores.py`:
```python
"""Turn metrics into 0-100 scores and ring data. Higher is always better."""
from __future__ import annotations

from datetime import date, timedelta
from typing import Optional

Points = list[tuple[float, float]]
Series = list[tuple[date, float]]

MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]


def short_date(day: date) -> str:
    return f"{day.day} {MONTHS[day.month - 1]}"


def _interpolate(value: float, points: Points) -> int:
    if value <= points[0][0]:
        return round(points[0][1])
    for (x0, y0), (x1, y1) in zip(points, points[1:]):
        if value <= x1:
            return round(y0 + (value - x0) * (y1 - y0) / (x1 - x0))
    return round(points[-1][1])


def fitness_score(change_7d: float) -> int:
    return _interpolate(change_7d, [(-6, 0), (-3, 34), (0, 67), (3, 100)])


def fatigue_score(fatigue_to_fitness: float) -> int:
    return _interpolate(fatigue_to_fitness, [(1.0, 100), (1.3, 67), (1.5, 34), (2.0, 0)])


def form_score(form: float) -> int:
    return _interpolate(
        form, [(-40, 0), (-25, 34), (-10, 67), (5, 100), (15, 67), (25, 34), (40, 0)]
    )


def last_activity_score(days_since: float) -> int:
    return _interpolate(days_since, [(1, 100), (3, 67), (7, 34), (14, 0)])


def load_ratio_score(ratio: float) -> int:
    return _interpolate(
        ratio, [(0, 0), (0.8, 67), (1.05, 100), (1.3, 67), (1.5, 34), (2.0, 0)]
    )


def color_for(score: int) -> str:
    if score >= 67:
        return "green"
    if score >= 34:
        return "yellow"
    return "red"


def ring(name: str, raw: str, score: Optional[int]) -> dict:
    return {
        "name": name,
        "raw": raw,
        "score": score,
        "color": color_for(score) if score is not None else None,
    }


def _empty(name: str, values: Series) -> dict:
    raw = f"Last data {short_date(values[-1][0])}" if values else "Waiting for data"
    return ring(name, raw, None)


def _is_fresh(values: Series, today: date, days: int) -> bool:
    return bool(values) and (today - values[-1][0]).days <= days


def _baseline(values: Series, today: date) -> Optional[float]:
    start = today - timedelta(days=28)
    window = [v for d, v in values if d >= start]
    return sum(window) / len(window) if len(window) >= 7 else None


def sleep_ring(values: Series, today: date) -> dict:
    if not _is_fresh(values, today, 3):
        return _empty("Sleep", values)
    score = round(values[-1][1])
    return ring("Sleep", f"Score {score}", score)


def hrv_ring(values: Series, today: date) -> dict:
    baseline = _baseline(values, today)
    if not _is_fresh(values, today, 3) or not baseline:
        return _empty("HRV", values)
    latest = values[-1][1]
    change = (latest - baseline) / baseline * 100
    score = _interpolate(change, [(-25, 0), (-10, 34), (0, 67), (10, 100)])
    return ring("HRV", f"{round(latest)} ms", score)


def resting_hr_ring(values: Series, today: date) -> dict:
    baseline = _baseline(values, today)
    if not _is_fresh(values, today, 3) or baseline is None:
        return _empty("Resting HR", values)
    latest = values[-1][1]
    score = _interpolate(latest - baseline, [(-3, 100), (0, 67), (3, 34), (8, 0)])
    return ring("Resting HR", f"{round(latest)} bpm", score)


def vo2max_ring(values: Series, today: date) -> dict:
    if not _is_fresh(values, today, 90):
        return _empty("VO2max", values)
    start = today - timedelta(days=365)
    best = max(v for d, v in values if d >= start)
    latest = values[-1][1]
    score = _interpolate(latest / best, [(0.90, 0), (0.95, 34), (0.98, 67), (1.0, 100)])
    return ring("VO2max", f"{latest:g}", score)
```

The `_interpolate` for Fatigue starts at the first point, so values below 1.0 clamp to 100. Resting HR uses descending scores, which the same function handles because it only needs ascending inputs.

- [ ] **Step 4: Run test to verify it passes**

Run: `poetry run pytest tests/unit/test_dashboard_scores.py -q`
Expected: PASS. `vo2max_ring(series([50, 49]))` gives 0.98, so 67.

- [ ] **Step 5: Commit**

```bash
git add resilio/dashboard tests/unit/test_dashboard_scores.py
git commit -m "feat(dashboard): add score and ring rules"
```

---

### Task 5: Fixtures and data loaders

**Files:**
- Create: `tests/unit/dashboard_helpers.py`, `resilio/dashboard/loaders.py`
- Test: `tests/unit/test_dashboard_loaders.py`

**Security flag:** `none`

**Does NOT cover:** schema validation. Loaders read raw YAML because the page code needs only known keys, and a malformed file raises `DataFileError`.

- [ ] **Step 1: Create the shared fixture helper**

`tests/unit/dashboard_helpers.py`:
```python
"""Synthetic athlete data for dashboard tests. Contains no real values."""
from __future__ import annotations

import json
from datetime import date
from pathlib import Path

import pytest
import yaml

TODAY = date(2030, 1, 16)  # A Wednesday, in plan week 2.


def _write(path: Path, data) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(yaml.safe_dump(data, sort_keys=False), encoding="utf-8")


def _activity(day: str, sport: str, name: str, km=None, minutes=30, hr=None, source="strava"):
    return {
        "id": f"{source}_{day}_{sport}",
        "source": source,
        "sport_type": sport,
        "name": name,
        "date": day,
        "distance_km": km,
        "duration_minutes": minutes,
        "average_hr": hr,
    }


def _week(number, start, end, phase, km, workouts=None, strength=None, recovery=False):
    return {
        "week_number": number,
        "phase": phase,
        "start_date": start,
        "end_date": end,
        "target_volume_km": km,
        "is_recovery_week": recovery,
        "workouts": workouts or [],
        "strength_sessions": strength or [],
    }


def _run(day, kind, km, key=False, intervals=None, warmup=0.0, cooldown=0.0):
    return {
        "date": day,
        "workout_type": kind,
        "distance_km": km,
        "target_rpe": 3,
        "pace_range": "6:00-6:30",
        "warmup_km": warmup,
        "cooldown_km": cooldown,
        "intervals": intervals,
        "key_workout": key,
    }


def _lift(day, kind):
    return {
        "date": day,
        "session_type": kind,
        "time_of_day": "18:00",
        "exercises": [
            {"title": "Warm Up", "sets": 1, "rep_range": None},
            {"title": "Goblet Squat", "sets": 2, "rep_range": [8, 10]},
        ],
    }


def write_athlete(root: Path) -> None:
    (root / ".git").mkdir(exist_ok=True)
    data = root / "data"
    _write(
        data / "athlete" / "profile.yaml",
        {
            "name": "Test",
            "goal": {"type": "10k", "target_date": "2030-03-24", "target_time": "00:50:00"},
            "personal_bests": {
                "5k": {"time": "26:00", "date": "2028-06-01", "vdot": 35.0},
                "half_marathon": {"time": "2:00:00", "date": "2030-01-05", "vdot": 35.0},
            },
            "vdot": 35.0,
        },
    )
    _write(
        data / "athlete" / "training_history.yaml",
        {"last_strava_sync_at": "2030-01-16T10:00:00+00:00"},
    )
    weeks = [
        _week(
            1, "2030-01-07", "2030-01-13", "base", 10.0,
            workouts=[_run("2030-01-08", "easy", 4.0), _run("2030-01-10", "long_run", 6.0, key=True)],
            strength=[_lift("2030-01-07", "upper")],
        ),
        _week(
            2, "2030-01-14", "2030-01-20", "base", 12.0,
            workouts=[
                _run(
                    "2030-01-17", "intervals", 5.5, key=True, warmup=1.5, cooldown=0.8,
                    intervals=[{
                        "duration_minutes": 4, "pace": "5:00-5:10", "type": "interval",
                        "recovery": "3 min easy jog (~130 bpm)", "repetitions": 3,
                    }],
                ),
                _run("2030-01-19", "easy", 3.0),
            ],
            strength=[_lift("2030-01-17", "legs")],
        ),
        _week(3, "2030-01-21", "2030-01-27", "build", 14.0, recovery=True),
    ]
    _write(
        data / "plans" / "current_plan.yaml",
        {
            "start_date": "2030-01-07",
            "end_date": "2030-03-24",
            "total_weeks": 3,
            "phases": [
                {"phase": "base", "start_week": 1, "end_week": 2},
                {"phase": "build", "start_week": 3, "end_week": 3},
            ],
            "weeks": weeks,
            "lifting_blocks": [
                {"start_week": 1, "end_week": 2, "focus": "hypertrophy", "weekly_sets": {"chest": 8, "back": 10}},
                {"start_week": 3, "end_week": 3, "focus": "deload", "weekly_sets": {"chest": 4}},
            ],
            "current_vdot": 35.0,
        },
    )
    for name, activity in {
        "2030-01/2030-01-08_run_0900": _activity("2030-01-08", "run", "Morning Run", 4.2, 26, 140.0),
        "2030-01/2030-01-07_strength_1800": _activity("2030-01-07", "strength", "Resilio · Upper A (optional)", None, 60),
        "2030-01/2030-01-12_strength_1800": _activity("2030-01-12", "strength", "Resilio · Thu · Arms (optional)", None, 30),
    }.items():
        _write(data / "activities" / f"{name}.yaml", activity)
    for day, ctl, atl, tsb in (("2030-01-09", 12.0, 14.0, -2.0), ("2030-01-16", 10.0, 8.0, 2.0)):
        _write(
            data / "metrics" / "daily" / f"{day}.yaml",
            {
                "date": day,
                "daily_load": {"systemic_load_au": 50.0},
                "ctl_atl": {"ctl": ctl, "atl": atl, "tsb": tsb, "ctl_change_7d": -2.0},
                "acwr": {"acwr": 0.9},
                "readiness": {"score": 60, "data_coverage": "objective_only"},
            },
        )
    _write(
        data / "lifting" / "sync_state.yaml",
        {"last_sync_at": "2030-01-16T10:00:00", "workout_count": 1},
    )
    _write(
        data / "lifting" / "exercise_templates.yaml",
        [
            {"id": "A1", "title": "Goblet Squat", "primary_muscle_group": "quadriceps"},
            {"id": "A2", "title": "Warm Up", "primary_muscle_group": "full_body"},
            {"id": "A3", "title": "Incline Bench Press (Dumbbell)", "primary_muscle_group": "chest"},
            {"id": "A4", "title": "Forearm Curl", "primary_muscle_group": "forearms"},
        ],
    )
    (data / "lifting" / "program.json").write_text(
        json.dumps({
            "program_version": 1,
            "sessions": [
                {"title": "Arms (optional)", "exercises": [
                    {"exercise_template_id": "A2", "title": "Warm Up"},
                    {"exercise_template_id": "A3", "title": "Incline Bench Press (Dumbbell)"},
                    {"exercise_template_id": "A4", "title": "Forearm Curl"},
                ]},
                {"title": "Legs", "exercises": [
                    {"exercise_template_id": "A1", "title": "Goblet Squat"},
                ]},
            ],
        }),
        encoding="utf-8",
    )
    _write(
        data / "lifting" / "workouts" / "2030-01" / "w1.yaml",
        {
            "id": "w1",
            "title": "Resilio · Upper A",
            "start_time": "2030-01-07T17:00:00Z",
            "exercises": [{
                "index": 0,
                "title": "Incline Bench Press (Dumbbell)",
                "exercise_template_id": "A3",
                "sets": [{"index": 0, "type": "normal", "weight_kg": 30.0, "reps": 10}],
            }],
        },
    )


@pytest.fixture
def athlete(tmp_path, monkeypatch):
    write_athlete(tmp_path)
    monkeypatch.chdir(tmp_path)
    return tmp_path
```

- [ ] **Step 2: Write failing test**

`tests/unit/test_dashboard_loaders.py`:
```python
from datetime import date

import pytest

from resilio.dashboard import loaders
from tests.unit.dashboard_helpers import athlete, TODAY  # noqa: F401


def test_loads_plan_profile_and_activities(athlete):
    assert loaders.load_plan()["total_weeks"] == 3
    assert loaders.load_profile()["goal"]["type"] == "10k"
    days = [a["date"] for a in loaders.load_activities()]
    assert days == sorted(days)
    assert days[0] == "2030-01-07"


def test_missing_plan_returns_none(athlete):
    (athlete / "data" / "plans" / "current_plan.yaml").unlink()
    assert loaders.load_plan() is None


def test_malformed_file_raises_with_relative_path(athlete):
    bad = athlete / "data" / "athlete" / "profile.yaml"
    bad.write_text("a: [", encoding="utf-8")
    with pytest.raises(loaders.DataFileError) as err:
        loaders.load_profile()
    assert err.value.path == "data/athlete/profile.yaml"


def test_daily_metrics_sorted_and_windowed(athlete):
    rows = loaders.load_daily_metrics(since=date(2030, 1, 10))
    assert [r["date"] for r in rows] == ["2030-01-16"]


def test_scan_reports_malformed_files(athlete):
    assert loaders.scan_malformed() == []
    (athlete / "data" / "metrics" / "daily" / "bad.yaml").write_text("a: [", encoding="utf-8")
    assert loaders.scan_malformed() == ["data/metrics/daily/bad.yaml"]


def test_wellness_series_empty_then_read(athlete):
    assert loaders.load_wellness_series("hrv") == []
    target = athlete / "data" / "wellness" / "2030-01.yaml"
    target.parent.mkdir(parents=True)
    target.write_text(
        "days:\n  '2030-01-15': {hrv: 60.0}\n  '2030-01-14': {hrv: 55.0, restingHR: 58}\n",
        encoding="utf-8",
    )
    assert loaders.load_wellness_series("hrv") == [
        (date(2030, 1, 14), 55.0),
        (date(2030, 1, 15), 60.0),
    ]
```

- [ ] **Step 3: Run test to verify it fails**

Run: `poetry run pytest tests/unit/test_dashboard_loaders.py -q`
Expected: FAIL with `ImportError` on `loaders`.

- [ ] **Step 4: Implement `resilio/dashboard/loaders.py`**

```python
"""Read the coach's data directory. This module never writes."""
from __future__ import annotations

import json
from datetime import date
from pathlib import Path
from typing import Any, Optional

import yaml

from resilio.core.config import get_repo_root


class DataFileError(Exception):
    """A data file exists but cannot be parsed."""

    def __init__(self, path: str) -> None:
        super().__init__(f"Couldn't read {path}")
        self.path = path


def data_dir() -> Path:
    return get_repo_root() / "data"


def _relative(path: Path) -> str:
    return path.relative_to(get_repo_root()).as_posix()


def _read_yaml(path: Path) -> Optional[Any]:
    if not path.exists():
        return None
    try:
        return yaml.safe_load(path.read_text(encoding="utf-8"))
    except (yaml.YAMLError, UnicodeDecodeError) as exc:
        raise DataFileError(_relative(path)) from exc


def load_plan() -> Optional[dict]:
    return _read_yaml(data_dir() / "plans" / "current_plan.yaml")


def load_profile() -> dict:
    return _read_yaml(data_dir() / "athlete" / "profile.yaml") or {}


def load_training_history() -> dict:
    return _read_yaml(data_dir() / "athlete" / "training_history.yaml") or {}


def load_hevy_state() -> dict:
    return _read_yaml(data_dir() / "lifting" / "sync_state.yaml") or {}


def load_wellness_state() -> dict:
    return _read_yaml(data_dir() / "wellness" / "sync_state.yaml") or {}


def load_program() -> dict:
    path = data_dir() / "lifting" / "program.json"
    if not path.exists():
        return {"sessions": []}
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise DataFileError(_relative(path)) from exc


def load_activities() -> list[dict]:
    root = data_dir() / "activities"
    rows = [_read_yaml(p) for p in root.rglob("*.yaml")] if root.exists() else []
    return sorted((r for r in rows if r), key=lambda a: str(a["date"]))


def load_daily_metrics(since: Optional[date] = None) -> list[dict]:
    root = data_dir() / "metrics" / "daily"
    rows = []
    if root.exists():
        for path in root.rglob("*.yaml"):
            if since and path.stem < since.isoformat():
                continue
            row = _read_yaml(path)
            if row:
                rows.append(row)
    return sorted(rows, key=lambda r: str(r["date"]))


def load_wellness_series(field: str) -> list[tuple[date, float]]:
    root = data_dir() / "wellness"
    out: list[tuple[date, float]] = []
    if root.exists():
        for path in root.glob("[0-9]*.yaml"):
            days = (_read_yaml(path) or {}).get("days") or {}
            for day, values in days.items():
                value = (values or {}).get(field)
                if value is not None:
                    out.append((date.fromisoformat(str(day)), float(value)))
    return sorted(out)


def scan_malformed() -> list[str]:
    root = data_dir()
    bad = []
    for folder in ("athlete", "plans", "activities", "metrics", "lifting", "wellness"):
        for path in sorted((root / folder).rglob("*.yaml")) if (root / folder).exists() else []:
            try:
                _read_yaml(path)
            except DataFileError as exc:
                bad.append(exc.path)
    return bad
```

- [ ] **Step 5: Run test to verify it passes**

Run: `poetry run pytest tests/unit/test_dashboard_loaders.py -q`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add resilio/dashboard/loaders.py tests/unit/dashboard_helpers.py tests/unit/test_dashboard_loaders.py
git commit -m "feat(dashboard): read data files for the dashboard"
```

---

### Task 6: Match sessions to activities

**Files:**
- Create: `resilio/dashboard/sessions.py`
- Test: `tests/unit/test_dashboard_sessions.py`

**Security flag:** `none`

**Does NOT cover:** comparing the content of a session with its plan. A strength activity on the planned day counts as done, as approved.

- [ ] **Step 1: Write failing test**

```python
from datetime import date

from resilio.dashboard import sessions

TODAY = date(2030, 1, 16)
PLAN = {"weeks": [{
    "workouts": [
        {"date": "2030-01-08", "workout_type": "easy", "distance_km": 4.0},
        {"date": "2030-01-09", "workout_type": "long_run", "distance_km": 6.0},
        {"date": "2030-01-17", "workout_type": "intervals", "distance_km": 5.5},
    ],
    "strength_sessions": [{"date": "2030-01-17", "session_type": "legs", "time_of_day": "18:00"}],
}]}
ACTIVITIES = [
    {"date": "2030-01-08", "sport_type": "run", "name": "Run", "distance_km": 4.2},
    {"date": "2030-01-12", "sport_type": "strength", "name": "Resilio · Thu · Arms (optional)"},
]


def by_day():
    return sessions.entries_by_day(PLAN, ACTIVITIES, TODAY)


def test_states():
    days = by_day()
    assert days["2030-01-08"][0]["state"] == "done"
    assert days["2030-01-09"][0]["state"] == "missed"
    assert days["2030-01-12"][0]["state"] == "extra"
    assert {e["state"] for e in days["2030-01-17"]} == {"planned"}


def test_today_with_no_activity_stays_planned():
    plan = {"weeks": [{"workouts": [{"date": "2030-01-16", "workout_type": "easy", "distance_km": 3.0}]}]}
    assert sessions.entries_by_day(plan, [], TODAY)["2030-01-16"][0]["state"] == "planned"


def test_labels():
    days = by_day()
    assert days["2030-01-08"][0]["label"] == "Easy 4.2 km"
    assert days["2030-01-08"][0]["title"] == "Easy run"
    assert days["2030-01-12"][0]["label"] == "Arms"
    assert days["2030-01-17"][1]["label"] == "Legs"


def test_verdict_joins_sessions_or_rests():
    assert sessions.day_verdict(by_day()["2030-01-17"]) == "Intervals + Legs"
    assert sessions.day_verdict([]) == "Rest"


def test_next_session_skips_today():
    assert sessions.next_session(PLAN, date(2030, 1, 9)) == {
        "label": "Intervals + Legs", "date": "2030-01-17", "time": "18:00",
    }
    assert sessions.next_session(PLAN, date(2030, 2, 1)) is None
```

- [ ] **Step 2: Run test to verify it fails**

Run: `poetry run pytest tests/unit/test_dashboard_sessions.py -q`
Expected: FAIL with `ImportError` on `sessions`.

- [ ] **Step 3: Implement `resilio/dashboard/sessions.py`**

```python
"""Compare planned sessions with logged activities."""
from __future__ import annotations

import re
from collections import defaultdict
from datetime import date
from typing import Optional

SHORT = {"easy": "Easy", "long_run": "Long", "intervals": "Intervals", "strides": "Strides"}
TITLE = {"easy": "Easy run", "long_run": "Long run"}
_PREFIX = re.compile(r"^Resilio\s*.\s*")
_WEEKDAY = re.compile(r"^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)\s*.\s*")
_OPTIONAL = re.compile(r"\s*\(optional\)", re.I)


def clean_name(name: Optional[str]) -> str:
    text = _OPTIONAL.sub("", name or "")
    return _WEEKDAY.sub("", _PREFIX.sub("", text)).strip()


def _kind_label(kind: str) -> str:
    return SHORT.get(kind, kind.replace("_", " ").capitalize())


def _kind_title(kind: str) -> str:
    return TITLE.get(kind) or _kind_label(kind)


def _planned(plan: Optional[dict]) -> list[dict]:
    rows: list[dict] = []
    for week in (plan or {}).get("weeks") or []:
        for w in week.get("workouts") or []:
            rows.append({"kind": "run", "date": str(w["date"]), "type": w["workout_type"], "plan": w})
        for s in week.get("strength_sessions") or []:
            rows.append({"kind": "lift", "date": str(s["date"]), "type": s["session_type"], "plan": s})
    return rows


def _entry(state: str, planned: Optional[dict], activity: Optional[dict]) -> dict:
    if planned:
        kind = planned["type"]
        if planned["kind"] == "run":
            km = activity.get("distance_km") if activity else planned["plan"].get("distance_km")
            shown = f"{float(km):.1f}" if activity and km else f"{km:g}" if km else ""
            label = f"{_kind_label(kind)} {shown} km".strip()
            title = _kind_title(kind)
        else:
            label = title = kind.capitalize()
    else:
        is_run = activity["sport_type"] == "run"
        km = activity.get("distance_km")
        label = f"Run {float(km):.1f} km" if is_run and km else clean_name(activity.get("name"))
        title = "Run" if is_run else clean_name(activity.get("name"))
    return {"state": state, "label": label, "title": title,
            "plan": planned["plan"] if planned else None,
            "kind": planned["kind"] if planned else None,
            "activity": activity}


def entries_by_day(plan: Optional[dict], activities: list[dict], today: date) -> dict[str, list[dict]]:
    planned_by_day: dict[str, list[dict]] = defaultdict(list)
    for row in _planned(plan):
        planned_by_day[row["date"]].append(row)
    acts_by_day: dict[str, list[dict]] = defaultdict(list)
    for activity in activities:
        acts_by_day[str(activity["date"])].append(activity)

    out: dict[str, list[dict]] = {}
    for day in sorted(set(planned_by_day) | set(acts_by_day)):
        remaining = list(acts_by_day[day])
        entries = []
        for row in planned_by_day[day]:
            sport = "run" if row["kind"] == "run" else "strength"
            match = next((a for a in remaining if a["sport_type"] == sport), None)
            if match:
                remaining.remove(match)
                entries.append(_entry("done", row, match))
            else:
                state = "missed" if day < today.isoformat() else "planned"
                entries.append(_entry(state, row, None))
        entries.extend(_entry("extra", None, a) for a in remaining)
        out[day] = entries
    return out


def _session_name(row: dict) -> str:
    return _kind_title(row["type"]) if row["kind"] == "run" else row["type"].capitalize()


def day_verdict(entries: list[dict]) -> str:
    planned = [e["title"] for e in entries if e["plan"]]
    return " + ".join(planned) if planned else "Rest"


def next_session(plan: Optional[dict], today: date) -> Optional[dict]:
    rows = sorted(
        (r for r in _planned(plan) if r["date"] > today.isoformat()),
        key=lambda r: (r["date"], r["kind"] != "run"),
    )
    if not rows:
        return None
    day = rows[0]["date"]
    same = [r for r in rows if r["date"] == day]
    times = [r["plan"].get("time_of_day") for r in same if r["plan"].get("time_of_day")]
    return {"label": " + ".join(_session_name(r) for r in same), "date": day,
            "time": times[0] if times else None}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `poetry run pytest tests/unit/test_dashboard_sessions.py -q`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add resilio/dashboard/sessions.py tests/unit/test_dashboard_sessions.py
git commit -m "feat(dashboard): match planned sessions to activities"
```

---

### Task 7: Read model for Today and the goal chart

**Files:**
- Create: `resilio/dashboard/read_model.py`
- Test: `tests/unit/test_dashboard_today.py`

**Security flag:** `none`

**Does NOT cover:** a slower race or test than an existing best, as stated in Assumptions.

- [ ] **Step 1: Write failing test**

```python
from datetime import date

from resilio.dashboard import read_model
from tests.unit.dashboard_helpers import athlete, TODAY  # noqa: F401


def test_today_session_and_next(athlete):
    data = read_model.today_page(TODAY)
    assert data["session"]["label"] == "Rest"
    assert data["session"]["next"] == {"label": "Intervals + Legs", "date": "2030-01-17", "time": "18:00"}


def test_today_rings(athlete):
    rings = {r["name"]: r for r in read_model.today_page(TODAY)["rings"]}
    assert list(rings) == ["Fitness", "Fatigue", "Form", "Last activity"]
    assert rings["Fitness"]["raw"] == "10.0"
    assert rings["Fatigue"]["score"] == 100
    assert rings["Last activity"]["raw"] == "12 Jan"


def test_goal_chart(athlete):
    goal = read_model.today_page(TODAY)["goal"]
    assert goal["title"] == "10K in 50:00"
    assert goal["target_seconds"] == 3000
    assert goal["days_left"] == 67
    assert goal["now_seconds"] == goal["estimate"][-1]["seconds"]
    assert goal["estimate"][0]["date"] == "2030-01-05"
    assert goal["estimate"][-1]["date"] == "2030-01-16"
    assert goal["needed"]["from"]["date"] == "2030-01-07"
    assert goal["needed"]["to"] == {"date": "2030-03-24", "seconds": 3000}


def test_week_has_seven_days(athlete):
    week = read_model.today_page(TODAY)["week"]
    assert week["number"] == 2 and week["total"] == 3 and week["km"] == 12.0
    assert [d["date"] for d in week["days"]][0] == "2030-01-14"
    assert len(week["days"]) == 7
    assert week["days"][2]["is_today"] is True
    assert week["days"][3]["items"][0] == {"label": "Intervals", "detail": "5.5 km"}
    assert week["days"][3]["items"][1] == {"label": "Legs", "detail": "18:00"}


def test_missing_plan_still_loads_rings(athlete):
    (athlete / "data" / "plans" / "current_plan.yaml").unlink()
    data = read_model.today_page(TODAY)
    assert data["plan_missing"] is True
    assert data["week"] is None
    assert len(data["rings"]) == 4


def test_malformed_metrics_marks_section(athlete):
    (athlete / "data" / "metrics" / "daily" / "2030-01-16.yaml").write_text("a: [", encoding="utf-8")
    assert read_model.today_page(TODAY)["rings"] == {"error": "Couldn't read this data"}


def test_steps_cover_last_seven_days_with_gaps(athlete):
    target = athlete / "data" / "wellness" / "2030-01.yaml"
    target.parent.mkdir(parents=True)
    target.write_text(
        "days:\n  '2030-01-09': {steps: 900}\n  '2030-01-10': {steps: 1000}\n  '2030-01-15': {steps: 12000}\n",
        encoding="utf-8",
    )
    steps = read_model.today_page(TODAY)["steps"]
    assert len(steps) == 7
    assert steps[0] == {"date": "2030-01-10", "steps": 1000}
    assert steps[1] == {"date": "2030-01-11", "steps": None}
    assert steps[5] == {"date": "2030-01-15", "steps": 12000}
    assert steps[6] == {"date": "2030-01-16", "steps": None}


def test_steps_are_empty_days_without_wellness(athlete):
    steps = read_model.today_page(TODAY)["steps"]
    assert [s["steps"] for s in steps] == [None] * 7
```

- [ ] **Step 2: Run test to verify it fails**

Run: `poetry run pytest tests/unit/test_dashboard_today.py -q`
Expected: FAIL with `ImportError` on `read_model`.

- [ ] **Step 3: Implement `resilio/dashboard/read_model.py`**

```python
"""Build the data each dashboard page shows. Nothing here writes or coaches."""
from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Any, Callable, Optional

import yaml

from resilio.core.vdot import calculate_race_equivalents, parse_time_string
from resilio.dashboard import loaders, scores, sessions
from resilio.schemas.vdot import RaceDistance

READ_ERROR = {"error": "Couldn't read this data"}
# ValueError covers pydantic validation errors from the Hevy store.
BAD_DATA = (loaders.DataFileError, yaml.YAMLError, ValueError, KeyError, TypeError)


def section(build: Callable[[], Any]) -> Any:
    try:
        return build()
    except BAD_DATA:
        return dict(READ_ERROR)


def _safe(build: Callable[[], Any], default: Any) -> Any:
    try:
        return build()
    except BAD_DATA:
        return default


def _d(value: Any) -> date:
    return date.fromisoformat(str(value)[:10])


def _ten_k_seconds(distance: str, time_text: str) -> int:
    result = calculate_race_equivalents(RaceDistance(distance), parse_time_string(time_text))
    predictions = result.predictions
    text = predictions.get("10k") or predictions[RaceDistance.TEN_K]
    return parse_time_string(text)


def _goal(profile: dict, plan: Optional[dict], today: date) -> Optional[dict]:
    goal = profile.get("goal") or {}
    if not goal.get("target_time") or not goal.get("target_date"):
        return None
    target_seconds = parse_time_string(goal["target_time"])
    target_date = _d(goal["target_date"])
    minutes, seconds = divmod(target_seconds, 60)
    bests = sorted(
        (
            {"date": _d(v["date"]), "seconds": _ten_k_seconds(k, v["time"])}
            for k, v in (profile.get("personal_bests") or {}).items()
        ),
        key=lambda r: r["date"],
    )
    start = _d(plan["start_date"]) if plan else today
    recent = [b for b in bests if b["date"] >= start - timedelta(days=60)] or bests[-1:]
    estimate = [{"date": b["date"].isoformat(), "seconds": b["seconds"]} for b in recent]
    now_seconds = estimate[-1]["seconds"] if estimate else None
    if estimate:
        estimate.append({"date": today.isoformat(), "seconds": now_seconds})
    at_start = next((b["seconds"] for b in reversed(bests) if b["date"] <= start), now_seconds)
    return {
        "title": f"{str(goal.get('type', '')).upper()} in {minutes}:{seconds:02d}",
        "target_seconds": target_seconds,
        "target_date": target_date.isoformat(),
        "days_left": (target_date - today).days,
        "now_seconds": now_seconds,
        "estimate": estimate,
        "needed": {
            "from": {"date": start.isoformat(), "seconds": at_start},
            "to": {"date": target_date.isoformat(), "seconds": target_seconds},
        },
    }


def _today_rings(today: date) -> list[dict]:
    rows = loaders.load_daily_metrics()
    latest = rows[-1] if rows else {}
    load = latest.get("ctl_atl") or {}
    fitness, fatigue, form = load.get("ctl"), load.get("atl"), load.get("tsb")
    change = load.get("ctl_change_7d")
    activities = loaders.load_activities()
    rings = [
        scores.ring("Fitness", f"{fitness:.1f}" if fitness is not None else "—",
                    scores.fitness_score(change) if change is not None else None),
        scores.ring("Fatigue", f"{fatigue:.1f}" if fatigue is not None else "—",
                    scores.fatigue_score(fatigue / fitness) if fitness and fatigue is not None else None),
        scores.ring("Form", f"{form:+.1f}" if form is not None else "—",
                    scores.form_score(form) if form is not None else None),
    ]
    if activities:
        last = _d(activities[-1]["date"])
        rings.append(scores.ring("Last activity", scores.short_date(last),
                                 scores.last_activity_score((today - last).days)))
    else:
        rings.append(scores.ring("Last activity", "Waiting for data", None))
    return rings


def _week_for(plan: Optional[dict], day: date) -> Optional[dict]:
    for week in (plan or {}).get("weeks") or []:
        if _d(week["start_date"]) <= day <= _d(week["end_date"]):
            return week
    return None


def _day_item(entry: dict) -> dict:
    planned = entry["plan"]
    if not planned:
        return {"label": entry["title"], "detail": "Not in plan"}
    if entry["kind"] == "run":
        return {"label": entry["title"], "detail": f"{planned.get('distance_km'):g} km"}
    return {"label": entry["title"], "detail": planned.get("time_of_day") or ""}


def _week(plan: Optional[dict], by_day: dict, today: date) -> Optional[dict]:
    week = _week_for(plan, today)
    if not week:
        return None
    monday = _d(week["start_date"])
    days = []
    for offset in range(7):
        day = monday + timedelta(days=offset)
        items = [_day_item(e) for e in by_day.get(day.isoformat(), [])]
        days.append({"date": day.isoformat(), "is_today": day == today, "items": items})
    return {"number": week["week_number"], "total": len(plan["weeks"]),
            "phase": week["phase"], "km": week["target_volume_km"], "days": days}


def _updated_at() -> Optional[str]:
    return loaders.load_training_history().get("last_strava_sync_at")


def _steps(today: date) -> list[dict]:
    values = dict(loaders.load_wellness_series("steps"))
    days = [today - timedelta(days=6 - i) for i in range(7)]
    return [{"date": d.isoformat(), "steps": round(values[d]) if d in values else None} for d in days]


def today_page(today: date) -> dict:
    plan = section(loaders.load_plan)
    plan_ok = plan if isinstance(plan, dict) and "error" not in plan else None
    activities = section(loaders.load_activities)
    acts = activities if isinstance(activities, list) else []
    by_day = sessions.entries_by_day(plan_ok, acts, today)
    entries = by_day.get(today.isoformat(), [])
    return {
        "date": today.isoformat(),
        "plan_missing": plan_ok is None,
        "session": {"label": sessions.day_verdict(entries),
                    "next": sessions.next_session(plan_ok, today)},
        "steps": section(lambda: _steps(today)),
        "goal": section(lambda: _goal(loaders.load_profile(), plan_ok, today)),
        "rings": section(lambda: _today_rings(today)),
        "week": _week(plan_ok, by_day, today),
        "updated_at": section(_updated_at),
    }
```

Note: `TODAY` is `2030-01-16` and goal date `2030-03-24`. Confirm `days_left == 67` from the test run, using the computed value, not mental arithmetic.

- [ ] **Step 4: Run test to verify it passes**

Run: `poetry run pytest tests/unit/test_dashboard_today.py -q`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add resilio/dashboard/read_model.py tests/unit/test_dashboard_today.py
git commit -m "feat(dashboard): build Today page data"
```

---

### Task 8: Read model for Calendar and Plan

**Files:**
- Modify: `resilio/dashboard/read_model.py`
- Test: `tests/unit/test_dashboard_calendar_plan.py`

**Security flag:** `none`

**Does NOT cover:** weeks without generated sessions beyond showing their target, which is the approved behaviour.

- [ ] **Step 1: Write failing test**

```python
from resilio.dashboard import read_model
from tests.unit.dashboard_helpers import athlete, TODAY  # noqa: F401


def test_calendar_month_grid(athlete):
    data = read_model.calendar_page("2030-01", TODAY)
    assert data["range"] == {"first": "2030-01", "last": "2030-03"}
    assert data["today"] == "2030-01-16"
    assert data["weeks"][0]["days"][0]["date"] == "2029-12-31"
    assert data["weeks"][1]["plan"] == {"number": 1, "km": 10.0}
    states = {d["date"]: [e["state"] for e in d["entries"]] for w in data["weeks"] for d in w["days"]}
    assert states["2030-01-08"] == ["done"]
    assert states["2030-01-10"] == ["missed"]
    assert states["2030-01-12"] == ["extra"]
    assert states["2030-01-17"] == ["planned", "planned"]


def test_calendar_day_detail(athlete):
    days = {d["date"]: d for w in read_model.calendar_page("2030-01", TODAY)["weeks"] for d in w["days"]}
    run = days["2030-01-17"]["entries"][0]["detail"]
    assert {"label": "Warm-up", "value": "1.5 km"} in run["rows"]
    assert {"label": "Main set", "value": "3 × 4 min at 5:00-5:10"} in run["rows"]
    assert {"label": "Recovery", "value": "3 min easy jog"} in run["rows"]
    lift = days["2030-01-17"]["entries"][1]["detail"]
    assert lift["exercises"] == [{"title": "Goblet Squat", "scheme": "2 × 8–10"}]
    done = days["2030-01-08"]["entries"][0]["detail"]
    assert {"label": "Logged", "value": "4.2 km"} in done["rows"]
    assert {"label": "Source", "value": "Strava"} in done["rows"]


def test_calendar_rejects_bad_month(athlete):
    assert read_model.calendar_page("nope", TODAY) == {"error": "Invalid month"}


def test_plan_weeks_table(athlete):
    data = read_model.plan_page(TODAY)
    assert data["current_week"] == 2
    first, second, third = data["weeks"]
    assert first["logged_km"] == 4.2
    assert second["logged_km"] is None
    assert third["recovery"] is True
    assert first["lifting"] == {"focus": "Hypertrophy", "sets": 18}
    assert [p["name"] for p in data["phases"]] == ["Base", "Build"]
    assert data["phases"][0]["weeks"] == 2
    assert data["phases"][0]["current"] is True


def test_paces_include_goal_pace(athlete):
    paces = read_model.plan_page(TODAY)["paces"]
    assert paces["vdot"] == 35
    assert paces["rows"][-1] == {"name": "Goal 10K pace", "pace": "5:00", "goal": True}


def test_program_grouped_by_muscle_without_optional(athlete):
    arms, legs = read_model.plan_page(TODAY)["program"]
    assert arms["name"] == "Arms"
    assert arms["exercise_count"] == 3
    assert arms["groups"] == [
        {"group": "Warm-up", "exercises": ["Warm Up"]},
        {"group": "Chest", "exercises": ["Incline Bench Press (Dumbbell)"]},
        {"group": "Forearms", "exercises": ["Forearm Curl"]},
    ]
    assert legs["groups"] == [{"group": "Quads", "exercises": ["Goblet Squat"]}]
```

- [ ] **Step 2: Run test to verify it fails**

Run: `poetry run pytest tests/unit/test_dashboard_calendar_plan.py -q`
Expected: FAIL with `AttributeError: ... calendar_page`.

- [ ] **Step 3: Append to `resilio/dashboard/read_model.py`**

```python
import re

from resilio.core.lifting.catalog import HEVY_TO_GROUP
from resilio.core.lifting.store import LiftingStore
from resilio.core.vdot import calculate_training_paces
from resilio.schemas.vdot import PaceUnit  # noqa: F401 - documents the pace unit

GROUP_ORDER = ["Warm-up", "Chest", "Back", "Shoulders", "Biceps", "Triceps", "Forearms",
               "Core", "Quads", "Hamstrings", "Glutes", "Calves", "Full body", "Other"]
_RECOVERY_NOTE = re.compile(r"\s*\(.*\)")


def _scheme(sets: Any, reps: Any) -> str:
    if isinstance(reps, list):
        reps = reps[0] if reps[0] == reps[1] else f"{reps[0]}–{reps[1]}"
    return f"{sets} × {reps}"


def _duration(minutes: float) -> str:
    return f"{round(minutes * 60)} s" if minutes < 1 else f"{minutes:g} min"


def _entry_detail(entry: dict) -> dict:
    rows: list[dict] = []
    exercises: list[dict] = []
    planned, activity = entry["plan"], entry["activity"]
    if planned and entry["kind"] == "run":
        rows += [
            {"label": "Planned", "value": f"{planned.get('distance_km'):g} km"},
            {"label": "Pace", "value": f"{planned.get('pace_range')}/km"},
            {"label": "Effort", "value": f"RPE {planned.get('target_rpe')}"},
        ]
        if planned.get("warmup_km"):
            rows.append({"label": "Warm-up", "value": f"{planned['warmup_km']:g} km"})
        for block in planned.get("intervals") or []:
            rows.append({"label": "Main set",
                         "value": f"{block['repetitions']} × {_duration(block['duration_minutes'])} at {block['pace']}"})
            rows.append({"label": "Recovery",
                         "value": _RECOVERY_NOTE.sub("", block.get("recovery") or "")})
        if planned.get("cooldown_km"):
            rows.append({"label": "Cool-down", "value": f"{planned['cooldown_km']:g} km"})
    if planned and entry["kind"] == "lift":
        if planned.get("time_of_day"):
            rows.append({"label": "Time", "value": planned["time_of_day"]})
        for item in planned.get("exercises") or []:
            reps = item.get("rep_range") or item.get("reps")
            if reps:
                exercises.append({"title": item.get("title"), "scheme": _scheme(item.get("sets"), reps)})
    if activity:
        if activity.get("distance_km"):
            rows.append({"label": "Logged", "value": f"{float(activity['distance_km']):.1f} km"})
        if activity.get("duration_minutes"):
            rows.append({"label": "Duration", "value": f"{activity['duration_minutes']} min"})
        if activity.get("average_hr"):
            rows.append({"label": "Avg HR", "value": f"{round(activity['average_hr'])} bpm"})
        source = activity.get("source") or ""
        rows.append({"label": "Source", "value": source.capitalize()})
    return {"rows": rows, "exercises": exercises}


def calendar_page(month: str, today: date) -> dict:
    try:
        first = datetime.strptime(month, "%Y-%m").date()
    except ValueError:
        return {"error": "Invalid month"}
    plan = section(loaders.load_plan)
    plan_ok = plan if isinstance(plan, dict) and "error" not in plan else None
    activities = section(loaders.load_activities)
    acts = activities if isinstance(activities, list) else []
    by_day = sessions.entries_by_day(plan_ok, acts, today)
    plan_weeks = {str(w["start_date"]): w for w in (plan_ok or {}).get("weeks") or []}

    cursor = first - timedelta(days=first.weekday())
    weeks = []
    while cursor.year < first.year or (cursor.year == first.year and cursor.month <= first.month):
        planned = plan_weeks.get(cursor.isoformat())
        days = []
        for offset in range(7):
            day = cursor + timedelta(days=offset)
            entries = [
                {"state": e["state"], "label": e["label"], "title": e["title"], "detail": _entry_detail(e)}
                for e in by_day.get(day.isoformat(), [])
            ]
            days.append({"date": day.isoformat(), "in_month": day.month == first.month, "entries": entries})
        weeks.append({
            "plan": {"number": planned["week_number"], "km": planned["target_volume_km"]} if planned else None,
            "days": days,
        })
        cursor += timedelta(days=7)

    bounds = {"first": month, "last": month}
    if plan_ok:
        bounds = {"first": str(plan_ok["start_date"])[:7], "last": str(plan_ok["end_date"])[:7]}
    week_meta = {
        str(w["start_date"]): {"end": str(w["end_date"]), "number": w["week_number"],
                               "total": len(plan_ok["weeks"]), "phase": w["phase"],
                               "km": w["target_volume_km"]}
        for w in (plan_ok or {}).get("weeks") or []
    }
    return {"month": month, "today": today.isoformat(), "range": bounds, "weeks": weeks, "week_meta": week_meta}


def _logged_run_km(acts: list[dict]) -> dict[str, float]:
    totals: dict[str, float] = {}
    for activity in acts:
        if activity.get("sport_type") == "run":
            day = _d(activity["date"])
            monday = (day - timedelta(days=day.weekday())).isoformat()
            totals[monday] = round(totals.get(monday, 0.0) + (activity.get("distance_km") or 0.0), 1)
    return totals


def _pace_text(seconds: int) -> str:
    minutes, rest = divmod(int(seconds), 60)
    return f"{minutes}:{rest:02d}"


def _paces(plan: dict, profile: dict) -> dict:
    vdot = int(plan.get("current_vdot") or profile.get("vdot"))
    paces = calculate_training_paces(vdot).model_dump()
    names = [("Easy", "easy_pace_range"), ("Marathon", "marathon_pace_range"),
             ("Threshold", "threshold_pace_range"), ("Interval", "interval_pace_range"),
             ("Repetition", "repetition_pace_range")]
    rows = [{"name": name, "pace": f"{_pace_text(paces[key][0])}–{_pace_text(paces[key][1])}", "goal": False}
            for name, key in names]
    goal = profile.get("goal") or {}
    distance_km = {"5k": 5, "10k": 10, "half_marathon": 21.0975, "marathon": 42.195}.get(goal.get("type"))
    if distance_km and goal.get("target_time"):
        pace = round(parse_time_string(goal["target_time"]) / distance_km)
        rows.append({"name": f"Goal {str(goal['type']).upper()} pace", "pace": _pace_text(pace), "goal": True})
    return {"vdot": vdot, "rows": rows}


def _muscle_group(exercise: dict, templates: dict) -> str:
    if exercise.get("title") in ("Warm Up", "Stretching"):
        return "Warm-up"
    template = templates.get(exercise.get("exercise_template_id"))
    primary = getattr(template, "primary_muscle_group", None)
    if primary == "forearms":
        return "Forearms"
    if primary == "full_body":
        return "Full body"
    group = HEVY_TO_GROUP.get(primary)
    return group.capitalize() if group else "Other"


def _program() -> list[dict]:
    templates = LiftingStore().load_templates()
    out = []
    for session in loaders.load_program().get("sessions") or []:
        grouped: dict[str, list[str]] = {}
        for exercise in session.get("exercises") or []:
            grouped.setdefault(_muscle_group(exercise, templates), []).append(exercise.get("title"))
        out.append({
            "name": sessions.clean_name(session.get("name") or session.get("title")),
            "exercise_count": len(session.get("exercises") or []),
            "groups": [{"group": g, "exercises": grouped[g]} for g in GROUP_ORDER if g in grouped],
        })
    return out


def plan_page(today: date) -> dict:
    plan = section(loaders.load_plan)
    if plan is None:
        return {"plan_missing": True}
    if "error" in plan:
        return plan
    acts = section(loaders.load_activities)
    logged = _logged_run_km(acts if isinstance(acts, list) else [])
    current = _week_for(plan, today)
    current_number = current["week_number"] if current else None
    goal_day = _d(plan["end_date"])
    weeks = []
    for week in plan["weeks"]:
        number = week["week_number"]
        block = next((b for b in plan.get("lifting_blocks") or []
                      if b["start_week"] <= number <= b["end_week"]), None)
        past = _d(week["end_date"]) < today
        end = min(_d(week["end_date"]), goal_day)
        weeks.append({
            "number": number, "start": str(week["start_date"]), "end": end.isoformat(),
            "phase": str(week["phase"]).capitalize(), "recovery": bool(week.get("is_recovery_week")),
            "planned_km": week["target_volume_km"],
            "logged_km": logged.get(str(week["start_date"]), 0.0) if past else None,
            "lifting": {"focus": str(block["focus"]).capitalize(),
                        "sets": sum(block["weekly_sets"].values())} if block else None,
        })
    phases = [{
        "name": str(p["phase"]).capitalize(),
        "first_week": p["start_week"], "last_week": p["end_week"],
        "weeks": p["end_week"] - p["start_week"] + 1,
        "current": current_number is not None and p["start_week"] <= current_number <= p["end_week"],
    } for p in plan.get("phases") or []]
    return {
        "plan_missing": False, "start": str(plan["start_date"]), "end": goal_day.isoformat(),
        "current_week": current_number, "total_weeks": len(plan["weeks"]), "phases": phases, "weeks": weeks,
        "paces": section(lambda: _paces(plan, loaders.load_profile())),
        "program": section(_program),
    }
```

Move the new imports to the top of the file with the existing imports while editing. Remove the unused `PaceUnit` import if the linter flags it.

- [ ] **Step 4: Run test to verify it passes**

Run: `poetry run pytest tests/unit/test_dashboard_calendar_plan.py -q`
Expected: PASS. `calculate_training_paces` must return integer second ranges under the keys above, as `resilio vdot paces` prints them. If its model uses different field names, adapt `names` to the actual fields and keep the test.

- [ ] **Step 5: Commit**

```bash
git add resilio/dashboard/read_model.py tests/unit/test_dashboard_calendar_plan.py
git commit -m "feat(dashboard): build Calendar and Plan page data"
```

---

### Task 9: Read model for Progress and Sources

**Files:**
- Modify: `resilio/dashboard/read_model.py`
- Test: `tests/unit/test_dashboard_progress_sources.py`

**Security flag:** `security`

**Does NOT cover:** verifying a token against Google or Strava. Status comes from the last sync result, the presence of a variable, or the presence of a token file. Tests must confirm no key value appears in the output.

- [ ] **Step 1: Write failing test**

```python
from datetime import date
from types import SimpleNamespace

import pytest

from resilio.dashboard import read_model
from tests.unit.dashboard_helpers import athlete, TODAY  # noqa: F401

GROUPS = [
    SimpleNamespace(group="chest", hard_sets=6.0, mev=8, mav=14),
    SimpleNamespace(group="quads", hard_sets=0.0, mev=8, mav=14),
]


@pytest.fixture
def volume(monkeypatch):
    seen = {}

    def fake(week_start=None, hybrid=True):
        seen["week"] = week_start
        return SimpleNamespace(groups=GROUPS)

    monkeypatch.setattr(read_model, "get_lift_volume", fake)
    return seen


def test_progress_rings_order_and_wait_state(athlete, volume):
    rings = read_model.progress_page(TODAY)["rings"]
    assert [r["name"] for r in rings] == ["Readiness", "Load ratio", "Sleep", "HRV", "Resting HR", "VO2max"]
    assert rings[0] == {"name": "Readiness", "raw": "Objective data only", "score": 60, "color": "yellow"}
    assert rings[1]["raw"] == "0.90"
    assert rings[2]["raw"] == "Waiting for data"


def test_progress_load_and_running(athlete, volume):
    data = read_model.progress_page(TODAY)
    assert data["load"][-1] == {"date": "2030-01-16", "fitness": 10.0, "fatigue": 8.0}
    assert len(data["running"]) == 13
    assert data["running"][-1]["start"] == "2030-01-14"
    week1 = next(w for w in data["running"] if w["start"] == "2030-01-07")
    assert week1["km"] == 4.2


def test_progress_strength_and_sets(athlete, volume):
    data = read_model.progress_page(TODAY)
    assert data["strength"] == [{
        "name": "Incline Bench Press (Dumbbell)", "values": [40.0], "best": 40, "latest": 40,
    }]
    assert volume["week"] == "2030-01-07"
    assert data["hard_sets"]["week_start"] == "2030-01-07"
    assert data["hard_sets"]["groups"][0] == {"group": "Chest", "sets": 6, "mev": 8, "mav": 14}


def test_sources_connections(athlete, monkeypatch):
    monkeypatch.setenv("INTERVALS_ICU_API_KEY", "super-secret-value")
    monkeypatch.setenv("INTERVALS_ICU_ATHLETE_ID", "i123")
    data = read_model.sources_page(TODAY, google_production=False)
    rows = {c["source"]: c for c in data["connections"]}
    assert rows["Strava"]["status"] == "Connected"
    assert rows["Strava"]["records"] == 3
    assert rows["Hevy"]["note"] == "Read only"
    assert rows["Intervals.icu"]["status"] == "Connected"
    assert rows["Intervals.icu"]["last_sync"] is None
    assert rows["Google Calendar"]["note"] == "App in Testing mode"
    assert "super-secret-value" not in str(data)


def test_sources_intervals_not_connected(athlete, monkeypatch):
    monkeypatch.delenv("INTERVALS_ICU_API_KEY", raising=False)
    rows = {c["source"]: c for c in read_model.sources_page(TODAY, False)["connections"]}
    assert rows["Intervals.icu"]["status"] == "Not connected"
    assert rows["Intervals.icu"]["note"] == "API key missing"


def test_sources_reports_stale_wellness_and_failures(athlete, monkeypatch):
    monkeypatch.setenv("INTERVALS_ICU_API_KEY", "x")
    monkeypatch.setenv("INTERVALS_ICU_ATHLETE_ID", "i1")
    wellness = athlete / "data" / "wellness" / "2030-01.yaml"
    wellness.parent.mkdir(parents=True)
    wellness.write_text(
        "days:\n  '2030-01-01': {sleepScore: 70, hrv: 60}\n  '2030-01-15': {restingHR: 58}\n",
        encoding="utf-8",
    )
    state = athlete / "data" / "state" / "dashboard_sync.json"
    state.parent.mkdir(parents=True)
    state.write_text('{"results": {"Strava": {"ok": false, "error": "Rate limited. Try again in 15 minutes."}}}', encoding="utf-8")
    data = read_model.sources_page(TODAY, google_production=True)
    rows = {c["source"]: c for c in data["connections"]}
    assert "Sleep and HRV stopped on 1 Jan" in rows["Intervals.icu"]["provides_note"]
    assert rows["Strava"]["status"] == "Rate limited. Try again in 15 minutes."
    assert rows["Google Calendar"]["note"] == ""


def test_sources_lists_malformed_files_and_calculations(athlete):
    (athlete / "data" / "metrics" / "daily" / "bad.yaml").write_text("a: [", encoding="utf-8")
    data = read_model.sources_page(TODAY, False)
    assert data["malformed"] == ["data/metrics/daily/bad.yaml"]
    names = [c["number"] for c in data["calculations"]]
    assert names[:3] == ["Fitness", "Fatigue", "Form"]
    assert "VO2max" in names
```

- [ ] **Step 2: Run test to verify it fails**

Run: `poetry run pytest tests/unit/test_dashboard_progress_sources.py -q`
Expected: FAIL with `AttributeError` on `get_lift_volume`.

- [ ] **Step 3: Append to `resilio/dashboard/read_model.py`, moving imports to the top**

```python
import json
import os

from datetime import timezone

from resilio.api.lifting import get_lift_volume, is_lift_error
from resilio.core.lifting.analysis import e1rm

STRENGTH_LIFTS = [
    "Incline Bench Press (Dumbbell)", "Lat Pulldown (Cable)", "Shoulder Press (Dumbbell)",
    "Low Cable Fly Crossovers", "Overhead Triceps Extension (Cable)", "Seated Lateral Raise (Dumbbell)",
]
SET_ORDER = ["chest", "back", "shoulders", "biceps", "triceps", "core", "quads", "hamstrings", "glutes", "calves"]


def _progress_rings(today: date) -> list[dict]:
    rows = loaders.load_daily_metrics()
    latest = rows[-1] if rows else {}
    readiness = (latest.get("readiness") or {})
    coverage = readiness.get("data_coverage")
    ratio = (latest.get("acwr") or {}).get("acwr")
    return [
        scores.ring("Readiness", "Objective data only" if coverage == "objective_only" else "",
                    readiness.get("score")),
        scores.ring("Load ratio", f"{ratio:.2f}" if ratio is not None else "—",
                    scores.load_ratio_score(ratio) if ratio is not None else None),
        scores.sleep_ring(loaders.load_wellness_series("sleepScore"), today),
        scores.hrv_ring(loaders.load_wellness_series("hrv"), today),
        scores.resting_hr_ring(loaders.load_wellness_series("restingHR"), today),
        scores.vo2max_ring(loaders.load_wellness_series("vo2max"), today),
    ]


def _load_series(today: date) -> list[dict]:
    rows = loaders.load_daily_metrics(since=today - timedelta(days=84))
    return [{"date": str(r["date"]), "fitness": r["ctl_atl"]["ctl"], "fatigue": r["ctl_atl"]["atl"]} for r in rows]


def _running(today: date) -> list[dict]:
    logged = _logged_run_km(loaders.load_activities())
    monday = today - timedelta(days=today.weekday())
    weeks = [monday - timedelta(weeks=12 - i) for i in range(13)]
    return [{"start": w.isoformat(), "km": logged.get(w.isoformat(), 0.0)} for w in weeks]


def _strength() -> list[dict]:
    per_lift: dict[str, dict[date, float]] = {}
    for workout in LiftingStore().load_workouts():
        for exercise in workout.exercises:
            if exercise.title not in STRENGTH_LIFTS:
                continue
            best = [e1rm(s.weight_kg, s.reps) for s in exercise.sets if s.type == "normal"]
            best = [b for b in best if b]
            if best:
                sessions_for = per_lift.setdefault(exercise.title, {})
                sessions_for[workout.local_date] = max(sessions_for.get(workout.local_date, 0), max(best))
    out = []
    for name in STRENGTH_LIFTS:
        if name in per_lift:
            values = [v for _, v in sorted(per_lift[name].items())]
            out.append({"name": name, "values": values, "best": round(max(values)), "latest": round(values[-1])})
    return out


def _hard_sets() -> Optional[dict]:
    workouts = LiftingStore().load_workouts()
    if not workouts:
        return None
    day = workouts[-1].local_date
    monday = day - timedelta(days=day.weekday())
    report = get_lift_volume(week_start=monday.isoformat())
    if is_lift_error(report):
        return dict(READ_ERROR)
    groups = {g.group: g for g in report.groups}
    return {
        "week_start": monday.isoformat(),
        "week_end": (monday + timedelta(days=6)).isoformat(),
        "groups": [{"group": name.capitalize(), "sets": round(groups[name].hard_sets),
                    "mev": groups[name].mev, "mav": groups[name].mav}
                   for name in SET_ORDER if name in groups],
    }


def progress_page(today: date) -> dict:
    return {
        "rings": section(lambda: _progress_rings(today)),
        "load": section(lambda: _load_series(today)),
        "running": section(lambda: _running(today)),
        "strength": section(_strength),
        "hard_sets": section(_hard_sets),
    }


CALCULATIONS = [
    ("Fitness", "42-day weighted average of daily load", "Change over 7 days", "metrics/daily/DATE.yaml"),
    ("Fatigue", "7-day weighted average of daily load", "Fatigue ÷ fitness", "metrics/daily/DATE.yaml"),
    ("Form", "Fitness − fatigue", "Distance from +5", "metrics/daily/DATE.yaml"),
    ("Last activity", "Latest Strava or Hevy session", "Days since", "activities/"),
    ("Readiness", "Form and load trend, from the coach", "The value itself", "metrics/daily/DATE.yaml"),
    ("Load ratio", "7-day load ÷ 28-day load", "Distance from 1.05", "metrics/daily/DATE.yaml"),
    ("10K estimate", "VDOT table, from the latest race or test", None, "athlete/profile.yaml"),
    ("Needed line", "Straight line from the plan start to the goal", None, "plans/current_plan.yaml"),
    ("Estimated 1RM", "Epley: weight × (1 + reps ÷ 30), best set per session", None, "lifting/workouts/"),
    ("Hard sets", "Logged working sets by muscle, against MEV and MAV", None, "lifting/workouts/"),
    ("Sleep", "Intervals.icu wellness", "Sleep score", "wellness/"),
    ("HRV", "Intervals.icu wellness", "Against 28-day average", "wellness/"),
    ("Resting HR", "Intervals.icu wellness", "Against 28-day average", "wellness/"),
    ("VO2max", "Intervals.icu wellness, Garmin estimate", "Against 12-month best", "wellness/"),
    ("Steps", "Intervals.icu wellness, from Garmin", None, "wellness/"),
]


def _sync_results() -> dict:
    path = loaders.data_dir() / "state" / "dashboard_sync.json"
    if not path.exists():
        return {}
    try:
        return (json.loads(path.read_text(encoding="utf-8")) or {}).get("results") or {}
    except json.JSONDecodeError:
        return {}


def _status(source: str, default: str, results: dict) -> str:
    result = results.get(source) or {}
    if result and not result.get("ok", True):
        return result.get("error") or "Last sync failed"
    return default


def _wellness_note(today: date) -> str:
    sleep = loaders.load_wellness_series("sleepScore")
    hrv = loaders.load_wellness_series("hrv")
    stale = [s for s in (sleep, hrv) if s and (today - s[-1][0]).days > 3]
    if stale and len(stale) == 2 and sleep[-1][0] == hrv[-1][0]:
        return f"Sleep and HRV stopped on {scores.short_date(sleep[-1][0])}"
    if sleep and (today - sleep[-1][0]).days > 3:
        return f"Sleep stopped on {scores.short_date(sleep[-1][0])}"
    if hrv and (today - hrv[-1][0]).days > 3:
        return f"HRV stopped on {scores.short_date(hrv[-1][0])}"
    return "From Garmin and Polar Loop"


def _short_time(value: Any) -> Optional[str]:
    if not value:
        return None
    moment = value if isinstance(value, datetime) else datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    if moment.tzinfo is None:
        # Sync state files store naive UTC.
        moment = moment.replace(tzinfo=timezone.utc)
    moment = moment.astimezone()
    return f"{scores.short_date(moment.date())}, {moment:%H:%M}"


def sources_page(today: date, google_production: bool) -> dict:
    results = _sync_results()
    activities = section(loaders.load_activities)
    acts = activities if isinstance(activities, list) else []
    workouts = _safe(lambda: LiftingStore().load_workouts(), [])
    hevy = section(loaders.load_hevy_state)
    history = section(loaders.load_training_history)
    wellness_state = section(loaders.load_wellness_state)
    has_key = bool(os.environ.get("INTERVALS_ICU_API_KEY") and os.environ.get("INTERVALS_ICU_ATHLETE_ID"))
    latest_lift = max((w.local_date for w in workouts), default=None)
    wellness_days = _safe(lambda: sorted(
        d for field in ("restingHR", "hrv", "sleepScore", "vo2max")
        for d, _ in loaders.load_wellness_series(field)
    ), [])
    token = loaders.data_dir() / "google_calendar" / "token.json"
    token_time = datetime.fromtimestamp(token.stat().st_mtime).astimezone() if token.exists() else None
    connections = [
        {"source": "Strava", "provides": "Runs and activities", "provides_note": "",
         "status": _status("Strava", "Connected" if history.get("last_strava_sync_at") else "Not connected", results),
         "note": "", "last_sync": _short_time(history.get("last_strava_sync_at")), "last_sync_note": "",
         "latest": scores.short_date(_d(acts[-1]["date"])) if acts else None, "records": len(acts)},
        {"source": "Hevy", "provides": "Lifting sessions and program", "provides_note": "",
         "status": _status("Hevy", "Connected" if hevy.get("last_sync_at") else "Not connected", results),
         "note": "Read only", "last_sync": _short_time(hevy.get("last_sync_at")), "last_sync_note": "",
         "latest": scores.short_date(latest_lift) if latest_lift else None, "records": len(workouts)},
        {"source": "Intervals.icu", "provides": "Resting HR, VO2max, sleep, HRV, steps",
         "provides_note": _safe(lambda: _wellness_note(today), ""),
         "status": _status("Intervals.icu", "Connected" if has_key else "Not connected", results),
         "note": "Read only" if has_key else "API key missing",
         "last_sync": _short_time(wellness_state.get("last_sync_at")), "last_sync_note": "",
         "latest": scores.short_date(wellness_days[-1]) if wellness_days else None,
         "records": len(set(wellness_days)) or None},
        {"source": "Google Calendar", "provides": "Receives plan sessions", "provides_note": "",
         "status": "Connected" if token_time else "Not connected",
         "note": "" if google_production else "App in Testing mode",
         "last_sync": _short_time(token_time), "last_sync_note": "Token refresh" if token_time else "",
         "latest": None, "records": None},
    ]
    return {
        "connections": connections,
        "malformed": loaders.scan_malformed(),
        "calculations": [
            {"number": n, "calculation": c, "score": s, "stored_in": p} for n, c, s, p in CALCULATIONS
        ],
    }
```

The `section` wrapper can return an error dict for `history`, `hevy`, and `wellness_state`. `.get` on those dicts returns `None`, which correctly displays as not connected while `malformed` names the bad file.

Note: `tests/unit/dashboard_helpers.py` Upper A's set 30 kg × 10 reps gives an estimated 1RM of 40.0.

- [ ] **Step 4: Run test to verify it passes**

Run: `poetry run pytest tests/unit/test_dashboard_progress_sources.py -q`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add resilio/dashboard/read_model.py tests/unit/test_dashboard_progress_sources.py
git commit -m "feat(dashboard): build Progress and Sources page data"
```

---

### Task 10: Wellness client and sync command

**Files:**
- Create: `resilio/core/intervals.py`, `resilio/cli/commands/wellness.py`
- Modify: `resilio/cli/__init__.py`
- Test: `tests/unit/test_intervals.py`

**Security flag:** `security`

**Does NOT cover:** Intervals.icu activities or any write. The client exposes one GET method only.

- [ ] **Step 1: Write failing test**

```python
from datetime import date

import pytest
import requests
import yaml
from typer.testing import CliRunner

from resilio.cli import app
from resilio.core import intervals

SECRET = "super-secret-value"


class FakeResponse:
    def __init__(self, status, payload=None):
        self.status_code = status
        self._payload = payload

    def json(self):
        return self._payload


@pytest.fixture
def root(tmp_path, monkeypatch):
    (tmp_path / ".git").mkdir()
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("INTERVALS_ICU_API_KEY", SECRET)
    monkeypatch.setenv("INTERVALS_ICU_ATHLETE_ID", "i1")
    return tmp_path


def fake_get(payload, status=200, seen=None):
    def _get(url, params=None, auth=None, timeout=None):
        if seen is not None:
            seen.update(url=url, params=params, auth=auth)
        return FakeResponse(status, payload)
    return _get


def test_sync_writes_month_files_with_only_kept_fields(root, monkeypatch):
    seen = {}
    rows = [
        {"id": "2030-01-15", "restingHR": 58, "hrv": None, "ctl": 9.0, "vo2max": 46.0},
        {"id": "2030-02-01", "restingHR": 60},
    ]
    monkeypatch.setattr(intervals.requests, "get", fake_get(rows, seen=seen))
    report = intervals.sync_wellness(today=date(2030, 2, 1), full=True)
    assert report == {"days": 2, "oldest": "2029-02-01", "newest": "2030-02-01"}
    assert seen["url"].endswith("/athlete/i1/wellness")
    assert seen["auth"] == ("API_KEY", SECRET)
    january = yaml.safe_load((root / "data/wellness/2030-01.yaml").read_text(encoding="utf-8"))
    assert january["days"]["2030-01-15"] == {"restingHR": 58, "vo2max": 46.0}
    state = yaml.safe_load((root / "data/wellness/sync_state.yaml").read_text(encoding="utf-8"))
    assert state["last_sync_at"]


def test_incremental_overwrites_recent_days_and_keeps_old(root, monkeypatch):
    monkeypatch.setattr(intervals.requests, "get", fake_get([{"id": "2030-01-15", "restingHR": 58}]))
    intervals.sync_wellness(today=date(2030, 1, 16), full=True)
    monkeypatch.setattr(intervals.requests, "get", fake_get([{"id": "2030-01-16", "restingHR": 57}]))
    report = intervals.sync_wellness(today=date(2030, 1, 16))
    assert report["oldest"] == "2030-01-02"
    days = yaml.safe_load((root / "data/wellness/2030-01.yaml").read_text(encoding="utf-8"))["days"]
    assert set(days) == {"2030-01-15", "2030-01-16"}


@pytest.mark.parametrize(
    "status,error_type",
    [(401, "auth"), (403, "auth"), (429, "rate_limit"), (500, "network")],
)
def test_http_errors_are_typed_and_secret_free(root, monkeypatch, status, error_type):
    monkeypatch.setattr(intervals.requests, "get", fake_get({}, status=status))
    with pytest.raises(intervals.IntervalsError) as err:
        intervals.sync_wellness(today=date(2030, 1, 16))
    assert err.value.error_type == error_type
    assert SECRET not in str(err.value)


def test_network_failure_is_typed(root, monkeypatch):
    def boom(*args, **kwargs):
        raise requests.ConnectionError(f"boom {SECRET}")

    monkeypatch.setattr(intervals.requests, "get", boom)
    with pytest.raises(intervals.IntervalsError) as err:
        intervals.sync_wellness(today=date(2030, 1, 16))
    assert err.value.error_type == "network"
    assert SECRET not in str(err.value)


def test_missing_key_is_config_error(root, monkeypatch):
    monkeypatch.delenv("INTERVALS_ICU_API_KEY")
    with pytest.raises(intervals.IntervalsError) as err:
        intervals.sync_wellness(today=date(2030, 1, 16))
    assert err.value.error_type == "config"


def test_cli_outputs_envelope_without_secret(root, monkeypatch):
    monkeypatch.setattr(intervals.requests, "get", fake_get([{"id": "2030-01-15", "restingHR": 58}]))
    result = CliRunner().invoke(app, ["wellness", "sync"])
    assert result.exit_code == 0
    assert '"ok": true' in result.stdout
    assert SECRET not in result.stdout
```

- [ ] **Step 2: Run test to verify it fails**

Run: `poetry run pytest tests/unit/test_intervals.py -q`
Expected: FAIL with `ImportError` on `resilio.core.intervals`.

- [ ] **Step 3: Implement `resilio/core/intervals.py`**

```python
"""Read wellness data from Intervals.icu into data/wellness/. Read-only."""
from __future__ import annotations

import os
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Optional

import requests
import yaml

from resilio.core.config import get_repo_root

BASE_URL = "https://intervals.icu/api/v1"
#: Intervals.icu authenticates with this literal username and the key as password.
BASIC_USER = "API_KEY"
KEPT_FIELDS = ("restingHR", "hrv", "sleepSecs", "sleepScore", "avgSleepingHR", "vo2max", "steps")
FULL_DAYS = 365
RECENT_DAYS = 14


class IntervalsError(Exception):
    """A failed Intervals.icu request. Messages never contain credentials."""

    def __init__(self, error_type: str, message: str) -> None:
        super().__init__(message)
        self.error_type = error_type
        self.message = message


def _wellness_dir() -> Path:
    return get_repo_root() / "data" / "wellness"


def _credentials() -> tuple[str, str]:
    key = (os.environ.get("INTERVALS_ICU_API_KEY") or "").strip()
    athlete = (os.environ.get("INTERVALS_ICU_ATHLETE_ID") or "").strip()
    if not key or not athlete:
        raise IntervalsError(
            "config", "Set INTERVALS_ICU_API_KEY and INTERVALS_ICU_ATHLETE_ID as environment variables."
        )
    return key, athlete


def _fetch(oldest: date, newest: date) -> list[dict]:
    key, athlete = _credentials()
    try:
        response = requests.get(
            f"{BASE_URL}/athlete/{athlete}/wellness",
            params={"oldest": oldest.isoformat(), "newest": newest.isoformat()},
            auth=(BASIC_USER, key),
            timeout=30,
        )
    except requests.RequestException:
        raise IntervalsError("network", "Couldn't reach Intervals.icu.") from None
    if response.status_code in (401, 403):
        raise IntervalsError("auth", "Intervals.icu rejected the API key.")
    if response.status_code == 429:
        raise IntervalsError("rate_limit", "Rate limited. Try again in 15 minutes.")
    if response.status_code != 200:
        raise IntervalsError("network", f"Intervals.icu returned {response.status_code}.")
    rows = response.json()
    return rows if isinstance(rows, list) else []


def _dump(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(yaml.safe_dump(data, sort_keys=True), encoding="utf-8")
    tmp.replace(path)


def _store(rows: list[dict]) -> None:
    months: dict[str, dict[str, dict]] = {}
    for row in rows:
        day = str(row.get("id"))
        kept = {f: row[f] for f in KEPT_FIELDS if row.get(f) is not None}
        months.setdefault(day[:7], {})[day] = kept
    for month, days in months.items():
        path = _wellness_dir() / f"{month}.yaml"
        existing = yaml.safe_load(path.read_text(encoding="utf-8")) if path.exists() else {}
        merged = (existing or {}).get("days") or {}
        merged.update(days)
        _dump(path, {"days": merged})


def sync_wellness(today: Optional[date] = None, full: bool = False) -> dict:
    today = today or date.today()
    first_run = not (_wellness_dir() / "sync_state.yaml").exists()
    span = FULL_DAYS if full or first_run else RECENT_DAYS
    oldest = today - timedelta(days=span)
    rows = _fetch(oldest, today)
    _store(rows)
    _dump(_wellness_dir() / "sync_state.yaml",
          {"last_sync_at": datetime.now(timezone.utc).isoformat()})
    return {"days": len(rows), "oldest": oldest.isoformat(), "newest": today.isoformat()}
```

Fix the test expectation if needed: `date(2030, 2, 1) - 365 days` is `2029-02-01`, and `date(2030, 1, 16) - 14 days` is `2030-01-02`. Both are computed by the test run, not by hand.

- [ ] **Step 4: Implement `resilio/cli/commands/wellness.py`**

```python
"""resilio wellness - read wellness data from Intervals.icu."""
from __future__ import annotations

import typer

from resilio.cli.errors import get_exit_code_from_envelope
from resilio.cli.output import create_error_envelope, create_success_envelope, output_json
from resilio.core.intervals import IntervalsError, sync_wellness

app = typer.Typer(help="Wellness data from Intervals.icu")


@app.command("sync")
def sync_command(
    full: bool = typer.Option(False, "--full", help="Fetch the last 12 months"),
) -> None:
    """Fetch wellness days into data/wellness/."""
    try:
        report = sync_wellness(full=full)
        envelope = create_success_envelope(f"Synced {report['days']} wellness days.", report)
    except IntervalsError as exc:
        envelope = create_error_envelope(exc.error_type, exc.message)
    output_json(envelope)
    raise typer.Exit(code=get_exit_code_from_envelope(envelope))
```

- [ ] **Step 5: Register the commands in `resilio/cli/__init__.py`**

Add `wellness` to the `from resilio.cli.commands import ...` line, then add below the existing `add_typer` calls:

```python
app.add_typer(wellness.app, name="wellness", help="Wellness data from Intervals.icu")
```

- [ ] **Step 6: Run test to verify it passes**

Run: `poetry run pytest tests/unit/test_intervals.py -q`
Expected: PASS. If `get_exit_code_from_envelope` maps `rate_limit` or `network` differently, keep its mapping.

- [ ] **Step 7: Commit**

```bash
git add resilio/core/intervals.py resilio/cli/commands/wellness.py resilio/cli/__init__.py tests/unit/test_intervals.py
git commit -m "feat(wellness): sync Intervals.icu wellness read-only"
```

---

### Task 11: Sync run with lock

**Files:**
- Create: `resilio/dashboard/sync.py`
- Test: `tests/unit/test_dashboard_sync.py`

**Security flag:** `security`

**Does NOT cover:** coach-session CLI syncs. Those do not take this lock, as accepted in the spec's failure review.

- [ ] **Step 1: Write failing test**

```python
import ast
import json
from pathlib import Path
from types import SimpleNamespace

import pytest

from resilio.core.intervals import IntervalsError
from resilio.dashboard import sync
from tests.unit.dashboard_helpers import athlete  # noqa: F401

DASHBOARD = Path(sync.__file__).parent


@pytest.fixture
def ok_sources(monkeypatch):
    monkeypatch.setattr(sync, "sync_strava", lambda: SimpleNamespace(rate_limited=False))
    monkeypatch.setattr(sync, "sync_lifting", lambda: SimpleNamespace())
    monkeypatch.setattr(sync, "is_lift_error", lambda r: False)
    monkeypatch.setattr(sync, "sync_wellness", lambda: {"days": 1})


def _state(root):
    return json.loads((root / "data" / "state" / "dashboard_sync.json").read_text(encoding="utf-8"))


def test_all_sources_succeed(athlete, ok_sources):
    result = sync.run_sync()
    assert result == {
        "Strava": {"ok": True, "error": None},
        "Hevy": {"ok": True, "error": None},
        "Intervals.icu": {"ok": True, "error": None},
    }
    assert _state(athlete)["results"] == result
    assert not sync.lock_path().exists()


def test_one_failure_does_not_stop_others(athlete, ok_sources, monkeypatch):
    def fail():
        raise IntervalsError("rate_limit", "Rate limited. Try again in 15 minutes.")

    monkeypatch.setattr(sync, "sync_wellness", fail)
    called = []
    monkeypatch.setattr(sync, "sync_lifting", lambda: called.append("hevy") or SimpleNamespace())
    result = sync.run_sync()
    assert called == ["hevy"]
    assert result["Intervals.icu"] == {"ok": False, "error": "Rate limited. Try again in 15 minutes."}
    assert result["Strava"]["ok"] is True


def test_strava_rate_limit_reported(athlete, ok_sources, monkeypatch):
    monkeypatch.setattr(sync, "sync_strava", lambda: SimpleNamespace(rate_limited=True))
    assert sync.run_sync()["Strava"] == {"ok": False, "error": "Rate limited. Try again in 15 minutes."}


def test_unexpected_exception_message_is_not_exposed(athlete, ok_sources, monkeypatch):
    def boom():
        raise RuntimeError("token=abc123")

    monkeypatch.setattr(sync, "sync_lifting", boom)
    assert sync.run_sync()["Hevy"] == {"ok": False, "error": "Last sync failed"}


def test_overlap_raises(athlete, ok_sources):
    path = sync.lock_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("x", encoding="utf-8")
    with pytest.raises(sync.SyncRunning):
        sync.run_sync()


def test_stale_lock_is_replaced(athlete, ok_sources):
    import os
    import time

    path = sync.lock_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("x", encoding="utf-8")
    old = time.time() - 3600
    os.utime(path, (old, old))
    assert sync.run_sync()["Strava"]["ok"] is True


FORBIDDEN = {"push_lifting_week", "create_routine", "update_routine", "create_routine_folder", "push", "push_week"}


def test_dashboard_package_has_no_hevy_write_path():
    for path in DASHBOARD.glob("*.py"):
        tree = ast.parse(path.read_text(encoding="utf-8"))
        names = {n.name for n in ast.walk(tree) if isinstance(n, ast.alias)}
        names |= {n.attr for n in ast.walk(tree) if isinstance(n, ast.Attribute)}
        names |= {n.id for n in ast.walk(tree) if isinstance(n, ast.Name)}
        modules = {n.module for n in ast.walk(tree) if isinstance(n, ast.ImportFrom)}
        assert not names & FORBIDDEN, f"{path.name}: {names & FORBIDDEN}"
        assert "resilio.core.lifting.push" not in modules, path.name
```

- [ ] **Step 2: Run test to verify it fails**

Run: `poetry run pytest tests/unit/test_dashboard_sync.py -q`
Expected: FAIL with `ImportError` on `sync`.

- [ ] **Step 3: Implement `resilio/dashboard/sync.py`**

```python
"""Run the read-only syncs behind the dashboard's Sync now button."""
from __future__ import annotations

import json
import logging
import os
import time
from pathlib import Path
from typing import Callable, Optional

from resilio.api.lifting import is_lift_error, sync_lifting
from resilio.api.sync import sync_strava
from resilio.core.intervals import IntervalsError, sync_wellness
from resilio.dashboard.loaders import data_dir

logger = logging.getLogger(__name__)
STALE_LOCK_SECONDS = 1800
RATE_LIMITED = "Rate limited. Try again in 15 minutes."


class SyncRunning(Exception):
    """Another dashboard sync is in progress."""


def lock_path() -> Path:
    return data_dir() / "state" / "dashboard_sync.lock"


def _acquire(path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists() and time.time() - path.stat().st_mtime > STALE_LOCK_SECONDS:
        path.unlink(missing_ok=True)
    try:
        os.close(os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY))
    except FileExistsError:
        raise SyncRunning from None


def _strava() -> Optional[str]:
    report = sync_strava()
    if getattr(report, "rate_limited", False):
        return RATE_LIMITED
    if hasattr(report, "error_type"):
        return "Rate limited. Try again in 15 minutes." if report.error_type == "rate_limit" else "Last sync failed"
    return None


def _hevy() -> Optional[str]:
    report = sync_lifting()
    if is_lift_error(report):
        return RATE_LIMITED if report.error_type == "rate_limit" else "Last sync failed"
    return None


def _wellness() -> Optional[str]:
    try:
        sync_wellness()
    except IntervalsError as exc:
        # A missing key is shown as Not connected, not as a failed sync.
        return None if exc.error_type == "config" else exc.message
    return None


def _attempt(name: str, step: Callable[[], Optional[str]]) -> dict:
    try:
        error = step()
    except Exception:
        # Exception text can hold tokens, so it never reaches the log or the UI.
        logger.warning("Dashboard sync failed for %s", name)
        error = "Last sync failed"
    return {"ok": error is None, "error": error}


def run_sync() -> dict:
    path = lock_path()
    _acquire(path)
    try:
        results = {
            "Strava": _attempt("Strava", _strava),
            "Hevy": _attempt("Hevy", _hevy),
            "Intervals.icu": _attempt("Intervals.icu", _wellness),
        }
        state = data_dir() / "state" / "dashboard_sync.json"
        state.write_text(json.dumps({"results": results}), encoding="utf-8")
        return results
    finally:
        path.unlink(missing_ok=True)
```

- [ ] **Step 4: Run test to verify it passes**

Run: `poetry run pytest tests/unit/test_dashboard_sync.py -q`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add resilio/dashboard/sync.py tests/unit/test_dashboard_sync.py
git commit -m "feat(dashboard): run read-only syncs with a lock"
```

---

### Task 12: Server and access protection

**Files:**
- Create: `resilio/dashboard/server.py`
- Test: `tests/unit/test_dashboard_server.py`

**Security flag:** `security`

**Does NOT cover:** other local users on the same PC, who can reach `127.0.0.1`. The Tailscale login check applies only when a request carries the Tailscale name or header.

- [ ] **Step 1: Write failing test**

```python
import pytest
from fastapi.testclient import TestClient

from resilio.dashboard import server, sync
from tests.unit.dashboard_helpers import athlete, TODAY  # noqa: F401

LOCAL = "127.0.0.1:8420"
TAILNET = "pc.example.ts.net"
LOGIN = "me@example.com"


@pytest.fixture
def client(athlete, tmp_path):
    static = tmp_path / "static"
    static.mkdir()
    (static / "index.html").write_text("<h1>app</h1>", encoding="utf-8")
    app = server.create_app(
        static_dir=static, port=8420, tailscale_host=TAILNET, tailscale_logins={LOGIN}, today=lambda: TODAY,
    )
    return TestClient(app, base_url=f"http://{LOCAL}")


def test_get_routes_return_envelope(client):
    for path in ("/api/today", "/api/calendar?month=2030-01", "/api/plan", "/api/progress", "/api/sources"):
        response = client.get(path)
        assert response.status_code == 200, path
        body = response.json()
        assert body["ok"] is True and body["schema_version"] == "1.0"


def test_static_index_served(client):
    assert "app" in client.get("/").text


def test_no_cors_headers(client):
    response = client.get("/api/today", headers={"Origin": "http://evil.test"})
    assert "access-control-allow-origin" not in response.headers


def test_unknown_host_rejected(client):
    assert client.get("/api/today", headers={"Host": "evil.test"}).status_code == 403
    assert client.get("/api/today", headers={"Host": "localhost:8420"}).status_code == 403


def test_tailscale_requires_allowed_login(client):
    assert client.get("/api/today", headers={"Host": TAILNET}).status_code == 403
    bad = {"Host": TAILNET, "Tailscale-User-Login": "other@example.com"}
    assert client.get("/api/today", headers=bad).status_code == 403
    ok = {"Host": TAILNET, "Tailscale-User-Login": LOGIN}
    assert client.get("/api/today", headers=ok).status_code == 200


def test_login_header_on_local_host_must_also_match(client):
    bad = {"Tailscale-User-Login": "other@example.com"}
    assert client.get("/api/today", headers=bad).status_code == 403


@pytest.mark.parametrize("method", ["put", "patch", "delete"])
def test_other_methods_rejected(client, method):
    assert getattr(client, method)("/api/today").status_code == 405


def test_post_elsewhere_rejected(client):
    assert client.post("/api/today").status_code == 405


SYNC_HEADERS = {"Origin": f"http://{LOCAL}", "X-Resilio-Sync": "1"}


def test_sync_requires_origin_and_header(client, monkeypatch):
    monkeypatch.setattr(server, "run_sync", lambda: {"Strava": {"ok": True, "error": None}})
    assert client.post("/api/sync").status_code == 403
    assert client.post("/api/sync", headers={"X-Resilio-Sync": "1"}).status_code == 403
    assert client.post("/api/sync", headers={"Origin": f"http://{LOCAL}"}).status_code == 403
    assert client.post("/api/sync", headers={**SYNC_HEADERS, "Origin": "http://evil.test"}).status_code == 403
    response = client.post("/api/sync", headers=SYNC_HEADERS)
    assert response.status_code == 200
    assert response.json()["data"]["results"]["Strava"]["ok"] is True


def test_sync_overlap_returns_409(client, monkeypatch):
    def running():
        raise sync.SyncRunning

    monkeypatch.setattr(server, "run_sync", running)
    assert client.post("/api/sync", headers=SYNC_HEADERS).status_code == 409


def test_bad_month_is_client_error(client):
    assert client.get("/api/calendar?month=nope").status_code == 400
```

- [ ] **Step 2: Run test to verify it fails**

Run: `poetry run pytest tests/unit/test_dashboard_server.py -q`
Expected: FAIL with `ImportError` on `server`.

- [ ] **Step 3: Implement `resilio/dashboard/server.py`**

```python
"""Serve dashboard data and the built UI on 127.0.0.1."""
from __future__ import annotations

from dataclasses import asdict
from datetime import date
from pathlib import Path
from typing import Callable, Optional

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from resilio.cli.output import create_error_envelope, create_success_envelope, to_json_serializable
from resilio.dashboard import read_model
from resilio.dashboard.sync import SyncRunning, run_sync

SYNC_PATH = "/api/sync"
SAFE_METHODS = {"GET", "HEAD"}


def _reply(envelope, status: int = 200) -> JSONResponse:
    return JSONResponse(to_json_serializable(asdict(envelope)), status_code=status)


def _ok(data, message: str = "ok") -> JSONResponse:
    return _reply(create_success_envelope(message, data))


def _error(error_type: str, message: str, status: int) -> JSONResponse:
    return _reply(create_error_envelope(error_type, message), status)


def create_app(
    static_dir: Path,
    port: int,
    tailscale_host: Optional[str] = None,
    tailscale_logins: Optional[set[str]] = None,
    google_production: bool = False,
    today: Callable[[], date] = date.today,
) -> FastAPI:
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    local_host = f"127.0.0.1:{port}"
    allowed_hosts = {local_host}
    if tailscale_host:
        allowed_hosts.add(tailscale_host)
    logins = tailscale_logins or set()

    @app.middleware("http")
    async def guard(request: Request, call_next):
        host = request.headers.get("host", "")
        if host not in allowed_hosts:
            return _error("forbidden", "Unknown host.", 403)
        login = request.headers.get("tailscale-user-login")
        if (host == tailscale_host or login) and login not in logins:
            return _error("forbidden", "This account can't open the dashboard.", 403)
        method, path = request.method, request.url.path
        if method not in SAFE_METHODS and not (method == "POST" and path == SYNC_PATH):
            return _error("method", "Not allowed.", 405)
        if method == "POST":
            origins = {f"http://{host}", f"https://{host}"}
            if request.headers.get("origin") not in origins or request.headers.get("x-resilio-sync") != "1":
                return _error("forbidden", "Sync must come from the dashboard.", 403)
        return await call_next(request)

    @app.get("/api/today")
    def get_today():
        return _ok(read_model.today_page(today()))

    @app.get("/api/calendar")
    def get_calendar(month: Optional[str] = None):
        day = today()
        data = read_model.calendar_page(month or day.strftime("%Y-%m"), day)
        if data.get("error"):
            return _error("validation", data["error"], 400)
        return _ok(data)

    @app.get("/api/plan")
    def get_plan():
        return _ok(read_model.plan_page(today()))

    @app.get("/api/progress")
    def get_progress():
        return _ok(read_model.progress_page(today()))

    @app.get("/api/sources")
    def get_sources():
        return _ok(read_model.sources_page(today(), google_production))

    @app.post(SYNC_PATH)
    def post_sync():
        try:
            return _ok({"results": run_sync()}, "Sync finished")
        except SyncRunning:
            return _error("busy", "A sync is already running.", 409)

    app.mount("/", StaticFiles(directory=static_dir, html=True), name="ui")
    return app
```

- [ ] **Step 4: Run test to verify it passes**

Run: `poetry run pytest tests/unit/test_dashboard_server.py -q`
Expected: PASS. If `TestClient` overrides the `Host` header, confirm with `base_url` as written; a request with no explicit Host must arrive as `127.0.0.1:8420`.

- [ ] **Step 5: Commit**

```bash
git add resilio/dashboard/server.py tests/unit/test_dashboard_server.py
git commit -m "feat(dashboard): serve page data with access protection"
```

---

### Task 13: Serve command

**Files:**
- Create: `resilio/cli/commands/dashboard.py`
- Modify: `resilio/cli/__init__.py`
- Test: `tests/unit/test_dashboard_cli.py`

**Security flag:** `security`

**Does NOT cover:** auto-start at Windows logon. That needs a separate approval from the athlete.

- [ ] **Step 1: Write failing test**

```python
from pathlib import Path

from typer.testing import CliRunner

from resilio.cli import app
from resilio.cli.commands import dashboard as command


def test_missing_build_stops_with_command(monkeypatch, tmp_path):
    monkeypatch.setattr(command, "STATIC_DIR", tmp_path / "missing")
    result = CliRunner().invoke(app, ["dashboard", "serve"])
    assert result.exit_code != 0
    assert "pnpm --filter @resilio/dashboard build" in result.stdout


def test_serve_binds_loopback_only(monkeypatch, tmp_path):
    static = tmp_path / "static"
    static.mkdir()
    (static / "index.html").write_text("x", encoding="utf-8")
    monkeypatch.setattr(command, "STATIC_DIR", static)
    seen = {}
    monkeypatch.setattr(command.uvicorn, "run", lambda app, host, port, **kw: seen.update(host=host, port=port))
    result = CliRunner().invoke(app, ["dashboard", "serve", "--port", "8421"])
    assert result.exit_code == 0
    assert seen == {"host": "127.0.0.1", "port": 8421}
    assert "http://127.0.0.1:8421" in result.stdout


def test_tailscale_host_requires_login(monkeypatch, tmp_path):
    static = tmp_path / "static"
    static.mkdir()
    (static / "index.html").write_text("x", encoding="utf-8")
    monkeypatch.setattr(command, "STATIC_DIR", static)
    result = CliRunner().invoke(app, ["dashboard", "serve", "--tailscale-host", "pc.example.ts.net"])
    assert result.exit_code != 0
    assert "--tailscale-login" in result.stdout
```

- [ ] **Step 2: Run test to verify it fails**

Run: `poetry run pytest tests/unit/test_dashboard_cli.py -q`
Expected: FAIL with `ImportError` on `dashboard`.

- [ ] **Step 3: Implement `resilio/cli/commands/dashboard.py`**

```python
"""resilio dashboard - serve the personal dashboard on this machine."""
from __future__ import annotations

from datetime import date, datetime
from pathlib import Path
from typing import Optional
from zoneinfo import ZoneInfo

import typer
import uvicorn

from resilio.cli.output import create_error_envelope, create_success_envelope, output_json
from resilio.core.config import ConfigError, load_config
from resilio.dashboard.server import create_app

app = typer.Typer(help="Personal dashboard")
STATIC_DIR = Path(__file__).resolve().parents[2] / "dashboard" / "static"
DEFAULT_PORT = 8420


def _today_fn():
    config = load_config()
    tz = None if isinstance(config, ConfigError) else getattr(
        getattr(config.settings, "google_calendar", None), "timezone", None
    )

    def today() -> date:
        return datetime.now(ZoneInfo(tz)).date() if tz else date.today()

    return today


def _fail(message: str) -> None:
    output_json(create_error_envelope("config", message))
    raise typer.Exit(code=1)


@app.command("serve")
def serve_command(
    port: int = typer.Option(DEFAULT_PORT, "--port"),
    tailscale_host: Optional[str] = typer.Option(None, "--tailscale-host", help="Machine name on the tailnet"),
    tailscale_login: Optional[str] = typer.Option(None, "--tailscale-login", help="Tailscale account allowed in"),
    google_production: bool = typer.Option(False, "--google-production", help="The Google app has been published"),
) -> None:
    """Serve the dashboard on 127.0.0.1."""
    if not (STATIC_DIR / "index.html").exists():
        _fail("The dashboard isn't built. Run: pnpm --filter @resilio/dashboard build")
    if tailscale_host and not tailscale_login:
        _fail("Using --tailscale-host also requires --tailscale-login.")
    application = create_app(
        static_dir=STATIC_DIR,
        port=port,
        tailscale_host=tailscale_host,
        tailscale_logins={tailscale_login} if tailscale_login else set(),
        google_production=google_production,
        today=_today_fn(),
    )
    output_json(create_success_envelope("Dashboard running", {"url": f"http://127.0.0.1:{port}"}))
    uvicorn.run(application, host="127.0.0.1", port=port, log_level="warning")
```

- [ ] **Step 4: Register in `resilio/cli/__init__.py`**

Add `dashboard` to the `from resilio.cli.commands import ...` line, then add:

```python
app.add_typer(dashboard.app, name="dashboard", help="Personal dashboard")
```

- [ ] **Step 5: Run test to verify it passes**

Run: `poetry run pytest tests/unit/test_dashboard_cli.py -q`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add resilio/cli/commands/dashboard.py resilio/cli/__init__.py tests/unit/test_dashboard_cli.py
git commit -m "feat(dashboard): add serve command"
```

---

### Task 14: UI shell, API client, and rings

**Files:**
- Create: `apps/dashboard/package.json`, `apps/dashboard/tsconfig.json`, `apps/dashboard/vite.config.ts`, `apps/dashboard/index.html`, `apps/dashboard/src/main.tsx`, `apps/dashboard/src/App.tsx`, `apps/dashboard/src/api.ts`, `apps/dashboard/src/format.ts`, `apps/dashboard/src/styles.css`, `apps/dashboard/src/components/Ring.tsx`, `apps/dashboard/src/components/Section.tsx`

**Security flag:** `none`

**Does NOT cover:** phone layout, which is a later project.

- [ ] **Step 1: Create `apps/dashboard/package.json`**

```json
{
  "name": "@resilio/dashboard",
  "private": true,
  "version": "0.1.0",
  "type": "module",
  "scripts": {
    "dev": "vite --host 127.0.0.1 --port 5180",
    "typecheck": "tsc --noEmit",
    "build": "tsc --noEmit && vite build"
  },
  "dependencies": {
    "react": "19.2.4",
    "react-dom": "19.2.4",
    "recharts": "^3.8.1"
  },
  "devDependencies": {
    "@types/react": "^19",
    "@types/react-dom": "^19",
    "@vitejs/plugin-react": "^5",
    "typescript": "^5",
    "vite": "^7"
  }
}
```

- [ ] **Step 2: Create `apps/dashboard/tsconfig.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "module": "ESNext",
    "moduleResolution": "bundler",
    "jsx": "react-jsx",
    "strict": true,
    "noUnusedLocals": true,
    "skipLibCheck": true,
    "noEmit": true
  },
  "include": ["src"]
}
```

- [ ] **Step 3: Create `apps/dashboard/vite.config.ts`**

```ts
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  build: { outDir: "../../resilio/dashboard/static", emptyOutDir: true },
  server: { proxy: { "/api": "http://127.0.0.1:8420" } },
});
```

- [ ] **Step 4: Create `apps/dashboard/index.html`**

```html
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>Resilio+</title>
</head>
<body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body>
</html>
```

- [ ] **Step 5: Create `apps/dashboard/src/styles.css`**

```css
:root{--t:#111;--t2:#6b6b6b;--line:#e6e6e6;--soft:#f6f6f6;--bar:#d9d9d9;--g:#2e9e4f;--y:#e5b100;--r:#d6362e;--g-text:#23803f;--y-text:#8a6d00;--r-text:#c32d26}
*{box-sizing:border-box}
body{margin:0;background:#fff;color:var(--t);font:15px/1.45 "Segoe UI",system-ui,-apple-system,sans-serif;font-variant-numeric:tabular-nums}
.page{max-width:1160px;margin:0 auto;padding:0 32px 32px}.page.wide{max-width:1320px}
header.top{display:flex;justify-content:space-between;align-items:center;padding:18px 0;border-bottom:1px solid var(--line)}
.brand{font-weight:600}nav a{margin-left:24px;color:var(--t2);text-decoration:none}nav a.on{color:var(--t);font-weight:600}
.head{display:flex;justify-content:space-between;align-items:center;padding:24px 0 12px}.head h1{font-size:24px;font-weight:600;margin:0}
.lbl{color:var(--t2);margin:0}section.block{padding:24px 0;border-bottom:1px solid var(--line)}section.block:last-of-type{border-bottom:0}
h2{font-size:17px;font-weight:600;margin:0}.sub{color:var(--t2);margin:0 0 10px;font-size:14px}
.notice{color:var(--t2);padding:12px 0}
table{width:100%;border-collapse:collapse}th{font-weight:400;color:var(--t2);font-size:13px;text-align:left;padding:6px 16px 6px 0;border-bottom:1px solid var(--line)}td{padding:9px 16px 9px 0;border-bottom:1px solid var(--line);vertical-align:top}td:last-child,th:last-child{padding-right:0}.r{text-align:right}
small{display:block;color:var(--t2);font-size:13px}
.two{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:48px}
.ring{width:88px;height:88px;flex:none}.ring .track{fill:none;stroke:#ececec;stroke-width:8}.ring .arc{fill:none;stroke-width:8;stroke-linecap:round}.ring text{font:600 24px "Segoe UI",system-ui,sans-serif;fill:var(--t);text-anchor:middle;dominant-baseline:central}.ring text.off{fill:#aaa;font-weight:400}
.ind{display:flex;align-items:center;gap:16px}.ind.stack{flex-direction:column;gap:6px;text-align:center}.ind b{display:block;font-weight:600}.ind span{color:var(--t2)}
```

- [ ] **Step 6: Create `apps/dashboard/src/api.ts`**

```ts
export interface Ring { name: string; raw: string; score: number | null; color: "green" | "yellow" | "red" | null }
export interface ReadError { error: string }
export function isError(value: unknown): value is ReadError {
  return typeof value === "object" && value !== null && "error" in value;
}

interface Envelope<T> { ok: boolean; message: string; data: T }

export async function getPage<T>(path: string): Promise<T> {
  const response = await fetch(path);
  const body = (await response.json()) as Envelope<T>;
  if (!response.ok || !body.ok) throw new Error(body.message || "Couldn't load this page");
  return body.data;
}

export async function runSync(): Promise<void> {
  const response = await fetch("/api/sync", { method: "POST", headers: { "X-Resilio-Sync": "1" } });
  const body = (await response.json()) as Envelope<unknown>;
  if (response.status === 409) throw new Error("A sync is already running");
  if (!response.ok || !body.ok) throw new Error(body.message || "Sync failed");
}
```

A browser sends `Origin` on `POST` from the page itself, which matches the server check.

- [ ] **Step 7: Create `apps/dashboard/src/format.ts`**

```ts
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const FULL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function parts(iso: string): [number, number, number] {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return [y, m, d];
}
function weekday(iso: string): number {
  const [y, m, d] = parts(iso);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
}

export const dayNames = DAYS;
export const dayNum = (iso: string) => parts(iso)[2];
export const shortDate = (iso: string) => { const [, m, d] = parts(iso); return `${d} ${MONTHS[m - 1]}`; };
export const fullDate = (iso: string) => { const [y, m, d] = parts(iso); return `${d} ${MONTHS[m - 1]} ${y}`; };
export const dayShort = (iso: string) => `${DAYS[weekday(iso)]} ${dayNum(iso)}`;
export const dayLong = (iso: string) => `${DAYS[weekday(iso)]} ${fullDate(iso)}`;
export const dayMonth = (iso: string) => { const [, m, d] = parts(iso); return `${DAYS[weekday(iso)]} ${d} ${MONTHS[m - 1]}`; };
export const monthTitle = (ym: string) => { const [y, m] = ym.split("-").map(Number); return `${FULL[m - 1]} ${y}`; };
export function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split("-").map(Number);
  const when = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${when.getUTCFullYear()}-${String(when.getUTCMonth() + 1).padStart(2, "0")}`;
}
export function dateRange(a: string, b: string): string {
  const [, am, ad] = parts(a);
  const [, bm, bd] = parts(b);
  return am === bm ? `${ad}–${bd} ${MONTHS[am - 1]}` : `${ad} ${MONTHS[am - 1]} – ${bd} ${MONTHS[bm - 1]}`;
}
export function clock(seconds: number): string {
  const m = Math.floor(seconds / 60);
  return `${m}:${String(Math.round(seconds % 60)).padStart(2, "0")}`;
}
export function updatedAt(iso: string): string {
  const when = new Date(iso);
  return `${when.getDate()} ${MONTHS[when.getMonth()]}, ${String(when.getHours()).padStart(2, "0")}:${String(when.getMinutes()).padStart(2, "0")}`;
}
```

- [ ] **Step 8: Create `apps/dashboard/src/components/Ring.tsx`**

```tsx
import type { Ring as RingData } from "../api";

const RADIUS = 38;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const COLORS = { green: "var(--g)", yellow: "var(--y)", red: "var(--r)" };

export function Ring({ ring, stacked = false }: { ring: RingData; stacked?: boolean }) {
  const on = ring.score !== null;
  const score = ring.score ?? 0;
  const label = on ? `${ring.name}: ${score} out of 100` : `${ring.name}: no score`;
  return (
    <div className={stacked ? "ind stack" : "ind"}>
      <svg className="ring" viewBox="0 0 96 96" role="img" aria-label={label}>
        <circle className="track" cx="48" cy="48" r={RADIUS} />
        {on && score > 0 && ring.color && (
          <circle className="arc" cx="48" cy="48" r={RADIUS} stroke={COLORS[ring.color]}
            strokeDasharray={`${(score / 100) * CIRCUMFERENCE} ${CIRCUMFERENCE}`} transform="rotate(-90 48 48)" />
        )}
        <text x="48" y="49" className={on ? "" : "off"}>{on ? score : "—"}</text>
      </svg>
      <div><b>{ring.name}</b><span>{ring.raw}</span></div>
    </div>
  );
}
```

- [ ] **Step 9: Create `apps/dashboard/src/components/Section.tsx`**

```tsx
import type { ReactNode } from "react";
import { isError } from "../api";

export function Section<T>({ value, children, empty }: { value: T | { error: string } | null | undefined; children: (v: T) => ReactNode; empty?: string }) {
  if (isError(value)) return <p className="notice">Couldn't read this data</p>;
  if (value === null || value === undefined) return <p className="notice">{empty ?? "No data yet"}</p>;
  return <>{children(value as T)}</>;
}
```

- [ ] **Step 10: Create `apps/dashboard/src/App.tsx`**

```tsx
import { useEffect, useState } from "react";
import { Today } from "./pages/Today";
import { Calendar } from "./pages/Calendar";
import { Plan } from "./pages/Plan";
import { Progress } from "./pages/Progress";
import { Sources } from "./pages/Sources";

const PAGES = { today: "Today", calendar: "Calendar", plan: "Plan", progress: "Progress", sources: "Sources" } as const;
type PageKey = keyof typeof PAGES;

function current(): PageKey {
  const key = window.location.hash.replace("#/", "");
  return key in PAGES ? (key as PageKey) : "today";
}

export function App() {
  const [page, setPage] = useState<PageKey>(current);
  useEffect(() => {
    const change = () => setPage(current());
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  return (
    <div className={page === "calendar" ? "page wide" : "page"}>
      <header className="top">
        <div className="brand">Resilio+</div>
        <nav>
          {(Object.keys(PAGES) as PageKey[]).map((key) => (
            <a key={key} href={`#/${key}`} className={key === page ? "on" : ""} aria-current={key === page ? "page" : undefined}>{PAGES[key]}</a>
          ))}
        </nav>
      </header>
      {page === "today" && <Today />}
      {page === "calendar" && <Calendar />}
      {page === "plan" && <Plan />}
      {page === "progress" && <Progress />}
      {page === "sources" && <Sources />}
    </div>
  );
}
```

- [ ] **Step 11: Create `apps/dashboard/src/main.tsx`**

```tsx
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles.css";

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
```

- [ ] **Step 12: Create a shared loader hook and stub pages to verify the shell**

`apps/dashboard/src/useApi.ts`:
```ts
import { useCallback, useEffect, useState } from "react";
import { getPage } from "./api";

export function useApi<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(() => {
    setError(null);
    getPage<T>(path).then(setData).catch((e: Error) => setError(e.message));
  }, [path]);
  useEffect(reload, [reload]);
  return { data, error, reload };
}
```

For each of `Today`, `Calendar`, `Plan`, `Progress`, `Sources`, create `apps/dashboard/src/pages/<Name>.tsx` with this content, using the page's own name:

```tsx
export function Today() { return <p className="notice">Today</p>; }
```

Tasks 15 to 19 replace these stubs.

- [ ] **Step 13: Install and build**

Run from the worktree root:
```bash
pnpm install --filter @resilio/dashboard...
pnpm --filter @resilio/dashboard build
ls resilio/dashboard/static/index.html
git status --short resilio/dashboard/static | wc -l
```
Expected: build succeeds, the index file exists, and the last command prints `0`. If a peer-version error appears for Vite or the React plugin, use the newest versions compatible with Node 24.

- [ ] **Step 14: Commit**

```bash
git add apps/dashboard pnpm-lock.yaml
git commit -m "feat(dashboard): add UI shell and rings"
```

---

### Task 15: Today page

**Files:**
- Modify: `apps/dashboard/src/pages/Today.tsx`
- Create: `apps/dashboard/src/components/GoalChart.tsx`, `apps/dashboard/src/components/StepsChart.tsx`

**Security flag:** `none`

**Does NOT cover:** phone layout.

- [ ] **Step 1: Create `apps/dashboard/src/components/GoalChart.tsx`**

```tsx
import { clock } from "../format";

interface Point { date: string; seconds: number }
export interface Goal {
  title: string; target_seconds: number; target_date: string; days_left: number;
  now_seconds: number | null; estimate: Point[]; needed: { from: Point; to: Point };
}

const W = 680, H = 210, L = 44, R = 70, T = 12, B = 26;
const ms = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00Z`).getTime();

export function GoalChart({ goal, today }: { goal: Goal; today: string }) {
  const all = [...goal.estimate, goal.needed.from, goal.needed.to];
  const seconds = all.map((p) => p.seconds);
  const top = Math.floor(Math.min(...seconds) / 120) * 120;
  const bottom = Math.ceil(Math.max(...seconds) / 120) * 120 + 60;
  const start = Math.min(...all.map((p) => ms(p.date)));
  const end = ms(goal.target_date);
  const x = (iso: string) => L + ((ms(iso) - start) / (end - start)) * (W - L - R);
  const y = (s: number) => T + ((s - top) / (bottom - top)) * (H - T - B);

  const ticks: number[] = [];
  for (let s = top; s <= bottom; s += 120) ticks.push(s);
  const months: { iso: string; label: string }[] = [];
  const cursor = new Date(start);
  cursor.setUTCDate(1);
  cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  while (cursor.getTime() <= end) {
    months.push({ iso: cursor.toISOString().slice(0, 10), label: cursor.toLocaleString("en", { month: "short", timeZone: "UTC" }) });
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  const last = goal.estimate[goal.estimate.length - 1];
  const summary = `Estimated 10K time ${goal.now_seconds ? clock(goal.now_seconds) : "unknown"} against a goal of ${clock(goal.target_seconds)}.`;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={summary} style={{ marginTop: 12 }}>
      <title>{summary}</title>
      {ticks.map((s) => (
        <g key={s}>
          <line x1={L} x2={W - R} y1={y(s)} y2={y(s)} stroke="var(--line)" />
          <text x={L - 8} y={y(s) + 4} textAnchor="end" fontSize="12" fill="var(--t2)">{clock(s)}</text>
        </g>
      ))}
      {months.map((m) => <text key={m.iso} x={x(m.iso)} y={H - 6} textAnchor="middle" fontSize="12" fill="var(--t2)">{m.label}</text>)}
      <line x1={x(today)} x2={x(today)} y1={T} y2={H - B} stroke="#bbb" />
      <text x={x(today)} y={T - 2} textAnchor="middle" fontSize="11" fill="var(--t2)">Today</text>
      <line x1={x(goal.needed.from.date)} y1={y(goal.needed.from.seconds)} x2={x(goal.needed.to.date)} y2={y(goal.needed.to.seconds)} stroke="#999" strokeWidth="1.5" strokeDasharray="5 4" />
      <text x={(x(today) + x(goal.target_date)) / 2 + 18} y={y((goal.needed.from.seconds + goal.needed.to.seconds) / 2) - 4} fontSize="12" fill="var(--t2)">Needed</text>
      {goal.estimate.slice(1).map((p, i) => (
        <line key={p.date} x1={x(goal.estimate[i].date)} y1={y(goal.estimate[i].seconds)} x2={x(p.date)} y2={y(goal.estimate[i].seconds)} stroke="#111" strokeWidth="2" />
      ))}
      {goal.estimate.map((p) => (
        <circle key={p.date} cx={x(p.date)} cy={y(p.seconds)} r="4" fill="#111"><title>{`${p.date}: ${clock(p.seconds)}`}</title></circle>
      ))}
      {last && <text x={x(last.date) - 8} y={y(last.seconds) + 18} textAnchor="end" fontSize="12" fill="var(--t)">Estimate {clock(last.seconds)}</text>}
      <circle cx={x(goal.target_date)} cy={y(goal.target_seconds)} r="4" fill="#fff" stroke="#111" strokeWidth="2" />
      <text x={x(goal.target_date) + 9} y={y(goal.target_seconds) + 4} fontSize="12" fill="var(--t)">Goal {clock(goal.target_seconds)}</text>
    </svg>
  );
}
```

- [ ] **Step 1b: Create `apps/dashboard/src/components/StepsChart.tsx`**

```tsx
import { dayNames } from "../format";

export interface StepsDay { date: string; steps: number | null }

const W = 360, H = 150, T = 18, B = 22, GAP = 8;

function weekday(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return dayNames[(new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7];
}

function short(steps: number): string {
  return steps >= 1000 ? `${(steps / 1000).toFixed(1)}k` : String(steps);
}

export function StepsChart({ days, today }: { days: StepsDay[]; today: string }) {
  const known = days.filter((d) => d.steps !== null);
  if (known.length === 0) return <p className="lbl" style={{ marginTop: 20 }}>No steps data yet</p>;
  const max = Math.max(...known.map((d) => d.steps as number), 1);
  const step = W / days.length;
  const bar = Math.min(32, step - GAP);
  const y = (v: number) => T + (1 - v / max) * (H - T - B);
  const summary = days.map((d) => `${d.date}: ${d.steps ?? "no data"}`).join(", ");
  return (
    <div style={{ marginTop: 20 }}>
      <p className="lbl" style={{ marginBottom: 4 }}>Steps, last 7 days</p>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`Daily steps. ${summary}`}>
        <line x1="0" x2={W} y1={H - B} y2={H - B} stroke="#c3c2b7" />
        {days.map((d, i) => {
          const cx = step * i + step / 2;
          return (
            <g key={d.date}>
              {d.steps !== null && d.steps > 0 && (
                <>
                  <rect x={cx - bar / 2} y={y(d.steps)} width={bar} height={H - B - y(d.steps)} rx="2" fill={d.date === today ? "#bbb" : "#111"}>
                    <title>{`${d.date}: ${d.steps.toLocaleString("en")} steps`}</title>
                  </rect>
                  <text x={cx} y={y(d.steps) - 4} textAnchor="middle" fontSize="11" fill="var(--t)">{short(d.steps)}</text>
                </>
              )}
              <text x={cx} y={H - 6} textAnchor="middle" fontSize="12" fill={d.date === today ? "var(--t)" : "var(--t2)"}>{weekday(d.date)}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
```

Today's column is grey because its count is still growing.

- [ ] **Step 2: Replace `apps/dashboard/src/pages/Today.tsx`**

```tsx
import type { ReadError, Ring as RingData } from "../api";
import { Ring } from "../components/Ring";
import { Section } from "../components/Section";
import { GoalChart, type Goal } from "../components/GoalChart";
import { StepsChart, type StepsDay } from "../components/StepsChart";
import { clock, dayLong, dayMonth, dayShort, fullDate, updatedAt } from "../format";
import { useApi } from "../useApi";

interface Week { number: number; total: number; km: number; days: { date: string; is_today: boolean; items: { label: string; detail: string }[] }[] }
interface TodayData {
  date: string;
  plan_missing: boolean;
  session: { label: string; next: { label: string; date: string; time: string | null } | null };
  steps: StepsDay[] | ReadError;
  goal: Goal | ReadError | null;
  rings: RingData[] | ReadError;
  week: Week | null;
  updated_at: string | ReadError | null;
}

const css = `
.today-top{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.6fr);gap:48px}
.call{font-size:44px;font-weight:600;line-height:1.15;margin:4px 0 10px}
.goalh{display:flex;justify-content:space-between;align-items:baseline;gap:16px}.gt{font-size:28px;font-weight:600;line-height:1.2;margin:2px 0 0}.gr{text-align:right;color:var(--t2)}.gr b{display:block;color:var(--t);font-weight:600}
.rings4{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:24px}
.wh{display:flex;justify-content:space-between;margin-bottom:12px}.wh b{font-weight:600}
.week{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:8px}.day{padding:10px 12px;border-radius:6px;min-height:118px}.day.now{background:var(--soft)}
.dn{color:var(--t2);font-size:13px;margin-bottom:8px}.day.now .dn{color:var(--t);font-weight:600}.it{margin-bottom:8px}.rest{color:var(--t2)}
.foot{padding-top:14px;color:var(--t2);font-size:13px;display:flex;gap:20px}.foot a{color:inherit;margin-left:auto}`;

export function Today() {
  const { data, error } = useApi<TodayData>("/api/today");
  if (error) return <p className="notice">{error}</p>;
  if (!data) return <p className="notice">Loading</p>;
  const next = data.session.next;
  const updated = typeof data.updated_at === "string" ? data.updated_at : null;
  return (
    <>
      <style>{css}</style>
      <section className="block today-top">
        <div>
          <p className="lbl">{dayLong(data.date)}</p>
          <p className="call">{data.plan_missing ? "No plan" : data.session.label}</p>
          {next && <p style={{ margin: 0 }}><span className="lbl" style={{ display: "inline" }}>Next:</span> {next.label}, {dayMonth(next.date)}{next.time ? `, ${next.time}` : ""}</p>}
          <Section<StepsDay[]> value={data.steps}>
            {(steps) => <StepsChart days={steps} today={data.date} />}
          </Section>
        </div>
        <div>
          <Section<Goal> value={data.goal} empty="No goal set">
            {(goal) => (
              <>
                <div className="goalh">
                  <div><p className="lbl">Goal</p><p className="gt">{goal.title}</p></div>
                  <div className="gr">{goal.now_seconds && <b>Now {clock(goal.now_seconds)}</b>}{fullDate(goal.target_date)} · {goal.days_left} days</div>
                </div>
                <GoalChart goal={goal} today={data.date} />
              </>
            )}
          </Section>
        </div>
      </section>
      <section className="block">
        <Section<RingData[]> value={data.rings}>
          {(rings) => <div className="rings4">{rings.map((r) => <Ring key={r.name} ring={r} />)}</div>}
        </Section>
      </section>
      <section className="block">
        <Section<Week> value={data.week} empty="No week in the plan for today">
          {(week) => (
            <>
              <div className="wh"><b>Week {week.number} of {week.total}</b><span className="lbl">{week.km} km</span></div>
              <div className="week">
                {week.days.map((day) => (
                  <div key={day.date} className={day.is_today ? "day now" : "day"}>
                    <div className="dn">{dayShort(day.date)}</div>
                    {day.items.length === 0 && <div className="rest">Rest</div>}
                    {day.items.map((item) => <div className="it" key={item.label}>{item.label}<small>{item.detail}</small></div>)}
                  </div>
                ))}
              </div>
            </>
          )}
        </Section>
      </section>
      <div className="foot">{updated && <span>Updated {updatedAt(updated)}</span>}<a href="#/sources">Sources</a></div>
    </>
  );
}
```

- [ ] **Step 3: Type check and build**

Run: `pnpm --filter @resilio/dashboard build`
Expected: succeeds with no type errors.

- [ ] **Step 4: Compare with the mockup on real data**

Use the real-data procedure in Task 20, Steps 2 to 3, then open `http://127.0.0.1:8420/#/today`. Compare with `today-v4.html` at desktop width. Expected: same layout and values, plus the steps chart below the Next line, which the mockup does not have. Check that the steps match the `steps` values in `data/wellness/`. The server uses live values, which may differ from the mockup if a sync has run.

- [ ] **Step 5: Commit**

```bash
git add apps/dashboard/src
git commit -m "feat(dashboard): add Today page"
```

---

### Task 16: Calendar page

**Files:**
- Modify: `apps/dashboard/src/pages/Calendar.tsx`

**Security flag:** `none`

**Does NOT cover:** week view and event editing, which are outside the approved design.

- [ ] **Step 1: Replace `apps/dashboard/src/pages/Calendar.tsx`**

```tsx
import { useEffect, useState } from "react";
import { dayMonth, dayNames, dayNum, monthTitle, shiftMonth } from "../format";
import { useApi } from "../useApi";

interface Row { label: string; value: string }
interface Entry { state: "done" | "missed" | "planned" | "extra"; label: string; title: string; detail: { rows: Row[]; exercises: { title: string; scheme: string }[] } }
interface Day { date: string; in_month: boolean; entries: Entry[] }
interface WeekMeta { end: string; number: number; total: number; phase: string; km: number }
interface CalendarData {
  month: string; today: string; range: { first: string; last: string };
  weeks: { plan: { number: number; km: number } | null; days: Day[] }[];
  week_meta: Record<string, WeekMeta>;
}

const MARK = { done: "✓", missed: "✕", planned: "○", extra: "+" };
const STATE = { done: "Done", missed: "Missed", planned: "Planned", extra: "Not in plan" };

const css = `
.bar{display:flex;align-items:center;gap:12px;padding:22px 0 14px}.bar h1{font-size:24px;font-weight:600;margin:0;min-width:190px}
.bar button{font:inherit;background:none;border:1px solid var(--line);border-radius:6px;padding:3px 10px;cursor:pointer;color:var(--t)}.bar button:hover{background:var(--soft)}.bar button:disabled{color:#bbb;cursor:default;background:none}
.lg{margin-left:auto;display:flex;gap:16px;color:var(--t2);font-size:13px}
.layout{display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:32px;align-items:start}
.cal{display:grid;grid-template-columns:62px repeat(7,minmax(0,1fr));border-top:1px solid var(--line);border-left:1px solid var(--line)}
.c{border-right:1px solid var(--line);border-bottom:1px solid var(--line);min-width:0}.hd{padding:6px 8px;color:var(--t2);font-size:13px}
.wk{padding:8px;color:var(--t2);font-size:12px;line-height:1.3}.wk b{display:block;color:var(--t);font-weight:600;font-size:13px}
.dayc{min-height:104px;padding:6px 7px;cursor:pointer;border-right:1px solid var(--line);border-bottom:1px solid var(--line);min-width:0}
.dayc:hover{background:#fafafa}.dayc:focus-visible{outline:2px solid var(--t);outline-offset:-2px}.dayc.out .n{color:#c4c4c4}.dayc.now{background:var(--soft)}.dayc.sel{box-shadow:inset 0 0 0 2px var(--t)}
.n{font-size:13px;color:var(--t2);margin-bottom:4px}.now .n{color:var(--t);font-weight:600}
.e{display:flex;gap:4px;align-items:baseline;white-space:nowrap;font-size:13px;line-height:1.3;margin-bottom:3px;overflow:hidden}.e.planned{color:var(--t2)}.e.missed{color:var(--r-text)}.e i{font-style:normal;flex:none;width:10px;font-size:12px}.e.done i{color:var(--g-text)}
.side h2{font-size:18px}.card{border-top:1px solid var(--line);padding:12px 0}.card h3{font-size:15px;font-weight:600;margin:0 0 2px}.st{font-size:13px;color:var(--t2);margin:0 0 8px}.st.done{color:var(--g-text)}.st.missed{color:var(--r-text)}
dl{display:grid;grid-template-columns:auto 1fr;gap:3px 14px;margin:0;font-size:14px}dt{color:var(--t2)}dd{margin:0;text-align:right}
.exs{list-style:none;margin:8px 0 0;padding:0;font-size:14px}.exs li{display:flex;justify-content:space-between;gap:12px;padding:2px 0}.exs span{color:var(--t2);white-space:nowrap}`;

export function Calendar() {
  const [month, setMonth] = useState<string | null>(null);
  const { data, error } = useApi<CalendarData>(month ? `/api/calendar?month=${month}` : "/api/calendar");
  const [selected, setSelected] = useState<string | null>(null);
  useEffect(() => { if (data && !selected) setSelected(data.today); }, [data, selected]);
  if (error) return <p className="notice">{error}</p>;
  if (!data) return <p className="notice">Loading</p>;

  const allDays = data.weeks.flatMap((w) => w.days);
  const day = allDays.find((d) => d.date === selected);
  const meta = selected ? Object.entries(data.week_meta).find(([start, w]) => start <= selected && selected <= w.end)?.[1] : undefined;
  const open = (date: string) => setSelected(date);

  return (
    <>
      <style>{css}</style>
      <div className="bar">
        <h1>{monthTitle(data.month)}</h1>
        <button aria-label="Previous month" disabled={data.month <= data.range.first} onClick={() => setMonth(shiftMonth(data.month, -1))}>‹</button>
        <button aria-label="Next month" disabled={data.month >= data.range.last} onClick={() => setMonth(shiftMonth(data.month, 1))}>›</button>
        <button onClick={() => { setMonth(data.today.slice(0, 7)); setSelected(data.today); }}>Today</button>
        <div className="lg"><span><span style={{ color: "var(--g-text)" }}>✓</span> Done</span><span><span style={{ color: "var(--r-text)" }}>✕</span> Missed</span><span>○ Planned</span><span>+ Not in plan</span></div>
      </div>
      <div className="layout">
        <div className="cal">
          <div className="c hd" />
          {dayNames.map((n) => <div key={n} className="c hd">{n}</div>)}
          {data.weeks.map((week) => (
            <div key={week.days[0].date} style={{ display: "contents" }}>
              <div className="c wk">{week.plan && <><b>W{week.plan.number}</b>{week.plan.km} km</>}</div>
              {week.days.map((d) => (
                <div key={d.date} role="button" tabIndex={0} aria-label={d.date}
                  className={["dayc", d.in_month ? "" : "out", d.date === data.today ? "now" : "", d.date === selected ? "sel" : ""].join(" ")}
                  onClick={() => open(d.date)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(d.date); } }}>
                  <div className="n">{dayNum(d.date)}</div>
                  {d.entries.map((entry, i) => <div key={i} className={`e ${entry.state}`}><i>{MARK[entry.state]}</i><span>{entry.label}</span></div>)}
                </div>
              ))}
            </div>
          ))}
        </div>
        <aside className="side">
          {selected && <h2>{dayMonth(selected)}</h2>}
          <p className="lbl" style={{ marginBottom: 14 }}>{meta ? `Week ${meta.number} of ${meta.total} · ${meta.phase[0].toUpperCase()}${meta.phase.slice(1)}` : "Outside the plan"}</p>
          {day && day.entries.length === 0 && (
            <div className="card"><p className="lbl">{meta && selected! > data.today ? `Sessions not set yet. Week target: ${meta.km} km.` : "Nothing planned or logged."}</p></div>
          )}
          {!day && <div className="card"><p className="lbl">Select a day in this month.</p></div>}
          {day?.entries.map((entry, i) => (
            <div key={i} className="card">
              <h3>{entry.title}</h3>
              <p className={`st ${entry.state}`}>{STATE[entry.state]}</p>
              {entry.detail.rows.length > 0 && <dl>{entry.detail.rows.map((r) => <div key={r.label + r.value} style={{ display: "contents" }}><dt>{r.label}</dt><dd>{r.value}</dd></div>)}</dl>}
              {entry.detail.exercises.length > 0 && <ul className="exs">{entry.detail.exercises.map((x) => <li key={x.title}>{x.title}<span>{x.scheme}</span></li>)}</ul>}
            </div>
          ))}
        </aside>
      </div>
    </>
  );
}
```

The empty-day text `Sessions not set yet` shows for future days with no generated sessions. A future day that has only target data in a populated week shows it too, which is the approved wording.

- [ ] **Step 2: Build**

Run: `pnpm --filter @resilio/dashboard build`
Expected: succeeds.

- [ ] **Step 3: Compare with `calendar.html`**

With the real-data server from Task 20, open `#/calendar`. Check October and November, a run day, a lifting day, and a day with no sessions. Expected: layout matches, with marks and panel details.

- [ ] **Step 4: Commit**

```bash
git add apps/dashboard/src/pages/Calendar.tsx
git commit -m "feat(dashboard): add Calendar page"
```

---

### Task 17: Plan page

**Files:**
- Modify: `apps/dashboard/src/pages/Plan.tsx`

**Security flag:** `none`

**Does NOT cover:** editing the plan or the Hevy program, which stay read-only.

- [ ] **Step 1: Replace `apps/dashboard/src/pages/Plan.tsx`**

```tsx
import type { ReadError } from "../api";
import { Section } from "../components/Section";
import { dateRange, fullDate } from "../format";
import { useApi } from "../useApi";

interface Week { number: number; start: string; end: string; phase: string; recovery: boolean; planned_km: number; logged_km: number | null; lifting: { focus: string; sets: number } | null }
interface Phase { name: string; first_week: number; last_week: number; weeks: number; current: boolean }
interface Paces { vdot: number; rows: { name: string; pace: string; goal: boolean }[] }
interface Session { name: string; exercise_count: number; groups: { group: string; exercises: string[] }[] }
interface PlanData { plan_missing: boolean; start: string; end: string; current_week: number | null; total_weeks: number; phases: Phase[]; weeks: Week[]; paces: Paces | ReadError; program: Session[] | ReadError }

const css = `
.phases{display:grid;gap:3px;margin-bottom:6px}.ph{background:var(--soft);padding:8px 10px;border-radius:4px;font-size:14px;min-width:0}.ph b{font-weight:600;display:block}.ph span{color:var(--t2);font-size:13px}.ph.on{background:#e9e9e9}
.lg{display:flex;justify-content:flex-end;gap:16px;color:var(--t2);font-size:13px;padding:18px 0 8px}.k{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:5px;vertical-align:-1px}
tr.cur td{background:var(--soft);font-weight:600}.mut{color:var(--t2);font-weight:400}
.track{position:relative;height:10px}.track i{position:absolute;left:0;top:0;bottom:0;border-radius:2px}.track .p{background:var(--bar)}.track .a{background:#111}
.pad10 td,.pad10 th{padding-left:10px;padding-right:10px}
.below{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:48px;padding-top:32px}.below td{padding:7px 0}.below td:last-child{text-align:right}
details{border-bottom:1px solid var(--line);padding:7px 0}summary{display:flex;justify-content:space-between;cursor:pointer;list-style:none}summary::-webkit-details-marker{display:none}summary span{color:var(--t2)}summary b{font-weight:400}summary b:before{content:"›";display:inline-block;width:14px;color:var(--t2)}details[open] summary b:before{transform:rotate(90deg)}
.gr{display:grid;grid-template-columns:92px minmax(0,1fr);gap:6px 12px;margin:8px 0 6px 14px;font-size:14px}.gr>div:nth-child(odd){color:var(--t2)}`;

export function Plan() {
  const { data, error } = useApi<PlanData>("/api/plan");
  if (error) return <p className="notice">{error}</p>;
  if (!data) return <p className="notice">Loading</p>;
  if (data.plan_missing) return <p className="notice">No plan found</p>;
  const max = Math.max(...data.weeks.map((w) => Math.max(w.planned_km, w.logged_km ?? 0)));
  return (
    <>
      <style>{css}</style>
      <div className="head"><h1>10K plan</h1><div className="lbl">{fullDate(data.start)} to {fullDate(data.end)}{data.current_week ? ` · Week ${data.current_week} of ${data.total_weeks}` : ""}</div></div>
      <div className="phases" style={{ gridTemplateColumns: data.phases.map((p) => `${p.weeks}fr`).join(" ") }}>
        {data.phases.map((p) => <div key={p.name} className={p.current ? "ph on" : "ph"}><b>{p.name}</b><span>{p.first_week === p.last_week ? `W${p.first_week}` : `W${p.first_week}–${p.last_week}`}</span></div>)}
      </div>
      <div className="lg"><span><i className="k" style={{ background: "var(--bar)" }} />Planned km</span><span><i className="k" style={{ background: "#111" }} />Logged km</span></div>
      <table className="pad10">
        <thead><tr><th>Week</th><th>Dates</th><th>Phase</th><th style={{ width: "30%" }}>Running</th><th className="r">Planned</th><th className="r">Logged</th><th>Lifting</th><th className="r">Sets</th></tr></thead>
        <tbody>
          {data.weeks.map((w) => (
            <tr key={w.number} className={w.number === data.current_week ? "cur" : ""}>
              <td>W{w.number}</td><td>{dateRange(w.start, w.end)}</td>
              <td>{w.phase}{w.recovery && <span className="mut"> · recovery</span>}</td>
              <td><div className="track" role="img" aria-label={`${w.planned_km} km planned${w.logged_km !== null ? `, ${w.logged_km} km logged` : ""}`}>
                <i className="p" style={{ width: `${(w.planned_km / max) * 100}%` }} />
                {!!w.logged_km && <i className="a" style={{ width: `${(w.logged_km / max) * 100}%` }} />}
              </div></td>
              <td className="r">{w.planned_km}</td>
              <td className="r">{w.logged_km === null ? <span className="mut">—</span> : w.logged_km.toFixed(1)}</td>
              <td>{w.lifting?.focus ?? "—"}</td><td className="r">{w.lifting?.sets ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="below">
        <section>
          <Section<Paces> value={data.paces}>
            {(paces) => (
              <>
                <h2>Running paces</h2><p className="sub">VDOT {paces.vdot}, per km</p>
                <table><tbody>{paces.rows.map((p) => (
                  <tr key={p.name}><td style={p.goal ? { fontWeight: 600 } : undefined}>{p.name}</td><td style={p.goal ? { fontWeight: 600 } : undefined}>{p.pace}</td></tr>
                ))}</tbody></table>
              </>
            )}
          </Section>
        </section>
        <section>
          <h2>Lifting program</h2><p className="sub">Fixed for the mesocycle, from Hevy</p>
          <Section<Session[]> value={data.program}>
            {(program) => program.map((s, i) => (
              <details key={s.name} open={i === 0}>
                <summary><b>{s.name}</b><span>{s.exercise_count} exercises</span></summary>
                <div className="gr">{s.groups.map((g) => (
                  <div key={g.group} style={{ display: "contents" }}><div>{g.group}</div><div>{g.exercises.map((x) => <div key={x}>{x}</div>)}</div></div>
                ))}</div>
              </details>
            ))}
          </Section>
        </section>
      </div>
    </>
  );
}
```

Inside `.gr`, `display: contents` keeps the odd-child rule working on the group labels only if the DOM structure matches. If the group name loses its grey colour in the browser, set the colour directly with `style={{ color: "var(--t2)" }}` on that `div`.

- [ ] **Step 2: Build**

Run: `pnpm --filter @resilio/dashboard build`
Expected: succeeds.

- [ ] **Step 3: Compare with `plan.html`**

With the real-data server, open `#/plan`. Expected: phases, table, paces, and grouped exercises match. `Arms` has no `optional` label.

- [ ] **Step 4: Commit**

```bash
git add apps/dashboard/src/pages/Plan.tsx
git commit -m "feat(dashboard): add Plan page"
```

---

### Task 18: Progress page

**Files:**
- Modify: `apps/dashboard/src/pages/Progress.tsx`

**Security flag:** `none`

**Does NOT cover:** the goal chart, which stays on Today only.

- [ ] **Step 1: Replace `apps/dashboard/src/pages/Progress.tsx`**

```tsx
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { ReadError, Ring as RingData } from "../api";
import { Ring } from "../components/Ring";
import { Section } from "../components/Section";
import { shortDate } from "../format";
import { useApi } from "../useApi";

interface Load { date: string; fitness: number; fatigue: number }
interface Running { start: string; km: number }
interface Strength { name: string; values: number[]; best: number; latest: number }
interface HardSets { week_start: string; week_end: string; groups: { group: string; sets: number; mev: number; mav: number }[] }
interface ProgressData { rings: RingData[] | ReadError; load: Load[] | ReadError; running: Running[] | ReadError; strength: Strength[] | ReadError; hard_sets: HardSets | ReadError | null }

const css = `
.rings6{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:16px}.rings6 .ring{width:80px;height:80px}
.v{display:grid;grid-template-columns:88px 1fr 26px;gap:8px;align-items:center;margin:5px 0;font-size:14px}.vt{position:relative;height:12px;background:var(--soft);border-radius:2px}.vr{position:absolute;top:0;bottom:0;background:#dcdcdc}.vb{position:absolute;left:0;top:4px;height:4px;background:#111;border-radius:2px}.vs{text-align:right}
.key{color:var(--t2);font-size:13px;margin-top:8px}.key i{display:inline-block;width:18px;height:10px;background:#dcdcdc;margin-right:5px;vertical-align:-1px}`;

const AXIS = { fontSize: 12, fill: "#6b6b6b" };

function Spark({ values, label }: { values: number[]; label: string }) {
  const w = 130, h = 26;
  const min = Math.min(...values), max = Math.max(...values);
  const x = (i: number) => (values.length === 1 ? w / 2 : 3 + (i * (w - 8)) / (values.length - 1));
  const y = (v: number) => h - 4 - ((v - min) * (h - 8)) / (max - min || 1);
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={label}>
      <polyline fill="none" stroke="#111" strokeWidth="1.5" points={values.map((v, i) => `${x(i)},${y(v)}`).join(" ")} />
      <circle cx={x(values.length - 1)} cy={y(values[values.length - 1])} r="2.5" fill="#111" />
    </svg>
  );
}

export function Progress() {
  const { data, error } = useApi<ProgressData>("/api/progress");
  if (error) return <p className="notice">{error}</p>;
  if (!data) return <p className="notice">Loading</p>;
  return (
    <>
      <style>{css}</style>
      <div className="head"><h1>Progress</h1><div className="lbl">Last 12 weeks</div></div>
      <section className="block">
        <Section<RingData[]> value={data.rings}>
          {(rings) => <div className="rings6">{rings.map((r) => <Ring key={r.name} ring={r} stacked />)}</div>}
        </Section>
      </section>
      <section className="block two">
        <div>
          <h2>Fitness and fatigue</h2><p className="sub">Training load per day</p>
          <Section<Load[]> value={data.load}>
            {(load) => (
              <ResponsiveContainer width="100%" height={220}>
                <LineChart data={load} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke="#e6e6e6" />
                  <XAxis dataKey="date" tickFormatter={shortDate} tick={AXIS} minTickGap={70} axisLine={{ stroke: "#c3c2b7" }} tickLine={false} />
                  <YAxis tick={AXIS} axisLine={false} tickLine={false} />
                  <Tooltip labelFormatter={(v) => shortDate(String(v))} formatter={(v: number) => v.toFixed(1)} />
                  <Line type="linear" dataKey="fatigue" name="Fatigue" stroke="#999" strokeWidth={1.5} strokeDasharray="5 4" dot={false} isAnimationActive={false} />
                  <Line type="linear" dataKey="fitness" name="Fitness" stroke="#111" strokeWidth={2} dot={false} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            )}
          </Section>
          <p className="key" style={{ marginTop: 4 }}>Solid: Fitness. Dashed: Fatigue.</p>
        </div>
        <div>
          <h2>Running</h2><p className="sub">km per week</p>
          <Section<Running[]> value={data.running}>
            {(running) => (
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={running} margin={{ top: 16, right: 0, left: -20, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke="#e6e6e6" />
                  <XAxis dataKey="start" tickFormatter={shortDate} tick={AXIS} minTickGap={40} axisLine={{ stroke: "#c3c2b7" }} tickLine={false} />
                  <YAxis tick={AXIS} axisLine={false} tickLine={false} />
                  <Tooltip labelFormatter={(v) => `Week of ${shortDate(String(v))}`} formatter={(v: number) => `${v.toFixed(1)} km`} cursor={{ fill: "#f6f6f6" }} />
                  <Bar dataKey="km" name="Running" fill="#111" radius={[2, 2, 0, 0]} maxBarSize={24} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </Section>
        </div>
      </section>
      <section className="block two">
        <div>
          <h2>Strength</h2><p className="sub">Estimated 1RM in kg</p>
          <Section<Strength[]> value={data.strength}>
            {(lifts) => lifts.length === 0 ? <p className="notice">No lifts logged yet</p> : (
              <table>
                <thead><tr><th>Lift</th><th /><th className="r">Best</th><th className="r">Latest</th></tr></thead>
                <tbody>{lifts.map((l) => (
                  <tr key={l.name}><td>{l.name}</td><td><Spark values={l.values} label={`${l.name} trend`} /></td><td className="r">{l.best}</td><td className="r">{l.latest}</td></tr>
                ))}</tbody>
              </table>
            )}
          </Section>
        </div>
        <div>
          <h2>Hard sets per muscle</h2>
          <Section<HardSets> value={data.hard_sets} empty="No lifting logged yet">
            {(sets) => (
              <>
                <p className="sub">{shortDate(sets.week_start)} to {shortDate(sets.week_end)}, latest week with lifting</p>
                {sets.groups.map((g) => (
                  <div className="v" key={g.group}>
                    <span>{g.group}</span>
                    <span className="vt" role="img" aria-label={`${g.group}: ${g.sets} sets, range ${g.mev} to ${g.mav}`}>
                      <i className="vr" style={{ left: `${(g.mev / 24) * 100}%`, width: `${((g.mav - g.mev) / 24) * 100}%` }} />
                      <i className="vb" style={{ width: `${Math.min(g.sets / 24, 1) * 100}%` }} />
                    </span>
                    <span className="vs">{g.sets}</span>
                  </div>
                ))}
                <p className="key"><i />Productive range (MEV to MAV)</p>
              </>
            )}
          </Section>
        </div>
      </section>
    </>
  );
}
```

If recharts types reject the `formatter` signatures, widen the parameter to `unknown` and convert with `Number(v)`. Keep the same output.

- [ ] **Step 2: Build**

Run: `pnpm --filter @resilio/dashboard build`
Expected: succeeds.

- [ ] **Step 3: Compare with `progress.html`**

With the real-data server, open `#/progress`. Expected: six rings, two charts with hover tooltips, strength table, and hard sets. Sleep and HRV stay empty if their data is stale.

- [ ] **Step 4: Commit**

```bash
git add apps/dashboard/src/pages/Progress.tsx
git commit -m "feat(dashboard): add Progress page"
```

---

### Task 19: Sources page

**Files:**
- Modify: `apps/dashboard/src/pages/Sources.tsx`

**Security flag:** `none`

**Does NOT cover:** connecting or disconnecting accounts from the UI.

- [ ] **Step 1: Replace `apps/dashboard/src/pages/Sources.tsx`**

```tsx
import { useState } from "react";
import { runSync } from "../api";
import { useApi } from "../useApi";

interface Connection { source: string; provides: string; provides_note: string; status: string; note: string; last_sync: string | null; last_sync_note: string; latest: string | null; records: number | null }
interface Calculation { number: string; calculation: string; score: string | null; stored_in: string }
interface SourcesData { connections: Connection[]; malformed: string[]; calculations: Calculation[] }

const css = `
.syncbtn{font:inherit;background:#111;color:#fff;border:0;border-radius:6px;padding:7px 14px;cursor:pointer}.syncbtn:hover{background:#333}.syncbtn:disabled{background:#999;cursor:default}
.src section{padding:8px 0 28px}.src h2{margin-bottom:8px}.ok{color:var(--g-text)}.bad{color:var(--r-text)}.warn{color:var(--y-text)}
code{font:13px Consolas,"Cascadia Mono",monospace;color:var(--t2);word-break:break-all}.msg{color:var(--t2);margin:0 12px 0 0}`;

function statusClass(c: Connection): string {
  if (c.note === "App in Testing mode") return "warn";
  return c.status === "Connected" ? "ok" : "bad";
}

export function Sources() {
  const { data, error, reload } = useApi<SourcesData>("/api/sources");
  const [syncing, setSyncing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const sync = async () => {
    setSyncing(true);
    setMessage(null);
    try {
      await runSync();
      setMessage("Sync finished");
    } catch (e) {
      setMessage((e as Error).message);
    }
    setSyncing(false);
    reload();
  };
  if (error) return <p className="notice">{error}</p>;
  if (!data) return <p className="notice">Loading</p>;
  return (
    <div className="src">
      <style>{css}</style>
      <div className="head">
        <h1>Sources</h1>
        <div style={{ display: "flex", alignItems: "center" }}>
          {message && <p className="msg" role="status">{message}</p>}
          <button className="syncbtn" disabled={syncing} onClick={sync}>{syncing ? "Syncing…" : "Sync now"}</button>
        </div>
      </div>
      {data.malformed.length > 0 && (
        <section>
          <h2>Couldn't read these files</h2>
          {data.malformed.map((f) => <div key={f}><code>{f}</code></div>)}
        </section>
      )}
      <section>
        <h2>Connections</h2>
        <table>
          <thead><tr><th style={{ width: "17%" }}>Source</th><th style={{ width: "27%" }}>Provides</th><th style={{ width: "22%" }}>Status</th><th style={{ width: "14%" }}>Last sync</th><th style={{ width: "10%" }}>Latest data</th><th>Records</th></tr></thead>
          <tbody>
            {data.connections.map((c) => (
              <tr key={c.source}>
                <td>{c.source}</td>
                <td>{c.provides}{c.provides_note && <small>{c.provides_note}</small>}</td>
                <td className={statusClass(c)}>{c.status}{c.note && <small>{c.note}</small>}</td>
                <td>{c.last_sync ?? "—"}{c.last_sync_note && <small>{c.last_sync_note}</small>}</td>
                <td>{c.latest ?? "—"}</td>
                <td>{c.records ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section>
        <h2>How each number is calculated</h2>
        <table>
          <thead><tr><th style={{ width: "17%" }}>Number</th><th style={{ width: "36%" }}>Calculation</th><th style={{ width: "22%" }}>Circle score</th><th>Stored in</th></tr></thead>
          <tbody>
            {data.calculations.map((c) => (
              <tr key={c.number}>
                <td>{c.number}</td><td>{c.calculation}</td>
                <td style={c.score ? undefined : { color: "var(--t2)" }}>{c.score ?? "No circle"}</td>
                <td><code>{c.stored_in}</code></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
```

- [ ] **Step 2: Build**

Run: `pnpm --filter @resilio/dashboard build`
Expected: succeeds.

- [ ] **Step 3: Compare with `sources.html`**

With the real-data server, open `#/sources`. Do not click Sync now yet; Task 20 covers it. Expected: tables match, and no key or token value appears anywhere on the page.

- [ ] **Step 4: Commit**

```bash
git add apps/dashboard/src/pages/Sources.tsx
git commit -m "feat(dashboard): add Sources page"
```

---

### Task 20: Full verification on real data

**Files:** none, unless a defect needs fixing.

**Security flag:** `security`

**Does NOT cover:** Tailscale, phone layout, or Google's decision. Those stay outside this project's completed work and are reported to the athlete.

- [ ] **Step 1: Run the whole dashboard test set**

Run:
```bash
poetry run pytest tests/unit/test_dashboard_scores.py tests/unit/test_dashboard_loaders.py tests/unit/test_dashboard_sessions.py tests/unit/test_dashboard_today.py tests/unit/test_dashboard_calendar_plan.py tests/unit/test_dashboard_progress_sources.py tests/unit/test_dashboard_sync.py tests/unit/test_dashboard_server.py tests/unit/test_dashboard_cli.py tests/unit/test_intervals.py tests/unit/test_site_pages.py -q
poetry run pytest tests/unit/test_lifting_cli.py tests/unit/test_cli_secret_hygiene.py -q
pnpm --filter @resilio/dashboard build
```
Expected: all pass, build succeeds.

- [ ] **Step 2: First wellness sync on real data**

The user-scope variables must be visible to the process. In PowerShell, from the main checkout, with `$W` set to the worktree path:

```powershell
$W = "C:\Users\simon\resilio-plus\.worktrees\personal-dashboard"
$env:INTERVALS_ICU_API_KEY = [Environment]::GetEnvironmentVariable('INTERVALS_ICU_API_KEY','User')
$env:INTERVALS_ICU_ATHLETE_ID = [Environment]::GetEnvironmentVariable('INTERVALS_ICU_ATHLETE_ID','User')
$env:PYTHONPATH = $W
$PY = (Join-Path (& { Push-Location $W; poetry env info -p; Pop-Location }) "Scripts\python.exe")
Set-Location C:\Users\simon\resilio-plus
& $PY -P -c "from resilio.cli import app; app()" wellness sync --full
git status --short data/wellness
```
Expected: `ok: true` with a day count, and `git status` prints nothing for `data/wellness`. The `-P` flag stops the main checkout's `resilio/` from shadowing the worktree's code.

- [ ] **Step 3: Serve real data**

Run in the same PowerShell session, in the background:
```powershell
& $PY -P -c "from resilio.cli import app; app()" dashboard serve
```
Expected: prints `http://127.0.0.1:8420`. The current directory is the main checkout, so it reads real `data/`.

- [ ] **Step 4: Check all five pages in the browser**

Open each route at desktop width: `#/today`, `#/calendar`, `#/plan`, `#/progress`, `#/sources`.

Check:
- No console errors.
- Layout matches `.superpowers/dashboard-mockups-2026-11-02/`.
- Ring numbers match the arc length and colour bands.
- Calendar statuses agree with `resilio week`.
- Fitness, Fatigue, and Form agree with `resilio status`.

- [ ] **Step 5: Test Sync now once**

Click Sync now on Sources. Expected: `Sync finished`, and refreshed times. Confirm the Hevy routines did not change: `mcp__hevy__get-routines` must return the same `updated_at` values before and after, and `git diff --stat` must not list any file under `data/`.

- [ ] **Step 6: Check access protection on the running server**

```bash
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:8420/api/today
curl -s -o /dev/null -w "%{http_code}\n" -H "Host: evil.test" http://127.0.0.1:8420/api/today
curl -s -o /dev/null -w "%{http_code}\n" -X POST http://127.0.0.1:8420/api/sync
netstat -ano | grep ":8420 " | grep LISTEN
```
Expected: `200`, `403`, `403`, and a listener on `127.0.0.1:8420` only.

- [ ] **Step 7: Confirm nothing private is tracked**

```bash
git ls-files data/wellness telegram_history resilio/dashboard/static | wc -l
git diff main --stat | grep -E "data/|telegram|mockups" | wc -l
```
Expected: `0`, then `0`.

- [ ] **Step 8: Report to the athlete**

Report what passed, the state of Google publication from Task 3, the Polar Loop finding, and what remains out of scope. Do not merge or push without the athlete's approval.
