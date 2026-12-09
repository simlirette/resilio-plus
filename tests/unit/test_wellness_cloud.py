from datetime import datetime, timezone

import pytest
import yaml

from resilio.core import wellness_cloud as cloud
from resilio.core import wellness_store as store
from resilio.dashboard import loaders

NOW = datetime(2030, 1, 10, 12, tzinfo=timezone.utc)
KEY = "service-role-secret"


class FakeDB:
    def __init__(self, raw=None, days=None, state=None):
        self.tables = {"wellness_raw": raw or [], "wellness_days": days or [], "wellness_sync_state": state or []}
        self.upserts = []
        self.params = {}

    def select(self, table, params):
        assert params["athlete_id"] == "eq.ath-1"
        self.params[table] = params
        return [dict(r) for r in self.tables[table]]

    def upsert(self, table, rows, on_conflict):
        self.upserts.append((table, on_conflict, rows))
        return len(rows)


RAW = [
    {"source": "polar", "day": "2030-01-09", "grp": "nightly_recharge", "vals": {"hrv": 60},
     "provider_id": "recharge:2030-01-09", "device": None, "fetched_at": "2030-01-10T05:00:00+00:00"},
    {"source": "intervals", "day": "2030-01-09", "grp": "wellness", "vals": {"restingHR": 55},
     "provider_id": None, "device": None, "fetched_at": "2030-01-10T05:00:00+00:00"},
]
DAYS = [{"day": "2030-01-09", "vals": {"hrv": 60, "restingHR": 55}, "src": {"hrv": "polar", "restingHR": "intervals"},
         "rejected": {}, "resolved_at": "2030-01-10T05:00:00+00:00"}]
STATE = [{"source": "polar", "last_attempt_at": "2030-01-10T05:00:00+00:00", "last_success_at": "2030-01-10T05:00:00+00:00", "last_error": None},
         {"source": "intervals", "last_attempt_at": "2030-01-10T05:00:00+00:00", "last_success_at": "2030-01-10T05:00:00+00:00", "last_error": None}]


@pytest.fixture
def root(tmp_path, monkeypatch):
    (tmp_path / ".git").mkdir()
    monkeypatch.chdir(tmp_path)
    return tmp_path


def _y(p):
    return yaml.safe_load(p.read_text(encoding="utf-8"))


def test_mirror_writes_slice1_format(root):
    out = cloud.mirror(FakeDB(RAW, DAYS, STATE), "ath-1", now=NOW)
    assert out["ok"] and out["resolved_days"] == 1 and out["warnings"] == []
    assert out["sources"]["polar"] == {"ok": True, "message": None, "last_success_at": "2030-01-10T05:00:00+00:00"}
    raw = _y(root / "data/wellness/sources/polar/2030-01.yaml")["days"]["2030-01-09"]["nightly_recharge"]
    assert raw == {"id": "recharge:2030-01-09", "fetched_at": "2030-01-10T05:00:00+00:00", "values": {"hrv": 60}}
    view = _y(root / "data/wellness/2030-01.yaml")
    assert view["view"] == "resolved"
    assert view["days"]["2030-01-09"] == {"hrv": 60, "restingHR": 55, "_src": {"hrv": "polar", "restingHR": "intervals"}}
    assert loaders.load_wellness_series("hrv") == [(datetime(2030, 1, 9).date(), 60.0)]
    state = loaders.load_wellness_state()
    assert state["last_sync_at"] == "2030-01-10T05:00:00+00:00"
    assert state["sources"]["intervals"]["last_success_at"] == "2030-01-10T05:00:00+00:00"


def test_mirror_keeps_rejected(root):
    days = [{**DAYS[0], "rejected": {"restingHR": [{"value": 123, "source": "intervals", "reason": "outside 30-100"}]}}]
    cloud.mirror(FakeDB(RAW, days, STATE), "ath-1", now=NOW)
    assert _y(root / "data/wellness/2030-01.yaml")["days"]["2030-01-09"]["_rejected"]["restingHR"][0]["value"] == 123


def test_mirror_refuses_to_drop_local_days(root):
    store.upsert_source("intervals", {"2029-12-01": {"wellness": {"fetched_at": None, "values": {"hrv": 70.0}}}})
    with pytest.raises(cloud.MirrorRefused) as err:
        cloud.mirror(FakeDB(RAW, DAYS, STATE), "ath-1", now=NOW)
    assert "push-history" in str(err.value)
    assert (root / "data/wellness/sources/intervals/2029-12.yaml").exists()


def test_stale_and_error_warnings(root):
    old = [{**STATE[0], "last_success_at": "2030-01-08T05:00:00+00:00", "last_error": "auth: Polar token rejected"},
           {**STATE[1], "last_success_at": None}]
    out = cloud.mirror(FakeDB(RAW, DAYS, old), "ath-1", now=NOW)
    assert out["sources"]["polar"]["ok"] is False
    assert any("polar" in w and "55 h" in w for w in out["warnings"])
    assert any("intervals" in w and "no successful cloud sync" in w for w in out["warnings"])


