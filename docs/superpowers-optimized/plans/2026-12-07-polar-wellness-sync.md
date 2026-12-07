# Polar Wellness Sync Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-optimized:subagent-driven-development (recommended) or superpowers-optimized:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Polar Loop wellness from Polar AccessLink as the primary source, Intervals.icu kept for history and Garmin fields, one resolved per-day view with source priority, plausibility checks and missing kept as missing.

**Architecture:** `resilio/core/polar.py` is the AccessLink client (OAuth, user registration, GET). `resilio/core/polar_wellness.py` turns Polar responses into raw per-day records. `resilio/core/wellness_store.py` owns every file under `data/wellness/` (raw per source, resolved view, sync state, legacy migration). `resilio/core/wellness_resolve.py` is a pure resolver. `resilio/core/wellness_sync.py` orchestrates both sources and the rebuild; the CLI and the weekly gate call it.

**Tech Stack:** Python 3.12, requests, PyYAML, Typer, pytest (`poetry run pytest`).

**Spec:** `docs/superpowers-optimized/specs/2026-12-07-polar-wellness-sync-design.md`

**Assumptions:**
- AccessLink endpoints `GET /v3/users/sleep` (`{"nights": [...]}`) and `GET /v3/users/nightly-recharge` (`{"recharges": [...]}`) exist with the field names used in Task 5. Task 2 (probe) confirms; if names differ, Task 5's two mapping dicts change, nothing else. Will NOT work if Polar serves these only per date (then Task 5 loops over the last 28 dates).
- Polar daily steps are optional: Task 6 runs only if the probe finds a non-transactional daily activity endpoint. Will NOT import steps through the transactional API (spec section kept as a later option).
- Tokens are long-lived (no refresh flow). Will NOT handle refresh tokens; if the probe shows expiry, `polar auth status` reports it and the athlete re-authorises.
- The repo is **public**: no real health data is committed. Probe output stays in `data/wellness/probe/` (gitignored); test fixtures are synthetic, built from the probe's key names.
- The athlete restarted wearing the Loop on 2026-12-07: run the probe after at least 3 nights (2026-12-10 or later).

**Deviations from the spec (decided while planning):**
- Tokens live in `config/polar_token.local.yaml` (gitignored), not inside `secrets.local.yaml`: writing tokens back into the hand-edited secrets file would rewrite its comments. Client id/secret stay in `secrets.local.yaml` under `polar:`.
- Migration runs automatically at the start of every `wellness sync` / `wellness rebuild` (idempotent), so no `--migrate` flag: a rebuild can then never overwrite an unmigrated legacy month file.
- `_rejected` holds a list per field (several sources can be rejected for the same field).
- Fixtures are synthetic (public repo), not anonymised real responses.

---

## File structure

| File | Responsibility |
|---|---|
| Create `resilio/core/polar.py` | AccessLink client: credentials, token file, auth URL, code exchange + user registration, `get()` with typed errors |
| Create `resilio/cli/commands/polar.py` | `resilio polar auth url / exchange / status` |
| Modify `resilio/cli/__init__.py` | register `polar`; wellness help text |
| Modify `.gitignore` | `config/polar_token.local.yaml` |
| Create `scripts/polar_probe.py` | one-off coverage + day-attribution report, raw output to `data/wellness/probe/` |
| Create `resilio/core/wellness_resolve.py` | field catalogue, default priority, bounds, `resolve()`, `load_priority()` (pure) |
| Create `resilio/core/wellness_store.py` | raw per-source files, resolved view, sync state, legacy migration |
| Create `resilio/core/polar_wellness.py` | normalise sleep / recharge (/ activity) rows, `sync_polar()` |
| Modify `resilio/core/intervals.py` | write raw records through `wellness_store` instead of month files |
| Create `resilio/core/wellness_sync.py` | `sync_all()`, `rebuild()`, stale-Polar warning |
| Modify `resilio/cli/commands/wellness.py` | `sync` via `sync_all`, new `rebuild` |
| Modify `config/settings.yaml` | `wellness.source_priority` |
| Modify `scripts/automation/weekly_gate.py` | precheck runs `wellness sync`, notes only |
| Create `tests/fixtures/polar/sleep.json`, `nightly_recharge.json` | synthetic responses |
| Create `tests/unit/test_polar.py`, `test_wellness_resolve.py`, `test_wellness_store.py`, `test_polar_wellness.py`, `test_wellness_sync.py` | tests |
| Modify `tests/unit/test_intervals.py`, `tests/unit/test_weekly_automation_app.py` | new paths, gate notes |
| Create `docs/coaching/cli/cli_wellness.md`; modify `docs/coaching/cli/index.md`, `CLAUDE.md` | docs |

Run every test command from the repo root. Tests chdir into `tmp_path` with a `.git` marker (never write in the repo root). **Commit right after each task** (Resilio Sync can revert uncommitted files).

---

### Task 1: Polar AccessLink client (auth) + CLI

**Files:**
- Create: `resilio/core/polar.py`
- Create: `resilio/cli/commands/polar.py`
- Modify: `resilio/cli/__init__.py`, `.gitignore`
- Test: `tests/unit/test_polar.py`

**Does NOT cover:** refresh tokens (assumed long-lived); 404 on `get()` is treated as "no data" (returns `None`), so a wrong path looks like an empty result; the probe prints which paths returned nothing.

- [x] **Step 1: Write failing tests**

```python
# tests/unit/test_polar.py
from datetime import datetime, timezone

import pytest
import requests
import yaml
from typer.testing import CliRunner

from resilio.cli import app
from resilio.core import polar

SECRET = "polar-client-secret-value"
TOKEN = "polar-access-token-value"


class FakeResponse:
    def __init__(self, status, payload=None):
        self.status_code = status
        self._payload = payload

    def json(self):
        if isinstance(self._payload, Exception):
            raise self._payload
        return self._payload


@pytest.fixture
def root(tmp_path, monkeypatch):
    (tmp_path / ".git").mkdir()
    (tmp_path / "config").mkdir()
    (tmp_path / "config" / "secrets.local.yaml").write_text(
        yaml.safe_dump({"polar": {"client_id": "cid", "client_secret": SECRET}}), encoding="utf-8"
    )
    monkeypatch.chdir(tmp_path)
    return tmp_path


def _write_token(root):
    (root / "config" / "polar_token.local.yaml").write_text(
        yaml.safe_dump({"access_token": TOKEN, "user_id": "42", "obtained_at": "2030-01-01T00:00:00+00:00", "expires_in": None}),
        encoding="utf-8",
    )


def test_authorization_url_has_client_and_redirect(root):
    url = polar.authorization_url()
    assert url.startswith("https://flow.polar.com/oauth2/authorization?")
    assert "client_id=cid" in url and "redirect_uri=http%3A%2F%2Flocalhost" in url
    assert SECRET not in url


def test_missing_credentials_is_config_error(root):
    (root / "config" / "secrets.local.yaml").write_text("strava: {}\n", encoding="utf-8")
    with pytest.raises(polar.PolarError) as err:
        polar.authorization_url()
    assert err.value.error_type == "config"


def test_exchange_saves_token_and_registers(root, monkeypatch):
    calls = []

    def fake_post(url, timeout=None, **kwargs):
        calls.append((url, kwargs))
        if url == polar.TOKEN_URL:
            return FakeResponse(200, {"access_token": TOKEN, "x_user_id": 42, "expires_in": 315360000})
        return FakeResponse(409, {})

    monkeypatch.setattr(polar.requests, "post", fake_post)
    result = polar.exchange_code("abc", now=datetime(2030, 1, 1, tzinfo=timezone.utc))
    assert result == {"user_id": "42", "registered": "existing", "expires_in": 315360000}
    assert calls[0][1]["auth"] == ("cid", SECRET)
    assert calls[0][1]["data"]["code"] == "abc"
    assert calls[1][0] == f"{polar.API_URL}/users"
    assert calls[1][1]["json"] == {"member-id": polar.MEMBER_ID}
    saved = yaml.safe_load((root / "config" / "polar_token.local.yaml").read_text(encoding="utf-8"))
    assert saved["access_token"] == TOKEN and saved["user_id"] == "42"
    assert TOKEN not in str(result)


def test_exchange_rejected_code_is_auth_error(root, monkeypatch):
    monkeypatch.setattr(polar.requests, "post", lambda url, timeout=None, **kw: FakeResponse(400, {}))
    with pytest.raises(polar.PolarError) as err:
        polar.exchange_code("bad")
    assert err.value.error_type == "auth"
    assert not (root / "config" / "polar_token.local.yaml").exists()


@pytest.mark.parametrize("status,error_type", [(401, "auth"), (403, "auth"), (429, "rate_limit"), (500, "network")])
def test_get_errors_are_typed_and_secret_free(root, monkeypatch, status, error_type):
    _write_token(root)
    monkeypatch.setattr(polar.requests, "get", lambda url, **kw: FakeResponse(status, {}))
    with pytest.raises(polar.PolarError) as err:
        polar.get("/users/sleep")
    assert err.value.error_type == error_type
    assert TOKEN not in str(err.value) and SECRET not in str(err.value)


@pytest.mark.parametrize("status", [204, 404])
def test_get_no_data_returns_none(root, monkeypatch, status):
    _write_token(root)
    monkeypatch.setattr(polar.requests, "get", lambda url, **kw: FakeResponse(status, None))
    assert polar.get("/users/sleep") is None


def test_get_sends_bearer_and_parses_json(root, monkeypatch):
    _write_token(root)
    seen = {}

    def fake_get(url, params=None, headers=None, timeout=None):
        seen.update(url=url, headers=headers)
        return FakeResponse(200, {"nights": []})

    monkeypatch.setattr(polar.requests, "get", fake_get)
    assert polar.get("/users/sleep") == {"nights": []}
    assert seen["url"] == f"{polar.API_URL}/users/sleep"
    assert seen["headers"]["Authorization"] == f"Bearer {TOKEN}"


def test_get_bad_json_is_schema_error(root, monkeypatch):
    _write_token(root)
    monkeypatch.setattr(polar.requests, "get", lambda url, **kw: FakeResponse(200, ValueError("bad")))
    with pytest.raises(polar.PolarError) as err:
        polar.get("/users/sleep")
    assert err.value.error_type == "schema"


def test_get_network_failure_is_typed(root, monkeypatch):
    _write_token(root)

    def boom(url, **kw):
        raise requests.ConnectionError(f"boom {TOKEN}")

    monkeypatch.setattr(polar.requests, "get", boom)
    with pytest.raises(polar.PolarError) as err:
        polar.get("/users/sleep")
    assert err.value.error_type == "network" and TOKEN not in str(err.value)


def test_get_without_token_is_auth_error(root):
    with pytest.raises(polar.PolarError) as err:
        polar.get("/users/sleep")
    assert err.value.error_type == "auth"


def test_status_reports_connection(root):
    assert polar.token_status()["connected"] is False
    _write_token(root)
    status = polar.token_status()
    assert status["connected"] is True and status["user_id"] == "42" and status["expires_at"] is None
    assert TOKEN not in str(status)


def test_cli_auth_url_and_status(root):
    runner = CliRunner()
    result = runner.invoke(app, ["polar", "auth", "url"])
    assert result.exit_code == 0 and "client_id=cid" in result.stdout and SECRET not in result.stdout
    result = runner.invoke(app, ["polar", "auth", "status"])
    assert result.exit_code == 0 and '"connected": false' in result.stdout
```

