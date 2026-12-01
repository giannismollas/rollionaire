/**
 * Rent, debt and bankruptcy rules, checked against the real engine with fixed dice.
 *   npx tsx scripts/rules-test.ts
 */
import { TILES, TRANSIT_RENTS, UTILITY_MULTIPLIERS, mortgageValue } from '../shared/board';
import { GameEngine, type NewPlayer } from '../shared/engine/engine';
import { liquidationValue } from '../shared/rules';
import { DEFAULT_SETTINGS, type GameEvent, type GameSettings } from '../shared/types';

let failures = 0;
function check(name: string, cond: unknown, extra?: unknown): void {
  if (cond) console.log(`  ✔ ${name}`);
  else {
    failures++;
    console.log(`  ✖ ${name}`, extra ?? '');
  }
}

const player = (id: string): NewPlayer => ({ id, name: id, color: '#ffffff', token: 'token_pawn', dice: 'dice_classic', level: 1, isBot: false });

/** A 2-player game (A to move, B owns things) with dice we choose. */
function setup(settings: Partial<GameSettings> = {}) {
  const queue: number[] = [];
  let clock = 1_000_000;
  const engine = new GameEngine('test', [player('A'), player('B')], { ...DEFAULT_SETTINGS, ...settings }, {
    keepOrder: true,
    now: () => clock,
    random: () => (queue.length ? queue.shift()! : 0.5),
  });
  const s = engine.state;
  const A = s.players[0];
  const B = s.players[1];
  const own = (who: { id: string }, ...tiles: number[]) => tiles.forEach((t) => (s.tiles[t].owner = who.id));
  /** Move A from `from` by rolling a + b (a ≠ b, so no doubles). */
  const rollTo = (from: number, to: number) => {
    A.position = from;
    const steps = (to - from + 40) % 40;
    const a = steps > 6 ? 6 : 1;
    const b = steps - a;
    queue.push((a - 1) / 6 + 0.01, (b - 1) / 6 + 0.01);
    engine.takeEvents();
    const r = engine.act('A', { type: 'roll' });
    return { r, events: engine.takeEvents() };
  };
  return { engine, s, A, B, own, rollTo, advance: (ms: number) => (clock += ms) };
}

const paid = (events: GameEvent[]) => events.filter((e): e is Extract<GameEvent, { t: 'pay' }> => e.t === 'pay');

console.log('Rent is charged when you land on someone else’s property');
{
  const { s, A, B, own, rollTo } = setup();
  own(B, 6); // Pixel Plaza, base rent 6
  const { r, events } = rollTo(0, 6);
  const rent = paid(events).find((e) => e.reason === 'rent');
  check('rolled onto Pixel Plaza', r.ok && A.position === 6, r);
  check('A paid $6 rent to B', A.cash === 1500 - 6 && B.cash === 1500 + 6 && rent?.amount === 6 && rent.toId === 'B', { A: A.cash, B: B.cash, rent });
  check('turn goes on normally (no buy prompt)', s.phase === 'postRoll', s.phase);
}
{
  const { A, B, own, rollTo } = setup();
  own(B, 6, 8, 9); // the whole Arcade district
  rollTo(0, 8);
  check('a full district doubles the base rent (Arcade Alley 7 → 14)', A.cash === 1500 - 14 && B.cash === 1500 + 14, { A: A.cash, B: B.cash });
}
{
  const { s, A, B, own, rollTo } = setup();
  own(B, 6, 8, 9);
  s.tiles[9].houses = 3;
  rollTo(0, 9);
  check('3 houses on Joystick Junction charge $310', A.cash === 1500 - 310 && B.cash === 1500 + 310, { A: A.cash, B: B.cash });
}
{
  const { s, A, B, own, rollTo } = setup();
  own(B, 6, 8, 9);
  s.tiles[9].houses = 5;
  rollTo(0, 9);
  check('a hotel on Joystick Junction charges $610', A.cash === 1500 - 610 && B.cash === 1500 + 610, { A: A.cash, B: B.cash });
}
{
  const { s, A, B, own, rollTo } = setup();
  own(B, 6);
  s.tiles[6].mortgaged = true;
  rollTo(0, 6);
  check('no rent on a mortgaged property', A.cash === 1500 && B.cash === 1500, { A: A.cash, B: B.cash });
}
{
  const { A, B, own, rollTo } = setup();
  own(B, 5, 15); // two transit lines
  rollTo(0, 5);
  check(`two transit lines charge $${TRANSIT_RENTS[1]}`, A.cash === 1500 - TRANSIT_RENTS[1] && B.cash === 1500 + TRANSIT_RENTS[1], { A: A.cash, B: B.cash });
}
{
  const { A, B, own, rollTo } = setup();
  own(B, 12); // one utility: 4 × dice
  rollTo(5, 12); // dice 6 + 1 = 7
  check(`one utility charges ${UTILITY_MULTIPLIERS[0]} × dice ($28 on a 7)`, A.cash === 1500 - 28 && B.cash === 1500 + 28, { A: A.cash, B: B.cash });
}
{
  const { s, A, B, own, rollTo } = setup();
  own(B, 6);
  B.inJail = true;
  rollTo(0, 6);
  check('owner in jail still collects (house rule off)', A.cash === 1500 - 6 && B.cash === 1500 + 6, { A: A.cash, B: B.cash, rule: s.settings.noRentInJail });
}

