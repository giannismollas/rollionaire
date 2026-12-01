import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Loaded GLB templates (or procedural fallbacks when a file is missing). */
export interface AssetLib {
  tokens: Map<string, THREE.Object3D>;
  house: THREE.Object3D;
  hotel: THREE.Object3D;
  die: THREE.Object3D;
  props: Map<string, THREE.Object3D>;
  fromFiles: { tokens: boolean; buildings: boolean; dice: boolean; props: boolean };
}

const BASE = '/assets/models/';
let libPromise: Promise<AssetLib> | null = null;

export function loadAssets(): Promise<AssetLib> {
  libPromise ??= load();
  return libPromise;
}

async function load(): Promise<AssetLib> {
  const loader = new GLTFLoader();
  const get = (file: string) =>
    loader.loadAsync(`${BASE}${file}?v=${__ASSET_VERSION__}`).then(
      (g) => g.scene,
      () => null,
    );
  const [tokens, buildings, dice, props] = await Promise.all([get('tokens.glb'), get('buildings.glb'), get('dice.glb'), get('props.glb')]);

  const lib: AssetLib = {
    tokens: new Map(),
    house: fallbackHouse(),
    hotel: fallbackHotel(),
    die: fallbackDie(),
    props: new Map(),
    fromFiles: { tokens: !!tokens, buildings: !!buildings, dice: !!dice, props: !!props },
  };

  if (tokens) {
    for (const child of [...tokens.children]) {
      if (child.name.startsWith('token_')) lib.tokens.set(child.name, prepare(child));
    }
  }
  if (buildings) {
    const h = buildings.getObjectByName('house');
    const ho = buildings.getObjectByName('hotel');
    if (h) lib.house = prepare(h);
    if (ho) lib.hotel = prepare(ho);
  }
  if (dice) {
    const d = dice.getObjectByName('die');
    if (d) lib.die = prepare(d, false);
  }
  if (props) {
    for (const child of [...props.children]) lib.props.set(child.name, prepare(child));
  }
  return lib;
}

// ---------------------------------------------------------------- custom (uploaded) token models

const customCache = new Map<string, THREE.Object3D | null>();
const customPending = new Map<string, Promise<THREE.Object3D | null>>();

/**
 * Load an uploaded .glb and normalize it to the token convention (1.0 tall, ≤ 0.8 footprint,
 * centered, resting on y = 0) since uploads are not authored to our pipeline.
 */
export function loadCustomModel(url: string): Promise<THREE.Object3D | null> {
  if (customCache.has(url)) return Promise.resolve(customCache.get(url)!);
  let p = customPending.get(url);
  if (!p) {
    p = new GLTFLoader()
      .loadAsync(url)
      .then((g) => {
        const root = new THREE.Group();
        const inner = g.scene;
        inner.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh) return;
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          const up = mats.map((m) => upgradeMaterial(m as THREE.MeshStandardMaterial));
          mesh.material = Array.isArray(mesh.material) ? up : up[0];
        });
        inner.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(inner);
        const size = box.getSize(new THREE.Vector3());
        const s = Math.min(1 / (size.y || 1), 0.8 / (Math.max(size.x, size.z) || 1));
        inner.scale.multiplyScalar(s);
        inner.position.set(-((box.min.x + box.max.x) / 2) * s, -box.min.y * s, -((box.min.z + box.max.z) / 2) * s);
        root.add(inner);
        customCache.set(url, root);
        return root as THREE.Object3D;
      })
      .catch(() => {
        customCache.set(url, null);
        return null;
      });
    customPending.set(url, p);
  }
  return p;
}

/** Template for a token if it is available right now (built-in or an already-loaded upload). */
export function peekTokenTemplate(lib: AssetLib | null, id: string, modelUrl?: string | null): THREE.Object3D | null {
  if (lib?.tokens.has(id)) return lib.tokens.get(id)!;
  if (modelUrl && customCache.get(modelUrl)) return customCache.get(modelUrl)!;
  return null;
}

/** Template for a token, loading an uploaded model if needed (falls back to the pawn). */
export async function tokenTemplate(id: string, modelUrl?: string | null): Promise<THREE.Object3D> {
  const lib = await loadAssets();
  if (lib.tokens.has(id)) return lib.tokens.get(id)!;
  if (modelUrl) {
    const t = await loadCustomModel(modelUrl);
    if (t) return t;
  }
  return lib.tokens.get('token_pawn') ?? fallbackToken();
}

