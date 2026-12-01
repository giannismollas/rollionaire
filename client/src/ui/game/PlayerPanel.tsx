import { motion, AnimatePresence } from 'motion/react';
import { Bot, Lock, Ticket, WifiOff, Handshake, Flag } from 'lucide-react';
import { TitleBadge, frameStyle, titleOf } from '../cosmetics';
import { useUI } from '../../store/ui';
import { DISTRICTS, DISTRICT_ORDER } from '@shared/board';
import { netWorth } from '@shared/rules';
import type { GameState, PlayerState } from '@shared/types';
import { useGame, serverNow } from '../../store/game';
import { TokenImg, useNow } from '../components';
import { compactMoney, money } from '../../lib/format';
import { useEffect, useRef, useState } from 'react';

function CashTicker({ value }: { value: number }) {
  const [shown, setShown] = useState(value);
  const [flash, setFlash] = useState<'up' | 'down' | null>(null);
  const prev = useRef(value);
  useEffect(() => {
    if (value === prev.current) return;
    setFlash(value > prev.current ? 'up' : 'down');
    const from = prev.current;
    prev.current = value;
    const start = performance.now();
    let raf = 0;
    const step = () => {
      const t = Math.min(1, (performance.now() - start) / 450);
      setShown(Math.round(from + (value - from) * (1 - Math.pow(1 - t, 3))));
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    const id = window.setTimeout(() => setFlash(null), 700);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(id);
    };
  }, [value]);
  return <span className={`cash num ${flash ? `flash-${flash}` : ''}`}>{money(shown)}</span>;
}

function DistrictDots({ state, player }: { state: GameState; player: PlayerState }) {
  return (
    <div className="district-dots" aria-hidden="true">
      {DISTRICT_ORDER.map((d) => {
        const tiles = DISTRICTS[d].tiles;
        const owned = tiles.filter((i) => state.tiles[i].owner === player.id).length;
        if (!owned) return null;
        return (
          <span key={d} className={`dd ${owned === tiles.length ? 'full' : ''}`} style={{ ['--dc' as string]: DISTRICTS[d].color }}>
            {tiles.map((i) => (
              <i key={i} className={state.tiles[i].owner === player.id ? 'on' : ''} />
            ))}
          </span>
        );
      })}
    </div>
  );
}

export function PlayerPanel({ state, meId }: { state: GameState; meId: string }) {
  const latest = useGame((s) => s.latest);
  const now = useNow(200);
  const emotes = useGame((s) => s.emotes);
  const current = state.players[state.turnIndex];
  const deadline = latest?.deadline ?? null;
  const total = latest && deadline ? Math.max(1, deadline - latest.busyUntil) : 1;
  const left = deadline ? Math.max(0, deadline - serverNow()) : 0;
  void now;

  return (
    <div className="player-panel">
      {state.players.map((p) => {
        const active = p.id === current?.id && state.phase !== 'gameOver';
        const emote = [...emotes].reverse().find((e) => e.playerId === p.id);
        return (
          <motion.button
            layout
            key={p.id}
            className={`pcard ${active ? 'active' : ''} ${p.bankrupt ? 'out' : ''} ${p.id === meId ? 'me' : ''} ${p.cosmetics?.frame ? 'framed' : ''}`}
            style={{ ['--pc' as string]: p.color, ...frameStyle(p.cosmetics?.frame) }}
            onClick={() => {
              if (p.bankrupt) return;
              if (p.id === meId) useGame.setState({ sheet: 'manage', inspect: null });
              else useGame.getState().openTrade(p.id);
            }}
            title={p.id === meId ? 'Manage your properties' : `Trade with ${p.name}`}
          >
            <span className="pcard-token">
              <TokenImg token={p.token} color={p.color} size={46} />
              <AnimatePresence>
                {emote && (
                  <motion.span key={emote.key} className="pcard-emote" initial={{ scale: 0, y: 6 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0, opacity: 0 }}>
                    {emote.imageUrl ? <img src={emote.imageUrl} alt="" /> : emote.glyph}
                  </motion.span>
                )}
              </AnimatePresence>
            </span>
            <span className="pcard-main">
              <span className="pcard-name">
                <span className="truncate">{p.id === meId ? `${p.name} (you)` : p.name}</span>
                {p.isBot && <Bot className="pcard-ico" />}
                {!p.connected && !p.isBot && <WifiOff className="pcard-ico warn" />}
              </span>
              {p.cosmetics?.title && <TitleBadge def={titleOf(p.cosmetics.title)} small />}
              <span className="pcard-sub">
                {p.bankrupt ? (
                  <span className="dim">Bankrupt · {p.place ? `#${p.place}` : ''}</span>
                ) : (
                  <>
                    <CashTicker value={p.cash} />
                    <span className="dim worth" title="Net worth">
                      {compactMoney(netWorth(state, p.id))}
                    </span>
                  </>
                )}
              </span>
              {!p.bankrupt && <DistrictDots state={state} player={p} />}
            </span>
            <span className="pcard-flags">
              {p.inJail && (
                <span className="flag flag-jail" title="In Jail">
                  <Lock />
                </span>
              )}
              {p.jailCards.length > 0 && (
                <span className="flag" title="Jail Pass">
                  <Ticket /> {p.jailCards.length}
                </span>
              )}
              {p.id !== meId && !p.bankrupt && (
                <span className="flag flag-trade" title="Trade">
                  <Handshake />
                </span>
              )}
              {p.id !== meId && !p.isBot && (
                <span
                  className="flag flag-report"
                  role="button"
                  tabIndex={0}
                  title={`Report ${p.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    useUI.getState().openModal({ kind: 'report', targetId: p.id, targetName: p.name });
                  }}
                >
                  <Flag />
                </span>
              )}
            </span>
            {active && deadline && <span className="pcard-timer" style={{ transform: `scaleX(${Math.min(1, left / total)})` }} />}
          </motion.button>
        );
      })}
    </div>
  );
}
