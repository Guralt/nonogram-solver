# Nonogram Solver

[![make.fun](https://img.shields.io/badge/make.fun-bounty-blue)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![bounty](https://img.shields.io/badge/bounty-nonogram--solver--01--run--20261202-green)](https://make.fun/bounty/nonogram-solver-01-run-20261202)

A fast, deterministic nonogram solver written from scratch in plain
JavaScript (Node 22, no dependencies), built for the
[make.fun nonogram solver bounty](https://make.fun/bounty/nonogram-solver-01-run-20261202).

## How it works

- **Exact line solving** — for every row and column, a dynamic program
  enumerates which cells can be filled or must stay empty over all
  placements of the clue that agree with the known cells, iterated to a
  fixed point.
- **Probing** — when propagation stalls, every unknown cell is tried both
  ways; a value that contradicts is ruled out, and whatever both trials
  agree on is kept. This is what cracks the planted puzzles that line
  solving alone cannot finish.
- **Depth-first search** — when probing stalls, the solver branches on the
  most constrained line (fewest consistent placements), filled first, with
  full propagation and probing after every guess.
- **Deterministic** — all work is budgeted by a counter of line solves,
  shared across the set (600,000 total, 150,000 per puzzle). No clock, no
  unseeded randomness: two runs write byte-identical outputs.

## Results (practice set, `grade-local`)

| Instance | Size | Result |
| --- | --- | --- |
| i001–i006 | 22×17 – 49×40 | solved |
| i007–i010 | 60×67 – 65×69 | unsolved (valid empty grid) |

Practice score **600,000 / 1,000,000** (6 of 10 puzzles solved), against the
house baseline's 200,000. Total wall time ≈ 19 s for the set of 10
(limit 60 s).

## Usage

```sh
node main.ts
```

Reads `/input/<id>/puzzle.txt`, writes `/output/<id>/solution.txt`
(`MAKEFUN_INPUT_DIR` / `MAKEFUN_OUTPUT_DIR` override the paths locally).
