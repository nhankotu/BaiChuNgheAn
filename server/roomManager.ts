import crypto from 'node:crypto';
import type { Card, FxBurst, GameMode } from '../src/types/card';
import type {
  ChatMessage,
  ClientRoomState,
  ClientSeatView,
  RoomSummary,
  RoomTimeSettings,
  TimePreset,
  UserProfile,
  WinnerSummary,
} from '../src/types/multiplayer';
import { DEFAULT_TIME_SETTINGS } from '../src/types/multiplayer';
import { createDeck, shuffleDeck, sortPhomBasic, sortSam, sortTlmn } from '../src/engine/deck';
import {
  calcPhomPoints,
  canBeatSam,
  canBeatTlmn,
  canEatPhomCard,
  detectPhomSets,
  pickBotMove,
  pickBotPhomDiscard,
} from '../src/engine/rules';
import { authStore } from './authStore';
import {
  buildBaiChuClientView,
  handleBaiChuAttack,
  handleBaiChuCedeToTeammate,
  handleBaiChuChooseDirection,
  handleBaiChuDefend,
  handleBaiChuDefendMulti,
  handleBaiChuDoneAttack,
  handleBaiChuDonePile,
  handleBaiChuPassAttack,
  handleBaiChuPickDraw,
  handleBaiChuPileOn,
  handleBaiChuReadyDraw,
  handleBaiChuTake,
  handleBaiChuTeammateChoice,
  startBaiChuRound,
  type BaiChuRoomContext,
  type ServerBaiChuState,
} from './baiChuHandler';

interface ServerSeat {
  seatIndex: number;
  playerId: string;
  name: string;
  initials: string;
  accent: string;
  isBot: boolean;
  isReady: boolean;
  connected: boolean;
  socketId: string | null;
  voiceJoined: boolean;
  micMuted: boolean;
  isSpeaking: boolean;
  score: number;
  cards: Card[];
  passed: boolean;
  declaredSam: boolean;
  melds: Card[][];
  discards: Card[];
  eatenIds: string[];
}

interface ServerRoom {
  code: string;
  name: string;
  password: string;
  mode: GameMode;
  phase: 'waiting' | 'playing' | 'ended';
  hostId: string;
  roundKey: number;
  seats: (ServerSeat | null)[];
  turnSeatIndex: number | null;
  turnEndsAt: number | null;
  timeSettings: RoomTimeSettings;
  lastWinnerSeatIndex: number | null;
  currentTrick: Card[];
  previousTrick: Card[];
  lastPlaySeatIndex: number | null;
  samDecisionPending: boolean;
  samDeclinedIds: Set<string>;
  nocDeck: Card[];
  phomPhase: 'draw' | 'discard' | 'ended';
  lastBaiChuFirstSeatIndex: number | null;
  baiChu: ServerBaiChuState | null;
  fxEvent: FxBurst | null;
  winner: WinnerSummary | null;
  chat: ChatMessage[];
  botTimer: NodeJS.Timeout | null;
  fxTimer: NodeJS.Timeout | null;
  takingTimer: NodeJS.Timeout | null;
  turnTimer: NodeJS.Timeout | null;
}

function sanitizeTimeSettings(raw?: Partial<RoomTimeSettings> | null): RoomTimeSettings {
  if (!raw) return { ...DEFAULT_TIME_SETTINGS };
  const preset: TimePreset =
    raw.preset === 'standard' || raw.preset === 'fast' || raw.preset === 'custom' || raw.preset === 'unlimited'
      ? raw.preset
      : 'unlimited';
  if (preset === 'unlimited') {
    return { preset: 'unlimited', turnTimeLimitSec: null, pileOnTimeLimitSec: null };
  }
  if (preset === 'standard') {
    return { preset: 'standard', turnTimeLimitSec: 30, pileOnTimeLimitSec: 12 };
  }
  if (preset === 'fast') {
    return { preset: 'fast', turnTimeLimitSec: 15, pileOnTimeLimitSec: 8 };
  }
  const clampSec = (val: unknown) => {
    if (val === null || val === undefined) return null;
    const num = Math.round(Number(val));
    if (!Number.isFinite(num) || num <= 0) return null;
    return Math.min(180, Math.max(5, num));
  };
  return {
    preset: 'custom',
    turnTimeLimitSec: clampSec(raw.turnTimeLimitSec),
    pileOnTimeLimitSec: clampSec(raw.pileOnTimeLimitSec),
  };
}

const BOT_PROFILES = [
  { name: 'Bot Minh Anh', initials: 'MA', accent: 'linear-gradient(135deg, #0ea5e9, #0369a1)' },
  { name: 'Bot Hoàng Long', initials: 'HL', accent: 'linear-gradient(135deg, #8b5cf6, #5b21b6)' },
  { name: 'Bot Bảo Ngọc', initials: 'BN', accent: 'linear-gradient(135deg, #ec4899, #9d174d)' },
];

export type StateBroadcastFn = (room: ServerRoom) => void;
export type LobbyBroadcastFn = () => void;

function sortCardsForMode(cards: Card[], mode: GameMode): Card[] {
  if (mode === 'tlmn') return sortTlmn(cards);
  if (mode === 'sam') return sortSam(cards);
  const { melds, deadwood } = detectPhomSets(cards);
  return [...melds.flat(), ...sortPhomBasic(deadwood)];
}

export class RoomManager {
  private rooms = new Map<string, ServerRoom>();
  private userToRoom = new Map<string, string>();
  private fxSeq = 1;
  private onRoomBroadcast: StateBroadcastFn = () => {};
  private onLobbyBroadcast: LobbyBroadcastFn = () => {};

  public setBroadcasters(onRoom: StateBroadcastFn, onLobby: LobbyBroadcastFn) {
    this.onRoomBroadcast = onRoom;
    this.onLobbyBroadcast = onLobby;
  }

  private generateRoomCode(): string {
    for (let i = 0; i < 30; i++) {
      const code = 'HG' + String(crypto.randomInt(1000, 9999));
      if (!this.rooms.has(code)) return code;
    }
    return 'HG' + crypto.randomBytes(2).toString('hex').toUpperCase();
  }

  private clearTimers(room: ServerRoom) {
    if (room.botTimer) {
      clearTimeout(room.botTimer);
      room.botTimer = null;
    }
    if (room.fxTimer) {
      clearTimeout(room.fxTimer);
      room.fxTimer = null;
    }
    if (room.takingTimer) {
      clearTimeout(room.takingTimer);
      room.takingTimer = null;
    }
    if (room.turnTimer) {
      clearTimeout(room.turnTimer);
      room.turnTimer = null;
    }
    room.turnEndsAt = null;
  }

  private setFx(room: ServerRoom, type: FxBurst['type'], title: string, subtitle?: string) {
    if (room.fxTimer) clearTimeout(room.fxTimer);
    const id = this.fxSeq++;
    room.fxEvent = { id, type, title, subtitle };
    room.fxTimer = setTimeout(() => {
      if (room.fxEvent?.id === id) {
        room.fxEvent = null;
        this.onRoomBroadcast(room);
      }
    }, 1250);
  }

