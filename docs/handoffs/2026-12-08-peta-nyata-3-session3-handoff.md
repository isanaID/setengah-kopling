# Handoff: Map sprint 3 (AI traffic on OSM roads + W1), session 3

**Date:** 2026-12-08 (session 11:15–~17:30 WIB)
**Repo:** /Users/isana/orca/projects/setengah-kopling
**Branch:** `feat/peta-nyata-3`, HEAD `96f5d41`, clean, not pushed
**Session:** 3 (T4 blocked after 3 fix rounds; **owner decision pending**)

---

## THE OPEN DECISION (ask the owner first)

T4 used all 3 fix rounds and did not meet its gate (0 AI–AI overlaps on the Dago whole-map probe). Read `docs/superpowers/evaluations/2026-12-08-peta-nyata-3-task4-blocker.md`. The owner was asked twice in this session and did not answer (away). Options offered:
1. **Narrow round 4 (controller's recommendation since the round 3 review):** fix only (a) the permanent jam at two 3-arm nodes 3.4 m apart (regression of round 3, task-4-rereview-3.md I1), (b) yield looks only one node ahead, so fast cars meet node-cluster junctions too late, (c) a late car that stops past its line stands in the junction mouth. Then one review. Needs the owner's explicit permission because it exceeds the 3-iteration rule.
2. **Accept and go to T5:** residuals become known limitations; T5's despawn (stillS > 20 s out of view) hides jams away from the player; T9 smoke at Ramai measures what is visible.
3. Stop (this handoff).

Do not start a 4th round or mark T4 complete without the owner's answer.

## Completed

- [x] T0 data check: 643f580
- [x] T1 `src/drive-graph.js`: d763609
- [x] T2 `src/drive-index-layer.js`: 38d70e4
- [x] T3 `src/map-traffic.js`, AI follows roads: e9f282e + ffe03d5

## In progress

- [ ] **T4 junction yield**: BLOCKED (see above).
  - Round 1: 42a43eb. Round 2: 0689ad8 + 3c2f9db (controller inline, R22a). Round 3: cbb95e1. npm test 1050/1050; 91/92 mutants (survivor M9 equivalent).
  - 10-seed Dago totals, round 2 → round 3: overlap pairs 90 → 39, cars still > 60 s 139 → 12, off-road ≈ 2.10 % (closed-form baseline 2.14 %), per-frame cost 2.1 → 1.7 ms.
  - Reviews: task-4-review.md, -rereview-1.md, -rereview-2.md, -rereview-3.md; overlap cause analysis task-4-overlap-classes.md; fix briefs task-4-fix-1/2/3.md; verdict task-4-verdict.md (KLAIM 1–69, all → written); report task-4-report.md (rounds 0–3).
  - Probes (durable): `.superpowers/sdd/2026-12-08-peta-nyata-3/t4-probes/` (dago-sim.mjs, stress.mjs, overlap-classes/…). Gate command: `RESPAWN=1 node dago-sim.mjs 150 300 <seed>`. Evidence: t4r3-evidence/, rr3-evidence/.
  - New modules from T4: src/turn-path.js, src/junction-yield.js, src/ai-roads.js, src/lane-geometry.js, src/stop-line.js.
- [ ] **T5 spawner**: brief ready and checked, `task-5-brief.md` + `task-5-verdict.md` (KLAIM 1–23, all → written). Not dispatched; BASE = HEAD once T4 is resolved. Includes `car.deadEnd`, `STOP_MS` export, no spawn on `aiForbidden` pieces, mutation of that guard. **Still to add** (ledger "Carry to T5"): no spawn within (stop line + braking distance + YIELD.nearM) before a ≥ 3-arm node in the car's direction; that addition must go through brief-verify before dispatch.

## Not started

- [ ] T6 wiring (menu Mati/Sedang/Ramai, map-traffic-setting.js, index-layer step per frame, new DriveGraph per session, TrafficView, `window.__sim.mapTraffic`).
- [ ] T7 W1 `#warn` CSS at 375 px (after T6).
- [ ] T9 integration smoke, tag `peta-nyata-3-code-complete`, owner's Windows FPS gate on Ramai.
- [ ] Final whole-branch review, final QA recheck, finishing; then ask the owner about a stakeholder report.

## Key decisions this session (full text in the ledger)

- R20 (owner): T8 R42 flat roads OUT of sprint 3; branch `isanaID/sk-t8-r42` (0050e8b) kept unmerged; contract R42 items marked out (1b231bd).
- R21 (owner): no AI on two-way roads < 3.6 m.
- R22 (owner) + R22a (owner): sharp arms (< 30°) forbidden to AI, but only the smaller-class arm of a sharp pair (R22 alone removed 40.7 % of trunk length).
- R23–R26: geometric stop line, commit by braking distance, no corner jump, RR-M3 long waits under saturation accepted.
- R27–R32 (round 3): smooth lane pose, follow along the road at bends, turn path capped at the closed form, never-asked car asks, clear stop lines, handover respects aiForbidden.

## Known issues

- Residual overlaps and the close-node jam (blocker file).
- Seen in both rounds, not regressions: a 16.8 m loop road traps cars; 31° merges overlap; turning cars jump 1–2.6 m crossing a tile edge; R27 makes inner-lane cars at kinks look slow (2.9 m/s visible at v 8 m/s).
- Deferred Minors T1–T4 are in the ledger for the final review.
- Orca teammate pane creation timed out on the first try 4 times this session (second try always worked). The computer slept mid-run twice; keep it awake (`caffeinate -dims`).

## Background processes

- `ccd` job `sk-lan` RUNNING (this project). Others (dai-*, kdg-*) belong to other projects.
- Orca worker `ctx_6a6616d54df2` (old T8) idle; not needed (R20).
- No teammates open.

## Context for next session

- Plan: `docs/superpowers/plans/2026-12-08-peta-nyata-3.md`
- Spec: `docs/superpowers/specs/2026-12-08-peta-nyata-3-design.md`
- Contract: `docs/superpowers/contracts/2026-12-08-peta-nyata-3-contract.md`
- Blocker: `docs/superpowers/evaluations/2026-12-08-peta-nyata-3-task4-blocker.md`
- Ledger: `.superpowers/sdd/2026-12-08-peta-nyata-3/progress.md` (read bottom-up)

## How to resume

1. `git checkout feat/peta-nyata-3 && git log --oneline -3` → expect 96f5d41.
2. Ask the owner the open decision above.
3. Round 4 chosen: write `task-4-fix-4.md` (scope a–c only, gate = dago-sim seeds 1–10 no permanent jam + overlap pairs ≤ round 3), brief-verify, dispatch tdd-build-agent, then one review.
   Accept chosen: log "Task 4: complete with known limitations (owner)", add the T5 spawn-near-junction correction, brief-verify it, dispatch T5.
4. Test discipline: single files `timeout -k 10s 120s node --test tests/<f>.test.js`; full `npm test` once at integration.
