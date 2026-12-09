"""resilio wellness sync: copy the cloud wellness (Supabase, filled by the `wellness` Edge Function)
into data/wellness/. push-history: upload the local history once, then ask the function to rebuild."""
from __future__ import annotations

from datetime import datetime
from typing import Optional

import yaml

from resilio.core import wellness_cloud
from resilio.core.applink.client import AppLinkError, connect, load_app_config


def _fail(error_type: str, message: str) -> dict:
    return {"ok": False, "error_type": error_type, "message": message, "sources": {}, "warnings": []}


def sync_all(now: Optional[datetime] = None) -> dict:
    try:
        db, athlete_id = connect()
        return wellness_cloud.mirror(db, athlete_id, now=now)
    except AppLinkError as exc:
        return _fail(exc.kind, exc.message)
    except wellness_cloud.MirrorRefused as exc:
        return _fail("refused", str(exc))
    except (yaml.YAMLError, OSError):
        # Never include the exception text: it could echo the secrets file.
        return _fail("config", "config/secrets.local.yaml could not be read.")


def push_history() -> dict:
    db, athlete_id = connect()
    uploaded = wellness_cloud.upload_history(db, athlete_id)
    result = wellness_cloud.call_function(load_app_config(), {"rebuild": "all", "athlete_id": athlete_id})
    return {"raw_rows": uploaded["rows"], "skipped": uploaded["skipped"], "resolved_days": (result or {}).get("resolved_days")}
