# HYROX research (Claude, 2026-11-28)

Extension and verification of `research/by-gemini/hyrox_research_training_guide.md`.

| File | What it is |
|---|---|
| `01_hyrox_coaching_reference.md` | The coach-ready reference, in the same role as the `docs/training_books/` summaries: profile inputs, vocabulary, verified rules, physiology, benchmarks and a goal-time → run-pace table, testing battery, session library, archetypes, station playbook, periodization, weekly templates, load-model multipliers, 25 condition → action rules, injury, pacing, fuelling. Every claim is tiered A–E/R. |
| `02_hyrox_resource_directory.md` | Books, papers, official resources, practitioners, podcasts, data tools: what each is, why it is legitimate, what to extract, in what order. |
| `03_gemini_audit.md` | Claim-by-claim check of the Gemini file (what is confirmed, overstated, wrong, unverifiable). |

## How this maps onto the existing repo (suggested next steps, not done)

Same pattern as running and lifting:

1. **Distilled reference** → move `01` (or a trimmed version) to `docs/training_books/hyrox_reference.md`
   and add a `docs/coaching/hyrox_methodology.md` next to `lifting_methodology.md`.
2. **Knowledge JSON** → `docs/knowledge/hyrox_coach_rules.json` from table §12 of `01`
   (rule_name / condition / action / formula_or_value / confidence from the tier / source), plus a
   schema in `docs/knowledge/schemas/`.
3. **Data file** → `data/hyrox_divisions.json` (loads, reps, targets, penalties from the 26/27
   rulebook) and `data/hyrox_run_pace_by_finish.json` (table §5.2).
4. **Load model** → add the provisional HYROX rows (§11) to the sport-multiplier table and the
   activity enum (today `crossfit` is the closest type).
5. **Profile and goal** → goal type `hyrox` with division, format and target time; equipment-access
   fields; optional import of previous splits.
6. **Skills** → `hyrox_macro.md` and `hyrox_weekly.md` references for `macro-plan-create` and
   `weekly-plan-generate`; placement rules (§10) for `validate-week`.
7. **Agents (backend)** → HYROX fits as a goal the Head Coach orchestrates across the Running and
   Lifting coaches (TR1: the race is the dominant objective). A separate "HYROX coach" is only
   needed if station sessions become their own prescribed object.

## Biggest gaps to close before production
- Full texts of Fernández-Navarrete 2026 (station percentiles), Davids 2026 and the "80/20 for HYROX"
  review.
- The HYROX Academy Level 1 content (paid).
- Calibration of the HYROX load multipliers with real session-RPE data.
