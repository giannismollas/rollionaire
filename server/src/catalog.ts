import { db } from './db';
import { getSettings } from './settings';
import {
  BUILTIN_ITEMS,
  BUILTIN_PACKS,
  dailyPicks,
  dayEndsAt,
  utcDay,
  type CatalogItem,
  type GemPack,
  type ItemCategory,
  type Rarity,
} from '@shared/cosmetics';

interface ItemRow {
  id: string;
  category: string;
  name: string;
  description: string;
  price: number;
  rarity: string;
  free: number;
  glyph: string | null;
  active: number;
  sort: number;
  builtin: number;
  data: string | null;
  model_url: string | null;
  image_url: string | null;
}

interface PackRow {
  id: string;
  name: string;
  gems: number;
  bonus: number;
  price_cents: number;
  currency: string;
  active: number;
  sort: number;
  badge: string | null;
}

export const CATEGORIES: ItemCategory[] = ['token', 'dice', 'board', 'trail', 'celebration', 'title', 'frame', 'emote'];
export const RARITIES: Rarity[] = ['common', 'rare', 'epic', 'legendary'];

let itemCache: CatalogItem[] | null = null;
let packCache: GemPack[] | null = null;
let version = Date.now();

function toItem(r: ItemRow): CatalogItem {
  let data: unknown = undefined;
  if (r.data) {
    try {
      data = JSON.parse(r.data);
    } catch {
      data = undefined;
    }
  }
  return {
    id: r.id,
    category: r.category as ItemCategory,
    name: r.name,
    description: r.description,
    price: r.price,
    rarity: r.rarity as Rarity,
    free: !!r.free || undefined,
    glyph: r.glyph ?? undefined,
    active: !!r.active,
    sort: r.sort,
    builtin: !!r.builtin,
    data,
    modelUrl: r.model_url,
    imageUrl: r.image_url,
  };
}

function toPack(r: PackRow): GemPack {
  return {
    id: r.id,
    name: r.name,
    gems: r.gems,
    bonus: r.bonus,
    priceCents: r.price_cents,
    currency: r.currency,
    active: !!r.active,
    sort: r.sort,
    badge: r.badge,
  };
}

/** Insert built-in items/packs that are not in the database yet (admin edits are preserved). */
export function seedCatalog(): void {
  const now = Date.now();
  const ins = db.prepare(
    `INSERT OR IGNORE INTO items (id, category, name, description, price, rarity, free, glyph, active, sort, builtin, data, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 1, ?, ?, ?)`,
  );
  for (const i of BUILTIN_ITEMS) {
    ins.run(i.id, i.category, i.name, i.description, i.price, i.rarity, i.free ? 1 : 0, i.glyph ?? null, i.sort, i.data ? JSON.stringify(i.data) : null, now, now);
  }
  const insPack = db.prepare(
    'INSERT OR IGNORE INTO gem_packs (id, name, gems, bonus, price_cents, currency, active, sort, badge) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)',
  );
  for (const p of BUILTIN_PACKS) insPack.run(p.id, p.name, p.gems, p.bonus, p.priceCents, p.currency, p.sort, p.badge ?? null);
  invalidate();
}

export function invalidate(): void {
  itemCache = null;
  packCache = null;
  version = Date.now();
}

export function catalogVersion(): number {
  return version;
}

export function allItems(): CatalogItem[] {
  itemCache ??= (db.prepare('SELECT * FROM items ORDER BY category, sort, price, name').all() as unknown as ItemRow[]).map(toItem);
  return itemCache;
}

export function getItem(id: string): CatalogItem | undefined {
  return allItems().find((i) => i.id === id);
}

export function freeItemIds(): string[] {
  return allItems()
    .filter((i) => i.free)
    .map((i) => i.id);
}

export function allPacks(): GemPack[] {
  packCache ??= (db.prepare('SELECT * FROM gem_packs ORDER BY sort, price_cents').all() as unknown as PackRow[]).map(toPack);
  return packCache;
}

export function getPack(id: string): GemPack | undefined {
  return allPacks().find((p) => p.id === id);
}

/** Today's featured deals: admin override or a deterministic daily rotation. */
export function featured(now = new Date()): { day: string; items: string[]; endsAt: number; discount: number } {
  const s = getSettings();
  const day = utcDay(now);
  const valid = new Set(allItems().filter((i) => i.active && !i.free).map((i) => i.id));
  const override = s.shop.featuredOverride.filter((id) => valid.has(id));
  const pool = allItems()
    .filter((i) => i.active && !i.free && i.category !== 'emote')
    .map((i) => i.id);
  const items = override.length ? override : dailyPicks(day, pool, Math.max(1, s.shop.featuredCount));
  return { day, items, endsAt: dayEndsAt(day), discount: s.economy.featuredDiscount };
}

export function priceOf(itemId: string, now = new Date()): number {
  const item = getItem(itemId);
  if (!item) return Infinity;
  if (item.free) return 0;
  const f = featured(now);
  if (!f.items.includes(itemId) || f.discount <= 0) return item.price;
  return Math.max(0, Math.round((item.price * (1 - f.discount)) / 10) * 10);
}

export function prices(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const i of allItems()) out[i.id] = priceOf(i.id);
  return out;
}

// ---------------------------------------------------------------- admin mutations

export interface ItemInput {
  id?: string;
  category: ItemCategory;
  name: string;
  description?: string;
  price: number;
  rarity: Rarity;
  free?: boolean;
  glyph?: string | null;
  active?: boolean;
  sort?: number;
  data?: unknown;
  modelUrl?: string | null;
  imageUrl?: string | null;
}

