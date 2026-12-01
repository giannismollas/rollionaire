import { useEffect, useState } from 'react';
import { Bot, Search, Trophy } from 'lucide-react';
import type { AdminMatch, AuditEntry, Paged } from '@shared/admin';
import { formatMoney } from '@shared/rules';
import { Card, DataTable, Drawer, PageHead, Pagination, Tag, ago, dateTime, fmtInt, navigate, useData, useDebounced } from '../core';

// ---------------------------------------------------------------- matches

function duration(ms: number): string {
  const m = Math.max(1, Math.round(ms / 60_000));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

export function Matches({ id }: { id: string | null }) {
  const [q, setQ] = useState('');
  const [page, setPage] = useState(0);
  const dq = useDebounced(q);
  useEffect(() => setPage(0), [dq]);
  const path = `/matches?q=${encodeURIComponent(dq)}&page=${page}&pageSize=25`;
  const { data, loading } = useData<Paged<AdminMatch>>(path, [path]);
  const open = id ? data?.rows.find((m) => m.id === id) : undefined;

  return (
    <div className="a-page">
      <PageHead title="Matches" sub={data ? `${fmtInt(data.total)} finished games` : undefined} />
      <div className="a-toolbar">
        <div className="a-search">
          <Search />
          <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Player name or table code" />
        </div>
      </div>
      <Card>
        <DataTable
          rows={data?.rows ?? null}
          rowKey={(m) => m.id}
          loading={loading}
          onRowClick={(m) => navigate('matches', m.id)}
          empty="No finished games yet"
          columns={[
            { key: 'd', header: 'Finished', render: (m) => <span title={dateTime(m.endedAt)}>{ago(m.endedAt)}</span> },
            { key: 'w', header: 'Winner', render: (m) => (m.winnerName ? <b>{m.winnerName}</b> : <span className="dim">No winner</span>) },
            {
              key: 'p',
              header: 'Players',
              render: (m) => (
                <span className="a-names">
                  {m.players.map((p) => (
                    <span key={`${p.name}-${p.place}`} className={p.isBot ? 'dim' : ''}>
                      {p.name}
                    </span>
                  ))}
                </span>
              ),
            },
            { key: 'r', header: 'Rounds', align: 'right', render: (m) => <span className="tabular">{fmtInt(m.rounds)}</span> },
            { key: 't', header: 'Length', align: 'right', render: (m) => <span className="tabular">{duration(m.endedAt - m.startedAt)}</span> },
            { key: 'c', header: 'Table', render: (m) => <span className="mono dim">{m.roomCode ?? '—'}</span> },
          ]}
        />
        {data && <Pagination page={page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
      </Card>
      {open && (
        <Drawer title={open.winnerName ? `${open.winnerName} won` : 'Match'} sub={`${dateTime(open.endedAt)} · ${fmtInt(open.rounds)} rounds · ${duration(open.endedAt - open.startedAt)}`} onClose={() => navigate('matches')}>
          <DataTable
            rows={open.players}
            rowKey={(p) => `${p.name}-${p.place}`}
            columns={[
              { key: 'pl', header: '#', width: '44px', render: (p) => (p.place === 1 ? <Trophy className="a-inline-icon gold" aria-label="Winner" /> : <span className="tabular dim">{p.place}</span>) },
              {
                key: 'n',
                header: 'Player',
                render: (p) =>
                  p.userId && !p.isBot ? (
                    <button className="a-link" onClick={() => navigate('players', p.userId!)}>
                      {p.name}
                    </button>
                  ) : (
                    <span className="dim">
                      {p.isBot && <Bot className="a-inline-icon" aria-label="Bot" />} {p.name}
                    </span>
                  ),
              },
              { key: 'nw', header: 'Net worth', align: 'right', render: (p) => <span className="tabular">{formatMoney(p.netWorth)}</span> },
              { key: 'g', header: 'Gems', align: 'right', render: (p) => <span className="tabular">{p.isBot ? '—' : `+${fmtInt(p.gems)}`}</span> },
              { key: 'x', header: 'XP', align: 'right', render: (p) => <span className="tabular">{p.isBot ? '—' : `+${fmtInt(p.xp)}`}</span> },
            ]}
          />
          <p className="a-field-hint mono">{open.id}</p>
        </Drawer>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- audit log

function actionKind(action: string): 'bad' | 'warn' | 'good' | 'info' | 'muted' {
  if (/ban|delete|refund|kick|close|revoke/.test(action) && !/unban/.test(action)) return 'bad';
  if (/mute|role|password|gems|settings/.test(action)) return 'warn';
  if (/create|unban|unmute|markPaid|grant/.test(action)) return 'good';
  if (/update|upload|message|broadcast/.test(action)) return 'info';
  return 'muted';
}

function Details({ json }: { json: string | null }) {
  const [open, setOpen] = useState(false);
  if (!json || json === 'null') return <span className="dim">—</span>;
  let pretty = json;
  try {
    pretty = JSON.stringify(JSON.parse(json), null, 2);
  } catch {
    /* keep raw */
  }
  const short = json.length > 70 ? `${json.slice(0, 70)}…` : json;
  return (
    <span className="a-details">
      <button className="a-link mono" onClick={() => setOpen(!open)}>
        {open ? 'Hide' : short}
      </button>
      {open && <pre className="a-pre">{pretty}</pre>}
    </span>
  );
}

export function Audit() {
  const [q, setQ] = useState('');
  const [page, setPage] = useState(0);
  const dq = useDebounced(q);
  useEffect(() => setPage(0), [dq]);
  const path = `/audit?q=${encodeURIComponent(dq)}&page=${page}&pageSize=50`;
  const { data, loading } = useData<Paged<AuditEntry>>(path, [path]);

  const target = (a: AuditEntry) => {
    if (!a.targetId) return <span className="dim">—</span>;
    const dest = a.targetType === "user" ? "players" : a.targetType === "item" ? "items" : a.targetType === "report" ? "reports" : a.targetType === "pack" ? "packs" : null;
    return dest ? (
      <button className="a-link mono a-trunc" onClick={() => navigate(dest, a.targetId)}>
        {a.targetType} · {a.targetId}
      </button>
    ) : (
      <span className="mono dim a-trunc">
        {a.targetType ? `${a.targetType} · ` : ''}
        {a.targetId}
      </span>
    );
  };

  return (
    <div className="a-page">
      <PageHead title="Audit log" sub="Every change made from this panel, by whom and from where" />
      <div className="a-toolbar">
        <div className="a-search">
          <Search />
          <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Action (e.g. player.ban), staff name or target id" />
        </div>
      </div>
      <Card>
        <DataTable
          rows={data?.rows ?? null}
          rowKey={(a) => String(a.id)}
          loading={loading}
          empty="Nothing logged yet"
          columns={[
            { key: 'd', header: 'When', width: '170px', render: (a) => <span className="dim">{dateTime(a.createdAt)}</span> },
            { key: 'a', header: 'Staff', render: (a) => <b>{a.adminName}</b> },
            {
              key: 'x',
              header: 'Action',
              render: (a) => (
                <Tag kind={actionKind(a.action)}>
                  <span className="mono">{a.action}</span>
                </Tag>
              ),
            },
            { key: 't', header: 'Target', render: target },
            { key: 'det', header: 'Details', render: (a) => <Details json={a.details} /> },
            { key: 'ip', header: 'IP', render: (a) => <span className="mono dim">{a.ip ?? '—'}</span> },
          ]}
        />
        {data && <Pagination page={page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
      </Card>
    </div>
  );
}
