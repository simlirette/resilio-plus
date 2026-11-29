# Audit of `research/by-gemini/hyrox_research_training_guide.md`

Checked claim by claim against primary sources on 2026-11-28. Verdicts: ✅ confirmed · ⚠️ partly
right / overstated · ❌ wrong · ❓ could not verify (treat as lore).

The Gemini file is a good skeleton. Its weights table and the main 2026/27 rule changes are correct.
Its weak points are **misattributed statistics**, **over-precise physiology**, and **resources that
could not be verified**. Do not ingest it into the coach without the corrections below.

## 1. Race format and rules

| Claim | Verdict | Correction / source |
|---|---|---|
| Weights, distances and reps table (all divisions) | ✅ | Matches the 26/27 Singles rulebook exactly, including wall-ball targets (2.70 m women, 3.00 m men). |
| 100 wall balls for all divisions | ✅ | One third-party site claims 75 for Women Open; the rulebook says 100. |
| Incomplete station = DQ | ✅ | New blanket standard for 26/27. |
| Sandbag drop = 15 s, no warning | ✅ | Code 15: 15 s per infringement (previously could be a DQ). Code 14 (knee/standing tall) is also 15 s. |
| Hydration packs allowed "under Section 10.1" | ⚠️ | Allowed, but the section is 10.5 (Hydration/Nutrition) in the 26/27 Singles rulebook. Nutrition must be carried from the start; only aid stations may supply fluids. |
| Roxzone adds ~300–600 m | ❓ | Venue-dependent; HYScience measured 8.70 km of total running in Madrid 2025 (i.e. ~700 m on top of 8 km at that venue). |
| Damper "between 5 and 7 (drag factor ~115–135)" | ⚠️ | 26/27 rulebook: damper **preset to 6 for all divisions** (adjustable). Older judge tutorials used 5/6/7 by division. The drag-factor range has no official source. |

## 2. Physiology

| Claim | Verdict | Correction / source |
|---|---|---|
| ~58–62 % of time running, 38–42 % stations (lab) | ⚠️ | Brandt 2025: 51.2 / 86.5 min ≈ 59 % (treadmill, no Roxzone). Elite race data: running ≈ 48 %, stations ≈ 44 %, Roxzone ≈ 7 % (Rappelt 2026). The share depends on level. |
| 79.5 % "very hard", 19.6 % "hard" → whole race "around LT2" | ❌ (interpretation) | The percentages are right, but they are % of HRmax zones in 11 recreational athletes, not lactate-threshold zones. Pro men ran at ~84 % of VT2 speed (HYScience 2026); an elite case study showed lactate 1–5 mmol/L and < 75 % VO2max. The race is not an hour at LT2 for trained athletes. |
| VO2max p = 0.01, endurance volume p = 0.04, body fat p = 0.03 | ✅ | Brandt 2025 (ρ = −0.71, −0.68, +0.67). n = 11. |
| "Once sufficient strength… 1RM shows weak-to-moderate correlation" | ⚠️ | No HYROX study measured 1RM. Brandt measured grip strength and resistance-training volume (not significant). The "strength threshold" idea comes from practitioners and the logic of the data, not from a 1RM study. |
| Peak lactate 8.5 stations vs 7.7 runs; peak at wall balls; RPE 18 | ✅ | Brandt 2025. |
| Runs as "lactate clearance windows via MCT1" | ⚠️ | The direction is supported (in the elite case study, VO2 and lactate fall during runs), but the MCT1 mechanism is textbook extrapolation, not measured in HYROX. |
| "Rappelt et al. 2026 … elite athletes reduced finish times by ~20.8 % primarily by adopting even splits" | ❌ | **Wrong attribution and wrong causal claim.** The −20.8 % is from **Gutiérrez-Hellín et al. 2026** (Applied Sciences, Top 50 Pro men 2018–24). The gains came from running (−16.8 %) **and** stations (−19.2 %; wall balls −34.6 %). Even pacing is described only qualitatively. Rappelt et al. 2026 is a different paper (Frontiers), which says pacing could *not* be analysed in detail because Roxzone distances varied. |

## 3. Training methodology

