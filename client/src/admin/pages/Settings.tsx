import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { CircleAlert, CircleCheck, Megaphone, Plus, X } from 'lucide-react';
import type { OutboxMail, Paged, ServerSettings } from '@shared/admin';
import { CATEGORY_INFO } from '@shared/cosmetics';
import { useCatalog } from '../../lib/catalog';
import { Card, DataTable, Field, PageHead, Pagination, SegmentedTabs, Tag, Toggle, aapi, act, ago, dateTime, fmtInt, isAdmin, useData } from '../core';

type Section = keyof ServerSettings;

interface SystemInfo {
  node: string;
  uptimeSec: number;
  memoryMb: number;
  dbBytes: number;
  paymentProvider: 'stripe' | 'sandbox' | 'none';
  stripeWebhook: boolean;
  smtp: boolean;
  publicUrl: string | null;
}

export function Settings() {
  const { data, reload } = useData<{ settings: ServerSettings }>('/settings');
  const admin = isAdmin();
  if (!data) {
    return (
      <div className="a-loading">
        <span className="spinner" />
      </div>
    );
  }
  const s = data.settings;
  const save = async <K extends Section>(section: K, value: ServerSettings[K], msg: string) => {
    const ok = await act(() => aapi<{ settings: ServerSettings }>('/settings', { method: 'PUT', body: { [section]: value } }), msg);
    if (ok) {
      reload();
      void useCatalog.getState().load();
    }
    return !!ok;
  };
  return (
    <div className="a-page">
      <PageHead title="Settings" sub="Changes apply immediately to everyone — no restart needed" />
      <div className="a-grid-2 a-settings">
        <Features value={s.features} onSave={(v) => save('features', v, 'Features saved')} disabled={!admin} />
        <AnnouncementCard value={s.announcement} onSave={(v) => save('announcement', v, v.active ? 'Banner is live' : 'Banner saved')} disabled={!admin} />
        <Economy value={s.economy} onSave={(v) => save('economy', v, 'Economy saved')} disabled={!admin} />
        <ShopCard value={s.shop} onSave={(v) => save('shop', v, 'Shop settings saved')} disabled={!admin} />
      </div>
      {admin && <AccessCard />}
      {admin && <SystemCard />}
      {admin && <Outbox />}
    </div>
  );
}

/** Local draft of one settings section with dirty tracking. */
function useDraft<T>(value: T): [T, (v: T) => void, boolean, () => void] {
  const [draft, setDraft] = useState(value);
  const json = JSON.stringify(value);
  useEffect(() => setDraft(JSON.parse(json) as T), [json]);
  return [draft, setDraft, JSON.stringify(draft) !== json, () => setDraft(JSON.parse(json) as T)];
}

function SaveBar({ dirty, disabled, onSave, onReset }: { dirty: boolean; disabled?: boolean; onSave: () => void; onReset: () => void }) {
  if (disabled) return <p className="a-field-hint">Only admins can change settings.</p>;
  return (
    <div className="a-savebar">
      <span className="dim">{dirty ? 'Unsaved changes' : 'Saved'}</span>
      <button className="btn btn-ghost btn-sm" disabled={!dirty} onClick={onReset}>
        Undo
      </button>
      <button className="btn btn-primary btn-sm" disabled={!dirty} onClick={onSave}>
        Save
      </button>
    </div>
  );
}

function Features({ value, onSave, disabled }: { value: ServerSettings['features']; onSave: (v: ServerSettings['features']) => Promise<boolean>; disabled: boolean }) {
  const [f, setF, dirty, reset] = useDraft(value);
  return (
    <Card title="Features" sub="Switch parts of the game on and off">
      <div className="a-form">
        <Toggle disabled={disabled} on={f.registrationOpen} onChange={(registrationOpen) => setF({ ...f, registrationOpen })} label="New accounts can register" />
        <Toggle disabled={disabled} on={f.guestPlay} onChange={(guestPlay) => setF({ ...f, guestPlay })} label="Guests can play without an account" />
        <Toggle disabled={disabled} on={f.chatEnabled} onChange={(chatEnabled) => setF({ ...f, chatEnabled })} label="Table chat" />
        <div className="a-divider" />
        <Toggle disabled={disabled} on={f.maintenance} onChange={(maintenance) => setF({ ...f, maintenance })} label="Maintenance mode — no new games can start" />
        <Field label="Maintenance message" hint="Shown on the site banner and when someone tries to start a game">
          <textarea className="input textarea" disabled={disabled} value={f.maintenanceMessage} maxLength={300} onChange={(e) => setF({ ...f, maintenanceMessage: e.target.value })} />
        </Field>
        {f.maintenance && <p className="a-callout warn">Games already in progress keep running; nobody can start a new one until you switch this off.</p>}
        <SaveBar dirty={dirty} disabled={disabled} onSave={() => void onSave(f)} onReset={reset} />
      </div>
    </Card>
  );
}

