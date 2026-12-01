import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Plus, Search, Upload } from 'lucide-react';
import { CATEGORY_INFO, RARITY_INFO, type CatalogItem, type ItemCategory, type Rarity } from '@shared/cosmetics';
import { BUILTIN_DICE, BUILTIN_THEMES, DEFAULT_THEME, type BoardTheme, type DiceSkinDef, type FrameDef, type ParticleShape, type TitleDef, type TrailDef } from '@shared/skins';
import { useCatalog } from '../../lib/catalog';
import { diceDraftThumb, modelPreview } from '../../three/thumbs';
import { FramePreview, ItemArt, ParticlePreview, TitleBadge } from '../../ui/cosmetics';
import { Card, Confirm, DataTable, Drawer, Field, PageHead, SegmentedTabs, Tag, Toggle, aapi, act, fmtInt, isAdmin, navigate, uploadFile, useData, useDebounced } from '../core';

type AdminItem = CatalogItem & { sales: number; owners: number };
const CATS: ItemCategory[] = ['token', 'dice', 'board', 'trail', 'celebration', 'title', 'frame', 'emote'];
const RARITIES: Rarity[] = ['common', 'rare', 'epic', 'legendary'];
const SHAPES: ParticleShape[] = ['spark', 'star', 'heart', 'coin', 'bubble', 'leaf', 'confetti', 'bill'];

export function Items({ id }: { id: string | null }) {
  const { data, loading, reload } = useData<{ items: AdminItem[] }>('/items');
  const [cat, setCat] = useState<'all' | ItemCategory>('all');
  const [state, setState] = useState<'all' | 'active' | 'retired'>('all');
  const [q, setQ] = useState('');
  const dq = useDebounced(q, 150);
  const [creating, setCreating] = useState<ItemCategory | null>(null);
  const admin = isAdmin();

  const rows = useMemo(() => {
    let list = data?.items ?? null;
    if (!list) return null;
    if (cat !== 'all') list = list.filter((i) => i.category === cat);
    if (state !== 'all') list = list.filter((i) => (state === 'active' ? i.active : !i.active));
    if (dq) list = list.filter((i) => `${i.name} ${i.id}`.toLowerCase().includes(dq.toLowerCase()));
    return list;
  }, [data, cat, state, dq]);

  const refresh = () => {
    reload();
    void useCatalog.getState().load();
  };

  const quickPatch = async (item: AdminItem, patch: Partial<CatalogItem>, msg: string) => {
    if (await act(() => aapi(`/items/${item.id}`, { method: 'PATCH', body: patch }), msg)) refresh();
  };

  const editing = id ? data?.items.find((i) => i.id === id) : undefined;

  return (
    <div className="a-page">
      <PageHead title="Shop items" sub={data ? `${data.items.length} items · ${data.items.filter((i) => i.active).length} on sale` : undefined}>
        {admin && (
          <button className="btn btn-primary" onClick={() => setCreating(cat === 'all' ? 'title' : cat)}>
            <Plus /> New item
          </button>
        )}
      </PageHead>
      <div className="a-toolbar">
        <div className="a-search">
          <Search />
          <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search items" />
        </div>
        <SegmentedTabs
          value={cat}
          onChange={setCat}
          options={[{ value: 'all' as const, label: 'All' }, ...CATS.map((c) => ({ value: c, label: CATEGORY_INFO[c].plural, count: data?.items.filter((i) => i.category === c).length }))]}
        />
        <SegmentedTabs
          value={state}
          onChange={setState}
          options={[
            { value: 'all', label: 'Any' },
            { value: 'active', label: 'On sale' },
            { value: 'retired', label: 'Retired' },
          ]}
        />
      </div>
      <Card>
        <DataTable
          rows={rows}
          rowKey={(i) => i.id}
          loading={loading}
          onRowClick={(i) => navigate('items', i.id)}
          columns={[
            { key: 'a', header: '', width: '64px', render: (i) => <ItemThumb item={i} /> },
            {
              key: 'n',
              header: 'Item',
              render: (i) => (
                <span className="a-player-cell">
                  <b>{i.name}</b>
                  <span className="dim mono">{i.id}</span>
                  {i.builtin ? <Tag>Built-in</Tag> : <Tag kind="info">Custom</Tag>}
                </span>
              ),
            },
            { key: 'c', header: 'Type', render: (i) => CATEGORY_INFO[i.category].name },
            { key: 'r', header: 'Rarity', render: (i) => <span style={{ color: RARITY_INFO[i.rarity].color }}>{RARITY_INFO[i.rarity].name}</span> },
            {
              key: 'p',
              header: 'Price (gems)',
              align: 'right',
              render: (i) =>
                i.free ? (
                  <Tag kind="good">Free</Tag>
                ) : admin ? (
                  <PriceInput value={i.price} onSave={(price) => void quickPatch(i, { price }, `${i.name}: ${fmtInt(price)} gems`)} />
                ) : (
                  fmtInt(i.price)
                ),
            },
            { key: 's', header: 'Sold', align: 'right', render: (i) => <span className="tabular">{fmtInt(i.sales)}</span> },
            { key: 'o', header: 'Owners', align: 'right', render: (i) => <span className="tabular">{fmtInt(i.owners)}</span> },
            {
              key: 'v',
              header: 'On sale',
              render: (i) => (
                <span onClick={(e) => e.stopPropagation()}>
                  <Toggle
                    on={i.active}
                    disabled={!admin}
                    label=""
                    ariaLabel={`${i.name} on sale`}
                    onChange={(v) => void quickPatch(i, { active: v }, v ? `${i.name} is on sale` : `${i.name} retired`)}
                  />
                </span>
              ),
            },
          ]}
        />
      </Card>
      {(editing || creating) && (
        <ItemEditor
          key={editing?.id ?? `new-${creating}`}
          item={editing ?? null}
          category={editing?.category ?? creating!}
          onClose={() => {
            setCreating(null);
            if (id) navigate('items');
          }}
          onSaved={() => {
            refresh();
            setCreating(null);
            navigate('items');
          }}
        />
      )}
    </div>
  );
}

