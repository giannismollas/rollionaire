import type { DeckId } from './cards';

export type PlayerId = string;

export type TimerMode = 'off' | 'relaxed' | 'normal' | 'fast';

export interface GameSettings {
  startingCash: number;
  /** Declined properties go to auction. */
  auctions: boolean;
  /** Unimproved properties pay double rent when the owner holds the whole district. */
  doubleRentOnSet: boolean;
  /** Houses must be built/sold evenly across a district. */
  evenBuild: boolean;
  /** Taxes and fees go into a pot collected on Chill Zone. */
  chillPot: boolean;
  /** Landing exactly on START pays double salary. */
  doubleStart: boolean;
  /** Owners sitting in Jail cannot collect rent. */
  noRentInJail: boolean;
  timer: TimerMode;
  /** 0 = play until one player remains. Otherwise richest player after N rounds wins. */
  maxRounds: number;
}

export const DEFAULT_SETTINGS: GameSettings = {
  startingCash: 1500,
  auctions: true,
  doubleRentOnSet: true,
  evenBuild: true,
  chillPot: false,
  doubleStart: false,
  noRentInJail: false,
  timer: 'normal',
  maxRounds: 0,
};

export interface TileState {
  owner: PlayerId | null;
  /** 0-4 houses, 5 = hotel */
  houses: number;
  mortgaged: boolean;
}

/** Cosmetics other players see (besides token & dice). */
export interface Cosmetics {
  trail: string | null;
  celebration: string | null;
  title: string | null;
  frame: string | null;
}

export const NO_COSMETICS: Cosmetics = { trail: null, celebration: null, title: null, frame: null };

export interface PlayerState {
  id: PlayerId;
  name: string;
  color: string;
  token: string;
  dice: string;
  cosmetics: Cosmetics;
  level: number;
  isBot: boolean;
  position: number;
  cash: number;
  inJail: boolean;
  jailTurns: number;
  jailCards: DeckId[];
  bankrupt: boolean;
  connected: boolean;
  place: number | null;
}

export type Phase = 'preRoll' | 'buyDecision' | 'auction' | 'postRoll' | 'debt' | 'gameOver';

export interface AuctionState {
  tile: number;
  bid: number;
  bidderId: PlayerId | null;
  endsAt: number;
  participants: PlayerId[];
  passed: PlayerId[];
}

export interface Debt {
  debtorId: PlayerId;
  creditorId: PlayerId | null;
  amount: number;
  reason: PayReason;
  tile?: number;
}

export interface TradeSide {
  cash: number;
  tiles: number[];
  jailCards: number;
}

export interface TradeOffer {
  id: string;
  fromId: PlayerId;
  toId: PlayerId;
  give: TradeSide;
  take: TradeSide;
  createdAt: number;
  expiresAt: number;
}

export interface GameState {
  id: string;
  settings: GameSettings;
  players: PlayerState[];
  tiles: TileState[];
  turnIndex: number;
  phase: Phase;
  resumePhase: Phase | null;
  lastRoll: [number, number] | null;
  doublesCount: number;
  rollAgain: boolean;
  pendingTile: number | null;
  auction: AuctionState | null;
  debts: Debt[];
  trades: TradeOffer[];
  pot: number;
  turnNumber: number;
  round: number;
  deadline: number | null;
  busyUntil: number;
  winnerId: PlayerId | null;
  startedAt: number;
  endedAt: number | null;
  seq: number;
}

export type PayReason = 'rent' | 'tax' | 'fee' | 'fine' | 'repairs' | 'card' | 'interest' | 'debt';

export type GameAction =
  | { type: 'roll' }
  | { type: 'buy' }
  | { type: 'decline' }
  | { type: 'bid'; amount: number }
  | { type: 'passAuction' }
  | { type: 'endTurn' }
  | { type: 'payJail' }
  | { type: 'useJailCard' }
  | { type: 'build'; tile: number }
  | { type: 'sell'; tile: number }
  | { type: 'mortgage'; tile: number }
  | { type: 'unmortgage'; tile: number }
  | { type: 'payDebt' }
  | { type: 'bankrupt' }
  | { type: 'proposeTrade'; toId: PlayerId; give: TradeSide; take: TradeSide }
  | { type: 'acceptTrade'; tradeId: string }
  | { type: 'declineTrade'; tradeId: string }
  | { type: 'cancelTrade'; tradeId: string };

export type GameEvent =
  | { t: 'start'; order: PlayerId[] }
  | { t: 'turn'; playerId: PlayerId; turnNumber: number; round: number }
  | { t: 'roll'; playerId: PlayerId; dice: [number, number]; doubles: boolean }
  | { t: 'move'; playerId: PlayerId; from: number; to: number; steps: number }
  | { t: 'salary'; playerId: PlayerId; amount: number }
  | { t: 'pay'; fromId: PlayerId; toId: PlayerId | null; amount: number; reason: PayReason; tile?: number }
  | { t: 'collect'; playerId: PlayerId; amount: number; reason: 'card' | 'pot' }
  | { t: 'debt'; playerId: PlayerId; toId: PlayerId | null; amount: number; reason: PayReason }
  | { t: 'buy'; playerId: PlayerId; tile: number; price: number }
  | { t: 'card'; playerId: PlayerId; deck: DeckId; card: number }
  | { t: 'jail'; playerId: PlayerId; reason: 'tile' | 'card' | 'doubles' }
  | { t: 'jailFree'; playerId: PlayerId; how: 'doubles' | 'fine' | 'card' | 'forced' }
  | { t: 'jailStay'; playerId: PlayerId; attempt: number }
  | { t: 'auctionStart'; tile: number }
  | { t: 'bid'; playerId: PlayerId; amount: number }
  | { t: 'auctionPass'; playerId: PlayerId }
  | { t: 'auctionEnd'; tile: number; winnerId: PlayerId | null; amount: number }
  | { t: 'build'; playerId: PlayerId; tile: number; houses: number; cost: number }
  | { t: 'sell'; playerId: PlayerId; tile: number; houses: number; refund: number }
  | { t: 'mortgage'; playerId: PlayerId; tile: number; amount: number }
  | { t: 'unmortgage'; playerId: PlayerId; tile: number; amount: number }
  | { t: 'tradeProposed'; trade: TradeOffer }
  | { t: 'tradeAccepted'; trade: TradeOffer }
  | { t: 'tradeDeclined'; tradeId: string; fromId: PlayerId; toId: PlayerId }
  | { t: 'tradeCancelled'; tradeId: string; fromId: PlayerId; toId: PlayerId; reason: 'cancelled' | 'expired' | 'invalid' }
  | { t: 'bankrupt'; playerId: PlayerId; creditorId: PlayerId | null }
  | { t: 'doublesJail'; playerId: PlayerId }
  | { t: 'timeout'; playerId: PlayerId }
  | { t: 'gameOver'; winnerId: PlayerId | null; reason: 'lastStanding' | 'rounds' | 'abandoned'; standings: { id: PlayerId; place: number; netWorth: number }[] };

export type Result<T = undefined> = { ok: true; data?: T } | { ok: false; error: string };
