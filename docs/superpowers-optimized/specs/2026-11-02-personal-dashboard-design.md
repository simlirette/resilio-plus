# Personal training dashboard and public Google pages

Status: awaiting final spec review. Page designs approved on 2 November 2026.

This repository is public. This document contains no personal training values. Mockups with real data are in `.superpowers/dashboard-mockups-2026-11-02/`, which git ignores.

## Goal

Build a dashboard for the athlete's own consultation, on real data, plus two public pages with stable URLs. The public pages let the Google OAuth app move from Testing to In production, which should end the 7-day calendar token expiry.

## Done means

1. The dashboard runs locally on the athlete's real data, on desktop.
2. All five dashboard pages match the approved mockups.
3. Strava, Hevy, and Intervals.icu data reach the dashboard through the existing `data/` layout.
4. `/` and `/privacy` are publicly reachable without login and contain no personal training data.
5. The athlete can paste both URLs into Google's Branding page.

## Non-goals

- Phone layout. It follows after desktop is accepted.
- Access while the PC is off.
- Editing the plan, Hevy routines, or Google Calendar from the dashboard.
- Coaching sentences. Coaching conversation stays in Claude Code.
- Importing Intervals.icu activities, which would duplicate Strava.
- Feeding wellness data into the coach's readiness score.
- Reading Google Calendar from the dashboard.
- Reusing `backend/` or its Postgres database, which do not read `data/`.
- Changing `apps/web`, `apps/mobile`, or `apps/desktop`, which stay frozen.

## Architecture

```text
Strava, Hevy, Intervals.icu
        │  read-only sync through the CLI
        ▼
      data/  (private, ignored by git)
        │  read model
        ▼
FastAPI on 127.0.0.1 ──► React dashboard
        │
        └── Tailscale Serve (later, for the phone)

apps/site (static, no data) ──► Vercel ──► /  and  /privacy
```

### Units

| Unit | Location | Responsibility |
|---|---|---|
| Wellness client | `resilio/core/intervals.py` | Read-only Intervals.icu wellness requests |
| Wellness command | `resilio/cli/commands/wellness.py` | `resilio wellness sync` writes `data/wellness/YYYY-MM.yaml` |
| Scores | `resilio/dashboard/scores.py` | Pure functions from a metric to a 0-100 score and a colour |
| Read model | `resilio/dashboard/read_model.py` | Builds each page's data from `data/`, without writing |
| Server | `resilio/dashboard/server.py` | API, security checks, built frontend |
| Serve command | `resilio/cli/commands/dashboard.py` | `resilio dashboard serve` |
| Dashboard UI | `apps/dashboard/` | Vite, React, TypeScript, recharts |
| Public site | `apps/site/` | Static `index.html` and `privacy/index.html` |

The dashboard does not use `@resilio/design-tokens` or the dark look in `packages/brand/BRAND.md`. The athlete rejected that style in favour of the plain look below.

### API

All responses use the CLI's existing success and error envelope.

| Route | Purpose |
|---|---|
| `GET /api/today` | Today's session, steps, goal chart, four rings, current week |
| `GET /api/calendar?month=YYYY-MM` | Month grid with session statuses and day details |
| `GET /api/plan` | Phases, 11 weeks, paces, lifting program by muscle |
| `GET /api/progress` | Rings, load, running, strength, hard sets |
| `GET /api/sources` | Connection status and calculation table |
| `POST /api/sync` | Runs Strava, Hevy, and wellness sync |

`POST /api/sync` is the only route that changes anything, and it changes only `data/`. It holds a lock file so two syncs cannot overlap. Any other unsafe method returns 405.

## Hard constraints

