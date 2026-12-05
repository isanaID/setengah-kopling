# Handoff: Peta nyata (real-world map driving), sprint 1

**Date:** 2026-12-05
**Branch:** `feat/peta-nyata` in setengah-kopling, HEAD `829be24` (clean, not pushed). kemudipeta `master` at `cfe6f42` (local only, no remote).
**Session:** 1. The owner asked to stop after Task 10. Tasks 11–12 and the final review remain.
**Phase status:** in progress. Neither `peta-nyata-code-complete` nor `peta-nyata-complete`.

---

## Completed (every task passed task review and browser QA)

| Task | What | Commits |
|---|---|---|
| 0 | Measure map services and OSM tags | `1e12ece` (setengah-kopling) |
| 1–3 | peta-inti map core in kemudipeta (tiles, terrain, roads, pack, sources with endpoint rotation R7) | kemudipeta, up to `ffe95a2` |
| 4 | kemudipeta Drive mode: builds a `.peta.zip` pack | kemudipeta `f480bf9` .. `ffe95a2` |
| 5 | AC track from a pack, golden test, seam lift by way id | kemudipeta `200dece`, `cfe6f42` |
| 6 | Vendor peta-inti into SK, active-world contract | `2ff1c6c` |
| 7 | `RealWorld` roadQuery/heightAt, R6 guard test | `59098f0`, `d6b0632` |
| 8 | Map menu: open/keep/list packs, FPS meter (F) | `4320033`, `14f7111` |
| 9 | Tile streamer, tile meshes (draped, time-boxed build), minimap, Mulai starts a map | `9d8f7ce`, `81712ca`, `1f80343`, `0187a9f` |
| 10 | Route guide in the HUD, yellow route line, B marker, D2/D3 from T9 | `9709fda`, `e1eac54`, `864fb2e`, `829be24` |

Tests: `npm test` passes 646/646 at `829be24`.

## Not started

- [ ] **Task 11:** live tiles off-pack (fetch when online, cache in IndexedDB via `mapStore.putTile/getTile`, show the map edge when offline) and an edge stop. The frame-loop guard already exists (`src/sim-halt.js`). Task 11 adds the real edge behaviour; today off-pack is empty sky.
- [ ] **Task 12:** Dago sample pack, integration smoke through the real entry point, and the **FPS gate**.
- [ ] Final whole-branch review (one fix wave), then finishing-a-development-branch, then ask the owner about a stakeholder report.

## Key decisions (full list in the ledger)

- **R6:** tile geometry moves to the session frame through lon/lat (`frame.toLonLat` → `session.toXZ`), never by an offset. This applies to physics (T7), the AC export (T5) and meshes (T9). A translation drifts 0.40 m at 37 km.
- **R7:** an Overpass failure that can be retried rotates to the next endpoint immediately, keeping a gap of at least 1 s. The 2/4/8 s backoff applies only between full cycles, for up to 4 cycles.
- **T9:** the road mesh is draped on the ground grid with a 0.05 m lift. Crossing priority comes from triangle order in one road mesh per tile (2 draw calls per tile), and the lines are Lambert-lit. The tile build runs in a time-boxed queue (~4 ms per frame, `src/time-boxed-queue.js`). `view.tiles.buildStep()` replaced `buildNext()`.
- **T10:** the route guide takes the flat `session.route` Float64Array. `arrowH` is absolute, and the CSS rotation is `car.h − arrowH` (verified). On loop routes, only a jump of more than total/2 (the seam) is ignored. A full lap driven backwards that finishes at A is accepted.
- Esc on a map ends the map run (no pause). The menu car pose lives in `menuPose()` (scenario.js), with a test.

## Known issues, parked for the final review

