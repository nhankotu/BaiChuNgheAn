import type { Card, FxBurst, GameMode, Suit } from './card';

export type UserRole = 'admin' | 'user';
export type UserAccountStatus = 'pending' | 'active' | 'rejected' | 'locked';

export interface AuthSystemSettings {
  autoApproveRegistration: boolean;
  allowGuestLogin: boolean;
  enforceSingleSession: boolean;
  sessionTtlHours: number;
}

export interface PublicAuthConfig {
  autoApproveRegistration: boolean;
  allowGuestLogin: boolean;
}

export interface AdminUserRecord {
  id: string;
  username: string;
  displayName: string;
  initials: string;
  accent: string;
  role: UserRole;
  status: UserAccountStatus;
  score: number;
  wins: number;
  createdAt: number;
  approvedAt: number | null;
  approvedBy: string | null;
  lastLoginAt: number | null;
  activeSessionCount: number;
  isOnline: boolean;
  isSeedAdmin: boolean;
}

export interface AdminOverviewResponse {
  settings: AuthSystemSettings;
  users: AdminUserRecord[];
  stats: {
    total: number;
    pending: number;
    active: number;
    locked: number;
    rejected: number;
    onlineCount: number;
    guestOnlineCount: number;
  };
  storageMode: 'local-json';
  adminUsername: string;
}

export interface UserProfile {
  id: string;
  username: string;
  displayName: string;
  initials: string;
  accent: string;
  score: number;
  wins: number;
  token: string;
  role?: UserRole;
  status?: UserAccountStatus;
  isGuest?: boolean;
}

export type TimePreset = 'unlimited' | 'standard' | 'fast' | 'custom';

export interface RoomTimeSettings {
  preset: TimePreset;
  turnTimeLimitSec: number | null;
  pileOnTimeLimitSec: number | null;
}

export interface RoomMatchSettings {
  targetPoints: number | null;
  allowSpectatorReveal: boolean;
  fastTempo?: boolean;
}

export const DEFAULT_MATCH_SETTINGS: RoomMatchSettings = {
  targetPoints: 5,
  allowSpectatorReveal: false,
  fastTempo: true,
};

export const TARGET_POINT_PRESETS: { value: number | null; label: string }[] = [
  { value: 3, label: '3 điểm' },
  { value: 5, label: '5 điểm' },
  { value: 10, label: '10 điểm' },
  { value: 20, label: '20 điểm' },
  { value: null, label: '∞ Tự do' },
];

export function formatMatchTargetLabel(settings?: RoomMatchSettings | null): string {
  if (!settings || settings.targetPoints === null) return '∞ Tự do';
  return `Mốc ${settings.targetPoints}đ`;
}

export const DEFAULT_TIME_SETTINGS: RoomTimeSettings = {
  preset: 'unlimited',
  turnTimeLimitSec: null,
  pileOnTimeLimitSec: null,
};

export const TIME_PRESET_CONFIGS: {
  id: TimePreset;
  label: string;
  shortLabel: string;
  settings: RoomTimeSettings;
}[] = [
  {
    id: 'unlimited',
    label: 'Không giới hạn (Chơi với bạn)',
    shortLabel: 'Không giới hạn',
    settings: { preset: 'unlimited', turnTimeLimitSec: null, pileOnTimeLimitSec: null },
  },
  {
    id: 'standard',
    label: 'Tiêu chuẩn (30s lượt · 12s gửi ôm)',
    shortLabel: '30s / 12s',
    settings: { preset: 'standard', turnTimeLimitSec: 30, pileOnTimeLimitSec: 12 },
  },
  {
    id: 'fast',
    label: 'Tốc độ nhanh (15s lượt · 8s gửi ôm)',
    shortLabel: '15s / 8s',
    settings: { preset: 'fast', turnTimeLimitSec: 15, pileOnTimeLimitSec: 8 },
  },
  {
    id: 'custom',
    label: 'Tùy chỉnh thời gian',
    shortLabel: 'Tùy chỉnh',
    settings: { preset: 'custom', turnTimeLimitSec: 45, pileOnTimeLimitSec: 15 },
  },
];

export function formatTimeSettingsLabel(settings?: RoomTimeSettings | null): string {
  if (!settings || (settings.turnTimeLimitSec === null && settings.pileOnTimeLimitSec === null)) {
    return '∞ Không giới hạn';
  }
  const turn = settings.turnTimeLimitSec !== null ? `${settings.turnTimeLimitSec}s` : '∞';
  const pile = settings.pileOnTimeLimitSec !== null ? `${settings.pileOnTimeLimitSec}s` : '∞';
  return `${turn} lượt · ${pile} ôm`;
}

export interface RoomSummary {
  code: string;
  name: string;
  mode: GameMode;
  hostName: string;
  playerCount: number;
  maxPlayers: 4;
  spectatorCount: number;
  phase: 'waiting' | 'playing' | 'ended';
  hasPassword: boolean;
  timeSettings: RoomTimeSettings;
  matchSettings: RoomMatchSettings;
}

