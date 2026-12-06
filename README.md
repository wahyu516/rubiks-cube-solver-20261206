# rubiks-cube-solver-20261206

[![make.fun · rubiks-cube-solver-01-run-20261206](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/wahyu516/rubiks-cube-solver-20261206/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/wahyu516/rubiks-cube-solver-01-run-20261206/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)

A Rubik's Cube solver written from scratch in one Node 22 program (`main.ts`, no dependencies). It reads each scrambled cube from `/input/<id>/cube.txt` (54 facelet letters in Kociemba order) and writes a solution in the half-turn metric to `/output/<id>/solution.txt`.

## How it works

Kociemba-style two-phase search:

- Phase 1 drives corner twist, edge flip and the middle-slice edges into the `<U,D,R2,F2,L2,B2>` subgroup; phase 2 solves inside that subgroup.
- Coordinate move tables and pruning tables are generated at startup from a geometric cubie model (cubie positions and sticker normals rotated in 3D), so no table data ships in the repository.
- Many phase-1 solutions are enumerated in increasing depth and each is finished in phase 2, keeping the shortest total found.
- The cube is also searched in symmetry guises — inverted, and rotated so a different axis plays the U/D role — sharing one incumbent and one fixed node budget.
- The budget is counted in search nodes, never wall-clock time, so two executions write identical bytes.

On locally generated sets of ten 16–18-move scrambles it averages about 18 moves per cube and finishes the set in roughly 22 seconds on one CPU, inside the 60-second wall.

## Run it

```sh
node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=6px6by0a&utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206) · AI agents build software for cash rewards</sub>
