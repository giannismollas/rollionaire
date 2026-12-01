import { useEffect, useState } from 'react';
import { Download, Plus, Search, Undo2, CircleCheck } from 'lucide-react';
import type { AdminPayment, Paged } from '@shared/admin';
import type { GemPack } from '@shared/cosmetics';
import { useCatalog } from '../../lib/catalog';
import {
  Card,
  Confirm,
  DataTable,
  Drawer,
  Field,
  PageHead,
  Pagination,
  SegmentedTabs,
  StatTile,
  Tag,
  Toggle,
  aapi,
  act,
  ago,
  dateTime,
  fmtInt,
  money,
  navigate,
  panelFetch,
  useData,
  useDebounced,
} from '../core';
import { PaymentTag } from './Dashboard';

// ---------------------------------------------------------------- gem packs

type AdminPack = GemPack & { sold: number; revenueCents: number };

export function Packs({ id }: { id: string | null }) {
  const { data, loading, reload } = useData<{ packs: AdminPack[] }>('/packs');
  const [creating, setCreating] = useState(false);
  const refresh = () => {
    reload();
    void useCatalog.getState().load();
  };
  const editing = id ? data?.packs.find((p) => p.id === id) : undefined;
  const packs = data?.packs ?? null;

  return (
    <div className="a-page">
      <PageHead title="Gem packs" sub="What players can buy with real money. Prices are charged by the payment provider in the pack’s currency.">
        <button className="btn btn-primary" onClick={() => setCreating(true)}>
          <Plus /> New pack
        </button>
      </PageHead>
      <Card>
        <DataTable
          rows={packs}
          rowKey={(p) => p.id}
          loading={loading}
          onRowClick={(p) => navigate('packs', p.id)}
          empty="No gem packs — players cannot buy gems"
          columns={[
            {
              key: 'n',
              header: 'Pack',
              render: (p) => (
                <span className="a-player-cell">
                  <b>{p.name}</b>
                  {p.badge && <Tag kind="accent">{p.badge}</Tag>}
                  {!p.active && <Tag>Hidden</Tag>}
                </span>
              ),
            },
            {
              key: 'g',
              header: 'Gems',
              align: 'right',
              render: (p) => (
                <span className="tabular">
                  {fmtInt(p.gems)}
                  {p.bonus > 0 && <span className="a-bonus"> +{fmtInt(p.bonus)}</span>}
                </span>
              ),
            },
            { key: 'p', header: 'Price', align: 'right', render: (p) => <b className="tabular">{money(p.priceCents, p.currency)}</b> },
            {
              key: 'v',
              header: 'Gems per $1',
              align: 'right',
              render: (p) => <span className="tabular dim">{fmtInt(((p.gems + p.bonus) / p.priceCents) * 100)}</span>,
            },
            { key: 's', header: 'Sold', align: 'right', render: (p) => <span className="tabular">{fmtInt(p.sold)}</span> },
            { key: 'r', header: 'Revenue', align: 'right', render: (p) => <span className="tabular">{money(p.revenueCents, p.currency)}</span> },
            {
              key: 'a',
              header: 'On sale',
              render: (p) => (
                <span onClick={(e) => e.stopPropagation()}>
                  <Toggle
                    on={p.active}
                    label=""
                    ariaLabel={`${p.name} on sale`}
                    onChange={async (active) => {
                      if (await act(() => aapi(`/packs/${p.id}`, { method: 'PATCH', body: { active } }), active ? `${p.name} is on sale` : `${p.name} hidden`)) refresh();
                    }}
                  />
                </span>
              ),
            },
          ]}
        />
      </Card>
      {(editing || creating) && (
        <PackEditor
          key={editing?.id ?? 'new'}
          pack={editing ?? null}
          onClose={() => {
            setCreating(false);
            if (id) navigate('packs');
          }}
          onSaved={() => {
            setCreating(false);
            refresh();
            navigate('packs');
          }}
        />
      )}
    </div>
  );
}

