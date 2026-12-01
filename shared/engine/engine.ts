import {
  BOARD_SIZE,
  DISTRICTS,
  HOTEL_LEVEL,
  JAIL_FINE,
  JAIL_INDEX,
  MAX_JAIL_TURNS,
  SALARY,
  TILES,
  TRANSIT_TILES,
  UTILITY_TILES,
  houseCost,
  isOwnable,
  mortgageInterest,
  mortgageValue,
  unmortgageCost,
} from '../board';
import { CARDS, jailFreeCardIndex, type CardDef, type DeckId } from '../cards';
import {
  actorId,
  activePlayers,
  canBuild,
  canManage,
  canMortgage,
  canSell,
  canUnmortgage,
  currentPlayer,
  getPlayer,
  netWorth,
  ownedTiles,
  rentFor,
  tradeTileProblem,
} from '../rules';
import {
  AUCTION_BID_EXTEND_MS,
  AUCTION_START_MS,
  MANAGE_GRACE_MS,
  eventDuration,
  phaseTime,
  tradeTtl,
} from '../timing';
import { NO_COSMETICS } from '../types';
import type {
  Cosmetics,
  GameAction,
  GameEvent,
  GameSettings,
  GameState,
  PayReason,
  Phase,
  PlayerId,
  PlayerState,
  Result,
  TradeOffer,
  TradeSide,
} from '../types';

export interface NewPlayer {
  id: PlayerId;
  name: string;
  color: string;
  token: string;
  dice: string;
  cosmetics?: Cosmetics;
  level: number;
  isBot: boolean;
}

export interface EngineOptions {
  now?: () => number;
  random?: () => number;
  /** Keep the given seat order instead of shuffling (tests). */
  keepOrder?: boolean;
}

interface LandContext {
  transitDouble?: boolean;
  utilityTen?: boolean;
}

const ok: Result = { ok: true };
const fail = (error: string): Result => ({ ok: false, error });

const MAX_OUTGOING_TRADES = 2;

/**
 * Authoritative, deterministic-given-RNG rules engine. No IO: callers feed actions and
 * call tick() periodically; events are drained with takeEvents() for broadcasting.
 */
export class GameEngine {
  state: GameState;
  private decks: Record<DeckId, number[]>;
  private events: GameEvent[] = [];
  private animMs = 0;
  private now: () => number;
  private rand: () => number;
  private phaseKey = '';
  private tradeSeq = 0;
  private rolls = 0;

  constructor(id: string, players: NewPlayer[], settings: GameSettings, opts: EngineOptions = {}) {
    this.now = opts.now ?? Date.now;
    this.rand = opts.random ?? Math.random;
    const order = opts.keepOrder ? [...players] : this.shuffle([...players]);
    const now = this.now();
    this.state = {
      id,
      settings: { ...settings },
      players: order.map((p) => ({
        id: p.id,
        name: p.name,
        color: p.color,
        token: p.token,
        dice: p.dice,
        cosmetics: { ...NO_COSMETICS, ...(p.cosmetics ?? {}) },
        level: p.level,
        isBot: p.isBot,
        position: 0,
        cash: settings.startingCash,
        inJail: false,
        jailTurns: 0,
        jailCards: [],
        bankrupt: false,
        connected: true,
        place: null,
      })),
      tiles: TILES.map(() => ({ owner: null, houses: 0, mortgaged: false })),
      turnIndex: 0,
      phase: 'preRoll',
      resumePhase: null,
      lastRoll: null,
      doublesCount: 0,
      rollAgain: false,
      pendingTile: null,
      auction: null,
      debts: [],
      trades: [],
      pot: 0,
      turnNumber: 1,
      round: 1,
      deadline: null,
      busyUntil: now,
      winnerId: null,
      startedAt: now,
      endedAt: null,
      seq: 0,
    };
    this.decks = {
      jackpot: this.shuffle(CARDS.jackpot.map((_, i) => i)),
      twist: this.shuffle(CARDS.twist.map((_, i) => i)),
    };
    this.emit({ t: 'start', order: this.state.players.map((p) => p.id) });
    this.emit({ t: 'turn', playerId: this.state.players[0].id, turnNumber: 1, round: 1 });
    this.finalize(true);
  }

  // ---------------------------------------------------------------- public API

  takeEvents(): GameEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  get over(): boolean {
    return this.state.phase === 'gameOver';
  }

