// Nonogram solver for make.fun nonogram-solver-01-run-20261202.
// Original implementation written from scratch: exact line solving by dynamic
// programming over block placements, iterative propagation over rows and
// columns, and deterministic backtracking search (whole-line placement
// branching, otherwise a most-balanced-cell branch). The search budget is
// counted in work (nodes), never in wall-clock time, so two executions of
// the program on the same set write byte-identical outputs.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

const INPUT = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Scratch tables, sized for the largest line the competition allows
// (a side is at most 70 cells, so a clue has at most 35 blocks).
const S = 71;
const can = new Uint8Array(S * S);
const canR = new Uint8Array(S * S);
const cntF = new Float64Array(S * S);
const cntR = new Float64Array(S * S);
const prefE = new Int32Array(S + 1);
const prefF = new Int32Array(S + 1);
const cover = new Int32Array(S);

type Clue = number[];

interface Puzzle {
  w: number;
  h: number;
  rows: Clue[];
  cols: Clue[];
}

function parsePuzzle(text: string): Puzzle {
  const lines = text.split('\n');
  const head = (lines[0] ?? '').trim().split(/\s+/);
  const w = Number(head[0]);
  const h = Number(head[1]);
  const rows: Clue[] = [];
  const cols: Clue[] = [];
  for (let r = 0; r < h; r++) {
    const t = (lines[1 + r] ?? '0').trim();
    rows.push(t === '0' || t === '' ? [] : t.split(/\s+/).map(Number));
  }
  for (let c = 0; c < w; c++) {
    const t = (lines[1 + h + c] ?? '0').trim();
    cols.push(t === '0' || t === '' ? [] : t.split(/\s+/).map(Number));
  }
  return { w, h, rows, cols };
}

function computePref(line: Int8Array, n: number): void {
  prefE[0] = 0;
  prefF[0] = 0;
  for (let i = 0; i < n; i++) {
    prefE[i + 1] = prefE[i] + (line[i] === EMPTY ? 1 : 0);
    prefF[i + 1] = prefF[i] + (line[i] === FILLED ? 1 : 0);
  }
}

// Fill can[i][j] / canR[i][j]: can the first j blocks fit in the first i
// cells / the last k-j blocks fit in the cells from i on. Returns false
// when no placement of the clue is consistent with the known cells.
function computeTables(line: Int8Array, n: number, clue: Clue): boolean {
  const k = clue.length;
  computePref(line, n);
  can[0] = 1;
  for (let i = 1; i <= n; i++) {
    can[i * S] = can[(i - 1) * S] && line[i - 1] !== FILLED ? 1 : 0;
  }
  for (let j = 1; j <= k; j++) {
    can[j] = 0;
    const b = clue[j - 1];
    for (let i = 1; i <= n; i++) {
      const base = i * S;
      let v = 0;
      if (line[i - 1] !== FILLED && can[base - S + j]) {
        v = 1;
      } else if (i >= b) {
        const s = i - b;
        if (
          prefE[i] - prefE[s] === 0 &&
          (s === 0 || line[s - 1] !== FILLED)
        ) {
          const pre = s === 0 ? 0 : s - 1;
          if (can[pre * S + (j - 1)]) v = 1;
        }
      }
      can[base + j] = v;
    }
  }
  if (!can[n * S + k]) return false;
  for (let j = 0; j < k; j++) canR[n * S + j] = 0;
  canR[n * S + k] = 1;
  for (let i = n - 1; i >= 0; i--) {
    const base = i * S;
    canR[base + k] = line[i] !== FILLED && canR[base + S + k] ? 1 : 0;
    for (let j = k - 1; j >= 0; j--) {
      let v = 0;
      if (line[i] !== FILLED && canR[base + S + j]) {
        v = 1;
      } else {
        const b = clue[j];
        const e = i + b;
        if (
          e <= n &&
          prefE[e] - prefE[i] === 0 &&
          (e === n || line[e] !== FILLED)
        ) {
          const nxt = e === n ? n : e + 1;
          if (canR[nxt * S + (j + 1)]) v = 1;
        }
      }
      canR[base + j] = v;
    }
  }
  return true;
}

