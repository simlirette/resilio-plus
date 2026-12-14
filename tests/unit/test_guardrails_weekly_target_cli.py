"""`guardrails suggest-weekly-target` crashed: the API layer did not take the macro target of week N-2."""

import json

from typer.testing import CliRunner

from resilio.cli import app


def _run(*extra: str) -> dict:
    res = CliRunner().invoke(app, ["guardrails", "suggest-weekly-target", "--actual-prev", "15.0", "--macro-prev", "16",
                                   "--macro-next", "18", "--run-days", "3", *extra])
    assert res.exit_code == 0, res.output
    return json.loads(res.output)


def test_runs_with_and_without_week_n_minus_2():
    assert _run()["ok"]
    data = _run("--actual-prev2", "7.0", "--macro-prev2", "14")["data"]
    assert data["adherence_n2_pct"] == -50.0  # against week N-2's own target (14), not week N-1's (16)
