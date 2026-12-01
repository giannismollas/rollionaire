import { create } from 'zustand';
import { BUILTIN_ITEMS, BUILTIN_PACKS, type CatalogItem, type GemPack, type ItemCategory } from '@shared/cosmetics';
import {
  BUILTIN_DICE,
  BUILTIN_THEMES,
  DEFAULT_CELEBRATION,
  DEFAULT_DICE,
  DEFAULT_THEME,
  type BoardTheme,
  type CelebrationDef,
  type DiceSkinDef,
  type FrameDef,
  type TitleDef,
  type TrailDef,
} from '@shared/skins';
import type { Announcement, CatalogPayload } from '@shared/protocol';
import { api } from './api';

/**
 * The live shop catalog (served by the API, editable by admins). Built-in definitions are used
 * as a fallback until it loads, so the 3D scene never waits on the network.
 */
interface CatalogState {
  items: CatalogItem[];
  byId: Record<string, CatalogItem>;
  packs: GemPack[];
  featured: CatalogPayload['featured'] | null;
  prices: Record<string, number>;
  payments: CatalogPayload['payments'];
  announcement: Announcement | null;
  maintenance: CatalogPayload['maintenance'];
  loaded: boolean;
  version: number;
  load(): Promise<void>;
  setAnnouncement(a: Announcement | null): void;
}

const index = (items: CatalogItem[]) => Object.fromEntries(items.map((i) => [i.id, i]));

export const useCatalog = create<CatalogState>((set) => ({
  items: BUILTIN_ITEMS,
  byId: index(BUILTIN_ITEMS),
  packs: BUILTIN_PACKS,
  featured: null,
  prices: Object.fromEntries(BUILTIN_ITEMS.map((i) => [i.id, i.price])),
  payments: { enabled: false, provider: 'none' },
  announcement: null,
  maintenance: { active: false, message: '' },
  loaded: false,
  version: 0,
  async load() {
    try {
      const c = await api<CatalogPayload>('/catalog', { token: null });
      set({
        items: c.items,
        byId: index(c.items),
        packs: c.packs,
        featured: c.featured,
        prices: c.prices,
        payments: c.payments,
        announcement: c.announcement,
        maintenance: c.maintenance,
        loaded: true,
        version: c.version,
      });
    } catch {
      /* keep built-ins */
    }
  },
  setAnnouncement(announcement) {
    set({ announcement });
  },
}));

export function getItem(id: string | null | undefined): CatalogItem | undefined {
  if (!id) return undefined;
  return useCatalog.getState().byId[id];
}

export function itemsOf(category: ItemCategory): CatalogItem[] {
  return useCatalog.getState().items.filter((i) => i.category === category);
}

export function diceDef(id: string | null | undefined): DiceSkinDef {
  const data = getItem(id)?.data as DiceSkinDef | undefined;
  if (data?.body && data?.pips) return data;
  return (id && BUILTIN_DICE[id]) || DEFAULT_DICE;
}

export function themeDef(id: string | null | undefined): BoardTheme {
  const data = getItem(id)?.data as Partial<BoardTheme> | undefined;
  const base = (id && BUILTIN_THEMES[id]) || DEFAULT_THEME;
  if (!data || typeof data !== 'object') return base;
  return { ...base, ...data, id: id ?? base.id, board: { ...base.board, ...(data.board ?? {}) } };
}

export function trailDef(id: string | null | undefined): TrailDef | null {
  const d = getItem(id)?.data as TrailDef | undefined;
  return d?.shape && d.colors?.length ? d : null;
}

export function celebrationDef(id: string | null | undefined): CelebrationDef {
  const d = getItem(id)?.data as CelebrationDef | undefined;
  return d?.shape && d.colors?.length ? d : DEFAULT_CELEBRATION;
}

export function titleDef(id: string | null | undefined): TitleDef | null {
  const d = getItem(id)?.data as TitleDef | undefined;
  return d?.text ? d : null;
}

export function frameDef(id: string | null | undefined): FrameDef | null {
  const d = getItem(id)?.data as FrameDef | undefined;
  return d?.colors?.length ? d : null;
}

/** CSS background for a frame / title gradient. */
export function gradientCss(colors: string[]): string {
  if (colors.length === 1) return colors[0];
  return `linear-gradient(135deg, ${colors.join(', ')})`;
}
