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


def test_write_resolved_refuses_unmigrated_legacy_month(root):
    legacy = root / "data/wellness/2030-01.yaml"
    legacy.parent.mkdir(parents=True)
    legacy.write_text(yaml.safe_dump({"days": {"2030-01-02": {"hrv": 70.0}}}), encoding="utf-8")
    with pytest.raises(RuntimeError, match="migrate_legacy"):
        store.write_resolved({"2030-01-02": {"hrv": 60.0}})
    assert _y(legacy)["days"]["2030-01-02"]["hrv"] == 70.0


def test_remigration_does_not_clobber_newer_data(root):
    store.upsert_source("intervals", {"2030-03-02": {"wellness": {"fetched_at": "t", "values": {"hrv": 80.0}}}})
    legacy = root / "data/wellness/2030-03.yaml"
    legacy.write_text(yaml.safe_dump({"days": {"2030-03-02": {"hrv": 72.0}, "2030-03-03": {"hrv": 71.0}}}), encoding="utf-8")
    assert store.migrate_legacy() == 1
    days = store.read_source("intervals")
    assert days["2030-03-02"]["wellness"]["values"]["hrv"] == 80.0
    assert days["2030-03-03"]["wellness"]["values"]["hrv"] == 71.0
    assert not legacy.exists()


def test_write_resolved_guard_runs_before_any_unlink(root):
    store.write_resolved({"2030-02-02": {"hrv": 61.0}})
    stale = root / "data/wellness/2030-02.yaml"
    legacy = root / "data/wellness/2030-01.yaml"
    legacy.write_text(yaml.safe_dump({"days": {"2030-01-02": {"hrv": 70.0}}}), encoding="utf-8")
    with pytest.raises(RuntimeError, match="migrate_legacy"):
        store.write_resolved({"2030-01-02": {"hrv": 60.0}})
    assert stale.exists()
