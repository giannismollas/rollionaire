import { BUILTIN_DICE, BUILTIN_THEMES, type CelebrationDef, type FrameDef, type TitleDef, type TrailDef } from './skins';

export type ItemCategory = 'token' | 'dice' | 'board' | 'trail' | 'celebration' | 'title' | 'frame' | 'emote';
export type Rarity = 'common' | 'rare' | 'epic' | 'legendary';

/** Cosmetic slots a player equips (emotes are owned, not equipped). */
export const EQUIP_SLOTS = ['token', 'dice', 'board', 'trail', 'celebration', 'title', 'frame'] as const;
export type EquipSlot = (typeof EQUIP_SLOTS)[number];
/** Slots that may be left empty. */
export const OPTIONAL_SLOTS: EquipSlot[] = ['trail', 'celebration', 'title', 'frame'];

export interface CatalogItem {
  id: string;
  category: ItemCategory;
  name: string;
  description: string;
  price: number;
  rarity: Rarity;
  free?: boolean;
  /** emote glyph (emoji) */
  glyph?: string;
  /** visible / purchasable in the shop */
  active: boolean;
  sort: number;
  builtin: boolean;
  /** category-specific definition (dice materials, board theme colors, trail/celebration/title/frame) */
  data?: unknown;
  /** uploaded token model (custom tokens) */
  modelUrl?: string | null;
  /** uploaded image (custom emotes / shop art) */
  imageUrl?: string | null;
}

/** Back-compat alias used across the app. */
export type ShopItem = CatalogItem;

export interface GemPack {
  id: string;
  name: string;
  gems: number;
  bonus: number;
  priceCents: number;
  currency: string;
  active: boolean;
  sort: number;
  badge?: string | null;
}

export const RARITY_INFO: Record<Rarity, { name: string; color: string }> = {
  common: { name: 'Common', color: '#9AA4C7' },
  rare: { name: 'Rare', color: '#3DE0FF' },
  epic: { name: 'Epic', color: '#B57BFF' },
  legendary: { name: 'Legendary', color: '#FFC531' },
};

export const CATEGORY_INFO: Record<ItemCategory, { name: string; plural: string }> = {
  token: { name: 'Miniature', plural: 'Miniatures' },
  dice: { name: 'Dice', plural: 'Dice' },
  board: { name: 'Board theme', plural: 'Boards' },
  trail: { name: 'Move trail', plural: 'Trails' },
  celebration: { name: 'Celebration', plural: 'Celebrations' },
  title: { name: 'Title', plural: 'Titles' },
  frame: { name: 'Frame', plural: 'Frames' },
  emote: { name: 'Emote', plural: 'Emotes' },
};

export const CATEGORY_ORDER: ItemCategory[] = ['token', 'dice', 'board', 'trail', 'celebration', 'title', 'frame', 'emote'];

type Seed = Omit<CatalogItem, 'active' | 'sort' | 'builtin'>;

const T = (id: string, name: string, description: string, price: number, rarity: Rarity, free = false): Seed => ({
  id,
  category: 'token',
  name,
  description,
  price,
  rarity,
  free: free || undefined,
});
const D = (id: string, name: string, description: string, price: number, rarity: Rarity, free = false): Seed => ({
  id,
  category: 'dice',
  name,
  description,
  price,
  rarity,
  free: free || undefined,
  data: BUILTIN_DICE[id],
});
const B = (id: string, name: string, description: string, price: number, rarity: Rarity, free = false): Seed => ({
  id,
  category: 'board',
  name,
  description,
  price,
  rarity,
  free: free || undefined,
  data: BUILTIN_THEMES[id],
});
const E = (id: string, name: string, description: string, glyph: string, price: number, rarity: Rarity, free = false): Seed => ({
  id,
  category: 'emote',
  name,
  description,
  glyph,
  price,
  rarity,
  free: free || undefined,
});
const TR = (id: string, name: string, description: string, price: number, rarity: Rarity, data: TrailDef): Seed => ({ id, category: 'trail', name, description, price, rarity, data });
const C = (id: string, name: string, description: string, price: number, rarity: Rarity, data: CelebrationDef, free = false): Seed => ({
  id,
  category: 'celebration',
  name,
  description,
  price,
  rarity,
  data,
  free: free || undefined,
});
const TI = (id: string, description: string, price: number, rarity: Rarity, data: TitleDef, free = false): Seed => ({
  id,
  category: 'title',
  name: data.text,
  description,
  price,
  rarity,
  data,
  free: free || undefined,
});
const F = (id: string, name: string, description: string, price: number, rarity: Rarity, data: FrameDef): Seed => ({ id, category: 'frame', name, description, price, rarity, data });