- [x] **Step 2: Run tests to verify they fail**

Run: `poetry run pytest tests/unit/test_polar.py -q`
Expected: FAIL with `ImportError: cannot import name 'polar' from 'resilio.core'`

- [x] **Step 3: Implement the client**

```python
# resilio/core/polar.py
"""Polar AccessLink client (read-only): OAuth, user registration, GET.

Client id/secret: config/secrets.local.yaml -> polar. Token: config/polar_token.local.yaml
(gitignored). Error messages never contain the token or the client secret.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Optional
from urllib.parse import urlencode

import requests
import yaml

from resilio.core.config import get_repo_root

AUTH_URL = "https://flow.polar.com/oauth2/authorization"
TOKEN_URL = "https://polarremote.com/v2/oauth2/token"
API_URL = "https://www.polaraccesslink.com/v3"
REDIRECT_URI = "http://localhost"
MEMBER_ID = "resilio-athlete"
TIMEOUT = 30
RECONNECT = "Run `resilio polar auth url`, approve, then `resilio polar auth exchange --code CODE`."


class PolarError(Exception):
    """A failed Polar request. Messages never contain credentials."""

    def __init__(self, error_type: str, message: str) -> None:
        super().__init__(message)
        self.error_type = error_type
        self.message = message


def _config_dir() -> Path:
    return get_repo_root() / "config"


def _token_path() -> Path:
    return _config_dir() / "polar_token.local.yaml"


def client_credentials() -> tuple[str, str]:
    path = _config_dir() / "secrets.local.yaml"
    data = yaml.safe_load(path.read_text(encoding="utf-8")) if path.exists() else {}
    section = (data or {}).get("polar") or {}
    client_id = str(section.get("client_id") or "").strip()
    client_secret = str(section.get("client_secret") or "").strip()
    if not client_id or not client_secret:
        raise PolarError(
            "config",
            "Add polar.client_id and polar.client_secret to config/secrets.local.yaml (from admin.polaraccesslink.com).",
        )
    return client_id, client_secret


def authorization_url() -> str:
    client_id, _ = client_credentials()
    query = urlencode({"response_type": "code", "client_id": client_id, "redirect_uri": REDIRECT_URI})
    return f"{AUTH_URL}?{query}"


def _headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}", "Accept": "application/json"}


def _json(response: Any) -> Any:
    try:
        return response.json()
    except ValueError:
        raise PolarError("schema", "Polar returned a response that is not JSON.") from None


def _post(url: str, **kwargs: Any) -> Any:
    try:
        return requests.post(url, timeout=TIMEOUT, **kwargs)
    except requests.RequestException:
        raise PolarError("network", "Couldn't reach Polar.") from None


def _save_token(record: dict) -> None:
    path = _token_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(yaml.safe_dump(record, sort_keys=True), encoding="utf-8")
    tmp.replace(path)


def load_token() -> dict:
    path = _token_path()
    data = yaml.safe_load(path.read_text(encoding="utf-8")) if path.exists() else None
    if not data or not data.get("access_token"):
        raise PolarError("auth", f"Polar isn't connected. {RECONNECT}")
    return data


def exchange_code(code: str, now: Optional[datetime] = None) -> dict:
    client_id, client_secret = client_credentials()
    response = _post(
        TOKEN_URL,
        auth=(client_id, client_secret),
        data={"grant_type": "authorization_code", "code": code, "redirect_uri": REDIRECT_URI},
        headers={"Accept": "application/json"},
    )
    if response.status_code in (400, 401, 403):
        raise PolarError("auth", f"Polar rejected the code. {RECONNECT}")
    if response.status_code != 200:
        raise PolarError("network", f"Polar returned {response.status_code} for the token request.")
    body = _json(response)
    token = (body or {}).get("access_token")
    user_id = (body or {}).get("x_user_id")
    if not token or user_id is None:
        raise PolarError("schema", "Polar's token response has no access token or user id.")
    record = {
        "access_token": token,
        "user_id": str(user_id),
        "obtained_at": (now or datetime.now(timezone.utc)).isoformat(),
        "expires_in": body.get("expires_in"),
    }
    _save_token(record)
    registration = _post(f"{API_URL}/users", json={"member-id": MEMBER_ID}, headers=_headers(token))
    if registration.status_code in (200, 201):
        registered = "new"
    elif registration.status_code == 409:
        registered = "existing"
    elif registration.status_code in (401, 403):
        raise PolarError("auth", f"Polar refused the user registration. {RECONNECT}")
    else:
        raise PolarError("network", f"Polar returned {registration.status_code} when registering the user.")
    return {"user_id": record["user_id"], "registered": registered, "expires_in": record["expires_in"]}


def token_status() -> dict:
    try:
        record = load_token()
    except PolarError:
        return {"connected": False}
    obtained = record.get("obtained_at")
    expires_in = record.get("expires_in")
    expires_at = None
    if obtained and isinstance(expires_in, (int, float)):
        expires_at = (datetime.fromisoformat(obtained) + timedelta(seconds=expires_in)).isoformat()
    return {"connected": True, "user_id": record.get("user_id"), "obtained_at": obtained, "expires_at": expires_at}


def get(path: str, params: Optional[dict] = None) -> Any:
    """GET an AccessLink path. 204/404 mean "no data" and return None."""
    token = load_token()["access_token"]
    try:
        response = requests.get(f"{API_URL}{path}", params=params, headers=_headers(token), timeout=TIMEOUT)
    except requests.RequestException:
        raise PolarError("network", "Couldn't reach Polar.") from None
    if response.status_code in (204, 404):
        return None
    if response.status_code in (401, 403):
        raise PolarError("auth", f"Polar rejected the token. {RECONNECT}")
    if response.status_code == 429:
        raise PolarError("rate_limit", "Polar rate limit reached. Try again in 15 minutes.")
    if response.status_code != 200:
        raise PolarError("network", f"Polar returned {response.status_code}.")
    return _json(response)
```

```python
# resilio/cli/commands/polar.py
"""resilio polar - connect Polar AccessLink (Polar Loop wellness)."""
from __future__ import annotations

from typing import Callable

import typer

from resilio.cli.errors import get_exit_code_from_envelope
from resilio.cli.output import create_error_envelope, create_success_envelope, output_json
from resilio.core import polar
from resilio.core.polar import PolarError

app = typer.Typer(help="Polar AccessLink (Polar Loop wellness)")
auth_app = typer.Typer(help="Connect Polar")
app.add_typer(auth_app, name="auth")


def _emit(message: str, build: Callable[[], dict]) -> None:
    try:
        envelope = create_success_envelope(message, build())
    except PolarError as exc:
        envelope = create_error_envelope(exc.error_type, exc.message)
    output_json(envelope)
    raise typer.Exit(code=get_exit_code_from_envelope(envelope))


@auth_app.command("url")
def url_command() -> None:
    """Print the Polar authorization URL."""
    _emit(
        "Open the URL, approve, then copy the code from the localhost address bar.",
        lambda: {
            "url": polar.authorization_url(),
            "redirect_uri": polar.REDIRECT_URI,
            "next": "resilio polar auth exchange --code CODE",
        },
    )


@auth_app.command("exchange")
def exchange_command(code: str = typer.Option(..., "--code", help="Code from the redirect URL")) -> None:
    """Exchange the code for a token and register the Polar user."""
    _emit("Polar connected.", lambda: polar.exchange_code(code))


@auth_app.command("status")
def status_command() -> None:
    """Show whether Polar is connected (never prints the token)."""
    _emit("Polar connection status.", polar.token_status)
```

In `resilio/cli/__init__.py`: add `polar` to the `from resilio.cli.commands import ...` list (line 62) and, after the wellness line (line 97):

```python
app.add_typer(polar.app, name="polar", help="Polar AccessLink: connect the Polar Loop")
```

In `.gitignore`, after `config/secrets.local.yaml` (line 237):

```
config/polar_token.local.yaml
```

- [x] **Step 4: Run tests to verify they pass**

Run: `poetry run pytest tests/unit/test_polar.py -q`
Expected: PASS (16 tests)

- [x] **Step 5: Commit**

```bash
git add resilio/core/polar.py resilio/cli/commands/polar.py resilio/cli/__init__.py .gitignore tests/unit/test_polar.py
git commit -m "feat(polar): AccessLink auth client and polar auth CLI"
```

---

### Task 2: Probe (athlete + one-off script) — gate for Tasks 5-6

**Files:**
- Create: `scripts/polar_probe.py`
- Modify: `docs/superpowers-optimized/specs/2026-12-07-polar-wellness-sync-design.md` (append "Probe findings")

