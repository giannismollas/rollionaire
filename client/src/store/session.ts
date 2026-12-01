import { create } from 'zustand';
import type { EquipSlot } from '@shared/cosmetics';
import type { UserPublic } from '@shared/protocol';
import { api, ApiError, loadToken, saveToken } from '../lib/api';
import { connectSocket, disconnectSocket } from '../lib/socket';
import { toast } from './ui';

interface SessionState {
  status: 'loading' | 'anon' | 'authed';
  user: UserPublic | null;
  token: string | null;
  bannedMessage: string | null;
  init(): Promise<void>;
  guest(): Promise<void>;
  login(username: string, password: string): Promise<void>;
  register(username: string, password: string, email?: string): Promise<void>;
  upgrade(username: string, password: string, email?: string): Promise<void>;
  logout(): Promise<void>;
  logoutEverywhere(): Promise<void>;
  setUser(u: UserPublic): void;
  setBanned(message: string | null): void;
  claimDaily(): Promise<number | null>;
  buy(itemId: string): Promise<boolean>;
  equip(itemId: string): Promise<boolean>;
  unequip(slot: EquipSlot): Promise<boolean>;
  setAvatarColor(color: string): Promise<void>;
  changePassword(current: string, next: string): Promise<void>;
  setEmail(email: string): Promise<string>;
}

export const useSession = create<SessionState>((set) => {
  const signedIn = (token: string, user: UserPublic) => {
    saveToken(token);
    set({ token, user, status: 'authed', bannedMessage: null });
    connectSocket(token);
  };

  const guarded = async (fn: () => Promise<void>): Promise<boolean> => {
    try {
      await fn();
      return true;
    } catch (e) {
      toast('error', (e as Error).message);
      return false;
    }
  };

  return {
    status: 'loading',
    user: null,
    token: null,
    bannedMessage: null,

    async init() {
      const token = loadToken();
      if (!token) {
        set({ status: 'anon' });
        return;
      }
      // Only a definite "no" signs you out. If the server is briefly unreachable (a restart, a bad
      // connection), keep retrying instead of showing the sign-in screen, where tapping "Play as
      // guest" would replace a guest's saved session and lose their progress.
      for (let attempt = 0; ; attempt++) {
        try {
          const { user } = await api<{ user: UserPublic }>('/me', { token });
          signedIn(token, user);
          return;
        } catch (e) {
          if (e instanceof ApiError && (e.status === 401 || e.banned)) {
            saveToken(null);
            set({ status: 'anon' });
            return;
          }
          if (attempt >= 5) {
            set({ status: 'anon' });
            toast('error', `Can’t reach the game server right now (${(e as Error).message}). Reload to try again.`);
            return;
          }
          await new Promise((resolve) => setTimeout(resolve, Math.min(8000, 1000 * 2 ** attempt)));
        }
      }
    },

    async guest() {
      const { token, user } = await api<{ token: string; user: UserPublic }>('/auth/guest', { method: 'POST', token: null });
      signedIn(token, user);
    },

    async login(username, password) {
      const { token, user } = await api<{ token: string; user: UserPublic }>('/auth/login', { body: { username, password }, token: null });
      signedIn(token, user);
    },

    async register(username, password, email) {
      const { token, user } = await api<{ token: string; user: UserPublic }>('/auth/register', { body: { username, password, email }, token: null });
      signedIn(token, user);
    },

    async upgrade(username, password, email) {
      const { user } = await api<{ user: UserPublic }>('/auth/upgrade', { body: { username, password, email } });
      set({ user });
    },

    async logout() {
      try {
        await api('/auth/logout', { method: 'POST' });
      } catch {
        /* ignore */
      }
      disconnectSocket();
      saveToken(null);
      set({ token: null, user: null, status: 'anon' });
    },

    async logoutEverywhere() {
      try {
        await api('/me/logout-all', { method: 'POST' });
      } catch {
        /* ignore */
      }
      disconnectSocket();
      saveToken(null);
      set({ token: null, user: null, status: 'anon' });
      toast('success', 'Signed out on every device');
    },

    setUser(user) {
      set({ user });
    },

    setBanned(message) {
      if (message) {
        disconnectSocket();
        saveToken(null);
        set({ bannedMessage: message, token: null, user: null, status: 'anon' });
      } else set({ bannedMessage: null });
    },

    async claimDaily() {
      try {
        const r = await api<{ user: UserPublic; amount: number }>('/me/daily', { method: 'POST' });
        set({ user: r.user });
        return r.amount;
      } catch (e) {
        toast('error', (e as Error).message);
        return null;
      }
    },

    buy: (itemId) =>
      guarded(async () => {
        const r = await api<{ user: UserPublic }>('/shop/buy', { body: { itemId } });
        set({ user: r.user });
      }),

    equip: (itemId) =>
      guarded(async () => {
        const r = await api<{ user: UserPublic }>('/shop/equip', { body: { itemId } });
        set({ user: r.user });
      }),

    unequip: (slot) =>
      guarded(async () => {
        const r = await api<{ user: UserPublic }>('/shop/unequip', { body: { slot } });
        set({ user: r.user });
      }),

    async setAvatarColor(avatarColor) {
      const r = await api<{ user: UserPublic }>('/me', { method: 'PATCH', body: { avatarColor } });
      set({ user: r.user });
    },

    async changePassword(current, next) {
      await api('/me/password', { body: { current, next } });
    },

    async setEmail(email) {
      const r = await api<{ user: UserPublic; message: string }>('/me/email', { body: { email } });
      set({ user: r.user });
      return r.message;
    },
  };
});

