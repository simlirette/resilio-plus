"""Private data stays out of git, and public pages stay free of private data."""
from __future__ import annotations

import re
import subprocess
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
SITE = REPO_ROOT / "apps" / "site"


@pytest.mark.parametrize(
    "path",
    [
        "data/wellness/2030-01.yaml",
        "data/state/dashboard_sync.json",
        "telegram_history/result.json",
        "resilio/dashboard/static/index.html",
    ],
)
def test_private_paths_are_ignored(path):
    result = subprocess.run(
        ["git", "check-ignore", "-q", path], cwd=REPO_ROOT, check=False
    )
    assert result.returncode == 0, f"{path} is not ignored"
