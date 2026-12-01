import { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { ArrowLeftRight, Check, Send, Ticket, X, Repeat2 } from 'lucide-react';
import { DISTRICTS, OWNABLE_TILES, TILES } from '@shared/board';
import { getPlayer, tradeTileProblem } from '@shared/rules';
import type { GameState, TradeOffer, TradeSide } from '@shared/types';
import { act } from '../../lib/actions';
import { useGame } from '../../store/game';
import { TokenImg, useNow } from '../components';
import { money } from '../../lib/format';
import { tileAccent } from './PropertyCard';
import { serverNow } from '../../store/game';

const EMPTY: TradeSide = { cash: 0, tiles: [], jailCards: 0 };

function SideEditor({
  state,
  ownerId,
  side,
  onChange,
  title,
}: {
  state: GameState;
  ownerId: string;
  side: TradeSide;
  onChange(s: TradeSide): void;
  title: string;
}) {
  const owner = getPlayer(state, ownerId)!;
  const tiles = OWNABLE_TILES.filter((i) => state.tiles[i].owner === ownerId);
  const toggle = (i: number) => onChange({ ...side, tiles: side.tiles.includes(i) ? side.tiles.filter((t) => t !== i) : [...side.tiles, i] });
  return (
    <div className="trade-side">
      <div className="trade-side-head">
        <TokenImg token={owner.token} color={owner.color} size={34} />
        <div>
          <div className="eyebrow">{title}</div>
          <b>{owner.name}</b> <span className="dim">· {money(owner.cash)}</span>
        </div>
      </div>
      <label className="trade-cash">
        <span>Cash</span>
        <input
          className="input"
          inputMode="numeric"
          value={side.cash || ''}
          placeholder="0"
          onChange={(e) => onChange({ ...side, cash: Math.min(owner.cash, parseInt(e.target.value.replace(/\D/g, '') || '0', 10)) })}
        />
      </label>
      <input type="range" min={0} max={owner.cash} step={10} value={side.cash} onChange={(e) => onChange({ ...side, cash: parseInt(e.target.value, 10) })} />
      <div className="trade-tiles scroll">
        {tiles.length === 0 && <p className="dim">No properties</p>}
        {tiles.map((i) => {
          const problem = tradeTileProblem(state, ownerId, i);
          const on = side.tiles.includes(i);
          return (
            <button key={i} className={`trade-tile ${on ? 'on' : ''}`} disabled={!!problem} title={problem ?? ''} onClick={() => toggle(i)} style={{ ['--accent' as string]: tileAccent(i) }}>
              <span className="trade-tile-bar" />
              <span className="grow truncate">{TILES[i].name}</span>
              {state.tiles[i].mortgaged && <span className="badge badge-coral">M</span>}
              <span className="dim num">{money(TILES[i].price ?? 0)}</span>
              <span className="trade-check">{on && <Check size={14} />}</span>
            </button>
          );
        })}
      </div>
      {owner.jailCards.length > 0 && (
        <label className="trade-jail">
          <Ticket size={16} /> Jail Passes
          <input
            className="input"
            type="number"
            min={0}
            max={owner.jailCards.length}
            value={side.jailCards}
            onChange={(e) => onChange({ ...side, jailCards: Math.max(0, Math.min(owner.jailCards.length, parseInt(e.target.value || '0', 10))) })}
          />
        </label>
      )}
    </div>
  );
}

export function TradeSheet({ meId }: { meId: string }) {
  const latest = useGame((s) => s.latest);
  const withId = useGame((s) => s.tradeWith);
  const draft = useGame((s) => s.tradeDraft);
  const [give, setGive] = useState<TradeSide>(draft?.give ?? EMPTY);
  const [take, setTake] = useState<TradeSide>(draft?.take ?? EMPTY);
  const [busy, setBusy] = useState(false);
  if (!latest) return null;
  const opponents = latest.players.filter((p) => p.id !== meId && !p.bankrupt);
  const partner = (withId ? getPlayer(latest, withId) : null) ?? opponents[0] ?? null;
  const outgoing = latest.trades.filter((t) => t.fromId === meId);
  const empty = give.cash + take.cash + give.tiles.length + take.tiles.length + give.jailCards + take.jailCards === 0;

  const send = async () => {
    if (!partner) return;
    setBusy(true);
    const ok = await act({ type: 'proposeTrade', toId: partner.id, give, take });
    setBusy(false);
    if (ok) {
      useGame.getState().closeSheet();
    }
  };

  return (
    <motion.div className="sheet panel" initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 30 }} transition={{ type: 'spring', stiffness: 300, damping: 30 }}>
      <div className="sheet-head">
        <ArrowLeftRight />
        <h2>Make a deal</h2>
        <div className="grow" />
        <button className="btn btn-ghost icon-btn" onClick={() => useGame.getState().closeSheet()} aria-label="Close">
          <X />
        </button>
      </div>
      <div className="partner-row">
        {opponents.map((p) => (
          <button
            key={p.id}
            className={`partner ${p.id === partner?.id ? 'on' : ''}`}
            style={{ ['--pc' as string]: p.color }}
            onClick={() => {
              useGame.setState({ tradeWith: p.id });
              setTake(EMPTY);
            }}
          >
            <TokenImg token={p.token} color={p.color} size={30} /> {p.name}
          </button>
        ))}
      </div>
      {partner ? (
        <>
          <div className="trade-grid">
            <SideEditor state={latest} ownerId={meId} side={give} onChange={setGive} title="You give" />
            <div className="trade-swap">
              <ArrowLeftRight />
            </div>
            <SideEditor state={latest} ownerId={partner.id} side={take} onChange={setTake} title="You get" />
          </div>
          <div className="sheet-foot">
            <span className="dim">Offers expire if not answered in time. Mortgaged properties cost 10% interest to receive.</span>
            <button className="btn btn-primary btn-lg" disabled={empty || busy} onClick={() => void send()}>
              <Send /> Send offer
            </button>
          </div>
        </>
      ) : (
        <p className="dim sheet-empty">Pick a player to trade with.</p>
      )}
      {outgoing.length > 0 && (
        <div className="outgoing">
          <div className="eyebrow">Your pending offers</div>
          {outgoing.map((t) => (
            <div key={t.id} className="outgoing-row card">
              <span className="grow">
                To <b>{getPlayer(latest, t.toId)?.name}</b> — {summarize(latest, t.give)} for {summarize(latest, t.take)}
              </span>
              <button className="btn btn-sm" onClick={() => void act({ type: 'cancelTrade', tradeId: t.id })}>
                Cancel
              </button>
            </div>
          ))}
        </div>
      )}
    </motion.div>
  );
}