  act(playerId: PlayerId, action: GameAction): Result {
    const s = this.state;
    if (s.phase === 'gameOver') return fail('The game is over');
    const p = getPlayer(s, playerId);
    if (!p || p.bankrupt) return fail('You are not playing in this game');
    let r: Result;
    let management = false;
    switch (action.type) {
      case 'roll':
        r = this.roll(p);
        break;
      case 'buy':
        r = this.buy(p);
        break;
      case 'decline':
        r = this.decline(p);
        break;
      case 'bid':
        r = this.bid(p, action.amount);
        break;
      case 'passAuction':
        r = this.passAuction(p);
        break;
      case 'endTurn':
        r = this.endTurn(p);
        break;
      case 'payJail':
        r = this.payJail(p);
        break;
      case 'useJailCard':
        r = this.useJailCard(p);
        break;
      case 'build':
        r = this.build(p, action.tile);
        management = true;
        break;
      case 'sell':
        r = this.sell(p, action.tile);
        management = true;
        break;
      case 'mortgage':
        r = this.mortgage(p, action.tile);
        management = true;
        break;
      case 'unmortgage':
        r = this.unmortgage(p, action.tile);
        management = true;
        break;
      case 'payDebt':
        r = this.payDebt(p);
        break;
      case 'bankrupt':
        r = this.bankruptAction(p);
        break;
      case 'proposeTrade':
        r = this.proposeTrade(p, action.toId, action.give, action.take);
        break;
      case 'acceptTrade':
        r = this.acceptTrade(p, action.tradeId);
        break;
      case 'declineTrade':
        r = this.declineTrade(p, action.tradeId);
        break;
      case 'cancelTrade':
        r = this.cancelTrade(p, action.tradeId);
        break;
      default:
        r = fail('Unknown action');
    }
    if (r.ok) this.finalize(false, management ? playerId : null);
    return r;
  }

  /** Advance timers. Returns true if state changed. */
  tick(): boolean {
    const s = this.state;
    if (s.phase === 'gameOver') return false;
    const now = this.now();
    let changed = false;

    const expired = s.trades.filter((t) => now >= t.expiresAt);
    if (expired.length) {
      s.trades = s.trades.filter((t) => now < t.expiresAt);
      for (const t of expired) this.emit({ t: 'tradeCancelled', tradeId: t.id, fromId: t.fromId, toId: t.toId, reason: 'expired' });
      changed = true;
    }

    if (s.phase === 'auction' && s.auction && now >= s.auction.endsAt) {
      this.endAuction();
      changed = true;
    } else if (s.deadline !== null && now >= s.deadline) {
      const actor = actorId(s);
      if (actor) {
        this.emit({ t: 'timeout', playerId: actor });
        if (!this.autoAct(actor, false)) s.deadline = now + 5000; // safety: never spin
        changed = true;
      } else {
        s.deadline = null;
      }
    }
    if (changed) this.finalize();
    return changed;
  }

  /**
   * Take the minimal sensible action for a player whose input is required (timeouts,
   * disconnected players). Never buys or builds on the player's behalf.
   */
  autoAct(playerId: PlayerId, finalize = true): boolean {
    const s = this.state;
    const p = getPlayer(s, playerId);
    if (!p || p.bankrupt || s.phase === 'gameOver') return false;
    let did = false;
    if (s.phase === 'auction' && s.auction) {
      if (s.auction.participants.includes(p.id) && !s.auction.passed.includes(p.id) && s.auction.bidderId !== p.id) {
        did = this.passAuction(p).ok;
      }
    } else if (actorId(s) === p.id) {
      switch (s.phase) {
        case 'preRoll':
          did = this.roll(p).ok;
          break;
        case 'buyDecision':
          did = this.decline(p).ok;
          break;
        case 'postRoll':
          did = (s.rollAgain ? this.roll(p) : this.endTurn(p)).ok;
          break;
        case 'debt': {
          const debt = s.debts[0];
          this.raiseCash(p, debt.amount);
          did = (p.cash >= debt.amount ? this.payDebt(p) : this.bankruptAction(p)).ok;
          break;
        }
      }
    }
    if (did && finalize) this.finalize();
    return did;
  }

  setConnected(playerId: PlayerId, connected: boolean): void {
    const p = getPlayer(this.state, playerId);
    if (p) p.connected = connected;
  }

  /** Player leaves the game for good: assets return to the bank. */
  forfeit(playerId: PlayerId): void {
    const p = getPlayer(this.state, playerId);
    if (!p || p.bankrupt || this.over) return;
    this.goBankrupt(p, null);
    this.finalize();
  }

  /** End the game immediately (e.g. all humans left), ranking by net worth. */
  abort(): void {
    if (this.over) return;
    this.endGame('abandoned');
    this.finalize();
  }

  /** Sell buildings / mortgage until the player has `target` cash (or nothing is left). */
  raiseCash(p: PlayerState, target: number): void {
    const s = this.state;
    let guard = 0;
    while (p.cash < target && guard++ < 200) {
      // 1) sell a building from the property with the most houses (respects even-selling)
      const sellable = ownedTiles(s, p.id)
        .filter((i) => canSell(s, p.id, i) === null)
        .sort((a, b) => s.tiles[b].houses - s.tiles[a].houses || houseCost(b) - houseCost(a));
      if (sellable.length) {
        this.sell(p, sellable[0]);
        continue;
      }
      // 2) mortgage the cheapest property that is not part of a full district
      const mortgageable = ownedTiles(s, p.id)
        .filter((i) => canMortgage(s, p.id, i) === null)
        .sort((a, b) => this.mortgagePriority(p.id, a) - this.mortgagePriority(p.id, b));
      if (mortgageable.length) {
        this.mortgage(p, mortgageable[0]);
        continue;
      }
      break;
    }
  }

