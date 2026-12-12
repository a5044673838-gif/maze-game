// main.js — boot and the heartbeat. Wires input, world, renderer and audio
// together, runs the simulation on a fixed step so movement and the clock
// behave identically on any refresh rate, and turns world events into
// sound and particles. Screenshot scenes (?shot=…) freeze the world after
// the autopilot has played them, so captures are exact.

import { newRun, startRun, updateWorld, useFlare, toggleChalk, setRoute, playerCell } from './world.js';
import { Renderer, cellAtPixel } from './render.js';
import { Input } from './input.js';
import { VaultAudio } from './audio.js';
import { applyShotScene } from './shots.js';

const canvas = document.getElementById('game');
const statusLine = document.getElementById('status');

const params = new URLSearchParams(window.location.search);
const seed = params.get('seed') ?? String(Date.now() % 100000000);
const world = newRun(seed);
const renderer = new Renderer(canvas);
const audio = new VaultAudio();

const shotScene = applyShotScene(world, window.location.search);
if (shotScene) {
  // One exact frame, redrawn: the capture must show the scene as played.
  renderer.draw(world, { mouse: null, muted: true });
  window.__shotReady = shotScene;
}

function announce(text) {
  if (statusLine) statusLine.textContent = text;
}

function handleAction(action) {
  switch (action) {
    case 'flare':
      if (world.phase === 'playing') useFlare(world);
      break;
    case 'chalk':
      if (world.phase === 'playing') toggleChalk(world);
      break;
    case 'pause':
      if (world.phase === 'playing') { world.phase = 'paused'; announce('Paused.'); }
      else if (world.phase === 'paused') { world.phase = 'playing'; announce('Resumed.'); }
      else if (world.phase === 'help') world.phase = world.helpReturn;
      break;
    case 'mute':
      audio.setMuted(!audio.muted);
      announce(audio.muted ? 'Sound off.' : 'Sound on.');
      break;
    case 'restart':
      if (world.phase !== 'title') {
        startRun(world);
        announce('A new run begins at Depth I.');
      }
      break;
    case 'help':
      if (world.phase === 'help') {
        world.phase = world.helpReturn;
      } else if (world.phase === 'playing' || world.phase === 'title' || world.phase === 'paused') {
        world.helpReturn = world.phase === 'paused' ? 'playing' : world.phase;
        world.phase = 'help';
      }
      break;
    case 'confirm':
      if (world.phase === 'title' || world.phase === 'victory') {
        startRun(world);
        announce('Depth I. Find three Sun Shards, then reach the Tide Gate.');
      } else if (world.phase === 'paused') {
        world.phase = 'playing';
      } else if (world.phase === 'help') {
        world.phase = world.helpReturn;
      }
      break;
    default:
      break;
  }
}

function handleClick(x, y, button) {
  if (world.phase === 'title' || world.phase === 'victory') {
    startRun(world);
    announce('Depth I. Find three Sun Shards, then reach the Tide Gate.');
    return;
  }
  if (world.phase === 'help') { world.phase = world.helpReturn; return; }
  if (world.phase === 'paused') { world.phase = 'playing'; return; }
  if (world.phase !== 'playing') return;
  const cell = cellAtPixel(world, x, y);
  if (!cell) return;
  if (button === 2) {
    toggleChalk(world, cell.x, cell.y);      // right-click chalks that stone
    return;
  }
  const here = playerCell(world);
  if (cell.x === here.x && cell.y === here.y) {
    toggleChalk(world);                      // clicking your own boots chalks
    return;
  }
  setRoute(world, cell.x, cell.y);           // otherwise: walk the chart there
}

const input = new Input(canvas, {
  onAction: handleAction,
  onClick: handleClick,
  onAnyGesture: () => audio.unlock(),
});

/** World events become sound, particles, and screen-reader announcements. */
function drainEvents() {
  for (const event of world.events) {
    renderer.handleEvent(event, world);
    switch (event.type) {
      case 'step': audio.footstep(event.sprinting, event.wading); break;
      case 'shard':
        audio.shard(event.held);
        announce(`Sun Shard ${event.held} of 3.`);
        break;
      case 'unlock': audio.unlock(); announce('The Tide Gate is open.'); break;
      case 'locked': audio.locked(); announce('The Tide Gate is sealed.'); break;
      case 'trap': audio.trap(); announce('Cracked floor. Three seconds lost.'); break;
      case 'flare': audio.flare(); announce('Flare lit.'); break;
      case 'chalk': audio.chalk(); break;
      case 'chalk-lift': audio.chalk(); break;
      case 'route': audio.routeSet(); break;
      case 'exhausted': audio.exhausted(); break;
      case 'tide-reset':
        audio.tideReset();
        announce('The tide took the vault. Washed back to the start; your chart survives.');
        break;
      case 'depth-clear': audio.depthClear(); break;
      case 'victory':
        audio.victory();
        announce('The chart is complete. You escaped the vault.');
        break;
      default: break;
    }
  }
  world.events.length = 0;
}

// Fixed-step simulation: 60 steps a second of game time, however the
// display refreshes, with a clamp so a backgrounded tab cannot teleport.
const STEP = 1 / 60;
let accumulator = 0;
let lastTimestamp = performance.now();

function frame(now) {
  requestAnimationFrame(frame);
  if (shotScene) {
    renderer.draw(world, { mouse: null, muted: true });
    return;
  }
  let frameSeconds = (now - lastTimestamp) / 1000;
  lastTimestamp = now;
  frameSeconds = Math.min(frameSeconds, 0.25);
  accumulator += frameSeconds;
  const intention = input.poll();
  while (accumulator >= STEP) {
    updateWorld(world, STEP, intention);
    accumulator -= STEP;
  }
  drainEvents();
  audio.ambient(frameSeconds);
  renderer.draw(world, { mouse: input.mouse, muted: audio.muted });
}

requestAnimationFrame(frame);
announce("The Cartographer's Vault. Press Enter or click to descend.");
