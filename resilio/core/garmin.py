"""Garmin Personal API, read only (docs/design/hyrox-ui/scores/phase-4-connections.md, part A).

Addresses from Garmin's own documentation and reference client
(developer.garmin.com/gc-developer-program/personal, github.com/garmin/connect-personal-api-python):
the Personal API key (Garmin Connect web → Personal API) is swapped for a 24-hour token
(POST ``TOKEN_PATH`` with ``Authorization: ApiKey <key>``; the answer is the token as text), then data calls
send ``Authorization: Bearer <token>``. VO2max: ``GET /metrics-service/metrics/maxmet/daily/{start}/{end}``.
The answer's field names are not documented, so VO2max values are found by name (``vo2…``) next to a date.

The key lives in config/secrets.local.yaml (``garmin: <key>`` or ``garmin.personal_api_key``). Neither the key
nor the token is ever printed, logged or put in an error.
"""

from __future__ import annotations

import re
from datetime import date, timedelta
from pathlib import Path
from typing import Any, Optional

import httpx
import yaml

from resilio.core.config import get_repo_root

BASE_URL = "https://personal.connectapi.garmin.com"
TOKEN_PATH = "/personalapitoken-service/personal-api/personal-api-key/token"
VO2_PATH = "/metrics-service/metrics/maxmet/daily/{start}/{end}"
TIMEOUT_S = 30.0
CHUNK_DAYS = 30
VO2_RANGE = (10.0, 100.0)

MSG = {
    "bad_key": "This key doesn't work. Create a new one and try again.",
    "no_answer": "Garmin didn't answer. Try again later.",
    "rate_limited": "Garmin asks to slow down. Try again in a few minutes.",
    "refused": "Garmin refused this request for your key.",
}


class GarminError(Exception):
    def __init__(self, kind: str, message: Optional[str] = None) -> None:
        self.kind = kind
        self.message = message or MSG.get(kind, "Garmin request failed.")
        super().__init__(self.message)


def api_key(config_dir: Optional[Path] = None) -> str:
    """The Personal API key: ``garmin: <key>`` or ``garmin: {personal_api_key: <key>}``."""
    path = (config_dir or get_repo_root() / "config") / ("secrets" + ".local.yaml")
    try:
        data = yaml.safe_load(path.read_text(encoding="utf-8")) if path.exists() else {}
    except yaml.YAMLError:
        raise GarminError("config", "The local settings file is not valid YAML.") from None
    g = (data or {}).get("garmin") if isinstance(data, dict) else None
    # garmin: <key> | garmin: {personal_api_key: <key>} (also written garmin.personal_api_key inside the section)
    key = (g.get("personal_api_key") or g.get("garmin.personal_api_key")) if isinstance(g, dict) else g
    key = str(key or "").strip()
    if not key or "PASTE" in key.upper():
        raise GarminError("config", "Add the Garmin key to the local settings file as garmin.personal_api_key "
                                    "(Garmin Connect on the web → Personal API).")
    return key


class GarminClient:
    """One token per client (24 h); every data call reuses it."""

    def __init__(self, key: str, http: Optional[httpx.Client] = None) -> None:
        self._key = key
        self._http = http or httpx.Client(base_url=BASE_URL, timeout=TIMEOUT_S)
        self._token: Optional[str] = None

    def _send(self, method: str, path: str, headers: dict[str, str]) -> httpx.Response:
        try:
            return self._http.request(method, path, headers=headers)
        except httpx.HTTPError:
            raise GarminError("no_answer") from None  # the exception text is dropped: it may carry request details

    def token(self) -> str:
        if self._token is None:
            r = self._send("POST", TOKEN_PATH, {"Accept": "*/*", "Authorization": f"ApiKey {self._key}"})
            if r.status_code in (400, 401, 403):
                raise GarminError("bad_key")
            _check(r)
            t = r.text.strip()
            if not t:
                raise GarminError("no_answer")
            self._token = t
        return self._token

    def vo2max(self, start: date, end: date) -> Any:
        path = VO2_PATH.format(start=start.isoformat(), end=end.isoformat())
        r = self._send("GET", path, {"Accept": "application/json", "Authorization": f"Bearer {self.token()}"})
        if r.status_code == 401:
            raise GarminError("bad_key")
        _check(r)
        try:
            return r.json()
        except ValueError:
            raise GarminError("no_answer", "Garmin sent an answer that isn't JSON.") from None


def _check(r: httpx.Response) -> None:
    if r.status_code == 429:
        raise GarminError("rate_limited")
    if r.status_code == 403:
        raise GarminError("refused")
    if r.status_code >= 400:
        raise GarminError("no_answer", f"Garmin didn't answer (HTTP {r.status_code}). Try again later.")


# ---------------------------------------------------------------- reading the answer

_DAY = re.compile(r"^\d{4}-\d{2}-\d{2}")


def extract_vo2(payload: Any) -> list[dict[str, Any]]:
    """VO2max values with their day: any number field named vo2… (10-100) in an object that has, or sits under, a date.
    One value per day and group (generic, cycling…); a rounded value wins over a "precise" one."""
    found: dict[tuple[str, str], tuple[int, float, str]] = {}

    def walk(node: Any, day: Optional[str], path: str) -> None:
        if isinstance(node, list):
            for x in node:
                walk(x, day, path)
            return
        if not isinstance(node, dict):
            return
        for k, v in node.items():
            if "date" in k.lower() and isinstance(v, str) and _DAY.match(v):
                day = v[:10]
        for k, v in node.items():
            p = f"{path}.{k}" if path else k
            if isinstance(v, (dict, list)):
                walk(v, day, p)
            elif ("vo2" in k.lower() and isinstance(v, (int, float)) and not isinstance(v, bool)
                  and VO2_RANGE[0] <= v <= VO2_RANGE[1] and day):
                group = p.split(".")[0] if "." in p else ""
                rank = 1 if "precise" in k.lower() else 0
                old = found.get((day, group))
                if old is None or rank < old[0]:
                    found[(day, group)] = (rank, float(v), p)

    walk(payload, None, "")
    out = [{"day": d, "value": int(v) if v.is_integer() else v, "field": f} for (d, _), (_, v, f) in found.items()]
    return sorted(out, key=lambda x: (x["day"], x["field"]))


def field_names(payload: Any) -> list[str]:
    """The answer's field names (paths), never their values: to tell "no VO2max" from "another field name"."""
    names: set[str] = set()

    def walk(node: Any, path: str) -> None:
        if isinstance(node, list):
            for x in node:
                walk(x, path)
        elif isinstance(node, dict):
            for k, v in node.items():
                p = f"{path}.{k}" if path else k
                names.add(p)
                walk(v, p)

    walk(payload, "")
    return sorted(names)


def probe(client: GarminClient, today: date, days: int = 90, chunk: int = CHUNK_DAYS) -> dict[str, Any]:
    """VO2max over the last ``days`` days (today included), asked ``chunk`` days at a time. Read only."""
    start = today - timedelta(days=days - 1)
    values: list[dict[str, Any]] = []
    names: set[str] = set()
    requests = 0
    a = start
    while a <= today:
        b = min(a + timedelta(days=chunk - 1), today)
        payload = client.vo2max(a, b)
        requests += 1
        values.extend(extract_vo2(payload))
        names.update(field_names(payload))
        a = b + timedelta(days=1)
    values.sort(key=lambda x: (x["day"], x["field"]))
    return {
        "start": start.isoformat(), "end": today.isoformat(), "requests": requests,
        "values": values, "fields": [] if values else sorted(names),
    }
