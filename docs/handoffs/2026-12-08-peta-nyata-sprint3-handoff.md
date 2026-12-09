# Handoff: real-world map, sprint 3 (AI traffic on the OSM road network)

**Date:** 2026-12-08
**Branch:** `feat/peta-nyata-3`, cut from `main` at `cbd014a`. Nothing is on it yet except this handoff.
**Session:** 1 of sprint 3. Sprint 2 is closed.

---

## Where things stand

Sprint 2 (tidy junctions, ground lean, start handbrake) is **complete**:
- merged into `main` as PR #14 (`cbd014a`);
- the owner's FPS gate on Windows passed on 2026-12-08;
- local tags `peta-nyata-2-code-complete` and `peta-nyata-2-complete`, both on `2980ebb`, not pushed.

At the close:
- SK `npm test` 903/903;
- kemudipeta `app` suite 236/236;
- `tests/smoke-peta-nyata-2.mjs` 20/20;
- `tests/smoke-peta-nyata.mjs` 10/10. Serve with `bunx serve`: the 5-connection backlog of `python3 -m http.server` crashes its last check.

kemudipeta `master` was fast-forwarded to `e3b0e55`, which `vendor/peta-inti` mirrors. It is local only, because kemudipeta has no remote.

Sprint 2 ledger (decisions, rulings R1–R48, deferred items): `.superpowers/sdd/2026-12-06-peta-nyata-2/progress.md` (git-ignored).

## Sprint 3: not started

Spec order (`docs/superpowers/specs/2026-12-05-peta-nyata-design.md:33-34`):
1. sprint 3: AI traffic on the OSM network;
2. sprint 4: test-examiner scenarios on real maps.

The spec also excludes buildings, trees, signs and traffic lights. There is no sprint 3 card, spec, plan or contract yet.

### Owner decisions that go into sprint 3 (2026-12-08)

- **R42, car lean: keep it.** Flatten roads across their width in sprint 3, so the car leans less on a straight road over a side slope. The largest lean today is 10.06° on Djuanda, from a 17.75 % ground slope.
- **R40 / D1, flyover stubs: drop the ones under ~2 m.** This needs a change in the kemudipeta core, then a vendor sync. Never edit `vendor/peta-inti/` by hand.
- **F1, latched handbrake against full throttle in 1st: leave it.** The car creeps about 3.5 m before it stalls, and a real handbrake does the same.
- **M2, axis handbrake or a P switch that stays on: leave it.** The start latch releases on the first frame for an axis. Revisit only if someone uses that hardware.
- **No stakeholder report** for sprint 2.
- **R39, road widths, comes after sprint 3.** Memory note `ukur-lebar-jalan`: 90 % of Dago ways use class default widths.

### Backlog carried into sprint 3 (from the sprint 2 ledger and final QA)

- **W1.** At 375×667, with the handbrake latched, main's handbrake warnings ("Rem tangan masih aktif! Lepas rem tangan") wrap to 4 lines and cover `#dash` by 115 px and `#minimap` by 52 px. Long `#warn` texts already overlapped at that size before, and main's `#lamps` row added 32 px. Likely fix: a smaller `#warn` font on narrow screens. Source: `.superpowers/sdd/2026-12-06-peta-nyata-2/final-qa.md`.
- **I1, plus the phantom duplicate junction.** Duplicate `junctions()` pairs where a pack tile meets a live tile: one at 2.0 m near (82.9, 857.1), and `16/52359/34023/-193:2793` 4.97 m from its twin. The 0.3 m contract rule still holds.
- **`junctions()` is empty without the render queue.** The junction index only fills through `tile-mesh.js` (T5 hook). AI traffic that needs the junction graph headless, or before tiles are drawn, must handle this. **This matters for sprint 3.**
- Smaller items:
  - drop the private.coffee Overpass mirror;
  - R38 kerbs;
  - the tile key is built in two places;
  - `simulate()` in `src/main.js` is about 55 lines after the merge, over the 50-line rule;
  - unused `trimRun`;
  - tiles cached in the browser before sprint 2 never get the bridge/layer tags.
  - Source: `.superpowers/sdd/2026-12-06-peta-nyata-2/final-review.md`.

### What sprint 3 can build on (sprint 2 interfaces)

- `RealWorld.junctions()` gives `{id, x, z, tiles, arms, internal}`. `junctionAt(x, z)` gives `{id, x, z}` or `null`. `roadQuery(x, z)` gives a RoadAnswer, with an optional `junction` field. All are in `src/real-world.js`.
- Junction arms carry the road index and the heading. The core's junction graph is in `vendor/peta-inti` (`tileJunctions`, `peekTileJunctions` in `src/tile-junctions.js`).
- `window.__sim` debug hooks: `topView(x, z, h)`, `car`, `map` (with `streamer`), `world`.
- The time-boxed tile queue (`src/time-boxed-queue.js`, 4 ms per frame) is the place for any per-tile precomputation. Never compute in the physics step: T5's F1 was a 0.3–1.5 ms build inside physics.

## How to resume

1. Read this handoff.
2. Read the spec `docs/superpowers/specs/2026-12-05-peta-nyata-design.md` (AI traffic is out of scope there; read what it rules out), the sprint 2 design `docs/superpowers/specs/2026-12-06-peta-nyata-2-design.md`, and the memory notes `peta-nyata` and `ukur-lebar-jalan`.
3. Start the harness from the top, per `~/.claude/CLAUDE.md`:
   - `clarify-intent`: one intent card for sprint 3, approved by the owner;
   - `brainstorming`, with the open questions below;
   - `writing-plans`, with Task 0 as a data check and the last task as an integration smoke;
   - `sprint-contract`;
   - execution, one task at a time with review and QA.
4. Before dispatching, measure the files each task touches. If tasks share no files, use Orca workers in parallel; if they do, run them serially.

### Open questions for the brainstorm (the owner decides)

- How many AI cars, and how far from the player? (FPS budget: the owner's Windows gate must still pass.)
- Do AI cars follow one-way streets (`oneway` on 13 % of Dago ways), give way at junctions, and stop for the player?
- Is lane keeping in scope for sprint 3: left-hand traffic, the lane offset from the road's centre line, and road widths? R39 road widths come after sprint 3, so lane offsets stay rough.
- Do the sprint 2 backlog items (flatten roads across their width, flyover stubs, W1, I1) go into this sprint, or into their own fix sprint first?

## Standing constraints

- Never push, merge or tag-push without the owner's approval.
- Leave the ccd job `sk-lan` running: LAN server at http://192.168.110.21:8080, serving the main worktree. Don't touch other projects' ccd jobs.
- Run the full suite one at a time only; workers run single test files.
- At most 3 fix rounds per task, then escalate.
- Every reviewer or QA prompt gets the `tangga-kepastian` reviewer addendum, and evaluators run with `model: "opus"`.
- Every `tdd-build-agent` dispatch names exactly one `*-verdict.md`. The controller writes the `→` lines.
- The leftover worktree `/Users/isana/orca/workspaces/setengah-kopling/sk-t7-handbrake` (Orca T7 worker) is safe to delete; its work is merged.
