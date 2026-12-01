import { create } from 'zustand';
import type { DeckId } from '@shared/cards';
import type { MatchRewards } from '@shared/protocol';
import type { GameState, TradeSide } from '@shared/types';

export interface LogPart {
  t: string;
  c?: string;
  b?: boolean;
}

export interface LogEntry {
  id: number;
  icon: 'dice' | 'money' | 'home' | 'jail' | 'card' | 'trade' | 'gavel' | 'skull' | 'flag' | 'crown' | 'clock' | 'info';
  parts: LogPart[];
}

export interface CardShown {
  deck: DeckId;
  card: number;
  playerId: string;
  key: number;
}

export interface EmoteShown {
  playerId: string;
  glyph: string;
  imageUrl: string | null;
  key: number;
}

interface GameStore {
  latest: GameState | null;
  view: GameState | null;
  offset: number;
  animating: boolean;
  log: LogEntry[];
  card: CardShown | null;
  rewards: MatchRewards | null;
  inspect: number | null;
  hover: number | null;
  sheet: null | 'manage' | 'trade';
  tradeWith: string | null;
  tradeDraft: { give: TradeSide; take: TradeSide } | null;
  emotes: EmoteShown[];
  pushLog(e: Omit<LogEntry, 'id'>): void;
  reset(): void;
  openTrade(withId: string | null, draft?: { give: TradeSide; take: TradeSide } | null): void;
  closeSheet(): void;
}

let logSeq = 0;

export const useGame = create<GameStore>((set, get) => ({
  latest: null,
  view: null,
  offset: 0,
  animating: false,
  log: [],
  card: null,
  rewards: null,
  inspect: null,
  hover: null,
  sheet: null,
  tradeWith: null,
  tradeDraft: null,
  emotes: [],
  pushLog(e) {
    set({ log: [...get().log.slice(-199), { ...e, id: ++logSeq }] });
  },
  reset() {
    set({
      latest: null,
      view: null,
      animating: false,
      log: [],
      card: null,
      rewards: null,
      inspect: null,
      hover: null,
      sheet: null,
      tradeWith: null,
      tradeDraft: null,
      emotes: [],
    });
  },
  openTrade(withId, draft = null) {
    set({ sheet: 'trade', tradeWith: withId, tradeDraft: draft, inspect: null });
  },
  closeSheet() {
    set({ sheet: null, tradeWith: null, tradeDraft: null });
  },
}));

export function serverNow(): number {
  return Date.now() + useGame.getState().offset;
}
