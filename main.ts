// Rubik's Cube solver for make.fun's 6 December 2026 bounty.
//
// Method: Kociemba-style two-phase search, implemented from scratch.
//   Phase 1 drives twist, flip and the middle-slice edges into the
//   <U,D,R2,F2,L2,B2> subgroup; phase 2 solves inside that subgroup.
//   Coordinate move tables and pruning tables are generated at startup
//   from a geometric cubie model (positions and sticker normals are
//   rotated in 3D), so no table data ships in the repository.
//   Many phase-1 solutions are enumerated in increasing depth and each
//   is finished in phase 2, keeping the shortest total found within a
//   fixed, deterministic node budget (no wall clock is read, so two
//   executions write identical bytes).
//
// Input : /input/<id>/cube.txt  - 54 facelet letters, Kociemba order
//         (faces U, R, F, D, L, B).
// Output: /output/<id>/solution.txt - moves separated by spaces,
//         half-turn metric (U, U2, U' each count one move).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------- faces
// Face indices: 0=U 1=R 2=F 3=D 4=L 5=B. Axes: U/D -> y, R/L -> x, F/B -> z.
const FACE_LETTER = 'URFDLB';
const NORMAL = [
  [0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1],
];
const FACE_AXIS = [1, 0, 2, 1, 0, 2]; // coordinate index each face turns around
const FACE_SIGN = [1, 1, 1, -1, -1, -1]; // layer coordinate of the face
const AXIS_OF_FACE = [0, 1, 2, 0, 1, 2]; // U/D share an axis, etc.

// Cubie positions, named by their faces in Kociemba order. The first face
// listed is the orientation reference (U/D for corners and UD edges,
// F/B for slice edges).
const CORNER_FACES = [
  [0, 1, 2], [0, 2, 4], [0, 4, 5], [0, 5, 1], // URF UFL ULB UBR
  [3, 2, 1], [3, 4, 2], [3, 5, 4], [3, 1, 5], // DFR DLF DBL DRB
];
const EDGE_FACES = [
  [0, 1], [0, 2], [0, 4], [0, 5], // UR UF UL UB
  [3, 1], [3, 2], [3, 4], [3, 5], // DR DF DL DB
  [2, 1], [2, 4], [5, 4], [5, 1], // FR FL BL BR (the middle slice)
];
const posOf = (faces) => faces.reduce(
  (acc, f) => [acc[0] + NORMAL[f][0], acc[1] + NORMAL[f][1], acc[2] + NORMAL[f][2]],
  [0, 0, 0],
);
const CORNER_POS = CORNER_FACES.map(posOf);
const EDGE_POS = EDGE_FACES.map(posOf);
const keyOf = (p) => (p[0] + 1) * 9 + (p[1] + 1) * 3 + (p[2] + 1);
const CORNER_AT = new Map(CORNER_POS.map((p, i) => [keyOf(p), i]));
const EDGE_AT = new Map(EDGE_POS.map((p, i) => [keyOf(p), i]));
const FACE_OF_NORMAL = new Map(NORMAL.map((n, i) => [keyOf(n), i]));

// Facelet index of a sticker: face * 9 + row * 3 + col, with the net
// orientation of Kociemba's order (U row toward B, D row toward F, ...).
function faceletIndex(face, p) {
  const [x, y, z] = p;
  let row, col;
  if (face === 0) { col = x + 1; row = z + 1; } // U
  else if (face === 3) { col = x + 1; row = 1 - z; } // D
  else if (face === 1) { col = 1 - z; row = 1 - y; } // R
  else if (face === 4) { col = z + 1; row = 1 - y; } // L
  else if (face === 2) { col = x + 1; row = 1 - y; } // F
  else { col = 1 - x; row = 1 - y; } // B
  return face * 9 + row * 3 + col;
}

// ------------------------------------------------------------- rotations
// dir = +1: quarter turn by the right-hand rule around the +axis;
// dir = -1: the opposite quarter turn. A clockwise face turn viewed
// from outside the face is dir = -sign around the face's axis.
function rotate(v, axis, dir) {
  const [x, y, z] = v;
  if (axis === 0) return dir > 0 ? [x, -z, y] : [x, z, -y];
  if (axis === 1) return dir > 0 ? [z, y, -x] : [-z, y, x];
  return dir > 0 ? [-y, x, z] : [y, -x, z];
}

