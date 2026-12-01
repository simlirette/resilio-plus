"""Contract (HX4): HYROX skill content is structurally isolated from the running + lifting flow.

- Each SKILL.md mentions HYROX in exactly one conditional line that points to a reference file.
- HYROX reference files are identical in both skill trees.
- Every `resilio hyrox ...` command named in the skills and docs exists in the CLI.
- The equipment question lives only in the first-session HYROX reference.
"""

import re
from pathlib import Path

import pytest
from typer.testing import CliRunner

from resilio.cli import app

ROOT = Path(__file__).resolve().parents[2]
TREES = (".claude/skills", ".agents/skills")
SKILL_REFS = {
    "first-session": "references/hyrox_intake.md",
    "macro-plan-create": "references/hyrox_macro.md",
    "weekly-plan-generate": "references/hyrox_weekly.md",
    "weekly-plan-apply": "references/hyrox_apply.md",
    "weekly-analysis": "references/hyrox_review.md",
}
EQUIPMENT_QUESTION = "Do you have access to a gym with the full HYROX equipment?"
DOCS = ["CLAUDE.md", "AGENTS.md", "docs/coaching/cli/cli_hyrox.md", "docs/coaching/hyrox_methodology.md"]


def _read(rel: str) -> str:
    return (ROOT / rel).read_text(encoding="utf-8")


@pytest.mark.parametrize("tree", TREES)
@pytest.mark.parametrize("skill", sorted(SKILL_REFS))
def test_skill_has_one_conditional_hyrox_line(tree, skill):
    # The HYROX app push step (V2, every plan) is not the conditional HYROX-session line.
    lines = [ln for ln in _read(f"{tree}/{skill}/SKILL.md").splitlines()
             if "hyrox" in ln.lower() and "hyrox app" not in ln.lower()]
    assert len(lines) == 1, f"{tree}/{skill}/SKILL.md: HYROX must stay in one conditional line, found {lines}"
    assert lines[0].startswith("> If ") and SKILL_REFS[skill] in lines[0]
    assert (ROOT / tree / skill / SKILL_REFS[skill]).exists()


@pytest.mark.parametrize("skill", sorted(SKILL_REFS))
def test_references_identical_in_both_trees(skill):
    a, b = (_read(f"{t}/{skill}/{SKILL_REFS[skill]}") for t in TREES)
    assert a == b, f"{skill}: HYROX reference differs between .claude and .agents"


@pytest.mark.parametrize("tree", TREES)
def test_equipment_question_only_in_hyrox_intake(tree):
    assert EQUIPMENT_QUESTION in _read(f"{tree}/first-session/references/hyrox_intake.md")
    assert EQUIPMENT_QUESTION not in _read(f"{tree}/first-session/SKILL.md")


def _mentioned_commands() -> set[tuple[str, ...]]:
    texts = [_read(f"{t}/{s}/{r}") for t in TREES for s, r in SKILL_REFS.items()] + [_read(d) for d in DOCS]
    cmds = set()
    for text in texts:
        for m in re.finditer(r"resilio hyrox ([a-z][a-z-]*)(?: ([a-z][a-z-]*))?", text):
            cmds.add(tuple(x for x in m.groups() if x))
    return cmds


GROUPS = {"profile", "benchmark", "result", "blocks"}


@pytest.mark.parametrize("cmd", sorted(_mentioned_commands()))
def test_mentioned_commands_exist(cmd):
    args = list(cmd) if cmd[0] in GROUPS else [cmd[0]]
    res = CliRunner().invoke(app, ["hyrox", *args, "--help"])
    assert res.exit_code == 0, f"resilio hyrox {' '.join(args)} does not exist: {res.output[:300]}"


@pytest.mark.parametrize("doc", ["CLAUDE.md", "AGENTS.md"])
def test_root_docs_have_hyrox_section(doc):
    text = _read(doc)
    assert "## HYROX (add-on)" in text
    assert "docs/coaching/hyrox_methodology.md" in text
    # CLAUDE.md: "## Lifting (HYROX app; Hevy off)" since V2; AGENTS.md keeps "## Lifting (Hevy)".
    assert text.index("## Lifting (") < text.index("## HYROX (add-on)")


def test_weekly_reference_examples_are_valid_sessions():
    import json

    from resilio.schemas.hyrox import HyroxSession

    text = _read(".claude/skills/weekly-plan-generate/references/hyrox_weekly.md")
    blocks = re.findall(r"```json\n(.*?)```", text, re.S)
    sessions = []
    for block in blocks:
        for chunk in re.split(r"\n(?=\{\"date\")", block.strip()):
            sessions.append(HyroxSession(**{"week_number": 1, **json.loads(chunk)}))
    assert len(sessions) == 3
    assert {s.kind for s in sessions} == {"brick", "technique", "half_sim"}


def test_mentioned_command_list_is_not_empty():
    assert len(_mentioned_commands()) >= 12


SUBSTITUTE_MARKERS = ["substitut", "with no sled", "prowler", "backward drag", "non-motorised",
                      "equipment access", "(or sled"]


def test_training_book_copy_has_no_substitute_guidance():
    """D5 (2026-11-28): full race equipment is assumed, so the coach-facing copy gives no substitutes."""
    text = _read("docs/training_books/hyrox_reference.md").lower()
    found = [m for m in SUBSTITUTE_MARKERS if m in text]
    assert not found, f"docs/training_books/hyrox_reference.md still has substitute guidance: {found}"


def test_research_source_untouched():
    """research/ keeps the original text; only the training_books copy is edited."""
    assert "With no sled, use" in _read("research/by-claude/hyrox/01_hyrox_coaching_reference.md")
