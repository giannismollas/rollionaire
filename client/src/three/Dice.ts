import * as THREE from 'three';
import { ANIM } from '@shared/timing';
import type { DiceMaterialDef, DiceSkinDef } from '@shared/skins';
import { diceDef } from '../lib/catalog';
import { cloneWithMaterials, type AssetLib } from './assets';
import { CENTER_TOP } from './layout';
import { ease, tweens } from './tween';

const SIZE = 0.44;

/** Local face normal for each value (matches the GLB/fallback die). */
const FACE: Record<number, THREE.Vector3> = {
  1: new THREE.Vector3(0, 1, 0),
  6: new THREE.Vector3(0, -1, 0),
  2: new THREE.Vector3(1, 0, 0),
  5: new THREE.Vector3(-1, 0, 0),
  3: new THREE.Vector3(0, 0, 1),
  4: new THREE.Vector3(0, 0, -1),
};

interface SkinDef {
  body: THREE.MeshPhysicalMaterialParameters;
  pips: THREE.MeshPhysicalMaterialParameters;
}

function toParams(m: DiceMaterialDef): THREE.MeshPhysicalMaterialParameters {
  const p: THREE.MeshPhysicalMaterialParameters = {
    color: m.color,
    roughness: m.roughness ?? 0.35,
    metalness: m.metalness ?? 0,
    clearcoat: m.clearcoat ?? 0,
    clearcoatRoughness: m.clearcoatRoughness ?? 0.2,
  };
  if (m.transmission) {
    p.transmission = m.transmission;
    p.thickness = m.thickness ?? 0.5;
    p.ior = m.ior ?? 1.5;
  }
  if (m.iridescence) {
    p.iridescence = m.iridescence;
    p.iridescenceIOR = 1.35;
    p.iridescenceThicknessMinimum = 200;
    p.iridescenceThicknessMaximum = 600;
  }
  if (m.emissive) {
    p.emissive = new THREE.Color(m.emissive);
    p.emissiveIntensity = m.emissiveIntensity ?? 1;
  }
  if (m.attenuationColor) {
    p.attenuationColor = new THREE.Color(m.attenuationColor);
    p.attenuationDistance = m.attenuationDistance ?? 1;
  }
  return p;
}

/** Material parameters for a dice skin definition (built-in, admin-made or a draft). */
export function diceMaterialsFromDef(def: DiceSkinDef): SkinDef {
  return { body: toParams(def.body), pips: toParams(def.pips) };
}

export function diceMaterials(id: string): SkinDef {
  return diceMaterialsFromDef(diceDef(id));
}

export class Dice {
  readonly root = new THREE.Group();
  private dice: THREE.Object3D[] = [];
  private assets: AssetLib | null = null;
  private skin = 'dice_classic';
  private rolling = false;

  constructor() {
    this.root.name = 'dice';
    this.root.visible = false;
  }

  setAssets(lib: AssetLib): void {
    this.assets = lib;
    for (const d of this.dice) this.root.remove(d);
    this.dice = [0, 1].map(() => {
      const d = cloneWithMaterials(lib.die);
      d.scale.setScalar(SIZE);
      d.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          o.castShadow = true;
          o.receiveShadow = true;
        }
      });
      this.root.add(d);
      return d;
    });
    const s = this.skin;
    this.skin = '';
    this.setSkin(s);
    this.rest([5, 2]);
  }

  setSkin(id: string): void {
    if (!this.assets || id === this.skin) return;
    this.skin = id;
    const def = diceMaterials(id);
    for (const d of this.dice) {
      d.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const apply = (m: THREE.Material) => {
          const isPips = m.name.startsWith('Pips');
          const params = isPips ? def.pips : def.body;
          const map = (m as THREE.MeshStandardMaterial).map ?? null;
          const next = new THREE.MeshPhysicalMaterial({ name: m.name, map, ...params });
          if (map && !isPips) next.color.set(params.color ?? '#ffffff');
          return next;
        };
        mesh.material = Array.isArray(mesh.material) ? mesh.material.map(apply) : apply(mesh.material);
      });
    }
  }

  private orientation(value: number, yaw: number): THREE.Quaternion {
    const q = new THREE.Quaternion().setFromUnitVectors(FACE[value], new THREE.Vector3(0, 1, 0));
    return new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw).multiply(q);
  }

  /** Show dice at rest with the given values (no animation). */
  rest(values: [number, number]): void {
    this.dice.forEach((d, i) => {
      d.position.set(i === 0 ? -0.36 : 0.36, CENTER_TOP + SIZE / 2, 0.55 + (i === 0 ? 0.08 : -0.06));
      d.quaternion.copy(this.orientation(values[i], i === 0 ? 0.3 : -0.4));
    });
  }

  show(visible: boolean): void {
    this.root.visible = visible;
  }

  /** Throw both dice from `from` so they land showing `values`. */
  async roll(values: [number, number], from: THREE.Vector3, skin?: string): Promise<void> {
    if (skin) this.setSkin(skin);
    if (!this.dice.length) return;
    this.root.visible = true;
    this.rolling = true;
    const duration = ANIM.roll - 150;
    const promises = this.dice.map((d, i) => {
      const start = from.clone().add(new THREE.Vector3((i - 0.5) * 0.5, 1.6 + i * 0.2, 0));
      const end = new THREE.Vector3((i === 0 ? -0.38 : 0.38) + (Math.random() - 0.5) * 0.5, CENTER_TOP + SIZE / 2, 0.45 + (Math.random() - 0.5) * 0.7);
      const travel = new THREE.Vector3().subVectors(end, start).setY(0).normalize();
      const axis = new THREE.Vector3(travel.z, 0, -travel.x).normalize();
      if (axis.lengthSq() < 0.1) axis.set(1, 0, 0);
      axis.applyAxisAngle(new THREE.Vector3(0, 1, 0), (Math.random() - 0.5) * 0.8);
      const finalQ = this.orientation(values[i], Math.random() * Math.PI * 2);
      const spin = Math.PI * (5 + Math.random() * 2);
      const tmp = new THREE.Quaternion();
      // flight with two decaying bounces
      const arcs = [
        { t0: 0, t1: 0.52, h: 1.0 },
        { t0: 0.52, t1: 0.78, h: 0.38 },
        { t0: 0.78, t1: 0.92, h: 0.12 },
      ];
      return tweens.add(
        duration + i * 60,
        (t) => {
          const k = ease.outQuad(Math.min(1, t / 0.92));
          d.position.lerpVectors(start, end, k);
          let y = end.y;
          if (t < arcs[0].t1) {
            // falling in from the throw height
            const u = t / arcs[0].t1;
            y = THREE.MathUtils.lerp(start.y, end.y, u * u) + Math.sin(u * Math.PI) * 0.6;
          } else {
            for (const a of arcs.slice(1)) {
              if (t >= a.t0 && t < a.t1) {
                const u = (t - a.t0) / (a.t1 - a.t0);
                y = end.y + Math.sin(u * Math.PI) * a.h;
              }
            }
          }
          d.position.y = y;
          const angle = spin * Math.pow(1 - Math.min(1, t / 0.96), 2.2);
          tmp.setFromAxisAngle(axis, angle);
          d.quaternion.copy(finalQ).premultiply(tmp);
        },
        ease.linear,
      );
    });
    await Promise.all(promises);
    this.rolling = false;
  }

  get busy(): boolean {
    return this.rolling;
  }
}
