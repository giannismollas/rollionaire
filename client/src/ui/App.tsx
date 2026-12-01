import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import { Ban, Megaphone, X } from 'lucide-react';
import { api, setBannedHandler } from '../lib/api';
import { useCatalog } from '../lib/catalog';
import { resumeReturnedPayment } from '../lib/payments';
import { useSession } from '../store/session';
import { useRoom } from '../store/room';
import { useUI } from '../store/ui';
import { getStage } from '../three/Stage';
import { audio } from '../lib/audio';
import { colorHex, PLAYER_COLORS } from '@shared/brand';
import { Toasts } from './components';
import { AuthScreen } from './screens/AuthScreen';
import { HomeScreen } from './screens/HomeScreen';
import { LobbiesScreen } from './screens/LobbiesScreen';
import { ShopScreen } from './screens/ShopScreen';
import { LeaderboardScreen } from './screens/LeaderboardScreen';
import { ProfileScreen } from './screens/ProfileScreen';
import { RoomScreen } from './screens/RoomScreen';
import { GameScreen } from './game/GameScreen';
import { ModalHost } from './modals/ModalHost';
import { BootScreen } from './screens/BootScreen';

const DEMO_TOKENS = ['token_rocket', 'token_donut', 'token_crown', 'token_ghost'];

export function App() {
  const screen = useUI((s) => s.screen);
  const modal = useUI((s) => s.modal);
  const settings = useUI((s) => s.settings);
  const status = useSession((s) => s.status);
  const user = useSession((s) => s.user);
  const room = useRoom((s) => s.room);

  // boot: invite links, email links, session restore
  useEffect(() => {
    setBannedHandler((message) => useSession.getState().setBanned(message));
    void useCatalog.getState().load();
    const m = location.pathname.match(/^\/r\/([A-Za-z0-9]{4,8})/);
    if (m) useUI.getState().setPendingJoin(m[1].toUpperCase());
    const params = new URLSearchParams(location.search);
    const reset = params.get('reset');
    const verify = params.get('verify');
    if (reset || verify || params.has('payment')) history.replaceState(null, '', location.pathname);
    if (reset) useUI.getState().openModal({ kind: 'reset', token: reset });
    if (verify) {
      api('/auth/verify', { body: { token: verify }, token: null })
        .then(() => useUI.getState().toast('success', 'Email confirmed — thanks!'))
        .catch((e) => useUI.getState().toast('error', (e as Error).message));
    }
    const payment = params.get('payment');
    if (payment) pendingPayment = { id: payment, canceled: params.has('canceled') };
    void useSession.getState().init();
    const unlock = () => audio.unlock();
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  // route after auth state changes
  useEffect(() => {
    const ui = useUI.getState();
    if (status === 'anon') ui.setScreen('auth');
    else if (status === 'authed' && (ui.screen === 'auth' || ui.screen === 'boot')) ui.setScreen('home');
    if (status === 'authed' && pendingPayment) {
      const p = pendingPayment;
      pendingPayment = null;
      void resumeReturnedPayment(p.id, p.canceled);
    }
  }, [status]);

  // admins edited the catalog: re-apply the board theme in case its colors changed
  const catalogVersion = useCatalog((s) => s.version);
  useEffect(() => {
    if (catalogVersion) void getStage()?.setTheme(useSession.getState().user?.equipped.board ?? 'board_daydream', true);
  }, [catalogVersion]);

  // settings → engine (each concern only when it actually changes)
  useEffect(() => {
    getStage()?.setQuality(settings.quality);
  }, [settings.quality]);
  useEffect(() => {
    const stage = getStage();
    if (stage) stage.followCamera = settings.followCam;
  }, [settings.followCam]);
  useEffect(() => {
    audio.setVolumes({ master: settings.master, sfx: settings.sfx, music: settings.music });
  }, [settings.master, settings.sfx, settings.music]);
  useEffect(() => {
    audio.setMusic(settings.musicOn);
  }, [settings.musicOn]);

  // board theme follows the player's equipped cosmetic
  const theme = user?.equipped.board ?? 'board_daydream';
  useEffect(() => {
    void getStage()?.setTheme(theme);
  }, [theme]);

  // what the 3D stage shows behind each screen
  const lobbyKey = useMemo(
    () => (room && room.status === 'lobby' ? room.seats.map((s) => `${s.id}:${s.color}:${s.token}`).join('|') : ''),
    [room],
  );
  useEffect(() => {
    const stage = getStage();
    if (!stage) return;
    if (screen === 'game') {
      stage.setMode('game');
      return;
    }
    stage.setMode('menu');
    stage.board.clearAll(); // no leftover ownership/buildings from a finished game
    if (screen === 'room' && room) {
      stage.showLobbyTokens(room.seats.map((s) => ({ id: s.id, color: colorHex(s.color), token: s.token })));
    } else if (screen !== 'boot') {
      stage.startAttract(DEMO_TOKENS.map((token, i) => ({ id: `demo-${i}`, token, color: PLAYER_COLORS[i].hex })));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, lobbyKey]);

  return (
    <>
      <AnimatePresence mode="wait">
        {screen === 'boot' && <BootScreen key="boot" />}
        {screen === 'auth' && <AuthScreen key="auth" />}
        {screen === 'home' && <HomeScreen key="home" />}
        {screen === 'lobbies' && <LobbiesScreen key="lobbies" />}
        {(screen === 'shop' || screen === 'locker') && <ShopScreen key="shop" mode={screen} />}
        {screen === 'leaderboard' && <LeaderboardScreen key="lb" />}
        {screen === 'profile' && <ProfileScreen key="profile" />}
        {screen === 'room' && <RoomScreen key="room" />}
        {screen === 'game' && <GameScreen key="game" />}
      </AnimatePresence>
      <AnimatePresence>{modal && <ModalHost key={modal.kind} />}</AnimatePresence>
      <SiteBanner />
      <BannedOverlay />
      <Toasts />
    </>
  );
}

let pendingPayment: { id: string; canceled: boolean } | null = null;

/** Admin announcements and maintenance notices. */
function SiteBanner() {
  const announcement = useCatalog((s) => s.announcement);
  const maintenance = useCatalog((s) => s.maintenance);
  const [hidden, setHidden] = useState<string | null>(null);
  const text = maintenance.active ? maintenance.message || 'Maintenance in progress' : announcement?.active ? announcement.text : '';
  if (!text || hidden === text) return null;
  const level = maintenance.active ? 'warning' : (announcement?.level ?? 'info');
  return (
    <div className={`site-banner site-banner-${level}`} role="status">
      <Megaphone size={16} />
      <span className="grow">{text}</span>
      <button className="btn btn-ghost icon-btn btn-sm" onClick={() => setHidden(text)} aria-label="Dismiss">
        <X />
      </button>
    </div>
  );
}

function BannedOverlay() {
  const message = useSession((s) => s.bannedMessage);
  if (!message) return null;
  return (
    <div className="overlay banned-overlay">
      <div className="modal">
        <div className="modal-head">
          <Ban className="modal-ico banned-ico" />
          <h2>Account suspended</h2>
        </div>
        <div className="modal-body col">
          <p className="muted">{message}</p>
          <p className="dim">If you think this is a mistake, contact support with your username.</p>
          <button className="btn" onClick={() => useSession.getState().setBanned(null)}>
            OK
          </button>
        </div>
      </div>
    </div>
  );
}
