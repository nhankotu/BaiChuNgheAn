import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import type { Socket } from 'socket.io-client';
import type { GameMode, TableTheme } from './types/card';
import type {
  ClientRoomState,
  RoomMatchSettings,
  RoomSummary,
  RoomTimeSettings,
  UserProfile,
} from './types/multiplayer';
import { cardSfx } from './audio/cardSfx';
import {
  clearSession,
  createSocket,
  loadSession,
  logoutApi,
  saveSession,
  verifyTokenApi,
} from './network/socketClient';
import { AuthScreen } from './components/AuthScreen';
import { LobbyScreen } from './components/LobbyScreen';
import { OnlineRoomTable } from './components/OnlineRoomTable';
import { SoloDemoTable } from './components/SoloDemoTable';

type AppView = 'auth' | 'lobby' | 'online-room' | 'solo';

function readInvitedRoomCode(): string | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('room');
    return code ? code.trim().toUpperCase() : null;
  } catch {
    return null;
  }
}

export function App() {
  const [view, setView] = useState<AppView>('auth');
  const [user, setUser] = useState<UserProfile | null>(null);
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [roomState, setRoomState] = useState<ClientRoomState | null>(null);
  const [socketConnected, setSocketConnected] = useState(false);

  const [theme, setTheme] = useState<TableTheme>('emerald');
  const [fourColor, setFourColor] = useState(false);
  const [sfxMuted, setSfxMuted] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [adminPendingCount, setAdminPendingCount] = useState(0);
  const [adminRefreshTick, setAdminRefreshTick] = useState(0);

  const invitedRoomRef = useRef<string | null>(readInvitedRoomCode());
  const socketRef = useRef<Socket | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  const connectSocket = useCallback(
    (profile: UserProfile) => {
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
      }

      const s = createSocket(profile.token);
      socketRef.current = s;

      s.on('connect', () => {
        setSocketConnected(true);
        if (invitedRoomRef.current) {
          const code = invitedRoomRef.current;
          invitedRoomRef.current = null;
          s.emit('room:join', { code }, (res?: { ok?: boolean; error?: string }) => {
            if (res && res.ok === false && res.error) notify(res.error);
          });
        }
      });

      s.on('disconnect', () => {
        setSocketConnected(false);
      });

      s.on('connect_error', (err) => {
        if (err.message === 'UNAUTHORIZED') {
          clearSession();
          setUser(null);
          setRoomState(null);
          setAdminPendingCount(0);
          setView('auth');
          notify('Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.');
        }
      });

      s.on('auth:force-logout', (payload?: { reason?: string }) => {
        socketRef.current?.disconnect();
        socketRef.current = null;
        clearSession();
        setUser(null);
        setRoomState(null);
        setSocketConnected(false);
        setAdminPendingCount(0);
        setView('auth');
        notify(payload?.reason || 'Phiên đăng nhập của bạn đã bị đăng xuất.');
      });

      s.on('admin:updated', (payload?: { pendingCount?: number }) => {
        if (typeof payload?.pendingCount === 'number') {
          setAdminPendingCount(payload.pendingCount);
        }
        setAdminRefreshTick((t) => t + 1);
      });

      s.on('rooms:list', (list: RoomSummary[]) => {
        setRooms(Array.isArray(list) ? list : []);
      });

      s.on('room:state', (nextRoom: ClientRoomState) => {
        setRoomState(nextRoom);
        setView((cur) => (cur === 'solo' ? cur : 'online-room'));
        // Sync updated score from server seat back into session user
        const mySeat =
          nextRoom.mySeatIndex >= 0 ? nextRoom.seats[nextRoom.mySeatIndex] : undefined;
        if (mySeat) {
          setUser((prev) => {
            if (!prev || prev.score === mySeat.score) return prev;
            const updated = { ...prev, score: mySeat.score };
            saveSession(updated);
            return updated;
          });
        }
      });

      s.on('room:left', () => {
        setRoomState(null);
        setView('lobby');
      });
    },
    [notify]
  );

  // Restore sessionStorage profile on initial load
  useEffect(() => {
    const saved = loadSession();
    if (!saved) return;
    void (async () => {
      const verified = await verifyTokenApi(saved.token);
      if (!verified) {
        clearSession();
        return;
      }
      setUser(verified);
      setView('lobby');
      connectSocket(verified);
    })();

    return () => {
      socketRef.current?.disconnect();
      socketRef.current = null;
    };
  }, [connectSocket]);

  const handleAuthenticated = (profile: UserProfile) => {
    setUser(profile);
    setView('lobby');
    connectSocket(profile);
  };

  const handleLogout = async () => {
    const token = user?.token ?? '';
    await logoutApi(token);
    socketRef.current?.disconnect();
    socketRef.current = null;
    clearSession();
    setUser(null);
    setRoomState(null);
    setSocketConnected(false);
    setAdminPendingCount(0);
    setView('auth');
    notify('Đã đăng xuất an toàn.');
  };

  const handleCreateRoom = (payload: {
    name: string;
    mode: GameMode;
    password?: string;
    timeSettings?: RoomTimeSettings;
    matchSettings?: RoomMatchSettings;
  }) => {
    const s = socketRef.current;
    if (!s) return;
    s.emit('room:create', payload, (res?: { ok?: boolean; error?: string }) => {
      if (res && res.ok === false && res.error) notify(res.error);
    });
  };

  const handleJoinRoom = (code: string, password?: string, spectate?: boolean) => {
    const s = socketRef.current;
    if (!s) return;
    s.emit(
      'room:join',
      { code, password, spectate },
      (res?: { ok?: boolean; error?: string; autoSpectated?: boolean }) => {
        if (res && res.ok === false && res.error) notify(res.error);
        else if (res?.autoSpectated) {
          notify('Bàn đang đấu hoặc đã đủ người — bạn đã vào chế độ Xem bàn!');
        }
      }
    );
  };

  const handleLeaveRoom = () => {
    const s = socketRef.current;
    if (!s) {
      setRoomState(null);
      setView('lobby');
      return;
    }
    s.emit('room:leave', () => {
      setRoomState(null);
      setView('lobby');
      // Clean ?room= query param on exit
      if (window.location.search.includes('room=')) {
        window.history.replaceState({}, '', window.location.pathname);
      }
    });
  };

  const handleToggleSfx = () => {
    const next = !sfxMuted;
    setSfxMuted(next);
    cardSfx.setMuted(next);
  };

  return (
    <>
      {view === 'auth' && (
        <AuthScreen
          invitedRoomCode={invitedRoomRef.current}
          onAuthenticated={handleAuthenticated}
          onEnterSoloDemo={() => setView('solo')}
        />
      )}

      {view === 'lobby' && user && (
        <LobbyScreen
          user={user}
          rooms={rooms}
          connected={socketConnected}
          adminPendingCount={adminPendingCount}
          adminRefreshTick={adminRefreshTick}
          onNotify={notify}
          onCreateRoom={handleCreateRoom}
          onJoinRoom={handleJoinRoom}
          onRefreshRooms={() => socketRef.current?.emit('rooms:refresh')}
          onLogout={() => void handleLogout()}
          onOpenSoloDemo={() => setView('solo')}
        />
      )}

      {view === 'online-room' && user && roomState && socketRef.current && (
        <OnlineRoomTable
          socket={socketRef.current}
          socketConnected={socketConnected}
          user={user}
          room={roomState}
          theme={theme}
          fourColor={fourColor}
          sfxMuted={sfxMuted}
          onChangeTheme={setTheme}
          onToggleFourColor={() => setFourColor((v) => !v)}
          onToggleSfx={handleToggleSfx}
          onNotify={notify}
          onLeaveRoom={handleLeaveRoom}
        />
      )}

      {view === 'solo' && (
        <SoloDemoTable
          theme={theme}
          fourColor={fourColor}
          sfxMuted={sfxMuted}
          onChangeTheme={setTheme}
          onToggleFourColor={() => setFourColor((v) => !v)}
          onToggleSfx={handleToggleSfx}
          onExitSolo={() => {
            if (user) {
              setView(roomState ? 'online-room' : 'lobby');
            } else {
              setView('auth');
            }
          }}
        />
      )}

      {/* Global Toast Notification */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: -14 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -14 }}
            className="pointer-events-none fixed left-1/2 top-4 z-[60] -translate-x-1/2 rounded-full border border-amber-300/60 bg-[#0b1322]/95 px-4 py-2 text-center text-xs font-bold text-amber-100 shadow-2xl backdrop-blur-xl"
          >
            {toast}
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

export default App;
