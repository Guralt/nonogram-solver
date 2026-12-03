// Nonogram solver — written from scratch for the make.fun bounty
// "nonogram-solver-01-run-20261202" (best nonogram solver).
//
// Strategy: exact line solving by dynamic programming (enumerate, for each
// row/column, which cells can be filled / must be empty over all placements
// consistent with the known cells), iterated to a fixed point, plus a
// deterministic depth-first search that branches on the most constrained
// line (fewest consistent placements) when propagation stalls. All work is
// budgeted by a deterministic node counter — never by the clock — so two
// runs write byte-identical outputs.
//
// Usage: node main.ts  (reads MAKEFUN_INPUT_DIR or /input, writes
// MAKEFUN_OUTPUT_DIR or /output; one solution.txt per puzzle id.)
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

// ---------------------------------------------------------------------------
// Puzzle parsing
// ---------------------------------------------------------------------------

function parsePuzzle(text) {
  const lines = text.trim().split('\n');
  const [width, height] = lines[0].split(' ').map(Number);
  const clue = (l) => (l.trim() === '0' ? [] : l.trim().split(/\s+/).map(Number));
  const rows = lines.slice(1, 1 + height).map(clue);
  const cols = lines.slice(1 + height, 1 + height + width).map(clue);
  return { width, height, rows, cols };
}

// ---------------------------------------------------------------------------
// Line solving: which cells of one line are forced, over every placement
// of the clue's blocks that agrees with the known cells.
// ---------------------------------------------------------------------------

// Scratch buffers reused across line solves (sized for the longest line
// and the most blocks seen so far).
let SCR = null;
function scratchFor(len, blocks) {
  const need = (blocks + 1) * (len + 1);
  if (!SCR || SCR.n < need || SCR.len < len) {
    const old = SCR;
    const n = Math.max(need, old ? old.n : 0);
    const maxLen = Math.max(len, old ? old.len : 0);
    SCR = {
      n,
      len: maxLen,
      pref: new Uint8Array(n),
      suff: new Uint8Array(n),
      cnt: new Float64Array(n),
      fillBefore: new Int32Array(maxLen + 1),
      emptyBefore: new Int32Array(maxLen + 1),
      canEmpty: new Uint8Array(maxLen),
      fillMark: new Int32Array(maxLen + 1),
    };
  }
  return SCR;
}

// Solve one line in place of `out` (an Int8Array view of the line's cells,
// UNKNOWN/FILLED/EMPTY). Writes the forced value of every cell into `out`
// (leaving UNKNOWN where both values stay possible). Returns false when no
// placement of the clue fits the known cells (a contradiction).
function solveLine(line, clue, out) {
  const L = line.length;
  const k = clue.length;
  const s = scratchFor(L, k);
  const W = L + 1;
  const { pref, suff, fillBefore, emptyBefore, canEmpty, fillMark } = s;
  // Prefix counts of known FILLED / EMPTY cells.
  fillBefore[0] = 0;
  emptyBefore[0] = 0;
  for (let i = 0; i < L; i++) {
    fillBefore[i + 1] = fillBefore[i] + (line[i] === FILLED ? 1 : 0);
    emptyBefore[i + 1] = emptyBefore[i] + (line[i] === EMPTY ? 1 : 0);
  }
  const noFilled = (a, b) => fillBefore[b] - fillBefore[a] === 0;
  const noEmpty = (a, b) => emptyBefore[b] - emptyBefore[a] === 0;

  // pref[j*W+i]: first j blocks fit inside cells [0, i).
  for (let i = 0; i <= L; i++) pref[i] = noFilled(0, i) ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1];
    const base = j * W;
    const prev = (j - 1) * W;
    for (let i = 0; i <= L; i++) {
      let ok = 0;
      if (i > 0 && line[i - 1] !== FILLED && pref[base + i - 1]) ok = 1;
      if (!ok) {
        const st = i - len;
        if (st >= 0 && noEmpty(st, i)) {
          if (st === 0) {
            if (j === 1) ok = 1;
          } else if (line[st - 1] !== FILLED && pref[prev + st - 1]) {
            ok = 1;
          }
        }
      }
      pref[base + i] = ok;
    }
  }
  if (!pref[k * W + L]) return false;

  // suff[j*W+i]: blocks j..k-1 fit inside cells [i, L).
  const kBase = k * W;
  for (let i = 0; i <= L; i++) suff[kBase + i] = noFilled(i, L) ? 1 : 0;
  for (let j = k - 1; j >= 0; j--) {
    const len = clue[j];
    const base = j * W;
    const next = (j + 1) * W;
    for (let i = L; i >= 0; i--) {
      let ok = 0;
      if (i < L && line[i] !== FILLED && suff[base + i + 1]) ok = 1;
      if (!ok) {
        const e = i + len;
        if (e <= L && noEmpty(i, e)) {
          if (e === L) {
            if (j === k - 1) ok = 1;
          } else if (line[e] !== FILLED && suff[next + e + 1]) {
            ok = 1;
          }
        }
      }
      suff[base + i] = ok;
    }
  }

  // A cell can stay empty when some split of the blocks leaves it outside
  // every block; it can be filled when some block covers it.
  canEmpty.fill(0);
  for (let c = 0; c < L; c++) {
    if (line[c] === FILLED) continue;
    for (let j = 0; j <= k; j++) {
      if (pref[j * W + c] && suff[j * W + c + 1]) {
        canEmpty[c] = 1;
        break;
      }
    }
  }
  fillMark.fill(0);
  for (let j = 0; j < k; j++) {
    const len = clue[j];
    const prev = j * W;
    const next = (j + 1) * W;
    for (let st = 0; st + len <= L; st++) {
      if (!noEmpty(st, st + len)) continue;
      let left;
      if (st === 0) left = j === 0;
      else left = line[st - 1] !== FILLED && pref[prev + st - 1] === 1;
      if (!left) continue;
      const e = st + len;
      let right;
      if (e === L) right = j === k - 1;
      else right = line[e] !== FILLED && suff[next + e + 1] === 1;
      if (!right) continue;
      fillMark[st]++;
      fillMark[e]--;
    }
  }
  let run = 0;
  for (let c = 0; c < L; c++) {
    run += fillMark[c];
    const canFill = run > 0;
    const canEmp = canEmpty[c] === 1;
    if (line[c] === FILLED) {
      if (!canFill) return false;
      out[c] = FILLED;
    } else if (line[c] === EMPTY) {
      if (!canEmp) return false;
      out[c] = EMPTY;
    } else {
      if (!canFill && !canEmp) return false;
      out[c] = canFill && canEmp ? UNKNOWN : canFill ? FILLED : EMPTY;
    }
  }
  return true;
}

