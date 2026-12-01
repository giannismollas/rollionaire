import { io, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, RoomState, ServerToClientEvents } from '@shared/protocol';
import type { Result } from '@shared/types';
import { useFriends, useRoom } from '../store/room';
import { useGame } from '../store/game';
import { useSession } from '../store/session';
import { toast, useUI } from '../store/ui';
import { enqueueUpdate, showEmote } from './director';
import { sfx } from './audio';
import { useCatalog } from './catalog';

export type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

let socket: GameSocket | null = null;
let wasConnected = false;

export function getSocket(): GameSocket | null {
  return socket;
}

export function disconnectSocket(): void {
  socket?.removeAllListeners();
  socket?.disconnect();
  socket = null;
}

function routeForRoom(room: RoomState | null): void {
  const ui = useUI.getState();
  const prev = useRoom.getState().room;
  useRoom.getState().setRoom(room);
  if (!room) {
    useGame.getState().reset();
    if (ui.screen === 'room' || ui.screen === 'game') ui.setScreen('home');
    if (location.pathname.startsWith('/r/')) history.replaceState(null, '', '/');
    return;
  }
  if (!location.pathname.endsWith(`/r/${room.code}`)) history.replaceState(null, '', `/r/${room.code}`);
  if (room.status === 'lobby') {
    const entering = prev?.status !== 'lobby' || prev.code !== room.code;
    if (entering) {
      useGame.getState().reset();
      ui.setScreen('room');
    } else if (ui.screen === 'game' || ui.screen === 'home' || ui.screen === 'auth' || ui.screen === 'boot') {
      ui.setScreen('room');
    }
  } else if (ui.screen !== 'game') {
    ui.setScreen('game');
  }
}

export function connectSocket(token: string): GameSocket {
  disconnectSocket();
  const s: GameSocket = io({ auth: { token }, transports: ['websocket', 'polling'], reconnectionDelayMax: 4000 });
  socket = s;

  s.on('connect', () => {
    if (wasConnected) toast('success', 'Reconnected');
    wasConnected = true;
    void useFriends.getState().refresh();
    const pending = useUI.getState().pendingJoin;
    if (pending) {
      useUI.getState().setPendingJoin(null);
      s.emit('room:join', pending, (r: Result<{ code: string }>) => {
        if (!r.ok) toast('error', r.error);
      });
    }
  });
  s.on('disconnect', (reason) => {
    if (reason !== 'io client disconnect') toast('error', 'Connection lost — reconnecting…');
  });
  s.on('connect_error', (err) => {
    if (err.message === 'unauthorized') void useSession.getState().logout();
    if (err.message === 'banned') {
      const data = (err as Error & { data?: { message?: string } }).data;
      useSession.getState().setBanned(data?.message ?? 'This account is banned.');
    }
  });
  s.on('banned', (b) => {
    const until = b.until ? `until ${new Date(b.until).toLocaleString()}` : 'permanently';
    useSession.getState().setBanned(`This account has been banned ${until}. Reason: ${b.reason}`);
  });
  s.on('announcement', (a) => useCatalog.getState().setAnnouncement(a));
  s.on('catalog:changed', () => void useCatalog.getState().load());

  s.on('room:state', (room) => routeForRoom(room));
  s.on('room:chat', (msg) => useRoom.getState().addChat(msg));
  s.on('room:kicked', (reason) => {
    toast('error', reason);
    routeForRoom(null);
  });
  s.on('game:update', (u) => enqueueUpdate(u));
  s.on('game:emote', ({ playerId, emote }) => showEmote(playerId, emote));
  s.on('game:rewards', (r) => useGame.setState({ rewards: r }));
  s.on('invite', (inv) => {
    const current = useRoom.getState().room;
    if (current?.code === inv.roomCode) return; // already sitting there
    sfx('notify');
    const where = `“${inv.roomName}” (${inv.players}/${inv.maxPlayers} players)`;
    if (current?.status === 'playing') {
      // Joining would walk out of a running game; tell them how to get there afterwards instead.
      useUI.getState().toast('info', `${inv.from.username} invited you to ${where}. Finish your game, then join with code ${inv.roomCode}.`, undefined, 20_000);
      return;
    }
    useUI.getState().toast(
      'info',
      `${inv.from.username} invited you to ${where}`,
      {
        label: 'Join',
        run: () =>
          s.emit('room:join', inv.roomCode, (r: Result<{ code: string }>) => {
            if (!r.ok) toast('error', r.error);
          }),
      },
      30_000,
    );
  });
  s.on('friends:changed', () => void useFriends.getState().refresh());
  s.on('presence', ({ userId, presence }) => useFriends.getState().setPresence(userId, presence));
  s.on('user:update', (u) => useSession.getState().setUser(u));
  s.on('toast', (t) => toast(t.kind, t.text));
  return s;
}

/** Emit with acknowledgement and a timeout. */
export function emitAck<T = undefined>(event: keyof ClientToServerEvents, ...args: unknown[]): Promise<Result<T>> {
  return new Promise((resolve) => {
    if (!socket || !socket.connected) {
      resolve({ ok: false, error: 'Not connected to the server' });
      return;
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (socket.timeout(8000) as any).emit(event, ...args, (err: unknown, res: Result<T>) => {
      resolve(err ? { ok: false, error: 'The server did not respond' } : res);
    });
  });
}

export function emit(event: keyof ClientToServerEvents, ...args: unknown[]): void {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (socket as any)?.emit(event, ...args);
}