export function slugify(name: string, category: string): string {
  const base = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 28);
  let id = `${category}_${base || 'item'}`;
  let n = 2;
  while (getItem(id)) id = `${category}_${base}_${n++}`;
  return id;
}

export function createItem(input: ItemInput): CatalogItem {
  const now = Date.now();
  const id = input.id && /^[a-z0-9_]{3,48}$/.test(input.id) && !getItem(input.id) ? input.id : slugify(input.name, input.category);
  db.prepare(
    `INSERT INTO items (id, category, name, description, price, rarity, free, glyph, active, sort, builtin, data, model_url, image_url, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.category,
    input.name,
    input.description ?? '',
    Math.max(0, Math.floor(input.price)),
    input.rarity,
    input.free ? 1 : 0,
    input.glyph ?? null,
    input.active === false ? 0 : 1,
    input.sort ?? 1000,
    input.data === undefined ? null : JSON.stringify(input.data),
    input.modelUrl ?? null,
    input.imageUrl ?? null,
    now,
    now,
  );
  invalidate();
  return getItem(id)!;
}

export function updateItem(id: string, patch: Partial<ItemInput>): CatalogItem | undefined {
  const cur = getItem(id);
  if (!cur) return undefined;
  const next = {
    name: patch.name ?? cur.name,
    description: patch.description ?? cur.description,
    price: patch.price !== undefined ? Math.max(0, Math.floor(patch.price)) : cur.price,
    rarity: patch.rarity ?? cur.rarity,
    free: patch.free !== undefined ? patch.free : !!cur.free,
    glyph: patch.glyph !== undefined ? patch.glyph : (cur.glyph ?? null),
    active: patch.active !== undefined ? patch.active : cur.active,
    sort: patch.sort ?? cur.sort,
    data: patch.data !== undefined ? patch.data : cur.data,
    modelUrl: patch.modelUrl !== undefined ? patch.modelUrl : (cur.modelUrl ?? null),
    imageUrl: patch.imageUrl !== undefined ? patch.imageUrl : (cur.imageUrl ?? null),
  };
  db.prepare(
    `UPDATE items SET name = ?, description = ?, price = ?, rarity = ?, free = ?, glyph = ?, active = ?, sort = ?, data = ?, model_url = ?, image_url = ?, updated_at = ?
     WHERE id = ?`,
  ).run(
    next.name,
    next.description,
    next.price,
    next.rarity,
    next.free ? 1 : 0,
    next.glyph,
    next.active ? 1 : 0,
    next.sort,
    next.data === undefined || next.data === null ? null : JSON.stringify(next.data),
    next.modelUrl,
    next.imageUrl,
    Date.now(),
    id,
  );
  invalidate();
  return getItem(id);
}

/** Built-in items are only deactivated; custom ones are removed (inventories keep the id harmlessly). */
export function deleteItem(id: string): 'deleted' | 'deactivated' | 'missing' {
  const cur = getItem(id);
  if (!cur) return 'missing';
  if (cur.builtin || cur.free) {
    updateItem(id, { active: false });
    return 'deactivated';
  }
  db.prepare('DELETE FROM items WHERE id = ?').run(id);
  invalidate();
  return 'deleted';
}

export interface PackInput {
  id?: string;
  name: string;
  gems: number;
  bonus?: number;
  priceCents: number;
  currency?: string;
  active?: boolean;
  sort?: number;
  badge?: string | null;
}

export function createPack(input: PackInput): GemPack {
  let id = input.id && /^[a-z0-9_]{3,40}$/.test(input.id) ? input.id : `gems_${input.gems + (input.bonus ?? 0)}`;
  let n = 2;
  while (getPack(id)) id = `${id}_${n++}`;
  db.prepare('INSERT INTO gem_packs (id, name, gems, bonus, price_cents, currency, active, sort, badge) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    id,
    input.name,
    Math.max(1, Math.floor(input.gems)),
    Math.max(0, Math.floor(input.bonus ?? 0)),
    Math.max(50, Math.floor(input.priceCents)),
    (input.currency ?? 'usd').toLowerCase(),
    input.active === false ? 0 : 1,
    input.sort ?? 100,
    input.badge ?? null,
  );
  invalidate();
  return getPack(id)!;
}

export function updatePack(id: string, patch: Partial<PackInput>): GemPack | undefined {
  const cur = getPack(id);
  if (!cur) return undefined;
  db.prepare('UPDATE gem_packs SET name = ?, gems = ?, bonus = ?, price_cents = ?, currency = ?, active = ?, sort = ?, badge = ? WHERE id = ?').run(
    patch.name ?? cur.name,
    Math.max(1, Math.floor(patch.gems ?? cur.gems)),
    Math.max(0, Math.floor(patch.bonus ?? cur.bonus)),
    Math.max(50, Math.floor(patch.priceCents ?? cur.priceCents)),
    (patch.currency ?? cur.currency).toLowerCase(),
    (patch.active ?? cur.active) ? 1 : 0,
    patch.sort ?? cur.sort,
    patch.badge !== undefined ? patch.badge : (cur.badge ?? null),
    id,
  );
  invalidate();
  return getPack(id);
}

export function deletePack(id: string): boolean {
  const r = db.prepare('DELETE FROM gem_packs WHERE id = ?').run(id);
  invalidate();
  return Number(r.changes) > 0;
}
