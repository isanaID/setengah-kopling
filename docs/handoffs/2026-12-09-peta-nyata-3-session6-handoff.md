# Handoff: Map sprint 3 (AI traffic on OSM roads), session 6

**Date:** 2026-12-09, session 19:25–22:05 WIB
**Repo:** /Users/isana/orca/projects/setengah-kopling
**Branch:** `feat/peta-nyata-3`. HEAD before this handoff commit is `d47a0d2`. The branch is 38 commits ahead of `main`, has no upstream and has not been pushed.

**Where things stand:**
- All code work in the sprint is done: T0–T7, T9 and T10. T8 (R42 flat roads) was taken out of the sprint by the owner (ruling R20).
- The local tag `peta-nyata-3-code-complete` points at `d47a0d2`.
- The final whole-branch review, the final QA and the T10 recheck have all run.
- What remains are owner decisions and the owner's Windows FPS gate.

Any agent can continue from this file. Paths are relative to the repo root.

---

## Git state at handoff

```
$ git status --short
(empty: clean working tree, nothing staged)

$ git diff HEAD --stat
(empty)

$ git log --oneline -10
d47a0d2 fix: AI cars measure the player along their lane, so they stop for a player past a bend (final QA F1)
e9dbaf0 docs: contract records the owner's accepted T4 residuals; final-review comment and parameter fixes
232d2e6 test: smoke 3 wall limit fits the 600 s timeout; lane width from FOLLOW (T9 re-review minors)
7d6c0a4 test: smoke 3 check 3 proves the stop is for the player; no empty passes (T9 review)
f3c1817 test: sprint 1 smoke ignores failed Overpass mirror requests, as smoke 2 does
9e49d5e test: integration smoke for map AI traffic and narrow warnings
61027e2 fix: warning wraps after the sentence on narrow screens (text-wrap pretty; balance split 'masih | aktif!') (T7 review #1)
3ab4f6d fix: smaller warning text on narrow screens so it clears the dash and minimap (W1)
67e51c4 docs: view cone comments name halfRad; updateTraffic keeps its doc comment (T6 re-review minors)
3f06a71 docs: session 5 handoff for map sprint 3 (T5 done, T6 fix awaits recheck)

$ git tag --points-at d47a0d2
peta-nyata-3-code-complete
```

The only commit after these is this handoff file.

## Done this session

| Task | Commits | Result |
|---|---|---|
| T6 recheck (map traffic wiring) | `24d0fdb` (fix from session 5), `67e51c4` (comments) | Re-review APPROVED. QA recheck PASS 5/5: at FOV 95 on 16:9, 21:9 and 32:9 screens, 0 cars appear or disappear on screen. Ramai holds 12 cars. `startMap` drops the old traffic in the same tick. |
| T7 (W1, `#warn` on narrow screens) | `3ab4f6d`, `61027e2` | At ≤ 480 px the warning is 26 px, 2 lines, split after "aktif!", with 0 px overlap with `#dash` and `#minimap` at 375/360/414 px. Before the fix it was 4 lines and overlapped the dash by 115 px. Desktop is unchanged at 44 px. Review APPROVED, QA PASS. |
| T9 (integration smoke) | `9e49d5e`, `7d6c0a4`, `232d2e6`, plus `f3c1817` for smoke 1 | `tests/smoke-peta-nyata-3.mjs` passes 11 checks. Review asked for changes (check 3 had no upper bound); after the fix the re-review is APPROVED. Smoke 1 got the Overpass-mirror noise filter that smoke 2 already had. |
| Final review | `e9dbaf0` | It found no integration defect. The contract now records, under three MUSTs, the owner's 2026-12-09 13:15 acceptance of T4 with known limits: off-road 2.18 %, 38 overlap pairs, 3 cars stuck > 60 s on seed 8. Three small fixes are also in that commit. |
| Final QA | none | It found **F1** (critical): AI cars coming round a bend hit a parked player. Everything else passed, or passed within the accepted limits. |
| T10 (fix F1) | `d47a0d2` | `playerLaneAhead` measures the player along the car's lane. `cornerFollowLimit` also measures along the exit road after a turn. The follow helpers moved to the new `src/follow-limit.js`, and `src/map-traffic.js` is now 650 lines. Review APPROVED. QA PASS: 39 probes, 0 overlaps, minimum rest 5.68 m; the BASE control still collides in 2 of 8. |

