# HYROX session builder: design handoff

**For:** Claude Code, working in `apps/hyrox`
**Date:** 2026-12-23
**Replaces:** today's builder UI in `components/workout/BlockEditor.tsx` (ENDUR block cards with an amount sheet).
**Design source:** the claude.ai design canvas "HYROX app · Session builder". The screens are in `screens/`, and
their source, with every exact value inline, is in `mockups/`.

## How to use this folder

- `screens/*.png`: what to build.
  - `01`: the builder;
  - `02`: the rounds wheel;
  - `03`: the rest wheel;
  - `04`: the ⋮ menu;
  - `05`: dragging a block.
- `mockups/*.dc.html`: design-canvas files. Read them **for values only** (sizes, spacing, copy). `{{…}}`,
  `<sc-for>`, `<sc-if>` and the `DCLogic` class are canvas syntax: do not port them. The canvas drag uses HTML5
  drag-and-drop for the mouse; the app must use the long press described below.
- All numbers in the mockups are sample data.

## What changes, in one paragraph

Amounts move out of the "Set the amount" sheet and onto the screen, Hevy-style:
- each exercise has numbered **sets**, each set a row of boxes, with a grey label above each box and a grey unit inside it;
- **+ SET** sits under each exercise, and **+ EXERCISE** after the block's last exercise;
- **rounds** are picked on a wheel;
- there are **four separate rests**: between sets, between exercises, between rounds and between blocks;
- a **reps ladder** (type `21-15-9`) gives an exercise one number per round and sets the block's rounds;
- **blocks and exercises are reordered by holding and dragging.**

## Data model (`lib/types.ts`): additive, old payloads keep working

Items stay **one flat list in walking order: block → round → exercise → set**, so "current", the live screen and
`restAfter` keep walking it the same way.

`HyroxItem` gains:

| Field | Meaning |
|---|---|
| `ex_id?: string` | Stable id of one exercise in its block. All its sets in all rounds share it. Used for grouping, editing all rounds at once, and drag. |
| `set?: number` | 1-based set number within the exercise, in that round. Absent = 1. |
| `ladder?: boolean` | On every item of a reps-ladder exercise. |
| `load_unit?: "kg" \| "lbs" \| "none"` | `"none"` is new: the athlete chose NO WEIGHT. Absent = today's automatic rule (`hasLoad`). |

`HyroxBlock` gains:

| Field | Meaning |
|---|---|
| `rest_between_exercises_seconds?: number` | Rest after an exercise's last set, before the next exercise of the same round. Default 0. |
| `rest_after_seconds?: number` | Rest between blocks: after this block's last round. Ignored on the last block. Default 0. |

These fields **keep their meaning:**
- `HyroxBlock.rest_seconds` = rest between rounds;
- `HyroxItem.rest_seconds` = rest after this set (rest between sets).

The same value is written on every set of the exercise, and the last set's value is ignored.

**Old payloads and coach sessions:**
- `withBlocks` also materialises the new fields when an own session is first edited: `ex_id = "<block_id>:<k>"`,
  where k is the exercise's position in round 1, and `set = 1`.
- Coach sessions (no `ex_id`) keep today's rest logic exactly.
- The watch only gets coach plans (`_shared/watch.ts` `buildSteps` reads the coach payload), so **nothing changes for
  the watch** in this slice.

**Rules:**
- **Set k has the same values in every round.** Editing set k's box writes it in all rounds.
- **+ SET** copies the exercise's last set (values and rest) into every round.
- **Reps ladder:**
  - only for unit `reps`, and at most one ladder per block;
  - the ladder exercise has 1 set per round, and its round r reps = ladder value r;
  - `block.rounds` = the ladder's length: it adds rounds (copying the last round, as `setBlockRounds` does) and
    drops extra ones;
  - the ladder text is read as positive whole numbers separated by `-`, `,` or spaces, at most `MAX_BLOCK_ROUNDS` (20);
  - turning the ladder off keeps the rounds and puts the first number in every round.