**Does NOT cover:** anything older than Polar's API window or than the registration date.

- [x] **Step 1: Athlete registers the client (manual, ~5 min)**
  1. Sign in at https://admin.polaraccesslink.com with the Polar Flow account, create a client, redirect URL `http://localhost`, data access: all.
  2. Add to `config/secrets.local.yaml` (edit by hand, never paste into chat):
     ```yaml
     polar:
       client_id: <from Polar>
       client_secret: <from Polar>
     ```
  3. `poetry run resilio polar auth url` → open URL → approve → copy `code=` from the `http://localhost/?code=...` address bar.
  4. `poetry run resilio polar auth exchange --code <code>` → expect `"registered": "new"`.

- [ ] **Step 2: Write the probe script**

```python
# scripts/polar_probe.py
"""One-off Polar AccessLink probe: coverage, history window, day attribution.

Raw responses go to data/wellness/probe/ (gitignored: real health data, public repo).
Prints a JSON report; nothing else is written.
"""
from __future__ import annotations

import json
from pathlib import Path

import yaml

from resilio.core import polar
from resilio.core.config import get_repo_root

CANDIDATES = {
    "sleep": "/users/sleep",
    "nightly_recharge": "/users/nightly-recharge",
    "activities": "/users/activities",
}


def _rows(data):
    if isinstance(data, list):
        return data
    if isinstance(data, dict):
        return next((v for v in data.values() if isinstance(v, list)), [])
    return []


def _intervals_days(root: Path) -> dict:
    days: dict = {}
    for path in sorted((root / "data" / "wellness").rglob("[0-9]*.yaml")):
        for day, value in ((yaml.safe_load(path.read_text(encoding="utf-8")) or {}).get("days") or {}).items():
            flat = (value or {}).get("wellness", {}).get("values") if "wellness" in (value or {}) else value
            days[str(day)] = flat or {}
    return days


def main() -> None:
    root = get_repo_root()
    out = root / "data" / "wellness" / "probe"
    out.mkdir(parents=True, exist_ok=True)
    report: dict = {"token": polar.token_status(), "endpoints": {}}
    responses: dict = {}
    for name, path in CANDIDATES.items():
        try:
            data = polar.get(path)
        except polar.PolarError as exc:
            report["endpoints"][name] = f"error {exc.error_type}: {exc.message}"
            continue
        if data is None:
            report["endpoints"][name] = "no data (204/404)"
            continue
        (out / f"{name}.json").write_text(json.dumps(data, indent=2), encoding="utf-8")
        rows = _rows(data)
        responses[name] = rows
        dates = sorted(str(r.get("date")) for r in rows if isinstance(r, dict))
        report["endpoints"][name] = {
            "top_level_keys": sorted(data) if isinstance(data, dict) else "list",
            "rows": len(rows),
            "first_date": dates[0] if dates else None,
            "last_date": dates[-1] if dates else None,
            "row_keys": sorted({k for r in rows if isinstance(r, dict) for k in r}),
        }
    intervals = _intervals_days(root)
    nights = {str(r.get("date")): r for r in responses.get("sleep", [])}
    recharges = {str(r.get("date")): r for r in responses.get("nightly_recharge", [])}
    compare = []
    for day in sorted(set(nights) | set(recharges)):
        night = nights.get(day, {})
        stages = [night.get(k) for k in ("light_sleep", "deep_sleep", "rem_sleep")]
        compare.append({
            "polar_date": day,
            "sleep_end_time": night.get("sleep_end_time"),
            "polar_sleep_total": sum(stages) if all(isinstance(s, (int, float)) for s in stages) else None,
            "polar_hrv": recharges.get(day, {}).get("heart_rate_variability_avg"),
            "intervals_same_day": {k: intervals.get(day, {}).get(k) for k in ("hrv", "sleepSecs")},
        })
    report["day_attribution"] = compare
    print(json.dumps(report, indent=2, default=str))


if __name__ == "__main__":
    main()
```

- [ ] **Step 3: Run the probe (on or after 2026-12-10, ≥3 nights of Loop wear)**

Run: `poetry run resilio wellness sync` (fresh Intervals values for the comparison), then `poetry run python scripts/polar_probe.py`
Expected: JSON report with `endpoints.sleep.rows >= 3` and `endpoints.nightly_recharge.rows >= 3`.

- [x] **Step 4: Decide and record (append to the spec under "## Probe findings")**
  - Row keys for sleep / nightly_recharge. If they differ from `SLEEP_FIELDS` / `RECHARGE_FIELDS` in Task 5, write the real names there before Task 5.
  - **Day attribution:** for each row, does `intervals_same_day.hrv` equal `polar_hrv`, and does `sleep_end_time[:10]` equal `polar_date`? Equal → `DATE_SHIFT_DAYS = 0`. Intervals matches Polar on the next day → `DATE_SHIFT_DAYS = 1`.
  - Does `polar_sleep_total` equal `intervals_same_day.sleepSecs`? If not, record Polar's own total-sleep field (if any) and use it for `sleepSecs` in Task 5.
  - `activities`: rows with steps → do Task 6; error / no data → skip Task 6 and set `steps: ["intervals"]` in `DEFAULT_PRIORITY` (Task 3).
  - History window: `first_date` (28 or 90 days back, or registration date).
  - Token: `report.token.expires_at`.
  - Any real resting-HR field → add `restingHR` to `RECHARGE_FIELDS` and set `restingHR: ["polar", "intervals"]`.

- [ ] **Step 5: Commit**

```bash
git add scripts/polar_probe.py docs/superpowers-optimized/specs/2026-12-07-polar-wellness-sync-design.md
git commit -m "feat(polar): AccessLink probe script and recorded findings"
```

---

### Task 3: Field catalogue + resolver (pure)

**Files:**
- Create: `resilio/core/wellness_resolve.py`
- Test: `tests/unit/test_wellness_resolve.py`

**Does NOT cover:** fields not in the priority map (ignored on purpose); wear-time completeness (slice 2).

- [x] **Step 1: Write failing tests**

```python
# tests/unit/test_wellness_resolve.py
import pytest

from resilio.core.wellness_resolve import BOUNDS, DEFAULT_PRIORITY, FIELDS, load_priority, resolve


def rec(**values):
    return {"g": {"fetched_at": "t", "values": values}}


def test_polar_wins_and_src_is_recorded():
    raw = {"polar": {"2030-01-02": rec(hrv=60.0)}, "intervals": {"2030-01-02": rec(hrv=55.0, restingHR=50)}}
    day = resolve(raw)["2030-01-02"]
    assert day["hrv"] == 60.0 and day["restingHR"] == 50
    assert day["_src"] == {"hrv": "polar", "restingHR": "intervals"}


def test_fallback_when_first_source_missing():
    raw = {"polar": {}, "intervals": {"2030-01-02": rec(hrv=55.0)}}
    assert resolve(raw)["2030-01-02"]["_src"]["hrv"] == "intervals"


def test_out_of_bounds_is_rejected_and_falls_back():
    raw = {"polar": {}, "intervals": {"2030-01-02": rec(restingHR=123, hrv=50.0)}}
    day = resolve(raw)["2030-01-02"]
    assert "restingHR" not in day
    assert day["_rejected"]["restingHR"] == [{"value": 123, "source": "intervals", "reason": "outside 30-100"}]


def test_bad_polar_value_falls_back_to_intervals():
    raw = {"polar": {"2030-01-02": rec(hrv=400.0)}, "intervals": {"2030-01-02": rec(hrv=55.0)}}
    day = resolve(raw)["2030-01-02"]
    assert day["hrv"] == 55.0 and day["_rejected"]["hrv"][0]["source"] == "polar"


def test_missing_stays_absent_and_empty_day_dropped():
    raw = {"polar": {"2030-01-02": rec(hrv=None)}, "intervals": {"2030-01-03": {}}}
    assert resolve(raw) == {}


def test_zero_steps_is_not_worn():
    raw = {"polar": {"2030-01-02": rec(steps=0)}, "intervals": {"2030-01-02": rec(steps=8000)}}
    assert resolve(raw)["2030-01-02"]["steps"] == 8000


def test_non_numeric_is_rejected():
    raw = {"polar": {"2030-01-02": rec(hrv="n/a")}, "intervals": {}}
    assert resolve(raw)["2030-01-02"]["_rejected"]["hrv"][0]["reason"] == "not a number"


def test_vo2max_and_resting_hr_only_from_intervals():
    raw = {"polar": {"2030-01-02": rec(vo2max=50.0, restingHR=45)}, "intervals": {}}
    assert resolve(raw) == {}


def test_catalogue_covers_every_priority_field():
    assert set(DEFAULT_PRIORITY) <= set(FIELDS)
    assert set(BOUNDS) <= set(FIELDS)
    assert all(origin in ("measured", "provider_derived") for _, origin, _ in FIELDS.values())


def test_load_priority_overrides_and_validates():
    merged = load_priority({"wellness": {"source_priority": {"steps": ["intervals"]}}})
    assert merged["steps"] == ["intervals"] and merged["hrv"] == ["polar", "intervals"]
    assert load_priority({}) == DEFAULT_PRIORITY
    with pytest.raises(ValueError):
        load_priority({"wellness": {"source_priority": {"hrv": ["garmin"]}}})
```

- [x] **Step 2: Run tests to verify they fail**

Run: `poetry run pytest tests/unit/test_wellness_resolve.py -q`
Expected: FAIL with `ModuleNotFoundError: No module named 'resilio.core.wellness_resolve'`

- [x] **Step 3: Implement**

