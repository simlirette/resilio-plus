# HYROX reference (training book summary)

> Coach-facing copy of `research/by-claude/hyrox/01_hyrox_coaching_reference.md` (2026-11-28), kept here next to
> the other training-book summaries. Evidence tiers (A–E, R) are kept. Full resource list and URLs:
> `research/by-claude/hyrox/02_hyrox_resource_directory.md`. The Gemini draft is used only through
> `research/by-claude/hyrox/03_gemini_audit.md`.
>
> Superseded locally: the equipment substitutes in §8 (sled push alternatives) are not used by the coach;
> full race equipment is assumed (spec D5, 2026-11-28).


---

scope: "Coach-ready knowledge for personalised HYROX plans in Resilio+. Same role as docs/training_books/*.md for running."
version: 2026-11-28
season_covered: "2026/27 rulebook (Singles R1)"
builds_on: "research/by-gemini/hyrox_research_training_guide.md (audited in 03_gemini_audit.md)"
sources: "See 02_hyrox_resource_directory.md. Citations in this file use [short tags] listed at the end."

---

## How to read this file: evidence tiers

Every rule or number carries a tier. The coach should weigh it by tier, and the knowledge-JSON
`confidence` field can be mapped from it.

| Tier | Meaning | Map to `confidence` |
|---|---|---|
| **A** | Peer-reviewed, HYROX-specific (lab, competition data, surveys) | strong / moderate |
| **B** | Peer-reviewed, general sport science that applies directly (concurrent training, taper, nutrition) | strong |
| **C** | Recognised expert practitioners (HYROX Academy faculty, ENDUROX, Fast Talk Labs, Fitzgerald) | moderate |
| **D** | Large non-peer-reviewed data analyses of official results (benchmark sites) | moderate for benchmarks, weak for causation |
| **E** | Coaching lore, plausible but unverified (many of the Gemini station cues) | weak |
| **R** | Resilio+ synthesis: my design choice built from the tiers above; needs calibration | weak until validated |

The HYROX evidence base is young. As of late 2026 there are no randomised or controlled training
trials in HYROX. Most physiology comes from small, male-dominated samples, and most performance
evidence comes from observational results databases [Tibana26]. Treat tier A findings as
associations, not proven cause and effect.

---

## 0. Core philosophy

1. **HYROX is an endurance race with strength gates.** Running is ~48–59 % of race time depending
   on level. Running, SkiErg and RowErg together make up ~69 % of record-holder race time. Station
   blood lactate is higher than run lactate. Faster finishers have a higher VO2max, more endurance
   volume and lower body fat; resistance-training volume and grip strength do not predict finish
   time [Brandt25, FTL-Seiler, Rappelt26]. (A)
2. **Strength is a threshold, not a target.** An athlete needs enough strength that race loads
   (sleds, carries, lunges) feel controlled. Beyond that, extra maximal strength buys little time
   compared with aerobic capacity and local muscular endurance. Weak athletes lose a lot of time on
   the sled stations [Rappelt26, ENDUROX, Davids26]. (A/C)
3. **Diagnose the athlete, then train the limiter.** Strong athletes should prioritise endurance.
   Endurance athletes should prioritise strength first [FTL-Seiler]. In Resilio+ terms: the
   dominant objective is the race time, and the limiter decides where the marginal hour goes
   (matches principle TR1). (C)
4. **Most training stays easy.** Use 80/20 (by time) or about 70/30–80/20 (by session count).
   Station work that keeps heart rate high counts as hard. Technique work and strength sets with
   full rest do not [Fitzgerald-TP, Seiler-Viken-Athletica]. (C, consistent with tier B TID
   literature)
5. **Specificity comes last and in small doses.** Build the base first. Then add 1 race-format
   session per week, and later 2–3 station-focused sessions per week. Full simulations are rare and
   come late [FTL-Seiler, ENDUROX]. (C)
6. **Pacing is a skill.** Run speed falls from Run 1 to Run 8 even in Pro men. Over seven seasons,
   elite running profiles became more even, but late-race slowing persists [HYScience26,
   GutierrezHellin26]. (A)

---

## 1. Athlete profile inputs (data the coach must collect)

Required:
- **Division and format**: Open / Pro, Women / Men, Singles / Doubles (Women, Men, Mixed) / Relay.
  This sets the loads (section 3).
- **Race date** (and secondary races). This sets the number of weeks available and the taper.
- **Goal**: finish / target time / qualification (World Championship qualification runs through the
  Pro division for most age groups).
- **Running benchmark**: a recent 5 km or 10 km time → VDOT → Daniels paces (existing Resilio tools).
- **Current training load**: weekly run km and sessions, lifting sessions (Hevy), other sports.
- **Equipment access** (decides what can be prescribed):
  - sled and turf (or sled substitutes)
  - SkiErg and RowErg (Concept2)
  - wall-ball target at 2.70 m or 3.00 m and a ball of the race weight
  - sandbag, kettlebells or dumbbells for carries
  - treadmill
- **Days and time per day available**, and whether double days are possible (needed to keep ≥ 6 h
  between conflicting sessions).

Strongly recommended:
- **Previous HYROX result with splits** (8 runs, 8 stations, Roxzone). This is the best limiter
  diagnosis available. It comes from results.hyrox.com (the athlete pastes or uploads it; see the
  data caveat in 02).
- **Station benchmarks** (section 6): 1 km SkiErg, 1 km Row, 100 wall balls, race-weight sleds.
- **Background archetype**: runner/triathlete · strength/CrossFit · generalist · beginner.
- **Doubles partner** level (if Doubles).

Red flags / safety triggers:
- Knee pain or tendon complaints (the most frequent HYROX injury patterns, section 13).
- A high frequency of HYROX-specific sessions already (associated with injury reporting).
- Cannot jog 2–3 km without stopping → aerobic base block before any station work [BoxRox-fit]. (E)
- Low back history → watch sled pull, farmers carry and wall-ball volume.

---

## 2. Vocabulary and ontology

