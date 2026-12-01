/**
 * Procedural sound: every effect and the background loop are synthesized with WebAudio,
 * so the game ships without any audio files.
 */
export type Sfx =
  | 'click'
  | 'hover'
  | 'dice'
  | 'hop'
  | 'coin'
  | 'pay'
  | 'buy'
  | 'build'
  | 'sell'
  | 'card'
  | 'jail'
  | 'turn'
  | 'bid'
  | 'gavel'
  | 'win'
  | 'lose'
  | 'error'
  | 'notify'
  | 'bankrupt'
  | 'whoosh'
  | 'pop'
  | 'tick';

const NOTE = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfxBus!: GainNode;
  private musicBus!: GainNode;
  private comp!: DynamicsCompressorNode;
  private noiseBuf: AudioBuffer | null = null;
  private vol = { master: 0.8, sfx: 0.9, music: 0.35 };
  private musicOn = false;
  private musicTimer: number | null = null;
  private nextBeat = 0;
  private beat = 0;
  private lastHop = 0;

  setVolumes(v: { master: number; sfx: number; music: number }): void {
    this.vol = v;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(v.master, t, 0.05);
    this.sfxBus.gain.setTargetAtTime(v.sfx, t, 0.05);
    this.musicBus.gain.setTargetAtTime(v.music * 0.55, t, 0.2);
  }

  /** Must be called from a user gesture at least once. */
  unlock(): void {
    if (!this.ctx) {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      this.ctx = new Ctx();
      this.comp = this.ctx.createDynamicsCompressor();
      this.comp.threshold.value = -14;
      this.comp.ratio.value = 4;
      this.master = this.ctx.createGain();
      this.sfxBus = this.ctx.createGain();
      this.musicBus = this.ctx.createGain();
      this.sfxBus.connect(this.master);
      this.musicBus.connect(this.master);
      this.master.connect(this.comp);
      this.comp.connect(this.ctx.destination);
      const len = this.ctx.sampleRate;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.setVolumes(this.vol);
      if (this.musicOn) this.startLoop();
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  private tone(
    freq: number,
    dur: number,
    opts: { type?: OscillatorType; gain?: number; attack?: number; when?: number; to?: number; bus?: GainNode; filter?: number } = {},
  ): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + (opts.when ?? 0);
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = opts.type ?? 'sine';
    osc.frequency.setValueAtTime(freq, t);
    if (opts.to) osc.frequency.exponentialRampToValueAtTime(opts.to, t + dur);
    const peak = opts.gain ?? 0.2;
    const atk = opts.attack ?? 0.005;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node: AudioNode = osc;
    if (opts.filter) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = opts.filter;
      osc.connect(f);
      node = f;
    }
    node.connect(g);
    g.connect(opts.bus ?? this.sfxBus);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  private noise(dur: number, opts: { freq?: number; q?: number; gain?: number; when?: number; type?: BiquadFilterType; sweep?: number; bus?: GainNode } = {}): void {
    const ctx = this.ctx!;
    if (!this.noiseBuf) return;
    const t = ctx.currentTime + (opts.when ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = opts.type ?? 'bandpass';
    f.frequency.setValueAtTime(opts.freq ?? 2000, t);
    if (opts.sweep) f.frequency.exponentialRampToValueAtTime(opts.sweep, t + dur);
    f.Q.value = opts.q ?? 1;
    const g = ctx.createGain();
    g.gain.setValueAtTime(opts.gain ?? 0.3, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(opts.bus ?? this.sfxBus);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }

  play(name: Sfx): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    switch (name) {
      case 'click':
        this.tone(660, 0.07, { type: 'triangle', gain: 0.12, to: 990 });
        break;
      case 'hover':
        this.tone(1200, 0.03, { type: 'sine', gain: 0.025 });
        break;
      case 'pop':
        this.tone(420, 0.12, { type: 'sine', gain: 0.18, to: 880 });
        break;
      case 'tick':
        this.tone(1800, 0.03, { type: 'square', gain: 0.03, filter: 3000 });
        break;
      case 'dice': {
        // rattle + bouncing clacks
        this.noise(0.35, { freq: 3200, q: 2.5, gain: 0.12 });
        const hits = [0.42, 0.66, 0.82, 0.93, 1.02];
        hits.forEach((w, i) => {
          this.noise(0.05, { freq: 2400 + Math.random() * 1500, q: 6, gain: 0.45 - i * 0.07, when: w });
          this.tone(260 + Math.random() * 60, 0.05, { type: 'triangle', gain: 0.12 - i * 0.02, when: w });
        });
        break;
      }
      case 'hop': {
        const now = performance.now();
        if (now - this.lastHop < 40) return;
        this.lastHop = now;
        const f = 520 + Math.random() * 120;
        this.tone(f, 0.1, { type: 'sine', gain: 0.1, to: f * 1.5 });
        this.tone(f * 2, 0.06, { type: 'triangle', gain: 0.03 });
        break;
      }
      case 'coin':
        this.tone(NOTE(88), 0.12, { type: 'square', gain: 0.05, filter: 5000 });
        this.tone(NOTE(95), 0.35, { type: 'square', gain: 0.05, when: 0.07, filter: 5000 });
        break;
      case 'pay':
        this.tone(NOTE(76), 0.12, { type: 'triangle', gain: 0.12 });
        this.tone(NOTE(69), 0.22, { type: 'triangle', gain: 0.12, when: 0.09 });
        break;
      case 'buy':
        [72, 76, 79, 84].forEach((n, i) => this.tone(NOTE(n), 0.3, { type: 'triangle', gain: 0.12, when: i * 0.06 }));
        this.noise(0.4, { freq: 7000, q: 1, gain: 0.05, when: 0.18, type: 'highpass' });
        break;
      case 'build':
        this.noise(0.08, { freq: 300, q: 2, gain: 0.5, type: 'lowpass' });
        this.tone(NOTE(79), 0.25, { type: 'triangle', gain: 0.1, when: 0.06 });
        this.tone(NOTE(86), 0.3, { type: 'triangle', gain: 0.08, when: 0.12 });
        break;
      case 'sell':
        this.tone(NOTE(79), 0.15, { type: 'triangle', gain: 0.1 });
        this.tone(NOTE(72), 0.25, { type: 'triangle', gain: 0.1, when: 0.08 });
        break;
      case 'card':
        this.noise(0.25, { freq: 900, q: 0.8, gain: 0.2, sweep: 4000 });
        this.tone(NOTE(81), 0.4, { type: 'sine', gain: 0.08, when: 0.15 });
        this.tone(NOTE(88), 0.5, { type: 'sine', gain: 0.06, when: 0.22 });
        break;
      case 'jail':
        this.tone(220, 0.25, { type: 'sawtooth', gain: 0.08, filter: 1200, to: 180 });
        this.tone(330, 0.25, { type: 'sawtooth', gain: 0.06, filter: 1200, when: 0.25, to: 260 });
        this.noise(0.18, { freq: 1500, q: 8, gain: 0.3, when: 0.55 });
        break;
      case 'turn':
        this.tone(NOTE(79), 0.25, { type: 'sine', gain: 0.14 });
        this.tone(NOTE(84), 0.45, { type: 'sine', gain: 0.14, when: 0.11 });
        this.tone(NOTE(91), 0.5, { type: 'sine', gain: 0.05, when: 0.11 });
        break;
      case 'bid':
        this.tone(NOTE(84), 0.08, { type: 'square', gain: 0.05, filter: 4000 });
        break;
      case 'gavel':
        this.noise(0.12, { freq: 400, q: 3, gain: 0.6, type: 'lowpass' });
        this.tone(140, 0.15, { type: 'sine', gain: 0.3, to: 90 });
        break;
      case 'win':
        [60, 64, 67, 72, 76, 79, 84].forEach((n, i) => this.tone(NOTE(n + 12), 0.5, { type: 'triangle', gain: 0.1, when: i * 0.08 }));
        [72, 76, 79].forEach((n) => this.tone(NOTE(n), 1.4, { type: 'sine', gain: 0.07, when: 0.6 }));
        break;
      case 'lose':
        [67, 63, 60].forEach((n, i) => this.tone(NOTE(n), 0.4, { type: 'triangle', gain: 0.1, when: i * 0.18 }));
        break;
      case 'error':
        this.tone(180, 0.15, { type: 'square', gain: 0.05, filter: 900 });
        break;
      case 'notify':
        this.tone(NOTE(84), 0.15, { type: 'sine', gain: 0.12 });
        this.tone(NOTE(88), 0.3, { type: 'sine', gain: 0.12, when: 0.1 });
        break;
      case 'bankrupt':
        this.tone(300, 1.0, { type: 'sawtooth', gain: 0.08, filter: 900, to: 60 });
        this.noise(0.6, { freq: 600, q: 0.7, gain: 0.15, sweep: 120, when: 0.2 });
        break;
      case 'whoosh':
        this.noise(0.4, { freq: 400, q: 0.7, gain: 0.18, sweep: 3000 });
        break;
    }
  }

  // ---------------------------------------------------------------- music

  setMusic(on: boolean): void {
    this.musicOn = on;
    if (!this.ctx) return;
    if (on) this.startLoop();
    else this.stopLoop();
  }

  private startLoop(): void {
    if (this.musicTimer !== null || !this.ctx) return;
    this.nextBeat = this.ctx.currentTime + 0.1;
    this.musicTimer = window.setInterval(() => this.schedule(), 90);
  }

  private stopLoop(): void {
    if (this.musicTimer !== null) window.clearInterval(this.musicTimer);
    this.musicTimer = null;
  }

  /** Mellow lo-fi loop: Fmaj7 – Em7 – Dm7 – Cmaj9, 86 bpm. */
  private schedule(): void {
    const ctx = this.ctx!;
    const spb = 60 / 86 / 2; // eighth notes
    const chords = [
      [53, 57, 60, 64],
      [52, 55, 59, 62],
      [50, 53, 57, 60],
      [48, 52, 55, 62],
    ];
    const melody = [72, 0, 69, 0, 67, 69, 0, 64, 0, 65, 0, 67, 64, 0, 62, 0];
    while (this.nextBeat < ctx.currentTime + 0.35) {
      const when = this.nextBeat - ctx.currentTime;
      const step = this.beat % 64;
      const bar = Math.floor(step / 16);
      const chord = chords[bar];
      if (step % 16 === 0) {
        for (const n of chord) this.tone(NOTE(n), spb * 15, { type: 'triangle', gain: 0.035, attack: 0.4, when, bus: this.musicBus, filter: 1400 });
        this.tone(NOTE(chord[0] - 12), spb * 7, { type: 'sine', gain: 0.09, attack: 0.02, when, bus: this.musicBus });
      }
      if (step % 16 === 8) this.tone(NOTE(chord[0] - 12), spb * 7, { type: 'sine', gain: 0.07, attack: 0.02, when, bus: this.musicBus });
      const m = melody[(this.beat + bar * 3) % 16];
      if (m && this.beat % 2 === 0 && Math.random() < 0.7) {
        this.tone(NOTE(m), spb * 2.5, { type: 'sine', gain: 0.03, attack: 0.01, when, bus: this.musicBus });
      }
      // soft kick + hats
      if (step % 8 === 0) this.tone(110, 0.18, { type: 'sine', gain: 0.12, to: 45, when, bus: this.musicBus });
      if (step % 2 === 1) this.noise(0.04, { freq: 8000, q: 1, gain: 0.03, type: 'highpass', when, bus: this.musicBus });
      if (step % 8 === 4) this.noise(0.12, { freq: 1800, q: 0.8, gain: 0.05, when, bus: this.musicBus });
      this.nextBeat += spb;
      this.beat++;
    }
  }
}

export const audio = new AudioEngine();

export function sfx(name: Sfx): void {
  audio.play(name);
}
