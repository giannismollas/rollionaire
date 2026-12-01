import { useEffect, useMemo, useState } from 'react';
import { Ban, Gem, KeyRound, LogOut, MessageSquareOff, Plus, Search, ShieldCheck, Trash2, UserMinus, UserPlus } from 'lucide-react';
import type { AdminPlayerDetail, AdminPlayerRow, Paged } from '@shared/admin';
import { PLAYER_COLORS } from '@shared/brand';
import { CATEGORY_INFO } from '@shared/cosmetics';
import { useCatalog } from '../../lib/catalog';
import {
  Card,
  ColorDot,
  Confirm,
  DataTable,
  Drawer,
  Field,
  PageHead,
  Pagination,
  SegmentedTabs,
  Tag,
  Toggle,
  aapi,
  act,
  ago,
  dateTime,
  fmtInt,
  isAdmin,
  money,
  navigate,
  useData,
  useDebounced,
  type Column,
} from '../core';
import { PaymentTag } from './Dashboard';

const STATUS = [
  { value: '', label: 'All' },
  { value: 'online', label: 'Online' },
  { value: 'registered', label: 'Registered' },
  { value: 'guest', label: 'Guests' },
  { value: 'paying', label: 'Paying' },
  { value: 'staff', label: 'Staff' },
  { value: 'banned', label: 'Banned' },
  { value: 'muted', label: 'Muted' },
];

export function statusTags(p: AdminPlayerRow) {
  return (
    <span className="a-tags">
      {p.online && <Tag kind="good">Online</Tag>}
      {p.banned && <Tag kind="bad">Banned</Tag>}
      {p.mutedUntil > Date.now() && <Tag kind="warn">Muted</Tag>}
      {p.role !== 'player' && <Tag kind="accent">{p.role === 'admin' ? 'Admin' : 'Moderator'}</Tag>}
      {p.isGuest && <Tag>Guest</Tag>}
    </span>
  );
}

