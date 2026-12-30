"""Garmin Personal API probe (docs/design/hyrox-ui/scores/phase-4-connections.md, part A): does Garmin return VO2max?
Read only; the key and the token never appear in any output."""

from __future__ import annotations

import json
from datetime import date

import httpx
import pytest

KEY = "gk_live_ABCDEF0123456789"
TOKEN = "fake-token-header.fake-token-payload.fake-token-signature"
TODAY = date(2026, 12, 27)


def _write(tmp_path, text: str):
    (tmp_path / "secrets.local.yaml").write_text(text, encoding="utf-8")
    return tmp_path


# ---------------------------------------------------------------- the key


def test_key_written_directly_under_garmin(tmp_path):
    from resilio.core.garmin import api_key

    assert api_key(_write(tmp_path, f"garmin: {KEY}\n")) == KEY


def test_key_in_a_personal_api_key_field(tmp_path):
    from resilio.core.garmin import api_key

    assert api_key(_write(tmp_path, f"garmin:\n  personal_api_key: '{KEY}'\n")) == KEY


def test_key_written_with_its_full_name_inside_the_section(tmp_path):
    from resilio.core.garmin import api_key

    assert api_key(_write(tmp_path, f"garmin:\n  garmin.personal_api_key: \"{KEY}\"\n")) == KEY


@pytest.mark.parametrize("text", ["strava: {}\n", "garmin:\n", "garmin:\n  personal_api_key: PASTE-KEY-HERE\n", "garmin: ''\n"])
def test_missing_key_says_where_to_put_it(tmp_path, text):
    from resilio.core.garmin import GarminError, api_key

    with pytest.raises(GarminError) as e:
        api_key(_write(tmp_path, text))
    assert e.value.kind == "config" and "personal_api_key" in e.value.message


# ---------------------------------------------------------------- fake Garmin


def _garmin(vo2_answers=None, token_status=200, data_status=200):
    """A fake personal.connectapi.garmin.com; records the requests it got."""
    seen: list[httpx.Request] = []
    answers = list(vo2_answers or [])

    def handler(req: httpx.Request) -> httpx.Response:
        seen.append(req)
        if req.url.path == "/personalapitoken-service/personal-api/personal-api-key/token":
            assert req.method == "POST" and req.headers["authorization"] == f"ApiKey {KEY}"
            return httpx.Response(token_status, text=TOKEN if token_status == 200 else "nope")
        assert req.url.path.startswith("/metrics-service/metrics/maxmet/daily/")
        assert req.headers["authorization"] == f"Bearer {TOKEN}"
        if data_status != 200:
            return httpx.Response(data_status, text="error")
        return httpx.Response(200, json=answers.pop(0) if answers else [])

    return httpx.Client(transport=httpx.MockTransport(handler), base_url="https://personal.connectapi.garmin.com"), seen


def _day(d: str, vo2: float):
    return {"generic": {"calendarDate": d, "vo2MaxPreciseValue": vo2 + 0.3, "vo2MaxValue": vo2}, "cycling": None}


def test_probe_asks_90_days_in_30_day_requests_and_lists_the_values():
    from resilio.core.garmin import GarminClient, probe

    http, seen = _garmin([[_day("2026-10-01", 45)], [], [_day("2026-12-20", 47), _day("2026-12-21", 47)]])
    r = probe(GarminClient(KEY, http=http), TODAY, days=90)
    paths = [q.url.path for q in seen if "maxmet" in q.url.path]
    assert paths == [
        "/metrics-service/metrics/maxmet/daily/2026-09-29/2026-10-28",
        "/metrics-service/metrics/maxmet/daily/2026-10-29/2026-11-27",
        "/metrics-service/metrics/maxmet/daily/2026-11-28/2026-12-27",
    ]
    assert sum(1 for q in seen if q.url.path.endswith("/token")) == 1  # one token for the whole probe
    assert [(v["day"], v["value"]) for v in r["values"]] == [("2026-10-01", 45), ("2026-12-20", 47), ("2026-12-21", 47)]
    assert r["values"][0]["field"] == "generic.vo2MaxValue"
    assert r["fields"] == []


def test_probe_with_no_vo2max_shows_only_the_field_names():
    from resilio.core.garmin import GarminClient, probe

    http, _ = _garmin([[{"generic": {"calendarDate": "2026-12-20", "fitnessAge": 31}}], [], []])
    r = probe(GarminClient(KEY, http=http), TODAY, days=90)
    assert r["values"] == []
    assert r["fields"] == ["generic", "generic.calendarDate", "generic.fitnessAge"]
    assert "31" not in json.dumps(r)  # names only, never values


def test_a_refused_key_says_so_in_plain_words():
    from resilio.core.garmin import GarminClient, GarminError, probe

    http, _ = _garmin(token_status=401)
    with pytest.raises(GarminError) as e:
        probe(GarminClient(KEY, http=http), TODAY)
    assert e.value.kind == "bad_key"
    assert e.value.message == "This key doesn't work. Create a new one and try again."


def test_garmin_not_answering():
    from resilio.core.garmin import GarminClient, GarminError, probe

    def down(req):
        raise httpx.ConnectError("connection refused", request=req)

    http = httpx.Client(transport=httpx.MockTransport(down), base_url="https://personal.connectapi.garmin.com")
    with pytest.raises(GarminError) as e:
        probe(GarminClient(KEY, http=http), TODAY)
    assert e.value.kind == "no_answer" and e.value.message == "Garmin didn't answer. Try again later."


@pytest.mark.parametrize("status, kind", [(500, "no_answer"), (429, "rate_limited"), (403, "refused")])
def test_data_call_errors(status, kind):
    from resilio.core.garmin import GarminClient, GarminError, probe

    http, _ = _garmin(data_status=status)
    with pytest.raises(GarminError) as e:
        probe(GarminClient(KEY, http=http), TODAY)
    assert e.value.kind == kind
    assert KEY not in e.value.message and TOKEN not in e.value.message


# ---------------------------------------------------------------- CLI: never the key or the token


def test_cli_probe_prints_values_and_never_the_key_or_token(monkeypatch):
    from typer.testing import CliRunner

    from resilio.cli.commands import garmin as cli
    from resilio.core import garmin

    http, _ = _garmin([[_day("2026-12-20", 47)], [], []])
    monkeypatch.setattr(cli, "_client", lambda: garmin.GarminClient(KEY, http=http))
    monkeypatch.setattr(cli, "_today", lambda: TODAY)
    out = CliRunner().invoke(cli.app, ["probe"])
    assert out.exit_code == 0, out.output
    assert "1 VO2max value" in out.output and "47" in out.output and "2026-12-20" in out.output
    assert KEY not in out.output and TOKEN not in out.output


def test_cli_probe_error_never_shows_the_key(monkeypatch):
    from typer.testing import CliRunner

    from resilio.cli.commands import garmin as cli
    from resilio.core import garmin

    http, _ = _garmin(token_status=401)
    monkeypatch.setattr(cli, "_client", lambda: garmin.GarminClient(KEY, http=http))
    out = CliRunner().invoke(cli.app, ["probe"])
    assert out.exit_code != 0
    assert "This key doesn't work" in out.output
    assert KEY not in out.output and TOKEN not in out.output
