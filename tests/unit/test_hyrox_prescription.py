"""HX3 — HYROX prescription core: load, fill, station sets, week/block validation, calendar, adherence."""

from datetime import date

import pytest

from resilio.core.hyrox import prescription as px
from resilio.core.load import calculate_base_effort_tss, get_multipliers
from resilio.schemas.hyrox import HyroxSession, HyroxTrainingBlock, StationBenchmark

MON = date(2030, 1, 7)


def seg_run(dist=1000, **kw):
    return {"segment_type": "run", "distance_m": dist, "pace_s_per_km": 290, **kw}


def seg_st(station, **kw):
    base = {"segment_type": "station", "station": station}
    if station in ("sled_push", "sled_pull", "farmers_carry", "sandbag_lunges", "wall_balls"):
        base["load_kg"] = 100.0
    base.update(kw)
    return base


def sess(day=2, kind="brick", rpe=6, minutes=50, segments=None, **kw):
    d = MON.toordinal() + day
    return {"date": date.fromordinal(d).isoformat(), "day_of_week": day, "kind": kind, "target_rpe": rpe,
            "duration_minutes": minutes, "time_of_day": "07:00",
            "segments": segments if segments is not None else [seg_run(), seg_st("sled_push", distance_m=50)],
            **kw}


def run(day, wtype="easy", km=8.0, rpe=4, **kw):
    d = date.fromordinal(MON.toordinal() + day).isoformat()
    return {"date": d, "day_of_week": day, "workout_type": wtype, "distance_km": km, "pace_range": "5:30-6:00",
            "target_rpe": rpe, **kw}


def week(hyrox=None, workouts=None, strength=None, target=300.0):
    return {"week_number": 1, "phase": "base", "start_date": MON.isoformat(), "end_date": "2030-01-13",
            "target_volume_km": 24.0, "target_systemic_load_au": target,
            "workouts": workouts if workouts is not None else [run(1), run(3), run(5, "long_run", 12.0, 5)],
            "strength_sessions": strength or [],
            "hyrox_sessions": hyrox if hyrox is not None else [sess()]}


def ctx(**kw):
    base = dict(division="men_open", goal_is_hyrox=True, has_hyrox_profile=True,
                run_time_by_day={str(i): "18:00" for i in range(7)},
                strength_time_by_day={str(i): "18:00" for i in range(7)})
    base.update(kw)
    return px.HyroxContext(**base)


def check(w, **kw):
    return px.validate_hyrox_week(w, ctx(**kw))


def has(msgs, text):
    return any(text in m for m in msgs)


# ------------------------------------------------------------------ baseline


def test_valid_week_passes():
    res = check(week())
    assert res.errors == [], res.errors
    assert res.week_planned_load["hyrox"]["systemic_au"] > 0
    assert res.week_planned_load["total"]["systemic_au"] > res.week_planned_load["runs"]["systemic_au"]


# ------------------------------------------------------------------ errors


def test_v1_no_hyrox_profile():
    assert has(check(week(), has_hyrox_profile=False).errors, "no HYROX section")


def test_v2_more_than_three_sessions():
    w = week(hyrox=[sess(0), sess(2), sess(4), sess(6)], workouts=[run(1)])
    assert has(check(w).errors, "at most 3")
    assert not has(check(week(hyrox=[sess(0), sess(2), sess(4)], workouts=[run(1)])).errors, "at most 3")


@pytest.mark.parametrize("gap,blocked", [(1, True), (2, True), (3, False)])
def test_v4_heavy_lunges_before_key_run(gap, blocked):
    s = sess(day=5 - gap, segments=[seg_st("sandbag_lunges", distance_m=100, load_pct_of_race=100)])
    w = week(hyrox=[s], workouts=[run(5, "long_run", 12.0, 5)])
    assert has(check(w).errors, "H10") is blocked


def test_v4_wall_balls_threshold():
    over = sess(day=4, rounds=3, segments=[seg_st("wall_balls", reps=25)])  # 75 reps
    under = sess(day=4, rounds=2, segments=[seg_st("wall_balls", reps=25)])  # 50 reps
    assert has(check(week(hyrox=[over], workouts=[run(5, "long_run", 12.0, 5)])).errors, "H10")
    assert not has(check(week(hyrox=[under], workouts=[run(5, "long_run", 12.0, 5)])).errors, "H10")