function AnnouncementCard({ value, onSave, disabled }: { value: ServerSettings['announcement']; onSave: (v: ServerSettings['announcement']) => Promise<boolean>; disabled: boolean }) {
  const [a, setA, dirty, reset] = useDraft(value);
  return (
    <Card title="Site banner" sub="A message pinned to the top of the game for everyone">
      <div className="a-form">
        <Field label="Message">
          <textarea className="input textarea" disabled={disabled} value={a.text} maxLength={300} placeholder="Weekend event: double gems for every win!" onChange={(e) => setA({ ...a, text: e.target.value })} />
        </Field>
        <Field label="Style" group>
          <SegmentedTabs
            value={a.level}
            onChange={(level) => !disabled && setA({ ...a, level })}
            options={[
              { value: 'info', label: 'Info' },
              { value: 'warning', label: 'Warning' },
              { value: 'success', label: 'Good news' },
            ]}
          />
        </Field>
        {a.text.trim() && (
          <div className={`a-banner-preview ${a.level}`} aria-label="Banner preview">
            <Megaphone />
            <span className="grow">{a.text}</span>
          </div>
        )}
        <Toggle disabled={disabled || !a.text.trim()} on={a.active && !!a.text.trim()} onChange={(active) => setA({ ...a, active })} label="Show the banner" />
        <SaveBar dirty={dirty} disabled={disabled} onSave={() => void onSave(a)} onReset={reset} />
      </div>
    </Card>
  );
}

const PLACES = ['1st', '2nd', '3rd', '4th'];

function NumberInput({ value, onChange, disabled, suffix, step = 1 }: { value: number; onChange: (n: number) => void; disabled?: boolean; suffix?: ReactNode; step?: number }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  return (
    <span className="a-num-input">
      <input
        className="input tabular"
        inputMode="decimal"
        disabled={disabled}
        value={text}
        step={step}
        onChange={(e) => {
          const t = e.target.value.replace(/[^\d.]/g, '');
          setText(t);
          if (t !== '' && Number.isFinite(Number(t))) onChange(Number(t));
        }}
        onBlur={() => setText(String(value))}
      />
      {suffix && <span className="dim">{suffix}</span>}
    </span>
  );
}

function Economy({ value, onSave, disabled }: { value: ServerSettings['economy']; onSave: (v: ServerSettings['economy']) => Promise<boolean>; disabled: boolean }) {
  const [e, setE, dirty, reset] = useDraft(value);
  const setPlace = (key: 'placeGems' | 'placeXp', i: number, n: number) => setE({ ...e, [key]: e[key].map((x, j) => (j === i ? Math.floor(n) : x)) });
  return (
    <Card title="Economy" sub="How many gems and XP players earn">
      <div className="a-form">
        <div className="a-row-2">
          <Field label="Gems for new accounts">
            <NumberInput disabled={disabled} value={e.startingGems} onChange={(startingGems) => setE({ ...e, startingGems: Math.floor(startingGems) })} />
          </Field>
          <Field label="Daily reward">
            <NumberInput disabled={disabled} value={e.dailyReward} onChange={(dailyReward) => setE({ ...e, dailyReward: Math.floor(dailyReward) })} suffix="gems" />
          </Field>
        </div>
        <Field label="Gems per finishing place" group>
          <div className="a-place-grid">
            {PLACES.map((p, i) => (
              <label key={p}>
                <span className="dim">{p}</span>
                <NumberInput disabled={disabled} value={e.placeGems[i] ?? 0} onChange={(n) => setPlace('placeGems', i, n)} />
              </label>
            ))}
          </div>
        </Field>
        <Field label="XP per finishing place" group>
          <div className="a-place-grid">
            {PLACES.map((p, i) => (
              <label key={p}>
                <span className="dim">{p}</span>
                <NumberInput disabled={disabled} value={e.placeXp[i] ?? 0} onChange={(n) => setPlace('placeXp', i, n)} />
              </label>
            ))}
          </div>
        </Field>
        <div className="a-row-2">
          <Field label="Rewards in solo games vs bots" hint="Share of normal rewards when only one human plays">
            <NumberInput disabled={disabled} value={Math.round(e.botGameFactor * 100)} onChange={(n) => setE({ ...e, botGameFactor: Math.min(100, n) / 100 })} suffix="%" />
          </Field>
          <Field label="Turns before rewards count" hint="Stops farming by quitting early">
            <NumberInput disabled={disabled} value={e.minTurnsForRewards} onChange={(n) => setE({ ...e, minTurnsForRewards: Math.floor(n) })} />
          </Field>
        </div>
        <Field label="Featured-items discount" hint="Applied to the daily featured picks in the shop (max 90%)">
          <NumberInput disabled={disabled} value={Math.round(e.featuredDiscount * 100)} onChange={(n) => setE({ ...e, featuredDiscount: Math.min(90, n) / 100 })} suffix="%" />
        </Field>
        <SaveBar dirty={dirty} disabled={disabled} onSave={() => void onSave(e)} onReset={reset} />
      </div>
    </Card>
  );
}

