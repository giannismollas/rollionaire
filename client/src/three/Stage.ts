import * as THREE from 'three';
import { CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import {
  BloomEffect,
  EffectComposer,
  EffectPass,
  KernelSize,
  RenderPass,
  TiltShiftEffect,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from 'postprocessing';
import { JAIL_INDEX } from '@shared/board';
import type { GameState, PlayerState } from '@shared/types';
import { loadAssets, type AssetLib } from './assets';
import { Board } from './Board';
import { Dice } from './Dice';
import { Environment } from './Environment';
import { Fx } from './Fx';
import { Tokens } from './Tokens';
import { themeFor, type BoardTheme } from './themes';
import { celebrationDef, trailDef } from '../lib/catalog';
import type { TrailDef } from '@shared/skins';
import { ease, tweens } from './tween';
import { tileLayout } from './layout';

export type Quality = 'low' | 'medium' | 'high';
export type StageMode = 'menu' | 'room' | 'game';

interface Rig {
  target: THREE.Vector3;
  radius: number;
  phi: number;
  theta: number;
}

const GAME_RADIUS = 25;
const GAME_PHI = 0.84;
const MENU_RADIUS = 24;
const MIN_RADIUS = 9;
const MAX_RADIUS = 32;
const MIN_PHI = 0.32;
const MAX_PHI = 1.18;

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly board = new Board();
  readonly tokens = new Tokens();
  readonly dice = new Dice();
  readonly fx = new Fx();
  readonly env: Environment;
  private labels: CSS2DRenderer;
  private composer: EffectComposer | null = null;
  private bloom: BloomEffect | null = null;
  private quality: Quality = 'high';
  private qualityApplied = false;
  private theme: BoardTheme = themeFor('board_daydream');
  private themeId = '';
  private mode: StageMode = 'menu';
  private rig: Rig = { target: new THREE.Vector3(), radius: MENU_RADIUS, phi: 0.92, theta: 0.6 };
  private goal: Rig = { target: new THREE.Vector3(), radius: MENU_RADIUS, phi: 0.92, theta: 0.6 };
  private viewShift = 0;
  private viewShiftGoal = 0;
  private clock = new THREE.Timer();
  private tilt: TiltShiftEffect | null = null;
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private pointerDown: { x: number; y: number; theta: number; phi: number; moved: boolean } | null = null;
  private hoverTile: number | null = null;
  private followId: string | null = null;
  private userControlUntil = 0;
  private assets: AssetLib | null = null;
  private ready: Promise<void>;
  private attract: { timer: number; ids: string[]; pos: number[] } | null = null;
  private trails = new Map<string, TrailDef>();
  onHoverTile: ((tile: number | null) => void) | null = null;
  onClickTile: ((tile: number) => void) | null = null;
  followCamera = true;

  constructor(
    private container: HTMLElement,
    initialQuality: Quality = 'high',
  ) {
    this.quality = initialQuality;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', stencil: false });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    container.appendChild(this.renderer.domElement);

    this.labels = new CSS2DRenderer();
    Object.assign(this.labels.domElement.style, { position: 'absolute', inset: '0', pointerEvents: 'none' });
    this.labels.domElement.className = 'fx-layer';
    container.appendChild(this.labels.domElement);

    this.camera = new THREE.PerspectiveCamera(30, 1, 0.5, 220);
    this.env = new Environment(this.scene, this.renderer);
    this.scene.add(this.env.root, this.board.root, this.tokens.root, this.dice.root, this.fx.root);
    this.board.setAnisotropy(Math.min(8, this.renderer.capabilities.getMaxAnisotropy()));

    this.tokens.onHop = (id, at) => {
      const t = this.trails.get(id);
      if (t) this.fx.trail(at, t);
    };
    this.bindInput();
    window.addEventListener('resize', () => this.resize());
    this.resize();
    this.applyRig(true);
    this.ready = this.init();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  private async init(): Promise<void> {
    await this.setTheme('board_daydream');
    const lib = await loadAssets();
    this.assets = lib;
    this.board.setAssets(lib);
    this.tokens.setAssets(lib);
    this.dice.setAssets(lib);
    this.env.setAssets(lib);
  }

  whenReady(): Promise<void> {
    return this.ready;
  }

  get assetLib(): AssetLib | null {
    return this.assets;
  }

  // ------------------------------------------------------------------ settings

  setQuality(q: Quality): void {
    if (q === this.quality && this.qualityApplied) return;
    const atlasChanged = this.qualityApplied && this.atlasSizeFor(q) !== this.atlasSize();
    this.qualityApplied = true;
    this.quality = q;
    const dpr = window.devicePixelRatio || 1;
    this.renderer.setPixelRatio(q === 'high' ? Math.min(dpr, 2) : q === 'medium' ? Math.min(dpr, 1.5) : 1);
    const shadows = q !== 'low';
    if (this.renderer.shadowMap.enabled !== shadows) {
      this.renderer.shadowMap.enabled = shadows;
      this.scene.traverse((o) => {
        const m = (o as THREE.Mesh).material;
        if (m) (Array.isArray(m) ? m : [m]).forEach((x) => (x.needsUpdate = true));
      });
    }
    this.env.setShadows(shadows, q === 'high' ? 2048 : 1024);
    this.buildComposer();
    this.resize();
    if (this.themeId && atlasChanged) void this.board.applyTheme(this.theme, this.atlasSize());
  }

  private atlasSizeFor(q: Quality): number {
    return q === 'high' ? 4096 : q === 'medium' ? 3072 : 2048;
  }

  private atlasSize(): number {
    return this.atlasSizeFor(this.quality);
  }

  private buildComposer(): void {
    this.composer?.dispose();
    this.composer = null;
    this.bloom = null;
    if (this.quality === 'low') {
      this.renderer.toneMapping = THREE.NeutralToneMapping;
      this.renderer.toneMappingExposure = this.theme.exposure;
      return;
    }
    this.renderer.toneMapping = THREE.NoToneMapping;
    const composer = new EffectComposer(this.renderer, {
      frameBufferType: THREE.HalfFloatType,
      multisampling: this.quality === 'high' ? 4 : 2,
    });
    composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new BloomEffect({
      intensity: this.theme.bloom,
      luminanceThreshold: 0.82,
      luminanceSmoothing: 0.18,
      mipmapBlur: true,
      radius: 0.7,
    });
    const effects = [this.bloom] as ConstructorParameters<typeof EffectPass>[1][];
    this.tilt = null;
    if (this.quality === 'high') {
      this.tilt = new TiltShiftEffect({ focusArea: 0.6, feather: 0.34, offset: 0.02, kernelSize: KernelSize.MEDIUM });
      effects.push(this.tilt);
      this.applyTilt();
    }
    effects.push(new VignetteEffect({ offset: 0.32, darkness: 0.42 }));
    const tone = new ToneMappingEffect({ mode: ToneMappingMode.NEUTRAL });
    effects.push(tone);
    composer.addPass(new EffectPass(this.camera, ...(effects as never[])));
    this.composer = composer;
  }

  /** Strong miniature look in menus, barely-there in game so every tile stays readable. */
  private applyTilt(): void {
    if (!this.tilt) return;
    const game = this.mode === 'game';
    this.tilt.focusArea = game ? 0.92 : 0.58;
    this.tilt.feather = game ? 0.25 : 0.34;
  }

  async setTheme(id: string, force = false): Promise<void> {
    if (id === this.themeId && !force) return;
    this.themeId = id;
    this.theme = themeFor(id);
    this.env.apply(this.theme);
    if (this.bloom) this.bloom.intensity = this.theme.bloom;
    this.renderer.toneMappingExposure = this.theme.exposure;
    await this.board.applyTheme(this.theme, this.atlasSize());
  }

  // ------------------------------------------------------------------ camera

  setMode(mode: StageMode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    this.followId = null;
    this.applyTilt();
    if (mode === 'game') {
      this.stopAttract();
      this.goal.target.set(0, 0, 0);
      this.goal.radius = this.gameRadius();
      this.goal.phi = GAME_PHI;
      // classic view: START sits at the bottom-right corner
      this.goal.theta = Math.round(this.rig.theta / (Math.PI * 2)) * Math.PI * 2;
      this.viewShiftGoal = 0;
      this.dice.show(true);
    } else {
      this.goal.target.set(0, -0.6, 0);
      this.goal.radius = MENU_RADIUS;
      this.goal.phi = 0.95;
      this.viewShiftGoal = window.innerWidth > 900 ? 0.2 : 0;
      this.dice.show(false);
      this.tokens.setActive(null);
    }
  }

  get currentMode(): StageMode {
    return this.mode;
  }

  /** Rotate the view by quarter turns. */
  rotateView(dir: 1 | -1): void {
    const quarter = Math.PI / 2;
    this.goal.theta = Math.round(this.goal.theta / quarter) * quarter + dir * quarter;
    this.userControlUntil = performance.now() + 4000;
  }

  resetView(): void {
    this.followId = null;
    this.goal.target.set(0, 0, 0);
    this.goal.radius = this.gameRadius();
    this.goal.phi = GAME_PHI;
    this.goal.theta = Math.round(this.goal.theta / (Math.PI / 2)) * (Math.PI / 2);
    this.userControlUntil = 0;
  }

  /** Smoothly follow a token while it moves. */
  follow(id: string | null): void {
    if (!this.followCamera || this.mode !== 'game') return;
    if (performance.now() < this.userControlUntil) return;
    this.followId = id;
    if (id) {
      this.goal.radius = this.gameRadius() * 0.8;
      this.goal.phi = 0.8;
    } else {
      this.goal.target.set(0, 0, 0);
      this.goal.radius = this.gameRadius();
      this.goal.phi = GAME_PHI;
    }
  }

  private applyRig(snap = false): void {
    const r = this.rig;
    const g = this.goal;
    if (snap) {
      r.target.copy(g.target);
      r.radius = g.radius;
      r.phi = g.phi;
      r.theta = g.theta;
    }
    const sinPhi = Math.sin(r.phi);
    this.camera.position.set(
      r.target.x + r.radius * sinPhi * Math.sin(r.theta),
      r.target.y + r.radius * Math.cos(r.phi),
      r.target.z + r.radius * sinPhi * Math.cos(r.theta),
    );
    this.camera.lookAt(r.target);
  }

  private updateRig(dt: number): void {
    if (this.followId) {
      const p = this.tokens.positionOf(this.followId);
      if (p) this.goal.target.lerp(new THREE.Vector3(p.x * 0.45, 0, p.z * 0.45), 1 - Math.exp(-dt * 2.5));
    }
    if (this.mode !== 'game' && !this.pointerDown) this.goal.theta += dt * 0.05;
    const k = 1 - Math.exp(-dt * 4.2);
    this.rig.target.lerp(this.goal.target, k);
    this.rig.radius += (this.goal.radius - this.rig.radius) * k;
    this.rig.phi += (this.goal.phi - this.rig.phi) * k;
    this.rig.theta += (this.goal.theta - this.rig.theta) * k;
    this.viewShift += (this.viewShiftGoal - this.viewShift) * (1 - Math.exp(-dt * 3));
    this.applyRig();
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (Math.abs(this.viewShift) > 0.001) this.camera.setViewOffset(w, h, -this.viewShift * w, 0, w, h);
    else if (this.camera.view) this.camera.clearViewOffset();
  }

  // ------------------------------------------------------------------ input

  private bindInput(): void {
    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', (e) => {
      if (this.mode !== 'game') return;
      this.pointerDown = { x: e.clientX, y: e.clientY, theta: this.goal.theta, phi: this.goal.phi, moved: false };
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener('pointermove', (e) => {
      this.pointer.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
      if (this.pointerDown) {
        const dx = e.clientX - this.pointerDown.x;
        const dy = e.clientY - this.pointerDown.y;
        if (Math.hypot(dx, dy) > 5) this.pointerDown.moved = true;
        if (this.pointerDown.moved) {
          this.goal.theta = this.pointerDown.theta - dx * 0.006;
          this.goal.phi = THREE.MathUtils.clamp(this.pointerDown.phi - dy * 0.004, MIN_PHI, MAX_PHI);
          this.userControlUntil = performance.now() + 6000;
          this.followId = null;
        }
      } else if (this.mode === 'game') {
        this.pickHover();
      }
    });
    const up = (e: PointerEvent) => {
      if (!this.pointerDown) return;
      const clicked = !this.pointerDown.moved;
      this.pointerDown = null;
      if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
      if (clicked && this.mode === 'game') {
        const t = this.pick();
        if (t !== null) this.onClickTile?.(t);
      }
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('pointerleave', () => {
      if (this.hoverTile !== null) {
        this.hoverTile = null;
        this.board.setHover(null);
        this.onHoverTile?.(null);
      }
    });
    el.addEventListener(
      'wheel',
      (e) => {
        if (this.mode !== 'game') return;
        e.preventDefault();
        this.goal.radius = THREE.MathUtils.clamp(this.goal.radius * (1 + Math.sign(e.deltaY) * 0.08), MIN_RADIUS, MAX_RADIUS);
        this.userControlUntil = performance.now() + 6000;
      },
      { passive: false },
    );
  }

  private pick(): number | null {
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hit = this.raycaster.intersectObjects(this.board.pickables, false)[0];
    return hit ? this.board.tileFromObject(hit.object) : null;
  }

  private pickHover(): void {
    const t = this.pick();
    if (t !== this.hoverTile) {
      this.hoverTile = t;
      this.board.setHover(t);
      this.renderer.domElement.style.cursor = t !== null ? 'pointer' : '';
      this.onHoverTile?.(t);
    }
  }

  // ------------------------------------------------------------------ game sync helpers

  syncPlayers(players: PlayerState[]): void {
    this.trails.clear();
    for (const p of players) {
      const t = trailDef(p.cosmetics?.trail);
      if (t) this.trails.set(p.id, t);
    }
    this.tokens.setPlayers(players.map((p, i) => ({ id: p.id, color: p.color, token: p.token, slot: i })));
    for (const p of players) {
      this.tokens.setGone(p.id, p.bankrupt);
      if (!p.bankrupt) this.tokens.place(p.id, p.position, p.inJail);
    }
  }

  syncState(s: GameState): void {
    this.syncPlayers(s.players);
    this.board.sync(s, false);
    if (s.lastRoll) this.dice.rest(s.lastRoll);
    const cur = s.players[s.turnIndex];
    this.tokens.setActive(s.phase === 'gameOver' ? null : (cur?.id ?? null));
  }

  clearGame(): void {
    this.tokens.clear();
    this.board.clearAll();
  }

  tokenPos(id: string): THREE.Vector3 {
    return this.tokens.positionOf(id) ?? new THREE.Vector3();
  }

  /** Burst a player's equipped celebration effect at a position. */
  celebrate(at: THREE.Vector3, celebrationId: string | null | undefined, count = 140, power = 1): void {
    this.fx.celebrate(at, celebrationDef(celebrationId), count, power);
  }

  tilePos(i: number): THREE.Vector3 {
    const L = tileLayout(i);
    return new THREE.Vector3(L.x, 0.2, L.z);
  }

  async rollDice(values: [number, number], playerId: string | null, skin: string): Promise<void> {
    const from = playerId ? this.tokenPos(playerId).clone().multiplyScalar(0.6) : new THREE.Vector3(0, 0, 5);
    await this.dice.roll(values, from, skin);
  }

  // ------------------------------------------------------------------ menu attract mode

  startAttract(players: { id: string; color: string; token: string }[]): void {
    this.stopAttract();
    this.tokens.setPlayers(players.map((p, i) => ({ ...p, slot: i })));
    const pos = players.map((_, i) => (i * 9 + 3) % 40);
    players.forEach((p, i) => this.tokens.place(p.id, pos[i], false));
    let turn = 0;
    const step = async () => {
      if (!this.attract || this.mode === 'game') return;
      const i = turn++ % players.length;
      const a = 1 + Math.floor(Math.random() * 6);
      const b = 1 + Math.floor(Math.random() * 6);
      this.dice.show(true);
      await this.dice.roll([a, b], this.tokenPos(players[i].id).multiplyScalar(0.6), 'dice_classic');
      if (!this.attract) return;
      await this.tokens.move(players[i].id, this.attract.pos[i], a + b);
      if (!this.attract) return;
      this.attract.pos[i] = (this.attract.pos[i] + a + b) % 40;
      if (Math.random() < 0.3) this.fx.confetti(this.tokenPos(players[i].id), 50, 0.6);
    };
    const timer = window.setInterval(() => void step(), 4200);
    this.attract = { timer, ids: players.map((p) => p.id), pos };
    window.setTimeout(() => void step(), 900);
  }

  stopAttract(): void {
    if (!this.attract) return;
    window.clearInterval(this.attract.timer);
    this.attract = null;
    this.tokens.clear();
  }

  /** Show room members' tokens standing on START. */
  showLobbyTokens(players: { id: string; color: string; token: string }[]): void {
    this.stopAttract();
    this.tokens.setPlayers(players.map((p, i) => ({ ...p, slot: i })));
    players.forEach((p) => this.tokens.place(p.id, 0, false));
    this.dice.show(false);
  }

  // ------------------------------------------------------------------ loop

  /** Camera distance that fits the board into the space left between the HUD panels. */
  private gameRadius(): number {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    const usable = w > 1000 ? Math.max(w * 0.45, w - 650) : w;
    const fit = 5.9 / (Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * (usable / h));
    return THREE.MathUtils.clamp(fit, GAME_RADIUS, 46);
  }

  resize(): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    // keep the whole board in view on narrow screens
    this.camera.fov = w / h < 1 ? 44 : 30;
    this.camera.updateProjectionMatrix();
    if (this.mode === 'game' && !this.followId && performance.now() > this.userControlUntil) this.goal.radius = this.gameRadius();
    this.renderer.setSize(w, h, false);
    this.composer?.setSize(w, h);
    this.labels.setSize(w, h);
    if (this.mode !== 'game') this.viewShiftGoal = w > 900 ? 0.2 : 0;
  }

  private frame(): void {
    this.clock.update();
    const raw = this.clock.getDelta();
    const dt = Math.min(0.1, raw);
    const t = this.clock.getElapsed();
    // gameplay animations follow wall-clock time even when the frame rate drops
    tweens.update(Math.min(1000, raw * 1000));
    if (this.container.clientWidth === 0 || this.container.clientHeight === 0) return;
    this.updateRig(dt);
    this.tokens.update(t);
    this.board.update(t);
    this.env.update(t, dt);
    this.fx.update(dt);
    if (this.composer) this.composer.render(dt);
    else this.renderer.render(this.scene, this.camera);
    this.labels.render(this.scene, this.camera);
  }

  flash(): void {
    // quick exposure punch for big moments
    const base = this.theme.exposure;
    void tweens.add(500, (k) => (this.renderer.toneMappingExposure = base + Math.sin(k * Math.PI) * 0.25), ease.linear);
  }

  get jailIndex(): number {
    return JAIL_INDEX;
  }
}

let stage: Stage | null = null;

export function createStage(el: HTMLElement, quality: Quality): Stage {
  stage ??= new Stage(el, quality);
  return stage;
}

export function getStage(): Stage | null {
  return stage;
}
