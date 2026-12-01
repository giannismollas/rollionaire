import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Dices, Gavel, Hammer, Handshake, Lock, Ticket, ArrowRight, Skull, Wallet, Sticker, ShoppingCart } from 'lucide-react';
import { JAIL_FINE, TILES } from '@shared/board';
import { useCatalog } from '../../lib/catalog';
import { actorId, getPlayer, liquidationValue } from '@shared/rules';
import type { GameState } from '@shared/types';
import { act, sendEmote } from '../../lib/actions';
import { useGame, serverNow } from '../../store/game';
import { useSession } from '../../store/session';
import { PropertyCard } from './PropertyCard';
import { Ring, useHotkey, useNow } from '../components';
import { money } from '../../lib/format';
import { sfx } from '../../lib/audio';

function useDeadline(state: GameState | null) {
  useNow(200);
  if (!state?.deadline) return null;
  const total = Math.max(1, state.deadline - state.busyUntil);
  const left = Math.max(0, state.deadline - serverNow());
  return { left, frac: Math.min(1, left / total) };
}

export function TurnBanner({ meId }: { meId: string }) {
  const latest = useGame((s) => s.latest);
  const view = useGame((s) => s.view);
  const animating = useGame((s) => s.animating);
  const dl = useDeadline(latest);
  if (!latest || !view || latest.phase === 'gameOver') return null;
  // while events are still animating, describe what is on screen (view); afterwards, the live state
  const cur = (animating ? view : latest).players[(animating ? view : latest).turnIndex];
  const actor = actorId(latest);
  const mine = cur.id === meId;
  let text = '';
  if (animating) text = mine ? 'Your move…' : `${cur.name} is playing…`;
  else if (latest.phase === 'auction') text = 'Auction in progress';
  else if (latest.phase === 'debt' && actor) {
    const d = getPlayer(latest, actor);
    text = actor === meId ? 'You need to raise cash!' : `${d?.name} is raising cash…`;
  } else if (mine) text = latest.phase === 'preRoll' ? 'Your turn — roll the dice!' : latest.phase === 'buyDecision' ? 'Buy it or auction it?' : latest.rollAgain ? 'Doubles! Roll again' : 'Manage, trade or end your turn';
  else text = `${cur.name} ${latest.phase === 'preRoll' ? 'is about to roll' : latest.phase === 'buyDecision' ? 'is deciding…' : 'is playing…'}`;
  return (
    <motion.div className={`turn-banner ${mine ? 'mine' : ''}`} style={{ ['--pc' as string]: cur.color }} layout>
      <span className="turn-dot" />
      <span className="turn-text">{text}</span>
      <span className="turn-round dim">
        Round {view.round}
        {latest.settings.maxRounds ? `/${latest.settings.maxRounds}` : ''}
      </span>
      {dl && latest.phase !== 'auction' && (
        <span className={`turn-timer num ${dl.left < 6000 ? 'urgent' : ''}`}>{Math.ceil(dl.left / 1000)}s</span>
      )}
      {latest.settings.chillPot && latest.pot > 0 && <span className="chip pot-chip">Pot {money(latest.pot)}</span>}
    </motion.div>
  );
}

function BuyPrompt({ state, meId }: { state: GameState; meId: string }) {
  const tile = state.pendingTile!;
  const me = getPlayer(state, meId)!;
  const price = TILES[tile].price ?? 0;
  const [busy, setBusy] = useState(false);
  const run = async (type: 'buy' | 'decline') => {
    setBusy(true);
    await act({ type });
    setBusy(false);
  };
  useHotkey('b', () => me.cash >= price && !busy && void run('buy'));
  useHotkey('a', () => !busy && void run('decline'));
  return (
    <motion.div className="center-card" initial={{ opacity: 0, y: 30, scale: 0.94 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 20, scale: 0.96 }}>
      <PropertyCard index={tile} state={state} meId={meId} />
      <div className="center-actions">
        <button className="btn btn-primary btn-lg grow" disabled={busy || me.cash < price} onClick={() => void run('buy')}>
          <ShoppingCart /> Buy {money(price)} <span className="kbd">B</span>
        </button>
        <button className="btn btn-lg" disabled={busy} onClick={() => void run('decline')}>
          <Gavel /> {state.settings.auctions ? 'Auction' : 'Skip'} <span className="kbd">A</span>
        </button>
      </div>
      {me.cash < price && <p className="center-note">Not enough cash — mortgage something from “My properties” first, or auction it.</p>}
    </motion.div>
  );
}