- **Run N** — the 1 km run *before* station N. Run 1 is the only fresh run.
- **Roxzone** — the transition area between the run course and the stations. It is timed separately
  and is ~7 % of elite race time [Rappelt26]. It is the slowest-moving segment: in Pro men, Roxzone
  speed was ~10.5 km/h versus 13.6–16.1 km/h on the runs [HYScience26]. Its length varies by venue.
- **Compromised running** — running immediately after station work, with local muscle fatigue,
  raised lactate and altered mechanics. It is the defining HYROX skill.
- **Run decay** — slowdown from Run 1 to Run 8. Pro men in Madrid 2025: 16.1 → 13.6 km/h
  (≈ 3:43 → 4:25 /km) [HYScience26].
- **Compromised-run penalty** (R) — average compromised 1 km pace minus fresh 1 km pace at the same
  effort. Fast Talk Labs' rule of thumb is +20–30 s/km in the race versus fresh interval pace
  [FTL-Seiler]. (C)
- **Brick / compromised session** — a session that alternates runs and stations (triathlon term).
- **Simulation** — full or partial race format at race intensity: half sim = 4 runs + 4 stations.
- **Station capacity** — time for one station at race load, fresh and under fatigue.
- **Erg pacing** — split per 500 m on the Concept2 monitor. Damper ≠ intensity (section 7).
- **Division loads** — see section 3. "Open" is called "Women" / "Men" in the rulebook.

---

## 3. Race format and rules (verified against the 2026/27 Singles rulebook)

### 3.1 Sequence and loads (same in every venue) [Rulebook26]

| # | Station | Distance / reps | Women (Open) | Women Pro | Men (Open) | Men Pro |
|---|---|---|---|---|---|---|
| — | Run before every station | 1 km (8 km in total) | — | — | — | — |
| 1 | SkiErg | 1,000 m | — | — | — | — |
| 2 | Sled Push (incl. sled) | 4 × 12.5 m | 102 kg | 152 kg | 152 kg | 202 kg |
| 3 | Sled Pull (incl. sled) | 4 × 12.5 m | 78 kg | 103 kg | 103 kg | 153 kg |
| 4 | Burpee Broad Jump | 80 m | — | — | — | — |
| 5 | RowErg | 1,000 m | — | — | — | — |
| 6 | Farmers Carry | 200 m | 2 × 16 kg | 2 × 24 kg | 2 × 24 kg | 2 × 32 kg |
| 7 | Sandbag Lunges | 100 m | 10 kg | 20 kg | 20 kg | 30 kg |
| 8 | Wall Balls | 100 reps | 4 kg → 2.70 m | 6 kg → 2.70 m | 6 kg → 3.00 m | 9 kg → 3.00 m |

Note: one third-party weights page claims Women Open wall balls were cut to 75 reps. The 2026/27
rulebook says 100 reps for all divisions. Use the rulebook.

### 3.2 Rules that change prescription or pacing [Rulebook26]
- **Ergometers**: the SkiErg and rower damper is **preset to 6 for all divisions**. Athletes may
  change it. Rower footplates are preset to position 4. (Older judge tutorials listed 5/6/7 by
  division; the current rulebook overrides them.) → Train erg pacing at damper ~6 so race feel
  matches training.
- **Incomplete station = disqualification** (leaving the SkiErg, rower or wall balls early, or
  missing a sled lane or a farmers lap). New for 2026/27 as a blanket rule [HFM-2627].
- **Sandbag Lunges**: 15 s per infringement for the sandbag coming off the shoulders, and 15 s per
  infringement for the trailing knee not touching or the athlete not standing tall. In 2026/27 the
  sandbag drop is a time penalty, not a disqualification [TWL-2627]. → Train lunges at race load
  until no drops occur under fatigue.
- **Burpee Broad Jump**: 15 s per infringement after a warning.
- **Farmers / sandbag returned incorrectly**: 30 s.
- **Chalk**: only event chalk, only at sled pull and farmers carry. Chalk anywhere else costs 2 min.
- **Nutrition**: athletes must carry their nutrition from the start. Only aid stations may hand
  fluids. Hydration packs are permitted. Water is available at least once around each Roxzone pass.
- **Doubles**: partners may be at most 10 s apart at Roxzone timing points [Roxgrit-2627].
- **Minimum age** is 16. Age groups run in 5-year bands.

### 3.3 Venue variability (affects benchmarking)
- Sled friction differs between venues and turf. HYROX introduced the Centr Perform Turf at the 2025
  World Championships, where some sled lanes had serious friction problems [BarBend-turf]. HYROX
  then added replaceable sled blades to keep friction consistent [RoxLyfe-blades].
  → **Never compare sled times across venues as a fitness test.** Compare runs and ergs instead.
- Roxzone distance varies by venue. Running distances were standardised from 2024/25 [Rappelt26].

---

## 4. Physiology and performance determinants

### 4.1 What the race costs (A)

| Finding | Recreational athletes (Brandt 2025, n = 11, simulated Open race) | Pro / elite |
|---|---|---|
| Finish time | 86.5 min median | Pro men 69:58 (HYScience, n = 24); world record 52:42 |
| Share of time running | 51.2 of 86.5 min ≈ 59 % (treadmill runs, no Roxzone) | Top-100 season 7: running ≈ 48 %, stations ≈ 44 %, Roxzone ≈ 7 % [Rappelt26] |
| Heart rate | 79.5 % of race time at 90–100 % HRmax; 19.6 % at 70–90 % | — |
| Blood lactate | peak 8.5 mmol/L at stations vs 7.7 on runs; peak at wall balls | Elite case study (Rončević, VO2max ≈ 72): lactate ~1–5 mmol/L; mostly < 75 % VO2max [VO2Master] |
| RPE (Borg 6–20) | max 18 at stations vs 16 on runs; peak at wall balls | — |
| Run intensity | — | Pro men ran at ~84 % of VT2 speed and ~76 % of vVO2max on average [HYScience26] |

What this means for the coach:
- For recreational athletes HYROX is close to a 75–90 min all-out effort with repeated lactate
  spikes at the stations.
