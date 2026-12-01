import { JAIL_INDEX, TILES } from '@shared/board';
import { CARDS, DECK_INFO } from '@shared/cards';
import type { GameUpdate } from '@shared/protocol';
import { getItem } from './catalog';
import { ANIM } from '@shared/timing';
import type { CelebrationDef } from '@shared/skins';
import type { GameEvent, GameState, PayReason, PlayerState } from '@shared/types';
import { getStage } from '../three/Stage';
import { tweens } from '../three/tween';
import { useGame, type LogEntry, type LogPart } from '../store/game';
import { useSession } from '../store/session';
import { useUI } from '../store/ui';
import { sfx } from './audio';

/**
 * The director turns server updates into a show: it plays each event as an animation in the
 * 3D stage, progressively updates the "view" state the HUD renders, and writes the activity log.
 */

const queue: GameUpdate[] = [];
let running = false;
const RENT_COINS: CelebrationDef = { shape: 'coin', colors: ['#FFC531', '#FFE27A', '#F4A51C'] };
let cardKey = 0;
let emoteKey = 0;

const me = () => useSession.getState().user?.id ?? '';

export function enqueueUpdate(u: GameUpdate): void {
  useGame.setState({ latest: u.state, offset: u.serverNow - Date.now() });
  queue.push(u);
  if (!running) void pump();
}

function setView(s: GameState): void {
  useGame.setState({ view: s });
}

function clone(s: GameState): GameState {
  return structuredClone(s);
}

function player(s: GameState, id: string | null | undefined): PlayerState | undefined {
  return id ? s.players.find((p) => p.id === id) : undefined;
}

function who(s: GameState, id: string | null | undefined): LogPart {
  const p = player(s, id);
  if (!p) return { t: 'the Bank', b: true };
  return { t: p.id === me() ? 'You' : p.name, c: p.color, b: true };
}

function tileName(i: number): LogPart {
  return { t: TILES[i]?.name ?? '?', b: true };
}

const money = (n: number, c?: string): LogPart => ({ t: `$${n.toLocaleString('en-US')}`, c, b: true });

const REASON: Record<PayReason, string> = {
  rent: 'rent',
  tax: 'tax',
  fee: 'a fee',
  fine: 'the Jail fine',
  repairs: 'repairs',
  card: 'a card',
  interest: 'mortgage interest',
  debt: 'a debt',
};

type Described = Omit<LogEntry, 'id'>;

