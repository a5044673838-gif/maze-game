// world.js — the state of a run and every rule that changes it: movement
// with wall sliding, lantern sight and the filling chart, Sun Shards and
// the locked Tide Gate, chalk, flares, cracked floors, the tide clock,
// sprint stamina, click-to-move routing, splits and the final rating.
// Rendering and input live elsewhere; this file only answers "what is true
// now, and what just happened" (via world.events, drained by main.js).

import {
  DEPTHS, SHARDS_PER_DEPTH, WALK_SPEED, SPRINT_SPEED, PLAYER_RADIUS,
  STAMINA_MAX, STAMINA_DRAIN, STAMINA_REGEN, STAMINA_MIN_SPRINT,
  CELLS_PER_STEP, SIGHT_RADIUS, FLARE_RADIUS, FLARE_SECONDS,
  FLARE_TIME_COST, TRAP_SLOW_FACTOR, TRAP_TIME_COST, TRAP_COOLDOWN,
  TIDE_RESET_PENALTY, RATING_BANDS,
} from './config.js';
import { makeRng, childSeed } from './random.js';
import {
  generateMaze, placeObjectives, findPath, bfsDistances,
  cellIndex, inBounds, hasWall, openNeighbours,
  WALL_N, WALL_E, WALL_S, WALL_W,
} from './maze-gen.js';

/** A fresh run at the title screen. The seed names every maze in the run. */
export function newRun(seed) {
  const world = {
    seed: String(seed),
    phase: 'title',            // title | playing | paused | help | victory
    helpReturn: 'title',
    clock: 0,                  // animation clock, always running
    depthIndex: 0,
    maze: null,
    start: { x: 0, y: 0 },
    gate: { x: 0, y: 0 },
    shards: [],
    traps: new Map(),          // cellIndex -> {x, y, cooldown}
    explored: null,            // Uint8Array: charted cells (the filling map)
    visible: null,             // Uint8Array: lit right now
    decor: null,               // per-cell crystal/water dressing seeds
    chalkMarks: new Set(),
    chalkLeft: 0,
    flaresLeft: 0,
    flareT: 0,
    shardsHeld: 0,
    gateUnlocked: false,
    player: {
      x: 0.5, y: 0.5, vx: 0, vy: 0,
      facing: -Math.PI / 2, moving: false, sprinting: false,
      stamina: STAMINA_MAX, exhausted: false, wade: 0,
    },
    route: [],                 // click-to-move waypoints (cell centres)
    routeGoal: null,
    time: 0,                   // run clock, seconds (the timed run)
    depthTime: 0,
    tideLeft: 0,
    distance: 0,               // cells travelled (the counted run)
    steps: 0,
    splits: [],                // per-depth {seconds, steps, tideResets}
    stats: { flaresUsed: 0, trapsHit: 0, chalksUsed: 0, tideResets: 0, routesWalked: 0 },
    banner: null,              // {title, sub, t, ttl}
    hint: null,                // {text, t, ttl} small line under the maze
    events: [],
    lockedHintCooldown: 0,
    depthStepsStart: 0,
    depthResetsStart: 0,
  };
  loadDepth(world, 0);
  return world;
}

