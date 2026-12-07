# Handoff: map sprint 2 (tidy junctions, roll, start handbrake), session 5

**Date:** 2026-12-07 (written 10:25 WIB)
**Branch:** `feat/peta-nyata-2` in both repos
**Previous handoffs:** `docs/handoffs/2026-12-06-peta-nyata-sprint2-handoff.md`, `-handoff-2.md`, `-handoff-3.md`, `docs/handoffs/2026-12-07-peta-nyata-sprint2-handoff-4.md`

Two repos:

- **Setengah Kopling (SK):** `/Users/isana/orca/projects/setengah-kopling`. Plain ES modules, no build. Tests: `node --test "tests/*.test.js"`.
- **kemudipeta:** `/Users/isana/orca/projects/kemudipeta`. Shared map core in `app/src/js/peta-inti/`, tests `cd app && npm test`.
- SK carries a copy of the core in `vendor/peta-inti/`, made by `scripts/sync-peta-inti.sh`. Never edit `vendor/peta-inti/` by hand.

---

## Git state at handoff

- **SK:** clean working tree. HEAD is `89668c7` (revert of round 3), and this handoff commit sits on top of it. The code under `src/` and `tests/` is identical to `ec5fa10`. Full suite: 778/778 (run 10:05).
- **kemudipeta:** clean, HEAD `e3b0e55`.
- Nothing is pushed and there are no PRs. Do not push or merge without the owner's approval.

## Background process (leave running)

- **`sk-lan`** is the static server for SK on the LAN, at http://192.168.110.21:8080 (`bunx serve -l tcp://0.0.0.0:8080 .`). The owner uses it.
  - Check: `ccd status | grep sk-lan`.
  - Restart from the SK root: `ccd start sk-lan bunx serve -l tcp://0.0.0.0:8080 .`
- The other `ccd` jobs (dai-*, kdg-*) belong to other projects. Do not touch them.
- No agents are open.

## Sprint documents

- **Plan and design:**
  - Intent: `docs/superpowers/intents/2026-12-06-peta-nyata-2-intent.md`
  - Spec: `docs/superpowers/specs/2026-12-06-peta-nyata-2-design.md`
  - Plan: `docs/superpowers/plans/2026-12-06-peta-nyata-2.md` (T0–T8 + T4b)
  - Contract: `docs/superpowers/contracts/2026-12-06-peta-nyata-2-contract.md`
  - Task 0 evaluation and camera spots: `docs/superpowers/evaluations/2026-12-06-peta-nyata-2-task0.md`
- **Working folder** (git-ignored): `.superpowers/sdd/2026-12-06-peta-nyata-2/`
  - `progress.md` is the ledger, with rulings R1–R39. **Read it first, especially "Session 5".**
  - Task 4 files:
    - briefs: `task-4-fix1-brief.md`, `task-4-fix1-resume-brief.md`, `task-4-fix2-brief.md`, `task-4-fix3-brief.md`
    - re-reviews: `task-4-rereview-1..3.md`
    - QA reports: `task-4-qa.md`, `task-4-qa-2..4.md`
    - blocker: `task-4-blocker.md`
    - implementer report: `task-4-report.md`
  - `osm-bridges-dago-2026-12-07.json` is the result of the Overpass query that proves OSM tags the Mochtar flyover as `bridge`, `layer=1`.
- **QA evidence:** `.playwright-mcp/sprint2-task4b/`, `sprint2-task4c/` and `sprint2-task4d/`. Each has `scripts/`, `results/` and `pairs/`. The gap counter is `edgegap2.mjs`.

## Completed

- [x] **T0–T3**: see handoff-4.
- [x] **T4** junction surfaces and mouth trim: SK `4d28bc2`, then fix rounds 1 (`7c9f182`) and 2 (`ec5fa10`). Round 3 (`37c837b`) was reverted in `89668c7` (R38).
  - **Holds:**
    - C1 grass wedges: 0.
    - Dago lost asphalt vs BASE: 30.11 m², down from 67.01.
    - Mochtar flyover edge lines: 177.6 m visible.
    - R30, a road's own-ring lines under junction asphalt: 0 m.
    - Kerb off asphalt: 0.
    - Corner gaps ≥ 1 m: 0.
    - Non-tileJunctions steps ≤ ~0.8 ms.
  - **Accepted:** 8 corner gaps ≤ 0.4 m that BASE does not have. They are visible from top view at 10 m only, not from the seat (R38).

## Next up (in order)

