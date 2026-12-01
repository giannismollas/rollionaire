import { DISTRICTS, JAIL_FINE, OWNABLE_TILES, TILES, houseCost, mortgageValue, unmortgageCost } from '../board';
import {
  activePlayers,
  canBuild,
  canMortgage,
  canSell,
  canUnmortgage,
  countOwnedOfKind,
  currentPlayer,
  getPlayer,
  ownedTiles,
  ownsDistrict,
  rentFor,
} from '../rules';
import type { GameAction, GameState, PlayerId, TradeOffer } from '../types';

/** How much a tile is worth to a given player (keeping or acquiring it). */
export function tileWorth(s: GameState, playerId: PlayerId, tile: number): number {
  const def = TILES[tile];
  const price = def.price ?? 0;
  let v = price;
  if (def.kind === 'property') {
    const group = DISTRICTS[def.district!].tiles.filter((i) => i !== tile);
    const mine = group.filter((i) => s.tiles[i].owner === playerId).length;
    const othersOwners = new Set(group.map((i) => s.tiles[i].owner).filter((o) => o && o !== playerId));
    if (mine === group.length && othersOwners.size === 0) v *= 2.0; // completes/keeps a full district
    else if (mine > 0 && othersOwners.size === 0) v *= 1.35;
    // owning it blocks somebody else's district
    const opp = [...othersOwners];
    if (opp.length === 1 && group.every((i) => s.tiles[i].owner === opp[0])) v *= 1.6;
  } else if (def.kind === 'transit') {
    const n = countOwnedOfKind(s, playerId, 'transit') - (s.tiles[tile].owner === playerId ? 1 : 0);
    v *= 1 + 0.3 * n;
  } else if (def.kind === 'utility') {
    const n = countOwnedOfKind(s, playerId, 'utility') - (s.tiles[tile].owner === playerId ? 1 : 0);
    v *= 0.85 + 0.35 * n;
  }
  return v;
}

/** Cash a bot tries to keep in hand, scaled by how dangerous the board is. */
export function reserveFor(s: GameState, playerId: PlayerId): number {
  let danger = 0;
  for (const i of OWNABLE_TILES) {
    const ts = s.tiles[i];
    if (!ts.owner || ts.owner === playerId || ts.mortgaged) continue;
    danger = Math.max(danger, rentFor(s, i, 7));
  }
  return Math.min(450, 90 + Math.round(danger * 0.4));
}

function unownedCount(s: GameState): number {
  return OWNABLE_TILES.filter((i) => !s.tiles[i].owner).length;
}

/** Highest bid a bot is willing to make on a tile. */
function auctionLimit(s: GameState, botId: PlayerId, tile: number): number {
  const p = getPlayer(s, botId)!;
  const worth = tileWorth(s, botId, tile);
  const spare = p.cash - Math.round(reserveFor(s, botId) * 0.6);
  return Math.max(0, Math.min(Math.round(worth * 0.95), spare));
}

function bidStep(current: number): number {
  if (current < 60) return 10;
  if (current < 200) return 20;
  if (current < 500) return 40;
  return 60;
}

/** A single management step (build / unmortgage) worth doing now, or null. */
function improvement(s: GameState, botId: PlayerId): GameAction | null {
  const p = getPlayer(s, botId)!;
  const reserve = reserveFor(s, botId);
  // Unmortgage full districts first (they unlock building)
  const mortgaged = ownedTiles(s, botId)
    .filter((i) => s.tiles[i].mortgaged)
    .sort((a, b) => tileWorth(s, botId, b) - tileWorth(s, botId, a));
  for (const i of mortgaged) {
    if (canUnmortgage(s, botId, i) === null && p.cash - unmortgageCost(i) >= reserve + 150) return { type: 'unmortgage', tile: i };
  }
  // Build where the rent jump per dollar is best
  const candidates = ownedTiles(s, botId)
    .filter((i) => canBuild(s, botId, i) === null && p.cash - houseCost(i) >= Math.round(reserve * 0.6) + 20)
    .map((i) => {
      const def = TILES[i];
      const h = s.tiles[i].houses;
      const gain = def.rents![h + 1] - (h === 0 ? def.rents![0] * 2 : def.rents![h]);
      return { i, score: gain / houseCost(i) };
    })
    .sort((a, b) => b.score - a.score);
  if (candidates.length) return { type: 'build', tile: candidates[0].i };
  return null;
}