// Count the placements of `clue` consistent with `line`, capped at `cap`.
// Used only to rank lines by how constrained they are.
function countPlacements(line, clue, cap) {
  const L = line.length;
  const k = clue.length;
  const s = scratchFor(L, k);
  const W = L + 1;
  const { cnt, fillBefore, emptyBefore } = s;
  fillBefore[0] = 0;
  emptyBefore[0] = 0;
  for (let i = 0; i < L; i++) {
    fillBefore[i + 1] = fillBefore[i] + (line[i] === FILLED ? 1 : 0);
    emptyBefore[i + 1] = emptyBefore[i] + (line[i] === EMPTY ? 1 : 0);
  }
  const noFilled = (a, b) => fillBefore[b] - fillBefore[a] === 0;
  const noEmpty = (a, b) => emptyBefore[b] - emptyBefore[a] === 0;
  for (let i = 0; i <= L; i++) cnt[i] = noFilled(0, i) ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1];
    const base = j * W;
    const prev = (j - 1) * W;
    for (let i = 0; i <= L; i++) {
      let n = 0;
      if (i > 0 && line[i - 1] !== FILLED) n += cnt[base + i - 1];
      const st = i - len;
      if (st >= 0 && noEmpty(st, i)) {
        if (st === 0) {
          if (j === 1) n += 1;
        } else if (line[st - 1] !== FILLED) {
          n += cnt[prev + st - 1];
        }
      }
      cnt[base + i] = n > cap ? cap : n;
    }
  }
  return cnt[k * W + L];
}

// ---------------------------------------------------------------------------
// Propagation to a fixed point over the whole grid.
// ---------------------------------------------------------------------------