console.log('Not enough cash: raise it, then pay');
{
  const { engine, s, A, B, own, rollTo } = setup();
  own(B, 6, 8, 9);
  s.tiles[9].houses = 3; // rent 310
  own(A, 31, 32); // A can mortgage these: 150 + 155
  A.cash = 100;
  rollTo(0, 9);
  check('A owes $310 with only $100: the game waits in debt', s.phase === 'debt' && s.debts[0]?.amount === 310 && s.debts[0].creditorId === 'B', { phase: s.phase, debts: s.debts });
  check('B has not been paid yet', B.cash === 1500, B.cash);
  const early = engine.act('A', { type: 'payDebt' });
  check('paying without enough cash is refused', !early.ok && /Not enough cash/.test(early.error ?? ''), early);
  const endTurn = engine.act('A', { type: 'endTurn' });
  check('you cannot end your turn while in debt', !endTurn.ok, endTurn);
  engine.act('A', { type: 'mortgage', tile: 31 });
  engine.act('A', { type: 'mortgage', tile: 32 });
  check(`mortgaging raised $${mortgageValue(31) + mortgageValue(32)}`, A.cash === 100 + mortgageValue(31) + mortgageValue(32), A.cash);
  const pay = engine.act('A', { type: 'payDebt' });
  check('now the debt is paid in full to B', pay.ok && B.cash === 1500 + 310 && A.cash === 100 + 305 - 310 && s.debts.length === 0, { pay, A: A.cash, B: B.cash });
  check('…and the turn continues', s.phase === 'postRoll', s.phase);
}
{
  const { engine, s, A, B, own, rollTo } = setup();
  own(B, 6, 8, 9);
  s.tiles[9].houses = 3; // rent 310
  own(A, 11, 13, 14); // A's own full Bloom district with houses to sell
  s.tiles[11].houses = 2;
  s.tiles[13].houses = 2;
  s.tiles[14].houses = 2;
  A.cash = 50;
  rollTo(0, 9);
  // sell houses evenly, one at a time
  for (const t of [11, 13, 14, 11, 13, 14]) engine.act('A', { type: 'sell', tile: t });
  check('selling 6 houses refunds half their price ($300)', A.cash === 50 + 6 * 50, A.cash);
  const pay = engine.act('A', { type: 'payDebt' });
  check('…which covers the rent', pay.ok && B.cash === 1500 + 310, { pay, B: B.cash });
}

console.log('“How much can I still raise?” matches reality');
{
  const { engine, s, A, own } = setup();
  own(A, 11, 13, 14, 1, 5);
  s.tiles[11].houses = 3;
  s.tiles[13].houses = 3;
  s.tiles[14].houses = 2;
  s.tiles[5].mortgaged = true; // already mortgaged: nothing more to raise there
  const promised = liquidationValue(s, 'A');
  const before = A.cash;
  // sell every house evenly, then mortgage everything that can be
  for (let round = 0; round < 3; round++) for (const t of [11, 13, 14]) engine.act('A', { type: 'sell', tile: t });
  for (const t of [11, 13, 14, 1]) engine.act('A', { type: 'mortgage', tile: t });
  check(`the debt screen’s “up to $${promised}” is exactly what selling and mortgaging raises`, A.cash - before === promised, { promised, raised: A.cash - before });
}

console.log('Cannot pay even after selling everything: you go bankrupt');
{
  const { engine, s, A, B, own, rollTo } = setup();
  own(B, 6, 8, 9);
  s.tiles[9].houses = 5; // rent 610
  own(A, 1, 3); // worth only 30 + 35 when mortgaged
  A.cash = 40;
  rollTo(0, 9);
  check('A is in debt for $610', s.phase === 'debt' && s.debts[0]?.amount === 610, s.debts);
  const bust = engine.act('A', { type: 'bankrupt' });
  check('A declares bankruptcy', bust.ok && A.bankrupt, bust);
  check('B gets A’s cash and properties', B.cash === 1500 + 40 && s.tiles[1].owner === 'B' && s.tiles[3].owner === 'B', { B: B.cash, t1: s.tiles[1].owner, t3: s.tiles[3].owner });
  check('with one player left, B wins', s.phase === 'gameOver' && s.winnerId === 'B', { phase: s.phase, winner: s.winnerId });
}
{
  const { engine, s, A, B, own, rollTo, advance } = setup();
  own(B, 6, 8, 9);
  s.tiles[9].houses = 3; // rent 310
  own(A, 31, 32); // can raise 305
  A.cash = 100;
  rollTo(0, 9);
  advance(10 * 60_000); // the debt timer runs out
  engine.tick();
  check('timer runs out: the game mortgages for you and pays', !A.bankrupt && B.cash === 1500 + 310 && s.tiles[31].mortgaged && s.debts.length === 0, {
    A: A.cash,
    B: B.cash,
    phase: s.phase,
  });
}
{
  const { engine, s, A, B, own, rollTo, advance } = setup();
  own(B, 6, 8, 9);
  s.tiles[9].houses = 5; // rent 610
  own(A, 1); // raises only 30
  A.cash = 40;
  rollTo(0, 9);
  advance(10 * 60_000);
  engine.tick();
  check('timer runs out and it still can’t be paid: bankrupt, B takes everything', A.bankrupt && s.tiles[1].owner === 'B' && B.cash === 1500 + 40 + mortgageValue(1), {
    A: A.bankrupt,
    owner: s.tiles[1].owner,
    B: B.cash,
  });
}

console.log(`\nTiles used: ${[6, 8, 9, 5, 12, 31, 32, 11, 13, 14, 1, 3].map((i) => TILES[i].name).join(', ')}`);
console.log(failures ? `${failures} check(s) FAILED` : 'All checks passed');
process.exit(failures ? 1 : 0);
