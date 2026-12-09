# Handoff: Map sprint 3 (AI traffic on OSM roads + R42 flat roads + W1)

**Date:** 2026-12-08 (session ended 10:55 WIB on the 5-hour usage limit)
**Repo:** /Users/isana/orca/projects/setengah-kopling
**Branch:** `feat/peta-nyata-3` (HEAD `42a43eb`, not pushed)
**Second branch (Task 8, not merged):** `isanaID/sk-t8-r42` (HEAD `0050e8b`), worktree `/Users/isana/orca/workspaces/setengah-kopling/sk-t8-r42`

---

## Git state at handoff

`git status --short` on feat/peta-nyata-3: empty (clean).
`git diff HEAD --stat`: empty.

```
42a43eb fix: map AI turns from its stop line, waits for exit room, right turner gives way (T4 C1, I1-I3, M1, M2)
8fc2a14 docs: contract overlap check uses oriented car boxes, not a 2 m centre gap
ff26678 feat: map AI gives way at junctions (bigger road, then from the right, deadlock breaker)
ffe03d5 fix: map AI ignores only oncoming cars in their own lane; no braking before straight-on nodes (T3 I1, M1)
e9f282e feat: map AI cars follow OSM roads on the left, turn at nodes, keep a gap
38d70e4 feat: index drive graph tiles on their own time-boxed queue
d763609 feat: session drive graph over OSM roads (...)
643f580 docs: Task 0 data check for map sprint 3
```

The Task 8 branch is `isanaID/sk-t8-r42`, based on d763609:
`6f88783` (R42 first cut), `d56c5aa`, `25a587f`, `0050e8b` (fix round 1).

## Documents (read these first)

- Plan: `docs/superpowers/plans/2026-12-08-peta-nyata-3.md` (Tasks T0–T9)
- Spec: `docs/superpowers/specs/2026-12-08-peta-nyata-3-design.md`
- Contract: `docs/superpowers/contracts/2026-12-08-peta-nyata-3-contract.md`. The overlap MUST now uses oriented 4.3 × 1.8 m car boxes.
- Intent card: `docs/superpowers/intents/2026-12-08-peta-nyata-3-intent.md`
- Task 0 evaluation: `docs/superpowers/evaluations/2026-12-08-peta-nyata-3-task0.md`
- **Ledger (source of truth, git-ignored):** `.superpowers/sdd/2026-12-08-peta-nyata-3/progress.md`. It holds every ruling R1–R19, every task's status, and the parked Minors. The same folder has each task's `task-N-brief.md`, `-verdict.md`, `-report.md`, `-review.md`, `-rereview-*.md` and `-fix-*.md`, plus the review diffs.

## Completed

- [x] T0 data check: 643f580
- [x] T1 `src/drive-graph.js`: d763609 (review clean)
- [x] T2 `src/drive-index-layer.js`: 38d70e4 (review clean)
- [x] T3 `src/map-traffic.js`, AI follows roads: e9f282e + fix ffe03d5 (re-review clean)

## In progress

- [ ] **T4 junction yield.** The implementation (ff26678) plus fix round 1 (42a43eb) is waiting for a **scoped re-review**.
  - The review (`task-4-review.md`) found C1 (left-turn sweep jam) and I1–I3. Fix round 1 says all are fixed: npm test 997/997, 48 of 49 mutants killed.
  - New and changed files: `src/turn-path.js`, `src/junction-yield.js`, `src/map-traffic.js`, `tests/turn-path.test.js`, `tests/map-traffic-junction.test.js`, `tests/map-traffic-fixture.js`, `tests/map-traffic.test.js`, `tests/junction-yield.test.js`.
  - Re-review focus:
    - C1–I3 are actually fixed.
    - The extra rules the implementer added: an inside car holds only the cars whose paths it crosses, and the deadlock breaker skips smaller ids that don't cross.
    - Three of the implementer's own tests were adjusted before they passed; the reasons are in the report.
    - Turn speed is about 0.57× road speed.
    - Ruling R19 lets the four-car all-conflict test wait up to 14.5 s.
  - This is fix round 1 of a maximum of 3.
  - Diff for the reviewer: `git diff ffe03d5..42a43eb`. Exclude 8fc2a14, which only changed the contract doc.