/** (Re)build one depth from the run seed and put the cartographer at its start. */
export function loadDepth(world, depthIndex) {
  const spec = DEPTHS[depthIndex];
  world.depthIndex = depthIndex;
  const rng = makeRng(childSeed(world.seed, `depth-${depthIndex}`));
  world.maze = generateMaze(rng, spec.cols, spec.rows, spec.braid);
  const placed = placeObjectives(world.maze, rng, SHARDS_PER_DEPTH, spec.traps);
  world.start = placed.start;
  world.gate = placed.gate;
  world.shards = placed.shards.map((s) => ({ x: s.x, y: s.y, taken: false }));
  world.traps = new Map(
    placed.traps.map((t) => [cellIndex(world.maze, t.x, t.y), { x: t.x, y: t.y, cooldown: 0 }]),
  );
  world.explored = new Uint8Array(spec.cols * spec.rows);
  world.visible = new Uint8Array(spec.cols * spec.rows);
  // Dressing seeds: which cells grow crystal clusters or standing water.
  const decorRng = makeRng(childSeed(world.seed, `decor-${depthIndex}`));
  world.decor = new Uint8Array(spec.cols * spec.rows);
  for (let i = 0; i < world.decor.length; i++) {
    const roll = decorRng.next();
    world.decor[i] = roll < 0.10 ? 1 : roll < 0.24 ? 2 : 0; // 1 crystal, 2 water
  }
  world.chalkMarks = new Set();
  world.chalkLeft = spec.chalk;
  world.flaresLeft = spec.flares;
  world.flareT = 0;
  world.shardsHeld = 0;
  world.gateUnlocked = false;
  world.route = [];
  world.routeGoal = null;
  world.depthTime = 0;
  world.tideLeft = spec.tideSeconds;
  world.depthStepsStart = world.steps;
  world.depthResetsStart = world.stats.tideResets;
  resetPlayerToStart(world);
  refreshSight(world);
}

function resetPlayerToStart(world) {
  const p = world.player;
  p.x = world.start.x + 0.5;
  p.y = world.start.y + 0.5;
  p.vx = 0;
  p.vy = 0;
  p.facing = -Math.PI / 2;
  p.stamina = STAMINA_MAX;
  p.exhausted = false;
  world.route = [];
  world.routeGoal = null;
}

/** Begin (or restart) the whole run from Depth I. */
export function startRun(world) {
  world.time = 0;
  world.distance = 0;
  world.steps = 0;
  world.splits = [];
  world.stats = { flaresUsed: 0, trapsHit: 0, chalksUsed: 0, tideResets: 0, routesWalked: 0 };
  loadDepth(world, 0);
  world.phase = 'playing';
  showBanner(world, DEPTHS[0].name, 'Find 3 Sun Shards, then reach the Tide Gate.');
  world.events.push({ type: 'run-start' });
}

export function showBanner(world, title, sub, ttl = 3.2) {
  world.banner = { title, sub, t: 0, ttl };
}

export function showHint(world, text, ttl = 3.5) {
  world.hint = { text, t: 0, ttl };
}

export function playerCell(world) {
  return { x: Math.floor(world.player.x), y: Math.floor(world.player.y) };
}

export function exploredShare(world) {
  let seen = 0;
  for (const v of world.explored) if (v) seen++;
  return seen / world.explored.length;
}

/**
 * Lantern sight: flood through open corridors from the cartographer's cell,
 * bounded by corridor steps and straight-line radius, so light bends around
 * corners the way it should and the chart fills corridor by corridor.
 * A burning flare widens both bounds. Explored cells stay charted forever.
 */
export function refreshSight(world) {
  const { maze } = world;
  const cell = playerCell(world);
  const flaring = world.flareT > 0;
  const radius = flaring ? FLARE_RADIUS : SIGHT_RADIUS;
  const maxSteps = Math.ceil(radius) + 1;
  world.visible.fill(0);
  const dist = new Int32Array(maze.cols * maze.rows).fill(-1);
  const queue = [cell];
  dist[cellIndex(maze, cell.x, cell.y)] = 0;
  for (let head = 0; head < queue.length; head++) {
    const here = queue[head];
    const d = dist[cellIndex(maze, here.x, here.y)];
    const straight = Math.hypot(here.x + 0.5 - world.player.x, here.y + 0.5 - world.player.y);
    if (straight <= radius + 0.5) {
      const idx = cellIndex(maze, here.x, here.y);
      world.visible[idx] = 1;
      world.explored[idx] = 1;
    }
    if (d >= maxSteps) continue;
    for (const next of openNeighbours(maze, here.x, here.y)) {
      const idx = cellIndex(maze, next.x, next.y);
      if (dist[idx] !== -1) continue;
      dist[idx] = d + 1;
      queue.push(next);
    }
  }
}