/** Next liquidation step to cover a debt, or null if nothing is left. */
function liquidationStep(s: GameState, botId: PlayerId): GameAction | null {
  const sellable = ownedTiles(s, botId)
    .filter((i) => canSell(s, botId, i) === null)
    .sort((a, b) => s.tiles[b].houses - s.tiles[a].houses);
  if (sellable.length) return { type: 'sell', tile: sellable[0] };
  const mortgageable = ownedTiles(s, botId)
    .filter((i) => canMortgage(s, botId, i) === null)
    .sort((a, b) => tileWorth(s, botId, a) - tileWorth(s, botId, b));
  if (mortgageable.length) return { type: 'mortgage', tile: mortgageable[0] };
  return null;
}

/**
 * Decide the bot's next action for the current state, or null if it has nothing to do.
 * The caller applies one action at a time and asks again after a short delay.
 */
export function botAction(s: GameState, botId: PlayerId): GameAction | null {
  const p = getPlayer(s, botId);
  if (!p || p.bankrupt || s.phase === 'gameOver') return null;

  if (s.phase === 'auction' && s.auction) {
    const a = s.auction;
    if (!a.participants.includes(botId) || a.passed.includes(botId) || a.bidderId === botId) return null;
    const next = a.bid + bidStep(a.bid);
    const limit = auctionLimit(s, botId, a.tile);
    if (next <= limit && next <= p.cash) return { type: 'bid', amount: next };
    return { type: 'passAuction' };
  }

  if (s.phase === 'debt') {
    const d = s.debts[0];
    if (!d || d.debtorId !== botId) return null;
    if (p.cash >= d.amount) return { type: 'payDebt' };
    return liquidationStep(s, botId) ?? { type: 'bankrupt' };
  }

  if (currentPlayer(s).id !== botId) return null;
  const reserve = reserveFor(s, botId);

  switch (s.phase) {
    case 'preRoll': {
      if (p.inJail) {
        const early = unownedCount(s) > 8;
        if (early && p.jailCards.length) return { type: 'useJailCard' };
        if (early && p.cash >= JAIL_FINE + reserve) return { type: 'payJail' };
        return { type: 'roll' };
      }
      return improvement(s, botId) ?? { type: 'roll' };
    }
    case 'buyDecision': {
      const tile = s.pendingTile!;
      const price = TILES[tile].price ?? 0;
      const worth = tileWorth(s, botId, tile);
      const eager = worth >= price * 1.5;
      const keep = eager ? Math.round(reserve * 0.35) : reserve;
      if (p.cash - price >= keep) return { type: 'buy' };
      if (eager && p.cash >= price) return { type: 'buy' };
      // Strategic purchase: mortgage something cheap (outside this district) to afford it
      if (eager) {
        const step = liquidationStep(s, botId);
        if (step && step.type === 'mortgage' && mortgageValue(step.tile) > 0 && TILES[step.tile].district !== TILES[tile].district) {
          return step;
        }
      }
      return { type: 'decline' };
    }
    case 'postRoll': {
      const imp = improvement(s, botId);
      if (imp) return imp;
      return s.rollAgain ? { type: 'roll' } : { type: 'endTurn' };
    }
    default:
      return null;
  }
}

/** Value of a trade from the recipient bot's perspective (positive = good for the bot). */
export function tradeScore(s: GameState, botId: PlayerId, t: TradeOffer): number {
  const receiving = t.give;
  const giving = t.take;
  let gain = receiving.cash + receiving.jailCards * 60;
  for (const tile of receiving.tiles) {
    const w = tileWorth(s, botId, tile);
    gain += s.tiles[tile].mortgaged ? w - mortgageValue(tile) * 1.1 : w;
  }
  // Does the bot complete one of its own districts with this trade? Then handing the other
  // side a district is a fair swap rather than a gift.
  const botCompletes = receiving.tiles.some((tile) => {
    const def = TILES[tile];
    if (def.kind !== 'property') return false;
    return DISTRICTS[def.district!].tiles.every((i) => receiving.tiles.includes(i) || (s.tiles[i].owner === botId && !giving.tiles.includes(i)));
  });
  let loss = giving.cash + giving.jailCards * 60;
  for (const tile of giving.tiles) {
    let w = tileWorth(s, botId, tile);
    const def = TILES[tile];
    if (def.kind === 'property') {
      // Does this hand the proposer a full district?
      const group = DISTRICTS[def.district!].tiles;
      const proposerAfter = group.every((i) => giving.tiles.includes(i) || (s.tiles[i].owner === t.fromId && !receiving.tiles.includes(i)));
      if (proposerAfter) w += (def.price ?? 0) * (botCompletes ? 0.6 : 2.2);
    }
    loss += w;
  }
  return gain - loss;
}