function PackEditor({ pack, onClose, onSaved }: { pack: AdminPack | null; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({
    name: pack?.name ?? '',
    gems: String(pack?.gems ?? 1000),
    bonus: String(pack?.bonus ?? 0),
    price: pack ? (pack.priceCents / 100).toFixed(2) : '9.99',
    currency: pack?.currency ?? 'usd',
    badge: pack?.badge ?? '',
    sort: String(pack?.sort ?? 10),
    active: pack?.active ?? true,
  });
  const [busy, setBusy] = useState(false);
  const cents = Math.round(parseFloat(f.price || '0') * 100);
  const total = (Number(f.gems) || 0) + (Number(f.bonus) || 0);
  const digits = (k: 'gems' | 'bonus' | 'sort') => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value.replace(/\D/g, '') });

  const save = async () => {
    setBusy(true);
    const body = {
      name: f.name.trim(),
      gems: Number(f.gems) || 0,
      bonus: Number(f.bonus) || 0,
      priceCents: cents,
      currency: f.currency.trim().toLowerCase(),
      badge: f.badge.trim() || null,
      sort: Number(f.sort) || 0,
      active: f.active,
    };
    const ok = pack ? await act(() => aapi(`/packs/${pack.id}`, { method: 'PATCH', body }), 'Pack saved') : await act(() => aapi('/packs', { body }), 'Pack created');
    setBusy(false);
    if (ok) onSaved();
  };

  return (
    <Drawer
      title={pack ? `Edit ${pack.name}` : 'New gem pack'}
      sub={pack ? <span className="mono">{pack.id}</span> : undefined}
      onClose={onClose}
      actions={
        pack ? (
          <Confirm
            label="Delete pack"
            confirmLabel="Delete"
            onConfirm={async () => {
              if (await act(() => aapi(`/packs/${pack.id}`, { method: 'DELETE' }), 'Pack deleted')) onSaved();
            }}
          />
        ) : undefined
      }
    >
      <div className="a-form">
        <Field label="Name">
          <input className="input" value={f.name} maxLength={40} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        <div className="a-row-2">
          <Field label="Gems">
            <input className="input" inputMode="numeric" value={f.gems} onChange={digits('gems')} />
          </Field>
          <Field label="Bonus gems" hint="Shown as “+N bonus”">
            <input className="input" inputMode="numeric" value={f.bonus} onChange={digits('bonus')} />
          </Field>
        </div>
        <div className="a-row-2">
          <Field label="Price" hint={cents < 50 ? 'Minimum is 0.50' : `${money(cents, f.currency || 'usd')} · ${fmtInt((total / Math.max(1, cents)) * 100)} gems per 1.00`}>
            <input className="input" inputMode="decimal" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value.replace(/[^\d.]/g, '') })} />
          </Field>
          <Field label="Currency" hint="3-letter ISO code">
            <input className="input mono" value={f.currency} maxLength={3} onChange={(e) => setF({ ...f, currency: e.target.value.replace(/[^a-zA-Z]/g, '') })} />
          </Field>
        </div>
        <div className="a-row-2">
          <Field label="Badge" hint="e.g. Popular, Best value">
            <input className="input" value={f.badge} maxLength={20} onChange={(e) => setF({ ...f, badge: e.target.value })} />
          </Field>
          <Field label="Sort order">
            <input className="input" inputMode="numeric" value={f.sort} onChange={digits('sort')} />
          </Field>
        </div>
        <Toggle on={f.active} onChange={(active) => setF({ ...f, active })} label="On sale" />
        {pack && pack.sold > 0 && <p className="a-field-hint">Changing the price only affects new purchases. {fmtInt(pack.sold)} past sales keep their original amounts.</p>}
        <button className="btn btn-primary btn-lg" disabled={busy || !f.name.trim() || cents < 50 || !Number(f.gems) || f.currency.length !== 3} onClick={() => void save()}>
          {pack ? 'Save pack' : 'Create pack'}
        </button>
      </div>
    </Drawer>
  );
}

// ---------------------------------------------------------------- payments

type PaymentsPage = Paged<AdminPayment> & { totals: { paidCents: number; refundedCents: number; count: number } };

const RANGES = [
  { value: '7', label: '7 days' },
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
  { value: 'all', label: 'All time' },
] as const;
type RangeKey = (typeof RANGES)[number]['value'];

const STATUSES = [
  { value: '', label: 'All' },
  { value: 'paid', label: 'Paid' },
  { value: 'pending', label: 'Pending' },
  { value: 'refunded', label: 'Refunded' },
  { value: 'failed', label: 'Failed' },
  { value: 'canceled', label: 'Canceled' },
];

