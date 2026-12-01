import {
  DISTRICTS,
  HOTEL_LEVEL,
  TILES,
  TRANSIT_RENTS,
  UTILITY_MULTIPLIERS,
  houseCost,
  isOwnable,
  mortgageValue,
  unmortgageCost,
  type DistrictId,
} from './board';
import type { GameState, PlayerId, PlayerState } from './types';

export function getPlayer(s: GameState, id: PlayerId): PlayerState | undefined {
  return s.players.find((p) => p.id === id);
}

export function currentPlayer(s: GameState): PlayerState {
  return s.players[s.turnIndex];
}

export function activePlayers(s: GameState): PlayerState[] {
  return s.players.filter((p) => !p.bankrupt);
}

export function ownsDistrict(s: GameState, playerId: PlayerId, district: DistrictId): boolean {
  return DISTRICTS[district].tiles.every((i) => s.tiles[i].owner === playerId);
}

export function countOwnedOfKind(s: GameState, playerId: PlayerId, kind: 'transit' | 'utility'): number {
  return TILES.filter((t) => t.kind === kind && s.tiles[t.index].owner === playerId).length;
}

export function ownedTiles(s: GameState, playerId: PlayerId): number[] {
  return s.tiles.flatMap((t, i) => (t.owner === playerId ? [i] : []));
}

/** Rent owed by a visitor landing on a tile (ignores mortgages/jail rules — callers check those). */
export function rentFor(s: GameState, index: number, diceTotal: number): number {
  const def = TILES[index];
  const ts = s.tiles[index];
  if (!ts.owner) return 0;
  if (def.kind === 'property') {
    const rents = def.rents!;
    if (ts.houses > 0) return rents[ts.houses];
    if (s.settings.doubleRentOnSet && ownsDistrict(s, ts.owner, def.district!)) return rents[0] * 2;
    return rents[0];
  }
  if (def.kind === 'transit') {
    const n = countOwnedOfKind(s, ts.owner, 'transit');
    return TRANSIT_RENTS[Math.max(0, n - 1)];
  }
  if (def.kind === 'utility') {
    const n = countOwnedOfKind(s, ts.owner, 'utility');
    return diceTotal * UTILITY_MULTIPLIERS[Math.max(0, n - 1)];
  }
  return 0;
}

/** Human-readable rent description for UI tooltips. */
export function rentLabel(s: GameState, index: number): string {
  const def = TILES[index];
  const ts = s.tiles[index];
  if (!ts.owner) return '';
  if (ts.mortgaged) return 'Mortgaged — no rent';
  if (def.kind === 'utility') {
    const n = countOwnedOfKind(s, ts.owner, 'utility');
    return `${UTILITY_MULTIPLIERS[Math.max(0, n - 1)]}× dice roll`;
  }
  return `$${rentFor(s, index, 7)}`;
}

export function canBuild(s: GameState, playerId: PlayerId, index: number): string | null {
  const def = TILES[index];
  const ts = s.tiles[index];
  if (!def || def.kind !== 'property') return 'Only district properties can be built on';
  if (ts.owner !== playerId) return 'You do not own this property';
  if (!ownsDistrict(s, playerId, def.district!)) return `You need the whole ${DISTRICTS[def.district!].name} district`;
  const group = DISTRICTS[def.district!].tiles;
  if (group.some((i) => s.tiles[i].mortgaged)) return 'Unmortgage the district first';
  if (ts.houses >= HOTEL_LEVEL) return 'Already has a hotel';
  if (s.settings.evenBuild) {
    const min = Math.min(...group.map((i) => s.tiles[i].houses));
    if (ts.houses > min) return 'Build evenly across the district';
  }
  const p = getPlayer(s, playerId);
  if (!p || p.cash < houseCost(index)) return 'Not enough cash';
  return null;
}

