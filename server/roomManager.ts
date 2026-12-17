import crypto from 'node:crypto';
import type { Card, FxBurst, GameMode } from '../src/types/card';
import type {
  ChatMessage,
  ClientRoomState,
  ClientSeatView,
  ClientSpectatorView,
  MatchChampionSummary,
  PendingSeatSwap,
  RoomMatchSettings,
  RoomSummary,
  RoomTimeSettings,
  TimePreset,
  UserProfile,
  WinnerSummary,
} from '../src/types/multiplayer';
import { DEFAULT_MATCH_SETTINGS, DEFAULT_TIME_SETTINGS } from '../src/types/multiplayer';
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
  beginBaiChuDrawOrder,
  buildBaiChuClientView,
  handleBaiChuAllyAsk,
  handleBaiChuAllyRespond,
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
  handleBaiChuSetCoAttack,
  handleBaiChuTake,
  handleBaiChuTeammateChoice,
  scheduleBaiChuBotIfNeeded,
  scheduleBaiChuTurnTimeout,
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
  botControlled: boolean;
  leftMidGame: boolean;
  isReady: boolean;
  connected: boolean;
  socketId: string | null;
  voiceJoined: boolean;
  micMuted: boolean;
  isSpeaking: boolean;
  score: number;
  matchPoints: number;
  cards: Card[];
  passed: boolean;
  declaredSam: boolean;
  melds: Card[][];
  discards: Card[];
  eatenIds: string[];
}

interface ServerSpectator {
  playerId: string;
  name: string;
  initials: string;
  accent: string;
  connected: boolean;
  socketId: string | null;
  voiceJoined: boolean;
  micMuted: boolean;
  isSpeaking: boolean;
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
  spectators: ServerSpectator[];
  pendingSeatSwap: PendingSeatSwap | null;
  turnSeatIndex: number | null;
  turnEndsAt: number | null;
  timeSettings: RoomTimeSettings;
  matchSettings: RoomMatchSettings;
  matchRoundNumber: number;
  matchTeamPoints: [number, number];
  matchChampion: MatchChampionSummary | null;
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
  phaseTimer: NodeJS.Timeout | null;
  fxTimer: NodeJS.Timeout | null;
  takingTimer: NodeJS.Timeout | null;
  turnTimer: NodeJS.Timeout | null;
  disconnectBotTimers: Map<string, NodeJS.Timeout>;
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

function sanitizeMatchSettings(raw?: Partial<RoomMatchSettings> | null): RoomMatchSettings {
  if (!raw) return { ...DEFAULT_MATCH_SETTINGS };
  let targetPoints: number | null = DEFAULT_MATCH_SETTINGS.targetPoints;
  if (raw.targetPoints === null) {
    targetPoints = null;
  } else if (raw.targetPoints !== undefined) {
    const n = Math.round(Number(raw.targetPoints));
    targetPoints = Number.isFinite(n) && n >= 1 ? Math.min(100, n) : null;
  }
  return {
    targetPoints,
    allowSpectatorReveal: Boolean(raw.allowSpectatorReveal),
    fastTempo: raw.fastTempo !== undefined ? Boolean(raw.fastTempo) : DEFAULT_MATCH_SETTINGS.fastTempo,
  };
}

const BOT_PROFILES = [
  { name: 'Bot Minh Anh', initials: 'MA', accent: 'linear-gradient(135deg, #0ea5e9, #0369a1)' },
  { name: 'Bot Hoàng Long', initials: 'HL', accent: 'linear-gradient(135deg, #8b5cf6, #5b21b6)' },
  { name: 'Bot Bảo Ngọc', initials: 'BN', accent: 'linear-gradient(135deg, #ec4899, #9d174d)' },
];

export type StateBroadcastFn = (room: ServerRoom) => void;
export type LobbyBroadcastFn = () => void;
export type ForceLeaveFn = (socketIds: string[]) => void;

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
  private onForceLeaveSockets: ForceLeaveFn = () => {};

