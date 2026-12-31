"""The coach calls CTL "training base" (athlete, 2026-12-31). "Fitness" is only the score in the iPhone app."""

import re
from pathlib import Path

import pytest

from resilio.core.enrichment import interpret_metric
from resilio.core.plan import _explain_ctl_change, _explain_tsb

ROOT = Path(__file__).resolve().parents[2]


@pytest.mark.parametrize("value", [10, 30, 50, 70, 90, 120])
def test_ctl_is_the_training_base(value):
    m = interpret_metric("ctl", value)
    text = " ".join([m.display_name, m.interpretation, m.explanation]).lower()
    assert "training base" in m.display_name.lower() and "fitness" not in text


def test_the_other_load_texts_do_not_say_fitness():
    for name, value in [("tsb", -5), ("acwr", 0.5), ("atl", 40)]:
        m = interpret_metric(name, value)
        assert "fitness" not in f"{m.interpretation} {m.explanation}".lower()
    for start, end in [(20, 25), (20, 21), (20, 19), (25, 20)]:
        text = _explain_ctl_change(start, end).lower()
        assert "fitness" not in text and "training base" in text
    assert all("fitness" not in _explain_tsb(v).lower() for v in (20, 10, 0, -15, -30))


# The texts the coach reads aloud: no line may give CTL or a load trend the name of the app's score.
FILES = [ROOT / "CLAUDE.md", *(p for t in (".claude", ".agents") for p in (ROOT / t / "skills").rglob("*.md")),
         ROOT / "docs/coaching/scenarios.md", ROOT / "docs/coaching/methodology.md", *(ROOT / "docs/coaching/cli").glob("*.md")]


def test_the_coach_texts_do_not_call_ctl_fitness():
    named = re.compile(r"(ctl|42-day|long-term|6-week|tsb)[^.|\n]{0,60}\bfitness\b|\bfitness\b[^.|\n]{0,25}\b(ctl|fatigue)\b", re.IGNORECASE)
    bad = [f"{p.relative_to(ROOT)}:{n}: {line.strip()[:120]}" for p in FILES
           for n, line in enumerate(p.read_text(encoding="utf-8").splitlines(), 1) if named.search(line) and 'never "fitness"' not in line]
    assert bad == []


def test_the_rule_is_written_for_the_coach():
    assert 'Call CTL "training base"' in (ROOT / "CLAUDE.md").read_text(encoding="utf-8")