def test_v4_light_lunges_allowed():
    s = sess(day=4, segments=[seg_st("sandbag_lunges", distance_m=100, load_pct_of_race=80)])
    assert not has(check(week(hyrox=[s], workouts=[run(5, "long_run", 12.0, 5)])).errors, "H10")


@pytest.mark.parametrize("hyrox_time,level", [("16:00", "error"), ("13:00", "warning"), ("07:00", None)])
def test_v5_same_day_separation(hyrox_time, level):
    s = sess(day=1, time_of_day=hyrox_time)
    res = check(week(hyrox=[s], workouts=[run(1)]))
    assert has(res.errors, "H8") is (level == "error")
    assert has(res.warnings, "H8") is (level == "warning")


def _erg():
    return [seg_st("row_erg", distance_m=1000)]


def _stations():
    return [seg_st("wall_balls", reps=20)]


@pytest.mark.parametrize("start, minutes, segments, h8", [
    ("07:50", 15, _stations(), False),   # 7 km easy from 07:00 (about 45 min), then stations
    ("07:50", 20, _stations(), True),    # too long to be part of the run
    ("09:30", 15, _stations(), True),    # not right after
    ("06:30", 15, _stations(), True),    # before the run
    ("07:50", 15, _erg() + [seg_run()], True),  # running again is not station practice
])
def test_h8_short_station_practice_right_after_a_run_is_one_session(start, minutes, segments, h8):
    s = {**sess(day=1, kind="technique", minutes=minutes, segments=segments), "time_of_day": start}
    w = {**run(1), "distance_km": 7.0, "duration_minutes": 45}
    res = check(week(hyrox=[s], workouts=[w]), run_time_by_day={"1": "07:00"})
    assert has(res.errors + res.warnings, "H8") is h8


@pytest.mark.parametrize("start, segments, h8", [
    ("18:05", _erg(), False), ("18:05", _stations(), True), ("16:30", _erg(), True)])
def test_h8_erg_right_after_the_gym_is_one_session(start, segments, h8):
    s = {**sess(day=1, kind="erg_threshold", minutes=25, segments=segments), "time_of_day": start}
    gym = {"date": s["date"], "time_of_day": "17:00", "duration_minutes": 60, "title": "Upper"}
    res = check(week(hyrox=[s], workouts=[], strength=[gym]))
    assert has(res.errors + res.warnings, "H8") is h8


def test_v5_missing_time_warns():
    s = sess(day=1, time_of_day=None)
    assert has(check(week(hyrox=[s], workouts=[run(1)])).warnings, "cannot check")


def test_v6_full_sim_too_close_to_race():
    s = sess(day=2, kind="full_sim")
    assert has(check(week(hyrox=[s]), race_date=date(2030, 1, 20)).errors, "H17")
    assert not has(check(week(hyrox=[s]), race_date=date(2030, 2, 20)).errors, "H17")


def test_v6_second_full_sim_in_block():
    s = sess(day=2, kind="full_sim")
    assert has(check(week(hyrox=[s]), full_sims_elsewhere_in_block=1).errors, "More than one full simulation")


def test_v7_zero_target_load():
    assert has(check(week(target=0.0)).errors, "target_systemic_load_au is 0")
    assert has(check(week(target=10.0)).warnings, "below the planned week load")


# ------------------------------------------------------------------ warnings


def test_v8_sled_only_before_key_run():
    s = sess(day=4, kind="sled_intervals", segments=[seg_st("sled_push", distance_m=50)])
    assert has(check(week(hyrox=[s], workouts=[run(5, "long_run", 12.0, 5)])).warnings, "H11")


def test_v9_bbj_with_long_aerobic_segment():
    long_run = seg_run(dist=6000, pace_s_per_km=330)  # 33 min
    s = sess(segments=[long_run, seg_st("burpee_broad_jump", distance_m=80)])
    assert has(check(week(hyrox=[s])).warnings, "H9")
    s2 = sess(segments=[seg_run(), seg_st("burpee_broad_jump", distance_m=80)])
    assert not has(check(week(hyrox=[s2])).warnings, "H9")


def test_v10_too_many_hard_sessions():
    w = week(hyrox=[sess(0, rpe=8)], workouts=[run(1, "tempo", 8, 7), run(3, "intervals", 8, 8), run(5)])
    assert has(check(w).warnings, "hard sessions")


def test_v12_acwr_cut_hyrox_first():
    assert has(check(week(), acwr=1.4, prev_week_hyrox_count=1).warnings, "H25")
    assert not has(check(week(), acwr=1.4, prev_week_hyrox_count=2).warnings, "H25")


