import { useEffect, useState } from 'react';
import { Search, ShieldOff, Plus } from 'lucide-react';
import type { AdminBan, ChatLine, IpBan, Paged } from '@shared/admin';
import { Card, Confirm, DataTable, Field, PageHead, Pagination, SegmentedTabs, Tag, Toggle, aapi, act, ago, dateTime, navigate, useData, useDebounced } from '../core';

type Tab = 'bans' | 'ips' | 'chat';

export function Moderation({ id }: { id: string | null }) {
  const tab: Tab = id === 'ips' || id === 'chat' ? id : 'bans';
  const { data, loading, reload } = useData<{ bans: AdminBan[]; ipBans: IpBan[] }>('/bans?all=1');
  const active = data?.bans.filter((b) => b.active).length;
  return (
    <div className="a-page">
      <PageHead title="Moderation" sub="Bans, IP blocks and the chat log (kept for 30 days)" />
      <div className="a-toolbar">
        <SegmentedTabs
          value={tab}
          onChange={(t) => navigate('moderation', t === 'bans' ? null : t, true)}
          options={[
            { value: 'bans', label: 'Player bans', count: active },
            { value: 'ips', label: 'IP bans', count: data?.ipBans.length },
            { value: 'chat', label: 'Chat log' },
          ]}
        />
      </div>
      {tab === 'bans' && <Bans bans={data?.bans ?? null} loading={loading} reload={reload} />}
      {tab === 'ips' && <IpBans list={data?.ipBans ?? null} loading={loading} reload={reload} />}
      {tab === 'chat' && <ChatLog />}
    </div>
  );
}

function Bans({ bans, loading, reload }: { bans: AdminBan[] | null; loading: boolean; reload: () => void }) {
  const [showAll, setShowAll] = useState(false);
  const rows = bans && (showAll ? bans : bans.filter((b) => b.active));
  return (
    <Card
      title={showAll ? 'Ban history' : 'Active bans'}
      sub="Ban players from their profile, a report, or a live table"
      actions={<Toggle on={showAll} onChange={setShowAll} label="Include lifted and expired" />}
    >
      <DataTable
        rows={rows}
        rowKey={(b) => String(b.id)}
        loading={loading}
        empty={showAll ? 'Nobody has been banned yet' : 'No active bans'}
        columns={[
          {
            key: 'u',
            header: 'Player',
            render: (b) => (
              <button className="a-link" onClick={() => navigate('players', b.userId)}>
                {b.username}
              </button>
            ),
          },
          { key: 'r', header: 'Reason', render: (b) => b.reason },
          { key: 'd', header: 'Banned', render: (b) => <span title={dateTime(b.createdAt)}>{ago(b.createdAt)}</span> },
          { key: 'by', header: 'By', render: (b) => b.createdByName },
          { key: 'x', header: 'Until', render: (b) => (b.expiresAt ? dateTime(b.expiresAt) : <Tag kind="bad">Permanent</Tag>) },
          {
            key: 's',
            header: 'State',
            render: (b) => (b.active ? <Tag kind="bad">Active</Tag> : b.liftedAt ? <Tag>Lifted · {b.liftedByName}</Tag> : <Tag>Expired</Tag>),
          },
          {
            key: 'a',
            header: '',
            align: 'right',
            render: (b) =>
              b.active ? (
                <Confirm
                  label="Unban"
                  confirmLabel="Lift ban"
                  kind="default"
                  icon={<ShieldOff />}
                  onConfirm={async () => {
                    if (await act(() => aapi(`/players/${b.userId}/unban`, { method: 'POST' }), `${b.username} unbanned`)) reload();
                  }}
                />
              ) : null,
          },
        ]}
      />
    </Card>
  );
}

const IP_DURATIONS = [
  { label: '1 day', hours: 24 },
  { label: '7 days', hours: 168 },
  { label: '30 days', hours: 720 },
  { label: 'Permanent', hours: null },
];