- For well-trained athletes, the runs are **submaximal relative to threshold** and partly act as
  recovery from the stations [VO2Master, HYScience26]. Efficiency under fatigue and pacing control
  separate athletes as much as raw VO2max does. Note that the Pro men in HYScience had a median
  VO2max of only ~51.6 mL/kg/min.
- Do **not** program the race as "an hour at LT2" (Gemini's claim). The data put average running
  below VT2 for trained athletes. The near-maximal heart rate seen in recreational athletes reflects
  their lower fitness, not a target zone.

### 4.2 Determinants (associations)
- **Full-race time** correlated with VO2max (ρ = −0.71), endurance training volume (ρ = −0.68) and
  body fat % (ρ = +0.67). It was **not** associated with resistance-training volume, muscle mass or
  hand-grip strength. **Station time** correlated with nothing that was measured [Brandt25]. (A, n = 11)
- In public Pro/Elite data, running time has the strongest association with total time. The
  strength stations contribute less, but meaningfully [Rappelt26, Tibana26]. (A)
- Running gains drove most of the seasonal improvement. In the Top 100, total time dropped ~13 min
  (≈ 19 %) in men and ~17 min (≈ 21 %) in women from seasons 1 to 7. Running improved ~8 min (men)
  and ~10 min (women). Wall balls (−2:11 / −2:28) and sled pull (−0:58 / −1:39) were the station
  gains. SkiErg and row barely moved, and men's sled push did not improve at all [Rappelt26]. (A)
- Top-50 Pro men 2018 → 2024: total −20.8 %, running −16.8 %, stations −19.2 % (wall balls −34.6 %,
  sled pull −29.3 %, farmers −28.2 %), Roxzone −20.2 %. Run 8 improved the most (−19.2 %)
  [GutierrezHellin26]. (A)
  → The stations where technique and strength-endurance matter (wall balls, sled pull, farmers,
  BBJ) improved far more than the ergs. **Big station gains are trainable.** Erg gains are small.
- The aerobic-capacity model applies: aerobic capacity = VO2max × fractional utilisation. Stations
  last 1.5–2+ min, so they also rely heavily on aerobic metabolism [FTL-Seiler]. (C)

### 4.3 Compromised running (A, D)
- In a transition-level analysis of 95,326 station-to-run observations from 13,618 results, the
  largest slowdowns came after **Sandbag Lunges → Run 8** (median +20 s versus the previous run) and
  **Sled Push → Run 3** (+14 s). **Row → Run 6** was the only transition with a faster next run
  (−4 s). Adjusted residuals: lunges → Run 8 +9.4 s, sled push → Run 3 +5.5 s, row → Run 6 −9.3 s,
  farmers → Run 7 −6.6 s [Transition26]. (A, preprint-level detail: see 02)
  → Train compromised running specifically **after sled push and after lunges**. These are the
  two transitions that cost the most.
- A single bout of resistance exercise impaired running economy for up to 8 hours (submaximal VO2
  +2.6 % at 1 h, +1.6 % at 8 h, back to normal at 24 h) [Palmer01]. (B)
- A WOD-Science field test reported that an Elite 15 HYROX athlete lost far less running economy
  after lunges (~4.4 %) than CrossFit athletes did after their workout (~12.5 %). This suggests the
  fatigue resistance is trainable [WODScience-Boxlife]. (E, single-athlete media report)
- A data platform found no meaningful link between going hard on lunges and the Run 8 time among
  1:27–1:33 finishers [HDL-lunges]. (D, observational; conflicts with the transition study above →
  treat lunge pacing as individual)

### 4.4 Concurrent training interference (B)
- Concurrent aerobic + strength training **does not blunt maximal strength or whole-muscle
  hypertrophy**. It **does blunt explosive strength**, especially when both are done in the same
  session. Separating the sessions by ≥ 3 h reduced the effect [Schumann22].
- There may be a small negative effect on muscle **fibre** hypertrophy [Lundberg22].
- Strength training improves distance runners' running economy (2–8 % in most studies) with 2–3
  sessions per week [Blagrove18]. High-load (≥ 80 % 1RM), plyometric and combined methods improve
  running economy. Submaximal and isometric methods do not [LlanosLagos24].
- Fast Talk Labs advises ~6 h between strength and endurance sessions, or different days, especially
  when total volume is modest [FTL-Seiler]. Resilio's existing 6 h same-day rule already matches.
- Muscle-damage logic (R, from known exercise physiology): sled push and pull are almost purely
  concentric → little soreness. Walking lunges and high-rep wall balls are eccentric-heavy → more
  soreness, and they cost running quality for 24–72 h. **Gate the lunge and wall-ball volume like a
  heavy leg day. Do not gate the sled work that way.**

---

## 5. Benchmarks and goal setting

### 5.1 Finish-time reference (D unless marked)
- Median Open finish: men ≈ 1:27–1:31, women ≈ 1:35–1:39, depending on the analysis and season
  [Norma, Boxlife, Roxmetric-Advenway]. Medians from about 700 k results: Pro men ≈ 1:21, Pro women
  ≈ 1:27, Men's Doubles ≈ 1:16, Mixed Doubles ≈ 1:23 [Boxlife via Hybridwire].
- Elite Season 7 (A): Elite men median 57:17 (top 5: 54:07), Elite women median 63:22
  (top 5: 57:48) [Rappelt26].
- Records (Nov 2026): Men Pro 52:42 (Hidde Weersma, London 2026); Women Pro 56:03 (Joanna Wietrzyk,
  Phoenix 2026) [RedBull-records]. These change often, so re-check before quoting.
- Peer-reviewed percentile benchmarks for every station by division and sex exist
  [FernandezNavarrete26]. Get the full text before building percentile tables into the app.

### 5.2 Goal time → average run pace (the "VDOT table" of HYROX) (D)
Average pace across the 8 runs for all finishers in each 5-minute finish bracket, 2025/26 season,
~700 k results with complete splits [Rivo-pace]:

| Finish | Open men | Open women | Pro men | Pro women |
|---|---|---|---|---|
| 55:00–59:59 | 3:37 | — | 3:33 | — |
| 1:00–1:04 | 3:52 | 3:55 | 3:44 | 3:49 |
| 1:05–1:09 | 4:07 | 4:13 | 3:58 | 4:04 |
| 1:10–1:14 | 4:23 | 4:30 | 4:13 | 4:19 |
| 1:15–1:19 | 4:39 | 4:47 | 4:26 | 4:34 |
| 1:20–1:24 | 4:56 | 5:04 | 4:41 | 4:49 |
| 1:25–1:29 | 5:11 | 5:22 | 4:54 | 5:04 |
| 1:30–1:34 | 5:27 | 5:39 | 5:08 | 5:18 |
| 1:35–1:39 | 5:43 | 5:55 | 5:23 | 5:35 |
| 1:40–1:44 | 6:00 | 6:11 | 5:35 | 5:51 |
| 1:45–1:49 | 6:15 | 6:27 | 5:51 | 6:05 |

Uses:
- Goal-time check: does the athlete's VDOT support the run pace their goal time needs?
- Race-pace prescription: "HYROX run pace" for compromised sessions = the bracket pace of the goal.

Cross-check with physiology (R): Pro men averaged ~84 % of VT2 speed [HYScience26]. Daniels T pace
roughly corresponds to threshold speed, so **expected average race run speed ≈ 0.80–0.88 × T-pace
speed** for trained athletes. Example: T = 4:00 /km (15.0 km/h) → race runs ≈ 4:33–5:00 /km. Use
this as a plausibility check on goal times, alongside Fast Talk Labs' rule (race km ≈ fresh interval
km + 20–30 s).

