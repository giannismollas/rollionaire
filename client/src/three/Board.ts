import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { BOARD_SIZE, DISTRICTS, HOTEL_LEVEL, JAIL_INDEX, TILES, isOwnable } from '@shared/board';
import { DECK_INFO } from '@shared/cards';
import type { GameState } from '@shared/types';
import { paintBoard, paintMortgageStamp } from './boardArt';
import { cloneWithMaterials, fitFootprint, tintMaterial, type AssetLib } from './assets';
import { BAND, BOARD, CENTER_TOP, CORNER, HALF, TILE_TOP, tileLayout, tileLocalToWorld } from './layout';
import type { BoardTheme } from './themes';
import { ease, tweens } from './tween';

interface TileView {
  index: number;
  group: THREE.Group;
  block: THREE.Mesh;
  face: THREE.Mesh;
  hover: THREE.Mesh;
  owner?: THREE.Mesh;
  flag?: THREE.Object3D;
  mortgage?: THREE.Mesh;
  buildings?: THREE.Group;
  houses: number;
  ownerColor: string | null;
  mortgaged: boolean;
}

/** Board-space rectangle → a horizontal plane whose UVs sample the board atlas. */
function decalGeometry(cx: number, cz: number, w: number, d: number, y: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, d);
  g.rotateX(-Math.PI / 2);
  g.translate(cx, y, cz);
  const pos = g.attributes.position;
  const uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    uv.setXY(i, (x + HALF) / BOARD, 1 - (z + HALF) / BOARD);
  }
  uv.needsUpdate = true;
  return g;
}

