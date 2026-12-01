import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { useEffect, useState } from 'react';
import type { DiceSkinDef } from '@shared/skins';
import { cloneWithMaterials, fitHeight, loadAssets, loadCustomModel, tintMaterial, tokenTemplate } from './assets';
import { diceMaterials, diceMaterialsFromDef } from './Dice';
import { getItem, useCatalog } from '../lib/catalog';

const SIZE = 256;
let renderer: THREE.WebGLRenderer | null = null;
let scene: THREE.Scene;
let camera: THREE.PerspectiveCamera;
const cache = new Map<string, string>();
const pending = new Map<string, Promise<string>>();
let chain: Promise<unknown> = Promise.resolve();

function setup(): void {
  if (renderer) return;
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(SIZE, SIZE, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.9;
  pmrem.dispose();
  const key = new THREE.DirectionalLight('#ffffff', 2.2);
  key.position.set(2, 4, 3);
  const rim = new THREE.DirectionalLight('#C9B6FF', 1.2);
  rim.position.set(-3, 2, -2);
  scene.add(key, rim, new THREE.HemisphereLight('#ffffff', '#6b5b9a', 0.8));
  camera = new THREE.PerspectiveCamera(28, 1, 0.1, 50);
}

function frame(obj: THREE.Object3D, elevation = 0.42): void {
  const box = new THREE.Box3().setFromObject(obj);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const radius = Math.max(size.x, size.y, size.z) * 0.62;
  const dist = radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2));
  camera.position.set(center.x + dist * 0.55, center.y + dist * elevation, center.z + dist * 0.85);
  camera.lookAt(center);
}

function snapshot(obj: THREE.Object3D, elevation?: number): string {
  setup();
  scene.add(obj);
  frame(obj, elevation);
  renderer!.render(scene, camera);
  const url = renderer!.domElement.toDataURL('image/png');
  scene.remove(obj);
  return url;
}

/** Serialize renders so the shared renderer is never used concurrently. */
function queued(key: string, make: () => Promise<THREE.Object3D>, elevation?: number, useCache = true): Promise<string> {
  const hit = useCache ? cache.get(key) : undefined;
  if (hit) return Promise.resolve(hit);
  let p = useCache ? pending.get(key) : undefined;
  if (!p) {
    p = (chain = chain.then(async () => {
      const obj = await make();
      const url = snapshot(obj, elevation);
      if (useCache) cache.set(key, url);
      return url;
    })) as Promise<string>;
    if (useCache) pending.set(key, p);
  }
  return p;
}

async function tokenObject(tokenId: string, color: string, modelUrl?: string | null): Promise<THREE.Object3D> {
  const tpl = await tokenTemplate(tokenId, modelUrl ?? getItem(tokenId)?.modelUrl);
  const obj = cloneWithMaterials(tpl);
  tintMaterial(obj, 'PlayerColor', color);
  fitHeight(obj, 1);
  obj.rotation.y = -0.35;
  return obj;
}

export function tokenThumb(tokenId: string, color = '#EDEDED'): Promise<string> {
  const url = getItem(tokenId)?.modelUrl ?? '';
  return queued(`token|${tokenId}|${color}|${url}`, () => tokenObject(tokenId, color));
}

/** Preview of an uploaded model that is not in the catalog yet (admin panel). */
export function modelPreview(modelUrl: string, color = '#9B6BFF'): Promise<string> {
  return queued(
    `model|${modelUrl}|${color}`,
    async () => {
      const tpl = await loadCustomModel(modelUrl);
      if (!tpl) throw new Error('Could not load that model');
      const obj = cloneWithMaterials(tpl);
      tintMaterial(obj, 'PlayerColor', color);
      obj.rotation.y = -0.35;
      return obj;
    },
    undefined,
    true,
  );
}

function applyDiceMaterials(d: THREE.Object3D, def: ReturnType<typeof diceMaterials>): void {
  d.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const apply = (m: THREE.Material) =>
      new THREE.MeshPhysicalMaterial({ name: m.name, map: (m as THREE.MeshStandardMaterial).map ?? null, ...(m.name.startsWith('Pips') ? def.pips : def.body) });
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(apply) : apply(mesh.material);
  });
}

