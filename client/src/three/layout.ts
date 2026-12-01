import * as THREE from 'three';
import { BOARD_SIZE, JAIL_INDEX, isCorner } from '@shared/board';

/** Board geometry (world units). The board is centered at the origin, top surface at y = 0. */
export const TILE_W = 1.0;
export const TILE_D = 1.6;
export const CORNER = TILE_D;
export const BOARD = 9 * TILE_W + 2 * CORNER; // 12.2
export const HALF = BOARD / 2;
export const TILE_TOP = 0.14;
export const CENTER_TOP = 0.07;
export const BAND = 0.36;

export interface TileLayout {
  index: number;
  x: number;
  z: number;
  /** size along the board edge */
  w: number;
  /** size perpendicular to the edge */
  d: number;
  /** unit vector pointing towards the board center (x,z) */
  inward: THREE.Vector2;
  /** unit vector along the edge in the direction of play */
  tangent: THREE.Vector2;
  /** canvas rotation (radians) so that "down" in tile-local art points to the outer edge */
  artRotation: number;
  corner: boolean;
}

const layouts: TileLayout[] = [];

function build(): void {
  for (let i = 0; i < BOARD_SIZE; i++) {
    const side = Math.floor(i / 10);
    const k = i % 10;
    const corner = isCorner(i);
    let x = 0;
    let z = 0;
    let inward = new THREE.Vector2();
    let tangent = new THREE.Vector2();
    let artRotation = 0;
    const edge = HALF - TILE_D / 2;
    const along = HALF - CORNER - (k - 0.5) * TILE_W;
    switch (side) {
      case 0:
        x = corner ? edge : along;
        z = edge;
        inward.set(0, -1);
        tangent.set(-1, 0);
        artRotation = corner ? -Math.PI / 4 : 0;
        break;
      case 1:
        x = -edge;
        z = corner ? edge : along;
        inward.set(1, 0);
        tangent.set(0, -1);
        artRotation = corner ? Math.PI / 4 : Math.PI / 2;
        break;
      case 2:
        x = corner ? -edge : -along;
        z = -edge;
        inward.set(0, 1);
        tangent.set(1, 0);
        artRotation = corner ? (3 * Math.PI) / 4 : Math.PI;
        break;
      case 3:
        x = edge;
        z = corner ? -edge : -along;
        inward.set(-1, 0);
        tangent.set(0, 1);
        artRotation = corner ? (-3 * Math.PI) / 4 : -Math.PI / 2;
        break;
    }
    layouts.push({
      index: i,
      x,
      z,
      w: corner ? CORNER : TILE_W,
      d: TILE_D,
      inward,
      tangent,
      artRotation,
      corner,
    });
  }
}
build();

export function tileLayout(i: number): TileLayout {
  return layouts[((i % BOARD_SIZE) + BOARD_SIZE) % BOARD_SIZE];
}

/** Local tile coordinates (t along the edge, n towards the center) → world XZ. */
export function tileLocalToWorld(i: number, t: number, n: number): THREE.Vector3 {
  const L = tileLayout(i);
  return new THREE.Vector3(L.x + L.tangent.x * t + L.inward.x * n, TILE_TOP, L.z + L.tangent.y * t + L.inward.y * n);
}

const SLOT_OFFSETS: [number, number][] = [
  [-0.22, -0.42],
  [0.22, -0.42],
  [-0.22, -0.02],
  [0.22, -0.02],
];

const CORNER_SLOTS: [number, number][] = [
  [-0.32, -0.32],
  [0.32, -0.32],
  [-0.32, 0.32],
  [0.32, 0.32],
];

/** Where player `slot` stands on tile `i`. */
export function tokenSpot(i: number, slot: number, inJail = false): THREE.Vector3 {
  const L = tileLayout(i);
  if (L.corner) {
    if (i === JAIL_INDEX) {
      if (inJail) {
        // inside the cell (inner corner)
        const [a, b] = CORNER_SLOTS[slot % 4];
        return new THREE.Vector3(L.x + 0.28 + a * 0.55, TILE_TOP + 0.02, L.z - 0.28 + b * 0.55);
      }
      // just visiting: along the outer L
      const visit: [number, number][] = [
        [-0.55, 0.15],
        [-0.55, -0.35],
        [-0.15, 0.55],
        [0.35, 0.55],
      ];
      const [vx, vz] = visit[slot % 4];
      return new THREE.Vector3(L.x + vx, TILE_TOP, L.z + vz);
    }
    const [a, b] = CORNER_SLOTS[slot % 4];
    return new THREE.Vector3(L.x + a, TILE_TOP, L.z + b);
  }
  const [t, n] = SLOT_OFFSETS[slot % 4];
  return tileLocalToWorld(i, t, n);
}

/** Facing angle (rotation.y) for a token standing on tile i: looks along the direction of play. */
export function tokenFacing(i: number): number {
  const L = tileLayout(i);
  return Math.atan2(L.tangent.x, L.tangent.y);
}
