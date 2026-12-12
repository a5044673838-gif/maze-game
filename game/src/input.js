// input.js — keyboard and mouse, translated into intentions. Held keys are
// polled once per simulation step (smooth diagonals, no key-repeat jitter);
// discrete actions (flare, chalk, pause…) fire as callbacks the moment they
// happen. Mouse clicks arrive in canvas coordinates; main.js decides what a
// click on a given cell means.

const KEY_DIRECTIONS = {
  KeyW: [0, -1], ArrowUp: [0, -1],
  KeyS: [0, 1], ArrowDown: [0, 1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0],
  KeyD: [1, 0], ArrowRight: [1, 0],
};

export class Input {
  /**
   * handlers: { onAction(name), onClick(x, y, button), onAnyGesture() }
   * Action names: start, flare, chalk, pause, mute, restart, help, confirm.
   */
  constructor(canvas, handlers) {
    this.canvas = canvas;
    this.handlers = handlers;
    this.held = new Set();
    this.mouse = { x: 0, y: 0, inside: false };
    this.attach();
  }

  attach() {
    window.addEventListener('keydown', (event) => {
      if (event.repeat) {
        if (KEY_DIRECTIONS[event.code]) event.preventDefault();
        return;
      }
      this.handlers.onAnyGesture();
      const code = event.code;
      if (KEY_DIRECTIONS[code] || code === 'Space') event.preventDefault();
      this.held.add(code);
      switch (code) {
        case 'Space':
        case 'KeyF':
          this.handlers.onAction('flare');
          break;
        case 'KeyC':
          this.handlers.onAction('chalk');
          break;
        case 'KeyP':
        case 'Escape':
          this.handlers.onAction('pause');
          break;
        case 'KeyM':
          this.handlers.onAction('mute');
          break;
        case 'KeyR':
          this.handlers.onAction('restart');
          break;
        case 'KeyH':
          this.handlers.onAction('help');
          break;
        case 'Enter':
          this.handlers.onAction('confirm');
          break;
        default:
          break;
      }
    });
    window.addEventListener('keyup', (event) => {
      this.held.delete(event.code);
    });
    window.addEventListener('blur', () => {
      this.held.clear();
    });

    this.canvas.addEventListener('pointermove', (event) => {
      const pos = this.toCanvas(event);
      this.mouse.x = pos.x;
      this.mouse.y = pos.y;
      this.mouse.inside = true;
    });
    this.canvas.addEventListener('pointerleave', () => {
      this.mouse.inside = false;
    });
    this.canvas.addEventListener('pointerdown', (event) => {
      this.handlers.onAnyGesture();
      const pos = this.toCanvas(event);
      this.handlers.onClick(pos.x, pos.y, event.button);
    });
    // Right-click is chalk; never show the browser menu over the vault.
    this.canvas.addEventListener('contextmenu', (event) => event.preventDefault());
  }

  /** Client pixels -> authored 1280x720 canvas coordinates. */
  toCanvas(event) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * this.canvas.width,
      y: ((event.clientY - rect.top) / rect.height) * this.canvas.height,
    };
  }

  /** Current movement intention for one simulation step. */
  poll() {
    let mx = 0;
    let my = 0;
    for (const code of this.held) {
      const dir = KEY_DIRECTIONS[code];
      if (dir) { mx += dir[0]; my += dir[1]; }
    }
    const sprint = this.held.has('ShiftLeft') || this.held.has('ShiftRight');
    return { mx, my, sprint };
  }
}