// Exact line solve: fix every cell whose value is forced in all placements
// consistent with the current line. Writes newly fixed cell positions into
// `changed` and returns their count, or -1 on contradiction. The line is
// updated in place.
function solveLine(
  line: Int8Array,
  n: number,
  clue: Clue,
  changed: Int32Array,
): number {
  const k = clue.length;
  if (!computeTables(line, n, clue)) return -1;
  // cover[p] counts the valid placements of some block covering cell p,
  // computed once per (block, start) instead of once per cell.
  cover.fill(0);
  for (let j = 0; j < k; j++) {
    const b = clue[j];
    for (let s = 0; s + b <= n; s++) {
      if (prefE[s + b] - prefE[s] !== 0) continue;
      if (s > 0 && line[s - 1] === FILLED) continue;
      if (s + b < n && line[s + b] === FILLED) continue;
      const pre = s === 0 ? 0 : s - 1;
      if (!can[pre * S + j]) continue;
      const nxt = s + b === n ? n : s + b + 1;
      if (!canR[nxt * S + (j + 1)]) continue;
      for (let t = s; t < s + b; t++) cover[t]++;
    }
  }
  let nChanged = 0;
  for (let p = 0; p < n; p++) {
    if (line[p] !== UNKNOWN) continue;
    let canEmpty = 0;
    for (let j = 0; j <= k; j++) {
      if (can[p * S + j] && canR[(p + 1) * S + j]) {
        canEmpty = 1;
        break;
      }
    }
    const canFill = cover[p] > 0 ? 1 : 0;
    if (!canEmpty && !canFill) return -1;
    if (canEmpty && !canFill) {
      line[p] = EMPTY;
      changed[nChanged++] = p;
    } else if (canFill && !canEmpty) {
      line[p] = FILLED;
      changed[nChanged++] = p;
    }
  }
  return nChanged;
}

// Number of placements of the clue consistent with the line, capped at cap.
function countPlacements(
  line: Int8Array,
  n: number,
  clue: Clue,
  cap: number,
): number {
  const k = clue.length;
  computePref(line, n);
  cntF[0] = 1;
  for (let j = 1; j <= k; j++) cntF[j] = 0;
  for (let i = 1; i <= n; i++) {
    cntF[i * S] = line[i - 1] !== FILLED ? cntF[(i - 1) * S] : 0;
    for (let j = 1; j <= k; j++) {
      let v = 0;
      if (line[i - 1] !== FILLED) v += cntF[(i - 1) * S + j];
      const b = clue[j - 1];
      const s = i - b;
      if (
        s >= 0 &&
        prefE[i] - prefE[s] === 0 &&
        (s === 0 || line[s - 1] !== FILLED)
      ) {
        const pre = s === 0 ? 0 : s - 1;
        v += cntF[pre * S + (j - 1)];
      }
      cntF[i * S + j] = Math.min(cap, v);
    }
  }
  return cntF[n * S + k];
}