- **Hevy stays read-only.** `resilio/dashboard/` must not call `resilio lift push`, the Hevy write methods, or the Hevy MCP. A test checks this.
- **Private data stays out of git.** `data/wellness/` and `telegram_history/` are added to `.gitignore` before any other work. A test checks `data/wellness/`.
- **Public pages carry no training data.** They are static files, deployed from `apps/site/` alone.
- **Secrets are never printed.** Keys are read from environment variables. Sources reports only connected or not connected.
- **Dates use the existing tools.** Weeks run Monday to Sunday, and the settings timezone applies.
- **Numbers come from existing calculations.** The dashboard reuses the coach's metrics and only adds the scores defined here.

## Visual style

- White background, near-black text, grey secondary text, hairline dividers.
- System font: Segoe UI, then `system-ui`. No web fonts, CDNs, shadows, gradients, or decorative frames.
- Colour only for status: green, yellow, red.
- All text in English.
- Desktop content width about 1160 px, Calendar about 1320 px, public pages about 680 px.
- Same header on all dashboard pages: `Resilio+` on the left, then Today, Calendar, Plan, Progress, Sources.

### Score rings

Circle with the score in the centre. The coloured arc covers `score / 100` of the circle, starting at the top and running clockwise, on a light grey track.

| Score | Colour |
|---|---|
| 67 to 100 | Green |
| 34 to 66 | Yellow |
| 0 to 33 | Red |

Scores interpolate linearly between the points below and clamp at the ends. Higher is always better.

| Indicator | Input | Points (input → score) |
|---|---|---|
| Fitness | 7-day change | -6 → 0, -3 → 34, 0 → 67, +3 → 100 |
| Fatigue | Fatigue ÷ fitness | 1.0 → 100, 1.3 → 67, 1.5 → 34, 2.0 → 0 |
| Form | Form value | -40 → 0, -25 → 34, -10 → 67, +5 → 100, +15 → 67, +25 → 34, +40 → 0 |
| Last activity | Days since | 1 → 100, 3 → 67, 7 → 34, 14 → 0 |
| Load ratio | Acute ÷ chronic load | 0 → 0, 0.8 → 67, 1.05 → 100, 1.3 → 67, 1.5 → 34, 2.0 → 0 |
| Readiness | Coach's score | Value as is |
| Sleep | Sleep score from Intervals.icu | Value as is |
| HRV | % difference from 28-day average | -25 → 0, -10 → 34, 0 → 67, +10 → 100 |
| Resting HR | bpm difference from 28-day average | -3 → 100, 0 → 67, +3 → 34, +8 → 0 |
| VO2max | Latest ÷ 12-month best | 0.90 → 0, 0.95 → 34, 0.98 → 67, 1.0 → 100 |

A ring shows no score and a dash when its data is too old or too thin. It then shows `Last data D MMM`, or `Waiting for data` if none exists.

| Indicator | Latest value must be within | Minimum history |
|---|---|---|
| Sleep | 3 days | None |
| HRV, Resting HR | 3 days | 7 values in 28 days |
| VO2max | 90 days | None |

## Pages

The mockups are the reference for layout.

### Today

1. **Top left:** date, today's planned session in large type or `Rest`, then `Next: session, day, time`. Several sessions on one day are joined with `+`. Below that, a column chart of daily steps for the last 7 days, today included, from Garmin through Intervals.icu. A day with no value has no column, and today's value may be partial.
2. **Top right:** `Goal`, goal title, `Now` estimate, goal date and days left. Below it, the progress chart.
3. **Rings:** Fitness, Fatigue, Form, Last activity, with the raw value beside each.
4. **Week:** seven columns, Monday to Sunday, with today on a light grey background.
5. **Footer:** last update and a link to Sources.

**Progress chart.** The vertical axis is estimated 10K time, with faster at the top. It shows:

- A solid line for the estimate, carried from the latest race or test up to today.
- A dashed `Needed` line, straight from the estimate at plan start to the goal on goal day.
- A marker for today and a marker for the goal.

The estimate uses the coach's VDOT tables. It changes only with a new race or test.

### Calendar