def test_v13_knee_flag():
    s = sess(segments=[seg_st("sandbag_lunges", distance_m=50, load_pct_of_race=80)])
    assert has(check(week(hyrox=[s]), knee_or_tendon_flag=True).warnings, "H19")


def test_v14_lunge_standard_near_race():
    good = StationBenchmark(test="lunges_100m", date=date(2029, 12, 20), seconds=200, load_kg=20, drops=0)
    assert has(check(week(), race_date=date(2030, 1, 26)).warnings, "H15")
    assert not has(check(week(), race_date=date(2030, 1, 26), benchmarks=[good]).warnings, "H15")
    assert not has(check(week(), race_date=date(2030, 4, 1)).warnings, "H15")


def test_v15_damper():
    s = sess(kind="erg_threshold", segments=[seg_st("row_erg", distance_m=1000, damper=8)])
    assert has(check(week(hyrox=[s])).warnings, "H14")


def test_v16_non_singles():
    assert has(check(week(), race_format="doubles").warnings, "Singles rules")


def test_v17_unfilled_targets():
    s = sess(segments=[{"segment_type": "run", "distance_m": 1000},
                       {"segment_type": "station", "station": "sled_push", "distance_m": 50}])
    res = check(week(hyrox=[s]))
    assert has(res.warnings, "no load_kg") and has(res.warnings, "no pace")


def test_v18_block_kinds_and_count():
    block = HyroxTrainingBlock(start_week=1, end_week=4, focus="foundation", hyrox_sessions_per_week=1,
                               allowed_kinds=["technique"])
    res = check(week(hyrox=[sess(0), sess(2)]), block=block)
    assert has(res.warnings, "allowed kinds") and has(res.warnings, "the block plans 1")


def test_v19_long_run_cap_for_hyrox_goal():
    w = week(workouts=[run(5, "long_run", 18.0, 5)])  # 18 km × 5:45 ≈ 103 min
    assert has(check(w).warnings, "H6")
    assert not has(check(w, goal_is_hyrox=False).warnings, "H6")


def test_v21_run_share_band():
    heavy_gym = [{"date": "2030-01-07", "day_of_week": 0, "session_type": "legs", "duration_minutes": 240}]
    res = check(week(strength=heavy_gym))
    assert res.run_time_share < 0.40 and has(res.warnings, "H5")
    res_ok = check(week(hyrox=[sess(minutes=40)], workouts=[run(1, km=10), run(3, km=10), run(5, "long_run", 12, 5)],
                        strength=[{"date": "2030-01-07", "day_of_week": 0, "session_type": "upper",
                                   "duration_minutes": 120}]))
    assert 0.40 <= res_ok.run_time_share <= 0.60 and not has(res_ok.warnings, "H5")


def test_v20_mrv_check_runs_when_no_strength_sessions():
    calls = []
    res = px.validate_hyrox_week(week(), ctx(mrv_check=lambda sets: calls.append(sets) or ["mrv!"]))
    assert calls and "mrv!" in res.warnings


def test_non_hyrox_goal_without_sessions_adds_nothing():
    res = check(week(hyrox=[]), goal_is_hyrox=False, has_hyrox_profile=False)
    assert res.errors == [] and res.warnings == []


# ------------------------------------------------------------------ load


@pytest.mark.parametrize(
    ("kind", "segments", "sport"),
    [
        ("full_sim", [seg_run()], "hyrox_sim"),
        ("sled_intervals", [seg_st("sled_push", distance_m=50)], "hyrox_sled"),
        ("station_capacity", [seg_st("sandbag_lunges", distance_m=50), seg_st("wall_balls", reps=30)], "hyrox_lunge_wb"),
        ("station_capacity", [seg_st("sled_push", distance_m=50), seg_st("farmers_carry", distance_m=100),
                              seg_st("wall_balls", reps=30)], "hyrox_station"),
        ("technique", [seg_st("wall_balls", reps=20)], "hyrox_station"),
    ],
)
def test_load_multiplier_per_kind(kind, segments, sport):
    s = HyroxSession(**{**sess(kind=kind, segments=segments), "week_number": 1})
    est = px.estimate_session_load(s)
    base = calculate_base_effort_tss(6, 50)
    assert est["sport_type"] == sport
    assert est["systemic_au"] == round(base * get_multipliers(sport)[0], 1)


