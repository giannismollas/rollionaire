import { useState } from 'react';
import { Bot, DoorClosed, Lock, Megaphone, MessageSquare, UserX, Wifi, WifiOff } from 'lucide-react';
import type { AdminRoom } from '@shared/admin';
import { formatMoney } from '@shared/rules';
import { Card, Confirm, PageHead, SegmentedTabs, Tag, Toggle, aapi, act, ago, fmtInt, navigate, useData } from '../core';

const PHASE: Record<string, string> = {
  preRoll: 'Rolling',
  buyDecision: 'Deciding to buy',
  auction: 'Auction',
  postRoll: 'Managing',
  debt: 'Raising cash',
  gameOver: 'Game over',
};

export function Live() {
  const { data, loading, reload } = useData<{ rooms: AdminRoom[] }>('/rooms', [], 5000);
  const [filter, setFilter] = useState<'all' | 'playing' | 'lobby'>('all');
  const rooms = data?.rooms ?? null;
  const shown = rooms?.filter((r) => filter === 'all' || r.status === filter) ?? null;
  const humans = rooms?.reduce((n, r) => n + r.seats.filter((s) => !s.isBot && s.connected).length, 0) ?? 0;

  return (
    <div className="a-page">
      <PageHead title="Live tables" sub={rooms ? `${fmtInt(rooms.length)} open tables · ${fmtInt(humans)} players seated · refreshes every 5 seconds` : undefined} />
      <Broadcast />
      <div className="a-toolbar">
        <SegmentedTabs
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'All', count: rooms?.length },
            { value: 'playing', label: 'In game', count: rooms?.filter((r) => r.status === 'playing').length },
            { value: 'lobby', label: 'In lobby', count: rooms?.filter((r) => r.status === 'lobby').length },
          ]}
        />
      </div>
      {shown === null ? (
        <div className="a-loading">
          <span className="spinner" />
        </div>
      ) : shown.length === 0 ? (
        <Card>
          <p className="a-empty-line dim">No tables are open right now.</p>
        </Card>
      ) : (
        <div className="a-room-grid">
          {shown.map((r) => (
            <RoomCard key={r.code} room={r} onChanged={reload} />
          ))}
        </div>
      )}
    </div>
  );
}

function RoomCard({ room: r, onChanged }: { room: AdminRoom; onChanged: () => void }) {
  const [msg, setMsg] = useState('');
  const [showChat, setShowChat] = useState(false);
  const chat = r.chat.filter((c) => c.kind !== 'system').slice(-12);
  return (
    <section className="a-card a-room">
      <header className="a-room-head">
        <div className="grow">
          <h2>
            {r.name} {r.isPrivate && <Lock className="a-inline-icon" aria-label="Private" />}
          </h2>
          <p className="a-sub">
            <span className="mono">{r.code}</span> · hosted by {r.hostName}
          </p>
        </div>
        {r.status === 'playing' ? <Tag kind="good">In game</Tag> : r.status === 'lobby' ? <Tag kind="info">Lobby</Tag> : <Tag>Ended</Tag>}
      </header>
      <div className="a-room-meta">
        {r.status === 'playing' ? (
          <>
            <span>
              Round <b className="tabular">{r.round}</b>
            </span>
            <span>
              Turn <b className="tabular">{r.turn}</b>
            </span>
            <span>{PHASE[r.phase ?? ''] ?? r.phase}</span>
          </>
        ) : (
          <span>
            <b className="tabular">{r.seats.length}</b> of 4 seats taken
          </span>
        )}
        {r.idleSince && <span className="a-warn-text">Nobody connected for {ago(r.idleSince).replace(' ago', '')}</span>}
      </div>
      <ul className="a-seats">
        {r.seats.map((s) => (
          <li key={s.id} className={s.bankrupt ? 'out' : ''}>
            {s.isBot ? <Bot className="a-inline-icon" aria-label="Bot" /> : s.connected ? <Wifi className="a-inline-icon good" aria-label="Connected" /> : <WifiOff className="a-inline-icon bad" aria-label="Disconnected" />}
            {s.isBot ? (
              <span className="grow">{s.name}</span>
            ) : (
              <button className="a-link grow" onClick={() => navigate('players', s.id)}>
                {s.name}
              </button>
            )}
            {s.bankrupt ? <Tag>Bankrupt</Tag> : s.cash !== null && <span className="tabular dim">{formatMoney(s.cash)}</span>}
            {!s.isBot && (
              <Confirm
                label=""
                title={`Remove ${s.name} from the table`}
                icon={<UserX />}
                confirmLabel="Kick"
                onConfirm={async () => {
                  if (await act(() => aapi(`/rooms/${r.code}/kick`, { body: { userId: s.id } }), `${s.name} removed from ${r.code}`)) onChanged();
                }}
              />
            )}
          </li>
        ))}
      </ul>
      {chat.length > 0 && (
        <button className="btn btn-ghost btn-sm a-chat-toggle" onClick={() => setShowChat(!showChat)}>
          <MessageSquare /> {showChat ? 'Hide chat' : `Chat (${chat.length})`}
        </button>
      )}
      {showChat && (
        <div className="a-chatlog compact">
          {chat.map((c, i) => (
            <div key={i} className="a-chat-line">
              <b>{c.name}</b>
              <span className="grow">{c.text}</span>
            </div>
          ))}
        </div>
      )}
      <form
        className="a-room-say"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await act(() => aapi(`/rooms/${r.code}/message`, { body: { text: msg } }), 'Message sent to the table')) setMsg('');
        }}
      >
        <input className="input" value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="Message this table as staff" maxLength={300} />
        <button className="btn btn-sm" disabled={!msg.trim()}>
          Send
        </button>
        <Confirm
          label="Close"
          icon={<DoorClosed />}
          confirmLabel="Close table"
          onConfirm={async () => {
            if (await act(() => aapi(`/rooms/${r.code}/close`, { body: { reason: 'This table was closed by a moderator' } }), `${r.code} closed`)) onChanged();
          }}
        />
      </form>
    </section>
  );
}

function Broadcast() {
  const [text, setText] = useState('');
  const [level, setLevel] = useState<'info' | 'warning' | 'success'>('info');
  const [pin, setPin] = useState(false);
  return (
    <Card title="Broadcast" sub="Pops up for everyone online right now. Pin it to also show it as a site banner until you turn it off in Settings.">
      <form
        className="a-broadcast"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await act(() => aapi('/broadcast', { body: { text, level, pin } }), pin ? 'Broadcast sent and pinned' : 'Broadcast sent')) setText('');
        }}
      >
        <Megaphone className="a-broadcast-icon" />
        <input className="input grow" value={text} onChange={(e) => setText(e.target.value)} placeholder="Server restarts in 10 minutes — finish your games!" maxLength={300} />
        <SegmentedTabs
          value={level}
          onChange={setLevel}
          options={[
            { value: 'info', label: 'Info' },
            { value: 'warning', label: 'Warning' },
            { value: 'success', label: 'Good news' },
          ]}
        />
        <Toggle on={pin} onChange={setPin} label="Pin as banner" />
        <button className="btn btn-primary" disabled={!text.trim()}>
          Send
        </button>
      </form>
    </Card>
  );
}
