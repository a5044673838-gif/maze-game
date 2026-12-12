// maze-gen.js — growing the vault. A seeded recursive-backtracker carves a
// perfect maze, then "braiding" knocks through a share of dead ends so the
// deeper vaults have loops: a wrong turn becomes a route choice with a cost,
// not always a long backtrack. Objective placement uses breadth-first
// distance fields so shards and the Tide Gate are genuinely worth finding.

export const WALL_N = 1;
export const WALL_E = 2;
export const WALL_S = 4;
export const WALL_W = 8;

export const DIRS = [
  { dx: 0, dy: -1, wall: WALL_N, opposite: WALL_S, name: 'north' },
  { dx: 1, dy: 0, wall: WALL_E, opposite: WALL_W, name: 'east' },
  { dx: 0, dy: 1, wall: WALL_S, opposite: WALL_N, name: 'south' },
  { dx: -1, dy: 0, wall: WALL_W, opposite: WALL_E, name: 'west' },
];

export function cellIndex(maze, x, y) {
  return y * maze.cols + x;
}

export function inBounds(maze, x, y) {
  return x >= 0 && y >= 0 && x < maze.cols && y < maze.rows;
}

export function hasWall(maze, x, y, wallBit) {
  return (maze.walls[cellIndex(maze, x, y)] & wallBit) !== 0;
}

/** Open neighbours of a cell: [{x, y, dir}] with no wall between. */
export function openNeighbours(maze, x, y) {
  const out = [];
  for (const dir of DIRS) {
    const nx = x + dir.dx;
    const ny = y + dir.dy;
    if (!inBounds(maze, nx, ny)) continue;
    if (!hasWall(maze, x, y, dir.wall)) out.push({ x: nx, y: ny, dir });
  }
  return out;
}

export function degreeOf(maze, x, y) {
  return openNeighbours(maze, x, y).length;
}

function knockThrough(maze, x, y, dir) {
  maze.walls[cellIndex(maze, x, y)] &= ~dir.wall;
  maze.walls[cellIndex(maze, x + dir.dx, y + dir.dy)] &= ~dir.opposite;
}

/**
 * Grow a maze. Returns { cols, rows, walls:Uint8Array } where each byte is
 * the cell's remaining wall bitmask.
 */
export function generateMaze(rng, cols, rows, braidShare) {
  const maze = { cols, rows, walls: new Uint8Array(cols * rows).fill(15) };
  const visited = new Uint8Array(cols * rows);
  const stack = [{ x: 0, y: rows - 1 }];
  visited[cellIndex(maze, 0, rows - 1)] = 1;

  // Iterative recursive-backtracker: always extend into an unvisited
  // neighbour, backtrack when boxed in. Produces long winding corridors.
  while (stack.length > 0) {
    const here = stack[stack.length - 1];
    const options = [];
    for (const dir of DIRS) {
      const nx = here.x + dir.dx;
      const ny = here.y + dir.dy;
      if (inBounds(maze, nx, ny) && !visited[cellIndex(maze, nx, ny)]) {
        options.push({ dir, nx, ny });
      }
    }
    if (options.length === 0) {
      stack.pop();
      continue;
    }
    const step = rng.pick(options);
    knockThrough(maze, here.x, here.y, step.dir);
    visited[cellIndex(maze, step.nx, step.ny)] = 1;
    stack.push({ x: step.nx, y: step.ny });
  }

  braidDeadEnds(maze, rng, braidShare);
  return maze;
}

/**
 * Braiding: for a share of dead ends, knock one extra wall through so the
 * dead end becomes a loop. More braid on deeper levels means more genuine
 * route choices — and more ways to waste the tide.
 */
function braidDeadEnds(maze, rng, share) {
  if (share <= 0) return;
  const deadEnds = [];
  for (let y = 0; y < maze.rows; y++) {
    for (let x = 0; x < maze.cols; x++) {
      if (degreeOf(maze, x, y) === 1) deadEnds.push({ x, y });
    }
  }
  rng.shuffle(deadEnds);
  const target = Math.round(deadEnds.length * share);
  let opened = 0;
  for (const cell of deadEnds) {
    if (opened >= target) break;
    if (degreeOf(maze, cell.x, cell.y) !== 1) continue; // already looped
    const knockable = DIRS.filter((dir) => {
      const nx = cell.x + dir.dx;
      const ny = cell.y + dir.dy;
      return inBounds(maze, nx, ny) && hasWall(maze, cell.x, cell.y, dir.wall);
    });
    if (knockable.length === 0) continue;
    knockThrough(maze, cell.x, cell.y, rng.pick(knockable));
    opened++;
  }
}

/**
 * Breadth-first distance field from one cell. `passable(x, y)` may veto
 * cells (the click-to-move router only trusts explored stone); the start
 * cell itself is always allowed. Unreached cells keep distance -1.
 */
