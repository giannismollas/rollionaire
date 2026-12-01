import * as THREE from 'three';
import { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { DEFAULT_CELEBRATION, type CelebrationDef, type ParticleShape, type TrailDef } from '@shared/skins';

interface BurstOpts {
  shape: ParticleShape;
  colors: string[];
  count: number;
  power: number;
  life: number;
  gravity: number;
  drag: number;
  spread: number;
  up: number;
  scale: number;
  glow?: boolean;
}

interface Burst {
  mesh: THREE.InstancedMesh;
  vel: THREE.Vector3[];
  spin: THREE.Vector3[];
  rot: THREE.Euler[];
  pos: THREE.Vector3[];
  age: number;
  life: number;
  gravity: number;
  drag: number;
  scale: number;
  floor: boolean;
}

function starShape(points = 5, outer = 1, inner = 0.45): THREE.Shape {
  const s = new THREE.Shape();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = (i / (points * 2)) * Math.PI * 2 - Math.PI / 2;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) s.moveTo(x, y);
    else s.lineTo(x, y);
  }
  s.closePath();
  return s;
}

function heartShape(): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(0, -0.9);
  s.bezierCurveTo(-1.2, -0.1, -1.0, 0.9, -0.5, 0.9);
  s.bezierCurveTo(-0.2, 0.9, 0, 0.6, 0, 0.45);
  s.bezierCurveTo(0, 0.6, 0.2, 0.9, 0.5, 0.9);
  s.bezierCurveTo(1.0, 0.9, 1.2, -0.1, 0, -0.9);
  return s;
}

function leafShape(): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(0, -1);
  s.quadraticCurveTo(0.8, 0, 0, 1);
  s.quadraticCurveTo(-0.8, 0, 0, -1);
  return s;
}

const geoCache = new Map<ParticleShape, THREE.BufferGeometry>();
function geometryFor(shape: ParticleShape): THREE.BufferGeometry {
  let g = geoCache.get(shape);
  if (g) return g;
  switch (shape) {
    case 'spark':
      g = new THREE.OctahedronGeometry(0.045);
      break;
    case 'heart':
      g = new THREE.ExtrudeGeometry(heartShape(), { depth: 0.25, bevelEnabled: false });
      g.center();
      g.scale(0.06, 0.06, 0.06);
      break;
    case 'star':
      g = new THREE.ExtrudeGeometry(starShape(), { depth: 0.3, bevelEnabled: false });
      g.center();
      g.scale(0.06, 0.06, 0.06);
      break;
    case 'leaf':
      g = new THREE.ShapeGeometry(leafShape());
      g.scale(0.05, 0.08, 0.05);
      break;
    case 'coin':
      g = new THREE.CylinderGeometry(0.06, 0.06, 0.014, 18);
      g.rotateX(Math.PI / 2);
      break;
    case 'bubble':
      g = new THREE.SphereGeometry(0.05, 12, 8);
      break;
    case 'bill':
      g = new THREE.PlaneGeometry(0.17, 0.08);
      break;
    default:
      g = new THREE.PlaneGeometry(0.07, 0.12);
  }
  geoCache.set(shape, g);
  return g;
}

/** Floating HTML labels (money popups, emotes) and particle effects. */
export class Fx {
  readonly root = new THREE.Group();
  private bursts: Burst[] = [];
  private dummy = new THREE.Object3D();

  constructor() {
    this.root.name = 'fx';
  }

  /** A short-lived label that floats up from a world position. */
  label(at: THREE.Vector3, html: string, className = '', duration = 1700): void {
    const el = document.createElement('div');
    el.className = `fx-label ${className}`;
    el.innerHTML = html;
    el.style.setProperty('--fx-dur', `${duration}ms`);
    const obj = new CSS2DObject(el);
    obj.position.copy(at);
    this.root.add(obj);
    window.setTimeout(() => {
      this.root.remove(obj);
      el.remove();
    }, duration + 50);
  }

  money(at: THREE.Vector3, delta: number): void {
    const sign = delta >= 0 ? '+' : '−';
    this.label(at.clone().setY(at.y + 1.0), `${sign}$${Math.abs(delta).toLocaleString('en-US')}`, delta >= 0 ? 'fx-gain' : 'fx-loss');
  }

  emote(at: THREE.Vector3, glyph: string, imageUrl?: string | null): void {
    const html = imageUrl ? `<img src="${encodeURI(imageUrl)}" alt="" class="fx-emote-img" />` : glyph;
    this.label(at.clone().setY(at.y + 1.25), html, 'fx-emote', 2400);
  }

  banner(at: THREE.Vector3, text: string, className = ''): void {
    this.label(at.clone().setY(at.y + 1.4), text, `fx-banner ${className}`, 1900);
  }

