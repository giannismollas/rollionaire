// The admin panel: its own entry (client/admin.html) and its own build (vite.admin.config.ts), so
// nothing about it ships in the public game bundle. In production the server only hands these files
// to a browser that has unlocked the panel with the access code.
import '@fontsource-variable/unbounded';
import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import '../styles/base.css';
import '../styles/ui.css';
import '../styles/cosmetics.css';
import './admin.css';
import { createRoot } from 'react-dom/client';
import { AdminApp } from './AdminApp';

document.documentElement.classList.add('admin-mode');

createRoot(document.getElementById('root')!).render(<AdminApp />);
