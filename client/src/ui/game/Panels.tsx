import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Building,
  Dices,
  Coins,
  House,
  Lock,
  CreditCard,
  ArrowLeftRight,
  Gavel,
  Skull,
  Flag,
  Crown,
  Clock,
  Info,
  X,
  Hammer,
  ScrollText,
  MessageCircle,
  LogOut,
  RotateCcw,
} from 'lucide-react';
import { CARDS, DECK_INFO } from '@shared/cards';
import { DISTRICTS, DISTRICT_ORDER, OWNABLE_TILES, TILES, isOwnable } from '@shared/board';
import { getPlayer, netWorth, rentLabel } from '@shared/rules';
import { useGame, type LogEntry } from '../../store/game';
import { useRoom } from '../../store/room';
import { useSession } from '../../store/session';
import { PropertyCard, SimpleTileCard, tileAccent } from './PropertyCard';
import { RoomChat } from '../screens/RoomScreen';
import { Gems, TokenImg } from '../components';
import { money, ordinal } from '../../lib/format';
import { leaveRoom, roomBackToLobby } from '../../lib/actions';

const LOG_ICONS: Record<LogEntry['icon'], React.ReactNode> = {
  dice: <Dices />,
  money: <Coins />,
  home: <House />,
  jail: <Lock />,
  card: <CreditCard />,
  trade: <ArrowLeftRight />,
  gavel: <Gavel />,
  skull: <Skull />,
  flag: <Flag />,
  crown: <Crown />,
  clock: <Clock />,
  info: <Info />,
};

export function LogPanel() {
  const log = useGame((s) => s.log);
  const unread = useRoom((s) => s.unread);
  const [tab, setTab] = useState<'log' | 'chat'>('log');
  const [collapsed, setCollapsed] = useState(() => window.innerWidth < 1000);
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (tab === 'log') endRef.current?.scrollIntoView({ block: 'end' });
  }, [log.length, tab]);
  return (
    <div className={`log-panel panel ${collapsed ? 'collapsed' : ''}`}>
      <div className="tabs log-tabs">
        <button className="tab grow" aria-selected={tab === 'log' && !collapsed} onClick={() => { setTab('log'); setCollapsed(false); }}>
          <ScrollText /> Activity
        </button>
        <button className="tab grow" aria-selected={tab === 'chat' && !collapsed} onClick={() => { setTab('chat'); setCollapsed(false); }}>
          <MessageCircle /> Chat {tab !== 'chat' && unread > 0 && <span className="count">{unread}</span>}
        </button>
        <button className="tab" onClick={() => setCollapsed((c) => !c)} aria-label={collapsed ? 'Expand' : 'Collapse'}>
          {collapsed ? '▾' : '▴'}
        </button>
      </div>
      {!collapsed &&
        (tab === 'log' ? (
          <div className="log-list scroll">
            {log.map((e) => (
              <div key={e.id} className={`log-row log-${e.icon}`}>
                <span className="log-ico">{LOG_ICONS[e.icon]}</span>
                <span className="log-text">
                  {e.parts.map((p, i) => (
                    <span key={i} style={{ color: p.c, fontWeight: p.b ? 650 : undefined }}>
                      {p.t}
                    </span>
                  ))}
                </span>
              </div>
            ))}
            <div ref={endRef} />
          </div>
        ) : (
          <RoomChat />
        ))}
    </div>
  );
}

export function Inspector({ meId }: { meId: string }) {
  const inspect = useGame((s) => s.inspect);
  const view = useGame((s) => s.view);
  const latest = useGame((s) => s.latest);
  if (inspect === null || !view || !latest) return null;
  const close = () => useGame.setState({ inspect: null });
  return (
    <AnimatePresence>
      <motion.div key={inspect} className="inspector" initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }}>
        <button className="btn btn-ghost icon-btn btn-sm inspector-close" onClick={close} aria-label="Close">
          <X />
        </button>
        {isOwnable(inspect) ? <PropertyCard index={inspect} state={latest} meId={meId} actions /> : <SimpleTileCard index={inspect} />}
      </motion.div>
    </AnimatePresence>
  );
}

export function HoverInfo() {
  const hover = useGame((s) => s.hover);
  const view = useGame((s) => s.view);
  if (hover === null || !view) return null;
  const t = TILES[hover];
  const ts = view.tiles[hover];
  const owner = ts?.owner ? getPlayer(view, ts.owner) : null;
  return (
    <div className="hover-info" style={{ ['--accent' as string]: tileAccent(hover) }}>
      <span className="hover-bar" />
      <b>{t.name}</b>
      {isOwnable(hover) && (owner ? <span style={{ color: owner.color }}>{owner.name}</span> : <span className="dim">{money(t.price ?? 0)}</span>)}
      {owner && <span className="dim">rent {rentLabel(view, hover)}</span>}
    </div>
  );
}