// A move is face * 3 + (power - 1), power 1 = clockwise quarter,
// 2 = half, 3 = counter-clockwise quarter. 18 moves in all.
function applyMove(perm, ori, facesList, posList, atMap, move) {
  const face = (move / 3) | 0;
  const power = (move % 3) + 1;
  const axis = FACE_AXIS[face];
  const sign = FACE_SIGN[face];
  const dir = -sign;
  const n = perm.length;
  const newPerm = new Array(n);
  const newOri = new Array(n);
  for (let src = 0; src < n; src++) {
    const p = posList[src];
    if (p[axis] !== sign) {
      newPerm[src] = perm[src];
      newOri[src] = ori[src];
      continue;
    }
    let dp = p;
    let dn = NORMAL[facesList[src][ori[src]]];
    for (let k = 0; k < power; k++) {
      dp = rotate(dp, axis, dir);
      dn = rotate(dn, axis, dir);
    }
    const dst = atMap.get(keyOf(dp));
    newPerm[dst] = perm[src];
    newOri[dst] = facesList[dst].indexOf(FACE_OF_NORMAL.get(keyOf(dn)));
  }
  return [newPerm, newOri];
}
const applyCorner = (perm, ori, move) =>
  applyMove(perm, ori, CORNER_FACES, CORNER_POS, CORNER_AT, move);
const applyEdge = (perm, ori, move) =>
  applyMove(perm, ori, EDGE_FACES, EDGE_POS, EDGE_AT, move);

// ---------------------------------------------------------------- parsing
function parseCube(text) {
  const s = text.replace(/[^URFDLB]/g, '');
  if (s.length !== 54) throw new Error('cube.txt must hold 54 facelets');
  const parse = (facesList, posList, primaryOf) => {
    const perm = new Array(facesList.length);
    const ori = new Array(facesList.length);
    const homeByColors = new Map();
    facesList.forEach((faces, id) => {
      homeByColors.set(faces.map((f) => FACE_LETTER[f]).sort().join(''), id);
    });
    facesList.forEach((faces, pos) => {
      const stickers = faces.map((f) => s[faceletIndex(f, posList[pos])]);
      const id = homeByColors.get([...stickers].sort().join(''));
      if (id === undefined) throw new Error('invalid cubie in cube.txt');
      perm[pos] = id;
      ori[pos] = stickers.indexOf(primaryOf(id));
    });
    return [perm, ori];
  };
  const [cp, co] = parse(CORNER_FACES, CORNER_POS,
    (id) => (CORNER_FACES[id].includes(0) ? 'U' : 'D'));
  const [ep, eo] = parse(EDGE_FACES, EDGE_POS, (id) => {
    if (id < 8) return EDGE_FACES[id].includes(0) ? 'U' : 'D';
    return EDGE_FACES[id].includes(2) ? 'F' : 'B';
  });
  return { cp, co, ep, eo };
}

// ------------------------------------------------------------- coordinates
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const COMB = [];
for (let n = 0; n < 13; n++) {
  COMB.push([]);
  for (let k = 0; k < 13; k++) {
    COMB[n].push(k > n ? 0 : k === 0 || k === n ? 1 : COMB[n - 1][k - 1] + COMB[n - 1][k]);
  }
}

function twistOf(co) {
  let v = 0;
  for (let i = 6; i >= 0; i--) v = v * 3 + co[i];
  return v;
}
function flipOf(eo) {
  let v = 0;
  for (let i = 10; i >= 0; i--) v = v * 2 + eo[i];
  return v;
}
function sliceOf(ep) {
  // Colex rank of the set of positions holding slice edges (ids 8..11).
  let rank = 0;
  let seen = 0;
  for (let pos = 0; pos < 12; pos++) {
    if (ep[pos] >= 8) { rank += COMB[pos][seen + 1]; seen++; }
  }
  return rank;
}
const SLICE_GOAL = sliceOf([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]); // 494