def test_push_history_uploads_local_raw(root):
    store.upsert_source("polar", {"2030-01-09": {"sleep": {"id": "sleep:2030-01-09", "fetched_at": "t", "device": "D1", "values": {"sleepSecs": 25000}}}})
    store.upsert_source("intervals", {"2029-12-01": {"wellness": {"fetched_at": None, "values": {"hrv": 70.0}}}})
    db = FakeDB()
    n = cloud.upload_history(db, "ath-1")
    assert n == {"rows": 2, "skipped": 0}
    table, conflict, rows = db.upserts[0]
    assert table == "wellness_raw" and conflict == "athlete_id,source,day,grp"
    assert {"athlete_id": "ath-1", "source": "polar", "day": "2030-01-09", "grp": "sleep", "vals": {"sleepSecs": 25000},
            "provider_id": "sleep:2030-01-09", "device": "D1", "fetched_at": "t"} in rows


def test_call_function_never_leaks_key(root):
    class FakeHttp:
        def __init__(self):
            self.seen = None

        def post(self, url, headers=None, json=None, timeout=None):
            self.seen = (url, headers, json)

            class R:
                status_code = 500
                def json(self):
                    return {"error": "boom"}
            return R()

    http = FakeHttp()
    cfg = cloud.AppLinkConfig(url="https://x.supabase.co", service_key=KEY, athlete_email="a@b")
    with pytest.raises(cloud.AppLinkError) as err:
        cloud.call_function(cfg, {"rebuild": "all", "athlete_id": "ath-1"}, http=http)
    assert http.seen[0] == "https://x.supabase.co/functions/v1/wellness"
    assert http.seen[1]["Authorization"] == f"Bearer {KEY}"
    assert KEY not in str(err.value)


def test_mirror_refuses_partial_groups(root):
    store.upsert_source("polar", {"2030-01-09": {"nightly_recharge": {"fetched_at": None, "values": {"hrv": 60}},
                                                 "sleep": {"fetched_at": None, "values": {"sleepSecs": 1}}}})
    store.upsert_source("intervals", {"2030-01-09": {"wellness": {"fetched_at": None, "values": {"restingHR": 55}}}})
    before = (root / "data/wellness/sources/polar/2030-01.yaml").read_text(encoding="utf-8")
    with pytest.raises(cloud.MirrorRefused) as err:
        cloud.mirror(FakeDB(RAW, DAYS, STATE), "ath-1", now=NOW)
    assert "push-history" in str(err.value)
    assert (root / "data/wellness/sources/polar/2030-01.yaml").read_text(encoding="utf-8") == before


def test_mirror_refuses_missing_resolved_day(root):
    store.write_resolved({"2029-12-01": {"hrv": 70.0}})
    with pytest.raises(cloud.MirrorRefused) as err:
        cloud.mirror(FakeDB(RAW, DAYS, STATE), "ath-1", now=NOW)
    assert "push-history" in str(err.value)
    assert (root / "data/wellness/2029-12.yaml").exists()
    assert not (root / "data/wellness/sources/polar").exists()


def test_selects_are_ordered(root):
    db = FakeDB(RAW, DAYS, STATE)
    cloud.mirror(db, "ath-1", now=NOW)
    assert db.params["wellness_raw"]["order"] == "source.asc,day.asc,grp.asc"
    assert db.params["wellness_days"]["order"] == "day.asc"
    assert db.params["wellness_sync_state"]["order"] == "source.asc"


def test_upload_history_skips_invalid_keys(root):
    store.upsert_source("polar", {"2030-01-09": {"sleep": {"fetched_at": "t", "values": {"a": 1}}, "bogus": {"values": {}}},
                                  "2030-1-5x": {"sleep": {"fetched_at": "t", "values": {"a": 1}}},
                                  "2030-02-30": {"sleep": {"fetched_at": "t", "values": {"a": 1}}}})
    db = FakeDB()
    assert cloud.upload_history(db, "ath-1") == {"rows": 1, "skipped": 3}
    assert len(db.upserts[0][2]) == 1


def test_call_function_non_json(root):
    class Http:
        def post(self, url, headers=None, json=None, timeout=None):
            class R:
                status_code = 200
                def json(self):
                    raise ValueError("Expecting value")
            return R()
    cfg = cloud.AppLinkConfig(url="https://x.supabase.co", service_key=KEY, athlete_email="a@b")
    with pytest.raises(cloud.AppLinkError) as err:
        cloud.call_function(cfg, {}, http=Http())
    assert err.value.kind == "api_error" and "non-JSON" in err.value.message


def test_stale_uses_exact_hours_and_never_synced_message(root):
    # 36.5 h: int() would show 36 and not flag; exact hours flags it
    st = [{**STATE[0], "last_success_at": "2030-01-08T23:30:00+00:00"}]
    out = cloud.mirror(FakeDB(RAW, DAYS, st), "ath-1", now=datetime(2030, 1, 10, 12, 0, tzinfo=timezone.utc))
    assert any("polar" in w and "36 h" in w for w in out["warnings"])
    assert out["sources"]["intervals"]["message"] == "never synced"
