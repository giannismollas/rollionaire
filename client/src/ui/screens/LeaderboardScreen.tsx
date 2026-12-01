import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { Crown, Trophy } from 'lucide-react';
import type { LeaderboardEntry } from '@shared/protocol';
import { api } from '../../lib/api';
import { useSession } from '../../store/session';
import { Avatar } from '../components';
import { PageHeader, ScreenShell, TopBar } from './shared';

export function LeaderboardScreen() {
  const [rows, setRows] = useState<LeaderboardEntry[] | null>(null);
  const me = useSession((s) => s.user?.id);

  useEffect(() => {
    api<{ entries: LeaderboardEntry[] }>('/leaderboard')
      .then((r) => setRows(r.entries))
      .catch(() => setRows([]));
  }, []);

  return (
    <ScreenShell>
      <TopBar />
      <div className="page interactive">
        <motion.div className="page-panel panel page-narrow" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
          <PageHeader title="Leaderboard">
            <span className="chip">
              <Trophy /> All time
            </span>
          </PageHeader>
          <div className="page-scroll scroll">
            {rows === null ? (
              <div className="empty">
                <div className="spinner" />
              </div>
            ) : rows.length === 0 ? (
              <div className="empty big-empty">
                <Trophy size={42} />
                <h3>No champions yet</h3>
                <p className="muted">Finish a game to claim the top spot.</p>
              </div>
            ) : (
              <div className="lb">
                {rows.map((r) => (
                  <div key={r.id} className={`lb-row ${r.rank <= 3 ? `lb-top lb-${r.rank}` : ''} ${r.id === me ? 'lb-me' : ''}`}>
                    <span className="lb-rank">{r.rank <= 3 ? <Crown /> : r.rank}</span>
                    <Avatar name={r.username} color={r.avatarColor} token={r.token} />
                    <span className="lb-name">
                      {r.username} <span className="level-pill">{r.level}</span>
                    </span>
                    <span className="lb-stat">
                      <b className="num">{r.wins}</b>
                      <span className="dim">wins</span>
                    </span>
                    <span className="lb-stat hide-sm">
                      <b className="num">{r.games}</b>
                      <span className="dim">games</span>
                    </span>
                    <span className="lb-stat hide-sm">
                      <b className="num">{r.games ? Math.round((r.wins / r.games) * 100) : 0}%</b>
                      <span className="dim">win rate</span>
                    </span>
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
