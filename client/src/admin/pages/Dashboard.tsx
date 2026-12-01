import { useState } from 'react';
import type { AdminOverview } from '@shared/admin';
import { CATEGORY_INFO, type ItemCategory } from '@shared/cosmetics';
import { BarList, ChartCard } from '../charts';
import { Card, PageHead, SegmentedTabs, StatTile, Tag, ago, compact, fmtInt, isAdmin, money, navigate, useData } from '../core';

export function Dashboard() {
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const { data, loading } = useData<AdminOverview>(`/overview?days=${days}`, [days], 30_000);
  const admin = isAdmin();
  if (!data) return <div className="a-loading"><span className="spinner" /></div>;
  const k = data.kpis;
  const cur = data.currency;
  const series = (key: 'dau' | 'signups' | 'games' | 'revenueCents' | 'gemsSpent') => data.series.map((d) => ({ label: d.day, value: d[key] }));

  return (
    <div className="a-page">
      <PageHead title="Dashboard" sub="Live snapshot of players, games and the economy" />

      <div className="a-hero-row">
        <div className="a-hero">
          <span className="a-stat-label">Players online now</span>
          <span className="a-hero-value">{fmtInt(k.onlineNow)}</span>
          <span className="a-stat-sub">
            {fmtInt(k.liveGames)} live {k.liveGames === 1 ? 'game' : 'games'} · {fmtInt(k.liveRooms)} open {k.liveRooms === 1 ? 'table' : 'tables'}
          </span>
        </div>
        <div className="a-kpis">
          <StatTile label="Active today" value={compact(k.dau)} sub={`${compact(k.mau)} in the last 30 days`} />
          <StatTile label="New players today" value={compact(k.newToday)} sub={`${compact(k.new7d)} this week`} onClick={() => navigate('players')} />
          <StatTile label="Games today" value={compact(k.gamesToday)} sub={`${compact(k.games7d)} this week`} onClick={() => navigate('matches')} />
          <StatTile
            label="Open reports"
            value={fmtInt(k.openReports)}
            sub={k.openReports ? <Tag kind="warn">Needs review</Tag> : 'All clear'}
            onClick={() => navigate('reports')}
          />
          {admin && <StatTile label="Revenue today" value={money(k.revenueTodayCents, cur)} sub={`${money(k.revenue30dCents, cur, true)} last 30 days`} onClick={() => navigate('payments')} />}
          <StatTile label="Active bans" value={fmtInt(k.activeBans)} onClick={() => navigate('moderation')} />
        </div>
      </div>

      <div className="a-kpis a-kpis-wide">
        <StatTile label="Total players" value={compact(k.players)} sub={`${compact(k.registered)} registered · ${compact(k.guests)} guests`} />
        {admin && <StatTile label="Revenue (all time)" value={money(k.revenueAllCents, cur, true)} sub={`${fmtInt(k.payingUsers)} paying players`} />}
        {admin && <StatTile label="Avg. revenue per payer" value={money(k.arppuCents, cur)} />}
        <StatTile label="Gems in circulation" value={compact(k.gemsInCirculation)} />
        <StatTile label="Gems earned (30 days)" value={compact(k.gemsEarned30d)} sub="Matches, daily rewards, sign-ups" />
        <StatTile label="Gems spent (30 days)" value={compact(k.gemsSpent30d)} sub="Shop purchases" />
      </div>

      <div className="a-filter-row">
        <span className="a-filter-label">Range</span>
        <SegmentedTabs
          value={String(days) as '7' | '30' | '90'}
          onChange={(v) => setDays(Number(v) as 7 | 30 | 90)}
          options={[
            { value: '7', label: 'Last 7 days' },
            { value: '30', label: 'Last 30 days' },
            { value: '90', label: 'Last 90 days' },
          ]}
        />
      </div>

      <div className="a-grid-2">
        <ChartCard title="Daily active players" kind="line" data={series('dau')} format={fmtInt} sub="Players who signed in each day (UTC)" loading={loading} />
        <ChartCard title="New players" kind="column" data={series('signups')} format={fmtInt} loading={loading} />
        <ChartCard title="Games finished" kind="column" data={series('games')} format={fmtInt} loading={loading} />
        {admin ? (
          <ChartCard
            title="Revenue"
            kind="column"
            data={series('revenueCents')}
            format={(c) => money(c, cur)}
            axis={(c) => (c >= 100_000 ? `$${compact(c / 100)}` : `$${Math.round(c / 100)}`)}
            loading={loading}
          />
        ) : (
          <ChartCard title="Gems spent" kind="column" data={series('gemsSpent')} format={fmtInt} loading={loading} />
        )}
      </div>

      <div className="a-grid-3">
        <Card title="Best-selling items" sub="All-time shop purchases">
          <BarList
            rows={data.topItems.map((t) => ({ key: t.itemId, label: t.name, sub: CATEGORY_INFO[t.category as ItemCategory]?.name ?? t.category, value: t.sales }))}
            format={(n) => `${fmtInt(n)} sold`}
          />
        </Card>
        <Card title="Newest players" actions={<button className="btn btn-sm" onClick={() => navigate('players')}>All players</button>}>
          <div className="a-list">
            {data.recentSignups.map((p) => (
              <button key={p.id} className="a-list-row" onClick={() => navigate('players', p.id)}>
                <span className="grow">
                  <b>{p.username}</b> {p.isGuest ? <Tag>Guest</Tag> : <Tag kind="info">Registered</Tag>}
                </span>
                <span className="dim">{ago(p.createdAt)}</span>
              </button>
            ))}
          </div>
        </Card>
        {admin ? (
          <Card title="Recent payments" actions={<button className="btn btn-sm" onClick={() => navigate('payments')}>All payments</button>}>
            <div className="a-list">
              {data.recentPayments.length === 0 && <p className="dim a-empty-line">No payments yet</p>}
              {data.recentPayments.map((p) => (
                <button key={p.id} className="a-list-row" onClick={() => navigate('players', p.userId)}>
                  <span className="grow">
                    <b>{p.username}</b> <span className="dim">· {p.packName}</span>
                  </span>
                  <PaymentTag status={p.status} />
                  <b className="tabular">{money(p.amountCents, p.currency)}</b>
                </button>
              ))}
            </div>
          </Card>
        ) : (
          <Card title="Open reports" actions={<button className="btn btn-sm" onClick={() => navigate('reports')}>Review</button>}>
            <div className="a-list">
              {data.recentReports.length === 0 && <p className="dim a-empty-line">No open reports</p>}
              {data.recentReports.map((r) => (
                <button key={r.id} className="a-list-row" onClick={() => navigate('reports', r.id)}>
                  <span className="grow">
                    <b>{r.targetName}</b> <span className="dim">· {r.reason}</span>
                  </span>
                  <span className="dim">{ago(r.createdAt)}</span>
                </button>
              ))}
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}

export function PaymentTag({ status }: { status: string }) {
  const kind = status === 'paid' ? 'good' : status === 'refunded' ? 'bad' : status === 'pending' ? 'warn' : 'muted';
  return <Tag kind={kind}>{status.charAt(0).toUpperCase() + status.slice(1)}</Tag>;
}
