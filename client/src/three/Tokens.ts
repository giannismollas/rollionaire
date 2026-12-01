import * as THREE from 'three';
import { BOARD_SIZE, JAIL_INDEX } from '@shared/board';
import { ANIM, LONG_MOVE_STEPS } from '@shared/timing';
import { cloneWithMaterials, fallbackToken, loadCustomModel, peekTokenTemplate, tintMaterial, type AssetLib } from './assets';
import { getItem } from '../lib/catalog';
import { tokenFacing, tokenSpot } from './layout';
import { ease, tweens } from './tween';

export interface TokenSpec {
  id: string;
  color: string;
  token: string;
  slot: number;
}

interface TokenView {
  spec: TokenSpec;
  group: THREE.Group;
  body: THREE.Group;
  model: THREE.Object3D;
  ring: THREE.Mesh;
  tile: number;
  inJail: boolean;
  gone: boolean;
  moving: boolean;
  bobPhase: number;
}

const TOKEN_SCALE = 0.62;

export class Tokens {
  readonly root = new THREE.Group();
  private views = new Map<string, TokenView>();
  private assets: AssetLib | null = null;
  private marker: THREE.Group;
  private activeId: string | null = null;
  private baseGeo = new THREE.CylinderGeometry(0.2, 0.23, 0.06, 40);
  private baseMat = new THREE.MeshPhysicalMaterial({ color: '#1B1834', roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.15 });
  private ringGeo = new THREE.TorusGeometry(0.215, 0.02, 12, 56);
  /** Called on every hop (move trails). */
  onHop: ((id: string, at: THREE.Vector3) => void) | null = null;

