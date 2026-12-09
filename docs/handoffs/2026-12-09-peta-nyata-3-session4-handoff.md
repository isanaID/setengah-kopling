# Handoff: Map sprint 3 (AI traffic on OSM roads + W1), session 4

**Date:** 2026-12-09 (session 09:33–12:50 WIB)
**Repo:** /Users/isana/orca/projects/setengah-kopling
**Branch:** `feat/peta-nyata-3`, HEAD `1f0e77f`, 22 commits ahead of `main`, no upstream (not pushed)
**Session:** 4. T4 fix round 4 is done and reviewed. **The owner still has to decide T4.**

Any agent can continue from this file. It does not depend on Claude-only tools. Paths are relative to the repo root.

---

## Git state at handoff

```
$ git status --short
(empty: clean working tree, nothing staged)

$ git diff HEAD --stat
(empty)

$ git log --oneline -3
1f0e77f docs: add fix round 4 result and review to the Task 4 blocker
433dcb2 fix: map AI breaks yield cycles at close nodes, looks past 2-arm joins and stops a late car short of the rival path (T4 R33-R35)
7b6939e docs: session handoff for map sprint 3 (T4 blocked, owner decision pending)
```

(The only commit after this is the handoff file itself.)

## THE OPEN DECISION (ask the owner first)

On 2026-12-09 the owner approved one extra, narrow fix round 4 for T4, followed by one review. It landed as `433dcb2`.

**Round 4 result: the gate was not fully met.** The ledger records it as BLOCKED.

| Gate measure | Result | Target | Met? |
|---|---|---|---|
| Overlap pairs, Dago seeds 1–10 | 38 | ≤ 39 | yes |
| Cars stuck > 60 s | 3, all on seed 8 at a 3-arm pair 3.4 m apart | 0 permanent jams | no |
| Off-road mean | 2.18 % | ≤ 2.14 % | no |

Other round 4 numbers:
- `npm test`: 1057/1057.
- Mutants: 103/107 killed.
- updMs: 1.81 ms.
- Replay of the dead cases: 7 still dead (was 35).

**Independent review** (`.superpowers/sdd/2026-12-08-peta-nyata-3/task-4-rereview-4.md`) says keep 433dcb2. Comparison against round 3 over 30 seeds:

| Measure | Round 3 | Round 4 |
|---|---|---|
| Overlap pairs | 117 | 103 |
| Cars stuck > 60 s | 61 | 45 |
| Off-road | 2.157 % | 2.154 % |

The off-road "failure" is seed noise (SE 0.063). Round 3 also fails the off-road and close-node gates on other seeds, so those gates cannot tell a regression from noise.

Two kinds of permanent jam remain:
1. **Follow lock.** Two cleared cars hold each other through car-following. Round 3 has it too.
2. **R33 "no-winner" cycle.** On seeds 11–30 this is 18 of 45 stuck cars. R34 (braking before the second junction) trades overlaps for jams. Seeds 11–30 with R34 removed: stuck 42 → 24, overlap pairs 65 → 87.

The owner was asked with these options (no answer; they were away):

1. **Accept 433dcb2 (recommended).** Log "Task 4: complete with known limitations (owner)" and go to T5. T5 despawns cars stuck > 20 s out of view. T9 smoke on Ramai shows what the player sees.
2. **Accept, but remove R34.** A small inline change, then verify it with the probes and one review.
3. **Round 5,** for the follow lock and the no-winner cycles. This goes past the iteration limit again, the outcome is uncertain, and it needs explicit permission.

Do not mark T4 complete and do not start round 5 without the owner's answer. The owner can answer with 1, 2 or 3.

## Completed

- [x] T0 data check: 643f580
- [x] T1 `src/drive-graph.js`: d763609
- [x] T2 `src/drive-index-layer.js`: 38d70e4
- [x] T3 `src/map-traffic.js` (AI follows roads): e9f282e + ffe03d5

## In progress

