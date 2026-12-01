import { CableCar, Rocket, Ship, Sun, TrainFront, Wifi, Hammer, Landmark, Lock, LockOpen, Minus } from 'lucide-react';
import type { ReactNode } from 'react';
import { DISTRICTS, HOTEL_LEVEL, TILES, TRANSIT_RENTS, UTILITY_MULTIPLIERS, houseCost, mortgageValue, unmortgageCost } from '@shared/board';
import { canBuild, canManage, canMortgage, canSell, canUnmortgage, countOwnedOfKind, ownsDistrict } from '@shared/rules';
import type { GameState } from '@shared/types';
import { act } from '../../lib/actions';
import { money } from '../../lib/format';

const ICON: Record<string, ReactNode> = {
  metro: <TrainFront />,
  ferry: <Ship />,
  tram: <CableCar />,
  hyperloop: <Rocket />,
  solar: <Sun />,
  wifi: <Wifi />,
};

export function tileAccent(index: number): string {
  const t = TILES[index];
  if (t.district) return DISTRICTS[t.district].color;
  if (t.kind === 'transit') return '#3A3560';
  if (t.kind === 'utility') return '#FFB020';
  return '#8B5CFF';
}

export function PropertyCard({ index, state, meId, actions = false, compact = false }: { index: number; state: GameState; meId?: string; actions?: boolean; compact?: boolean }) {
  const t = TILES[index];
  const ts = state.tiles[index];
  const owner = ts.owner ? state.players.find((p) => p.id === ts.owner) : null;
  const accent = tileAccent(index);
  const isProp = t.kind === 'property';
  const fullSet = isProp && owner ? ownsDistrict(state, owner.id, t.district!) : false;
  const level = ts.houses;

  const rentRows: { label: string; value: string; on: boolean }[] = [];
  if (isProp) {
    const r = t.rents!;
    rentRows.push({ label: 'Rent', value: money(r[0]), on: !!owner && level === 0 && !fullSet });
    if (state.settings.doubleRentOnSet) rentRows.push({ label: 'Full district', value: money(r[0] * 2), on: !!owner && level === 0 && fullSet });
    for (let h = 1; h <= 4; h++) rentRows.push({ label: `${h} house${h > 1 ? 's' : ''}`, value: money(r[h]), on: level === h });
    rentRows.push({ label: 'Hotel', value: money(r[5]), on: level === HOTEL_LEVEL });
  } else if (t.kind === 'transit') {
    const n = owner ? countOwnedOfKind(state, owner.id, 'transit') : 0;
    TRANSIT_RENTS.forEach((v, i) => rentRows.push({ label: `${i + 1} transit line${i ? 's' : ''}`, value: money(v), on: n === i + 1 }));
  } else if (t.kind === 'utility') {
    const n = owner ? countOwnedOfKind(state, owner.id, 'utility') : 0;
    UTILITY_MULTIPLIERS.forEach((v, i) => rentRows.push({ label: `${i + 1} utilit${i ? 'ies' : 'y'}`, value: `${v}× dice`, on: n === i + 1 }));
  }

  const mine = !!meId && owner?.id === meId;
  const windows = meId ? canManage(state, meId) : { improve: false, liquidate: false };
  const why = {
    build: mine ? (windows.improve ? canBuild(state, meId!, index) : 'Build on your turn') : null,
    sell: mine ? (windows.liquidate ? canSell(state, meId!, index) : 'Sell on your turn') : null,
    mortgage: mine ? (windows.liquidate ? canMortgage(state, meId!, index) : 'Mortgage on your turn') : null,
    unmortgage: mine ? (windows.improve ? canUnmortgage(state, meId!, index) : 'Unmortgage on your turn') : null,
  };

  return (
    <div className={`deed ${compact ? 'deed-compact' : ''}`} style={{ ['--accent' as string]: accent }}>
      <div className="deed-head">
        <span className="deed-kicker">{t.district ? `${DISTRICTS[t.district].name} district` : t.kind === 'transit' ? 'Transit line' : t.kind === 'utility' ? 'Utility' : t.kind}</span>
        <span className="deed-title">
          {ICON[t.icon ?? ''] && <span className="deed-icon">{ICON[t.icon ?? '']}</span>}
          {t.name}
        </span>
        {ts.mortgaged && <span className="deed-stamp">Mortgaged</span>}
      </div>
      <div className="deed-body">
        <div className="deed-owner">
          {owner ? (
            <>
              <span className="dot" style={{ background: owner.color }} />
              <span>
                Owned by <b>{owner.id === meId ? 'you' : owner.name}</b>
              </span>
              {fullSet && <span className="badge badge-lime">Full set</span>}
            </>
          ) : (
            <>
              <span className="dim">For sale</span>
              <span className="grow" />
              <b className="num">{money(t.price ?? 0)}</b>
            </>
          )}
        </div>
        {!compact && (
          <div className="deed-rents">
            {rentRows.map((r) => (
              <div key={r.label} className={`deed-rent ${r.on ? 'on' : ''}`}>
                <span>{r.label}</span>
                <span className="num">{r.value}</span>
              </div>
            ))}
          </div>
        )}
        <div className="deed-foot dim">
          {isProp && <span>House {money(houseCost(index))}</span>}
          <span>Mortgage {money(mortgageValue(index))}</span>
        </div>
        {actions && mine && (
          <div className="deed-actions">
            {isProp && (
              <>
                <button className="btn btn-sm btn-primary" disabled={!!why.build} title={why.build ?? ''} onClick={() => void act({ type: 'build', tile: index })}>
                  <Hammer /> {level === 4 ? 'Hotel' : 'House'} {money(houseCost(index))}
                </button>
                <button className="btn btn-sm" disabled={!!why.sell} title={why.sell ?? ''} onClick={() => void act({ type: 'sell', tile: index })}>
                  <Minus /> Sell +{money(Math.floor(houseCost(index) / 2))}
                </button>
              </>
            )}
            {ts.mortgaged ? (
              <button className="btn btn-sm btn-cyan" disabled={!!why.unmortgage} title={why.unmortgage ?? ''} onClick={() => void act({ type: 'unmortgage', tile: index })}>
                <LockOpen /> Unmortgage {money(unmortgageCost(index))}
              </button>
            ) : (
              <button className="btn btn-sm" disabled={!!why.mortgage} title={why.mortgage ?? ''} onClick={() => void act({ type: 'mortgage', tile: index })}>
                <Lock /> Mortgage +{money(mortgageValue(index))}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function SimpleTileCard({ index }: { index: number }) {
  const t = TILES[index];
  const text: Record<string, string> = {
    start: 'Collect $200 salary every time you pass or land here.',
    jail: 'Just visiting — unless you were busted. Roll doubles, pay $50 or use a Jail Pass to get out.',
    chill: 'Free parking. Relax! With the Chill Zone jackpot rule, collect the pot of taxes and fees here.',
    gotojail: 'Go directly to Jail. Do not pass START, do not collect $200.',
    jackpot: 'Draw a Jackpot card — mostly money, sometimes trouble.',
    twist: 'Draw a Twist card — expect to be sent somewhere unexpected.',
    tax: `Pay ${money(t.tax ?? 0)} to the bank.`,
  };
  return (
    <div className="deed" style={{ ['--accent' as string]: tileAccent(index) }}>
      <div className="deed-head">
        <span className="deed-kicker">{t.kind === 'tax' ? 'Tax' : 'Special tile'}</span>
        <span className="deed-title">
          {t.kind === 'tax' && (
            <span className="deed-icon">
              <Landmark />
            </span>
          )}
          {t.name}
        </span>
      </div>
      <div className="deed-body">
        <p className="muted">{text[t.kind] ?? ''}</p>
      </div>
    </div>
  );
}