```python
# resilio/core/wellness_resolve.py
"""Pick one value per wellness field per day from the raw sources. Pure: no I/O."""
from __future__ import annotations

from typing import Any, Mapping, Optional

SOURCES = ("polar", "intervals")

#: field -> (unit, origin, definition). origin: measured | provider_derived (vendor score).
FIELDS: dict[str, tuple[str, str, str]] = {
    "hrv": ("ms", "measured", "Nightly average HRV (RMSSD), Polar Nightly Recharge window"),
    "avgSleepingHR": ("bpm", "measured", "Average heart rate during sleep (Nightly Recharge window)"),
    "restingHR": ("bpm", "measured", "Resting heart rate reported by Garmin via Intervals.icu"),
    "sleepSecs": ("s", "measured", "Total sleep (light + deep + REM)"),
    "lightSecs": ("s", "measured", "Light sleep"),
    "deepSecs": ("s", "measured", "Deep sleep"),
    "remSecs": ("s", "measured", "REM sleep"),
    "interruptionSecs": ("s", "measured", "Total interruptions during sleep"),
    "sleepScore": ("1-100", "provider_derived", "Vendor sleep score"),
    "breathingRate": ("breaths/min", "measured", "Nightly average breathing rate"),
    "ansCharge": ("-10..10", "provider_derived", "Polar ANS charge"),
    "rechargeStatus": ("1-6", "provider_derived", "Polar Nightly Recharge status"),
    "steps": ("steps", "measured", "Daily steps"),
    "activeKcal": ("kcal", "provider_derived", "Active energy estimate"),
    "vo2max": ("ml/kg/min", "provider_derived", "Garmin VO2max estimate via Intervals.icu"),
}

_POLAR_FIRST = ["polar", "intervals"]
DEFAULT_PRIORITY: dict[str, list[str]] = {
    **{field: list(_POLAR_FIRST) for field in (
        "hrv", "avgSleepingHR", "sleepSecs", "lightSecs", "deepSecs", "remSecs", "interruptionSecs",
        "sleepScore", "breathingRate", "ansCharge", "rechargeStatus", "steps", "activeKcal",
    )},
    "restingHR": ["intervals"],
    "vo2max": ["intervals"],
}

BOUNDS: dict[str, tuple[float, float]] = {
    "restingHR": (30, 100),
    "avgSleepingHR": (30, 110),
    "hrv": (5, 250),
    "sleepSecs": (3600, 57600),
    "breathingRate": (6, 30),
    "sleepScore": (0, 100),
    "steps": (1, 100000),
    "vo2max": (20, 90),
}


def flatten(day_record: Mapping[str, Any]) -> dict[str, Any]:
    """Merge the `values` of every group of one source's day."""
    out: dict[str, Any] = {}
    for group in (day_record or {}).values():
        if isinstance(group, Mapping):
            for key, value in (group.get("values") or {}).items():
                if value is not None:
                    out.setdefault(key, value)
    return out


def _reason(field: str, value: Any, bounds: Mapping[str, tuple[float, float]]) -> Optional[str]:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return "not a number"
    limits = bounds.get(field)
    if limits and not (limits[0] <= value <= limits[1]):
        return f"outside {limits[0]:g}-{limits[1]:g}"
    return None


def resolve(
    raw_by_source: Mapping[str, Mapping[str, Any]],
    priority: Mapping[str, list[str]] = DEFAULT_PRIORITY,
    bounds: Mapping[str, tuple[float, float]] = BOUNDS,
) -> dict[str, dict]:
    days = sorted({day for source in raw_by_source.values() for day in source})
    out: dict[str, dict] = {}
    for day in days:
        flat = {name: flatten(raw_by_source[name].get(day) or {}) for name in raw_by_source}
        row: dict[str, Any] = {}
        src: dict[str, str] = {}
        rejected: dict[str, list[dict]] = {}
        for field, order in priority.items():
            for name in order:
                value = flat.get(name, {}).get(field)
                if value is None:
                    continue
                reason = _reason(field, value, bounds)
                if reason:
                    rejected.setdefault(field, []).append({"value": value, "source": name, "reason": reason})
                    continue
                row[field] = value
                src[field] = name
                break
        if src:
            row["_src"] = src
        if rejected:
            row["_rejected"] = rejected
        if row:
            out[day] = row
    return out


def load_priority(settings: Optional[Mapping[str, Any]]) -> dict[str, list[str]]:
    """DEFAULT_PRIORITY with overrides from settings.yaml `wellness.source_priority`."""
    overrides = ((settings or {}).get("wellness") or {}).get("source_priority") or {}
    merged = {field: list(order) for field, order in DEFAULT_PRIORITY.items()}
    for field, order in overrides.items():
        if field not in FIELDS or not isinstance(order, list) or not all(s in SOURCES for s in order):
            raise ValueError(f"wellness.source_priority.{field} must list sources from {SOURCES}")
        merged[field] = list(order)
    return merged
```

- [x] **Step 4: Run tests to verify they pass**

Run: `poetry run pytest tests/unit/test_wellness_resolve.py -q`
Expected: PASS (10 tests)

- [x] **Step 5: Commit**

```bash
git add resilio/core/wellness_resolve.py tests/unit/test_wellness_resolve.py
git commit -m "feat(wellness): pure resolver with source priority and plausibility bounds"
```

---

### Task 4: Wellness store (raw per source, resolved view, state, migration)

**Files:**
- Create: `resilio/core/wellness_store.py`
- Test: `tests/unit/test_wellness_store.py`

**Does NOT cover:** deleting raw days (upsert only); a legacy month file is migrated only if it has no `view: resolved` marker.

- [x] **Step 1: Write failing tests**

```python
# tests/unit/test_wellness_store.py
from datetime import datetime, timezone

import pytest
import yaml

from resilio.core import wellness_store as store
from resilio.dashboard import loaders


@pytest.fixture
def root(tmp_path, monkeypatch):
    (tmp_path / ".git").mkdir()
    monkeypatch.chdir(tmp_path)
    return tmp_path


def _y(path):
    return yaml.safe_load(path.read_text(encoding="utf-8"))


def test_upsert_merges_groups_per_day(root):
    store.upsert_source("polar", {"2030-01-02": {"sleep": {"values": {"sleepSecs": 25000}}}})
    store.upsert_source("polar", {"2030-01-02": {"nightly_recharge": {"values": {"hrv": 60.0}}},
                                  "2030-02-01": {"sleep": {"values": {"sleepSecs": 26000}}}})
    days = store.read_source("polar")
    assert set(days["2030-01-02"]) == {"sleep", "nightly_recharge"}
    assert _y(root / "data/wellness/sources/polar/2030-02.yaml")["source"] == "polar"


def test_upsert_is_idempotent(root):
    payload = {"2030-01-02": {"sleep": {"values": {"sleepSecs": 25000}}}}
    store.upsert_source("polar", payload)
    first = (root / "data/wellness/sources/polar/2030-01.yaml").read_text(encoding="utf-8")
    store.upsert_source("polar", payload)
    assert (root / "data/wellness/sources/polar/2030-01.yaml").read_text(encoding="utf-8") == first


def test_write_resolved_marks_view_and_dashboard_reads_it(root):
    store.write_resolved({"2030-01-02": {"hrv": 60.0, "_src": {"hrv": "polar"}}})
    assert _y(root / "data/wellness/2030-01.yaml")["view"] == "resolved"
    assert loaders.load_wellness_series("hrv")[0][1] == 60.0


def test_write_resolved_removes_months_no_longer_present(root):
    store.write_resolved({"2030-01-02": {"hrv": 60.0}, "2030-02-02": {"hrv": 61.0}})
    store.write_resolved({"2030-01-02": {"hrv": 60.0}})
    assert not (root / "data/wellness/2030-02.yaml").exists()


def test_migrate_moves_legacy_months_once(root):
    legacy = root / "data/wellness/2026-03.yaml"
    legacy.parent.mkdir(parents=True)
    legacy.write_text(yaml.safe_dump({"days": {"2026-03-02": {"hrv": 72.0, "restingHR": 57}, "2026-03-03": {}}}), encoding="utf-8")
    assert store.migrate_legacy() == 1
    assert not legacy.exists()
    days = store.read_source("intervals")
    assert days == {"2026-03-02": {"wellness": {"fetched_at": None, "values": {"hrv": 72.0, "restingHR": 57}}}}
    store.write_resolved({"2026-03-02": {"hrv": 72.0}})
    assert store.migrate_legacy() == 0


def test_record_sync_keeps_dashboard_last_sync(root):
    now = datetime(2030, 1, 2, tzinfo=timezone.utc)
    store.record_sync("polar", ok=False, error="config: missing", now=now)
    state = store.read_state()
    assert "last_sync_at" not in state and state["sources"]["polar"]["last_error"] == "config: missing"
    store.record_sync("intervals", ok=True, now=now)
    state = store.read_state()
    assert state["last_sync_at"] == now.isoformat()
    assert state["sources"]["intervals"]["last_success_at"] == now.isoformat()
```

- [x] **Step 2: Run tests to verify they fail**

Run: `poetry run pytest tests/unit/test_wellness_store.py -q`
Expected: FAIL with `ImportError: cannot import name 'wellness_store'`

- [x] **Step 3: Implement**