const SEEDS: Seed[] = [
  // Tokens
  T('token_pawn', 'Classic Pawn', 'The timeless piece. Humble beginnings, big ambitions.', 0, 'common', true),
  // Free starter set: everyone owns these, so a full table of new players can still pick four different miniatures.
  T('token_die', 'High Roller', 'Lets the dice do the talking.', 0, 'common', true),
  T('token_cone', 'Road Block', 'Every detour leads to its hotels.', 0, 'common', true),
  T('token_hydrant', 'Fire Plug', 'Puts out fires. Starts bidding wars.', 0, 'common', true),
  T('token_rook', 'Castle Keep', 'Never sells. Never surrenders.', 0, 'common', true),
  T('token_frog', 'Hop Tycoon', 'Jumps at every bargain.', 300, 'common'),
  T('token_bulb', 'Bright Idea', 'Its best idea yet: buy the whole street.', 450, 'rare'),
  T('token_skyscraper', 'Sky High', 'The only way is up. Especially the rent.', 550, 'rare'),
  T('token_key', 'Master Key', 'Opens every door. Then buys the building.', 750, 'epic'),
  T('token_whale', 'Big Splash', 'Makes waves at every auction.', 850, 'epic'),
  T('token_dragon', 'Hoard Keeper', 'Sits on its fortune. Literally.', 1800, 'legendary'),
  T('token_donut', 'Glazed Donut', 'Sweet on the outside, ruthless landlord on the inside.', 250, 'common'),
  T('token_icecream', 'Double Scoop', 'Cool under pressure. Melts opponents.', 250, 'common'),
  T('token_mushroom', 'Toadstool', 'Pops up everywhere, owns everything.', 300, 'common'),
  T('token_cactus', 'Prickly Pete', 'Low maintenance. High rent.', 300, 'common'),
  T('token_burger', 'Big Bite', 'Stacked, saucy and hungry for property.', 300, 'common'),
  T('token_rocket', 'Retro Rocket', 'Your net worth is going to the moon.', 450, 'rare'),
  T('token_ghost', 'Boo-geoisie', 'Haunts every property it owns.', 450, 'rare'),
  T('token_gamepad', 'Player One', 'Press start to get rich.', 450, 'rare'),
  T('token_piggy', 'Piggy Bank', 'Saves every coin. Spends none on your rent.', 500, 'rare'),
  T('token_lighthouse', 'Beacon', 'Guides lost travelers straight onto its hotels.', 550, 'rare'),
  T('token_robot', 'Rentbot 3000', 'Calculates rent faster than you can say bankrupt.', 600, 'rare'),
  T('token_planet', 'Ringworld', 'Why own a street when you can own a planet?', 700, 'epic'),
  T('token_balloon', 'Up & Away', 'Floats above the competition.', 750, 'epic'),
  T('token_ufo', 'Close Encounter', 'Abducts properties. Leaves no receipts.', 800, 'epic'),
  T('token_octopus', 'Inky', 'Eight arms. Eight districts.', 800, 'epic'),
  T('token_moneybag', 'Money Bags', 'Subtle? Never heard of it.', 900, 'epic'),
  T('token_gem', 'Brilliant Cut', 'Flawless clarity. Flawless strategy.', 1000, 'epic'),
  T('token_crown', 'The Crown', 'For those born to rule the board.', 1500, 'legendary'),
  T('token_trophy', "Champion's Cup", 'Only for those who never lose. Or say they never lose.', 1600, 'legendary'),

  // Dice
  D('dice_classic', 'Ivory', 'Clean, classic, dependable.', 0, 'common', true),
  D('dice_candy', 'Bubblegum', 'Sweet pink dice with a glossy candy shell.', 200, 'common'),
  D('dice_mint', 'Mint Chip', 'Fresh pastel mint with deep green pips.', 200, 'common'),
  D('dice_midnight', 'Midnight', 'Deep ink body with acid-lime pips.', 300, 'rare'),
  D('dice_ocean', 'Deep Sea', 'Glossy ocean blue with foam-white pips.', 350, 'rare'),
  D('dice_jade', 'Jade', 'Polished green stone, cool to the touch.', 400, 'rare'),
  D('dice_pearl', 'Pearl', 'Iridescent shell that shifts color as it tumbles.', 450, 'rare'),
  D('dice_lava', 'Magma', 'Volcanic rock with molten glowing pips.', 450, 'rare'),
  D('dice_neon', 'Neon Pulse', 'Glowing pips that light up the board.', 650, 'epic'),
  D('dice_galaxy', 'Nebula', 'A pocket galaxy with glowing violet pips.', 700, 'epic'),
  D('dice_obsidian', 'Obsidian', 'Mirror-black glass with solid gold pips.', 750, 'epic'),
  D('dice_glass', 'Crystal', 'Clear glass dice that bend the light.', 850, 'epic'),
  D('dice_holo', 'Hologram', 'Rainbow foil that never looks the same twice.', 900, 'epic'),
  D('dice_gold', '24 Karat', 'Solid gold. Obviously.', 1300, 'legendary'),
  D('dice_ruby', 'Ruby', 'Cut from a single blood-red gemstone.', 1400, 'legendary'),
  D('dice_emerald', 'Emerald', 'Deep green gem with a perfect inner glow.', 1400, 'legendary'),
  D('dice_chrome', 'Liquid Chrome', 'So shiny you can see your opponents sweat.', 1600, 'legendary'),

  // Boards
  B('board_daydream', 'Daydream', 'Pastel skies over a floating island city.', 0, 'common', true),
  B('board_forest', 'Evergreen', 'A mossy island deep in a calm forest.', 500, 'common'),
  B('board_sunset', 'Golden Hour', 'Warm sunset light and long shadows.', 600, 'rare'),
  B('board_desert', 'Dune', 'Sun-baked sand and terracotta cliffs.', 650, 'rare'),
  B('board_tropical', 'Lagoon', 'White sand, turquoise sky, endless summer.', 700, 'rare'),
  B('board_autumn', 'Harvest', 'Crisp air and fiery autumn leaves.', 700, 'rare'),
  B('board_sakura', 'Sakura', 'Cherry blossoms in full bloom.', 800, 'epic'),
  B('board_arctic', 'Arctic', 'Fresh snow, icy blues, cozy vibes.', 800, 'epic'),
  B('board_candy', 'Sugar Rush', 'Cotton-candy clouds and gumdrop trees.', 900, 'epic'),
  B('board_neon', 'Neon Nights', 'The city never sleeps. Glowing streets, synthwave sky.', 1200, 'legendary'),
  B('board_vapor', 'Vaporwave', 'A e s t h e t i c. Pink skies and cyan glow.', 1400, 'legendary'),
  B('board_midnight', 'Black Gold', 'Pure luxury: obsidian board, gold everything.', 1500, 'legendary'),

  // Trails
  TR('trail_sparkle', 'Stardust', 'Leave a shimmer of stardust behind every hop.', 300, 'common', { shape: 'spark', colors: ['#FFFFFF', '#FFE27A', '#C9F2FF'] }),
  TR('trail_bubbles', 'Bubble Pop', 'A stream of floating bubbles.', 300, 'common', { shape: 'bubble', colors: ['#9BE8FF', '#E0F9FF', '#B9C9FF'] }),
  TR('trail_hearts', 'Lovebug', 'Spread the love on every street.', 450, 'rare', { shape: 'heart', colors: ['#FF6FB5', '#FF4F7B', '#FFC2DD'] }),
  TR('trail_leaves', 'Autumn Breeze', 'A swirl of falling leaves.', 450, 'rare', { shape: 'leaf', colors: ['#FF9F43', '#E2582C', '#FFD166'] }),
  TR('trail_stars', 'Shooting Stars', 'Bright little stars in brand colors.', 500, 'rare', { shape: 'star', colors: ['#C6FF3D', '#3DE0FF', '#FF4FB8'], glow: true }),
  TR('trail_coins', 'Cash Flow', 'Drop coins like you mean it.', 700, 'epic', { shape: 'coin', colors: ['#FFC531', '#FFB020', '#FFE27A'] }),
  TR('trail_flames', 'Afterburner', 'Too fast. Too hot.', 800, 'epic', { shape: 'spark', colors: ['#FF5A1F', '#FFC531', '#FF2D2D'], glow: true }),
  TR('trail_rainbow', 'Prism', 'A full-spectrum streak of light.', 1200, 'legendary', { shape: 'star', colors: ['#FF5A5F', '#FF9A3C', '#FFD13B', '#2EE59D', '#3DE0FF', '#8B5CFF'], glow: true }),

  // Celebrations (wins & purchases)
  C('celebration_confetti', 'Classic Confetti', 'The good old confetti burst.', 0, 'common', { shape: 'confetti', colors: ['#C6FF3D', '#FF4FB8', '#3DE0FF', '#FFC531', '#8B5CFF', '#FF5A5F'] }, true),
  C('celebration_hearts', 'Heartfelt', 'Celebrate with a shower of hearts.', 500, 'rare', { shape: 'heart', colors: ['#FF6FB5', '#FF4F7B', '#FFFFFF'] }),
  C('celebration_coins', 'Coin Shower', 'Gold coins rain from the sky.', 600, 'rare', { shape: 'coin', colors: ['#FFC531', '#FFE27A', '#FFB020'] }),
  C('celebration_stars', 'Starburst', 'An explosion of stars.', 800, 'epic', { shape: 'star', colors: ['#FFE27A', '#FFFFFF', '#3DE0FF', '#FF4FB8'], glow: true }),
  C('celebration_cash', 'Money Rain', 'Make it rain. Literally.', 900, 'epic', { shape: 'bill', colors: ['#2EB872', '#4CD68B', '#1E9C5C'] }),
  C('celebration_neon', 'Neon Rave', 'A glowing burst of pure synthwave.', 1300, 'legendary', { shape: 'spark', colors: ['#FF4FD8', '#3DE0FF', '#C6FF3D', '#9B6BFF'], glow: true }),

  // Titles
  TI('title_rookie', 'Everyone starts somewhere.', 0, 'common', { text: 'Rookie', color: '#C3BDE3' }, true),
  TI('title_landlord', 'You own the street. Literally.', 200, 'common', { text: 'Landlord', color: '#C6FF3D' }),
  TI('title_rentlord', 'Rent is due. Always.', 300, 'common', { text: 'Rent Collector', color: '#FFC531' }),
  TI('title_jailbird', 'Frequent guest of the Jail.', 250, 'common', { text: 'Jailbird', color: '#FF8A8C' }),
  TI('title_dealmaker', 'Every trade is a win (for you).', 300, 'rare', { text: 'Dealmaker', color: '#3DE0FF' }),
  TI('title_hotelier', 'Hotels everywhere you look.', 400, 'rare', { text: 'Hotelier', color: '#FF6FB5' }),
  TI('title_comeback', 'Down to $5 and still won.', 450, 'rare', { text: 'Comeback Kid', color: '#2EE59D' }),
  TI('title_dicewhisperer', 'The dice listen to you.', 500, 'rare', { text: 'Dice Whisperer', color: '#B57BFF' }),
  TI('title_tycoon', 'Empire builder.', 600, 'epic', { text: 'Tycoon', color: '#FFC531', color2: '#FF8A3D' }),
  TI('title_mogul', 'Money talks. Yours sings.', 800, 'epic', { text: 'The Mogul', color: '#B57BFF', color2: '#FF4FB8' }),
  TI('title_bankbreaker', 'The bank fears you.', 1200, 'legendary', { text: 'Bank Breaker', color: '#FF5A5F', color2: '#FFC531' }),
  TI('title_rollionaire', 'The highest honor on the board.', 2000, 'legendary', { text: 'Rollionaire', color: '#C6FF3D', color2: '#3DE0FF' }),

  // Frames
  F('frame_lime', 'Acid Lime', 'A bright lime border for your player card.', 250, 'common', { colors: ['#C6FF3D', '#8FD400'] }),
  F('frame_mint', 'Mint', 'Fresh and clean.', 250, 'common', { colors: ['#2EE59D', '#C6FF3D'] }),
  F('frame_sunset', 'Sunset', 'Warm orange fading into pink.', 350, 'rare', { colors: ['#FF9A62', '#FF4FB8'] }),
  F('frame_ocean', 'Lagoon', 'Cool cyan to deep blue.', 350, 'rare', { colors: ['#3DE0FF', '#2E7BFF'] }),
  F('frame_ember', 'Ember', 'Hot coals and sparks.', 450, 'rare', { colors: ['#FF5A5F', '#FFC531'] }),
  F('frame_royal', 'Royal Velvet', 'Violet and magenta, fit for royalty.', 600, 'epic', { colors: ['#8B5CFF', '#FF4FB8'], glow: true }),
  F('frame_gold', '24K Gold', 'A polished gold frame that glows.', 1000, 'legendary', { colors: ['#FFE17A', '#FF9F3D', '#FFE17A'], glow: true }),
  F('frame_holo', 'Holographic', 'A shifting rainbow foil frame.', 1200, 'legendary', { colors: ['#FF5A5F', '#FFC531', '#2EE59D', '#3DE0FF', '#8B5CFF', '#FF4FB8'], glow: true }),

  // Emotes
  E('emote_thumbs', 'Thumbs Up', 'Good roll!', '👍', 0, 'common', true),
  E('emote_laugh', 'LOL', 'Rent? On THAT street?', '😂', 0, 'common', true),
  E('emote_wow', 'Wow', 'Did that just happen?', '😮', 0, 'common', true),
  E('emote_cry', 'Tears', 'Pain. Pure pain.', '😭', 0, 'common', true),
  E('emote_heart', 'Love', 'Spread the love (not the money).', '❤️', 100, 'common'),
  E('emote_please', 'Please', 'Just one good roll. Please.', '🙏', 100, 'common'),
  E('emote_fire', 'On Fire', 'You are on a roll.', '🔥', 150, 'common'),
  E('emote_cool', 'Cool', 'Unbothered. Moisturized. Rich.', '😎', 150, 'common'),
  E('emote_fuming', 'Fuming', 'That rent was personal.', '😤', 150, 'common'),
  E('emote_salute', 'Salute', 'Respect for a great trade.', '🫡', 150, 'common'),
  E('emote_scream', 'Scream', 'Hotel. On. Billionaire. Bay.', '😱', 150, 'common'),
  E('emote_nolook', 'No Look', 'I did not see that roll.', '🙈', 150, 'common'),
  E('emote_clown', 'Clown', 'For questionable trades.', '🤡', 150, 'rare'),
  E('emote_skull', 'Skull', 'I am deceased.', '💀', 150, 'rare'),
  E('emote_party', 'Party', 'Hotel on the board? Party time.', '🎉', 200, 'rare'),
  E('emote_partyface', 'Party Face', 'Birthday card? Pay up.', '🥳', 200, 'rare'),
  E('emote_mindblown', 'Mind Blown', 'Galaxy-brain move.', '🤯', 200, 'rare'),
  E('emote_dice', 'Lucky Dice', 'Feeling lucky.', '🎲', 200, 'rare'),
  E('emote_money', 'Make It Rain', 'Flex responsibly.', '💸', 250, 'epic'),
  E('emote_moneyface', 'Money Face', 'Smells like rent day.', '🤑', 250, 'epic'),
  E('emote_brain', 'Big Brain', '200 IQ trade.', '🧠', 250, 'epic'),
  E('emote_diamond', 'Diamond Hands', 'Never selling Billionaire Bay.', '💎', 300, 'epic'),
  E('emote_crown', 'Bow Down', 'Royalty has arrived.', '👑', 400, 'legendary'),
  E('emote_trophy', 'Champion', 'GG. Easy.', '🏆', 400, 'legendary'),
];

