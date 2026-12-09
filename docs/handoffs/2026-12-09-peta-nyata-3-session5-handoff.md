# Handoff: Map sprint 3 (AI traffic on OSM roads), session 5

**Date:** 2026-12-09, session 13:14–14:50 WIB
**Repo:** /Users/isana/orca/projects/setengah-kopling
**Branch:** `feat/peta-nyata-3`, HEAD `24d0fdb` before this handoff commit. The branch is 28 commits ahead of `main`. It has no upstream and has not been pushed.

**Where things stand:**
- T4 is accepted by the owner, and T5 is complete.
- T6 is implemented, reviewed and QA'd. Its follow-up fix `24d0fdb` still needs one re-review and one QA recheck.
- T7, T9 and the final review are still to do.

Any agent can continue from this file. Paths are relative to the repo root.

---

## Git state at handoff

```
$ git status --short
(empty: clean working tree, nothing staged)

$ git diff HEAD --stat
(empty)

$ git log --oneline -6
24d0fdb fix: map AI view cone follows the camera's horizontal half-angle; startMap drops the running map traffic (T6 QA W1, review #1)
ecafa11 feat: drive map sessions with AI traffic; traffic level in the map menu
166c88f fix: spawner checks the view and distance at the lane point where the car is placed (T5 QA)
63da250 fix: spawner tests guard the 40 m scatter gap and oneway direction; scatter rejects a non-finite count (T5 review)
eef3e6b feat: map AI spawns and leaves out of the player's view
34e8aa4 docs: session 4 handoff for map sprint 3 (T4 round 4 reviewed, owner decision pending)
```

The only commit after these is this handoff file.

## Decisions this session

- **2026-12-09 ~13:15, owner:** T4 option 1. Accept `433dcb2` as "Task 4: complete with known limitations". The known limitations are the follow lock and the R33 no-winner cycles (3 cars stuck > 60 s on seed 8), and off-road 2.18 % against 2.14 %, which is seed noise.
- **T5 QA check 5, controller:** accepted as is. 17 of 3311 spawns (0.5 %) land near a junction just across a tile border. The brief limits the look-ahead to the same road. These cars appear standing still, at least 150 m away and out of view.
- **T5 review #4, controller:** accepted as is. 2.6 % of spawns land at a dead end and are removed on their first update. The player can't see this, and the slot refills.
- **T8 stays out of sprint 3.** The owner ruled this as R20 earlier, and the plan's approach was disproved. See `.superpowers/sdd/2026-12-08-peta-nyata-3/task-8-facts.md`, which also notes that junctions are not actually flat, although the plan and spec §5.6 say they are. Do not start T8.
- Every decision is in the ledger: `.superpowers/sdd/2026-12-08-peta-nyata-3/progress.md` (read it bottom-up).

## Completed

- [x] T0–T3 (earlier sessions).
- [x] T4: junction yield, rounds 1–4, accepted with limits (`433dcb2`).
- [x] **T5: spawner** (`src/traffic-spawner.js`): `eef3e6b` + `63da250` + `166c88f`.
  - Review: spec APPROVED, quality findings fixed in `63da250`.
  - QA: `task-5-qa.md` found the centre-line vs lane issue, fixed in `166c88f`. The recheck `task-5-qa-recheck.md` PASSED: in 50 runs on Dago, 0 of 3351 appearances and 0 of 3217 removals happened inside ±60° and 250 m.
  - The T4 harness numbers are identical before and after. With the real despawn rules, stuck cars drop to 0.
  - Spawns avoid the window before a ≥3-arm junction (`clearBeforeM`) and 8 m around a junction. Cars on a oneway road face the legal direction.

## In progress

### T6: wiring (`ecafa11` + fix `24d0fdb`)

