// Rubik's Cube solver for make.fun bounty rubiks-cube-solver-01-run-20261206.
// From-scratch two-phase (Kociemba-style) solver, written in-session.
// Move/cubie definitions follow the kit's spec (program/generator/subject/cube.mjs):
// facelet order U,R,F,D,L,B, 18 moves (face x 3 + power), cubie model cp/co/ep/eo.
// No open-source solver code was used: coordinates, pruning tables and the search
// below were derived here from that spec and the two-phase idea in RULES.txt.
//
// Scoring recap: a set holds 10 cubes, par = scramble length - 2 (14..16).
// Points per cube = 200 + 800 * min(1, par/moves)^2, so short solutions matter:
// 20 moves at par 15 scores 650, 18 moves scores 756, 16 moves scores 903.
// Strategy: iterative-deepening two-phase search over total depth D = 14..26 with
// deterministic node budgets (never the wall clock), so two executions agree.
//
// Coordinates:
//   phase 1: corner twist (3^7), edge flip (2^11), middle-slice positions (C(12,4))
//   phase 2 (inside G1): corner permutation (8!), U/D edge permutation (8!),
//                        middle edge permutation (4!)
// Pruning tables are BFS distances in each coordinate, generated at startup.
// Search: phase-1 DFS (same-face and opposite-face moves pruned: opposite faces
// commute, so forbidding one order loses no state at a given depth) tries phase 2
// (IDA* over the 10 G1 moves) at every G1 node it reaches.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const FACES = 'URFDLB';
const OPP = [3, 4, 5, 0, 1, 2]; // opposite face of U,R,F,D,L,B