/** Fire a flare: a wide look at the vault, paid for in clock seconds. */
export function useFlare(world) {
  if (world.phase !== 'playing') return false;
  if (world.flareT > 0) { showHint(world, 'A flare is already burning.'); return false; }
  if (world.flaresLeft <= 0) { showHint(world, 'No flares left on this depth.'); return false; }
  world.flaresLeft--;
  world.flareT = FLARE_SECONDS;
  world.time += FLARE_TIME_COST;
  world.depthTime += FLARE_TIME_COST;
  world.stats.flaresUsed++;
  refreshSight(world);
  world.events.push({ type: 'flare', x: world.player.x, y: world.player.y });
  showHint(world, `Flare lit — the chart drinks it in. (+${FLARE_TIME_COST}s)`);
  return true;
}

/**
 * Drop or lift a chalk mark. Defaults to the cartographer's own cell;
 * the mouse passes the clicked cell. Lifting a mark refunds the chalk.
 */
export function toggleChalk(world, cellX = null, cellY = null) {
  if (world.phase !== 'playing') return false;
  const cell = cellX === null ? playerCell(world) : { x: cellX, y: cellY };
  if (!inBounds(world.maze, cell.x, cell.y)) return false;
  const idx = cellIndex(world.maze, cell.x, cell.y);
  if (world.chalkMarks.has(idx)) {
    world.chalkMarks.delete(idx);
    world.chalkLeft++;
    world.events.push({ type: 'chalk-lift', x: cell.x + 0.5, y: cell.y + 0.5 });
    return true;
  }
  if (!world.explored[idx]) { showHint(world, 'You can only chalk stone you have charted.'); return false; }
  if (world.chalkLeft <= 0) { showHint(world, 'Out of chalk on this depth.'); return false; }
  world.chalkMarks.add(idx);
  world.chalkLeft--;
  world.stats.chalksUsed++;
  world.events.push({ type: 'chalk', x: cell.x + 0.5, y: cell.y + 0.5 });
  return true;
}

/**
 * Click-to-move: route over charted stone only — the cartographer walks
 * what the chart knows. Clicking uncharted stone routes to the nearest
 * charted cell instead, which is itself useful information.
 */
export function setRoute(world, targetX, targetY, options = {}) {
  if (world.phase !== 'playing') return false;
  const { maze } = world;
  if (!inBounds(maze, targetX, targetY)) return false;
  const from = playerCell(world);
  const passable = options.anywhere
    ? null
    : (x, y) => world.explored[cellIndex(maze, x, y)] === 1;
  let goal = { x: targetX, y: targetY };
  let path = findPath(maze, from.x, from.y, goal.x, goal.y, passable);
  if (!path && !options.anywhere) {
    // Nearest charted cell to the click, by straight line, that we can reach.
    const dist = bfsDistances(maze, from.x, from.y, passable);
    let best = null;
    let bestScore = Infinity;
    for (let y = 0; y < maze.rows; y++) {
      for (let x = 0; x < maze.cols; x++) {
        const idx = cellIndex(maze, x, y);
        if (dist[idx] < 0) continue;
        const score = Math.hypot(x - targetX, y - targetY);
        if (score < bestScore) { bestScore = score; best = { x, y }; }
      }
    }
    if (best) {
      goal = best;
      path = findPath(maze, from.x, from.y, goal.x, goal.y, passable);
      if (path && path.length > 0) {
        showHint(world, 'Uncharted stone — walking to the nearest charted corridor.');
      }
    }
  }
  if (!path || path.length === 0) return false;
  world.route = path.map((c) => ({ x: c.x + 0.5, y: c.y + 0.5 }));
  world.routeGoal = goal;
  world.stats.routesWalked++;
  world.events.push({ type: 'route', x: goal.x + 0.5, y: goal.y + 0.5 });
  return true;
}