What `ecafa11` adds:
- **Menu and setting:** `<label>Lalu lintas <select id="mapTraffic">` with Mati/Sedang/Ramai (0/8/12 cars), defined in `src/map-traffic-setting.js` and saved in settings.
- **One traffic set per map session:** a DriveGraph, an index layer and a MapTraffic, dropped in `endMap`, `driveMap` and `startMap`. `activeTraffic()` returns the map traffic only while `maps.session` exists. Cars are scattered once the player's tile is indexed.
- **Tiles already loaded:** `drive-index-layer.attach` now also queues them.
- **Rendering:** `TrafficView` uses `bodyEuler` for pitch and roll.
- **Debug hook:** `window.__sim.mapTraffic`.
- **Sizes:** `src/main.js` is now 726 lines (limit 800). `simulate()` is unchanged at 55 lines.

Review and QA of `ecafa11`:
- Review (`task-6-review.md`): spec APPROVED, one Minor finding.
- QA (`task-6-qa.md`): PASS on 8 of 8 checks, with warning W1.

Fix `24d0fdb`:
- **Review Minor:** `startMap` now calls `dropMapTraffic()` first.
- **QA W1:** at FOV 95°, or on 21:9 and 32:9 screens, the screen is wider than the fixed ±60° cone, so cars could vanish on screen. The view passed to MapTraffic now carries `halfRad = atan(tan(fov/2)·aspect) + 5°`, and `inView` uses `max(60°, halfRad)`.
- **Tests:** a new test in `tests/traffic-spawner.test.js` failed before the fix. `npm test` passes 1084 of 1084.

**Still open before T6 is complete:**
1. One opus code review of `24d0fdb` (`git diff ecafa11 24d0fdb`). Check that:
   - `viewHalfRad()` uses the vertical FOV correctly (`settings.fov` is `camera.fov`, `src/render.js:108`);
   - the spawn side also uses `halfRad`. `spawnPoint` gets `view` from MapTraffic `update`, so confirm it is the same object;
   - `dropMapTraffic` at the top of `startMap` is harmless when no session runs.
2. A QA recheck in the browser:
   - repeat QA check 6 (cars appearing or disappearing in view) at FOV 95 on 16:9 and on a wide viewport such as 2560×1080. Expect 0 inside the real screen half-angle;
   - repeat the default-FOV drive;
   - call `__sim.startMap` mid-session and confirm `__sim.mapTraffic` is null or new straight away.

   The method is in `task-6-qa.md` and `t6qa-evidence/`. The QA notes that `document.documentElement.scrollWidth` cannot see overflow in the menu, so measure `#menu.scrollWidth` instead.
3. If both pass, append "Task 6 complete" to the ledger.

Reviewer note not yet acted on: if indexing the player's own tile throws, the scatter never fires and only later spawns bring cars. This is informational, not a finding.

## Not started