/** List thumbnail. Title badges are too wide for a 48px cell, so titles get a swatch of their colors. */
function ItemThumb({ item }: { item: CatalogItem }) {
  if (item.category === 'title') {
    const d = item.data as TitleDef | undefined;
    const bg = d?.color2 ? `linear-gradient(135deg, ${d.color}, ${d.color2})` : (d?.color ?? '#8B5CFF');
    return (
      <span className="a-item-thumb a-title-thumb" style={{ background: bg }} aria-hidden="true">
        Aa
      </span>
    );
  }
  return (
    <span className="a-item-thumb">
      <ItemArt item={item} size={48} color="#9B6BFF" />
    </span>
  );
}

function PriceInput({ value, onSave }: { value: number; onSave: (v: number) => void }) {
  const [v, setV] = useState(String(value));
  useEffect(() => setV(String(value)), [value]);
  return (
    <input
      className="input a-price-input tabular"
      value={v}
      inputMode="numeric"
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => setV(e.target.value.replace(/\D/g, ''))}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      onBlur={() => {
        const n = Number(v);
        if (v !== '' && n !== value) onSave(n);
        else setV(String(value));
      }}
    />
  );
}

// ---------------------------------------------------------------- editor

function defaultData(category: ItemCategory): unknown {
  switch (category) {
    case 'dice':
      return structuredClone(BUILTIN_DICE.dice_classic);
    case 'board':
      return { ...structuredClone(DEFAULT_THEME), id: 'board_custom' };
    case 'trail':
      return { shape: 'spark', colors: ['#C6FF3D', '#3DE0FF'], glow: true } satisfies TrailDef;
    case 'celebration':
      return { shape: 'confetti', colors: ['#C6FF3D', '#FF4FB8', '#3DE0FF', '#FFC531'] } satisfies TrailDef;
    case 'title':
      return { text: 'New Title', color: '#C6FF3D' } satisfies TitleDef;
    case 'frame':
      return { colors: ['#8B5CFF', '#FF4FB8'], glow: false } satisfies FrameDef;
    default:
      return undefined;
  }
}