function ShopCard({ value, onSave, disabled }: { value: ServerSettings['shop']; onSave: (v: ServerSettings['shop']) => Promise<boolean>; disabled: boolean }) {
  const [s, setS, dirty, reset] = useDraft(value);
  const items = useCatalog((c) => c.items);
  const byId = useCatalog((c) => c.byId);
  const [pick, setPick] = useState('');
  const candidates = items.filter((i) => i.active && !i.free && !s.featuredOverride.includes(i.id));
  return (
    <Card title="Featured shop items" sub="The discounted picks at the top of the shop">
      <div className="a-form">
        <Field group label="How many featured items" hint="Used by the automatic daily rotation">
          <SegmentedTabs
            value={String(s.featuredCount)}
            onChange={(v) => !disabled && setS({ ...s, featuredCount: Number(v) })}
            options={['2', '3', '4', '6'].map((v) => ({ value: v, label: v }))}
          />
        </Field>
        <Field group label="Hand-picked items" hint={s.featuredOverride.length ? 'These replace the daily rotation until you remove them' : 'Empty — the shop rotates featured items every day (UTC)'}>
          <div className="a-picked">
            {s.featuredOverride.map((id) => (
              <span key={id} className="a-picked-chip">
                <span className="dim">{byId[id] ? CATEGORY_INFO[byId[id].category].name : '?'}</span> {byId[id]?.name ?? id}
                {!disabled && (
                  <button type="button" aria-label={`Remove ${byId[id]?.name ?? id}`} onClick={() => setS({ ...s, featuredOverride: s.featuredOverride.filter((x) => x !== id) })}>
                    <X />
                  </button>
                )}
              </span>
            ))}
          </div>
        </Field>
        {!disabled && s.featuredOverride.length < 8 && (
          <div className="a-inline-form">
            <select className="input" value={pick} onChange={(e) => setPick(e.target.value)}>
              <option value="">Add an item…</option>
              {candidates.map((i) => (
                <option key={i.id} value={i.id}>
                  {CATEGORY_INFO[i.category].name} · {i.name} · {fmtInt(i.price)} gems
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn"
              disabled={!pick}
              onClick={() => {
                setS({ ...s, featuredOverride: [...s.featuredOverride, pick] });
                setPick('');
              }}
            >
              <Plus /> Add
            </button>
          </div>
        )}
        <SaveBar dirty={dirty} disabled={disabled} onSave={() => void onSave(s)} onReset={reset} />
      </div>
    </Card>
  );
}

/** Change the access code and see / end other panel sessions. The code is only ever compared on the server. */
function AccessCard() {
  const { data, reload } = useData<{ sessions: number; fromEnv: boolean }>('/access');
  const [f, setF] = useState({ current: '', next: '', confirm: '' });
  const [busy, setBusy] = useState(false);
  const tooShort = f.next.length > 0 && f.next.length < 12;
  const mismatch = f.confirm.length > 0 && f.next !== f.confirm;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const ok = await act(() => aapi('/access/code', { body: { current: f.current, next: f.next } }), 'Access code changed. Other panel sessions were signed out.');
    setBusy(false);
    if (ok) {
      setF({ current: '', next: '', confirm: '' });
      reload();
    }
  };
  return (
    <Card title="Panel access" sub="This panel opens with an access code. The server keeps only a salted hash of it, never the code itself.">
      <div className="a-form">
        <div className="a-inline-form">
          <span className="grow">
            {data ? (
              <>
                <b className="tabular">{fmtInt(data.sessions)}</b> open panel {data.sessions === 1 ? 'session' : 'sessions'} (including this one). Sessions end after 12 hours, or 3 idle hours.
              </>
            ) : (
              <span className="dim">Loading…</span>
            )}
          </span>
          <button
            type="button"
            className="btn btn-sm"
            disabled={!data || data.sessions <= 1}
            onClick={async () => {
              if (await act(() => aapi('/access/sessions/revoke', { body: {} }), 'Other panel sessions signed out')) reload();
            }}
          >
            Sign out other sessions
          </button>
        </div>
        {data?.fromEnv ? (
          <p className="a-callout">This server reads the code from the ADMIN_CODE_HASH environment variable. Generate a new value with npm run admin -- hash-code.</p>
        ) : (
          <form className="a-form" onSubmit={(e) => void submit(e)} autoComplete="off">
            <Field label="Current code">
              <input className="input" type="password" autoComplete="current-password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} />
            </Field>
            <div className="a-row-2">
              <Field label="New code" hint={tooShort ? 'At least 12 characters' : 'At least 12 characters. Mix letters, numbers and symbols.'}>
                <input className="input" type="password" autoComplete="new-password" value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} />
              </Field>
              <Field label="Repeat new code" hint={mismatch ? 'The codes don’t match' : undefined}>
                <input className="input" type="password" autoComplete="new-password" value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} />
              </Field>
            </div>
            <div className="a-savebar">
              <span className="dim">Changing it signs out every other panel session.</span>
              <button className="btn btn-primary btn-sm" disabled={busy || !f.current || f.next.length < 12 || f.next !== f.confirm}>
                Change code
              </button>
            </div>
          </form>
        )}
      </div>
    </Card>
  );
}

