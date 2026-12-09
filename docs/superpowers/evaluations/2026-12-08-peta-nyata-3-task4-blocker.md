# Task 4 blocker: junction yield, fix round 3 of 3 did not meet the gate

Date 2026-12-08. Branch feat/peta-nyata-3, HEAD cbb95e1 (round 3, not yet reviewed). Ledger: .superpowers/sdd/2026-12-08-peta-nyata-3/progress.md.

## What was tried
- Round 1 (42a43eb): left-turn sweep, right-turner rule (R17), parked player, arm identity. Passed fixtures; re-review found the 90° stop-line assumption, late fast rival, corner jump.
- Round 2 (0689ad8 + 3c2f9db): geometric stop line (R23), commit by braking distance (R24), corner clamp, no AI on narrow roads (R21) or the smaller arm of a sharp merge (R22, R22a). Passed fixtures; on the real Dago map long stop lines pushed turn paths off the road and AI cars still overlapped (21 pairs in 3 seeds at 150 cars).
- Premise test (task-4-overlap-classes.md): the overlaps were mostly not junction failures (12 bend/lane-pose, 5 long turn paths, 3 never-asked junction cars, 1 rear-end at a bend).
- Round 3 (cbb95e1): each class fixed at its cause (R27 smooth lane pose, R28 follow along the road, R29 short turn path, R30 never-asked car asks, R31 clear stop lines, R32 handover respects forbidden). npm test 1050/1050; 91/92 mutants killed (survivor M9 equivalent).

## Gate result (RESPAWN=1 dago-sim 150 cars, 300 s)
| Seed | Overlap pairs (HEAD 3c2f9db) | Pairs at cbb95e1 | Off-road % (baseline) |
|---|---|---|---|
| 1 | 6 | 5 | 2.32 (2.15) |
| 2 | 5 | 4 | 2.38 (2.39) |
| 3 | 10 | 1 | 1.79 (1.94) |
Gate asked for 0 pairs; 10 remain (overlap frames 390 → 55).

Remaining pairs by class:
- b, 2: oncoming cars at 75° and 85° kinks on 4.5–5 m two-way roads. Geometric limit (two boxes cannot pass there whatever the follow rule).
- a2-near, 5: two 0.01–0.018 m contacts from the zero margin (R31); one probe respawn 0.1 m from a node; one late car stopped 1.2 m past its line (0.33 m); one 0.007 m contact of facing turns on a 10 m piece.
- a1, 2: one-node lookahead (a car sees the junction 7.92 m out at 12.2 m/s, needs 11.4 m to stop; 1.31 m deep); a late car past its line between nodes 3.2 m apart (0.066 m).
- g, 1: Pasupati flyover over a ground road; artefact of the flat 2D probe.
Fixture stress: 0 overlaps on all kinds except mergeLink (a link forbidden to AI along its whole length, where the probe still places AI cars), which also jams at densities 6 and 8 (new, cause not traced).

## Root-cause hypothesis for what remains
- Real defects: (1) the yield decision looks one node ahead, so in node clusters a fast car meets a junction it can no longer stop for; (2) a late car that stops past its line still stands in the junction mouth.
- Geometry limits: very sharp kinks on narrow two-way roads.
- Probe artefacts: flyover, respawn on a node, cars placed on forbidden pieces.
- The density is 150 AI cars on the map; Ramai is 12 cars around the player. How often the residuals appear at Ramai is unmeasured.

## Not done
- No independent review of cbb95e1 yet.
- Off-road on seed 1 is 0.17 points above baseline, cause not traced.

## Independent review of cbb95e1 (task-4-rereview-3.md): REGRESSION FOUND, 1 Important, 4 Minor
- Over 10 Dago seeds round 3 beats round 2: overlap pairs 90 → 39, cars still > 60 s 139 → 12, off-road ≈ 2.10 % (baseline 2.14 %; seed 1's 2.32 % is seed noise), per-frame cost 2.1 → 1.7 ms.
- I1 (Important, regression): permanent jam at two 3-arm nodes 3.4 m apart. Two late cars each count as inside the other's node while on their exit turn; two-car replay locks in 35 of 201 timings (round 2: 9), 0 overlaps. Breaks "no permanent jam".
- M1: the mergeLink jam needs an AI car on a forbidden link, so it is a probe artefact.
- M2: R27 makes an inner-lane car at a kink look slow (2.9 m/s visible while v = 8 m/s).
- M3: R30 deviation not listed: a late car yields only to cars already inside.
- M4: correction to this file: the two "geometry limit" pairs are a missing give-way rule for oncoming cars at sharp kinks on narrow roads, not a physical limit.
- Seen in both rounds (not regressions): a 16.8 m loop road traps cars, 31° merges overlap, turning cars jump 1–2.6 m when crossing a tile edge.

## Round 4 (owner-approved, 2026-12-09): 433dcb2, gate not met, review says keep
- Rulings R33 (close-node cycle tie-break), R34 (speed cap for the node after the chosen one), R35 (late car stops before the rival path). npm test 1057/1057; 103/107 mutants.
- Gate misses: replay 7 dead of 201 (round 3: 35); 3 stuck cars on seed 8 at a 3.4 m node pair; off-road mean 2.18 % against 2.14 %.
- Independent review (task-4-rereview-4.md), 30 seeds: overlap pairs 117 → 103, cars still > 60 s 61 → 45, off-road 2.157 → 2.154 % (noise). The off-road and 12 m gates also fail for round 3 on other seeds, so they cannot separate regression from noise.
- What remains: the 7 dead replay runs are a follow lock (two cleared cars hold each other; same in round 3), and R33 cycles where neither car's path is clear wait forever; R34 makes those more common (seeds 11–30: 42 stuck with R34, 24 without, but 65 vs 87 overlap pairs).