- **Old per-round amounts** (from typing `21,15,9` in today's box): a `reps` exercise whose amounts differ by round
  opens as a reps ladder, if its block has none yet. Anything else shows round 1's value, and editing the box writes
  every round. Never change stored values unless the athlete edits them.

## Rests: one function, one order (`restAfter(l, i)` in `lib/blocks.ts`)

For an item with `ex_id`, check the next item in this order:

1. No next item → 0.
2. Next item is in another block → this block's `rest_after_seconds ?? 0`.
3. Next item is in another round of the same block → `block.rest_seconds`. EMOM / AMRAP keep today's behaviour.
4. Next item is another exercise of the same round → `block.rest_between_exercises_seconds ?? 0`.
5. Otherwise it's the next set of the same exercise → `item.rest_seconds`.

For items without `ex_id`, keep the current logic. `blockMinutes` and the session total ("about 44 min") count
sets and all four rests.

## Screen: builder (`screens/01`, `mockups/Main.dc.html`)

Top to bottom:

- **Top bar:**
  - `Cancel` (outlined) on the left;
  - `CREATE · HYROX` in the middle (Barlow 600 14, `.14em`, `--text-3`). In plan mode it's `PLAN · <day>`;
  - `SAVE` on the right (`--accent`, Barlow 700 18).
- **Title:** the session name as an editable input (Barlow 700 38, a pencil icon at the right, a `--line` underline).
  Under it, `5 blocks · about 44 min`.
- **Block card** (`--surface`, 16 px radius):
  - **Header** (≥ 60 px tall): a grip (six dots, `--text-4`), a number circle, the name (Barlow 700 20, ellipsis)
    and the minutes on the right with a chevron. The summary line underneath starts with an `OPTIONAL` pill when the
    block is optional.
    - Number circle: 28 px. Filled `--text` for main blocks, outlined `--line-strong` for optional ones.
    - Summary examples: `3 rounds · Sled Push, Burpee Broad Jumps, Run`, `3 rounds · Wall Balls 21-15-9, Row 250 m`.
    - Tapping the header opens or closes the block, and several can be open.
  - **Chips row:**
    - `↻ 3 ROUNDS ▾` opens the rounds wheel. While a ladder sets the rounds, it shows a dashed chip
      `3 ROUNDS set by the ladder` with no ▾ and can't be tapped.
    - `NORMAL ▾` opens today's block sheet, minus its rounds and rest fields: name, Optional, NORMAL / EMOM / AMRAP,
      EMOM interval, AMRAP cap, REMOVE BLOCK.
  - **REST line:** the label `REST`, then the pills `Exercises 0:30` and `Rounds 2:00`. Rounds only appears when there
    are 2 or more rounds. Each pill opens the rest wheel, and a pill reads `None` when its rest is 0.
  - **Exercise** (separated by a `--line` top border):
    - **Name row:** grip, name (Inter 600 16), then ⋮ on the right (36 px tap area).
    - **Rest between sets:** with 2 or more sets, a pill `⏱ Rest between sets 0:30` under the name, Hevy style. It
      opens the rest wheel.
    - **Column labels:** `SET | <MEASURE> ▾ | <SECOND> ▾` (Barlow 600 12, `.12em`, `--text-3`). Each label is a
      native `<select>` laid over it, as `MeasureTitle` does today: the label stays visible, with the iOS picker on top.
      - Measure options: `REPS`, `TIME`, `DISTANCE`.
      - Second options: `WEIGHT KG`, `WEIGHT LBS`, `NO WEIGHT`.
      - With no weight, the second label reads what is recorded live (`TIME` for reps or distance, `DISTANCE` for
        time, as `itemUnit2` does).
    - **Set rows**, in a grid `30px 1fr 1fr` with an 8 px gap:
      - the set number in a 30×50 `--surface-2` tile;
      - box 1: 50 px tall, `--bg`, a 1 px `--line-strong` border, 12 px radius. The value is Barlow 700 24, followed by
        the grey unit (`reps`, `m`, nothing for time). Time is typed and shown as `m:ss`, and distance takes `1.5km`
        as `parseAmount` does;
      - box 2: the weight (`kg` / `lbs`), or a dashed box reading `recorded live` that can't be typed in.
    - **+ SET:** 40 px, full width, `--surface-2`.
    - **Note:** the exercise's note in `--text-2`, with a pencil icon.
    - **Reps ladder:** the labels read `REPS LADDER ▾ | WEIGHT ▾` (box columns 1.25fr / 1fr), there is no SET column
      and no + SET, and box 1 holds the text `21-15-9`. Under the boxes are tags `Round 1 21 · Round 2 15 · Round 3 9`,
      which update as you type.
  - **+ EXERCISE:** 48 px, dashed, full width, after the last exercise. It opens the existing `ExercisePicker`.
- **Between two block cards:** a centred pill `⏱ Rest between blocks 1:00` (`None` when 0), with a 1 px tick on each
  side. It opens the rest wheel for the block above.
- **+ ADD BLOCK:** 56 px, dashed, at the end.

Removed: the amount sheet, typing "21,15,9" into a box, and the per-block "+ ROUND" button.

## Sheets (`Sheet2`)

**Rounds wheel** (`02`):
- title `ROUNDS`, sub `<block> repeats all its exercises this many times`;
- a wheel of 1–20, rows 44 px, 5 visible, scroll-snap. The selected row sits in a `--surface-2` band and shows
  `3 rounds`, and rows further from it are smaller and greyer;
- tapping a row selects it;
- `CANCEL` / `DONE` (accent). It writes through `setBlockRounds`.

**Rest wheel** (`03`): one component for all four rests.
- titles: `REST BETWEEN SETS` (sub `<exercise> · after each set but the last`), `REST BETWEEN EXERCISES`,
  `REST BETWEEN ROUNDS`, `REST BETWEEN BLOCKS`;
- quick picks in one row of 6: `None 0:30 1:00 1:30 2:00 3:00`;
- two wheels: minutes 0–10 and seconds 0–55 in steps of 5;
- `CANCEL` / `DONE`.

**⋮ menu** (`04`), with the title `<EXERCISE>` and sub `<block> · N rounds`:

1. `Reps ladder` switch, with the sub `Type 21-15-9: one number per round`. Shown for reps exercises only. If the
   block already has another ladder, it is disabled with the sub `This block already has a ladder`.
2. `Add a note`
3. `Rest between sets` with its value, for exercises that aren't a ladder.
4. `Replace exercise`: `ExercisePicker`. It keeps the sets when the unit still fits.
5. `Remove from block`

At the bottom, `CLOSE`. There's no Move up / Move down: reordering is by dragging.

## Hold and drag (`05`)

- Reuse `lib/drag.ts`: `LONG_PRESS_MS` (450 ms) and `pressMoved`. A finger that moves more than 8 px first is a
  scroll, not a drag.
- **Block:** a long press on the header lifts the card: scale 1.03, rotate −1.5°, a 1.5 px `--text` border, shadow
  `0 18px 40px rgba(0,0,0,.7)`. **Every block folds to its header while one is dragged.** A dashed `--text-3` gap marks
  the drop spot. On drop, the blocks reopen as they were.
- **Exercise:** a long press on the name row drags it **within its block only**.
- While dragging near the top or bottom edge, the page scrolls.
- On drop, reorder `payload.blocks`, or the exercise order. Rewrite the flat items list in walking order and
  renumber `round`, `segment_index` and `set`. The reorders are pure functions in `lib/blocks.ts`.
- Small haptic on lift (`navigator.vibrate?.(10)`) where available.

## Code map

- `lib/types.ts`: the new fields above.
- `lib/blocks.ts`:
  - change: `withBlocks` (materialise `ex_id` / `set`), `rows` / `put` (sets), `restAfter`, `blockMinutes`,
    `hasLoad` / `weightBox` (respect `"none"`);
  - add: `addSet`, `removeSet`, `setSetAmount`, `setSetLoad`, `setRestBetweenSets`, `setLadder` / `clearLadder` /
    `parseLadder`, `moveBlock`, `moveExercise`, `sessionMinutes`.
- `components/workout/BlockEditor.tsx`: rewrite to this design. Split it into small parts if that helps
  (`BlockCard`, `ExerciseSets`, `WheelSheet`, `RestPill`).
- `components/workout/HyroxWorkout.tsx` (live): show `Set 2 / 3` on an item when its exercise has more than one set,
  and use the new `restAfter`. No other live changes in this slice.
- `styles/workout.css`: new classes next to `.bk2*`. Tokens only: every hex in the mockups maps to an existing token
  (`#0A0A0B` `--bg`, `#151517` `--surface`, `#1E1E21` `--surface-2`, `#2A2A2E` `--line`, `#3A3A3F` `--line-strong`,
  `#F5F5F2` `--text`, `#C9C9CD` `--text-2`, `#8D8D93` `--text-3`, `#6E6E74` `--text-4`, `#FFD60A` `--accent`).

## Tests (vitest, `lib/blocks.test.ts`)

- **Sets:** add a set (copied into every round), remove one, an edit of set k writes it in all rounds, and the walking
  order stays block → round → exercise → set.
- **Ladder:**
  - parse `21-15-9`, `21,15,9`, `21 15 9` and bad input;
  - the rounds follow the ladder, growing and shrinking;
  - one ladder per block;
  - turning it off;
  - an old payload with per-round reps opens as a ladder.
- **`restAfter`:** one case for each of the 5 steps, plus a coach payload (no `ex_id`) giving exactly today's results.
- **Moves:** `moveBlock` / `moveExercise` keep each exercise's sets and round values, and renumber.
- **Migration:** `withBlocks` on an old payload sets `ex_id` / `set` and changes no amounts.
- `load_unit: "none"`: `weightBox` is false even for a sled.
- `blockMinutes` / `sessionMinutes` include sets and all four rests.

## Done when

- The builder matches `screens/01–05` in layout and copy, using the app's tokens and fonts.
- Old own sessions and coach sessions open, run live and save with no change to their stored amounts.
- `npm test` and `npm run build` pass.

---

## Prompt to paste into Claude Code

```
Read docs/design/hyrox-ui/session-builder/README.md and look at every image in
docs/design/hyrox-ui/session-builder/screens/. Then read apps/hyrox/src/lib/types.ts,
src/lib/blocks.ts, src/lib/drag.ts, src/components/workout/BlockEditor.tsx,
src/components/workout/HyroxWorkout.tsx and src/styles/workout.css.

Work on a new branch feat/session-builder-sets. Plan first and show me the plan
before you write code. Write the vitest tests for the data changes in
lib/blocks.ts first (sets, reps ladder, restAfter, moves, migration), then the
UI. Use the app's existing CSS patterns and tokens only. Do not commit until I
say so.
```
