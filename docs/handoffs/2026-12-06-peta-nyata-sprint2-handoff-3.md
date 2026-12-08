# Handoff: map sprint 2 (tidy junctions, roll, start handbrake), session 3

**Date:** 2026-12-06 (written 23:12 WIB)
**Branch:** `feat/peta-nyata-2` in both repos
**Previous handoffs:** `docs/handoffs/2026-12-06-peta-nyata-sprint2-handoff.md`, `...-handoff-2.md`

Two repos:

- **Setengah Kopling (SK):** `/Users/isana/orca/projects/setengah-kopling`. Plain ES modules, no build. Tests: `node --test "tests/*.test.js"`.
- **kemudipeta:** `/Users/isana/orca/projects/kemudipeta`. Shared map core in `app/src/js/peta-inti/`, tests in `app/tests/peta-inti/`. Tests: `cd app && npm test`.
- **Sync:** SK carries a copy of the core in `vendor/peta-inti/`, made by `scripts/sync-peta-inti.sh` (needs a clean kemudipeta tree). Never edit `vendor/peta-inti/` by hand.

---

## Git state at handoff

SK (before committing this handoff file):
```
$ git status --short
(empty, clean)
$ git diff HEAD --stat
(empty)
HEAD c60cfa9 fix: keep asphalt under sharp-bend clamps (T3 round 1)
```

kemudipeta:
```
$ git status --short
(empty, clean)
HEAD e3b0e55 fix: junction wedges by arc position, join wedges, width class (Task 2 fix round 5)
```

Nothing is pushed in either repo; no PRs. Do not push or merge without the owner's approval.

## Background process (leave running)

- **`sk-lan`:** static server for SK on the LAN, used by the owner, at http://192.168.110.21:8080 (`bunx serve -l tcp://0.0.0.0:8080 .`).
  - Check: `ccd status | grep sk-lan`, `ccd logs sk-lan`
  - Stop (only if the owner asks): `ccd stop sk-lan`
  - Restart from the SK root: `ccd start sk-lan bunx serve -l tcp://0.0.0.0:8080 .`

## Sprint documents

- Intent: `docs/superpowers/intents/2026-12-06-peta-nyata-2-intent.md`
- Spec: `docs/superpowers/specs/2026-12-06-peta-nyata-2-design.md`
- Plan: `docs/superpowers/plans/2026-12-06-peta-nyata-2.md` (tasks T0–T8; T4b added by ruling R10)
- Contract: `docs/superpowers/contracts/2026-12-06-peta-nyata-2-contract.md`
- Task 0 measurements / camera spots: `docs/superpowers/evaluations/2026-12-06-peta-nyata-2-task0.md`
- Screenshots: `.playwright-mcp/sprint2-before/`, `.playwright-mcp/sprint2-task3/` (T3 QA, incl. `scripts/lines-bare.mjs`)
- **Working folder (git-ignored):** `.superpowers/sdd/2026-12-06-peta-nyata-2/`
  - `progress.md` = ledger with every ruling R1–R27 and the task log. **Read it first.**
  - `task-N-brief.md`, `-verdict.md`, `-report.md`, `-review*.md`, `-rereview-*.md`, `-qa*.md` per task.
  - `global-constraints.md`: files ≤ 800 lines, functions < 50 lines, queue step ≤ ~1 ms, etc.
  - Saved diffs: `review-<base>..<head>.diff`.

## Completed

- [x] **T0** Dago measurements, camera spots, top-down QA camera — SK `19c93e6`, `f5e2b6b`, `9a07262`.
- [x] **T1** junction graph + bridge/layer tags — kemudipeta `2f41418`, SK `37ea512`.
- [x] **T2** junction shape (`junctionShape`, `prepareJunctionShapes`) — kemudipeta `8a2ccdc`…`e3b0e55` (5 fix rounds), SK `502950a`…`25e59f5`. Re-review 5 approved (0C/0I/3M), QA run 6 PASS. Remaining minors carried into later tasks as R22–R24.

## In progress: T3, way joins and sharp bends (`src/tile-junctions.js`)

