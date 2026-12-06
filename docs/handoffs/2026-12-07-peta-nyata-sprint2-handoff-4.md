# Handoff: map sprint 2 (tidy junctions, roll, start handbrake), session 4

**Date:** 2026-12-07 (written 01:55 WIB)
**Branch:** `feat/peta-nyata-2` in both repos
**Previous handoffs:** `docs/handoffs/2026-12-06-peta-nyata-sprint2-handoff.md`, `-handoff-2.md`, `-handoff-3.md`

Two repos:

- **Setengah Kopling (SK):** `/Users/isana/orca/projects/setengah-kopling`. Plain ES modules, no build. Tests: `node --test "tests/*.test.js"`.
- **kemudipeta:** `/Users/isana/orca/projects/kemudipeta`. Shared map core in `app/src/js/peta-inti/`, tests `cd app && npm test`.
- SK carries a copy of the core in `vendor/peta-inti/` (made by `scripts/sync-peta-inti.sh`). Never edit `vendor/peta-inti/` by hand.

---

## Git state at handoff

SK, before committing this handoff file. **The working tree holds UNCOMMITTED fix-round-1 code for Task 4. Do not discard it.**
```
$ git status --short
 M src/junction-geometry.js
 M src/tile-geometry.js
 M src/tile-junctions.js
 M tests/junction-geometry.test.js
 M tests/tile-geometry-junctions.test.js
$ git diff HEAD --stat
 src/junction-geometry.js              | 193 ++++++++++++++++++++++---------
 src/tile-geometry.js                  | 169 +++++++++++++++++++--------
 src/tile-junctions.js                 |  30 +++--
 tests/junction-geometry.test.js       |  99 +++++++++++++++-
 tests/tile-geometry-junctions.test.js | 212 ++++++++++++++++++++++++++++++++--
 5 files changed, 577 insertions(+), 126 deletions(-)
HEAD 4d28bc2 feat: draw junctions from the junction graph, stop markings at the mouth
```
(This handoff file is committed on top of 4d28bc2 with a pathspec; the five files above stay uncommitted.)

kemudipeta: clean, HEAD `e3b0e55`.

Nothing pushed in either repo; no PRs. Do not push or merge without the owner's approval.

## Background process (leave running)

- **`sk-lan`**: static server for SK on the LAN, used by the owner: http://192.168.110.21:8080 (`bunx serve -l tcp://0.0.0.0:8080 .`).
  - Check: `ccd status | grep sk-lan` and `ccd logs sk-lan`
  - Stop (only if the owner asks): `ccd stop sk-lan`
  - Restart from the SK root: `ccd start sk-lan bunx serve -l tcp://0.0.0.0:8080 .`
- No agents or other servers are open.

## Sprint documents

- Intent `docs/superpowers/intents/2026-12-06-peta-nyata-2-intent.md`, spec `docs/superpowers/specs/2026-12-06-peta-nyata-2-design.md`, plan `docs/superpowers/plans/2026-12-06-peta-nyata-2.md` (T0–T8 + T4b), contract `docs/superpowers/contracts/2026-12-06-peta-nyata-2-contract.md`, Task 0 eval/camera spots `docs/superpowers/evaluations/2026-12-06-peta-nyata-2-task0.md`.
- Working folder (git-ignored): `.superpowers/sdd/2026-12-06-peta-nyata-2/`
  - `progress.md` = ledger with every ruling R1–R30 and the task log. **Read it first.**
  - Task 4 files: `task-4-brief.md`, `task-4-verdict.md` (30 blocks, all with controller → lines), `task-4-report.md`, `task-4-review.md`, `task-4-qa.md`, `task-4-fix1-brief.md` (R28), **`task-4-fix1-progress.md` (exact state + remaining steps of round 1)**.
  - `global-constraints.md`: files ≤ 800 lines, functions < 50 lines, queue step ≤ ~1 ms.
- Screenshots: `.playwright-mcp/sprint2-task3b/` (T3 QA 2), `.playwright-mcp/sprint2-task4/` (T4 QA, with `results/` and `scripts/`).