- [ ] **T7 W1 (#warn at 375 px).** Plan: `docs/superpowers/plans/2026-12-08-peta-nyata-3.md` "### Task 7". Small CSS in `src/style.css` (the `#warn` block, about lines 60–65), with Playwright measurements before and after. Needs a brief, a brief check and the UI skills, the same as T6.
- [ ] **T9 integration smoke.** Then tag `peta-nyata-3-code-complete`. Then the owner's Windows FPS gate on Ramai.
- [ ] **Final whole-branch review and final QA recheck** against the contract `docs/superpowers/contracts/2026-12-08-peta-nyata-3-contract.md`. Deferred T4 review minors are listed in the session-4 handoff, under "Review minors, deferred to the final review".
- [ ] **Finishing.** Push or PR only with owner approval. Then ask the owner whether they want a stakeholder report.

## Process files (all under `.superpowers/sdd/2026-12-08-peta-nyata-3/`, git-ignored)

- **T5:** `task-5-brief.md`, `task-5-verdict.md` (KLAIM 1–34), `task-5-report.md`, `task-5-review.md`, `task-5-qa.md`, `task-5-qa-recheck.md`, `t5qa-evidence/`, `t5qa-recheck-evidence/`.
- **T6:** `task-6-brief.md` (corrections 1–6 at the end override the earlier text), `task-6-verdict.md` (KLAIM 1–39, every `→` written), `task-6-report.md`, `task-6-review.md`, `t6rv-evidence/`, `task-6-qa.md`, `t6qa-evidence/`.
- **T8:** `task-8-facts.md`, research only.
- **Ledger:** `progress.md`. Its last line records the open recheck of `24d0fdb`.

## How to run things

```sh
cd /Users/isana/orca/projects/setengah-kopling
git checkout feat/peta-nyata-3
# single test file
timeout -k 10s 120s node --test tests/traffic-spawner.test.js </dev/null >/tmp/t.log 2>&1; tail -n 20 /tmp/t.log
# full suite (once, at integration)
timeout -k 10s 600s npm test </dev/null >/tmp/npm.log 2>&1; grep -E "^# (tests|pass|fail)" /tmp/npm.log
```

- **Browser:** open http://localhost:8080 (the `sk-lan` server below). In the menu pick a sample map (Dago), then press Mulai.
- **Debug hooks:** `window.__sim.mapTraffic.cars`, `__sim.traffic.cars` (the roundabout), `__sim.startMap(id)`, `__sim.topView(x, z, h)`.
- **Headless traffic probes** on real Dago data: `.superpowers/sdd/2026-12-08-peta-nyata-3/t4-probes/` and `t5qa-evidence/`.
  - Always set `REPO` to a snapshot (`SNAP=$(mktemp -d) && git archive HEAD | tar -x -C "$SNAP"`). Delete it afterwards.

## Known issues (not regressions)

- The T4 residual jams and overlaps listed above.
- From earlier sprints:
  - a 16.8 m loop road traps cars;
  - cars overlap at 31° merges;
  - turning cars jump 1–2.6 m at tile edges;
  - inner-lane cars look slow at kinks.
- I1 from T6 QA: 8 cars in 133 s were removed one frame after they spawned, at a dead end and 210–265 m away. This comes from the T4/T5 code and never happens in view.
- Environment:
  - Dispatching agents with a `name` (teammate panes) fails here ("Could not determine current tmux pane"). Plain background subagents work.
  - On macOS, Playwright's arrow keys open the native select list instead of changing the value. Typing the first letter works.

## Background processes (left running on purpose)

`ccd` job **`sk-lan`** (this project) is RUNNING with pid 96255. It is a static server for LAN play testing (`bunx serve -l tcp://0.0.0.0:8080 .`), and it serves the live working tree.

- Check: `ccd status | grep sk-lan`. Log: `ccd logs sk-lan` (`/Users/isana/.claude/run/sk-lan.log`).
- Stop: `ccd stop sk-lan`. Without ccd: `kill 96255`.

The other ccd jobs belong to other projects, or are stopped jobs from this session. Leave them alone. No subagents or teammates are open.

## How to resume

1. Run `git log --oneline -3` on `feat/peta-nyata-3`. Expect this handoff commit, then `24d0fdb`, then `ecafa11`.
2. Run the T6 re-review and QA recheck of `24d0fdb`, as described under "Still open before T6 is complete". If either fails, fix it inline when it is small, or with a brief, a brief check and an implementer. The limit is 3 iterations per task.
3. Do T7. Plan section "### Task 7". Write the brief, check it, write the `→` lines, dispatch the implementer, then run the review and QA. Before the UI work, use the frontend skills `impeccable`, `ui-ux-pro-max` and `emil-design-eng`. Measure with Playwright at 375×667 and 1280×800.
4. Do T9 (the plan's "### Task 9"). Tag `peta-nyata-3-code-complete`, then ask the owner to run the Windows FPS check on Ramai.
5. Run the final review and the final QA recheck against the contract. Then ask the owner about pushing, a PR and a stakeholder report.
6. Commit only with pathspecs. Do not push without the owner's approval.
