# Handoff: map sprint 2 (tidy junctions, roll, start handbrake), session 2

**Date:** 2026-12-06 (written 18:30 WIB)
**Branch:** `feat/peta-nyata-2` in both repos
**Previous handoff:** `docs/handoffs/2026-12-06-peta-nyata-sprint2-handoff.md` (opened this sprint)

Two repos are involved:

- **Setengah Kopling (SK):** `/Users/isana/orca/projects/setengah-kopling`. Plain ES modules, no build. Tests: `node --test "tests/*.test.js"`.
- **kemudipeta:** `/Users/isana/orca/projects/kemudipeta`. The shared map core is in `app/src/js/peta-inti/` and its tests in `app/tests/peta-inti/`. Tests: `cd app && npm test`.
- **Sync:** SK carries a copy of the core in `vendor/peta-inti/`, made by `scripts/sync-peta-inti.sh`. The script needs a clean kemudipeta tree and writes a `// salinan dari kemudipeta <sha>` header. When a file is added, add it to the FILES list in `tests/vendor-peta-inti.test.js`.

---

## Git state at handoff

SK:
```
$ git status --short
(empty, clean)
$ git diff HEAD --stat
(empty)
HEAD 7a79c12 chore: sync peta-inti from kemudipeta ce8bc1b (junction shape round 4)
```

kemudipeta:
```
$ git status --short
(empty, clean)
HEAD ce8bc1b fix: junction shape round 4 (prepare steps, width joins, kerb cuts, split returns)
```

Nothing is pushed in either repo, and there are no PRs. Do not push or merge without the owner's approval.

## Background process (leave running)

- **`sk-lan`:** a static server for SK on the LAN, used by the owner, at http://192.168.110.21:8080. It runs `bunx serve -l tcp://0.0.0.0:8080 .`.
  - Check it: `ccd status | grep sk-lan`, `ccd logs sk-lan`
  - Stop it, only if the owner asks: `ccd stop sk-lan`
  - Restart it: `ccd start sk-lan bunx serve -l tcp://0.0.0.0:8080 .`, run from the SK root.

## Sprint documents

- **Intent card (approved):** `docs/superpowers/intents/2026-12-06-peta-nyata-2-intent.md`
- **Spec:** `docs/superpowers/specs/2026-12-06-peta-nyata-2-design.md`
- **Plan:** `docs/superpowers/plans/2026-12-06-peta-nyata-2.md`, tasks T0–T8.
- **Contract:** `docs/superpowers/contracts/2026-12-06-peta-nyata-2-contract.md`
- **Task 0 measurements and camera spots:** `docs/superpowers/evaluations/2026-12-06-peta-nyata-2-task0.md`
- **"Before" screenshots:** `.playwright-mcp/sprint2-before/`
- **Working folder, not in git (`.superpowers/` is ignored):** `.superpowers/sdd/2026-12-06-peta-nyata-2/`
  - `progress.md` is the ledger, with every ruling R1–R16 and the log of every task and fix round. **Read it first.**
  - `task-N-brief.md`, `-corrections.md`, `-verdict.md`, `-report.md`, `-review*.md`, `-rereview-*.md` and `-qa*.md` hold each task's history.
  - `global-constraints.md` holds the rules that bind every task (files ≤ 800 lines, functions ≤ 50 lines, queue step ≤ ~1 ms, and so on).

## Completed

- [x] **T0:** Dago measurements, camera spots, and a top-down QA camera `window.__sim.topView(x, z, heightM)`. Commits SK `19c93e6`, `f5e2b6b`, `9a07262`. Review clean, QA PASS.
- [x] **T1:** junction graph `junctionGraph` plus `bridge`/`layer` tags in the core. Commits kemudipeta `2f41418`, SK `37ea512`. Review clean (5 minors deferred), QA PASS.

## In progress: T2, junction shape (`junctionShape` in the core)

- **Commits so far:**
  - Implementation: kemudipeta `8a2ccdc`, SK `502950a`.
  - Fix rounds: kemudipeta `62157c5`, `98f9aba`, `f5f37e9`, `ce8bc1b`, synced to SK as `c10fbdc`, `76218d0`, `96f2db0` and `7a79c12`.
- **Files:**
  - kemudipeta `app/src/js/peta-inti/junction-shape.js`, `arm-path.js`, `polygon-union.js` and `index.js`, plus the tests `app/tests/peta-inti/junction-shape*.js`, `arm-path.test.js` and `polygon-union.test.js`.
  - SK `vendor/peta-inti/*` and `tests/vendor-peta-inti.test.js`.
- **Latest status, after fix round 4:**
  - QA run 5 PASSED with no blockers (`task-2-qa-5.md`): kemudipeta 227/227, SK 705/705.
  - Dago has 0 grass gaps, 0 self-crossing rings, and 0 m of kerb lying on other roads.
  - Worst node takes 0.39–0.40 ms; each `prepareJunctionShapes` step takes ≤ 0.41 ms.