## Completed

- [x] **T0** measurements, camera spots, top-down camera — SK `19c93e6`, `f5e2b6b`, `9a07262`.
- [x] **T1** junction graph + bridge/layer tags — kemudipeta `2f41418`, SK `37ea512`.
- [x] **T2** junction shape — kemudipeta `8a2ccdc`…`e3b0e55`, SK `502950a`…`25e59f5`.
- [x] **T3** way joins and sharp bends — SK `0b2dca8`, fix round 1 `c60cfa9`. Re-review 1 clean (0C/0I/4M deferred, `task-3-rereview-1.md`), QA 2 PASS (`task-3-qa-2.md`: 727/727, lines-bare 0, BASE asphalt lost 0 m², spots 9/10/13 = 93/0, 78/0, 96/0).

## In progress: T4, junction surfaces and mouth trim

- **Implementation** `4d28bc2` (749/749 tests). Review: spec ❌, 1C/1I/5M. QA: FAIL. Details in ledger.
  - C1: `endRanges` trimmed ordinary T stems past the mouth → 15 grass wedges, 26.3 m², worst at route roundabout join `2870:994`.
  - QA regression: Mochtar flyover edge lines hidden under 18 junction rings (~175 m).
- **Fix round 1 of 5** (scope R28 + R29 + R30): code is in the working tree (uncommitted), targeted `node --test tests/junction-geometry.test.js tests/tile-geometry-junctions.test.js` = 84/84 at stop time.
  - Done: item 1 (C1 wedges 26.32 → 0 m²), item 3/R29 (flyover 174.75 m visible again), item 4 (edge-line gaps at bend-vertex mouths 78 → 0), item 5 (kerb ends: off-ring 3 → 0), M1, M3–M5.
  - **Remaining, in order** (full list in `task-4-fix1-progress.md` "Remaining"):
    1. **R30**: cut a run's markings inside a ring it is trimmed by (its own ring), also on 'over' parts (~12.96 m on 43 over parts now draw over junction asphalt). R29 'over' drawing stays only for rings the run is not a member of. Add a test red on the current tree.
    2. Mutation battery for brief item 2, mutants (a)–(d), in a `mktemp -d` copy of the working tree; each red for the right reason; delete the sandbox.
    3. Step timing check (non-tileJunctions steps ≤ ~1 ms, tileJunctions one step under R25), with fresh tile objects.
    4. Correct the wrong "0 uncovered" claim at `docs/superpowers/evaluations/2026-12-06-peta-nyata-2-task0.md:135`.
    5. Check every function < 50 lines (files are all < 800).
    6. Full suite once: `timeout -k 10s 600s bash -c 'node --test "tests/*.test.js"' </dev/null >/tmp/t4r1-suite.log 2>&1`, then read the tail.
    7. Commit `fix: no grass behind trimmed run ends, flyover lines on top (T4 round 1)`. Append "## Fix round 1" to `task-4-report.md`.
  - Then: scoped re-review over `4d28bc2..<new sha>` → `task-4-rereview-1.md`, and QA re-run → `task-4-qa-2.md`.
    - QA must recheck the C1 spots: (350.5, −1512.5), (−325.6, 1999.9), (−706.8, 1836.4), (−319.3, 1973.4).
    - QA must recheck the flyover, and the 3 R29 spots where a restored centreline crosses a ring: road 102 at (−326.5, 1974.2), road 135 at (−710.3, 1879), road 98 at (−249.5, 478).
    - QA must confirm no markings show inside junction asphalt (R30).
  - If clean, add "Task 4: complete …" to `progress.md`. Otherwise run fix round 2 (max 5 rounds; after a 3rd failure on the same gate, stop and escalate to the owner with a diagnosis).

## Not started