- [ ] **T8 R42 flat roads.** Orca worker (dispatch `ctx_6a6616d54df2`, run `run_080040a773d7`), worktree above. **PAUSED before fix round 2.**
  - Fix round 1 fixed the seam (0.499 m → 0.008 m), the junction mouths (8 m blend), the verge, and M1/M2. Djuanda roll is 0°.
  - The re-review (`task-8-rereview-1.md`) found 3 Important defects that have been present since 6f88783:
    - **P1:** overlapping road bodies give heightAt cliffs up to 2.94 m. Example: (701.9, −1753.53), tile 16/52360/34020, Jalan Jajaway under Djuanda.
    - **P2:** the nearest-segment foot jumps at the inside of bends, giving 915 wheel-line steps over 10 cm.
    - **P3:** ground lowering leaves wheels floating beside the asphalt (median 0.42 m, max 4.7 m).
    - There are also Minors F1–F4.
  - The premise "physics = ground at the nearest segment's centre-line foot" is refuted. Before round 2, rethink the premise.
  - Candidate fixes:
    - physics uses the drawing's cross-section interpolation (P2);
    - blend between overlapping surfaces, or fall back to the ground there (P1);
    - lower only the ground nodes that actually reach under the asphalt, or make physics beside the road follow the drawn ground (P3).
  - The scope has grown well beyond the design. Consider asking the owner whether to keep R42 in this sprint before spending round 2 of 3.
  - Build time rose from 32 to 55 ms per tile; it is time-boxed, and goes to the owner's FPS gate.
  - Merge into feat/peta-nyata-3 only after a clean review. The coordinator does the merge.
  - Worker probe scripts: `/private/tmp/claude-501/s/059608851257/scratchpad/t8/` and `t8r/`. These are temporary and may be gone.

## Not started

- [ ] T5 traffic spawner (`src/traffic-spawner.js`). `setDensity(n, player)` must receive the player.
- [ ] T6 wiring:
  - menu `<select id="mapTraffic">`, Mati/Sedang/Ramai;
  - `src/map-traffic-setting.js`;
  - `step()` of the index layer per render frame;
  - a new DriveGraph per session;
  - TrafficView y/pitch/roll;
  - `window.__sim.mapTraffic`.
- [ ] T7 W1 CSS for `#warn` on a 375 px screen (after T6).
- [ ] T9 integration smoke:
  - `tests/smoke-peta-nyata-3.mjs`;
  - full suites, one at a time: `npm test`, the kemudipeta app suite, smoke 1/2/3;
  - local tag `peta-nyata-3-code-complete`;
  - ask the owner for the Windows FPS gate on Ramai.
- [ ] Final whole-branch review, final QA recheck against the contract, then finishing.
- [ ] After the sprint: ask the owner whether they want a stakeholder report.

## Key decisions this session (full text in the ledger)

- R8: T8 junction mouths blend 8 m into the rings; sprint 2 rings are unchanged.
- R9 / R15: the T8 verge follows the skirt profile; the test checks continuity, not 3 cm per 5 cm step.
- R14: T8 seams use a session-wide ground lookup; already-built neighbours rebuild through the time-boxed queue (`src/tile-layer.js`).
- R11: junction priority uses the `ROAD_WIDTH[kind]` order (spec §5.3), not `ROAD_RANK`.
- R12: a counted player always has way; "inside" means within 8 m of the node centre (`roadQuery().junction` is empty on road bodies).
- R13: yield checks happen only at nodes with arms ≥ 3.
- R16: accept T4 deviations D1–D3: the from-right threshold is sin > sin 30°, the stop line is moved back, and the check distance is measured from the car's own stop line.
- R17: a right-turner gives way to oncoming straight or left traffic.
- R18: the C1 turn-path fix was done in T4's fix round.
- R19: the four-car all-conflict test bound is 14.5 s.
- Contract change (8fc2a14): the overlap check uses oriented boxes.

## Known issues

- Deferred Minors from T1–T4 are listed in the ledger; they go to the final review.
- T3: the oncoming check has no lateral margin.
- T4: same-class merges under 30° let both cars go; on roads narrower than about 4.8 m, opposing straight cars take turns.

## Background processes (do not stop)

- `ccd` job `sk-lan` is RUNNING; it belongs to this project. Check it with `ccd status` or `ccd logs sk-lan`. Stop it with `ccd stop sk-lan`.
- The other RUNNING ccd jobs (dai-*, kdg-*) belong to other projects. Leave them alone.
- Orca worker `ctx_6a6616d54df2` (T8) finished with worker_done and is idle. To send it more work: `orca orchestration send --to dispatch:ctx_6a6616d54df2 --subject "..." --body "..."`.

## How to resume

1. `cd /Users/isana/orca/projects/setengah-kopling && git checkout feat/peta-nyata-3 && git log --oneline -5`. Expect HEAD 42a43eb.
2. Read `.superpowers/sdd/2026-12-08-peta-nyata-3/progress.md` from the bottom up. The last lines say NEXT SESSION.
3. T4: write the diff with `git diff ffe03d5..42a43eb -- src tests > /tmp/t4-fix1.diff`. Have an independent reviewer check it against `task-4-review.md` and the "Fix round 1" section of `task-4-report.md`.
   - If clean: log "Task 4: complete" in the ledger and move on to T5.
   - If not: run fix round 2 of 3.
4. T8: decide the round-2 approach, or ask the owner (see In progress). Send the fix brief to the worker.
5. Go on with T5 → T6 → T7 → T9 serially. Each task gets its own review and QA before the next one starts.
6. Test discipline:
   - Single files: `timeout -k 10s 120s node --test tests/<file>.test.js </dev/null >/tmp/x.log 2>&1`.
   - Full suite only once, at integration: `timeout -k 10s 600s npm test </dev/null >/tmp/npm.log 2>&1`.