- **Still open:** re-review 4 (`task-2-rereview-4.md`) has one Important finding plus minors. That leaves **fix round 5 of 5**, the last one allowed, to be done by a fresh implementer.
- **Scope of round 5** (also written at the end of `progress.md`):
  1. **I1:** the decision for a mouth that lands exactly on a bend vertex depends on floating-point chance (it cuts 8.01 m of kerb at 9 nodes). It must agree with the Task 4 rule (R15), which says a ribbon trimmed at the mouth gets a straight perpendicular end with no miter wedge. That rule covers every vertex in the last 0.3 m before the mouth.
  2. **M1:** the core's "same width" rule for walking across joins must equal the rule `joinedRuns` uses in Task 3, which merges ways whose widths round to the same whole metre. Pick one rule and use it in both places.
  3. **M2:** add a miter wedge where two ways join at an angle, because the renderer draws a miter there.
  4. **M3:** the `junctionGraph` cache is keyed by array, so it goes stale if roads are edited in place. Also, the touch index is now exported publicly.
  5. **M4:** a dead guard at `junction-shape.js:373`.
  6. **QA W2:** off-road asphalt slivers of 0.39 m² over 8 nodes (749:2939 and 1473:1439), probably caused by the O1 change.
- **After round 5:** run a scoped re-review and a QA re-run. If findings are still open, the controller rules on each one, writing it to the ledger as "parked" or "carried into Task 3/4". **There is no round 6.**

## Not started

- [ ] **T3:** `src/tile-junctions.js`, with `tileJunctions(tile)` (WeakMap memo) and `joinedRuns`, plus the sharp-bend clamp.
- [ ] **T4:** `src/junction-geometry.js`, with `triangulateRing`, `trimRun` and `junctionSteps`. `tileGeometry` gains junction asphalt and lines.
- [ ] **T4b (new, ruling R10):** compute junctions in the time-boxed queue in steps of ≤ 1 ms before `addTile` uses them. It must call `prepareJunctionShapes` in steps.
- [ ] **T5:** RealWorld `junctions()` and `junctionAt()`, plus a `junction` field on RoadAnswer.
- [ ] **T6:** roll on crossfall (`rollAt`, `contactLift`, `car.roll`).
- [ ] **T7:** handbrake latched at A (`src/handbrake-latch.js`, `#handbrakeTag`).
- [ ] **T8:** `tests/smoke-peta-nyata-2.mjs`.
- [ ] Then a final whole-branch review, a full QA recheck against the contract, and branch finishing.

## Decisions that change the briefs for later tasks

These come from `progress.md`; read the full wording there.

- **R10:** graph plus shape takes more than 1.5 ms per heavy tile, so T4b is added. T5 reads the memo.
- **R11:** `KERB_RADIUS_M = 1.5`.
- **R12:** `mouths[i]` is the **arc length along the road polyline** from `arm.node`, and it can continue across joins onto the next way. T3 and T4 trim ribbons at arc length `mouth − MOUTH_OVERLAP_M` along the whole joined run.
- **R15:** kerbs lying on asphalt are judged against the ribbons as drawn, at QA for T4. T4 must give a ribbon trimmed at a mouth on a vertex a perpendicular end, with no outer miter wedge, and test it (QA D6 is still 2.11 m at 3 nodes).
- **M1 from T2 rereview-2:** `kerbs[i]` is indexed by the arm the kerb starts from. T3 and T4 must draw every kerb and never pair kerbs by index.
- **Accepted:** a kerb keeps only its longest stretch, and kerbs under the Pasupati flyover get cut while bridges are still drawn flat.
- **Known for T3 and T5:** a bridge that shares a point with a normal road is an ordinary junction, so arms can sit on different layers.

## Known issues and warnings

- **QA W3:** a GC pause of 1.1–1.5 ms sometimes lands inside a queue step, making it about 1.9 ms on 2 tiles.
- **QA W4:** `junctionGraph` after prepare is a single call of 0.60–0.63 ms.
- **Timing method:** timings were taken on a loaded machine (load 5–12). T4b must measure its step in the real queue.
- **Windows FPS gate:** the owner has not reported a result yet. If it passes, tag `peta-nyata-complete` on `969255d`. Sprint 2 stays `peta-nyata-2-code-complete` until its own FPS gate passes.
- **Deferred minors:** each is in the ledger as "minor (deferred)", for the final review.

## How to resume (works for any agent)

1. Read this file, then `.superpowers/sdd/2026-12-06-peta-nyata-2/progress.md` in full.
2. Check the state:
   ```sh
   cd /Users/isana/orca/projects/setengah-kopling && git status --short && git log --oneline -3
   cd /Users/isana/orca/projects/kemudipeta && git status --short && git log --oneline -3
   ```
   Expect HEAD at SK `7a79c12` and kemudipeta `ce8bc1b`, both trees clean.
3. Hand T2 fix round 5 to a fresh implementer. It reads `task-2-brief.md`, `task-2-corrections.md`, `task-2-verdict.md`, `task-2-report.md` (every round), `task-2-rereview-4.md` and `task-2-qa-5.md`, and works from scope items 1–6 above.
   - Work TDD, red first.
   - Run a Dago survey, then sync to SK and run both suites.
   - Commit kemudipeta first, then SK. Do not push.
   - Append a "Fix round 5" section to `task-2-report.md`.
4. Run a scoped re-review over kemudipeta `ce8bc1b..HEAD` and SK `7a79c12..HEAD`, plus a QA re-run. Write any remaining rulings to the ledger, then append "Task 2: complete …".
5. Before T3, update the T3, T4, T4b and T5 briefs with R10, R12, R15 and kerb-index M1. T4b also needs `prepareJunctionShapes`. Keep going through the plan: implementer, then review, then QA for each task.
6. At the end of the sprint, ask the owner whether they want a stakeholder report.