- [ ] **T4b** (R10, R25) split the `tileJunctions` work into ≤ 1 ms queue steps inside `tileGeometrySteps` (prepare loop, then graph, then per-junction shape; heaviest tile ~14 ms today). The brief must say: loop `prepareJunctionShapes(tile.roads)` until true, then `junctionGraph`, then `junctionShape` per node, on the same array. Name the files it touches; if `src/main.js` is not among them, T7 can run as a parallel worker in its own worktree.
- [ ] **T5** RealWorld `junctions()`, `junctionAt()`, `junction` field on RoadAnswer.
- [ ] **T6** roll on crossfall (shares `src/real-world.js` with T5, so it runs after T5).
- [ ] **T7** handbrake latched at A (`src/handbrake-latch.js`, `src/main.js`, `index.html`, `src/style.css`).
- [ ] **T8** `tests/smoke-peta-nyata-2.mjs`.
- [ ] Final whole-branch review, full QA recheck against the contract (it must recheck MUST "Tepi petak", see R24 below), branch finishing; then ask the owner whether they want a stakeholder report.

## Decisions this session (full text in `progress.md`)

- **R28**: T4 round 1 scope.
  - Must: C1 (the ring-exit trim applies only where no arm trim covers; the coverage check samples the whole area), I1 (mutant tests), flyover lines.
  - Should: concern 1 (edge-line ends on the ring mouth edge; asphalt miter unchanged), concern 2 (kerb ends), M1–M5.
  - Parked: concern 3 / R24. Tile-edge junction differences reach 1.91 m because the 20 m margin cuts an arm road short; they are not visible in QA at 10 m. This is core backlog, and the final QA rechecks "Tepi petak".
  - Accepted: 684 down-facing asphalt triangles (culled, no hole) and kerb inside asphalt (2.98 m, not visible).
- **R29**: the Dago pack has no bridge/layer fields (0 of 2171 roads). The lines of a run that overlaps a ring without being trimmed by it are drawn after junction asphalt, as in BASE. The bridge/layer>0 rule is kept for packs that carry the sprint-2 fields.
- **R30**: a run's markings never draw over junction asphalt inside its own ring. M2's hidden own-ring marks (25.14 m) are accepted.
- The fix brief was not sent back to brief verification. Its claims are measured findings from the review and QA.

## Known issues and warnings

- The frame drop on tile load is accepted until T4b (R25). The longest step is ~14–16 ms.
- Windows FPS gate from sprint 1 is still not reported by the owner. If it passes, tag `peta-nyata-complete` on `969255d`. Sprint 2 stays at most `peta-nyata-2-code-complete` until its own FPS gate passes.
- Overpass hosts often return 502/504; tiles outside the Dago pack may not load (R8 console filter).
- Deferred minors are in the ledger as "minor (deferred)" for the final review.

## How to resume (works for any agent)

1. Read this file, then `.superpowers/sdd/2026-12-06-peta-nyata-2/progress.md` (whole) and `task-4-fix1-progress.md`.
2. Check state:
   ```sh
   cd /Users/isana/orca/projects/setengah-kopling && git status --short && git log --oneline -3
   cd /Users/isana/orca/projects/kemudipeta && git status --short && git log --oneline -1
   ```
   Expected: SK HEAD = this handoff commit on top of `4d28bc2`, with the 5 modified files listed above; kemudipeta clean at `e3b0e55`.
3. Re-run the targeted tests to confirm the tree: `timeout -k 10s 300s bash -c 'node --test tests/junction-geometry.test.js tests/tile-geometry-junctions.test.js' </dev/null >/tmp/t4r1-targeted.log 2>&1` (expect 84 pass).
4. Finish fix round 1 steps 1–7 above. A fresh implementer reads `task-4-fix1-brief.md`, `task-4-fix1-progress.md`, `task-4-review.md`, `task-4-qa.md`; the verdict `task-4-verdict.md` still binds. Wrap long commands in `timeout -k 10s <N>s bash -c '<cmd>' </dev/null >/tmp/<name>.log 2>&1`, read logs, and run the full suite one at a time only.
5. Re-review (read-only) and QA (execution-only, screenshots via `window.__sim.topView(x, z, heightM)`) in parallel; close T4; then write the T4b brief and continue implementer → review → QA, one task at a time.
6. At sprint end, ask the owner about a stakeholder report.