  // ---------------------------------------------------------------- turn flow

  private roll(p: PlayerState): Result {
    const s = this.state;
    if (currentPlayer(s).id !== p.id) return fail('It is not your turn');
    const allowed = s.phase === 'preRoll' || (s.phase === 'postRoll' && s.rollAgain);
    if (!allowed) return fail('You cannot roll right now');
    this.rolls++;
    const d1 = this.die();
    const d2 = this.die();
    const doubles = d1 === d2;
    s.lastRoll = [d1, d2];
    s.rollAgain = false;
    this.emit({ t: 'roll', playerId: p.id, dice: [d1, d2], doubles });

    if (p.inJail) {
      if (doubles) {
        p.inJail = false;
        p.jailTurns = 0;
        this.emit({ t: 'jailFree', playerId: p.id, how: 'doubles' });
        this.moveBy(p, d1 + d2, {});
      } else {
        p.jailTurns++;
        if (p.jailTurns >= MAX_JAIL_TURNS) {
          p.inJail = false;
          p.jailTurns = 0;
          this.emit({ t: 'jailFree', playerId: p.id, how: 'forced' });
          this.charge(p, JAIL_FINE, null, 'fine');
          this.moveBy(p, d1 + d2, {});
        } else {
          this.emit({ t: 'jailStay', playerId: p.id, attempt: p.jailTurns });
        }
      }
    } else {
      if (doubles) {
        s.doublesCount++;
        if (s.doublesCount >= 3) {
          this.emit({ t: 'doublesJail', playerId: p.id });
          this.sendToJail(p, 'doubles');
          this.settle();
          return ok;
        }
        s.rollAgain = true;
      }
      this.moveBy(p, d1 + d2, {});
    }
    this.settle();
    return ok;
  }

  private moveBy(p: PlayerState, steps: number, ctx: LandContext): void {
    const s = this.state;
    const from = p.position;
    const to = (((from + steps) % BOARD_SIZE) + BOARD_SIZE) % BOARD_SIZE;
    const passedStart = steps > 0 && from + steps >= BOARD_SIZE;
    p.position = to;
    this.emit({ t: 'move', playerId: p.id, from, to, steps });
    if (passedStart) {
      const amount = to === 0 && s.settings.doubleStart ? SALARY * 2 : SALARY;
      p.cash += amount;
      this.emit({ t: 'salary', playerId: p.id, amount });
    }
    this.land(p, ctx);
  }

  private land(p: PlayerState, ctx: LandContext): void {
    const s = this.state;
    const tile = TILES[p.position];
    switch (tile.kind) {
      case 'property':
      case 'transit':
      case 'utility': {
        const ts = s.tiles[tile.index];
        if (!ts.owner) {
          s.pendingTile = tile.index;
          return;
        }
        if (ts.owner === p.id || ts.mortgaged) return;
        const owner = getPlayer(s, ts.owner);
        if (!owner || owner.bankrupt) return;
        if (s.settings.noRentInJail && owner.inJail) return;
        const dice = s.lastRoll ? s.lastRoll[0] + s.lastRoll[1] : 7;
        let rent = rentFor(s, tile.index, dice);
        if (ctx.transitDouble && tile.kind === 'transit') rent *= 2;
        if (ctx.utilityTen && tile.kind === 'utility') rent = dice * 10;
        this.charge(p, rent, owner.id, 'rent', tile.index);
        return;
      }
      case 'tax':
        this.charge(p, tile.tax ?? 0, null, 'tax', tile.index);
        return;
      case 'jackpot':
      case 'twist':
        this.drawCard(p, tile.kind);
        return;
      case 'gotojail':
        this.sendToJail(p, 'tile');
        return;
      case 'chill':
        if (s.settings.chillPot && s.pot > 0) {
          const amount = s.pot;
          s.pot = 0;
          p.cash += amount;
          this.emit({ t: 'collect', playerId: p.id, amount, reason: 'pot' });
        }
        return;
      default:
        return;
    }
  }

  private drawCard(p: PlayerState, deck: DeckId): void {
    const pile = this.decks[deck];
    if (pile.length === 0) return; // every card is held as a Jail Pass — impossible in practice
    const index = pile.shift()!;
    const card: CardDef = CARDS[deck][index];
    if (card.effect.kind !== 'jailFree') pile.push(index);
    this.emit({ t: 'card', playerId: p.id, deck, card: index });
    this.applyCard(p, deck, card);
  }