export function Players({ id }: { id: string | null }) {
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [sort, setSort] = useState<{ key: string; dir: 'asc' | 'desc' }>({ key: 'created', dir: 'desc' });
  const [page, setPage] = useState(0);
  const [creating, setCreating] = useState(false);
  const dq = useDebounced(q);
  useEffect(() => setPage(0), [dq, status, sort]);
  const path = `/players?q=${encodeURIComponent(dq)}&status=${status}&sort=${sort.key}&dir=${sort.dir}&page=${page}&pageSize=25`;
  const { data, loading, reload } = useData<Paged<AdminPlayerRow>>(path, [path]);

  const columns: Column<AdminPlayerRow>[] = [
    {
      key: 'name',
      header: 'Player',
      sortKey: 'username',
      render: (p) => (
        <span className="a-player-cell">
          <b>{p.username}</b>
          {statusTags(p)}
        </span>
      ),
    },
    { key: 'pid', header: 'Player ID', render: (p) => <span className="mono dim">{p.publicId ? `#${p.publicId}` : '—'}</span> },
    { key: 'email', header: 'Email', render: (p) => <span className="dim">{p.email ?? '—'}</span> },
    { key: 'level', header: 'Level', sortKey: 'level', align: 'right', render: (p) => <span className="tabular">{p.level}</span> },
    { key: 'gems', header: 'Gems', sortKey: 'gems', align: 'right', render: (p) => <span className="tabular">{fmtInt(p.gems)}</span> },
    { key: 'games', header: 'Games / wins', sortKey: 'games', align: 'right', render: (p) => <span className="tabular">{fmtInt(p.games)} / {fmtInt(p.wins)}</span> },
    { key: 'spent', header: 'Spent', sortKey: 'spent', align: 'right', render: (p) => <span className="tabular">{p.spentCents ? money(p.spentCents) : '—'}</span> },
    { key: 'seen', header: 'Last seen', sortKey: 'lastSeen', render: (p) => <span className="dim">{p.online ? 'now' : ago(p.lastSeen)}</span> },
    { key: 'created', header: 'Joined', sortKey: 'created', render: (p) => <span className="dim">{ago(p.createdAt)}</span> },
  ];

  return (
    <div className="a-page">
      <PageHead title="Players" sub={data ? `${fmtInt(data.total)} matching players` : undefined}>
        {isAdmin() && (
          <button className="btn btn-primary" onClick={() => setCreating(true)}>
            <UserPlus /> New account
          </button>
        )}
      </PageHead>
      <div className="a-toolbar">
        <div className="a-search">
          <Search />
          <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email, player ID (#K7Q2XM) or IP" />
        </div>
        <SegmentedTabs value={status} onChange={setStatus} options={STATUS} />
      </div>
      <Card>
        <DataTable
          columns={columns}
          rows={data?.rows ?? null}
          rowKey={(p) => p.id}
          loading={loading}
          onRowClick={(p) => navigate('players', p.id)}
          sort={sort}
          onSort={(key) => setSort((s) => ({ key, dir: s.key === key && s.dir === 'desc' ? 'asc' : 'desc' }))}
          empty="No players match"
        />
        {data && <Pagination page={page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
      </Card>
      {id && <PlayerDrawer id={id} onClose={() => navigate('players')} onChanged={reload} />}
      {creating && <CreatePlayer onClose={() => setCreating(false)} onCreated={(pid) => { setCreating(false); reload(); navigate('players', pid); }} />}
    </div>
  );
}

function CreatePlayer({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const [f, setF] = useState({ username: '', password: '', email: '', role: 'player', gems: '' });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <Drawer title="New account" onClose={onClose}>
      <form
        className="a-form"
        onSubmit={async (e) => {
          e.preventDefault();
          const r = await act(
            () =>
              aapi<AdminPlayerDetail>('/players', {
                body: { username: f.username.trim(), password: f.password, email: f.email.trim() || undefined, role: f.role, gems: f.gems ? Number(f.gems) : undefined, emailVerified: true },
              }),
            'Account created',
          );
          if (r) onCreated(r.id);
        }}
      >
        <Field label="Username">
          <input className="input" value={f.username} onChange={set('username')} maxLength={16} required />
        </Field>
        <Field label="Password" hint="At least 6 characters. Share it securely — the player can change it later.">
          <input className="input" type="text" value={f.password} onChange={set('password')} required />
        </Field>
        <Field label="Email (optional)">
          <input className="input" type="email" value={f.email} onChange={set('email')} />
        </Field>
        <Field label="Role">
          <select className="input" value={f.role} onChange={set('role')}>
            <option value="player">Player</option>
            <option value="moderator">Moderator</option>
            <option value="admin">Admin</option>
          </select>
        </Field>
        <Field label="Starting gems (optional)" hint="Defaults to the economy setting">
          <input className="input" inputMode="numeric" value={f.gems} onChange={set('gems')} />
        </Field>
        <button className="btn btn-primary btn-lg" disabled={!f.username || f.password.length < 6}>
          Create account
        </button>
      </form>
    </Drawer>
  );
}

type Tab = 'overview' | 'economy' | 'inventory' | 'payments' | 'matches' | 'moderation' | 'chat';

export function PlayerDrawer({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged?: () => void }) {
  const { data, reload } = useData<AdminPlayerDetail>(`/players/${encodeURIComponent(id)}`, [id]);
  const [tab, setTab] = useState<Tab>('overview');
  const admin = isAdmin();
  const done = (p: AdminPlayerDetail | null | undefined) => {
    if (p) {
      reload();
      onChanged?.();
    }
  };
  if (!data) {
    return (
      <Drawer title="Loading…" onClose={onClose} wide>
        <div className="a-loading">
          <span className="spinner" />
        </div>
      </Drawer>
    );
  }
  const p = data;
  const muted = p.mutedUntil > Date.now();
  return (
    <Drawer
      wide
      onClose={onClose}
      title={
        <span className="a-player-cell">
          {p.username} {statusTags(p)}
        </span>
      }
      sub={
        <span className="mono">
          {p.publicId && <b>#{p.publicId} · </b>}
          {p.id} · joined {dateTime(p.createdAt)} · last IP {p.lastIp ?? '—'}
        </span>
      }
      actions={
        <>
          {p.banned ? (
            <button className="btn btn-sm" onClick={async () => done(await act(() => aapi<AdminPlayerDetail>(`/players/${p.id}/unban`, { method: 'POST' }), 'Ban lifted'))}>
              <ShieldCheck /> Lift ban
            </button>
          ) : (
            <BanButton player={p} onDone={done} />
          )}
          {muted ? (
            <button className="btn btn-sm" onClick={async () => done(await act(() => aapi<AdminPlayerDetail>(`/players/${p.id}/unmute`, { method: 'POST' }), 'Unmuted'))}>
              Unmute
            </button>
          ) : (
            <MuteButton player={p} onDone={done} />
          )}
          {p.presence.roomCode && (
            <Confirm label="Kick from table" confirmLabel="Kick" icon={<UserMinus />} onConfirm={() => void act(() => aapi(`/players/${p.id}/kick`, { body: {} }), 'Player removed from the table').then(reload)} />
          )}
          <Confirm
            label="Sign out everywhere"
            confirmLabel="Sign out"
            kind="default"
            icon={<LogOut />}
            onConfirm={() => void act(() => aapi(`/players/${p.id}/sessions/revoke`, { method: 'POST' }), 'Sessions revoked').then(reload)}
          />
          {admin && <ResetLinkButton playerId={p.id} />}
          {admin && (
            <Confirm
              label="Delete"
              confirmLabel="Delete forever"
              icon={<Trash2 />}
              onConfirm={async () => {
                const r = await act(() => aapi(`/players/${p.id}`, { method: 'DELETE' }), 'Account deleted');
                if (r) {
                  onChanged?.();
                  onClose();
                }
              }}
            />
          )}
        </>
      }
    >
      <SegmentedTabs
        value={tab}
        onChange={setTab}
        options={[
          { value: 'overview', label: 'Overview' },
          { value: 'economy', label: 'Economy' },
          { value: 'inventory', label: 'Items', count: p.inventory.length },
          { value: 'payments', label: 'Payments', count: p.payments.length },
          { value: 'matches', label: 'Matches', count: p.matches.length },
          { value: 'moderation', label: 'Moderation', count: p.reportsAgainst.filter((r) => r.status === 'open').length || undefined },
          { value: 'chat', label: 'Chat' },
        ]}
      />
      <div className="a-tab-body">
        {tab === 'overview' && <Overview p={p} onSaved={done} />}
        {tab === 'economy' && <Economy p={p} onSaved={done} />}
        {tab === 'inventory' && <Inventory p={p} onSaved={done} />}
        {tab === 'payments' && (
          <DataTable
            rows={p.payments}
            rowKey={(x) => x.id}
            empty="No payments"
            columns={[
              { key: 'd', header: 'Date', render: (x) => dateTime(x.createdAt) },
              { key: 'p', header: 'Pack', render: (x) => x.packName },
              { key: 'g', header: 'Gems', align: 'right', render: (x) => <span className="tabular">{fmtInt(x.gems)}</span> },
              { key: 'a', header: 'Amount', align: 'right', render: (x) => <span className="tabular">{money(x.amountCents, x.currency)}</span> },
              { key: 's', header: 'Status', render: (x) => <PaymentTag status={x.status} /> },
            ]}
          />
        )}
        {tab === 'matches' && (
          <DataTable
            rows={p.matches}
            rowKey={(m) => m.id}
            empty="No finished games"
            columns={[
              { key: 'd', header: 'Ended', render: (m) => dateTime(m.endedAt) },
              { key: 'p', header: 'Place', render: (m) => (m.place === 1 ? <Tag kind="good">Won</Tag> : `${m.place} of ${m.players}`) },
              { key: 'w', header: 'Winner', render: (m) => m.winnerName ?? '—' },
              { key: 'n', header: 'Net worth', align: 'right', render: (m) => <span className="tabular">${fmtInt(m.netWorth)}</span> },
              { key: 'g', header: 'Gems', align: 'right', render: (m) => <span className="tabular">{fmtInt(m.gems)}</span> },
            ]}
          />
        )}
        {tab === 'moderation' && <Moderation p={p} />}
        {tab === 'chat' && (
          <div className="a-chatlog">
            {p.chat.length === 0 && <p className="dim">No chat messages in the last 30 days</p>}
            {p.chat.map((c) => (
              <div key={c.id} className="a-chat-line">
                <span className="dim tabular">{dateTime(c.at)}</span>
                <span className="a-tag a-tag-muted mono">{c.roomCode}</span>
                <span>{c.text}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </Drawer>
  );
}

function Overview({ p, onSaved }: { p: AdminPlayerDetail; onSaved: (x: AdminPlayerDetail | null) => void }) {
  const admin = isAdmin();
  const [f, setF] = useState({ username: p.username, email: p.email ?? '', role: p.role, notes: p.notes, xp: String(p.xp), emailVerified: p.emailVerified, avatarColor: '' });
  useEffect(() => setF({ username: p.username, email: p.email ?? '', role: p.role, notes: p.notes, xp: String(p.xp), emailVerified: p.emailVerified, avatarColor: '' }), [p]);
  const save = async () => {
    const body: Record<string, unknown> = { username: f.username.trim(), notes: f.notes };
    if (admin) Object.assign(body, { email: f.email.trim() || null, role: f.role, xp: Number(f.xp), emailVerified: f.emailVerified, ...(f.avatarColor ? { avatarColor: f.avatarColor } : {}) });
    onSaved(await act(() => aapi<AdminPlayerDetail>(`/players/${p.id}`, { method: 'PATCH', body }), 'Saved'));
  };
  return (
    <div className="a-split">
      <div className="a-form">
        <Field label="Username">
          <input className="input" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} maxLength={16} />
        </Field>
        {admin && (
          <>
            <Field label="Email" hint={p.email ? (p.emailVerified ? 'Verified' : 'Not verified yet') : 'No email on file'}>
              <input className="input" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
            </Field>
            <Toggle on={f.emailVerified} onChange={(v) => setF({ ...f, emailVerified: v })} label="Email verified" />
            <Field label="Role">
              <select className="input" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as typeof f.role })}>
                <option value="player">Player</option>
                <option value="moderator">Moderator</option>
                <option value="admin">Admin</option>
              </select>
            </Field>
            <Field label="XP" hint={`Level ${p.level}`}>
              <input className="input" inputMode="numeric" value={f.xp} onChange={(e) => setF({ ...f, xp: e.target.value.replace(/\D/g, '') })} />
            </Field>
            <Field label="Avatar color" group>
              <div className="a-swatches">
                {PLAYER_COLORS.map((c) => (
                  <button key={c.id} type="button" className={`a-swatch ${f.avatarColor === c.id ? 'on' : ''}`} style={{ background: c.hex }} onClick={() => setF({ ...f, avatarColor: c.id })} aria-label={c.name} />
                ))}
              </div>
            </Field>
          </>
        )}
        <Field label="Staff notes" hint="Only visible to staff">
          <textarea className="input textarea" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} maxLength={4000} />
        </Field>
        <button className="btn btn-primary" onClick={() => void save()}>
          Save changes
        </button>
        {admin && p.email && !p.emailVerified && (
          <button className="btn" onClick={() => void act(() => aapi(`/players/${p.id}/verify-email`, { method: 'POST' }), 'Verification email sent')}>
            Send verification email
          </button>
        )}
        {admin && <PasswordForm playerId={p.id} />}
      </div>
      <div className="a-facts">
        <Fact label="Gems" value={fmtInt(p.gems)} />
        <Fact label="Level / XP" value={`${p.level} · ${fmtInt(p.xp)} XP`} />
        <Fact label="Games / wins" value={`${fmtInt(p.games)} / ${fmtInt(p.wins)}`} />
        <Fact label="Win rate" value={p.games ? `${Math.round((p.wins / p.games) * 100)}%` : '—'} />
        <Fact label="Spent" value={money(p.spentCents)} />
        <Fact label="Active sessions" value={fmtInt(p.sessions)} />
        <Fact label="Status" value={p.presence.status + (p.presence.roomCode ? ` · ${p.presence.roomCode}` : '')} />
        <Fact label="Equipped" value={Object.values(p.equipped).filter(Boolean).length + ' items'} />
        <Fact label="Last seen" value={p.online ? 'online now' : dateTime(p.lastSeen)} />
        {p.banned && <Fact label="Banned until" value={p.banUntil && p.banUntil < 8e15 ? dateTime(p.banUntil) : 'permanently'} />}
      </div>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="a-fact">
      <span className="a-stat-label">{label}</span>
      <span>{value}</span>
    </div>
  );
}

function PasswordForm({ playerId }: { playerId: string }) {
  const [pw, setPw] = useState('');
  return (
    <form
      className="a-inline-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await act(() => aapi(`/players/${playerId}/password`, { body: { password: pw } }), 'Password set — the player was signed out')) setPw('');
      }}
    >
      <input className="input" type="text" placeholder="Set a new password" value={pw} onChange={(e) => setPw(e.target.value)} />
      <button className="btn" disabled={pw.length < 6}>
        <KeyRound /> Set
      </button>
    </form>
  );
}

function ResetLinkButton({ playerId }: { playerId: string }) {
  const [link, setLink] = useState<string | null>(null);
  return link ? (
    <span className="a-reset-link">
      <input className="input mono" readOnly value={link} onFocus={(e) => e.target.select()} />
      <button className="btn btn-sm" onClick={() => void navigator.clipboard.writeText(link).then(() => setLink(null))}>
        Copy
      </button>
    </span>
  ) : (
    <button className="btn btn-sm" onClick={async () => setLink((await act(() => aapi<{ link: string }>(`/players/${playerId}/reset-link`, { method: 'POST' })))?.link ?? null)}>
      <KeyRound /> Reset link
    </button>
  );
}

const DURATIONS = [
  { label: '1 hour', hours: 1 },
  { label: '1 day', hours: 24 },
  { label: '7 days', hours: 168 },
  { label: '30 days', hours: 720 },
  { label: 'Permanent', hours: null },
];

export function BanButton({ player, onDone }: { player: { id: string; username: string }; onDone: (x: AdminPlayerDetail | null) => void }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [hours, setHours] = useState<number | null>(24);
  const [ip, setIp] = useState(false);
  if (!open) {
    return (
      <button className="btn btn-sm a-btn-danger-ghost" onClick={() => setOpen(true)}>
        <Ban /> Ban
      </button>
    );
  }
  return (
    <div className="a-popover">
      <b>Ban {player.username}</b>
      <input className="input" placeholder="Reason (shown to the player)" value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
      <div className="a-chips">
        {DURATIONS.map((d) => (
          <button key={d.label} type="button" className={`a-chip ${hours === d.hours ? 'on' : ''}`} onClick={() => setHours(d.hours)}>
            {d.label}
          </button>
        ))}
      </div>
      <Toggle on={ip} onChange={setIp} label="Also ban their last IP address" />
      <div className="row">
        <button
          className="btn btn-danger btn-sm"
          onClick={async () => {
            const r = await act(() => aapi<AdminPlayerDetail>(`/players/${player.id}/ban`, { body: { reason, hours, ipBan: ip } }), `${player.username} banned`);
            setOpen(false);
            onDone(r);
          }}
        >
          Ban player
        </button>
        <button className="btn btn-sm btn-ghost" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </div>
  );
}

export function MuteButton({ player, onDone }: { player: { id: string; username: string }; onDone: (x: AdminPlayerDetail | null) => void }) {
  const [open, setOpen] = useState(false);
  const [minutes, setMinutes] = useState(60);
  if (!open) {
    return (
      <button className="btn btn-sm" onClick={() => setOpen(true)}>
        <MessageSquareOff /> Mute
      </button>
    );
  }
  return (
    <div className="a-popover">
      <b>Mute {player.username} in chat</b>
      <div className="a-chips">
        {[15, 60, 360, 1440, 10080].map((m) => (
          <button key={m} type="button" className={`a-chip ${minutes === m ? 'on' : ''}`} onClick={() => setMinutes(m)}>
            {m < 60 ? `${m} min` : m < 1440 ? `${m / 60} h` : `${m / 1440} d`}
          </button>
        ))}
      </div>
      <div className="row">
        <button
          className="btn btn-sm btn-gold"
          onClick={async () => {
            const r = await act(() => aapi<AdminPlayerDetail>(`/players/${player.id}/mute`, { body: { minutes } }), `${player.username} muted`);
            setOpen(false);
            onDone(r);
          }}
        >
          Mute
        </button>
        <button className="btn btn-sm btn-ghost" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </div>
  );
}

function Economy({ p, onSaved }: { p: AdminPlayerDetail; onSaved: (x: AdminPlayerDetail | null) => void }) {
  const [delta, setDelta] = useState('');
  const [reason, setReason] = useState('');
  return (
    <div className="a-stack">
      {isAdmin() && (
        <form
          className="a-inline-form"
          onSubmit={async (e) => {
            e.preventDefault();
            const r = await act(() => aapi<AdminPlayerDetail>(`/players/${p.id}/gems`, { body: { delta: Number(delta), reason } }), 'Gems updated');
            if (r) {
              setDelta('');
              setReason('');
            }
            onSaved(r);
          }}
        >
          <Gem />
          <input className="input" style={{ maxWidth: 140 }} placeholder="+500 or -200" value={delta} onChange={(e) => setDelta(e.target.value.replace(/[^\d-]/g, ''))} />
          <input className="input" placeholder="Reason (kept in the ledger)" value={reason} onChange={(e) => setReason(e.target.value)} />
          <button className="btn btn-primary" disabled={!delta || delta === '-'}>
            Apply
          </button>
        </form>
      )}
      <DataTable
        rows={p.ledger}
        rowKey={(l) => String(l.id)}
        empty="No gem activity"
        columns={[
          { key: 'd', header: 'When', render: (l) => dateTime(l.createdAt) },
          { key: 'r', header: 'Reason', render: (l) => <Tag kind={l.delta > 0 ? 'good' : 'muted'}>{l.reason}</Tag> },
          { key: 'ref', header: 'Reference', render: (l) => <span className="dim mono">{l.ref ?? ''}</span> },
          { key: 'v', header: 'Gems', align: 'right', render: (l) => <b className="tabular">{l.delta > 0 ? `+${fmtInt(l.delta)}` : fmtInt(l.delta)}</b> },
        ]}
      />
    </div>
  );
}

function Inventory({ p, onSaved }: { p: AdminPlayerDetail; onSaved: (x: AdminPlayerDetail | null) => void }) {
  const items = useCatalog((s) => s.items);
  const [grant, setGrant] = useState('');
  const owned = useMemo(() => new Set(p.inventory), [p.inventory]);
  const ownedItems = items.filter((i) => owned.has(i.id));
  return (
    <div className="a-stack">
      {isAdmin() && (
        <form
          className="a-inline-form"
          onSubmit={async (e) => {
            e.preventDefault();
            onSaved(await act(() => aapi<AdminPlayerDetail>(`/players/${p.id}/items`, { body: { itemId: grant } }), 'Item granted'));
            setGrant('');
          }}
        >
          <Plus />
          <select className="input" value={grant} onChange={(e) => setGrant(e.target.value)}>
            <option value="">Grant an item…</option>
            {items
              .filter((i) => !owned.has(i.id) && !i.free)
              .map((i) => (
                <option key={i.id} value={i.id}>
                  {CATEGORY_INFO[i.category].name} · {i.name}
                </option>
              ))}
          </select>
          <button className="btn btn-primary" disabled={!grant}>
            Grant
          </button>
        </form>
      )}
      <DataTable
        rows={ownedItems}
        rowKey={(i) => i.id}
        empty="Only free items"
        columns={[
          { key: 'n', header: 'Item', render: (i) => <b>{i.name}</b> },
          { key: 'c', header: 'Type', render: (i) => CATEGORY_INFO[i.category].name },
          {
            key: 'e',
            header: 'Equipped',
            render: (i) => (Object.values(p.equipped).includes(i.id) ? <Tag kind="good">Equipped</Tag> : ''),
          },
          {
            key: 'x',
            header: '',
            align: 'right',
            render: (i) =>
              isAdmin() ? <Confirm label="Revoke" confirmLabel="Revoke" onConfirm={() => void act(() => aapi<AdminPlayerDetail>(`/players/${p.id}/items/${i.id}`, { method: 'DELETE' }), 'Item revoked').then(onSaved)} /> : null,
          },
        ]}
      />
    </div>
  );
}

function Moderation({ p }: { p: AdminPlayerDetail }) {
  return (
    <div className="a-stack">
      <h3 className="a-h3">Ban history</h3>
      <DataTable
        rows={p.bans}
        rowKey={(b) => String(b.id)}
        empty="Never banned"
        columns={[
          { key: 'd', header: 'Banned', render: (b) => dateTime(b.createdAt) },
          { key: 'r', header: 'Reason', render: (b) => b.reason },
          { key: 'by', header: 'By', render: (b) => b.createdByName },
          { key: 'u', header: 'Until', render: (b) => (b.expiresAt ? dateTime(b.expiresAt) : 'Permanent') },
          { key: 's', header: 'State', render: (b) => (b.active ? <Tag kind="bad">Active</Tag> : b.liftedAt ? <Tag>Lifted by {b.liftedByName}</Tag> : <Tag>Expired</Tag>) },
        ]}
      />
      <h3 className="a-h3">Reports about this player</h3>
      <DataTable
        rows={p.reportsAgainst}
        rowKey={(r) => r.id}
        empty="No reports"
        onRowClick={(r) => navigate('reports', r.id)}
        columns={[
          { key: 'd', header: 'Filed', render: (r) => dateTime(r.createdAt) },
          { key: 'by', header: 'By', render: (r) => r.reporterName },
          { key: 'r', header: 'Reason', render: (r) => <Tag kind="warn">{r.reason}</Tag> },
          { key: 's', header: 'Status', render: (r) => <Tag kind={r.status === 'open' ? 'warn' : 'muted'}>{r.status}</Tag> },
        ]}
      />
      <h3 className="a-h3">Reports filed by this player</h3>
      <DataTable
        rows={p.reportsBy}
        rowKey={(r) => r.id}
        empty="No reports"
        onRowClick={(r) => navigate('reports', r.id)}
        columns={[
          { key: 'd', header: 'Filed', render: (r) => dateTime(r.createdAt) },
          { key: 't', header: 'About', render: (r) => r.targetName },
          { key: 'r', header: 'Reason', render: (r) => r.reason },
          { key: 's', header: 'Status', render: (r) => r.status },
        ]}
      />
      <p className="dim">
        <ColorDot color="var(--text-3)" /> Staff notes live on the Overview tab.
      </p>
    </div>
  );
}
