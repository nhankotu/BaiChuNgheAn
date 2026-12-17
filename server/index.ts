import cors from 'cors';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { Server } from 'socket.io';
import type { GameMode } from '../src/types/card';
import type { RoomMatchSettings, RoomTimeSettings, UserProfile } from '../src/types/multiplayer';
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

interface IceServerEntry {
  urls: string | string[];
  username?: string;
  credential?: string;
}

interface IceConfigResponse {
  iceServers: IceServerEntry[];
  hasTurn: boolean;
  provider: string;
  providers: string[];
  turnCount: number;
}

const DEFAULT_STUN_SERVERS: IceServerEntry[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

let cachedIcePool: { expiresAt: number; turnEntries: IceServerEntry[]; providers: string[] } | null = null;
let iceRotateCursor = 0;

function extractTurnEntries(entries: IceServerEntry[]): IceServerEntry[] {
  return entries.filter((entry) => {
    const urls = Array.isArray(entry.urls) ? entry.urls : [entry.urls];
    return urls.some((u) => typeof u === 'string' && /^turns?:/i.test(u));
  });
}

async function resolveIceServers(): Promise<IceConfigResponse> {
  const now = Date.now();
  let turnEntries: IceServerEntry[];
  let providers: string[];

  if (cachedIcePool && now < cachedIcePool.expiresAt) {
    turnEntries = cachedIcePool.turnEntries;
    providers = cachedIcePool.providers;
  } else {
    turnEntries = [];
    providers = [];
    const seenKeys = new Set<string>();
    const addTurns = (providerName: string, list: IceServerEntry[]) => {
      const onlyTurns = extractTurnEntries(list);
      let added = 0;
      for (const item of onlyTurns) {
        const key = `${Array.isArray(item.urls) ? item.urls.join(',') : item.urls}|${item.username ?? ''}|${item.credential ?? ''}`;
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          turnEntries.push(item);
          added++;
        }
      }
      if (added > 0 && !providers.includes(providerName)) {
        providers.push(providerName);
      }
    };

    // 1. Cloudflare Realtime TURN (free 1TB/mo via CF_TURN_KEY_ID + CF_TURN_API_TOKEN)
    const cfKeyId = process.env.CF_TURN_KEY_ID?.trim();
    const cfToken = process.env.CF_TURN_API_TOKEN?.trim();
    const cfPromise =
      cfKeyId && cfToken
        ? fetch(
            `https://rtc.live.cloudflare.com/v1/turn/keys/${cfKeyId}/credentials/generate-ice-servers`,
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${cfToken}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({ ttl: 86400 }),
              signal: AbortSignal.timeout(4500),
            }
          )
            .then(async (r) => (r.ok ? ((await r.json()) as { iceServers?: IceServerEntry | IceServerEntry[] }) : null))
            .catch(() => null)
        : Promise.resolve(null);

    // 2. Metered.ca accounts (comma-separated METERED_TURN_URL, METERED_TURN_URL_2..5, METERED_APP_NAME+METERED_API_KEY)
    const meteredEndpoints: string[] = [];
    const rawMeteredList = process.env.METERED_TURN_URL?.trim();
    if (rawMeteredList) {
      for (const u of rawMeteredList.split(/[,\s;]+/).map((s) => s.trim()).filter(Boolean)) {
        if (/^https?:\/\//i.test(u)) meteredEndpoints.push(u);
      }
    }
    for (let i = 2; i <= 5; i++) {
      const extra = process.env[`METERED_TURN_URL_${i}`]?.trim();
      if (extra && /^https?:\/\//i.test(extra)) meteredEndpoints.push(extra);
    }
    const meteredApp = process.env.METERED_APP_NAME?.trim();
    const meteredKey = process.env.METERED_API_KEY?.trim();
    if (meteredApp && meteredKey) {
      meteredEndpoints.push(
        `https://${meteredApp}.metered.live/api/v1/turn/credentials?apiKey=${encodeURIComponent(meteredKey)}`
      );
    }
    const uniqueMetered = Array.from(new Set(meteredEndpoints));
    const meteredPromise = Promise.allSettled(
      uniqueMetered.map((url) =>
        fetch(url, { signal: AbortSignal.timeout(4500) }).then(async (r) =>
          r.ok ? ((await r.json()) as IceServerEntry[]) : []
        )
      )
    );

    const [cfData, meteredResults] = await Promise.all([cfPromise, meteredPromise]);

    if (cfData?.iceServers) {
      const rawList = Array.isArray(cfData.iceServers) ? cfData.iceServers : [cfData.iceServers];
      addTurns('cloudflare', rawList);
    }

    // 3. Static / Manual TURN accounts: ExpressTURN / Turnix / Coturn (TURN_URLS + TURN_USERNAME + TURN_CREDENTIAL, _2.._5, & EXTRA_TURN_SERVERS)
    const suffixes = ['', '_2', '_3', '_4', '_5'];
    for (const sfx of suffixes) {
      const urlsRaw = process.env[`TURN_URLS${sfx}`]?.trim();
      const user = process.env[`TURN_USERNAME${sfx}`]?.trim();
      const cred = process.env[`TURN_CREDENTIAL${sfx}`]?.trim();
      if (urlsRaw && user && cred) {
        const urls = urlsRaw.split(',').map((s) => s.trim()).filter(Boolean);
        if (urls.length > 0) {
          addTurns('manual', [{ urls, username: user, credential: cred }]);
        }
      }
    }
    const extraJson = process.env.EXTRA_TURN_SERVERS?.trim();
    if (extraJson) {
      try {
        const parsed = JSON.parse(extraJson) as IceServerEntry | IceServerEntry[];
        addTurns('extra', Array.isArray(parsed) ? parsed : [parsed]);
      } catch {
        // Ignore malformed EXTRA_TURN_SERVERS JSON
      }
    }

    for (const resItem of meteredResults) {
      if (resItem.status === 'fulfilled' && Array.isArray(resItem.value)) {
        addTurns('metered', resItem.value);
      }
    }

    if (turnEntries.length > 0) {
      cachedIcePool = { expiresAt: now + 5 * 60 * 1000, turnEntries, providers };
    }
  }

  let orderedTurns = turnEntries;
  if (process.env.TURN_ROTATE === 'true' && turnEntries.length > 1) {
    const offset = iceRotateCursor % turnEntries.length;
    iceRotateCursor++;
    orderedTurns = [...turnEntries.slice(offset), ...turnEntries.slice(0, offset)];
  }

  return {
    iceServers: [...DEFAULT_STUN_SERVERS, ...orderedTurns],
    hasTurn: orderedTurns.length > 0,
    provider: providers.join('+') || 'stun-only',
    providers,
    turnCount: orderedTurns.length,
  };
}

app.get('/api/ice-servers', async (req, res) => {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!authStore.verifyToken(token)) {
    res.status(401).json({ error: 'Phiên đăng nhập hết hạn.' });
    return;
  }
  const cfg = await resolveIceServers();
  res.json(cfg);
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
    for (const sp of room.spectators) {
      if (!sp.socketId) continue;
      const targetSocket = io.sockets.sockets.get(sp.socketId);
      if (targetSocket) {
        targetSocket.emit('room:state', roomManager.buildClientRoomView(room, sp.playerId));
      }
    }
  },
  () => {
    io.emit('rooms:list', roomManager.listRooms());
  },
  (socketIds) => {
    for (const sid of socketIds) {
      io.to(sid).emit('room:left');
    }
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

  type RoomRef = NonNullable<ReturnType<typeof roomManager.getRoomOfUser>>;
  const isSeatedHuman = (room: RoomRef, userId: string) =>
    room.seats.some((s) => s !== null && !s.isBot && s.playerId === userId);
  const isSeatedVoiceActive = (room: RoomRef, userId: string) =>
    room.seats.some((s) => s !== null && !s.isBot && s.playerId === userId && s.voiceJoined);
  const isSocketSeatedVoiceActive = (room: RoomRef, userId: string, sid: string) =>
    room.seats.some(
      (s) => s !== null && !s.isBot && s.playerId === userId && s.socketId === sid && s.voiceJoined
    );
  const getSeatedVoicePeers = (room: RoomRef, excludeUserId: string) =>
    room.seats.filter(
      (s): s is NonNullable<typeof s> =>
        Boolean(s && !s.isBot && s.voiceJoined && s.playerId !== excludeUserId && s.socketId)
    );
  const findSeatedVoiceSocketId = (room: RoomRef, peerId: string) =>
    room.seats.find(
      (s) => s !== null && !s.isBot && s.playerId === peerId && s.voiceJoined
    )?.socketId ?? null;
  const notifySeatedVoicePeerLeft = (room: RoomRef, leavingUserId: string) => {
    for (const p of getSeatedVoicePeers(room, leavingUserId)) {
      if (p.socketId) {
        io.to(p.socketId).emit('rtc:peer-left', { peerId: leavingUserId });
      }
    }
  };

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
        matchSettings?: Partial<RoomMatchSettings>;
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
      payload: { code: string; password?: string; spectate?: boolean },
      ack?: (res: {
        ok: boolean;
        error?: string;
        asSpectator?: boolean;
        autoSpectated?: boolean;
      }) => void
    ) => {
      const freshUser = authStore.verifyToken(user.token) ?? user;
      const result = roomManager.joinRoom(freshUser, socket.id, payload);
      if (!result.ok) {
        ack?.({ ok: false, error: result.error });
        return;
      }
      socket.emit('room:state', roomManager.buildClientRoomView(result.room, freshUser.id));
      ack?.({
        ok: true,
        asSpectator: result.asSpectator,
        autoSpectated: result.autoSpectated,
      });
    }
  );

  socket.on('room:leave', (ack?: () => void) => {
    const curRoom = roomManager.getRoomOfUser(user.id);
    if (curRoom && isSeatedVoiceActive(curRoom, user.id)) {
      notifySeatedVoicePeerLeft(curRoom, user.id);
    }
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
      payload: {
        timeSettings?: Partial<RoomTimeSettings>;
        matchSettings?: Partial<RoomMatchSettings>;
      },
      ack?: (res: { ok: boolean; error?: string }) => void
    ) => {
      if (payload?.timeSettings && payload?.matchSettings) {
        const r1 = roomManager.setTimeSettings(user.id, payload.timeSettings);
        if (!r1.ok) {
          ack?.(r1);
          return;
        }
        ack?.(roomManager.setMatchSettings(user.id, payload.matchSettings));
        return;
      }
      if (payload?.matchSettings) {
        ack?.(roomManager.setMatchSettings(user.id, payload.matchSettings));
        return;
      }
      ack?.(roomManager.setTimeSettings(user.id, payload?.timeSettings ?? {}));
    }
  );

  socket.on('room:reset-match', (ack?: (res: { ok: boolean; error?: string }) => void) => {
    ack?.(roomManager.resetMatchScores(user.id));
  });

  socket.on('room:sit-down', (ack?: (res: { ok: boolean; error?: string }) => void) => {
    ack?.(roomManager.sitDownFromSpectator(user.id));
  });

  socket.on('room:to-spectator', (ack?: (res: { ok: boolean; error?: string }) => void) => {
    const curRoom = roomManager.getRoomOfUser(user.id);
    const wasInVoice = Boolean(curRoom && isSeatedVoiceActive(curRoom, user.id));
    const res = roomManager.stepDownToSpectator(user.id);
    if (res.ok && curRoom && wasInVoice) {
      notifySeatedVoicePeerLeft(curRoom, user.id);
    }
    ack?.(res);
  });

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

  socket.on(
    'room:bot-takeover',
    (payload: { seatIndex: number }, ack?: (res: { ok: boolean; error?: string }) => void) => {
      ack?.(roomManager.enableBotTakeoverForSeat(user.id, Number(payload?.seatIndex)));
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

  socket.on(
    'baichu:set-co-attack',
    (payload: { enabled?: boolean }, ack?: (res: { ok: boolean; error?: string }) => void) => {
      ack?.(roomManager.baiChuSetCoAttack(user.id, Boolean(payload?.enabled)));
    }
  );

  socket.on('baichu:ally-ask', (ack?: (res: { ok: boolean; error?: string }) => void) => {
    ack?.(roomManager.baiChuAllyAsk(user.id));
  });

  socket.on(
    'baichu:ally-respond',
    (
      payload: { accept: boolean },
      ack?: (res: { ok: boolean; error?: string }) => void
    ) => {
      ack?.(roomManager.baiChuAllyRespond(user.id, Boolean(payload?.accept)));
    }
  );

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
   * WEBRTC MESH VOICE SIGNALING (Seated human players only, max 4 per room)
   * ====================================================================== */

  socket.on('rtc:join-voice', (payload?: { listenOnly?: boolean }) => {
    if (payload?.listenOnly === true) return;
    const currentRoom = roomManager.getRoomOfUser(user.id);
    if (!currentRoom || !isSeatedHuman(currentRoom, user.id)) return;
    const room = roomManager.setVoiceState(user.id, {
      voiceJoined: true,
      micMuted: false,
      isSpeaking: false,
    });
    if (!room) return;
    const voiceParticipants = getSeatedVoicePeers(room, user.id);
    const peers = voiceParticipants.map((p) => p.playerId);
    socket.emit('rtc:voice-peers', { peerIds: peers });
    for (const p of voiceParticipants) {
      if (p.socketId) {
        io.to(p.socketId).emit('rtc:peer-joined', { peerId: user.id });
      }
    }
  });

  socket.on('rtc:leave-voice', () => {
    const curRoom = roomManager.getRoomOfUser(user.id);
    if (!curRoom || !isSocketSeatedVoiceActive(curRoom, user.id, socket.id)) return;
    const room = roomManager.setVoiceState(user.id, { voiceJoined: false, isSpeaking: false });
    if (!room) return;
    notifySeatedVoicePeerLeft(room, user.id);
  });

  socket.on('rtc:mic-mute', (payload: { muted: boolean }) => {
    roomManager.setVoiceState(user.id, { micMuted: Boolean(payload?.muted), isSpeaking: false });
  });

  socket.on('rtc:speaking', (payload: { speaking: boolean }) => {
    roomManager.setVoiceState(user.id, { isSpeaking: Boolean(payload?.speaking) });
  });

  socket.on('rtc:offer', (payload: { targetPeerId: string; sdp: unknown }) => {
    const room = roomManager.getRoomOfUser(user.id);
    if (!room || !isSeatedVoiceActive(room, user.id)) return;
    const targetSocketId = findSeatedVoiceSocketId(room, payload?.targetPeerId);
    if (targetSocketId) {
      io.to(targetSocketId).emit('rtc:offer', { fromPeerId: user.id, sdp: payload.sdp });
    }
  });

  socket.on('rtc:answer', (payload: { targetPeerId: string; sdp: unknown }) => {
    const room = roomManager.getRoomOfUser(user.id);
    if (!room || !isSeatedVoiceActive(room, user.id)) return;
    const targetSocketId = findSeatedVoiceSocketId(room, payload?.targetPeerId);
    if (targetSocketId) {
      io.to(targetSocketId).emit('rtc:answer', { fromPeerId: user.id, sdp: payload.sdp });
    }
  });

  socket.on('rtc:ice', (payload: { targetPeerId: string; candidate: unknown }) => {
    const room = roomManager.getRoomOfUser(user.id);
    if (!room || !isSeatedVoiceActive(room, user.id)) return;
    const targetSocketId = findSeatedVoiceSocketId(room, payload?.targetPeerId);
    if (targetSocketId) {
      io.to(targetSocketId).emit('rtc:ice', { fromPeerId: user.id, candidate: payload.candidate });
    }
  });

  socket.on('disconnect', () => {
    const curRoom = roomManager.getRoomOfUser(user.id);
    if (curRoom && isSocketSeatedVoiceActive(curRoom, user.id, socket.id)) {
      notifySeatedVoicePeerLeft(curRoom, user.id);
    }
    socketToUser.delete(socket.id);
    roomManager.handleSocketDisconnect(socket.id);
  });
});

httpServer.listen(PORT, '0.0.0.0', () => {
  console.log(`[card-game-server] Listening on http://0.0.0.0:${PORT}`);
});