/** Activity-log line for an event (null = not worth logging). */
export function describe(e: GameEvent, s: GameState): Described | null {
  const L = (icon: LogEntry['icon'], ...parts: (LogPart | string)[]): Described => ({
    icon,
    parts: parts.filter((p) => p !== '').map((p) => (typeof p === 'string' ? { t: p } : p)),
  });
  const you = (id: string | null | undefined) => !!id && id === me();
  switch (e.t) {
    case 'start':
      return L('flag', 'The game has started — good luck!');
    case 'turn':
      return L('dice', who(s, e.playerId), you(e.playerId) ? ' are up' : ' is up', { t: `  · round ${e.round}`, c: 'var(--text-3)' });
    case 'roll':
      return L('dice', who(s, e.playerId), ' rolled ', { t: `${e.dice[0]} + ${e.dice[1]}`, b: true }, e.doubles ? { t: ' — doubles!', c: 'var(--lime)', b: true } : '');
    case 'salary':
      return L('money', who(s, e.playerId), ' collected ', money(e.amount, 'var(--lime)'), ' salary');
    case 'pay': {
      const parts: (LogPart | string)[] = [who(s, e.fromId), ' paid ', money(e.amount, 'var(--coral)')];
      if (e.toId) parts.push(' to ', who(s, e.toId));
      parts.push(` for ${REASON[e.reason]}`);
      if (e.tile !== undefined && e.reason === 'rent') parts.push(' at ', tileName(e.tile));
      return L('money', ...parts);
    }
    case 'collect':
      return L('money', who(s, e.playerId), ' collected ', money(e.amount, 'var(--lime)'), e.reason === 'pot' ? ' from the Chill Zone pot' : '');
    case 'debt': {
      const parts: (LogPart | string)[] = [who(s, e.playerId), ' owes ', money(e.amount, 'var(--coral)')];
      if (e.toId) parts.push(' to ', who(s, e.toId));
      parts.push(' and must raise cash');
      return L('money', ...parts);
    }
    case 'buy':
      return L('home', who(s, e.playerId), ' bought ', tileName(e.tile), ' for ', money(e.price));
    case 'card': {
      const card = CARDS[e.deck][e.card];
      return L('card', who(s, e.playerId), ' drew ', { t: DECK_INFO[e.deck].name, c: DECK_INFO[e.deck].color, b: true }, `: ${card.title} — ${card.text}`);
    }
    case 'jail':
      return L('jail', who(s, e.playerId), e.reason === 'doubles' ? ' rolled three doubles and went to Jail' : ' went to Jail');
    case 'jailFree': {
      const how = { doubles: ' rolled doubles and escaped Jail', fine: ' paid the fine and left Jail', card: ' used a Jail Pass', forced: ' paid the fine after three tries' }[e.how];
      return L('jail', who(s, e.playerId), how);
    }
    case 'jailStay':
      return L('jail', who(s, e.playerId), ` stays in Jail (attempt ${e.attempt}/3)`);
    case 'auctionStart':
      return L('gavel', tileName(e.tile), ' is up for auction!');
    case 'bid':
      return L('gavel', who(s, e.playerId), ' bid ', money(e.amount));
    case 'auctionEnd':
      return e.winnerId
        ? L('gavel', who(s, e.winnerId), ' won ', tileName(e.tile), ' for ', money(e.amount))
        : L('gavel', 'No bids — ', tileName(e.tile), ' stays with the bank');
    case 'build':
      return L('home', who(s, e.playerId), ' built ', e.houses === 5 ? 'a hotel' : 'a house', ' on ', tileName(e.tile));
    case 'sell':
      // selling down from a hotel leaves 4 houses
      return L('home', who(s, e.playerId), ' sold ', e.houses === 4 ? 'a hotel' : 'a house', ' on ', tileName(e.tile));
    case 'mortgage':
      return L('home', who(s, e.playerId), ' mortgaged ', tileName(e.tile));
    case 'unmortgage':
      return L('home', who(s, e.playerId), ' unmortgaged ', tileName(e.tile));
    case 'tradeProposed':
      return L('trade', who(s, e.trade.fromId), ' offered a trade to ', who(s, e.trade.toId));
    case 'tradeAccepted':
      return L('trade', who(s, e.trade.toId), ' accepted a trade with ', who(s, e.trade.fromId));
    case 'tradeDeclined':
      return L('trade', who(s, e.toId), ' declined ', who(s, e.fromId), '’s offer');
    case 'bankrupt':
      return L('skull', who(s, e.playerId), ' went bankrupt', e.creditorId ? ' — assets go to ' : '', e.creditorId ? who(s, e.creditorId) : '');
    case 'timeout':
      return L('clock', who(s, e.playerId), ' ran out of time');
    case 'gameOver':
      return L('crown', e.winnerId ? who(s, e.winnerId) : 'Nobody', you(e.winnerId) ? ' win the game!' : ' wins the game!');
    default:
      return null;
  }
}

function note(e: GameEvent, s: GameState): void {
  const d = describe(e, s);
  if (d) useGame.getState().pushLog(d);
}