  private applyCard(p: PlayerState, deck: DeckId, card: CardDef): void {
    const s = this.state;
    const e = card.effect;
    switch (e.kind) {
      case 'advance': {
        const steps = (e.to - p.position + BOARD_SIZE) % BOARD_SIZE;
        if (steps > 0) this.moveBy(p, steps, {});
        return;
      }
      case 'nearest': {
        const targets = e.what === 'transit' ? TRANSIT_TILES : UTILITY_TILES;
        let best = BOARD_SIZE;
        for (const t of targets) {
          const d = (t - p.position + BOARD_SIZE) % BOARD_SIZE;
          if (d > 0 && d < best) best = d;
        }
        this.moveBy(p, best, e.what === 'transit' ? { transitDouble: true } : { utilityTen: true });
        return;
      }
      case 'back':
        this.moveBy(p, -e.steps, {});
        return;
      case 'jail':
        this.sendToJail(p, 'card');
        return;
      case 'jailFree':
        p.jailCards.push(deck);
        return;
      case 'collect':
        p.cash += e.amount;
        this.emit({ t: 'collect', playerId: p.id, amount: e.amount, reason: 'card' });
        return;
      case 'pay':
        this.charge(p, e.amount, null, 'fee');
        return;
      case 'payEach':
        for (const o of activePlayers(s)) if (o.id !== p.id) this.charge(p, e.amount, o.id, 'card');
        return;
      case 'collectEach':
        for (const o of activePlayers(s)) if (o.id !== p.id) this.charge(o, e.amount, p.id, 'card');
        return;
      case 'repairs': {
        let total = 0;
        for (const i of ownedTiles(s, p.id)) {
          const h = s.tiles[i].houses;
          total += h === HOTEL_LEVEL ? e.hotel : h * e.house;
        }
        if (total > 0) this.charge(p, total, null, 'repairs');
        return;
      }
    }
  }

  private sendToJail(p: PlayerState, reason: 'tile' | 'card' | 'doubles'): void {
    const s = this.state;
    p.position = JAIL_INDEX;
    p.inJail = true;
    p.jailTurns = 0;
    s.doublesCount = 0;
    s.rollAgain = false;
    this.emit({ t: 'jail', playerId: p.id, reason });
  }

  /** Pay or queue a debt. */
  private charge(p: PlayerState, amount: number, creditorId: PlayerId | null, reason: PayReason, tile?: number): void {
    if (amount <= 0) return;
    if (p.cash >= amount) {
      p.cash -= amount;
      this.credit(creditorId, amount, reason);
      this.emit({ t: 'pay', fromId: p.id, toId: creditorId, amount, reason, tile });
    } else {
      this.state.debts.push({ debtorId: p.id, creditorId, amount, reason, tile });
      this.emit({ t: 'debt', playerId: p.id, toId: creditorId, amount, reason });
    }
  }

  private credit(creditorId: PlayerId | null, amount: number, reason: PayReason): void {
    const s = this.state;
    if (creditorId) {
      const c = getPlayer(s, creditorId);
      if (c && !c.bankrupt) c.cash += amount;
    } else if (s.settings.chillPot && reason !== 'interest' && reason !== 'debt') {
      s.pot += amount;
    }
  }

  /** Decide the phase after resolving a roll / card / auction. */
  private settle(): void {
    const s = this.state;
    if (s.phase === 'gameOver') return;
    if (s.debts.length > 0) {
      if (s.phase !== 'debt') {
        s.resumePhase = s.pendingTile !== null ? 'buyDecision' : 'postRoll';
        s.phase = 'debt';
      }
      return;
    }
    s.phase = s.pendingTile !== null ? 'buyDecision' : 'postRoll';
  }

  private buy(p: PlayerState): Result {
    const s = this.state;
    if (s.phase !== 'buyDecision' || currentPlayer(s).id !== p.id || s.pendingTile === null) return fail('Nothing to buy');
    const price = TILES[s.pendingTile].price ?? 0;
    if (p.cash < price) return fail('Not enough cash — mortgage or sell to raise funds, or start an auction');
    p.cash -= price;
    s.tiles[s.pendingTile].owner = p.id;
    this.emit({ t: 'buy', playerId: p.id, tile: s.pendingTile, price });
    s.pendingTile = null;
    s.phase = 'postRoll';
    return ok;
  }

  private decline(p: PlayerState): Result {
    const s = this.state;
    if (s.phase !== 'buyDecision' || currentPlayer(s).id !== p.id || s.pendingTile === null) return fail('Nothing to decline');
    const tile = s.pendingTile;
    s.pendingTile = null;
    if (s.settings.auctions && activePlayers(s).length > 1) {
      s.auction = {
        tile,
        bid: 0,
        bidderId: null,
        endsAt: Number.MAX_SAFE_INTEGER,
        participants: activePlayers(s).map((x) => x.id),
        passed: [],
      };
      s.phase = 'auction';
      this.emit({ t: 'auctionStart', tile });
    } else {
      s.phase = 'postRoll';
    }
    return ok;
  }

