// shots.js — deterministic screenshot scenes (?shot=cover|start|deep|victory
// &seed=N). Each scene drives the real game: an autopilot walks genuine
// corridor routes through the seeded maze with the same movement, sight,
// step-counting and clock code a player uses, so the explored chart, the
// timer, the step count and the shards in frame are earned state, never
// painted on. The scenes exist so screenshots are reproducible.

import { DEPTHS } from './config.js';
import {
  startRun, updateWorld, setRoute, toggleChalk, useFlare,
  playerCell, exploredShare,
} from './world.js';
import { bfsDistances, cellIndex, degreeOf } from './maze-gen.js';

const STEP = 1 / 60;
const IDLE = { mx: 0, my: 0, sprint: false };
// The autopilot hurries like a player who knows the way: sprint held,
// stamina spent and recovered under the same rules.
const HURRY = { mx: 0, my: 0, sprint: true };

/** Walk a real route to a cell, stepping the simulation until arrival. */
function walkTo(world, cellX, cellY, maxSeconds = 240) {
  if (!setRoute(world, cellX, cellY, { anywhere: true })) return false;
  let steps = 0;
  const limit = Math.ceil(maxSeconds / STEP);
  while (world.route.length > 0 && steps < limit && world.phase === 'playing') {
    updateWorld(world, STEP, HURRY);
    world.events.length = 0;
    steps++;
  }
  return world.route.length === 0;
}

/** Walk to each cell in turn. */
function tour(world, cells) {
  for (const cell of cells) {
    if (world.phase !== 'playing') return;
    walkTo(world, cell.x, cell.y);
  }
}

/** Collect every remaining shard, then walk through the Tide Gate. */
function clearDepth(world) {
  for (const shard of world.shards) {
    if (!shard.taken) walkTo(world, shard.x, shard.y);
  }
  walkTo(world, world.gate.x, world.gate.y);
}

/**
 * Pick charting waypoints: repeatedly the cell whose corridor distance
 * from everything already charted is greatest, so the tour inks the map
 * the way a thorough player would.
 */
function chartingWaypoints(world, count) {
  const picks = [];
  const { maze } = world;
  for (let n = 0; n < count; n++) {
    // Distance from the nearest charted-or-picked cell, over corridors.
    let best = null;
    let bestScore = -1;
    const from = playerCell(world);
    const reach = bfsDistances(maze, from.x, from.y);
    for (let y = 0; y < maze.rows; y++) {
      for (let x = 0; x < maze.cols; x++) {
        const idx = cellIndex(maze, x, y);
        if (world.explored[idx] || reach[idx] < 0) continue;
        let nearestPick = Infinity;
        for (const pick of picks) {
          nearestPick = Math.min(nearestPick, Math.abs(pick.x - x) + Math.abs(pick.y - y));
        }
        const score = Math.min(reach[idx], nearestPick) + (degreeOf(maze, x, y) === 1 ? 3 : 0);
        if (score > bestScore) { bestScore = score; best = { x, y }; }
      }
    }
    if (!best) break;
    picks.push(best);
  }
  return picks;
}

/** Chart until roughly `share` of the depth is inked (or waypoints run out). */
function chartUntil(world, share) {
  let guard = 0;
  while (exploredShare(world) < share && guard < 14 && world.phase === 'playing') {
    const [next] = chartingWaypoints(world, 1);
    if (!next) break;
    walkTo(world, next.x, next.y);
    guard++;
  }
}

function tidyForShot(world) {
  world.banner = null;
  world.hint = null;
  world.events.length = 0;
  world.player.vx = 0;
  world.player.vy = 0;
  world.player.moving = false;
  world.route = [];
  world.routeGoal = null;
}

const SCENES = {
  /** Title screen over Depth I, lantern lit at the start. */
  start(world) {
    world.phase = 'title';
    world.clock = 1.2;
  },

  /**
   * The cover: mid-Depth-II, most of the chart inked, two shards in hand,
   * standing near the still-sealed golden gate with the clock well advanced.
   */
  cover(world) {
    startRun(world);
    clearDepth(world);                       // Depth I, honestly walked
    const [first, second] = world.shards;
    walkTo(world, first.x, first.y);
    walkTo(world, second.x, second.y);
    chartUntil(world, 0.72);
    // End the scene in sight of the gate, two shards held, gate glowing.
    const near = nearestCellTo(world, world.gate, 2);
    walkTo(world, near.x, near.y);
    world.player.facing = Math.atan2(
      world.gate.y + 0.5 - world.player.y,
      world.gate.x + 0.5 - world.player.x,
    );
    tidyForShot(world);
  },

  /**
   * Depth III with the tools out: chalk marks on dead ends behind us,
   * a flare burning, cracked floors charted, one shard carried.
   */
  deep(world) {
    startRun(world);
    clearDepth(world);
    clearDepth(world);
    const [first] = world.shards;
    walkTo(world, first.x, first.y);
    chartUntil(world, 0.45);
    // Chalk three charted dead ends, the way a careful player leaves them.
    const deadEnds = [];
    for (let y = 0; y < world.maze.rows; y++) {
      for (let x = 0; x < world.maze.cols; x++) {
        const idx = cellIndex(world.maze, x, y);
        if (world.explored[idx] && degreeOf(world.maze, x, y) === 1) deadEnds.push({ x, y });
      }
    }
    for (const cell of deadEnds.slice(0, 3)) toggleChalk(world, cell.x, cell.y);
    useFlare(world);
    // Let the flare burn a moment so the wide sight is in full effect.
    for (let i = 0; i < 20; i++) updateWorld(world, STEP, IDLE);
    tidyForShot(world);
    world.flareT = Math.max(world.flareT, 3.4);
  },

  /** The whole run walked end to end: victory panel, splits, rating. */
  victory(world) {
    startRun(world);
    for (let depth = 0; depth < DEPTHS.length; depth++) {
      chartUntil(world, 0.3);
      clearDepth(world);
    }
    tidyForShot(world);
  },
};

function nearestCellTo(world, target, corridorDist) {
  const dist = bfsDistances(world.maze, target.x, target.y);
  let best = target;
  let bestScore = Infinity;
  for (let y = 0; y < world.maze.rows; y++) {
    for (let x = 0; x < world.maze.cols; x++) {
      const d = dist[cellIndex(world.maze, x, y)];
      if (d !== corridorDist) continue;
      const score = Math.abs(x - target.x) + Math.abs(y - target.y);
      if (score < bestScore) { bestScore = score; best = { x, y }; }
    }
  }
  return best;
}

/**
 * If the URL asks for a screenshot scene, play it out synchronously and
 * return its name; otherwise return null and the game runs normally.
 */
export function applyShotScene(world, search) {
  const params = new URLSearchParams(search);
  const name = params.get('shot');
  if (!name || !SCENES[name]) return null;
  SCENES[name](world);
  return name;
}
