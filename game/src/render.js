// render.js — everything the player sees. The whole vault fits on screen:
// maze on the left, instruments and the filling chart on the right, so a
// single glance answers the four questions of the game — where is the maze,
// where is the way out, how much have I charted, and what is my time/steps.
// Explored stone stays readable, lantern light is warm, the Tide Gate is
// gold and labelled: the exit must be findable at thumbnail size.

import {
  VIEW_W, VIEW_H, TOP_BAR_H, MAZE_X, MAZE_Y, MAZE_W, MAZE_H,
  PANEL_X, PANEL_W, DEPTHS, SHARDS_PER_DEPTH, PALETTE,
  FONT_DISPLAY, FONT_BODY, FONT_NUM, SIGHT_RADIUS, FLARE_RADIUS,
} from './config.js';
import { cellIndex, hasWall, WALL_N, WALL_E, WALL_S, WALL_W } from './maze-gen.js';
import { formatTime, exploredShare, rateRun, playerCell } from './world.js';

/** Pixel rectangle + tile size for the current depth's maze. */
export function mazeGeometry(world) {
  const { cols, rows } = world.maze;
  const tile = Math.min(MAZE_W / cols, MAZE_H / rows);
  const w = cols * tile;
  const h = rows * tile;
  return {
    tile,
    x: MAZE_X + (MAZE_W - w) / 2,
    y: MAZE_Y + (MAZE_H - h) / 2,
    w, h,
  };
}

/** Canvas pixel -> maze cell, or null outside the maze. */
export function cellAtPixel(world, px, py) {
  const geo = mazeGeometry(world);
  const cx = Math.floor((px - geo.x) / geo.tile);
  const cy = Math.floor((py - geo.y) / geo.tile);
  if (cx < 0 || cy < 0 || cx >= world.maze.cols || cy >= world.maze.rows) return null;
  return { x: cx, y: cy };
}

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function text(ctx, str, x, y, { font, color, align = 'left', baseline = 'alphabetic' }) {
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = baseline;
  ctx.fillText(str, x, y);
}

/** A small dark pill with bright text — in-world labels that survive shrinking. */
function pillLabel(ctx, str, cx, cy, { fontSize = 13, color = '#ffe9b0', bg = 'rgba(6,18,28,0.82)' } = {}) {
  ctx.font = `700 ${fontSize}px ${FONT_DISPLAY}`;
  const w = ctx.measureText(str).width + 16;
  const h = fontSize + 9;
  ctx.fillStyle = bg;
  roundRect(ctx, cx - w / 2, cy - h / 2, w, h, h / 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,210,62,0.45)';
  ctx.lineWidth = 1;
  ctx.stroke();
  text(ctx, str, cx, cy + 1, {
    font: `700 ${fontSize}px ${FONT_DISPLAY}`, color, align: 'center', baseline: 'middle',
  });
  return w;
}