export function clearRoute(world) {
  world.route = [];
  world.routeGoal = null;
}

// ---- movement & collision -------------------------------------------------

/**
 * Push the player's circle out of every wall segment near it. Walls are
 * the edges of cells; checking the 3x3 neighbourhood covers every segment
 * the circle can touch. Two relaxation passes make corners slide cleanly
 * instead of catching — movement must answer at once.
 */
function collideWithWalls(world) {
  const { maze, player } = world;
  const r = PLAYER_RADIUS;
  for (let pass = 0; pass < 2; pass++) {
    const cx = Math.floor(player.x);
    const cy = Math.floor(player.y);
    for (let gy = cy - 1; gy <= cy + 1; gy++) {
      for (let gx = cx - 1; gx <= cx + 1; gx++) {
        if (!inBounds(maze, gx, gy)) {
          // Outside the vault is solid rock on every side.
          pushOutOfSegment(player, r, gx, gy, gx + 1, gy);
          pushOutOfSegment(player, r, gx + 1, gy, gx + 1, gy + 1);
          pushOutOfSegment(player, r, gx, gy + 1, gx + 1, gy + 1);
          pushOutOfSegment(player, r, gx, gy, gx, gy + 1);
          continue;
        }
        if (hasWall(maze, gx, gy, WALL_N)) pushOutOfSegment(player, r, gx, gy, gx + 1, gy);
        if (hasWall(maze, gx, gy, WALL_E)) pushOutOfSegment(player, r, gx + 1, gy, gx + 1, gy + 1);
        if (hasWall(maze, gx, gy, WALL_S)) pushOutOfSegment(player, r, gx, gy + 1, gx + 1, gy + 1);
        if (hasWall(maze, gx, gy, WALL_W)) pushOutOfSegment(player, r, gx, gy, gx, gy + 1);
      }
    }
  }
}

function pushOutOfSegment(player, r, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lengthSq = dx * dx + dy * dy;
  let t = lengthSq === 0 ? 0 : ((player.x - x1) * dx + (player.y - y1) * dy) / lengthSq;
  t = Math.max(0, Math.min(1, t));
  const nearX = x1 + t * dx;
  const nearY = y1 + t * dy;
  let ox = player.x - nearX;
  let oy = player.y - nearY;
  const distSq = ox * ox + oy * oy;
  if (distSq >= r * r) return;
  if (distSq < 1e-9) {
    // Dead centre on the segment: push along its normal.
    ox = -dy;
    oy = dx;
    const len = Math.hypot(ox, oy) || 1;
    player.x += (ox / len) * r;
    player.y += (oy / len) * r;
    return;
  }
  const dist = Math.sqrt(distSq);
  player.x = nearX + (ox / dist) * r;
  player.y = nearY + (oy / dist) * r;
}

function currentTrap(world) {
  const cell = playerCell(world);
  return world.traps.get(cellIndex(world.maze, cell.x, cell.y)) ?? null;
}

// ---- the per-step update ----------------------------------------------------

/**
 * Advance the run by dt seconds. `input` is {mx, my, sprint} with mx/my in
 * [-1, 1]; keyboard input cancels any click-route, as it should.
 */