function IpBans({ list, loading, reload }: { list: IpBan[] | null; loading: boolean; reload: () => void }) {
  const [ip, setIp] = useState('');
  const [reason, setReason] = useState('');
  const [hours, setHours] = useState<number | null>(168);
  return (
    <div className="a-stack">
      <Card title="Block an IP address" sub="Blocked addresses cannot sign in, create accounts or connect to tables. Players behind the same network are affected too.">
        <form
          className="a-form a-form-inline"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await act(() => aapi('/ip-bans', { body: { ip: ip.trim(), reason, hours } }), `${ip.trim()} blocked`)) {
              setIp('');
              setReason('');
              reload();
            }
          }}
        >
          <Field label="IP address">
            <input className="input mono" value={ip} onChange={(e) => setIp(e.target.value)} placeholder="203.0.113.7" />
          </Field>
          <Field label="Reason">
            <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ban evasion" />
          </Field>
          <Field label="Duration" group>
            <div className="a-chips">
              {IP_DURATIONS.map((d) => (
                <button key={d.label} type="button" className={`a-chip ${hours === d.hours ? 'on' : ''}`} onClick={() => setHours(d.hours)}>
                  {d.label}
                </button>
              ))}
            </div>
          </Field>
          <button className="btn btn-danger" disabled={ip.trim().length < 3}>
            <Plus /> Block
          </button>
        </form>
      </Card>
      <Card title="Blocked addresses">
        <DataTable
          rows={list}
          rowKey={(b) => b.ip}
          loading={loading}
          empty="No blocked addresses"
          columns={[
            { key: 'ip', header: 'Address', render: (b) => <b className="mono">{b.ip}</b> },
            { key: 'r', header: 'Reason', render: (b) => b.reason },
            { key: 'd', header: 'Added', render: (b) => <span title={dateTime(b.createdAt)}>{ago(b.createdAt)}</span> },
            { key: 'by', header: 'By', render: (b) => b.createdByName },
            { key: 'x', header: 'Until', render: (b) => (b.expiresAt ? (b.expiresAt < Date.now() ? <Tag>Expired</Tag> : dateTime(b.expiresAt)) : <Tag kind="bad">Permanent</Tag>) },
            {
              key: 'a',
              header: '',
              align: 'right',
              render: (b) => (
                <Confirm
                  label="Unblock"
                  confirmLabel="Unblock"
                  kind="default"
                  onConfirm={async () => {
                    if (await act(() => aapi(`/ip-bans/${encodeURIComponent(b.ip)}`, { method: 'DELETE' }), `${b.ip} unblocked`)) reload();
                  }}
                />
              ),
            },
          ]}
        />
      </Card>
    </div>
  );
}

function ChatLog() {
  const [q, setQ] = useState('');
  const [user, setUser] = useState('');
  const [room, setRoom] = useState('');
  const [page, setPage] = useState(0);
  const dq = useDebounced(q);
  const du = useDebounced(user);
  const dr = useDebounced(room);
  useEffect(() => setPage(0), [dq, du, dr]);
  const path = `/chat?q=${encodeURIComponent(dq)}&user=${encodeURIComponent(du)}&room=${encodeURIComponent(dr.toUpperCase())}&page=${page}&pageSize=50`;
  const { data, loading } = useData<Paged<ChatLine>>(path, [path]);
  return (
    <Card>
      <div className="a-toolbar a-toolbar-in">
        <div className="a-search">
          <Search />
          <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search messages" />
        </div>
        <input className="input a-input-sm" value={user} onChange={(e) => setUser(e.target.value)} placeholder="Exact username" />
        <input className="input a-input-sm mono" value={room} onChange={(e) => setRoom(e.target.value)} placeholder="Table code" maxLength={8} />
      </div>
      <DataTable
        rows={data?.rows ?? null}
        rowKey={(c) => String(c.id)}
        loading={loading}
        empty="No messages match"
        columns={[
          { key: 'd', header: 'When', width: '170px', render: (c) => <span className="dim">{dateTime(c.at)}</span> },
          {
            key: 'r',
            header: 'Table',
            width: '90px',
            render: (c) => (
              <button className="a-link mono" onClick={() => setRoom(c.roomCode)}>
                {c.roomCode}
              </button>
            ),
          },
          {
            key: 'u',
            header: 'Player',
            width: '160px',
            render: (c) =>
              c.userId ? (
                <button className="a-link" onClick={() => navigate('players', c.userId!)}>
                  {c.username}
                </button>
              ) : (
                <span className="dim">{c.username}</span>
              ),
          },
          { key: 't', header: 'Message', render: (c) => <span className="a-msg">{c.text}</span> },
        ]}
      />
      {data && <Pagination page={page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
    </Card>
  );
}