function permRank(perm) {
  let rank = 0;
  for (let i = 0; i < perm.length; i++) {
    let smaller = 0;
    for (let j = i + 1; j < perm.length; j++) if (perm[j] < perm[i]) smaller++;
    rank += smaller * FACT[perm.length - 1 - i];
  }
  return rank;
}
function permUnrank(rank, n) {
  const rest = Array.from({ length: n }, (_, i) => i);
  const perm = [];
  for (let i = n - 1; i >= 0; i--) {
    const idx = (rank / FACT[i]) | 0;
    rank -= idx * FACT[i];
    perm.push(rest.splice(idx, 1)[0]);
  }
  return perm;
}

// ------------------------------------------------------------ move tables
const PHASE2_MOVES = [0, 1, 2, 9, 10, 11, 4, 7, 13, 16]; // U*, D*, R2 F2 L2 B2

function buildTables() {
  const identity8 = [0, 1, 2, 3, 4, 5, 6, 7];
  const identity12 = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  const zero8 = new Array(8).fill(0);
  const zero12 = new Array(12).fill(0);

  const twistMove = new Int16Array(2187 * 18);
  for (let t = 0; t < 2187; t++) {
    const co = [];
    let v = t;
    let sum = 0;
    for (let i = 0; i < 7; i++) { co.push(v % 3); sum += v % 3; v = (v / 3) | 0; }
    co.push((3 - (sum % 3)) % 3);
    for (let m = 0; m < 18; m++) {
      twistMove[t * 18 + m] = twistOf(applyCorner(identity8, co, m)[1]);
    }
  }
  const flipMove = new Int16Array(2048 * 18);
  for (let f = 0; f < 2048; f++) {
    const eo = [];
    let sum = 0;
    for (let i = 0; i < 11; i++) { const b = (f >> i) & 1; eo.push(b); sum += b; }
    eo.push(sum % 2);
    for (let m = 0; m < 18; m++) {
      flipMove[f * 18 + m] = flipOf(applyEdge(identity12, eo, m)[1]);
    }
  }
  const sliceMove = new Int16Array(495 * 18);
  for (let sRank = 0; sRank < 495; sRank++) {
    // Decode the colex combination of 4 positions out of 12.
    const positions = [];
    let r = sRank;
    for (let k = 4; k >= 1; k--) {
      let p = k - 1;
      while (COMB[p + 1][k] <= r) p++;
      positions.push(p);
      r -= COMB[p][k];
    }
    const ep = new Array(12);
    let nextUd = 0;
    let nextSlice = 8;
    for (let pos = 0; pos < 12; pos++) {
      ep[pos] = positions.includes(pos) ? nextSlice++ : nextUd++;
    }
    for (let m = 0; m < 18; m++) {
      sliceMove[sRank * 18 + m] = sliceOf(applyEdge(ep, zero12, m)[0]);
    }
  }

  const cornerMove = new Int32Array(40320 * 10);
  const udEdgeMove = new Int32Array(40320 * 10);
  for (let rank = 0; rank < 40320; rank++) {
    const cp = permUnrank(rank, 8);
    const ep = [...permUnrank(rank, 8), 8, 9, 10, 11];
    PHASE2_MOVES.forEach((m, mi) => {
      cornerMove[rank * 10 + mi] = permRank(applyCorner(cp, zero8, m)[0]);
      udEdgeMove[rank * 10 + mi] = permRank(applyEdge(ep, zero12, m)[0].slice(0, 8));
    });
  }
  const slicePermMove = new Int16Array(24 * 10);
  for (let rank = 0; rank < 24; rank++) {
    const ep = [0, 1, 2, 3, 4, 5, 6, 7, ...permUnrank(rank, 4).map((v) => v + 8)];
    PHASE2_MOVES.forEach((m, mi) => {
      slicePermMove[rank * 10 + mi] =
        permRank(applyEdge(ep, zero12, m)[0].slice(8).map((v) => v - 8));
    });
  }

  // Pruning tables by BFS from the goal over coordinate pairs.
  const bfs = (sizeA, sizeB, tableA, tableB, stride, goalA, goalB) => {
    const dist = new Uint8Array(sizeA * sizeB).fill(255);
    const queue = new Int32Array(sizeA * sizeB);
    let head = 0;
    let tail = 0;
    const start = goalA * sizeB + goalB;
    dist[start] = 0;
    queue[tail++] = start;
    while (head < tail) {
      const cur = queue[head++];
      const a = (cur / sizeB) | 0;
      const b = cur - a * sizeB;
      const d = dist[cur] + 1;
      for (let mi = 0; mi < stride; mi++) {
        const next = tableA[a * stride + mi] * sizeB + tableB[b * stride + mi];
        if (dist[next] === 255) {
          dist[next] = d;
          queue[tail++] = next;
        }
      }
    }
    return dist;
  };
  const pruneTwistSlice = bfs(2187, 495, twistMove, sliceMove, 18, 0, SLICE_GOAL);
  const pruneFlipSlice = bfs(2048, 495, flipMove, sliceMove, 18, 0, SLICE_GOAL);
  const pruneCornerSlice = bfs(40320, 24, cornerMove, slicePermMove, 10, 0, 0);
  const pruneUdSlice = bfs(40320, 24, udEdgeMove, slicePermMove, 10, 0, 0);

  return {
    twistMove, flipMove, sliceMove, cornerMove, udEdgeMove, slicePermMove,
    pruneTwistSlice, pruneFlipSlice, pruneCornerSlice, pruneUdSlice,
  };
}

