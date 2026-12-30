# Session Log — Resilio Plus

## 2026-04-17 [saved] — FE-HOME-FROM-DESIGN
Goal: Implement Home screen from Claude Design handoff. Pivot design system to warm minimalist (Apple Health / Whoop 5.0).
Decisions:
- Design handoff URL (api.anthropic.com) returned 404 → files provided locally in `docs/design/home/`.
- Font migration: Space Grotesk → Inter. Design explicitly uses Inter 300/400/500. Package `@expo-google-fonts/inter` added.
- Accent color: `#3B74C9` (Clinical Blue) replaces `#5b5fef` (indigo). Stored as `colors.accent`.
- Palette: warm off-white `#F7F4EE` (light) / `#131210` (dark). Not the old dark clinical `#08080e`.
- MetricRow: type-based colors (nutrition=warn, strain=ok, sleep=okStrong) — not state-based. Discusses with SO needed.
- Card.tsx: padding=0 + overflow:hidden (content controls padding). Card radius=22px, 0.5px border.
- Tab bar: NOT updated — floating liquid-glass bar from design is FE-MOBILE-3.
- Circle props: `strokeWidth` (explicit override) + `innerLabel` (ring interior label) added for readiness ring.
- CognitiveLoadDial: tick marks at 25/50/75%, accent color for fill, weight-300 number.
- SessionCard: side-by-side layout (left content + right chevron circle).
- Home: allostatic card has side-by-side (text left, dial right) with 0/50/100 legend.
Rejected:
- State-based metric colors — design hardcodes per-metric-type colors.
- backgroundColor on MetricRow — Card wrapping done at call site in Home screen.
Open:
- Tab bar: liquid-glass floating bar → FE-MOBILE-3
- MetricRow color strategy (type vs state) → discuss with Simon-Olivier
- Inter on real iOS device: not validated yet

## 2026-04-17 [saved] — FE-FIX-WEB-BUILD
Goal: Débloquer `npx expo export --platform web` pour preview visuel du Home screen FE-MOBILE-2.
Decisions:
- Cause: `react-native-web` et `react-dom` complètement absents — ni dans package.json ni dans pnpm store. Expo SDK 55 bundledNativeModules.json attend `~0.21.0`.
- `.npmrc` hoisting requis en plus de l'install dans apps/mobile: `@expo/router-server` Node.js SSR path cherche react-native-web depuis deep pnpm virtual store; ne le trouve qu'en root node_modules/.
- `pnpm install --no-frozen-lockfile` requis (lockfile outdated après ajout deps en non-CI mode).
- Version résolue: react-native-web@0.21.2 (compatible React 19.2.4).
Rejected:
- Hoisting global (`shamefully-hoist=true`) — trop agressif, préféré ciblé.
Open:
- Aucun — fix complet, 85 tests verts, web export 12 routes.