- Month grid, Monday first, with arrows and a Today button. Range: plan start month to goal month.
- Left column: week number and target km.
- Session marks: ✓ Done, ✕ Missed, ○ Planned, + Not in plan.
- A planned session is Done when an activity of the same sport exists on the same date. It is Missed when its date has passed with no match.
- Right panel for the selected day. Runs: distance, pace, RPE, warm-up, main set, recovery, cool-down. Lifting: time and exercises with sets × reps. Done sessions add distance, duration, average heart rate, and source.
- Exercises without a rep target, such as `Warm Up`, are left out of the panel list.
- Weeks without generated sessions show `Sessions not set yet. Week target: N km.`

### Plan

1. Phase bar, sized by number of weeks, with the current phase darker.
2. Table of 11 weeks: week, dates, phase with `recovery` flag, running bar, planned km, logged km, lifting focus, planned sets. Current week in bold. Logged shows `—` for the current and future weeks.
3. Running paces at the current VDOT, plus goal 10K pace.
4. Lifting program with one row per session, first open. Exercises are listed by muscle group, using Hevy's primary muscle and `HEVY_TO_GROUP`.

Display rules:

- `(optional)` is removed from session names. Hevy and `program.json` keep their names.
- `Warm Up` and `Stretching` form a Warm-up group.
- `forearms` and `full_body`, which have no volume group, show as Forearms and Full body.

### Progress

1. **Rings:** Readiness, Load ratio, Sleep, HRV, Resting HR, VO2max, with the name below each.
2. **Fitness and fatigue:** two lines on one axis, 12 weeks.
3. **Running:** km per week, 12 weeks.
4. **Strength:** table of lift, sparkline, best, and latest estimated 1RM for six configured lifts from the current program. The series runs from first available session, with one point per session. Formula: `weight × (1 + reps ÷ 30)`, best normal set per session.
5. **Hard sets per muscle:** logged sets against the MEV to MAV range, for the latest week with lifting, using `resilio lift volume`.

The goal chart appears on Today only.

### Sources

1. **Sync now** button at the top right.
2. **Connections table:** Strava, Hevy, Intervals.icu, Google Calendar, with what each provides, status, last sync, latest data, and records.
3. **Calculation table:** every number on the site, its calculation, ring score input, and storage location.

Rules:

- Strava status comes from the last sync result, not `resilio auth status`, which can report an expired token while sync works.
- A wellness field that has stopped arriving is named on its row with its last date.
- Google Calendar shows `App in Testing mode` until the athlete reports publication. This is a setting in the serve config.

### Home and Privacy (public)

Single-column text pages, approved in `home.html` and `privacy.html`. Home names the app, states what it does and how it uses Google Calendar, and links the policy. Privacy covers access, use, storage, sharing, Limited Use, other training data, hosting, removal, changes, and contact.

Before deployment, replace `[contact address]` and confirm the app name matches the Google consent screen. The site sets no cookies and loads no external resources.

## Intervals.icu

- Authentication: HTTP Basic, username `API_KEY`, using `INTERVALS_ICU_API_KEY` and `INTERVALS_ICU_ATHLETE_ID`.
- Request: `GET /api/v1/athlete/{id}/wellness?oldest=&newest=`. Confirmed working on the athlete's account.
- Stored fields: `restingHR`, `hrv`, `sleepSecs`, `sleepScore`, `avgSleepingHR`, `vo2max`, `steps`.
- First sync takes 12 months, later syncs take the last 14 days and overwrite those days.
- The source device is not recorded per field, so the UI credits Intervals.icu.

## Access protection

- The server binds to `127.0.0.1` only and never uses Tailscale Funnel.
- A `Host` allowlist rejects other names, which blocks DNS rebinding. It contains `127.0.0.1:<port>` and, when configured, the machine's Tailscale name.
- Requests that arrive through Tailscale Serve must carry an allowed `Tailscale-User-Login`. If that login is not allowed, the request is refused.
- `POST /api/sync` requires a same-origin `Origin` and a custom header, which blocks cross-site requests.
- No CORS headers are sent.
- Use `127.0.0.1`, never `localhost`, on this machine.