async function pump(): Promise<void> {
  running = true;
  useGame.setState({ animating: true });
  try {
    while (queue.length) {
      const u = queue.shift()!;
      const stage = getStage();
      const prev = useGame.getState().view;
      if (!prev || !stage || prev.id !== u.state.id) {
        // first snapshot (join / reconnect): no animation, restore recent history
        setView(u.state);
        stage?.syncState(u.state);
        if (!prev || prev.id !== u.state.id) seedLog(u.state, u.recent ?? []);
        continue;
      }
      if (u.events.length === 0) {
        setView(u.state);
        stage.syncState(u.state);
        continue;
      }
      const fast = queue.length >= 3 || document.hidden;
      tweens.speed = fast ? 5 : 1;
      const view = clone(prev);
      // carry over flags that don't have events (connection state, trades…)
      for (const p of view.players) {
        const fresh = player(u.state, p.id);
        if (fresh) p.connected = fresh.connected;
      }
      view.trades = u.state.trades;
      for (const e of u.events) {
        try {
          await play(e, view, u.state, fast);
        } catch (err) {
          console.error('animation failed', e, err);
        }
      }
      setView(u.state);
      stage.syncState(u.state);
    }
  } finally {
    tweens.speed = 1;
    running = false;
    useGame.setState({ animating: false });
    getStage()?.follow(null);
  }
}

function seedLog(s: GameState, recent: GameEvent[]): void {
  if (useGame.getState().log.length) return;
  for (const e of recent) note(e, s);
  const cur = s.players[s.turnIndex];
  if (s.phase !== 'gameOver') {
    useGame.getState().pushLog({
      icon: 'flag',
      parts: [{ t: recent.length ? 'Reconnected. ' : 'Joined the game. ' }, who(s, cur.id), { t: cur.id === me() ? ' are up.' : ' is up.' }],
    });
  }
}

function bump(view: GameState, id: string | null | undefined, delta: number, label = true): void {
  const p = player(view, id);
  if (!p) return;
  p.cash += delta;
  const stage = getStage();
  if (label && stage && !p.bankrupt) stage.fx.money(stage.tokenPos(p.id), delta);
}

