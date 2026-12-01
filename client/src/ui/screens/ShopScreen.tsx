import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { Check, Clock, Crown, Dices, Frame, Gem, Map as MapIcon, PartyPopper, Sparkles, Sticker, Tag, Wind } from 'lucide-react';
import { CATEGORY_INFO, RARITY_INFO, formatPrice, type CatalogItem, type GemPack, type ItemCategory } from '@shared/cosmetics';
import { colorHex } from '@shared/brand';
import { useSession } from '../../store/session';
import { useUI } from '../../store/ui';
import { useCatalog } from '../../lib/catalog';
import { buyGemPack } from '../../lib/payments';
import { Gems, useNow } from '../components';
import { GemPackArt, ItemArt } from '../cosmetics';
import { PageHeader, ScreenShell, TopBar } from './shared';
import { duration } from '../../lib/format';

type Tab = 'featured' | 'gems' | ItemCategory;

const TAB_ICONS: Record<Tab, ReactNode> = {
  featured: <Sparkles />,
  gems: <Gem />,
  token: <Crown />,
  dice: <Dices />,
  board: <MapIcon />,
  trail: <Wind />,
  celebration: <PartyPopper />,
  title: <Tag />,
  frame: <Frame />,
  emote: <Sticker />,
};

const ITEM_TABS: ItemCategory[] = ['token', 'dice', 'board', 'trail', 'celebration', 'title', 'frame', 'emote'];

export function ItemPreview({ item, size = 120, color }: { item: CatalogItem; size?: number; color?: string }) {
  const user = useSession((s) => s.user);
  return <ItemArt item={item} size={size} color={color ?? colorHex(user?.avatarColor ?? 'violet')} />;
}

export function ItemCard({ item, onOpen, featured }: { item: CatalogItem; onOpen(): void; featured?: boolean }) {
  const user = useSession((s) => s.user);
  const price = useCatalog((s) => s.prices[item.id] ?? item.price);
  const owned = !!item.free || !!user?.inventory.includes(item.id);
  const equipped = item.category !== 'emote' && (user?.equipped as unknown as Record<string, string | null> | undefined)?.[item.category] === item.id;
  const rarity = RARITY_INFO[item.rarity];
  const discounted = price < item.price;
  return (
    <button className={`item-card rarity-${item.rarity} ${featured ? 'item-featured' : ''}`} onClick={onOpen} style={{ ['--rc' as string]: rarity.color }}>
      {discounted && !owned && <span className="discount-tag">−{Math.round((1 - price / item.price) * 100)}%</span>}
      {!item.active && <span className="discount-tag retired-tag">Retired</span>}
      <span className="item-art">
        <ItemPreview item={item} size={featured ? 150 : 104} />
      </span>
      <span className="item-info">
        <span className="item-rarity">
          {rarity.name} · {CATEGORY_INFO[item.category].name}
        </span>
        <span className="item-name">{item.name}</span>
        <span className="item-foot">
          {equipped ? (
            <span className="badge badge-lime">
              <Check size={12} /> Equipped
            </span>
          ) : owned ? (
            <span className="badge badge-cyan">{item.free ? 'Free' : 'Owned'}</span>
          ) : (
            <span className="item-price">
              {discounted && <s className="dim">{item.price}</s>}
              <Gems amount={price} size={16} />
            </span>
          )}
        </span>
      </span>
    </button>
  );
}

function GemPackCard({ pack }: { pack: GemPack }) {
  const payments = useCatalog((s) => s.payments);
  const [busy, setBusy] = useState(false);
  return (
    <div className={`pack-card ${pack.badge ? 'has-badge' : ''}`}>
      {pack.badge && <span className="pack-badge">{pack.badge}</span>}
      <GemPackArt pack={pack} />
      <div className="pack-name">{pack.name}</div>
      <div className="pack-gems">
        <Gems amount={pack.gems + pack.bonus} size={20} />
      </div>
      {pack.bonus > 0 && <div className="pack-bonus">+{pack.bonus.toLocaleString('en-US')} bonus</div>}
      <button
        className="btn btn-primary btn-block"
        disabled={!payments.enabled || busy}
        onClick={async () => {
          setBusy(true);
          await buyGemPack(pack.id);
          setBusy(false);
        }}
      >
        {payments.enabled ? formatPrice(pack.priceCents, pack.currency) : 'Unavailable'}
      </button>
    </div>
  );
}

