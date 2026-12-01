import type { GameEvent, TimerMode } from './types';

/**
 * Animation budgets (ms). The server uses these to delay timers and bot moves until clients
 * have finished animating; the client uses them as upper bounds for its animations.
 */
export const ANIM = {
  roll: 1500,
  moveStep: 230,
  moveLongTotal: 2800,
  teleport: 1200,
  card: 2600,
  buy: 700,
  pay: 450,
  /** Rent lingers longer than other payments so everyone sees who paid whom. */
  rent: 1100,
  salary: 300,
  build: 450,
  mortgage: 250,
  auctionEnd: 900,
  bankrupt: 1800,
  turn: 450,
  trade: 700,
  jailStay: 600,
};

export const LONG_MOVE_STEPS = 12;

export function moveDuration(steps: number): number {
  const n = Math.abs(steps);
  return n <= LONG_MOVE_STEPS ? n * ANIM.moveStep + 150 : ANIM.moveLongTotal;
}

export function eventDuration(e: GameEvent): number {
  switch (e.t) {
    case 'roll':
      return ANIM.roll;
    case 'move':
      return moveDuration(e.steps);
    case 'jail':
      return ANIM.teleport;
    case 'card':
      return ANIM.card;
    case 'buy':
      return ANIM.buy;
    case 'pay':
      return e.reason === 'rent' ? ANIM.rent : ANIM.pay;
    case 'salary':
    case 'collect':
      return ANIM.salary;
    case 'build':
    case 'sell':
      return ANIM.build;
    case 'mortgage':
    case 'unmortgage':
      return ANIM.mortgage;
    case 'auctionEnd':
      return ANIM.auctionEnd;
    case 'bankrupt':
      return ANIM.bankrupt;
    case 'turn':
      return ANIM.turn;
    case 'tradeAccepted':
      return ANIM.trade;
    case 'jailStay':
      return ANIM.jailStay;
    default:
      return 0;
  }
}

const TIMER_FACTOR: Record<TimerMode, number | null> = { off: null, relaxed: 2, normal: 1, fast: 0.6 };

export const PHASE_TIME = {
  preRoll: 20_000,
  buyDecision: 20_000,
  postRoll: 25_000,
  debt: 45_000,
};

export const AUCTION_START_MS = 8_000;
export const AUCTION_BID_EXTEND_MS = 4_500;
export const TRADE_TTL_MS = 45_000;
/** When the active player manages properties, make sure they keep at least this much time. */
export const MANAGE_GRACE_MS = 10_000;

export function phaseTime(mode: TimerMode, phase: keyof typeof PHASE_TIME): number | null {
  const f = TIMER_FACTOR[mode];
  return f === null ? null : Math.round(PHASE_TIME[phase] * f);
}

export function tradeTtl(mode: TimerMode): number {
  const f = TIMER_FACTOR[mode];
  return f === null ? 120_000 : Math.round(TRADE_TTL_MS * Math.max(1, f));
}