// ----------------------------------------------------------------- search
const MOVE_NAME = [];
for (let f = 0; f < 6; f++) {
  MOVE_NAME.push(FACE_LETTER[f], FACE_LETTER[f] + '2', FACE_LETTER[f] + "'");
}
// Face order tried in phase 1: U D R L F B (opposite faces adjacent in
// the order keeps the canonical-order pruning effective).
const PHASE1_ORDER = [];
for (const f of [0, 3, 1, 4, 2, 5]) for (let p = 0; p < 3; p++) PHASE1_ORDER.push(f * 3 + p);

function solveVariant(cube, T, budget, incumbentLen) {
  let best = null; // array of move indices
  let bestLen = incumbentLen;

  const phase2Coords = (moves1) => {
    let { cp, co, ep, eo } = cube;
    for (const m of moves1) {
      [cp, co] = applyCorner(cp, co, m);
      [ep, eo] = applyEdge(ep, eo, m);
    }
    return [
      permRank(cp),
      permRank(ep.slice(0, 8)),
      permRank(ep.slice(8).map((v) => v - 8)),
    ];
  };
  const h2Of = (c, u, s) => Math.max(
    T.pruneCornerSlice[c * 24 + s],
    T.pruneUdSlice[u * 24 + s],
  );

  // Depth-limited phase-2 search: find any finish within `limit` moves.
  // Returns the move list or null. Exact-depth IDA* is used for the very
  // first finish (limit = Infinity handled by the caller loop).
  const dfs2 = (c, u, s, limit, prevFace, path, floor = 0) => {
    if (c === 0 && u === 0 && s === 0) return path.slice();
    if (limit === 0 || budget.left-- <= floor) return null;
    if (h2Of(c, u, s) > limit) return null;
    for (let mi = 0; mi < 10; mi++) {
      const m = PHASE2_MOVES[mi];
      const face = (m / 3) | 0;
      if (face === prevFace) continue;
      if (AXIS_OF_FACE[face] === AXIS_OF_FACE[prevFace] && face < prevFace) continue;
      path.push(m);
      const found = dfs2(
        T.cornerMove[c * 10 + mi],
        T.udEdgeMove[u * 10 + mi],
        T.slicePermMove[s * 10 + mi],
        limit - 1, face, path, floor,
      );
      path.pop();
      if (found) return found;
      if (budget.left <= floor) return null;
    }
    return null;
  };

  const finishPhase1 = (moves1) => {
    const [c, u, s] = phase2Coords(moves1);
    const h2 = h2Of(c, u, s);
    if (moves1.length + h2 >= bestLen) return;
    const prevFace = moves1.length ? (moves1[moves1.length - 1] / 3) | 0 : -1;
    let finish = null;
    if (best === null && incumbentLen === Infinity) {
      // First finish: IDA* on exact depth so it is phase-2 optimal.
      for (let d = h2; d <= 18 && !finish && budget.left > 0; d++) {
        finish = dfs2(c, u, s, d, prevFace, []);
        if (finish && finish.length < d) break; // cannot happen, safety
      }
    } else {
      // Cap the work spent on one phase-1 solution: proving that a
      // particular finish cannot improve the incumbent is often dearer
      // than trying the next phase-1 solution.
      const floor = Math.max(0, budget.left - 80000);
      finish = dfs2(c, u, s, bestLen - moves1.length - 1, prevFace, [], floor);
    }
    if (finish && moves1.length + finish.length < bestLen) {
      best = [...moves1, ...finish];
      bestLen = best.length;
    }
  };

  const t0 = twistOf(cube.co);
  const f0 = flipOf(cube.eo);
  const s0 = sliceOf(cube.ep);
  const h1 = Math.max(
    T.pruneTwistSlice[t0 * 495 + s0],
    T.pruneFlipSlice[f0 * 495 + s0],
  );

  const path1 = [];
  const dfs1 = (t, f, s, limit, prevFace) => {
    if (budget.left-- <= 0) return;
    const h = Math.max(T.pruneTwistSlice[t * 495 + s], T.pruneFlipSlice[f * 495 + s]);
    if (h > limit) return;
    if (h === 0) {
      if (limit === 0) finishPhase1(path1.slice());
      return; // longer phase 1 through subgroup moves is phase 2's job
    }
    if (limit === 0) return;
    // Even a perfect phase 2 cannot beat the incumbent from here if the
    // phase-1 moves already spent reach it.
    if (path1.length >= bestLen) return;
    for (const m of PHASE1_ORDER) {
      const face = (m / 3) | 0;
      if (face === prevFace) continue;
      if (prevFace >= 0 && AXIS_OF_FACE[face] === AXIS_OF_FACE[prevFace] && face < prevFace) continue;
      path1.push(m);
      dfs1(T.twistMove[t * 18 + m], T.flipMove[f * 18 + m], T.sliceMove[s * 18 + m],
        limit - 1, face);
      path1.pop();
      if (budget.left <= 0) return;
    }
  };

  for (let depth = h1; depth <= 12 && budget.left > 0; depth++) {
    if (depth >= bestLen) break;
    dfs1(t0, f0, s0, depth, -1);
    // A total at the theoretical floor for these scrambles needs no
    // more searching.
    if (bestLen <= 15) break;
  }
  return best;
}