1. **T4c: rebuild the Dago pack (owner decision R36).** This is a new task. Write a brief, run brief-verify, then implementer, review and QA.
   - **Premise, measured:** OSM tags the flyover `bridge`, `layer=1` (9 trunk ways + 6 trunk_links). Only the shipped pack lacks those tags, because it was built on 2026-12-06 before T1.
   - **First check:** confirm that the kemudipeta pack writer serialises `bridge`/`layer`. The vendored `roads.js` parses them, but `pack.js`/`tiles.js` have no grep hit.
   - **Rebuild steps** (the exact recipe is in `assets/maps/README.md`):
     1. Run `npx vite` in `kemudipeta/app` and open it in a browser (Playwright).
     2. Choose **Drive**, set the corridor to 300, click A (107.6133, −6.8936) and B (107.6185, −6.8669), name it `Dago`.
     3. Press **Build it**, then **Download map pack**.
     4. Replace `assets/maps/dago.peta.zip`, and update the README (date, size, tile count, route length) and `tests/sample-maps.test.js` if counts change.
   - Overpass often returns 502/504. Retry with backoff; `overpass.kumi.systems` answered today.
   - **Draw rule change:** lines of OTHER roads inside a junction ring are drawn under junction asphalt (hidden), except bridge/`layer > 0` runs. Remove the R29/R32 geometric lift. R30 stays.
   - **Then re-measure on the new pack:**
     - the Task 0 baselines and camera spots (`scripts/measure-junctions.mjs`, eval file);
     - QA rechecks the flyover, the 3 R29 centreline spots and the 5 parallel-way spots.
     - Expect OSM drift since 2026-12-06: road counts and positions can change.
2. **T4b** (R10, R25): split `tileJunctions` (13.9–15.5 ms on the heaviest tile today) into ≤ 1 ms queue steps inside `tileGeometrySteps`.
   - The loop is `prepareJunctionShapes(tile.roads)` until it returns true, then `junctionGraph`, then `junctionShape` per node.
   - The brief names its files. If `src/main.js` is not among them, T7 can run as a parallel Orca worker.
3. **T5** RealWorld `junctions()`, `junctionAt()`, and the `junction` field on RoadAnswer.
4. **T6** roll on crossfall. It runs after T5 because both touch `src/real-world.js`.
5. **T7** handbrake latched at A: `src/handbrake-latch.js`, `src/main.js`, `index.html`, `src/style.css`.
6. **T8** `tests/smoke-peta-nyata-2.mjs`.
7. **Sprint close:**
   1. Final whole-branch review.
   2. Full QA recheck against the contract, including MUST "Tepi petak" (R24/R28).
   3. Branch finishing.
   4. Ask the owner about a stakeholder report.
   5. Then raise the road-width measurement (R39) before sprint 3.

## Key decisions this session (full text in `progress.md`)

- **R30:** a road's markings never draw over junction asphalt inside its own ring, including on 'over' parts. They are drawn under the asphalt (R31 accepts drawing under instead of cutting).
- **R32:** amends R29. The lift is restricted to stretches inside foreign rings. It was never implemented: the rule was frozen, then superseded by R36.
- **R33/R36 (owner):** option A. Rebuild the pack with bridge/layer tags and hide foreign lines in rings except bridges.
- **R34/R35/R37:** the corner-gap gate rules, and the attack-the-premise tests. Round 2's premise was refuted (the cause was mouthFolds skew), and round 3's was partly held (core kerb cut-back).
- **R38 (owner):** after 3 failed rounds on the corner-line gate, revert round 3 and keep round 2.
  - **Core backlog item:** kerbs from kemudipeta should carry their partner edge-line end point, so the corner join is owned by construction.
  - **Why:** distance-based joins drew ≥ 9 wrong lines (`task-4-blocker.md`).
- **R39 (owner):** after sprint 2, measure the real widths of the main Dago roads from satellite imagery against the pack. 1,627 of 1,809 ways (90 %) use class-default widths. This is saved in project memory as `ukur-lebar-jalan`.

## Known issues and warnings

- **Frame drop on tile load:** accepted until T4b (R25).
- **Windows FPS gates:** the owner has not reported sprint 1's gate yet. Sprint 2 stays at most `peta-nyata-2-code-complete` until its own FPS gate passes.
- **Agent panels:** teammate panel creation failed this session ("Could not determine current tmux pane/window", "Timed out waiting for the Orca runtime"). Plain background subagents (no `name`) worked. Try a teammate first, and fall back if it fails.
- **Shell:** the Bash shell is zsh, so unquoted `$VAR` does not word-split. One implementer's mutant runner silently ran no tests because of it. Say so in briefs.
- **Deferred minors:** listed in the ledger as "minor (deferred)" for the final review.
  - The Task 4 ones: the 8 corner gaps, the dash pattern restart on 10 over parts, and report wording.

## How to resume (works for any agent)

1. Read this file, then `.superpowers/sdd/2026-12-06-peta-nyata-2/progress.md` from "Session 5" on, then `task-4-blocker.md`.
2. Check the state:
   ```sh
   cd /Users/isana/orca/projects/setengah-kopling && git status --short && git log --oneline -3
   cd /Users/isana/orca/projects/kemudipeta && git status --short && git log --oneline -1
   ```
   Expected: SK clean, with this handoff commit on top of `89668c7`. kemudipeta clean at `e3b0e55`.
3. Write the T4c brief (pack rebuild + draw rule) and dispatch brief-verify. Then run implementer → re-review + QA in parallel, one task at a time, with at most 3 rounds per task before escalating to the owner.
4. Wrap long commands in `timeout -k 10s <N>s bash -c '<cmd>' </dev/null >/tmp/<name>.log 2>&1`, and run the full suite one at a time only.