function ItemEditor({ item, category: initialCategory, onClose, onSaved }: { item: AdminItem | null; category: ItemCategory; onClose: () => void; onSaved: () => void }) {
  const admin = isAdmin();
  const [category, setCategory] = useState<ItemCategory>(initialCategory);
  const [f, setF] = useState({
    name: item?.name ?? '',
    description: item?.description ?? '',
    rarity: (item?.rarity ?? 'rare') as Rarity,
    price: String(item?.price ?? 500),
    free: !!item?.free,
    active: item?.active ?? true,
    sort: String(item?.sort ?? 1000),
    glyph: item?.glyph ?? '',
    modelUrl: item?.modelUrl ?? null,
    imageUrl: item?.imageUrl ?? null,
  });
  const [data, setData] = useState<unknown>(item?.data ?? defaultData(initialCategory));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!item) setData(defaultData(category));
  }, [category, item]);

  const draft: CatalogItem = {
    id: item?.id ?? 'draft',
    category,
    name: f.name || 'Untitled',
    description: f.description,
    price: Number(f.price) || 0,
    rarity: f.rarity,
    free: f.free,
    glyph: f.glyph || undefined,
    active: f.active,
    sort: Number(f.sort) || 0,
    builtin: !!item?.builtin,
    data,
    modelUrl: f.modelUrl,
    imageUrl: f.imageUrl,
  };

  const save = async () => {
    setBusy(true);
    const body = {
      category,
      name: f.name.trim(),
      description: f.description.trim(),
      rarity: f.rarity,
      price: Number(f.price) || 0,
      free: f.free,
      active: f.active,
      sort: Number(f.sort) || 0,
      glyph: category === 'emote' ? f.glyph || null : null,
      modelUrl: category === 'token' ? f.modelUrl : undefined,
      imageUrl: category === 'emote' ? f.imageUrl : undefined,
      data: ['dice', 'board', 'trail', 'celebration', 'title', 'frame'].includes(category) ? data : undefined,
    };
    const ok = item
      ? await act(() => aapi(`/items/${item.id}`, { method: 'PATCH', body }), 'Item saved')
      : await act(() => aapi('/items', { body }), 'Item created — it is live in the shop');
    setBusy(false);
    if (ok) onSaved();
  };

  return (
    <Drawer
      wide
      title={item ? `Edit ${item.name}` : `New ${CATEGORY_INFO[category].name.toLowerCase()}`}
      sub={item ? <span className="mono">{item.id}</span> : 'Shows up in the shop as soon as you save'}
      onClose={onClose}
      actions={
        item && admin ? (
          <Confirm
            label={item.builtin || item.free ? 'Retire from shop' : 'Delete item'}
            confirmLabel={item.builtin || item.free ? 'Retire' : 'Delete'}
            onConfirm={async () => {
              if (await act(() => aapi(`/items/${item.id}`, { method: 'DELETE' }), item.builtin ? 'Retired' : 'Deleted')) onSaved();
            }}
          />
        ) : undefined
      }
    >
      <div className="a-split">
        <div className="a-form">
          {!item && (
            <Field label="Type">
              <select className="input" value={category} onChange={(e) => setCategory(e.target.value as ItemCategory)}>
                {CATS.map((c) => (
                  <option key={c} value={c}>
                    {CATEGORY_INFO[c].name}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Field label="Name">
            <input className="input" value={f.name} maxLength={40} onChange={(e) => setF({ ...f, name: e.target.value })} />
          </Field>
          <Field label="Description">
            <textarea className="input textarea" value={f.description} maxLength={200} onChange={(e) => setF({ ...f, description: e.target.value })} />
          </Field>
          <div className="a-row-2">
            <Field label="Rarity">
              <select className="input" value={f.rarity} onChange={(e) => setF({ ...f, rarity: e.target.value as Rarity })}>
                {RARITIES.map((r) => (
                  <option key={r} value={r}>
                    {RARITY_INFO[r].name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Price (gems)">
              <input className="input" inputMode="numeric" value={f.price} disabled={f.free} onChange={(e) => setF({ ...f, price: e.target.value.replace(/\D/g, '') })} />
            </Field>
          </div>
          <div className="a-row-2">
            <Toggle on={f.active} onChange={(v) => setF({ ...f, active: v })} label="On sale" />
            <Toggle on={f.free} onChange={(v) => setF({ ...f, free: v })} label="Free for everyone" />
          </div>
          <Field label="Sort order" hint="Lower numbers show first within the same price">
            <input className="input" inputMode="numeric" value={f.sort} onChange={(e) => setF({ ...f, sort: e.target.value.replace(/\D/g, '') })} />
          </Field>
          <div className="a-divider" />
          {category === 'token' && <TokenFields url={f.modelUrl} builtin={!!item?.builtin} onUrl={(modelUrl) => setF({ ...f, modelUrl })} />}
          {category === 'emote' && <EmoteFields glyph={f.glyph} imageUrl={f.imageUrl} onChange={(glyph, imageUrl) => setF({ ...f, glyph, imageUrl })} />}
          {category === 'dice' && <DiceFields def={data as DiceSkinDef} onChange={setData} />}
          {category === 'board' && <BoardFields theme={data as BoardTheme} onChange={setData} />}
          {(category === 'trail' || category === 'celebration') && <ParticleFields def={data as TrailDef} onChange={setData} />}
          {category === 'title' && <TitleFields def={data as TitleDef} onChange={setData} />}
          {category === 'frame' && <FrameFields def={data as FrameDef} onChange={setData} />}
          <button className="btn btn-primary btn-lg" disabled={!admin || busy || !f.name.trim()} onClick={() => void save()}>
            {item ? 'Save changes' : 'Create item'}
          </button>
        </div>
        <div className="a-preview-col">
          <span className="a-stat-label">Preview</span>
          <div className="a-preview" style={{ ['--rc' as string]: RARITY_INFO[f.rarity].color }}>
            <DraftPreview item={draft} />
          </div>
          <div className="a-preview-meta">
            <span>
              <span style={{ color: RARITY_INFO[f.rarity].color }}>{RARITY_INFO[f.rarity].name}</span> · {CATEGORY_INFO[category].name}
            </span>
            <b>{draft.name}</b>
            <span className="dim">{f.free ? 'Free' : `${fmtInt(draft.price)} gems`}</span>
          </div>
        </div>
      </div>
    </Drawer>
  );
}

function DraftPreview({ item }: { item: CatalogItem }) {
  const [img, setImg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const key = item.category === 'dice' ? JSON.stringify(item.data) : item.category === 'token' ? (item.modelUrl ?? item.id) : '';
  useEffect(() => {
    let alive = true;
    setErr(null);
    if (item.category === 'dice') {
      const t = window.setTimeout(() => {
        diceDraftThumb(item.data as DiceSkinDef)
          .then((u) => alive && setImg(u))
          .catch(() => alive && setErr('Preview failed'));
      }, 250);
      return () => {
        alive = false;
        window.clearTimeout(t);
      };
    }
    if (item.category === 'token' && item.modelUrl && !item.builtin) {
      modelPreview(item.modelUrl)
        .then((u) => alive && setImg(u))
        .catch(() => alive && setErr('Could not load that model'));
    }
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  if (err) return <p className="dim">{err}</p>;
  if (item.category === 'dice' || (item.category === 'token' && item.modelUrl && !item.builtin)) {
    return img ? <img src={img} alt="" className="a-preview-img" /> : <span className="spinner" />;
  }
  if (item.category === 'board') return <BoardPreview theme={item.data as BoardTheme} />;
  if (item.category === 'title') return <TitleBadge def={item.data as TitleDef} />;
  if (item.category === 'frame') return <FramePreview def={item.data as FrameDef} size={130} />;
  if (item.category === 'trail') return <ParticlePreview def={item.data as TrailDef} mode="trail" size={180} />;
  if (item.category === 'celebration') return <ParticlePreview def={item.data as TrailDef} mode="burst" size={180} />;
  return <ItemArt item={item} size={170} color="#9B6BFF" />;
}

function BoardPreview({ theme: t }: { theme: BoardTheme }) {
  return (
    <span className="theme-preview" style={{ width: 230, height: 170, background: `linear-gradient(180deg, ${t.skyTop}, ${t.skyMid} 55%, ${t.skyBottom})` }}>
      <span className="theme-island" style={{ background: t.grass, boxShadow: `0 10px 0 ${t.rockTop}, 0 18px 0 ${t.rockBottom}` }}>
        <span className="theme-board" style={{ background: t.board.slab }}>
          <span style={{ background: t.board.tile, borderColor: t.board.rim }} />
        </span>
      </span>
    </span>
  );
}

// ---------------------------------------------------------------- category fields

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="a-color-field">
      <input type="color" value={/^#[0-9a-fA-F]{6}$/.test(value) ? value : '#000000'} onChange={(e) => onChange(e.target.value.toUpperCase())} />
      <span className="grow">{label}</span>
      <input className="input mono" value={value} maxLength={7} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

function Slider({ label, value, min, max, step, onChange }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void }) {
  return (
    <label className="a-slider">
      <span className="grow">{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
      <span className="tabular dim">{value.toFixed(2)}</span>
    </label>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="a-section">
      <h3 className="a-h3">{title}</h3>
      {children}
    </div>
  );
}

function TokenFields({ url, builtin, onUrl }: { url: string | null; builtin: boolean; onUrl: (u: string) => void }) {
  const [busy, setBusy] = useState(false);
  if (builtin) return <p className="dim">Built-in miniatures use the models shipped with the game. Create a new item to add a custom miniature.</p>;
  return (
    <Section title="3D model">
      <p className="a-field-hint">
        Upload a binary glTF (.glb, max 8 MB). Models are auto-scaled to miniature size and centered. Name a material <b>PlayerColor</b> to tint it with each player’s color; keep it under ~15k triangles.
      </p>
      <label className="btn">
        <Upload /> {busy ? 'Uploading…' : url ? 'Replace model' : 'Upload .glb'}
        <input
          type="file"
          accept=".glb,model/gltf-binary"
          hidden
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            setBusy(true);
            const u = await act(() => uploadFile(file, 'model'), 'Model uploaded');
            setBusy(false);
            if (u) onUrl(u);
          }}
        />
      </label>
      {url && <span className="dim mono">{url}</span>}
    </Section>
  );
}

function EmoteFields({ glyph, imageUrl, onChange }: { glyph: string; imageUrl: string | null; onChange: (g: string, img: string | null) => void }) {
  return (
    <Section title="Emote">
      <Field label="Emoji" hint="Paste a single emoji — or upload an image instead">
        <input className="input a-emoji-input" value={glyph} maxLength={16} onChange={(e) => onChange(e.target.value, imageUrl)} />
      </Field>
      <label className="btn">
        <Upload /> {imageUrl ? 'Replace image' : 'Upload image (PNG/WebP/GIF)'}
        <input
          type="file"
          accept="image/png,image/webp,image/gif,image/jpeg"
          hidden
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            const u = await act(() => uploadFile(file, 'image'), 'Image uploaded');
            if (u) onChange(glyph, u);
          }}
        />
      </label>
      {imageUrl && (
        <button className="btn btn-ghost btn-sm" onClick={() => onChange(glyph, null)}>
          Remove image
        </button>
      )}
    </Section>
  );
}

function DiceFields({ def, onChange }: { def: DiceSkinDef; onChange: (d: DiceSkinDef) => void }) {
  const body = def.body;
  const pips = def.pips;
  const setBody = (patch: Partial<DiceSkinDef['body']>) => onChange({ ...def, body: { ...body, ...patch } });
  const setPips = (patch: Partial<DiceSkinDef['pips']>) => onChange({ ...def, pips: { ...pips, ...patch } });
  return (
    <>
      <Field label="Start from">
        <select className="input" value="" onChange={(e) => e.target.value && onChange(structuredClone(BUILTIN_DICE[e.target.value]))}>
          <option value="">Copy a built-in skin…</option>
          {Object.keys(BUILTIN_DICE).map((k) => (
            <option key={k} value={k}>
              {k.replace('dice_', '')}
            </option>
          ))}
        </select>
      </Field>
      <Section title="Body">
        <ColorField label="Color" value={body.color} onChange={(color) => setBody({ color })} />
        <Slider label="Roughness" value={body.roughness ?? 0.35} min={0} max={1} step={0.01} onChange={(roughness) => setBody({ roughness })} />
        <Slider label="Metalness" value={body.metalness ?? 0} min={0} max={1} step={0.01} onChange={(metalness) => setBody({ metalness })} />
        <Slider label="Clear coat" value={body.clearcoat ?? 0} min={0} max={1} step={0.01} onChange={(clearcoat) => setBody({ clearcoat })} />
        <Slider label="Iridescence" value={body.iridescence ?? 0} min={0} max={1} step={0.01} onChange={(iridescence) => setBody({ iridescence })} />
        <Slider label="Glass (transmission)" value={body.transmission ?? 0} min={0} max={1} step={0.01} onChange={(transmission) => setBody({ transmission, thickness: 0.6, ior: 1.5 })} />
        {(body.transmission ?? 0) > 0 && <ColorField label="Glass tint" value={body.attenuationColor ?? '#FFFFFF'} onChange={(attenuationColor) => setBody({ attenuationColor, attenuationDistance: 1 })} />}
      </Section>
      <Section title="Pips">
        <ColorField label="Color" value={pips.color} onChange={(color) => setPips({ color })} />
        <Slider label="Glow" value={pips.emissiveIntensity ?? 0} min={0} max={4} step={0.1} onChange={(v) => setPips({ emissive: pips.color, emissiveIntensity: v })} />
        <Slider label="Metalness" value={pips.metalness ?? 0} min={0} max={1} step={0.01} onChange={(metalness) => setPips({ metalness })} />
      </Section>
    </>
  );
}

const THEME_COLORS: [keyof BoardTheme, string][] = [
  ['skyTop', 'Sky top'],
  ['skyMid', 'Sky middle'],
  ['skyBottom', 'Sky horizon'],
  ['fog', 'Fog'],
  ['grass', 'Ground'],
  ['grassEdge', 'Ground edge'],
  ['rockTop', 'Cliff top'],
  ['rockBottom', 'Cliff bottom'],
  ['trunk', 'Tree trunks'],
  ['rock', 'Rocks'],
  ['cloud', 'Clouds'],
];
const BOARD_COLORS: [keyof BoardTheme['board'], string][] = [
  ['slab', 'Board base'],
  ['rim', 'Accent rim'],
  ['tile', 'Tiles'],
  ['corner', 'Corner tiles'],
  ['center', 'Center'],
  ['centerPattern', 'Center pattern'],
  ['text', 'Text'],
  ['textDim', 'Secondary text'],
];

function BoardFields({ theme, onChange }: { theme: BoardTheme; onChange: (t: BoardTheme) => void }) {
  const t = { ...DEFAULT_THEME, ...theme, board: { ...DEFAULT_THEME.board, ...(theme?.board ?? {}) } };
  return (
    <>
      <Field label="Start from">
        <select className="input" value="" onChange={(e) => e.target.value && onChange({ ...structuredClone(BUILTIN_THEMES[e.target.value]) })}>
          <option value="">Copy a built-in theme…</option>
          {Object.keys(BUILTIN_THEMES).map((k) => (
            <option key={k} value={k}>
              {k.replace('board_', '')}
            </option>
          ))}
        </select>
      </Field>
      <Section title="World">
        {THEME_COLORS.map(([k, label]) => (
          <ColorField key={k} label={label} value={String(t[k])} onChange={(v) => onChange({ ...t, [k]: v })} />
        ))}
        {t.foliage.map((c, i) => (
          <ColorField key={i} label={`Foliage ${i + 1}`} value={c} onChange={(v) => onChange({ ...t, foliage: t.foliage.map((x, j) => (j === i ? v : x)) })} />
        ))}
      </Section>
      <Section title="Board">
        {BOARD_COLORS.map(([k, label]) => (
          <ColorField key={k} label={label} value={String(t.board[k])} onChange={(v) => onChange({ ...t, board: { ...t.board, [k]: v } })} />
        ))}
        <Toggle on={t.board.glow} onChange={(glow) => onChange({ ...t, board: { ...t.board, glow } })} label="Glowing (neon) tiles" />
      </Section>
      <Section title="Lighting">
        <Slider label="Sun" value={t.sunIntensity} min={0} max={4} step={0.05} onChange={(sunIntensity) => onChange({ ...t, sunIntensity })} />
        <Slider label="Sky light" value={t.hemi} min={0} max={2} step={0.05} onChange={(hemi) => onChange({ ...t, hemi })} />
        <Slider label="Reflections" value={t.env} min={0} max={1.5} step={0.05} onChange={(env) => onChange({ ...t, env })} />
        <Slider label="Bloom" value={t.bloom} min={0} max={2} step={0.05} onChange={(bloom) => onChange({ ...t, bloom })} />
        <Slider label="Cloud opacity" value={t.cloudOpacity} min={0} max={1} step={0.05} onChange={(cloudOpacity) => onChange({ ...t, cloudOpacity })} />
        <Slider label="Lamp glow" value={t.lamps} min={0} max={3} step={0.1} onChange={(lamps) => onChange({ ...t, lamps })} />
        <Toggle on={t.stars} onChange={(stars) => onChange({ ...t, stars })} label="Starry sky" />
      </Section>
    </>
  );
}

function ColorList({ colors, onChange, max = 8 }: { colors: string[]; onChange: (c: string[]) => void; max?: number }) {
  return (
    <div className="a-color-list">
      {colors.map((c, i) => (
        <span key={i} className="a-color-chip">
          <input type="color" value={c} onChange={(e) => onChange(colors.map((x, j) => (j === i ? e.target.value.toUpperCase() : x)))} aria-label={`Color ${i + 1}`} />
          {colors.length > 1 && (
            <button type="button" onClick={() => onChange(colors.filter((_, j) => j !== i))} aria-label="Remove color">
              ×
            </button>
          )}
        </span>
      ))}
      {colors.length < max && (
        <button type="button" className="btn btn-sm" onClick={() => onChange([...colors, '#FFFFFF'])}>
          <Plus /> Color
        </button>
      )}
    </div>
  );
}

function ParticleFields({ def, onChange }: { def: TrailDef; onChange: (d: TrailDef) => void }) {
  return (
    <Section title="Particles">
      <Field label="Shape" group>
        <div className="a-chips">
          {SHAPES.map((s) => (
            <button key={s} type="button" className={`a-chip cap ${def.shape === s ? 'on' : ''}`} onClick={() => onChange({ ...def, shape: s })}>
              {s}
            </button>
          ))}
        </div>
      </Field>
      <Field label="Colors" group>
        <ColorList colors={def.colors} onChange={(colors) => onChange({ ...def, colors })} />
      </Field>
      <Toggle on={!!def.glow} onChange={(glow) => onChange({ ...def, glow })} label="Glow (bright, blooms in game)" />
    </Section>
  );
}

function TitleFields({ def, onChange }: { def: TitleDef; onChange: (d: TitleDef) => void }) {
  return (
    <Section title="Title">
      <Field label="Text" hint="Up to 24 characters">
        <input className="input" value={def.text} maxLength={24} onChange={(e) => onChange({ ...def, text: e.target.value })} />
      </Field>
      <ColorField label="Color" value={def.color} onChange={(color) => onChange({ ...def, color })} />
      <Toggle on={!!def.color2} onChange={(on) => onChange({ ...def, color2: on ? '#FF4FB8' : undefined })} label="Gradient" />
      {def.color2 && <ColorField label="Gradient end" value={def.color2} onChange={(color2) => onChange({ ...def, color2 })} />}
    </Section>
  );
}

function FrameFields({ def, onChange }: { def: FrameDef; onChange: (d: FrameDef) => void }) {
  return (
    <Section title="Frame">
      <Field label="Gradient colors" group>
        <ColorList colors={def.colors} onChange={(colors) => onChange({ ...def, colors })} />
      </Field>
      <Toggle on={!!def.glow} onChange={(glow) => onChange({ ...def, glow })} label="Outer glow" />
    </Section>
  );
}