// Fill cntF/cntR count tables (capped) for per-cell fill counting.
function computeCounts(line: Int8Array, n: number, clue: Clue, cap: number): void {
  const k = clue.length;
  computePref(line, n);
  cntF[0] = 1;
  for (let j = 1; j <= k; j++) cntF[j] = 0;
  for (let i = 1; i <= n; i++) {
    cntF[i * S] = line[i - 1] !== FILLED ? cntF[(i - 1) * S] : 0;
    for (let j = 1; j <= k; j++) {
      let v = 0;
      if (line[i - 1] !== FILLED) v += cntF[(i - 1) * S + j];
      const b = clue[j - 1];
      const s = i - b;
      if (
        s >= 0 &&
        prefE[i] - prefE[s] === 0 &&
        (s === 0 || line[s - 1] !== FILLED)
      ) {
        const pre = s === 0 ? 0 : s - 1;
        v += cntF[pre * S + (j - 1)];
      }
      cntF[i * S + j] = Math.min(cap, v);
    }
  }
  for (let j = 0; j < k; j++) cntR[n * S + j] = 0;
  cntR[n * S + k] = 1;
  for (let i = n - 1; i >= 0; i--) {
    cntR[i * S + k] = line[i] !== FILLED ? cntR[(i + 1) * S + k] : 0;
    for (let j = k - 1; j >= 0; j--) {
      let v = 0;
      if (line[i] !== FILLED) v += cntR[(i + 1) * S + j];
      const b = clue[j];
      const e = i + b;
      if (
        e <= n &&
        prefE[e] - prefE[i] === 0 &&
        (e === n || line[e] !== FILLED)
      ) {
        const nxt = e === n ? n : e + 1;
        v += cntR[nxt * S + (j + 1)];
      }
      cntR[i * S + j] = Math.min(cap, v);
    }
  }
}

// For each unknown cell, how many placements (capped) fill it. `out` is
// indexed by cell position; cells that are already known get 0.
function fillCounts(
  line: Int8Array,
  n: number,
  clue: Clue,
  total: number,
  out: Float64Array,
): void {
  const k = clue.length;
  const cap = Math.max(total, 1);
  computeCounts(line, n, clue, cap);
  for (let p = 0; p < n; p++) {
    if (line[p] !== UNKNOWN) {
      out[p] = 0;
      continue;
    }
    let sum = 0;
    for (let j = 0; j < k; j++) {
      const b = clue[j];
      const sMin = Math.max(0, p - b + 1);
      const sMax = Math.min(p, n - b);
      for (let s = sMin; s <= sMax; s++) {
        if (prefE[s + b] - prefE[s] !== 0) continue;
        if (s > 0 && line[s - 1] === FILLED) continue;
        if (s + b < n && line[s + b] === FILLED) continue;
        const pre = s === 0 ? 0 : s - 1;
        const nxt = s + b === n ? n : s + b + 1;
        sum += cntF[pre * S + j] * cntR[nxt * S + (j + 1)];
        if (sum >= cap) break;
      }
      if (sum >= cap) break;
    }
    out[p] = Math.min(cap, sum);
  }
}

// Enumerate every placement of the clue consistent with the line, up to
// `limit` placements. Each placement is a full line (FILLED in blocks,
// EMPTY elsewhere).
function enumPlacements(
  line: Int8Array,
  n: number,
  clue: Clue,
  limit: number,
): Int8Array[] {
  const k = clue.length;
  if (!computeTables(line, n, clue)) return [];
  const sufMin = new Int32Array(k + 1);
  for (let j = k - 1; j >= 0; j--) {
    sufMin[j] = sufMin[j + 1] + clue[j] + (j + 1 < k ? 1 : 0);
  }
  const out: Int8Array[] = [];
  const pattern = new Int8Array(n).fill(EMPTY);
  const rec = (j: number, pos: number): void => {
    if (out.length >= limit) return;
    if (j === k) {
      if (prefF[n] - prefF[pos] === 0) out.push(pattern.slice());
      return;
    }
    const b = clue[j];
    const last = n - b - sufMin[j + 1];
    for (let s = pos; s <= last; s++) {
      if (s > pos && line[s - 1] === FILLED) break;
      if (prefF[s] - prefF[pos] > 0) break;
      if (prefE[s + b] - prefE[s] !== 0) continue;
      if (s + b < n && line[s + b] === FILLED) continue;
      const nxt = s + b === n ? n : s + b + 1;
      if (!canR[nxt * S + (j + 1)]) continue;
      for (let t = s; t < s + b; t++) pattern[t] = FILLED;
      rec(j + 1, nxt);
      for (let t = s; t < s + b; t++) pattern[t] = EMPTY;
      if (out.length >= limit) return;
    }
  };
  rec(0, 0);
  return out;
}