### 5.3 Elite station reference (A — Top 100, Season 7 [Rappelt26])

| Segment | Men | Women |
|---|---|---|
| Running (8 km) | 27:38 | 30:17 |
| SkiErg | 3:48 | 4:23 |
| Sled Push | 2:26 | 2:47 |
| Sled Pull | 3:27 | 3:58 |
| BBJ | 2:44 | 3:27 |
| Row | 3:56 | 4:30 |
| Farmers | 1:25 | 1:44 |
| Lunges | 3:07 | 3:26 |
| Wall Balls | 3:55 | 3:59 |
| Roxzone (total) | 4:10 | 4:34 |

Station times include the short walk-in from the station entry [FTL-Seiler]. Data platforms put
Open-median wall balls for men at ~7 min [Rivo-pace]. Wall balls are typically where Open athletes
lose the most time relative to elites.

---

## 6. Testing protocols (baseline and every 4–6 weeks)

| Test | Protocol | Feeds |
|---|---|---|
| Running | 5 km time trial (or recent race) → VDOT | Run paces, goal plausibility (5.2) |
| Fresh 1 km | 1 km all-out after warm-up (optional) | Compromised-run penalty baseline |
| SkiErg | 1,000 m time trial at damper 6 | Erg pacing (avg /500 m) |
| RowErg | 1,000 m time trial at damper 6 | Erg pacing |
| Wall balls | 100 reps at race load and target, for time; record the break pattern | Break strategy |
| Sleds | 50 m push and 50 m pull at race load on the athlete's own surface | Within-athlete trend only (friction varies) |
| Carries / lunges | 200 m farmers, 100 m lunges at race load | Grip and lunge tolerance (drops = red flag) |
| Strength (optional) | 3–5RM trap-bar deadlift or back squat; strict pull-up reps | "Strength threshold" check for sled stations |
| Compromised test | Half simulation: 4 × (1 km + station) at goal pace | Run decay, transition cost |
| Entry test | **HYROX PFT** (official): 1 km run, 50 BBJ, 100 stationary lunges, 1 km row, 30 hand-release push-ups, 100 wall balls | Division choice: 15–25 min Pro, 25–35 Open, 30–40 Doubles, 35–45 Relay [PFT] |

Derived metrics the app can compute (R):
- **Limiter index**: run-total percentile minus station-total percentile from a real race (or the
  tests). Strongly negative → strength/station limiter. Strongly positive → engine limiter.
- **Run decay %** = (mean of Runs 2–8 − Run 1) / Run 1. Track it across simulations.
- **Roxzone share** of total time. A share well above ~7 % suggests a transition or organisation
  problem, which is cheap time to win.

---

## 7. Training methodology

### 7.1 Distribution of training time
- **Running ≈ half of total training time**, because running is ~half of race time
  [Fitzgerald-TP]. (C)
- **Intensity**: ~80 % of time below ~75 % HRmax / LT1. Count heart-rate-elevating station work as
  intensity [Fitzgerald-TP]. A session-count view of ~70/30–80/20 is also fine
  [Seiler-Viken-Athletica]. (C)
- **Long run**: keep it at or under ~90 min. Better to keep the total load and reallocate it than
  to add volume [ENDUROX]. (C)
- **Ergs and bike** can replace part of the run volume to limit impact injuries; running volume
  raises injury risk [Brandt25]. (A/C)

### 7.2 The ENDUROX hierarchy (C) [ENDUROX]
From base to top. Do not skip levels.
1. **Frequency and volume.** Reallocate rather than add. Other sports go into maintenance.
2. **Training intensity distribution.** Keep high-end efforts mainly for running and strength.
3. **Threshold and strength development.** Learn technique with a HYROX-informed coach. Lift heavy
   enough that race loads feel controlled (not powerlifting numbers). Use interval-style power and
   strength-endurance work with planned work:rest ratios. In a build: **2–3 station-focused
   sessions per week** plus mixed run/station bricks.
4. **Race simulations and taper.** Full simulations sparingly, in the final weeks. Taper: volume
   −40–60 %, frequency about the same, short high-quality efforts kept, strength reduced but not
   removed.

### 7.3 Session library