def test_erg_threshold_weights_by_distance():
    s = HyroxSession(**{**sess(kind="erg_threshold", segments=[seg_st("ski_erg", distance_m=3000),
                                                                   seg_st("row_erg", distance_m=1000)]),
                        "week_number": 1})
    base = calculate_base_effort_tss(6, 50)
    expected = (0.85 * 3000 + 0.90 * 1000) / 4000
    assert px.estimate_session_load(s)["systemic_au"] == round(base * expected, 1)


# ------------------------------------------------------------------ station sets (D2)


def test_station_sets_weights():
    s = HyroxSession(**{**sess(rounds=3, segments=[seg_st("sandbag_lunges", distance_m=50)]), "week_number": 1})
    assert px.station_set_counts([s]) == {"quads": 3.0, "glutes": 3.0, "hamstrings": 1.5, "core": 1.5}


def test_ergs_and_bbj_add_no_sets():
    s = HyroxSession(**{**sess(segments=[seg_st("ski_erg", distance_m=1000), seg_st("burpee_broad_jump", distance_m=80)]),
                        "week_number": 1})
    assert px.station_set_counts([s]) == {}


def test_farmers_counts_grip():
    s = HyroxSession(**{**sess(segments=[seg_st("farmers_carry", distance_m=200)]), "week_number": 1})
    assert px.station_set_counts([s]) == {"grip": 1.0, "core": 0.5, "back": 0.5}


def test_hevy_logged_station_is_counted_once():
    s = HyroxSession(**{**sess(segments=[seg_st("sled_push", distance_m=50), seg_st("wall_balls", reps=50)]),
                        "week_number": 1})
    skip = {(s.date, "sled_push")}
    assert px.station_set_counts([s], skip=skip) == {"quads": 1.0, "glutes": 0.5, "shoulders": 0.5}


@pytest.mark.parametrize(
    ("title", "station"),
    [("Sled Push", "sled_push"), ("Sled Pull (Rope)", "sled_pull"), ("Walking Lunge (Dumbbell)", "sandbag_lunges"),
     ("Wall Ball", "wall_balls"), ("Farmers Walk", "farmers_carry"), ("Bench Press (Barbell)", None)],
)
def test_hevy_title_mapping(title, station):
    assert px.hevy_station(title) == station


# ------------------------------------------------------------------ fill targets


def test_fill_targets_sources_and_nulls():
    doc = {"weeks": [week(hyrox=[sess(segments=[
        {"segment_type": "run", "distance_m": 1000, "pace_source": "goal_bracket"},
        {"segment_type": "run", "distance_m": 1000, "pace_source": "vdot_threshold"},
        {"segment_type": "run", "distance_m": 1000},
        {"segment_type": "station", "station": "sled_push", "distance_m": 50, "load_pct_of_race": 120},
        {"segment_type": "station", "station": "wall_balls", "reps": 30},
        {"segment_type": "station", "station": "row_erg", "distance_m": 1000},
        {"segment_type": "station", "station": "ski_erg", "distance_m": 1000},
    ])])]}
    bench = [StationBenchmark(test="row_1000m", date=date(2030, 1, 1), seconds=220)]
    report = px.fill_targets(doc, px.FillContext(division="men_open", vdot=45, goal_target_s=4600, benchmarks=bench))
    segs = doc["weeks"][0]["hyrox_sessions"][0]["segments"]
    assert segs[0]["pace_s_per_km"] == 279  # 1:16:40 men open bracket
    assert segs[1]["pace_s_per_km"] > 0
    assert "pace_s_per_km" not in segs[2]
    assert segs[3]["load_kg"] == 182.5  # 152 × 1.2 = 182.4 -> 0.5 kg
    assert segs[4]["load_kg"] == 6.0
    assert segs[5]["split_s_per_500m"] == 110
    assert "split_s_per_500m" not in segs[6]
    statuses = [r["status"] for r in report]
    assert "unfilled" in statuses and all(r.get("source") for r in report if r["status"] == "filled")


def test_fill_targets_keeps_existing_values():
    doc = week(hyrox=[sess(segments=[{"segment_type": "station", "station": "sled_push", "distance_m": 50,
                                       "load_kg": 140.0}])])
    px.fill_targets(doc, px.FillContext(division="men_open"))
    assert doc["hyrox_sessions"][0]["segments"][0]["load_kg"] == 140.0
    px.fill_targets(doc, px.FillContext(division="men_open"), overwrite=True)
    assert doc["hyrox_sessions"][0]["segments"][0]["load_kg"] == 152.0


# ------------------------------------------------------------------ blocks


