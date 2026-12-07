from datetime import date

import pytest
import requests
import yaml
from typer.testing import CliRunner

from resilio.cli import app
from resilio.core import intervals, wellness_store

SECRET = "super-secret-value"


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


def test_unexpected_payload_writes_nothing(root, monkeypatch):
    monkeypatch.setattr(intervals.requests, "get", fake_get({"status": "busy"}))
    with pytest.raises(intervals.IntervalsError) as err:
        intervals.sync_wellness(today=date(2030, 1, 16))
    assert err.value.error_type == "network"
    assert not (root / "data/wellness/sources").exists()


def test_non_json_200_is_network_error_and_writes_nothing(root, monkeypatch):
    monkeypatch.setattr(intervals.requests, "get", fake_get(ValueError("no json")))
    with pytest.raises(intervals.IntervalsError) as err:
        intervals.sync_wellness(today=date(2030, 2, 1), full=True)
    assert err.value.error_type == "network" and "not JSON" in err.value.message
    assert not wellness_store.source_dir("intervals").exists()


def test_normalize_skips_non_dict_rows():
    out = intervals.normalize_rows(["x", None, {"id": "2030-01-01", "restingHR": 50}], "t")
    assert list(out) == ["2030-01-01"]