```python
# resilio/core/wellness_store.py
"""Files under data/wellness/: raw per source, resolved view, sync state, legacy migration.

sources/<source>/YYYY-MM.yaml  {source, days: {day: {group: {id?, fetched_at, device?, values}}}}
YYYY-MM.yaml                   {view: resolved, days: {day: {field: value, _src, _rejected}}}
sync_state.yaml                {last_sync_at, sources: {name: {last_attempt_at, last_success_at, last_error}}}
"""
from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

import yaml

from resilio.core.config import get_repo_root

VIEW_MARK = "resolved"


def wellness_dir() -> Path:
    return get_repo_root() / "data" / "wellness"


def source_dir(source: str) -> Path:
    return wellness_dir() / "sources" / source


def _load(path: Path) -> dict:
    if not path.exists():
        return {}
    return yaml.safe_load(path.read_text(encoding="utf-8")) or {}


def _dump(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(yaml.safe_dump(data, sort_keys=True), encoding="utf-8")
    tmp.replace(path)


def _by_month(days: dict[str, Any]) -> dict[str, dict[str, Any]]:
    months: dict[str, dict[str, Any]] = {}
    for day, value in days.items():
        months.setdefault(str(day)[:7], {})[str(day)] = value
    return months


def read_source(source: str) -> dict[str, dict]:
    days: dict[str, dict] = {}
    folder = source_dir(source)
    if folder.exists():
        for path in sorted(folder.glob("[0-9]*.yaml")):
            for day, groups in (_load(path).get("days") or {}).items():
                days[str(day)] = groups or {}
    return days


def upsert_source(source: str, days: dict[str, dict]) -> None:
    for month, new in _by_month(days).items():
        path = source_dir(source) / f"{month}.yaml"
        current = _load(path).get("days") or {}
        for day, groups in new.items():
            merged = dict(current.get(day) or {})
            merged.update(groups)
            current[day] = merged
        _dump(path, {"source": source, "days": current})


def write_resolved(days: dict[str, dict]) -> None:
    months = _by_month(days)
    folder = wellness_dir()
    if folder.exists():
        for path in folder.glob("[0-9]*.yaml"):
            if path.stem not in months and _load(path).get("view") == VIEW_MARK:
                path.unlink()
    for month, rows in months.items():
        _dump(folder / f"{month}.yaml", {"view": VIEW_MARK, "days": rows})


def read_state() -> dict:
    return _load(wellness_dir() / "sync_state.yaml")


def record_sync(source: str, ok: bool, error: Optional[str] = None, now: Optional[datetime] = None) -> None:
    stamp = (now or datetime.now(timezone.utc)).isoformat()
    state = read_state()
    entry = dict((state.get("sources") or {}).get(source) or {})
    entry["last_attempt_at"] = stamp
    if ok:
        entry["last_success_at"] = stamp
        entry["last_error"] = None
        state["last_sync_at"] = stamp
    else:
        entry["last_error"] = error
    state.setdefault("sources", {})[source] = entry
    _dump(wellness_dir() / "sync_state.yaml", state)


def migrate_legacy() -> int:
    """Move pre-Polar month files (Intervals rows, no view marker) into sources/intervals/."""
    moved = 0
    folder = wellness_dir()
    if not folder.exists():
        return 0
    for path in sorted(folder.glob("[0-9]*.yaml")):
        data = _load(path)
        if data.get("view") == VIEW_MARK:
            continue
        days = {
            str(day): {"wellness": {"fetched_at": None, "values": dict(values)}}
            for day, values in (data.get("days") or {}).items()
            if values
        }
        if days:
            upsert_source("intervals", days)
        path.unlink()
        moved += 1
    return moved
```

- [x] **Step 4: Run tests to verify they pass**

Run: `poetry run pytest tests/unit/test_wellness_store.py -q`
Expected: PASS (6 tests)

- [x] **Step 5: Commit**

```bash
git add resilio/core/wellness_store.py tests/unit/test_wellness_store.py
git commit -m "feat(wellness): raw-per-source store, resolved view, sync state, legacy migration"
```

---

### Task 5: Polar sleep + Nightly Recharge normalisation and sync

> Done 2026-12-07 with the documented AccessLink names, before the probe. After Task 2: re-check SLEEP_FIELDS / RECHARGE_FIELDS / DATE_SHIFT_DAYS and the fixtures against the probe report.

**Files:**
- Create: `resilio/core/polar_wellness.py`
- Create: `tests/fixtures/polar/sleep.json`, `tests/fixtures/polar/nightly_recharge.json` (synthetic)
- Test: `tests/unit/test_polar_wellness.py`

**Before starting:** apply Task 2's findings to `SLEEP_FIELDS`, `RECHARGE_FIELDS`, `DATE_SHIFT_DAYS` and the fixture keys. The code below uses the documented AccessLink names.

**Does NOT cover:** a night without `date` or with an unparsable date (skipped); stage totals when any stage is missing (`sleepSecs` absent, never 0).

- [x] **Step 1: Write the synthetic fixtures (made-up values, real key names from the probe)**

```json
// tests/fixtures/polar/sleep.json
{"nights": [
  {"polar_user": "https://www.polaraccesslink.com/v3/users/1", "date": "2030-01-02",
   "sleep_start_time": "2030-01-01T23:10:00+01:00", "sleep_end_time": "2030-01-02T06:55:00+01:00",
   "device_id": "SYNTH-1", "light_sleep": 15000, "deep_sleep": 5000, "rem_sleep": 5400,
   "sleep_score": 79, "total_interruption_duration": 1200},
  {"polar_user": "https://www.polaraccesslink.com/v3/users/1", "date": "2030-01-03",
   "sleep_end_time": "2030-01-03T07:05:00+01:00", "device_id": "SYNTH-1",
   "light_sleep": 14000, "deep_sleep": null, "rem_sleep": 5000, "sleep_score": 70}
]}
```

```json
// tests/fixtures/polar/nightly_recharge.json
{"recharges": [
  {"polar_user": "https://www.polaraccesslink.com/v3/users/1", "date": "2030-01-02",
   "heart_rate_avg": 58, "beat_to_beat_avg": 1030, "heart_rate_variability_avg": 63,
   "breathing_rate_avg": 14.2, "nightly_recharge_status": 4, "ans_charge": 3.1, "ans_charge_status": 3}
]}
```

(Write them without the `//` header lines; JSON has no comments.)

- [x] **Step 2: Write failing tests**

```python
# tests/unit/test_polar_wellness.py
import json
from datetime import datetime, timezone
from pathlib import Path

import pytest

from resilio.core import polar, polar_wellness, wellness_store

FIX = Path(__file__).resolve().parents[1] / "fixtures" / "polar"
NOW = datetime(2030, 1, 4, tzinfo=timezone.utc)


def _fixture(name):
    return json.loads((FIX / f"{name}.json").read_text(encoding="utf-8"))


@pytest.fixture
def root(tmp_path, monkeypatch):
    (tmp_path / ".git").mkdir()
    monkeypatch.chdir(tmp_path)
    return tmp_path


def test_normalize_nights_sums_stages_and_keeps_missing_missing():
    days = polar_wellness.normalize_nights(_fixture("sleep")["nights"], "t")
    first = days["2030-01-02"]["sleep"]
    assert first["values"] == {"lightSecs": 15000, "deepSecs": 5000, "remSecs": 5400, "sleepScore": 79,
                               "interruptionSecs": 1200, "sleepSecs": 25400}
    assert first["device"] == "SYNTH-1" and first["fetched_at"] == "t"
    second = days["2030-01-03"]["sleep"]["values"]
    assert "sleepSecs" not in second and "deepSecs" not in second


def test_normalize_recharges_maps_fields():
    days = polar_wellness.normalize_recharges(_fixture("nightly_recharge")["recharges"], "t")
    assert days["2030-01-02"]["nightly_recharge"]["values"] == {
        "hrv": 63, "avgSleepingHR": 58, "breathingRate": 14.2, "ansCharge": 3.1, "rechargeStatus": 4}


def test_day_key_is_wake_date_in_fixtures():
    for night in _fixture("sleep")["nights"]:
        assert polar_wellness.day_key(night) == night["sleep_end_time"][:10]


def test_bad_date_is_skipped():
    assert polar_wellness.normalize_recharges([{"date": "nope", "heart_rate_avg": 58}], "t") == {}


def test_sync_polar_writes_raw_store(root, monkeypatch):
    payloads = {"/users/sleep": _fixture("sleep"), "/users/nightly-recharge": _fixture("nightly_recharge")}
    monkeypatch.setattr(polar, "get", lambda path, params=None: payloads[path])
    report = polar_wellness.sync_polar(now=NOW)
    assert report == {"days": 2, "oldest": "2030-01-02", "newest": "2030-01-03"}
    day = wellness_store.read_source("polar")["2030-01-02"]
    assert set(day) == {"sleep", "nightly_recharge"}
    assert day["sleep"]["fetched_at"] == NOW.isoformat()


def test_sync_polar_empty_is_fine(root, monkeypatch):
    monkeypatch.setattr(polar, "get", lambda path, params=None: None)
    assert polar_wellness.sync_polar(now=NOW) == {"days": 0, "oldest": None, "newest": None}


def test_unexpected_shape_is_schema_error(root, monkeypatch):
    monkeypatch.setattr(polar, "get", lambda path, params=None: {"nights": "busy"})
    with pytest.raises(polar.PolarError) as err:
        polar_wellness.sync_polar(now=NOW)
    assert err.value.error_type == "schema"
    assert not (root / "data/wellness/sources/polar").exists()
```

- [x] **Step 3: Run tests to verify they fail**

Run: `poetry run pytest tests/unit/test_polar_wellness.py -q`
Expected: FAIL with `ImportError: cannot import name 'polar_wellness'`

- [x] **Step 4: Implement**

