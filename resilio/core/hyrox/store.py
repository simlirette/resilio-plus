"""File-backed storage for HYROX data under ``data/hyrox/``.

    results/YYYY-MM-DD_<venue-slug>.yaml   one athlete-provided race result per file
    results/archive/                       replaced results (never deleted)

Results are pasted or uploaded by the athlete. Nothing here fetches results from any website.
"""

from __future__ import annotations

import re
from datetime import date
from pathlib import Path
from typing import Optional

import yaml

from resilio.core.hyrox import data
from resilio.schemas.hyrox import HyroxRaceResult

SPLIT_SUM_TOLERANCE_S = 10  # result pages round each split


class HyroxStoreError(Exception):
    """Invalid or conflicting HYROX data."""


def default_hyrox_dir() -> Path:
    from resilio.core.config import get_repo_root

    return get_repo_root() / "data" / "hyrox"


def _slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-") or "venue"


class HyroxStore:
    def __init__(self, base_dir: Optional[Path] = None):
        self.base_dir = Path(base_dir) if base_dir is not None else default_hyrox_dir()
        self.results_dir = self.base_dir / "results"

    def _path(self, result: HyroxRaceResult) -> Path:
        return self.results_dir / f"{result.date.isoformat()}_{_slug(result.venue)}.yaml"

    def add(self, result: HyroxRaceResult, replace: bool = False,
            today: Optional[date] = None) -> tuple[Path, list[str]]:
        try:
            data.race_load(result.division, "sled_push")
        except data.HyroxDataError as exc:
            raise HyroxStoreError(str(exc)) from exc
        warnings: list[str] = []
        diff = result.split_sum_s() - result.total_s
        if abs(diff) > SPLIT_SUM_TOLERANCE_S:
            warnings.append(f"Runs + stations + Roxzone ({result.split_sum_s()} s) differ from the total "
                            f"({result.total_s} s) by {diff:+d} s; check the pasted splits")
        path = self._path(result)
        if path.exists():
            if not replace:
                raise HyroxStoreError(f"A result for {result.date} at {result.venue} is already stored; "
                                      "use --replace to update it (the old file is archived)")
            stamp = (today or date.today()).isoformat()
            archive = self.results_dir / "archive" / f"{path.stem}_{stamp}.yaml"
            archive.parent.mkdir(parents=True, exist_ok=True)
            path.replace(archive)
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(".yaml.tmp")
        tmp.write_text(yaml.safe_dump(result.model_dump(mode="json"), sort_keys=False, allow_unicode=True),
                       encoding="utf-8")
        tmp.replace(path)
        return path, warnings

    def list(self) -> list[HyroxRaceResult]:
        if not self.results_dir.exists():
            return []
        out = [HyroxRaceResult(**yaml.safe_load(p.read_text(encoding="utf-8")))
               for p in sorted(self.results_dir.glob("*.yaml"))]
        return sorted(out, key=lambda r: (r.date, r.venue))

    def get(self, on: date) -> Optional[HyroxRaceResult]:
        for result in self.list():
            if result.date == on:
                return result
        return None

    def latest(self) -> Optional[HyroxRaceResult]:
        results = self.list()
        return results[-1] if results else None