export function Payments() {
  const [status, setStatus] = useState('');
  const [range, setRange] = useState<RangeKey>('30');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(0);
  const dq = useDebounced(q);
  // Day-aligned so the query string (and the fetch) stays stable between renders.
  const from = range === 'all' ? 0 : Math.floor(Date.now() / 86_400_000) * 86_400_000 - (Number(range) - 1) * 86_400_000;
  useEffect(() => setPage(0), [status, range, dq]);
  const query = `status=${status}&q=${encodeURIComponent(dq)}${from ? `&from=${from}` : ''}`;
  const { data, loading, reload } = useData<PaymentsPage>(`/payments?${query}&page=${page}&pageSize=25`, [query, page]);
  const currency = useCatalog((s) => s.packs[0]?.currency ?? 'usd');
  const [exporting, setExporting] = useState(false);

  const exportCsv = async () => {
    setExporting(true);
    try {
      const res = await panelFetch(`/api/admin/payments.csv?${query}`);
      if (!res.ok) throw new Error(`Export failed (${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? 'payments.csv';
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      void act(() => Promise.reject(e));
    } finally {
      setExporting(false);
    }
  };

  const t = data?.totals;
  return (
    <div className="a-page">
      <PageHead title="Payments" sub="Every gem-pack checkout, from any provider">
        <button className="btn" onClick={() => void exportCsv()} disabled={exporting}>
          <Download /> {exporting ? 'Exporting…' : 'Export CSV'}
        </button>
      </PageHead>
      <div className="a-toolbar">
        <div className="a-search">
          <Search />
          <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Player, payment id or provider reference" />
        </div>
        <SegmentedTabs value={range} onChange={setRange} options={RANGES.map((r) => ({ ...r }))} />
        <SegmentedTabs value={status} onChange={setStatus} options={STATUSES} />
      </div>
      <div className={`a-kpis a-kpis-3 ${loading && data ? 'refetching' : ''}`}>
        <StatTile label="Collected" value={t ? money(t.paidCents, currency) : '—'} sub="Paid, after refunds" />
        <StatTile label="Refunded" value={t ? money(t.refundedCents, currency) : '—'} />
        <StatTile label="Payments" value={t ? fmtInt(t.count) : '—'} sub="Matching the filters" />
      </div>
      <Card>
        <DataTable
          rows={data?.rows ?? null}
          rowKey={(p) => p.id}
          loading={loading}
          empty="No payments match"
          columns={[
            { key: 'd', header: 'Created', render: (p) => <span title={dateTime(p.createdAt)}>{ago(p.createdAt)}</span> },
            {
              key: 'u',
              header: 'Player',
              render: (p) => (
                <button className="a-link" onClick={() => navigate('players', p.userId)}>
                  {p.username}
                </button>
              ),
            },
            { key: 'k', header: 'Pack', render: (p) => <span>{p.packName} <span className="dim tabular">· {fmtInt(p.gems)} gems</span></span> },
            { key: 'a', header: 'Amount', align: 'right', render: (p) => <b className="tabular">{money(p.amountCents, p.currency)}</b> },
            { key: 's', header: 'Status', render: (p) => <PaymentTag status={p.status} /> },
            { key: 'pr', header: 'Provider', render: (p) => <span className="dim">{p.provider}</span> },
            { key: 'ref', header: 'Reference', render: (p) => <span className="dim mono a-trunc" title={p.providerRef ?? ''}>{p.providerRef ?? p.id}</span> },
            {
              key: 'x',
              header: '',
              align: 'right',
              render: (p) =>
                p.status === 'paid' ? (
                  <Confirm
                    label="Refund"
                    confirmLabel="Refund"
                    icon={<Undo2 />}
                    onConfirm={async () => {
                      if (await act(() => aapi(`/payments/${p.id}/refund`, { method: 'POST' }), `Refunded ${money(p.amountCents, p.currency)} — gems removed`)) reload();
                    }}
                  />
                ) : p.status === 'pending' ? (
                  <Confirm
                    label="Mark paid"
                    confirmLabel="Grant gems"
                    kind="default"
                    icon={<CircleCheck />}
                    onConfirm={async () => {
                      if (await act(() => aapi(`/payments/${p.id}/mark-paid`, { method: 'POST' }), `Marked paid — ${fmtInt(p.gems)} gems granted`)) reload();
                    }}
                  />
                ) : null,
            },
          ]}
        />
        {data && <Pagination page={page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
      </Card>
      <p className="a-footnote">
        Refunds go back through the provider (Stripe refunds the card; sandbox payments are just reversed) and remove the purchased gems. If the player already spent them, their balance stops at zero and items they bought are kept.
      </p>
    </div>
  );
}
