import { GameEngine, type NewPlayer } from '@shared/engine/engine';
import { botAction, botProposeTrade, botRespondToTrade } from '@shared/engine/bot';
import { actorId, getPlayer } from '@shared/rules';
import type { GameAction, GameEvent, GameSettings, GameState, Result } from '@shared/types';
import type { GameUpdate } from '@shared/protocol';

const RECENT_LIMIT = 40;

interface Hooks {
  broadcast(update: GameUpdate): void;
  ended(state: GameState): void;
}

const rand = (min: number, max: number) => min + Math.random() * (max - min);

/** Runs one match: owns the engine, drives bots / absent players and broadcasts updates. */
export class RoomGame {
  readonly engine: GameEngine;
  private due = new Map<string, number>();
  private lastProposal = new Map<string, number>();
  private ended = false;
  private lastSeqSent = -1;
  private recent: GameEvent[] = [];

  constructor(
    readonly matchId: string,
    players: NewPlayer[],
    settings: GameSettings,
    private hooks: Hooks,
  ) {
    this.engine = new GameEngine(matchId, players, settings);
    this.flush(true);
  }

  get state(): GameState {
    return this.engine.state;
  }

  get isOver(): boolean {
    return this.ended;
  }

  act(userId: string, action: GameAction): Result {
    if (this.ended) return { ok: false, error: 'The game is over' };
    const r = this.engine.act(userId, action);
    this.flush();
    return r;
  }

  tick(now: number): void {
    if (this.ended) return;
    this.engine.tick();
    this.runBots(now);
    this.flush();
    if (this.due.size > 64) for (const [k, t] of this.due) if (t < now - 60_000) this.due.delete(k);
  }

  setConnected(userId: string, connected: boolean): void {
    this.engine.setConnected(userId, connected);
    this.flush(true);
  }

  forfeit(userId: string): void {
    this.engine.forfeit(userId);
    this.flush();
  }

  abort(): void {
    this.engine.abort();
    this.flush();
  }

  snapshot(): GameUpdate {
    return { state: structuredClone(this.engine.state), events: [], serverNow: Date.now(), recent: [...this.recent] };
  }

  private schedule(key: string, now: number, min: number, max: number): number {
    let t = this.due.get(key);
    if (t === undefined) {
      t = now + rand(min, max);
      this.due.set(key, t);
    }
    return t;
  }

  /** At most one automated action per tick, so humans can follow along. */
  private runBots(now: number): void {
    const s = this.engine.state;
    if (s.phase === 'gameOver' || now < s.busyUntil) return;

    // Bots answer trade offers
    for (const t of s.trades) {
      const to = getPlayer(s, t.toId);
      if (!to?.isBot) continue;
      const key = `trade:${t.id}`;
      if (now >= this.schedule(key, now, 1800, 4000)) {
        this.due.delete(key);
        this.engine.act(t.toId, botRespondToTrade(s, t.toId, t));
        return;
      }
    }

    // Auctions: bots bid, absent humans pass
    if (s.phase === 'auction' && s.auction) {
      const a = s.auction;
      for (const id of a.participants) {
        const p = getPlayer(s, id);
        if (!p || (!p.isBot && p.connected)) continue;
        if (a.passed.includes(id) || a.bidderId === id) continue;
        const key = `auction:${id}:${a.bid}`;
        if (now >= this.schedule(key, now, p.isBot ? 700 : 1500, p.isBot ? 2300 : 2500)) {
          this.due.delete(key);
          const action: GameAction | null = p.isBot ? botAction(s, id) : { type: 'passAuction' };
          if (action) this.engine.act(id, action);
          return;
        }
      }
      return;
    }

    const actor = actorId(s);
    if (!actor) return;
    const p = getPlayer(s, actor);
    if (!p) return;
    if (p.isBot) {
      const key = `act:${actor}:${s.seq}`;
      if (now < this.schedule(key, now, 600, 1200)) return;
      this.due.delete(key);
      if (s.phase === 'postRoll' && s.turnNumber - (this.lastProposal.get(actor) ?? -99) > 8 && Math.random() < 0.2) {
        const proposal = botProposeTrade(s, actor);
        if (proposal) {
          this.lastProposal.set(actor, s.turnNumber);
          if (this.engine.act(actor, proposal).ok) return;
        }
      }
      const action = botAction(s, actor);
      if (!action || !this.engine.act(actor, action).ok) this.engine.autoAct(actor);
    } else if (!p.connected) {
      const key = `away:${actor}:${s.seq}`;
      if (now < this.schedule(key, now, 2500, 2500)) return;
      this.due.delete(key);
      this.engine.autoAct(actor);
    }
  }

  private flush(force = false): void {
    const events = this.engine.takeEvents();
    const s = this.engine.state;
    if (events.length) {
      for (const e of events) if (e.t !== 'auctionPass' && e.t !== 'move' && e.t !== 'tradeCancelled') this.recent.push(e);
      if (this.recent.length > RECENT_LIMIT) this.recent.splice(0, this.recent.length - RECENT_LIMIT);
    }
    if (events.length || force || s.seq !== this.lastSeqSent) {
      this.lastSeqSent = s.seq;
      this.hooks.broadcast({ state: structuredClone(s), events, serverNow: Date.now() });
    }
    if (s.phase === 'gameOver' && !this.ended) {
      this.ended = true;
      this.hooks.ended(s);
    }
  }
}