/** Built-in catalog (seeded into the database; admins can edit, disable or add more). */
export const BUILTIN_ITEMS: CatalogItem[] = SEEDS.map((s, i) => ({ ...s, active: true, sort: i, builtin: true }));

/** Built-in fallback lookup (the live catalog comes from the server). */
export const ITEM_MAP: Record<string, CatalogItem> = Object.fromEntries(BUILTIN_ITEMS.map((i) => [i.id, i]));
export const ITEMS = BUILTIN_ITEMS;

export const BUILTIN_PACKS: GemPack[] = [
  { id: 'gems_500', name: 'Handful of Gems', gems: 500, bonus: 0, priceCents: 499, currency: 'usd', active: true, sort: 0, badge: null },
  { id: 'gems_1100', name: 'Gem Pouch', gems: 1000, bonus: 100, priceCents: 999, currency: 'usd', active: true, sort: 1, badge: null },
  { id: 'gems_2400', name: 'Gem Chest', gems: 2000, bonus: 400, priceCents: 1999, currency: 'usd', active: true, sort: 2, badge: 'Popular' },
  { id: 'gems_6500', name: 'Gem Vault', gems: 5000, bonus: 1500, priceCents: 4999, currency: 'usd', active: true, sort: 3, badge: 'Best value' },
  { id: 'gems_14000', name: 'Royal Treasury', gems: 10000, bonus: 4000, priceCents: 9999, currency: 'usd', active: true, sort: 4, badge: null },
];