```python
# resilio/core/polar_wellness.py
"""Polar AccessLink sleep + Nightly Recharge -> raw wellness records (data/wellness/sources/polar/)."""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from typing import Any, Callable, Optional

from resilio.core import polar, wellness_store

#: Set from the probe (Task 2): days to add to Polar's `date` to get the local wake-up date.
DATE_SHIFT_DAYS = 0

SLEEP_FIELDS = {
    "light_sleep": "lightSecs",
    "deep_sleep": "deepSecs",
    "rem_sleep": "remSecs",
    "sleep_score": "sleepScore",
    "total_interruption_duration": "interruptionSecs",
}
RECHARGE_FIELDS = {
    "heart_rate_variability_avg": "hrv",
    "heart_rate_avg": "avgSleepingHR",
    "breathing_rate_avg": "breathingRate",
    "ans_charge": "ansCharge",
    "nightly_recharge_status": "rechargeStatus",
}
STAGES = ("light_sleep", "deep_sleep", "rem_sleep")


def day_key(row: dict) -> Optional[str]:
    try:
        day = date.fromisoformat(str(row.get("date"))[:10])
    except ValueError:
        return None
    return (day + timedelta(days=DATE_SHIFT_DAYS)).isoformat()


def _pick(row: dict, mapping: dict[str, str]) -> dict[str, Any]:
    return {dst: row[src] for src, dst in mapping.items() if row.get(src) is not None}


def normalize_nights(rows: list[dict], fetched_at: str) -> dict[str, dict]:
    out: dict[str, dict] = {}
    for row in rows:
        day = day_key(row)
        if not day:
            continue
        values = _pick(row, SLEEP_FIELDS)
        stages = [row.get(k) for k in STAGES]
        if all(isinstance(s, (int, float)) and not isinstance(s, bool) for s in stages):
            values["sleepSecs"] = sum(stages)
        if values:
            out[day] = {"sleep": {"id": f"sleep:{row.get('date')}", "fetched_at": fetched_at,
                                  "device": row.get("device_id"), "values": values}}
    return out


def normalize_recharges(rows: list[dict], fetched_at: str) -> dict[str, dict]:
    out: dict[str, dict] = {}
    for row in rows:
        day = day_key(row)
        if not day:
            continue
        values = _pick(row, RECHARGE_FIELDS)
        if values:
            out[day] = {"nightly_recharge": {"id": f"recharge:{row.get('date')}", "fetched_at": fetched_at,
                                             "values": values}}
    return out


def _list(path: str, key: str) -> list[dict]:
    data = polar.get(path)
    if data is None:
        return []
    rows = data.get(key) if isinstance(data, dict) else None
    if not isinstance(rows, list):
        raise polar.PolarError("schema", f"Polar returned an unexpected shape for {path}.")
    return [r for r in rows if isinstance(r, dict)]


#: (path, list key, normaliser). Task 6 may append the activity entry.
RESOURCES: list[tuple[str, str, Callable[[list[dict], str], dict[str, dict]]]] = [
    ("/users/sleep", "nights", normalize_nights),
    ("/users/nightly-recharge", "recharges", normalize_recharges),
]


def sync_polar(now: Optional[datetime] = None) -> dict:
    fetched_at = (now or datetime.now(timezone.utc)).isoformat()
    fetched = [(normalize, _list(path, key)) for path, key, normalize in RESOURCES]
    days: dict[str, dict] = {}
    for normalize, rows in fetched:
        for day, groups in normalize(rows, fetched_at).items():
            days.setdefault(day, {}).update(groups)
    if days:
        wellness_store.upsert_source("polar", days)
    return {"days": len(days), "oldest": min(days) if days else None, "newest": max(days) if days else None}
```

(All resources are fetched before anything is written, so a schema error on one leaves the store untouched.)

- [x] **Step 5: Run tests to verify they pass**

Run: `poetry run pytest tests/unit/test_polar_wellness.py -q`
Expected: PASS (7 tests)

- [x] **Step 6: Commit**

```bash
git add resilio/core/polar_wellness.py tests/fixtures/polar tests/unit/test_polar_wellness.py
git commit -m "feat(polar): normalise sleep and Nightly Recharge into the raw wellness store"
```

---

### Task 6: Polar daily steps (ONLY if the probe found a non-transactional activity endpoint)

**Files:**
- Modify: `resilio/core/polar_wellness.py`
- Create: `tests/fixtures/polar/activities.json` (synthetic)
- Test: `tests/unit/test_polar_wellness.py`

**Skip rule:** if Task 2 recorded `activities` as error / no data, skip this task, set `"steps": ["intervals"]` and `"activeKcal": ["intervals"]` in `DEFAULT_PRIORITY` (Task 3 file), commit that one-line change with `fix(wellness): steps from Intervals.icu until Polar exposes daily activity`, and go to Task 7.

**Does NOT cover:** the transactional activity API; partial-wear days (slice 2).

- [x] **Step 1: Synthetic fixture** (key names from the probe; below are the expected ones)

```json
{"activities": [{"date": "2030-01-02", "steps": 9100, "active_calories": 610}]}
```

- [x] **Step 2: Failing test** (append to `tests/unit/test_polar_wellness.py`)

```python
def test_normalize_activities_maps_steps():
    days = polar_wellness.normalize_activities(_fixture("activities")["activities"], "t")
    assert days["2030-01-02"]["activity"]["values"] == {"steps": 9100, "activeKcal": 610}


def test_activity_is_a_synced_resource():
    assert ("/users/activities", "activities", polar_wellness.normalize_activities) in polar_wellness.RESOURCES
```

Also change `payloads` in `test_sync_polar_writes_raw_store` to include `"/users/activities": _fixture("activities")` and the expected `set(day)` to `{"sleep", "nightly_recharge", "activity"}`.

- [x] **Step 3: Run to verify failure**

Run: `poetry run pytest tests/unit/test_polar_wellness.py -q`
Expected: FAIL with `AttributeError: module 'resilio.core.polar_wellness' has no attribute 'normalize_activities'`

- [x] **Step 4: Implement** (in `resilio/core/polar_wellness.py`, before `RESOURCES`, then add the entry)

```python
ACTIVITY_FIELDS = {"steps": "steps", "active_calories": "activeKcal"}


def normalize_activities(rows: list[dict], fetched_at: str) -> dict[str, dict]:
    """Daily activity is keyed by its calendar date (no wake-up shift)."""
    out: dict[str, dict] = {}
    for row in rows:
        try:
            day = date.fromisoformat(str(row.get("date"))[:10]).isoformat()
        except ValueError:
            continue
        values = _pick(row, ACTIVITY_FIELDS)
        if values:
            out[day] = {"activity": {"id": f"activity:{day}", "fetched_at": fetched_at, "values": values}}
    return out
```

```python
RESOURCES: list[tuple[str, str, Callable[[list[dict], str], dict[str, dict]]]] = [
    ("/users/sleep", "nights", normalize_nights),
    ("/users/nightly-recharge", "recharges", normalize_recharges),
    ("/users/activities", "activities", normalize_activities),
]
```

- [x] **Step 5: Run to verify pass**

Run: `poetry run pytest tests/unit/test_polar_wellness.py -q`
Expected: PASS (9 tests)

- [x] **Step 6: Commit**

```bash
git add resilio/core/polar_wellness.py tests/fixtures/polar/activities.json tests/unit/test_polar_wellness.py
git commit -m "feat(polar): daily steps and active energy from AccessLink"
```

---

### Task 7: Intervals.icu writes raw records through the store

**Files:**
- Modify: `resilio/core/intervals.py`
- Test: `tests/unit/test_intervals.py`

**Does NOT cover:** sync state (moves to the orchestrator in Task 8).

- [x] **Step 1: Update tests to the new layout** — in `tests/unit/test_intervals.py` replace the three file-layout tests:

```python
def test_sync_writes_raw_records_with_only_kept_fields(root, monkeypatch):
    seen = {}
    rows = [
        {"id": "2030-01-15", "restingHR": 58, "hrv": None, "ctl": 9.0, "vo2max": 46.0},
        {"id": "2030-02-01", "restingHR": 60},
        {"id": "2030-02-02"},
    ]
    monkeypatch.setattr(intervals.requests, "get", fake_get(rows, seen=seen))
    report = intervals.sync_wellness(today=date(2030, 2, 1), full=True)
    assert report == {"days": 3, "oldest": "2029-02-01", "newest": "2030-02-01"}
    assert seen["url"].endswith("/athlete/i1/wellness")
    assert seen["auth"] == ("API_KEY", SECRET)
    january = yaml.safe_load((root / "data/wellness/sources/intervals/2030-01.yaml").read_text(encoding="utf-8"))
    assert january["days"]["2030-01-15"]["wellness"]["values"] == {"restingHR": 58, "vo2max": 46.0}
    february = yaml.safe_load((root / "data/wellness/sources/intervals/2030-02.yaml").read_text(encoding="utf-8"))
    assert set(february["days"]) == {"2030-02-01"}


def test_incremental_overwrites_recent_days_and_keeps_old(root, monkeypatch):
    monkeypatch.setattr(intervals.requests, "get", fake_get([{"id": "2030-01-15", "restingHR": 58}]))
    intervals.sync_wellness(today=date(2030, 1, 16), full=True)
    monkeypatch.setattr(intervals.requests, "get", fake_get([{"id": "2030-01-16", "restingHR": 57}]))
    report = intervals.sync_wellness(today=date(2030, 1, 16))
    assert report["oldest"] == "2030-01-02"
    days = yaml.safe_load((root / "data/wellness/sources/intervals/2030-01.yaml").read_text(encoding="utf-8"))["days"]
    assert set(days) == {"2030-01-15", "2030-01-16"}


def test_unexpected_payload_writes_nothing(root, monkeypatch):
    monkeypatch.setattr(intervals.requests, "get", fake_get({"status": "busy"}))
    with pytest.raises(intervals.IntervalsError) as err:
        intervals.sync_wellness(today=date(2030, 1, 16))
    assert err.value.error_type == "network"
    assert not (root / "data/wellness/sources").exists()
```

(Delete the old `test_sync_writes_month_files_with_only_kept_fields` and `test_unexpected_payload_does_not_mark_synced`; keep the other tests unchanged.)

- [x] **Step 2: Run to verify failure**

Run: `poetry run pytest tests/unit/test_intervals.py -q`
Expected: FAIL (files written to `data/wellness/2030-01.yaml`, not `sources/intervals/`)

- [x] **Step 3: Implement** — in `resilio/core/intervals.py` delete `_wellness_dir`, `_dump`, `_store`; import the store; replace `sync_wellness`:

```python
from resilio.core import wellness_store
```

```python
def normalize_rows(rows: list[dict], fetched_at: str) -> dict[str, dict]:
    out: dict[str, dict] = {}
    for row in rows:
        values = {f: row[f] for f in KEPT_FIELDS if row.get(f) is not None}
        if values:
            out[str(row.get("id"))] = {"wellness": {"fetched_at": fetched_at, "values": values}}
    return out


def sync_wellness(today: Optional[date] = None, full: bool = False) -> dict:
    today = today or date.today()
    first_run = not wellness_store.source_dir("intervals").exists()
    span = FULL_DAYS if full or first_run else RECENT_DAYS
    oldest = today - timedelta(days=span)
    rows = _fetch(oldest, today)
    days = normalize_rows(rows, datetime.now(timezone.utc).isoformat())
    if days:
        wellness_store.upsert_source("intervals", days)
    return {"days": len(rows), "oldest": oldest.isoformat(), "newest": today.isoformat()}
```