function DebtPanel({ state, meId }: { state: GameState; meId: string }) {
  const debt = state.debts[0];
  const me = getPlayer(state, meId)!;
  const creditor = debt.creditorId ? getPlayer(state, debt.creditorId) : null;
  const [confirm, setConfirm] = useState(false);
  const raisable = liquidationValue(state, meId);
  const short = debt.amount - me.cash;
  const to = creditor ? creditor.name : 'the bank';
  // Even selling every building and mortgaging everything wouldn't cover it: the player is out.
  if (short > raisable) {
    return (
      <motion.div className="center-card debt-card" initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
        <div className="debt-head">
          <Skull />
          <div>
            <h3>
              You owe {money(debt.amount)} to {to} — and can’t pay
            </h3>
            <p className="muted">
              You have {money(me.cash)}
              {raisable > 0 ? ` and could raise only ${money(raisable)} more by selling and mortgaging everything` : ' and nothing left to sell or mortgage'}. That’s{' '}
              {money(short - raisable)} short, so you’re bankrupt: everything you own goes to {to}.
            </p>
          </div>
        </div>
        <div className="center-actions">
          <button className="btn btn-danger btn-lg grow" onClick={() => void act({ type: 'bankrupt' })}>
            <Skull /> Declare bankruptcy
          </button>
        </div>
      </motion.div>
    );
  }
  return (
    <motion.div className="center-card debt-card" initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
      <div className="debt-head">
        <Wallet />
        <div>
          <h3>
            You owe {money(debt.amount)} to {to}
          </h3>
          <p className="muted">
            {short > 0
              ? `You have ${money(me.cash)}. Raise ${money(short)} more by selling houses or mortgaging properties (up to ${money(raisable)} available), then pay.`
              : `You have ${money(me.cash)} — enough to pay now.`}
          </p>
        </div>
      </div>
      <div className="center-actions">
        <button className="btn btn-primary btn-lg grow" disabled={me.cash < debt.amount} onClick={() => void act({ type: 'payDebt' })}>
          Pay {money(debt.amount)}
        </button>
        <button className="btn btn-lg" onClick={() => useGame.setState({ sheet: 'manage' })}>
          <Hammer /> My properties
        </button>
      </div>
      {confirm ? (
        <div className="center-actions">
          <span className="grow muted">Everything you own goes to {creditor ? creditor.name : 'the bank'}. Sure?</span>
          <button className="btn btn-danger" onClick={() => void act({ type: 'bankrupt' })}>
            <Skull /> Yes, I’m out
          </button>
          <button className="btn" onClick={() => setConfirm(false)}>
            Keep playing
          </button>
        </div>
      ) : (
        <button className="btn btn-ghost btn-sm" onClick={() => setConfirm(true)}>
          Declare bankruptcy…
        </button>
      )}
    </motion.div>
  );
}