- **Commits:** implementation `0b2dca8`, fix round 1 `c60cfa9` (round 1 of 5 used).
- **Files:** `src/tile-junctions.js` (new), `src/ribbon-folds.js` (new, round 1), `src/tile-geometry.js`, `tests/tile-junctions.test.js`, `tests/tile-geometry.test.js`, `tests/tile-geometry-folds.test.js` (new, round 1).
- **History:** review `task-3-review.md` → spec ✅, quality Approved (3 minors). QA `task-3-qa.md` → FAIL (T1: fold clamp cut asphalt holes, edge lines on grass at spot 9, 13 and 4 more places). Ruling R26 set the round-1 scope.
- **Round 1 result (implementer's numbers, `task-3-report.md` "Fix round 1"):** 727/727 tests; QA `lines-bare.mjs` 76 → 0; BASE asphalt uncovered 73.58 m² → 0.008 m² (float); spot 9 = 93/0, spot 10 = 78/0; route dash at different-class joins removed; startIn fixture strengthened; 49 down-facing asphalt triangles left, all within 6 m of an open run end (accepted by R27).
- **Next:** scoped re-review over SK `0b2dca8..c60cfa9` (diff saved as `review-0b2dca8..c60cfa9.diff`) **and** a QA re-run (full suite once, `lines-bare.mjs`, uncovered-area check vs `25e59f5`, spot 9/10 numbers, Step 8 screenshots at join and bend spots, seat + top view via `window.__sim.topView(x, z, heightM)`). Both reports go to `task-3-rereview-1.md` and `task-3-qa-2.md`. If clean, append "Task 3: complete …" to `progress.md`. If not, fix round 2 (max 5 rounds; after a 3rd failure on the same gate, stop and escalate to the owner with a diagnosis).

## Not started

- [ ] **T4** `src/junction-geometry.js` (`triangulateRing`, `trimRun`, `junctionSteps`), junction asphalt and kerb lines in `tileGeometry`.
- [ ] **T4b** (R10, R25) compute `prepareJunctionShapes` / `junctionGraph` / per-junction `junctionShape` in steps inside `tileGeometrySteps` / the time-boxed queue, each step ≤ 1 ms (reviewer measured max 0.69 ms per step with this split; today one sync step takes 12–21 ms).
- [ ] **T5** RealWorld `junctions()`, `junctionAt()`, `junction` field on RoadAnswer.
- [ ] **T6** roll on crossfall. Touches `src/real-world.js` like T5 → serial after T5.
- [ ] **T7** handbrake latched at A (`src/handbrake-latch.js`, `src/main.js`, `index.html`, `src/style.css`). No file overlap with T3–T5 in the plan; can become a parallel worker in its own worktree once the T4b brief shows it does not touch `src/main.js`.
- [ ] **T8** `tests/smoke-peta-nyata-2.mjs`.
- [ ] Final whole-branch review, full QA recheck against the contract, branch finishing; then ask the owner whether they want a stakeholder report.

## Decisions that change later briefs (full text in `progress.md`)

- **R12:** `mouths[i]` = arc length along the road polyline from `arm.node`, may continue across joins; T4 trims joined runs at `mouth − MOUTH_OVERLAP_M` along the whole run (T3 runs carry source roads + arc offsets for this).
- **R15 amended by R17:** T4 keeps the renderer's miter everywhere (no perpendicular-end special case); the core keeps wedges by arc position.
- **R18:** one width rule everywhere: `Math.round(width)` (= `widthClass`).
- **R20:** never edit a roads array or `pts` in place after the core has seen it (cached per array).
- **R22:** closed way merged across its closing point (done in T3, road 76 at `2859:1000`).
- **R23:** stub keeps arm width past a same-class width change (0.45 m in a synthetic case, 4 joins on Dago) — T4 QA watches.
- **R24:** core shape is float-sensitive (±1e-9 m per point changes 560/1325 Dago junctions). T4 Step 4 must run the tile-edge check on real Dago edge junctions from both tiles (B shifted 0.05 m); if rings/kerbs differ visibly, add a core robustness task in kemudipeta before T4 closes.
- **R25:** frame drop on tile load accepted on the branch until T4b.
- **R27:** down-facing triangles near open run ends accepted (culled); T4 QA recounts after mouth trimming.
- **Kerbs:** draw every kerb; never pair `kerbs[i]` with arms by index.
- T4b brief must say: loop `prepareJunctionShapes(tile.roads)` until true, then `junctionGraph`, then `junctionShape` per node, same array.

## Known issues and warnings

- Garbage-collection pauses can push a single queue step to ~2 ms (QA W3) — T4b measures in the real queue.
- `scripts/measure-junctions.mjs` timing column hides the junction cost (it reuses the memo on the same tile object) — measure with fresh tile objects.
- Windows FPS gate from sprint 1 still not reported by the owner. If it passes, tag `peta-nyata-complete` on `969255d`. Sprint 2 stays at most `peta-nyata-2-code-complete` until its own FPS gate passes.
- Deferred minors are in the ledger as "minor (deferred)" for the final review.

## How to resume (works for any agent)

1. Read this file, then `.superpowers/sdd/2026-12-06-peta-nyata-2/progress.md` in full.
2. Check state:
   ```sh
   cd /Users/isana/orca/projects/setengah-kopling && git status --short && git log --oneline -3
   cd /Users/isana/orca/projects/kemudipeta && git status --short && git log --oneline -1
   ```
   Expect SK HEAD at this handoff commit on top of `c60cfa9`, kemudipeta at `e3b0e55`, both clean.
3. Run the T3 re-review (read-only reviewer) and the T3 QA re-run (execution-only, no code edits) described under "In progress". Wrap long commands: `timeout -k 10s 600s bash -c '<cmd>' </dev/null >/tmp/<name>.log 2>&1`, then read the log. Run the full suite only once at a time.
4. Close T3 in the ledger, then write the T4 brief (plan "### Task 4" + R12, R17, R18, R20, R23, R24, R27, kerb rule), have its claims checked, and continue: implementer → review → QA per task, one task at a time.
5. At sprint end, ask the owner about a stakeholder report.