export interface ClientSpectatorView {
  playerId: string;
  name: string;
  initials: string;
  accent: string;
  connected: boolean;
  voiceJoined: boolean;
  micMuted: boolean;
  isSpeaking: boolean;
}

export interface MatchChampionSummary {
  title: string;
  subtitle: string;
  targetPoints: number;
  winnerTeam?: 0 | 1;
  winnerSeatIndex?: number;
  finalBoard: { label: string; points: number; isWinner: boolean }[];
}

export interface ClientSeatView {
  seatIndex: number;
  playerId: string;
  name: string;
  initials: string;
  accent: string;
  isBot: boolean;
  botControlled?: boolean;
  isHost: boolean;
  isReady: boolean;
  connected: boolean;
  voiceJoined: boolean;
  micMuted: boolean;
  isSpeaking: boolean;
  score: number;
  matchPoints: number;
  cardCount: number;
  cards: Card[];
  passed: boolean;
  declaredSam: boolean;
  melds: Card[][];
  discards: Card[];
  eatenIds: string[];
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  timestamp: number;
  isSystem?: boolean;
}

export interface WinnerSummary {
  seatIndex: number;
  name: string;
  reason: string;
  standings?: { seatIndex?: number; name: string; points: number; delta: number; totalMatchPoints?: number }[];
}

export interface BaiChuBout {
  id: string;
  attack: Card;
  defense: Card | null;
  attackerSeatIndex: number;
  isAllyFeed?: boolean;
}

export interface BaiChuDrawEntry {
  seatIndex: number;
  pickedNumber: number;
  card: Card;
}

export type BaiChuPhase =
  | 'inspect-hand'
  | 'draw-order'
  | 'choose-direction'
  | 'playing'
  | 'taking'
  | 'teammate-decision'
  | 'ended';

export type BaiChuActionKind = 'deal' | 'draw' | 'attack' | 'defend' | 'take' | 'pile-on' | null;

export type BaiChuAllyFeedStage = 'can-ask' | 'asking' | 'approved';

export interface BaiChuFinishReveal {
  seatIndex: number;
  rank: number;
  cards: Card[];
  endsAt: number;
}

export interface BaiChuClientState {
  phase: BaiChuPhase;
  isOneVsOne: boolean;
  activeSeatIndices: number[];
  inspectEndsAt: number | null;
  inspectReadySeats: number[];
  trumpSuit: Suit | null;
  trumpCard: Card | null;
  direction: 1 | -1 | null;
  drawTurnSeatIndex: number | null;
  drawRemaining: number;
  drawResults: BaiChuDrawEntry[];
  leaderSeatIndex: number | null;
  canCedeToTeammate: boolean;
  cededFromSeatIndex: number | null;
  attackerSeatIndex: number | null;
  activeAttackerSeatIndex: number | null;
  allyFeedSeatIndex?: number | null;
  allyFeedStage?: BaiChuAllyFeedStage | null;
  passedToTeammateFrom: number | null;
  defenderSeatIndex: number | null;
  bouts: BaiChuBout[];
  pileOnCards: { card: Card; fromSeatIndex: number }[];
  attackersDone: number[];
  pileOnDone: number[];
  takingEndsAt: number | null;
  discardCount: number;
  finishOrder: number[];
  teammateDecisionSeatIndex: number | null;
  resultType: 'team0' | 'team1' | 'draw' | null;
  lastActionType: BaiChuActionKind;
  lastDrawSeq: number;
  lastTakerSeatIndex?: number | null;
  lastRefillSeats?: number[];
  finishReveal?: BaiChuFinishReveal | null;
  myCoAttackEnabled?: boolean;
  teamCoAttackOpen?: boolean;
}

export interface PendingSeatSwap {
  fromSeatIndex: number;
  toSeatIndex: number;
  fromPlayerId: string;
  toPlayerId: string;
  fromName: string;
  toName: string;
}

export interface ClientRoomState {
  code: string;
  name: string;
  mode: GameMode;
  phase: 'waiting' | 'playing' | 'ended';
  hostId: string;
  roundKey: number;
  mySeatIndex: number;
  isSpectator: boolean;
  seats: (ClientSeatView | null)[];
  spectators: ClientSpectatorView[];
  pendingSeatSwap?: PendingSeatSwap | null;
  turnSeatIndex: number | null;
  turnEndsAt: number | null;
  timeSettings: RoomTimeSettings;
  matchSettings: RoomMatchSettings;
  matchRoundNumber: number;
  matchTeamPoints: [number, number];
  matchChampion: MatchChampionSummary | null;
  currentTrick: Card[];
  previousTrick: Card[];
  lastPlaySeatIndex: number | null;
  samDecisionPending: boolean;
  samDeclinedIds: string[];
  nocCount: number;
  phomPhase: 'draw' | 'discard' | 'ended';
  baiChu?: BaiChuClientState | null;
  fxEvent: FxBurst | null;
  winner: WinnerSummary | null;
  chat: ChatMessage[];
}
