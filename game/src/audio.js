// audio.js — every sound is synthesised with WebAudio: no files, no network.
// A soft stone-and-water palette: filtered-noise footsteps, drips in the
// dark, a crystal chime for shards, a deep bell for the Tide Gate, and a
// small fanfare when the chart is complete. The context is created lazily
// on the first user gesture, as browsers require.

export class VaultAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.dripTimer = 2.5;
    this.noiseBuffer = null;
  }

  /** Create/resume the context. Call from any key or click handler. */
  unlock() {
    if (!this.ctx) {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.55;
      // A gentle feedback delay gives the vault its stone echo.
      this.echo = this.ctx.createDelay(1);
      this.echo.delayTime.value = 0.16;
      const echoGain = this.ctx.createGain();
      echoGain.gain.value = 0.22;
      const echoFilter = this.ctx.createBiquadFilter();
      echoFilter.type = 'lowpass';
      echoFilter.frequency.value = 1800;
      this.master.connect(this.ctx.destination);
      this.master.connect(this.echo);
      this.echo.connect(echoFilter);
      echoFilter.connect(echoGain);
      echoGain.connect(this.master);
      this.noiseBuffer = this.makeNoiseBuffer();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(muted ? 0 : 0.55, this.ctx.currentTime, 0.03);
    }
  }

  makeNoiseBuffer() {
    const length = this.ctx.sampleRate * 1.2;
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i++) {
      // Pinkish noise: white noise through a one-pole lowpass.
      const white = Math.random() * 2 - 1;
      last = last * 0.72 + white * 0.28;
      data[i] = last * 1.8;
    }
    return buffer;
  }

  /** One oscillator note with an exponential decay envelope. */
  tone({ freq, freqEnd = null, type = 'sine', gain = 0.2, attack = 0.005, decay = 0.4, delay = 0 }) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (freqEnd) osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + decay);
    env.gain.setValueAtTime(0, t0);
    env.gain.linearRampToValueAtTime(gain, t0 + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
    osc.connect(env);
    env.connect(this.master);
    osc.start(t0);
    osc.stop(t0 + attack + decay + 0.05);
  }

  /** One burst of filtered noise: footsteps, splashes, chalk, stone. */
  noise({ gain = 0.15, decay = 0.12, filterFreq = 900, filterType = 'lowpass', delay = 0, sweepTo = null }) {
    if (!this.ctx || this.muted || !this.noiseBuffer) return;
    const t0 = this.ctx.currentTime + delay;
    const source = this.ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    source.loop = true;
    source.playbackRate.value = 0.85 + Math.random() * 0.3;
    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(filterFreq, t0);
    if (sweepTo) filter.frequency.exponentialRampToValueAtTime(sweepTo, t0 + decay);
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(gain, t0);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + decay);
    source.connect(filter);
    filter.connect(env);
    env.connect(this.master);
    source.start(t0, Math.random() * 0.8);
    source.stop(t0 + decay + 0.05);
  }

  // ---- the game's voices ---------------------------------------------------

  footstep(sprinting, wading) {
    if (wading) {
      this.noise({ gain: 0.10, decay: 0.22, filterFreq: 1400, sweepTo: 500 });
    } else {
      this.noise({
        gain: sprinting ? 0.075 : 0.05,
        decay: 0.09,
        filterFreq: sprinting ? 1100 : 800,
      });
    }
  }

  drip() {
    const base = 900 + Math.random() * 700;
    this.tone({ freq: base, freqEnd: base * 0.42, gain: 0.045, decay: 0.16 });
  }

  /** Ambient drips on a loose timer; call once per frame with dt. */
  ambient(dt) {
    if (!this.ctx || this.muted) return;
    this.dripTimer -= dt;
    if (this.dripTimer <= 0) {
      this.dripTimer = 1.6 + Math.random() * 4.5;
      this.drip();
    }
  }

  shard(held) {
    // A rising crystal arpeggio; the third shard lands on the octave.
    const roots = [880, 1046.5, 1318.5];
    const root = roots[Math.min(held - 1, 2)] || 880;
    this.tone({ freq: root, type: 'triangle', gain: 0.16, decay: 0.5 });
    this.tone({ freq: root * 1.5, type: 'sine', gain: 0.10, decay: 0.6, delay: 0.07 });
    this.tone({ freq: root * 2, type: 'sine', gain: 0.07, decay: 0.8, delay: 0.14 });
  }

  unlock() {
    // The gate bell: low fundamental, bright partials, long stone decay.
    this.tone({ freq: 196, type: 'sine', gain: 0.30, decay: 2.2 });
    this.tone({ freq: 392, type: 'sine', gain: 0.16, decay: 1.8, delay: 0.02 });
    this.tone({ freq: 587, type: 'triangle', gain: 0.08, decay: 1.2, delay: 0.04 });
    this.noise({ gain: 0.05, decay: 0.9, filterFreq: 500, sweepTo: 160 });
  }

  locked() {
    this.tone({ freq: 110, type: 'square', gain: 0.05, decay: 0.18 });
    this.noise({ gain: 0.08, decay: 0.15, filterFreq: 420 });
  }

  trap() {
    this.noise({ gain: 0.22, decay: 0.4, filterFreq: 2200, sweepTo: 350 });
    this.tone({ freq: 320, freqEnd: 90, type: 'sine', gain: 0.12, decay: 0.35 });
  }

  flare() {
    this.noise({ gain: 0.16, decay: 0.7, filterFreq: 600, filterType: 'bandpass', sweepTo: 3400 });
    this.tone({ freq: 1560, freqEnd: 2340, type: 'sine', gain: 0.05, decay: 0.5 });
  }

  chalk() {
    this.noise({ gain: 0.09, decay: 0.14, filterFreq: 3200, filterType: 'highpass' });
    this.noise({ gain: 0.06, decay: 0.1, filterFreq: 2600, filterType: 'highpass', delay: 0.09 });
  }

  routeSet() {
    this.tone({ freq: 660, type: 'triangle', gain: 0.07, decay: 0.14 });
    this.tone({ freq: 990, type: 'triangle', gain: 0.06, decay: 0.2, delay: 0.06 });
  }

  exhausted() {
    this.noise({ gain: 0.08, decay: 0.35, filterFreq: 900, sweepTo: 400 });
  }

  tideReset() {
    // A wave washing through: noise swelling up and falling away.
    this.noise({ gain: 0.30, decay: 1.6, filterFreq: 300, sweepTo: 1600 });
    this.noise({ gain: 0.22, decay: 1.8, filterFreq: 1400, sweepTo: 240, delay: 0.35 });
    this.tone({ freq: 98, freqEnd: 65, type: 'sine', gain: 0.22, decay: 1.6 });
  }

  depthClear() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      this.tone({ freq, type: 'triangle', gain: 0.14, decay: 0.7, delay: i * 0.11 });
    });
  }

  victory() {
    const melody = [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5, 1318.5];
    melody.forEach((freq, i) => {
      this.tone({ freq, type: 'triangle', gain: 0.16, decay: 0.9, delay: i * 0.16 });
      this.tone({ freq: freq / 2, type: 'sine', gain: 0.10, decay: 1.0, delay: i * 0.16 });
    });
    this.tone({ freq: 261.63, type: 'sine', gain: 0.14, decay: 2.6, delay: melody.length * 0.16 });
    this.tone({ freq: 523.25, type: 'triangle', gain: 0.14, decay: 2.6, delay: melody.length * 0.16 });
    this.tone({ freq: 783.99, type: 'sine', gain: 0.10, decay: 2.6, delay: melody.length * 0.16 });
  }

  uiClick() {
    this.tone({ freq: 740, type: 'triangle', gain: 0.06, decay: 0.1 });
  }
}