const LINE_BRANCH_MAX = 32;

class Solver {
  w: number;
  h: number;
  rows: Clue[];
  cols: Clue[];
  grid: Int8Array;
  nodes: number;
  budget: number;
  // In-node probing pays only on puzzles where probing fixes cells
  // (decided by the root sweep); probeMisses counts consecutive fruitless
  // probe rounds across the whole search.
  probingOn: boolean;
  probeMisses: number;
  queued: Uint8Array;
  // Plain array queue: propagation can re-enqueue a line many times, so a
  // fixed-size typed array would silently drop entries past its end.
  q: number[];
  qHead: number;
  qTail: number;
  lineBuf: Int8Array;
  changedBuf: Int32Array;
  fillBuf: Float64Array;

  constructor(p: Puzzle) {
    this.w = p.w;
    this.h = p.h;
    this.rows = p.rows;
    this.cols = p.cols;
    this.grid = new Int8Array(p.w * p.h);
    this.nodes = 0;
    // Work budget scales with puzzle area only: deterministic across runs.
    // Medium puzzles get a large budget because the probing sweep is what
    // settles them; large puzzles get a small one because their search is
    // a lottery ticket, not a reliable solve.
    const area = p.w * p.h;
    this.budget =
      area <= 2500 ? 5000 + 8 * area : 200 + Math.floor(area * 0.075);
    this.probingOn = true;
    this.probeMisses = 0;
    this.queued = new Uint8Array(p.h + p.w);
    this.q = [];
    this.qHead = 0;
    this.qTail = 0;
    this.lineBuf = new Int8Array(71);
    this.changedBuf = new Int32Array(71);
    this.fillBuf = new Float64Array(71);
  }

  enqueue(id: number): void {
    if (!this.queued[id]) {
      this.queued[id] = 1;
      this.q[this.qTail++] = id;
    }
  }

  // Propagate from the given dirty lines until fixpoint. Returns false on
  // contradiction. The grid is updated in place.
  propagate(grid: Int8Array, initial: number[]): boolean {
    const { w, h } = this;
    this.queued.fill(0);
    this.qHead = 0;
    this.qTail = 0;
    for (const id of initial) this.enqueue(id);
    while (this.qHead < this.qTail) {
      const id = this.q[this.qHead++];
      this.queued[id] = 0;
      if (id < h) {
        const r = id;
        const off = r * w;
        for (let c = 0; c < w; c++) this.lineBuf[c] = grid[off + c];
        const nc = solveLine(this.lineBuf, w, this.rows[r], this.changedBuf);
        if (nc < 0) return false;
        for (let i = 0; i < nc; i++) {
          const c = this.changedBuf[i];
          grid[off + c] = this.lineBuf[c];
          this.enqueue(h + c);
        }
      } else {
        const c = id - h;
        for (let r = 0; r < h; r++) this.lineBuf[r] = grid[r * w + c];
        const nc = solveLine(this.lineBuf, h, this.cols[c], this.changedBuf);
        if (nc < 0) return false;
        for (let i = 0; i < nc; i++) {
          const r = this.changedBuf[i];
          grid[r * w + c] = this.lineBuf[r];
          this.enqueue(r);
        }
      }
    }
    return true;
  }