export function canSell(s: GameState, playerId: PlayerId, index: number): string | null {
  const def = TILES[index];
  const ts = s.tiles[index];
  if (!def || def.kind !== 'property') return 'Nothing to sell';
  if (ts.owner !== playerId) return 'You do not own this property';
  if (ts.houses <= 0) return 'No buildings to sell';
  if (s.settings.evenBuild) {
    const group = DISTRICTS[def.district!].tiles;
    const max = Math.max(...group.map((i) => s.tiles[i].houses));
    if (ts.houses < max) return 'Sell evenly across the district';
  }
  return null;
}

export function districtHasBuildings(s: GameState, index: number): boolean {
  const def = TILES[index];
  if (def.kind !== 'property') return false;
  return DISTRICTS[def.district!].tiles.some((i) => s.tiles[i].houses > 0);
}

export function canMortgage(s: GameState, playerId: PlayerId, index: number): string | null {
  if (!isOwnable(index)) return 'Cannot mortgage this tile';
  const ts = s.tiles[index];
  if (ts.owner !== playerId) return 'You do not own this property';
  if (ts.mortgaged) return 'Already mortgaged';
  if (districtHasBuildings(s, index)) return 'Sell the buildings in this district first';
  return null;
}

export function canUnmortgage(s: GameState, playerId: PlayerId, index: number): string | null {
  if (!isOwnable(index)) return 'Cannot unmortgage this tile';
  const ts = s.tiles[index];
  if (ts.owner !== playerId) return 'You do not own this property';
  if (!ts.mortgaged) return 'Not mortgaged';
  const p = getPlayer(s, playerId);
  if (!p || p.cash < unmortgageCost(index)) return 'Not enough cash';
  return null;
}

/** Can this tile be included in a trade by its owner? */
export function tradeTileProblem(s: GameState, ownerId: PlayerId, index: number): string | null {
  if (!isOwnable(index)) return 'Not a property';
  if (s.tiles[index].owner !== ownerId) return 'Ownership changed';
  if (districtHasBuildings(s, index)) return 'Sell buildings in the district before trading';
  return null;
}

export function tileValue(s: GameState, index: number): number {
  const ts = s.tiles[index];
  const price = TILES[index].price ?? 0;
  const base = ts.mortgaged ? price - mortgageValue(index) : price;
  return base + ts.houses * houseCost(index);
}

export function netWorth(s: GameState, playerId: PlayerId): number {
  const p = getPlayer(s, playerId);
  if (!p || p.bankrupt) return 0;
  return p.cash + ownedTiles(s, playerId).reduce((sum, i) => sum + tileValue(s, i), 0);
}

/** Cash a player could raise by selling every building and mortgaging everything. */
export function liquidationValue(s: GameState, playerId: PlayerId): number {
  let total = 0;
  for (const i of ownedTiles(s, playerId)) {
    const ts = s.tiles[i];
    total += Math.floor((ts.houses * houseCost(i)) / 2);
    if (!ts.mortgaged) total += mortgageValue(i);
  }
  return total;
}

/** The player whose input the game is currently blocked on (null during auctions/game over). */
export function actorId(s: GameState): PlayerId | null {
  switch (s.phase) {
    case 'preRoll':
    case 'buyDecision':
    case 'postRoll':
      return currentPlayer(s).id;
    case 'debt':
      return s.debts[0]?.debtorId ?? null;
    default:
      return null;
  }
}

/** Management windows for a player (used by engine validation and UI enabling). */
export function canManage(s: GameState, playerId: PlayerId): { improve: boolean; liquidate: boolean } {
  const cur = currentPlayer(s);
  const isTurn = cur.id === playerId && !cur.bankrupt;
  const idle = isTurn && (s.phase === 'preRoll' || s.phase === 'postRoll');
  const deciding = isTurn && s.phase === 'buyDecision';
  const inDebt = s.phase === 'debt' && s.debts[0]?.debtorId === playerId;
  return { improve: idle, liquidate: idle || deciding || inDebt };
}

export function formatMoney(n: number): string {
  const sign = n < 0 ? '-' : '';
  return `${sign}$${Math.abs(Math.round(n)).toLocaleString('en-US')}`;
}