export function updateWorld(world, dt, input) {
  world.clock += dt;
  if (world.banner) {
    world.banner.t += dt;
    if (world.banner.t > world.banner.ttl) world.banner = null;
  }
  if (world.hint) {
    world.hint.t += dt;
    if (world.hint.t > world.hint.ttl) world.hint = null;
  }
  if (world.phase !== 'playing') return;

  const p = world.player;
  world.time += dt;
  world.depthTime += dt;
  world.tideLeft -= dt;
  world.lockedHintCooldown = Math.max(0, world.lockedHintCooldown - dt);
  if (world.flareT > 0) {
    world.flareT -= dt;
    if (world.flareT <= 0) { world.flareT = 0; refreshSight(world); }
  }
  for (const trap of world.traps.values()) {
    trap.cooldown = Math.max(0, trap.cooldown - dt);
  }

  if (world.tideLeft <= 0) {
    floodReset(world);
    return;
  }

  // Desired direction: keys win; otherwise follow the click-route.
  let wantX = input.mx;
  let wantY = input.my;
  const keyDriven = wantX !== 0 || wantY !== 0;
  if (keyDriven && world.route.length > 0) clearRoute(world);
  if (!keyDriven && world.route.length > 0) {
    const waypoint = world.route[0];
    const dx = waypoint.x - p.x;
    const dy = waypoint.y - p.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.12) {
      world.route.shift();
      if (world.route.length === 0) world.routeGoal = null;
    } else {
      wantX = dx / dist;
      wantY = dy / dist;
    }
  }
  const wantLen = Math.hypot(wantX, wantY);
  if (wantLen > 1) { wantX /= wantLen; wantY /= wantLen; }

  // Sprint and stamina.
  const wantsSprint = input.sprint && wantLen > 0.1 && !p.exhausted;
  p.sprinting = wantsSprint && p.stamina > 0;
  if (p.sprinting) {
    p.stamina -= STAMINA_DRAIN * dt;
    if (p.stamina <= 0) {
      p.stamina = 0;
      p.exhausted = true;
      p.sprinting = false;
      world.events.push({ type: 'exhausted' });
    }
  } else {
    p.stamina = Math.min(STAMINA_MAX, p.stamina + STAMINA_REGEN * dt);
    if (p.exhausted && p.stamina >= STAMINA_MIN_SPRINT) p.exhausted = false;
  }

  // Speed: sprint, wading through cracked floor, or a plain walk.
  const trap = currentTrap(world);
  let speed = p.sprinting ? SPRINT_SPEED : WALK_SPEED;
  if (trap) speed *= TRAP_SLOW_FACTOR;
  p.wade += ((trap ? 1 : 0) - p.wade) * Math.min(1, dt * 8);

  // Accelerate toward the wanted velocity so starts and stops feel alive
  // but never sluggish: full speed in about a tenth of a second.
  const accel = 1 - Math.exp(-dt * 14);
  p.vx += (wantX * speed - p.vx) * accel;
  p.vy += (wantY * speed - p.vy) * accel;
  const beforeX = p.x;
  const beforeY = p.y;
  p.x += p.vx * dt;
  p.y += p.vy * dt;
  collideWithWalls(world);

  const moved = Math.hypot(p.x - beforeX, p.y - beforeY);
  p.moving = moved > dt * 0.35;
  if (p.moving) {
    p.facing = Math.atan2(p.y - beforeY, p.x - beforeX);
    world.distance += moved;
    const newSteps = Math.floor(world.distance / CELLS_PER_STEP);
    if (newSteps > world.steps) {
      world.steps = newSteps;
      world.events.push({ type: 'step', sprinting: p.sprinting, wading: !!trap });
    }
  }
  refreshSight(world);

  // Cracked floor bites once per cooldown: slow going plus clock seconds.
  if (trap && trap.cooldown <= 0 && p.moving) {
    trap.cooldown = TRAP_COOLDOWN;
    world.time += TRAP_TIME_COST;
    world.depthTime += TRAP_TIME_COST;
    world.stats.trapsHit++;
    world.events.push({ type: 'trap', x: trap.x + 0.5, y: trap.y + 0.5 });
    showHint(world, `Cracked floor gives way — wading costs time. (+${TRAP_TIME_COST}s)`);
  }

  collectShards(world);
  checkGate(world);
}

