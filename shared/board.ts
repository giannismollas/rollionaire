/**
 * The Rollionaire board: 40 tiles, 8 districts, 4 transit lines, 2 utilities.
 * Index 0 is START; play moves in increasing index order.
 */

export type DistrictId = 'harbor' | 'arcade' | 'bloom' | 'spice' | 'ember' | 'honey' | 'jade' | 'royal';

export interface District {
  id: DistrictId;
  name: string;
  color: string;
  houseCost: number;
  tiles: number[];
}

export type TileKind =
  | 'start'
  | 'property'
  | 'transit'
  | 'utility'
  | 'tax'
  | 'jackpot'
  | 'twist'
  | 'jail'
  | 'chill'
  | 'gotojail';

export interface TileDef {
  index: number;
  kind: TileKind;
  name: string;
  district?: DistrictId;
  price?: number;
  /** property: [base, 1 house, 2, 3, 4, hotel] */
  rents?: number[];
  tax?: number;
  icon?: string;
}

export const BOARD_SIZE = 40;
export const START_INDEX = 0;
export const JAIL_INDEX = 10;
export const CHILL_INDEX = 20;
export const GO_TO_JAIL_INDEX = 30;

export const SALARY = 200;
export const JAIL_FINE = 50;
export const MAX_JAIL_TURNS = 3;
export const TRANSIT_RENTS = [25, 50, 100, 200];
export const UTILITY_MULTIPLIERS = [4, 10];
export const MORTGAGE_INTEREST = 0.1;
export const HOTEL_LEVEL = 5;

export const DISTRICTS: Record<DistrictId, District> = {
  harbor: { id: 'harbor', name: 'Harbor', color: '#B9774F', houseCost: 50, tiles: [1, 3] },
  arcade: { id: 'arcade', name: 'Arcade', color: '#4FC3FF', houseCost: 50, tiles: [6, 8, 9] },
  bloom: { id: 'bloom', name: 'Bloom', color: '#FF6FB5', houseCost: 100, tiles: [11, 13, 14] },
  spice: { id: 'spice', name: 'Spice', color: '#FF9A3C', houseCost: 100, tiles: [16, 18, 19] },
  ember: { id: 'ember', name: 'Ember', color: '#FF4D5E', houseCost: 150, tiles: [21, 23, 24] },
  honey: { id: 'honey', name: 'Honey', color: '#FFCF33', houseCost: 150, tiles: [26, 27, 29] },
  jade: { id: 'jade', name: 'Jade', color: '#27C980', houseCost: 200, tiles: [31, 32, 34] },
  royal: { id: 'royal', name: 'Royal', color: '#6B5BFF', houseCost: 200, tiles: [37, 39] },
};

export const DISTRICT_ORDER: DistrictId[] = ['harbor', 'arcade', 'bloom', 'spice', 'ember', 'honey', 'jade', 'royal'];

const P = (index: number, name: string, district: DistrictId, price: number, rents: number[]): TileDef => ({
  index,
  kind: 'property',
  name,
  district,
  price,
  rents,
});