Running (use existing Daniels/80-20 zones):
- **Easy / foundation**: 40–60 min Z1–2.
- **Long run**: 75–90 min Z2 (cap ~90 min). Alternate weeks: add a progression finish.
- **Threshold**: 3 × 12 min at ~85–90 % HRmax with 3 min easy [Seiler-Viken-Athletica]. Or
  6–8 × 1 km at T pace, 60–90 s rest. Or 2–3 × 2 km.
- **HYROX race-pace 1 km repeats**: 6–8 × 1 km at goal bracket pace (5.2), 60–75 s rest. In the
  specific phase, put a station between repeats.
- **VO2max**: 4–6 × 3 min at 3–5 km pace, or 3–4 × 8 min hard [FTL-Seiler]. In builds, every
  7–14 days.
- **Tempo**: continuous 20–30 min at marathon-to-half-marathon effort. ENDUROX argue HYROX
  athletes neglect this. (C)

Ergs:
- **Easy erg aerobic**: 20 min row + 20 min ski at RPE 4 [Seiler-Viken-Athletica].
- **Erg threshold**: 4 × 1,000 m (alternating ski/row) at goal race split, 60 s rest. (E)
- Damper ~6 for race specificity. Concept2's own advice: damper is not intensity; too high a damper
  fatigues muscles before it trains the heart, and 3–5 suits most rowing work [Concept2]. (C)

Strength (Hevy-tracked, uses existing MEV/MAV/MRV logic):
- **Base**: 2 × whole-body, high load and low reps (3–4 × 6–10 at RPE 7–9, or heavier 3–6 reps):
  squat or front squat, trap-bar deadlift / RDL, split squat, pull-ups, rows, overhead or bench press
  [Seiler-Viken-Athletica, FTL-Seiler]. (C)
- **Specific**: keep 1 heavy exercise per session. Shift the volume to strength-endurance (sled
  intervals, heavy carries, lunges at race load and above) [ENDUROX, Gemini]. (C/E)
- Keep plyometrics (bounds, broad jumps) for running economy and BBJ [LlanosLagos24]. (B)

Compromised / brick:
- **FTL race-specific**: 15 min easy, then 2 × [800 m run, 500 m ski, 800 m run, 25 m sled push,
  800 m run, 25 m sled pull, 800 m run, 500 m row], 2 min between sets, 5 min easy
  [FTL-Seiler]. (C)
- **Sled → run**: 4 × (25 m heavy push + 25 m pull → 1 km at goal pace), 2 min rest [Gemini]. (E)
- **Lunge / wall-ball flush**: 5 × (40 m lunges + 25 wall balls → 800 m run), 90 s rest [Gemini]. (E)
- **Station EMOM / AMRAP at threshold**: only after the base period [Seiler-Viken-Athletica]. (C)
- **Half simulation**: 4 runs + 4 stations at race intensity. In a 16-week block, 1–2 between
  weeks 9 and 14.

### 7.4 Archetype adjustments (C + R)

| Archetype | Typical split profile | Emphasis | Watch out |
|---|---|---|---|
| Runner / triathlete | Fast runs, slow sleds and wall balls | 2–3 strength sessions/wk; station strength-endurance; lunges and wall-ball tolerance | Muscle soreness from lunges and wall balls ruins key runs. Start low, use the eccentric gating rule. |
| Strength / CrossFit | Fast stations, big run decay | Run frequency and volume (progress at ≤ 10 %/wk), threshold running, long run | Running injury risk with fast volume ramps; "everything hard" habit. Enforce 80/20. |
| Generalist | Balanced but slow | Aerobic base, then specificity | Too many HYROX-format sessions |
| Beginner | Walks on runs, breaks on stations | Run continuity, movement standards, technique | Injury from doing too much HYROX-specific work; no simulations before the base is built |

---

## 8. Station playbook

Technique cues marked (E) come from coaching practice, not studies. Use them as starting points.

**1. SkiErg (1,000 m)** — upper body + trunk, mostly aerobic. Gains across seasons were tiny
[Rappelt26] → do not over-invest. Pace around 1 km test pace plus a small buffer. Going much faster
costs a lot of fatigue for a few seconds (E). Hinge the hips before the arms extend [Rogue]. Train
in Z2 erg sessions and 1 km repeats.

**2. Sled Push (50 m)** — leg drive under heavy load, concentric. It costs the next run the most
after lunges (Run 3 +14 s) [Transition26]. Cues: drive low, keep momentum, avoid long resets
[RedBull-Dearden]. Push at a height that sends force straight forward [Rogue]. Choose deliberately
between locked arms and a shoulder drive (E). Taking short pauses can make the next run easier
[RedBull-stations] (E). Train: heavy sled intervals, then a run straight after. With no sled, use
a non-motorised treadmill push, heavy prowler or a backward drag (E).

**3. Sled Pull (50 m)** — grip, back, hip hinge. A big trainable gain station (−29 % elite
improvement) [GutierrezHellin26]. Cues: hip hinge and walk back using bodyweight leverage. Manage the
rope so it does not pile up at the feet [RedBull-stations]. Chalk is allowed here. Train: heavy rope
pulls, rows, deadlift variants, grip work.

**4. Burpee Broad Jump (80 m)** — whole-body power endurance; spikes heart rate. Steady rhythm beats
bursts [Puma-stations]. A "step-up" instead of a two-foot jump-in may save energy (E — the Gemini
claim of a 10–15 bpm lower heart rate is unverified). Penalties: warning, then 15 s each. Train:
volume at race pace, broad-jump plyometrics.

**5. RowErg (1,000 m)** — the only station followed by a *faster* next run (Run 6) [Transition26].
Rowing pays back less than you put in → steady and controlled [RedBull-stations]. Damper preset 6.
Train like the SkiErg.

**6. Farmers Carry (200 m, 2 × KB)** — grip and trunk. A big trainable gain (−28 %)
[GutierrezHellin26]. Do not stop; switch hands only if needed (E). Chalk is allowed. Incorrect
kettlebell return costs 30 s. Train: heavy carries above race load, grip endurance.

**7. Sandbag Lunges (100 m)** — quads and glutes, eccentric, the costliest transition (Run 8). New
penalty: 15 s per sandbag drop and per bad rep → **zero-drop tolerance at race load under fatigue
before race day**. Train: weekly lunges at race load and heavier, step length consistency, then run
off them.

