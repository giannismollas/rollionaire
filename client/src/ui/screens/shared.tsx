import type { ReactNode } from 'react';
import { motion } from 'motion/react';
import { ArrowLeft, Gift, Settings, Users } from 'lucide-react';
import { useSession } from '../../store/session';
import { useFriends, useRoom } from '../../store/room';
import { useUI, type Screen } from '../../store/ui';
import { Avatar, Gems, Logo, useNow } from '../components';
import { sfx } from '../../lib/audio';
import { duration } from '../../lib/format';

export function ScreenShell({ children, scrim = true, className = '' }: { children: ReactNode; scrim?: boolean; className?: string }) {
  return (
    <motion.div
      className={`screen ${className}`}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.25 }}
    >
      {scrim && <div className="menu-scrim" />}
      {children}
    </motion.div>
  );
}

export function go(screen: Screen) {
  sfx('click');
  useUI.getState().setScreen(screen);
}

export function TopBar() {
  const user = useSession((s) => s.user);
  const incoming = useFriends((s) => s.data.incoming.length);
  const roomCode = useRoom((s) => (s.room?.status === 'lobby' ? s.room.code : null));
  const now = useNow(1000);
  if (!user) return null;
  const dailyReady = now >= user.dailyReadyAt;

  const claim = async () => {
    const amount = await useSession.getState().claimDaily();
    if (amount) {
      sfx('buy');
      useUI.getState().toast('success', `Daily reward claimed: +${amount} gems!`);
    }
  };

  return (
    <header className="topbar interactive">
      <button className="logo-btn" onClick={() => go(roomCode ? 'room' : 'home')} aria-label="Home">
        <Logo size="sm" />
      </button>
      <div className="row topbar-right">
        {roomCode && (
          <button className="btn btn-primary btn-sm" onClick={() => go('room')}>
            <ArrowLeft /> Back to table {roomCode}
          </button>
        )}
        {dailyReady ? (
          <button className="btn btn-gold btn-sm daily-btn" onClick={claim}>
            <Gift /> Daily reward
          </button>
        ) : (
          <span className="chip dim hide-sm" title="Next daily reward">
            <Gift /> {duration(user.dailyReadyAt - now)}
          </span>
        )}
        <button className="chip chip-btn" onClick={() => go('shop')} title="Shop">
          <Gems amount={user.gems} />
        </button>
        <button className="btn icon-btn" onClick={() => useUI.getState().openModal({ kind: 'friends' })} aria-label="Friends">
          <Users />
          {incoming > 0 && <span className="notif-dot">{incoming}</span>}
        </button>
        <button className="btn icon-btn" onClick={() => useUI.getState().openModal({ kind: 'settings' })} aria-label="Settings">
          <Settings />
        </button>
        <button className="profile-chip" onClick={() => go('profile')}>
          <Avatar name={user.username} color={user.avatarColor} token={user.equipped.token} size="sm" />
          <span className="profile-chip-name hide-sm">{user.username}</span>
          <span className="level-pill">{user.level}</span>
        </button>
      </div>
    </header>
  );
}

export function PageHeader({ title, back = 'home', children }: { title: ReactNode; back?: Screen; children?: ReactNode }) {
  const inRoom = useRoom((s) => s.room?.status === 'lobby');
  return (
    <div className="page-head">
      <button className="btn icon-btn" onClick={() => go(inRoom && back === 'home' ? 'room' : back)} aria-label="Back">
        <ArrowLeft />
      </button>
      <h1 className="page-title">{title}</h1>
      <div className="grow" />
      {children}
    </div>
  );
}
