export type Easing = (t: number) => number;

export const ease = {
  linear: (t: number) => t,
  inQuad: (t: number) => t * t,
  outQuad: (t: number) => 1 - (1 - t) * (1 - t),
  inOutQuad: (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
  outCubic: (t: number) => 1 - Math.pow(1 - t, 3),
  inOutCubic: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  outBack: (t: number) => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  },
  outElastic: (t: number) => {
    if (t === 0 || t === 1) return t;
    return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1;
  },
  outBounce: (t: number) => {
    const n1 = 7.5625;
    const d1 = 2.75;
    if (t < 1 / d1) return n1 * t * t;
    if (t < 2 / d1) return n1 * (t -= 1.5 / d1) * t + 0.75;
    if (t < 2.5 / d1) return n1 * (t -= 2.25 / d1) * t + 0.9375;
    return n1 * (t -= 2.625 / d1) * t + 0.984375;
  },
};

interface Tween {
  elapsed: number;
  duration: number;
  update: (t: number) => void;
  easing: Easing;
  resolve: () => void;
}

/** Minimal promise-based tween runner, ticked by the render loop. */
export class Tweens {
  private list: Tween[] = [];
  /** Global speed multiplier (fast-forwarding a backlog of events). */
  speed = 1;

  add(durationMs: number, update: (t: number) => void, easing: Easing = ease.outCubic): Promise<void> {
    if (durationMs <= 0 || document.hidden) {
      update(1);
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      update(0);
      this.list.push({ elapsed: 0, duration: durationMs, update, easing, resolve });
    });
  }

  wait(ms: number): Promise<void> {
    return this.add(ms, () => {}, ease.linear);
  }

  update(dtMs: number): void {
    if (!this.list.length) return;
    const step = dtMs * this.speed;
    const done: Tween[] = [];
    for (const tw of this.list) {
      tw.elapsed += step;
      const t = Math.min(1, tw.elapsed / tw.duration);
      tw.update(tw.easing(t));
      if (t >= 1) done.push(tw);
    }
    if (done.length) {
      this.list = this.list.filter((t) => !done.includes(t));
      for (const t of done) t.resolve();
    }
  }

  /** Finish everything immediately (tab hidden, skipping). */
  flush(): void {
    const all = this.list;
    this.list = [];
    for (const t of all) {
      t.update(1);
      t.resolve();
    }
  }

  get busy(): boolean {
    return this.list.length > 0;
  }
}

export const tweens = new Tweens();

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) tweens.flush();
  });
}
