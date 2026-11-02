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


def _pages() -> dict[str, str]:
    return {
        "home": (SITE / "index.html").read_text(encoding="utf-8"),
        "privacy": (SITE / "privacy" / "index.html").read_text(encoding="utf-8"),
    }


def test_home_meets_google_homepage_rules():
    home = _pages()["home"]
    assert "<h1>Resilio Plus</h1>" in home
    assert "Google Calendar" in home
    assert 'href="/privacy"' in home


def test_privacy_covers_required_topics():
    privacy = _pages()["privacy"]
    for phrase in (
        "auth/calendar",
        "auth/calendar.app.created",
        "How it uses that data",
        "How it stores that data",
        "How it shares that data",
        "Limited Use",
        "api-services-user-data-policy",
        "myaccount.google.com/permissions",
    ):
        assert phrase in privacy, phrase


@pytest.mark.parametrize("name", ["home", "privacy"])
def test_pages_load_nothing_external_and_show_no_private_data(name):
    html = _pages()[name]
    assert not re.search(r"<script|<link[^>]+stylesheet|<img|@import", html)
    assert "data/" not in html
    assert not re.search(r"\b(CTL|ATL|TSB|VDOT|bpm)\b", html)


def test_site_folder_holds_only_public_files():
    found = {
        p.relative_to(SITE).as_posix()
        for p in SITE.rglob("*")
        if p.is_file() and ".vercel" not in p.parts
    }
    assert found <= {"index.html", "privacy/index.html", "vercel.json", ".gitignore"}