Remove the now-unused `Path` and `yaml` imports and `get_repo_root` if nothing else uses them. Update the module docstring: `"""Read wellness data from Intervals.icu into data/wellness/sources/intervals/. Read-only."""`

- [x] **Step 4: Run to verify pass**

Run: `poetry run pytest tests/unit/test_intervals.py -q`
Expected: PASS (all tests)

- [x] **Step 5: Commit**

```bash
git add resilio/core/intervals.py tests/unit/test_intervals.py
git commit -m "refactor(wellness): Intervals.icu writes raw records through the wellness store"
```

---

### Task 8: Orchestrator + CLI (`wellness sync`, `wellness rebuild`) + settings

**Files:**
- Create: `resilio/core/wellness_sync.py`
- Modify: `resilio/cli/commands/wellness.py`, `resilio/cli/__init__.py` (help text), `config/settings.yaml`
- Test: `tests/unit/test_wellness_sync.py`

**Does NOT cover:** a stale warning when Polar has never succeeded (the per-source failure already says why); exceptions other than `PolarError` / `IntervalsError` (they propagate as bugs).

- [x] **Step 1: Write failing tests**

```python
# tests/unit/test_wellness_sync.py
from datetime import datetime, timedelta, timezone

import pytest
import yaml
from typer.testing import CliRunner

from resilio.cli import app
from resilio.core import intervals, polar, polar_wellness, wellness_store, wellness_sync

NOW = datetime(2030, 1, 10, tzinfo=timezone.utc)


@pytest.fixture
def root(tmp_path, monkeypatch):
    (tmp_path / ".git").mkdir()
    monkeypatch.chdir(tmp_path)
    return tmp_path


def _polar_ok(now=None):
    wellness_store.upsert_source("polar", {"2030-01-09": {"nightly_recharge": {"values": {"hrv": 60.0}}}})
    return {"days": 1, "oldest": "2030-01-09", "newest": "2030-01-09"}


def _intervals_ok(today=None, full=False):
    wellness_store.upsert_source("intervals", {"2030-01-09": {"wellness": {"values": {"hrv": 50.0, "restingHR": 55}}}})
    return {"days": 1, "oldest": "2029-12-26", "newest": "2030-01-09"}


def _polar_fail(now=None):
    raise polar.PolarError("config", "Add polar.client_id")


def _intervals_fail(today=None, full=False):
    raise intervals.IntervalsError("network", "Couldn't reach Intervals.icu.")


def test_both_sources_resolve_into_view(root, monkeypatch):
    monkeypatch.setattr(polar_wellness, "sync_polar", _polar_ok)
    monkeypatch.setattr(intervals, "sync_wellness", _intervals_ok)
    report = wellness_sync.sync_all(now=NOW)
    assert report["ok"] and report["resolved_days"] == 1 and report["warnings"] == []
    view = yaml.safe_load((root / "data/wellness/2030-01.yaml").read_text(encoding="utf-8"))
    assert view["days"]["2030-01-09"]["hrv"] == 60.0
    assert view["days"]["2030-01-09"]["_src"] == {"hrv": "polar", "restingHR": "intervals"}


def test_one_source_failing_still_ok(root, monkeypatch):
    monkeypatch.setattr(polar_wellness, "sync_polar", _polar_fail)
    monkeypatch.setattr(intervals, "sync_wellness", _intervals_ok)
    report = wellness_sync.sync_all(now=NOW)
    assert report["ok"] and report["sources"]["polar"] == {"ok": False, "error_type": "config", "message": "Add polar.client_id"}
    state = wellness_store.read_state()
    assert state["sources"]["polar"]["last_error"] == "config: Add polar.client_id"
    assert state["last_sync_at"] == NOW.isoformat()


def test_both_failing_is_not_ok_and_cli_exits_nonzero(root, monkeypatch):
    monkeypatch.setattr(polar_wellness, "sync_polar", _polar_fail)
    monkeypatch.setattr(intervals, "sync_wellness", _intervals_fail)
    assert wellness_sync.sync_all(now=NOW)["ok"] is False
    result = CliRunner().invoke(app, ["wellness", "sync"])
    assert result.exit_code != 0 and '"error_type": "network"' in result.stdout


def test_legacy_files_are_migrated_before_sync(root, monkeypatch):
    legacy = root / "data/wellness/2029-12.yaml"
    legacy.parent.mkdir(parents=True)
    legacy.write_text(yaml.safe_dump({"days": {"2029-12-01": {"hrv": 70.0}}}), encoding="utf-8")
    monkeypatch.setattr(polar_wellness, "sync_polar", _polar_fail)
    monkeypatch.setattr(intervals, "sync_wellness", _intervals_ok)
    wellness_sync.sync_all(now=NOW)
    view = yaml.safe_load(legacy.read_text(encoding="utf-8"))
    assert view["view"] == "resolved" and view["days"]["2029-12-01"]["hrv"] == 70.0
    assert "2029-12-01" in wellness_store.read_source("intervals")


def test_stale_polar_warning(root, monkeypatch):
    wellness_store.record_sync("polar", ok=True, now=NOW - timedelta(days=22))
    monkeypatch.setattr(polar_wellness, "sync_polar", _polar_fail)
    monkeypatch.setattr(intervals, "sync_wellness", _intervals_ok)
    warnings = wellness_sync.sync_all(now=NOW)["warnings"]
    assert len(warnings) == 1 and "22 days" in warnings[0]


def test_settings_override_priority(root, monkeypatch):
    (root / "config").mkdir()
    (root / "config/settings.yaml").write_text(
        yaml.safe_dump({"wellness": {"source_priority": {"hrv": ["intervals", "polar"]}}}), encoding="utf-8")
    monkeypatch.setattr(polar_wellness, "sync_polar", _polar_ok)
    monkeypatch.setattr(intervals, "sync_wellness", _intervals_ok)
    wellness_sync.sync_all(now=NOW)
    view = yaml.safe_load((root / "data/wellness/2030-01.yaml").read_text(encoding="utf-8"))
    assert view["days"]["2030-01-09"]["hrv"] == 50.0


def test_cli_rebuild(root):
    wellness_store.upsert_source("intervals", {"2030-01-09": {"wellness": {"values": {"hrv": 50.0}}}})
    result = CliRunner().invoke(app, ["wellness", "rebuild"])
    assert result.exit_code == 0 and '"resolved_days": 1' in result.stdout
```

- [x] **Step 2: Run to verify failure**

Run: `poetry run pytest tests/unit/test_wellness_sync.py -q`
Expected: FAIL with `ImportError: cannot import name 'wellness_sync'`

- [x] **Step 3: Implement the orchestrator**

```python
# resilio/core/wellness_sync.py
"""Sync Polar + Intervals.icu raw wellness, then rebuild the resolved view."""
from __future__ import annotations

from datetime import date, datetime, timezone
from typing import Optional

import yaml

from resilio.core import intervals, polar_wellness, wellness_store
from resilio.core.config import get_repo_root
from resilio.core.intervals import IntervalsError
from resilio.core.polar import PolarError
from resilio.core.wellness_resolve import BOUNDS, SOURCES, load_priority, resolve

#: Warn before Polar's ~28-day API window drops nights that were never fetched.
STALE_DAYS = 21


def _settings() -> dict:
    path = get_repo_root() / "config" / "settings.yaml"
    return (yaml.safe_load(path.read_text(encoding="utf-8")) or {}) if path.exists() else {}


def rebuild() -> int:
    wellness_store.migrate_legacy()
    raw = {name: wellness_store.read_source(name) for name in SOURCES}
    resolved = resolve(raw, load_priority(_settings()), BOUNDS)
    wellness_store.write_resolved(resolved)
    return len(resolved)


def stale_warnings(state: dict, now: datetime) -> list[str]:
    last = (((state.get("sources") or {}).get("polar") or {}).get("last_success_at"))
    if not last:
        return []
    age = (now - datetime.fromisoformat(last)).days
    if age > STALE_DAYS:
        return [f"Polar last synced {age} days ago; nights older than ~28 days drop out of Polar's API."]
    return []


def sync_all(today: Optional[date] = None, full: bool = False, now: Optional[datetime] = None) -> dict:
    now = now or datetime.now(timezone.utc)
    wellness_store.migrate_legacy()
    runs = (
        ("polar", lambda: polar_wellness.sync_polar(now=now)),
        ("intervals", lambda: intervals.sync_wellness(today=today, full=full)),
    )
    sources: dict[str, dict] = {}
    for name, run in runs:
        try:
            sources[name] = {"ok": True, **run()}
            wellness_store.record_sync(name, ok=True, now=now)
        except (PolarError, IntervalsError) as exc:
            sources[name] = {"ok": False, "error_type": exc.error_type, "message": exc.message}
            wellness_store.record_sync(name, ok=False, error=f"{exc.error_type}: {exc.message}", now=now)
    days = rebuild()
    return {
        "ok": any(s["ok"] for s in sources.values()),
        "sources": sources,
        "resolved_days": days,
        "warnings": stale_warnings(wellness_store.read_state(), now),
    }
```

- [x] **Step 4: Replace the CLI** (`resilio/cli/commands/wellness.py`)