export function ManageSheet({ meId }: { meId: string }) {
  const latest = useGame((s) => s.latest);
  if (!latest) return null;
  const mine = OWNABLE_TILES.filter((i) => latest.tiles[i].owner === meId);
  const groups: { key: string; name: string; color: string; tiles: number[] }[] = [];
  for (const d of DISTRICT_ORDER) {
    const tiles = DISTRICTS[d].tiles.filter((i) => mine.includes(i));
    if (tiles.length) groups.push({ key: d, name: `${DISTRICTS[d].name} · ${tiles.length}/${DISTRICTS[d].tiles.length}`, color: DISTRICTS[d].color, tiles });
  }
  const transit = mine.filter((i) => TILES[i].kind === 'transit');
  const utility = mine.filter((i) => TILES[i].kind === 'utility');
  if (transit.length) groups.push({ key: 'transit', name: `Transit · ${transit.length}/4`, color: '#3A3560', tiles: transit });
  if (utility.length) groups.push({ key: 'utility', name: `Utilities · ${utility.length}/2`, color: '#FFB020', tiles: utility });
  const me = getPlayer(latest, meId);

  return (
    <motion.div className="sheet panel sheet-wide" initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 30 }} transition={{ type: 'spring', stiffness: 300, damping: 30 }}>
      <div className="sheet-head">
        <Hammer />
        <h2>My properties</h2>
        <span className="chip">
          Cash <b className="num">{money(me?.cash ?? 0)}</b>
        </span>
        <span className="chip hide-sm">
          Net worth <b className="num">{money(netWorth(latest, meId))}</b>
        </span>
        <div className="grow" />
        <button className="btn btn-ghost icon-btn" onClick={() => useGame.getState().closeSheet()} aria-label="Close">
          <X />
        </button>
      </div>
      <div className="manage-body scroll">
        {groups.length === 0 ? (
          <div className="empty big-empty">
            <Building size={40} />
            <h3>No properties yet</h3>
            <p className="muted">Land on an unowned tile and buy it — or win it at auction.</p>
          </div>
        ) : (
          groups.map((g) => (
            <div key={g.key} className="manage-group">
              <div className="manage-group-head" style={{ ['--accent' as string]: g.color }}>
                <span className="manage-swatch" />
                {g.name}
              </div>
              <div className="manage-cards">
                {g.tiles.map((i) => (
                  <PropertyCard key={i} index={i} state={latest} meId={meId} actions compact />
                ))}
              </div>
            </div>
          ))
        )}
      </div>
    </motion.div>
  );
}

export function CardReveal() {
  const card = useGame((s) => s.card);
  const view = useGame((s) => s.view);
  const meId = useSession((s) => s.user?.id);
  return (
    <AnimatePresence>
      {card && (
        <div className="card-zone" key={card.key}>
          <motion.div
            className={`game-card deck-${card.deck}`}
            style={{ ['--dc' as string]: DECK_INFO[card.deck].color, ['--da' as string]: DECK_INFO[card.deck].accent }}
            initial={{ rotateY: 180, scale: 0.4, y: 120, opacity: 0 }}
            animate={{ rotateY: 0, scale: 1, y: 0, opacity: 1 }}
            exit={{ scale: 0.7, y: -60, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 160, damping: 18 }}
          >
            <div className="game-card-deck">{DECK_INFO[card.deck].name}</div>
            <div className="game-card-title">{CARDS[card.deck][card.card].title}</div>
            <div className="game-card-text">{CARDS[card.deck][card.card].text}</div>
            <div className="game-card-who">
              {card.playerId === meId ? 'You drew this card' : `${getPlayer(view!, card.playerId)?.name ?? ''} drew this card`}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

export function GameOver({ meId }: { meId: string }) {
  const latest = useGame((s) => s.latest);
  const animating = useGame((s) => s.animating);
  const rewards = useGame((s) => s.rewards);
  const room = useRoom((s) => s.room);
  if (!latest || latest.phase !== 'gameOver' || animating) return null;
  const ranked = [...latest.players].sort((a, b) => (a.place ?? 99) - (b.place ?? 99));
  const winner = ranked[0];
  const host = room?.hostId === meId;
  const iWon = winner?.id === meId;
  return (
    <motion.div className="overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <motion.div className="modal gameover" initial={{ y: 40, scale: 0.92, opacity: 0 }} animate={{ y: 0, scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 220, damping: 22, delay: 0.3 }}>
        <div className="gameover-hero" style={{ ['--pc' as string]: winner?.color }}>
          <div className="gameover-rays" />
          {winner && <TokenImg token={winner.token} color={winner.color} size={150} />}
          <div className="eyebrow">{iWon ? 'Victory!' : 'Game over'}</div>
          <h2 className="gameover-title">{iWon ? 'You are the Rollionaire!' : `${winner?.name ?? 'Nobody'} wins!`}</h2>
        </div>
        <div className="modal-body">
          <div className="standings">
            {ranked.map((p) => (
              <div key={p.id} className={`standing ${p.id === meId ? 'me' : ''}`} style={{ ['--pc' as string]: p.color }}>
                <span className="standing-place num">{ordinal(p.place ?? ranked.length)}</span>
                <TokenImg token={p.token} color={p.color} size={34} />
                <span className="grow">
                  <b>{p.name}</b>
                  {p.bankrupt && <span className="dim"> · bankrupt</span>}
                </span>
                <span className="num">{money(netWorth(latest, p.id))}</span>
              </div>
            ))}
          </div>
          {rewards && (
            <div className="rewards">
              <div className="reward">
                <Gems amount={rewards.gems} size={22} />
                <span className="dim">gems earned</span>
              </div>
              <div className="reward">
                <span className="num reward-xp">+{rewards.xp} XP</span>
                <span className="dim">{rewards.levelAfter > rewards.levelBefore ? `Level up! Lv ${rewards.levelAfter}` : `Level ${rewards.levelAfter}`}</span>
              </div>
            </div>
          )}
          <div className="center-actions">
            {host && room?.status === 'ended' && (
              <button className="btn btn-primary btn-lg grow" onClick={roomBackToLobby}>
                <RotateCcw /> Rematch
              </button>
            )}
            {!host && <span className="grow dim">Waiting for the host to start a rematch…</span>}
            <button className="btn btn-lg" onClick={leaveRoom}>
              <LogOut /> Leave
            </button>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}
