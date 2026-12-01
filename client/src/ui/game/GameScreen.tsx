import { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { LogOut, RotateCcw, RotateCw, Scan, Settings, Volume2, VolumeX } from 'lucide-react';
import { useGame } from '../../store/game';
import { useSession } from '../../store/session';
import { useUI } from '../../store/ui';
import { getStage } from '../../three/Stage';
import { PlayerPanel } from './PlayerPanel';
import { ActionDock, CenterPrompts, TurnBanner } from './ActionDock';
import { CardReveal, GameOver, HoverInfo, Inspector, LogPanel, ManageSheet } from './Panels';
import { IncomingTrades, TradeSheet } from './TradeSheet';
import { useHotkey } from '../components';

export function GameScreen() {
  const meId = useSession((s) => s.user?.id ?? '');
  const view = useGame((s) => s.view);
  const sheet = useGame((s) => s.sheet);
  const settings = useUI((s) => s.settings);

  useEffect(() => {
    const stage = getStage();
    if (!stage) return;
    stage.onClickTile = (i) => useGame.setState({ inspect: i, sheet: null });
    stage.onHoverTile = (i) => useGame.setState({ hover: i });
    return () => {
      stage.onClickTile = null;
      stage.onHoverTile = null;
    };
  }, []);

  useHotkey('Escape', () => {
    const g = useGame.getState();
    if (g.sheet) g.closeSheet();
    else if (g.inspect !== null) useGame.setState({ inspect: null });
  });
  useHotkey('q', () => getStage()?.rotateView(-1));
  useHotkey('e', () => getStage()?.rotateView(1));

  const muted = settings.master === 0;

  return (
    <motion.div className="screen game-screen" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      {!view ? (
        <div className="game-loading">
          <div className="spinner" />
          <span>Dealing the cards…</span>
        </div>
      ) : (
        <div className="hud">
          <div className="hud-left interactive">
            <PlayerPanel state={view} meId={meId} />
          </div>
          <div className="hud-top">
            <TurnBanner meId={meId} />
            <HoverInfo />
          </div>
          <div className="hud-tools interactive">
            <button className="btn icon-btn" onClick={() => getStage()?.rotateView(-1)} title="Rotate left (Q)">
              <RotateCcw />
            </button>
            <button className="btn icon-btn" onClick={() => getStage()?.resetView()} title="Recenter">
              <Scan />
            </button>
            <button className="btn icon-btn" onClick={() => getStage()?.rotateView(1)} title="Rotate right (E)">
              <RotateCw />
            </button>
            <button
              className="btn icon-btn"
              onClick={() => useUI.getState().updateSettings({ master: muted ? 0.8 : 0 })}
              title={muted ? 'Unmute' : 'Mute'}
            >
              {muted ? <VolumeX /> : <Volume2 />}
            </button>
            <button className="btn icon-btn" onClick={() => useUI.getState().openModal({ kind: 'settings' })} title="Settings">
              <Settings />
            </button>
            <button className="btn icon-btn btn-danger-soft" onClick={() => useUI.getState().openModal({ kind: 'confirmLeave' })} title="Leave game">
              <LogOut />
            </button>
          </div>
          <div className="hud-right interactive">
            <LogPanel />
          </div>
          <div className="interactive">
            <CenterPrompts meId={meId} />
          </div>
          <div className="hud-bottom interactive">
            <ActionDock meId={meId} />
          </div>
          <div className="hud-inspector interactive">
            <Inspector meId={meId} />
          </div>
          <div className="hud-incoming interactive">
            <AnimatePresence>
              <IncomingTrades meId={meId} />
            </AnimatePresence>
          </div>
          <div className="interactive">
            <AnimatePresence>
              {sheet === 'manage' && <ManageSheet key="manage" meId={meId} />}
              {sheet === 'trade' && <TradeSheet key="trade" meId={meId} />}
            </AnimatePresence>
          </div>
          <CardReveal />
          <div className="interactive">
            <GameOver meId={meId} />
          </div>
        </div>
      )}
    </motion.div>
  );
}