function star(ctx, cx, cy, rOuter, rInner, points = 5) {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? rOuter : rInner;
    const a = -Math.PI / 2 + (i * Math.PI) / points;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function diamond(ctx, cx, cy, r) {
  ctx.beginPath();
  ctx.moveTo(cx, cy - r);
  ctx.lineTo(cx + r * 0.72, cy);
  ctx.lineTo(cx, cy + r);
  ctx.lineTo(cx - r * 0.72, cy);
  ctx.closePath();
}

// Cell brightness state: 2 = in lantern light, 1 = charted, 0 = uncharted.
function cellState(world, idx) {
  if (world.visible[idx]) return 2;
  if (world.explored[idx]) return 1;
  return 0;
}

const FLOOR_BY_STATE = [PALETTE.floorDark, PALETTE.floorSeen, PALETTE.floorLit];
const WALL_BY_STATE = [PALETTE.wallDark, PALETTE.wallSeen, PALETTE.wallLit];

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.particles = [];
    this.rings = [];
    this.shake = 0;
    this.lastClock = 0;
  }

  /** Turn world events into juice: sparks, splashes, rings, a little shake. */
  handleEvent(event, world) {
    const geo = mazeGeometry(world);
    const px = (cx) => geo.x + cx * geo.tile;
    const py = (cy) => geo.y + cy * geo.tile;
    switch (event.type) {
      case 'shard':
        this.burst(px(event.x), py(event.y), 26, PALETTE.cyan, 130);
        this.rings.push({ x: px(event.x), y: py(event.y), r: 6, vr: 150, life: 0.55, t: 0, color: PALETTE.cyan });
        break;
      case 'unlock':
        this.burst(px(event.x), py(event.y), 42, PALETTE.gold, 170);
        this.rings.push({ x: px(event.x), y: py(event.y), r: 8, vr: 260, life: 0.9, t: 0, color: PALETTE.gold });
        this.shake = Math.max(this.shake, 3);
        break;
      case 'trap':
        this.burst(px(event.x), py(event.y), 20, '#7fd4e8', 110, 260);
        this.shake = Math.max(this.shake, 4);
        break;
      case 'flare':
        this.rings.push({ x: px(event.x), y: py(event.y), r: 10, vr: 620, life: 0.8, t: 0, color: PALETTE.amber });
        this.burst(px(event.x), py(event.y), 30, PALETTE.amberSoft, 200);
        break;
      case 'chalk':
      case 'chalk-lift':
        this.burst(px(event.x), py(event.y), 8, PALETTE.chalk, 45);
        break;
      case 'route':
        this.rings.push({ x: px(event.x), y: py(event.y), r: 4, vr: 90, life: 0.5, t: 0, color: PALETTE.amber });
        break;
      case 'locked':
        this.shake = Math.max(this.shake, 2.5);
        break;
      case 'tide-reset':
        this.shake = Math.max(this.shake, 7);
        break;
      case 'victory':
        for (let i = 0; i < 5; i++) {
          this.burst(240 + i * 200, 180 + (i % 2) * 90, 34,
            [PALETTE.gold, PALETTE.cyan, PALETTE.amber][i % 3], 190, 300);
        }
        break;
      default:
        break;
    }
  }

  burst(x, y, count, color, speed, gravity = 120) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const v = speed * (0.25 + Math.random() * 0.75);
      this.particles.push({
        x, y,
        vx: Math.cos(angle) * v,
        vy: Math.sin(angle) * v - speed * 0.25,
        life: 0.5 + Math.random() * 0.7,
        t: 0,
        size: 1.6 + Math.random() * 2.6,
        color,
        gravity,
      });
    }
  }

  updateFx(dt) {
    this.shake = Math.max(0, this.shake - dt * 14);
    for (const p of this.particles) {
      p.t += dt;
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    this.particles = this.particles.filter((p) => p.t < p.life);
    for (const ring of this.rings) {
      ring.t += dt;
      ring.r += ring.vr * dt;
    }
    this.rings = this.rings.filter((r) => r.t < r.life);
  }

  draw(world, ui) {
    const ctx = this.ctx;
    const dt = Math.min(0.05, Math.max(0, world.clock - this.lastClock));
    this.lastClock = world.clock;
    this.updateFx(dt);

    ctx.save();
    ctx.fillStyle = PALETTE.abyss;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    this.drawBackdrop(world);
    if (this.shake > 0) {
      ctx.translate((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake);
    }
    this.drawMaze(world, ui);
    this.drawPanel(world, ui);
    this.drawTopBar(world, ui);
    this.drawParticles();
    if (world.banner && world.phase === 'playing') this.drawBanner(world);
    if (world.hint && world.phase === 'playing') this.drawHint(world);
    ctx.restore();

    if (world.phase === 'title') this.drawTitle(world);
    else if (world.phase === 'help') this.drawHelp(world);
    else if (world.phase === 'paused') this.drawPaused(world);
    else if (world.phase === 'victory') this.drawVictory(world);
  }

  /** Deep-water gradient + drifting motes behind everything. */
  drawBackdrop(world) {
    const ctx = this.ctx;
    const grad = ctx.createLinearGradient(0, 0, 0, VIEW_H);
    grad.addColorStop(0, '#0a1f33');
    grad.addColorStop(0.55, '#071826');
    grad.addColorStop(1, '#050f1a');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.fillStyle = 'rgba(120,200,220,0.10)';
    for (let i = 0; i < 46; i++) {
      const seedX = (i * 173.3) % VIEW_W;
      const drift = (world.clock * (4 + (i % 5)) + i * 61.7) % (VIEW_H + 30);
      const x = seedX + Math.sin(world.clock * 0.4 + i) * 8;
      const y = VIEW_H - drift;
      ctx.beginPath();
      ctx.arc(x, y, 1 + (i % 3) * 0.7, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // ---- the maze itself -----------------------------------------------------

  drawMaze(world, ui) {
    const ctx = this.ctx;
    const geo = mazeGeometry(world);
    const { maze } = world;
    const t = geo.tile;

    // Stone slab under the vault.
    ctx.fillStyle = 'rgba(4,12,20,0.65)';
    roundRect(ctx, geo.x - 8, geo.y - 8, geo.w + 16, geo.h + 16, 14);
    ctx.fill();
    ctx.strokeStyle = PALETTE.panelEdge;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Floors, dressed by state: lit / charted / uncharted sketch.
    for (let y = 0; y < maze.rows; y++) {
      for (let x = 0; x < maze.cols; x++) {
        const idx = cellIndex(maze, x, y);
        const state = cellState(world, idx);
        const px = geo.x + x * t;
        const py = geo.y + y * t;
        ctx.fillStyle = FLOOR_BY_STATE[state];
        ctx.fillRect(px, py, t + 0.5, t + 0.5);
        if ((x + y) % 2 === 0) {
          ctx.fillStyle = state === 2 ? 'rgba(255,255,255,0.045)' : 'rgba(255,255,255,0.02)';
          ctx.fillRect(px, py, t + 0.5, t + 0.5);
        }
        if (state > 0) this.drawCellDressing(world, x, y, px, py, t, state);
      }
    }

    this.drawTraps(world, geo);
    this.drawChalk(world, geo);
    this.drawRoute(world, geo);
    this.drawWalls(world, geo);
    this.drawStartMarker(world, geo);
    this.drawShards(world, geo);
    this.drawGate(world, geo);
    this.drawHover(world, geo, ui);
    this.drawPlayer(world, geo);
    this.drawLanternLight(world, geo);
  }

  /** Crystal clusters and standing water, only where the chart knows them. */
  drawCellDressing(world, x, y, px, py, t, state) {
    const ctx = this.ctx;
    const decor = world.decor[cellIndex(world.maze, x, y)];
    if (decor === 2) {
      // Standing water: a still teal pool with a slow shimmer line.
      ctx.fillStyle = state === 2 ? 'rgba(38,140,170,0.34)' : 'rgba(38,120,150,0.20)';
      roundRect(ctx, px + t * 0.14, py + t * 0.2, t * 0.72, t * 0.6, t * 0.24);
      ctx.fill();
      const shimmer = 0.5 + 0.5 * Math.sin(world.clock * 1.6 + x * 1.7 + y * 2.3);
      ctx.strokeStyle = `rgba(170,240,250,${0.10 + shimmer * 0.16})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(px + t * 0.26, py + t * 0.46);
      ctx.quadraticCurveTo(px + t * 0.5, py + t * (0.4 + shimmer * 0.1), px + t * 0.74, py + t * 0.46);
      ctx.stroke();
    } else if (decor === 1) {
      // Crystal cluster in a corner: three cyan spikes.
      const cx = px + t * 0.78;
      const cy = py + t * 0.8;
      const glow = state === 2 ? 0.9 : 0.55;
      ctx.fillStyle = `rgba(77,232,224,${glow})`;
      for (const [dx, h, lean] of [[-0.1, 0.34, -0.08], [0, 0.46, 0.02], [0.1, 0.28, 0.1]]) {
        ctx.beginPath();
        ctx.moveTo(cx + (dx - 0.07) * t, cy);
        ctx.lineTo(cx + (dx + lean) * t, cy - h * t);
        ctx.lineTo(cx + (dx + 0.07) * t, cy);
        ctx.closePath();
        ctx.fill();
      }
      ctx.fillStyle = `rgba(220,255,252,${glow * 0.8})`;
      ctx.beginPath();
      ctx.arc(cx, cy - t * 0.42, Math.max(1.2, t * 0.045), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  drawTraps(world, geo) {
    const ctx = this.ctx;
    const t = geo.tile;
    for (const trap of world.traps.values()) {
      const idx = cellIndex(world.maze, trap.x, trap.y);
      if (!world.explored[idx]) continue;
      const px = geo.x + trap.x * t;
      const py = geo.y + trap.y * t;
      const armed = trap.cooldown <= 0;
      ctx.fillStyle = armed ? 'rgba(120,52,44,0.55)' : 'rgba(90,60,52,0.4)';
      roundRect(ctx, px + t * 0.1, py + t * 0.1, t * 0.8, t * 0.8, t * 0.16);
      ctx.fill();
      // Crack lines radiating from the middle.
      ctx.strokeStyle = armed ? 'rgba(255,150,130,0.85)' : 'rgba(200,150,135,0.5)';
      ctx.lineWidth = Math.max(1.2, t * 0.05);
      const cx = px + t / 2;
      const cy = py + t / 2;
      for (const [dx, dy] of [[-0.34, -0.2], [0.3, -0.32], [0.36, 0.24], [-0.26, 0.34], [0.02, -0.38]]) {
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + dx * t * 0.55, cy + dy * t * 0.55);
        ctx.lineTo(cx + dx * t, cy + dy * t);
        ctx.stroke();
      }
      if (armed && world.visible[idx]) {
        text(ctx, 'CRACKED', cx, py + t * 0.94, {
          font: `700 ${Math.max(8, t * 0.3)}px ${FONT_DISPLAY}`,
          color: 'rgba(255,170,150,0.9)', align: 'center',
        });
      }
    }
  }

  drawChalk(world, geo) {
    const ctx = this.ctx;
    const t = geo.tile;
    ctx.strokeStyle = 'rgba(244,247,245,0.92)';
    ctx.lineWidth = Math.max(2, t * 0.09);
    ctx.lineCap = 'round';
    for (const idx of world.chalkMarks) {
      const x = idx % world.maze.cols;
      const y = Math.floor(idx / world.maze.cols);
      const cx = geo.x + (x + 0.5) * t;
      const cy = geo.y + (y + 0.5) * t;
      const r = t * 0.26;
      ctx.beginPath();
      ctx.moveTo(cx - r, cy - r);
      ctx.lineTo(cx + r, cy + r);
      ctx.moveTo(cx + r, cy - r);
      ctx.lineTo(cx - r, cy + r);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(244,247,245,0.35)';
      ctx.lineWidth = Math.max(1, t * 0.04);
      ctx.beginPath();
      ctx.arc(cx, cy, r * 1.45, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(244,247,245,0.92)';
      ctx.lineWidth = Math.max(2, t * 0.09);
    }
  }

  /** The click-to-move route: a dotted amber thread to the goal ring. */
  drawRoute(world, geo) {
    if (world.route.length === 0) return;
    const ctx = this.ctx;
    const p = world.player;
    ctx.strokeStyle = 'rgba(255,184,77,0.75)';
    ctx.lineWidth = 2.4;
    ctx.setLineDash([2, 7]);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(geo.x + p.x * geo.tile, geo.y + p.y * geo.tile);
    for (const wp of world.route) ctx.lineTo(geo.x + wp.x * geo.tile, geo.y + wp.y * geo.tile);
    ctx.stroke();
    ctx.setLineDash([]);
    const goal = world.route[world.route.length - 1];
    const gx = geo.x + goal.x * geo.tile;
    const gy = geo.y + goal.y * geo.tile;
    const pulse = 1 + 0.18 * Math.sin(world.clock * 6);
    ctx.strokeStyle = PALETTE.amber;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(gx, gy, geo.tile * 0.3 * pulse, 0, Math.PI * 2);
    ctx.stroke();
  }

  /**
   * Walls as thick stone strokes. A wall takes the brighter state of the two
   * cells it separates, so corridors you have charted read clearly and the
   * uncharted vault is a faint sketch — the maze is always visible, the
   * chart is what fills.
   */
  drawWalls(world, geo) {
    const ctx = this.ctx;
    const { maze } = world;
    const t = geo.tile;
    ctx.lineCap = 'round';
    const segmentsByState = [[], [], []];
    for (let y = 0; y < maze.rows; y++) {
      for (let x = 0; x < maze.cols; x++) {
        const idx = cellIndex(maze, x, y);
        const here = cellState(world, idx);
        const px = geo.x + x * t;
        const py = geo.y + y * t;
        if (hasWall(maze, x, y, WALL_N)) {
          const other = y > 0 ? cellState(world, cellIndex(maze, x, y - 1)) : 1;
          segmentsByState[Math.max(here, other)].push([px, py, px + t, py]);
        }
        if (hasWall(maze, x, y, WALL_W)) {
          const other = x > 0 ? cellState(world, cellIndex(maze, x - 1, y)) : 1;
          segmentsByState[Math.max(here, other)].push([px, py, px, py + t]);
        }
        if (x === maze.cols - 1 && hasWall(maze, x, y, WALL_E)) {
          segmentsByState[Math.max(here, 1)].push([px + t, py, px + t, py + t]);
        }
        if (y === maze.rows - 1 && hasWall(maze, x, y, WALL_S)) {
          segmentsByState[Math.max(here, 1)].push([px, py + t, px + t, py + t]);
        }
      }
    }
    for (let state = 0; state <= 2; state++) {
      if (segmentsByState[state].length === 0) continue;
      ctx.strokeStyle = WALL_BY_STATE[state];
      ctx.lineWidth = Math.max(3, t * 0.24);
      ctx.beginPath();
      for (const [x1, y1, x2, y2] of segmentsByState[state]) {
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
      }
      ctx.stroke();
      if (state === 2) {
        // A pale top edge where lantern light catches the stone.
        ctx.strokeStyle = 'rgba(140,220,235,0.35)';
        ctx.lineWidth = Math.max(1.2, t * 0.07);
        ctx.beginPath();
        for (const [x1, y1, x2, y2] of segmentsByState[state]) {
          ctx.moveTo(x1, y1 - t * 0.07);
          ctx.lineTo(x2, y2 - t * 0.07);
        }
        ctx.stroke();
      }
    }
  }

  drawStartMarker(world, geo) {
    const ctx = this.ctx;
    const cx = geo.x + (world.start.x + 0.5) * geo.tile;
    const cy = geo.y + (world.start.y + 0.5) * geo.tile;
    ctx.strokeStyle = 'rgba(157,184,196,0.65)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(cx, cy, geo.tile * 0.3, 0, Math.PI * 2);
    ctx.stroke();
    text(ctx, 'START', cx, cy - geo.tile * 0.42, {
      font: `700 ${Math.max(9, geo.tile * 0.32)}px ${FONT_DISPLAY}`,
      color: 'rgba(200,225,235,0.85)', align: 'center',
    });
  }

  drawShards(world, geo) {
    const ctx = this.ctx;
    const t = geo.tile;
    for (const shard of world.shards) {
      if (shard.taken) continue;
      const idx = cellIndex(world.maze, shard.x, shard.y);
      const charted = world.explored[idx] === 1;
      const cx = geo.x + (shard.x + 0.5) * t;
      const cy = geo.y + (shard.y + 0.5) * t + Math.sin(world.clock * 2.6 + shard.x) * t * 0.05;
      if (!charted) {
        // Uncharted shards are a rumour: a faint glint on the sketch.
        ctx.fillStyle = 'rgba(77,232,224,0.20)';
        diamond(ctx, cx, cy, t * 0.16);
        ctx.fill();
        continue;
      }
      const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, t * 0.95);
      glow.addColorStop(0, 'rgba(77,232,224,0.5)');
      glow.addColorStop(1, 'rgba(77,232,224,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(cx - t, cy - t, t * 2, t * 2);
      ctx.fillStyle = PALETTE.cyan;
      diamond(ctx, cx, cy, t * 0.34);
      ctx.fill();
      ctx.fillStyle = '#eafffd';
      diamond(ctx, cx, cy - t * 0.05, t * 0.17);
      ctx.fill();
      if (world.visible[idx]) {
        pillLabel(ctx, 'SUN SHARD', cx, cy - t * 0.78, {
          fontSize: Math.max(10, Math.min(13, t * 0.42)), color: '#b8fffa',
        });
      }
    }
  }

  /** The way out: a golden arch, a star, a label — findable at any size. */
  drawGate(world, geo) {
    const ctx = this.ctx;
    const t = geo.tile;
    const cx = geo.x + (world.gate.x + 0.5) * t;
    const cy = geo.y + (world.gate.y + 0.5) * t;
    const unlocked = world.gateUnlocked;
    const pulse = 0.75 + 0.25 * Math.sin(world.clock * (unlocked ? 5 : 2.2));

    const glowR = t * (unlocked ? 2.3 : 1.7);
    const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, glowR);
    glow.addColorStop(0, `rgba(255,210,62,${0.55 * pulse})`);
    glow.addColorStop(0.55, `rgba(255,170,40,${0.20 * pulse})`);
    glow.addColorStop(1, 'rgba(255,170,40,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(cx - glowR, cy - glowR, glowR * 2, glowR * 2);

    // Arch: two pillars and a lintel, gold when open, duller when sealed.
    const w = t * 0.86;
    const h = t * 0.92;
    ctx.fillStyle = unlocked ? PALETTE.gold : '#b98a2e';
    roundRect(ctx, cx - w / 2, cy - h / 2, w * 0.2, h, 3);
    ctx.fill();
    roundRect(ctx, cx + w / 2 - w * 0.2, cy - h / 2, w * 0.2, h, 3);
    ctx.fill();
    roundRect(ctx, cx - w / 2, cy - h / 2, w, h * 0.22, 3);
    ctx.fill();
    // The doorway itself: bright water-light when open, dark seal when not.
    ctx.fillStyle = unlocked ? 'rgba(255,244,190,0.95)' : 'rgba(30,26,14,0.92)';
    roundRect(ctx, cx - w * 0.28, cy - h * 0.26, w * 0.56, h * 0.74, 4);
    ctx.fill();
    if (!unlocked) {
      // Seal bars across the doorway.
      ctx.strokeStyle = 'rgba(255,210,62,0.75)';
      ctx.lineWidth = Math.max(1.6, t * 0.06);
      for (const frac of [-0.12, 0.08, 0.28]) {
        ctx.beginPath();
        ctx.moveTo(cx - w * 0.28, cy + h * frac);
        ctx.lineTo(cx + w * 0.28, cy + h * frac);
        ctx.stroke();
      }
    }
    // Star above the lintel.
    ctx.fillStyle = PALETTE.gold;
    star(ctx, cx, cy - h * 0.62, t * 0.3 * (0.9 + 0.15 * pulse), t * 0.13);
    ctx.fill();
    ctx.strokeStyle = 'rgba(120,70,0,0.6)';
    ctx.lineWidth = 1;
    ctx.stroke();

    const label = unlocked
      ? '★ TIDE GATE — OPEN'
      : `★ TIDE GATE — LOCKED ${world.shardsHeld}/${SHARDS_PER_DEPTH}`;
    pillLabel(ctx, label, cx, cy - h * 0.62 - t * 0.52, {
      fontSize: Math.max(11, Math.min(15, t * 0.5)),
      color: unlocked ? '#fff3c4' : '#ffd98a',
    });
  }

  drawHover(world, geo, ui) {
    if (!ui.mouse || !ui.mouse.inside || world.phase !== 'playing') return;
    const cell = cellAtPixel(world, ui.mouse.x, ui.mouse.y);
    if (!cell) return;
    const ctx = this.ctx;
    const charted = world.explored[cellIndex(world.maze, cell.x, cell.y)] === 1;
    ctx.strokeStyle = charted ? 'rgba(255,184,77,0.85)' : 'rgba(157,184,196,0.5)';
    ctx.lineWidth = 2;
    roundRect(ctx, geo.x + cell.x * geo.tile + 2, geo.y + cell.y * geo.tile + 2,
      geo.tile - 4, geo.tile - 4, 5);
    ctx.stroke();
  }

  /** The cartographer: hooded cloak, satchel, and the lantern that lights it all. */
  drawPlayer(world, geo) {
    const ctx = this.ctx;
    const p = world.player;
    const t = geo.tile;
    const cx = geo.x + p.x * t;
    const bob = p.moving ? Math.abs(Math.sin(world.clock * (p.sprinting ? 13 : 9))) * t * 0.05 : 0;
    const cy = geo.y + p.y * t - bob;
    const r = t * 0.42;
    // Amber ring so the cartographer is findable at a glance.
    ctx.strokeStyle = 'rgba(255,184,77,0.9)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(cx, geo.y + p.y * t, r * 1.28, 0, Math.PI * 2);
    ctx.stroke();

    // Shadow / wading ripple.
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.beginPath();
    ctx.ellipse(cx, geo.y + p.y * t + r * 0.85, r * 0.95, r * 0.36, 0, 0, Math.PI * 2);
    ctx.fill();
    if (p.wade > 0.15) {
      ctx.strokeStyle = `rgba(150,225,245,${0.5 * p.wade})`;
      ctx.lineWidth = 1.6;
      const ripple = 1 + 0.25 * Math.sin(world.clock * 7);
      ctx.beginPath();
      ctx.ellipse(cx, geo.y + p.y * t + r * 0.8, r * 1.35 * ripple, r * 0.5 * ripple, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Cloak.
    const cloak = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.4, r * 0.2, cx, cy, r * 1.25);
    cloak.addColorStop(0, '#2e8fa3');
    cloak.addColorStop(1, '#14505f');
    ctx.fillStyle = cloak;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(10,30,40,0.8)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    // Hood opening + face shadow, turned toward facing.
    const fx = Math.cos(p.facing);
    const fy = Math.sin(p.facing);
    ctx.fillStyle = '#0d2c38';
    ctx.beginPath();
    ctx.arc(cx + fx * r * 0.34, cy + fy * r * 0.34, r * 0.52, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f2c99a';
    ctx.beginPath();
    ctx.arc(cx + fx * r * 0.46, cy + fy * r * 0.46, r * 0.3, 0, Math.PI * 2);
    ctx.fill();
    // Amber scarf knot.
    ctx.fillStyle = PALETTE.amber;
    ctx.beginPath();
    ctx.arc(cx - fx * r * 0.55, cy - fy * r * 0.55, r * 0.22, 0, Math.PI * 2);
    ctx.fill();
    // Lantern, held ahead: the warm point the whole scene is lit from.
    const lx = cx + fx * r * 1.25;
    const ly = cy + fy * r * 1.25 + Math.sin(world.clock * 3.1) * 1.5;
    const lanternGlow = ctx.createRadialGradient(lx, ly, 0, lx, ly, t * 1.1);
    lanternGlow.addColorStop(0, 'rgba(255,200,110,0.85)');
    lanternGlow.addColorStop(1, 'rgba(255,170,60,0)');
    ctx.fillStyle = lanternGlow;
    ctx.fillRect(lx - t * 1.1, ly - t * 1.1, t * 2.2, t * 2.2);
    ctx.fillStyle = '#3a2a12';
    roundRect(ctx, lx - r * 0.26, ly - r * 0.34, r * 0.52, r * 0.68, 3);
    ctx.fill();
    ctx.fillStyle = '#ffd98a';
    roundRect(ctx, lx - r * 0.16, ly - r * 0.22, r * 0.32, r * 0.44, 2);
    ctx.fill();
  }

  /** Warm light pool + gentle darkness beyond the lantern's reach. */
  drawLanternLight(world, geo) {
    const ctx = this.ctx;
    const p = world.player;
    const cx = geo.x + p.x * geo.tile;
    const cy = geo.y + p.y * geo.tile;
    const radiusCells = world.flareT > 0 ? FLARE_RADIUS : SIGHT_RADIUS;
    const radius = radiusCells * geo.tile;
    const flicker = 1 + 0.02 * Math.sin(world.clock * 11) + 0.015 * Math.sin(world.clock * 23);
    ctx.save();
    ctx.beginPath();
    ctx.rect(geo.x - 8, geo.y - 8, geo.w + 16, geo.h + 16);
    ctx.clip();
    const warm = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius * flicker);
    warm.addColorStop(0, 'rgba(255,190,100,0.20)');
    warm.addColorStop(0.6, 'rgba(255,170,80,0.08)');
    warm.addColorStop(1, 'rgba(255,170,80,0)');
    ctx.fillStyle = warm;
    ctx.fillRect(geo.x - 8, geo.y - 8, geo.w + 16, geo.h + 16);
    const dark = ctx.createRadialGradient(cx, cy, radius * 0.55, cx, cy, radius * 2.1);
    dark.addColorStop(0, 'rgba(3,10,18,0)');
    dark.addColorStop(1, 'rgba(3,10,18,0.30)');
    ctx.fillStyle = dark;
    ctx.fillRect(geo.x - 8, geo.y - 8, geo.w + 16, geo.h + 16);
    ctx.restore();
  }

  drawParticles() {
    const ctx = this.ctx;
    for (const ring of this.rings) {
      const alpha = 1 - ring.t / ring.life;
      ctx.strokeStyle = ring.color;
      ctx.globalAlpha = alpha * 0.8;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, ring.r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    for (const p of this.particles) {
      ctx.globalAlpha = 1 - p.t / p.life;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // ---- top bar, instrument panel, chart -------------------------------------

  drawTopBar(world, ui) {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(8,24,38,0.92)';
    ctx.fillRect(0, 0, VIEW_W, TOP_BAR_H);
    ctx.fillStyle = PALETTE.panelEdge;
    ctx.fillRect(0, TOP_BAR_H - 2, VIEW_W, 2);
    text(ctx, "THE CARTOGRAPHER'S VAULT", 18, 40, {
      font: `800 27px ${FONT_DISPLAY}`, color: PALETTE.ink,
    });
    text(ctx, DEPTHS[world.depthIndex].name, 452, 40, {
      font: `600 19px ${FONT_DISPLAY}`, color: PALETTE.amberSoft,
    });
    const objective = world.gateUnlocked
      ? '★ The Tide Gate is open — go!'
      : `◆ ${world.shardsHeld}/${SHARDS_PER_DEPTH} Sun Shards  →  ★ Tide Gate`;
    text(ctx, objective, VIEW_W - 18, 27, {
      font: `700 17px ${FONT_DISPLAY}`,
      color: world.gateUnlocked ? PALETTE.gold : PALETTE.cyan,
      align: 'right',
    });
    text(ctx, `${ui.muted ? 'M unmute' : 'M mute'} · P pause · H help`, VIEW_W - 18, 50, {
      font: `500 13px ${FONT_BODY}`, color: PALETTE.inkFaint, align: 'right',
    });
  }

  panelBox(x, y, w, h) {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(12,29,46,0.94)';
    roundRect(ctx, x, y, w, h, 12);
    ctx.fill();
    ctx.strokeStyle = PALETTE.panelEdge;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  drawPanel(world, ui) {
    const ctx = this.ctx;
    const x = PANEL_X;
    const w = PANEL_W;
    const spec = DEPTHS[world.depthIndex];

    // TIME and STEPS: the timed, counted run, in type nobody can miss.
    const half = (w - 10) / 2;
    this.panelBox(x, 76, half, 92);
    this.panelBox(x + half + 10, 76, half, 92);
    text(ctx, 'TIME', x + 16, 102, {
      font: `700 15px ${FONT_DISPLAY}`, color: PALETTE.amber,
    });
    text(ctx, formatTime(world.time), x + 14, 150, {
      font: `700 42px ${FONT_NUM}`, color: PALETTE.ink,
    });
    text(ctx, 'STEPS', x + half + 26, 102, {
      font: `700 15px ${FONT_DISPLAY}`, color: PALETTE.amber,
    });
    text(ctx, String(world.steps), x + half + 24, 150, {
      font: `700 42px ${FONT_NUM}`, color: PALETTE.ink,
    });

    // Shards held and depth reached.
    this.panelBox(x, 178, half, 74);
    this.panelBox(x + half + 10, 178, half, 74);
    text(ctx, 'SUN SHARDS', x + 16, 202, {
      font: `700 14px ${FONT_DISPLAY}`, color: PALETTE.cyan,
    });
    for (let i = 0; i < SHARDS_PER_DEPTH; i++) {
      const cx = x + 34 + i * 44;
      const cy = 228;
      if (i < world.shardsHeld) {
        ctx.fillStyle = PALETTE.cyan;
        diamond(ctx, cx, cy, 15);
        ctx.fill();
        ctx.fillStyle = '#eafffd';
        diamond(ctx, cx, cy - 3, 7);
        ctx.fill();
      } else {
        ctx.strokeStyle = 'rgba(77,232,224,0.45)';
        ctx.lineWidth = 2;
        diamond(ctx, cx, cy, 15);
        ctx.stroke();
      }
    }
    text(ctx, `${world.shardsHeld}/${SHARDS_PER_DEPTH}`, x + half - 14, 237, {
      font: `700 24px ${FONT_NUM}`, color: PALETTE.ink, align: 'right',
    });
    text(ctx, 'DEPTH', x + half + 26, 202, {
      font: `700 14px ${FONT_DISPLAY}`, color: PALETTE.amber,
    });
    text(ctx, `${['I', 'II', 'III'][world.depthIndex]} / III`, x + half + 24, 238, {
      font: `700 30px ${FONT_DISPLAY}`, color: PALETTE.ink,
    });

    // Tide clock: the depth floods when this bar empties.
    this.panelBox(x, 262, w, 66);
    const tideShare = Math.max(0, world.tideLeft / spec.tideSeconds);
    const tideDanger = world.tideLeft < 30;
    text(ctx, 'TIDE', x + 16, 288, {
      font: `700 15px ${FONT_DISPLAY}`, color: tideDanger ? PALETTE.danger : PALETTE.cyan,
    });
    text(ctx, `${Math.ceil(world.tideLeft)}s to flood`, x + w - 16, 288, {
      font: `700 17px ${FONT_NUM}`,
      color: tideDanger ? PALETTE.danger : PALETTE.ink,
      align: 'right',
    });
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    roundRect(ctx, x + 16, 298, w - 32, 15, 7);
    ctx.fill();
    const tideGrad = ctx.createLinearGradient(x + 16, 0, x + w - 16, 0);
    tideGrad.addColorStop(0, tideDanger ? '#ff6b5e' : '#1899a8');
    tideGrad.addColorStop(1, tideDanger ? '#ffb84d' : '#4de8e0');
    ctx.fillStyle = tideGrad;
    if (tideShare > 0.01) {
      roundRect(ctx, x + 16, 298, (w - 32) * tideShare, 15, 7);
      ctx.fill();
    }

    // Stamina and supplies.
    this.panelBox(x, 338, w, 58);
    text(ctx, 'STAMINA', x + 16, 362, {
      font: `700 12px ${FONT_DISPLAY}`, color: PALETTE.inkDim,
    });
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    roundRect(ctx, x + 16, 370, 168, 11, 5);
    ctx.fill();
    ctx.fillStyle = world.player.exhausted ? PALETTE.danger : PALETTE.amber;
    const stamShare = world.player.stamina / 100;
    if (stamShare > 0.01) {
      roundRect(ctx, x + 16, 370, 168 * stamShare, 11, 5);
      ctx.fill();
    }
    text(ctx, `✕ chalk × ${world.chalkLeft}`, x + 200, 366, {
      font: `700 16px ${FONT_DISPLAY}`, color: PALETTE.chalk,
    });
    text(ctx, `✦ flare × ${world.flaresLeft}`, x + 200, 389, {
      font: `700 16px ${FONT_DISPLAY}`,
      color: world.flareT > 0 ? PALETTE.amber : PALETTE.amberSoft,
    });
    if (world.flareT > 0) {
      text(ctx, `(${world.flareT.toFixed(1)}s)`, x + w - 14, 389, {
        font: `600 13px ${FONT_NUM}`, color: PALETTE.amber, align: 'right',
      });
    }

    // The chart: corridors ink in as you walk them.
    const mapY = 406;
    const mapH = 238;
    this.panelBox(x, mapY, w, mapH + 34);
    text(ctx, 'MAP · fills as you explore', x + 16, mapY + 24, {
      font: `700 16px ${FONT_DISPLAY}`, color: PALETTE.amberSoft,
    });
    text(ctx, `${Math.round(exploredShare(world) * 100)}% charted`, x + w - 16, mapY + 24, {
      font: `700 15px ${FONT_NUM}`, color: PALETTE.cyan, align: 'right',
    });
    this.drawChart(world, x + 12, mapY + 34, w - 24, mapH - 12);

    // Legend, one line, symbols matching the world.
    text(ctx, '★ gate   ◆ shard   ● you   ✕ chalk   ▓ cracked', x + w / 2, 700, {
      font: `600 14.5px ${FONT_DISPLAY}`, color: PALETTE.inkDim, align: 'center',
    });
  }

  /** The filling map: charted corridors bright, the rest an empty sketch. */
  drawChart(world, boxX, boxY, boxW, boxH) {
    const ctx = this.ctx;
    const { maze } = world;
    const tile = Math.min(boxW / maze.cols, boxH / maze.rows);
    const w = maze.cols * tile;
    const h = maze.rows * tile;
    const ox = boxX + (boxW - w) / 2;
    const oy = boxY + (boxH - h) / 2;

    ctx.fillStyle = '#081826';
    roundRect(ctx, ox - 4, oy - 4, w + 8, h + 8, 8);
    ctx.fill();

    for (let y = 0; y < maze.rows; y++) {
      for (let x = 0; x < maze.cols; x++) {
        const idx = cellIndex(maze, x, y);
        if (world.explored[idx]) {
          ctx.fillStyle = world.visible[idx] ? '#3d9db5' : PALETTE.mapFloor;
          ctx.fillRect(ox + x * tile, oy + y * tile, tile + 0.5, tile + 0.5);
        } else {
          ctx.fillStyle = 'rgba(70,120,150,0.13)';
          ctx.fillRect(ox + x * tile + tile * 0.32, oy + y * tile + tile * 0.32, tile * 0.36, tile * 0.36);
        }
      }
    }
    // Charted walls inked over the corridors.
    ctx.strokeStyle = PALETTE.mapWall;
    ctx.lineWidth = Math.max(1.6, tile * 0.3);
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let y = 0; y < maze.rows; y++) {
      for (let x = 0; x < maze.cols; x++) {
        if (!world.explored[cellIndex(maze, x, y)]) continue;
        const px = ox + x * tile;
        const py = oy + y * tile;
        if (hasWall(maze, x, y, WALL_N)) { ctx.moveTo(px, py); ctx.lineTo(px + tile, py); }
        if (hasWall(maze, x, y, WALL_W)) { ctx.moveTo(px, py); ctx.lineTo(px, py + tile); }
        if (x === maze.cols - 1 && hasWall(maze, x, y, WALL_E)) { ctx.moveTo(px + tile, py); ctx.lineTo(px + tile, py + tile); }
        if (y === maze.rows - 1 && hasWall(maze, x, y, WALL_S)) { ctx.moveTo(px, py + tile); ctx.lineTo(px + tile, py + tile); }
      }
    }
    ctx.stroke();

    // Chalk marks, shards, start, gate, and you.
    ctx.strokeStyle = PALETTE.chalk;
    ctx.lineWidth = 1.8;
    for (const idx of world.chalkMarks) {
      const cx = ox + ((idx % maze.cols) + 0.5) * tile;
      const cy = oy + (Math.floor(idx / maze.cols) + 0.5) * tile;
      const r = tile * 0.3;
      ctx.beginPath();
      ctx.moveTo(cx - r, cy - r); ctx.lineTo(cx + r, cy + r);
      ctx.moveTo(cx + r, cy - r); ctx.lineTo(cx - r, cy + r);
      ctx.stroke();
    }
    for (const shard of world.shards) {
      if (shard.taken || !world.explored[cellIndex(maze, shard.x, shard.y)]) continue;
      ctx.fillStyle = PALETTE.cyan;
      diamond(ctx, ox + (shard.x + 0.5) * tile, oy + (shard.y + 0.5) * tile, Math.max(4, tile * 0.42));
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(200,225,235,0.8)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(ox + (world.start.x + 0.5) * tile, oy + (world.start.y + 0.5) * tile, Math.max(3.5, tile * 0.34), 0, Math.PI * 2);
    ctx.stroke();

    const gateX = ox + (world.gate.x + 0.5) * tile;
    const gateY = oy + (world.gate.y + 0.5) * tile;
    const gateGlow = ctx.createRadialGradient(gateX, gateY, 0, gateX, gateY, tile * 1.7);
    gateGlow.addColorStop(0, 'rgba(255,210,62,0.55)');
    gateGlow.addColorStop(1, 'rgba(255,210,62,0)');
    ctx.fillStyle = gateGlow;
    ctx.fillRect(gateX - tile * 1.7, gateY - tile * 1.7, tile * 3.4, tile * 3.4);
    ctx.fillStyle = PALETTE.gold;
    star(ctx, gateX, gateY, Math.max(7, tile * 0.62), Math.max(3, tile * 0.27));
    ctx.fill();

    const p = world.player;
    const youX = ox + p.x * tile;
    const youY = oy + p.y * tile;
    ctx.fillStyle = PALETTE.amber;
    ctx.beginPath();
    ctx.arc(youX, youY, Math.max(4.5, tile * 0.4), 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#fff6e0';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  drawBanner(world) {
    const ctx = this.ctx;
    const { banner } = world;
    const fadeIn = Math.min(1, banner.t / 0.25);
    const fadeOut = Math.min(1, (banner.ttl - banner.t) / 0.5);
    const alpha = Math.max(0, Math.min(fadeIn, fadeOut));
    const geo = mazeGeometry(world);
    const cx = geo.x + geo.w / 2;
    const cy = geo.y + geo.h * 0.2;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = `800 34px ${FONT_DISPLAY}`;
    const w = Math.max(ctx.measureText(banner.title).width, 420) + 64;
    ctx.fillStyle = 'rgba(6,20,32,0.88)';
    roundRect(ctx, cx - w / 2, cy - 52, w, 104, 16);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,184,77,0.65)';
    ctx.lineWidth = 2;
    ctx.stroke();
    text(ctx, banner.title, cx, cy - 6, {
      font: `800 34px ${FONT_DISPLAY}`, color: PALETTE.amberSoft, align: 'center',
    });
    text(ctx, banner.sub, cx, cy + 30, {
      font: `500 17px ${FONT_BODY}`, color: PALETTE.ink, align: 'center',
    });
    ctx.restore();
  }

  drawHint(world) {
    const ctx = this.ctx;
    const { hint } = world;
    const alpha = Math.max(0, Math.min(1, hint.t / 0.2, (hint.ttl - hint.t) / 0.5));
    const geo = mazeGeometry(world);
    ctx.save();
    ctx.globalAlpha = alpha;
    pillLabel(ctx, hint.text, geo.x + geo.w / 2, geo.y + geo.h - 22, {
      fontSize: 15, color: '#eaf6f8',
    });
    ctx.restore();
  }

  // ---- overlays: title, help, pause, victory --------------------------------

  dimWorld(alpha = 0.62) {
    const ctx = this.ctx;
    ctx.fillStyle = `rgba(3,10,18,${alpha})`;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  }

  overlayPanel(w, h) {
    const ctx = this.ctx;
    const x = (VIEW_W - w) / 2;
    const y = (VIEW_H - h) / 2;
    ctx.fillStyle = 'rgba(8,26,42,0.96)';
    roundRect(ctx, x, y, w, h, 20);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,184,77,0.55)';
    ctx.lineWidth = 2;
    ctx.stroke();
    return { x, y, w, h, cx: VIEW_W / 2 };
  }

  controlsGrid(cx, topY) {
    const ctx = this.ctx;
    const rows = [
      ['WASD / ←↑↓→', 'walk the corridors'],
      ['Click a corridor', 'walk the charted route there'],
      ['Shift', 'sprint (stamina)'],
      ['Space / F', 'flare: wide look, +5s on the clock'],
      ['C / right-click', 'chalk mark (mark dead ends)'],
      ['P pause · M mute · R restart · H help', ''],
    ];
    rows.forEach(([keys, what], i) => {
      const y = topY + i * 30;
      text(ctx, keys, cx - 18, y, {
        font: `700 17px ${FONT_DISPLAY}`, color: PALETTE.amberSoft, align: 'right',
      });
      text(ctx, what, cx + 18, y, {
        font: `500 17px ${FONT_BODY}`, color: PALETTE.ink,
      });
    });
    return topY + rows.length * 30;
  }

  drawTitle(world) {
    const ctx = this.ctx;
    this.dimWorld(0.55);
    const panel = this.overlayPanel(820, 566);
    const { cx } = panel;
    let y = panel.y + 74;
    text(ctx, "THE CARTOGRAPHER'S", cx, y, {
      font: `800 52px ${FONT_DISPLAY}`, color: PALETTE.ink, align: 'center',
    });
    y += 58;
    text(ctx, 'V A U L T', cx, y, {
      font: `800 52px ${FONT_DISPLAY}`, color: PALETTE.gold, align: 'center',
    });
    y += 42;
    text(ctx, 'Chart a flooded crystal vault before the tide seals it — three depths down.', cx, y, {
      font: `500 18px ${FONT_BODY}`, color: PALETTE.inkDim, align: 'center',
    });
    y += 46;
    // The whole game in one line of symbols.
    ctx.fillStyle = PALETTE.cyan;
    diamond(ctx, cx - 238, y - 7, 13);
    ctx.fill();
    text(ctx, '3 Sun Shards unlock', cx - 216, y, {
      font: `700 19px ${FONT_DISPLAY}`, color: PALETTE.ink,
    });
    ctx.fillStyle = PALETTE.gold;
    star(ctx, cx + 52, y - 7, 15, 6.5);
    ctx.fill();
    text(ctx, 'the Tide Gate — beat the tide clock', cx + 76, y, {
      font: `700 19px ${FONT_DISPLAY}`, color: PALETTE.ink,
    });
    y += 40;
    y = this.controlsGrid(cx, y);
    y += 26;
    const pulse = 0.72 + 0.28 * Math.sin(world.clock * 3.4);
    ctx.save();
    ctx.globalAlpha = pulse;
    text(ctx, '▶  Click or press Enter to descend', cx, y, {
      font: `800 24px ${FONT_DISPLAY}`, color: PALETTE.amber, align: 'center',
    });
    ctx.restore();
  }

  drawHelp(world) {
    const ctx = this.ctx;
    this.dimWorld(0.66);
    const panel = this.overlayPanel(860, 600);
    const { cx } = panel;
    let y = panel.y + 62;
    text(ctx, 'HOW TO CHART THE VAULT', cx, y, {
      font: `800 34px ${FONT_DISPLAY}`, color: PALETTE.amberSoft, align: 'center',
    });
    y += 44;
    const lines = [
      'Each depth hides 3 Sun Shards ◆. The golden Tide Gate ★ stays sealed until all three are yours.',
      'Your lantern lights nearby corridors; the MAP inks in everything you have seen. Click any',
      'charted corridor and you will walk the route your chart knows.',
      'A flare ✦ shows a wide sweep of vault but adds 5 seconds to your clock. Chalk ✕ marks the',
      'dead ends you never want to pay for twice. Cracked floors slow you and cost 3 seconds.',
      'When the TIDE bar empties the depth floods: you are washed back to its start (+20s),',
      'shards scatter — but your chart survives. Finish all three depths for a rating.',
    ];
    for (const line of lines) {
      text(ctx, line, cx, y, {
        font: `500 17px ${FONT_BODY}`, color: PALETTE.ink, align: 'center',
      });
      y += 27;
    }
    y += 18;
    y = this.controlsGrid(cx, y);
    y += 24;
    text(ctx, 'Press H or Enter to return', cx, y, {
      font: `700 19px ${FONT_DISPLAY}`, color: PALETTE.amber, align: 'center',
    });
  }

  drawPaused(world) {
    const ctx = this.ctx;
    this.dimWorld(0.6);
    const panel = this.overlayPanel(460, 230);
    text(ctx, 'PAUSED', panel.cx, panel.y + 92, {
      font: `800 44px ${FONT_DISPLAY}`, color: PALETTE.ink, align: 'center',
    });
    text(ctx, 'The tide waits for no one — except now.', panel.cx, panel.y + 132, {
      font: `500 17px ${FONT_BODY}`, color: PALETTE.inkDim, align: 'center',
    });
    text(ctx, 'P or Enter to resume · R to restart', panel.cx, panel.y + 176, {
      font: `700 17px ${FONT_DISPLAY}`, color: PALETTE.amber, align: 'center',
    });
  }

  drawVictory(world) {
    const ctx = this.ctx;
    this.dimWorld(0.5);
    const panel = this.overlayPanel(780, 606);
    const { cx } = panel;
    const rating = rateRun(world);
    let y = panel.y + 66;
    text(ctx, '★ THE CHART IS COMPLETE ★', cx, y, {
      font: `800 38px ${FONT_DISPLAY}`, color: PALETTE.gold, align: 'center',
    });
    y += 36;
    text(ctx, 'Three depths charted, nine shards carried out, one tide beaten.', cx, y, {
      font: `500 17px ${FONT_BODY}`, color: PALETTE.inkDim, align: 'center',
    });

    // Rating medallion.
    y += 76;
    const medallion = ctx.createRadialGradient(cx - 18, y - 22, 8, cx, y, 62);
    medallion.addColorStop(0, '#ffe98a');
    medallion.addColorStop(1, '#c98a12');
    ctx.fillStyle = medallion;
    ctx.beginPath();
    ctx.arc(cx, y, 56, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,240,190,0.8)';
    ctx.lineWidth = 3;
    ctx.stroke();
    text(ctx, rating.grade, cx, y + 4, {
      font: `800 62px ${FONT_DISPLAY}`, color: '#4a2f00', align: 'center', baseline: 'middle',
    });
    y += 80;
    text(ctx, rating.note, cx, y, {
      font: `italic 600 18px ${FONT_BODY}`, color: PALETTE.amberSoft, align: 'center',
    });

    // Totals: the timed, counted run, final.
    y += 44;
    const totals = [
      ['TOTAL TIME', formatTime(world.time)],
      ['TOTAL STEPS', String(world.steps)],
      ['SHARDS', `${SHARDS_PER_DEPTH * DEPTHS.length} / ${SHARDS_PER_DEPTH * DEPTHS.length}`],
    ];
    totals.forEach(([label, value], i) => {
      const tx = cx - 240 + i * 240;
      text(ctx, label, tx, y, {
        font: `700 14px ${FONT_DISPLAY}`, color: PALETTE.amber, align: 'center',
      });
      text(ctx, value, tx, y + 40, {
        font: `700 36px ${FONT_NUM}`, color: PALETTE.ink, align: 'center',
      });
    });

    // Per-depth splits.
    y += 76;
    text(ctx, 'SPLITS', cx - 300, y, {
      font: `700 14px ${FONT_DISPLAY}`, color: PALETTE.inkFaint,
    });
    text(ctx, 'time', cx + 40, y, {
      font: `700 14px ${FONT_DISPLAY}`, color: PALETTE.inkFaint, align: 'center',
    });
    text(ctx, 'steps', cx + 150, y, {
      font: `700 14px ${FONT_DISPLAY}`, color: PALETTE.inkFaint, align: 'center',
    });
    text(ctx, 'charted', cx + 260, y, {
      font: `700 14px ${FONT_DISPLAY}`, color: PALETTE.inkFaint, align: 'center',
    });
    world.splits.forEach((split, i) => {
      const sy = y + 30 + i * 30;
      text(ctx, split.depth, cx - 300, sy, {
        font: `700 17px ${FONT_DISPLAY}`, color: PALETTE.ink,
      });
      text(ctx, formatTime(split.seconds), cx + 40, sy, {
        font: `600 17px ${FONT_NUM}`, color: PALETTE.ink, align: 'center',
      });
      text(ctx, String(split.steps), cx + 150, sy, {
        font: `600 17px ${FONT_NUM}`, color: PALETTE.ink, align: 'center',
      });
      text(ctx, `${split.charted}%`, cx + 260, sy, {
        font: `600 17px ${FONT_NUM}`, color: PALETTE.cyan, align: 'center',
      });
    });

    y += 30 + world.splits.length * 30 + 26;
    const s = world.stats;
    text(
      ctx,
      `flares ${s.flaresUsed} · chalk marks ${s.chalksUsed} · cracked floors ${s.trapsHit} · tide resets ${s.tideResets}`,
      cx, y,
      { font: `500 15px ${FONT_BODY}`, color: PALETTE.inkDim, align: 'center' },
    );
    y += 40;
    const pulse = 0.72 + 0.28 * Math.sin(world.clock * 3.4);
    ctx.save();
    ctx.globalAlpha = pulse;
    text(ctx, '▶  Click or press Enter to chart it again', cx, y, {
      font: `800 21px ${FONT_DISPLAY}`, color: PALETTE.amber, align: 'center',
    });
    ctx.restore();
  }
}