async function play(e: GameEvent, view: GameState, final: GameState, fast: boolean): Promise<void> {
  const stage = getStage()!;
  const push = () => setView(clone(view));
  const mine = (id: string | null | undefined) => !!id && id === me();

  switch (e.t) {
    case 'start':
      note(e, view);
      return;

    case 'turn': {
      view.turnIndex = view.players.findIndex((p) => p.id === e.playerId);
      view.turnNumber = e.turnNumber;
      view.round = e.round;
      view.lastRoll = null;
      view.phase = 'preRoll';
      push();
      stage.tokens.setActive(e.playerId);
      stage.follow(null);
      if (mine(e.playerId)) {
        sfx('turn');
        stage.fx.banner(stage.tokenPos(e.playerId), 'Your turn!', 'fx-you');
      }
      note(e, view);
      if (!fast) await tweens.wait(ANIM.turn * 0.6);
      return;
    }

    case 'roll': {
      const p = player(view, e.playerId);
      sfx('dice');
      stage.follow(e.playerId);
      await stage.rollDice(e.dice, e.playerId, p?.dice ?? 'dice_classic');
      view.lastRoll = e.dice;
      push();
      note(e, view);
      if (e.doubles) stage.fx.banner(stage.tokenPos(e.playerId), 'Doubles!', 'fx-doubles');
      return;
    }

    case 'move': {
      const p = player(view, e.playerId);
      if (!p) return;
      stage.follow(e.playerId);
      p.inJail = false;
      await stage.tokens.move(e.playerId, e.from, e.steps, (tile) => {
        sfx('hop');
        p.position = tile;
      });
      p.position = e.to;
      push();
      stage.board.pulse(e.to, p.color);
      return;
    }

    case 'salary':
      sfx('coin');
      bump(view, e.playerId, e.amount);
      push();
      note(e, view);
      return;

    case 'pay': {
      const rent = e.reason === 'rent' && !!e.toId;
      if (rent && !fast) {
        // Make rent unmistakable: a banner over the payer, coins landing at the owner.
        const amount = `$${e.amount.toLocaleString('en-US')}`;
        stage.fx.banner(stage.tokenPos(e.fromId), `Rent ${amount}`, 'fx-bad');
        stage.fx.celebrate(stage.tokenPos(e.toId!), RENT_COINS, 26, 0.45);
        const payer = player(view, e.fromId)?.name ?? 'Someone';
        const owner = player(view, e.toId)?.name ?? 'someone';
        const where = e.tile !== undefined ? ` for ${TILES[e.tile].name}` : '';
        if (mine(e.fromId)) useUI.getState().toast('info', `You paid ${amount} rent to ${owner}${where}`);
        else if (mine(e.toId)) useUI.getState().toast('success', `${payer} paid you ${amount} rent${where}`);
      }
      bump(view, e.fromId, -e.amount);
      bump(view, e.toId, e.amount);
      push();
      sfx(mine(e.toId) ? 'coin' : 'pay');
      note(e, view);
      if (!fast) await tweens.wait((rent ? ANIM.rent : ANIM.pay) * 0.7);
      return;
    }

    case 'collect':
      sfx('coin');
      bump(view, e.playerId, e.amount);
      if (e.reason === 'pot') view.pot = 0;
      push();
      note(e, view);
      return;

    case 'debt':
      note(e, view);
      if (mine(e.playerId)) {
        sfx('error');
        stage.fx.banner(stage.tokenPos(e.playerId), 'Short on cash!', 'fx-bad');
      }
      return;

    case 'buy': {
      const p = player(view, e.playerId);
      view.tiles[e.tile].owner = e.playerId;
      bump(view, e.playerId, -e.price);
      push();
      sfx('buy');
      stage.board.setOwner(e.tile, p?.color ?? '#fff', true);
      stage.celebrate(stage.tilePos(e.tile), p?.cosmetics?.celebration, 60, 0.55);
      note(e, view);
      if (!fast) await tweens.wait(ANIM.buy * 0.6);
      return;
    }

    case 'card':
      sfx('card');
      stage.board.liftDeck(e.deck);
      useGame.setState({ card: { deck: e.deck, card: e.card, playerId: e.playerId, key: ++cardKey } });
      note(e, view);
      await tweens.wait(fast ? 300 : ANIM.card - 250);
      useGame.setState({ card: null });
      return;

    case 'jail': {
      const p = player(view, e.playerId);
      sfx('jail');
      stage.fx.banner(stage.tokenPos(e.playerId), 'Busted!', 'fx-bad');
      await stage.tokens.jump(e.playerId, JAIL_INDEX, true);
      if (p) {
        p.position = JAIL_INDEX;
        p.inJail = true;
        p.jailTurns = 0;
      }
      push();
      note(e, view);
      return;
    }

    case 'doublesJail':
      stage.fx.banner(stage.tokenPos(e.playerId), 'Speeding!', 'fx-bad');
      return;

    case 'jailFree': {
      const p = player(view, e.playerId);
      if (p) {
        p.inJail = false;
        p.jailTurns = 0;
        if (e.how === 'card') p.jailCards = p.jailCards.slice(1);
      }
      push();
      sfx('pop');
      stage.fx.banner(stage.tokenPos(e.playerId), 'Free!', 'fx-good');
      note(e, view);
      // freed tokens hop out of the cell to "just visiting"
      if (e.how !== 'doubles' && e.how !== 'forced') await stage.tokens.jump(e.playerId, JAIL_INDEX, false, 500);
      return;
    }

    case 'jailStay': {
      const p = player(view, e.playerId);
      if (p) p.jailTurns = e.attempt;
      push();
      note(e, view);
      if (!fast) await tweens.wait(ANIM.jailStay * 0.6);
      return;
    }

    case 'auctionStart':
      sfx('gavel');
      note(e, view);
      stage.board.pulse(e.tile, '#FFC531');
      return;

    case 'bid':
      sfx('bid');
      note(e, view);
      return;

    case 'auctionPass':
      return;

    case 'auctionEnd': {
      sfx('gavel');
      if (e.winnerId) {
        const p = player(view, e.winnerId);
        view.tiles[e.tile].owner = e.winnerId;
        bump(view, e.winnerId, -e.amount);
        push();
        stage.board.setOwner(e.tile, p?.color ?? '#fff', true);
      }
      note(e, view);
      if (!fast) await tweens.wait(ANIM.auctionEnd * 0.6);
      return;
    }

    case 'build':
    case 'sell':
      view.tiles[e.tile].houses = e.houses;
      bump(view, e.playerId, e.t === 'build' ? -e.cost : e.refund);
      push();
      sfx(e.t === 'build' ? 'build' : 'sell');
      stage.board.setHouses(e.tile, e.houses, true);
      note(e, view);
      if (!fast) await tweens.wait(ANIM.build * 0.6);
      return;

    case 'mortgage':
    case 'unmortgage':
      view.tiles[e.tile].mortgaged = e.t === 'mortgage';
      bump(view, e.playerId, e.t === 'mortgage' ? e.amount : -e.amount);
      push();
      sfx(e.t === 'mortgage' ? 'sell' : 'coin');
      stage.board.setMortgaged(e.tile, e.t === 'mortgage');
      note(e, view);
      return;

    case 'tradeProposed':
      if (mine(e.trade.toId)) {
        sfx('notify');
        useUI.getState().toast('info', `${player(view, e.trade.fromId)?.name ?? 'Someone'} sent you a trade offer`);
      }
      note(e, view);
      return;

    case 'tradeAccepted': {
      const t = e.trade;
      for (const tile of t.give.tiles) view.tiles[tile].owner = t.toId;
      for (const tile of t.take.tiles) view.tiles[tile].owner = t.fromId;
      bump(view, t.fromId, t.take.cash - t.give.cash, t.take.cash - t.give.cash !== 0);
      bump(view, t.toId, t.give.cash - t.take.cash, t.give.cash - t.take.cash !== 0);
      push();
      sfx('buy');
      for (const tile of [...t.give.tiles, ...t.take.tiles]) {
        const owner = player(view, view.tiles[tile].owner);
        stage.board.setOwner(tile, owner?.color ?? null, true);
      }
      note(e, view);
      if (mine(t.fromId)) useUI.getState().toast('success', `${player(view, t.toId)?.name} accepted your trade!`);
      if (!fast) await tweens.wait(ANIM.trade * 0.6);
      return;
    }

    case 'tradeDeclined':
      note(e, view);
      if (mine(e.fromId)) useUI.getState().toast('info', `${player(view, e.toId)?.name} declined your trade`);
      return;

    case 'tradeCancelled':
      if (e.reason === 'expired' && mine(e.fromId)) useUI.getState().toast('info', 'Your trade offer expired');
      return;

    case 'bankrupt': {
      const p = player(view, e.playerId);
      sfx('bankrupt');
      stage.fx.banner(stage.tokenPos(e.playerId), 'Bankrupt!', 'fx-bad');
      await stage.tokens.eliminate(e.playerId);
      if (p) {
        p.bankrupt = true;
        p.cash = 0;
      }
      for (const t of view.tiles) {
        if (t.owner === e.playerId) {
          t.owner = e.creditorId;
          t.houses = 0;
          if (!e.creditorId) t.mortgaged = false;
        }
      }
      push();
      stage.board.sync(final, true);
      note(e, view);
      return;
    }

    case 'timeout':
      note(e, view);
      return;

    case 'gameOver': {
      const winner = player(final, e.winnerId);
      view.phase = 'gameOver';
      push();
      stage.tokens.setActive(null);
      if (winner) {
        stage.celebrate(stage.tokenPos(winner.id), winner.cosmetics?.celebration, 220, 1.2);
        void stage.tokens.cheer(winner.id);
      }
      sfx(mine(e.winnerId) ? 'win' : 'lose');
      note(e, final);
      return;
    }
  }
}

export function showEmote(playerId: string, emoteId: string): void {
  const item = getItem(emoteId);
  const glyph = item?.glyph ?? '✨';
  const stage = getStage();
  if (stage) stage.fx.emote(stage.tokenPos(playerId), glyph, item?.imageUrl);
  const key = ++emoteKey;
  useGame.setState({ emotes: [...useGame.getState().emotes.slice(-6), { playerId, glyph, imageUrl: item?.imageUrl ?? null, key }] });
  window.setTimeout(() => useGame.setState({ emotes: useGame.getState().emotes.filter((e) => e.key !== key) }), 2600);
  sfx('pop');
}