/** Detach from the loaded scene, upgrade materials and enable shadows. */
function prepare(obj: THREE.Object3D, groundAtZero = true): THREE.Object3D {
  obj.removeFromParent();
  obj.position.set(0, 0, 0);
  obj.updateMatrixWorld(true);
  obj.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const upgraded = mats.map((m) => upgradeMaterial(m as THREE.MeshStandardMaterial));
    mesh.material = Array.isArray(mesh.material) ? upgraded : upgraded[0];
  });
  if (groundAtZero) {
    // Keep the authored X/Z origin (tokens are centered on their vertical axis, the flag on its
    // pole) and only make sure the model rests on y = 0.
    const box = new THREE.Box3().setFromObject(obj);
    const wrapper = new THREE.Group();
    wrapper.name = obj.name;
    obj.position.set(0, -box.min.y, 0);
    wrapper.add(obj);
    return wrapper;
  }
  return obj;
}

function upgradeMaterial(m: THREE.MeshStandardMaterial): THREE.Material {
  if (!m || !(m as THREE.MeshStandardMaterial).isMeshStandardMaterial) return m;
  if ((m as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial) {
    const p = m as unknown as THREE.MeshPhysicalMaterial;
    if (p.transmission > 0) {
      p.thickness = Math.max(p.thickness, 0.3);
      p.roughness = Math.min(p.roughness, 0.15);
    }
    if (p.clearcoat === 0 && p.metalness < 0.5 && p.transmission === 0) {
      p.clearcoat = 0.5;
      p.clearcoatRoughness = 0.3;
    }
    p.envMapIntensity = 1;
    return p;
  }
  const p = new THREE.MeshPhysicalMaterial({
    name: m.name,
    color: m.color,
    roughness: m.roughness,
    metalness: m.metalness,
    emissive: m.emissive,
    emissiveIntensity: m.emissiveIntensity,
    map: m.map,
    normalMap: m.normalMap,
    transparent: m.transparent,
    opacity: m.opacity,
    side: m.side,
    flatShading: m.flatShading,
  });
  if (m.metalness < 0.5) {
    p.clearcoat = 0.45;
    p.clearcoatRoughness = 0.32;
  }
  return p;
}

/** Deep-clone a template with its own materials (so recoloring never leaks). */
export function cloneWithMaterials(src: THREE.Object3D): THREE.Object3D {
  const c = src.clone(true);
  c.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map((m) => m.clone()) : mesh.material.clone();
  });
  return c;
}

/** Recolor every material with the given name. */
export function tintMaterial(obj: THREE.Object3D, name: string, color: THREE.ColorRepresentation, emissive = 0): void {
  obj.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats as THREE.MeshStandardMaterial[]) {
      if (m.name === name || m.name.startsWith(`${name}.`)) {
        m.color.set(color);
        if (emissive > 0) {
          m.emissive.set(color);
          m.emissiveIntensity = emissive;
        }
      }
    }
  });
}

/** Scale an object so its bounding-box height equals `height`. */
export function fitHeight(obj: THREE.Object3D, height: number): void {
  obj.scale.setScalar(1);
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj);
  const h = box.max.y - box.min.y || 1;
  obj.scale.setScalar(height / h);
}

export function fitFootprint(obj: THREE.Object3D, size: number): void {
  obj.scale.setScalar(1);
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj);
  const s = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) || 1;
  obj.scale.setScalar(size / s);
}

// ---------------------------------------------------------------- fallbacks

function phys(color: THREE.ColorRepresentation, name: string, extra: THREE.MeshPhysicalMaterialParameters = {}) {
  return new THREE.MeshPhysicalMaterial({ color, name, roughness: 0.35, clearcoat: 0.5, clearcoatRoughness: 0.3, ...extra });
}

export function fallbackToken(): THREE.Object3D {
  const pts = [
    [0.0, 0.0],
    [0.36, 0.0],
    [0.38, 0.05],
    [0.34, 0.1],
    [0.2, 0.22],
    [0.13, 0.42],
    [0.12, 0.55],
    [0.2, 0.6],
    [0.12, 0.66],
    [0.2, 0.74],
    [0.22, 0.84],
    [0.18, 0.94],
    [0.1, 0.99],
    [0.0, 1.0],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const geo = new THREE.LatheGeometry(pts, 48);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, phys('#EDEDED', 'PlayerColor'));
  mesh.castShadow = mesh.receiveShadow = true;
  const g = new THREE.Group();
  g.name = 'token_fallback';
  g.add(mesh);
  return g;
}

function fallbackHouse(): THREE.Object3D {
  const g = new THREE.Group();
  const walls = new THREE.Mesh(new RoundedBoxGeometry(0.8, 0.6, 0.8, 2, 0.06), phys('#FFF6EA', 'Walls'));
  walls.position.y = 0.3;
  const roofGeo = new THREE.ConeGeometry(0.68, 0.5, 4, 1);
  roofGeo.rotateY(Math.PI / 4);
  const roof = new THREE.Mesh(roofGeo, phys('#FF7EC8', 'Roof'));
  roof.position.y = 0.85;
  const door = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.32, 0.04), phys('#7A4E34', 'Door'));
  door.position.set(0, 0.16, 0.41);
  g.add(walls, roof, door);
  g.traverse((o) => ((o as THREE.Mesh).castShadow = (o as THREE.Mesh).receiveShadow = true));
  return g;
}

