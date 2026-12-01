import { create } from 'zustand';
import type { Quality } from '../three/Stage';

export type Screen = 'boot' | 'auth' | 'home' | 'lobbies' | 'shop' | 'locker' | 'leaderboard' | 'profile' | 'room' | 'game';

export type Modal =
  | { kind: 'settings' }
  | { kind: 'friends' }
  | { kind: 'invite' }
  | { kind: 'create' }
  | { kind: 'join' }
  | { kind: 'upgrade' }
  | { kind: 'item'; itemId: string }
  | { kind: 'rules' }
  | { kind: 'confirmLeave' }
  | { kind: 'checkout'; paymentId: string; packId: string }
  | { kind: 'report'; targetId: string; targetName: string }
  | { kind: 'forgot' }
  | { kind: 'reset'; token: string }
  | { kind: 'account' }
  | null;

export interface ToastItem {
  id: number;
  kind: 'info' | 'error' | 'success';
  text: string;
  action?: { label: string; run: () => void };
  ttl: number;
}

export interface Settings {
  quality: Quality;
  master: number;
  sfx: number;
  music: number;
  musicOn: boolean;
  followCam: boolean;
}

const SETTINGS_KEY = 'rollionaire.settings';

function detectQuality(): Quality {
  const mobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
  if (mobile) return 'low';
  return (navigator.hardwareConcurrency ?? 4) >= 6 ? 'high' : 'medium';
}

function loadSettings(): Settings {
  const defaults: Settings = { quality: detectQuality(), master: 0.8, sfx: 0.9, music: 0.35, musicOn: true, followCam: true };
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    return raw ? { ...defaults, ...(JSON.parse(raw) as Partial<Settings>) } : defaults;
  } catch {
    return defaults;
  }
}

interface UIState {
  screen: Screen;
  modal: Modal;
  toasts: ToastItem[];
  settings: Settings;
  pendingJoin: string | null;
  setScreen(s: Screen): void;
  openModal(m: Modal): void;
  closeModal(): void;
  toast(kind: ToastItem['kind'], text: string, action?: ToastItem['action'], ttl?: number): void;
  dismissToast(id: number): void;
  updateSettings(patch: Partial<Settings>): void;
  setPendingJoin(code: string | null): void;
}

let toastSeq = 0;

export const useUI = create<UIState>((set, get) => ({
  screen: 'boot',
  modal: null,
  toasts: [],
  settings: loadSettings(),
  pendingJoin: null,
  setScreen: (screen) => set({ screen }),
  openModal: (modal) => set({ modal }),
  closeModal: () => set({ modal: null }),
  toast: (kind, text, action, ttl = action ? 9000 : 3800) => {
    const id = ++toastSeq;
    set({ toasts: [...get().toasts.slice(-3), { id, kind, text, action, ttl }] });
    window.setTimeout(() => get().dismissToast(id), ttl);
  },
  dismissToast: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),
  updateSettings: (patch) => {
    const settings = { ...get().settings, ...patch };
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      /* ignore */
    }
    set({ settings });
  },
  setPendingJoin: (pendingJoin) => set({ pendingJoin }),
}));

export const toast = (kind: ToastItem['kind'], text: string, action?: ToastItem['action']) => useUI.getState().toast(kind, text, action);