export function botRespondToTrade(s: GameState, botId: PlayerId, t: TradeOffer): GameAction {
  const p = getPlayer(s, botId)!;
  if (t.take.cash > p.cash) return { type: 'declineTrade', tradeId: t.id };
  const score = tradeScore(s, botId, t);
  const totalGiven = t.take.cash + t.take.tiles.reduce((sum, i) => sum + (TILES[i].price ?? 0), 0);
  return score > Math.max(25, totalGiven * 0.08) ? { type: 'acceptTrade', tradeId: t.id } : { type: 'declineTrade', tradeId: t.id };
}

/** The single tile a player is missing to complete a district, per district. */
function missingPieces(s: GameState, playerId: PlayerId): { district: string; tile: number; owner: PlayerId }[] {
  const out: { district: string; tile: number; owner: PlayerId }[] = [];
  for (const d of Object.values(DISTRICTS)) {
    const missing = d.tiles.filter((i) => s.tiles[i].owner !== playerId);
    const mine = d.tiles.length - missing.length;
    if (missing.length !== 1 || mine === 0) continue;
    const owner = s.tiles[missing[0]].owner;
    if (owner && s.tiles[missing[0]].houses === 0) out.push({ district: d.id, tile: missing[0], owner });
  }
  return out;
}

/**
 * Occasionally propose a trade: first a district-for-district swap that completes a set for
 * both sides, otherwise a generous cash offer for the single missing piece of a district.
 */
export function botProposeTrade(s: GameState, botId: PlayerId): GameAction | null {
  const p = getPlayer(s, botId);
  if (!p || p.bankrupt) return null;
  if (s.trades.some((t) => t.fromId === botId)) return null;
  const reserve = reserveFor(s, botId);

  for (const want of missingPieces(s, botId)) {
    const opp = getPlayer(s, want.owner);
    if (!opp || opp.bankrupt) continue;
    const theirs = missingPieces(s, opp.id).find((m) => m.owner === botId && m.district !== want.district);
    if (!theirs) continue;
    const diff = (TILES[theirs.tile].price ?? 0) - (TILES[want.tile].price ?? 0);
    const give = { cash: diff < 0 ? Math.min(-diff, Math.max(0, p.cash - reserve)) : 0, tiles: [theirs.tile], jailCards: 0 };
    const take = { cash: diff > 0 ? Math.min(diff, opp.cash) : 0, tiles: [want.tile], jailCards: 0 };
    return { type: 'proposeTrade', toId: opp.id, give, take };
  }

  for (const d of Object.values(DISTRICTS)) {
    const missing = d.tiles.filter((i) => s.tiles[i].owner !== botId);
    if (missing.length !== 1) continue;
    const tile = missing[0];
    const owner = s.tiles[tile].owner;
    if (!owner) continue;
    const opp = getPlayer(s, owner);
    if (!opp || opp.bankrupt || s.tiles[tile].houses > 0) continue;
    if (activePlayers(s).length < 2) return null;
    const price = TILES[tile].price ?? 0;
    const offer = Math.round((price * 1.8) / 10) * 10;
    if (p.cash - offer < reserve) continue;
    if (ownsDistrict(s, owner, d.id)) continue;
    return {
      type: 'proposeTrade',
      toId: owner,
      give: { cash: offer, tiles: [], jailCards: 0 },
      take: { cash: 0, tiles: [tile], jailCards: 0 },
    };
  }
  return null;
}