  private addSystemChat(room: ServerRoom, text: string) {
    room.chat.push({
      id: crypto.randomUUID(),
      senderId: 'system',
      senderName: 'Hệ thống',
      text,
      timestamp: Date.now(),
      isSystem: true,
    });
    if (room.chat.length > 60) room.chat.shift();
  }

  private getOccupiedSeats(room: ServerRoom): ServerSeat[] {
    return room.seats.filter((s): s is ServerSeat => s !== null);
  }

  private nextOccupiedSeat(room: ServerRoom, fromIndex: number, includePassed = true): number | null {
    for (let step = 1; step <= 4; step++) {
      const idx = (fromIndex + step) % 4;
      const seat = room.seats[idx];
      if (!seat) continue;
      if (!includePassed && (seat.passed || seat.cards.length === 0)) continue;
      return idx;
    }
    return null;
  }

  private prevOccupiedSeat(room: ServerRoom, fromIndex: number): ServerSeat | null {
    for (let step = 1; step <= 4; step++) {
      const idx = (fromIndex + 4 - step) % 4;
      const seat = room.seats[idx];
      if (seat) return seat;
    }
    return null;
  }

  public getRoomByCode(code: string): ServerRoom | undefined {
    return this.rooms.get(code.trim().toUpperCase());
  }

  public getRoomOfUser(userId: string): ServerRoom | undefined {
    const code = this.userToRoom.get(userId);
    return code ? this.rooms.get(code) : undefined;
  }

  public listRooms(): RoomSummary[] {
    const list: RoomSummary[] = [];
    for (const r of this.rooms.values()) {
      const host = r.seats.find((s) => s?.playerId === r.hostId);
      list.push({
        code: r.code,
        name: r.name,
        mode: r.mode,
        hostName: host?.name ?? 'Chủ bàn',
        playerCount: this.getOccupiedSeats(r).length,
        maxPlayers: 4,
        phase: r.phase,
        hasPassword: r.password.length > 0,
        timeSettings: r.timeSettings,
      });
    }
    return list;
  }

  public buildClientRoomView(room: ServerRoom, viewerId: string): ClientRoomState {
    const mySeat = room.seats.find((s) => s?.playerId === viewerId);
    const mySeatIndex = mySeat ? mySeat.seatIndex : 0;

    const seats: (ClientSeatView | null)[] = room.seats.map((seat) => {
      if (!seat) return null;
      const revealCards = seat.playerId === viewerId || room.phase === 'ended';
      return {
        seatIndex: seat.seatIndex,
        playerId: seat.playerId,
        name: seat.name,
        initials: seat.initials,
        accent: seat.accent,
        isBot: seat.isBot,
        isHost: seat.playerId === room.hostId,
        isReady: seat.isReady,
        connected: seat.connected,
        voiceJoined: seat.voiceJoined,
        micMuted: seat.micMuted,
        isSpeaking: seat.isSpeaking,
        score: seat.score,
        cardCount: seat.cards.length,
        cards: revealCards ? seat.cards : [],
        passed: seat.passed,
        declaredSam: seat.declaredSam,
        melds: seat.melds,
        discards: seat.discards,
        eatenIds: seat.playerId === viewerId ? seat.eatenIds : [],
      };
    });

    return {
      code: room.code,
      name: room.name,
      mode: room.mode,
      phase: room.phase,
      hostId: room.hostId,
      roundKey: room.roundKey,
      mySeatIndex,
      seats,
      turnSeatIndex: room.turnSeatIndex,
      turnEndsAt: room.turnEndsAt,
      timeSettings: room.timeSettings,
      currentTrick: room.currentTrick,
      previousTrick: room.previousTrick,
      lastPlaySeatIndex: room.lastPlaySeatIndex,
      samDecisionPending: room.samDecisionPending,
      samDeclinedIds: Array.from(room.samDeclinedIds),
      nocCount: room.nocDeck.length,
      phomPhase: room.phomPhase,
      baiChu: buildBaiChuClientView(room.baiChu),
      fxEvent: room.fxEvent,
      winner: room.winner,
      chat: room.chat,
    };
  }

  public createRoom(
    user: UserProfile,
    socketId: string,
    opts: { name?: string; mode?: GameMode; password?: string; timeSettings?: Partial<RoomTimeSettings> }
  ): { ok: true; room: ServerRoom } | { ok: false; error: string } {
    // Leave existing room first if in waiting/ended
    const existing = this.getRoomOfUser(user.id);
    if (existing) {
      this.leaveRoom(user.id, true);
    }

    const code = this.generateRoomCode();
    const mode: GameMode = opts.mode ?? 'tlmn';
    const roomName = (opts.name?.trim() || `Bàn của ${user.displayName}`).slice(0, 32);

    const hostSeat: ServerSeat = {
      seatIndex: 0,
      playerId: user.id,
      name: user.displayName,
      initials: user.initials,
      accent: user.accent,
      isBot: false,
      isReady: true,
      connected: true,
      socketId,
      voiceJoined: false,
      micMuted: false,
      isSpeaking: false,
      score: user.score,
      cards: [],
      passed: false,
      declaredSam: false,
      melds: [],
      discards: [],
      eatenIds: [],
    };

    const room: ServerRoom = {
      code,
      name: roomName,
      password: (opts.password ?? '').trim(),
      mode,
      phase: 'waiting',
      hostId: user.id,
      roundKey: 1,
      seats: [hostSeat, null, null, null],
      turnSeatIndex: null,
      turnEndsAt: null,
      timeSettings: sanitizeTimeSettings(opts.timeSettings),
      lastWinnerSeatIndex: null,
      currentTrick: [],
      previousTrick: [],
      lastPlaySeatIndex: null,
      samDecisionPending: false,
      samDeclinedIds: new Set(),
      nocDeck: [],
      phomPhase: 'discard',
      lastBaiChuFirstSeatIndex: null,
      baiChu: null,
      fxEvent: null,
      winner: null,
      chat: [],
      botTimer: null,
      fxTimer: null,
      takingTimer: null,
      turnTimer: null,
    };

    this.addSystemChat(room, `${user.displayName} đã tạo phòng ${code}.`);
    this.rooms.set(code, room);
    this.userToRoom.set(user.id, code);
    this.onLobbyBroadcast();
    return { ok: true, room };
  }

  public joinRoom(
    user: UserProfile,
    socketId: string,
    opts: { code: string; password?: string }
  ): { ok: true; room: ServerRoom; reconnected: boolean } | { ok: false; error: string } {
    const code = (opts.code || '').trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) {
      return { ok: false, error: `Không tìm thấy phòng ${code}.` };
    }

    // Reconnect if already seated in this room
    const existingSeat = room.seats.find((s) => s?.playerId === user.id);
    if (existingSeat) {
      existingSeat.connected = true;
      existingSeat.socketId = socketId;
      existingSeat.name = user.displayName;
      existingSeat.initials = user.initials;
      existingSeat.accent = user.accent;
      this.userToRoom.set(user.id, room.code);
      this.onRoomBroadcast(room);
      return { ok: true, room, reconnected: true };
    }

