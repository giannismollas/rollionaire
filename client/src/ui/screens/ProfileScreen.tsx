import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { LogOut, ShieldCheck } from 'lucide-react';
import { PLAYER_COLORS } from '@shared/brand';
import { xpForLevel } from '@shared/cosmetics';
import type { PublicProfile } from '@shared/protocol';
import { api } from '../../lib/api';
import { useSession } from '../../store/session';
import { useUI } from '../../store/ui';
import { Avatar, Gems, PlayerId } from '../components';
import { PageHeader, ScreenShell, TopBar } from './shared';
import { TitleBadge, titleOf } from '../cosmetics';
import { money, ordinal, timeAgo } from '../../lib/format';

export function ProfileScreen() {
  const user = useSession((s) => s.user);
  const [profile, setProfile] = useState<PublicProfile | null>(null);

  useEffect(() => {
    if (!user) return;
    api<{ profile: PublicProfile }>(`/profile/${encodeURIComponent(user.username)}`)
      .then((r) => setProfile(r.profile))
      .catch(() => {});
  }, [user?.username, user?.stats.games]);

  if (!user) return null;
  const cur = xpForLevel(user.level);
  const next = xpForLevel(user.level + 1);
  const pct = Math.round(((user.xp - cur) / (next - cur)) * 100);
  const winRate = user.stats.games ? Math.round((user.stats.wins / user.stats.games) * 100) : 0;

  return (
    <ScreenShell>
      <TopBar />
      <div className="page interactive">
        <motion.div className="page-panel panel page-narrow" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
          <PageHeader title="Profile">
            <button className="btn" onClick={() => useUI.getState().openModal({ kind: 'account' })}>
              <ShieldCheck /> Account & security
            </button>
            <button className="btn btn-ghost" onClick={() => void useSession.getState().logout()}>
              <LogOut /> Sign out
            </button>
          </PageHeader>
          <div className="page-scroll scroll">
            <div className="profile-hero">
              <Avatar name={user.username} color={user.avatarColor} token={user.equipped.token} size="lg" />
              <div className="grow">
                <div className="row">
                  <h2>{user.username}</h2>
                  {user.isGuest ? <span className="badge badge-sun">Guest</span> : <span className="badge badge-lime"><ShieldCheck size={12} /> Registered</span>}
                  {user.role !== 'player' && <span className="badge badge-pink">{user.role}</span>}
                  <PlayerId id={user.publicId} size="sm" />
                </div>
                <TitleBadge def={titleOf(user.equipped.title)} />
                <div className="xp-row">
                  <span className="level-pill">Lv {user.level}</span>
                  <div className="xp-bar">
                    <span style={{ width: `${pct}%` }} />
                  </div>
                  <span className="dim mono">
                    {user.xp - cur}/{next - cur} XP
                  </span>
                </div>
              </div>
            </div>

            {user.isGuest && (
              <div className="upgrade-card card">
                <div className="grow">
                  <h3>Save your progress</h3>
                  <p className="muted">You are playing as a guest. Create an account to keep your gems, items, stats and player ID on any device.</p>
                </div>
                <button className="btn btn-primary" onClick={() => useUI.getState().openModal({ kind: 'upgrade' })}>
                  Create account
                </button>
              </div>
            )}

            <div className="stat-grid">
              <div className="stat card">
                <span className="stat-val num">{user.stats.games}</span>
                <span className="dim">Games</span>
              </div>
              <div className="stat card">
                <span className="stat-val num">{user.stats.wins}</span>
                <span className="dim">Wins</span>
              </div>
              <div className="stat card">
                <span className="stat-val num">{winRate}%</span>
                <span className="dim">Win rate</span>
              </div>
              <div className="stat card">
                <span className="stat-val">
                  <Gems amount={user.gems} size={20} />
                </span>
                <span className="dim">Gems</span>
              </div>
            </div>

            <h3 className="section-title">Avatar color</h3>
            <div className="color-picker">
              {PLAYER_COLORS.map((c) => (
                <button
                  key={c.id}
                  className={`color-swatch ${user.avatarColor === c.id ? 'on' : ''}`}
                  style={{ background: c.hex }}
                  aria-label={c.name}
                  onClick={() => void useSession.getState().setAvatarColor(c.id)}
                />
              ))}
            </div>

            <h3 className="section-title">Recent games</h3>
            {!profile || profile.recent.length === 0 ? (
              <p className="dim">No games yet — your match history will show up here.</p>
            ) : (
              <div className="match-list">
                {profile.recent.map((m) => (
                  <div key={m.id} className={`match-row card ${m.place === 1 ? 'won' : ''}`}>
                    <span className="match-place num">{ordinal(m.place)}</span>
                    <span className="grow">
                      <b>{m.place === 1 ? 'Victory' : `${ordinal(m.place)} of ${m.players}`}</b>
                      <span className="dim"> · winner {m.winnerName ?? '—'}</span>
                    </span>
                    <span className="hide-sm dim">{money(m.netWorth)} net worth</span>
                    {m.gems > 0 && <Gems amount={m.gems} size={14} />}
                    <span className="dim">{timeAgo(m.endedAt)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </motion.div>
      </div>
    </ScreenShell>
  );
}
