import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Bot, Check, Copy, Crown, Flag, Gem, Link2, LogOut, Play, Send, Settings2, Shirt, UserPlus, X, MessageCircle } from 'lucide-react';
import { TitleBadge, frameStyle, titleOf } from '../cosmetics';
import { PLAYER_COLORS, colorHex } from '@shared/brand';
import type { RoomSeat, RoomSettings, RoomState } from '@shared/protocol';
import { useCatalog } from '../../lib/catalog';
import { useFriends, useRoom } from '../../store/room';
import { useSession } from '../../store/session';
import { useUI } from '../../store/ui';
import {
  leaveRoom,
  roomAddBot,
  roomChat,
  roomColor,
  roomKick,
  roomReady,
  roomSettings,
  roomToken,
  startGame,
} from '../../lib/actions';
import { Segmented, Switch, TokenImg } from '../components';
import { ScreenShell } from './shared';
import { sfx } from '../../lib/audio';

/**
 * Choose your miniature before the game. One of each per table: other players' picks are taken,
 * bots give theirs up, and miniatures you don't own yet link to the shop.
 */
function MiniaturePicker({ room, me }: { room: RoomState; me: RoomSeat }) {
  const items = useCatalog((s) => s.items);
  const inventory = useSession((s) => s.user?.inventory);
  const [busy, setBusy] = useState(false);
  const stripRef = useRef<HTMLDivElement>(null);
  const owned = useMemo(() => new Set(inventory ?? []), [inventory]);
  const tokens = useMemo(
    () =>
      items
        .filter((i) => i.category === 'token' && (i.active || owned.has(i.id)))
        .sort((a, b) => Number(!owned.has(a.id)) - Number(!owned.has(b.id)) || a.price - b.price || a.sort - b.sort),
    [items, owned],
  );
  const takenBy = new Map(room.seats.filter((s) => !s.isBot && s.id !== me.id).map((s) => [s.token, s]));
  const current = tokens.find((t) => t.id === me.token);
  const hex = colorHex(me.color);

  // Keep the chosen miniature in view (e.g. after joining with a premium one far down the list).
  useEffect(() => {
    stripRef.current?.querySelector<HTMLElement>('.mini.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [me.token]);

  return (
    <div className="mini-picker">
      <div className="mini-head">
        <span className="dim">Your miniature</span>
        <b>{current?.name ?? 'Classic Pawn'}</b>
        <span className="dim mini-help hide-sm">One per player at this table</span>
      </div>
      <div className="mini-strip" ref={stripRef} role="listbox" aria-label="Choose your miniature">
        {tokens.map((t) => {
          const mine = me.token === t.id;
          const holder = takenBy.get(t.id);
          const locked = !owned.has(t.id);
          return (
            <button
              key={t.id}
              type="button"
              role="option"
              aria-selected={mine}
              className={`mini ${mine ? 'on' : ''} ${holder ? 'taken' : ''} ${locked ? 'locked' : ''}`}
              style={holder ? ({ '--hc': colorHex(holder.color) } as React.CSSProperties) : undefined}
              disabled={!!holder || busy}
              title={holder ? `${t.name} — taken by ${holder.name}` : locked ? `${t.name} — get it in the shop` : t.name}
              aria-label={holder ? `${t.name}, taken by ${holder.name}` : locked ? `${t.name}, ${t.price} gems in the shop` : t.name}
              onClick={async () => {
                if (mine) return;
                if (locked) {
                  useUI.getState().openModal({ kind: 'item', itemId: t.id });
                  return;
                }
                setBusy(true);
                await roomToken(t.id);
                setBusy(false);
              }}
            >
              <TokenImg token={t.id} color={hex} size={58} />
              {locked && (
                <span className="mini-tag">
                  <Gem /> {t.price}
                </span>
              )}
              {holder && <span className="mini-tag mini-holder">{holder.name}</span>}
              {mine && (
                <span className="mini-check">
                  <Check />
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function SeatCard({ seat, isHost, canKick, me }: { seat: RoomSeat; isHost: boolean; canKick: boolean; me: boolean }) {
  const hex = colorHex(seat.color);
  const title = titleOf(seat.cosmetics?.title);
  const friends = useFriends((s) => s.data);
  const [asked, setAsked] = useState(false);
  const known = friends.friends.some((f) => f.id === seat.id) || friends.outgoing.some((f) => f.id === seat.id);
  const addFriend = async () => {
    try {
      useUI.getState().toast('success', await useFriends.getState().request(`#${seat.publicId}`));
      setAsked(true);
    } catch (e) {
      useUI.getState().toast('error', (e as Error).message);
    }
  };
  return (
    <motion.div
      layout
      className={`seat ${me ? 'seat-me' : ''} ${seat.cosmetics?.frame ? 'framed' : ''}`}
      style={{ ['--pc' as string]: hex, ...frameStyle(seat.cosmetics?.frame) }}
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
    >
      <div className="seat-glow" />
      <TokenImg token={seat.token} color={hex} size={92} className="seat-token" />
      <div className="seat-name">
        {isHost && <Crown className="seat-crown" />}
        <span>{seat.name}</span>
      </div>
      {seat.publicId && <span className="seat-id">#{seat.publicId}</span>}
      {title && <TitleBadge def={title} small />}
      {!me && !seat.isBot && seat.publicId && !known && !asked && (
        <button className="btn btn-ghost icon-btn btn-sm seat-add" title={`Add ${seat.name} as a friend`} aria-label={`Add ${seat.name} as a friend`} onClick={() => void addFriend()}>
          <UserPlus />
        </button>
      )}
      {!me && !seat.isBot && (
        <button
          className="btn btn-ghost icon-btn btn-sm seat-report"
          title={`Report ${seat.name}`}
          onClick={() => useUI.getState().openModal({ kind: 'report', targetId: seat.id, targetName: seat.name })}
        >
          <Flag />
        </button>
      )}
      <div className="seat-meta">
        {seat.isBot ? (
          <span className="badge">
            <Bot size={12} /> Bot
          </span>
        ) : (
          <span className="level-pill">Lv {seat.level}</span>
        )}
        {!seat.connected && <span className="badge badge-coral">Away</span>}
        {seat.isBot || isHost ? null : seat.ready ? <span className="badge badge-lime">Ready</span> : <span className="badge">Not ready</span>}
      </div>
      {canKick && (
        <button className="btn btn-ghost icon-btn btn-sm seat-kick" onClick={() => roomKick(seat.id)} aria-label={`Remove ${seat.name}`}>
          <X />
        </button>
      )}
    </motion.div>
  );
}

function EmptySeat({ host, onInvite }: { host: boolean; onInvite(): void }) {
  return (
    <div className="seat seat-empty">
      <div className="seat-empty-ring">
        <UserPlus />
      </div>
      <div className="seat-name dim">Open seat</div>
      <div className="row seat-actions">
        <button className="btn btn-sm" onClick={onInvite}>
          <UserPlus /> Invite
        </button>
        {host && (
          <button className="btn btn-sm" onClick={roomAddBot}>
            <Bot /> Add bot
          </button>
        )}
      </div>
    </div>
  );
}

function SettingRow({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="setting-row">
      <div className="grow">
        <div className="setting-label">{label}</div>
        {hint && <div className="setting-hint dim">{hint}</div>}
      </div>
      {children}
    </div>
  );
}

function RoomSettingsPanel({ settings, host }: { settings: RoomSettings; host: boolean }) {
  const set = (patch: Partial<RoomSettings>) => roomSettings(patch);
  return (
    <div className="settings-list">
      <SettingRow label="Starting cash">
        <Segmented
          disabled={!host}
          value={settings.startingCash}
          onChange={(v) => set({ startingCash: v })}
          options={[1000, 1500, 2000, 2500].map((v) => ({ value: v, label: `$${v / 1000}k` }))}
        />
      </SettingRow>
      <SettingRow label="Game length" hint="Richest player wins when the rounds run out">
        <Segmented
          disabled={!host}
          value={settings.maxRounds}
          onChange={(v) => set({ maxRounds: v })}
          options={[
            { value: 0, label: 'Classic' },
            { value: 50, label: '50' },
            { value: 30, label: '30' },
            { value: 20, label: '20' },
          ]}
        />
      </SettingRow>
      <SettingRow label="Turn timer">
        <Segmented
          disabled={!host}
          value={settings.timer}
          onChange={(v) => set({ timer: v })}
          options={[
            { value: 'fast', label: 'Fast' },
            { value: 'normal', label: 'Normal' },
            { value: 'relaxed', label: 'Relaxed' },
            { value: 'off', label: 'Off' },
          ]}
        />
      </SettingRow>
      <SettingRow label="Players">
        <Segmented disabled={!host} value={settings.maxPlayers} onChange={(v) => set({ maxPlayers: v })} options={[2, 3, 4].map((v) => ({ value: v, label: `${v}` }))} />
      </SettingRow>
      <SettingRow label="Auctions" hint="Skipped properties go to auction">
        <Switch disabled={!host} on={settings.auctions} onChange={(v) => set({ auctions: v })} />
      </SettingRow>
      <SettingRow label="Double rent on full districts">
        <Switch disabled={!host} on={settings.doubleRentOnSet} onChange={(v) => set({ doubleRentOnSet: v })} />
      </SettingRow>
      <SettingRow label="Even building">
        <Switch disabled={!host} on={settings.evenBuild} onChange={(v) => set({ evenBuild: v })} />
      </SettingRow>
      <SettingRow label="Chill Zone jackpot" hint="Taxes & fees pile up for whoever lands on Chill Zone">
        <Switch disabled={!host} on={settings.chillPot} onChange={(v) => set({ chillPot: v })} />
      </SettingRow>
      <SettingRow label="Double salary on START">
        <Switch disabled={!host} on={settings.doubleStart} onChange={(v) => set({ doubleStart: v })} />
      </SettingRow>
      <SettingRow label="No rent while in Jail">
        <Switch disabled={!host} on={settings.noRentInJail} onChange={(v) => set({ noRentInJail: v })} />
      </SettingRow>
      <SettingRow label="Private table" hint="Hidden from the public list — join by code or invite">
        <Switch disabled={!host} on={settings.isPrivate} onChange={(v) => set({ isPrivate: v })} />
      </SettingRow>
    </div>
  );
}

export function RoomChat() {
  const chat = useRoom((s) => s.chat);
  const meId = useSession((s) => s.user?.id);
  const [text, setText] = useState('');
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
    useRoom.getState().markRead();
  }, [chat.length]);
  return (
    <div className="chat">
      <div className="chat-list scroll">
        {chat.map((m) => (
          <div key={m.id} className={`chat-msg ${m.kind}`}>
            {m.kind === 'chat' ? (
              <>
                <b style={{ color: m.color }}>{m.name}</b> <span>{m.text}</span>
                {m.userId && m.userId !== meId && (
                  <button
                    className="chat-report"
                    title={`Report ${m.name}`}
                    onClick={() => useUI.getState().openModal({ kind: 'report', targetId: m.userId!, targetName: m.name })}
                  >
                    <Flag size={12} />
                  </button>
                )}
              </>
            ) : (
              <span>{m.text}</span>
            )}
          </div>
        ))}
        <div ref={endRef} />
      </div>
      <form
        className="chat-input"
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim()) return;
          roomChat(text);
          setText('');
        }}
      >
        <input className="input" value={text} maxLength={200} onChange={(e) => setText(e.target.value)} placeholder="Say something nice…" />
        <button className="btn btn-violet icon-btn" type="submit" aria-label="Send">
          <Send />
        </button>
      </form>
    </div>
  );
}

export function RoomScreen() {
  const room = useRoom((s) => s.room);
  const user = useSession((s) => s.user);
  const [tab, setTab] = useState<'rules' | 'chat'>('rules');
  const [copied, setCopied] = useState<'code' | 'link' | null>(null);
  const unread = useRoom((s) => s.unread);

  if (!room || !user) return null;
  const host = room.hostId === user.id;
  const mySeat = room.seats.find((s) => s.id === user.id);
  const empty = Math.max(0, room.settings.maxPlayers - room.seats.length);
  const link = `${location.origin}/r/${room.code}`;
  const waiting = room.seats.filter((s) => !s.isBot && s.id !== room.hostId && !s.ready);

  const copy = async (what: 'code' | 'link') => {
    try {
      await navigator.clipboard.writeText(what === 'code' ? room.code : link);
      setCopied(what);
      sfx('pop');
      window.setTimeout(() => setCopied(null), 1600);
    } catch {
      useUI.getState().toast('info', what === 'code' ? room.code : link);
    }
  };
  const invite = () => useUI.getState().openModal({ kind: 'invite' });

  return (
    <ScreenShell>
      <div className="room-layout interactive">
        <motion.div className="room-panel panel" initial={{ opacity: 0, x: -24 }} animate={{ opacity: 1, x: 0 }} transition={{ type: 'spring', stiffness: 220, damping: 26 }}>
          <div className="room-head">
            <div className="grow">
              <div className="eyebrow">{room.settings.isPrivate ? 'Private table' : 'Public table'}</div>
              {host ? (
                <input className="room-name-input" defaultValue={room.settings.name} maxLength={32} onBlur={(e) => roomSettings({ name: e.target.value })} aria-label="Table name" />
              ) : (
                <h2 className="room-name">{room.settings.name}</h2>
              )}
            </div>
            <button className="code-chip" onClick={() => void copy('code')} title="Copy code">
              <span className="dim">CODE</span>
              <b>{room.code}</b>
              {copied === 'code' ? <Check /> : <Copy />}
            </button>
          </div>
          <div className="row invite-row">
            <button className="btn btn-sm" onClick={() => void copy('link')}>
              {copied === 'link' ? <Check /> : <Link2 />} {copied === 'link' ? 'Link copied!' : 'Copy invite link'}
            </button>
            <button className="btn btn-sm btn-violet" onClick={invite}>
              <UserPlus /> Invite players
            </button>
            <div className="grow" />
            <button className="btn btn-sm" onClick={() => useUI.getState().setScreen('locker')}>
              <Shirt /> Change look
            </button>
          </div>

          <div className="seats">
            {room.seats.map((s) => (
              <SeatCard key={s.id} seat={s} isHost={s.id === room.hostId} canKick={host && s.id !== user.id} me={s.id === user.id} />
            ))}
            {Array.from({ length: empty }, (_, i) => (
              <EmptySeat key={`e${i}`} host={host} onInvite={invite} />
            ))}
          </div>

          {mySeat && <MiniaturePicker room={room} me={mySeat} />}

          {mySeat && (
            <div className="my-color">
              <span className="dim">Your color</span>
              <div className="color-picker">
                {PLAYER_COLORS.map((c) => {
                  const taken = room.seats.some((s) => s.color === c.id && s.id !== user.id);
                  return (
                    <button
                      key={c.id}
                      className={`color-swatch ${mySeat.color === c.id ? 'on' : ''}`}
                      style={{ background: c.hex }}
                      disabled={taken}
                      aria-label={c.name}
                      onClick={() => roomColor(c.id)}
                    />
                  );
                })}
              </div>
            </div>
          )}

          <div className="tabs room-tabs">
            <button className="tab" aria-selected={tab === 'rules'} onClick={() => setTab('rules')}>
              <Settings2 /> House rules
            </button>
            <button className="tab" aria-selected={tab === 'chat'} onClick={() => setTab('chat')}>
              <MessageCircle /> Chat {tab !== 'chat' && unread > 0 && <span className="count">{unread}</span>}
            </button>
          </div>
          <div className="room-tab-body scroll">{tab === 'rules' ? <RoomSettingsPanel settings={room.settings} host={host} /> : <RoomChat />}</div>

          <div className="room-foot">
            <button className="btn btn-ghost" onClick={leaveRoom}>
              <LogOut /> Leave
            </button>
            <div className="grow" />
            {host ? (
              <button className="btn btn-primary btn-lg" onClick={() => void startGame()} disabled={room.seats.length < 2 || waiting.length > 0}>
                <Play /> {room.seats.length < 2 ? 'Need 2+ players' : waiting.length ? `Waiting for ${waiting.length}…` : 'Start game'}
              </button>
            ) : (
              <button className={`btn btn-lg ${mySeat?.ready ? 'btn-cyan' : 'btn-primary'}`} onClick={() => roomReady(!mySeat?.ready)}>
                <Check /> {mySeat?.ready ? 'Ready!' : 'Ready up'}
              </button>
            )}
          </div>
        </motion.div>
      </div>
    </ScreenShell>
  );
}