    // Leave any previous room before joining new one
    const prevRoom = this.getRoomOfUser(user.id);
    if (prevRoom && prevRoom.code !== code) {
      this.leaveRoom(user.id, true);
    }

    if (room.password && room.password !== (opts.password ?? '').trim()) {
      return { ok: false, error: 'Sai mật khẩu phòng.' };
    }

    if (room.phase === 'playing') {
      return { ok: false, error: 'Bàn đang trong ván đấu, vui lòng đợi ván sau.' };
    }

    const emptyIdx = room.seats.findIndex((s) => s === null);
    if (emptyIdx === -1) {
      return { ok: false, error: 'Phòng đã đủ 4 người chơi.' };
    }

    room.seats[emptyIdx] = {
      seatIndex: emptyIdx,
      playerId: user.id,
      name: user.displayName,
      initials: user.initials,
      accent: user.accent,
      isBot: false,
      isReady: false,
      connected: true,
      socketId,
      voiceJoined: false,
      micMuted: false,
      isSpeaking: false,
      score: user.score,
      cards: [],
      passed: false,
      declaredSam: false,
      melds: [],
      discards: [],
      eatenIds: [],
    };

    this.userToRoom.set(user.id, room.code);
    this.addSystemChat(room, `${user.displayName} đã vào bàn.`);
    this.onRoomBroadcast(room);
    this.onLobbyBroadcast();
    return { ok: true, room, reconnected: false };
  }

  public handleSocketDisconnect(socketId: string) {
    for (const room of this.rooms.values()) {
      const seat = room.seats.find((s) => s?.socketId === socketId);
      if (!seat) continue;
      seat.connected = false;
      seat.socketId = null;
      seat.voiceJoined = false;
      seat.isSpeaking = false;

      if (room.phase === 'waiting') {
        // Grace period or keep seat? Wait 10s? For instant UX during quick reload keep seat as disconnected for 20s,
        // or if explicit leave, remove immediately. Here we mark disconnected so F5 reconnects seamlessly!
      }
      this.onRoomBroadcast(room);
    }
  }

  public leaveRoom(userId: string, forceRemove = false): ServerRoom | null {
    const room = this.getRoomOfUser(userId);
    if (!room) return null;

    const seatIdx = room.seats.findIndex((s) => s?.playerId === userId);
    if (seatIdx === -1) {
      this.userToRoom.delete(userId);
      return null;
    }

    const seat = room.seats[seatIdx]!;
    this.userToRoom.delete(userId);

    if (room.phase === 'playing' && !forceRemove) {
      seat.connected = false;
      seat.socketId = null;
      seat.voiceJoined = false;
      this.onRoomBroadcast(room);
      return room;
    }

    room.seats[seatIdx] = null;
    this.addSystemChat(room, `${seat.name} đã rời phòng.`);

    const remainingHumans = room.seats.filter((s): s is ServerSeat => s !== null && !s.isBot);
    if (remainingHumans.length === 0) {
      this.clearTimers(room);
      this.rooms.delete(room.code);
      this.onLobbyBroadcast();
      return null;
    }

    if (room.hostId === userId) {
      room.hostId = remainingHumans[0].playerId;
      remainingHumans[0].isReady = true;
      this.addSystemChat(room, `${remainingHumans[0].name} trở thành chủ bàn mới.`);
    }

    if (room.phase === 'playing' && this.getOccupiedSeats(room).length < 2) {
      this.clearTimers(room);
      room.phase = 'waiting';
      room.turnSeatIndex = null;
      room.winner = null;
      this.addSystemChat(room, 'Không đủ người chơi, ván đấu đã quay về phòng chờ.');
    }

    this.onRoomBroadcast(room);
    this.onLobbyBroadcast();
    return room;
  }

  public setMode(userId: string, mode: GameMode): { ok: boolean; error?: string } {
    const room = this.getRoomOfUser(userId);
    if (!room) return { ok: false, error: 'Bạn không ở trong phòng nào.' };
    if (room.hostId !== userId) return { ok: false, error: 'Chỉ chủ bàn mới đổi được trò chơi.' };
    if (room.phase === 'playing') return { ok: false, error: 'Đang trong ván đấu.' };

    room.mode = mode;
    room.phase = 'waiting';
    room.winner = null;
    room.currentTrick = [];
    room.previousTrick = [];
    room.baiChu = null;
    room.lastBaiChuFirstSeatIndex = null;
    const label =
      mode === 'tlmn'
        ? 'Tiến Lên Miền Nam'
        : mode === 'sam'
          ? 'Sâm Lốc'
          : mode === 'phom'
            ? 'Phỏm'
            : 'Bài Chủ (2vs2)';
    this.addSystemChat(room, `Chủ bàn đã chọn chế độ ${label}.`);
    this.onRoomBroadcast(room);
    this.onLobbyBroadcast();
    return { ok: true };
  }

  public setTimeSettings(
    userId: string,
    rawSettings: Partial<RoomTimeSettings>
  ): { ok: boolean; error?: string } {
    const room = this.getRoomOfUser(userId);
    if (!room) return { ok: false, error: 'Bạn không ở trong phòng nào.' };
    if (room.hostId !== userId) return { ok: false, error: 'Chỉ chủ bàn mới chỉnh được thời gian.' };
    if (room.phase === 'playing') return { ok: false, error: 'Đang trong ván đấu, chưa thể đổi giờ.' };

    room.timeSettings = sanitizeTimeSettings(rawSettings);
    const label =
      room.timeSettings.turnTimeLimitSec === null && room.timeSettings.pileOnTimeLimitSec === null
        ? 'Không giới hạn thời gian'
        : `Lượt ${room.timeSettings.turnTimeLimitSec ?? '∞'}s · Ôm ${room.timeSettings.pileOnTimeLimitSec ?? '∞'}s`;
    this.addSystemChat(room, `Chủ bàn đổi luật thời gian: ${label}.`);
    this.onRoomBroadcast(room);
    this.onLobbyBroadcast();
    return { ok: true };
  }

  public toggleReady(userId: string): { ok: boolean; error?: string } {
    const room = this.getRoomOfUser(userId);
    if (!room) return { ok: false, error: 'Bạn không ở trong phòng nào.' };
    if (room.phase === 'playing') return { ok: false, error: 'Ván đấu đang diễn ra.' };

    const seat = room.seats.find((s) => s?.playerId === userId);
    if (!seat) return { ok: false, error: 'Không tìm thấy vị trí.' };
    if (room.hostId === userId) {
      seat.isReady = true;
    } else {
      seat.isReady = !seat.isReady;
    }
    this.onRoomBroadcast(room);
    return { ok: true };
  }

  public addBot(userId: string): { ok: boolean; error?: string } {
    const room = this.getRoomOfUser(userId);
    if (!room) return { ok: false, error: 'Bạn không ở trong phòng nào.' };
    if (room.hostId !== userId) return { ok: false, error: 'Chỉ chủ bàn mới thêm Bot.' };
    if (room.phase === 'playing') return { ok: false, error: 'Đang trong ván đấu.' };

    const emptyIdx = room.seats.findIndex((s) => s === null);
    if (emptyIdx === -1) return { ok: false, error: 'Bàn đã đủ 4 người.' };

    const usedNames = new Set(this.getOccupiedSeats(room).map((s) => s.name));
    const profile = BOT_PROFILES.find((b) => !usedNames.has(b.name)) ?? BOT_PROFILES[emptyIdx % BOT_PROFILES.length];

    room.seats[emptyIdx] = {
      seatIndex: emptyIdx,
      playerId: `bot_${room.code}_${emptyIdx}_${Date.now()}`,
      name: profile.name,
      initials: profile.initials,
      accent: profile.accent,
      isBot: true,
      isReady: true,
      connected: true,
      socketId: null,
      voiceJoined: false,
      micMuted: true,
      isSpeaking: false,
      score: 100000,
      cards: [],
      passed: false,
      declaredSam: false,
      melds: [],
      discards: [],
      eatenIds: [],
    };

    this.addSystemChat(room, `${profile.name} đã vào ghế trống.`);
    this.onRoomBroadcast(room);
    this.onLobbyBroadcast();
    return { ok: true };
  }

  public removeBot(userId: string, seatIndex: number): { ok: boolean; error?: string } {
    const room = this.getRoomOfUser(userId);
    if (!room) return { ok: false, error: 'Bạn không ở trong phòng.' };
    if (room.hostId !== userId) return { ok: false, error: 'Chỉ chủ bàn mới gỡ Bot.' };
    if (room.phase === 'playing') return { ok: false, error: 'Đang trong ván đấu.' };

    const target = room.seats[seatIndex];
    if (!target || !target.isBot) return { ok: false, error: 'Ghế này không phải Bot.' };

    room.seats[seatIndex] = null;
    this.onRoomBroadcast(room);
    this.onLobbyBroadcast();
    return { ok: true };
  }

  public startGame(userId: string): { ok: boolean; error?: string } {
    const room = this.getRoomOfUser(userId);
    if (!room) return { ok: false, error: 'Bạn không ở trong phòng.' };
    if (room.hostId !== userId) return { ok: false, error: 'Chỉ chủ bàn mới bắt đầu ván.' };
    if (room.phase === 'playing') return { ok: false, error: 'Ván đang diễn ra.' };

    const occupied = this.getOccupiedSeats(room);
    if (room.mode === 'baichu') {
      if (occupied.length === 3) {
        return {
          ok: false,
          error: 'Bài Chủ chỉ chơi 1vs1 (2 người) hoặc 2vs2 (4 người) — không hỗ trợ bàn 3 người!',
        };
      }
      if (occupied.length < 2) {
        return {
          ok: false,
          error: 'Bài Chủ cần 2 người (1vs1) hoặc 4 người (2vs2) — hãy mời bạn hoặc bấm + Thêm Bot.',
        };
      }
    } else if (occupied.length < 2) {
      return { ok: false, error: 'Cần ít nhất 2 người (hoặc thêm Bot) để chia bài.' };
    }

    const unready = occupied.filter((s) => !s.isBot && s.playerId !== room.hostId && !s.isReady);
    if (unready.length > 0) {
      return { ok: false, error: `${unready.map((s) => s.name).join(', ')} chưa bấm Sẵn Sàng.` };
    }

    this.clearTimers(room);

    if (room.mode === 'baichu') {
      room.currentTrick = [];
      room.previousTrick = [];
      room.lastPlaySeatIndex = null;
      room.samDecisionPending = false;
      for (const s of occupied) {
        s.passed = false;
        s.declaredSam = false;
        s.melds = [];
        s.discards = [];
        s.eatenIds = [];
      }
      startBaiChuRound(this.asBaiChuContext(room));
      return { ok: true };
    }

    room.baiChu = null;

    const deck = shuffleDeck(createDeck());
    const baseCount = room.mode === 'tlmn' ? 13 : room.mode === 'sam' ? 10 : 9;

    // Pick starting seat
    let starterSeat = occupied[0].seatIndex;
    if (room.lastWinnerSeatIndex !== null && room.seats[room.lastWinnerSeatIndex]) {
      starterSeat = room.lastWinnerSeatIndex;
    }

    let cursor = 0;
    for (const seat of occupied) {
      const take = room.mode === 'phom' && seat.seatIndex === starterSeat ? 10 : baseCount;
      const dealt = deck.slice(cursor, cursor + take);
      cursor += take;
      seat.cards = sortCardsForMode(dealt, room.mode);
      seat.passed = false;
      seat.declaredSam = false;
      seat.melds = [];
      seat.discards = [];
      seat.eatenIds = [];
    }

    // In TLMN first round without prior winner, seat holding 3 spades (or lowest card) leads
    if (room.mode === 'tlmn' && room.lastWinnerSeatIndex === null) {
      const threeSpadesSeat = occupied.find((s) => s.cards.some((c) => c.id === '3-spades'));
      if (threeSpadesSeat) starterSeat = threeSpadesSeat.seatIndex;
    }

    room.phase = 'playing';
    room.roundKey += 1;
    room.turnSeatIndex = starterSeat;
    room.currentTrick = [];
    room.previousTrick = [];
    room.lastPlaySeatIndex = null;
    room.winner = null;
    room.fxEvent = null;
    room.nocDeck = room.mode === 'phom' ? deck.slice(cursor) : [];
    room.phomPhase = room.mode === 'phom' ? 'discard' : 'draw';
    room.samDeclinedIds = new Set(occupied.filter((s) => s.isBot).map((s) => s.playerId));
    room.samDecisionPending =
      room.mode === 'sam' && occupied.some((s) => !s.isBot);

    const modeName = room.mode === 'tlmn' ? 'Tiến Lên MN' : room.mode === 'sam' ? 'Sâm Lốc' : 'Phỏm';
    this.addSystemChat(room, `Bắt đầu ván ${modeName} mới (${occupied.length} người).`);
    this.scheduleTurnTimeoutIfNeeded(room);
    this.onRoomBroadcast(room);
    this.onLobbyBroadcast();
    this.scheduleBotIfNeeded(room);
    return { ok: true };
  }

  public addChat(userId: string, text: string) {
    const room = this.getRoomOfUser(userId);
    if (!room) return;
    const seat = room.seats.find((s) => s?.playerId === userId);
    if (!seat) return;
    const clean = (text || '').trim().slice(0, 180);
    if (!clean) return;

    room.chat.push({
      id: crypto.randomUUID(),
      senderId: userId,
      senderName: seat.name,
      text: clean,
      timestamp: Date.now(),
    });
    if (room.chat.length > 60) room.chat.shift();
    this.onRoomBroadcast(room);
  }

  /* ========================================================================
   * GAME ACTIONS: TLMN & SAM
   * ====================================================================== */

  public handleSamDecision(userId: string, declareSam: boolean): { ok: boolean; error?: string } {
    const room = this.getRoomOfUser(userId);
    if (!room || room.phase !== 'playing' || room.mode !== 'sam' || !room.samDecisionPending) {
      return { ok: false, error: 'Không trong giai đoạn xin Sâm.' };
    }
    const seat = room.seats.find((s) => s?.playerId === userId);
    if (!seat) return { ok: false, error: 'Không tìm thấy ghế.' };

    if (declareSam) {
      seat.declaredSam = true;
      room.samDecisionPending = false;
      room.turnSeatIndex = seat.seatIndex;
      this.setFx(room, 'sam', 'BÁO SÂM!', `${seat.name} xin làng giành quyền đánh trước`);
      this.addSystemChat(room, `${seat.name} đã BÁO SÂM!`);
      this.scheduleTurnTimeoutIfNeeded(room);
      this.onRoomBroadcast(room);
      this.scheduleBotIfNeeded(room);
      return { ok: true };
    }

    room.samDeclinedIds.add(userId);
    const humans = this.getOccupiedSeats(room).filter((s) => !s.isBot);
    if (humans.every((h) => room.samDeclinedIds.has(h.playerId))) {
      room.samDecisionPending = false;
    }
    this.scheduleTurnTimeoutIfNeeded(room);
    this.onRoomBroadcast(room);
    this.scheduleBotIfNeeded(room);
    return { ok: true };
  }

  public handlePlayCards(userId: string, cardIds: string[]): { ok: boolean; error?: string } {
    const room = this.getRoomOfUser(userId);
    if (!room || room.phase !== 'playing' || room.mode === 'phom') {
      return { ok: false, error: 'Phòng không ở trạng thái đánh bài.' };
    }
    if (room.samDecisionPending) {
      return { ok: false, error: 'Đang chờ quyết định Báo Sâm.' };
    }

    const seat = room.seats.find((s) => s?.playerId === userId);
    if (!seat || room.turnSeatIndex !== seat.seatIndex) {
      return { ok: false, error: 'Chưa tới lượt của bạn.' };
    }

    return this.executePlayOnSeat(room, seat, cardIds);
  }

  private executePlayOnSeat(
    room: ServerRoom,
    seat: ServerSeat,
    cardIds: string[]
  ): { ok: boolean; error?: string } {
    const idSet = new Set(cardIds);
    const playedCards = seat.cards.filter((c) => idSet.has(c.id));
    if (playedCards.length !== cardIds.length || playedCards.length === 0) {
      return { ok: false, error: 'Lá bài chọn không hợp lệ.' };
    }

    const prevTrick =
      room.currentTrick.length > 0 && room.lastPlaySeatIndex !== seat.seatIndex
        ? room.currentTrick
        : null;
    const evalRes =
      room.mode === 'tlmn'
        ? canBeatTlmn(playedCards, prevTrick)
        : canBeatSam(playedCards, prevTrick);

    if (!evalRes.valid || !evalRes.combo) {
      return { ok: false, error: 'Bộ bài chưa hợp lệ hoặc chưa thắng được bài trên bàn.' };
    }

    seat.cards = seat.cards.filter((c) => !idSet.has(c.id));
    seat.passed = false;

    room.previousTrick = room.currentTrick;
    room.currentTrick = sortCardsForMode(playedCards, room.mode);
    room.lastPlaySeatIndex = seat.seatIndex;

    // Check win
    if (seat.cards.length === 0) {
      this.finishTlmnOrSamRound(room, seat);
      return { ok: true };
    }

    if (evalRes.isChop) {
      this.setFx(room, 'slam', 'CHẶT HEO!', `${seat.name} tung ${evalRes.combo.label}`);
    } else if (
      evalRes.combo.type === 'quad' ||
      evalRes.combo.type === 'doubleSeq3' ||
      evalRes.combo.type === 'doubleSeq4'
    ) {
      this.setFx(room, 'slam', evalRes.combo.label.toUpperCase(), `${seat.name} ra đòn mạnh`);
    }

    if (room.mode === 'sam' && seat.cards.length === 1) {
      this.setFx(room, 'sam', 'BÁO 1 LÁ!', `${seat.name} chỉ còn 1 lá`);
    }

    this.advanceTlmnTurn(room, seat.seatIndex);
    this.scheduleTurnTimeoutIfNeeded(room);
    this.onRoomBroadcast(room);
    this.scheduleBotIfNeeded(room);
    return { ok: true };
  }

  public handlePassTurn(userId: string): { ok: boolean; error?: string } {
    const room = this.getRoomOfUser(userId);
    if (!room || room.phase !== 'playing' || room.mode === 'phom') {
      return { ok: false, error: 'Không thể bỏ lượt lúc này.' };
    }
    const seat = room.seats.find((s) => s?.playerId === userId);
    if (!seat || room.turnSeatIndex !== seat.seatIndex) {
      return { ok: false, error: 'Chưa tới lượt của bạn.' };
    }
    return this.executePassOnSeat(room, seat);
  }

  private executePassOnSeat(room: ServerRoom, seat: ServerSeat): { ok: boolean; error?: string } {
    if (room.currentTrick.length === 0 || room.lastPlaySeatIndex === seat.seatIndex) {
      return { ok: false, error: 'Bạn đang mở vòng mới, không thể bỏ lượt.' };
    }
    seat.passed = true;
    this.advanceTlmnTurn(room, seat.seatIndex);
    this.scheduleTurnTimeoutIfNeeded(room);
    this.onRoomBroadcast(room);
    this.scheduleBotIfNeeded(room);
    return { ok: true };
  }

  private advanceTlmnTurn(room: ServerRoom, fromIndex: number) {
    for (let step = 1; step <= 4; step++) {
      const idx = (fromIndex + step) % 4;
      const candidate = room.seats[idx];
      if (!candidate) continue;

      if (idx === room.lastPlaySeatIndex) {
        for (const s of this.getOccupiedSeats(room)) {
          s.passed = false;
        }
        room.previousTrick = room.currentTrick;
        room.currentTrick = [];
        room.lastPlaySeatIndex = null;
        room.turnSeatIndex = idx;
        return;
      }

      if (!candidate.passed && candidate.cards.length > 0) {
        room.turnSeatIndex = idx;
        return;
      }
    }
  }

  private finishTlmnOrSamRound(room: ServerRoom, winnerSeat: ServerSeat) {
    this.clearTimers(room);
    const occupied = this.getOccupiedSeats(room);
    const baseStake = 5000;
    const standings: { name: string; points: number; delta: number }[] = [];
    let totalPot = 0;

    for (const s of occupied) {
      if (s.seatIndex === winnerSeat.seatIndex) continue;
      const loss = s.cards.length * baseStake;
      totalPot += loss;
      if (!s.isBot) {
        s.score = authStore.updateUserScore(s.playerId, -loss, false);
      } else {
        s.score = Math.max(0, s.score - loss);
      }
      standings.push({ name: s.name, points: s.cards.length, delta: -loss });
    }

    if (!winnerSeat.isBot) {
      winnerSeat.score = authStore.updateUserScore(winnerSeat.playerId, totalPot, true);
    } else {
      winnerSeat.score += totalPot;
    }
    standings.unshift({ name: winnerSeat.name, points: 0, delta: totalPot });

    room.phase = 'ended';
    room.turnSeatIndex = null;
    room.lastWinnerSeatIndex = winnerSeat.seatIndex;
    room.winner = {
      seatIndex: winnerSeat.seatIndex,
      name: winnerSeat.name,
      reason: room.mode === 'tlmn' ? 'Tới nhất Tiến Lên Miền Nam' : 'Về nhất Sâm Lốc',
      standings,
    };
    this.setFx(room, 'win', 'CHIẾN THẮNG!', `${winnerSeat.name} đã hết bài`);
    this.addSystemChat(room, `${winnerSeat.name} thắng ván (+${totalPot.toLocaleString('vi-VN')} đ).`);

    for (const s of occupied) {
      s.isReady = s.playerId === room.hostId || s.isBot;
    }

    this.onRoomBroadcast(room);
    this.onLobbyBroadcast();
  }

  /* ========================================================================
   * GAME ACTIONS: PHOM (TA LA)
   * ====================================================================== */

  public handlePhomDraw(userId: string): { ok: boolean; error?: string } {
    const room = this.getRoomOfUser(userId);
    if (!room || room.phase !== 'playing' || room.mode !== 'phom') {
      return { ok: false, error: 'Phòng không ở chế độ Phỏm.' };
    }
    const seat = room.seats.find((s) => s?.playerId === userId);
    if (!seat || room.turnSeatIndex !== seat.seatIndex || room.phomPhase !== 'draw') {
      return { ok: false, error: 'Chưa tới lượt bốc Nọc của bạn.' };
    }
    if (room.nocDeck.length === 0) {
      return { ok: false, error: 'Nọc đã hết bài.' };
    }

    const [drawn, ...rest] = room.nocDeck;
    room.nocDeck = rest;
    seat.cards = sortCardsForMode([...seat.cards, drawn], 'phom');
    room.phomPhase = 'discard';
    this.scheduleTurnTimeoutIfNeeded(room);
    this.onRoomBroadcast(room);
    return { ok: true };
  }

  public handlePhomEat(userId: string): { ok: boolean; error?: string } {
    const room = this.getRoomOfUser(userId);
    if (!room || room.phase !== 'playing' || room.mode !== 'phom') {
      return { ok: false, error: 'Phòng không ở chế độ Phỏm.' };
    }
    const seat = room.seats.find((s) => s?.playerId === userId);
    if (!seat || room.turnSeatIndex !== seat.seatIndex || room.phomPhase !== 'draw') {
      return { ok: false, error: 'Chưa tới lượt ăn bài của bạn.' };
    }

    const upstream = this.prevOccupiedSeat(room, seat.seatIndex);
    if (!upstream || upstream.discards.length === 0) {
      return { ok: false, error: 'Cửa trên chưa có lá rác để ăn.' };
    }

    const candidate = upstream.discards[upstream.discards.length - 1];
    if (!canEatPhomCard(seat.cards, candidate)) {
      return { ok: false, error: 'Lá bài này chưa tạo được Phỏm mới trên tay bạn.' };
    }

    upstream.discards.pop();
    seat.cards = sortCardsForMode([...seat.cards, candidate], 'phom');
    seat.eatenIds.push(candidate.id);
    room.phomPhase = 'discard';
    this.setFx(room, 'phom', 'ĂN BÀI!', `${seat.name} ăn bài ghép Phỏm`);
    this.scheduleTurnTimeoutIfNeeded(room);
    this.onRoomBroadcast(room);
    return { ok: true };
  }

  public handlePhomDiscard(userId: string, cardId: string): { ok: boolean; error?: string } {
    const room = this.getRoomOfUser(userId);
    if (!room || room.phase !== 'playing' || room.mode !== 'phom') {
      return { ok: false, error: 'Phòng không ở chế độ Phỏm.' };
    }
    const seat = room.seats.find((s) => s?.playerId === userId);
    if (!seat || room.turnSeatIndex !== seat.seatIndex || room.phomPhase !== 'discard') {
      return { ok: false, error: 'Chưa tới lượt đánh bài rác.' };
    }
    return this.executePhomDiscardOnSeat(room, seat, cardId);
  }

  private executePhomDiscardOnSeat(
    room: ServerRoom,
    seat: ServerSeat,
    cardId: string
  ): { ok: boolean; error?: string } {
    const card = seat.cards.find((c) => c.id === cardId);
    if (!card) return { ok: false, error: 'Không tìm thấy lá bài.' };
    if (seat.eatenIds.includes(card.id) && seat.cards.length > 1) {
      return { ok: false, error: 'Không được đánh lại lá bài vừa ăn.' };
    }

    seat.cards = seat.cards.filter((c) => c.id !== cardId);
    seat.discards.push(card);

    // Auto-check 4-discard completion or empty nocDeck
    const occupied = this.getOccupiedSeats(room);
    const allFourDiscards = occupied.every((s) => s.discards.length >= 4);
    if (allFourDiscards || room.nocDeck.length === 0) {
      this.finishPhomRound(room);
      return { ok: true };
    }

    const nextIdx = this.nextOccupiedSeat(room, seat.seatIndex, true);
    room.turnSeatIndex = nextIdx;
    room.phomPhase = 'draw';
    this.scheduleTurnTimeoutIfNeeded(room);
    this.onRoomBroadcast(room);
    this.scheduleBotIfNeeded(room);
    return { ok: true };
  }

  public handlePhomMeld(userId: string): { ok: boolean; error?: string } {
    const room = this.getRoomOfUser(userId);
    if (!room || room.phase !== 'playing' || room.mode !== 'phom') {
      return { ok: false, error: 'Phòng không ở chế độ Phỏm.' };
    }
    const seat = room.seats.find((s) => s?.playerId === userId);
    if (!seat) return { ok: false, error: 'Không tìm thấy ghế.' };

    const { melds, meldCardIds } = detectPhomSets(seat.cards);
    if (melds.length === 0) {
      return { ok: false, error: 'Bạn chưa có bộ Phỏm hợp lệ để hạ.' };
    }

    seat.cards = seat.cards.filter((c) => !meldCardIds.has(c.id));
    seat.melds.push(...melds);

    if (seat.cards.length === 0) {
      this.finishPhomRound(room, seat);
      return { ok: true };
    }

    this.setFx(room, 'phom', 'HẠ PHỎM!', `${seat.name} hạ ${melds.length} bộ Phỏm`);
    this.onRoomBroadcast(room);
    return { ok: true };
  }

  private finishPhomRound(room: ServerRoom, instantWinner?: ServerSeat) {
    this.clearTimers(room);
    const occupied = this.getOccupiedSeats(room);

    // Auto-detect remaining melds on hand for point calculation
    const scored = occupied.map((s) => {
      const { melds, deadwood } = detectPhomSets(s.cards);
      if (melds.length > 0 && s.melds.length === 0) {
        s.melds.push(...melds);
      }
      const hasAnyMeld = s.melds.length > 0;
      const pts = hasAnyMeld ? calcPhomPoints(deadwood) : 999; // Cháy = 999
      return { seat: s, pts, rawPts: calcPhomPoints(deadwood), burned: !hasAnyMeld };
    });

    let champ = instantWinner;
    if (!champ) {
      scored.sort((a, b) => a.pts - b.pts);
      champ = scored[0].seat;
    }

    const standings: { name: string; points: number; delta: number }[] = [];
    let pot = 0;

    for (const item of scored) {
      if (item.seat.seatIndex === champ.seatIndex) continue;
      const penalty = instantWinner ? 30000 : item.burned ? 25000 : 10000;
      pot += penalty;
      if (!item.seat.isBot) {
        item.seat.score = authStore.updateUserScore(item.seat.playerId, -penalty, false);
      } else {
        item.seat.score = Math.max(0, item.seat.score - penalty);
      }
      standings.push({
        name: item.seat.name,
        points: item.rawPts,
        delta: -penalty,
      });
    }

    if (!champ.isBot) {
      champ.score = authStore.updateUserScore(champ.playerId, pot, true);
    } else {
      champ.score += pot;
    }
    const champScored = scored.find((x) => x.seat.seatIndex === champ!.seatIndex);
    standings.unshift({
      name: champ.name,
      points: champScored?.rawPts ?? 0,
      delta: pot,
    });

    room.phase = 'ended';
    room.phomPhase = 'ended';
    room.turnSeatIndex = null;
    room.lastWinnerSeatIndex = champ.seatIndex;
    room.winner = {
      seatIndex: champ.seatIndex,
      name: champ.name,
      reason: instantWinner
        ? 'Ù Phỏm — 0 điểm rác!'
        : `Hạ bài tổng kết · ${champScored?.rawPts ?? 0} điểm`,
      standings,
    };

    this.setFx(
      room,
      'win',
      instantWinner ? 'Ù PHỎM!' : 'HẠ BÀI!',
      `${champ.name} về nhất (+${pot.toLocaleString('vi-VN')} đ)`
    );
    this.addSystemChat(room, `${champ.name} thắng ván Phỏm (+${pot.toLocaleString('vi-VN')} đ).`);

    for (const s of occupied) {
      s.isReady = s.playerId === room.hostId || s.isBot;
    }

    this.onRoomBroadcast(room);
    this.onLobbyBroadcast();
  }

  /* ========================================================================
   * BOT TURN SCHEDULER (Only for Bot seats added by host)
   * ====================================================================== */

  private scheduleTurnTimeoutIfNeeded(room: ServerRoom) {
    if (room.turnTimer) {
      clearTimeout(room.turnTimer);
      room.turnTimer = null;
    }
    room.turnEndsAt = null;
    if (room.phase !== 'playing' || room.mode === 'baichu') return;
    const limitSec = room.timeSettings.turnTimeLimitSec;
    if (limitSec === null) return;

    if (room.mode === 'sam' && room.samDecisionPending) {
      room.turnEndsAt = Date.now() + limitSec * 1000;
      room.turnTimer = setTimeout(() => {
        if (room.phase !== 'playing' || room.mode !== 'sam' || !room.samDecisionPending) return;
        room.samDecisionPending = false;
        room.turnEndsAt = null;
        this.addSystemChat(room, 'Hết thời gian Báo Sâm — bắt đầu đánh vòng đầu.');
        this.scheduleTurnTimeoutIfNeeded(room);
        this.onRoomBroadcast(room);
        this.scheduleBotIfNeeded(room);
      }, limitSec * 1000);
      return;
    }

    if (room.turnSeatIndex === null) return;
    const seat = room.seats[room.turnSeatIndex];
    if (!seat || seat.isBot) return;

    const targetSeatIdx = seat.seatIndex;
    room.turnEndsAt = Date.now() + limitSec * 1000;
    room.turnTimer = setTimeout(() => {
      if (room.phase !== 'playing' || room.turnSeatIndex !== targetSeatIdx) return;

      if (room.mode === 'phom') {
        if (room.phomPhase === 'draw') {
          if (room.nocDeck.length === 0) {
            this.finishPhomRound(room);
            return;
          }
          const [drawn, ...rest] = room.nocDeck;
          room.nocDeck = rest;
          seat.cards = sortCardsForMode([...seat.cards, drawn], 'phom');
          room.phomPhase = 'discard';
        }
        const discard = pickBotPhomDiscard(seat.cards, seat.eatenIds);
        this.addSystemChat(room, `${seat.name} hết giờ — tự động đánh lá rác.`);
        this.executePhomDiscardOnSeat(room, seat, discard.id);
        return;
      }

      if (room.mode !== 'tlmn' && room.mode !== 'sam') return;
      const prevTrick =
        room.currentTrick.length > 0 && room.lastPlaySeatIndex !== seat.seatIndex
          ? room.currentTrick
          : null;
      if (prevTrick) {
        this.addSystemChat(room, `${seat.name} hết giờ — tự động bỏ lượt.`);
        this.executePassOnSeat(room, seat);
      } else {
        const move = pickBotMove(seat.cards, null, room.mode);
        if (move) {
          this.addSystemChat(room, `${seat.name} hết giờ — tự động đánh mở vòng.`);
          this.executePlayOnSeat(room, seat, move.map((c) => c.id));
        }
      }
    }, limitSec * 1000);
  }

  private scheduleBotIfNeeded(room: ServerRoom) {
    if (room.phase !== 'playing' || room.mode === 'baichu' || room.turnSeatIndex === null) return;
    if (room.mode === 'sam' && room.samDecisionPending) return;

    const seat = room.seats[room.turnSeatIndex];
    if (!seat || !seat.isBot) return;

    if (room.botTimer) clearTimeout(room.botTimer);
    room.botTimer = setTimeout(() => {
      if (room.phase !== 'playing' || room.turnSeatIndex !== seat.seatIndex) return;

      if (room.mode === 'phom') {
        if (room.phomPhase === 'draw') {
          if (room.nocDeck.length === 0) {
            this.finishPhomRound(room);
            return;
          }
          const [drawn, ...rest] = room.nocDeck;
          room.nocDeck = rest;
          seat.cards = sortCardsForMode([...seat.cards, drawn], 'phom');
          room.phomPhase = 'discard';
        }
        const discard = pickBotPhomDiscard(seat.cards, seat.eatenIds);
        this.executePhomDiscardOnSeat(room, seat, discard.id);
        return;
      }

      if (room.mode !== 'tlmn' && room.mode !== 'sam') return;
      const prevTrick =
        room.currentTrick.length > 0 && room.lastPlaySeatIndex !== seat.seatIndex
          ? room.currentTrick
          : null;
      const move = pickBotMove(seat.cards, prevTrick, room.mode);
      if (move) {
        this.executePlayOnSeat(room, seat, move.map((c) => c.id));
      } else {
        this.executePassOnSeat(room, seat);
      }
    }, 820);
  }

  private asBaiChuContext(room: ServerRoom): BaiChuRoomContext {
    const self = this;
    return {
      get hostId() {
        return room.hostId;
      },
      get phase() {
        return room.phase;
      },
      set phase(v) {
        room.phase = v;
      },
      get roundKey() {
        return room.roundKey;
      },
      set roundKey(v) {
        room.roundKey = v;
      },
      get seats() {
        return room.seats;
      },
      get turnSeatIndex() {
        return room.turnSeatIndex;
      },
      set turnSeatIndex(v) {
        room.turnSeatIndex = v;
      },
      get turnEndsAt() {
        return room.turnEndsAt;
      },
      set turnEndsAt(v) {
        room.turnEndsAt = v;
      },
      get timeSettings() {
        return room.timeSettings;
      },
      get nocDeck() {
        return room.nocDeck;
      },
      set nocDeck(v) {
        room.nocDeck = v;
      },
      get winner() {
        return room.winner;
      },
      set winner(v) {
        room.winner = v;
      },
      get lastBaiChuFirstSeatIndex() {
        return room.lastBaiChuFirstSeatIndex;
      },
      set lastBaiChuFirstSeatIndex(v) {
        room.lastBaiChuFirstSeatIndex = v;
      },
      get baiChu() {
        return room.baiChu;
      },
      set baiChu(v) {
        room.baiChu = v;
      },
      get botTimer() {
        return room.botTimer;
      },
      set botTimer(v) {
        room.botTimer = v;
      },
      get takingTimer() {
        return room.takingTimer;
      },
      set takingTimer(v) {
        room.takingTimer = v;
      },
      get turnTimer() {
        return room.turnTimer;
      },
      set turnTimer(v) {
        room.turnTimer = v;
      },
      clearTimers: () => self.clearTimers(room),
      setFx: (t, title, sub) => self.setFx(room, t, title, sub),
      addSystemChat: (text) => self.addSystemChat(room, text),
      broadcastRoom: () => self.onRoomBroadcast(room),
      broadcastLobby: () => self.onLobbyBroadcast(),
    };
  }

  public baiChuReadyDraw(userId: string) {
    const room = this.getRoomOfUser(userId);
    if (!room || room.mode !== 'baichu') return { ok: false, error: 'Không ở phòng Bài Chủ.' };
    return handleBaiChuReadyDraw(this.asBaiChuContext(room), userId);
  }

  public baiChuPickDraw(userId: string, pickedNumber: number) {
    const room = this.getRoomOfUser(userId);
    if (!room || room.mode !== 'baichu') return { ok: false, error: 'Không ở phòng Bài Chủ.' };
    return handleBaiChuPickDraw(this.asBaiChuContext(room), userId, pickedNumber);
  }

  public baiChuCedeToTeammate(userId: string) {
    const room = this.getRoomOfUser(userId);
    if (!room || room.mode !== 'baichu') return { ok: false, error: 'Không ở phòng Bài Chủ.' };
    return handleBaiChuCedeToTeammate(this.asBaiChuContext(room), userId);
  }

  public baiChuChooseDirection(userId: string, direction: 1 | -1) {
    const room = this.getRoomOfUser(userId);
    if (!room || room.mode !== 'baichu') return { ok: false, error: 'Không ở phòng Bài Chủ.' };
    return handleBaiChuChooseDirection(this.asBaiChuContext(room), userId, direction);
  }

  public baiChuAttack(userId: string, cardIds: string[]) {
    const room = this.getRoomOfUser(userId);
    if (!room || room.mode !== 'baichu') return { ok: false, error: 'Không ở phòng Bài Chủ.' };
    return handleBaiChuAttack(this.asBaiChuContext(room), userId, cardIds);
  }

  public baiChuPassAttack(userId: string) {
    const room = this.getRoomOfUser(userId);
    if (!room || room.mode !== 'baichu') return { ok: false, error: 'Không ở phòng Bài Chủ.' };
    return handleBaiChuPassAttack(this.asBaiChuContext(room), userId);
  }

  public baiChuDefend(userId: string, boutId: string | undefined, cardId: string) {
    const room = this.getRoomOfUser(userId);
    if (!room || room.mode !== 'baichu') return { ok: false, error: 'Không ở phòng Bài Chủ.' };
    return handleBaiChuDefend(this.asBaiChuContext(room), userId, boutId, cardId);
  }

  public baiChuDefendMulti(userId: string, defenses: { boutId?: string; cardId: string }[]) {
    const room = this.getRoomOfUser(userId);
    if (!room || room.mode !== 'baichu') return { ok: false, error: 'Không ở phòng Bài Chủ.' };
    return handleBaiChuDefendMulti(this.asBaiChuContext(room), userId, defenses);
  }

  public baiChuDoneAttack(userId: string) {
    const room = this.getRoomOfUser(userId);
    if (!room || room.mode !== 'baichu') return { ok: false, error: 'Không ở phòng Bài Chủ.' };
    return handleBaiChuDoneAttack(this.asBaiChuContext(room), userId);
  }

  public baiChuTake(userId: string) {
    const room = this.getRoomOfUser(userId);
    if (!room || room.mode !== 'baichu') return { ok: false, error: 'Không ở phòng Bài Chủ.' };
    return handleBaiChuTake(this.asBaiChuContext(room), userId);
  }

  public baiChuPileOn(userId: string, cardIds: string[]) {
    const room = this.getRoomOfUser(userId);
    if (!room || room.mode !== 'baichu') return { ok: false, error: 'Không ở phòng Bài Chủ.' };
    return handleBaiChuPileOn(this.asBaiChuContext(room), userId, cardIds);
  }

  public baiChuDonePile(userId: string) {
    const room = this.getRoomOfUser(userId);
    if (!room || room.mode !== 'baichu') return { ok: false, error: 'Không ở phòng Bài Chủ.' };
    return handleBaiChuDonePile(this.asBaiChuContext(room), userId);
  }

  public baiChuTeammateChoice(userId: string, choice: 'continue' | 'surrender') {
    const room = this.getRoomOfUser(userId);
    if (!room || room.mode !== 'baichu') return { ok: false, error: 'Không ở phòng Bài Chủ.' };
    return handleBaiChuTeammateChoice(this.asBaiChuContext(room), userId, choice);
  }

  /* ========================================================================
   * VOICE STATE HELPERS
   * ====================================================================== */

  public setVoiceState(
    userId: string,
    patch: Partial<{ voiceJoined: boolean; micMuted: boolean; isSpeaking: boolean }>
  ): ServerRoom | null {
    const room = this.getRoomOfUser(userId);
    if (!room) return null;
    const seat = room.seats.find((s) => s?.playerId === userId);
    if (!seat) return null;
    Object.assign(seat, patch);
    this.onRoomBroadcast(room);
    return room;
  }
}

export const roomManager = new RoomManager();
