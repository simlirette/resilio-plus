"""resilio hyrox - HYROX add-on: profile, benchmarks, race lookups, goal check, results, analysis.

HYROX layers on the running + lifting pipeline. Full race equipment is assumed (spec D5).
Race results are pasted by the athlete; this tool never fetches results from any website.
"""

from __future__ import annotations

from typing import Optional

import typer

from resilio.api import hyrox as api
from resilio.cli.errors import api_result_to_envelope, get_exit_code_from_envelope
from resilio.cli.output import output_json

app = typer.Typer(help="HYROX: profile, benchmarks, race lookups, goal check, results, analysis")
profile_app = typer.Typer(help="HYROX profile (division, format, archetype)")
benchmark_app = typer.Typer(help="Station and run benchmarks (REF §6 test battery)")
result_app = typer.Typer(help="Athlete-provided race results (never scraped)")
app.add_typer(profile_app, name="profile")
app.add_typer(benchmark_app, name="benchmark")
app.add_typer(result_app, name="result")


def _emit(result, message: str) -> None:
    envelope = api_result_to_envelope(result, success_message=message)
    output_json(envelope)
    raise typer.Exit(code=get_exit_code_from_envelope(envelope))


@app.callback()
def hyrox_callback() -> None:
    """HYROX command group."""


# ------------------------------------------------------------------ profile


@profile_app.command(name="get")
def profile_get() -> None:
    """Show the HYROX profile."""
    _emit(api.get_hyrox_profile(), "HYROX profile")


@profile_app.command(name="set")
def profile_set(
    level: Optional[str] = typer.Option(None, "--level", help="open | pro"),
    sex: Optional[str] = typer.Option(None, "--sex", help="women | men"),
    race_format: Optional[str] = typer.Option(None, "--format", help="singles | doubles | relay (v1 plans Singles)"),
    doubles_category: Optional[str] = typer.Option(None, "--doubles-category", help="women | men | mixed"),
    archetype: Optional[str] = typer.Option(None, "--archetype", help="runner | strength | generalist | beginner"),
    double_days: Optional[bool] = typer.Option(None, "--double-days/--no-double-days",
                                               help="Two sessions on one day possible (≥ 6 h apart)"),
    notes: Optional[str] = typer.Option(None, "--notes"),
) -> None:
    """Create or update the HYROX profile (only the options given change).

    Example:
        resilio hyrox profile set --level open --sex men --format singles --archetype runner
    """
    result = api.set_hyrox_profile(level=level, sex_category=sex, format=race_format,
                                   doubles_category=doubles_category, archetype=archetype,
                                   double_days_possible=double_days, notes=notes)
    _emit(result, "HYROX profile updated")


# ------------------------------------------------------------------ benchmarks


@benchmark_app.command(name="add")
def benchmark_add(
    test: str = typer.Option(..., "--test", help="run_1k_fresh | ski_1000m | row_1000m | wall_balls_100 | "
                             "sled_push_50m | sled_pull_50m | farmers_200m | lunges_100m | pft"),
    on: str = typer.Option(..., "--date", help="YYYY-MM-DD"),
    seconds: Optional[int] = typer.Option(None, "--seconds"),
    time: Optional[str] = typer.Option(None, "--time", help="MM:SS or H:MM:SS (instead of --seconds)"),
    load_kg: Optional[float] = typer.Option(None, "--load-kg"),
    surface: Optional[str] = typer.Option(None, "--surface", help="Required for sled tests (H20)"),
    damper: Optional[int] = typer.Option(None, "--damper"),
    breaks: Optional[str] = typer.Option(None, "--breaks", help="Wall-ball sets, e.g. 25-25-25-25"),
    drops: Optional[int] = typer.Option(None, "--drops", help="Lunges: sandbag drops"),
    notes: Optional[str] = typer.Option(None, "--notes"),
) -> None:
    """Record a benchmark test result."""
    if (seconds is None) == (time is None):
        _emit(api.HyroxError("validation", "Give exactly one of --seconds or --time"), "")
    if time is not None:
        try:
            seconds = api.parse_time(time)
        except ValueError as exc:
            _emit(api.HyroxError("validation", str(exc)), "")
    result = api.add_benchmark(test=test, date=on, seconds=seconds, load_kg=load_kg, surface=surface,
                               damper=damper, breaks=breaks, drops=drops, notes=notes)
    _emit(result, f"Benchmark {test} recorded")


@benchmark_app.command(name="list")
def benchmark_list(test: Optional[str] = typer.Option(None, "--test")) -> None:
    """List recorded benchmarks (oldest first)."""
    _emit(api.list_benchmarks(test), "HYROX benchmarks")