```python
"""resilio wellness - Polar + Intervals.icu wellness into data/wellness/."""
from __future__ import annotations

import typer

from resilio.cli.errors import get_exit_code_from_envelope
from resilio.cli.output import create_error_envelope, create_success_envelope, output_json
from resilio.core.wellness_sync import rebuild, sync_all

app = typer.Typer(help="Wellness: Polar (primary) + Intervals.icu (history, Garmin)")


@app.command("sync")
def sync_command(
    full: bool = typer.Option(False, "--full", help="Intervals.icu: fetch the last 12 months"),
) -> None:
    """Fetch both sources, then rebuild the combined view."""
    report = sync_all(full=full)
    summary = ", ".join(f"{name} {'ok' if s['ok'] else 'failed'}" for name, s in report["sources"].items())
    if report["ok"]:
        envelope = create_success_envelope(
            f"Wellness synced ({summary}); {report['resolved_days']} days in the combined view.", report
        )
    else:
        failures = [s for s in report["sources"].values() if not s["ok"]]
        error_type = next((s["error_type"] for s in failures if s["error_type"] != "config"), failures[0]["error_type"])
        envelope = create_error_envelope(error_type, f"Wellness sync failed ({summary}).", report)
    output_json(envelope)
    raise typer.Exit(code=get_exit_code_from_envelope(envelope))


@app.command("rebuild")
def rebuild_command() -> None:
    """Rebuild the combined view from the raw sources (no network)."""
    days = rebuild()
    envelope = create_success_envelope(f"Rebuilt the combined wellness view: {days} days.", {"resolved_days": days})
    output_json(envelope)
    raise typer.Exit(code=get_exit_code_from_envelope(envelope))
```

In `resilio/cli/__init__.py` change the wellness help to `"Wellness: Polar (primary) + Intervals.icu"`.

Append to `config/settings.yaml`:

```yaml

# Wellness (resilio wellness sync): which source wins per field in data/wellness/YYYY-MM.yaml.
# Defaults live in resilio/core/wellness_resolve.py (Polar first; restingHR and vo2max from
# Intervals.icu = Garmin). Override a field here, e.g. steps: [intervals].
wellness:
  source_priority: {}
```

- [x] **Step 5: Run to verify pass**

Run: `poetry run pytest tests/unit/test_wellness_sync.py tests/unit/test_intervals.py tests/unit/test_wellness_store.py tests/unit/test_wellness_resolve.py -q`
Expected: PASS

- [x] **Step 6: Commit**

```bash
git add resilio/core/wellness_sync.py resilio/cli/commands/wellness.py resilio/cli/__init__.py config/settings.yaml tests/unit/test_wellness_sync.py
git commit -m "feat(wellness): sync Polar + Intervals.icu and rebuild the combined view"
```

---

### Task 9: Weekly automation precheck runs the wellness sync (notes only)

**Files:**
- Modify: `scripts/automation/weekly_gate.py` (`cmd_precheck`, after the lifting block, ~line 368)
- Test: `tests/unit/test_weekly_automation_app.py`

**Does NOT cover:** any blocker from wellness (by design: nothing plans on wellness yet).

- [x] **Step 1: Failing tests** (append to `tests/unit/test_weekly_automation_app.py`)

```python
def _with_wellness(monkeypatch, result):
    inner = gate.run_cli

    def fake(args, timeout=900, env=None):
        if tuple(args[:2]) == ("wellness", "sync"):
            return result
        return inner(args, timeout=timeout, env=env)

    monkeypatch.setattr(gate, "run_cli", fake)


def test_precheck_wellness_failure_is_a_note_not_a_blocker(env, monkeypatch):
    _with_wellness(monkeypatch, {"rc": 1, "ok": False, "message": "Wellness sync failed (polar failed, intervals failed).", "data": None})
    ctx = _precheck(env)
    assert ctx["sync"]["wellness"]["ok"] is False
    assert not any("ellness" in b for b in ctx["blockers"])
    assert any(n.startswith("Wellness sync failed (not a blocker)") for n in ctx["notes"])


def test_precheck_wellness_partial_and_stale_are_notes(env, monkeypatch):
    data = {"sources": {"polar": {"ok": False, "message": "Polar rejected the token."}, "intervals": {"ok": True}},
            "warnings": ["Polar last synced 22 days ago; nights older than ~28 days drop out of Polar's API."]}
    _with_wellness(monkeypatch, {"rc": 0, "ok": True, "message": "Wellness synced", "data": data})
    ctx = _precheck(env)
    assert "Wellness source polar failed (not a blocker): Polar rejected the token." in ctx["notes"]
    assert any(n.startswith("Wellness: Polar last synced 22 days") for n in ctx["notes"])
    assert not any("ellness" in b for b in ctx["blockers"])
```

- [x] **Step 2: Run to verify failure**

Run: `poetry run pytest tests/unit/test_weekly_automation_app.py -q`
Expected: FAIL with `KeyError: 'wellness'`

- [x] **Step 3: Implement** — in `cmd_precheck`, right after the lifting block (before `google = google_auth_check()`):

```python
    # Wellness (Polar + Intervals.icu): notes only; no planning decision reads wellness yet.
    wellness = run_cli(["wellness", "sync"], timeout=600)
    sync["wellness"] = {"ok": wellness["ok"], "message": wellness["message"]}
    if not wellness["ok"]:
        notes.append(f"Wellness sync failed (not a blocker): {wellness['message']}")
    wdata = wellness.get("data") if isinstance(wellness.get("data"), dict) else {}
    if wellness["ok"]:
        for name, source in (wdata.get("sources") or {}).items():
            if not source.get("ok"):
                notes.append(f"Wellness source {name} failed (not a blocker): {source.get('message')}")
    for warning in wdata.get("warnings") or []:
        notes.append(f"Wellness: {warning}")
```

- [x] **Step 4: Run to verify pass**

Run: `poetry run pytest tests/unit/test_weekly_automation_app.py tests/unit/test_weekly_automation.py -q`
Expected: PASS

- [x] **Step 5: Commit**

```bash
git add scripts/automation/weekly_gate.py tests/unit/test_weekly_automation_app.py
git commit -m "feat(automation): weekly precheck syncs wellness as notes, never a blocker"
```

---

### Task 10: Docs, live migration, verification

**Files:**
- Create: `docs/coaching/cli/cli_wellness.md`
- Modify: `docs/coaching/cli/index.md`, `CLAUDE.md`

- [x] **Step 1: CLI reference** — `docs/coaching/cli/cli_wellness.md`:

```markdown
# Wellness and Polar commands

Wellness comes from two sources: **Polar AccessLink** (Polar Loop: sleep, stages, HRV, sleeping HR,
breathing rate, ANS charge, Recharge status, steps when available) and **Intervals.icu** (Polar history
before AccessLink, Garmin resting HR and VO2max). Raw values per source live in
`data/wellness/sources/<source>/`; `data/wellness/YYYY-MM.yaml` is the combined view (one value per field
per day, `_src` = which source, `_rejected` = implausible values left out). Missing means missing, never 0.

| Command | What it does |
|---|---|
| `resilio polar auth url` | Authorization URL (client id/secret in `config/secrets.local.yaml` → `polar`) |
| `resilio polar auth exchange --code CODE` | Token + Polar user registration (token in `config/polar_token.local.yaml`) |
| `resilio polar auth status` | Connected or not, token expiry if any (never prints the token) |
| `resilio wellness sync [--full]` | Both sources, then rebuild; ok if at least one source worked |
| `resilio wellness rebuild` | Rebuild the combined view from raw files (no network) |

Source priority per field: `config/settings.yaml` → `wellness.source_priority` (defaults in
`resilio/core/wellness_resolve.py`). Polar's API keeps ~28 days: a warning appears after 21 days without
a Polar sync. `avgSleepingHR` (Polar) is not a resting HR; `restingHR` comes from Garmin via Intervals.icu.
Polar exercises are never imported (runs come from Strava, sessions from the app).
```

Add to `docs/coaching/cli/index.md` next to the other command-group links:

```markdown
- [Wellness and Polar](cli_wellness.md) — `resilio wellness sync|rebuild`, `resilio polar auth url|exchange|status`
```

- [x] **Step 2: CLAUDE.md** — in "Automation (weekly, unattended)", the Precheck bullet: after `` `resilio lift sync` `` (HYROX app logs), insert `` `resilio wellness sync` `` (Polar + Intervals.icu; failures and a stale-Polar warning are notes, never a stop), ``. In "CLI Essentials → Common coaching commands" add:

```bash
resilio wellness sync                    # Polar (primary) + Intervals.icu -> data/wellness/ (combined view)
```

- [ ] **Step 3: Full test suite**

Run: `poetry run pytest -q -x --ignore=tests/e2e 2>&1 | tail -15`
Expected: no new failures vs main (main had 5 known failures on 2026-12-01: 4 skill/CLAUDE.md contract tests + `test_no_regression_running_lifting`). If a contract test now fails on the CLAUDE.md edit, align the wording it checks.

- [ ] **Step 4: Live migration + sync (real data, local only)**

Run: `poetry run resilio wellness sync`
Expected: `"ok": true`, `sources.intervals.ok` true, `sources.polar.ok` true (or config error if Task 2 step 1 is not done yet). Then:
- `ls data/wellness/sources/intervals | head` shows 2025-11 … 2026-12.
- `poetry run python -c "import yaml; d=yaml.safe_load(open('data/wellness/2026-10.yaml'))['days']['2026-10-05']; print(d)"` → no `restingHR`, `_rejected.restingHR` lists 123.
- After 1-2 minutes, `ls data/wellness/sources` still exists (Resilio Sync did not revert).

- [ ] **Step 5: Dashboard still renders wellness**

Run: `poetry run resilio dashboard --help` to find the build/serve command, run it, and check the Sleep / HRV / Resting HR rings show values for recent days.
Expected: rings present; Sources table shows the wellness last sync.

- [x] **Step 6: Commit**

```bash
git add docs/coaching/cli/cli_wellness.md docs/coaching/cli/index.md CLAUDE.md
git commit -m "docs(wellness): Polar + Intervals.icu wellness commands and automation note"
```

---

## Rollback

All data changes are local and gitignored. To roll back: check out `main`, delete `data/wellness/[0-9]*.yaml` (resolved views), and run `resilio wellness sync --full`, which refetches 365 days from Intervals.icu in the old flat layout. `data/wellness/sources/` and `config/polar_token.local.yaml` can stay (main ignores them) or be deleted.
