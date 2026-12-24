"""
File-backed storage for lifting data under ``data/lifting/``.

    workouts/YYYY-MM/<hevy_id>.yaml   one Hevy workout per file
    sync_state.yaml                   last successful sync timestamps
    exercise_templates.yaml           cached Hevy exercise templates
    exercise_bank.json                the exercise bank (ENDUR names + Hevy + own ids)
    hevy_routines.yaml                Resilio routine slots pushed to Hevy (SP5)
"""

from __future__ import annotations

import json
import logging
import os
from datetime import date
from pathlib import Path
from typing import TYPE_CHECKING, Any, Optional

import yaml

from resilio.schemas.lifting import ExerciseTemplate, HevyWorkout, LiftingSyncState

logger = logging.getLogger(__name__)

if TYPE_CHECKING:
    from resilio.core.lifting.bank import BankExercise


def default_lifting_dir() -> Path:
    from resilio.core.config import get_repo_root

    return get_repo_root() / "data" / "lifting"


def _dump(path: Path, data: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(yaml.safe_dump(data, sort_keys=False, allow_unicode=True), encoding="utf-8")
    tmp.replace(path)


def _load(path: Path) -> Any:
    if not path.exists():
        return None
    return yaml.safe_load(path.read_text(encoding="utf-8"))


APP_ID_PREFIXES = ("log_", "x_")


def is_app_workout_id(workout_id: str) -> bool:
    """HYROX app log ids (``log_<planned id>`` / ``x_<uuid>``); Hevy ids are bare UUIDs."""
    return workout_id.startswith(APP_ID_PREFIXES)


_APP_WORKOUT_FIELDS = ("source", "planned_session_id", "duration_seconds", "rpe", "flag_for_coach", "kind")


def _workout_doc(workout: HevyWorkout) -> dict:
    """Workout as stored: app-only fields are written only when set, so Hevy files keep their shape."""
    doc = workout.model_dump(mode="json")
    for key in _APP_WORKOUT_FIELDS:
        if doc.get(key) is None:
            doc.pop(key, None)
    for ex in doc.get("exercises", []):
        if ex.get("section") is None:
            ex.pop("section", None)
    return doc


class LiftingStore:
    def __init__(self, base_dir: Optional[Path] = None) -> None:
        self.base = Path(base_dir) if base_dir is not None else default_lifting_dir()

    # ------------------------------------------------------------ workouts

    @property
    def workouts_dir(self) -> Path:
        return self.base / "workouts"

    def _find(self, workout_id: str) -> list[Path]:
        if not self.workouts_dir.exists():
            return []
        return list(self.workouts_dir.glob(f"*/{workout_id}.yaml"))

    def has_workout(self, workout_id: str) -> bool:
        return bool(self._find(workout_id))

    def save_workout(self, workout: HevyWorkout) -> Path:
        target = self.workouts_dir / workout.start_time.strftime("%Y-%m") / f"{workout.id}.yaml"
        for old in self._find(workout.id):
            if old != target:
                old.unlink()
        _dump(target, _workout_doc(workout))
        return target

    def load_workout(self, workout_id: str) -> Optional[HevyWorkout]:
        found = self._find(workout_id)
        return HevyWorkout.model_validate(_load(found[0])) if found else None

    def delete_workout(self, workout_id: str) -> bool:
        found = self._find(workout_id)
        for p in found:
            p.unlink()
        return bool(found)

    def workout_ids(self) -> set[str]:
        if not self.workouts_dir.exists():
            return set()
        return {p.stem for p in self.workouts_dir.glob("*/*.yaml")}

    def load_workouts(
        self, since: Optional[date] = None, until: Optional[date] = None
    ) -> list[HevyWorkout]:
        if not self.workouts_dir.exists():
            return []
        out = []
        for p in self.workouts_dir.glob("*/*.yaml"):
            w = HevyWorkout.model_validate(_load(p))
            d = w.local_date
            if since and d < since:
                continue
            if until and d > until:
                continue
            out.append(w)
        return sorted(out, key=lambda w: w.start_time)

    # --------------------------------------------------------------- state

    def load_state(self) -> LiftingSyncState:
        data = _load(self.base / "sync_state.yaml")
        return LiftingSyncState.model_validate(data) if data else LiftingSyncState()

    def save_state(self, state: LiftingSyncState) -> None:
        _dump(self.base / "sync_state.yaml", state.model_dump(mode="json"))

    # ----------------------------------------------------------- templates

    def save_templates(self, templates: list[ExerciseTemplate]) -> None:
        _dump(self.base / "exercise_templates.yaml", [t.model_dump(mode="json") for t in templates])

    def load_hevy_templates(self) -> dict[str, ExerciseTemplate]:
        """The Hevy catalog cache only (input of the bank build)."""
        data = _load(self.base / "exercise_templates.yaml") or []
        return {t["id"]: ExerciseTemplate.model_validate(t) for t in data}

    def load_templates(self) -> dict[str, ExerciseTemplate]:
        """Hevy catalog + exercise bank rows (bank name and muscles win for the same id)."""
        out = self.load_hevy_templates()
        for row in self.load_bank():
            t = row.as_template()
            hevy = out.get(row.id)
            if hevy is not None:  # keep Hevy's classification, take the bank name and muscles
                t = t.model_copy(
                    update={
                        "type": hevy.type,
                        "equipment": hevy.equipment,
                        "is_custom": hevy.is_custom,
                        "source_title": hevy.title,
                    }
                )
            out[row.id] = t
        return out

    # -------------------------------------------------------- exercise bank

    def load_bank(self, strict: bool = False) -> list["BankExercise"]:
        """The bank rows. A broken file raises BankError when strict, else logs and gives []."""
        from resilio.core.lifting.bank import BankError, BankExercise

        p = self.base / "exercise_bank.json"
        if not p.exists():
            return []
        try:
            data = json.loads(p.read_text(encoding="utf-8"))
            if not isinstance(data, list):
                raise ValueError("expected a list of exercises")
            return [BankExercise.model_validate(r) for r in data]
        except (ValueError, OSError) as exc:  # JSONDecodeError and pydantic errors are ValueErrors
            msg = (
                f"data/lifting/exercise_bank.json is unreadable ({exc}): "
                "rebuild it with `resilio app bank build`"
            )
            if strict:
                raise BankError(msg) from exc
            logger.warning(msg)
            return []

    def save_bank(self, rows: list["BankExercise"]) -> None:
        self.base.mkdir(parents=True, exist_ok=True)
        text = json.dumps([r.model_dump() for r in rows], ensure_ascii=False, indent=1)
        tmp = self.base / "exercise_bank.json.tmp"
        tmp.write_text(text, encoding="utf-8")
        os.replace(tmp, self.base / "exercise_bank.json")

    # ------------------------------------------------------ routine slots

    def load_routine_map(self) -> dict:
        return dict(_load(self.base / "hevy_routines.yaml") or {})

    def save_routine_map(self, data: dict) -> None:
        _dump(self.base / "hevy_routines.yaml", data)