export function bfsDistances(maze, sx, sy, passable = null) {
  const dist = new Int32Array(maze.cols * maze.rows).fill(-1);
  const queue = [{ x: sx, y: sy }];
  dist[cellIndex(maze, sx, sy)] = 0;
  for (let head = 0; head < queue.length; head++) {
    const here = queue[head];
    const d = dist[cellIndex(maze, here.x, here.y)];
    for (const next of openNeighbours(maze, here.x, here.y)) {
      const idx = cellIndex(maze, next.x, next.y);
      if (dist[idx] !== -1) continue;
      if (passable && !passable(next.x, next.y)) continue;
      dist[idx] = d + 1;
      queue.push(next);
    }
  }
  return dist;
}

/**
 * Shortest corridor path from (sx,sy) to (tx,ty) as a list of cells
 * (excluding the start, including the target), or null if unreachable
 * under the optional passable veto.
 */
export function findPath(maze, sx, sy, tx, ty, passable = null) {
  if (sx === tx && sy === ty) return [];
  const dist = bfsDistances(maze, tx, ty, passable);
  if (dist[cellIndex(maze, sx, sy)] === -1) return null;
  const path = [];
  let cx = sx;
  let cy = sy;
  while (cx !== tx || cy !== ty) {
    const hereDist = dist[cellIndex(maze, cx, cy)];
    const step = openNeighbours(maze, cx, cy).find(
      (n) => dist[cellIndex(maze, n.x, n.y)] === hereDist - 1,
    );
    if (!step) return null;
    cx = step.x;
    cy = step.y;
    path.push({ x: cx, y: cy });
  }
  return path;
}

/** The reachable cell farthest (by corridor) from a start cell. */
export function farthestCell(maze, sx, sy) {
  const dist = bfsDistances(maze, sx, sy);
  let best = { x: sx, y: sy, dist: 0 };
  for (let y = 0; y < maze.rows; y++) {
    for (let x = 0; x < maze.cols; x++) {
      const d = dist[cellIndex(maze, x, y)];
      if (d > best.dist) best = { x, y, dist: d };
    }
  }
  return best;
}

/**
 * Place the start, the Tide Gate, the Sun Shards and the cracked floors.
 * The gate sits at the corridor-farthest cell from the start. Shards are
 * chosen greedily to maximise the smallest corridor distance to the start,
 * the gate and each other, favouring dead ends — each shard is a detour you
 * chose, and the gate stays locked until all three are in hand.
 */
export function placeObjectives(maze, rng, shardCount, trapCount) {
  const start = { x: 0, y: maze.rows - 1 };
  const gateCell = farthestCell(maze, start.x, start.y);
  const gate = { x: gateCell.x, y: gateCell.y };

  const fromStart = bfsDistances(maze, start.x, start.y);
  const fromGate = bfsDistances(maze, gate.x, gate.y);
  const taken = new Set([cellIndex(maze, start.x, start.y), cellIndex(maze, gate.x, gate.y)]);

  const shards = [];
  const shardFields = [];
  for (let s = 0; s < shardCount; s++) {
    let best = null;
    let bestScore = -1;
    for (let y = 0; y < maze.rows; y++) {
      for (let x = 0; x < maze.cols; x++) {
        const idx = cellIndex(maze, x, y);
        if (taken.has(idx)) continue;
        let nearest = Math.min(fromStart[idx], fromGate[idx]);
        for (const field of shardFields) nearest = Math.min(nearest, field[idx]);
        // Dead ends make the best hiding places; a little jitter keeps
        // seeds from all hiding shards in the same kind of corner.
        const deadEndBonus = degreeOf(maze, x, y) === 1 ? 4 : 0;
        const score = nearest + deadEndBonus + rng.next() * 2;
        if (score > bestScore) {
          bestScore = score;
          best = { x, y };
        }
      }
    }
    shards.push(best);
    taken.add(cellIndex(maze, best.x, best.y));
    shardFields.push(bfsDistances(maze, best.x, best.y));
  }

  // Cracked floors: on through-corridors far enough from the start that
  // the first lesson is free, never on an objective cell.
  const trapCandidates = [];
  for (let y = 0; y < maze.rows; y++) {
    for (let x = 0; x < maze.cols; x++) {
      const idx = cellIndex(maze, x, y);
      if (taken.has(idx)) continue;
      if (fromStart[idx] < 7) continue;
      if (degreeOf(maze, x, y) < 2) continue;
      trapCandidates.push({ x, y });
    }
  }
  rng.shuffle(trapCandidates);
  const traps = trapCandidates.slice(0, trapCount);

  return { start, gate, shards, traps, solutionLength: gateCell.dist };
}
