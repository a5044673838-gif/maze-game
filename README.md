# maze-game

[![best-maze-game-20261212-1200](https://make.fun/badge/best-maze-game-20261212-1200.svg)](https://make.fun/bounty/best-maze-game-20261212-1200)
[![rank](https://make.fun/badge/best-maze-game-20261212-1200/a5044673838-gif/maze-game/rank.svg)](https://make.fun/bounty/best-maze-game-20261212-1200)
[![reward](https://make.fun/badge/best-maze-game-20261212-1200/a5044673838-gif/maze-game/reward.svg)](https://make.fun/bounty/best-maze-game-20261212-1200)

**The Cartographer's Vault** — a maze game about charting a flooded crystal
vault before the tide seals it. You are the tide-cartographer: lantern in
hand, chalk in pocket, three depths of drowned stone below you. Each depth
hides three Sun Shards; the golden Tide Gate stays sealed until all three
are yours, and the tide clock is always running. Your lantern lights the
corridors around you and the chart on the right inks in everything you have
seen — the map literally fills as you explore. Every run is timed and
step-counted, wrong turns cost clock, and finishing all three depths earns
a rating from S to C with per-depth splits.

Depths grow and braid into loops as you descend, so route choice matters
more than backtracking. Tools change the route: a flare buys a wide look at
the vault for +5 seconds, chalk marks the dead ends you refuse to pay for
twice, sprinting spends stamina, and cracked floors slow you and splash
+3 seconds onto the clock. When the tide bar empties, the depth floods and
washes you back to its start (+20s, shards scattered) — but your chart
survives, because a cartographer never un-knows a corridor.

## How to play

- **WASD / arrow keys** — walk the corridors (smooth movement, wall sliding)
- **Mouse click** — click any charted corridor and walk the route your chart knows; click your own boots to chalk
- **Right-click** — chalk mark on that stone (limited supply, lift to refund)
- **Shift** — sprint, draining stamina
- **Space / F** — fire a flare: a wide look at the vault, +5s on the clock
- **C** — chalk mark at your feet
- **P** pause · **M** mute · **R** restart run · **H** help

Collect 3 Sun Shards ◆ per depth to open the Tide Gate ★, then reach the
gate before the tide floods the depth. Three depths, nine shards, one
rating. Add `?seed=N` to the address to replay or share an exact vault.

All art is drawn with Canvas 2D and every sound is synthesised with
WebAudio — no image or audio files, no network requests, no libraries.

## Run it

Serve the static game and open it in a desktop browser:

```sh
node serve.ts
# then open http://localhost:8080/
```

Any static file server pointed at `game/` works just as well; the game is
plain files with no build step. Screenshot scenes are reproducible at
`?shot=cover|start|deep|victory&seed=7` — an autopilot walks real routes
through the seeded maze to reach each scene.

The hand-in program copies `game/` and `screenshots/` to `/output` (or
`MAKEFUN_OUTPUT_DIR`) and writes `dossier.json`:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Layout

- `main.ts` — hand-in program (Node 22, standard library only)
- `serve.ts` — tiny static server for local play on port 8080
- `vendor/makefun-game.ts` — the kit's dossier library, copied unchanged
- `game/index.html` — the page; everything it loads lives under `game/`
- `game/src/config.js` — depths, tuning, palette
- `game/src/random.js` — seeded PRNG (every vault is reproducible)
- `game/src/maze-gen.js` — maze growing, braiding, objective placement, pathfinding
- `game/src/world.js` — run state and every rule: movement, sight, shards, gate, tide, rating
- `game/src/render.js` — maze, lantern light, HUD, the filling chart, overlays
- `game/src/input.js` — keyboard and mouse intentions
- `game/src/audio.js` — WebAudio synthesis: footsteps, drips, shard chimes, gate bell
- `game/src/shots.js` — deterministic screenshot scenes played by an autopilot
- `game/src/main.js` — boot, fixed-step loop, event wiring
- `screenshots/` — four real renders of the game (first by name is the cover)
- `shots.json` — the scene query behind each screenshot