  private bid(p: PlayerState, amount: number): Result {
    const s = this.state;
    const a = s.auction;
    if (s.phase !== 'auction' || !a) return fail('No auction running');
    if (!a.participants.includes(p.id) || a.passed.includes(p.id)) return fail('You are out of this auction');
    if (!Number.isInteger(amount) || amount <= a.bid) return fail('Bid must beat the current bid');
    if (amount > p.cash) return fail('You cannot bid more cash than you have');
    a.bid = amount;
    a.bidderId = p.id;
    a.endsAt = Math.max(a.endsAt, this.now() + AUCTION_BID_EXTEND_MS);
    this.emit({ t: 'bid', playerId: p.id, amount });
    this.maybeEndAuction();
    return ok;
  }

  private passAuction(p: PlayerState): Result {
    const s = this.state;
    const a = s.auction;
    if (s.phase !== 'auction' || !a) return fail('No auction running');
    if (!a.participants.includes(p.id) || a.passed.includes(p.id)) return fail('Already out');
    if (a.bidderId === p.id) return fail('You are the highest bidder');
    a.passed.push(p.id);
    this.emit({ t: 'auctionPass', playerId: p.id });
    this.maybeEndAuction();
    return ok;
  }

  private maybeEndAuction(): void {
    const a = this.state.auction;
    if (!a) return;
    const remaining = a.participants.filter((id) => !a.passed.includes(id) && id !== a.bidderId);
    if (remaining.length === 0) this.endAuction();
  }

  private endAuction(): void {
    const s = this.state;
    const a = s.auction;
    if (!a) return;
    s.auction = null;
    const winner = a.bidderId ? getPlayer(s, a.bidderId) : undefined;
    if (winner && !winner.bankrupt && winner.cash >= a.bid && a.bid > 0) {
      winner.cash -= a.bid;
      s.tiles[a.tile].owner = winner.id;
      this.emit({ t: 'auctionEnd', tile: a.tile, winnerId: winner.id, amount: a.bid });
    } else {
      this.emit({ t: 'auctionEnd', tile: a.tile, winnerId: null, amount: 0 });
    }
    if (this.checkGameOver()) return;
    if (currentPlayer(s).bankrupt) this.advanceTurn();
    else s.phase = 'postRoll';
  }

  private endTurn(p: PlayerState): Result {
    const s = this.state;
    if (currentPlayer(s).id !== p.id) return fail('It is not your turn');
    if (s.phase !== 'postRoll') return fail('Finish your move first');
    if (s.rollAgain) return fail('You rolled doubles — roll again!');
    this.advanceTurn();
    return ok;
  }

  private advanceTurn(): void {
    const s = this.state;
    s.pendingTile = null;
    s.rollAgain = false;
    s.doublesCount = 0;
    s.resumePhase = null;
    if (this.checkGameOver()) return;
    const n = s.players.length;
    const prev = s.turnIndex;
    let next = prev;
    for (let k = 1; k <= n; k++) {
      const j = (prev + k) % n;
      if (!s.players[j].bankrupt) {
        next = j;
        break;
      }
    }
    if (next <= prev) s.round++;
    s.turnIndex = next;
    s.turnNumber++;
    if (s.settings.maxRounds > 0 && s.round > s.settings.maxRounds) {
      s.round = s.settings.maxRounds;
      this.endGame('rounds');
      return;
    }
    s.phase = 'preRoll';
    this.emit({ t: 'turn', playerId: s.players[next].id, turnNumber: s.turnNumber, round: s.round });
  }

  // ---------------------------------------------------------------- jail

  private payJail(p: PlayerState): Result {
    const s = this.state;
    if (currentPlayer(s).id !== p.id || s.phase !== 'preRoll') return fail('You can only pay before rolling on your turn');
    if (!p.inJail) return fail('You are not in Jail');
    if (p.cash < JAIL_FINE) return fail('Not enough cash');
    p.cash -= JAIL_FINE;
    this.credit(null, JAIL_FINE, 'fine');
    this.emit({ t: 'pay', fromId: p.id, toId: null, amount: JAIL_FINE, reason: 'fine' });
    p.inJail = false;
    p.jailTurns = 0;
    this.emit({ t: 'jailFree', playerId: p.id, how: 'fine' });
    return ok;
  }

  private useJailCard(p: PlayerState): Result {
    const s = this.state;
    if (currentPlayer(s).id !== p.id || s.phase !== 'preRoll') return fail('You can only use a pass before rolling on your turn');
    if (!p.inJail) return fail('You are not in Jail');
    const deck = p.jailCards.shift();
    if (!deck) return fail('You have no Jail Pass');
    this.decks[deck].push(jailFreeCardIndex(deck));
    p.inJail = false;
    p.jailTurns = 0;
    this.emit({ t: 'jailFree', playerId: p.id, how: 'card' });
    return ok;
  }

  // ---------------------------------------------------------------- property management

  private build(p: PlayerState, tile: number): Result {
    const s = this.state;
    if (!canManage(s, p.id).improve) return fail('You can build on your turn, before or after rolling');
    const why = canBuild(s, p.id, tile);
    if (why) return fail(why);
    const cost = houseCost(tile);
    p.cash -= cost;
    s.tiles[tile].houses++;
    this.emit({ t: 'build', playerId: p.id, tile, houses: s.tiles[tile].houses, cost });
    return ok;
  }

