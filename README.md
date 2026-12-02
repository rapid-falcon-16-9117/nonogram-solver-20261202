# Nonogram solver — 6/10 practice puzzles solved (600,000 points)

An original nonogram solver written from scratch in TypeScript (Node 22, no
dependencies): exact line solving by dynamic programming over block
placements, iterative propagation across rows and columns, and deterministic
backtracking search — whole-line placement branching on the most constrained
line, otherwise a branch on the most balanced cell. The search budget is
counted in work (nodes, scaled by puzzle area), never in wall-clock time, so
two executions on the same set write byte-identical outputs.

Practice set (kit `practice/`): **6/10 puzzles solved (600,000 of 1,000,000
points)** — all six puzzles up to 49×40, in about 8 s total wall time, well
under the 60 s budget. The four 60–70-a-side puzzles resist line solving,
probing and the work-budgeted search alike (their line solver fixes 2 cells
and a full probing sweep fixes ~1), so they are left as format-valid
propagation grids; the per-puzzle work budget keeps them from eating the
set's wall clock.

## Layout

- `main.ts` — the solver. Reads each `/input/<id>/puzzle.txt` and writes
  `/output/<id>/solution.txt` (`#` filled, `.` empty, one line per row).
- `LICENSE` — MIT, copied from the competition kit's starter.

## How it works

1. **Line solver** — for each row/column, forward/backward DP tables over
   the clue's blocks decide which cells are filled in every consistent
   placement and which are empty in every consistent placement; forced cells
   are fixed.
2. **Propagation** — a dirty-line queue re-solves only the rows/columns
   touched by newly fixed cells until a fixpoint.
3. **Search** — when propagation stalls, the line with the fewest consistent
   placements (capped count) is branched on: if it has at most 32 placements
   each is tried as a whole line, otherwise the most balanced unknown cell
   of that line is branched on, majority value first. A deterministic
   per-puzzle node budget caps the search; if it is exhausted the solver
   still writes a format-valid grid from propagation.

## Badges

[![repo](https://img.shields.io/badge/repo-nonogram--solver--20261202-blue)](https://github.com/rapid-falcon-16-9117/nonogram-solver-20261202)
[make.fun bounty](https://make.fun/bounty/nonogram-solver-01-run-20261202)