- **FPS gate risk:** on the Mac, one frame of 35.4 ms appeared in 1 of 2 runs at `0187a9f` (otherwise the max was 17–30 ms). On Windows the per-tile build may take longer. If tiles cause hitches, split `buildStep` units smaller.
- Before merge: add the fflate MIT licence notice (vendored `vendor/fflate.module.js`).
- No delete and no size limit for saved packs. The whole zip is decoded twice on the main thread (T8 M5). A double drop can add a duplicate row (M6). No automated tests for map-store or map-menu (M7). No versionchange handler (M8). Store-failure text is confusing (M3).
- No test pins one tile per frame (T9 M5). No automated test for D2/D3 (T10 M2). Minimap test readability (T10 M4).
- `buildScene` (world-scene.js) is 96 lines and `Examiner.update` is 80 lines; both were long before this sprint.
- Visual: end-cap wedges where OSM ways join; ribbon folds at sharp bends; a dash along the route is drawn over wider asphalt at junctions; no car roll on crossfall (wheels sink 0.14 m on a 10% crossfall).
- The car rolls away from A on a slope in neutral (nothing holds it).
- At 375 px the minimap and dash overlap by 15 px (pre-existing). Shift+F toggles the FPS box. In tiny windows (≤ 800 px) the warning line can cover the FPS box.
- TrafficView leak: `car-mesh.js:115` never disposes removed meshes (pre-existing).
- kemudipeta: a pre-existing CSV/formula injection in `ets2-kit.js` to report. Deferred T4 minors: no tile cap in drive-pack, the Drive card label, untested job wiring.

## Waiting on the owner

1. **Baseline FPS on the roundabout on the Windows PC:** press F, drive for 2 minutes, and write the number in `docs/superpowers/evaluations/2026-12-05-peta-nyata-fps.md`. Task 12's gate needs it: average FPS on the map ≥ 90% of the baseline, and no frame over 33 ms when crossing a tile edge, on a 5 km lap at 80 km/h.
2. Install a multi-tile Drive AC track in Content Manager and check that the car spawns at A on the road.
3. In normal Chrome, confirm real popup blocking and a delayed download for "Drive in Setengah Kopling".
4. Still from the cockpit sprint: the Windows FPS result before tagging `kokpit-complete`.

## Context for next session

- **Plan:** `docs/superpowers/plans/2026-12-05-peta-nyata.md`
- **Spec:** `docs/superpowers/specs/2026-12-05-peta-nyata-design.md`
- **Contract:** `docs/superpowers/contracts/2026-12-05-peta-nyata-contract.md`
- **Evaluation:** `docs/superpowers/evaluations/2026-12-05-peta-nyata-task0.md`
- **SDD ledger (source of truth for progress and rulings):** `.superpowers/sdd/2026-12-05-peta-nyata/progress.md`. Per-task briefs, verdicts, reports, reviews and QA files are in the same folder (git-ignored).
- **Sample packs:** `.playwright-mcp/task4/dl/dago-qa.peta.zip` (7 tiles, route 1289 m), `r7-qa.peta.zip` (2 tiles).

## How to resume

1. Read this handoff, then the ledger `progress.md` (its last lines say Task 10 is complete).
2. `git log --oneline -15` on `feat/peta-nyata` should show `829be24` at HEAD.
3. Continue with subagent-driven-development at **Task 11**:
   - `scripts/task-brief <plan> 11`, then brief-verify-agent, then controller → lines, then tdd-build-agent;
   - after that, code-reviewer (opus) and qa-evaluation-agent (opus), with up to 3 fix rounds.
   - The Task 11 brief needs the carried ruling: today's frame-loop guard is `sim-halt.js`; Task 11 adds the edge stop and live tiles.
4. Dev commands:
   - SK server: `ccd start sk-8765 bash -c 'cd /Users/isana/orca/projects/setengah-kopling && bunx serve -l 8765 .'`
   - kemudipeta: `ccd start kemudipeta-dev bash -c 'cd /Users/isana/orca/projects/kemudipeta/app && npx vite --port 5173 --strictPort'`
   - Tests: `timeout -k 10s 600s npm test </dev/null >/tmp/sk.log 2>&1`
   - In browser QA, always disable the HTTP cache over CDP (`Network.setCacheDisabled`).
   - Give each QA agent its own port: two agents competing for one Playwright MCP browser fail with "Browser is already in use".
