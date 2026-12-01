/**
 * Headless rules soak test: plays many bot games with a fake clock and checks invariants.
 *   npm run sim -- 300
 */
import { DISTRICTS, TILES } from '../shared/board';
import { GameEngine, type NewPlayer } from '../shared/engine/engine';
import { botAction, botProposeTrade, botRespondToTrade } from '../shared/engine/bot';
import { actorId } from '../shared/rules';
import { DEFAULT_SETTINGS, type GameState } from '../shared/types';

const N = Number(process.argv[2] ?? 200);

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function check(s: GameState): string | null {
  for (const p of s.players) {
    if (p.cash < 0) return `negative cash for ${p.name}: ${p.cash}`;
    if (p.position < 0 || p.position >= 40) return `bad position ${p.position}`;
  }
  for (let i = 0; i < 40; i++) {
    const t = s.tiles[i];
    if (t.owner) {
      const o = s.players.find((p) => p.id === t.owner);
      if (!o) return `tile ${i} owned by unknown`;
      if (o.bankrupt) return `tile ${i} owned by bankrupt ${o.name}`;
    }
    if (t.houses < 0 || t.houses > 5) return `tile ${i} houses ${t.houses}`;
    if (t.houses > 0) {
      const d = DISTRICTS[TILES[i].district!];
      if (!d.tiles.every((j) => s.tiles[j].owner === t.owner)) return `houses on incomplete district ${d.name}`;
      if (d.tiles.some((j) => s.tiles[j].mortgaged)) return `houses with mortgage in ${d.name}`;
      const hs = d.tiles.map((j) => s.tiles[j].houses);
      if (Math.max(...hs) - Math.min(...hs) > 1) return `uneven build in ${d.name}: ${hs}`;
    }
    if (t.mortgaged && !t.owner) return `unowned mortgaged tile ${i}`;
  }
  if (s.phase === 'debt' && s.debts.length === 0) return 'debt phase without debts';
  if (s.phase === 'buyDecision' && s.pendingTile === null) return 'buy phase without tile';
  if (s.phase === 'auction' && !s.auction) return 'auction phase without auction';
  if (s.players[s.turnIndex].bankrupt && s.phase !== 'gameOver') return 'bankrupt player has the turn';
  return null;
}

let errors = 0;
let finished = 0;
let byRounds = 0;
let totalTurns = 0;
let totalEvents = 0;
let actionFailures = 0;
const failureSamples: string[] = [];

for (let g = 0; g < N; g++) {
  const rand = mulberry32(1000 + g);
  let now = 0;
  const humans = g % 5 === 0 ? 1 : 0; // some games include an idle "human" to exercise timeouts
  const players: NewPlayer[] = Array.from({ length: 4 }, (_, i) => ({
    id: `p${i}`,
    name: `P${i}`,
    color: '#fff',
    token: 'token_pawn',
    dice: 'dice_classic',
    level: 1,
    isBot: i >= humans,
  }));
  const engine = new GameEngine(`g${g}`, players, { ...DEFAULT_SETTINGS, maxRounds: 120, chillPot: g % 2 === 0 }, { now: () => now, random: rand });
  let lastProposal = -10;
  for (let step = 0; step < 60000 && !engine.over; step++) {
    now += 700;
    const s = engine.state;
    totalEvents += engine.takeEvents().length;

    for (const t of [...s.trades]) {
      const recipient = s.players.find((p) => p.id === t.toId)!;
      if (recipient.isBot) engine.act(t.toId, botRespondToTrade(s, t.toId, t));
    }

    if (s.phase === 'auction' && s.auction) {
      let acted = false;
      for (const id of [...s.auction.participants]) {
        if (!s.auction) break;
        const pl = s.players.find((p) => p.id === id)!;
        if (!pl.isBot) continue;
        const a = botAction(s, id);
        if (a) {
          const r = engine.act(id, a);
          if (!r.ok) {
            actionFailures++;
            if (failureSamples.length < 8) failureSamples.push(`${a.type}: ${r.error}`);
          }
          acted = true;
        }
      }
      if (!acted) {
        now += 9000;
        engine.tick();
      }
    } else {
      const actor = actorId(s);
      const pl = actor ? s.players.find((p) => p.id === actor) : null;
      if (pl?.isBot) {
        if (s.phase === 'postRoll' && s.turnNumber - lastProposal > 6 && rand() < 0.15) {
          const prop = botProposeTrade(s, pl.id);
          if (prop) {
            lastProposal = s.turnNumber;
            const r = engine.act(pl.id, prop);
            if (!r.ok) {
              actionFailures++;
              if (failureSamples.length < 8) failureSamples.push(`proposeTrade: ${r.error}`);
            }
          }
        }
        const a = botAction(engine.state, pl.id);
        if (a) {
          const r = engine.act(pl.id, a);
          if (!r.ok) {
            actionFailures++;
            if (failureSamples.length < 8) failureSamples.push(`${a.type} in ${engine.state.phase}: ${r.error}`);
            engine.autoAct(pl.id);
          }
        } else {
          engine.tick();
        }
      } else {
        now += 30000; // idle human → let the deadline fire
        engine.tick();
      }
    }
    const problem = check(engine.state);
    if (problem) {
      errors++;
      console.error(`game ${g} step ${step}: ${problem} (phase ${engine.state.phase})`);
      break;
    }
  }
  if (engine.over) {
    finished++;
    totalTurns += engine.state.turnNumber;
    if (engine.state.round >= 120) byRounds++;
  } else {
    errors++;
    console.error(`game ${g} did not finish (phase ${engine.state.phase}, turn ${engine.state.turnNumber})`);
  }
}

console.log(`games: ${N}, finished: ${finished}, ended by round limit: ${byRounds}`);
console.log(`avg turns: ${(totalTurns / Math.max(1, finished)).toFixed(1)}, events: ${totalEvents}`);
console.log(`bot action failures: ${actionFailures}`, failureSamples);
console.log(errors ? `ERRORS: ${errors}` : 'OK — no invariant violations');
process.exit(errors ? 1 : 0);