  constructor() {
    this.root.name = 'tokens';
    // active-player marker: a glowing chevron that floats above the token
    this.marker = new THREE.Group();
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(0.11, 0.2, 4, 1),
      new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#ffffff', emissiveIntensity: 0.6, roughness: 0.3 }),
    );
    cone.rotation.x = Math.PI;
    cone.rotation.y = Math.PI / 4;
    this.marker.add(cone);
    this.marker.visible = false;
    this.root.add(this.marker);
  }

  setAssets(lib: AssetLib): void {
    this.assets = lib;
    for (const v of this.views.values()) this.rebuildModel(v);
  }

  private makeModel(spec: TokenSpec): THREE.Object3D {
    const modelUrl = getItem(spec.token)?.modelUrl;
    let tpl = peekTokenTemplate(this.assets, spec.token, modelUrl);
    if (!tpl && modelUrl) {
      // uploaded token not loaded yet: show the pawn, swap in the real model when it arrives
      void loadCustomModel(modelUrl).then((loaded) => {
        if (!loaded) return;
        for (const v of this.views.values()) if (v.spec.token === spec.token) this.rebuildModel(v);
      });
    }
    tpl ??= this.assets?.tokens.get('token_pawn') ?? null;
    const model = tpl ? cloneWithMaterials(tpl) : fallbackToken();
    tintMaterial(model, 'PlayerColor', spec.color);
    // The set is authored at one shared scale (tallest = 1.0), so scale uniformly to keep
    // squat tokens (donut, UFO, crown) proportionate to tall ones.
    model.scale.setScalar(TOKEN_SCALE);
    model.position.y = 0.06;
    model.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    return model;
  }

  private rebuildModel(v: TokenView): void {
    v.body.remove(v.model);
    v.model = this.makeModel(v.spec);
    v.body.add(v.model);
    (v.ring.material as THREE.MeshStandardMaterial).color.set(v.spec.color);
    (v.ring.material as THREE.MeshStandardMaterial).emissive.set(v.spec.color);
  }

  /** Create/update/remove tokens to match the given players. */
  setPlayers(specs: TokenSpec[]): void {
    const keep = new Set(specs.map((s) => s.id));
    for (const [id, v] of this.views) {
      if (!keep.has(id)) {
        this.root.remove(v.group);
        this.views.delete(id);
      }
    }
    for (const spec of specs) {
      const v = this.views.get(spec.id);
      if (v) {
        const changed = v.spec.token !== spec.token || v.spec.color !== spec.color;
        v.spec = spec;
        if (changed) this.rebuildModel(v);
        continue;
      }
      const group = new THREE.Group();
      const body = new THREE.Group();
      const base = new THREE.Mesh(this.baseGeo, this.baseMat);
      base.position.y = 0.03;
      base.castShadow = true;
      base.receiveShadow = true;
      const ring = new THREE.Mesh(
        this.ringGeo,
        new THREE.MeshStandardMaterial({ color: spec.color, emissive: spec.color, emissiveIntensity: 0.9, roughness: 0.3 }),
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.045;
      body.add(base, ring);
      group.add(body);
      const view: TokenView = {
        spec,
        group,
        body,
        model: new THREE.Group(),
        ring,
        tile: 0,
        inJail: false,
        gone: false,
        moving: false,
        bobPhase: Math.random() * Math.PI * 2,
      };
      body.add(view.model);
      this.rebuildModel(view);
      this.views.set(spec.id, view);
      this.root.add(group);
      this.place(spec.id, 0, false);
    }
  }

  clear(): void {
    for (const v of this.views.values()) this.root.remove(v.group);
    this.views.clear();
    this.marker.visible = false;
    this.activeId = null;
  }

  has(id: string): boolean {
    return this.views.has(id);
  }

  place(id: string, tile: number, inJail: boolean): void {
    const v = this.views.get(id);
    if (!v || v.moving) return;
    v.tile = tile;
    v.inJail = inJail;
    const p = tokenSpot(tile, v.spec.slot, inJail && tile === JAIL_INDEX);
    v.group.position.copy(p);
    v.group.rotation.y = tokenFacing(tile);
  }

  setGone(id: string, gone: boolean): void {
    const v = this.views.get(id);
    if (!v || v.gone === gone) return;
    v.gone = gone;
    v.group.visible = !gone;
    v.group.scale.setScalar(1);
  }

  positionOf(id: string): THREE.Vector3 | null {
    const v = this.views.get(id);
    return v ? v.group.position.clone() : null;
  }

  setActive(id: string | null): void {
    this.activeId = id;
    const v = id ? this.views.get(id) : null;
    this.marker.visible = !!v && !v.gone;
    if (v) {
      const m = (this.marker.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial;
      m.color.set(v.spec.color);
      m.emissive.set(v.spec.color);
    }
  }

  /** Hop tile by tile. `onLand(tile)` fires on every landing. */
  async move(id: string, from: number, steps: number, onLand?: (tile: number) => void): Promise<void> {
    const v = this.views.get(id);
    if (!v || steps === 0) return;
    v.moving = true;
    v.inJail = false;
    const n = Math.abs(steps);
    const dir = Math.sign(steps);
    const stepMs = n <= LONG_MOVE_STEPS ? ANIM.moveStep : Math.max(70, (ANIM.moveLongTotal - 200) / n);
    let cur = from;
    for (let k = 0; k < n; k++) {
      const next = (((cur + dir) % BOARD_SIZE) + BOARD_SIZE) % BOARD_SIZE;
      const a = v.group.position.clone();
      const b = tokenSpot(next, v.spec.slot, false);
      const rotFrom = v.group.rotation.y;
      const rotTo = dir > 0 ? tokenFacing(next) : tokenFacing(next) + Math.PI;
      const dRot = Math.atan2(Math.sin(rotTo - rotFrom), Math.cos(rotTo - rotFrom));
      const height = n > LONG_MOVE_STEPS ? 0.28 : 0.42;
      await tweens.add(
        stepMs * 0.92,
        (t) => {
          v.group.position.lerpVectors(a, b, t);
          v.group.position.y = a.y + Math.sin(t * Math.PI) * height;
          v.group.rotation.y = rotFrom + dRot * Math.min(1, t * 2);
          const stretch = 1 + Math.sin(t * Math.PI) * 0.12;
          v.body.scale.set(1 / Math.sqrt(stretch), stretch, 1 / Math.sqrt(stretch));
        },
        ease.inOutQuad,
      );
      cur = next;
      v.tile = cur;
      onLand?.(cur);
      this.onHop?.(id, v.group.position.clone());
      if (k === n - 1 || n <= LONG_MOVE_STEPS) {
        // landing squash
        void tweens.add(
          140,
          (t) => {
            const s = 1 - Math.sin(t * Math.PI) * 0.16;
            v.body.scale.set(1 / Math.sqrt(s), s, 1 / Math.sqrt(s));
          },
          ease.linear,
        );
      }
    }
    v.moving = false;
    v.group.rotation.y = tokenFacing(cur);
  }

  /** Arc flight to a tile (e.g. Busted! → Jail). */
  async jump(id: string, to: number, inJail: boolean, duration = ANIM.teleport - 100): Promise<void> {
    const v = this.views.get(id);
    if (!v) return;
    v.moving = true;
    const a = v.group.position.clone();
    const b = tokenSpot(to, v.spec.slot, inJail && to === JAIL_INDEX);
    const spin = v.group.rotation.y;
    await tweens.add(
      duration,
      (t) => {
        v.group.position.lerpVectors(a, b, t);
        v.group.position.y = a.y + Math.sin(t * Math.PI) * 2.2;
        v.group.rotation.y = spin + t * Math.PI * 4;
      },
      ease.inOutCubic,
    );
    v.moving = false;
    v.tile = to;
    v.inJail = inJail;
    v.group.rotation.y = tokenFacing(to);
    await tweens.add(
      180,
      (t) => {
        const s = 1 - Math.sin(t * Math.PI) * 0.22;
        v.body.scale.set(1 / Math.sqrt(s), s, 1 / Math.sqrt(s));
      },
      ease.linear,
    );
  }

  /** Spin and shrink away (bankruptcy). */
  async eliminate(id: string): Promise<void> {
    const v = this.views.get(id);
    if (!v || v.gone) return;
    const r0 = v.group.rotation.y;
    await tweens.add(
      1200,
      (t) => {
        v.group.rotation.y = r0 + t * Math.PI * 6;
        v.group.position.y = 0.14 + t * 1.4;
        v.group.scale.setScalar(Math.max(0.001, 1 - t));
      },
      ease.inOutCubic,
    );
    this.setGone(id, true);
  }

  /** Little celebratory hop in place. */
  async cheer(id: string): Promise<void> {
    const v = this.views.get(id);
    if (!v) return;
    const y = v.group.position.y;
    const r = v.group.rotation.y;
    await tweens.add(
      700,
      (t) => {
        v.group.position.y = y + Math.sin(t * Math.PI) * 0.6;
        v.group.rotation.y = r + t * Math.PI * 2;
      },
      ease.inOutQuad,
    );
  }

  update(time: number): void {
    for (const v of this.views.values()) {
      if (v.gone) continue;
      const name = v.spec.token;
      // per-token idle flourishes
      if (name === 'token_ufo') {
        v.model.position.y = 0.08 + Math.sin(time * 2.2 + v.bobPhase) * 0.025;
        v.model.rotation.y = time * 0.8;
      } else if (name === 'token_planet' || name === 'token_gem') {
        v.model.rotation.y = time * 0.6 + v.bobPhase;
      } else if (name === 'token_ghost') {
        v.model.position.y = 0.08 + Math.sin(time * 1.8 + v.bobPhase) * 0.03;
      }
      const ringMat = v.ring.material as THREE.MeshStandardMaterial;
      ringMat.emissiveIntensity = v.spec.id === this.activeId ? 1.4 + Math.sin(time * 4) * 0.5 : 0.7;
    }
    if (this.marker.visible && this.activeId) {
      const v = this.views.get(this.activeId);
      if (v && !v.gone) {
        this.marker.position.set(v.group.position.x, v.group.position.y + 1.05 + Math.sin(time * 3) * 0.07, v.group.position.z);
        this.marker.rotation.y = time * 1.5;
      }
    }
  }
}