// ------------------------------------------------------- symmetry variants
// The same cube can be handed to the two-phase search in several guises:
// inverted (solve the inverse scramble, then reverse the answer), and
// rotated so a different axis plays the U/D role in phase 1 (colours are
// renamed with the rotation, so a solved cube stays solved, and answer
// moves map back face by face). Each guise tends to yield a different
// solution length; all share one incumbent and one node budget.
function renderCube(cube) {
  const chars = new Array(54).fill('?');
  const render = (perm, ori, facesList, posList) => {
    facesList.forEach((faces, pos) => {
      const id = perm[pos];
      faces.forEach((face, k) => {
        const n = faces.length;
        const colorFace = facesList[id][(((k - ori[pos]) % n) + n) % n];
        chars[faceletIndex(face, posList[pos])] = FACE_LETTER[colorFace];
      });
    });
  };
  render(cube.cp, cube.co, CORNER_FACES, CORNER_POS);
  render(cube.ep, cube.eo, EDGE_FACES, EDGE_POS);
  for (let f = 0; f < 6; f++) chars[f * 9 + 4] = FACE_LETTER[f];
  return chars.join('');
}

function invertCube(cube) {
  const cp = new Array(8);
  const co = new Array(8);
  const ep = new Array(12);
  const eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    cp[cube.cp[i]] = i;
    co[cube.cp[i]] = (3 - cube.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    ep[cube.ep[i]] = i;
    eo[cube.ep[i]] = cube.eo[i];
  }
  return { cp, co, ep, eo };
}