### T4 junction yield: rounds 1–4 done, owner decision pending

Code by round:
- Round 1: 42a43eb
- Round 2: 0689ad8 + 3c2f9db
- Round 3: cbb95e1
- Round 4: 433dcb2

Round 4 changed:
- `src/late-stop.js` (new)
- `src/map-traffic.js` (749 lines)
- `tests/map-traffic-close-nodes.test.js` (new, 7 tests)

Round 4 rules (rulings are in the ledger):
- **R33:** a cross-node wait cycle is broken by a lower-id tie-break, and the winner's path must be clear.
- **R34:** speed is capped so the car can stop at the next ≥ 3-arm node past 2-arm joins (walked via `nextNode`).
- **R35:** a late car told to yield stops 0.3 m before the inside rival's swept path.
- **R33a:** the late-car answer rule at `src/junction-yield.js:70` is accepted as a deviation.

SDD files are in `.superpowers/sdd/2026-12-08-peta-nyata-3/`:
- Fix brief: `task-4-fix-4.md`
- Verdict: `task-4-verdict.md` (KLAIM 1–108, every `→` written)
- Implementer report: `task-4-report.md` (section "Fix round 4")
- Evidence: `t4r4-evidence/`
- Review: `task-4-rereview-4.md` and `rr4-evidence/`

Review minors, deferred to the final review:
- The report wrongly says test 3 guards mutant R33b.
- The report gives the sweep unit as seconds; it is metres.
- A test comment cites a nonexistent file (`tests/map-traffic-close-nodes.test.js:165`).
- `#lateStop` filters rival paths differently from `mustYield` (`src/map-traffic.js:593`).
- Unused parameter at `map-traffic.js:165`.
- Stale JSDoc at `:562`.
- Nested ternary at `:496`.
- M6: the R33 cycle check does not confirm the rival is waiting on this car.
- M7: cars crawl through close node pairs.

Blocker narrative for the owner: `docs/superpowers/evaluations/2026-12-08-peta-nyata-3-task4-blocker.md`. The "Round 4" section is at the end.

### T5 spawner: brief ready, not dispatched

- `task-5-brief.md` and `task-5-verdict.md` (KLAIM 1–23, every `→` written).
- **Still to add before dispatch:** no spawn within (stop line + braking distance + `YIELD.nearM`) before a ≥ 3-arm node in the car's direction. Use `closedStopM` from `src/stop-line.js:36`. Send only that correction to brief-verify and append its blocks to the same verdict file from KLAIM 24.
- BASE = the accepted T4 HEAD.

## Not started

- [ ] T6 wiring: Mati/Sedang/Ramai menu, `map-traffic-setting.js`, index-layer step per frame, a new DriveGraph per session, TrafficView, `window.__sim.mapTraffic`.
- [ ] T7 W1 `#warn` CSS at 375 px (after T6).
- [ ] T9 integration smoke, tag `peta-nyata-3-code-complete`, the owner's Windows FPS gate on Ramai.
- [ ] Final whole-branch review, final QA recheck and finishing. Then ask the owner whether to write a stakeholder report.

## Key decisions this session

- **2026-12-09 ~10:12, owner:** "1", meaning one narrow round 4 (scope a–c) and then one review. It ran (R33–R35, R33a).
- Earlier decisions R20–R32 are in the ledger and in `docs/handoffs/2026-12-08-peta-nyata-3-session3-handoff.md`.

## How to run the probes (needed for any T4 change or verification)

The probes live in `.superpowers/sdd/2026-12-08-peta-nyata-3/t4-probes/` (dago-sim.mjs, stress.mjs, stuck.mjs, replay2.mjs, late.mjs, smooth.mjs) and `rr3-evidence/off-break.mjs`.

**Always set `REPO` to a snapshot.** Without it they silently use the live working tree:

```sh
SNAP=$(mktemp -d) && git archive HEAD | tar -x -C "$SNAP"
cd .superpowers/sdd/2026-12-08-peta-nyata-3/t4-probes
REPO=$SNAP RESPAWN=1 timeout -k 10s 300s node dago-sim.mjs 150 300 <seed> </dev/null >/tmp/sim-<seed>.log 2>&1
REPO=$SNAP timeout -k 10s 300s node smooth.mjs ...      # timing field updMs
REPO=$SNAP timeout -k 10s 300s node stress.mjs <kind> 20 8 300 ...
```

- Run the overlap, stuck and off-road gate over seeds 1–10, plus 11–30 to tell noise from regression.
- Tests: run single files with `timeout -k 10s 120s node --test tests/<f>.test.js`. Run the full `timeout -k 10s 600s npm test` once at integration.
- Delete `$SNAP` afterwards.

## Known issues

- The residual T4 jams and overlaps above.
- Older issues, still present and not regressions:
  - A 16.8 m loop road traps cars.
  - Cars overlap at 31° merges.
  - Turning cars jump 1–2.6 m when crossing a tile edge.
  - Inner-lane cars look slow at kinks.
- Environment: Claude Code agent dispatch with a `name` (teammate panes) fails here with "Could not determine current tmux pane". Plain background subagents work.
- Keep the machine awake during long probe runs (`caffeinate -dims`).

## Background processes (left running on purpose)

`ccd` job **`sk-lan`** (this project) is RUNNING, pid 96255. It is a static server for LAN play testing: `bunx serve -l tcp://0.0.0.0:8080 .`

- Check it: `ccd status | grep sk-lan` and `ccd logs sk-lan`. The log is `/Users/isana/.claude/run/sk-lan.log`.
- Stop it: `ccd stop sk-lan`. Without ccd: `kill 96255`.

The other running ccd jobs (dai-*, kdg-*) belong to other projects. Do not touch them.

No subagents or teammates are open.

## Context files

- Plan: `docs/superpowers/plans/2026-12-08-peta-nyata-3.md`
- Spec: `docs/superpowers/specs/2026-12-08-peta-nyata-3-design.md`
- Contract: `docs/superpowers/contracts/2026-12-08-peta-nyata-3-contract.md`
- Blocker: `docs/superpowers/evaluations/2026-12-08-peta-nyata-3-task4-blocker.md`
- Ledger: `.superpowers/sdd/2026-12-08-peta-nyata-3/progress.md`. Read it bottom-up; the last line is "Owner decision pending: accept 433dcb2 vs drop R34 vs round 5".
- Previous handoff: `docs/handoffs/2026-12-08-peta-nyata-3-session3-handoff.md`

## How to resume

1. Check out the branch and confirm the last commits:
   ```sh
   cd /Users/isana/orca/projects/setengah-kopling
   git checkout feat/peta-nyata-3
   git log --oneline -3
   ```
   Expect this handoff commit, then 1f0e77f, then 433dcb2.
2. Ask the owner the open decision above (1, 2 or 3).
3. Then follow the branch the owner picked.

   **If 1 (accept):**
   1. Append "Task 4: complete with known limitations (owner)" to the ledger.
   2. Add the spawn-near-junction correction to `task-5-brief.md`.
   3. Brief-verify only that correction (KLAIM 24+).
   4. Write the `→` disposition lines.
   5. Dispatch the T5 implementer with the verdict path.
   6. Run the review and QA loop, then continue with T6 → T7 → T9.

   **If 2 (remove R34):**
   1. Remove the R34 speed cap in `src/map-traffic.js` and its tests.
   2. Rerun seeds 1–30 with the probes.
   3. Run one opus review.
   4. Commit, then follow branch 1.

   **If 3 (round 5):**
   1. First read `task-4-rereview-4.md` (it covers the follow lock and the R33 no-winner cycles).
   2. Write `task-4-fix-5.md` with a narrow scope.
   3. Brief-verify it, dispatch the implementer, then run one review.
4. Commit only with pathspecs. Do not push without the owner's approval.