// Returns 'solved' | 'stuck' | 'contradiction'. `work` counts line solves
// against the caller's budget; hitting the budget returns 'stuck'.
// When `seedRow`/`seedCol` are given, only that row/column start dirty:
// the grid is assumed already at a fixed point everywhere else, so a single
// changed cell only needs its own row and column re-solved first.
function propagate(puz, grid, budget, seedRow = -1, seedCol = -1) {
  const { width: W, height: H, rows, cols } = puz;
  const rowDirty = new Uint8Array(H);
  const colDirty = new Uint8Array(W);
  if (seedRow < 0) {
    rowDirty.fill(1);
    colDirty.fill(1);
  } else {
    rowDirty[seedRow] = 1;
    colDirty[seedCol] = 1;
  }
  const rowBuf = new Int8Array(W);
  const rowOut = new Int8Array(W);
  const colBuf = new Int8Array(H);
  const colOut = new Int8Array(H);
  let work = 0;
  for (let more = true; more; ) {
    more = false;
    for (let y = 0; y < H; y++) {
      if (!rowDirty[y]) continue;
      rowDirty[y] = 0;
      let unknown = 0;
      for (let x = 0; x < W; x++) {
        rowBuf[x] = grid[y * W + x];
        if (rowBuf[x] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      if (++work > budget) return { status: 'stuck', work };
      if (!solveLine(rowBuf, rows[y], rowOut)) return { status: 'contradiction', work };
      for (let x = 0; x < W; x++) {
        if (rowOut[x] !== rowBuf[x]) {
          grid[y * W + x] = rowOut[x];
          colDirty[x] = 1;
          more = true;
        }
      }
    }
    for (let x = 0; x < W; x++) {
      if (!colDirty[x]) continue;
      colDirty[x] = 0;
      let unknown = 0;
      for (let y = 0; y < H; y++) {
        colBuf[y] = grid[y * W + x];
        if (colBuf[y] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      if (++work > budget) return { status: 'stuck', work };
      if (!solveLine(colBuf, cols[x], colOut)) return { status: 'contradiction', work };
      for (let y = 0; y < H; y++) {
        if (colOut[y] !== colBuf[y]) {
          grid[y * W + x] = colOut[y];
          rowDirty[y] = 1;
          more = true;
        }
      }
    }
  }
  for (let i = 0; i < grid.length; i++) {
    if (grid[i] === UNKNOWN) return { status: 'stuck', work };
  }
  return { status: verify(puz, grid) ? 'solved' : 'contradiction', work };
}

function lineMatches(cells, clue) {
  let bi = 0;
  let run = 0;
  for (let i = 0; i < cells.length; i++) {
    if (cells[i] === FILLED) {
      run++;
    } else if (run > 0) {
      if (bi >= clue.length || clue[bi] !== run) return false;
      bi++;
      run = 0;
    }
  }
  if (run > 0) {
    if (bi >= clue.length || clue[bi] !== run) return false;
    bi++;
  }
  return bi === clue.length;
}

function verify(puz, grid) {
  const { width: W, height: H, rows, cols } = puz;
  const buf = new Int8Array(Math.max(W, H));
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) buf[x] = grid[y * W + x];
    if (!lineMatches(buf.subarray(0, W), rows[y])) return false;
  }
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H; y++) buf[y] = grid[y * W + x];
    if (!lineMatches(buf.subarray(0, H), cols[x])) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Probing: try each unknown cell both ways; a value that contradicts is
// ruled out, and whatever both trials agree on is kept. This is the engine
// that cracks planted puzzles whose clues alone stall line solving.
// ---------------------------------------------------------------------------

// One trial: `grid` copied, `cell` set to `value`, then propagated from
// that cell's row and column only. Returns the trial grid and its status.
function trial(puz, grid, cell, value, budget) {
  const g = grid.slice();
  g[cell] = value;
  const r = propagate(puz, g, budget, (cell / puz.width) | 0, cell % puz.width);
  return { grid: g, status: r.status, work: r.work };
}

// Probe `grid` in place. Returns 'solved' | 'stuck' | 'contradiction';
// `work` is the line solves spent. Stops at `budget` with 'stuck'.
function probe(puz, grid, budget) {
  let work = 0;
  let r = propagate(puz, grid, budget);
  work += r.work;
  if (r.status !== 'stuck' || work > budget) return { status: r.status, work };
  for (let moved = true; moved; ) {
    moved = false;
    for (let cell = 0; cell < grid.length; cell++) {
      if (grid[cell] !== UNKNOWN) continue;
      const a = trial(puz, grid, cell, FILLED, budget - work);
      work += a.work;
      if (a.status === 'solved') {
        grid.set(a.grid);
        return { status: 'solved', work };
      }
      const b = trial(puz, grid, cell, EMPTY, budget - work);
      work += b.work;
      if (work > budget) return { status: 'stuck', work };
      if (b.status === 'solved' && a.status === 'contradiction') {
        grid.set(b.grid);
        return { status: 'solved', work };
      }
      if (a.status === 'contradiction' && b.status === 'contradiction') {
        return { status: 'contradiction', work };
      }
      let changed = false;
      if (a.status === 'contradiction') {
        // FILLED is impossible here: take everything the EMPTY trial proved.
        grid.set(b.grid);
        changed = true;
      } else if (b.status === 'contradiction') {
        grid.set(a.grid);
        changed = true;
      } else {
        // Keep the cells both trials agree on.
        for (let i = 0; i < grid.length; i++) {
          if (grid[i] === UNKNOWN && a.grid[i] !== UNKNOWN && a.grid[i] === b.grid[i]) {
            grid[i] = a.grid[i];
            changed = true;
          }
        }
        if (changed) {
          r = propagate(puz, grid, budget - work);
          work += r.work;
          if (r.status !== 'stuck') return { status: r.status, work };
        }
      }
      if (changed) moved = true;
    }
  }
  return { status: 'stuck', work };
}

// ---------------------------------------------------------------------------
// Search: depth-first branching on the most constrained line, probing at
// every node. Work is budgeted by a deterministic counter of line solves,
// shared across the whole set — never by the clock.
// ---------------------------------------------------------------------------

const WORK_BUDGET = 600000;
const PER_PUZZLE_BUDGET = 150000;
let workUsed = 0;
let nodesUsed = 0;

// Pick the unknown cell to branch on: the first unknown cell of the line
// (row or column) with the fewest consistent placements (> 1). Fixed scan
// order (rows, then columns) keeps the choice deterministic.
function pickBranchCell(puz, grid) {
  const { width: W, height: H, rows, cols } = puz;
  const lineBuf = new Int8Array(Math.max(W, H));
  let bestCell = -1;
  let bestCount = Infinity;
  let bestUnknown = Infinity;
  for (let y = 0; y < H; y++) {
    let unknown = 0;
    let first = -1;
    for (let x = 0; x < W; x++) {
      const v = grid[y * W + x];
      if (v === UNKNOWN) {
        unknown++;
        if (first < 0) first = y * W + x;
      }
      lineBuf[x] = v;
    }
    if (unknown === 0) continue;
    const n = countPlacements(lineBuf.subarray(0, W), rows[y], 100000);
    if (n > 1 && (n < bestCount || (n === bestCount && unknown < bestUnknown))) {
      bestCount = n;
      bestUnknown = unknown;
      bestCell = first;
      if (n === 2) return bestCell;
    }
  }
  for (let x = 0; x < W; x++) {
    let unknown = 0;
    let first = -1;
    for (let y = 0; y < H; y++) {
      const v = grid[y * W + x];
      if (v === UNKNOWN) {
        unknown++;
        if (first < 0) first = y * W + x;
      }
      lineBuf[y] = v;
    }
    if (unknown === 0) continue;
    const n = countPlacements(lineBuf.subarray(0, H), cols[x], 100000);
    if (n > 1 && (n < bestCount || (n === bestCount && unknown < bestUnknown))) {
      bestCount = n;
      bestUnknown = unknown;
      bestCell = first;
      if (n === 2) return bestCell;
    }
  }
  return bestCell;
}

function search(puz, startGrid) {
  const startWork = workUsed;
  // The budget this puzzle may spend: its own cap, or what is left of the
  // set budget, whichever is smaller — so one hard puzzle can neither eat
  // the whole wall nor starve the puzzles after it.
  const budget = Math.min(PER_PUZZLE_BUDGET, WORK_BUDGET - startWork);
  const dfs = (grid) => {
    if (workUsed - startWork >= budget) return null;
    nodesUsed++;
    const r = probe(puz, grid, budget - (workUsed - startWork));
    workUsed += r.work;
    if (workUsed - startWork >= budget) return null;
    if (r.status === 'contradiction') return null;
    if (r.status === 'solved') return grid;
    const cell = pickBranchCell(puz, grid);
    if (cell < 0) return null;
    // Filled first: planted grids are dense (~0.5-0.66 filled).
    for (const v of [FILLED, EMPTY]) {
      const next = grid.slice();
      next[cell] = v;
      const solved = dfs(next);
      if (solved) return solved;
      if (workUsed - startWork >= budget) return null;
    }
    return null;
  };
  return dfs(startGrid);
}

function solvePuzzle(puz) {
  const grid = new Int8Array(puz.width * puz.height);
  const before = nodesUsed;
  const beforeWork = workUsed;
  const solved = search(puz, grid);
  if (process.env.MAKEFUN_DEBUG) {
    console.error(`  nodes=${nodesUsed - before} work=${workUsed - beforeWork} solved=${!!solved}`);
  }
  return solved ?? grid;
}

// ---------------------------------------------------------------------------
// Driver: one solution.txt per puzzle id.
// ---------------------------------------------------------------------------

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

for (const id of readdirSync(I).sort()) {
  const puz = parsePuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
  if (process.env.MAKEFUN_DEBUG) console.error(`${id} ${puz.width}x${puz.height}`);
  const grid = solvePuzzle(puz);
  const out = [];
  for (let y = 0; y < puz.height; y++) {
    let row = '';
    for (let x = 0; x < puz.width; x++) {
      row += grid[y * puz.width + x] === FILLED ? '#' : '.';
    }
    out.push(row);
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), out.join('\n') + '\n');
}