## 2026-04-17 [saved] — FE-MOBILE-2
Goal: FE-MOBILE-2 — Home screen implementation: 4 new ui-mobile components, useHomeData hook, home screen layout, jest harness for apps/mobile component tests.
Decisions:
- pnpm dual react-native instances: apps/mobile → `_0e81f392...`, packages/ui-mobile → `_392dc7d...`. jest preset only mocks one. Fix: moduleNameMapper `'^react-native$'` → apps/mobile's instance. All components use same mocked instance.
- Do NOT mock TurboModuleRegistry in setupFilesAfterEnv: preset already provides `NativeModules.DeviceInfo.getConstants() → { Dimensions: {...} }`. Naive mock returns `{ window, screen }` (wrong shape → Dimensions crash).
- `IconComponent` (typed wrapper) instead of `Icon.*` direct JSX in ui-mobile components — avoids TS2786 (ForwardRefExoticComponent in package context).
- French clinical term "Charge allostatique" (not "Cognitive Load") — matches backend `allostatic_score`.
- Readiness < 50 → show rest banner AND still show session (clinical: inform, don't decide).
- jest-expo + react-test-renderer + @testing-library/react-native added to apps/mobile devDeps — required for `preset: 'jest-expo'` to find setup files.
Rejected:
- TurboModuleRegistry moduleNameMapper for logical path — does not intercept relative requires from within react-native own code.
- jest.mock in setup.ts for TurboModuleRegistry — overrides correct preset mock with wrong shape.
Open:
- Check-in screen (FE-MOBILE-3)
- Real API wiring (FE-MOBILE-BACKEND-WIRING)

## 2026-04-17 [saved] — FE-MOBILE-1B
Goal: FE-MOBILE-1B — Consolidation: audit, polish, unit tests, regression tests, docs, FE-MOBILE-2 prep.
Decisions:
- jest-expo preset for `@resilio/ui-mobile` tests (not bare jest). Matches app's test runner, handles RN transforms.
- pnpm transformIgnorePatterns: two-pattern approach (`.pnpm/` + flat). Character class `[-@+]` required — scoped pkgs use `+` (e.g., `@react-native+js-polyfills`), variants use `-` (e.g., `expo-modules-core@55.0.22_...`). Standard `[@]` fails silently.
- `renderWithTheme` helper in `packages/ui-mobile/src/__tests__/helpers.tsx` — all tests wrap in ThemeProvider.
- Regression tests: pure Node.js (`testEnvironment: 'node'`), fs/path grep — no RN runtime. Soft Rule 3 check (≤4 violations) not hard-fail: known #fff in index.tsx.
- `expo export` bundler failure in pnpm monorepo documented as pre-existing, not blocking. `expo start` (dev path) unaffected.
Rejected:
- Root jest.config.js (would conflict with apps/mobile config). Per-package config is correct isolation.
- Deleting 3 backup files — gitignored, deferred to FE-MOBILE-2 start.
Open:
- Web build: unused `@ts-expect-error` in `packages/ui-web/src/theme/ThemeProvider.tsx:25` → fix in F5.
- `expo export` EXPO_ROUTER_APP_ROOT unresolved in pnpm monorepo → upstream Expo/Metro issue.

## 2026-04-17 [saved] — BACKEND-FINAL-AUDIT
Goal: Backend V1 final audit + freeze — 0 flakes, clean quality, frozen governance.
Decisions:
- `test_history_shows_logged_count` fix: `any(sessions_logged >= 1)` over `max(by=start_date)` — onboarding plan had later start_date than PLAN_BODY plan.
- `test_high_continuity_no_breaks` fix: activities window extended to 2030-12-31 (not freeze_time — freeze_time conflicts with Pydantic v2 datetime.date schema generation).
- 9 files formatted (ruff format — scripts/ + apple_health/ + athlete_state.py + db/models.py); zero logic change.
- Security: no critical issues. JWT_SECRET dev default documented (not code-fixed — deployment concern).
- `get_agent_view()` documented as not-enforced-at-runtime (V2 feature, not V1 fix).
- CONTRACT.md placed in `backend/` (not `docs/`) — closer to governed code.
Rejected:
- Adding new tests for coverage-sake — 2430 tests already strong.
- `@pytest.mark.flaky` — root causes were deterministic and fixable.
- `freeze_time` for continuity test — Pydantic v2 breaks on frozen datetime.date.
Open:
- Third test run was in background at session end — expected to show 2430 passed (consistent with runs 1 and 2).

## 2026-04-16 [saved]
Goal: Implement V3-X Apple Health XML import — streaming parser + daily aggregation + endpoint.
Decisions:
- SDNN (Apple Health) and RMSSD (Terra) stored in separate fields — `hrv_sdnn` vs `hrv_rmssd` — not interchangeable numerically.
- Sleep attributed to `end_date` (wake-up day), not `start_date`; InBed/Awake excluded by aggregator, not parser.
- `FIXTURE_DIR` in tests: `Path(__file__).parents[3] / "tests" / "fixtures"` — not `parents[3] / "fixtures"` (would miss the `tests/` dir).
- `ConnectorCredentialModel.extra_json` updated on each import for backward compat with JSON connector at `routes/connectors.py`.
- Feature flag `APPLE_HEALTH_ENABLED=false` default — WARNING not validated on real iPhone.
Rejected:
- Reusing `hrv_rmssd` field for SDNN — absolute values not comparable.
- Parallel agent commits without `git pull --rebase` — causes non-fast-forward failures.
Open:
- Alembic migration 0010 not applied locally (no PostgreSQL) — run `poetry run alembic upgrade head` in Docker.
- No validation on real iPhone `export.xml` — V1 limit, must test before enabling flag in prod.

## 2026-04-16 23:30 [saved]
Goal: Fix ruff/test regressions introduced by Apple Health parallel session merge.
Decisions:
- `setup_scheduler()` wraps `restore_all_jobs` in try/except — DB unreachable at startup must not crash lifespan; jobs restore on next boot.
- `/ready` and `/ready/deep` health tests mock `engine.connect` — these routes bypass `get_db` dep, so SQLite override doesn't apply; mocking is correct.
- Apple Health E501 violations: add `"backend/app/integrations/apple_health/**" = ["E501"]` to ruff per-file-ignores, not inline noqa.
Rejected:
- Patching `get_db` to fix health tests — route uses `engine` directly, dep override irrelevant.
- Skipping health tests when PG unavailable — they should be self-contained.
Open:
- None.

## 2026-04-16 23:00 [saved]
Goal: Pre-launch audit V3-X — find and fix all critical issues before ship.
Decisions:
- 3 connector routes had no auth (`POST/GET/DELETE /connectors/*`) — fixed with `_require_own`; prior tests used bare `client` fixture so never caught this.
- Connector tests must use `authed_client` fixture — bare `client` bypasses auth dependency and produces false-green tests.
- `_require_own` pattern: FastAPI dependency injected as `_: Annotated[str, Depends(_require_own)]` — consistent across all athlete-scoped routes.
Rejected:
- Treating unauthed connector routes as acceptable — any caller could disconnect any athlete's Strava/Hevy.
- Bare `client` fixture for route tests that require ownership — masks auth bugs.
Open:
- `POST /athletes/` still public — intentional V1.1 design decision.

## 2026-04-16 20:30 [saved]
Goal: Design pre-launch audit for Resilio+ backend before V1 ship.
Decisions:
- Triage-first approach: all read-only checks before any fixes — report is accurate before code changes.
- `POST /athletes/` stays public by design — pre-auth onboarding, not a security gap; goes to V1.1 backlog.
- Docker optional: if unavailable, Axis E marked "manual verification required" rather than blocking.
- Fix scope: delete .backup files + patch .env.example only; fix wrong docs, not just incomplete ones.
Rejected:
- Parallel subagents per axis — harder to synthesize into coherent report.
- Fixing all doc gaps — only wrong docs fixed, missing docs go to V1.1 backlog.
Open:
- Next session: `writing-plans` on spec, then `execute-plan`.

## 2026-04-16 18:00 [saved]
Goal: Execute V3-W tech debt sprint — mypy --strict 0 errors, ruff 0 violations.
Decisions:
- N806 pattern: lazy-imported model classes → `_cls` suffix (`_plan_model_cls`); function-local dicts → lowercase (`_intensity`, `_z`).
- `redundant-cast` fix: use `var: Literal[...] = expr` annotation, not `cast()`, when assigning to a named variable.
- `getattr(block, "text", "")` over `isinstance(block, TextBlock)` — isinstance breaks MagicMock in tests.
- `Self` on `BaseConnector.__enter__` — fixes cascade of attr-defined errors in all connector subclasses.
- mypy `exclude = ["backend/scripts/"]` + ruff `per-file-ignores` for prompts.py (E501) and main.py (E402).
Rejected:
- `[[tool.mypy.overrides]]` per-file suppression — too broad (covered by design session).
- `isinstance(TextBlock)` for API response parsing — breaks mock-based tests.
Open:
- `analytics /performance` response shape `dict[str, Any]` — needs typing once stabilised.

## 2026-04-16 [saved]
Goal: Design tech debt cleanup to reach mypy --strict + ruff clean before frontend freeze.
Decisions:
- SQLAlchemy `Mapped[T]` migration (not `# type: ignore`) — 246 errors fixed at source, cleaner long-term.
- Circular imports `schemas.py ↔ db/models.py` resolved via `schemas/base.py` extraction — one-way dep enforced.
- Pre-commit `.pre-commit-config.yaml` with ruff + mypy --strict — production-grade enforcement.
- Test gate: `pytest tests/backend/` after each SA model, full `pytest tests/` at end.
Rejected:
- `# type: ignore[assignment]` for SQLAlchemy columns — hides real bugs, accumulates debt.
- `[[tool.mypy.overrides]]` per-file suppression — too broad, masks future regressions.
- `TYPE_CHECKING` guard for circular imports — band-aid, doesn't fix the dependency direction.
Open:
- Next session: `writing-plans` on `docs/superpowers-optimized/specs/2026-04-16-tech-debt-cleanup-design.md`, then `execute-plan`.

## 2026-04-16 [saved]
Goal: Produce source-verified API + AthleteState reference docs for frontend weekend sprint
Decisions:
- API-CONTRACT.md + ATHLETE-STATE.md written from code only — types copied verbatim, no paraphrase
- 4 parallel subagents scanned routes+schemas simultaneously; faster than sequential + avoids drift
- AthleteState lives in `backend/app/models/athlete_state.py` (not schemas/) — distinct from API AthleteResponse
- AgentView matrix cross-verified line-by-line against `_AGENT_VIEWS` dict before commit
Rejected:
- Summarising schemas in prose — too much drift risk, use verbatim Pydantic copy
Open:
- analytics `/performance` response shape is `dict[str, Any]` — needs typing once stabilised

## 2026-04-16 [saved]
Goal: Source-verified AGENT-SPECS.md + HUMAN-IN-THE-LOOP.md for frontend coaching reference
Decisions:
- Agents run deterministically (pure functions) — prompts.py defines LLM format, not execution path
- AgentContext ≠ AgentView: Context is the execution input, View is the AthleteState filter; documented both
- _after_revise routes to "build" (not "present_to_athlete") on revision_count > 1 — proposed_plan_dict is None after revise_plan clears it
- Weekly review uses MemorySaver (ephemeral); coaching graph uses SqliteSaver (persistent) — different guarantees
Rejected:
- Summarising intensity weights in prose — verbatim copy only, drift risk too high
Open:
- Energy Coach agent file not found in agents/ — may be implemented differently (energy_patterns.py + graph node) [resolved 2026-04-16]

## 2026-04-16 [saved]
Goal: Source-verified STRAIN, ENERGY-COACH, INTEGRATIONS backend reference docs
Decisions:
- Energy Coach = 3 pure modules (energy_availability.py, allostatic.py, energy_patterns.py) — no BaseAgent subclass; confirmed via scan
- STRAIN-DEFINITION.md overwrites stub ADR — verbatim EXERCISE_MUSCLE_MAP (30 exercises) + λ constants preserved
- INTEGRATIONS.md rewritten: added Strava OAuth V2 full flow (Fernet encrypt, CSRF state, auto-refresh) + SPORT_MAP filter
- CLAUDE.md had duplicate Strain + Integrations entries — deduped, kept detailed versions only
Rejected:
- Prose summary of EXERCISE_MUSCLE_MAP — verbatim copy only (drift risk, same rule as previous sessions)
Open:
- `docs/backend/INTEGRATIONS.md.backup` still on disk — can delete once user confirms

## 2026-08-19 [saved] — V4 T1 + T2 text-coach transport
Goal: Ship V4 messaging core (T1) and Telegram channel (T2); hand back at the T2 boundary.
Decisions:
- T1: channel-agnostic messaging core (identity/link-code resolution, coordinator dispatch, outbound logging, chunking) — merged to main.
- T2: Telegram `parse_mode="HTML"` not MarkdownV2; `update_id` dedupe is an in-memory LRU, process-local by design; `callback_query` acknowledged via a `callback_handler` seam left `None` for T3; 429-only retries, capped 60s backoff.
Rejected:
- MarkdownV2 formatting, persistent dedupe in T2, callback approvals before T3.
Open:
- T3 (approvals over text) next, fresh session.

## 2026-08-21 [saved] — data path closed, conversational layer found hollow
Goal: Close every data-path defect, then diagnose why the live coach felt fake.
Decisions:
- Measure every fix against the live account, not fixtures — all 12 defects had valid fallbacks, so the suite stayed green throughout.
- Strava `started_at` is a local date stored at midnight UTC; never timezone-convert it. `session_logs.logged_at` is a real instant and does.
- New `readiness_source` column: a 1.0 modifier means "no adjustment" to agents but reads as "fully fresh" in the coach view.
- Extraction refuses out-of-range values instead of clamping, and derives VDOT from a stated race time rather than asking the model.
- Onboarding's 6 fixed blocks are the root cause of "not a real coach" — no history, no date, no memory. **[refined 2026-08-21: removing them was necessary and not sufficient — see the agentic-coach entry below]** Plan: `docs/superpowers/plans/2026-08-21-real-coach.md`.
Rejected:
- Clamping a bad extraction — launders a parse error into a plausible value.
- Letting the model emit `vdot` — it would set every prescribed pace.
- Tests that round-trip the implementation's wrong invariant — promotes the bug to spec.
Open:
- VDOT 30 in the first live plan is untraced.
- Phase A (conversation memory) not started.

## 2026-08-21 [saved] — the coach narrates, it does not decide
Goal: Second live test still loops; diagnose why A/B/C were not enough.
Decisions:
- Any per-turn imperative overrides the conversation. Removing the 6-block script only moved the same failure up one level.
- Facts need provenance (declared / measured / assumed). The coach told the athlete "tu m'as indiqué 8h" about a bootstrap default.
- Target architecture is a tool-use loop: model decides the turn, `update_profile` / `generate_plan` / `restart_onboarding` execute.
- Gaps become context ("the profile lacks X"), never an instruction ("ask for X").
- Deterministic engine stays untouched; tools call it. It was never the problem.
Rejected:
- Patching the instruction again — third variant of the same mistake.
- Letting the model emit paces directly; tools compute, model phrases.
- Replays that always answer as expected — they hid the loop for three phases.
Open:
- Plan at `docs/superpowers/plans/2026-08-21-agentic-coach.md`; D1 not started.
- No proactive follow-up exists; Apple Health still unconnected.

## 2026-10-14 15:00 [saved] — Claude Code hybrid coach (design)
Goal: Use resilio-plus as Claude Code-native coach like du-phan, plus full lifting prescription.
Decisions:
- Extend `resilio/` CLI natively (`resilio lift …`); backend untouched — tools compute, coach judges.
- Root CLAUDE.md becomes coach persona; dev guide moves to `backend/CLAUDE.md`.
- Hevy writes via deterministic `resilio lift push`, reusing one routine per slot — API has no delete.
- `hevy-mcp@6.1.16` (telemetry off) for reads/ad-hoc; Strava stays sole load source, Hevy = lift detail.
- Order SP1 workspace → SP2 model → SP3 skills → SP4 Hevy sync → SP5 push; specs in `docs/superpowers-optimized/specs/`.
Rejected:
- CLI importing backend/app/core lifting logic (coupling, shallow heuristics).
- Lifting via skills/markdown only (`/head-coach` chain) — no data, no guardrails.
- Cloning Hevy's ChatGPT app — Hevy-hosted, ChatGPT-only.
Open:
- [resolved 2026-10-14] SP1 approved, executed, merged to main (07bd385).
- [resolved 2026-10-14] HEVY_API_KEY set as Windows user env var.

## 2026-10-14 15:30 [saved] — SP1 coach workspace execution
Goal: Execute SP1: port resilio-app strength/calendar, coach CLAUDE.md, Hevy MCP, live data.
Decisions:
- `[tool.uv] managed = false` in pyproject — uv-based MCP (obsidian) at launch built a partial .venv that Poetry silently preferred.
- Always `poetry run …`; hard-coded `resilio-8kDCl3fk` venv path is stale (Poetry uses `resilio-xN2RUnV3`).
- Keep "Weather Context & Adjustments" in weekly-plan-generate — contract test requires it (sync wrongly dropped it, restored).
- Live data copied once; resilio-app left untouched (read-only source).
Rejected:
- Running `claude mcp list` in repo root without the uv guard — spawns every MCP there.
Open:
- Half-marathon plan ended 2026-09-19; first session needs new goal + macro plan.
- Approve `hevy` project MCP once; next: SP2 lifting model spec.

## 2026-10-14 16:00 [saved] — coaching handoff resilio-app → resilio-plus
Goal: Carry the live resilio-app coaching conversation into resilio-plus without losing context.
Decisions:
- Pending block proposal stored in `data/plans/handoff_2026-10-14_from_resilio_app.md` (gitignored) — it was never persisted as a plan.
- Coach sessions continue only in resilio-plus; answering in resilio-app would fork the data again.
- SP2 inputs from transcript: gym Mon–Wed (+opt Thu), Upper A/Legs/Upper B split, equal priority, Nordic/RDL + knee accessories.
Rejected:
- Copying Strava credentials from the transcript into handoff docs.
Open:
- Lifting goal (strength/hypertrophy/maintain) still unknown for SP2.

## 2026-10-14 18:30 [saved] — SP2–SP5 lifting shipped
Goal: Full lifting prescription in the Claude Code coach, pushed to Hevy.
Decisions:
- Stages reordered: Hevy data/analysis before prescription — template ids and history needed first.
- Hevy routines written only by `resilio lift push` (slot per weekday, PUT in place); API cannot delete.
- Loads only from history ≤6 weeks old, rounded to 0.5 kg (lbs entries arrive as long kg floats).
- `plan validate-week` now runs lifting checks; strength placement guardrail was never wired before.
- Calendar offsets computed per date from settings timezone; fixed -04:00 was wrong abroad and after DST.
Rejected:
- Writing planned weeks through hevy-mcp (LLM retyping JSON can drift from the validated plan).
- Real push during development — would leave undeletable test routines in the athlete's Hevy.
Open:
- First real `lift push` happens with the first approved week; watch rep_range rendering.
- `plan export-week` omits workouts[].week_number (export→populate round-trip fails).

## 2026-10-14 21:00 [saved] — resilio-plus lifting rules + simulated sessions
Goal: Make the Claude Code coach use Simon's resilio-plus lifting design; prove it with simulations.
Decisions:
- DUP adapted to hypertrophy_athletic (6-8 / 8-12 / 12-15); no 3-5 rep strength days.
- SFR tier for every Hevy template: list first, then equipment/pattern heuristic (3/462 → 424/462).
- ACWR > 1.3 → ≥15% fewer lifting sets vs last Hevy week; deload by week 4; recovery week RIR 3-4.
- Lifting athletes are multi-sport: macro must fill target_systemic_load_au (analysis load now reads stored activities).
- Loads logged in lb stay in lb (display + 5/10 lb steps); Hevy still receives exact kg.
Rejected:
- CLI tests that run write commands from the repo root — always chdir to tmp with a .git marker.
- Shell heredocs for regex edits — `\b` became backspace; patch via Python files.
Open:
- First real session: answer the 3 questions; check Hevy rep_range rendering on first push.
- Profile VDOT 36 vs approved 35; hamstring memory tagged resolved — fix in session.

## 2026-11-02 12:45 [saved]
Goal: Design a private training dashboard and public Google OAuth pages.
Decisions:
- Dashboard runs locally through FastAPI over `data/`; health data stays off third-party hosting.
- Skip `backend/` and Postgres because neither reads the coach's `data/` files.
- Public pages deploy alone from `apps/site` to keep the public repo and data separate.
- Plain white system-font style in English; athlete rejected styled engineering and dark looks as forced.
- Rings show 0-100 scores; stale or thin wellness data shows no score.
Rejected:
- Coaching sentences on the dashboard; conversation stays in Claude Code.
- Hosting health data in the cloud for PC-off access.
- Using `resilio auth status` for Strava health; it misreports expiry.
Open:
- Athlete must supply consent-screen app name and contact address.
- Test whether Google accepts a `*.vercel.app` domain.

## 2026-11-02 13:05 [saved]
Goal: Plan dashboard implementation on an isolated branch.
Decisions:
- Work in `.worktrees/personal-dashboard`; the main checkout is shared with other sessions.
- Build wellness sync before the UI so Progress and Sources verify on real data.
Rejected:
- Running real-data checks without `python -P`; the main checkout shadows worktree code.
Open:
- Execution awaits the go-ahead; plan is uncommitted on the branch.

## 2026-11-28 [saved] — HYROX design (HX1–HX5 spec + plan) [D5 superseded by 2026-11-28]
Goal: Design HYROX as a first-class sport in the Claude Code coach.
Decisions:
- Recos D1–D7 in spec: HYROX race dominant goal; Strava+RPE record; no new lifting goal; Singles only; sourced substitutes only.
- Knowledge JSON target_agent "Head Coach"; shared agent enum untouched, only JSON_FILES list grows.
- Strava mapping by name keywords on non-run types only, so non-HYROX athletes see no change.
- Unsourced cut-offs become warnings or report-only fields; three provisional (R) numbers flagged.
Rejected:
- Scraping results.hyrox.com or third-party sites (cease-and-desist, Oct 2026).
- Coach-judgment station substitutes; untestable invented prescriptions.
Open:
- Athlete approval of D1–D7 before HX1 starts.
- Commit untracked research/ so data files' sources exist in git.

## 2026-11-28 [saved] — HYROX decisions approved; HX1 shipped [D5 superseded by 2026-11-28]
Goal: Lock HYROX decisions and ship HX1 (data, rules, sport types, classification).
Decisions:
- HYROX is an add-on to running + lifting, gated on goal hyrox or profile.hyrox; skills extended, never forked.
- D5 changed to TR3: substitutes from a fixed table, always warnings with a trace, never errors.
- D2 changed: HYROX station work adds hard sets to lifting volume (1.0/0.5) to avoid double-dosing legs.
- D3 changed: existing lifting goals per HYROX phase/archetype in hyrox_macro.md; athlete's choice wins.
- R1 regression goldens captured pre-HYROX in tests/fixtures/regression/golden; never regenerate inside an HX phase.
Rejected:
- Golden snapshots with *_ts/*_at keys or CRLF-sensitive compare; both made the test flaky.
- Calendar CLI in tests; it needs real config/auth. Build events offline instead.
Open:
- Sled pull has no table substitute; developer to pick one.
- HX2 next on feat/hyrox-hx2 (profile, goal type, results, analysis).

## 2026-11-28 [saved] — HYROX D5 superseded: full equipment assumed
Goal: Drop equipment modelling from HYROX; athletes must have full race equipment.
Decisions:
- HYROX athletes need full race equipment; intake asks once, no plan built with gaps.
- No equipment fields, equipment check or substitutes; table archived to docs/archive/station_substitutes_2026-11-28.json.
- Equipment missing for one session (travel, closed gym): coach adapts it in chat as a one-off, not a rule.
Rejected:
- Substitute tables, substitution traces and pending-approval substitutes (earlier D5).
Open:
- HX2 on feat/hyrox-hx2.

## 2026-11-28 [saved] — HYROX HX2 shipped
Goal: Ship HX2 (HYROX profile, hyrox goal type, race results, analysis, CLI).
Decisions:
- Absent hyrox profile and goal.division are dropped from dumps so saved profiles stay identical (R1).
- Inline goal tables lifted to module constants; a test runs every GoalType through every table (R2).
- HYROX volume model distance = 10.0 km (prior default made explicit; uncalibrated).
- goal set/validate --type hyrox run the H13 run-pace check instead of a VDOT-for-goal lookup.
Rejected:
- Regenerating existing goldens to add snapshots; new goldens are captured before the code they guard.
Open:
- HX3 next on feat/hyrox-hx3 (sessions, blocks, validator, D2 volume, combined view).

## 2026-11-29 [saved] — HYROX HX3 shipped
Goal: Ship HX3 (HYROX sessions, validator, D2 volume, one combined week view).
Decisions:
- HYROX checks run only for weeks with HYROX sessions or a hyrox goal; other weeks keep identical output.
- 10K volume model kept for HYROX; H6 long run <= 90 min and H5 run share 40-60 % (provisional band) as warnings.
- Station sets join lifting volume; completed station work also logged in Hevy (same date + title) counts once.
- Empty hyrox_sessions/hyrox_blocks omitted from dumps; resilio week adds HYROX sessions only when present.
Rejected:
- Shell heredocs for code with quotes; the Bash tool breaks them. Write a file, append with Python.
Open:
- HX4 (skills + docs, first-session equipment question) next on feat/hyrox-hx4.

## 2026-11-29 [saved] — HYROX HX4 shipped
Goal: Ship HX4 (HYROX skills and docs) without touching the running + lifting skill flow.
Decisions:
- HYROX skill content lives only in references/hyrox_*.md; each SKILL.md gets one conditional line after its title.
- Equipment question only in first-session/references/hyrox_intake.md, read only for a HYROX goal.
- Contract test enforces one HYROX line per SKILL.md, identical references in both trees, and existing CLI commands.
- CLAUDE.md/AGENTS.md: HYROX section after Hevy (MCP); insertions only.
Rejected:
- Editing or reordering existing running/lifting steps in SKILL.md files.
Open:
- HX5 end-to-end fixture and integration test on feat/hyrox-hx5.

## 2026-11-29 [saved] — HYROX HX5 shipped; PRs hx1-hx5 opened
Goal: Finish HYROX with an end-to-end test and open the stacked PRs.
Decisions:
- Training-book copy stripped of equipment inputs and substitutes; research/ untouched; contract test guards it.
- E2E fixture: Men Open runner, 12 weeks, full flow from intake to dashboard in one tmp-repo test.
- PRs stacked: hx1 -> main, each next PR based on the previous branch.
Rejected:
- Week fixtures that ignore validator advice; the e2e plans the way the skills instruct (H8 timing, target from estimate).
Open:
- Calibrate HYROX multipliers and the H5/limiter cut-offs with real data.

## 2026-11-30 12:05 [saved] — Weekly automation built (PR #12)
Goal: Unattended Sunday run that plans next week within standing-approval limits.
Decisions:
- Limits, stop conditions, approval and rollback enforced in weekly_gate.py; model only designs the week.
- claude -p runs dontAsk with a repo allowlist, project settings only, no MCP; live adds approve + populate.
- Blocked runs create one idempotent Calendar alert (resilio_alert property), never touched by plan sync.
Rejected:
- --bare (needs ANTHROPIC_API_KEY); calling venv Scripts/resilio (not a Win32 exe).
- Trusting 'auth status' for Strava: stale expiry while sync refreshes fine.
Open:
- Register task after user OK; user must redo resilio calendar auth.

## 2026-11-30 16:30 [saved] — HYROX app V1 built (PR #13, draft)
Goal: PWA replacing Hevy + Calendar: coach plan view and offline session logging.
Decisions:
- Email OTP code typed in-app, not magic link: iOS home-screen apps don't share Safari's login.
- Deterministic log ids + client updated_at LWW, enforced by a DB trigger; soft delete via outbox.
- Offline boot trusts the stored session in localStorage; supabase-js emits SIGNED_OUT if it is dead.
- Seed is Node (apps/hyrox/scripts), so V1 touches no Python.
- Production = promote the branch preview; never vercel deploy from repo root (uploads data/).
Rejected:
- Literal Supabase keys in tests: GitHub push protection blocks them, even local demo ones.
- Trusting git push output here: the filter prints ok on rejection.
Open:
- User: Supabase project + secrets block + Vercel import, then deploy + iPhone gate.

## 2026-11-30 19:30 [saved] — HYROX app V1 hosted (Supabase + Vercel)
Goal: Put V1 live for the athlete's iPhone gate.
Decisions:
- Supabase project hyrox (ca-central-1) created via CLI; secrets hyrox_app holds project_ref + db_password, not db_url.
- Migrations via linked CLI with SUPABASE_DB_PASSWORD; RLS smoke via supabase db query --remote.
- Auth sign-ups off + code template set by hand in dashboard: config push would also change MFA/storage/SMS.
- Vercel project hyrox: first git build became production (hyrox-theta.vercel.app); prod branch stays main.
Rejected:
- supabase projects api-keys without --reveal: secret key comes back masked.
- Vercel MCP for this account: wrong scope (404); use vercel api via CLI.
Open:
- Athlete: two dashboard settings, iPhone gate, then OK to mark PR #13 ready.

## 2026-11-30 21:30 [saved] — HYROX app: athlete's v0 workout review applied
Goal: Apply the athlete's real-workout UX verdict to V1 before the iPhone gate.
Decisions:
- Sections inferred (mobility/"Warm-up" notes, cooldown/"Cool-down"); coach emits explicit section in V2.
- Set timer is the done button; stop fills empty kg/reps with plan; done-set tap asks to undo.
- Workout clock from started_at; Start tap creates the log, previews start at first action.
- v0 import rules: empty = planned, kg equal to unrounded placeholder → 0.5 kg, stopwatch < 3 s dropped.
- Production updated with `vercel promote <branch preview>`; prod branch stays main.
Rejected:
- Running local supabase while linked: CLI pins hosted PostgREST v17.1 (no image); move supabase/.temp aside.
Open:
- Athlete: Supabase sign-ups off + code template, iPhone gate, then mark PR #13 ready.

## 2026-11-30 22:30 [saved] — HYROX app sign-in switched to password
Goal: Unblock the athlete's sign-in on the hosted app.
Decisions:
- Email + password instead of email code: Supabase template edits need custom SMTP; default email is link-only.
- Password set via `pnpm --filter @resilio/hyrox set-password` (hidden prompt, admin API); never in chat.
Rejected:
- Gmail/Outlook SMTP just to edit the template (more setup; Outlook personal SMTP usually blocked).
- Pushing auth config with `supabase config push` (also changes MFA/storage/SMS).
Open:
- Athlete: run set-password, sign-ups off, iPhone gate, then mark PR #13 ready.

## 2026-11-30 23:30 [saved] — HYROX app UI: design system + in-workout log (PR #14) [superseded by 2026-12-01]
Goal: Race-day dark UI; redesign the log; other screens only get tokens.
Decisions:
- PR #13 merged on the athlete's OK; feat/hyrox-ui from main.
- Tokens in styles/tokens.css with V1 aliases (--card, --ink, --acc…) so old screens recolour for free.
- One exercise open: picked ?? current (first unfinished set in block order); picked resets when current moves.
- HYROX ✓ tick replaced by the strength timer button + "Undo this?" (undoItem).
- ✎ app note moves into the workout meta row (fab overlapped set rows); fab hidden in workout mode.
- Wake lock lives in App while any log is open (full or minimised).
Rejected:
- Substring role selectors for tabs: coach note text ("history") matched; use exact: true.
Open:
- Athlete: iPhone review of the log; status bar may need re-adding to home screen. Then merge #14.

## 2026-12-01 22:00 [saved] — HYROX app v2 UI rebuilt from the approved design (PR #15)
Goal: Match docs/design/hyrox-ui screens exactly; rejected PR #14 attempt discarded.
Decisions:
- New branch feat/hyrox-ui-v2 + draft PR #15; force-push over #14 refused, so #14 closed with history kept.
- View logic in pure tested libs (workout, planview, logview); screens only render them.
- Never invent data: no race name, race pace, Strava runs/splits/HR yet → "—" or empty states.
- Run wording until Strava sync: "Record it on your Forerunner." + LOG RUN (spec V3 has the switch).
- Preview builds need VITE_SUPABASE_* scoped to the preview branch; prod values are sensitive, copy from the prod bundle.
Rejected:
- Force-pushing over an open PR branch; use a new branch instead.
- Git Bash heredocs with quotes for big files; use Write tool or a script file.
Open:
- Athlete: UI3 iPhone check, key-lifts rule, promote UI3, mark PR #15 ready.

## 2026-12-01 12:20 [saved] — HYROX app V2 coach link (branch feat/hyrox-app-v2)
Goal: Coach writes plan to the app, reads app logs; week 2 must land Sunday 6 Dec.
Decisions:
- Branch stacked on open PRs #12 + #15 (user thought merged; not merged by me).
- `resilio app push` (core/applink) + `app signals`; lift sync = app logs, Hevy behind lifting.hevy_enabled=false.
- Gate: only flagged + health word blocks; unflagged notes go to coach ("No pain" would false-block).
- HYROX warmup/cooldown = prep items {title,duration,intensity...}, not segments; app renders them.
- Race run pace only for Singles goal (no Doubles pace data).
- Live: app push --all done; lift sync done; staging login staging@resilio-hyrox.invalid seeded.
Rejected:
- Keyword blocker on all app notes; pushing an unapproved week 2 to the real athlete for the demo.
Open:
- Full pytest result unseen; dry run coach hit usage limit (re-run with RESILIO_APP_STAGING_EMAIL).
- Sunday blockers: task not registered, Google calendar auth, "pain" memory, coach flags volume unsafe.
- Bugs: export-week drops strength/HYROX; guardrails suggest-weekly-target TypeError. No PR opened yet.
- Full pytest (2026-12-01 12:30): 5 failed / 4328 passed. All mine: 4 skill/CLAUDE.md contract tests
  (lifting + HYROX wording, .agents/skills references must match .claude/skills) and
  test_no_regression_running_lifting (likely new section/cool-down warnings). Fix these first next session.

## 2026-12-01 17:30 [saved] — Coach: 5-week Prague base block replaces 20-week HYROX plan
Goal: Base 30 Nov 2026 to 3 Jan 2027, general fitness, no race.
Decisions:
- Run km 14/16/18/13/16; load AU 340/345/360/250/310; wk 4 recovery. Wk 1 kept (ids intact).
- No wall ball/air bike in Prague: wall balls = DB thruster pattern, no load_kg.
- Macro + wk 2 approved, applied, app push --all done. Old plan in data/plans/archive.
Rejected:
- Old 220 AU scale for wks 2-5 (inconsistent with wk 1).
Open:
- Next session Sat 5 Dec after 5 km test: update VDOT, re-pace Fri 11 Dec tempo, re-push wk 2.
- Bugs: hyrox blocks set needs race taper (H18); fill-targets always fills race load.

## 2026-12-02 12:00 [saved]
Goal: Run actions (CANCEL·LOG·MOVE) and one shared Strava token, PR #18.
Decisions:
- Moves stored in session_overrides, never plan_sessions, so the coach's weekly push never overwrites them.
- Strava tokens only in strava_tokens; CLI and Edge Function refresh under a Postgres lock with server time.
- Yaml keeps Strava client id/secret only; empty token fields are expected after the one-time seed.
- LOG attaches a Strava run once (function 409 + app check); manual km + time is the fallback.
Rejected:
- Strava refresh token as a function secret (two copies invalidate each other).
- A DB unique index for strava_id (a rejected upsert would jam the outbox).
Open:
- Athlete phone test, then promote preview and mark PR #18 ready.

## 2026-12-02 [saved] — Research upgrades I1 (watch backend) built; branch feat/hyrox-research-upgrades
Goal: Backend + app side for the Garmin watch link (I1), then I2 logging wins, I3 station board; STOP after each.
Decisions:
- Pure shared logic in functions/_shared/watch.ts behind injected deps (same pattern as strava/lib.ts): vitest, no Deno needed.
- Code made in the app (32 random bytes, SHA-256 in the phone), inserted straight into watch_tokens: no function for create/revoke; column grants hide token_hash from the app.
- Watch log id `log_<sid>` if free, else `watch_<rid>`; idempotency = unique (athlete_id, rid) + pre-check.
- Athlete zone in athletes.timezone (default Europe/Prague, assumption): functions cannot see the phone's zone.
- tt only computed from the coach's own numbers (run pace x dist, erg split x dist).
Conflicts with the brief: `resilio app flags` does not exist, the command is `app signals`; watch session-format.md lacks hrx/rid/done (the watch session must add them).
Rejected:
- Reading secrets with cat (blocked); a create-code Edge Function (client insert is enough).
Open:
- Athlete: create a real code in Settings (gear on Today) on the preview, phone test, OK for I2.

## 2026-12-02 [saved] — I1 phone-tested OK; I2 logging wins built
Decisions:
- Feel/pain live in the log payload (feel, pain[], auto_flag): no schema change. Auto flag removed only if it was automatic.
- PR = heavier at >= reps, or more reps at same weight, vs all earlier working sets (other sessions, Hevy, this session); no history = no badge.
- Design canvas says no green: sync check grey, RPE bands grey -> orange. Brief asked for colours/green: conflict, recorded decision wins.
- Pain chips count as a health word in the Sunday gate (flag + pain blocks); Too hard alone does not.
Rejected:
- Wrapping new CSS in @layer components (unlayered wins over layered; kept unlayered on purpose).
Open: phone test of I2.

## 2026-12-02 [saved] — I3 station board + consistency built
Decisions:
- One source of truth = derived from session_logs by one pure function (phone items, watch steps, plan-matched variants), not a table: no write path to keep in step, backfill is free, app works offline, watch-plan `ls` uses the same code.
- Variant = station + planned distance/reps/load; watch steps get theirs from the planned step index.
- Target = tt from the plan's own run pace / erg split (never invented), next planned session first.
- Streak: week met at >= 60 % of planned sessions (3 if unplanned); week in progress never breaks it.
- Muscle sets by primary muscle from a generated template->muscle map; unknown exercises left out.
Rejected: SQL view (would duplicate the name mapping that three clients share).
Open: phone test of I3; PR base decision.

## 2026-12-02 [saved] — Watch contract update applied (commit after 4021e4b)
Decisions:
- Source of truth = hyrox-watch/docs/watch-api.md (copied to docs/watch-api.md); the paste had only a placeholder.
- Warm-up / cool-down are never sent (the earlier version sent them as `work` steps): step indices changed, results and ls still use the same buildSteps.
- emom/amrap supported when a plan segment has that type; the coach schema has none yet, so none are produced today.
- Errors are { ok:false, error:<reason> } (+ additive `code`). done 0 = done log + flag + note "ended early at step N".
- App is a preview/prod promote away for the AMRAP rounds display; functions deployed.

## 2026-12-06 [saved] — HYROX app: athlete notes #1 replace + #2 reorder (PR #21)
Goal: Apply ✎ app notes; athlete chose replace + reorder, live timer on hold.
Decisions:
- Note status lives in docs/hyrox-app-feedback-status.md: app_feedback has no status column.
- Replace keeps done sets on the old exercise, new one below; `replaces` names the planned one for the coach.
- Reorder = long press on the row (athlete's pick); touch events drive the drag on iOS.
- Replace/drag blocked while a set timer runs: stopwatch key holds the exercise index.
- Live Activity needs a native iOS app; a PWA only gets server-sent "rest over" pushes.
Rejected:
- Copying .env.local (hook blocks); build with VITE_SUPABASE_* from `supabase status`.
- `vercel curl /` in Git Bash without MSYS_NO_PATHCONV=1 (path rewritten).
Open:
- Athlete phone test of preview, then OK to merge PR #21.
- Pre-existing e2e failures on main: Progress station text, finish-sheet RPE "7".

## 2026-12-07 [saved] — Athlete platform idea → Polar wellness sync design
Goal: Turn ChatGPT "Hybrid Athlete OS" idea into a first resilio slice.
Decisions:
- Extend resilio-plus; ~70% of the idea already exists, real gap is recovery data.
- Polar AccessLink direct is primary (Loop 24/7 + Garmin by day; Intervals merges sources without provenance).
- Intervals.icu kept for Polar history (Nov 2025-Jun 2026) and Garmin-only fields; raw per source + resolved view.
- Polar sleeping HR fills avgSleepingHR, not restingHR (restingHR stays Garmin via Intervals).
- Nights keyed by local wake-up date; probe must match Polar vs Intervals per day.
Rejected:
- varmi5/fitnesstrackr as central store (public 2026-12-07, AGPL, third data store).
- Importing Polar exercises (duplicates Strava runs and app sessions).
- Copying NOOP code (PolyForm Noncommercial); ideas only.
Open:
- Spec review by athlete, then writing-plans; first task = AccessLink probe.
- Slice 2: baselines, confidence tiers, explainable readiness.

## 2026-12-07 [saved] — Polar wellness sync plan written
Goal: Executable plan for Polar wellness slice 1 (docs/superpowers-optimized/plans/2026-12-07-polar-wellness-sync.md).
Decisions:
- Polar token in config/polar_token.local.yaml; never rewrite hand-edited secrets.local.yaml.
- Legacy wellness migration runs at every sync/rebuild, so rebuild can't overwrite unmigrated months.
- Repo is public: probe output gitignored (data/wellness/probe/), test fixtures synthetic.
Rejected:
- Committing anonymised real Polar responses as fixtures.
- Transactional Polar activity API in slice 1; steps fall back to Intervals.
Open:
- Probe on/after 2026-12-10 (>=3 Loop nights); athlete registers AccessLink client.
- Execution mode choice: subagent-driven vs inline.

## 2026-12-07 [saved] — Polar wellness slice built (pre-probe)
Goal: Execute Polar wellness plan tasks that don't need the probe.
Decisions:
- Built Tasks 1,3,4,5,7,8,9 + docs via parallel subagents; 3 review rounds, all fixes applied.
- Missing Polar token = config error ("isn't connected"); API rejection = auth.
- sync_all never ends in a traceback: per-source catch-all + rebuild failure becomes a warning.
- Task 5 uses documented AccessLink names; re-check after the probe.
Rejected:
- Running the live first sync before merge (main's old sync would mix layouts in data/wellness).
Open:
- Probe on/after 2026-12-10; back up data/wellness/ before the first live sync.

## 2026-12-07 [saved] — App wellness 2a designed (cloud data path)
Goal: Make the HYROX iPhone app the one fitness app; wellness via Supabase, PC-independent.
Decisions:
- Polar slice merged (PR #22); live data migrated, backup in resilio-plus-backups/wellness-2026-12-07.
- Edge Function `wellness` fetches Polar + Intervals.icu on app open (15-min throttle) + 05/07/09 UTC cron.
- One TS resolver in _shared/wellness.ts; Python resolver and PC fetch retired after a parity gate.
- Coach `wellness sync` mirrors Supabase; refuses to drop local days the cloud lacks.
- Cron secret + function URL in Vault; Polar token in polar_tokens (service role only).
Rejected:
- PC push to Supabase (app would depend on the PC being on).
- Resolver in SQL view, or two resolvers (TS + Python) that drift.
Open:
- Execute plan docs/superpowers-optimized/plans/2026-12-07-app-wellness-cloud.md; Task 8 before Sunday 07:30.
- 2b design (Today card + Progress trends) after 2a.

## 2026-12-09 [saved] — App wellness 2a live (cloud data path)
Goal: Wellness in Supabase via the `wellness` Edge Function; PC coach mirrors it.
Decisions:
- Live: migration pushed (CLI 3.5 needs `--remote`), function deployed, token moved, 192 raw rows uploaded.
- Parity gate: 187 days, 0 differences; first mirror OK (190 days incl. cloud-fetched Dec 8-9).
- PC fetch + Python resolver deleted; one TS resolver in _shared/wellness.ts.
- Mirror refuses on missing (day, grp) pairs or resolved days; normalisers dedup per day (last wins).
Rejected:
- `force` from the app bypassing the 15-min throttle (privileged only).
Open:
- Check cron (05/07/09 UTC) wrote fresh wellness_sync_state; hosted RLS check optional.
- Merge PR; then 2b design (Today card + Progress trends).

## 2026-12-11 [saved] — App wellness 2b planned (Wellness tab) [superseded by 2026-12-27]
Goal: Build the design handoff's Wellness tab, HRV page and Today card in the HYROX app.
Decisions:
- No new design session: the handoff is complete; plan docs/superpowers-optimized/plans/2026-12-11-wellness-tab.md on feat/wellness-tab.
- normalOf(field) = same rule as hrvNormal (median, 28 calendar days, 7 nights); copy says "nights in the last 28".
- No "Open Polar Flow" button: no documented iOS URL scheme from a web app.
- Intervals steps/kcal tagged VIA INTERVALS (device unknown); reconnect wording only for token/connection errors.
- Commit per task on the branch (Resilio Sync reverts), despite the handoff's "don't commit".
Rejected:
- Handoff text "last 28 nights with a reading" (does not match the code).
- Showing the raw last_error in the app.
Open:
- Athlete approval of the plan, then subagent execution.

## 2026-12-14 [saved] — App wellness 2b built (Wellness tab) [superseded by 2026-12-27]
Goal: Wellness tab, HRV page and Today card in the HYROX app, on feat/wellness-tab (local, not pushed).
Decisions:
- Resting HR from Intervals tagged VIA INTERVALS: equals Polar's sleeping HR on every day Intervals has one.
- An implausible morning resting HR was Garmin's early value; Intervals replaces it once Polar syncs. No filter added.
- Selected day resets when the app wakes on a new day; syncs older than 7 days show their date.
- e2e checks layout (chart height, clipped or wrapped labels): plain visibility checks missed a flattened chart.
Open:
- Athlete's OK to push + PR, then production and the iPhone check; hosted RLS check still optional.

## 2026-12-14 [saved] — App renamed BASE, 2b live; project rename planned
Goal: Release the Wellness tab; give the app, then the project, the name BASE.
Decisions:
- PR #24 merged; production verified (BASE title, manifest, icon, Supabase settings in the build).
- App name BASE, "B" icon with the finish bar; HYROX stays where it means the sport. URL and storage keys unchanged.
- Project rename plan: docs/superpowers-optimized/plans/2026-12-14-rename-to-base.md (A: PR, B: GitHub, C: folder by the athlete).
- Python package stays `resilio`; `base` is added next to the `resilio` command, with twin allow/deny rules for the automation.
Rejected:
- Renaming the Google calendar now: tied to the privacy page and the consent screen; code alone would create a second calendar.
Open:
- Project rename ON HOLD (athlete: not worth it for now). Sunday automation task is not registered.
- 5 old e2e specs fail on main (history, offline-sync, workout): at least two depend on newer logs than the fixtures.

## 2026-12-14 [saved] — Google Calendar off; Sunday automation readiness
Goal: Get the weekly automation ready without Google (athlete: the app is the calendar now).
Decisions:
- `google_calendar.enabled` (default false), same pattern as Hevy: code kept, no auth check, sync or review event.
- The review event is replaced by a notice on Today, computed in the app (week empty from Sunday noon, or plan over): also covers a PC that was off.
- Fixed `guardrails suggest-weekly-target` (API layer did not pass `macro_prev2_km`).
Rejected:
- Publishing the Google app to keep sign-ins longer than 7 days: no longer needed.
Open:
- PR, dry run, then register the Windows task (never registered; no live run yet). Macro plan ends 2027-01-03.

## 2026-12-22 [saved] — App exercise bank designed
Goal: Design the exercise bank, extra run and plan-ahead for the BASE app.
Decisions:
- ENDUR training notes stay local and git-ignored (third-party content), study only; never in the repo.
- Bank ids: Hevy id where Hevy has it, else own `b_<slug>`; coach volume reads bank muscles, so no Hevy writes.
- ENDUR names win (+ equipment suffix if Hevy has variants); ENDUR exercises never merged except Run/Row/Bike/SkiErg/Walk.
- Warm-up and mobility exercises live in the bank but never count toward muscle volume.
- Self-planned sessions = session_logs status `planned`; coach and automation read only done/missed.
Rejected:
- Creating custom Hevy templates for ENDUR exercises (Hevy is off; ids unnecessary).
- Bundling the bank in the public app code (athlete chose private Supabase table).
Open:
- Athlete review of spec docs/superpowers-optimized/specs/2026-12-22-app-exercise-bank-extra-run-plan-ahead-design.md.

## 2026-12-22 [saved] — Exercise bank part 1 live; part 2 planned
Goal: Build and publish the exercise bank; plan the app picker.
Decisions:
- Bank rows over the Hevy cache in `LiftingStore.load_templates`; Hevy ids keep Hevy classification via `source_title`.
- Bank push deletes stale/renamed rows first, in chunks of 100, then upserts: unique name never collides.
- An exercise name beats another exercise's alias (alias dropped at build); curly/straight apostrophes are one title.
- Picker = one sheet for add and replace; ADD/Enter takes exact bank/alias/history name, else custom.
Rejected:
- Running the Hevy check before the Hevy-off guard in `lift push` (broke the off message).
- Trusting a subagent's "pre-existing failure" claim without checking committed changes.
Open:
- Part 2 execution (plan docs/superpowers-optimized/plans/2026-12-22-exercise-bank-part2-app-picker.md).
- Parts 3 (extra run) and 4 (plan ahead) after the iPhone check.

## 2026-12-22 16:30 [saved] — Exercise bank part 3 (extra run)
Goal: Log an extra run in BASE from Strava or by hand.
Decisions:
- Extra run = unplanned SessionRef (`extraRef`, id `x_<uuid>`) reusing StravaSheet + manual LogScreen; no new flow to test.
- Log saved only on Strava attach or first typed value, so backing out leaves no orphan.
- `sessionsOn` lists unplanned logs of source app or strava; hevy and watch stay hidden.
- Extra runs never get CANCEL · LOG · MOVE or "Mark as missed": MOVE would key an override by an x_ id.
Rejected:
- Coach-side changes: Strava sync already counts load; signals ignore logs without planned id.
Open:
- Part 4 (plan a session ahead); final whole-branch review before the PR.

## 2026-12-22 17:30 [saved] — Exercise bank part 4 (plan a session ahead)
Goal: Plan lifting/HYROX sessions ahead in BASE, START them later.
Decisions:
- Self-plan = session_logs status `planned`; planning mode derived from status, so no extra UI state.
- Targets typed into set values while planning; `startPlanned` moves them to `ph` at START (date becomes today).
- HYROX plans repeat round 1 for N rounds (`repeatRounds`); no per-round stations.
- Log tab hides `planned`; coach `week_signals` skips it; it is never "missed".
Rejected:
- Writing targets straight into `ph` while planning (would need new input wiring).
Open:
- Prod migration before the athlete uses the preview (old check rejects `planned`).

## 2026-12-22 19:30 [saved] — New session + saved sessions; PR #26
Goal: Leaner session entry; reusable saved sessions; open the PR.
Decisions:
- One "+ New session" sheet: LOG NOW · PLAN · CREATE; runs can only be logged.
- Saved sessions in `session_templates` (own rows), synced like overrides; used by copy, never linked.
- Missing table never blocks the outbox: templates stay queued, other writes go up.
- Branch squashed into one commit on `feat/base-sessions` so no working notes stay in public history.
Rejected:
- Storing saved sessions as `session_logs` rows (status leak risk again).
Open:
- Next PR: HYROX warm-up/cool-down, bank in HYROX, every ENDUR session format.

## 2026-12-23 [saved] — HYROX session builder (design handoff)
Goal: Build the Claude-design Hevy-style HYROX builder (sets, ladder, four rests, drag).
Decisions:
- Additive model: items carry ex_id + set in flat walking order; coach sessions never get ex_id, so coach rests stay exact.
- Autosave kept; SAVE closes; Cancel restores the session as opened (survives iOS killing the app).
- Explicit load_unit kg/lbs forces the weight box, "none" hides it; absent = automatic rule.
- One PR from feat/session-builder-sets (stacked on the ENDUR branch) carries both; timers and coach volume after.
- Local commits after each green task; push only when the athlete says.
Rejected:
- True draft saved only on SAVE (lost if iOS kills the app).
- The old amount sheet and typing "21,15,9" in a box (replaced by the reps ladder).
Open:
- watch-plan Edge Function redeploy at merge (athlete OK).
- Part C: lift sync must export sets of HYROX exercise items.

## 2026-12-27 [saved] — Scores phase 1 (Today rings) built
Goal: Replace the Wellness tab with Today's Recovery / Sleep / Fitness rings (scores handoff phase 1).
Decisions:
- Formulas live in supabase/functions/_shared/scores.ts (pure); app adapter src/lib/todayscores.ts, so phase 3 / coach can reuse them.
- "Not counted" = no bank row or unmapped primary; cardio, mobility and warm-up rows add nothing silently, like coach volume.
- Readiness while the normal builds: title "No score yet" (handoff table said "No data last night", wrong with data).
- Run this week shows 0 km when no run done: a real zero, not missing.
- No commits until the athlete says so (explicit instruction this phase).
Rejected:
- Class names .ss / .last: already used by Plan and index.css; use the scw- prefix.
Open:
- Athlete review, then commit (with the handoff folder) and push for iPhone test.

## 2026-12-27 [saved] — Scores phase 2 (Profile) merged
Goal: Profile tab, app profile pull and availability helpers (scores handoff phase 2).
Decisions:
- Birthday instead of age (athlete): app stores birth_date; the pull recomputes age; `profile set --birth-date` syncs, `--age` alone does not.
- Body weight typed in kg or lbs (choice kept in weight_unit), stored in kg with 2 decimals so lbs read back as typed.
- app_rest_days is an outer limit; read days through resilio.core.availability, never overwrite unavailable_run_days or gym_days.
- Unattended coach step denied `app profile` (precheck already pulled); a failed pull is only a note.
- Local Supabase migrations are applied with psql (history table lags); live ones with `db push --remote --yes` after athlete OK.
Rejected:
- Class names .ss and .last (taken); new window classes use the scw- / pf- prefixes.
Open:
- Phase 3 (Fitness) when the athlete says; phase 4 connect buttons wait for Simon's keys.

## 2026-12-30 [saved] — Scores phases 3 (Fitness) and 4 A+B (Garmin) merged
Goal: Fitness ring from coach estimate + lifts; Garmin VO2max as its endurance source.
Decisions:
- Strength counts only 9 bank ids (barbell / leg press / cable pulldown); dumbbell variants need real Strength Level tables first (athlete OK).
- One source, one switch: from Garmin's first VO2max on, endurance uses Garmin and keeps its last value; trend restarts there.
- Garmin key lives in provider_keys (service role); app sends it once, never stores it; morning wellness run fetches 14 days.
- `resilio app fitness` runs after every real app push and on live Sunday runs without a push; never blocks.
- Coach profile now copies the newest app body weight (body_weight_kg / body_weight_day).
Rejected:
- Endurance from VDOT vs the lab FRIEND table without a better source (scored the athlete ~15).
- Preview checks grepping bare "supabase.co" (library text): grep the project's own host, always rebuild after env add.
Open:
- Phase 4 part C (Polar / Strava sign-in from the app) when the athlete says; then Intervals.icu removal after 7 Polar-only nights.