function collectShards(world) {
  const p = world.player;
  for (const shard of world.shards) {
    if (shard.taken) continue;
    const dist = Math.hypot(shard.x + 0.5 - p.x, shard.y + 0.5 - p.y);
    if (dist > 0.48) continue;
    shard.taken = true;
    world.shardsHeld++;
    world.events.push({
      type: 'shard', x: shard.x + 0.5, y: shard.y + 0.5, held: world.shardsHeld,
    });
    if (world.shardsHeld >= SHARDS_PER_DEPTH && !world.gateUnlocked) {
      world.gateUnlocked = true;
      world.events.push({ type: 'unlock', x: world.gate.x + 0.5, y: world.gate.y + 0.5 });
      showBanner(world, 'THE TIDE GATE IS OPEN', 'Follow the golden star on your chart.');
    } else {
      showHint(world, `Sun Shard ${world.shardsHeld} of ${SHARDS_PER_DEPTH} — the gate still sleeps.`);
    }
  }
}

function checkGate(world) {
  const p = world.player;
  const dist = Math.hypot(world.gate.x + 0.5 - p.x, world.gate.y + 0.5 - p.y);
  if (dist > 0.5) return;
  if (!world.gateUnlocked) {
    if (world.lockedHintCooldown <= 0) {
      world.lockedHintCooldown = 4;
      world.events.push({ type: 'locked', x: world.gate.x + 0.5, y: world.gate.y + 0.5 });
      showHint(world, `The Tide Gate is sealed — ${SHARDS_PER_DEPTH - world.shardsHeld} Sun Shard(s) still missing.`);
    }
    return;
  }
  completeDepth(world);
}

function completeDepth(world) {
  const spec = DEPTHS[world.depthIndex];
  world.splits.push({
    depth: spec.short,
    seconds: world.depthTime,
    steps: world.steps - world.depthStepsStart,
    tideResets: world.stats.tideResets - world.depthResetsStart,
    charted: Math.round(exploredShare(world) * 100),
  });
  world.events.push({ type: 'depth-clear', depth: world.depthIndex });
  if (world.depthIndex >= DEPTHS.length - 1) {
    world.phase = 'victory';
    world.events.push({ type: 'victory' });
    return;
  }
  const next = world.depthIndex + 1;
  loadDepth(world, next);
  showBanner(
    world,
    DEPTHS[next].name,
    next === DEPTHS.length - 1
      ? 'The last vault. The tide is already turning.'
      : 'Deeper stone, longer corridors, same three shards.',
  );
}

/**
 * The tide wins this round: the cartographer is washed back to the depth's
 * start, shards scatter to their hiding places, the clock keeps a penalty —
 * but the chart survives. A cartographer never un-knows a corridor.
 */
function floodReset(world) {
  world.stats.tideResets++;
  world.time += TIDE_RESET_PENALTY;
  world.depthTime += TIDE_RESET_PENALTY;
  const spec = DEPTHS[world.depthIndex];
  world.tideLeft = spec.tideSeconds;
  for (const shard of world.shards) shard.taken = false;
  world.shardsHeld = 0;
  world.gateUnlocked = false;
  world.flareT = 0;
  resetPlayerToStart(world);
  refreshSight(world);
  world.events.push({ type: 'tide-reset' });
  showBanner(
    world,
    'THE TIDE TOOK THE VAULT',
    `Washed back to the start. Your chart survives. (+${TIDE_RESET_PENALTY}s)`,
    4,
  );
}

/** Final rating from total run seconds. */
export function rateRun(world) {
  for (const band of RATING_BANDS) {
    if (world.time <= band.maxSeconds) return band;
  }
  return RATING_BANDS[RATING_BANDS.length - 1];
}

/** mm:ss.t — the one clock format used by HUD, splits and victory. */
export function formatTime(seconds) {
  const total = Math.max(0, seconds);
  const minutes = Math.floor(total / 60);
  const secs = Math.floor(total % 60);
  const tenths = Math.floor((total * 10) % 10);
  return `${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}
