# Handoff: Real-world map, sprint 2 (tidy junctions) then sprint 3 (AI traffic on OSM)

**Date:** 2026-12-06
**Branch now:** `feat/peta-nyata-2`, created from `origin/main` `1354dc6` (the merge of **PR #13**, merged 2026-12-06). This handoff is its only commit; not pushed.
**Tag:** local `peta-nyata-code-complete` on `969255d` (not pushed).
**Session:** opens two new sprints (2 and 3). Each sprint goes through its own design, plan, contract and review loop, one sprint per session (CLAUDE.md §8).

---

## Where sprint 1 ended

Sprint 1 (Tasks 0–12 + final whole-branch review + one fix wave) is complete in code. Full record: `docs/handoffs/2026-12-05-peta-nyata-handoff.md` (sprint 1) and the ledger `.superpowers/sdd/2026-12-05-peta-nyata/progress.md` (git-ignored, kept until the owner has read the rulings; 41 rulings, every parked finding).

- `npm test` 705/705 at `969255d`; kemudipeta `app/` 127/127; integration smoke `tests/smoke-peta-nyata.mjs` 10/10.
- Phase status: **`peta-nyata-code-complete`**. `peta-nyata-complete` waits for the owner's Windows FPS gate.

## Running in parallel: owner (not the agent)

The owner runs the FPS checks on the Windows PC while the agent builds sprint 2:

1. Cockpit sprint: the Windows FPS result, then tag `kokpit-complete`.
2. Real-world map gate, steps in `tests/smoke-peta-nyata.md`: roundabout baseline FPS into `docs/superpowers/evaluations/2026-12-05-peta-nyata-fps.md`; Dago A→B→A at 80 km/h; wait 10 s after Mulai without driving, note "sejak mulai"; note it again at the end. Pass = average FPS ≥ 90% of the baseline and the count unchanged.
3. Install a multi-tile Drive AC track in Content Manager and check the spawn at A.

**If the gate fails:** the plan says move tile mesh building to a Web Worker (one extra task through the normal review loop), never relax the limit. That task touches `src/tile-mesh.js` / `src/tile-geometry.js`, the same files sprint 2 changes, so it goes **first**, before more sprint 2 work lands. Ask the owner for the result at the start of each session.

**If it passes:** tag `969255d` as `peta-nyata-complete` (the local `peta-nyata-code-complete` tag sits on the same commit) and push the tag if the owner wants it.

## Not started

- [ ] **Sprint 2: tidy junctions** ("persimpangan rapi", spec §2 line 33 and §5 line 108-109).
- [ ] **Sprint 3: AI traffic on the OSM road network** (spec line 33, 81). Spec §5 line 112: on real maps AI traffic and the examiner are switched off today.
- [ ] Sprint 4 (later, not this round): examiner scenarios on real maps.

## Suggested sprint 2 scope (to confirm in clarify-intent)

Visible defects parked from sprint 1, all in the junction/ribbon area:
- End-cap wedges where OSM ways join; ribbon folds at sharp bends (one bend gave 1710 triangles).
- Lane lines cross at the mouth of a junction (sprint 1 accepted "wider road on top", spec line 108).
- The route dash is drawn over wide asphalt at junctions; half-hidden dash where the route leaves a road.

Two small handling items the owner may want bundled (they change how driving the map feels):
- No car roll on crossfall: wheels sink 0.14 m on a 10% crossfall.
- The car rolls away from A on a slope in neutral (nothing holds it).

Constraints that bind sprint 2:
- The tile format must stay extendable (spec anti-goal: no format change when buildings or AI arrive). `tile.extras` exists for this. A format bump means kemudipeta and the SK vendor copy change together (`scripts/sync-peta-inti.sh`), and the Dago sample pack is rebuilt.
- Seams between tiles must stay identical (Review Focus 1); tile geometry goes through lon/lat (ruling R6).
- The tile build budget: ~4 ms per frame time-boxed queue (`src/time-boxed-queue.js`); a heavier junction mesh must not break the FPS gate.
- Roundabout, hill area, cockpit, input, FFB unchanged.

## Suggested sprint 3 scope (to confirm in its own clarify-intent)

- AI cars on OSM roads: lane-keeping on the left, `oneway` direction (`vendor/peta-inti/roads.js:57-64` already parses `lanes`/`oneway`), turning at junctions (depends on the sprint 2 junction graph), spawning/despawning with the tile streamer.
- Today's roundabout traffic lives in `src/traffic.js` and `src/car-mesh.js` (pre-existing mesh leak at `car-mesh.js:115` — fix it in sprint 3 since it will be hit far more).
- Sprint 3 depends on sprint 2's junction connectivity, so keep them serial.

## Known issues still parked from sprint 1 (pick up where they fit)

- Steering toward a map edge at speed can brake up to 1.6 g (offline/failed tile only, `src/map-edge.js`).
- ≥144 Hz: last braking step 0.050 vs 0.042 m/s limit (`PROBE_TOL_M`, `src/map-edge.js:25`).
- A dropped-then-retracked tile logs its failure again (`src/tile-streamer.js:200`).
- Unused `createStartHold().clear()` (`src/map-session.js:249`).
- Saved packs: no delete, no size limit, zip decoded twice on the main thread, possible duplicate row on double drop, no versionchange handler, no automated map-store/map-menu tests.
- No test pins one tile per frame; no automated test for the D2/D3 HUD-after-halt fixes.
- `buildScene` (world-scene.js, 96 lines) and `Examiner.update` (80 lines) are over the 50-line rule, both pre-existing.
- At 375 px the minimap and dash overlap by 15 px (pre-existing).
- Reverse at full throttle downhill reaches 41 km/h (pre-existing drivetrain).
- kemudipeta: CSV/formula injection in `ets2-kit.js` to report; no tile cap in drive-pack.

## Key decisions carried forward

- R6: tile geometry to the session frame through lon/lat, never an offset.
- R7: Overpass endpoint rotation; one request at a time, ≥1 s gap, 2/4/8 s back-off between full cycles.
- Map edge: distance-based braking at 4 m/s², rest 2 m short of a non-ready tile; stall at the stop with clutch engaged is accepted.
- The Dago sample is a built-in list entry (`assets/maps/dago.peta.zip`), never stored in IndexedDB.
- FPS gate rule: the over-33 ms count must not change between 10 s after Mulai and the end of the lap.

## Context for next session

- **Spec (sprint 1, lists sprints 2–4):** `docs/superpowers/specs/2026-12-05-peta-nyata-design.md`
- **Plan / contract (sprint 1):** `docs/superpowers/plans/2026-12-05-peta-nyata.md`, `docs/superpowers/contracts/2026-12-05-peta-nyata-contract.md`
- **Owner gate steps:** `tests/smoke-peta-nyata.md`; smoke script `tests/smoke-peta-nyata.mjs`
- **Repo status for owners:** `HANDOFF.md` (root)
- **Sprint 1 ledger:** `.superpowers/sdd/2026-12-05-peta-nyata/progress.md`

## How to resume

1. Read this handoff. Ask the owner for the FPS gate result.
2. Work on `feat/peta-nyata-2` (already branched from `origin/main` after #13). Local `main` is stale; `git checkout -B main origin/main` if you need it. `feat/peta-nyata` is merged: never push to it again.
3. Sprint 2 flow (CLAUDE.md harness): `clarify-intent` (intent card the owner approves) → `brainstorming` → spec `docs/superpowers/specs/2026-12-06-peta-nyata-2-design.md` → `writing-plans` (Task 0 measures junction cases in the Dago pack: count of way joins, sharp bends, multi-way nodes) → `sprint-contract` → subagent-driven-development with brief-verify → tdd-build-agent → code-reviewer (opus) → qa-evaluation-agent (opus), max 3 fix rounds per task → final review.
4. Junction rendering is visual 3D work, not screen layout: Mobbin/FigCraft mockups do not apply; the three UI skills apply only if HUD screens change.
5. Dev commands:
   - SK server: `ccd start sk-8765 bash -c 'cd /Users/isana/orca/projects/setengah-kopling && bunx serve -l 8765 .'`
   - kemudipeta: `ccd start kemudipeta-dev bash -c 'cd /Users/isana/orca/projects/kemudipeta/app && npx vite --port 5173 --strictPort'`
   - Tests: `timeout -k 10s 600s npm test </dev/null >/tmp/sk.log 2>&1`; kemudipeta from `app/`.
   - Browser QA: disable the HTTP cache over CDP; one port per QA agent.
6. After sprint 2 merges, sprint 3 starts in a fresh session from its own handoff.