async function diceObject(def: ReturnType<typeof diceMaterials>): Promise<THREE.Object3D> {
  const lib = await loadAssets();
  const g = new THREE.Group();
  [0, 1].forEach((i) => {
    const d = cloneWithMaterials(lib.die);
    applyDiceMaterials(d, def);
    d.position.set(i === 0 ? -0.62 : 0.62, i === 0 ? 0 : 0.05, i === 0 ? 0.2 : -0.2);
    d.rotation.set(i === 0 ? 0.4 : -0.3, i === 0 ? 0.5 : -0.7, i === 0 ? 0.15 : 0.6);
    g.add(d);
  });
  return g;
}

export function diceThumb(skinId: string): Promise<string> {
  const version = useCatalog.getState().version;
  return queued(`dice|${skinId}|${version}`, () => diceObject(diceMaterials(skinId)), 0.55);
}

/** Uncached preview for an unsaved dice definition (admin editor). */
export function diceDraftThumb(def: DiceSkinDef): Promise<string> {
  return queued(`draft|${JSON.stringify(def)}`, () => diceObject(diceMaterialsFromDef(def)), 0.55, false);
}

/** React hook: thumbnail data URL for a token or dice skin. */
export function useThumb(kind: 'token' | 'dice', id: string | undefined, color?: string): string | null {
  const version = useCatalog((s) => s.version);
  const modelUrl = useCatalog((s) => (id ? s.byId[id]?.modelUrl : null));
  const key = kind === 'token' ? `token|${id}|${color ?? '#EDEDED'}|${modelUrl ?? ''}` : `dice|${id}|${version}`;
  const [url, setUrl] = useState<string | null>(() => cache.get(key) ?? null);
  useEffect(() => {
    if (!id) return;
    let alive = true;
    const hit = cache.get(key);
    if (hit) {
      setUrl(hit);
      return;
    }
    (kind === 'token' ? tokenThumb(id, color) : diceThumb(id)).then((u) => alive && setUrl(u)).catch(() => {});
    return () => {
      alive = false;
    };
  }, [key, kind, id, color]);
  return url;
}

/** Live spinning preview drawn into a 2D canvas (shares the offscreen WebGL context). */
export function startSpinPreview(canvas: HTMLCanvasElement, kind: 'token' | 'dice', id: string, color?: string): () => void {
  let stop = false;
  const ctx = canvas.getContext('2d')!;
  void (async () => {
    const obj: THREE.Object3D = kind === 'token' ? await tokenObject(id, color ?? '#EDEDED') : (await diceObject(diceMaterials(id))).children[0];
    if (stop) return;
    setup();
    const holder = new THREE.Group();
    if (kind === 'dice') obj.position.set(0, 0, 0);
    holder.add(obj);
    // frame once (a bounding sphere so the spinning object never clips)
    const box = new THREE.Box3().setFromObject(holder);
    const center = box.getCenter(new THREE.Vector3());
    const radius = box.getSize(new THREE.Vector3()).length() * 0.5;
    const dist = (radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2))) * 0.95;
    const camPos = new THREE.Vector3(center.x, center.y + dist * (kind === 'dice' ? 0.3 : 0.32), center.z + dist);
    const t0 = performance.now();
    const loop = () => {
      if (stop || !renderer) return;
      const t = (performance.now() - t0) / 1000;
      holder.rotation.y = t * 0.9;
      if (kind === 'dice') holder.rotation.x = Math.sin(t * 0.7) * 0.5 + 0.4;
      scene.add(holder);
      camera.position.copy(camPos);
      camera.lookAt(center);
      renderer.render(scene, camera);
      scene.remove(holder);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(renderer.domElement, 0, 0, canvas.width, canvas.height);
      requestAnimationFrame(loop);
    };
    loop();
  })();
  return () => {
    stop = true;
  };
}