  unknownCount(grid: Int8Array): number {
    let n = 0;
    for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) n++;
    return n;
  }

  // The line with the fewest consistent placements (capped count): the
  // most constrained line is where a branch or a probe pays off most.
  // Cheap proxy first: take the three lines with the fewest unknown cells,
  // then the smallest placement count among those.
  pickLine(grid: Int8Array): {
    isRow: boolean;
    index: number;
    line: Int8Array;
    clue: Clue;
    count: number;
  } | null {
    const { w, h } = this;
    const top: { isRow: boolean; index: number; unknowns: number }[] = [];
    const consider = (isRow: boolean, index: number, unknowns: number): void => {
      if (unknowns === 0) return;
      let i = 0;
      while (i < top.length && top[i].unknowns <= unknowns) i++;
      if (i < 3) top.splice(i, 0, { isRow, index, unknowns });
      if (top.length > 3) top.length = 3;
    };
    for (let r = 0; r < h; r++) {
      const off = r * w;
      let n = 0;
      for (let c = 0; c < w; c++) if (grid[off + c] === UNKNOWN) n++;
      consider(true, r, n);
    }
    for (let c = 0; c < w; c++) {
      let n = 0;
      for (let r = 0; r < h; r++) if (grid[r * w + c] === UNKNOWN) n++;
      consider(false, c, n);
    }
    if (top.length === 0) return null;
    let bestCount = Infinity;
    let best = top[0];
    let bestLine: Int8Array | null = null;
    let bestClue: Clue | null = null;
    for (const cand of top) {
      let line: Int8Array;
      let clue: Clue;
      let n: number;
      if (cand.isRow) {
        n = w;
        line = new Int8Array(w);
        for (let c = 0; c < w; c++) line[c] = grid[cand.index * w + c];
        clue = this.rows[cand.index];
      } else {
        n = h;
        line = new Int8Array(h);
        for (let r = 0; r < h; r++) line[r] = grid[r * w + cand.index];
        clue = this.cols[cand.index];
      }
      const cnt = countPlacements(line, n, clue, LINE_BRANCH_MAX + 1);
      if (cnt < bestCount) {
        bestCount = cnt;
        best = cand;
        bestLine = line;
        bestClue = clue;
      }
    }
    if (bestLine === null || bestClue === null) return null;
    return {
      isRow: best.isRow,
      index: best.index,
      line: bestLine,
      clue: bestClue,
      count: bestCount,
    };
  }

  // Pick a branching move on the current (propagated) grid.
  // Returns either a whole-line placement branch or a single-cell branch.
  chooseBranch(
    grid: Int8Array,
  ):
    | { kind: 'line'; isRow: boolean; index: number; placements: Int8Array[] }
    | { kind: 'cell'; r: number; c: number; first: number }
    | null {
    const { w, h } = this;
    const pick = this.pickLine(grid);
    if (pick === null) return null;
    const n = pick.isRow ? w : h;
    if (pick.count <= LINE_BRANCH_MAX) {
      const placements = enumPlacements(
        pick.line,
        n,
        pick.clue,
        LINE_BRANCH_MAX,
      );
      if (placements.length >= 1) {
        return {
          kind: 'line',
          isRow: pick.isRow,
          index: pick.index,
          placements,
        };
      }
      return null;
    }
    // Too many placements to enumerate: branch on the most balanced cell.
    fillCounts(pick.line, n, pick.clue, pick.count, this.fillBuf);
    let bestP = -1;
    let bestBalance = Infinity;
    let bestFirst = FILLED;
    for (let p = 0; p < n; p++) {
      if (pick.line[p] !== UNKNOWN) continue;
      const f = this.fillBuf[p];
      const balance = Math.abs(f * 2 - pick.count);
      if (balance < bestBalance) {
        bestBalance = balance;
        bestP = p;
        bestFirst = f * 2 >= pick.count ? FILLED : EMPTY;
      }
    }
    if (bestP < 0) return null;
    return {
      kind: 'cell',
      r: pick.isRow ? pick.index : bestP,
      c: pick.isRow ? bestP : pick.index,
      first: bestFirst,
    };
  }

  // Full probing sweep: repeated passes over the unknown cells (each pass
  // tries every still-unknown cell both ways under propagation). A value
  // that contradicts fixes the cell to the other value (adopting that
  // trial's whole propagated grid); when both values survive, cells both
  // trials agree on are forced. Fixes compound across passes, so the
  // sweep repeats while a pass still moves cells. Returns the number of
  // cells fixed, or -1 when the grid turns out contradictory. Trials
  // count against the node budget, which caps the sweep.
  probeSweep(grid: Int8Array, nodeLimit: number): number {
    const { w, h } = this;
    let totalFixed = 0;
    for (let pass = 0; pass < 50; pass++) {
      const cells: number[] = [];
      for (let i = 0; i < grid.length; i++) {
        if (grid[i] === UNKNOWN) cells.push(i);
      }
      if (cells.length === 0) break;
      let passFixed = 0;
      for (const cell of cells) {
        if (grid[cell] !== UNKNOWN) continue;
        if (this.nodes >= nodeLimit) return totalFixed;
        const r = (cell / w) | 0;
        const c = cell % w;
        this.nodes++;
        const gF = grid.slice();
        gF[cell] = FILLED;
        const okF = this.propagate(gF, [r, h + c]);
        if (this.nodes >= nodeLimit) return totalFixed;
        this.nodes++;
        const gE = grid.slice();
        gE[cell] = EMPTY;
        const okE = this.propagate(gE, [r, h + c]);
        if (!okF && !okE) return -1;
        if (!okF) {
          grid.set(gE);
          passFixed++;
          continue;
        }
        if (!okE) {
          grid.set(gF);
          passFixed++;
          continue;
        }
        let changed = false;
        for (let i = 0; i < grid.length; i++) {
          if (grid[i] === UNKNOWN && gF[i] !== UNKNOWN && gF[i] === gE[i]) {
            grid[i] = gF[i];
            changed = true;
          }
        }
        if (changed) {
          passFixed++;
          const all: number[] = [];
          for (let i = 0; i < h + w; i++) all.push(i);
          if (!this.propagate(grid, all)) return -1;
        }
      }
      totalFixed += passFixed;
      if (passFixed === 0) break;
      if (this.unknownCount(grid) === 0) break;
    }
    return totalFixed;
  }

  // Probing: try the minority value of a few balanced unknown cells of the
  // most constrained line; when a try contradicts under propagation, the
  // cell is forced to the other value. Fixes the cell in the grid and
  // returns its position, or null when no probed cell yielded information.
  // Each try costs one unit of the deterministic work budget.
  probe(grid: Int8Array): { r: number; c: number } | 'budget' | null {
    const pick = this.pickLine(grid);
    if (pick === null) return null;
    const n = pick.isRow ? this.w : this.h;
    fillCounts(pick.line, n, pick.clue, pick.count, this.fillBuf);
    const cands: number[] = [];
    for (let p = 0; p < n; p++) {
      if (pick.line[p] === UNKNOWN) cands.push(p);
    }
    cands.sort(
      (a, b) =>
        Math.abs(this.fillBuf[a] * 2 - pick.count) -
        Math.abs(this.fillBuf[b] * 2 - pick.count),
    );
    const maxCands = Math.min(8, cands.length);
    for (let i = 0; i < maxCands; i++) {
      const p = cands[i];
      const r = pick.isRow ? pick.index : p;
      const c = pick.isRow ? p : pick.index;
      const f = this.fillBuf[p];
      const minority = f * 2 < pick.count ? FILLED : EMPTY;
      this.nodes++;
      if (this.nodes > this.budget) return 'budget';
      const g2 = grid.slice();
      g2[r * this.w + c] = minority;
      if (!this.propagate(g2, [r, this.h + c])) {
        grid[r * this.w + c] = minority === FILLED ? EMPTY : FILLED;
        return { r, c };
      }
    }
    return null;
  }

  dfs(grid: Int8Array, initial: number[]): Int8Array | null {
    this.nodes++;
    if (this.nodes > this.budget) return null;
    if (!this.propagate(grid, initial)) return null;
    if (this.unknownCount(grid) === 0) return grid;
    // Probing rounds: turn guesses into forced cells before branching.
    // Switched off for good once probing proves fruitless on this puzzle.
    if (this.probingOn) {
      for (let round = 0; round < 2; round++) {
        const pr = this.probe(grid);
        if (pr === 'budget') return null;
        if (pr === null) {
          if (++this.probeMisses >= 3) this.probingOn = false;
          break;
        }
        this.probeMisses = 0;
        if (!this.propagate(grid, [pr.r, this.h + pr.c])) return null;
        if (this.unknownCount(grid) === 0) return grid;
        if (this.nodes > this.budget) return null;
      }
    }
    const branch = this.chooseBranch(grid);
    if (branch === null) return null;
    if (branch.kind === 'line') {
      const { w, h } = this;
      const crossing: number[] = [];
      if (branch.isRow) {
        for (let c = 0; c < w; c++) crossing.push(h + c);
        for (const placement of branch.placements) {
          const g2 = grid.slice();
          const off = branch.index * w;
          for (let c = 0; c < w; c++) g2[off + c] = placement[c];
          const solved = this.dfs(g2, crossing);
          if (solved !== null) return solved;
          if (this.nodes > this.budget) return null;
        }
      } else {
        for (let r = 0; r < h; r++) crossing.push(r);
        for (const placement of branch.placements) {
          const g2 = grid.slice();
          for (let r = 0; r < h; r++) g2[r * w + branch.index] = placement[r];
          const solved = this.dfs(g2, crossing);
          if (solved !== null) return solved;
          if (this.nodes > this.budget) return null;
        }
      }
      return null;
    }
    const first = branch.first;
    const second = first === FILLED ? EMPTY : FILLED;
    for (const value of [first, second]) {
      const g2 = grid.slice();
      g2[branch.r * this.w + branch.c] = value;
      const solved = this.dfs(g2, [branch.r, this.h + branch.c]);
      if (solved !== null) return solved;
      if (this.nodes > this.budget) return null;
    }
    return null;
  }

  solve(): Int8Array {
    const allLines: number[] = [];
    for (let i = 0; i < this.h + this.w; i++) allLines.push(i);
    const start = this.grid.slice();
    if (!this.propagate(start, allLines)) return start;
    if (this.unknownCount(start) === 0) return start;
    // Root probing sweep first: on puzzles where probing bites it settles
    // most of the grid and the search afterwards is short. Large puzzles
    // get only a cheap sample first; the full sweep runs only when the
    // sample shows probing fixes cells there.
    const sweepLimit = Math.floor(this.budget * 0.9);
    let fixed: number;
    if (this.w * this.h <= 2500) {
      fixed = this.probeSweep(start, sweepLimit);
    } else {
      fixed = this.probeSweep(start, Math.min(300, sweepLimit));
      if (fixed >= 5) fixed += this.probeSweep(start, sweepLimit);
    }
    this.probingOn = fixed >= 10;
    if (fixed < 0) return start;
    if (this.unknownCount(start) === 0) return start;
    const solved = this.dfs(start, allLines);
    if (solved !== null) return solved;
    // Search failed (budget exhausted): keep the swept grid so the output
    // stays format-valid and carries every deduction made.
    return start;
  }
}

function solvePuzzle(p: Puzzle): string[] {
  const solver = new Solver(p);
  const grid = solver.solve();
  const rows: string[] = [];
  for (let r = 0; r < p.h; r++) {
    let line = '';
    for (let c = 0; c < p.w; c++) {
      line += grid[r * p.w + c] === FILLED ? '#' : '.';
    }
    rows.push(line);
  }
  return rows;
}

function main(): void {
  const ids = readdirSync(INPUT).sort();
  for (const id of ids) {
    const text = readFileSync(join(INPUT, id, 'puzzle.txt'), 'utf8');
    const puzzle = parsePuzzle(text);
    const rows = solvePuzzle(puzzle);
    mkdirSync(join(OUTPUT, id), { recursive: true });
    writeFileSync(join(OUTPUT, id, 'solution.txt'), rows.join('\n') + '\n');
  }
}

main();