| Claim | Verdict | Note |
|---|---|---|
| Aerobic base + threshold + VO2 pillars | ✅ | Consistent with Brandt, Rappelt, ENDUROX, Fast Talk Labs. |
| Zone 2 "2–3 h/week minimum at 65–75 % HRmax" | ❓ | Reasonable for beginners; no HYROX source. Fitzgerald frames it as ~80 % of total training time. |
| Concentric-biased late block, fewer heavy eccentrics | ⚠️ | Plausible (sleds are concentric; eccentric damage harms running economy), but practitioner logic, not HYROX data. Kept as tier C/E. |
| Compromised running sessions (sled → run, lunge/wall-ball flush) | ✅ concept / ❓ exact prescriptions | The concept is strongly supported; the transition study shows sled push → Run 3 and lunges → Run 8 cost the most. The exact rep schemes are lore. |
| Erg pace "5k TT pace + 3–5 s/500 m" | ❓ | No source found. |
| BBJ "step-up keeps HR 10–15 bpm lower" | ❓ | No source found. |
| Wall-ball break schemes | ❓ | Sensible, but no study. |
| Sled push "~45° torso, piston steps" | ❓ | Common cue; no study. |

## 4. Periodization

| Claim | Verdict | Note |
|---|---|---|
| 16-week phase structure | ✅ (reasonable) | Matches the ENDUROX hierarchy. |
| "Avoid full 8-station all-out sims inside 3 weeks" | ⚠️ | ENDUROX places simulations sparingly *in the final weeks*. Resilio rule chosen: ≤ 1 full sim per block, ≥ 14 days before the race. |
| Taper "cut volume 35–50 %" | ⚠️ | Bosquet 2007 meta-analysis: 2 weeks, **41–60 %** exponential volume cut, intensity and frequency kept. ENDUROX: 40–60 %, strength reduced but kept. |
| Sample week (Mon legs/sleds, Tue threshold, …) | ✅ (reasonable) | Close to Fitzgerald's and Seiler-Viken's structures; check against the placement rules in 01 §10. |

## 5. Nutrition

| Claim | Verdict | Note |
|---|---|---|
| Daily carbohydrate, protein, fat ranges | ✅ (standard ranges) | Consistent with consensus ranges. |
| Carb load 7–10 g/kg 24–48 h | ⚠️ | Classic loading (10–12 g/kg for 36–48 h) is for events > 90 min. For most HYROX finishes a normal high-carbohydrate day is enough. |
| 3–4 h pre: 1.5–2 g/kg | ✅ | Within the 1–4 g/kg, 1–4 h range. |
| Caffeine 3–6 mg/kg | ✅ | |
| Intra-race 30–60 g/h for 65–95+ min | ✅ | Burke 2011. Must be carried from the start (rule). |
| Beta-alanine 3.2–6.4 g for ≥ 4–6 weeks | ✅ (close) | ISSN: 4–6 g/day for ≥ 2–4 weeks; biggest effects in 1–4 min efforts. |
| Missing | — | Sodium bicarbonate (ISSN 2021: 0.3 g/kg, 30 s–12 min efforts, GI risk). |

## 6. Resource directory

| Claim | Verdict | Note |
|---|---|---|
| Brandt et al. 2025, *Frontiers in Physiology* | ✅ | doi:10.3389/fphys.2025.1519240 |
| "Rappelt et al. (2026) & 2026 systematic reviews" | ⚠️ | Rappelt 2026 exists (Frontiers, longitudinal). The reviews are Davids 2026 (SCJ), the Tibana 2026 preprint and the HIFT scoping review; no HYROX *systematic* review was found. |
| WOD-Science, Gommaar D'Hulst | ✅ | Primarily a YouTube channel. |
| HYROX365 Academy Foundation / L1 / L2 | ✅ | |
| Faculty: Dan Plews | ⚠️ | Plews works with HYROX through **ENDUROX** (with Adam Storey); I found no confirmation that he teaches an Academy module. Hinshaw, Graham-Smith and Zillén are confirmed faculty. |
| Hidde Weersma "Men's Pro record holder" | ✅ (as of Nov 2026) | 52:42, London 2026. Records change often; do not hard-code them. |
| Rulebooks at maintain.hyrox.com | ✅ | |
| RMR Training Podcast (Ryan, Jacoby, Kent) | ❓ | Not found. |
| Hyrox Coaching Podcast (Bayens & Woodman) | ❓ | Not found; Bayens appears as a guest on Rox Lyfe. |
| Rox Lyfe podcast, Greg Williams | ✅ | |
| RoxOpt, Hyresult | ✅ exist / ⚠️ | HYROX sent cease-and-desist letters to results sites in Oct 2026; RoxOpt is reducing its analytics. Do not depend on them. |
