import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { cloneWithMaterials, fallbackCloud, fallbackTree, fitHeight, tintMaterial, type AssetLib } from './assets';
import type { BoardTheme } from './themes';

const ISLAND_R = 10.8;
const GRASS_Y = -0.48;

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

/** Radius wobble so the island is organic rather than a perfect circle. */
function wobble(a: number): number {
  return 1 + Math.sin(a * 3 + 0.4) * 0.03 + Math.sin(a * 7 + 1.3) * 0.018 + Math.sin(a * 13) * 0.008;
}

export class Environment {
  readonly root = new THREE.Group();
  readonly sun: THREE.DirectionalLight;
  private hemi: THREE.HemisphereLight;
  private fill: THREE.DirectionalLight;
  private skyTex: THREE.CanvasTexture | null = null;
  private grassMat = new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: false });
  private grassEdgeMat = new THREE.MeshStandardMaterial({ roughness: 0.95, side: THREE.DoubleSide });
  private rockMat = new THREE.MeshStandardMaterial({ roughness: 0.95, vertexColors: true, flatShading: true });
  private rockGeo: THREE.BufferGeometry;
  private props = new THREE.Group();
  private clouds: { obj: THREE.Object3D; speed: number; radius: number; angle: number; y: number }[] = [];
  private cloudGroup = new THREE.Group();
  private stars: THREE.Points | null = null;
  private assets: AssetLib | null = null;
  private theme: BoardTheme | null = null;
  private envRT: THREE.WebGLRenderTarget | null = null;

  constructor(
    private scene: THREE.Scene,
    private renderer: THREE.WebGLRenderer,
  ) {
    this.root.name = 'environment';
    this.hemi = new THREE.HemisphereLight('#ffffff', '#888888', 1);
    this.sun = new THREE.DirectionalLight('#ffffff', 2.5);
    this.sun.position.set(9, 18, 7);
    this.sun.target.position.set(0, 0, 0);
    this.sun.castShadow = true;
    const cam = this.sun.shadow.camera;
    cam.left = -12;
    cam.right = 12;
    cam.top = 12;
    cam.bottom = -12;
    cam.near = 2;
    cam.far = 50;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.025;
    this.sun.shadow.radius = 3;
    this.sun.shadow.blurSamples = 10;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.fill = new THREE.DirectionalLight('#ffffff', 0.4);
    this.fill.position.set(-10, 8, -6);
    this.root.add(this.hemi, this.sun, this.sun.target, this.fill);

    // Island: grass cap + faceted rock underneath
    const grass = new THREE.Mesh(this.grassCap(), this.grassMat);
    grass.receiveShadow = true;
    const edge = new THREE.Mesh(this.grassEdge(), this.grassEdgeMat);
    edge.receiveShadow = true;
    this.rockGeo = this.rockBody();
    const rock = new THREE.Mesh(this.rockGeo, this.rockMat);
    rock.receiveShadow = true;
    this.root.add(grass, edge, rock, this.props, this.cloudGroup);

    const pmrem = new THREE.PMREMGenerator(renderer);
    this.envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = this.envRT.texture;
    pmrem.dispose();
  }

  private grassCap(): THREE.BufferGeometry {
    const seg = 128;
    const shape = new THREE.Shape();
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      const r = ISLAND_R * wobble(a);
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (i === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    }
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.28, bevelEnabled: true, bevelThickness: 0.12, bevelSize: 0.16, bevelSegments: 4, curveSegments: 4 });
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, GRASS_Y - 0.28 - 0.12, 0);
    geo.computeVertexNormals();
    return geo;
  }

  private grassEdge(): THREE.BufferGeometry {
    // a slightly darker band hanging below the grass rim
    const seg = 128;
    const pos: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      const r = ISLAND_R * wobble(a) + 0.12;
      const drip = 0.35 + Math.max(0, Math.sin(a * 9) * 0.25 + Math.sin(a * 23) * 0.12);
      pos.push(Math.cos(a) * r, GRASS_Y - 0.4, Math.sin(a) * r);
      pos.push(Math.cos(a) * (r - 0.05), GRASS_Y - 0.4 - drip, Math.sin(a) * (r - 0.05));
      if (i < seg) {
        const k = i * 2;
        idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
  }

  private rockBody(): THREE.BufferGeometry {
    const rand = rng(7);
    const rings = 9;
    const seg = 40;
    const profile = [
      [ISLAND_R * 0.99, -0.85],
      [ISLAND_R * 0.93, -1.6],
      [ISLAND_R * 0.82, -2.5],
      [ISLAND_R * 0.66, -3.5],
      [ISLAND_R * 0.5, -4.5],
      [ISLAND_R * 0.34, -5.6],
      [ISLAND_R * 0.2, -6.7],
      [ISLAND_R * 0.09, -7.7],
      [0.2, -8.4],
    ];
    const pos: number[] = [];
    for (let r = 0; r < rings; r++) {
      const [rad, y] = profile[r];
      for (let s = 0; s < seg; s++) {
        const a = (s / seg) * Math.PI * 2 + (r % 2) * (Math.PI / seg);
        const jitter = r === 0 ? 0 : (rand() - 0.5) * 0.9;
        const rr = rad * wobble(a) + jitter;
        pos.push(Math.cos(a) * rr, y + (r === 0 ? 0 : (rand() - 0.5) * 0.4), Math.sin(a) * rr);
      }
    }
    const idx: number[] = [];
    for (let r = 0; r < rings - 1; r++) {
      for (let s = 0; s < seg; s++) {
        const a = r * seg + s;
        const b = r * seg + ((s + 1) % seg);
        const c = (r + 1) * seg + s;
        const d = (r + 1) * seg + ((s + 1) % seg);
        idx.push(a, b, c, b, d, c);
      }
    }
    let geo: THREE.BufferGeometry = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo = geo.toNonIndexed();
    geo.computeVertexNormals();
    geo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count * 3), 3));
    return geo;
  }

  private paintRock(top: string, bottom: string): void {
    const pos = this.rockGeo.attributes.position;
    const col = this.rockGeo.attributes.color as THREE.BufferAttribute;
    const a = new THREE.Color(top);
    const b = new THREE.Color(bottom);
    const c = new THREE.Color();
    const rand = rng(11);
    for (let i = 0; i < pos.count; i += 3) {
      const y = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
      const t = THREE.MathUtils.clamp((-y - 0.8) / 7.4, 0, 1);
      // strata bands + per-face variation for a faceted, hand-made look
      const band = Math.sin(y * 2.4) * 0.06 + (rand() - 0.5) * 0.08;
      c.copy(a).lerp(b, Math.min(1, Math.max(0, t + band)));
      for (let k = 0; k < 3; k++) col.setXYZ(i + k, c.r, c.g, c.b);
    }
    col.needsUpdate = true;
  }

  setAssets(lib: AssetLib): void {
    this.assets = lib;
    if (this.theme) this.populate(this.theme);
  }

  apply(theme: BoardTheme): void {
    this.theme = theme;
    // sky
    const c = document.createElement('canvas');
    c.width = 4;
    c.height = 512;
    const ctx = c.getContext('2d')!;
    const g = ctx.createLinearGradient(0, 0, 0, 512);
    g.addColorStop(0, theme.skyTop);
    g.addColorStop(0.55, theme.skyMid);
    g.addColorStop(1, theme.skyBottom);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 4, 512);
    this.skyTex?.dispose();
    this.skyTex = new THREE.CanvasTexture(c);
    this.skyTex.colorSpace = THREE.SRGBColorSpace;
    this.scene.background = this.skyTex;
    this.scene.fog = new THREE.Fog(theme.fog, 34, 90);
    this.scene.environmentIntensity = theme.env;

    this.hemi.color.set(theme.hemiSky);
    this.hemi.groundColor.set(theme.hemiGround);
    this.hemi.intensity = theme.hemi;
    this.sun.color.set(theme.sun);
    this.sun.intensity = theme.sunIntensity;
    this.fill.intensity = theme.board.glow ? 0.25 : 0.45;

    this.grassMat.color.set(theme.grass);
    this.grassEdgeMat.color.set(theme.grassEdge);
    this.paintRock(theme.rockTop, theme.rockBottom);

    this.populate(theme);
    this.setStars(theme.stars);
  }

  private populate(theme: BoardTheme): void {
    this.props.clear();
    this.cloudGroup.clear();
    this.clouds = [];
    const rand = rng(42);
    const lib = this.assets;
    const pick = (name: string): THREE.Object3D | null => {
      const t = lib?.props.get(name);
      return t ? cloneWithMaterials(t) : null;
    };

    // Decoration ring between the board edge and the island rim
    const placed: THREE.Vector2[] = [];
    const tries = 400;
    let count = 0;
    for (let i = 0; i < tries && count < 46; i++) {
      const a = rand() * Math.PI * 2;
      const r = 7.0 + rand() * (ISLAND_R * wobble(a) - 7.6);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      if (Math.abs(x) < 7.1 && Math.abs(z) < 7.1) continue; // keep off the board
      const p = new THREE.Vector2(x, z);
      if (placed.some((q) => q.distanceTo(p) < 0.95)) continue;
      placed.push(p);
      count++;
      // tall things only on the far half so they never hide the board from the default view
      const far = z < -2 || Math.abs(x) > 8.6;
      const roll = rand();
      let obj: THREE.Object3D | null = null;
      let h = 1;
      if (far && roll < 0.45) {
        const kind = rand() < 0.5 ? 'tree_round' : 'tree_pine';
        obj = pick(kind) ?? fallbackTree(theme.foliage[0]);
        h = 1.1 + rand() * 0.9;
      } else if (roll < 0.7) {
        obj = pick('bush') ?? fallbackTree(theme.foliage[1]);
        h = 0.35 + rand() * 0.3;
      } else if (roll < 0.86) {
        obj = pick('rock');
        h = 0.25 + rand() * 0.35;
      } else {
        obj = pick('tree_round') ?? fallbackTree(theme.foliage[2]);
        h = far ? 1.2 : 0.7;
      }
      if (!obj) continue;
      fitHeight(obj, h);
      obj.position.set(x, GRASS_Y + 0.02, z);
      obj.rotation.y = rand() * Math.PI * 2;
      tintMaterial(obj, 'Foliage', theme.foliage[Math.floor(rand() * theme.foliage.length)], theme.board.glow ? 0.7 : 0);
      tintMaterial(obj, 'Trunk', theme.trunk);
      tintMaterial(obj, 'Rock', theme.rock);
      obj.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          o.castShadow = true;
          o.receiveShadow = true;
        }
      });
      this.props.add(obj);
    }

    // Lamps at the four corners
    const lamp = lib?.props.get('lamp');
    if (lamp) {
      for (const [x, z] of [
        [7.25, 7.25],
        [-7.25, 7.25],
        [-7.25, -7.25],
        [7.25, -7.25],
      ]) {
        const l = cloneWithMaterials(lamp);
        fitHeight(l, 1.1);
        l.position.set(x, GRASS_Y + 0.02, z);
        tintMaterial(l, 'Emissive', theme.board.glow ? '#FF4FD8' : '#FFE7A3', theme.lamps);
        l.traverse((o) => ((o as THREE.Mesh).castShadow = true));
        this.props.add(l);
      }
    }

    // Clouds drifting around and below the island
    for (let i = 0; i < 14; i++) {
      const obj = pick('cloud') ?? fallbackCloud();
      const s = 1.2 + rand() * 2.2;
      obj.scale.setScalar(s);
      obj.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const m = mesh.material as THREE.MeshStandardMaterial;
        m.color.set(theme.cloud);
        m.transparent = theme.cloudOpacity < 1;
        m.opacity = theme.cloudOpacity;
        m.depthWrite = theme.cloudOpacity >= 1;
        m.emissive?.set(theme.cloud);
        if (m.emissive) m.emissiveIntensity = theme.board.glow ? 0.25 : 0.12;
      });
      const radius = 15 + rand() * 12;
      const angle = rand() * Math.PI * 2;
      const y = -9 + rand() * 9;
      this.clouds.push({ obj, speed: (0.008 + rand() * 0.012) * (rand() < 0.5 ? 1 : -1), radius, angle, y });
      this.cloudGroup.add(obj);
    }
  }

  private setStars(on: boolean): void {
    if (this.stars) {
      this.root.remove(this.stars);
      this.stars.geometry.dispose();
      this.stars = null;
    }
    if (!on) return;
    const rand = rng(3);
    const n = 900;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const u = rand() * 2 - 1;
      const th = rand() * Math.PI * 2;
      const r = 70;
      const s = Math.sqrt(1 - u * u);
      pos[i * 3] = Math.cos(th) * s * r;
      pos[i * 3 + 1] = Math.abs(u) * r * 0.9 - 8;
      pos[i * 3 + 2] = Math.sin(th) * s * r;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.stars = new THREE.Points(geo, new THREE.PointsMaterial({ color: '#ffffff', size: 0.35, sizeAttenuation: true, transparent: true, opacity: 0.9, fog: false }));
    this.root.add(this.stars);
  }

  setShadows(enabled: boolean, size: number): void {
    this.sun.castShadow = enabled;
    if (this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null as unknown as THREE.WebGLRenderTarget;
    }
  }

  update(time: number, dt: number): void {
    for (const c of this.clouds) {
      c.angle += c.speed * dt;
      c.obj.position.set(Math.cos(c.angle) * c.radius, c.y + Math.sin(time * 0.3 + c.radius) * 0.3, Math.sin(c.angle) * c.radius);
    }
    if (this.stars) (this.stars.material as THREE.PointsMaterial).opacity = 0.75 + Math.sin(time * 1.3) * 0.15;
  }
}