## Public hosting

1. Deploy `apps/site/` alone with `vercel deploy --prod`, with no Git link, so the repository is never uploaded.
2. Check `/` and `/privacy` from a logged-out request, expecting 200 with no Vercel login.
3. The athlete verifies the domain in Search Console, fills in the Branding page, and publishes the app.
4. The athlete reconnects the calendar once to get a production token.

No logo is added, since a logo triggers Google verification. The first deployment needs the athlete's approval of the final text.

**Fallback:** if Google refuses the `*.vercel.app` domain, buy a domain with the athlete's confirmation and point the same site at it.

## Error handling

| Situation | Behaviour |
|---|---|
| No plan found | Plan-based sections state it, other sections still load |
| A source file is malformed | That section shows `Couldn't read this data` and Sources names the file |
| One sync fails | The others still run, and Sources shows the failure for that source |
| Sync already running | `POST /api/sync` returns 409 and the button shows it is running |
| Rate limited | Sources shows when to retry |
| Frontend not built | `resilio dashboard serve` stops with the build command |
| Key missing | The source shows `Not connected`, with no crash |

## Testing

Tests run from a temporary directory with a `.git` marker, so they never write to the real `data/`. `freeze_time` is avoided because it breaks Pydantic v2 date handling.

- **Scores:** each table row, clamping, colour boundaries, staleness, and minimum history.
- **Read model:** fixture files for done, missed, planned, and unplanned sessions; missing plan; malformed file; several sessions on one day.
- **Server:** Host allowlist, Tailscale login, sync protections, 405 on other methods, 409 on overlap.
- **Hevy guard:** the dashboard package imports no Hevy write path, and the sync route never triggers `lift push`.
- **Privacy guard:** `data/wellness/` is ignored by git, and `apps/site/` contains no reference to `data/`.
- **Intervals client:** mocked responses for success, 401, 429, and empty fields.
- **UI:** type check and build, then a browser check of all five pages on real data at desktop width.

## Failure modes reviewed

| Failure | Severity | Decision |
|---|---|---|
| Google refuses the free subdomain | Blocks publication | Test first, with the domain fallback above |
| Tailscale not running | Phone only | Fix when phone work starts; desktop is unaffected |
| Inaccurate privacy policy | Blocks publication | Text checked against the code; update it if data handling changes |
| Private data committed to the public repo | Serious | Ignore rules first, plus a guard test |
| Misleading numbers | Medium | Freshness on Sources, no scores on stale data, Missed uses a date and sport match |
| A session done differently than planned counts as Done | Accepted | Matching stays by sport and date |
| Full ring on Fatigue or VO2max misread as "well trained" | Accepted | Athlete reviewed the mapping; raw value shown beside it |
| Sync collides with a coach session | Minor | Lock file for dashboard syncs; the CLI behaves as it does today |
| PC off | Accepted | Listed as a non-goal |

## Delivery order

1. Add ignore rules, with the privacy guard test.
2. Public pages, deployed after approval. This can unblock Google on its own.
3. Scores and read model.
4. Server and security.
5. Dashboard UI, one page at a time, on real data.
6. Wellness sync, then wire its rings and Sources row.
7. Full verification.

## Needed from the athlete

- Exact app name on the Google consent screen.
- Dedicated contact address.
- Search Console verification and Branding page submission.
- Check that the Polar Loop still syncs, since recent sleep and HRV values are missing.

## Possible follow-ups, outside this project

- Fix `resilio auth status` reporting an expired Strava token while sync works.
- Reduce the CLI's `calendar` scope once its calendar exists.
- Phone layout and Tailscale Serve setup.