  public setBroadcasters(
    onRoom: StateBroadcastFn,
    onLobby: LobbyBroadcastFn,
    onForceLeave: ForceLeaveFn = () => {}
  ) {
    this.onRoomBroadcast = onRoom;
    this.onLobbyBroadcast = onLobby;
    this.onForceLeaveSockets = onForceLeave;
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
    if (room.phaseTimer) {
      clearTimeout(room.phaseTimer);
      room.phaseTimer = null;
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
    for (const timer of room.disconnectBotTimers.values()) {
      clearTimeout(timer);
    }
    room.disconnectBotTimers.clear();
    room.turnEndsAt = null;
  }

  private isAutoBotSeat(seat: ServerSeat | null | undefined): boolean {
    return Boolean(seat && (seat.isBot || seat.botControlled));
  }

  private cleanupLeftMidGameSeats(room: ServerRoom) {
    for (let i = 0; i < room.seats.length; i++) {
      if (room.seats[i]?.leftMidGame) {
        room.seats[i] = null;
      }
    }
  }

  private clearDisconnectBotTimer(room: ServerRoom, playerId: string) {
    const timer = room.disconnectBotTimers.get(playerId);
    if (timer) {
      clearTimeout(timer);
      room.disconnectBotTimers.delete(playerId);
    }
  }

  private scheduleDisconnectBotTakeover(room: ServerRoom, seat: ServerSeat) {
    if (room.phase !== 'playing' || seat.isBot || seat.connected || seat.botControlled) return;
    this.clearDisconnectBotTimer(room, seat.playerId);
    const timer = setTimeout(() => {
      room.disconnectBotTimers.delete(seat.playerId);
      this.activateBotTakeover(room, seat, 'auto');
    }, 8000);
    room.disconnectBotTimers.set(seat.playerId, timer);
  }

  private activateBotTakeover(
    room: ServerRoom,
    seat: ServerSeat,
    reason: 'auto' | 'host' | 'leave'
  ) {
    if (room.phase !== 'playing' || seat.isBot || seat.botControlled) return;
    if (reason !== 'leave' && seat.connected) return;
    this.clearDisconnectBotTimer(room, seat.playerId);
    seat.botControlled = true;
    if (reason !== 'leave') {
      this.addSystemChat(room, `🤖 ${seat.name} mất mạng — Bot đang đánh thay cho tới khi quay lại!`);
    }

    if (room.mode === 'sam' && room.samDecisionPending) {
      room.samDeclinedIds.add(seat.playerId);
      const activeHumans = this.getOccupiedSeats(room).filter((s) => !this.isAutoBotSeat(s));
      if (activeHumans.every((h) => room.samDeclinedIds.has(h.playerId))) {
        room.samDecisionPending = false;
      }
    }

    if (room.mode === 'baichu' && room.baiChu?.phase === 'inspect-hand') {
      const bc = room.baiChu;
      const remainingHumans = bc.activeSeatIndices.filter((idx) => {
        const s = room.seats[idx];
        return s && !s.isBot && !s.botControlled;
      });
      if (remainingHumans.every((idx) => bc.inspectReadySeats.has(idx))) {
        beginBaiChuDrawOrder(this.asBaiChuContext(room));
        return;
      }
    }

    this.onRoomBroadcast(room);
    if (room.mode === 'baichu') {
      const ctx = this.asBaiChuContext(room);
      scheduleBaiChuTurnTimeout(ctx);
      scheduleBaiChuBotIfNeeded(ctx);
    } else {
      this.scheduleTurnTimeoutIfNeeded(room);
      this.scheduleBotIfNeeded(room);
    }
  }

  public enableBotTakeoverForSeat(
    hostUserId: string,
    seatIndex: number
  ): { ok: boolean; error?: string } {
    const room = this.getRoomOfUser(hostUserId);
    if (!room) return { ok: false, error: 'Bạn không ở trong phòng.' };
    if (room.hostId !== hostUserId) return { ok: false, error: 'Chỉ chủ bàn mới kích hoạt Bot đánh thay.' };
    if (room.phase !== 'playing') return { ok: false, error: 'Chỉ dùng được khi ván đấu đang diễn ra.' };
    const seat = room.seats[seatIndex];
    if (!seat || seat.isBot) return { ok: false, error: 'Ghế không hợp lệ.' };
    if (seat.connected) return { ok: false, error: 'Người chơi này vẫn đang kết nối.' };
    if (seat.botControlled) return { ok: false, error: 'Bot đã đang đánh thay ghế này rồi.' };
    this.activateBotTakeover(room, seat, 'host');
    return { ok: true };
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
        playerCount: this.getOccupiedSeats(r).filter((s) => r.phase === 'playing' || !s.leftMidGame).length,
        maxPlayers: 4,
        spectatorCount: r.spectators.length,
        phase: r.phase,
        hasPassword: r.password.length > 0,
        timeSettings: r.timeSettings,
        matchSettings: r.matchSettings,
      });
    }
    return list;
  }

  public buildClientRoomView(room: ServerRoom, viewerId: string): ClientRoomState {
    const mySeat = room.seats.find((s) => s?.playerId === viewerId);
    const isSpectator = !mySeat && room.spectators.some((s) => s.playerId === viewerId);
    const mySeatIndex = mySeat ? mySeat.seatIndex : -1;

    const seats: (ClientSeatView | null)[] = room.seats.map((seat) => {
      if (!seat) return null;
      const revealCards = isSpectator
        ? room.phase === 'ended' || room.matchSettings.allowSpectatorReveal
        : seat.playerId === viewerId || room.phase === 'ended';
      return {
        seatIndex: seat.seatIndex,
        playerId: seat.playerId,
        name: seat.name,
        initials: seat.initials,
        accent: seat.accent,
        isBot: seat.isBot,
        botControlled: seat.botControlled,
        isHost: seat.playerId === room.hostId,
        isReady: seat.isReady,
        connected: seat.connected,
        voiceJoined: seat.voiceJoined,
        micMuted: seat.micMuted,
        isSpeaking: seat.isSpeaking,
        score: seat.score,
        matchPoints: seat.matchPoints,
        cardCount: seat.cards.length,
        cards: revealCards ? seat.cards : [],
        passed: seat.passed,
        declaredSam: seat.declaredSam,
        melds: seat.melds,
        discards: seat.discards,
        eatenIds: seat.playerId === viewerId ? seat.eatenIds : [],
      };
    });

    const spectators: ClientSpectatorView[] = room.spectators.map((sp) => ({
      playerId: sp.playerId,
      name: sp.name,
      initials: sp.initials,
      accent: sp.accent,
      connected: sp.connected,
      voiceJoined: sp.voiceJoined,
      micMuted: sp.micMuted,
      isSpeaking: sp.isSpeaking,
    }));

    return {
      code: room.code,
      name: room.name,
      mode: room.mode,
      phase: room.phase,
      hostId: room.hostId,
      roundKey: room.roundKey,
      mySeatIndex,
      isSpectator,
      seats,
      spectators,
      pendingSeatSwap: room.pendingSeatSwap,
      turnSeatIndex: room.turnSeatIndex,
      turnEndsAt: room.turnEndsAt,
      timeSettings: room.timeSettings,
      matchSettings: room.matchSettings,
      matchRoundNumber: room.matchRoundNumber,
      matchTeamPoints: room.matchTeamPoints,
      matchChampion: room.matchChampion,
      currentTrick: room.currentTrick,
      previousTrick: room.previousTrick,
      lastPlaySeatIndex: room.lastPlaySeatIndex,
      samDecisionPending: room.samDecisionPending,
      samDeclinedIds: Array.from(room.samDeclinedIds),
      nocCount: room.nocDeck.length,
      phomPhase: room.phomPhase,
      baiChu: buildBaiChuClientView(room.baiChu, mySeatIndex),
      fxEvent: room.fxEvent,
      winner: room.winner,
      chat: room.chat,
    };
  }

  public createRoom(
    user: UserProfile,
    socketId: string,
    opts: {
      name?: string;
      mode?: GameMode;
      password?: string;
      timeSettings?: Partial<RoomTimeSettings>;
      matchSettings?: Partial<RoomMatchSettings>;
    }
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
      botControlled: false,
      leftMidGame: false,
      isReady: true,
      connected: true,
      socketId,
      voiceJoined: false,
      micMuted: false,
      isSpeaking: false,
      score: user.score,
      matchPoints: 0,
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
      spectators: [],
      pendingSeatSwap: null,
      turnSeatIndex: null,
      turnEndsAt: null,
      timeSettings: sanitizeTimeSettings(opts.timeSettings),
      matchSettings: sanitizeMatchSettings(opts.matchSettings),
      matchRoundNumber: 0,
      matchTeamPoints: [0, 0],
      matchChampion: null,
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
      phaseTimer: null,
      fxTimer: null,
      takingTimer: null,
      turnTimer: null,
      disconnectBotTimers: new Map(),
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
    opts: { code: string; password?: string; spectate?: boolean }
  ):
    | { ok: true; room: ServerRoom; reconnected: boolean; asSpectator: boolean; autoSpectated: boolean }
    | { ok: false; error: string } {
    const code = (opts.code || '').trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) {
      return { ok: false, error: `Không tìm thấy phòng ${code}.` };
    }

    // Reconnect if already seated in this room (ignoring seats abandoned mid-game)
    const existingSeat = room.seats.find((s) => s?.playerId === user.id && !s.leftMidGame);
    if (existingSeat) {
      this.clearDisconnectBotTimer(room, existingSeat.playerId);
      const wasBotControlled = existingSeat.botControlled;
      existingSeat.connected = true;
      existingSeat.socketId = socketId;
      existingSeat.botControlled = false;
      existingSeat.name = user.displayName;
      existingSeat.initials = user.initials;
      existingSeat.accent = user.accent;
      this.userToRoom.set(user.id, room.code);
      if (wasBotControlled) {
        this.addSystemChat(
          room,
          `✅ ${existingSeat.name} đã kết nối lại — trả lại quyền đánh cho người chơi!`
        );
        if (room.phase === 'playing') {
          if (room.botTimer) {
            clearTimeout(room.botTimer);
            room.botTimer = null;
          }
          if (room.mode === 'baichu') {
            const ctx = this.asBaiChuContext(room);
            scheduleBaiChuTurnTimeout(ctx);
            scheduleBaiChuBotIfNeeded(ctx);
          } else {
            this.scheduleTurnTimeoutIfNeeded(room);
            this.scheduleBotIfNeeded(room);
          }
        }
      }
      this.onRoomBroadcast(room);
      return { ok: true, room, reconnected: true, asSpectator: false, autoSpectated: false };
    }

    // Reconnect if already spectating this room
    const existingSpectator = room.spectators.find((s) => s.playerId === user.id);
    if (existingSpectator) {
      existingSpectator.connected = true;
      existingSpectator.socketId = socketId;
      existingSpectator.name = user.displayName;
      existingSpectator.initials = user.initials;
      existingSpectator.accent = user.accent;
      this.userToRoom.set(user.id, room.code);
      this.onRoomBroadcast(room);
      return { ok: true, room, reconnected: true, asSpectator: true, autoSpectated: false };
    }

    // Leave any previous room before joining new one
    const prevRoom = this.getRoomOfUser(user.id);
    if (prevRoom && prevRoom.code !== code) {
      this.leaveRoom(user.id, true);
    }

    if (room.password && room.password !== (opts.password ?? '').trim()) {
      return { ok: false, error: 'Sai mật khẩu phòng.' };
    }

    if (room.phase !== 'playing') {
      this.cleanupLeftMidGameSeats(room);
    }

    const emptyIdx = room.seats.findIndex((s) => s === null);
    const shouldSpectate = Boolean(opts.spectate) || room.phase === 'playing' || emptyIdx === -1;

    if (shouldSpectate) {
      room.spectators.push({
        playerId: user.id,
        name: user.displayName,
        initials: user.initials,
        accent: user.accent,
        connected: true,
        socketId,
        voiceJoined: false,
        micMuted: false,
        isSpeaking: false,
      });
      this.userToRoom.set(user.id, room.code);
      this.addSystemChat(room, `👁 ${user.displayName} đã vào xem bàn.`);
      this.onRoomBroadcast(room);
      this.onLobbyBroadcast();
      return {
        ok: true,
        room,
        reconnected: false,
        asSpectator: true,
        autoSpectated: !opts.spectate,
      };
    }

    room.seats[emptyIdx] = {
      seatIndex: emptyIdx,
      playerId: user.id,
      name: user.displayName,
      initials: user.initials,
      accent: user.accent,
      isBot: false,
      botControlled: false,
      leftMidGame: false,
      isReady: false,
      connected: true,
      socketId,
      voiceJoined: false,
      micMuted: false,
      isSpeaking: false,
      score: user.score,
      matchPoints: 0,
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
    return { ok: true, room, reconnected: false, asSpectator: false, autoSpectated: false };
  }

  public sitDownFromSpectator(
    userId: string,
    preferredSeatIndex?: number
  ): { ok: boolean; error?: string } {
    const room = this.getRoomOfUser(userId);
    if (!room) return { ok: false, error: 'Bạn không ở trong phòng nào.' };
    if (room.phase === 'playing') {
      return { ok: false, error: 'Bàn đang trong ván đấu — vui lòng chờ hết ván để ngồi vào ghế.' };
    }
    this.cleanupLeftMidGameSeats(room);
    const specIdx = room.spectators.findIndex((s) => s.playerId === userId);
    if (specIdx === -1) return { ok: false, error: 'Bạn đã ngồi trên bàn chơi.' };
    let emptyIdx = -1;
    if (preferredSeatIndex !== undefined) {
      if (!Number.isInteger(preferredSeatIndex) || preferredSeatIndex < 0 || preferredSeatIndex > 3) {
        return { ok: false, error: 'Vị trí ghế không hợp lệ.' };
      }
      if (room.seats[preferredSeatIndex] !== null) {
        return { ok: false, error: 'Ghế này đã có người ngồi.' };
      }
      emptyIdx = preferredSeatIndex;
    } else {
      emptyIdx = room.seats.findIndex((s) => s === null);
    }
    if (emptyIdx === -1) return { ok: false, error: 'Bàn hiện đã đủ 4 người chơi.' };

    const spec = room.spectators.splice(specIdx, 1)[0];
    const stored = authStore.getUserById(userId);
    room.pendingSeatSwap = null;
    room.seats[emptyIdx] = {
      seatIndex: emptyIdx,
      playerId: spec.playerId,
      name: spec.name,
      initials: spec.initials,
      accent: spec.accent,
      isBot: false,
      botControlled: false,
      leftMidGame: false,
      isReady: false,
      connected: spec.connected,
      socketId: spec.socketId,
      voiceJoined: false,
      micMuted: false,
      isSpeaking: false,
      score: stored?.score ?? 0,
      matchPoints: 0,
      cards: [],
      passed: false,
      declaredSam: false,
      melds: [],
      discards: [],
      eatenIds: [],
    };
    this.addSystemChat(room, `${spec.name} đã ngồi vào ghế số ${emptyIdx + 1}.`);
    this.onRoomBroadcast(room);
    this.onLobbyBroadcast();
    return { ok: true };
  }

  public stepDownToSpectator(userId: string): { ok: boolean; error?: string } {
    const room = this.getRoomOfUser(userId);
    if (!room) return { ok: false, error: 'Bạn không ở trong phòng nào.' };
    if (room.phase === 'playing') {
      return { ok: false, error: 'Đang trong ván đấu, chưa thể rời ghế ra xem.' };
    }
    const seatIdx = room.seats.findIndex((s) => s?.playerId === userId);
    if (seatIdx === -1) return { ok: false, error: 'Bạn đang ở chế độ Xem bàn.' };

    const otherHumans = room.seats.filter(
      (s): s is ServerSeat => s !== null && !s.isBot && s.playerId !== userId
    );
    if (otherHumans.length === 0) {
      return { ok: false, error: 'Cần ít nhất 1 người chơi thật khác trên bàn trước khi lùi ra xem.' };
    }

    const seat = room.seats[seatIdx]!;
    room.seats[seatIdx] = null;
    room.pendingSeatSwap = null;
    if (room.hostId === userId) {
      room.hostId = otherHumans[0].playerId;
      otherHumans[0].isReady = true;
      this.addSystemChat(room, `${otherHumans[0].name} trở thành chủ bàn mới.`);
    }

    room.spectators.push({
      playerId: seat.playerId,
      name: seat.name,
      initials: seat.initials,
      accent: seat.accent,
      connected: seat.connected,
      socketId: seat.socketId,
      voiceJoined: false,
      micMuted: true,
      isSpeaking: false,
    });
    this.addSystemChat(room, `👁 ${seat.name} chuyển sang chế độ Xem bàn.`);
    this.onRoomBroadcast(room);
    this.onLobbyBroadcast();
    return { ok: true };
  }

  public handleSocketDisconnect(socketId: string) {
    for (const room of this.rooms.values()) {
      const seat = room.seats.find((s) => s?.socketId === socketId);
      if (seat) {
        seat.connected = false;
        seat.socketId = null;
        seat.voiceJoined = false;
        seat.isSpeaking = false;
        if (room.phase === 'playing' && !seat.isBot && !seat.botControlled) {
          this.scheduleDisconnectBotTakeover(room, seat);
        }
        this.onRoomBroadcast(room);
        continue;
      }

      const specIdx = room.spectators.findIndex((s) => s.socketId === socketId);
      if (specIdx !== -1) {
        const sp = room.spectators[specIdx];
        sp.connected = false;
        sp.socketId = null;
        sp.voiceJoined = false;
        sp.isSpeaking = false;
        this.onRoomBroadcast(room);
      }
    }
  }

  public leaveRoom(userId: string, forceRemove = false): ServerRoom | null {
    const room = this.getRoomOfUser(userId);
    if (!room) return null;

    const specIdx = room.spectators.findIndex((s) => s.playerId === userId);
    if (specIdx !== -1) {
      const sp = room.spectators.splice(specIdx, 1)[0];
      this.userToRoom.delete(userId);
      this.addSystemChat(room, `👁 ${sp.name} đã ngừng xem bàn.`);
      this.onRoomBroadcast(room);
      this.onLobbyBroadcast();
      return room;
    }

    const seatIdx = room.seats.findIndex((s) => s?.playerId === userId);
    if (seatIdx === -1) {
      this.userToRoom.delete(userId);
      return null;
    }

    const seat = room.seats[seatIdx]!;
    this.userToRoom.delete(userId);
    this.clearDisconnectBotTimer(room, seat.playerId);

    if (room.phase === 'playing' && !forceRemove) {
      seat.connected = false;
      seat.socketId = null;
      seat.voiceJoined = false;
      seat.isSpeaking = false;
      if (!seat.isBot && !seat.botControlled) {
        this.scheduleDisconnectBotTakeover(room, seat);
      }
      this.onRoomBroadcast(room);
      return room;
    }

    if (room.phase === 'playing' && forceRemove) {
      const remainingActiveHumans = room.seats.filter(
        (s): s is ServerSeat => s !== null && !s.isBot && !s.leftMidGame && s.playerId !== userId
      );
      if (remainingActiveHumans.length === 0) {
        this.clearTimers(room);
        const displacedSocketIds: string[] = [];
        for (const sp of room.spectators) {
          this.userToRoom.delete(sp.playerId);
          if (sp.socketId) displacedSocketIds.push(sp.socketId);
        }
        this.rooms.delete(room.code);
        if (displacedSocketIds.length > 0) {
          this.onForceLeaveSockets(displacedSocketIds);
        }
        this.onLobbyBroadcast();
        return null;
      }

      seat.leftMidGame = true;
      seat.connected = false;
      seat.socketId = null;
      seat.voiceJoined = false;
      seat.isSpeaking = false;
      seat.isReady = true;
      if (room.hostId === userId) {
        room.hostId = remainingActiveHumans[0].playerId;
        remainingActiveHumans[0].isReady = true;
        this.addSystemChat(room, `${remainingActiveHumans[0].name} trở thành chủ bàn mới.`);
      }
      this.addSystemChat(room, `🤖 ${seat.name} đã rời phòng giữa ván — Bot sẽ đánh thay nốt ván này!`);
      if (!seat.isBot && !seat.botControlled) {
        this.activateBotTakeover(room, seat, 'leave');
      } else {
        this.onRoomBroadcast(room);
      }
      this.onLobbyBroadcast();
      return room;
    }

    room.seats[seatIdx] = null;
    room.pendingSeatSwap = null;
    this.addSystemChat(room, `${seat.name} đã rời phòng.`);

    const remainingHumans = room.seats.filter(
      (s): s is ServerSeat => s !== null && !s.isBot && !s.leftMidGame
    );
    if (remainingHumans.length === 0) {
      this.clearTimers(room);
      const displacedSocketIds: string[] = [];
      for (const sp of room.spectators) {
        this.userToRoom.delete(sp.playerId);
        if (sp.socketId) displacedSocketIds.push(sp.socketId);
      }
      this.rooms.delete(room.code);
      if (displacedSocketIds.length > 0) {
        this.onForceLeaveSockets(displacedSocketIds);
      }
      this.onLobbyBroadcast();
      return null;
    }

    if (room.hostId === userId) {
      room.hostId = remainingHumans[0].playerId;
      remainingHumans[0].isReady = true;
      this.addSystemChat(room, `${remainingHumans[0].name} trở thành chủ bàn mới.`);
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

    this.cleanupLeftMidGameSeats(room);
    room.mode = mode;
    room.phase = 'waiting';
    room.pendingSeatSwap = null;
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

  public setMatchSettings(
    userId: string,
    rawSettings: Partial<RoomMatchSettings>
  ): { ok: boolean; error?: string } {
    const room = this.getRoomOfUser(userId);
    if (!room) return { ok: false, error: 'Bạn không ở trong phòng nào.' };
    if (room.hostId !== userId) return { ok: false, error: 'Chỉ chủ bàn mới chỉnh được luật điểm.' };
    if (room.phase === 'playing') return { ok: false, error: 'Đang trong ván đấu, chưa thể đổi luật điểm.' };

    room.matchSettings = sanitizeMatchSettings({
      ...room.matchSettings,
      ...rawSettings,
    });
    const targetTxt =
      room.matchSettings.targetPoints === null ? 'Đánh tự do' : `Chạm ${room.matchSettings.targetPoints} điểm`;
    const viewTxt = room.matchSettings.allowSpectatorReveal ? 'Người xem thấy bài mở' : 'Người xem úp bài kín';
    const tempoTxt = room.matchSettings.fastTempo !== false ? 'Nhịp nhanh' : 'Kín bài';
    this.addSystemChat(room, `Chủ bàn cập nhật: ${targetTxt} · ${viewTxt} · ${tempoTxt}.`);
    this.onRoomBroadcast(room);
    this.onLobbyBroadcast();
    return { ok: true };
  }

  public resetMatchScores(userId: string): { ok: boolean; error?: string } {
    const room = this.getRoomOfUser(userId);
    if (!room) return { ok: false, error: 'Bạn không ở trong phòng nào.' };
    if (room.hostId !== userId) return { ok: false, error: 'Chỉ chủ bàn mới đặt lại điểm trận.' };
    if (room.phase === 'playing') return { ok: false, error: 'Đang trong ván đấu.' };

    this.cleanupLeftMidGameSeats(room);
    for (const s of room.seats) {
      if (s) s.matchPoints = 0;
    }
    room.matchTeamPoints = [0, 0];
    room.matchRoundNumber = 0;
    room.matchChampion = null;
    this.addSystemChat(room, 'Chủ bàn đã đặt lại bảng điểm trận về 0.');
    this.onRoomBroadcast(room);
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

    this.cleanupLeftMidGameSeats(room);
    room.pendingSeatSwap = null;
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
      botControlled: false,
      leftMidGame: false,
      isReady: true,
      connected: true,
      socketId: null,
      voiceJoined: false,
      micMuted: true,
      isSpeaking: false,
      score: 0,
      matchPoints: 0,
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
    room.pendingSeatSwap = null;
    this.onRoomBroadcast(room);
    this.onLobbyBroadcast();
    return { ok: true };
  }

  private maybeResetBaiChuTeamsOnSeatChange(room: ServerRoom, changedTeam: boolean) {
    room.lastWinnerSeatIndex = null;
    room.lastBaiChuFirstSeatIndex = null;
    if (
      room.mode === 'baichu' &&
      changedTeam &&
      (room.matchTeamPoints[0] > 0 ||
        room.matchTeamPoints[1] > 0 ||
        room.matchRoundNumber > 0 ||
        room.matchChampion !== null)
    ) {
      room.matchTeamPoints = [0, 0];
      room.matchRoundNumber = 0;
      room.matchChampion = null;
      for (const s of room.seats) {
        if (s) s.matchPoints = 0;
      }
      this.addSystemChat(room, '🔄 Đội hình thay đổi — điểm trận được đặt lại về 0.');
    }
  }

  private executeSeatSwap(room: ServerRoom, aIdx: number, bIdx: number) {
    const seatA = room.seats[aIdx];
    const seatB = room.seats[bIdx];
    room.seats[aIdx] = seatB;
    room.seats[bIdx] = seatA;
    if (seatA) {
      seatA.seatIndex = bIdx;
      if (!seatA.isBot && seatA.playerId !== room.hostId) seatA.isReady = false;
    }
    if (seatB) {
      seatB.seatIndex = aIdx;
      if (!seatB.isBot && seatB.playerId !== room.hostId) seatB.isReady = false;
    }
    room.pendingSeatSwap = null;

    const teamLabel = (idx: number) => (idx % 2 === 0 ? 'Đội Vàng' : 'Đội Lam');
    if (seatA && seatB) {
      const suffixA = room.mode === 'baichu' ? ` (${teamLabel(bIdx)})` : ` (Ghế ${bIdx + 1})`;
      const suffixB = room.mode === 'baichu' ? ` (${teamLabel(aIdx)})` : ` (Ghế ${aIdx + 1})`;
      this.addSystemChat(room, `🔄 ${seatA.name}${suffixA} ↔ ${seatB.name}${suffixB}`);
    } else if (seatA) {
      const suffix = room.mode === 'baichu' ? ` (${teamLabel(bIdx)})` : '';
      this.addSystemChat(room, `🔄 ${seatA.name} chuyển sang ghế #${bIdx + 1}${suffix}.`);
    }

    this.maybeResetBaiChuTeamsOnSeatChange(room, aIdx % 2 !== bIdx % 2);
    this.onRoomBroadcast(room);
    this.onLobbyBroadcast();
  }

  public moveSeat(userId: string, targetSeatIndex: number): { ok: boolean; error?: string } {
    const room = this.getRoomOfUser(userId);
    if (!room) return { ok: false, error: 'Bạn không ở trong phòng nào.' };
    if (room.phase === 'playing') {
      return { ok: false, error: 'Đang trong ván đấu, chưa thể đổi ghế.' };
    }
    if (!Number.isInteger(targetSeatIndex) || targetSeatIndex < 0 || targetSeatIndex > 3) {
      return { ok: false, error: 'Vị trí ghế không hợp lệ.' };
    }

    this.cleanupLeftMidGameSeats(room);
    if (room.spectators.some((s) => s.playerId === userId)) {
      return this.sitDownFromSpectator(userId, targetSeatIndex);
    }

    const fromIdx = room.seats.findIndex((s) => s?.playerId === userId);
    if (fromIdx === -1) return { ok: false, error: 'Không tìm thấy ghế của bạn.' };
    if (fromIdx === targetSeatIndex) return { ok: true };
    if (room.seats[targetSeatIndex] !== null) {
      return { ok: false, error: 'Ghế này đã có người ngồi — hãy chọn Đổi chỗ.' };
    }

    this.executeSeatSwap(room, fromIdx, targetSeatIndex);
    return { ok: true };
  }

  public swapSeat(
    userId: string,
    fromSeatIndex: number | undefined,
    toSeatIndex: number
  ): { ok: boolean; error?: string } {
    const room = this.getRoomOfUser(userId);
    if (!room) return { ok: false, error: 'Bạn không ở trong phòng nào.' };
    if (room.phase === 'playing') {
      return { ok: false, error: 'Đang trong ván đấu, chưa thể đổi ghế.' };
    }
    if (!Number.isInteger(toSeatIndex) || toSeatIndex < 0 || toSeatIndex > 3) {
      return { ok: false, error: 'Ghế đích không hợp lệ.' };
    }

    this.cleanupLeftMidGameSeats(room);
    const mySeatIdx = room.seats.findIndex((s) => s?.playerId === userId);
    let fromIdx: number;
    if (fromSeatIndex !== undefined) {
      if (!Number.isInteger(fromSeatIndex) || fromSeatIndex < 0 || fromSeatIndex > 3) {
        return { ok: false, error: 'Ghế nguồn không hợp lệ.' };
      }
      if (room.hostId !== userId && fromSeatIndex !== mySeatIdx) {
        return { ok: false, error: 'Chỉ chủ bàn mới sắp xếp được ghế của người khác.' };
      }
      fromIdx = fromSeatIndex;
    } else {
      fromIdx = mySeatIdx;
    }

    if (fromIdx === -1) return { ok: false, error: 'Bạn chưa ngồi vào ghế trên bàn.' };
    if (fromIdx === toSeatIndex) return { ok: false, error: 'Hãy chọn một ghế khác để đổi.' };

    const fromSeat = room.seats[fromIdx];
    const toSeat = room.seats[toSeatIndex];
    if (!fromSeat) return { ok: false, error: 'Ghế nguồn đang trống.' };

    if (!toSeat) {
      if (room.hostId === userId || fromSeat.playerId === userId) {
        this.executeSeatSwap(room, fromIdx, toSeatIndex);
        return { ok: true };
      }
      return { ok: false, error: 'Ghế đích đang trống.' };
    }

    if (room.hostId === userId || fromSeat.isBot || toSeat.isBot) {
      this.executeSeatSwap(room, fromIdx, toSeatIndex);
      return { ok: true };
    }

    room.pendingSeatSwap = {
      fromSeatIndex: fromIdx,
      toSeatIndex,
      fromPlayerId: fromSeat.playerId,
      toPlayerId: toSeat.playerId,
      fromName: fromSeat.name,
      toName: toSeat.name,
    };
    this.addSystemChat(room, `🔄 ${fromSeat.name} xin đổi ghế với ${toSeat.name}...`);
    this.onRoomBroadcast(room);
    return { ok: true };
  }

  public respondSeatSwap(userId: string, accept: boolean): { ok: boolean; error?: string } {
    const room = this.getRoomOfUser(userId);
    if (!room) return { ok: false, error: 'Bạn không ở trong phòng nào.' };
    if (room.phase === 'playing') {
      room.pendingSeatSwap = null;
      return { ok: false, error: 'Đang trong ván đấu.' };
    }
    const swap = room.pendingSeatSwap;
    if (!swap) return { ok: false, error: 'Không có yêu cầu đổi ghế nào đang chờ.' };

    if (userId === swap.fromPlayerId && !accept) {
      room.pendingSeatSwap = null;
      this.onRoomBroadcast(room);
      return { ok: true };
    }
    if (userId !== swap.toPlayerId) {
      return { ok: false, error: 'Chỉ người được mời đổi ghế mới trả lời được.' };
    }
    if (!accept) {
      room.pendingSeatSwap = null;
      this.addSystemChat(room, `${swap.toName} đã từ chối yêu cầu đổi ghế.`);
      this.onRoomBroadcast(room);
      return { ok: true };
    }

    const curFrom = room.seats[swap.fromSeatIndex];
    const curTo = room.seats[swap.toSeatIndex];
    if (!curFrom || !curTo || curFrom.playerId !== swap.fromPlayerId || curTo.playerId !== swap.toPlayerId) {
      room.pendingSeatSwap = null;
      this.onRoomBroadcast(room);
      return { ok: false, error: 'Vị trí ghế đã thay đổi, yêu cầu đổi ghế không còn hợp lệ.' };
    }

    this.executeSeatSwap(room, swap.fromSeatIndex, swap.toSeatIndex);
    return { ok: true };
  }

  public shuffleSeats(userId: string): { ok: boolean; error?: string } {
    const room = this.getRoomOfUser(userId);
    if (!room) return { ok: false, error: 'Bạn không ở trong phòng nào.' };
    if (room.hostId !== userId) return { ok: false, error: 'Chỉ chủ bàn mới xáo đội hình.' };
    if (room.phase === 'playing') return { ok: false, error: 'Đang trong ván đấu.' };

    this.cleanupLeftMidGameSeats(room);
    const occupied = this.getOccupiedSeats(room);
    if (occupied.length < 2) {
      return { ok: false, error: 'Cần ít nhất 2 người trong bàn để xáo vị trí.' };
    }

    const beforeTeam0 = room.seats
      .filter((s, idx): s is ServerSeat => s !== null && idx % 2 === 0)
      .map((s) => s.playerId)
      .sort()
      .join(',');
    const beforeSig = room.seats.map((s) => s?.playerId ?? '_').join('|');

    const shuffleList = <T,>(items: T[]): T[] => {
      const arr = [...items];
      for (let i = arr.length - 1; i > 0; i--) {
        const j = crypto.randomInt(0, i + 1);
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
      return arr;
    };

    let bestSlots: (ServerSeat | null)[] = [...room.seats];
    for (let attempt = 0; attempt < 12; attempt++) {
      const candidate: (ServerSeat | null)[] = [null, null, null, null];
      if (occupied.length === 4) {
        const list = shuffleList(occupied);
        for (let i = 0; i < 4; i++) candidate[i] = list[i];
      } else {
        const indices = shuffleList([0, 1, 2, 3]);
        for (let i = 0; i < occupied.length; i++) candidate[indices[i]] = occupied[i];
      }
      const team0 = candidate
        .filter((s, idx): s is ServerSeat => s !== null && idx % 2 === 0)
        .map((s) => s.playerId)
        .sort()
        .join(',');
      const sig = candidate.map((s) => s?.playerId ?? '_').join('|');
      bestSlots = candidate;
      if (occupied.length === 4 ? team0 !== beforeTeam0 : sig !== beforeSig) {
        break;
      }
    }

    if (occupied.length === 4) {
      const afterTeam0 = bestSlots
        .filter((s, idx): s is ServerSeat => s !== null && idx % 2 === 0)
        .map((s) => s.playerId)
        .sort()
        .join(',');
      if (afterTeam0 === beforeTeam0) {
        const tmp = bestSlots[1];
        bestSlots[1] = bestSlots[2];
        bestSlots[2] = tmp;
      }
    }

    room.seats = bestSlots;
    for (let i = 0; i < 4; i++) {
      const s = room.seats[i];
      if (s) {
        s.seatIndex = i;
        if (!s.isBot && s.playerId !== room.hostId) s.isReady = false;
      }
    }
    room.pendingSeatSwap = null;
    this.maybeResetBaiChuTeamsOnSeatChange(room, true);
    this.addSystemChat(room, '🎲 Chủ bàn đã chia lại vị trí / đội hình ngẫu nhiên!');
    this.onRoomBroadcast(room);
    this.onLobbyBroadcast();
    return { ok: true };
  }

  public startGame(userId: string): { ok: boolean; error?: string } {
    const room = this.getRoomOfUser(userId);
    if (!room) return { ok: false, error: 'Bạn không ở trong phòng.' };
    if (room.hostId !== userId) return { ok: false, error: 'Chỉ chủ bàn mới bắt đầu ván.' };
    if (room.phase === 'playing') return { ok: false, error: 'Ván đang diễn ra.' };

    this.cleanupLeftMidGameSeats(room);
    room.pendingSeatSwap = null;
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

    // Starting after a completed match resets match points cleanly
    if (room.matchChampion !== null) {
      for (const s of room.seats) {
        if (s) s.matchPoints = 0;
      }
      room.matchTeamPoints = [0, 0];
      room.matchRoundNumber = 0;
      room.matchChampion = null;
    }
    room.matchRoundNumber += 1;

    if (room.mode === 'baichu') {
      room.currentTrick = [];
      room.previousTrick = [];
      room.lastPlaySeatIndex = null;
      room.samDecisionPending = false;
      for (const s of occupied) {
        s.botControlled = !s.isBot && !s.connected;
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
      seat.botControlled = !seat.isBot && !seat.connected;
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
    const activeHumans = occupied.filter((s) => !this.isAutoBotSeat(s));
    room.samDeclinedIds = new Set(occupied.filter((s) => this.isAutoBotSeat(s)).map((s) => s.playerId));
    room.samDecisionPending =
      room.mode === 'sam' && activeHumans.length > 0;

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
    const spectator = seat ? undefined : room.spectators.find((s) => s.playerId === userId);
    const senderName = seat?.name ?? (spectator ? `👁 ${spectator.name}` : null);
    if (!senderName) return;
    const clean = (text || '').trim().slice(0, 180);
    if (!clean) return;

    room.chat.push({
      id: crypto.randomUUID(),
      senderId: userId,
      senderName,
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
    const humans = this.getOccupiedSeats(room).filter((s) => !this.isAutoBotSeat(s));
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
    const others = occupied
      .filter((s) => s.seatIndex !== winnerSeat.seatIndex)
      .sort((a, b) => a.cards.length - b.cards.length);
    const ordered = [winnerSeat, ...others];

    const standings: { seatIndex?: number; name: string; points: number; delta: number; totalMatchPoints?: number }[] = [];
    ordered.forEach((s, rankIdx) => {
      const isWinner = rankIdx === 0;
      let pts = 0;
      if (ordered.length === 2) {
        pts = isWinner ? (winnerSeat.declaredSam ? 2 : 1) : 0;
      } else {
        if (rankIdx === 0) pts = winnerSeat.declaredSam ? 4 : 3;
        else if (rankIdx === 1) pts = 2;
        else if (rankIdx === 2 && ordered.length >= 4) pts = 1;
        else pts = 0;
      }
      s.matchPoints += pts;
      if (!s.isBot && (pts > 0 || isWinner)) {
        s.score = authStore.updateUserScore(s.playerId, pts, isWinner);
      } else if (s.isBot) {
        s.score += pts;
      }
      standings.push({
        seatIndex: s.seatIndex,
        name: s.name,
        points: s.cards.length,
        delta: pts,
        totalMatchPoints: s.matchPoints,
      });
    });

    const winnerDelta = standings[0]?.delta ?? 1;
    room.phase = 'ended';
    room.turnSeatIndex = null;
    room.lastWinnerSeatIndex = winnerSeat.seatIndex;
    room.winner = {
      seatIndex: winnerSeat.seatIndex,
      name: winnerSeat.name,
      reason:
        room.mode === 'tlmn'
          ? `Tới nhất Tiến Lên MN (+${winnerDelta} điểm)`
          : winnerSeat.declaredSam
            ? `Ăn Sâm thành công (+${winnerDelta} điểm)`
            : `Về nhất Sâm Lốc (+${winnerDelta} điểm)`,
      standings,
    };

    const target = room.matchSettings.targetPoints;
    if (target !== null) {
      const contenders = occupied.filter((s) => s.matchPoints >= target);
      if (contenders.length > 0) {
        contenders.sort((a, b) => {
          if (b.matchPoints !== a.matchPoints) return b.matchPoints - a.matchPoints;
          if (a.seatIndex === winnerSeat.seatIndex) return -1;
          if (b.seatIndex === winnerSeat.seatIndex) return 1;
          return 0;
        });
        const champ = contenders[0];
        room.matchChampion = {
          title: `${champ.name} Vô Địch!`,
          subtitle: `Đạt ${champ.matchPoints}/${target} điểm sau ${room.matchRoundNumber} ván`,
          targetPoints: target,
          winnerSeatIndex: champ.seatIndex,
          finalBoard: [...occupied]
            .sort((a, b) => b.matchPoints - a.matchPoints)
            .map((s) => ({
              label: s.name,
              points: s.matchPoints,
              isWinner: s.seatIndex === champ.seatIndex,
            })),
        };
      }
    }

    if (room.matchChampion) {
      this.setFx(
        room,
        'win',
        'VÔ ĐỊCH TRẬN!',
        `${room.matchChampion.title} · ${room.matchChampion.subtitle}`
      );
      this.addSystemChat(room, `🏆 ${room.matchChampion.title} (${room.matchChampion.subtitle})`);
    } else {
      this.setFx(room, 'win', 'CHIẾN THẮNG!', `${winnerSeat.name} về nhất (+${winnerDelta} điểm)`);
      this.addSystemChat(room, `${winnerSeat.name} về nhất (+${winnerDelta} điểm).`);
    }

    for (const s of occupied) {
      s.botControlled = false;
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
    if (room.turnSeatIndex !== seat.seatIndex) {
      return { ok: false, error: 'Chỉ được hạ Phỏm khi đang tới lượt của bạn.' };
    }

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
    scored.sort((a, b) => {
      if (champ) {
        if (a.seat.seatIndex === champ.seatIndex) return -1;
        if (b.seat.seatIndex === champ.seatIndex) return 1;
      }
      return a.pts - b.pts;
    });
    if (!champ) {
      champ = scored[0].seat;
    }

    const standings: { seatIndex?: number; name: string; points: number; delta: number; totalMatchPoints?: number }[] = [];
    scored.forEach((item, rankIdx) => {
      const isWinner = rankIdx === 0;
      let pts = 0;
      if (scored.length === 2) {
        pts = isWinner ? (instantWinner ? 2 : 1) : 0;
      } else {
        if (rankIdx === 0) pts = instantWinner ? 4 : 3;
        else if (rankIdx === 1) pts = item.burned ? 0 : 2;
        else if (rankIdx === 2 && scored.length >= 4) pts = item.burned ? 0 : 1;
        else pts = 0;
      }
      item.seat.matchPoints += pts;
      if (!item.seat.isBot && (pts > 0 || isWinner)) {
        item.seat.score = authStore.updateUserScore(item.seat.playerId, pts, isWinner);
      } else if (item.seat.isBot) {
        item.seat.score += pts;
      }
      standings.push({
        seatIndex: item.seat.seatIndex,
        name: item.seat.name,
        points: item.rawPts,
        delta: pts,
        totalMatchPoints: item.seat.matchPoints,
      });
    });

    const winnerDelta = standings[0]?.delta ?? 1;
    const champScored = scored[0];

    room.phase = 'ended';
    room.phomPhase = 'ended';
    room.turnSeatIndex = null;
    room.lastWinnerSeatIndex = champ.seatIndex;
    room.winner = {
      seatIndex: champ.seatIndex,
      name: champ.name,
      reason: instantWinner
        ? `Ù Phỏm — 0 điểm rác (+${winnerDelta} điểm)!`
        : `Hạ bài tổng kết · ${champScored?.rawPts ?? 0} điểm (+${winnerDelta} điểm)`,
      standings,
    };

    const target = room.matchSettings.targetPoints;
    if (target !== null) {
      const contenders = occupied.filter((s) => s.matchPoints >= target);
      if (contenders.length > 0) {
        contenders.sort((a, b) => {
          if (b.matchPoints !== a.matchPoints) return b.matchPoints - a.matchPoints;
          if (a.seatIndex === champ!.seatIndex) return -1;
          if (b.seatIndex === champ!.seatIndex) return 1;
          return 0;
        });
        const matchChamp = contenders[0];
        room.matchChampion = {
          title: `${matchChamp.name} Vô Địch!`,
          subtitle: `Đạt ${matchChamp.matchPoints}/${target} điểm sau ${room.matchRoundNumber} ván`,
          targetPoints: target,
          winnerSeatIndex: matchChamp.seatIndex,
          finalBoard: [...occupied]
            .sort((a, b) => b.matchPoints - a.matchPoints)
            .map((s) => ({
              label: s.name,
              points: s.matchPoints,
              isWinner: s.seatIndex === matchChamp.seatIndex,
            })),
        };
      }
    }

    if (room.matchChampion) {
      this.setFx(
        room,
        'win',
        'VÔ ĐỊCH TRẬN!',
        `${room.matchChampion.title} · ${room.matchChampion.subtitle}`
      );
      this.addSystemChat(room, `🏆 ${room.matchChampion.title} (${room.matchChampion.subtitle})`);
    } else {
      this.setFx(
        room,
        'win',
        instantWinner ? 'Ù PHỎM!' : 'HẠ BÀI!',
        `${champ.name} về nhất (+${winnerDelta} điểm)`
      );
      this.addSystemChat(room, `${champ.name} thắng ván Phỏm (+${winnerDelta} điểm).`);
    }

    for (const s of occupied) {
      s.botControlled = false;
      s.isReady = s.playerId === room.hostId || s.isBot;
    }

    this.onRoomBroadcast(room);
    this.onLobbyBroadcast();
  }

  /* ========================================================================
   * BOT TURN SCHEDULER (Bot seats & disconnected bot-controlled seats)
   * ====================================================================== */

  private scheduleTurnTimeoutIfNeeded(room: ServerRoom) {
    if (
      room.phase === 'playing' &&
      room.mode === 'sam' &&
      room.samDecisionPending &&
      room.turnTimer &&
      room.turnEndsAt &&
      room.turnEndsAt > Date.now()
    ) {
      return;
    }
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
    if (!seat || this.isAutoBotSeat(seat)) return;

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
    if (!seat || !this.isAutoBotSeat(seat)) return;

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
    }, 1350);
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
      get matchSettings() {
        return room.matchSettings;
      },
      get matchRoundNumber() {
        return room.matchRoundNumber;
      },
      get matchTeamPoints() {
        return room.matchTeamPoints;
      },
      set matchTeamPoints(v) {
        room.matchTeamPoints = v;
      },
      get matchChampion() {
        return room.matchChampion;
      },
      set matchChampion(v) {
        room.matchChampion = v;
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
      get phaseTimer() {
        return room.phaseTimer;
      },
      set phaseTimer(v) {
        room.phaseTimer = v;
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

  public baiChuSetCoAttack(userId: string, enabled: boolean) {
    const room = this.getRoomOfUser(userId);
    if (!room || room.mode !== 'baichu') return { ok: false, error: 'Không ở phòng Bài Chủ.' };
    return handleBaiChuSetCoAttack(this.asBaiChuContext(room), userId, enabled);
  }

  public baiChuAllyAsk(userId: string) {
    const room = this.getRoomOfUser(userId);
    if (!room || room.mode !== 'baichu') return { ok: false, error: 'Không ở phòng Bài Chủ.' };
    return handleBaiChuAllyAsk(this.asBaiChuContext(room), userId);
  }

  public baiChuAllyRespond(userId: string, accept: boolean) {
    const room = this.getRoomOfUser(userId);
    if (!room || room.mode !== 'baichu') return { ok: false, error: 'Không ở phòng Bài Chủ.' };
    return handleBaiChuAllyRespond(this.asBaiChuContext(room), userId, accept);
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
    const seat = room.seats.find((s) => s !== null && !s.isBot && s.playerId === userId);
    if (!seat) return null;
    Object.assign(seat, patch);
    this.onRoomBroadcast(room);
    return room;
  }
}

export const roomManager = new RoomManager();