  private sell(p: PlayerState, tile: number): Result {
    const s = this.state;
    if (!canManage(s, p.id).liquidate) return fail('You cannot sell right now');
    const why = canSell(s, p.id, tile);
    if (why) return fail(why);
    const refund = Math.floor(houseCost(tile) / 2);
    s.tiles[tile].houses--;
    p.cash += refund;
    this.emit({ t: 'sell', playerId: p.id, tile, houses: s.tiles[tile].houses, refund });
    return ok;
  }

  private mortgage(p: PlayerState, tile: number): Result {
    const s = this.state;
    if (!canManage(s, p.id).liquidate) return fail('You cannot mortgage right now');
    const why = canMortgage(s, p.id, tile);
    if (why) return fail(why);
    const amount = mortgageValue(tile);
    s.tiles[tile].mortgaged = true;
    p.cash += amount;
    this.emit({ t: 'mortgage', playerId: p.id, tile, amount });
    return ok;
  }

  private unmortgage(p: PlayerState, tile: number): Result {
    const s = this.state;
    if (!canManage(s, p.id).improve) return fail('You can unmortgage on your turn');
    const why = canUnmortgage(s, p.id, tile);
    if (why) return fail(why);
    const amount = unmortgageCost(tile);
    p.cash -= amount;
    s.tiles[tile].mortgaged = false;
    this.emit({ t: 'unmortgage', playerId: p.id, tile, amount });
    return ok;
  }

  // ---------------------------------------------------------------- debts & bankruptcy

  private payDebt(p: PlayerState): Result {
    const s = this.state;
    const d = s.debts[0];
    if (s.phase !== 'debt' || !d || d.debtorId !== p.id) return fail('You have nothing to pay');
    if (p.cash < d.amount) return fail('Not enough cash — sell buildings or mortgage properties first');
    p.cash -= d.amount;
    const creditor = d.creditorId ? getPlayer(s, d.creditorId) : null;
    const to = creditor && !creditor.bankrupt ? creditor.id : null;
    this.credit(to, d.amount, d.reason);
    this.emit({ t: 'pay', fromId: p.id, toId: to, amount: d.amount, reason: d.reason, tile: d.tile });
    s.debts.shift();
    this.afterDebts();
    return ok;
  }

  private bankruptAction(p: PlayerState): Result {
    const s = this.state;
    const d = s.debts[0];
    if (s.phase !== 'debt' || !d || d.debtorId !== p.id) return fail('You can only declare bankruptcy when you cannot pay a debt');
    const creditor = d.creditorId ? getPlayer(s, d.creditorId) : null;
    this.goBankrupt(p, creditor && !creditor.bankrupt ? creditor.id : null);
    return ok;
  }

  private afterDebts(): void {
    const s = this.state;
    if (s.phase === 'gameOver') return;
    while (s.debts.length && getPlayer(s, s.debts[0].debtorId)?.bankrupt) s.debts.shift();
    if (s.debts.length) {
      s.phase = 'debt';
      return;
    }
    if (this.checkGameOver()) return;
    if (currentPlayer(s).bankrupt) {
      this.advanceTurn();
      return;
    }
    let next: Phase = s.resumePhase ?? 'postRoll';
    if (next === 'buyDecision' && s.pendingTile === null) next = 'postRoll';
    s.phase = next;
    s.resumePhase = null;
  }

  private goBankrupt(p: PlayerState, creditorId: PlayerId | null): void {
    const s = this.state;
    const placeIfOut = activePlayers(s).length;
    // Buildings go back to the bank at half price; proceeds go to the creditor.
    for (const i of ownedTiles(s, p.id)) {
      const ts = s.tiles[i];
      if (ts.houses > 0) {
        p.cash += Math.floor((ts.houses * houseCost(i)) / 2);
        ts.houses = 0;
      }
    }
    const creditor = creditorId ? getPlayer(s, creditorId) : undefined;
    if (creditor && !creditor.bankrupt) {
      creditor.cash += p.cash;
      for (const i of ownedTiles(s, p.id)) s.tiles[i].owner = creditor.id;
      creditor.jailCards.push(...p.jailCards);
    } else {
      for (const i of ownedTiles(s, p.id)) {
        s.tiles[i].owner = null;
        s.tiles[i].mortgaged = false;
      }
      for (const deck of p.jailCards) this.decks[deck].push(jailFreeCardIndex(deck));
    }
    p.cash = 0;
    p.jailCards = [];
    p.inJail = false;
    p.bankrupt = true;
    p.place = placeIfOut;
    this.emit({ t: 'bankrupt', playerId: p.id, creditorId: creditor && !creditor.bankrupt ? creditor.id : null });

    s.debts = s.debts
      .filter((d) => d.debtorId !== p.id)
      .map((d) => (d.creditorId === p.id ? { ...d, creditorId: null } : d));
    const cancelled = s.trades.filter((t) => t.fromId === p.id || t.toId === p.id);
    s.trades = s.trades.filter((t) => t.fromId !== p.id && t.toId !== p.id);
    for (const t of cancelled) this.emit({ t: 'tradeCancelled', tradeId: t.id, fromId: t.fromId, toId: t.toId, reason: 'invalid' });

    if (s.auction) {
      const a = s.auction;
      a.participants = a.participants.filter((id) => id !== p.id);
      a.passed = a.passed.filter((id) => id !== p.id);
      if (a.bidderId === p.id) {
        a.bidderId = null;
        a.bid = 0;
      }
    }

    if (this.checkGameOver()) return;

    const isCurrent = currentPlayer(s).id === p.id;
    if (s.phase === 'auction' && s.auction) {
      if (s.auction.participants.length === 0) this.endAuction();
      else this.maybeEndAuction();
      return;
    }
    if (s.phase === 'debt' || s.debts.length) {
      this.afterDebts();
      return;
    }
    if (isCurrent) this.advanceTurn();
  }