// Corners URF,UFL,ULB,UBR,DFR,DLF,DBL,DRB = 0..7; edges UR,UF,UL,UB,DR,DF,DL,DB,FR,FL,BL,BR = 0..11.
// The six face turns as cubie permutations/orientation deltas (kit spec, cube.mjs BASIC).
const URF = 0, UFL = 1, ULB = 2, UBR = 3, DFR = 4, DLF = 5, DBL = 6, DRB = 7;
const UR = 0, UF = 1, UL = 2, UB = 3, DR = 4, DF = 5, DL = 6, DB = 7, FR = 8, FL = 9, BL = 10, BR = 11;
export const BASIC = [
  { cp: [UBR, URF, UFL, ULB, DFR, DLF, DBL, DRB], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [UB, UR, UF, UL, DR, DF, DL, DB, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [DFR, UFL, ULB, URF, DRB, DLF, DBL, UBR], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [FR, UF, UL, UB, BR, DF, DL, DB, DR, FL, BL, UR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [UFL, DLF, ULB, UBR, URF, DFR, DBL, DRB], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [UR, FL, UL, UB, DR, FR, DL, DB, UF, DF, BL, BR], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [URF, UFL, ULB, UBR, DLF, DBL, DRB, DFR], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [UR, UF, UL, UB, DF, DL, DB, DR, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, ULB, DBL, UBR, DFR, UFL, DLF, DRB], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [UR, UF, BL, UB, DR, DF, FL, DB, FR, UL, DL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, UFL, UBR, DRB, DFR, DLF, ULB, DBL], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [UR, UF, UL, BR, DR, DF, DL, BL, FR, FL, UB, DB], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

const f = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET_REAL = [
  [f('U', 9), f('R', 1), f('F', 3)], [f('U', 7), f('F', 1), f('L', 3)],
  [f('U', 1), f('L', 1), f('B', 3)], [f('U', 3), f('B', 1), f('R', 3)],
  [f('D', 3), f('F', 9), f('R', 7)], [f('D', 1), f('L', 9), f('F', 7)],
  [f('D', 7), f('B', 9), f('L', 7)], [f('D', 9), f('R', 9), f('B', 7)],
];
const EDGE_FACELET = [
  [f('U', 6), f('R', 2)], [f('U', 8), f('F', 2)], [f('U', 4), f('L', 2)], [f('U', 2), f('B', 2)],
  [f('D', 6), f('R', 8)], [f('D', 2), f('F', 8)], [f('D', 4), f('L', 8)], [f('D', 8), f('B', 8)],
  [f('F', 6), f('R', 4)], [f('F', 4), f('L', 6)], [f('B', 6), f('L', 4)], [f('B', 4), f('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

export const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

// ---- small combinatorics helpers ----
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const BINOM = [];
for (let n = 0; n <= 12; n++) { BINOM[n] = []; for (let k = 0; k <= 12; k++) BINOM[n][k] = (k < 0 || k > n) ? 0 : (k === 0 || k === n) ? 1 : BINOM[n - 1][k - 1] + BINOM[n - 1][k]; }

// ---- coordinate encode/decode ----
// twist: co[0..6] base 3; co[7] fixed by the orientation-sum constraint.
export function encodeTwist(co) { let r = 0; for (let i = 6; i >= 0; i--) r = r * 3 + co[i]; return r; }
export function decodeTwist(idx) {
  const co = new Array(8); let s = 0;
  for (let i = 0; i < 7; i++) { co[i] = idx % 3; idx = (idx / 3) | 0; s += co[i]; }
  co[7] = (3 - (s % 3)) % 3;
  return co;
}
// flip: eo[0..10] base 2; eo[11] fixed by the parity constraint.
export function encodeFlip(eo) { let r = 0; for (let i = 10; i >= 0; i--) r = r * 2 + eo[i]; return r; }
export function decodeFlip(idx) {
  const eo = new Array(12); let s = 0;
  for (let i = 0; i < 11; i++) { eo[i] = idx & 1; idx >>= 1; s += eo[i]; }
  eo[11] = s & 1;
  return eo;
}
// slice: sorted positions a<b<c<d of the 4 middle edges; rank = C(a,1)+C(b,2)+C(c,3)+C(d,4).
export function encodeSlice(isMid) {
  let r = 0, k = 0;
  for (let s = 0; s < 12; s++) if (isMid[s]) { r += BINOM[s][k + 1]; k++; }
  return r;
}
export function decodeSlice(idx) {
  const isMid = new Array(12).fill(false);
  let rem = idx;
  for (let k = 4; k >= 1; k--) {
    let p = k - 1;
    while (BINOM[p + 1][k] <= rem) p++;
    isMid[p] = true; rem -= BINOM[p][k];
  }
  return isMid;
}
// permutation (array of 0..n-1) <-> Lehmer code.
export function encodePerm(p) {
  const n = p.length; let r = 0;
  for (let i = 0; i < n - 1; i++) { let c = 0; for (let j = i + 1; j < n; j++) if (p[j] < p[i]) c++; r += c * FACT[n - 1 - i]; }
  return r;
}
export function decodePerm(idx, n) {
  const avail = []; for (let i = 0; i < n; i++) avail.push(i);
  const p = new Array(n);
  for (let i = 0; i < n; i++) { const f = FACT[n - 1 - i]; const q = (idx / f) | 0; idx -= q * f; p[i] = avail.splice(q, 1)[0]; }
  return p;
}

// ---- applying a move number to coordinate arrays ----
// A move's effect on corner orientation depends only on the orientation array
// (positions), not on which corner sits where: newCo[to] = (co[cp[to]] + co[to]) % 3.
function moveCo(co, m) {
  const face = BASIC[(m / 3) | 0]; const times = (m % 3) + 1;
  let cur = co;
  for (let k = 0; k < times; k++) {
    const nc = new Array(8);
    for (let to = 0; to < 8; to++) nc[to] = (cur[face.cp[to]] + face.co[to]) % 3;
    cur = nc;
  }
  return cur;
}
function moveEo(eo, m) {
  const face = BASIC[(m / 3) | 0]; const times = (m % 3) + 1;
  let cur = eo;
  for (let k = 0; k < times; k++) {
    const ne = new Array(12);
    for (let to = 0; to < 12; to++) ne[to] = (cur[face.ep[to]] + face.eo[to]) % 2;
    cur = ne;
  }
  return cur;
}
// Slice set: slot `to` holds a middle edge afterwards iff the edge it receives
// (from slot face.ep[to]) was a middle edge before.
function moveSlice(isMid, m) {
  const face = BASIC[(m / 3) | 0]; const times = (m % 3) + 1;
  let cur = isMid;
  for (let k = 0; k < times; k++) {
    const nm = new Array(12);
    for (let to = 0; to < 12; to++) nm[to] = cur[face.ep[to]];
    cur = nm;
  }
  return cur;
}
// Permutation of cubies under a move number: compose the face's permutation
// (m%3)+1 times FIRST over its full domain, then apply once. (Composing lazily
// per application is wrong for edge/middle coordinates: a single R turn sends a
// U/D slot to a middle slot, so the intermediate state is not a coordinate of
// the restricted domain; only the composed move stays inside it.)
function applyComposedPerm(p, perm, m, offset) {
  const times = (m % 3) + 1;
  let comp = perm.slice();
  for (let k = 1; k < times; k++) {
    const nc = new Array(perm.length);
    for (let to = 0; to < perm.length; to++) nc[to] = comp[perm[to]];
    comp = nc;
  }
  const q = new Array(p.length);
  for (let to = 0; to < p.length; to++) q[to] = p[comp[offset + to] - offset];
  return q;
}

// ---- move tables + pruning tables (generated once at startup) ----
export const T = {};
export function initTables() {
  // phase 1 move tables
  T.twistMove = new Uint16Array(2187 * 18);
  for (let s = 0; s < 2187; s++) { const co = decodeTwist(s); for (let m = 0; m < 18; m++) T.twistMove[s * 18 + m] = encodeTwist(moveCo(co, m)); }
  T.flipMove = new Uint16Array(2048 * 18);
  for (let s = 0; s < 2048; s++) { const eo = decodeFlip(s); for (let m = 0; m < 18; m++) T.flipMove[s * 18 + m] = encodeFlip(moveEo(eo, m)); }
  T.sliceMove = new Uint16Array(495 * 18);
  for (let s = 0; s < 495; s++) { const sm = decodeSlice(s); for (let m = 0; m < 18; m++) T.sliceMove[s * 18 + m] = encodeSlice(moveSlice(sm, m)); }
  // phase 2 move tables (10 G1 moves: U,U2,U',D,D2,D',R2,L2,F2,B2 -> move numbers 0,1,2,9,10,11,4,13,7,16)
  T.g1 = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];
  T.g1face = [0, 0, 0, 3, 3, 3, 1, 4, 2, 5];
  T.cornerMove = new Uint16Array(40320 * 10);
  for (let s = 0; s < 40320; s++) { const cp = decodePerm(s, 8); for (let g = 0; g < 10; g++) T.cornerMove[s * 10 + g] = encodePerm(applyComposedPerm(cp, BASIC[T.g1[g] / 3 | 0].cp, T.g1[g], 0)); }
  T.edgeMove = new Uint16Array(40320 * 10);
  for (let s = 0; s < 40320; s++) { const ep = decodePerm(s, 8); for (let g = 0; g < 10; g++) T.edgeMove[s * 10 + g] = encodePerm(applyComposedPerm(ep, BASIC[T.g1[g] / 3 | 0].ep, T.g1[g], 0)); }
  T.midMove = new Uint8Array(24 * 10);
  for (let s = 0; s < 24; s++) { const mp = decodePerm(s, 4); for (let g = 0; g < 10; g++) T.midMove[s * 10 + g] = encodePerm(applyComposedPerm(mp, BASIC[T.g1[g] / 3 | 0].ep, T.g1[g], 8)); }
  // pruning tables: BFS distances from the SOLVED coordinate in each coordinate.
  // Note the slice coordinate's solved value is 494, not 0: the solved set of
  // slots holding middle edges is {8,9,10,11}, whose rank is
  // C(8,1)+C(9,2)+C(10,3)+C(11,4) = 494.
  T.twistP = bfsPrune(2187, 18, T.twistMove, 0);
  T.flipP = bfsPrune(2048, 18, T.flipMove, 0);
  T.sliceP = bfsPrune(495, 18, T.sliceMove, 494);
  T.cornerP = bfsPrune(40320, 10, T.cornerMove, 0);
  T.edgeP = bfsPrune(40320, 10, T.edgeMove, 0);
  T.midP = bfsPrune(24, 10, T.midMove, 0);
  // Combined (twist, flip) pruning table: BFS distance of the PAIR, which is a
  // much tighter phase-1 lower bound than max(twistP, flipP) alone (the two
  // orientation coordinates evolve nearly independently, so their max badly
  // underestimates the moves needed to fix both). 2187*2048 states; the move
  // transition is computed on the fly from the two single-coordinate tables
  // (no 80M-entry move table is stored).
  T.twistFlipP = bfsPrunePair(2187, 2048, T.twistMove, T.flipMove);
}
function bfsPrunePair(nA, nB, moveA, moveB) {
  const size = nA * nB;
  const dist = new Int8Array(size).fill(-1);
  dist[0] = 0;
  const q = new Int32Array(size);
  let qh = 0, qt = 0;
  q[qt++] = 0;
  while (qh < qt) {
    const s = q[qh++];
    const a = (s / nB) | 0, b = s - a * nB;
    const d = dist[s] + 1;
    const baseA = a * 18, baseB = b * 18;
    for (let m = 0; m < 18; m++) {
      const ns = moveA[baseA + m] * nB + moveB[baseB + m];
      if (dist[ns] < 0) { dist[ns] = d; q[qt++] = ns; }
    }
  }
  return dist;
}
function bfsPrune(size, nMoves, moveTable, origin) {
  const dist = new Int8Array(size).fill(-1);
  dist[origin] = 0;
  const q = [origin];
  for (let qi = 0; qi < q.length; qi++) {
    const s = q[qi]; const d = dist[s] + 1;
    const base = s * nMoves;
    for (let m = 0; m < nMoves; m++) {
      const ns = moveTable[base + m];
      if (dist[ns] < 0) { dist[ns] = d; q.push(ns); }
    }
  }
  return dist;
}

// ---- facelet string <-> cubie state (per kit spec) ----
export function cubeFromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  const seenC = new Set(), seenE = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET_REAL[i][ori]] !== 'U' && s[CORNER_FACELET_REAL[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const c1 = s[CORNER_FACELET_REAL[i][(ori + 1) % 3]];
    const c2 = s[CORNER_FACELET_REAL[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET_REAL[i][ori]] && cc[1] === c1 && cc[2] === c2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j); cp[i] = j; co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]], b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) { j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j); ep[i] = j; eo[i] = o;
  }
  return { cp, co, ep, eo };
}
export function cubeToFacelets(c) {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++) out[CORNER_FACELET_REAL[i][(n + c.co[i]) % 3]] = CORNER_COLOR[c.cp[i]][n];
  for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + c.eo[i]) % 2]] = EDGE_COLOR[c.ep[i]][n];
  return out.join('');
}
function applyMoveToCube(c, m) {
  const face = BASIC[(m / 3) | 0]; const times = (m % 3) + 1;
  for (let k = 0; k < times; k++) {
    const ncp = new Array(8), nco = new Array(8), nep = new Array(12), neo = new Array(12);
    for (let to = 0; to < 8; to++) { ncp[to] = c.cp[face.cp[to]]; nco[to] = (c.co[face.cp[to]] + face.co[to]) % 3; }
    for (let to = 0; to < 12; to++) { nep[to] = c.ep[face.ep[to]]; neo[to] = (c.eo[face.ep[to]] + face.eo[to]) % 2; }
    c.cp = ncp; c.co = nco; c.ep = nep; c.eo = neo;
  }
  return c;
}
function cubeIsSolved(c) {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

// ---- solver ----
// Deterministic node budgets: counts only, never the clock.
export const NODE_BUDGET_PER_CUBE = 6000000;
const P2_FAIL_CACHE_MAX = 200000;
const p2fail = new Map(); // G1 state key -> smallest limit at which phase 2 exhaustively failed

let nodes = 0, budget = 0, aborted = false;
let p1seq = [], p2seq = [], foundSolution = null;
let initCube = null;

function dfs2(c, e, m, depth, limit, prevFace) {
  nodes++; STATS.p2nodes++;
  if (nodes > budget) { aborted = true; return 'abort'; }
  const h = Math.max(T.cornerP[c], T.edgeP[e], T.midP[m]);
  if (h === 0) return 'found';
  if (depth === limit) return 'fail';
  if (h > limit - depth) return 'fail';
  for (let g = 0; g < 10; g++) {
    const f = T.g1face[g];
    // Same face as the previous move: a repeat (U U = U2) is one move shorter.
    if (prevFace >= 0 && f === prevFace) continue;
    // Opposite faces commute, so only one order is kept: after a move on a
    // first face (U/R/F) the opposite face (D/L/B) is skipped; after a move on
    // a second face the opposite is allowed. (Forbidding BOTH orders loses
    // states: e.g. the element U D has no short word without a U-D adjacency.)
    if (prevFace >= 0 && prevFace < 3 && f === OPP[prevFace]) continue;
    const nc = T.cornerMove[c * 10 + g], ne = T.edgeMove[e * 10 + g], nm = T.midMove[m * 10 + g];
    if (Math.max(T.cornerP[nc], T.edgeP[ne], T.midP[nm]) > limit - depth - 1) continue;
    p2seq.push(T.g1[g]);
    const r = dfs2(nc, ne, nm, depth + 1, limit, f);
    if (r !== 'fail') return r;
    p2seq.pop();
  }
  return 'fail';
}

function tryPhase2(limit2) {
  if (limit2 < 0) return false;
  const c = { cp: initCube.cp.slice(), co: initCube.co.slice(), ep: initCube.ep.slice(), eo: initCube.eo.slice() };
  for (const mv of p1seq) applyMoveToCube(c, mv);
  const cp = encodePerm(c.cp);
  const ep = encodePerm(c.ep.slice(0, 8));
  const mp = encodePerm(c.ep.slice(8).map((x) => x - 8));
  const key = (cp * 40320 + ep) * 24 + mp;
  const failed = p2fail.get(key);
  if (failed !== undefined && failed >= limit2) return false;
  p2seq = [];
  STATS.p2attempts++;
  const r = dfs2(cp, ep, mp, 0, limit2, -1);
  if (r === 'found') { foundSolution = p1seq.concat(p2seq); return true; }
  if (r === 'fail') { STATS.p2fails++; if (p2fail.size < P2_FAIL_CACHE_MAX) p2fail.set(key, limit2); }
  return false;
}

function dfs1(tw, fl, sl, depth, limit, prevFace, targetD) {
  nodes++; STATS.p1nodes++;
  if (nodes > budget) { aborted = true; return false; }
  const h = Math.max(T.twistFlipP[tw * 2048 + fl], T.sliceP[sl]);
  if (h === 0) {
    if (tryPhase2(targetD - depth)) return true;
    if (aborted) return false;
  }
  if (depth === limit) return false;
  if (h > limit - depth) return false;
  for (let m = 0; m < 18; m++) {
    const f = (m / 3) | 0;
    if (prevFace >= 0 && f === prevFace) continue;
    if (prevFace >= 0 && prevFace < 3 && f === OPP[prevFace]) continue;
    const ntw = T.twistMove[tw * 18 + m], nfl = T.flipMove[fl * 18 + m], nsl = T.sliceMove[sl * 18 + m];
    if (Math.max(T.twistFlipP[ntw * 2048 + nfl], T.sliceP[nsl]) > limit - depth - 1) continue;
    p1seq.push(m);
    if (dfs1(ntw, nfl, nsl, depth + 1, limit, f, targetD)) return true;
    p1seq.pop();
    if (aborted) return false;
  }
  return false;
}

export const STATS = { lastNodes: 0, lastD: 0, lastDepth: 0, p1nodes: 0, p2nodes: 0, p2attempts: 0, p2fails: 0 };
export function phase2Coords(facelets) {
  const cube = cubeFromFacelets(facelets);
  if (cube === null) return null;
  const cp = encodePerm(cube.cp);
  const ep = encodePerm(cube.ep.slice(0, 8));
  const mp = encodePerm(cube.ep.slice(8).map((x) => x - 8));
  return { cp, ep, mp, h2: Math.max(T.cornerP[cp], T.edgeP[ep], T.midP[mp]) };
}

export function phase2Solve(cp, ep, mp, limit, budgetNodes) {
  nodes = 0; budget = budgetNodes; aborted = false;
  p2seq = [];
  STATS.p1nodes = 0; STATS.p2nodes = 0; STATS.p2attempts = 0; STATS.p2fails = 0;
  const r = dfs2(cp, ep, mp, 0, limit, -1);
  STATS.lastNodes = nodes;
  STATS.aborted = aborted;
  if (r === 'found') return p2seq.slice();
  return null;
}

export function attemptDepth(facelets, D, budgetNodes) {
  const cube = cubeFromFacelets(facelets);
  if (cube === null) return null;
  initCube = cube;
  const tw0 = encodeTwist(cube.co), fl0 = encodeFlip(cube.eo);
  const isMid = cube.ep.map((e) => e >= 8);
  const sl0 = encodeSlice(isMid);
  const h0 = Math.max(T.twistFlipP[tw0 * 2048 + fl0], T.sliceP[sl0]);
  if (D < h0) { STATS.lastNodes = 0; STATS.lastD = D; return null; }
  nodes = 0; budget = budgetNodes; aborted = false;
  STATS.p1nodes = 0; STATS.p2nodes = 0; STATS.p2attempts = 0; STATS.p2fails = 0;
  // Iterative deepening on the PHASE-1 depth d1: a single DFS with limit 12
  // drowns in the depth-12 tree (pruning h <= 12-depth is far too loose), while
  // a tight d1 limit guides the DFS straight to a G1 state. Cap d1 so the
  // phase-2 limit at the deepest G1 state stays >= 8: deeper phase-1 trees
  // are ~10x larger per level yet only buy phase-2 limits of 7 or less, where
  // a short phase-2 solution is vanishingly rare.
  for (let d1 = h0; d1 <= Math.min(D - 8, 12); d1++) {
    p1seq = []; p2seq = []; foundSolution = null;
    if (dfs1(tw0, fl0, sl0, 0, d1, -1, D)) { STATS.lastNodes = nodes; STATS.lastD = D; STATS.lastDepth = foundSolution.length; return foundSolution; }
    if (aborted) break;
  }
  STATS.lastNodes = nodes; STATS.lastD = D;
  return null;
}

export function solveCube(facelets) {
  // Two-stage solve. Stage 1 secures a solution: D=22 first (the "first
  // solution" regime, cheap and reliable), then 23..26 if needed, so a cube
  // is never left unsolved for lack of budget at the fallback depths.
  // Stage 2 spends the remaining budget trying shorter depths, longest
  // first, keeping the shortest solution found.
  let best = null;
  let remaining = NODE_BUDGET_PER_CUBE;
  const stage1 = [22, 23, 24, 25, 26];
  const stage1Frac = [0.5, 0.2, 0.12, 0.1, 0.08];
  for (let i = 0; i < stage1.length; i++) {
    const D = stage1[i];
    const b = Math.floor(remaining * stage1Frac[i]);
    if (b <= 0) break;
    const sol = attemptDepth(facelets, D, b);
    remaining -= STATS.lastNodes;
    if (sol) { best = sol; break; }
    if (remaining <= 0) break;
  }
  if (!best) return [];
  for (let D = best.length - 1; D >= 17; D--) {
    if (remaining <= 0) break;
    const depthsLeft = D - 17 + 1;
    const b = Math.floor(remaining / depthsLeft);
    if (b <= 0) break;
    const sol = attemptDepth(facelets, D, b);
    remaining -= STATS.lastNodes;
    if (sol) best = sol;
  }
  return best;
}

// ---- entry point ----
function main() {
  const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  initTables();
  for (const id of readdirSync(I).sort()) {
    let moves = [];
    try {
      const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
      moves = solveCube(facelets);
    } catch {
      moves = [];
    }
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