// Rotate every sticker by rot (a vector function) and rename colours by
// the same rotation. Returns the rotated facelet string plus the face
// map phi: original face -> rotated face.
function rotateCubeText(text, rot) {
  const s = text.replace(/[^URFDLB]/g, '');
  const phi = NORMAL.map((n) => FACE_OF_NORMAL.get(keyOf(rot(n))));
  const chars = new Array(54).fill('?');
  for (let face = 0; face < 6; face++) {
    const axis = FACE_AXIS[face];
    const others = [0, 1, 2].filter((a) => a !== axis);
    for (const a of [-1, 0, 1]) {
      for (const b of [-1, 0, 1]) {
        const p = [0, 0, 0];
        p[axis] = FACE_SIGN[face];
        p[others[0]] = a;
        p[others[1]] = b;
        const color = FACE_LETTER.indexOf(s[faceletIndex(face, p)]);
        const rp = rot(p);
        chars[faceletIndex(phi[face], rp)] = FACE_LETTER[phi[color]];
      }
    }
  }
  return { text: chars.join(''), phi };
}

function solveCube(text, T, nodeBudget) {
  const cube = parseCube(text);
  const inverseText = renderCube(invertCube(cube));
  const rotations = [
    null, // identity
    (v) => rotate(v, 2, 1), // R/L axis becomes U/D
    (v) => rotate(v, 0, -1), // F/B axis becomes U/D
  ];
  const variants = [];
  for (const inverted of [false, true]) {
    for (const rot of rotations) {
      const baseText = inverted ? inverseText : text;
      if (!rot) {
        variants.push({ text: baseText, phi: null, inverted });
      } else {
        const { text: rotated, phi } = rotateCubeText(baseText, rot);
        variants.push({ text: rotated, phi, inverted });
      }
    }
  }
  const budget = { left: nodeBudget };
  let best = null;
  let bestLen = Infinity;
  variants.forEach((variant, vi) => {
    if (budget.left <= 0 || bestLen <= 15) return;
    // Reserve a share of the remaining budget for later variants; the
    // first variant gets the largest share because it must also produce
    // the initial incumbent.
    const share = vi === 0
      ? Math.floor(budget.left * 0.4)
      : Math.floor(budget.left / (variants.length - vi));
    const floor = budget.left - share;
    const variantBudget = { left: share };
    const found = solveVariant(
      parseCube(variant.text), T, variantBudget, bestLen,
    );
    budget.left = floor + variantBudget.left;
    if (!found) return;
    let moves = found;
    if (variant.phi) {
      const invPhi = new Array(6);
      variant.phi.forEach((rotatedFace, face) => { invPhi[rotatedFace] = face; });
      moves = moves.map((m) => invPhi[(m / 3) | 0] * 3 + (m % 3));
    }
    if (variant.inverted) {
      moves = moves.slice().reverse().map((m) => {
        const face = (m / 3) | 0;
        const power = (m % 3) + 1;
        return face * 3 + ((3 - power) % 3);
      });
    }
    if (moves.length < bestLen) {
      best = moves;
      bestLen = moves.length;
    }
  });
  if (!best) {
    // Pathological case: no variant finished inside its share. Spend a
    // final deterministic slice on the plain guise rather than answer
    // with an empty move string.
    best = solveVariant(cube, T, { left: 6000000 }, Infinity);
  }
  return best;
}

// -------------------------------------------------------------------- main
const INPUT = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
// Deterministic work budget per cube. Tuned so ten cubes plus table
// generation stay well inside the 60-second wall on one CPU.
const NODE_BUDGET = 24000000;

const tables = buildTables();
for (const id of readdirSync(INPUT).sort()) {
  const text = readFileSync(join(INPUT, id, 'cube.txt'), 'utf8');
  const solution = solveCube(text, tables, NODE_BUDGET);
  mkdirSync(join(OUTPUT, id), { recursive: true });
  writeFileSync(
    join(OUTPUT, id, 'solution.txt'),
    solution ? solution.map((m) => MOVE_NAME[m]).join(' ') + '\n' : '\n',
  );
}
