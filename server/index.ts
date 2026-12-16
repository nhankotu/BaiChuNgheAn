import cors from 'cors';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { Server } from 'socket.io';
import type { GameMode } from '../src/types/card';
import type { RoomTimeSettings, UserProfile } from '../src/types/multiplayer';
import { authStore } from './authStore';
import { roomManager } from './roomManager';

const PORT = Number(process.env.PORT || 3001);
const app = express();
app.use(cors({ origin: true, credentials: true }));
app.use(express.json());

/* ==========================================================================
 * REST API (Auth + Room List)
 * ======================================================================== */

app.post('/api/auth/login', (req, res) => {
  const { username, password, displayName, accent, guest } = req.body ?? {};
  if (guest) {
    const user = authStore.loginGuest(displayName, accent);
    res.json({ user });
    return;
  }

  const result = authStore.loginOrRegister({ username, password, displayName, accent });
  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.json({ user: result.user });
});

app.get('/api/auth/me', (req, res) => {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  const user = authStore.verifyToken(token);
  if (!user) {
    res.status(401).json({ error: 'Phiên đăng nhập hết hạn.' });
    return;
  }
  res.json({ user });
});

app.get('/api/rooms', (_req, res) => {
  res.json({ rooms: roomManager.listRooms() });
});

// Serve built production frontend if present
const distDir = path.resolve(process.cwd(), 'dist');
if (process.env.NODE_ENV === 'production' && fs.existsSync(path.join(distDir, 'index.html'))) {
  app.use(express.static(distDir));
  app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

/* ==========================================================================
 * HTTP + SOCKET.IO REAL-TIME SERVER
 * ======================================================================== */

const httpServer = http.createServer(app);
const io = new Server(httpServer, {
  cors: { origin: true, credentials: true },
});

const socketToUser = new Map<string, UserProfile>();

roomManager.setBroadcasters(
  (room) => {
    for (const seat of room.seats) {
      if (!seat || seat.isBot || !seat.socketId) continue;
      const targetSocket = io.sockets.sockets.get(seat.socketId);
      if (targetSocket) {
        targetSocket.emit('room:state', roomManager.buildClientRoomView(room, seat.playerId));
      }
    }
  },
  () => {
    io.emit('rooms:list', roomManager.listRooms());
  }
);

io.use((socket, next) => {
  const token = typeof socket.handshake.auth?.token === 'string' ? socket.handshake.auth.token : '';
  const user = authStore.verifyToken(token);
  if (!user) {
    next(new Error('UNAUTHORIZED'));
    return;
  }
  socketToUser.set(socket.id, user);
  next();
});

io.on('connection', (socket) => {
  const user = socketToUser.get(socket.id)!;

  // Send immediate lobby list
  socket.emit('rooms:list', roomManager.listRooms());

  // Auto-restore active room if user refreshed page
  const activeRoom = roomManager.getRoomOfUser(user.id);
  if (activeRoom) {
    roomManager.joinRoom(user, socket.id, { code: activeRoom.code });
  }

  socket.on('rooms:refresh', () => {
    socket.emit('rooms:list', roomManager.listRooms());
  });

  socket.on(
    'room:create',
    (
      payload: {
        name?: string;
        mode?: GameMode;
        password?: string;
        timeSettings?: Partial<RoomTimeSettings>;
      },
      ack?: (res: { ok: boolean; error?: string; code?: string }) => void
    ) => {
      const freshUser = authStore.verifyToken(user.token) ?? user;
      const result = roomManager.createRoom(freshUser, socket.id, payload ?? {});
      if (!result.ok) {
        ack?.({ ok: false, error: result.error });
        return;
      }
      socket.emit('room:state', roomManager.buildClientRoomView(result.room, freshUser.id));
      ack?.({ ok: true, code: result.room.code });
    }
  );

  socket.on(
    'room:join',
    (
      payload: { code: string; password?: string },
      ack?: (res: { ok: boolean; error?: string }) => void
    ) => {
      const freshUser = authStore.verifyToken(user.token) ?? user;
      const result = roomManager.joinRoom(freshUser, socket.id, payload);
      if (!result.ok) {
        ack?.({ ok: false, error: result.error });
        return;
      }
      socket.emit('room:state', roomManager.buildClientRoomView(result.room, freshUser.id));
      ack?.({ ok: true });
    }
  );

  socket.on('room:leave', (ack?: () => void) => {
    roomManager.leaveRoom(user.id, true);
    socket.emit('room:left');
    ack?.();
  });

  socket.on(
    'room:set-mode',
    (payload: { mode: GameMode }, ack?: (res: { ok: boolean; error?: string }) => void) => {
      ack?.(roomManager.setMode(user.id, payload.mode));
    }
  );

  socket.on(
    'room:set-settings',
    (
      payload: { timeSettings?: Partial<RoomTimeSettings> },
      ack?: (res: { ok: boolean; error?: string }) => void
    ) => {
      ack?.(roomManager.setTimeSettings(user.id, payload?.timeSettings ?? {}));
    }
  );

  socket.on('room:ready', (ack?: (res: { ok: boolean; error?: string }) => void) => {
    ack?.(roomManager.toggleReady(user.id));
  });

  socket.on('room:add-bot', (ack?: (res: { ok: boolean; error?: string }) => void) => {
    ack?.(roomManager.addBot(user.id));
  });

  socket.on(
    'room:remove-bot',
    (payload: { seatIndex: number }, ack?: (res: { ok: boolean; error?: string }) => void) => {
      ack?.(roomManager.removeBot(user.id, payload.seatIndex));
    }
  );

  socket.on('room:start', (ack?: (res: { ok: boolean; error?: string }) => void) => {
    ack?.(roomManager.startGame(user.id));
  });

  socket.on('room:chat', (payload: { text: string }) => {
    roomManager.addChat(user.id, payload?.text ?? '');
  });

  // Card Game Actions
  socket.on(
    'game:sam-decision',
    (payload: { declare: boolean }, ack?: (res: { ok: boolean; error?: string }) => void) => {
      ack?.(roomManager.handleSamDecision(user.id, Boolean(payload?.declare)));
    }
  );

  socket.on(
    'game:play',
    (payload: { cardIds: string[] }, ack?: (res: { ok: boolean; error?: string }) => void) => {
      ack?.(roomManager.handlePlayCards(user.id, Array.isArray(payload?.cardIds) ? payload.cardIds : []));
    }
  );

  socket.on('game:pass', (ack?: (res: { ok: boolean; error?: string }) => void) => {
    ack?.(roomManager.handlePassTurn(user.id));
  });

  socket.on('phom:draw', (ack?: (res: { ok: boolean; error?: string }) => void) => {
    ack?.(roomManager.handlePhomDraw(user.id));
  });

  socket.on('phom:eat', (ack?: (res: { ok: boolean; error?: string }) => void) => {
    ack?.(roomManager.handlePhomEat(user.id));
  });

  socket.on(
    'phom:discard',
    (payload: { cardId: string }, ack?: (res: { ok: boolean; error?: string }) => void) => {
      ack?.(roomManager.handlePhomDiscard(user.id, payload?.cardId ?? ''));
    }
  );

  socket.on('phom:meld', (ack?: (res: { ok: boolean; error?: string }) => void) => {
    ack?.(roomManager.handlePhomMeld(user.id));
  });

  // Bai Chu (1v1 & 2v2) Events
  socket.on('baichu:ready-draw', (ack?: (res: { ok: boolean; error?: string }) => void) => {
    ack?.(roomManager.baiChuReadyDraw(user.id));
  });

  socket.on(
    'baichu:pick-draw',
    (payload: { number: number }, ack?: (res: { ok: boolean; error?: string }) => void) => {
      ack?.(roomManager.baiChuPickDraw(user.id, Number(payload?.number)));
    }
  );

  socket.on('baichu:cede-first', (ack?: (res: { ok: boolean; error?: string }) => void) => {
    ack?.(roomManager.baiChuCedeToTeammate(user.id));
  });

  socket.on(
    'baichu:choose-dir',
    (payload: { direction: 1 | -1 }, ack?: (res: { ok: boolean; error?: string }) => void) => {
      const dir = payload?.direction === -1 ? -1 : 1;
      ack?.(roomManager.baiChuChooseDirection(user.id, dir));
    }
  );

  socket.on(
    'baichu:attack',
    (
      payload: { cardIds?: string[]; cardId?: string },
      ack?: (res: { ok: boolean; error?: string }) => void
    ) => {
      const cardIds = Array.isArray(payload?.cardIds)
        ? payload.cardIds
        : payload?.cardId
          ? [payload.cardId]
          : [];
      ack?.(roomManager.baiChuAttack(user.id, cardIds));
    }
  );

  socket.on('baichu:pass-attack', (ack?: (res: { ok: boolean; error?: string }) => void) => {
    ack?.(roomManager.baiChuPassAttack(user.id));
  });

  socket.on(
    'baichu:defend',
    (
      payload: {
        defenses?: { boutId?: string; cardId: string }[];
        boutId?: string;
        cardId?: string;
      },
      ack?: (res: { ok: boolean; error?: string }) => void
    ) => {
      if (Array.isArray(payload?.defenses)) {
        ack?.(roomManager.baiChuDefendMulti(user.id, payload.defenses));
        return;
      }
      ack?.(roomManager.baiChuDefend(user.id, payload?.boutId, payload?.cardId ?? ''));
    }
  );

  socket.on('baichu:done-attack', (ack?: (res: { ok: boolean; error?: string }) => void) => {
    ack?.(roomManager.baiChuDoneAttack(user.id));
  });

  socket.on('baichu:take', (ack?: (res: { ok: boolean; error?: string }) => void) => {
    ack?.(roomManager.baiChuTake(user.id));
  });

  socket.on(
    'baichu:pile-on',
    (
      payload: { cardIds?: string[]; cardId?: string },
      ack?: (res: { ok: boolean; error?: string }) => void
    ) => {
      const cardIds = Array.isArray(payload?.cardIds)
        ? payload.cardIds
        : payload?.cardId
          ? [payload.cardId]
          : [];
      ack?.(roomManager.baiChuPileOn(user.id, cardIds));
    }
  );

  socket.on('baichu:done-pile', (ack?: (res: { ok: boolean; error?: string }) => void) => {
    ack?.(roomManager.baiChuDonePile(user.id));
  });

  socket.on(
    'baichu:teammate-choice',
    (
      payload: { choice: 'continue' | 'surrender' },
      ack?: (res: { ok: boolean; error?: string }) => void
    ) => {
      const choice = payload?.choice === 'surrender' ? 'surrender' : 'continue';
      ack?.(roomManager.baiChuTeammateChoice(user.id, choice));
    }
  );

  /* ========================================================================
   * WEBRTC MESH VOICE SIGNALING (Max 4 peers per room)
   * ====================================================================== */

  socket.on('rtc:join-voice', () => {
    const room = roomManager.setVoiceState(user.id, { voiceJoined: true, micMuted: false });
    if (!room) return;
    const peers = room.seats
      .filter((s) => s && !s.isBot && s.voiceJoined && s.playerId !== user.id && s.socketId)
      .map((s) => s!.playerId);

    // Tell existing voice peers to initiate offers or tell joiner who is already in voice
    socket.emit('rtc:voice-peers', { peerIds: peers });
    for (const s of room.seats) {
      if (s && !s.isBot && s.voiceJoined && s.playerId !== user.id && s.socketId) {
        io.to(s.socketId).emit('rtc:peer-joined', { peerId: user.id });
      }
    }
  });

  socket.on('rtc:leave-voice', () => {
    const room = roomManager.setVoiceState(user.id, { voiceJoined: false, isSpeaking: false });
    if (!room) return;
    for (const s of room.seats) {
      if (s && !s.isBot && s.playerId !== user.id && s.socketId) {
        io.to(s.socketId).emit('rtc:peer-left', { peerId: user.id });
      }
    }
  });

  socket.on('rtc:mic-mute', (payload: { muted: boolean }) => {
    roomManager.setVoiceState(user.id, { micMuted: Boolean(payload?.muted), isSpeaking: false });
  });

  socket.on('rtc:speaking', (payload: { speaking: boolean }) => {
    roomManager.setVoiceState(user.id, { isSpeaking: Boolean(payload?.speaking) });
  });

  socket.on('rtc:offer', (payload: { targetPeerId: string; sdp: unknown }) => {
    const room = roomManager.getRoomOfUser(user.id);
    if (!room) return;
    const target = room.seats.find((s) => s?.playerId === payload?.targetPeerId);
    if (target?.socketId) {
      io.to(target.socketId).emit('rtc:offer', { fromPeerId: user.id, sdp: payload.sdp });
    }
  });

  socket.on('rtc:answer', (payload: { targetPeerId: string; sdp: unknown }) => {
    const room = roomManager.getRoomOfUser(user.id);
    if (!room) return;
    const target = room.seats.find((s) => s?.playerId === payload?.targetPeerId);
    if (target?.socketId) {
      io.to(target.socketId).emit('rtc:answer', { fromPeerId: user.id, sdp: payload.sdp });
    }
  });

  socket.on('rtc:ice', (payload: { targetPeerId: string; candidate: unknown }) => {
    const room = roomManager.getRoomOfUser(user.id);
    if (!room) return;
    const target = room.seats.find((s) => s?.playerId === payload?.targetPeerId);
    if (target?.socketId) {
      io.to(target.socketId).emit('rtc:ice', { fromPeerId: user.id, candidate: payload.candidate });
    }
  });

  socket.on('disconnect', () => {
    socketToUser.delete(socket.id);
    roomManager.handleSocketDisconnect(socket.id);
  });
});

httpServer.listen(PORT, '0.0.0.0', () => {
  console.log(`[card-game-server] Listening on http://0.0.0.0:${PORT}`);
});