export function summarize(state: GameState, side: TradeSide): string {
  const parts: string[] = [];
  if (side.cash) parts.push(money(side.cash));
  for (const t of side.tiles) parts.push(TILES[t].name);
  if (side.jailCards) parts.push(`${side.jailCards} Jail Pass${side.jailCards > 1 ? 'es' : ''}`);
  return parts.length ? parts.join(', ') : 'nothing';
}

function SideList({ state, side }: { state: GameState; side: TradeSide }) {
  return (
    <div className="offer-list">
      {side.cash > 0 && <span className="offer-item num">{money(side.cash)}</span>}
      {side.tiles.map((t) => (
        <span key={t} className="offer-item" style={{ ['--accent' as string]: tileAccent(t) }}>
          <i className="offer-dot" />
          {TILES[t].name}
          {state.tiles[t].mortgaged && <span className="badge badge-coral">M</span>}
        </span>
      ))}
      {side.jailCards > 0 && (
        <span className="offer-item">
          <Ticket size={14} /> ×{side.jailCards}
        </span>
      )}
      {side.cash === 0 && side.tiles.length === 0 && side.jailCards === 0 && <span className="dim">Nothing</span>}
    </div>
  );
}

export function IncomingTrades({ meId }: { meId: string }) {
  const latest = useGame((s) => s.latest);
  useNow(500);
  const incoming = useMemo(() => latest?.trades.filter((t) => t.toId === meId) ?? [], [latest, meId]);
  if (!latest || incoming.length === 0) return null;
  const t: TradeOffer = incoming[0];
  const from = getPlayer(latest, t.fromId)!;
  const left = Math.max(0, t.expiresAt - serverNow());
  const districtsDone = t.give.tiles
    .map((i) => TILES[i].district)
    .filter((d): d is NonNullable<typeof d> => !!d)
    .filter((d) => DISTRICTS[d].tiles.every((i) => t.give.tiles.includes(i) || latest.tiles[i].owner === meId));
  return (
    <motion.div className="incoming panel" key={t.id} initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 40 }}>
      <div className="incoming-head">
        <TokenImg token={from.token} color={from.color} size={40} />
        <div className="grow">
          <div className="eyebrow">Trade offer · {Math.ceil(left / 1000)}s</div>
          <b>{from.name}</b> wants to deal
        </div>
        {incoming.length > 1 && <span className="badge badge-pink">+{incoming.length - 1}</span>}
      </div>
      <div className="incoming-grid">
        <div>
          <div className="eyebrow">You get</div>
          <SideList state={latest} side={t.give} />
        </div>
        <div>
          <div className="eyebrow">You give</div>
          <SideList state={latest} side={t.take} />
        </div>
      </div>
      {districtsDone.length > 0 && <div className="incoming-hint">This completes your {districtsDone.map((d) => DISTRICTS[d].name).join(' & ')} district!</div>}
      <div className="incoming-actions">
        <button className="btn btn-primary grow" onClick={() => void act({ type: 'acceptTrade', tradeId: t.id })}>
          <Check /> Accept
        </button>
        <button
          className="btn"
          onClick={() => {
            void act({ type: 'declineTrade', tradeId: t.id });
            useGame.getState().openTrade(t.fromId, { give: t.take, take: t.give });
          }}
        >
          <Repeat2 /> Counter
        </button>
        <button className="btn btn-ghost" onClick={() => void act({ type: 'declineTrade', tradeId: t.id })}>
          Decline
        </button>
      </div>
    </motion.div>
  );
}
