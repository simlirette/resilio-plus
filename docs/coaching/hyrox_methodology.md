# HYROX methodology (operational)

Distilled from `docs/training_books/hyrox_reference.md` (full reference with evidence tiers A–E/R).
Rules as data: `docs/knowledge/hyrox_coach_rules.json` (H1–H25). Same role as
`lifting_methodology.md`: what the coach does, and why, in a few pages.

HYROX is an **add-on to the running + lifting pipeline**. One coach plans the hybrid athlete: the
running side keeps VDOT paces, volume progression, 80/20 and guardrails; the lifting side keeps the
Hevy program and its validator; HYROX adds a goal type, a profile section, HYROX sessions and rules.

## 1. What the race is

8 × 1 km runs, each followed by a station: SkiErg 1000 m · Sled push 50 m · Sled pull 50 m · Burpee
broad jump 80 m · RowErg 1000 m · Farmers carry 200 m · Sandbag lunges 100 m · Wall balls 100.
Loads by division are in `resilio/core/hyrox/divisions.json` (26/27 Singles rulebook; check every June).
Rules that matter for training: damper preset 6; an incomplete station is a disqualification; a sandbag
drop costs 15 s; chalk only at sled pull and farmers.

## 2. Philosophy (REF §0)

1. An endurance race with strength gates: running is ~half of race time and drives most of the gains.
2. Strength is a threshold, not a target: enough that race loads feel controlled.
3. Diagnose, then train the limiter (race splits or archetype).
4. Most training stays easy; HR-raising station work counts as hard (H4).
5. Specificity comes last and in small doses (H1, H7).
6. Pacing is a skill: expect run decay, protect Runs 3, 5 and 8 (H21).

## 3. Equipment

A HYROX athlete must have access to the full race equipment (sled + turf, SkiErg, RowErg, wall-ball
target at race height, sandbag, kettlebells or dumbbells). Onboarding asks once; without it the
coach does not build a HYROX plan and points to a HYROX Training Club or an equipped gym. A one-off
gap (travel, closed gym) is adapted in chat for that session only.

## 4. Diagnosis

- **Goal check (H13):** the goal's finish bracket gives an average run pace
  (`run_pace_by_finish.json`, tier D). Plausible race run speed ≈ 0.80–0.88 × threshold speed (tier R).
- **Limiter from a race result:** average run pace vs peers who finished in the same 5-minute bracket.
  ≥ 10 s/km faster → stations limit (H2); ≥ 10 s/km slower → engine limits (H3). Provisional (R).
- **Archetypes:** runner (slow sleds and wall balls → strength-endurance, careful eccentric dosing),
  strength (big run decay → run frequency and threshold, ≤ 10 %/week), generalist (base first),
  beginner (run continuity, technique, no simulations before the base).

## 5. Periodization (REF §9)

| Phase (weeks of 16) | Running | Lifting | HYROX |
|---|---|---|---|
| Foundation (1–4) | Z2 volume, 1 threshold, strides | 2× whole body | technique; light sleds, erg Z2 |
| Specific build (5–10) | threshold + race-pace 1 km; VO2 every 10–14 d | 1 heavy lift + maintenance | 1 brick/wk → 2–3 station sessions by wk 8 |
| Race specificity (11–14) | hold volume; race pace under fatigue | reduced heavy | 1–2 half sims; lunge and wall-ball tolerance |
| Taper (15–16) | volume −40–60 %, keep frequency | reduced, not removed | short race-pace primers |

Volume model: 10K-like (8 km of running below threshold). Long run ≤ ~90 min (H6); running ≈ 50 % of
weekly time (H5). Deloads align with the running recovery weeks.

## 6. Weekly rules (enforced by `plan validate-week`)

≤ 3 HYROX sessions/week (H7) · no key run within 48 h after heavy lunges or ≥ 75 wall balls (H10) ·
same-day sessions ≥ 6 h apart, 3 h minimum (H8; up to 15 min of station practice right after a run, or an erg
right after the gym, is one session) · sled-only work is not a leg day (H11) · explosive
work apart from long aerobic work (H9) · ≤ 2 hard sessions incl. bricks · ≤ 1 full sim per block and
≥ 14 days before the race (H17) · taper −40–60 % (H18) · ACWR > 1.3: cut HYROX first (H25) ·
knee/tendon complaint: cut lunges and BBJ first (H19) · lunge standard before race day (H15).

## 7. Station playbook (short)

SkiErg / RowErg: steady near 1 km test pace, damper ~6; small gains, do not over-invest. Sled push:
costs Run 3 the most after lunges; train push → run. Sled pull: big trainable gain; hinge and walk
back. BBJ: steady rhythm. Farmers: grip, no stops. Lunges: zero drops at race load under fatigue;
train lunges → run. Wall balls: highest lactate of the race; planned break sets, practise after
lunges (H16). Technique cues are tier E: starting points, not rules.

## 8. Load and volume

- Session load = session RPE × duration (TSS-equivalent) × provisional HYROX multipliers (REF §11):
  running 1.00/1.00, station 0.75/0.70, sled 0.65/0.60, lunge/wall-ball 0.70/0.85, SkiErg 0.85/0.20,
  RowErg 0.90/0.40 (systemic / lower body). Calibrate with real RPE and next-day run quality.
- A session is weighted by its minutes of running and stations (rest and ROXZONE share in proportion): the watch's
  times, else the phone's when every run and station has one, else the planned minutes, else half and half when both
  were done. The planned load (`estimate-load`, `validate-week`) uses the planned minutes, so planned and done compare.
- Station work adds hard sets to lifting volume (1 per segment per round; secondary muscles 0.5).
  Work also logged in Hevy on the same day counts once.
- The other exercises of a HYROX app session's blocks (strength moves, drills) reach `lift volume` through
  `resilio lift sync`: one done set = one hard set, muscles from the exercise bank (warm-up, mobility and cardio
  rows add none). Warm-up and cool-down blocks never count (marked so or named so). They are never a planned
  lift done in `lift adherence`.
- Strava sessions named with a HYROX keyword (`hyrox`, `sled`, `wall ball`, `ski erg`, `sim`, `brick`, …)
  get HYROX types; runs always stay runs.

## 9. Race day

Run 1 at or slightly slower than goal pace; expect decay. Fuel: > 75 min → 30–60 g carbohydrate per
hour carried from the start (H22); ~60 min → small amounts or a mouth rinse (H23). Results are pasted by
the athlete; never scraped.

## 10. Open questions

No HYROX training trials yet; women under-represented; doubles pacing unknown; multipliers and the
limiter cut-offs need calibration (REF §16).
