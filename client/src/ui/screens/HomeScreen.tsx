import { useState } from 'react';
import { motion } from 'motion/react';
import { Bot, ChevronRight, Dices, Globe, Plus, ShoppingBag, Shirt, Trophy, UserRound, BookOpen } from 'lucide-react';
import { useSession } from '../../store/session';
import { useUI } from '../../store/ui';
import { joinRoom, playBots, quickPlay, tableCodeFrom } from '../../lib/actions';
import { PlayerId } from '../components';
import { ScreenShell, TopBar, go } from './shared';
import { sfx } from '../../lib/audio';

const stagger = {
  hidden: {},
  show: { transition: { staggerChildren: 0.06, delayChildren: 0.05 } },
};
const item = {
  hidden: { opacity: 0, y: 18 },
  show: { opacity: 1, y: 0, transition: { type: 'spring' as const, stiffness: 260, damping: 24 } },
};

export function HomeScreen() {
  const user = useSession((s) => s.user);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const run = async (key: string, fn: () => Promise<boolean>) => {
    sfx('click');
    setBusy(key);
    await fn();
    setBusy(null);
  };

  if (!user) return null;
  const hour = new Date().getHours();
  const greet = hour < 5 ? 'Late-night rolls' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  return (
    <ScreenShell>
      <TopBar />
      <div className="menu-body">
        <motion.div className="menu-col interactive" variants={stagger} initial="hidden" animate="show">
          <motion.div variants={item} className="eyebrow">
            {greet}, {user.username}
          </motion.div>
          <motion.h1 variants={item} className="hero-title">
            Ready to become a <span className="accent">Rollionaire?</span>
          </motion.h1>

          <motion.div variants={item} className="id-strip">
            <span className="id-strip-label">Your player ID</span>
            <PlayerId id={user.publicId} />
            <span className="id-strip-hint">Share it so friends can invite you</span>
          </motion.div>

          <motion.button variants={item} className="play-card play-primary" disabled={!!busy} onClick={() => run('quick', quickPlay)}>
            <span className="play-icon">
              <Dices />
            </span>
            <span className="play-text">
              <span className="play-title">Quick Play</span>
              <span className="play-sub">Jump into an open table with other players</span>
            </span>
            <ChevronRight className="play-chev" />
          </motion.button>

          <motion.div variants={item} className="play-row">
            <button className="play-card play-violet" disabled={!!busy} onClick={() => run('bots', playBots)}>
              <span className="play-icon">
                <Bot />
              </span>
              <span className="play-text">
                <span className="play-title">Play vs Bots</span>
                <span className="play-sub">Pick your miniature, take on 3 bots</span>
              </span>
            </button>
            <button className="play-card play-glass" disabled={!!busy} onClick={() => useUI.getState().openModal({ kind: 'create' })}>
              <span className="play-icon">
                <Plus />
              </span>
              <span className="play-text">
                <span className="play-title">Create Table</span>
                <span className="play-sub">Private game with friends</span>
              </span>
            </button>
          </motion.div>

          <motion.form
            variants={item}
            className="join-row panel"
            onSubmit={(e) => {
              e.preventDefault();
              if (code.length === 5) void run('join', () => joinRoom(code));
            }}
          >
            <span className="join-label">Have a code?</span>
            <input
              className="input input-code"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5))}
              onPaste={(e) => {
                // A whole invite link pasted in: keep just its table code.
                const fromLink = tableCodeFrom(e.clipboardData.getData('text'));
                if (fromLink) {
                  e.preventDefault();
                  setCode(fromLink);
                }
              }}
              placeholder="ABCDE"
              aria-label="Table code or invite link"
            />
            <button className="btn btn-cyan" type="submit" disabled={code.length !== 5 || !!busy}>
              Join
            </button>
          </motion.form>

          <motion.div variants={item} className="nav-grid">
            <button className="nav-tile" onClick={() => go('lobbies')}>
              <Globe />
              <span>Tables</span>
            </button>
            <button className="nav-tile nav-tile-hot" onClick={() => go('shop')}>
              <ShoppingBag />
              <span>Shop</span>
              <span className="badge badge-pink nav-badge">New</span>
            </button>
            <button className="nav-tile" onClick={() => go('locker')}>
              <Shirt />
              <span>Locker</span>
            </button>
            <button className="nav-tile" onClick={() => go('leaderboard')}>
              <Trophy />
              <span>Ranks</span>
            </button>
            <button className="nav-tile" onClick={() => go('profile')}>
              <UserRound />
              <span>Profile</span>
            </button>
            <button className="nav-tile" onClick={() => useUI.getState().openModal({ kind: 'rules' })}>
              <BookOpen />
              <span>Rules</span>
            </button>
          </motion.div>
        </motion.div>
      </div>
    </ScreenShell>
  );
}
