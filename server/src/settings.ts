import { db } from './db';
import {
  BOT_GAME_FACTOR,
  DAILY_REWARD,
  FEATURED_DISCOUNT,
  PLACE_GEMS,
  PLACE_XP,
  STARTING_GEMS,
} from '@shared/cosmetics';
import type { ServerSettings } from '@shared/admin';

export const DEFAULT_SERVER_SETTINGS: ServerSettings = {
  economy: {
    startingGems: STARTING_GEMS,
    dailyReward: DAILY_REWARD,
    placeGems: [...PLACE_GEMS],
    placeXp: [...PLACE_XP],
    botGameFactor: BOT_GAME_FACTOR,
    featuredDiscount: FEATURED_DISCOUNT,
    minTurnsForRewards: 8,
  },
  features: {
    registrationOpen: true,
    guestPlay: true,
    chatEnabled: true,
    maintenance: false,
    maintenanceMessage: 'We are doing a quick upgrade — new games will be back in a few minutes.',
  },
  announcement: { text: '', level: 'info', active: false },
  shop: { featuredOverride: [], featuredCount: 3 },
};

type Key = keyof ServerSettings;
let cache: ServerSettings | null = null;
const listeners = new Set<(s: ServerSettings) => void>();

function load(): ServerSettings {
  const rows = db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[];
  const s: ServerSettings = structuredClone(DEFAULT_SERVER_SETTINGS);
  for (const r of rows) {
    if (!(r.key in s)) continue;
    try {
      const parsed = JSON.parse(r.value);
      (s as unknown as Record<string, unknown>)[r.key] = { ...(s as unknown as Record<string, object>)[r.key], ...parsed };
    } catch {
      /* ignore corrupt row */
    }
  }
  return s;
}

export function getSettings(): ServerSettings {
  cache ??= load();
  return cache;
}

export function updateSettings(patch: Partial<ServerSettings>, by: string | null): ServerSettings {
  const now = Date.now();
  const current = getSettings();
  const next: ServerSettings = structuredClone(current);
  for (const key of Object.keys(patch) as Key[]) {
    if (!(key in DEFAULT_SERVER_SETTINGS)) continue;
    (next as unknown as Record<string, unknown>)[key] = { ...(current as unknown as Record<string, object>)[key], ...(patch[key] as object) };
    db.prepare('INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by').run(
      key,
      JSON.stringify(next[key]),
      now,
      by,
    );
  }
  cache = next;
  for (const l of listeners) l(next);
  return next;
}

export function onSettingsChange(fn: (s: ServerSettings) => void): void {
  listeners.add(fn);
}