  private checkGameOver(): boolean {
    const s = this.state;
    if (s.phase === 'gameOver') return true;
    if (activePlayers(s).length <= 1) {
      this.endGame('lastStanding');
      return true;
    }
    return false;
  }

  private endGame(reason: 'lastStanding' | 'rounds' | 'abandoned'): void {
    const s = this.state;
    const ranked = activePlayers(s).sort((a, b) => netWorth(s, b.id) - netWorth(s, a.id));
    ranked.forEach((p, i) => (p.place = i + 1));
    s.winnerId = ranked[0]?.id ?? null;
    s.phase = 'gameOver';
    s.endedAt = this.now();
    s.deadline = null;
    s.auction = null;
    s.debts = [];
    s.trades = [];
    s.pendingTile = null;
    this.emit({
      t: 'gameOver',
      winnerId: s.winnerId,
      reason,
      standings: s.players
        .map((p) => ({ id: p.id, place: p.place ?? s.players.length, netWorth: netWorth(s, p.id) }))
        .sort((a, b) => a.place - b.place),
    });
  }

  // ---------------------------------------------------------------- trading

  private normalizeSide(side: TradeSide): TradeSide | null {
    if (!side || typeof side !== 'object') return null;
    const cash = Math.floor(Number(side.cash) || 0);
    const jailCards = Math.floor(Number(side.jailCards) || 0);
    if (cash < 0 || jailCards < 0 || !Array.isArray(side.tiles)) return null;
    const tiles = [...new Set(side.tiles.map((t) => Math.floor(Number(t))))];
    if (tiles.some((t) => !isOwnable(t))) return null;
    return { cash, jailCards, tiles };
  }

  private tradeProblem(from: PlayerState, to: PlayerState, give: TradeSide, take: TradeSide): string | null {
    const s = this.state;
    for (const t of give.tiles) {
      const why = tradeTileProblem(s, from.id, t);
      if (why) return `${TILES[t].name}: ${why}`;
    }
    for (const t of take.tiles) {
      const why = tradeTileProblem(s, to.id, t);
      if (why) return `${TILES[t].name}: ${why}`;
    }
    if (give.cash > from.cash) return `${from.name} does not have that much cash`;
    if (take.cash > to.cash) return `${to.name} does not have that much cash`;
    if (give.jailCards > from.jailCards.length) return `${from.name} does not have that many Jail Passes`;
    if (take.jailCards > to.jailCards.length) return `${to.name} does not have that many Jail Passes`;
    return null;
  }

  private proposeTrade(p: PlayerState, toId: PlayerId, giveRaw: TradeSide, takeRaw: TradeSide): Result {
    const s = this.state;
    const q = getPlayer(s, toId);
    if (!q || q.bankrupt || q.id === p.id) return fail('Pick another player to trade with');
    const give = this.normalizeSide(giveRaw);
    const take = this.normalizeSide(takeRaw);
    if (!give || !take) return fail('Invalid trade');
    const empty = (x: TradeSide) => x.cash === 0 && x.tiles.length === 0 && x.jailCards === 0;
    if (empty(give) && empty(take)) return fail('The trade is empty');
    const why = this.tradeProblem(p, q, give, take);
    if (why) return fail(why);
    if (s.trades.filter((t) => t.fromId === p.id).length >= MAX_OUTGOING_TRADES) return fail('You already have pending offers — wait for an answer');
    const now = this.now();
    const trade: TradeOffer = {
      id: `${s.id}-tr${++this.tradeSeq}`,
      fromId: p.id,
      toId: q.id,
      give,
      take,
      createdAt: now,
      expiresAt: now + tradeTtl(s.settings.timer),
    };
    s.trades.push(trade);
    this.emit({ t: 'tradeProposed', trade });
    return ok;
  }

