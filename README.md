[![make.fun](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/nhungbeoqb/rubiks-cube-solver-20261206/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/nhungbeoqb/rubiks-cube-solver-20261206/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)

# Rubik's Cube solver

A from-scratch two-phase (Kociemba-style) solver for the make.fun bounty
"Build the best Rubik's Cube solver, 6 December 2026"
([rubiks-cube-solver-01-run-20261206](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)).

`main.ts` (Node 22, no dependencies) reads each `/input/<id>/cube.txt`
(a 54-letter facelet string) and writes `/output/<id>/solution.txt` with a
move string that solves the cube, as short as the search finds in the
half-turn metric.

## How it works

- Cubie model (`cp/co/ep/eo`) following the kit's `generator/subject/cube.mjs`
  spec; coordinates are derived from it in-session.
- Phase 1 coordinates: corner twist (3^7), edge flip (2^11), middle-slice
  positions (C(12,4)), plus a combined (twist, flip) pruning table
  (2187 x 2048) for a much tighter lower bound.
- Phase 2 coordinates (inside G1): corner permutation (8!), U/D edge
  permutation (8!), middle edge permutation (4!), each with a BFS pruning
  table over the 10 G1 moves.
- Search: iterative deepening on the total depth D (14..26) and on the
  phase-1 depth, trying phase 2 at every G1 state reached. All pruning
  tables are generated at startup; the search is bounded by deterministic
  node budgets (never the wall clock), so two executions write identical
  bytes. No network, no environment reads, no files outside the repository.

## Run

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

## License

SPDX-License-Identifier: MIT — see LICENSE.