**8. Wall Balls (100 reps)** — the highest lactate, heart rate and RPE of the race [Brandt25]. The
biggest elite gain (−35 %) [GutierrezHellin26]. Standard: the rep counts only when the ball hits the
correct target; displays are only a visual aid. Powdered chalk here costs 2 min. Strategy: plan the
sets *before* failure (e.g. 25 × 4, 30-25-25-20 or 40-30-30) with short, timed breaks (E). Train:
sets under pre-fatigue (after lunges or a run), and EMOMs.

**Roxzone** — ~4–5 min even for elites. Practise entering and leaving stations, keep moving, know the
arch rules (2 min penalty for the wrong arch). Easy time to win.

---

## 9. Periodization (macro)

### 9.1 16-week template (R, built on [ENDUROX], [FTL-Seiler], [Bosquet07])

| Weeks | Phase | Running | Strength | HYROX-specific | Notes |
|---|---|---|---|---|---|
| 1–4 | General foundation | Z2 volume build, 1 threshold session/wk; strides | 2× heavy whole-body | Technique only: ergs Z2, light sleds, wall-ball skill | Baseline tests in wk 1; deload in wk 4 |
| 5–10 | Specific build | 1 threshold + 1 race-pace 1 km session; VO2 every 10–14 d | 2×: 1 heavy lift + strength-endurance | 1 brick/wk → 2–3 station-focused sessions/wk by wk 8 | Retest in wk 6 or 7; deload in wk 8 |
| 11–14 | Race specificity | Hold volume; race-pace work under fatigue | 1–2× reduced heavy, sled intervals | 1–2 half simulations; lunge and wall-ball tolerance | Deload in wk 12; last hard sim ≥ 10–14 days before race (R) |
| 15–16 | Taper | Volume −40–60 % (exponential), keep frequency and some intensity | Reduced, not removed | Short race-pace primers (e.g. 4 × 600 m + light station) | Bosquet: 2-week taper, volume −41–60 %, intensity and frequency kept |

Compressed versions (R):
- **12 weeks**: foundation 3 wk → build 5 wk → specific 2–3 wk → taper 1–2 wk.
- **8 weeks**: only if the athlete already has a base (VDOT test done, strength history).
  Build 4 wk → specific 2–3 wk → taper 1 wk.
- **< 6 weeks**: no new adaptations of substance. Focus on technique, pacing rehearsal and freshness.

On simulations: Gemini says to avoid full all-out simulations inside 3 weeks of the race. ENDUROX
places them sparingly in the final weeks. One elite S&C coach calls simulations a test, not a
training stimulus [EliteFTS]. Resilio rule (R): at most 1 full simulation per block, ≥ 14 days
before the race. Half simulations are the main specific tool.

### 9.2 Deloads
Align them with the existing running recovery weeks (every 3–4 weeks). Cut station volume and
lunge/wall-ball eccentric load the most. Keep sled technique light.

---

## 10. Weekly templates (microcycles) (R, adapted from [Fitzgerald-TP], [FTL-Seiler], [Seiler-Viken-Athletica])

Weekdays: 0 = Monday … 6 = Sunday (Resilio convention). Q = quality session.

**3 days/week (beginner or time-poor)**
- D1: Easy run 40 min + strength (whole-body).
- D3: Q threshold run (e.g. 3 × 10 min), or later the race-pace 1 km session.
- D5: Brick (base: run + erg Z2; specific: FTL session or half sim) + short strength-endurance.
- Ergs or bike for any extra aerobic time.

**4 days/week**
- Mon: Strength (heavy lower + upper) — no key run the next day.
- Tue: Q run (threshold).
- Thu: Easy run + station technique (light).
- Sat: Brick / compromised session.

**5 days/week (most common intermediate setup)**
- Mon: Rest.
- Tue: Run + station work.
- Wed: Run + strength (AM/PM, ≥ 6 h apart; run first if both are on the legs).
- Thu: Easy run or erg Z2.
- Fri: Strength + compromised run.
- Sat: Long run.
This is close to Fitzgerald's advanced week, condensed.

**6 days/week (advanced, base season — Seiler-Viken style)**
- Mon: AM easy run 50–60 min · PM easy row + ski 40 min.
- Tue: AM strength 60–90 min · PM easy bike 60 min.
- Wed: Threshold 3 × 12 min.
- Thu: as Monday.
- Fri: as Tuesday.
- Sat: Long run 80–90 min, or (after the base period) a threshold HYROX session.
- Sun: Rest.

Placement rules (feed `validate-week`) (B/R):
- No heavy lunges or high-rep wall balls in the 48 h before a key run (eccentric damage). Sled work
  the day before a key run is acceptable at moderate volume.
- No heavy lower-body strength the day before the long run or a race-pace session (existing rule).
- Same-day strength + run: ≥ 6 h apart; quality run first.
- Max 3 HYROX-specific sessions per week (bricks, station sessions, simulations), because higher
  HYROX-specific training frequency is associated with injury reporting [Ketzer26] (A, cross-sectional).
- At most 2 sessions per week at Z4–5 including bricks; a brick at race pace counts as a quality
  session.

---

## 11. Load model integration (Resilio two-channel model)

Proposed sport-multiplier rows (R — provisional, my estimates; calibrate with session RPE and
next-day running quality):

| Activity type | Systemic | Lower body | Rationale |
|---|---|---|---|
| HYROX simulation / brick (run + stations) | 1.00 | 0.85 | Race-like systemic cost; running and sleds/lunges load the legs, ergs less so |
| Station strength-endurance (sleds, carries, lunges, wall balls) | 0.75 | 0.70 | Like a metcon, more leg-dominant |
| Sled-only intervals | 0.65 | 0.60 | Concentric, low muscle damage, but heavy leg drive |
| Lunge / wall-ball dominant session | 0.70 | 0.85 | Eccentric; gates running quality for 24–72 h |
| SkiErg | 0.85 | 0.20 | Upper-body and trunk dominant |
| RowErg | 0.90 | 0.40 | Legs work, but no impact |

