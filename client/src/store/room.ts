import { create } from 'zustand';
import type { ChatMessage, FriendsPayload, RoomState } from '@shared/protocol';
import { api } from '../lib/api';

interface RoomStore {
  room: RoomState | null;
  chat: ChatMessage[];
  unread: number;
  setRoom(room: RoomState | null): void;
  addChat(msg: ChatMessage): void;
  markRead(): void;
}

export const useRoom = create<RoomStore>((set, get) => ({
  room: null,
  chat: [],
  unread: 0,
  setRoom(room) {
    const prev = get().room;
    if (!room) {
      set({ room: null, chat: [], unread: 0 });
      return;
    }
    // Full chat history comes with room snapshots; keep it when the code is unchanged.
    const chat = prev?.code === room.code && get().chat.length > room.chat.length ? get().chat : room.chat;
    set({ room, chat });
  },
  addChat(msg) {
    if (get().chat.some((m) => m.id === msg.id)) return;
    set({ chat: [...get().chat.slice(-150), msg], unread: get().unread + 1 });
  },
  markRead() {
    set({ unread: 0 });
  },
}));

interface FriendsStore {
  data: FriendsPayload;
  loaded: boolean;
  refresh(): Promise<void>;
  /** Username or player ID (#K7Q2XM). */
  request(query: string): Promise<string>;
  respond(userId: string, accept: boolean): Promise<void>;
  remove(userId: string): Promise<void>;
  setPresence(userId: string, presence: FriendsPayload['friends'][number]['presence']): void;
}

const EMPTY: FriendsPayload = { friends: [], incoming: [], outgoing: [] };

export const useFriends = create<FriendsStore>((set, get) => ({
  data: EMPTY,
  loaded: false,
  async refresh() {
    try {
      set({ data: await api<FriendsPayload>('/friends'), loaded: true });
    } catch {
      /* ignore */
    }
  },
  async request(query) {
    const r = await api<FriendsPayload & { message: string }>('/friends/request', { body: { query } });
    set({ data: { friends: r.friends, incoming: r.incoming, outgoing: r.outgoing } });
    return r.message;
  },
  async respond(userId, accept) {
    set({ data: await api<FriendsPayload>('/friends/respond', { body: { userId, accept } }) });
  },
  async remove(userId) {
    set({ data: await api<FriendsPayload>('/friends/remove', { body: { userId } }) });
  },
  setPresence(userId, presence) {
    const d = get().data;
    set({ data: { ...d, friends: d.friends.map((f) => (f.id === userId ? { ...f, presence } : f)) } });
  },
}));