# ------------------------------------------------------------------ lookups


@app.command(name="divisions")
def divisions(division: Optional[str] = typer.Option(None, "--division", help="e.g. men_open")) -> None:
    """Race loads, distances, presets and penalties (Singles rulebook)."""
    _emit(api.get_divisions(division), "HYROX divisions")


@app.command(name="pace")
def pace(
    division: str = typer.Option(..., "--division", help="men_open | women_open | men_pro | women_pro"),
    finish_time: str = typer.Option(..., "--time", help="Goal finish time, H:MM:SS"),
) -> None:
    """Average run pace of finishers in the goal's 5-minute bracket."""
    _emit(api.get_pace(division, finish_time), "HYROX run pace for finish bracket")


@app.command(name="goal-check")
def goal_check(
    finish_time: Optional[str] = typer.Option(None, "--time", help="Defaults to the stored hyrox goal"),
    division: Optional[str] = typer.Option(None, "--division", help="Defaults to the goal or profile"),
) -> None:
    """Check the goal's run pace against the athlete's threshold pace (rule H13)."""
    _emit(api.check_goal(finish_time, division), "HYROX goal check")


# ------------------------------------------------------------------ results


@result_app.command(name="add")
def result_add(
    file: str = typer.Option(..., "--file", help="JSON the athlete provided: date, venue, division, total_s, "
                             "runs_s[8], stations_s{8}, roxzone_s"),
    replace: bool = typer.Option(False, "--replace", help="Replace a stored result (old file archived)"),
) -> None:
    """Store a race result the athlete pasted or uploaded.

    Results are athlete-provided only: never scrape or fetch results.hyrox.com or third-party sites.
    """
    _emit(api.add_result(file, replace=replace), "HYROX result stored")


@result_app.command(name="list")
def result_list() -> None:
    """List stored race results."""
    _emit(api.list_results(), "HYROX results")


@result_app.command(name="show")
def result_show(on: Optional[str] = typer.Option(None, "--date", help="YYYY-MM-DD (default: latest)")) -> None:
    """Show one stored race result."""
    _emit(api.show_result(on), "HYROX result")


@app.command(name="analyze")
def analyze(on: Optional[str] = typer.Option(None, "--date", help="YYYY-MM-DD (default: latest)")) -> None:
    """Run decay, Roxzone share, compromised-run penalty, station gaps and limiter for a result."""
    _emit(api.analyze(on), "HYROX race analysis")


# ------------------------------------------------------------------ HX3: prescription

blocks_app = typer.Typer(help="HYROX macro blocks (aligned with running phases)")
app.add_typer(blocks_app, name="blocks")


@app.command(name="fill-targets")
def fill_targets(
    file: str = typer.Option(..., "--file", help="Weekly plan JSON with hyrox_sessions"),
    overwrite: bool = typer.Option(False, "--overwrite", help="Replace values already in the file"),
) -> None:
    """Fill station loads, run paces and erg splits from the division table, VDOT and tests (in place)."""
    _emit(api.fill_targets_file(file, overwrite=overwrite), "HYROX targets filled")


@app.command(name="estimate-load")
def estimate_load(
    file: Optional[str] = typer.Option(None, "--file", help="Weekly plan JSON: load of runs + strength + HYROX"),
    kind: Optional[str] = typer.Option(None, "--kind", help="One hypothetical session: brick, half_sim, ..."),
    minutes: Optional[int] = typer.Option(None, "--minutes"),
    rpe: Optional[int] = typer.Option(None, "--rpe"),
) -> None:
    """Planned load (systemic + lower body) for a week JSON or one session kind (for macro targets)."""
    _emit(api.estimate_load(file, kind, minutes, rpe), "HYROX load estimate")


@blocks_app.command(name="set")
def blocks_set(file: str = typer.Option(..., "--file", help="JSON list of HYROX blocks")) -> None:
    """Replace the plan's HYROX blocks (validated against race date and running phases)."""
    _emit(api.set_hyrox_blocks(file), "HYROX blocks saved")


@blocks_app.command(name="get")
def blocks_get() -> None:
    """Show the plan's HYROX blocks."""
    _emit(api.get_hyrox_blocks(), "HYROX blocks")


@app.command(name="adherence")
def adherence(week: int = typer.Option(..., "--week", help="Plan week number")) -> None:
    """Planned HYROX sessions vs synced activities (same date, else ±1 day, by type)."""
    _emit(api.get_adherence(week), f"HYROX adherence week {week}")