Session load: keep the TSS-equivalent formula (hours × IF² × 100) with IF from session RPE.
Session RPE is the practical low-cost monitoring method recommended for functional fitness, next to
heart rate [RiosPyne25]. (A review)

Two adaptations (R):
- Bricks: log as one activity (one RPE), or split runs and stations if the watch records laps.
  Splitting is more accurate for the lower-body channel.
- Strava/Garmin often log HYROX sessions as "HIIT", "Workout" or "Strength". Map them to the rows
  above using the athlete's tag or the session name.

---

## 12. Rules (condition → action), ready for a knowledge JSON

| # | Condition | Action | Tier / source |
|---|---|---|---|
| H1 | Race > 12 weeks away and VDOT or base is weak | Aerobic base first; HYROX-specific work = technique only | C [ENDUROX, FTL] |
| H2 | Race split: run percentile ≫ station percentile | Add 1 strength + 1 station session; keep run volume | C [FTL] |
| H3 | Race split: station percentile ≫ run percentile | Raise run frequency and volume (≤ 10 %/wk), add a threshold session | C [FTL] |
| H4 | Weekly plan | ~80 % of time easy; HR-raising station work counts as hard | C [Fitzgerald-TP] |
| H5 | Weekly plan | Running ≈ 50 % of total training time | C [Fitzgerald-TP] |
| H6 | Long run | Cap ~90 min; add volume through frequency or ergs instead | C [ENDUROX] |
| H7 | Build phase | 2–3 station-focused sessions/wk; total HYROX-specific sessions ≤ 3/wk | C [ENDUROX] + A [Ketzer26] |
| H8 | Same day strength + run | ≥ 6 h apart (≥ 3 h minimum); priority session first | B [Schumann22] / C [FTL] |
| H9 | Explosive work (BBJ, jumps, plyos) | Not in the same session as long aerobic work | B [Schumann22] |
| H10 | Heavy lunges / ≥ 75 wall balls planned | No key run within 48 h | R (eccentric damage), B [Palmer01] |
| H11 | Sled-only session | May precede an easy run the next day; not counted as a heavy leg day | R |
| H12 | Compromised sessions | Prioritise sled push → run and lunges → run transitions | A [Transition26] |
| H13 | Goal time set | Check that VDOT-derived T-pace × 0.80–0.88 ≈ goal bracket run pace; if not, adjust the goal or flag the gap | R + D [HYScience26, Rivo-pace] |
| H14 | Erg training | Damper ~6 for race-specific sessions; 3–5 for general rowing | Rulebook / C [Concept2] |
| H15 | Lunges before race | Athlete must do 100 m at race load under fatigue with no drop (15 s penalty each) | Rulebook |
| H16 | Wall balls | Prescribe planned break sets (not to failure); practise after lunges | E + A [Brandt25] |
| H17 | Simulations | ≤ 1 full simulation per block, ≥ 14 d before the race; half sims are the specific tool | C/R [ENDUROX, EliteFTS] |
| H18 | Taper | 1–2 wk, volume −40–60 % exponential; keep frequency, some intensity and reduced strength | B [Bosquet07] + C [ENDUROX] |
| H19 | Knee pain or tendon complaint reported | Cut lunges, BBJ and running intensity first; swap run volume to ergs/bike | A [Ketzer26] + R |
| H20 | Comparing sled times | Only within the same athlete and surface; never across venues | Venue data [BarBend-turf] |
| H21 | Pacing plan | Run 1 at or slightly slower than goal pace; expect decay; protect Runs 3, 5 and 8 | A [HYScience26, GutierrezHellin26] |
| H22 | Race > 75 min expected | Plan 30–60 g carbohydrate during the race, carried from the start | B [Burke11] + Rulebook |
| H23 | Race ≈ 60 min | Small carb amounts or a mouth rinse are enough | B [Burke11, Jeukendrup14] |
| H24 | Strength athlete new to running | Strength sessions to maintenance (~⅓ volume) during the run build | Existing lifting_methodology + C |
| H25 | ACWR > 1.3 | Cut HYROX-specific sessions first, then lifting volume (existing rule ≥ 15 %) | Existing + R |

---

## 13. Injury risk and monitoring

- **Prevalence**: 49.8 % of 418 surveyed athletes reported ≥ 1 HYROX-related injury in the past 12
  months. That is ~1.65 reported injuries per 1,000 h of training (a lower-bound estimate). **The
  knee** was the most common site (20.8 %). **Tendon complaints** were the most common type (41.6 %).
  Most had a gradual onset. 20.3 % had > 28 days out or did not return to their previous level
  [Ketzer26]. (A, medRxiv preprint)
- **Risk factor**: higher HYROX-specific training frequency was the only independent factor
  (adjusted OR 1.61, 95 % CI 1.20–2.16) [Ketzer26]. It is cross-sectional, so it shows an
  association, not cause, but it is reason enough to cap HYROX-specific frequency.
- In an athlete-profile survey, over 40 % had no formal recovery protocol and athletes trained
  ~5.5 days/week [VillarroelLopez25]. (A)
- Prospective data are coming: a 12-week OSTRC-H2 cohort of 89 athletes (Bath), and a TUM
  prospective study [Bath-dataset, TUM]. Re-check in 2027.
- Monitoring stack (lowest cost first) [RiosPyne25]: session RPE, heart rate (and HRV trend), weekly
  OSTRC-style check-in on knee/Achilles/patellar tendon/low back. The existing Recovery Coach HRV
  rules apply.
- Sleep: one 8-athlete study found longer sleep-onset latency after resistance training (29 vs
  10 min) and more wake time after endurance training [BuoiteStella26]. (A, very limited) → If the
  athlete reports poor sleep, avoid late-evening heavy strength.

---

## 14. Pacing and race strategy

- Expect decay. Pro men slowed from ~3:43 to ~4:25 /km between Run 1 and Run 8 [HYScience26].
  Elites have flatter profiles [RoxLyfe-elite]. The goal is to manage the curve, not to eliminate
  it.