def _blocks(**over):
    blocks = [
        dict(start_week=1, end_week=3, focus="foundation", hyrox_sessions_per_week=1, allowed_kinds=["technique"]),
        dict(start_week=4, end_week=8, focus="specific_build", hyrox_sessions_per_week=2,
             allowed_kinds=["brick", "station_capacity"]),
        dict(start_week=9, end_week=10, focus="race_specificity", hyrox_sessions_per_week=2,
             allowed_kinds=["half_sim", "brick"], full_sim_week=9),
        dict(start_week=11, end_week=12, focus="taper", hyrox_sessions_per_week=1, allowed_kinds=["technique"]),
    ]
    for i, patch in over.items():
        blocks[int(i)].update(patch)
    return [HyroxTrainingBlock(**b) for b in blocks]


RACE = date(2030, 3, 31)  # week 12 ends 2030-03-31


def test_blocks_valid():
    out = px.validate_hyrox_blocks(_blocks(), 12, MON, RACE)
    assert out["errors"] == []


def test_blocks_full_sim_too_late():
    blocks = _blocks(**{"2": {"end_week": 11, "full_sim_week": 11}, "3": {"start_week": 12}})
    out = px.validate_hyrox_blocks(blocks, 12, MON, RACE)  # week 11 ends 7 days before the race
    assert any("H17" in e for e in out["errors"])


def test_blocks_need_final_taper():
    blocks = _blocks()[:3]
    out = px.validate_hyrox_blocks(blocks, 12, MON, RACE)
    assert any("H18" in e for e in out["errors"])


def test_blocks_overlap_and_length():
    out = px.validate_hyrox_blocks(_blocks(**{"1": {"start_week": 3}}), 12, MON, RACE)
    assert any("overlap" in e for e in out["errors"])
    out = px.validate_hyrox_blocks(_blocks(**{"3": {"end_week": 13}}), 12, MON, RACE)
    assert any("ends after week" in e for e in out["errors"])


def test_blocks_phase_mismatch_warns():
    phases = [{"phase": "base", "start_week": 1, "end_week": 4}, {"phase": "build", "start_week": 5, "end_week": 8},
              {"phase": "peak", "start_week": 9, "end_week": 10}, {"phase": "taper", "start_week": 11, "end_week": 12}]
    out = px.validate_hyrox_blocks(_blocks(), 12, MON, RACE, phases)
    assert any("Block 4-8" in w for w in out["warnings"])


# ------------------------------------------------------------------ calendar + adherence


def test_session_description_lists_segments():
    s = HyroxSession(**{**sess(rounds=3, rest_between_rounds_seconds=120, segments=[
        seg_run(pace_s_per_km=290), seg_st("sled_push", distance_m=50, load_kg=152.0),
        seg_st("wall_balls", reps=50, load_kg=6.0)]), "week_number": 1})
    text = px.session_description(s, "men_open")
    assert "1 km @ 4:50/km → Sled push 50 m @ 152 kg → Wall balls 50 @ 6 kg (3.00 m)" in text
    assert "×3, 2 min between rounds" in text


def _act(i, d, sport, minutes=50, rpe=6, name="x"):
    return {"id": i, "date": d, "sport_type": sport, "duration_minutes": minutes, "rpe": rpe, "name": name}


def test_adherence_matching():
    planned = [HyroxSession(**{**sess(day=2, kind="brick"), "week_number": 1}),
               HyroxSession(**{**sess(day=4, kind="sled_intervals"), "week_number": 1}),
               HyroxSession(**{**sess(day=6, kind="technique"), "week_number": 1})]
    acts = [
        _act("a", date(2030, 1, 9), "hyrox_sim"),            # exact, same day
        _act("b", date(2030, 1, 10), "crossfit"),            # generic, ±1 for sled day (11th)
        _act("c", date(2030, 1, 12), "run"),                 # runs never match
        _act("d", date(2030, 1, 8), "ski_erg"),              # unplanned HYROX-family activity
    ]
    out = px.adherence(planned, acts)
    rows = {r["kind"]: r for r in out["sessions"]}
    assert rows["brick"]["match"] == "exact" and rows["brick"]["activity_id"] == "a"
    assert rows["sled_intervals"]["match"] == "generic" and rows["sled_intervals"]["activity_id"] == "b"
    assert rows["technique"]["status"] == "missed"  # the word the Sunday gate and the gym report use
    assert [u["id"] for u in out["unplanned_hyrox_activities"]] == ["d"]