Checks run at `d47a0d2`:
- `npm test`: 1087/1087.
- kemudipeta `app` suite: 236/236 (run at `f3c1817`; T10 does not touch kemudipeta).
- Smoke 1: PASS 10.
- Smoke 2: PASS 20.
- Smoke 3: PASS 11.
- T4 probe residuals are byte-identical to the accepted baseline.

## Open: owner decisions (ask the owner, do not decide alone)

1. **Windows FPS gate on Ramai.** This is the primary ship gate. The owner runs it on the Windows PC:
   1. In the map menu, set Lalu lintas to Ramai.
   2. Press Mulai Dago.
   3. Press F to show the FPS overlay, then drive the route.

   Steps and baseline: `tests/smoke-peta-nyata.md` and `docs/superpowers/evaluations/2026-12-05-peta-nyata-fps.md`. If it passes, tag `peta-nyata-3-complete` at the tested commit. If it fails, lower `TRAFFIC_LEVELS.busy` in `src/map-traffic-setting.js`, then retest. Final review M1: the 1 ms drive-index queue runs on top of the 4 ms tile budget, and this gate shows whether that hurts. The macOS overlay showed 60 FPS with the longest frame at 19 ms, for information only.
2. **F2, a contract number.** The MUST "AI muncul" says every car is ≤ 300 m from the player at 5 s. By design, cars are scattered ≤ 300 m out and despawned only beyond 350 m, and QA saw 302 m and 313 m. The recommendation is to change the contract to ≤ 350 m (`docs/superpowers/contracts/2026-12-08-peta-nyata-3-contract.md`, the first MUST).
3. **Push and PR** of `feat/peta-nyata-3`. Only with the owner's approval.
4. **Stakeholder report.** Ask the owner whether they want one. If yes, see the user's global instructions: a plain HTML file under `docs/stakeholder/`, not committed.
5. **T7 landscape.** At 667×375, and at widths just over 480 px, the warning still overlaps the dash and minimap. This predates the sprint and is outside the contract. Ask whether it is a follow-up or should be fixed now.

## Follow-ups recorded (not done)

These are all in the ledger `.superpowers/sdd/2026-12-08-peta-nyata-3/progress.md`; read it bottom-up.

- **T10 review M1:** a blind spot of about 1 m at the outer apex of kinks of 78° or more. 4 of 2400 simulated cases fail, against 178 on BASE. Fix idea: measure the player's distance to the segment between lane points instead of a ±1 m window (`src/follow-limit.js:112`).
- **T10 review M2:** `#exitLegs` returns one open-ended leg, which causes a short, cautious slowdown on the corner.
- **Smoke 3:** check 3 still picks only straight roads, so add a bend case. Method: `final-qa.md` "Reproduction", `curveMax 0.92`.
- **Stop creep:** in the last metre of a stop, cars creep and the brake lamp flickers. This predates T10.
- **Junction wait:** cars may wait inside a junction when the player stands 6 m past it.
- **Final review M2/M3:** `ROAD_RANK` and the road `rank` field are unused; `map-traffic.js` and `traffic-spawner.js` import each other.
- **Final review, pre-existing:** traffic meshes are removed without `dispose()`; a `null` or broken settings JSON stops the app.
- **T4 deferred minors #7 and #9:** a nested ternary, and crawling through close node pairs (R34).
- **Debug hook:** `__sim.view.setFov` changes only the camera, not `settings.fov`. QA must use the FOV slider.
- **Design hook:** the hook flags the `.toast` left border at `src/style.css:80` (side-tab). It predates the sprint and was left as is. Suppressing it needs the owner's approval.

## Process files (git-ignored, under `.superpowers/sdd/2026-12-08-peta-nyata-3/`)