- Run 1 is the easiest place to lose the race: starting too fast impairs later performance
  (triathlon and CrossFit pacing studies cited by [Brandt25]).
- Protect Run 3 (after sled push) and Run 8 (after lunges): accept a short shuffle to settle, then
  rebuild pace (E).
- Ergs: steady, near 1 km test pace (+ a small buffer). The row is the place to recover slightly
  before the farmers and lunges (A [Transition26] shows Run 6 tends to be faster).
- Wall balls: decide the set scheme before the race. Breaks are short and timed (E).
- Roxzone: keep jogging, know the route, no stopping to drink at length.
- Doubles: the 10 s togetherness standard limits how much the faster partner can pull ahead
  [Roxgrit-2627].

---

## 15. Nutrition and fuelling

Daily (B, standard sports-nutrition consensus — ACSM/Dietitians of Canada joint position; the
existing Nutrition Coach rules already cover this): scale carbohydrate to the training day
(moderate ~1 h days ~5–7 g/kg; 1–3 h heavy brick or double days ~6–10 g/kg). Protein
1.2–2.0 g/kg/day (many hybrid coaches use 1.6–2.2), spread over 4–5 meals.

Race day:
- 1–4 h before: 1–4 g/kg carbohydrate meal [Burke-table]. (B)
- Events of ~1 h: small amounts of carbohydrate, or even a mouth rinse, improve performance through
  central effects. 30–60 g/h suits longer events [Burke11, Jeukendrup14]. (B) → Under ~70 min: a
  gel before the start plus fluids. Over ~75 min: 30–60 g/h, carried from the start (rulebook).
- Carbohydrate loading (10–12 g/kg for 36–48 h) is meant for events > 90 min [Burke-table]. (B) For
  most HYROX finishes, a normal high-carbohydrate day before ("fuelling up") is enough. A full load
  is optional for slower finishers.
- Low-fibre foods the day before and on the morning (E/standard practice).

Supplements with good evidence (B):
- **Caffeine** 3–6 mg/kg about 60 min before [AIS-Peeling].
- **Beta-alanine** 4–6 g/day in split doses for ≥ 2–4 weeks. The largest effects are in 1–4 min
  efforts, which matches station durations. Side effect: tingling [ISSN-BA].
- **Sodium bicarbonate** 0.3 g/kg (0.2 minimum), for high-intensity efforts of 30 s–12 min. GI
  upset is common, so trial it in training first [ISSN-Bicarb].
- **Creatine** monohydrate 3–5 g/day (general evidence for strength and repeated efforts).
Anti-doping: HYROX has an anti-doping code; licensed and elite athletes should use batch-tested
products.

---

## 16. Open questions (what the literature does not settle yet)

- The optimal intensity distribution specifically for HYROX (no trials yet; an "80/20 for HYROX"
  review appeared in Sept 2026 and should be read when the full text is available).
- How much maximal strength is "enough" per division (no study links 1RM to sled times).
- Women: most physiology comes from male samples.
- Doubles and relay pacing.
- Whether compromised-running training beats normal run training plus separate station work
  (plausible, untested).

---

## Citation tags

[Rulebook26] HYROX Singles Rulebook 26/27 · [HFM-2627] Hybrid Fitness Media rule clarifications
2026/27 · [TWL-2627] TWL blog 2026/27 changes · [Roxgrit-2627] Roxgrit rule changes ·
[Brandt25] Brandt et al. 2025 Front Physiol · [Rappelt26] Rappelt et al. 2026 Front Physiol ·
[GutierrezHellin26] Gutiérrez-Hellín et al. 2026 Appl Sci · [HYScience26] Gutiérrez-Hellín, Del Coso
et al. 2026 IJSPP · [Davids26] Davids 2026 Strength Cond J · [Tibana26] Tibana et al. 2026 preprint
review · [Ketzer26] Ketzer et al. 2026 medRxiv · [VillarroelLopez25] Villarroel López et al. 2025
Appl Sci · [BuoiteStella26] via Tibana26 · [Transition26] station-to-run transition analysis 2026 ·
[FernandezNavarrete26] J Sports Med Phys Fitness 2026 · [RiosPyne25] Rios & Pyne 2025 Sports ·
[Schumann22] Sports Med 2022 · [Lundberg22] Sports Med 2022 · [Blagrove18] Sports Med 2018 ·
[LlanosLagos24] Sports Med 2024 · [Palmer01] Palmer & Sleivert 2001 · [Bosquet07] MSSE 2007 ·
[Burke11] J Sports Sci 2011 · [Jeukendrup14] Sports Med 2014 · [Burke-table] carbohydrate
strategies table (PMC4672014) · [ISSN-BA] Trexler 2015 · [ISSN-Bicarb] Grgic 2021 · [AIS-Peeling] (PMC5371635) ·
[ENDUROX] Plews & Storey via Triathlon Magazine Canada · [FTL-Seiler] Seiler-Viken, Fast Talk Labs ·
[Seiler-Viken-Athletica] Athletica 2026 · [Fitzgerald-TP] Matt Fitzgerald, TrainingPeaks ·
[VO2Master] VO2 Master / MKL Training case study · [WODScience-Boxlife] Boxlife report of WOD-Science ·
[EliteFTS] EliteFTS conjugate-for-HYROX · [Concept2] Concept2 damper guidance · [PFT] HYROX PFT ·
[Rivo-pace] Rivo run-pace analysis · [Norma] [Boxlife] [Roxmetric-Advenway] [HDL-lunges]
benchmark sites · [RedBull-*] Red Bull articles · [Rogue] Rogue movement library ·
[Puma-stations] PUMA station guide · [BarBend-turf] BarBend 2025 Worlds turf ·
[RoxLyfe-blades] [RoxLyfe-elite] Rox Lyfe · [BoxRox-fit] BoxRox · [Bath-dataset] [TUM]
Full references and URLs: 02_hyrox_resource_directory.md.