export const TILES: TileDef[] = [
  { index: 0, kind: 'start', name: 'START', icon: 'start' },
  P(1, 'Driftwood Dock', 'harbor', 60, [3, 12, 35, 100, 175, 260]),
  { index: 2, kind: 'jackpot', name: 'Jackpot', icon: 'jackpot' },
  P(3, 'Pier Pressure', 'harbor', 70, [5, 22, 65, 190, 330, 460]),
  { index: 4, kind: 'tax', name: 'City Tax', tax: 200, icon: 'tax' },
  { index: 5, kind: 'transit', name: 'Metro Station', price: 200, icon: 'metro' },
  P(6, 'Pixel Plaza', 'arcade', 100, [6, 32, 95, 275, 410, 560]),
  { index: 7, kind: 'twist', name: 'Twist', icon: 'twist' },
  P(8, 'Arcade Alley', 'arcade', 110, [7, 34, 100, 285, 420, 575]),
  P(9, 'Joystick Junction', 'arcade', 120, [8, 40, 110, 310, 460, 610]),
  { index: 10, kind: 'jail', name: 'Jail', icon: 'jail' },
  P(11, 'Petal Parade', 'bloom', 140, [10, 52, 155, 455, 630, 760]),
  { index: 12, kind: 'utility', name: 'Solar Farm', price: 150, icon: 'solar' },
  P(13, 'Bloom Boulevard', 'bloom', 150, [11, 55, 165, 470, 650, 790]),
  P(14, 'Sakura Steps', 'bloom', 160, [12, 60, 180, 500, 700, 900]),
  { index: 15, kind: 'transit', name: 'Ferry Port', price: 200, icon: 'ferry' },
  P(16, 'Taco Terrace', 'spice', 180, [14, 70, 200, 550, 750, 950]),
  { index: 17, kind: 'jackpot', name: 'Jackpot', icon: 'jackpot' },
  P(18, 'Curry Corner', 'spice', 190, [15, 75, 210, 575, 775, 975]),
  P(19, 'Salsa Square', 'spice', 200, [16, 80, 225, 610, 810, 1000]),
  { index: 20, kind: 'chill', name: 'Chill Zone', icon: 'chill' },
  P(21, 'Ember Avenue', 'ember', 220, [18, 90, 250, 700, 875, 1050]),
  { index: 22, kind: 'twist', name: 'Twist', icon: 'twist' },
  P(23, 'Lava Lane', 'ember', 230, [19, 95, 270, 720, 900, 1075]),
  P(24, 'Firework Row', 'ember', 240, [20, 100, 300, 750, 925, 1100]),
  { index: 25, kind: 'transit', name: 'Sky Tram', price: 200, icon: 'tram' },
  P(26, 'Honeycomb Hill', 'honey', 260, [22, 110, 330, 800, 975, 1150]),
  P(27, 'Sunbeam Street', 'honey', 270, [23, 115, 345, 825, 1000, 1175]),
  { index: 28, kind: 'utility', name: 'Wi-Fi Tower', price: 150, icon: 'wifi' },
  P(29, 'Lemon Lofts', 'honey', 280, [24, 120, 360, 850, 1025, 1200]),
  { index: 30, kind: 'gotojail', name: 'Busted!', icon: 'busted' },
  P(31, 'Mossy Mews', 'jade', 300, [26, 130, 390, 900, 1100, 1275]),
  P(32, 'Jade Gardens', 'jade', 310, [27, 140, 420, 950, 1150, 1340]),
  { index: 33, kind: 'jackpot', name: 'Jackpot', icon: 'jackpot' },
  P(34, 'Evergreen Heights', 'jade', 320, [28, 150, 450, 1000, 1200, 1400]),
  { index: 35, kind: 'transit', name: 'Hyperloop', price: 200, icon: 'hyperloop' },
  { index: 36, kind: 'twist', name: 'Twist', icon: 'twist' },
  P(37, 'Platinum Peak', 'royal', 350, [35, 175, 500, 1100, 1300, 1500]),
  { index: 38, kind: 'tax', name: 'Luxury Tax', tax: 100, icon: 'luxury' },
  P(39, 'Billionaire Bay', 'royal', 400, [50, 200, 600, 1400, 1700, 2000]),
];

export const TRANSIT_TILES = TILES.filter((t) => t.kind === 'transit').map((t) => t.index);
export const UTILITY_TILES = TILES.filter((t) => t.kind === 'utility').map((t) => t.index);
export const OWNABLE_TILES = TILES.filter((t) => isOwnableKind(t.kind)).map((t) => t.index);

export function isOwnableKind(kind: TileKind): boolean {
  return kind === 'property' || kind === 'transit' || kind === 'utility';
}

export function isOwnable(index: number): boolean {
  const t = TILES[index];
  return !!t && isOwnableKind(t.kind);
}

export function mortgageValue(index: number): number {
  return Math.floor((TILES[index].price ?? 0) / 2);
}

export function unmortgageCost(index: number): number {
  return Math.ceil(mortgageValue(index) * (1 + MORTGAGE_INTEREST));
}

export function mortgageInterest(index: number): number {
  return Math.ceil(mortgageValue(index) * MORTGAGE_INTEREST);
}

export function houseCost(index: number): number {
  const d = TILES[index].district;
  return d ? DISTRICTS[d].houseCost : 0;
}

export function tileColor(index: number): string | null {
  const d = TILES[index].district;
  return d ? DISTRICTS[d].color : null;
}

/** Which side of the board a tile is on: 0 = bottom (START side), 1 = left, 2 = top, 3 = right. */
export function tileSide(index: number): number {
  return Math.floor(index / 10);
}

export function isCorner(index: number): boolean {
  return index % 10 === 0;
}
