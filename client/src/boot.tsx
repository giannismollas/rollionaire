// The game: 3D stage + React UI. Loaded by main.tsx for every path except /admin.
import './styles/screens.css';
import './styles/game.css';
import './styles/cosmetics.css';
import { createRoot } from 'react-dom/client';
import { createStage } from './three/Stage';
import { useUI } from './store/ui';
import { App } from './ui/App';

const quality = useUI.getState().settings.quality;
const stage = createStage(document.getElementById('stage')!, quality);
stage.setQuality(quality);

if (import.meta.env.DEV && new URLSearchParams(location.search).has('sandbox')) {
  void import('./sandbox').then((m) => m.runSandbox(stage));
} else {
  createRoot(document.getElementById('root')!).render(<App />);
}