  private acceptTrade(p: PlayerState, tradeId: string): Result {
    const s = this.state;
    const trade = s.trades.find((t) => t.id === tradeId);
    if (!trade || trade.toId !== p.id) return fail('That offer is no longer available');
    if (s.phase === 'auction') return fail('Wait for the auction to finish');
    const from = getPlayer(s, trade.fromId);
    if (!from || from.bankrupt) return fail('That player is no longer in the game');
    const why = this.tradeProblem(from, p, trade.give, trade.take);
    if (why) {
      s.trades = s.trades.filter((t) => t.id !== tradeId);
      this.emit({ t: 'tradeCancelled', tradeId, fromId: trade.fromId, toId: trade.toId, reason: 'invalid' });
      return fail(why);
    }
    // 10% interest is due on mortgaged properties that change hands.
    const interestFor = (tiles: number[]) => tiles.filter((t) => s.tiles[t].mortgaged).reduce((sum, t) => sum + mortgageInterest(t), 0);
    const fromInterest = interestFor(trade.take.tiles);
    const toInterest = interestFor(trade.give.tiles);
    const fromCashAfter = from.cash - trade.give.cash + trade.take.cash - fromInterest;
    const toCashAfter = p.cash - trade.take.cash + trade.give.cash - toInterest;
    if (fromCashAfter < 0) return fail(`${from.name} cannot cover the mortgage interest`);
    if (toCashAfter < 0) return fail('You cannot cover the mortgage interest on this trade');

    from.cash = fromCashAfter;
    p.cash = toCashAfter;
    for (const t of trade.give.tiles) s.tiles[t].owner = p.id;
    for (const t of trade.take.tiles) s.tiles[t].owner = from.id;
    for (let i = 0; i < trade.give.jailCards; i++) p.jailCards.push(from.jailCards.shift()!);
    for (let i = 0; i < trade.take.jailCards; i++) from.jailCards.push(p.jailCards.shift()!);
    s.trades = s.trades.filter((t) => t.id !== tradeId);
    this.emit({ t: 'tradeAccepted', trade });
    if (fromInterest) this.emit({ t: 'pay', fromId: from.id, toId: null, amount: fromInterest, reason: 'interest' });
    if (toInterest) this.emit({ t: 'pay', fromId: p.id, toId: null, amount: toInterest, reason: 'interest' });
    return ok;
  }

  private declineTrade(p: PlayerState, tradeId: string): Result {
    const s = this.state;
    const trade = s.trades.find((t) => t.id === tradeId);
    if (!trade || trade.toId !== p.id) return fail('That offer is no longer available');
    s.trades = s.trades.filter((t) => t.id !== tradeId);
    this.emit({ t: 'tradeDeclined', tradeId, fromId: trade.fromId, toId: trade.toId });
    return ok;
  }

  private cancelTrade(p: PlayerState, tradeId: string): Result {
    const s = this.state;
    const trade = s.trades.find((t) => t.id === tradeId);
    if (!trade || trade.fromId !== p.id) return fail('That offer is no longer available');
    s.trades = s.trades.filter((t) => t.id !== tradeId);
    this.emit({ t: 'tradeCancelled', tradeId, fromId: trade.fromId, toId: trade.toId, reason: 'cancelled' });
    return ok;
  }

  // ---------------------------------------------------------------- internals

  private mortgagePriority(playerId: PlayerId, tile: number): number {
    const s = this.state;
    const def = TILES[tile];
    // Prefer mortgaging cheap, non-district-completing tiles first.
    let score = def.price ?? 0;
    if (def.kind === 'property' && DISTRICTS[def.district!].tiles.every((i) => s.tiles[i].owner === playerId)) score += 1000;
    return score;
  }

  private emit(e: GameEvent): void {
    this.events.push(e);
    this.animMs += eventDuration(e);
  }

  /** Update animation budget, deadlines and sequence after any state change. */
  private finalize(force = false, managedBy: PlayerId | null = null): void {
    const s = this.state;
    const now = this.now();
    s.busyUntil = Math.max(s.busyUntil, now) + this.animMs;
    this.animMs = 0;

    if (s.phase === 'gameOver') {
      s.deadline = null;
    } else if (s.phase === 'auction' && s.auction) {
      if (s.auction.endsAt === Number.MAX_SAFE_INTEGER) s.auction.endsAt = s.busyUntil + AUCTION_START_MS;
      s.deadline = null;
    } else {
      const actor = actorId(s);
      const key = `${s.phase}|${actor}|${s.turnNumber}|${s.debts.length}|${this.rolls}`;
      if (force || key !== this.phaseKey) {
        const ms = phaseTime(s.settings.timer, s.phase as 'preRoll' | 'buyDecision' | 'postRoll' | 'debt');
        s.deadline = ms === null ? null : s.busyUntil + ms;
      } else if (managedBy && s.deadline !== null) {
        s.deadline = Math.max(s.deadline, now + MANAGE_GRACE_MS);
      }
      this.phaseKey = key;
    }
    s.seq++;
  }

  private die(): number {
    return 1 + Math.floor(this.rand() * 6);
  }

  private shuffle<T>(arr: T[]): T[] {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(this.rand() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }
}