function uptime(sec: number): string {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
}

function Check({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <span className={`a-check ${ok ? 'ok' : 'no'}`}>
      {ok ? <CircleCheck /> : <CircleAlert />}
      {children}
    </span>
  );
}

function SystemCard() {
  const { data } = useData<SystemInfo>('/system', [], 30_000);
  return (
    <Card title="System" sub="Server health and integrations. Configure these with environment variables (see the README).">
      {!data ? (
        <span className="spinner" />
      ) : (
        <div className="a-system">
          <div className="a-facts">
            <div className="a-fact">
              <span className="a-stat-label">Uptime</span>
              <b>{uptime(data.uptimeSec)}</b>
            </div>
            <div className="a-fact">
              <span className="a-stat-label">Memory</span>
              <b>{fmtInt(data.memoryMb)} MB</b>
            </div>
            <div className="a-fact">
              <span className="a-stat-label">Database</span>
              <b>{(data.dbBytes / 1048576).toFixed(1)} MB</b>
            </div>
            <div className="a-fact">
              <span className="a-stat-label">Node.js</span>
              <b className="mono">{data.node}</b>
            </div>
          </div>
          <div className="a-checks">
            <Check ok={data.paymentProvider === 'stripe'}>
              Payments:{' '}
              {data.paymentProvider === 'stripe' ? 'Stripe (live checkout)' : data.paymentProvider === 'sandbox' ? 'Sandbox — test purchases, nothing is charged' : 'Off — set STRIPE_SECRET_KEY'}
            </Check>
            {data.paymentProvider === 'stripe' && <Check ok={data.stripeWebhook}>Stripe webhook {data.stripeWebhook ? 'verified with a signing secret' : 'secret missing — set STRIPE_WEBHOOK_SECRET'}</Check>}
            <Check ok={data.smtp}>Email: {data.smtp ? 'sending through SMTP' : 'not configured — emails are kept in the outbox below'}</Check>
            <Check ok={!!data.publicUrl}>Public URL: {data.publicUrl ?? 'not set — links in emails use the request host'}</Check>
          </div>
        </div>
      )}
    </Card>
  );
}

function Outbox() {
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<number | null>(null);
  const path = `/outbox?page=${page}&pageSize=10`;
  const { data, loading } = useData<Paged<OutboxMail> & { smtp: boolean }>(path, [path]);
  return (
    <Card title="Email outbox" sub="Verification and password-reset emails the server sent (or would have sent)">
      <DataTable
        rows={data?.rows ?? null}
        rowKey={(m) => String(m.id)}
        loading={loading}
        onRowClick={(m) => setOpen(open === m.id ? null : m.id)}
        empty="No emails yet"
        columns={[
          { key: 'd', header: 'Created', width: '120px', render: (m) => <span title={dateTime(m.createdAt)}>{ago(m.createdAt)}</span> },
          { key: 't', header: 'To', render: (m) => <span className="mono">{m.to}</span> },
          {
            key: 's',
            header: 'Subject',
            render: (m) => (
              <span>
                {m.subject}
                {open === m.id && <pre className="a-pre a-mail">{m.body}</pre>}
              </span>
            ),
          },
          { key: 'st', header: 'Status', render: (m) => (m.sentAt ? <Tag kind="good">Sent</Tag> : m.error ? <Tag kind="bad">Failed</Tag> : <Tag>Not sent</Tag>) },
        ]}
      />
      {data && <Pagination page={page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
    </Card>
  );
}