export function ShopScreen({ mode }: { mode: 'shop' | 'locker' }) {
  const user = useSession((s) => s.user);
  const items = useCatalog((s) => s.items);
  const packs = useCatalog((s) => s.packs);
  const featured = useCatalog((s) => s.featured);
  const payments = useCatalog((s) => s.payments);
  const [tab, setTab] = useState<Tab>(mode === 'shop' ? 'featured' : 'token');
  const now = useNow(1000);

  useEffect(() => {
    void useCatalog.getState().load();
  }, []);
  useEffect(() => {
    setTab(mode === 'shop' ? 'featured' : 'token');
  }, [mode]);

  const visible = useMemo(() => {
    if (tab === 'featured' || tab === 'gems') return [];
    let list = items.filter((i) => i.category === tab);
    if (mode === 'locker') list = list.filter((i) => i.free || user?.inventory.includes(i.id));
    else list = list.filter((i) => i.active || user?.inventory.includes(i.id));
    return [...list].sort((a, b) => Number(!!b.free) - Number(!!a.free) || a.price - b.price || a.sort - b.sort);
  }, [tab, mode, items, user?.inventory]);

  if (!user) return null;
  const open = (id: string) => useUI.getState().openModal({ kind: 'item', itemId: id });
  const featuredItems = (featured?.items ?? []).map((id) => items.find((i) => i.id === id)).filter((i): i is CatalogItem => !!i);
  const tabs: Tab[] = mode === 'shop' ? ['featured', 'gems', ...ITEM_TABS] : ITEM_TABS;
  const owned = (cat: ItemCategory) => items.filter((i) => i.category === cat && (i.free || user.inventory.includes(i.id))).length;
  const total = (cat: ItemCategory) => items.filter((i) => i.category === cat && (i.active || user.inventory.includes(i.id))).length;

  return (
    <ScreenShell>
      <TopBar />
      <div className="page interactive">
        <motion.div className="page-panel panel" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
          <PageHeader title={mode === 'shop' ? 'Shop' : 'Locker'}>
            <div className="segmented">
              <button aria-pressed={mode === 'shop'} onClick={() => useUI.getState().setScreen('shop')}>
                Shop
              </button>
              <button aria-pressed={mode === 'locker'} onClick={() => useUI.getState().setScreen('locker')}>
                Locker
              </button>
            </div>
          </PageHeader>
          <div className="tabs shop-tabs" role="tablist">
            {tabs.map((t) => (
              <button key={t} className="tab" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>
                {TAB_ICONS[t]} {t === 'featured' ? 'Featured' : t === 'gems' ? 'Gems' : CATEGORY_INFO[t].plural}
                {mode === 'locker' && t !== 'featured' && t !== 'gems' && (
                  <span className="tab-count dim">
                    {owned(t)}/{total(t)}
                  </span>
                )}
              </button>
            ))}
          </div>
          <div className="page-scroll scroll">
            {tab === 'featured' ? (
              <div className="featured">
                <div className="featured-head">
                  <div>
                    <h2>Today’s deals</h2>
                    <p className="muted">Fresh picks every day at {Math.round((featured?.discount ?? 0.25) * 100)}% off.</p>
                  </div>
                  {featured && (
                    <span className="chip">
                      <Clock /> Refreshes in {duration(featured.endsAt - now)}
                    </span>
                  )}
                </div>
                <div className="featured-grid">
                  {featuredItems.map((i) => (
                    <ItemCard key={i.id} item={i} featured onOpen={() => open(i.id)} />
                  ))}
                </div>
                <div className="earn-card card">
                  <div>
                    <h3>Need more gems?</h3>
                    <p className="muted">Win games (+150), place 2nd (+80), claim your daily reward — or grab a gem pack.</p>
                  </div>
                  <button className="btn btn-primary" onClick={() => setTab('gems')}>
                    <Gem /> Get gems
                  </button>
                </div>
              </div>
            ) : tab === 'gems' ? (
              <div className="gems-tab">
                <div className="featured-head">
                  <div>
                    <h2>Gem packs</h2>
                    <p className="muted">Gems unlock tokens, dice, boards and more. You have {user.gems.toLocaleString('en-US')}.</p>
                  </div>
                  {payments.provider === 'sandbox' && <span className="chip test-chip">Test mode — no real charges</span>}
                </div>
                <div className="pack-grid">
                  {packs.map((p) => (
                    <GemPackCard key={p.id} pack={p} />
                  ))}
                </div>
                {!payments.enabled && <p className="dim">Gem purchases are not available on this server yet.</p>}
              </div>
            ) : visible.length === 0 ? (
              <div className="empty big-empty">
                <p>Nothing here yet — visit the shop to grab something shiny.</p>
                <button className="btn btn-primary" onClick={() => useUI.getState().setScreen('shop')}>
                  Go to shop
                </button>
              </div>
            ) : (
              <div className="item-grid">
                {visible.map((i) => (
                  <ItemCard key={i.id} item={i} onOpen={() => open(i.id)} />
                ))}
              </div>
            )}
          </div>
        </motion.div>
      </div>
    </ScreenShell>
  );
}