- **T6:**
  - `task-6-rereview-1.md`
  - `task-6-qa-recheck.md`
  - `t6qa-recheck-evidence/`
- **T7:**
  - `task-7-review.md`
  - `task-7-qa.md`
  - `t7qa-evidence/` (`probe.js` is a reusable W1 probe)
- **T9:**
  - `task-9-brief.md`
  - `task-9-verdict.md`
  - `task-9-report.md`
  - `task-9-review.md`
  - `task-9-fix-1.md`
  - `task-9-rereview-1.md`
  - `t9-evidence/`
- **Final:**
  - `final-review.md`
  - `final-qa.md`
  - `final-qa-evidence/` (browser stop probes and reproduction steps)
- **T10:**
  - `task-10-brief.md` (the corrections at the end override the text above them)
  - `task-10-verdict.md` (KLAIM 1–24)
  - `task-10-report.md`
  - `task-10-review.md`
  - `task-10-qa.md`
  - `t10-evidence/`
  - `t10qa-evidence/`
- **Ledger:** `progress.md`. Its last lines list everything that is open.

## How to run things

```sh
cd /Users/isana/orca/projects/setengah-kopling
git checkout feat/peta-nyata-3
# unit suite
timeout -k 10s 600s npm test </dev/null >/tmp/npm.log 2>&1; grep -E "^# (tests|pass|fail)" /tmp/npm.log
# smokes (need the static server below; run one at a time)
for s in smoke-peta-nyata smoke-peta-nyata-2 smoke-peta-nyata-3; do
  O=$(mktemp -d)
  SK_URL=http://localhost:8080/ OUT=$O PLAYWRIGHT_CORE=/Users/isana/.openclaw/workspace/node_modules/playwright-core \
    timeout -k 10s 600s node tests/$s.mjs </dev/null >/tmp/$s.log 2>&1
  grep -E "^SMOKE" /tmp/$s.log
  rm -rf "$O"
done
# kemudipeta app suite
(cd /Users/isana/orca/projects/kemudipeta/app && timeout -k 10s 600s npm test </dev/null >/tmp/kp.log 2>&1; tail -n 8 /tmp/kp.log)
```

- **Browser:** open http://localhost:8080. Set Lalu lintas (`#mapTraffic`: off / medium / busy). On macOS, set it through the DOM and a `change` event, because the arrow keys open the native list. Then press Mulai Dago.
- **Debug hooks:** `window.__sim.mapTraffic`, `__sim.world`, `__sim.view`, `__sim.car`, `__sim.startMap(id)`, `__sim.topView(x, z, h)`.
- **Headless T4 probes:** `final-qa.md` "Reproduction".
  - Run them from the working tree with `REPO` pointing at a `git archive` snapshot of a commit.
  - `off-break.mjs` is in `rr3-evidence/`, and `dago-sim.mjs` is in `t4-probes/`.

## Background processes (left running on purpose)

`ccd` job **`sk-lan`** is RUNNING with pid 96255. It is the static server for the smokes and LAN play testing (`bunx serve -l tcp://0.0.0.0:8080 .`), and it serves the live working tree.

- Check: `ccd status | grep sk-lan`. Log: `ccd logs sk-lan` (`/Users/isana/.claude/run/sk-lan.log`).
- Stop: `ccd stop sk-lan`. Without ccd: `kill 96255`.

The other ccd jobs (`t6qa*` and others) are stopped jobs or belong to other projects. Leave them alone. No subagents are open.

## How to resume

1. Run `git log --oneline -2` on `feat/peta-nyata-3`. Expect this handoff commit, then `d47a0d2`.
2. Ask the owner for the Windows FPS gate result and for decisions 2–5 above.
3. If the FPS gate passes, run `git tag peta-nyata-3-complete <tested commit>`. If F2 is approved, edit the contract number and commit with pathspecs.
4. Push and open a PR only after the owner approves. Write the PR body from `git diff main...HEAD` and the ledger, and end it with the attribution lines in use.
5. Commit only with pathspecs: `git add <file> && git commit -m "…" -- <file>`.
