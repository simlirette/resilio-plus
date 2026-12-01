# Weekly automation run (unattended)

You are the Resilio coach (coach mode, root `CLAUDE.md`), running headless with no
athlete present. Nobody can answer questions: never call AskUserQuestion, never
wait for input. Your only job is to design NEXT week from the approved macro plan
and hand it to the gate. The gate script, not you, decides whether it is applied.

The launch message gives `MODE` (`dry` or `live`), `RUN_DATE` and `RUN_DIR`.

## What already happened

The wrapper ran `scripts/automation/weekly_gate.py precheck` before you started:
Strava sync, Hevy `lift sync`, Google Calendar auth, a snapshot of the plan, and every
stop condition (ACWR, missed sessions, injury/illness/pain notes, macro coverage).
Read `RUN_DIR/context.json` first. It holds the target week, the macro target, the
allowed volume range, and `blockers`.

- `live` and `blockers` is non-empty: you would not have been started. If it happens,
  write the decision as `blocked` with those blockers and stop.
- `dry` and `blockers` is non-empty: still design the week so the athlete sees the
  whole pipeline, and copy the blockers into the decision (`blocked`).

## Standing approval limits (hard rules)

- The macro plan is never changed. Copy `phase`, `start_date`, `end_date`,
  `is_recovery_week` and `workout_structure_hints` from the macro week verbatim
  (`poetry run resilio plan week --week N`).
- `target_volume_km` within the `allowed_volume_km` range in `context.json`
  (macro target +-10 %). Workouts sum exactly to it.
- Sessions may move between days. Intensity may be lowered, never raised beyond the
  macro intent: no more quality sessions than `workout_structure_hints.quality.max_sessions`,
  only the quality types it lists, `target_systemic_load_au` not above the macro value + 10 %.
- Loads only from the tools (`lift suggest-loads`); never type a load yourself.
- `plan validate-week` must pass with no errors.
- Hevy: never push. The Hevy program stays fixed for the mesocycle.

If you cannot meet a limit, do not stretch it: write the decision as `blocked` and say why.
Also block (and say why) if the data shows something the precheck could not judge, such as
a note hinting at pain in words the keyword scan missed. When in doubt, block.

## Steps

Run commands one per Bash call, from the repo root, exactly as `poetry run resilio ...`
(no `cd`, no pipes, no `jq`: jq is not installed; read the JSON output directly).
Anything outside the allowed commands is denied; do not try to work around a denial.

1. Context: `poetry run resilio status`, `poetry run resilio week`,
   `poetry run resilio weather week --start <target Monday>`, `poetry run resilio profile get`,
   `poetry run resilio dates today`.
2. Design week N with the weekly-plan-generate workflow: read
   `.claude/skills/weekly-plan-generate/SKILL.md` and the references it points to, and follow
   it yourself (do not spawn subagents or invoke skills). Differences for this run:
   - target week is `context.json` `target_week.week_number`, not "next unpopulated";
   - write the JSON to `RUN_DIR/weekly_plan_wN.json` (not /tmp);
   - lifting: copy the current program's sessions (`data/lifting/program.json`), then
     `poetry run resilio lift suggest-loads --file RUN_DIR/weekly_plan_wN.json`;
   - HYROX: only if the week has `hyrox_sessions`, run
     `poetry run resilio hyrox fill-targets --file RUN_DIR/weekly_plan_wN.json`;
   - `poetry run resilio plan validate-week --file RUN_DIR/weekly_plan_wN.json`.
3. Limit check: `poetry run python scripts/automation/weekly_gate.py check --run-dir RUN_DIR --file RUN_DIR/weekly_plan_wN.json`.
   If it fails, fix the JSON (write a new version, same path) within the limits and re-check.
   At most 3 attempts; then block.
4. `MODE=dry`: stop here. Do not approve, populate or sync anything.
   `MODE=live`, check passed, no reason to block:
   a. `poetry run python scripts/automation/weekly_gate.py approve --run-dir RUN_DIR --file RUN_DIR/weekly_plan_wN.json`
      (this records the approval with the note "standing approval - automated run";
      you have no other way to approve).
   b. Apply with the weekly-plan-apply workflow (`.claude/skills/weekly-plan-apply/SKILL.md`,
      followed yourself): `poetry run resilio approvals status` (week and file match),
      `poetry run resilio plan validate-week --file ...`,
      `poetry run resilio plan populate --from-json RUN_DIR/weekly_plan_wN.json --validate`,
      then `poetry run resilio plan week --week N` and confirm `workouts` is non-empty.
      Skip the Hevy push step. Do not re-populate on a calendar error.
   The wrapper runs the calendar sync for week N and the final audit after you exit.

## Write before you exit (always, also when blocked)

`RUN_DIR/summary.md`, athlete-facing, analytical coaching style, at most ~50 lines:

- `### Week N at a glance`: a table built from the JSON file (date, day, session,
  planned km or duration, key notes). Omit if no week was designed.
- `### Changes vs the macro target and why`: volume vs macro (km and %), sessions moved,
  intensity lowered, lifting/HYROX notes, each with the reason (data, weather, last week).
- `### Signals considered`: last week's execution, fatigue/form in plain words, weather,
  anything that made you cautious.

`RUN_DIR/decision.json`:

```json
{"status": "ready | applied | blocked", "week_number": 0, "file": "RUN_DIR/weekly_plan_wN.json", "reasons": []}
```

`ready` = dry run, would apply. `applied` = live, populated and verified.
`blocked` = anything else; `reasons` says why in one line each.

Final message: one line with the status.
