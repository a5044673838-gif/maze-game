// config.js — every tunable number and colour for The Cartographer's Vault,
// gathered in one place so the rest of the game reads as rules, not magic values.

// The canvas is authored at a fixed 1280x720 and letterboxed by CSS, so the
// layout below is exact on any desktop window.
export const VIEW_W = 1280;
export const VIEW_H = 720;

// Screen regions: a slim title bar across the top, the maze on the left,
// and the instrument panel (clock, steps, map) on the right.
export const TOP_BAR_H = 64;
export const MAZE_X = 14;
export const MAZE_Y = TOP_BAR_H + 12;
export const MAZE_W = 852;
export const MAZE_H = VIEW_H - MAZE_Y - 14;
export const PANEL_X = 884;
export const PANEL_W = VIEW_W - PANEL_X - 14;

// Three depths, each a bigger vault with more loops braided in, more cracked
// floor, and a tide that gives you less slack per corridor.
export const DEPTHS = [
  {
    name: 'Depth I — The Shallows',
    short: 'DEPTH I',
    cols: 21, rows: 15,
    braid: 0.16,          // share of dead ends knocked through into loops
    traps: 5,
    tideSeconds: 170,
    chalk: 8,
    flares: 3,
  },
  {
    name: 'Depth II — The Sunken Gallery',
    short: 'DEPTH II',
    cols: 27, rows: 19,
    braid: 0.22,
    traps: 9,
    tideSeconds: 205,
    chalk: 10,
    flares: 3,
  },
  {
    name: 'Depth III — The Drowned Heart',
    short: 'DEPTH III',
    cols: 33, rows: 23,
    braid: 0.28,
    traps: 14,
    tideSeconds: 240,
    chalk: 12,
    flares: 4,
  },
];

export const SHARDS_PER_DEPTH = 3;

// Movement, in maze cells per second. Walking is brisk; sprinting is a real
// decision because the stamina bar is short.
export const WALK_SPEED = 4.6;
export const SPRINT_SPEED = 7.4;
export const PLAYER_RADIUS = 0.30;       // in cells
export const STAMINA_MAX = 100;
export const STAMINA_DRAIN = 34;         // per second while sprinting
export const STAMINA_REGEN = 22;         // per second while not
export const STAMINA_MIN_SPRINT = 12;    // must recover to this to sprint again

// One "step" on the counter is this many cells travelled, so the step count
// tracks distance honestly whether you tap keys or click a route.
export const CELLS_PER_STEP = 0.62;

// Sight: cells within SIGHT_RADIUS of the cartographer are fully lit,
// explored cells stay readable but dim, unexplored stone is barely a sketch.
export const SIGHT_RADIUS = 3.4;
export const FLARE_RADIUS = 8.5;
export const FLARE_SECONDS = 4.5;
export const FLARE_TIME_COST = 5;        // seconds added to the run clock

// Cracked floor: crossing it is slow and the splash costs clock time.
export const TRAP_SLOW_FACTOR = 0.45;
export const TRAP_TIME_COST = 3;
export const TRAP_COOLDOWN = 2.5;        // per trap cell, seconds

// When the tide clock runs out the depth floods and resets; the run clock
// keeps everything you spent plus this penalty.
export const TIDE_RESET_PENALTY = 20;

// Rating thresholds on total run seconds (all three depths).
export const RATING_BANDS = [
  { grade: 'S', maxSeconds: 210, note: 'The vault never knew you were there.' },
  { grade: 'A', maxSeconds: 300, note: 'A clean chart, inked before the tide.' },
  { grade: 'B', maxSeconds: 420, note: 'Wet boots, complete map.' },
  { grade: 'C', maxSeconds: Infinity, note: 'You escaped. The chart is… impressionistic.' },
];

// Palette: deep teal-indigostone, amber lantern light, cyan crystal,
// and a golden Tide Gate that must be findable at a glance.
export const PALETTE = {
  abyss: '#07131f',          // page / unexplored dark
  panel: '#0c1d2e',
  panelEdge: '#1d3a52',
  ink: '#e8f1f2',            // main text
  inkDim: '#9db8c4',
  inkFaint: '#5f7f8f',
  amber: '#ffb84d',          // lantern / clock accents
  amberSoft: '#ffd9a0',
  cyan: '#4de8e0',           // crystal / shards
  cyanDeep: '#1899a8',
  gold: '#ffd23e',           // the Tide Gate
  goldDeep: '#c98a12',
  danger: '#ff6b5e',         // tide warnings, cracked floor
  chalk: '#f4f7f5',
  floorLit: '#23586f',
  floorSeen: '#1a4557',
  floorDark: '#0d2434',
  wallLit: '#4490ab',
  wallSeen: '#2f7089',
  wallDark: '#183c52',
  wallTop: '#57a7bd',
  mapFloor: '#2b7d94',
  mapWall: '#0e2434',
};

export const FONT_DISPLAY = '"Trebuchet MS", "Segoe UI", Verdana, sans-serif';
export const FONT_BODY = '"Segoe UI", "Trebuchet MS", Verdana, sans-serif';
export const FONT_NUM = '"Consolas", "SF Mono", "DejaVu Sans Mono", monospace';