export const DEFAULT_EQUIPPED = {
  token: 'token_pawn',
  dice: 'dice_classic',
  board: 'board_daydream',
  trail: null as string | null,
  celebration: null as string | null,
  title: null as string | null,
  frame: null as string | null,
};

export const FREE_ITEMS = BUILTIN_ITEMS.filter((i) => i.free).map((i) => i.id);

// ---------------------------------------------------------------- economy defaults (admins override in Settings)

export const STARTING_GEMS = 600;
export const DAILY_REWARD = 100;
export const DAILY_COOLDOWN_MS = 20 * 60 * 60 * 1000;
/** Rewards by finishing place (index 0 = 1st). */
export const PLACE_GEMS = [150, 80, 50, 30];
export const PLACE_XP = [120, 70, 50, 40];
/** Games with no other humans pay out a reduced share. */
export const BOT_GAME_FACTOR = 0.5;
export const FEATURED_DISCOUNT = 0.25;

function hash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Deterministic daily pick of `count` ids from a pool (UTC day). */
export function dailyPicks(day: string, pool: string[], count: number): string[] {
  const picks: string[] = [];
  let seed = hash(day);
  const max = Math.min(count, pool.length);
  let guard = 0;
  while (picks.length < max && guard++ < 1000) {
    seed = Math.imul(seed ^ (seed >>> 15), 2246822507) >>> 0;
    const id = pool[seed % pool.length];
    if (!picks.includes(id)) picks.push(id);
  }
  return picks;
}

export function utcDay(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export function dayEndsAt(day: string): number {
  return new Date(day + 'T00:00:00.000Z').getTime() + 24 * 60 * 60 * 1000;
}

/** Cumulative XP needed to reach a level: 0, 100, 300, 600, 1000, ... */
export function xpForLevel(level: number): number {
  return (100 * (level - 1) * level) / 2;
}

export function levelFromXp(xp: number): number {
  let level = 1;
  while (xpForLevel(level + 1) <= xp) level++;
  return level;
}

export function formatPrice(cents: number, currency = 'usd'): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: currency.toUpperCase() }).format(cents / 100);
}