export class Board {
  readonly root = new THREE.Group();
  private tiles: TileView[] = [];
  private atlas: THREE.CanvasTexture | null = null;
  private faceMat = new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0 });
  private blockMat = new THREE.MeshPhysicalMaterial({ roughness: 0.55, clearcoat: 0.25, clearcoatRoughness: 0.5 });
  private cornerMat = new THREE.MeshPhysicalMaterial({ roughness: 0.55, clearcoat: 0.25 });
  private slabMat = new THREE.MeshPhysicalMaterial({ roughness: 0.42, clearcoat: 0.6, clearcoatRoughness: 0.25 });
  private rimMat = new THREE.MeshStandardMaterial({ roughness: 0.4, emissiveIntensity: 0.0 });
  private hoverMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, depthWrite: false });
  private stampTex: THREE.CanvasTexture;
  private deckCards: THREE.Group[] = [];
  private jailBars: THREE.Group | null = null;
  private highlight: number | null = null;
  private theme: BoardTheme | null = null;
  private anisotropy = 8;
  private assets: AssetLib | null = null;
  pickables: THREE.Object3D[] = [];

  constructor() {
    this.root.name = 'board';
    this.stampTex = new THREE.CanvasTexture(paintMortgageStamp());
    this.stampTex.colorSpace = THREE.SRGBColorSpace;
    this.build();
  }

  setAssets(lib: AssetLib): void {
    this.assets = lib;
    for (const t of this.tiles) {
      if (t.houses > 0) {
        const h = t.houses;
        t.houses = 0;
        this.setHouses(t.index, h, false);
      }
    }
  }

  setAnisotropy(n: number): void {
    this.anisotropy = n;
    if (this.atlas) this.atlas.anisotropy = n;
  }

  private build(): void {
    // Slab
    const slab = new THREE.Mesh(new RoundedBoxGeometry(BOARD + 0.7, 0.6, BOARD + 0.7, 4, 0.28), this.slabMat);
    slab.position.y = -0.3;
    slab.receiveShadow = true;
    slab.castShadow = true;
    this.root.add(slab);

    // Accent rim line just below the top edge
    const rimShape = new THREE.Shape();
    const o = (BOARD + 0.74) / 2;
    const i = (BOARD + 0.6) / 2;
    rimShape.moveTo(-o, -o);
    rimShape.lineTo(o, -o);
    rimShape.lineTo(o, o);
    rimShape.lineTo(-o, o);
    rimShape.lineTo(-o, -o);
    const hole = new THREE.Path();
    hole.moveTo(-i, -i);
    hole.lineTo(-i, i);
    hole.lineTo(i, i);
    hole.lineTo(i, -i);
    hole.lineTo(-i, -i);
    rimShape.holes.push(hole);
    const rimGeo = new THREE.ExtrudeGeometry(rimShape, { depth: 0.05, bevelEnabled: false });
    rimGeo.rotateX(Math.PI / 2);
    const rim = new THREE.Mesh(rimGeo, this.rimMat);
    rim.position.y = -0.1;
    this.root.add(rim);

    // Center plate
    const inner = BOARD - 2 * CORNER;
    const plate = new THREE.Mesh(new RoundedBoxGeometry(inner - 0.08, 0.08, inner - 0.08, 2, 0.04), this.blockMat);
    plate.position.y = CENTER_TOP - 0.04;
    plate.receiveShadow = true;
    this.root.add(plate);
    const centerFace = new THREE.Mesh(decalGeometry(0, 0, inner - 0.14, inner - 0.14, CENTER_TOP + 0.001), this.faceMat);
    centerFace.receiveShadow = true;
    this.root.add(centerFace);

    // Tiles
    const blockGeoSide = new RoundedBoxGeometry(0.96, TILE_TOP, 1.56, 2, 0.035);
    const blockGeoCorner = new RoundedBoxGeometry(1.56, TILE_TOP, 1.56, 2, 0.035);
    for (let idx = 0; idx < BOARD_SIZE; idx++) {
      const L = tileLayout(idx);
      const group = new THREE.Group();
      group.name = `tile-${idx}`;
      const geo = L.corner ? blockGeoCorner : blockGeoSide;
      const block = new THREE.Mesh(geo, L.corner ? this.cornerMat : this.blockMat);
      block.position.set(L.x, TILE_TOP / 2, L.z);
      if (!L.corner && L.inward.x !== 0) block.rotation.y = Math.PI / 2;
      block.receiveShadow = true;
      block.castShadow = true;
      block.userData.tile = idx;
      const fw = (L.corner ? CORNER : 1.0) - 0.07;
      const fd = 1.6 - 0.07;
      const horizontal = L.corner || L.inward.y !== 0;
      const face = new THREE.Mesh(decalGeometry(L.x, L.z, horizontal ? fw : fd, horizontal ? fd : fw, TILE_TOP + 0.0015), this.faceMat);
      face.receiveShadow = true;
      face.userData.tile = idx;
      const hover = new THREE.Mesh(new THREE.PlaneGeometry(horizontal ? fw : fd, horizontal ? fd : fw), this.hoverMat.clone());
      hover.rotation.x = -Math.PI / 2;
      hover.position.set(L.x, TILE_TOP + 0.004, L.z);
      hover.renderOrder = 2;
      group.add(block, face, hover);
      this.root.add(group);
      this.pickables.push(block, face);
      this.tiles.push({ index: idx, group, block, face, hover, houses: 0, ownerColor: null, mortgaged: false });
    }

    // Card decks (stacks of cards on the center plate)
    const decks: { deck: 'jackpot' | 'twist'; x: number; z: number }[] = [
      { deck: 'jackpot', x: -2.35, z: -2.35 },
      { deck: 'twist', x: 2.35, z: 2.35 },
    ];
    for (const d of decks) {
      const info = DECK_INFO[d.deck];
      const stack = new THREE.Group();
      const cardGeo = new RoundedBoxGeometry(1.2, 0.022, 1.7, 2, 0.01);
      const sideMat = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.5 });
      const topMat = new THREE.MeshPhysicalMaterial({ color: info.color, roughness: 0.35, clearcoat: 0.8, map: deckBackTexture(d.deck) });
      for (let k = 0; k < 7; k++) {
        const card = new THREE.Mesh(cardGeo, k === 6 ? sideMat : sideMat);
        card.position.y = CENTER_TOP + 0.012 + k * 0.024;
        card.rotation.y = (Math.random() - 0.5) * 0.06;
        card.castShadow = true;
        card.receiveShadow = true;
        stack.add(card);
      }
      const top = new THREE.Mesh(new THREE.PlaneGeometry(1.14, 1.64), topMat);
      top.rotation.x = -Math.PI / 2;
      top.position.y = CENTER_TOP + 0.012 + 6 * 0.024 + 0.0125;
      top.receiveShadow = true;
      stack.add(top);
      stack.position.set(d.x, 0, d.z);
      stack.rotation.y = Math.PI / 4;
      stack.userData.deck = d.deck;
      this.deckCards.push(stack);
      this.root.add(stack);
    }

    // Jail cell bars
    const L = tileLayout(JAIL_INDEX);
    const bars = new THREE.Group();
    const barMat = new THREE.MeshPhysicalMaterial({ color: '#2B2656', roughness: 0.3, metalness: 0.6, clearcoat: 0.6 });
    const cell = 0.98;
    const cx = L.x + 0.8 - cell / 2;
    const cz = L.z - 0.8 + cell / 2;
    const h = 0.42;
    const barGeo = new THREE.CylinderGeometry(0.018, 0.018, h, 8);
    const sides: [number, number, number, number][] = [
      [cx - cell / 2 + 0.03, cz - cell / 2 + 0.03, cx - cell / 2 + 0.03, cz + cell / 2 - 0.03],
      [cx - cell / 2 + 0.03, cz + cell / 2 - 0.03, cx + cell / 2 - 0.03, cz + cell / 2 - 0.03],
    ];
    for (const [x1, z1, x2, z2] of sides) {
      const n = 8;
      for (let k = 0; k <= n; k++) {
        const b = new THREE.Mesh(barGeo, barMat);
        b.position.set(x1 + ((x2 - x1) * k) / n, TILE_TOP + h / 2, z1 + ((z2 - z1) * k) / n);
        b.castShadow = true;
        bars.add(b);
      }
      const railGeo = new THREE.BoxGeometry(Math.abs(x2 - x1) + 0.05, 0.04, Math.abs(z2 - z1) + 0.05);
      const rail = new THREE.Mesh(railGeo, barMat);
      rail.position.set((x1 + x2) / 2, TILE_TOP + h, (z1 + z2) / 2);
      rail.castShadow = true;
      bars.add(rail);
    }
    this.jailBars = bars;
    this.root.add(bars);
  }

  async applyTheme(theme: BoardTheme, atlasSize: number): Promise<void> {
    this.theme = theme;
    const art = await paintBoard(theme, atlasSize);
    const tex = new THREE.CanvasTexture(art.canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.anisotropy;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    this.atlas?.dispose();
    this.atlas = tex;
    this.faceMat.map = tex;
    if (theme.board.glow) {
      this.faceMat.emissiveMap = tex;
      this.faceMat.emissive.set('#ffffff');
      this.faceMat.emissiveIntensity = 0.32;
    } else {
      this.faceMat.emissiveMap = null;
      this.faceMat.emissive.set('#000000');
      this.faceMat.emissiveIntensity = 0;
    }
    this.faceMat.needsUpdate = true;
    this.blockMat.color.set(theme.board.tile);
    this.cornerMat.color.set(theme.board.corner);
    this.slabMat.color.set(theme.board.slab);
    this.rimMat.color.set(theme.board.rim);
    this.rimMat.emissive.set(theme.board.rim);
    this.rimMat.emissiveIntensity = theme.board.glow ? 1.6 : 0.25;
    for (const t of this.tiles) {
      if (t.buildings) this.recolorBuildings(t);
    }
  }

  // ------------------------------------------------------------------ hover / highlight

  setHover(index: number | null): void {
    if (this.highlight === index) return;
    const prev = this.highlight;
    this.highlight = index;
    if (prev !== null) this.fadeHover(prev, 0);
    if (index !== null) this.fadeHover(index, 0.22);
  }

  private fadeHover(index: number, to: number): void {
    const m = this.tiles[index].hover.material as THREE.MeshBasicMaterial;
    const from = m.opacity;
    tweens.add(160, (t) => (m.opacity = from + (to - from) * t));
  }

  /** Brief glow pulse on a tile (landing, purchase). */
  pulse(index: number, color: THREE.ColorRepresentation = '#ffffff'): void {
    const m = this.tiles[index].hover.material as THREE.MeshBasicMaterial;
    m.color.set(color);
    tweens.add(700, (t) => (m.opacity = Math.sin(t * Math.PI) * 0.45), ease.linear).then(() => {
      m.color.set('#ffffff');
      m.opacity = this.highlight === index ? 0.22 : 0;
    });
  }

  tileCenter(index: number): THREE.Vector3 {
    const L = tileLayout(index);
    return new THREE.Vector3(L.x, TILE_TOP, L.z);
  }

  deckPosition(deck: 'jackpot' | 'twist'): THREE.Vector3 {
    const d = this.deckCards.find((g) => g.userData.deck === deck);
    return d ? d.position.clone().setY(0.3) : new THREE.Vector3();
  }

  liftDeck(deck: 'jackpot' | 'twist'): void {
    const d = this.deckCards.find((g) => g.userData.deck === deck);
    if (!d) return;
    const top = d.children[d.children.length - 1];
    const y0 = top.position.y;
    tweens.add(900, (t) => {
      top.position.y = y0 + Math.sin(t * Math.PI) * 0.5;
      top.rotation.z = Math.sin(t * Math.PI) * 0.5;
    }, ease.inOutQuad);
  }

  // ------------------------------------------------------------------ ownership

  sync(state: GameState, animate = false): void {
    for (const t of this.tiles) {
      if (!isOwnable(t.index)) continue;
      const ts = state.tiles[t.index];
      const owner = ts.owner ? state.players.find((p) => p.id === ts.owner) : null;
      this.setOwner(t.index, owner ? owner.color : null, animate);
      this.setMortgaged(t.index, ts.mortgaged);
      this.setHouses(t.index, ts.houses, animate);
    }
  }

  clearAll(): void {
    for (const t of this.tiles) {
      if (!isOwnable(t.index)) continue;
      this.setOwner(t.index, null, false);
      this.setMortgaged(t.index, false);
      this.setHouses(t.index, 0, false);
    }
  }

  setOwner(index: number, color: string | null, animate = true): void {
    const t = this.tiles[index];
    if (t.ownerColor === color) return;
    t.ownerColor = color;
    if (!color) {
      if (t.owner) t.owner.visible = false;
      if (t.flag) t.flag.visible = false;
      return;
    }
    const L = tileLayout(index);
    if (!t.owner) {
      const len = (L.corner ? 1.5 : 0.9) - 0.04;
      const geo = new RoundedBoxGeometry(len, 0.03, 0.09, 2, 0.012);
      const mat = new THREE.MeshPhysicalMaterial({ roughness: 0.3, clearcoat: 0.8, emissiveIntensity: 0.35 });
      t.owner = new THREE.Mesh(geo, mat);
      const p = tileLocalToWorld(index, 0, -0.8 + 0.09);
      t.owner.position.set(p.x, TILE_TOP + 0.006, p.z);
      t.owner.rotation.y = Math.atan2(L.tangent.y, L.tangent.x) * -1;
      t.owner.castShadow = true;
      t.group.add(t.owner);
    }
    const mat = t.owner.material as THREE.MeshPhysicalMaterial;
    mat.color.set(color);
    mat.emissive.set(color);
    mat.emissiveIntensity = this.theme?.board.glow ? 1.2 : 0.3;
    t.owner.visible = true;

    if (this.assets?.props.get('flag')) {
      if (!t.flag) {
        t.flag = cloneWithMaterials(this.assets.props.get('flag')!);
        fitFootprint(t.flag, 0.001);
        t.flag.scale.setScalar(0.42);
        const p = tileLocalToWorld(index, 0.36, -0.62);
        t.flag.position.set(p.x, TILE_TOP, p.z);
        t.flag.rotation.y = Math.atan2(L.inward.x, L.inward.y) + Math.PI / 2;
        t.group.add(t.flag);
      }
      tintMaterial(t.flag, 'PlayerColor', color);
      t.flag.visible = true;
    }

    if (animate) {
      const o = t.owner;
      tweens.add(500, (k) => o.scale.set(Math.max(0.01, k), 1, 1), ease.outBack);
      if (t.flag) {
        const f = t.flag;
        tweens.add(600, (k) => f.scale.setScalar(0.42 * Math.max(0.01, k)), ease.outBack);
      }
      this.pulse(index, color);
    }
  }

  setMortgaged(index: number, mortgaged: boolean): void {
    const t = this.tiles[index];
    if (t.mortgaged === mortgaged) return;
    t.mortgaged = mortgaged;
    if (!t.mortgage) {
      const L = tileLayout(index);
      const horizontal = L.inward.y !== 0;
      const geo = new THREE.PlaneGeometry(horizontal ? 0.93 : 1.53, horizontal ? 1.53 : 0.93);
      const mat = new THREE.MeshBasicMaterial({ map: this.stampTex, transparent: true, depthWrite: false });
      t.mortgage = new THREE.Mesh(geo, mat);
      t.mortgage.rotation.x = -Math.PI / 2;
      if (!horizontal) t.mortgage.rotation.z = Math.PI / 2;
      t.mortgage.position.set(L.x, TILE_TOP + 0.006, L.z);
      t.mortgage.renderOrder = 3;
      t.group.add(t.mortgage);
    }
    t.mortgage.visible = mortgaged;
  }

  setHouses(index: number, houses: number, animate = true): void {
    const t = this.tiles[index];
    if (TILES[index].kind !== 'property' || t.houses === houses) return;
    const prev = t.houses;
    t.houses = houses;
    if (t.buildings) {
      t.group.remove(t.buildings);
      t.buildings = undefined;
    }
    if (houses <= 0 || !this.assets) return;
    const g = new THREE.Group();
    const L = tileLayout(index);
    const facing = Math.atan2(-L.inward.x, -L.inward.y);
    if (houses >= HOTEL_LEVEL) {
      const hotel = cloneWithMaterials(this.assets.hotel);
      fitFootprint(hotel, 0.62);
      const p = tileLocalToWorld(index, 0, 0.8 - BAND / 2);
      hotel.position.set(p.x, TILE_TOP, p.z);
      hotel.rotation.y = facing;
      g.add(hotel);
    } else {
      const offsets = [-0.33, -0.11, 0.11, 0.33];
      for (let k = 0; k < houses; k++) {
        const house = cloneWithMaterials(this.assets.house);
        fitFootprint(house, 0.2);
        const p = tileLocalToWorld(index, offsets[k] * 0.95, 0.8 - BAND / 2);
        house.position.set(p.x, TILE_TOP, p.z);
        house.rotation.y = facing;
        g.add(house);
      }
    }
    t.buildings = g;
    this.recolorBuildings(t);
    t.group.add(g);
    if (animate) {
      const grew = houses > prev;
      const targets = houses >= HOTEL_LEVEL || !grew ? g.children : [g.children[g.children.length - 1]];
      for (const c of targets) {
        const s = c.scale.x;
        tweens.add(520, (k) => c.scale.setScalar(s * Math.max(0.01, k)), ease.outBack);
      }
      this.pulse(index, grew ? '#C6FF3D' : '#FF5A5F');
    }
  }

  private recolorBuildings(t: TileView): void {
    if (!t.buildings) return;
    const d = TILES[t.index].district;
    const color = d ? DISTRICTS[d].color : '#ffffff';
    tintMaterial(t.buildings, 'Roof', color, this.theme?.board.glow ? 0.5 : 0);
    if (this.theme?.board.glow) tintMaterial(t.buildings, 'Window', '#FFE27A', 1.4);
  }

  tileFromObject(o: THREE.Object3D | null): number | null {
    while (o) {
      if (typeof o.userData.tile === 'number') return o.userData.tile;
      o = o.parent;
    }
    return null;
  }

  update(time: number): void {
    // idle shimmer on the jail bars in neon theme
    if (this.jailBars && this.theme?.board.glow) {
      this.jailBars.children.forEach((b, i) => {
        const m = (b as THREE.Mesh).material as THREE.MeshPhysicalMaterial;
        if (i === 0) {
          m.emissive.set('#FF4FD8');
          m.emissiveIntensity = 0.5 + Math.sin(time * 2) * 0.2;
        }
      });
    }
  }
}

function deckBackTexture(deck: 'jackpot' | 'twist'): THREE.CanvasTexture {
  const info = DECK_INFO[deck];
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 362;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 256, 362);
  g.addColorStop(0, info.color);
  g.addColorStop(1, info.accent);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 362);
  ctx.strokeStyle = 'rgba(255,255,255,0.65)';
  ctx.lineWidth = 6;
  ctx.strokeRect(14, 14, 228, 334);
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.font = '800 34px "Unbounded Variable", system-ui';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.save();
  ctx.translate(128, 181);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText(info.name.toUpperCase(), 0, 0);
  ctx.restore();
  ctx.font = '800 64px "Unbounded Variable", system-ui';
  ctx.fillText(deck === 'jackpot' ? '$' : '?', 128, 70);
  ctx.save();
  ctx.translate(128, 292);
  ctx.rotate(Math.PI);
  ctx.fillText(deck === 'jackpot' ? '$' : '?', 0, 0);
  ctx.restore();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