  /** Celebration burst (purchases, wins). */
  celebrate(at: THREE.Vector3, def: CelebrationDef = DEFAULT_CELEBRATION, count = 140, power = 1): void {
    const heavy = def.shape === 'coin' || def.shape === 'bill';
    this.burst(at, {
      shape: def.shape,
      colors: def.colors,
      glow: def.glow,
      count,
      power,
      life: 2.6,
      gravity: heavy ? -11 : -9.5,
      drag: def.shape === 'bill' || def.shape === 'confetti' || def.shape === 'leaf' ? 1.6 : 0.9,
      spread: 0.6,
      up: 1,
      scale: def.shape === 'bill' ? 1.2 : 1,
    });
  }

  /** Back-compat: classic confetti. */
  confetti(at: THREE.Vector3, count = 140, power = 1): void {
    this.celebrate(at, DEFAULT_CELEBRATION, count, power);
  }

  /** A few particles left behind a hopping token. */
  trail(at: THREE.Vector3, def: TrailDef): void {
    const floaty = def.shape === 'bubble' || def.shape === 'spark' || def.shape === 'star' || def.shape === 'heart';
    this.burst(at.clone().setY(at.y + 0.15), {
      shape: def.shape,
      colors: def.colors,
      glow: def.glow,
      count: 7,
      power: 0.35,
      life: 1.1,
      gravity: floaty ? 1.2 : -4,
      drag: 2.2,
      spread: 0.5,
      up: floaty ? 0.6 : 0.9,
      scale: 0.8,
    });
  }

  private burst(at: THREE.Vector3, o: BurstOpts): void {
    const mat = o.glow
      ? new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false })
      : new THREE.MeshStandardMaterial({
          side: THREE.DoubleSide,
          roughness: o.shape === 'coin' ? 0.25 : 0.5,
          metalness: o.shape === 'coin' ? 0.8 : 0,
          transparent: o.shape === 'bubble',
          opacity: o.shape === 'bubble' ? 0.55 : 1,
        });
    const mesh = new THREE.InstancedMesh(geometryFor(o.shape), mat, o.count);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    const color = new THREE.Color();
    const b: Burst = { mesh, vel: [], spin: [], rot: [], pos: [], age: 0, life: o.life, gravity: o.gravity, drag: o.drag, scale: o.scale, floor: o.gravity < 0 };
    for (let i = 0; i < o.count; i++) {
      color.set(o.colors[i % o.colors.length]);
      if (o.glow) color.multiplyScalar(1.6);
      mesh.setColorAt(i, color);
      const a = Math.random() * Math.PI * 2;
      const s = (1.5 + Math.random() * 3) * o.power;
      b.vel.push(new THREE.Vector3(Math.cos(a) * s * o.spread, (4 + Math.random() * 4) * o.power * o.up, Math.sin(a) * s * o.spread));
      const spinScale = o.shape === 'bubble' ? 0.5 : 10;
      b.spin.push(new THREE.Vector3(Math.random() * spinScale, Math.random() * spinScale, Math.random() * spinScale));
      b.rot.push(new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6));
      b.pos.push(at.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.3, 0.2, (Math.random() - 0.5) * 0.3)));
    }
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    this.bursts.push(b);
    this.root.add(mesh);
  }

  update(dt: number): void {
    if (!this.bursts.length) return;
    for (const b of this.bursts) {
      b.age += dt;
      for (let i = 0; i < b.vel.length; i++) {
        const v = b.vel[i];
        v.y += b.gravity * dt;
        v.multiplyScalar(1 - b.drag * dt);
        if (v.y < -1.8) v.y = -1.8;
        b.pos[i].addScaledVector(v, dt);
        if (b.floor && b.pos[i].y < 0.16) {
          b.pos[i].y = 0.16;
          v.set(0, 0, 0);
        }
        b.rot[i].x += b.spin[i].x * dt;
        b.rot[i].y += b.spin[i].y * dt;
        b.rot[i].z += b.spin[i].z * dt;
        this.dummy.position.copy(b.pos[i]);
        this.dummy.rotation.copy(b.rot[i]);
        const fadeWindow = Math.min(0.6, b.life * 0.4);
        const fade = b.age > b.life - fadeWindow ? Math.max(0, (b.life - b.age) / fadeWindow) : Math.min(1, b.age * 8);
        this.dummy.scale.setScalar(fade * b.scale);
        this.dummy.updateMatrix();
        b.mesh.setMatrixAt(i, this.dummy.matrix);
      }
      b.mesh.instanceMatrix.needsUpdate = true;
    }
    const dead = this.bursts.filter((b) => b.age >= b.life);
    for (const b of dead) {
      this.root.remove(b.mesh);
      b.mesh.dispose();
      (b.mesh.material as THREE.Material).dispose();
    }
    this.bursts = this.bursts.filter((b) => b.age < b.life);
  }
}
