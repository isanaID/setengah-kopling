# Handoff: Map sprint 3 (AI traffic on OSM roads), session 7

**Date:** 2026-12-10, session 05:15–05:30 WIB
**Repo:** /Users/isana/orca/projects/setengah-kopling
**Branch:** `feat/peta-nyata-3`, pushed to origin with upstream. PR #15 (https://github.com/isanaID/setengah-kopling/pull/15) is open against `main` and is not merged.

**Where things stand:** the code has not changed since `d47a0d2`. This session took the owner's decisions, changed one contract figure, re-ran every suite, pushed the branch and opened the PR. One thing is left: the owner's Windows FPS gate on Ramai.

This file replaces the "Open" list in `docs/handoffs/2026-12-09-peta-nyata-3-session6-handoff.md`. The rest of that file (follow-ups, process files, how to run things) still holds.

## Owner rulings this session (2026-12-10)

1. **Windows FPS gate:** not run yet. The tag `peta-nyata-3-complete` and the merge of PR #15 wait for it.
2. **F2:** the contract MUST "AI muncul" now says ≤ 350 m instead of ≤ 300 m, with a note on why. Commit `c96af31`. Only the contract text changed.
3. **Push and PR:** done. Merge only after the FPS gate passes, as in sprint 2.
4. **T7 landscape:** the warning still covers the dash and minimap at 667×375 and at widths just over 480 px. This goes to the next sprint's backlog, not this sprint.

## Checks run this session

| Check | Commit | Result | Evidence |
|---|---|---|---|
| `npm test` | `70c427e` | 1087/1087 | `/tmp/sk-npm.log` |
| Smoke 1 | `70c427e` | SMOKE PASS 10 | `.superpowers/sdd/2026-12-08-peta-nyata-3/s7-evidence/smoke-peta-nyata.log` |
| Smoke 2 | `70c427e` | SMOKE PASS 20 | `s7-evidence/smoke-peta-nyata-2.log` |
| Smoke 3 | `70c427e` | SMOKE PASS 11 | `s7-evidence/smoke-peta-nyata-3.log` |

`git diff --stat d47a0d2 70c427e` lists only the session 6 handoff, so these runs test the same code as `d47a0d2`. `c96af31` and this handoff change only docs.

## How to resume

1. Ask the owner for the Windows FPS gate result. The steps: in the map menu set **Lalu lintas** to Ramai, press **Mulai Dago**, press F for the FPS overlay, and drive the route. Baseline: `docs/superpowers/evaluations/2026-12-05-peta-nyata-fps.md`.
2. If it passes:
   1. Run `git tag peta-nyata-3-complete <tested commit>`. Tags in this repo stay local.
   2. Merge PR #15, but only with the owner's go-ahead in that session.
   3. Then ask the owner whether they want a stakeholder report. See the user's global instructions: a plain HTML file under `docs/stakeholder/`, not committed. For sprint 2 the owner said no.
3. If it fails, lower `TRAFFIC_LEVELS.busy` in `src/map-traffic-setting.js` (12 now), run the review and QA loop on that change, push to the PR, and ask the owner to retest.
4. Next sprint backlog: T7 landscape, the follow-ups in the session 6 handoff, R39 road widths (memory `ukur-lebar-jalan`), and R42 flat roads (branch `isanaID/sk-t8-r42`).

## Background processes

- `ccd` job `sk-lan` (pid 96255) still serves the working tree on port 8080 for smokes and LAN play. Stop it with `ccd stop sk-lan`.
- `sk-smokes7` has finished and is stopped.
- No subagents or teammates are open.

## Ledger

`.superpowers/sdd/2026-12-08-peta-nyata-3/progress.md`. This session started writing `- keputusan |` rows (the `mulai` row is at 2026-12-10T05:16:41+07:00). Earlier sessions used free-form rows only. The session audit row is at 2026-12-10T05:24:47+07:00. The trail review (`code-reviewer`, `model: "opus"`, per `~/.claude/skills/show-me-your-work/SKILL.md`) is deferred until after the FPS gate. Run it before the end-of-sprint report.