function AuctionPanel({ state, meId }: { state: GameState; meId: string }) {
  const a = state.auction!;
  useNow(100);
  const me = getPlayer(state, meId);
  const leader = a.bidderId ? getPlayer(state, a.bidderId) : null;
  const left = Math.max(0, a.endsAt - serverNow());
  const inIt = !!me && a.participants.includes(meId) && !a.passed.includes(meId);
  const leading = a.bidderId === meId;
  const [custom, setCustom] = useState('');
  const bid = (amount: number) => {
    sfx('click');
    void act({ type: 'bid', amount });
  };
  const steps = [10, 50, 100];
  return (
    <motion.div className="center-card auction-card" initial={{ opacity: 0, y: 30, scale: 0.95 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 20 }}>
      <div className="auction-top">
        <span className="badge badge-sun">
          <Gavel size={12} /> Auction
        </span>
        <span className="auction-time num">{(left / 1000).toFixed(1)}s</span>
      </div>
      <PropertyCard index={a.tile} state={state} meId={meId} compact />
      <div className="auction-bid">
        <span className="dim">Highest bid</span>
        <motion.span key={a.bid} className="auction-amount num" initial={{ scale: 1.25, color: '#C6FF3D' }} animate={{ scale: 1, color: '#F6F4FF' }}>
          {money(a.bid)}
        </motion.span>
        <span className="auction-leader" style={{ color: leader?.color }}>
          {leader ? (leader.id === meId ? 'You lead!' : leader.name) : 'No bids yet'}
        </span>
      </div>
      <div className="auction-bar">
        <span style={{ transform: `scaleX(${Math.min(1, left / 8000)})` }} />
      </div>
      {inIt ? (
        <>
          <div className="center-actions">
            {steps.map((s) => (
              <button key={s} className="btn btn-primary grow" disabled={leading || a.bid + s > (me?.cash ?? 0)} onClick={() => bid(a.bid + s)}>
                +${s}
              </button>
            ))}
            <button className="btn" disabled={leading} onClick={() => void act({ type: 'passAuction' })}>
              Pass
            </button>
          </div>
          <form
            className="center-actions"
            onSubmit={(e) => {
              e.preventDefault();
              const v = parseInt(custom, 10);
              if (v > a.bid) bid(v);
              setCustom('');
            }}
          >
            <input className="input" inputMode="numeric" placeholder={`Custom bid (> ${a.bid})`} value={custom} onChange={(e) => setCustom(e.target.value.replace(/\D/g, '').slice(0, 6))} />
            <button className="btn btn-cyan" type="submit" disabled={leading || !custom}>
              Bid
            </button>
          </form>
          <p className="center-note">You have {money(me?.cash ?? 0)}</p>
        </>
      ) : (
        <p className="center-note">{a.passed.includes(meId) ? 'You passed on this one.' : 'Watching the auction…'}</p>
      )}
    </motion.div>
  );
}

export function CenterPrompts({ meId }: { meId: string }) {
  const latest = useGame((s) => s.latest);
  const animating = useGame((s) => s.animating);
  if (!latest || latest.phase === 'gameOver') return null;
  const cur = latest.players[latest.turnIndex];
  let node: React.ReactNode = null;
  if (latest.phase === 'auction' && latest.auction) node = <AuctionPanel key="auction" state={latest} meId={meId} />;
  else if (!animating && latest.phase === 'buyDecision' && cur.id === meId && latest.pendingTile !== null) node = <BuyPrompt key={`buy-${latest.pendingTile}`} state={latest} meId={meId} />;
  else if (!animating && latest.phase === 'debt' && latest.debts[0]?.debtorId === meId) node = <DebtPanel key="debt" state={latest} meId={meId} />;
  return <AnimatePresence mode="wait">{node && <div className="center-zone">{node}</div>}</AnimatePresence>;
}

function EmotePicker({ onClose }: { onClose(): void }) {
  const inv = useSession((s) => s.user?.inventory ?? []);
  const items = useCatalog((s) => s.items);
  const emotes = items.filter((i) => i.category === 'emote' && (i.free || inv.includes(i.id)));
  return (
    <motion.div className="emote-picker panel" initial={{ opacity: 0, y: 10, scale: 0.95 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 6 }}>
      {emotes.map((e) => (
        <button
          key={e.id}
          className="emote-btn"
          title={e.name}
          onClick={() => {
            sendEmote(e.id);
            onClose();
          }}
        >
          {e.imageUrl ? <img src={e.imageUrl} alt={e.name} /> : e.glyph}
        </button>
      ))}
    </motion.div>
  );
}

