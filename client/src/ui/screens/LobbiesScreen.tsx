import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { Lock, Plus, RefreshCw, Users } from 'lucide-react';
import type { RoomSummary } from '@shared/protocol';
import { joinRoom, listRooms } from '../../lib/actions';
import { useUI } from '../../store/ui';
import { money } from '../../lib/format';
import { PageHeader, ScreenShell, TopBar } from './shared';

export function LobbiesScreen() {
  const [rooms, setRooms] = useState<RoomSummary[] | null>(null);
  const [spin, setSpin] = useState(false);

  const refresh = async () => {
    setSpin(true);
    setRooms(await listRooms());
    window.setTimeout(() => setSpin(false), 400);
  };

  useEffect(() => {
    void refresh();
    const id = window.setInterval(() => void listRooms().then(setRooms), 4000);
    return () => window.clearInterval(id);
  }, []);

  return (
    <ScreenShell>
      <TopBar />
      <div className="page interactive">
        <motion.div className="page-panel panel" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
          <PageHeader title="Open tables">
            <button className={`btn icon-btn ${spin ? 'spinning' : ''}`} onClick={() => void refresh()} aria-label="Refresh">
              <RefreshCw />
            </button>
            <button className="btn btn-primary" onClick={() => useUI.getState().openModal({ kind: 'create' })}>
              <Plus /> New table
            </button>
          </PageHeader>
          <div className="page-scroll scroll">
            {rooms === null ? (
              <div className="empty">
                <div className="spinner" />
              </div>
            ) : rooms.length === 0 ? (
              <div className="empty big-empty">
                <Users size={42} />
                <h3>No open tables right now</h3>
                <p className="muted">Start one and invite your friends — or hop into a game against bots.</p>
                <button className="btn btn-primary btn-lg" onClick={() => useUI.getState().openModal({ kind: 'create' })}>
                  <Plus /> Create a table
                </button>
              </div>
            ) : (
              <div className="room-list">
                {rooms.map((r) => (
                  <div key={r.code} className="room-row card">
                    <div className="room-row-main">
                      <div className="room-row-title">
                        {r.name}
                        {r.status !== 'lobby' && <span className="badge badge-sun">In game</span>}
                      </div>
                      <div className="room-row-meta dim">
                        Host {r.hostName} · Start {money(r.startingCash)} · {r.maxRounds ? `${r.maxRounds} rounds` : 'Classic length'} · <span className="mono">{r.code}</span>
                      </div>
                    </div>
                    <div className="seat-pips" aria-label={`${r.players} of ${r.maxPlayers} players`}>
                      {Array.from({ length: r.maxPlayers }, (_, i) => (
                        <span key={i} className={i < r.players ? 'on' : ''} />
                      ))}
                    </div>
                    <button className="btn btn-cyan" disabled={r.status !== 'lobby'} onClick={() => void joinRoom(r.code)}>
                      {r.status === 'lobby' ? 'Join' : <Lock />}
                    </button>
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