function fallbackHotel(): THREE.Object3D {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new RoundedBoxGeometry(1.8, 1.6, 1.0, 2, 0.08), phys('#FFF6EA', 'Walls'));
  body.position.y = 0.8;
  const roof = new THREE.Mesh(new RoundedBoxGeometry(1.95, 0.25, 1.1, 2, 0.08), phys('#FF7EC8', 'Roof'));
  roof.position.y = 1.7;
  const winMat = phys('#BEE9FF', 'Window', { emissive: '#FFE7A3', emissiveIntensity: 0.25 });
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 4; c++) {
      const w = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.24, 0.03), winMat);
      w.position.set(-0.6 + c * 0.4, 0.45 + r * 0.42, 0.51);
      g.add(w);
    }
  }
  g.add(body, roof);
  g.traverse((o) => ((o as THREE.Mesh).castShadow = (o as THREE.Mesh).receiveShadow = true));
  return g;
}

function pipFaceTexture(value: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = '#000000';
  const P: Record<number, [number, number][]> = {
    1: [[0.5, 0.5]],
    2: [
      [0.27, 0.27],
      [0.73, 0.73],
    ],
    3: [
      [0.27, 0.27],
      [0.5, 0.5],
      [0.73, 0.73],
    ],
    4: [
      [0.27, 0.27],
      [0.73, 0.27],
      [0.27, 0.73],
      [0.73, 0.73],
    ],
    5: [
      [0.27, 0.27],
      [0.73, 0.27],
      [0.5, 0.5],
      [0.27, 0.73],
      [0.73, 0.73],
    ],
    6: [
      [0.27, 0.25],
      [0.73, 0.25],
      [0.27, 0.5],
      [0.73, 0.5],
      [0.27, 0.75],
      [0.73, 0.75],
    ],
  };
  for (const [x, y] of P[value]) {
    ctx.beginPath();
    ctx.arc(x * 128, y * 128, 11, 0, Math.PI * 2);
    ctx.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Box die; BoxGeometry face order (+X,-X,+Y,-Y,+Z,-Z) → values (2,5,1,6,3,4). */
function fallbackDie(): THREE.Object3D {
  const values = [2, 5, 1, 6, 3, 4];
  const mats = values.map((v) => {
    const m = phys('#F7F5F0', 'Body');
    m.alphaMap = null;
    m.map = pipFaceTexture(v);
    return m;
  });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mats);
  mesh.castShadow = mesh.receiveShadow = true;
  const g = new THREE.Group();
  g.name = 'die_fallback';
  g.add(mesh);
  return g;
}

export function fallbackTree(color: string): THREE.Object3D {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 0.6, 8), phys('#8A5A3B', 'Trunk', { clearcoat: 0 }));
  trunk.position.y = 0.3;
  const blobs: THREE.BufferGeometry[] = [];
  for (const [x, y, z, r] of [
    [0, 0.95, 0, 0.45],
    [0.25, 0.8, 0.1, 0.3],
    [-0.22, 0.82, -0.08, 0.32],
    [0.05, 1.2, 0.05, 0.3],
  ]) {
    const s = new THREE.IcosahedronGeometry(r, 2);
    s.translate(x, y, z);
    blobs.push(s);
  }
  const canopy = new THREE.Mesh(mergeGeometries(blobs), phys(color, 'Foliage', { clearcoat: 0, roughness: 0.7, flatShading: true }));
  g.add(trunk, canopy);
  g.traverse((o) => ((o as THREE.Mesh).castShadow = (o as THREE.Mesh).receiveShadow = true));
  return g;
}

export function fallbackCloud(): THREE.Object3D {
  const blobs: THREE.BufferGeometry[] = [];
  for (const [x, y, z, r] of [
    [0, 0, 0, 0.55],
    [0.55, -0.08, 0.1, 0.42],
    [-0.55, -0.1, -0.05, 0.4],
    [0.2, 0.25, -0.1, 0.42],
    [-0.25, 0.2, 0.15, 0.38],
  ]) {
    const s = new THREE.IcosahedronGeometry(r, 3);
    s.translate(x, y, z);
    blobs.push(s);
  }
  const m = new THREE.Mesh(mergeGeometries(blobs), new THREE.MeshStandardMaterial({ name: 'Cloud', color: '#ffffff', roughness: 0.95 }));
  const g = new THREE.Group();
  g.add(m);
  return g;
}