export function ActionDock({ meId }: { meId: string }) {
  const latest = useGame((s) => s.latest);
  const animating = useGame((s) => s.animating);
  const [busy, setBusy] = useState(false);
  const [emotes, setEmotes] = useState(false);
  const dl = useDeadline(latest);

  useEffect(() => setBusy(false), [latest?.seq]);

  const me = latest ? getPlayer(latest, meId) : undefined;
  const cur = latest?.players[latest.turnIndex];
  const myTurn = !!latest && cur?.id === meId && !me?.bankrupt;
  const phase = latest?.phase;
  const ready = myTurn && !animating && !busy;

  const run = async (a: Parameters<typeof act>[0]) => {
    setBusy(true);
    sfx('click');
    const ok = await act(a);
    if (!ok) setBusy(false);
  };

  const canRoll = ready && (phase === 'preRoll' || (phase === 'postRoll' && !!latest?.rollAgain));
  const canEnd = ready && phase === 'postRoll' && !latest?.rollAgain;
  // Space is the one turn key: roll when you can roll, end the turn when that's the next step.
  // Auto-repeat is ignored so holding it down can't roll and then end the turn in one press.
  useHotkey(
    'Space',
    () => {
      if (canRoll) void run({ type: 'roll' });
      else if (canEnd) void run({ type: 'endTurn' });
    },
    canRoll || canEnd,
    { repeat: false },
  );

  if (!latest || !me || phase === 'gameOver') return null;

  const primary = (() => {
    if (!myTurn || me.bankrupt) return null;
    if (phase === 'preRoll' && me.inJail) {
      return (
        <>
          <button className="btn btn-primary btn-xl" disabled={!ready} onClick={() => void run({ type: 'roll' })}>
            <Dices /> Roll for doubles
          </button>
          <button className="btn btn-gold btn-lg" disabled={!ready || me.cash < JAIL_FINE} onClick={() => void run({ type: 'payJail' })}>
            <Lock /> Pay {money(JAIL_FINE)}
          </button>
          {me.jailCards.length > 0 && (
            <button className="btn btn-violet btn-lg" disabled={!ready} onClick={() => void run({ type: 'useJailCard' })}>
              <Ticket /> Use Jail Pass
            </button>
          )}
        </>
      );
    }
    if (canRoll || (phase === 'preRoll' && animating)) {
      return (
        <button className={`btn btn-primary btn-xl roll-btn ${ready ? 'pulse' : ''}`} disabled={!canRoll} onClick={() => void run({ type: 'roll' })}>
          <Dices /> {phase === 'postRoll' ? 'Roll again' : 'Roll dice'} <span className="kbd">Space</span>
        </button>
      );
    }
    if (phase === 'postRoll') {
      return (
        <button className="btn btn-cyan btn-xl" disabled={!canEnd} onClick={() => void run({ type: 'endTurn' })}>
          End turn <ArrowRight /> <span className="kbd">Space</span>
        </button>
      );
    }
    return null;
  })();

  return (
    <div className="dock">
      {myTurn && dl && phase !== 'auction' && (
        <Ring progress={dl.frac} size={52} color={dl.left < 6000 ? 'var(--coral)' : 'var(--lime)'}>
          <span className="num">{Math.ceil(dl.left / 1000)}</span>
        </Ring>
      )}
      <AnimatePresence mode="popLayout">
        {primary && (
          <motion.div key={`${phase}-${me.inJail}-${latest.rollAgain}`} className="dock-primary" initial={{ opacity: 0, y: 16, scale: 0.95 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 10, scale: 0.96 }}>
            {primary}
          </motion.div>
        )}
      </AnimatePresence>
      <div className="dock-secondary">
        <button className="btn btn-lg" onClick={() => useGame.setState({ sheet: 'manage', inspect: null })} disabled={me.bankrupt}>
          <Hammer /> <span className="hide-sm">My properties</span>
        </button>
        <button className="btn btn-lg" onClick={() => useGame.getState().openTrade(null)} disabled={me.bankrupt}>
          <Handshake /> <span className="hide-sm">Trade</span>
        </button>
        <div className="emote-wrap">
          <button className="btn btn-lg icon-btn" onClick={() => setEmotes((v) => !v)} aria-label="Emotes">
            <Sticker />
          </button>
          <AnimatePresence>{emotes && <EmotePicker onClose={() => setEmotes(false)} />}</AnimatePresence>
        </div>
      </div>
    </div>
  );
}
