import crypto from 'node:crypto';
import type { Card, FxBurst, Suit } from '../src/types/card';
import type {
  BaiChuActionKind,
  BaiChuAllyFeedStage,
  BaiChuBout,
  BaiChuClientState,
  BaiChuDrawEntry,
  BaiChuFinishReveal,
  BaiChuPhase,
  MatchChampionSummary,
  RoomMatchSettings,
  RoomTimeSettings,
  WinnerSummary,
} from '../src/types/multiplayer';
import { createDeck, shuffleDeck } from '../src/engine/deck';
import {
  canAttackBaiChuCards,
  canDefendBaiChu,
  canPileOnBaiChuCards,
  compareDrawCards,
  getBaiChuActiveAttackers,
  getBaiChuRefillOrder,
  getTableRankSet,
  getTeamId,
  getTeammateSeat,
  pickBotBaiChuAttack,
  sortBaiChu,
} from '../src/engine/baiChu';
import {
  decideBotBaiChuAllyAsk,
  decideBotBaiChuAllyAttack,
  decideBotBaiChuAllyRespond,
  decideBotBaiChuAttackWave,
  decideBotBaiChuDefense,
  decideBotBaiChuLeadAction,
  decideBotBaiChuPileOnWave,
  type BaiChuBotContext,
} from '../src/engine/baiChuBotAI';
import { authStore } from './authStore';

export interface BaiChuSeatLike {
  seatIndex: number;
  playerId: string;
  name: string;
  isBot: boolean;
  botControlled?: boolean;
  isReady: boolean;
  score: number;
  matchPoints: number;
  cards: Card[];
}

export function isBaiChuBotControlled(seat: BaiChuSeatLike | null | undefined): boolean {
  return Boolean(seat && (seat.isBot || seat.botControlled));
}

export interface ServerBaiChuState {
  phase: BaiChuPhase;
  isOneVsOne: boolean;
  activeSeatIndices: number[];
  inspectEndsAt: number | null;
  inspectReadySeats: Set<number>;
  trumpSuit: Suit | null;
  trumpCard: Card | null;
  direction: 1 | -1 | null;
  drawPool: Card[];
  drawTurnSeatIndex: number | null;
  drawResults: BaiChuDrawEntry[];
  leaderSeatIndex: number | null;
  canCedeToTeammate: boolean;
  cededFromSeatIndex: number | null;
  attackerSeatIndex: number | null;
  activeAttackerSeatIndex: number | null;
  allyFeedSeatIndex: number | null;
  allyFeedStage: BaiChuAllyFeedStage | null;
  passedToTeammateFrom: number | null;
  defenderSeatIndex: number | null;
  bouts: BaiChuBout[];
  pileOnCards: { card: Card; fromSeatIndex: number }[];
  attackersDone: Set<number>;
  coAttackOpenSeats: Set<number>;
  pileOnDone: Set<number>;
  takingEndsAt: number | null;
  discardCount: number;
  discardedCards: Card[];
  finishOrder: number[];
  teammateDecisionSeatIndex: number | null;
  teammateDecisionAsked: boolean;
  pendingPostDecisionResume: (() => void) | null;
  finishReveal: BaiChuFinishReveal | null;
  pendingFinishRevealResume: (() => void) | null;
  pendingRoundHoldResume?: (() => void) | null;
  resultType: 'team0' | 'team1' | 'draw' | null;
  lastActionType: BaiChuActionKind;
  lastDrawSeq: number;
  lastTakerSeatIndex: number | null;
  lastRefillSeats: number[];
  botDelayUntil: number;
}

export interface BaiChuRoomContext {
  hostId: string;
  phase: 'waiting' | 'playing' | 'ended';
  roundKey: number;
  seats: (BaiChuSeatLike | null)[];
  turnSeatIndex: number | null;
  turnEndsAt: number | null;
  timeSettings: RoomTimeSettings;
  matchSettings: RoomMatchSettings;
  matchRoundNumber: number;
  matchTeamPoints: [number, number];
  matchChampion: MatchChampionSummary | null;
  nocDeck: Card[];
  winner: WinnerSummary | null;
  lastBaiChuFirstSeatIndex: number | null;
  baiChu: ServerBaiChuState | null;
  botTimer: NodeJS.Timeout | null;
  phaseTimer: NodeJS.Timeout | null;
  takingTimer: NodeJS.Timeout | null;
  turnTimer: NodeJS.Timeout | null;
  clearTimers: () => void;
  setFx: (type: FxBurst['type'], title: string, subtitle?: string) => void;
  addSystemChat: (text: string) => void;
  broadcastRoom: () => void;
  broadcastLobby: () => void;
}

function getSuitVi(suit: Suit): string {
  switch (suit) {
    case 'spades':
      return '♠ Bích';
    case 'clubs':
      return '♣ Chuồn';
    case 'diamonds':
      return '♦ Rô';
    case 'hearts':
      return '♥ Cơ';
  }
}

function formatCardShort(card: Card): string {
  const rankLabel =
    card.rank === 15
      ? '2'
      : card.rank === 11
        ? 'J'
        : card.rank === 12
          ? 'Q'
          : card.rank === 13
            ? 'K'
            : card.rank === 14
              ? 'A'
              : String(card.rank);
  const suitGlyph =
    card.suit === 'spades'
      ? '♠'
      : card.suit === 'clubs'
        ? '♣'
        : card.suit === 'diamonds'
          ? '♦'
          : '♥';
  return `${rankLabel}${suitGlyph}`;
}

function refillBaiChuRing(
  room: BaiChuRoomContext,
  order: number[]
): { totalDrawn: number; maxDrawn: number; refillSeats: number[] } {
  const bc = room.baiChu!;
  let totalDrawn = 0;
  let maxDrawn = 0;
  const refillSeats: number[] = [];
  const refillNotes: string[] = [];
  for (const idx of order) {
    const trumpBefore = bc.trumpCard;
    const cnt = refillSeatToEight(room, idx);
    if (cnt > 0) {
      totalDrawn += cnt;
      if (cnt > maxDrawn) maxDrawn = cnt;
      refillSeats.push(idx);
      const gotTrump = Boolean(trumpBefore && !bc.trumpCard);
      const seatLabel = room.seats[idx]?.name ?? `Ghế ${idx + 1}`;
      refillNotes.push(
        `${seatLabel} (+${cnt}${gotTrump && trumpBefore ? ` · lá Chủ ${formatCardShort(trumpBefore)}` : ''})`
      );
    }
  }
  if (refillNotes.length > 0) {
    room.addSystemChat(`Bốc bù theo vòng: ${refillNotes.join(' → ')}`);
  }
  return { totalDrawn, maxDrawn, refillSeats };
}

export function buildBaiChuClientView(
  bc: ServerBaiChuState | null,
  viewerSeatIndex?: number | null
): BaiChuClientState | null {
  if (!bc) return null;
  const openSet = bc.coAttackOpenSeats ?? new Set(bc.activeSeatIndices);
  const myCoAttackEnabled =
    viewerSeatIndex !== undefined && viewerSeatIndex !== null && viewerSeatIndex >= 0
      ? openSet.has(viewerSeatIndex)
      : true;
  const canSeeTeamCoAttack =
    viewerSeatIndex === undefined ||
    viewerSeatIndex === null ||
    viewerSeatIndex < 0 ||
    bc.attackerSeatIndex === null ||
    getTeamId(viewerSeatIndex) === getTeamId(bc.attackerSeatIndex);
  const teamCoAttackOpen =
    canSeeTeamCoAttack &&
    !bc.isOneVsOne &&
    bc.finishOrder.length === 0 &&
    bc.attackerSeatIndex !== null
      ? openSet.has(bc.attackerSeatIndex)
      : undefined;
  return {
    phase: bc.phase,
    isOneVsOne: bc.isOneVsOne,
    activeSeatIndices: bc.activeSeatIndices,
    inspectEndsAt: bc.inspectEndsAt,
    inspectReadySeats: Array.from(bc.inspectReadySeats),
    trumpSuit: bc.trumpSuit,
    trumpCard: bc.trumpCard,
    direction: bc.direction,
    drawTurnSeatIndex: bc.drawTurnSeatIndex,
    drawRemaining: bc.drawPool.length,
    drawResults: bc.drawResults,
    leaderSeatIndex: bc.leaderSeatIndex,
    canCedeToTeammate: bc.canCedeToTeammate,
    cededFromSeatIndex: bc.cededFromSeatIndex,
    attackerSeatIndex: bc.attackerSeatIndex,
    activeAttackerSeatIndex: bc.activeAttackerSeatIndex,
    allyFeedSeatIndex: bc.allyFeedSeatIndex,
    allyFeedStage: bc.allyFeedStage,
    passedToTeammateFrom: bc.passedToTeammateFrom,
    defenderSeatIndex: bc.defenderSeatIndex,
    bouts: bc.bouts,
    pileOnCards: bc.pileOnCards,
    attackersDone: Array.from(bc.attackersDone),
    pileOnDone: Array.from(bc.pileOnDone),
    takingEndsAt: bc.takingEndsAt,
    discardCount: bc.discardCount,
    finishOrder: bc.finishOrder,
    teammateDecisionSeatIndex: bc.teammateDecisionSeatIndex,
    resultType: bc.resultType,
    lastActionType: bc.lastActionType,
    lastDrawSeq: bc.lastDrawSeq,
    lastTakerSeatIndex: bc.lastTakerSeatIndex,
    lastRefillSeats: bc.lastRefillSeats,
    finishReveal: bc.finishReveal,
    myCoAttackEnabled,
    ...(teamCoAttackOpen !== undefined ? { teamCoAttackOpen } : {}),
  };
}

function isSeatActive(room: BaiChuRoomContext, seatIndex: number): boolean {
  const bc = room.baiChu;
  const seat = room.seats[seatIndex];
  if (!bc || !seat) return false;
  return !bc.finishOrder.includes(seatIndex);
}

function isFourPlayerTeamPhase(room: BaiChuRoomContext): boolean {
  const bc = room.baiChu;
  if (!bc || bc.isOneVsOne) return false;
  return bc.activeSeatIndices.filter((idx) => isSeatActive(room, idx)).length === 4;
}

function nextActiveSeat(room: BaiChuRoomContext, fromIndex: number, dir: 1 | -1): number | null {
  const bc = room.baiChu;
  if (!bc) return null;
  if (bc.isOneVsOne) {
    return bc.activeSeatIndices.find((idx) => idx !== fromIndex && isSeatActive(room, idx)) ?? null;
  }
  for (let step = 1; step <= 3; step++) {
    const idx = (fromIndex + step * dir + 4) % 4;
    if (isSeatActive(room, idx)) return idx;
  }
  return null;
}

function drawFromNoc(room: BaiChuRoomContext, count: number): Card[] {
  const bc = room.baiChu;
  if (!bc || count <= 0 || room.nocDeck.length === 0) return [];
  const take = Math.min(count, room.nocDeck.length);
  const drawn = room.nocDeck.splice(0, take);
  if (room.nocDeck.length === 0) {
    bc.trumpCard = null;
  }
  return drawn;
}

function refillSeatToEight(room: BaiChuRoomContext, seatIndex: number): number {
  const bc = room.baiChu;
  const seat = room.seats[seatIndex];
  if (!bc || !seat || !isSeatActive(room, seatIndex)) return 0;
  const need = Math.max(0, 8 - seat.cards.length);
  if (need === 0 || room.nocDeck.length === 0) return 0;
  const drawn = drawFromNoc(room, need);
  seat.cards = sortBaiChu([...seat.cards, ...drawn], bc.trumpSuit);
  return drawn.length;
}

function recordFinishesIfEmpty(room: BaiChuRoomContext, seatsToCheck: number[]): number[] {
  const bc = room.baiChu;
  if (!bc || room.nocDeck.length > 0) return [];
  const newlyFinished: number[] = [];
  for (const idx of seatsToCheck) {
    const seat = room.seats[idx];
    if (!seat || bc.finishOrder.includes(idx)) continue;
    if (seat.cards.length === 0) {
      bc.finishOrder.push(idx);
      newlyFinished.push(idx);
    }
  }
  return newlyFinished;
}

function checkEndgameAfterFinish(
  room: BaiChuRoomContext,
  resumeAfterDecision: () => void
): boolean {
  const bc = room.baiChu;
  if (!bc || bc.finishOrder.length === 0) return false;

  if (bc.isOneVsOne) {
    const first = bc.finishOrder[0];
    const resultType = first === bc.activeSeatIndices[0] ? 'team0' : 'team1';
    finishBaiChuGame(room, resultType);
    return true;
  }

  const firstSeat = bc.finishOrder[0];
  const firstTeam = getTeamId(firstSeat);
  const firstMate = getTeammateSeat(firstSeat);
  const opponents = [0, 1, 2, 3].filter((i) => getTeamId(i) !== firstTeam);

  // If teammate already finished too -> immediate win!
  if (bc.finishOrder.includes(firstMate)) {
    finishBaiChuGame(room, firstTeam === 0 ? 'team0' : 'team1');
    return true;
  }

  // If both opponents already finished while firstMate still has cards -> Draw!
  if (opponents.every((opp) => bc.finishOrder.includes(opp))) {
    finishBaiChuGame(room, 'draw');
    return true;
  }

  // If 1 player just finished for the first time -> ask teammate to play 3-player ring or surrender (draw)
  if (bc.finishOrder.length === 1 && !bc.teammateDecisionAsked) {
    bc.teammateDecisionAsked = true;
    bc.phase = 'teammate-decision';
    bc.teammateDecisionSeatIndex = firstMate;
    bc.pendingPostDecisionResume = resumeAfterDecision;
    room.turnSeatIndex = firstMate;
    const firstName = room.seats[firstSeat]?.name ?? 'Đồng đội';
    room.setFx('baichu', 'VỀ NHẤT!', `${firstName} đã hết bài — chờ đồng đội quyết định`);
    scheduleBaiChuTurnTimeout(room);
    room.broadcastRoom();
    scheduleBaiChuBotIfNeeded(room);
    return true;
  }

  return false;
}

export function finishBaiChuGame(
  room: BaiChuRoomContext,
  resultType: 'team0' | 'team1' | 'draw'
) {
  const bc = room.baiChu;
  if (!bc) return;
  room.clearTimers();

  bc.phase = 'ended';
  bc.allyFeedSeatIndex = null;
  bc.allyFeedStage = null;
  bc.resultType = resultType;
  bc.teammateDecisionSeatIndex = null;
  bc.pendingPostDecisionResume = null;
  bc.finishReveal = null;
  bc.pendingFinishRevealResume = null;
  bc.pendingRoundHoldResume = null;
  room.phase = 'ended';
  room.turnSeatIndex = null;

  const firstSeat = bc.finishOrder[0] ?? bc.leaderSeatIndex ?? 0;
  room.lastBaiChuFirstSeatIndex = firstSeat;

  let winTeam: 0 | 1 | null = null;
  let winPoints = 0;
  if (resultType !== 'draw') {
    if (bc.isOneVsOne) {
      winTeam = firstSeat === bc.activeSeatIndices[0] ? 0 : 1;
      winPoints = 1;
    } else {
      winTeam = resultType === 'team0' ? 0 : 1;
      const isSweep =
        bc.finishOrder.length >= 2 &&
        getTeamId(bc.finishOrder[0]) === winTeam &&
        getTeamId(bc.finishOrder[1]) === winTeam;
      winPoints = isSweep ? 2 : 1;
    }
    room.matchTeamPoints = [
      winTeam === 0 ? room.matchTeamPoints[0] + winPoints : room.matchTeamPoints[0],
      winTeam === 1 ? room.matchTeamPoints[1] + winPoints : room.matchTeamPoints[1],
    ];
  }

  const standings: { seatIndex?: number; name: string; points: number; delta: number; totalMatchPoints?: number }[] = [];

  for (const i of bc.activeSeatIndices) {
    const s = room.seats[i];
    if (!s) continue;
    let delta = 0;
    let won = false;
    if (resultType !== 'draw') {
      if (bc.isOneVsOne) {
        won = i === firstSeat;
        delta = won ? winPoints : 0;
      } else {
        won = getTeamId(i) === winTeam;
        delta = won ? winPoints : 0;
      }
    }
    s.matchPoints += delta;
    if (won) {
      if (!s.isBot) s.score = authStore.updateUserScore(s.playerId, delta, true);
      else s.score += delta;
    }
    standings.push({ seatIndex: s.seatIndex, name: s.name, points: s.cards.length, delta, totalMatchPoints: s.matchPoints });
  }

  const firstSeatObj = room.seats[firstSeat];
  const winnerLabel = bc.isOneVsOne
    ? firstSeatObj?.name ?? 'Người chiến thắng'
    : resultType === 'team0'
      ? 'Đội Vàng (A–D)'
      : 'Đội Lam (B–C)';
  const pointSuffix = winPoints > 0 ? ` (+${winPoints} điểm)` : ' (+0 điểm)';
  room.winner = {
    seatIndex: firstSeat,
    name: resultType === 'draw' ? 'Hai Đội Hòa Nhau' : winnerLabel,
    reason:
      resultType === 'draw'
        ? `Ván đấu hòa · ${firstSeatObj?.name ?? 'Người về nhất'} về đầu nhưng đồng đội đầu hàng/về cuối`
        : bc.isOneVsOne
          ? `${winnerLabel} thắng ván 1vs1${pointSuffix}!`
          : winPoints === 2
            ? `${winnerLabel} thắng tuyệt đối (Nhất + Nhì)${pointSuffix}!`
            : `${winnerLabel} chiến thắng${pointSuffix}! (${firstSeatObj?.name ?? ''} về nhất)`,
    standings,
  };

  const target = room.matchSettings.targetPoints;
  if (target !== null && resultType !== 'draw' && winTeam !== null) {
    if (bc.isOneVsOne) {
      const winnerSeat = room.seats[firstSeat];
      if (winnerSeat && winnerSeat.matchPoints >= target) {
        const playersBoard = bc.activeSeatIndices
          .map((idx) => room.seats[idx])
          .filter((s): s is BaiChuSeatLike => s !== null)
          .sort((a, b) => b.matchPoints - a.matchPoints)
          .map((s) => ({
            label: s.name,
            points: s.matchPoints,
            isWinner: s.seatIndex === firstSeat,
          }));
        room.matchChampion = {
          title: `${winnerSeat.name} Vô Địch!`,
          subtitle: `Đạt ${winnerSeat.matchPoints}/${target} điểm sau ${room.matchRoundNumber} ván`,
          targetPoints: target,
          winnerSeatIndex: firstSeat,
          finalBoard: playersBoard,
        };
      }
    } else if (room.matchTeamPoints[winTeam] >= target) {
      const champTitle = winTeam === 0 ? 'Đội Vàng (A–D) Vô Địch!' : 'Đội Lam (B–C) Vô Địch!';
      const board = [
        { label: 'Đội Vàng (A–D)', points: room.matchTeamPoints[0], isWinner: winTeam === 0 },
        { label: 'Đội Lam (B–C)', points: room.matchTeamPoints[1], isWinner: winTeam === 1 },
      ].sort((a, b) => b.points - a.points);
      room.matchChampion = {
        title: champTitle,
        subtitle: `Đạt ${room.matchTeamPoints[winTeam]}/${target} điểm sau ${room.matchRoundNumber} ván`,
        targetPoints: target,
        winnerTeam: winTeam,
        finalBoard: board,
      };
    }
  }

  if (room.matchChampion) {
    room.setFx('win', 'VÔ ĐỊCH TRẬN!', `${room.matchChampion.title} · ${room.matchChampion.subtitle}`);
    room.addSystemChat(`🏆 ${room.matchChampion.title} (${room.matchChampion.subtitle})`);
  } else {
    room.setFx(
      'win',
      resultType === 'draw' ? 'HÒA VÁN!' : 'CHIẾN THẮNG!',
      room.winner.reason
    );
    room.addSystemChat(room.winner.reason);
  }

  for (const s of room.seats) {
    if (s) {
      s.botControlled = false;
      s.isReady = s.playerId === room.hostId || s.isBot;
    }
  }

  room.broadcastRoom();
  room.broadcastLobby();
}

export function startBaiChuRound(room: BaiChuRoomContext) {
  room.clearTimers();
  room.phase = 'playing';
  room.roundKey += 1;
  room.winner = null;
  room.nocDeck = [];

  const activeSeatIndices = room.seats
    .filter((s): s is BaiChuSeatLike => s !== null)
    .map((s) => s.seatIndex);
  const isOneVsOne = activeSeatIndices.length === 2;

  if (
    room.lastBaiChuFirstSeatIndex !== null &&
    !activeSeatIndices.includes(room.lastBaiChuFirstSeatIndex)
  ) {
    room.lastBaiChuFirstSeatIndex = null;
  }

  const isFirstGame = room.lastBaiChuFirstSeatIndex === null;

  // Always deal 8 cards first from shuffled 52-card deck!
  const deck = shuffleDeck(createDeck());
  let cursor = 0;
  for (let i = 0; i < 4; i++) {
    const s = room.seats[i];
    if (!s) continue;
    const dealt = deck.slice(cursor, cursor + 8);
    cursor += 8;
    s.cards = sortBaiChu(dealt, null);
  }
  const nocRemaining = deck.slice(cursor); // 20 cards in 2v2, 36 cards in 1v1
  room.nocDeck = nocRemaining;

  if (isFirstGame) {
    room.baiChu = {
      phase: 'inspect-hand',
      isOneVsOne,
      activeSeatIndices,
      inspectEndsAt: Date.now() + 10000,
      inspectReadySeats: new Set(),
      trumpSuit: null,
      trumpCard: null,
      direction: null,
      drawPool: [],
      drawTurnSeatIndex: null,
      drawResults: [],
      leaderSeatIndex: null,
      canCedeToTeammate: false,
      cededFromSeatIndex: null,
      attackerSeatIndex: null,
      activeAttackerSeatIndex: null,
      allyFeedSeatIndex: null,
      allyFeedStage: null,
      passedToTeammateFrom: null,
      defenderSeatIndex: null,
      bouts: [],
      pileOnCards: [],
      attackersDone: new Set(),
      coAttackOpenSeats: new Set(activeSeatIndices),
      pileOnDone: new Set(),
      takingEndsAt: null,
      discardCount: 0,
      discardedCards: [],
      finishOrder: [],
      teammateDecisionSeatIndex: null,
      teammateDecisionAsked: false,
      pendingPostDecisionResume: null,
      finishReveal: null,
      pendingFinishRevealResume: null,
      pendingRoundHoldResume: null,
      resultType: null,
      lastActionType: 'deal',
      lastDrawSeq: 1,
      lastTakerSeatIndex: null,
      lastRefillSeats: [],
      botDelayUntil: 0,
    };
    room.turnSeatIndex = null;
    room.addSystemChat(
      `Bài Chủ ${isOneVsOne ? '1vs1' : '2vs2'}: Đã chia 8 lá (Nọc ${nocRemaining.length} lá) — 10 giây xem bài trước khi bốc thăm!`
    );
    room.broadcastRoom();
    room.broadcastLobby();
    room.phaseTimer = setTimeout(() => {
      if (room.phase === 'playing' && room.baiChu?.phase === 'inspect-hand') {
        beginBaiChuDrawOrder(room);
      }
    }, 10000);
    return;
  }

  // Game 2+: previous winner keeps lead, reveal trump immediately from remaining Nọc
  room.baiChu = {
    phase: 'choose-direction',
    isOneVsOne,
    activeSeatIndices,
    inspectEndsAt: null,
    inspectReadySeats: new Set(),
    trumpSuit: null,
    trumpCard: null,
    direction: null,
    drawPool: [...nocRemaining],
    drawTurnSeatIndex: null,
    drawResults: [],
    leaderSeatIndex: room.lastBaiChuFirstSeatIndex!,
    canCedeToTeammate: !isOneVsOne,
    cededFromSeatIndex: null,
    attackerSeatIndex: room.lastBaiChuFirstSeatIndex!,
    activeAttackerSeatIndex: room.lastBaiChuFirstSeatIndex!,
    allyFeedSeatIndex: null,
    allyFeedStage: null,
    passedToTeammateFrom: null,
    defenderSeatIndex: null,
    bouts: [],
    pileOnCards: [],
    attackersDone: new Set(),
    coAttackOpenSeats: new Set(activeSeatIndices),
    pileOnDone: new Set(),
    takingEndsAt: null,
    discardCount: 0,
    discardedCards: [],
    finishOrder: [],
    teammateDecisionSeatIndex: null,
    teammateDecisionAsked: false,
    pendingPostDecisionResume: null,
    finishReveal: null,
    pendingFinishRevealResume: null,
    pendingRoundHoldResume: null,
    resultType: null,
    lastActionType: 'deal',
    lastDrawSeq: 1,
    lastTakerSeatIndex: null,
    lastRefillSeats: [],
    botDelayUntil: 0,
  };
  revealTrumpFromExistingNoc(room, room.lastBaiChuFirstSeatIndex!, !isOneVsOne);
}

export function beginBaiChuDrawOrder(room: BaiChuRoomContext) {
  const bc = room.baiChu;
  if (!bc || bc.phase !== 'inspect-hand') return;
  if (room.phaseTimer) {
    clearTimeout(room.phaseTimer);
    room.phaseTimer = null;
  }
  bc.phase = 'draw-order';
  bc.inspectEndsAt = null;
  bc.drawPool = [...room.nocDeck];
  bc.drawResults = [];
  bc.drawTurnSeatIndex = bc.activeSeatIndices[0] ?? 0;
  room.turnSeatIndex = bc.drawTurnSeatIndex;
  room.addSystemChat(
    `Bắt đầu bốc thăm chọn người đi đầu (chọn 1–${bc.drawPool.length} trên Nọc)!`
  );
  scheduleBaiChuTurnTimeout(room);
  room.broadcastRoom();
  scheduleBaiChuBotIfNeeded(room);
}

export function handleBaiChuReadyDraw(
  room: BaiChuRoomContext,
  playerId: string
): { ok: boolean; error?: string } {
  const bc = room.baiChu;
  if (!bc || bc.phase !== 'inspect-hand') {
    return { ok: false, error: 'Không trong giai đoạn xem bài.' };
  }
  const seat = room.seats.find((s) => s?.playerId === playerId);
  if (!seat || !bc.activeSeatIndices.includes(seat.seatIndex)) {
    return { ok: false, error: 'Không tìm thấy vị trí.' };
  }
  bc.inspectReadySeats.add(seat.seatIndex);
  const humanSeats = bc.activeSeatIndices.filter((idx) => {
    const s = room.seats[idx];
    return s && !isBaiChuBotControlled(s);
  });
  if (humanSeats.every((idx) => bc.inspectReadySeats.has(idx))) {
    beginBaiChuDrawOrder(room);
    return { ok: true };
  }
  room.broadcastRoom();
  scheduleBaiChuBotIfNeeded(room);
  return { ok: true };
}

function revealTrumpFromExistingNoc(
  room: BaiChuRoomContext,
  leaderSeatIndex: number,
  canCedeToTeammate: boolean
) {
  const bc = room.baiChu;
  if (!bc) return;

  // Return drawn cards back into the remaining Nọc & reshuffle before picking Trump
  const fullNoc = shuffleDeck([
    ...bc.drawPool,
    ...bc.drawResults.map((d) => d.card),
  ]);
  const trumpIdx = crypto.randomInt(0, fullNoc.length);
  const trumpCard = fullNoc[trumpIdx];
  const nocOrder = [...fullNoc.filter((_, idx) => idx !== trumpIdx), trumpCard];
  const trumpSuit = trumpCard.suit;

  for (const idx of bc.activeSeatIndices) {
    const s = room.seats[idx];
    if (s) {
      s.cards = sortBaiChu(s.cards, trumpSuit);
    }
  }

  room.nocDeck = nocOrder;
  bc.trumpSuit = trumpSuit;
  bc.trumpCard = trumpCard;
  bc.drawPool = [];
  bc.drawTurnSeatIndex = null;
  bc.leaderSeatIndex = leaderSeatIndex;
  bc.cededFromSeatIndex = null;
  bc.attackerSeatIndex = leaderSeatIndex;
  bc.activeAttackerSeatIndex = leaderSeatIndex;
  bc.passedToTeammateFrom = null;
  bc.bouts = [];
  bc.pileOnCards = [];
  bc.attackersDone.clear();
  bc.pileOnDone.clear();
  bc.allyFeedSeatIndex = null;
  bc.allyFeedStage = null;
  bc.finishReveal = null;
  bc.pendingFinishRevealResume = null;
  bc.lastActionType = 'deal';

  const leaderName = room.seats[leaderSeatIndex]?.name ?? 'Người đi đầu';
  if (bc.isOneVsOne) {
    bc.phase = 'playing';
    bc.direction = 1;
    bc.canCedeToTeammate = false;
    bc.defenderSeatIndex = nextActiveSeat(room, leaderSeatIndex, 1);
    room.turnSeatIndex = leaderSeatIndex;
    room.setFx('baichu', `CHẤT CHỦ: ${getSuitVi(trumpSuit)}`, `${leaderName} tấn công trước!`);
    room.addSystemChat(
      `Chất Chủ là ${getSuitVi(trumpSuit)} (Nọc ${nocOrder.length} lá). ${leaderName} tấn đầu!`
    );
  } else {
    bc.phase = 'choose-direction';
    bc.direction = null;
    bc.canCedeToTeammate = canCedeToTeammate;
    bc.defenderSeatIndex = null;
    room.turnSeatIndex = leaderSeatIndex;
    room.setFx('baichu', `CHẤT CHỦ: ${getSuitVi(trumpSuit)}`, `${leaderName} chọn hướng tấn`);
    room.addSystemChat(
      `Chất Chủ là ${getSuitVi(trumpSuit)} (Nọc ${nocOrder.length} lá). ${leaderName} chọn hướng đánh.`
    );
  }

  scheduleBaiChuTurnTimeout(room);
  room.broadcastRoom();
  room.broadcastLobby();
  scheduleBaiChuBotIfNeeded(room);
}

export function handleBaiChuPickDraw(
  room: BaiChuRoomContext,
  playerId: string,
  pickedNumber: number
): { ok: boolean; error?: string } {
  const bc = room.baiChu;
  if (!bc || bc.phase !== 'draw-order') {
    return { ok: false, error: 'Không trong giai đoạn bốc thăm.' };
  }
  const seat = room.seats.find((s) => s?.playerId === playerId);
  if (!seat || bc.drawTurnSeatIndex !== seat.seatIndex) {
    return { ok: false, error: 'Chưa tới lượt bạn bốc số.' };
  }
  const max = bc.drawPool.length;
  if (!Number.isInteger(pickedNumber) || pickedNumber < 1 || pickedNumber > max) {
    return { ok: false, error: `Vui lòng chọn số từ 1 đến ${max}.` };
  }

  const card = bc.drawPool.splice(pickedNumber - 1, 1)[0];
  bc.drawResults.push({ seatIndex: seat.seatIndex, pickedNumber, card });

  if (bc.drawResults.length < bc.activeSeatIndices.length) {
    bc.drawTurnSeatIndex = bc.activeSeatIndices[bc.drawResults.length];
    room.turnSeatIndex = bc.drawTurnSeatIndex;
    scheduleBaiChuTurnTimeout(room);
    room.broadcastRoom();
    scheduleBaiChuBotIfNeeded(room);
    return { ok: true };
  }

  // All active players picked -> reveal highest card winner, then pick Trump from Nọc
  bc.drawTurnSeatIndex = null;
  room.turnSeatIndex = null;
  let best = bc.drawResults[0];
  for (const entry of bc.drawResults.slice(1)) {
    if (compareDrawCards(entry.card, best.card) > 0) best = entry;
  }
  bc.leaderSeatIndex = best.seatIndex;
  const winnerName = room.seats[best.seatIndex]?.name ?? 'Người chơi';
  room.setFx('baichu', `${winnerName} ĐI ĐẦU!`, `Bốc được lá lớn nhất · Lật Chất Chủ sau 5s`);
  room.addSystemChat(`${winnerName} bốc được lá cao nhất và tấn công đầu tiên!`);
  room.clearTimers();
  room.broadcastRoom();

  room.phaseTimer = setTimeout(() => {
    if (room.phase !== 'playing' || !room.baiChu) return;
    revealTrumpFromExistingNoc(room, best.seatIndex, false);
  }, 5000);

  return { ok: true };
}

export function handleBaiChuCedeToTeammate(
  room: BaiChuRoomContext,
  playerId: string
): { ok: boolean; error?: string } {
  const bc = room.baiChu;
  if (!bc || bc.phase !== 'choose-direction' || !bc.canCedeToTeammate) {
    return { ok: false, error: 'Không thể nhường lượt lúc này.' };
  }
  const seat = room.seats.find((s) => s?.playerId === playerId);
  if (!seat || bc.leaderSeatIndex !== seat.seatIndex) {
    return { ok: false, error: 'Chỉ người đi đầu mới được nhường lượt.' };
  }

  const mateIdx = getTeammateSeat(seat.seatIndex);
  bc.cededFromSeatIndex = seat.seatIndex;
  bc.leaderSeatIndex = mateIdx;
  bc.attackerSeatIndex = mateIdx;
  bc.activeAttackerSeatIndex = mateIdx;
  bc.canCedeToTeammate = false;
  room.turnSeatIndex = mateIdx;

  const mateName = room.seats[mateIdx]?.name ?? 'Đồng đội';
  room.addSystemChat(`${seat.name} đã nhường lượt tấn công đầu cho đồng đội ${mateName}.`);
  scheduleBaiChuTurnTimeout(room);
  room.broadcastRoom();
  scheduleBaiChuBotIfNeeded(room);
  return { ok: true };
}

export function handleBaiChuChooseDirection(
  room: BaiChuRoomContext,
  playerId: string,
  direction: 1 | -1
): { ok: boolean; error?: string } {
  const bc = room.baiChu;
  if (!bc || bc.phase !== 'choose-direction') {
    return { ok: false, error: 'Không trong giai đoạn chọn hướng đánh.' };
  }
  const seat = room.seats.find((s) => s?.playerId === playerId);
  if (!seat || bc.leaderSeatIndex !== seat.seatIndex) {
    return { ok: false, error: 'Chỉ người dẫn lượt mới chọn hướng đánh.' };
  }

  bc.direction = direction;
  bc.phase = 'playing';
  bc.attackerSeatIndex = seat.seatIndex;
  bc.activeAttackerSeatIndex = seat.seatIndex;
  bc.allyFeedSeatIndex = null;
  bc.allyFeedStage = null;
  bc.passedToTeammateFrom = null;
  bc.defenderSeatIndex = nextActiveSeat(room, seat.seatIndex, direction);
  bc.bouts = [];
  bc.pileOnCards = [];
  bc.attackersDone.clear();
  bc.pileOnDone.clear();
  room.turnSeatIndex = seat.seatIndex;

  const defName =
    bc.defenderSeatIndex !== null ? room.seats[bc.defenderSeatIndex]?.name ?? '' : '';
  const dirLabel = direction === 1 ? 'Phải (ngược kim đồng hồ)' : 'Trái (thuận kim đồng hồ)';
  room.addSystemChat(`${seat.name} chọn vòng ${dirLabel}, tấn công ${defName}.`);
  scheduleBaiChuTurnTimeout(room);
  room.broadcastRoom();
  scheduleBaiChuBotIfNeeded(room);
  return { ok: true };
}

function getActiveAttackers(room: BaiChuRoomContext): number[] {
  const bc = room.baiChu;
  if (!bc) return [];
  return getBaiChuActiveAttackers({
    isOneVsOne: bc.isOneVsOne,
    activeSeatIndices: bc.activeSeatIndices,
    finishOrder: bc.finishOrder,
    attackerSeatIndex: bc.attackerSeatIndex,
    defenderSeatIndex: bc.defenderSeatIndex,
    direction: bc.direction,
    getCardCount: (idx) => room.seats[idx]?.cards.length ?? 0,
  });
}

function isRoundCoAttackOpen(room: BaiChuRoomContext): boolean {
  const bc = room.baiChu;
  if (!bc || !isFourPlayerTeamPhase(room) || bc.attackerSeatIndex === null) return false;
  const openSet = bc.coAttackOpenSeats ?? new Set(bc.activeSeatIndices);
  return openSet.has(bc.attackerSeatIndex);
}

function getAllowedFollowUpAttackers(room: BaiChuRoomContext): number[] {
  const bc = room.baiChu;
  if (!bc || bc.attackerSeatIndex === null) return [];
  const active = getActiveAttackers(room);
  if (bc.bouts.length === 0) {
    return active.includes(bc.attackerSeatIndex) ? [bc.attackerSeatIndex] : [];
  }
  if (!isFourPlayerTeamPhase(room) || isRoundCoAttackOpen(room)) {
    return active;
  }
  const nextSeq = active.find((idx) => !bc.attackersDone.has(idx));
  return nextSeq !== undefined ? [nextSeq] : [];
}

export function handleBaiChuSetCoAttack(
  room: BaiChuRoomContext,
  playerId: string,
  enabled: boolean
): { ok: boolean; error?: string } {
  const bc = room.baiChu;
  if (!bc) return { ok: false, error: 'Chưa trong ván Bài Chủ.' };
  const seat = room.seats.find((s) => s?.playerId === playerId);
  if (!seat) return { ok: false, error: 'Không tìm thấy vị trí của bạn.' };
  if (!bc.coAttackOpenSeats) bc.coAttackOpenSeats = new Set(bc.activeSeatIndices);
  if (enabled) bc.coAttackOpenSeats.add(seat.seatIndex);
  else bc.coAttackOpenSeats.delete(seat.seatIndex);

  if (
    bc.phase === 'playing' &&
    !bc.finishReveal &&
    bc.allyFeedSeatIndex === null &&
    !bc.bouts.some((b) => !b.defense) &&
    bc.bouts.length > 0 &&
    seat.seatIndex === bc.attackerSeatIndex
  ) {
    const allowed = getAllowedFollowUpAttackers(room);
    bc.activeAttackerSeatIndex = allowed[0] ?? bc.attackerSeatIndex;
    room.turnSeatIndex = bc.activeAttackerSeatIndex;
    scheduleBaiChuTurnTimeout(room);
  }
  room.broadcastRoom();
  scheduleBaiChuBotIfNeeded(room);
  return { ok: true };
}

function getActiveBaiChuTurnSeat(room: BaiChuRoomContext): number | null {
  const bc = room.baiChu;
  if (!bc || room.phase !== 'playing' || bc.finishReveal || bc.pendingRoundHoldResume) return null;
  if (bc.phase === 'draw-order') return bc.drawTurnSeatIndex;
  if (bc.phase === 'choose-direction') return bc.leaderSeatIndex;
  if (bc.phase === 'teammate-decision') return bc.teammateDecisionSeatIndex;
  if (bc.phase === 'playing') {
    if (bc.bouts.some((b) => !b.defense)) return bc.defenderSeatIndex;
    if (bc.allyFeedSeatIndex !== null) {
      return bc.allyFeedStage === 'asking' ? bc.defenderSeatIndex : bc.allyFeedSeatIndex;
    }
    if (bc.bouts.length === 0) {
      return bc.attackerSeatIndex;
    }
    const allowed = getAllowedFollowUpAttackers(room);
    const pending = allowed.filter((idx) => !bc.attackersDone.has(idx));
    const humanPending = pending.find((idx) => !isBaiChuBotControlled(room.seats[idx]));
    return humanPending ?? pending[0] ?? bc.activeAttackerSeatIndex ?? bc.attackerSeatIndex;
  }
  return null;
}

export function scheduleBaiChuTurnTimeout(room: BaiChuRoomContext) {
  if (room.turnTimer) {
    clearTimeout(room.turnTimer);
    room.turnTimer = null;
  }
  room.turnEndsAt = null;

  const bc = room.baiChu;
  if (!bc || room.phase !== 'playing' || bc.phase === 'taking' || bc.phase === 'ended') return;
  const limitSec = room.timeSettings.turnTimeLimitSec;
  if (limitSec === null) return;

  const activeSeatIdx = getActiveBaiChuTurnSeat(room);
  if (activeSeatIdx === null) return;
  const seat = room.seats[activeSeatIdx];
  if (!seat || isBaiChuBotControlled(seat)) return;

  room.turnEndsAt = Date.now() + limitSec * 1000;
  room.turnTimer = setTimeout(() => {
    if (room.phase !== 'playing' || !room.baiChu) return;
    const curBc = room.baiChu;
    if (getActiveBaiChuTurnSeat(room) !== activeSeatIdx) return;

    if (curBc.phase === 'draw-order') {
      const pick = crypto.randomInt(1, Math.max(2, curBc.drawPool.length + 1));
      room.addSystemChat(`${seat.name} hết giờ — tự động bốc số #${pick}.`);
      handleBaiChuPickDraw(room, seat.playerId, pick);
      return;
    }
    if (curBc.phase === 'choose-direction') {
      room.addSystemChat(`${seat.name} hết giờ — tự động chọn tấn Phải.`);
      handleBaiChuChooseDirection(room, seat.playerId, 1);
      return;
    }
    if (curBc.phase === 'teammate-decision') {
      room.addSystemChat(`${seat.name} hết giờ — tự động chọn Đánh tiếp vòng 3 người.`);
      handleBaiChuTeammateChoice(room, seat.playerId, 'continue');
      return;
    }
    if (curBc.phase === 'playing') {
      if (curBc.bouts.some((b) => !b.defense) && curBc.defenderSeatIndex === activeSeatIdx) {
        room.addSystemChat(`${seat.name} hết giờ đỡ — tự động ôm bài.`);
        handleBaiChuTake(room, seat.playerId);
        return;
      }
      if (curBc.bouts.length === 0 && curBc.trumpSuit) {
        const autoCard = pickBotBaiChuAttack(seat.cards, curBc.bouts, curBc.pileOnCards, curBc.trumpSuit);
        if (autoCard) {
          room.addSystemChat(`${seat.name} hết giờ — tự động mở đợt tấn.`);
          handleBaiChuAttack(room, seat.playerId, [autoCard.id]);
          return;
        }
      }
      if (curBc.bouts.length > 0 && curBc.bouts.every((b) => b.defense !== null)) {
        if (curBc.allyFeedSeatIndex !== null && curBc.allyFeedStage === 'asking' && curBc.defenderSeatIndex === activeSeatIdx) {
          room.addSystemChat(`${seat.name} hết giờ trả lời — tự động từ chối tấn đồng đội.`);
          handleBaiChuAllyRespond(room, seat.playerId, false);
          return;
        }
        room.addSystemChat(
          curBc.allyFeedSeatIndex === activeSeatIdx
            ? `${seat.name} hết giờ — tự động kết thúc đợt.`
            : `${seat.name} hết giờ tấn thêm — tự động kết thúc đợt.`
        );
        if (curBc.allyFeedSeatIndex !== activeSeatIdx) {
          for (const idx of getActiveAttackers(room)) {
            curBc.attackersDone.add(idx);
          }
          maybePromptAllyFeedOrResolve(room);
          return;
        }
        handleBaiChuDoneAttack(room, seat.playerId);
      }
    }
  }, limitSec * 1000);
}

export function flushBaiChuFinishReveal(room: BaiChuRoomContext) {
  const bc = room.baiChu;
  if (room.phase !== 'playing' || !bc || !bc.finishReveal) return;
  if (room.phaseTimer) {
    clearTimeout(room.phaseTimer);
    room.phaseTimer = null;
  }
  const resume = bc.pendingFinishRevealResume;
  bc.finishReveal = null;
  bc.pendingFinishRevealResume = null;
  resume?.();
}

export function flushBaiChuRoundHold(room: BaiChuRoomContext) {
  const bc = room.baiChu;
  if (room.phase !== 'playing' || !bc || !bc.pendingRoundHoldResume) return;
  if (room.phaseTimer) {
    clearTimeout(room.phaseTimer);
    room.phaseTimer = null;
  }
  const resume = bc.pendingRoundHoldResume;
  bc.pendingRoundHoldResume = null;
  resume?.();
}

function startBaiChuRoundHold(
  room: BaiChuRoomContext,
  delayMs: number,
  onAfterHold: () => void
) {
  const bc = room.baiChu;
  if (!bc) return;
  if (room.turnTimer) {
    clearTimeout(room.turnTimer);
    room.turnTimer = null;
  }
  if (room.botTimer) {
    clearTimeout(room.botTimer);
    room.botTimer = null;
  }
  if (room.phaseTimer) {
    clearTimeout(room.phaseTimer);
    room.phaseTimer = null;
  }
  if (room.takingTimer) {
    clearTimeout(room.takingTimer);
    room.takingTimer = null;
  }
  room.turnEndsAt = null;
  room.turnSeatIndex = null;
  bc.activeAttackerSeatIndex = null;
  bc.allyFeedSeatIndex = null;
  bc.allyFeedStage = null;
  bc.pendingRoundHoldResume = onAfterHold;
  room.broadcastRoom();
  room.phaseTimer = setTimeout(() => {
    flushBaiChuRoundHold(room);
  }, delayMs);
}

function collectSeatTableCards(bc: ServerBaiChuState, seatIndex: number): Card[] {
  const cards: Card[] = [];
  for (const b of bc.bouts) {
    if (b.attackerSeatIndex === seatIndex) cards.push(b.attack);
    if (bc.defenderSeatIndex === seatIndex && b.defense) cards.push(b.defense);
  }
  for (const p of bc.pileOnCards) {
    if (p.fromSeatIndex === seatIndex) cards.push(p.card);
  }
  if (cards.length > 0) return cards;
  const lastBout = bc.bouts[bc.bouts.length - 1];
  if (lastBout) return [lastBout.defense ?? lastBout.attack];
  const lastPile = bc.pileOnCards[bc.pileOnCards.length - 1];
  return lastPile ? [lastPile.card] : [];
}

function startBaiChuFinishReveal(
  room: BaiChuRoomContext,
  seatIndex: number,
  cards: Card[],
  onAfterReveal: () => void
) {
  const bc = room.baiChu;
  if (!bc) return;
  if (room.turnTimer) {
    clearTimeout(room.turnTimer);
    room.turnTimer = null;
  }
  if (room.botTimer) {
    clearTimeout(room.botTimer);
    room.botTimer = null;
  }
  if (room.phaseTimer) {
    clearTimeout(room.phaseTimer);
    room.phaseTimer = null;
  }
  if (room.takingTimer) {
    clearTimeout(room.takingTimer);
    room.takingTimer = null;
  }
  room.turnEndsAt = null;
  room.turnSeatIndex = null;
  bc.activeAttackerSeatIndex = null;
  bc.allyFeedSeatIndex = null;
  bc.allyFeedStage = null;
  bc.pendingRoundHoldResume = null;

  const finishIdx = bc.finishOrder.indexOf(seatIndex);
  const rank = finishIdx !== -1 ? finishIdx + 1 : Math.max(1, bc.finishOrder.length);
  const rankLabel = rank === 1 ? 'về nhất' : rank === 2 ? 'về nhì' : rank === 3 ? 'về ba' : `hạng #${rank}`;
  const seatName = room.seats[seatIndex]?.name ?? 'Người chơi';

  bc.finishReveal = {
    seatIndex,
    rank,
    cards: [...cards],
    endsAt: Date.now() + 5000,
  };
  bc.pendingFinishRevealResume = onAfterReveal;

  room.addSystemChat(`${seatName} đánh lá cuối (${rankLabel}) — giữ bài 5 giây để cả bàn xem!`);
  room.broadcastRoom();
  room.phaseTimer = setTimeout(() => {
    flushBaiChuFinishReveal(room);
  }, 5000);
}

function resolveDefenseSuccess(room: BaiChuRoomContext) {
  const bc = room.baiChu;
  if (!bc || bc.attackerSeatIndex === null || bc.defenderSeatIndex === null || !bc.direction) return;
  bc.pendingRoundHoldResume = null;

  // Refill all active seats up to 8 BEFORE clearing bouts so any empty-hand finisher gets 5s last-card reveal
  const order = getBaiChuRefillOrder({
    isOneVsOne: bc.isOneVsOne,
    activeSeatIndices: bc.activeSeatIndices,
    finishOrder: bc.finishOrder,
    attackerSeatIndex: bc.attackerSeatIndex,
    defenderSeatIndex: bc.defenderSeatIndex,
    direction: bc.direction,
    took: false,
  });
  const { totalDrawn, maxDrawn, refillSeats } = refillBaiChuRing(room, order);
  bc.lastTakerSeatIndex = null;
  bc.lastRefillSeats = refillSeats;
  bc.botDelayUntil = maxDrawn > 0 ? Date.now() + Math.min(4400, 800 + maxDrawn * 580) : 0;
  if (totalDrawn > 0) {
    bc.lastActionType = 'draw';
    bc.lastDrawSeq += 1;
  }

  const newlyFinished = recordFinishesIfEmpty(room, order);

  const finalizeDefenseClear = () => {
    bc.discardCount += bc.bouts.reduce((sum, b) => sum + 1 + (b.defense ? 1 : 0), 0);
    if (!bc.discardedCards) bc.discardedCards = [];
    for (const b of bc.bouts) {
      bc.discardedCards.push(b.attack);
      if (b.defense) bc.discardedCards.push(b.defense);
    }
    bc.bouts = [];
    bc.pileOnCards = [];
    bc.attackersDone.clear();
    bc.pileOnDone.clear();
    bc.allyFeedSeatIndex = null;
    bc.allyFeedStage = null;
    bc.finishReveal = null;
    bc.pendingFinishRevealResume = null;

    const advanceNextAttacker = () => {
      const prevDef = bc.defenderSeatIndex!;
      const nextAttacker = isSeatActive(room, prevDef)
        ? prevDef
        : nextActiveSeat(room, prevDef, bc.direction!);
      const nextDefender =
        nextAttacker !== null ? nextActiveSeat(room, nextAttacker, bc.direction!) : null;
      if (nextAttacker === null || nextDefender === null) {
        const first = bc.finishOrder[0] ?? nextAttacker ?? 0;
        finishBaiChuGame(
          room,
          bc.isOneVsOne
            ? first === bc.activeSeatIndices[0]
              ? 'team0'
              : 'team1'
            : getTeamId(first) === 0
              ? 'team0'
              : 'team1'
        );
        return;
      }
      bc.defenderSeatIndex = nextDefender;
      bc.phase = 'playing';
      bc.attackerSeatIndex = nextAttacker;
      bc.activeAttackerSeatIndex = nextAttacker;
      bc.allyFeedSeatIndex = null;
      bc.allyFeedStage = null;
      bc.passedToTeammateFrom = null;
      room.turnSeatIndex = nextAttacker;
      scheduleBaiChuTurnTimeout(room);
      room.broadcastRoom();
      scheduleBaiChuBotIfNeeded(room);
    };

    if (checkEndgameAfterFinish(room, advanceNextAttacker)) return;
    advanceNextAttacker();
  };

  if (newlyFinished.length > 0 && bc.bouts.length > 0) {
    const revealCards = newlyFinished.flatMap((idx) => collectSeatTableCards(bc, idx));
    startBaiChuFinishReveal(room, newlyFinished[0], revealCards, finalizeDefenseClear);
    return;
  }

  finalizeDefenseClear();
}

function resolveTakingFinish(room: BaiChuRoomContext) {
  const bc = room.baiChu;
  if (!bc || bc.attackerSeatIndex === null || bc.defenderSeatIndex === null || !bc.direction) return;
  if (room.takingTimer) {
    clearTimeout(room.takingTimer);
    room.takingTimer = null;
  }
  bc.takingEndsAt = null;
  bc.pendingRoundHoldResume = null;

  const defIdx = bc.defenderSeatIndex;

  // Refill active non-takers up to 8 BEFORE clearing bouts so any empty-hand finisher gets 5s last-card reveal
  const refillOrder = getBaiChuRefillOrder({
    isOneVsOne: bc.isOneVsOne,
    activeSeatIndices: bc.activeSeatIndices,
    finishOrder: bc.finishOrder,
    attackerSeatIndex: bc.attackerSeatIndex,
    defenderSeatIndex: defIdx,
    direction: bc.direction,
    took: true,
  });
  const { maxDrawn, refillSeats } = refillBaiChuRing(room, refillOrder);
  bc.lastTakerSeatIndex = defIdx;
  bc.lastRefillSeats = refillSeats;
  bc.botDelayUntil = maxDrawn > 0 ? Date.now() + Math.min(4400, 800 + maxDrawn * 580) : 0;
  bc.lastActionType = 'take';
  bc.lastDrawSeq += 1;

  const newlyFinished = recordFinishesIfEmpty(room, refillOrder);

  const finalizeTakeClear = () => {
    const defSeat = room.seats[defIdx];
    if (defSeat) {
      const gained: Card[] = [];
      for (const b of bc.bouts) {
        gained.push(b.attack);
        if (b.defense) gained.push(b.defense);
      }
      for (const p of bc.pileOnCards) gained.push(p.card);
      defSeat.cards = sortBaiChu([...defSeat.cards, ...gained], bc.trumpSuit);
      room.addSystemChat(`${defSeat.name} đã ôm ${gained.length} lá bài.`);
    }

    bc.bouts = [];
    bc.pileOnCards = [];
    bc.attackersDone.clear();
    bc.pileOnDone.clear();
    bc.allyFeedSeatIndex = null;
    bc.allyFeedStage = null;
    bc.finishReveal = null;
    bc.pendingFinishRevealResume = null;

    const advanceAfterTake = () => {
      const nextAttacker = nextActiveSeat(room, defIdx, bc.direction!);
      const nextDefender =
        nextAttacker !== null ? nextActiveSeat(room, nextAttacker, bc.direction!) : null;
      if (nextAttacker === null || nextDefender === null) {
        const first = bc.finishOrder[0] ?? nextAttacker ?? 0;
        finishBaiChuGame(
          room,
          bc.isOneVsOne
            ? first === bc.activeSeatIndices[0]
              ? 'team0'
              : 'team1'
            : getTeamId(first) === 0
              ? 'team0'
              : 'team1'
        );
        return;
      }

      bc.phase = 'playing';
      bc.attackerSeatIndex = nextAttacker;
      bc.activeAttackerSeatIndex = nextAttacker;
      bc.allyFeedSeatIndex = null;
      bc.allyFeedStage = null;
      bc.passedToTeammateFrom = null;
      bc.defenderSeatIndex = nextDefender;
      room.turnSeatIndex = nextAttacker;
      scheduleBaiChuTurnTimeout(room);
      room.broadcastRoom();
      scheduleBaiChuBotIfNeeded(room);
    };

    if (checkEndgameAfterFinish(room, advanceAfterTake)) return;
    advanceAfterTake();
  };

  if (newlyFinished.length > 0 && (bc.bouts.length > 0 || bc.pileOnCards.length > 0)) {
    const revealCards = newlyFinished.flatMap((idx) => collectSeatTableCards(bc, idx));
    startBaiChuFinishReveal(room, newlyFinished[0], revealCards, finalizeTakeClear);
    return;
  }

  finalizeTakeClear();
}

export function handleBaiChuAttack(
  room: BaiChuRoomContext,
  playerId: string,
  cardIds: string[]
): { ok: boolean; error?: string } {
  const bc = room.baiChu;
  if (!bc || bc.phase !== 'playing' || bc.attackerSeatIndex === null || bc.defenderSeatIndex === null) {
    return { ok: false, error: 'Chưa tới giai đoạn tấn công.' };
  }
  if (bc.finishReveal || bc.pendingRoundHoldResume) {
    return { ok: false, error: 'Đang hiển thị lá bài cuối...' };
  }
  const seat = room.seats.find((s) => s?.playerId === playerId);
  if (!seat || !isSeatActive(room, seat.seatIndex)) {
    return { ok: false, error: 'Bạn không tham gia lượt này.' };
  }

  const teamPhase = isFourPlayerTeamPhase(room);
  const activeAttackers = getActiveAttackers(room);
  const allowedFollowUp = getAllowedFollowUpAttackers(room);
  const undefendedCount = bc.bouts.filter((b) => !b.defense).length;
  const isAllyFeedMove =
    teamPhase &&
    bc.allyFeedSeatIndex !== null &&
    bc.allyFeedStage === 'approved' &&
    seat.seatIndex === bc.allyFeedSeatIndex;
  const canSimultaneousThrow =
    !isAllyFeedMove &&
    bc.bouts.length > 0 &&
    undefendedCount > 0 &&
    isRoundCoAttackOpen(room) &&
    activeAttackers.includes(seat.seatIndex);
  const isAllowedAttacker =
    bc.bouts.length === 0
      ? seat.seatIndex === bc.attackerSeatIndex
      : undefendedCount > 0
        ? canSimultaneousThrow
        : allowedFollowUp.includes(seat.seatIndex);
  if (!isAllyFeedMove && (!isAllowedAttacker || bc.allyFeedSeatIndex !== null)) {
    const waitMsg =
      bc.allyFeedSeatIndex !== null
        ? seat.seatIndex === bc.allyFeedSeatIndex && bc.allyFeedStage === 'can-ask'
          ? 'Hãy bấm «Hỏi tấn đồng đội» và đợi đồng đội đồng ý trước khi chọn bài tấn.'
          : bc.allyFeedStage === 'asking'
            ? 'Đang chờ đồng đội trả lời Đồng ý hoặc Từ chối.'
            : 'Đang chờ đồng đội của người đỡ chọn xả bài hoặc kết thúc đợt.'
        : bc.bouts.length === 0
          ? 'Chờ người dẫn lượt đánh mở đợt đầu tiên.'
          : undefendedCount > 0
            ? 'Đang có bài chưa đỡ trên bàn — đợi đối thủ đỡ xong hoặc bật Cùng tấn.'
            : activeAttackers.includes(seat.seatIndex)
              ? 'Đang đánh theo thứ tự — chờ đồng đội đánh xong hoặc bấm Xong lượt.'
              : 'Chỉ phe đang tấn công mới được ra bài tấn.';
    return {
      ok: false,
      error: waitMsg,
    };
  }
  if (isAllyFeedMove && undefendedCount > 0) {
    return { ok: false, error: 'Đang có bài chưa đỡ trên bàn — đợi đối thủ đỡ xong trước khi tấn tiếp.' };
  }

  const uniqueIds = Array.from(new Set(cardIds));
  if (uniqueIds.length === 0) {
    return { ok: false, error: 'Hãy chọn ít nhất 1 lá bài để tấn công.' };
  }
  const playedCards = uniqueIds
    .map((id) => seat.cards.find((c) => c.id === id))
    .filter((c): c is Card => Boolean(c));
  if (playedCards.length !== uniqueIds.length) {
    return { ok: false, error: 'Không tìm thấy lá bài trên tay.' };
  }

  const defSeat = room.seats[bc.defenderSeatIndex];
  const slotsLeft = Math.max(0, (defSeat?.cards.length ?? 0) - undefendedCount);
  if (slotsLeft <= 0) {
    return { ok: false, error: 'Đã đủ số lá tối đa đối thủ có thể đỡ — đợi đối thủ đỡ hoặc ôm bài.' };
  }
  const check = canAttackBaiChuCards(playedCards, bc.bouts, bc.pileOnCards, slotsLeft);
  if (!check.valid) {
    return { ok: false, error: check.reason ?? 'Bài tấn công chưa hợp lệ.' };
  }

  const playedSet = new Set(uniqueIds);
  seat.cards = seat.cards.filter((c) => !playedSet.has(c.id));
  for (const card of playedCards) {
    bc.bouts.push({
      id: crypto.randomUUID(),
      attack: card,
      defense: null,
      attackerSeatIndex: seat.seatIndex,
      ...(isAllyFeedMove ? { isAllyFeed: true } : {}),
    });
  }
  bc.allyFeedSeatIndex = null;
  bc.allyFeedStage = null;
  bc.attackersDone.clear();
  bc.passedToTeammateFrom = null;
  if (isAllyFeedMove) {
    bc.activeAttackerSeatIndex = getActiveAttackers(room)[0] ?? bc.attackerSeatIndex;
    room.setFx(
      'baichu',
      'XẢ BÀI ĐỒNG ĐỘI!',
      `${seat.name} tấn ${defSeat?.name ?? 'đồng đội'} · Mở lại lượt đối thủ!`
    );
    room.addSystemChat(
      `${seat.name} tấn đồng đội ${defSeat?.name ?? ''} (${playedCards.length} lá xả bài) — lượt tấn đối thủ được mở lại!`
    );
  } else {
    // Keep bc.attackerSeatIndex as round's ring anchor; shift spotlight immediately if attacker emptied hand
    bc.activeAttackerSeatIndex =
      seat.cards.length === 0 ? (getActiveAttackers(room)[0] ?? null) : seat.seatIndex;
  }
  bc.lastActionType = 'attack';
  bc.lastTakerSeatIndex = null;
  bc.lastRefillSeats = [];
  room.turnSeatIndex = bc.defenderSeatIndex;

  // Check if attacker (or ally feeder) just emptied hand when Nọc is empty
  if (room.nocDeck.length === 0 && seat.cards.length === 0) {
    const newlyFinished = recordFinishesIfEmpty(room, [seat.seatIndex]);
    const nextAttackerAfterFinish = !isAllyFeedMove
      ? (getActiveAttackers(room)[0] ?? null)
      : bc.activeAttackerSeatIndex;
    if (!isAllyFeedMove) {
      bc.activeAttackerSeatIndex = nextAttackerAfterFinish;
    }
    const resumeAfterFinish = () => {
      if (!room.baiChu) return;
      room.baiChu.phase = 'playing';
      room.turnSeatIndex = room.baiChu.defenderSeatIndex;
      scheduleBaiChuTurnTimeout(room);
      room.broadcastRoom();
      scheduleBaiChuBotIfNeeded(room);
    };
    if (newlyFinished.length > 0) {
      startBaiChuFinishReveal(room, seat.seatIndex, playedCards, () => {
        if (!room.baiChu) return;
        room.baiChu.activeAttackerSeatIndex = nextAttackerAfterFinish;
        if (checkEndgameAfterFinish(room, resumeAfterFinish)) return;
        resumeAfterFinish();
      });
      return { ok: true };
    }
    if (checkEndgameAfterFinish(room, resumeAfterFinish)) return { ok: true };
  }

  scheduleBaiChuTurnTimeout(room);
  room.broadcastRoom();
  scheduleBaiChuBotIfNeeded(room);
  return { ok: true };
}

export function handleBaiChuPassAttack(
  room: BaiChuRoomContext,
  playerId: string
): { ok: boolean; error?: string } {
  return handleBaiChuDoneAttack(room, playerId);
}

export function handleBaiChuDefend(
  room: BaiChuRoomContext,
  playerId: string,
  boutId: string | undefined,
  cardId: string
): { ok: boolean; error?: string } {
  return handleBaiChuDefendMulti(room, playerId, [{ boutId, cardId }]);
}

export function handleBaiChuDefendMulti(
  room: BaiChuRoomContext,
  playerId: string,
  defenses: { boutId?: string; cardId: string }[]
): { ok: boolean; error?: string } {
  const bc = room.baiChu;
  if (!bc || bc.phase !== 'playing' || bc.defenderSeatIndex === null || !bc.trumpSuit) {
    return { ok: false, error: 'Không trong giai đoạn đỡ bài.' };
  }
  if (bc.finishReveal || bc.pendingRoundHoldResume) {
    return { ok: false, error: 'Đang hiển thị lá bài cuối...' };
  }
  const seat = room.seats.find((s) => s?.playerId === playerId);
  if (!seat || seat.seatIndex !== bc.defenderSeatIndex) {
    return { ok: false, error: 'Chỉ người bị tấn công mới được đỡ bài.' };
  }
  if (!Array.isArray(defenses) || defenses.length === 0) {
    return { ok: false, error: 'Hãy chọn ít nhất 1 cặp bài để đỡ.' };
  }

  const resolved: { bout: BaiChuBout; card: Card }[] = [];
  const usedBoutIds = new Set<string>();
  const usedCardIds = new Set<string>();

  for (const item of defenses) {
    const bout =
      defenses.length === 1 && !item.boutId
        ? bc.bouts.find((b) => !b.defense)
        : item.boutId
          ? bc.bouts.find((b) => b.id === item.boutId && !b.defense)
          : undefined;
    if (!bout) {
      return { ok: false, error: 'Lá tấn công mục tiêu không hợp lệ hoặc đã được đỡ.' };
    }
    if (usedBoutIds.has(bout.id)) {
      return { ok: false, error: 'Không thể dùng 2 lá đỡ trùng cùng 1 lá tấn công.' };
    }
    const card = seat.cards.find((c) => c.id === item.cardId);
    if (!card) {
      return { ok: false, error: 'Không tìm thấy lá bài trên tay.' };
    }
    if (usedCardIds.has(card.id)) {
      return { ok: false, error: 'Không thể dùng 1 lá bài để đỡ nhiều lá cùng lúc.' };
    }
    if (!canDefendBaiChu(bout.attack, card, bc.trumpSuit)) {
      return { ok: false, error: 'Lá bài đỡ phải cùng chất lớn hơn hoặc là Chất Chủ!' };
    }
    usedBoutIds.add(bout.id);
    usedCardIds.add(card.id);
    resolved.push({ bout, card });
  }

  seat.cards = seat.cards.filter((c) => !usedCardIds.has(c.id));
  for (const { bout, card } of resolved) {
    bout.defense = card;
  }
  bc.attackersDone.clear();
  bc.allyFeedSeatIndex = null;
  bc.allyFeedStage = null;
  bc.lastActionType = 'defend';
  bc.lastTakerSeatIndex = null;
  bc.lastRefillSeats = [];

  // Mid-bout refill exception: if defender used all cards while Nọc still has cards, refill up to 8 immediately!
  if (seat.cards.length === 0 && room.nocDeck.length > 0) {
    const drawnCount = refillSeatToEight(room, seat.seatIndex);
    if (drawnCount > 0) {
      bc.lastActionType = 'draw';
      bc.lastDrawSeq += 1;
      bc.lastRefillSeats = [seat.seatIndex];
      bc.botDelayUntil = Date.now() + Math.min(4400, 800 + drawnCount * 580);
      room.setFx('baichu', 'BỐC TIẾP!', `${seat.name} hết bài giữa đợt, bốc thêm ${drawnCount} lá`);
      room.addSystemChat(`${seat.name} hết bài khi đang đỡ và đã bốc ${drawnCount} lá từ Nọc để đỡ tiếp.`);
    }
  }

  // If Nọc is empty and defender emptied hand -> hold 5s showing last card(s), then finish!
  if (room.nocDeck.length === 0 && seat.cards.length === 0) {
    const newlyFinished = recordFinishesIfEmpty(room, [seat.seatIndex]);
    if (newlyFinished.length > 0) {
      startBaiChuFinishReveal(
        room,
        seat.seatIndex,
        resolved.map((r) => r.card),
        () => {
          resolveDefenseSuccess(room);
        }
      );
      return { ok: true };
    }
    if (bc.bouts.every((b) => b.defense !== null)) {
      resolveDefenseSuccess(room);
      return { ok: true };
    }
    const resume = () => resolveDefenseSuccess(room);
    if (checkEndgameAfterFinish(room, resume)) return { ok: true };
  }

  const allDefended = bc.bouts.every((b) => b.defense !== null);
  if (allDefended) {
    if (seat.cards.length === 0) {
      if (bc.bouts.length > 0) {
        startBaiChuRoundHold(room, 1600, () => resolveDefenseSuccess(room));
      } else {
        resolveDefenseSuccess(room);
      }
      return { ok: true };
    }
    const activeAttackers = getActiveAttackers(room);
    if (activeAttackers.length === 0) {
      maybePromptAllyFeedOrResolve(room, true);
      return { ok: true };
    }
    const nextSpotlight =
      bc.activeAttackerSeatIndex !== null && activeAttackers.includes(bc.activeAttackerSeatIndex)
        ? bc.activeAttackerSeatIndex
        : activeAttackers[0] ?? null;
    bc.activeAttackerSeatIndex = nextSpotlight;
    bc.passedToTeammateFrom = null;
    room.turnSeatIndex = nextSpotlight;
  } else {
    room.turnSeatIndex = bc.defenderSeatIndex;
  }

  scheduleBaiChuTurnTimeout(room);
  room.broadcastRoom();
  scheduleBaiChuBotIfNeeded(room);
  return { ok: true };
}

function maybePromptAllyFeedOrResolve(room: BaiChuRoomContext, holdBeforeResolve = false) {
  const bc = room.baiChu;
  if (!bc) return;
  const teamPhase = isFourPlayerTeamPhase(room);
  const defIdx = bc.defenderSeatIndex;
  const defCardsLen = defIdx !== null ? room.seats[defIdx]?.cards.length ?? 0 : 0;
  const defMate = teamPhase && defIdx !== null ? getTeammateSeat(defIdx) : -1;
  const canAllyFeed =
    teamPhase &&
    defIdx !== null &&
    defCardsLen > 0 &&
    defMate >= 0 &&
    isSeatActive(room, defMate) &&
    (room.seats[defMate]?.cards.length ?? 0) > 0;

  if (canAllyFeed) {
    const mateSeat = room.seats[defMate];
    const fastTempo = room.matchSettings?.fastTempo !== false;
    const ranks = getTableRankSet(bc.bouts, bc.pileOnCards);
    const mateHasMatch = Boolean(mateSeat?.cards.some((c) => ranks.has(c.rank)));
    if (fastTempo && isBaiChuBotControlled(mateSeat) && !mateHasMatch) {
      if (holdBeforeResolve && bc.bouts.length > 0) {
        startBaiChuRoundHold(room, 1600, () => resolveDefenseSuccess(room));
      } else {
        resolveDefenseSuccess(room);
      }
      return;
    }

    bc.allyFeedSeatIndex = defMate;
    bc.allyFeedStage = 'can-ask';
    bc.activeAttackerSeatIndex = null;
    bc.passedToTeammateFrom = null;
    room.turnSeatIndex = defMate;
    room.addSystemChat(
      `Đang hỏi ${room.seats[defMate]?.name ?? 'Đồng đội'} có muốn tấn đồng đội không (hoặc bấm «Kết thúc đợt»).`
    );
    scheduleBaiChuTurnTimeout(room);
    room.broadcastRoom();
    scheduleBaiChuBotIfNeeded(room);
    return;
  }

  if (holdBeforeResolve && bc.bouts.length > 0) {
    startBaiChuRoundHold(room, 1600, () => resolveDefenseSuccess(room));
    return;
  }
  resolveDefenseSuccess(room);
}

export function handleBaiChuDoneAttack(
  room: BaiChuRoomContext,
  playerId: string
): { ok: boolean; error?: string } {
  const bc = room.baiChu;
  if (!bc || bc.phase !== 'playing' || bc.attackerSeatIndex === null) {
    return { ok: false, error: 'Không thể kết thúc tấn lúc này.' };
  }
  if (bc.finishReveal || bc.pendingRoundHoldResume) {
    return { ok: false, error: 'Đang hiển thị lá bài cuối...' };
  }
  const seat = room.seats.find((s) => s?.playerId === playerId);
  if (seat && bc.allyFeedSeatIndex !== null && seat.seatIndex === bc.allyFeedSeatIndex) {
    if (bc.allyFeedStage === 'asking') {
      return { ok: false, error: 'Đang chờ đồng đội trả lời Đồng ý hoặc Từ chối.' };
    }
    if (bc.bouts.some((b) => !b.defense)) {
      return { ok: false, error: 'Đang chờ đồng đội đỡ xong.' };
    }
    if (bc.allyFeedStage === 'approved') {
      room.addSystemChat(`${seat.name} đổi ý không tấn đồng đội — kết thúc đợt.`);
    }
    bc.allyFeedSeatIndex = null;
    bc.allyFeedStage = null;
    resolveDefenseSuccess(room);
    return { ok: true };
  }
  const activeAttackers = getActiveAttackers(room);
  const allowedFollowUp = getAllowedFollowUpAttackers(room);
  const isAllowed = seat ? allowedFollowUp.includes(seat.seatIndex) : false;
  if (!seat || !isAllowed || bc.allyFeedSeatIndex !== null) {
    return {
      ok: false,
      error:
        seat && activeAttackers.includes(seat.seatIndex)
          ? 'Đang đánh theo thứ tự — chờ đồng đội bấm Xong lượt trước.'
          : 'Chỉ phe tấn công mới bấm Xong lượt.',
    };
  }
  if (bc.bouts.length === 0) {
    return { ok: false, error: 'Bạn phải ra ít nhất 1 lá tấn công.' };
  }
  if (bc.bouts.some((b) => !b.defense)) {
    return { ok: false, error: 'Đang chờ đối phương đỡ hoặc ôm bài.' };
  }

  bc.attackersDone.add(seat.seatIndex);
  const remainingAttacker = activeAttackers.find((idx) => !bc.attackersDone.has(idx));
  if (remainingAttacker === undefined) {
    maybePromptAllyFeedOrResolve(room);
    return { ok: true };
  }

  bc.activeAttackerSeatIndex = remainingAttacker;
  bc.passedToTeammateFrom = null;
  room.turnSeatIndex = remainingAttacker;
  scheduleBaiChuTurnTimeout(room);
  room.broadcastRoom();
  scheduleBaiChuBotIfNeeded(room);
  return { ok: true };
}

export function handleBaiChuAllyAsk(
  room: BaiChuRoomContext,
  playerId: string
): { ok: boolean; error?: string } {
  const bc = room.baiChu;
  if (
    !bc ||
    bc.phase !== 'playing' ||
    !isFourPlayerTeamPhase(room) ||
    bc.defenderSeatIndex === null ||
    bc.allyFeedSeatIndex === null ||
    bc.allyFeedStage !== 'can-ask'
  ) {
    return { ok: false, error: 'Hiện không ở bước hỏi tấn đồng đội.' };
  }
  if (bc.finishReveal || bc.pendingRoundHoldResume) {
    return { ok: false, error: 'Đang hiển thị lá bài cuối...' };
  }
  if (bc.bouts.some((b) => !b.defense)) {
    return { ok: false, error: 'Đang chờ đỡ xong các lá trên bàn.' };
  }
  const seat = room.seats.find((s) => s?.playerId === playerId);
  if (!seat || seat.seatIndex !== bc.allyFeedSeatIndex) {
    return { ok: false, error: 'Chỉ đồng đội của người vừa đỡ mới được hỏi tấn.' };
  }
  const defCardsLen = room.seats[bc.defenderSeatIndex]?.cards.length ?? 0;
  const ranks = getTableRankSet(bc.bouts, bc.pileOnCards);
  if (defCardsLen === 0 || !seat.cards.some((c) => ranks.has(c.rank))) {
    return { ok: false, error: 'Bạn không còn bài trùng cấp trên bàn hoặc đồng đội đã hết bài.' };
  }

  bc.allyFeedStage = 'asking';
  room.turnSeatIndex = bc.defenderSeatIndex;
  const defName = room.seats[bc.defenderSeatIndex]?.name ?? 'Đồng đội';
  room.setFx('baichu', 'HỎI TẤN ĐỒNG ĐỘI', `${seat.name} hỏi ${defName}: "Tôi muốn tấn bạn!"`);
  room.addSystemChat(`${seat.name} hỏi ${defName}: «Tôi muốn tấn bạn để xả bài!»`);
  scheduleBaiChuTurnTimeout(room);
  room.broadcastRoom();
  scheduleBaiChuBotIfNeeded(room);
  return { ok: true };
}

export function handleBaiChuAllyRespond(
  room: BaiChuRoomContext,
  playerId: string,
  accept: boolean
): { ok: boolean; error?: string } {
  const bc = room.baiChu;
  if (
    !bc ||
    bc.phase !== 'playing' ||
    bc.defenderSeatIndex === null ||
    bc.allyFeedSeatIndex === null ||
    bc.allyFeedStage !== 'asking'
  ) {
    return { ok: false, error: 'Không có lời hỏi tấn đồng đội nào đang chờ.' };
  }
  if (bc.finishReveal || bc.pendingRoundHoldResume) {
    return { ok: false, error: 'Đang hiển thị lá bài cuối...' };
  }
  const seat = room.seats.find((s) => s?.playerId === playerId);
  if (!seat || seat.seatIndex !== bc.defenderSeatIndex) {
    return { ok: false, error: 'Chỉ người vừa đỡ mới có quyền Đồng ý hoặc Từ chối.' };
  }

  if (!accept) {
    room.setFx('baichu', 'TỪ CHỐI', `${seat.name} từ chối tấn đồng đội · Kết thúc đợt`);
    room.addSystemChat(`${seat.name} từ chối lời đề nghị tấn đồng đội — kết thúc đợt an toàn.`);
    resolveDefenseSuccess(room);
    return { ok: true };
  }

  bc.allyFeedStage = 'approved';
  room.turnSeatIndex = bc.allyFeedSeatIndex;
  const allyName = room.seats[bc.allyFeedSeatIndex]?.name ?? 'Đồng đội';
  room.setFx('baichu', 'ĐỒNG Ý!', `${seat.name} cho phép ${allyName} tấn xả bài!`);
  room.addSystemChat(
    `${seat.name} đồng ý! ${allyName} có thể chọn bài tấn đồng đội hoặc đổi ý bấm Kết thúc đợt.`
  );
  scheduleBaiChuTurnTimeout(room);
  room.broadcastRoom();
  scheduleBaiChuBotIfNeeded(room);
  return { ok: true };
}

function getOtherActiveSeatsForPileOn(room: BaiChuRoomContext): number[] {
  const bc = room.baiChu;
  if (!bc || bc.defenderSeatIndex === null) return [];
  return bc.activeSeatIndices.filter(
    (idx) =>
      idx !== bc.defenderSeatIndex &&
      isSeatActive(room, idx) &&
      (room.seats[idx]?.cards.length ?? 0) > 0
  );
}

function autoMarkPileOnEmpty(room: BaiChuRoomContext) {
  const bc = room.baiChu;
  if (!bc) return;
  const ranks = getTableRankSet(bc.bouts, bc.pileOnCards);
  for (const idx of getOtherActiveSeatsForPileOn(room)) {
    const seat = room.seats[idx];
    const cards = seat?.cards ?? [];
    if (cards.length === 0 || (isBaiChuBotControlled(seat) && !cards.some((c) => ranks.has(c.rank)))) {
      bc.pileOnDone.add(idx);
    }
  }
}

export function handleBaiChuTake(
  room: BaiChuRoomContext,
  playerId: string
): { ok: boolean; error?: string } {
  const bc = room.baiChu;
  if (!bc || bc.phase !== 'playing' || bc.defenderSeatIndex === null) {
    return { ok: false, error: 'Không thể ôm bài lúc này.' };
  }
  if (bc.finishReveal || bc.pendingRoundHoldResume) {
    return { ok: false, error: 'Đang hiển thị lá bài cuối...' };
  }
  const seat = room.seats.find((s) => s?.playerId === playerId);
  if (!seat || seat.seatIndex !== bc.defenderSeatIndex) {
    return { ok: false, error: 'Chỉ người bị tấn công mới chọn Ôm bài.' };
  }
  if (bc.bouts.length === 0) {
    return { ok: false, error: 'Chưa có bài tấn công trên bàn.' };
  }
  if (!bc.bouts.some((b) => !b.defense)) {
    return { ok: false, error: 'Bạn đã đỡ hết bài trên bàn.' };
  }

  if (room.turnTimer) {
    clearTimeout(room.turnTimer);
    room.turnTimer = null;
  }
  room.turnEndsAt = null;

  bc.phase = 'taking';
  bc.allyFeedSeatIndex = null;
  bc.allyFeedStage = null;
  bc.pileOnDone.clear();
  bc.lastActionType = 'pile-on';
  const pileLimitSec = room.timeSettings.pileOnTimeLimitSec;
  bc.takingEndsAt = pileLimitSec !== null ? Date.now() + pileLimitSec * 1000 : null;
  room.turnSeatIndex = null;

  autoMarkPileOnEmpty(room);
  const others = getOtherActiveSeatsForPileOn(room);
  if (others.every((idx) => bc.pileOnDone.has(idx))) {
    room.setFx('baichu', 'ÔM BÀI!', `${seat.name} ôm bài trên bàn`);
    startBaiChuRoundHold(room, 1200, () => resolveTakingFinish(room));
    return { ok: true };
  }

  if (room.takingTimer) {
    clearTimeout(room.takingTimer);
    room.takingTimer = null;
  }
  if (pileLimitSec !== null) {
    room.setFx('baichu', 'ÔM BÀI!', `Đồng đội & đối thủ có ${pileLimitSec} giây gửi thêm bài cùng cấp`);
    room.takingTimer = setTimeout(() => {
      if (room.phase === 'playing' && room.baiChu?.phase === 'taking') {
        resolveTakingFinish(room);
      }
    }, pileLimitSec * 1000 + 200);
  } else {
    room.setFx('baichu', 'ÔM BÀI!', 'Gửi thêm bài cùng cấp (Không giới hạn giờ) · Bấm Xong khi hoàn tất');
  }

  room.broadcastRoom();
  scheduleBaiChuBotIfNeeded(room);
  return { ok: true };
}

export function handleBaiChuPileOn(
  room: BaiChuRoomContext,
  playerId: string,
  cardIds: string[]
): { ok: boolean; error?: string } {
  const bc = room.baiChu;
  if (!bc || bc.phase !== 'taking' || bc.defenderSeatIndex === null) {
    return { ok: false, error: 'Không trong giai đoạn gửi bài ôm.' };
  }
  if (bc.finishReveal || bc.pendingRoundHoldResume) {
    return { ok: false, error: 'Đang hiển thị lá bài cuối...' };
  }
  const seat = room.seats.find((s) => s?.playerId === playerId);
  if (!seat || seat.seatIndex === bc.defenderSeatIndex || !isSeatActive(room, seat.seatIndex)) {
    return { ok: false, error: 'Bạn không thể gửi bài cho chính mình.' };
  }

  const uniqueIds = Array.from(new Set(cardIds));
  if (uniqueIds.length === 0) {
    return { ok: false, error: 'Hãy chọn ít nhất 1 lá bài để gửi.' };
  }
  const cards = uniqueIds
    .map((id) => seat.cards.find((c) => c.id === id))
    .filter((c): c is Card => Boolean(c));
  if (cards.length !== uniqueIds.length) {
    return { ok: false, error: 'Không tìm thấy lá bài.' };
  }

  const check = canPileOnBaiChuCards(cards, bc.bouts, bc.pileOnCards);
  if (!check.valid) {
    return { ok: false, error: check.reason ?? 'Chỉ được ném thêm lá bài cùng cấp đang có trên bàn.' };
  }

  const idSet = new Set(uniqueIds);
  seat.cards = seat.cards.filter((c) => !idSet.has(c.id));
  for (const card of cards) {
    bc.pileOnCards.push({ card, fromSeatIndex: seat.seatIndex });
  }
  bc.pileOnDone.delete(seat.seatIndex);

  const newlyFinished =
    room.nocDeck.length === 0 && seat.cards.length === 0
      ? recordFinishesIfEmpty(room, [seat.seatIndex])
      : [];

  autoMarkPileOnEmpty(room);
  const others = getOtherActiveSeatsForPileOn(room);
  const allDone = others.every((idx) => bc.pileOnDone.has(idx));

  if (newlyFinished.length > 0) {
    if (room.takingTimer) {
      clearTimeout(room.takingTimer);
      room.takingTimer = null;
    }
    bc.takingEndsAt = null;
    startBaiChuFinishReveal(room, seat.seatIndex, cards, () => {
      const curBc = room.baiChu;
      if (!curBc) return;
      const curOthers = getOtherActiveSeatsForPileOn(room);
      if (curOthers.every((idx) => curBc.pileOnDone.has(idx))) {
        resolveTakingFinish(room);
        return;
      }
      if (checkEndgameAfterFinish(room, () => resolveTakingFinish(room))) {
        return;
      }
      curBc.phase = 'taking';
      const pileLimitSec = room.timeSettings.pileOnTimeLimitSec;
      curBc.takingEndsAt = pileLimitSec !== null ? Date.now() + pileLimitSec * 1000 : null;
      if (pileLimitSec !== null) {
        room.takingTimer = setTimeout(() => {
          if (room.phase === 'playing' && room.baiChu?.phase === 'taking') {
            resolveTakingFinish(room);
          }
        }, pileLimitSec * 1000 + 200);
      }
      room.broadcastRoom();
      scheduleBaiChuBotIfNeeded(room);
    });
    return { ok: true };
  }

  if (allDone) {
    if (room.takingTimer) {
      clearTimeout(room.takingTimer);
      room.takingTimer = null;
    }
    bc.takingEndsAt = null;
    startBaiChuRoundHold(room, 1600, () => resolveTakingFinish(room));
    return { ok: true };
  }

  room.broadcastRoom();
  scheduleBaiChuBotIfNeeded(room);
  return { ok: true };
}

export function handleBaiChuDonePile(
  room: BaiChuRoomContext,
  playerId: string
): { ok: boolean; error?: string } {
  const bc = room.baiChu;
  if (!bc || bc.phase !== 'taking' || bc.defenderSeatIndex === null) {
    return { ok: false, error: 'Không trong giai đoạn gửi bài.' };
  }
  if (bc.finishReveal || bc.pendingRoundHoldResume) {
    return { ok: false, error: 'Đang hiển thị lá bài cuối...' };
  }
  const seat = room.seats.find((s) => s?.playerId === playerId);
  if (!seat || seat.seatIndex === bc.defenderSeatIndex) {
    return { ok: false, error: 'Không hợp lệ.' };
  }

  bc.pileOnDone.add(seat.seatIndex);
  const others = getOtherActiveSeatsForPileOn(room);
  if (others.every((idx) => bc.pileOnDone.has(idx))) {
    resolveTakingFinish(room);
    return { ok: true };
  }

  room.broadcastRoom();
  scheduleBaiChuBotIfNeeded(room);
  return { ok: true };
}

export function handleBaiChuTeammateChoice(
  room: BaiChuRoomContext,
  playerId: string,
  choice: 'continue' | 'surrender'
): { ok: boolean; error?: string } {
  const bc = room.baiChu;
  if (!bc || bc.phase !== 'teammate-decision' || bc.teammateDecisionSeatIndex === null) {
    return { ok: false, error: 'Không có quyết định 1vs2 đang chờ.' };
  }
  const seat = room.seats.find((s) => s?.playerId === playerId);
  if (!seat || seat.seatIndex !== bc.teammateDecisionSeatIndex) {
    return { ok: false, error: 'Chỉ đồng đội của người về nhất mới được chọn.' };
  }

  if (choice === 'surrender') {
    finishBaiChuGame(room, 'draw');
    return { ok: true };
  }

  const resume = bc.pendingPostDecisionResume;
  bc.teammateDecisionSeatIndex = null;
  bc.pendingPostDecisionResume = null;
  room.addSystemChat(`${seat.name} chọn đánh tiếp vòng 3 người!`);
  if (resume) {
    resume();
  } else {
    bc.phase = 'playing';
    scheduleBaiChuTurnTimeout(room);
    room.broadcastRoom();
    scheduleBaiChuBotIfNeeded(room);
  }
  return { ok: true };
}

/* ============================================================================
 * BOT AUTOMATION FOR BAI CHU
 * ========================================================================== */

function buildBotContext(room: BaiChuRoomContext, seatIndex: number): BaiChuBotContext {
  const bc = room.baiChu!;
  return {
    hand: room.seats[seatIndex]?.cards ?? [],
    trumpSuit: bc.trumpSuit!,
    bouts: bc.bouts,
    pileOnCards: bc.pileOnCards,
    nocCount: room.nocDeck.length,
    discardedCards: bc.discardedCards ?? [],
    isOneVsOne: bc.isOneVsOne,
    isFourPlayerTeam: isFourPlayerTeamPhase(room),
    mySeatIndex: seatIndex,
    attackerSeatIndex: bc.attackerSeatIndex,
    defenderSeatIndex: bc.defenderSeatIndex,
    seatCardCounts: room.seats.map((s) => s?.cards.length ?? 0),
    finishOrder: bc.finishOrder,
  };
}

export function scheduleBaiChuBotIfNeeded(room: BaiChuRoomContext) {
  const bc = room.baiChu;
  if (
    room.phase !== 'playing' ||
    !bc ||
    bc.finishReveal ||
    bc.pendingRoundHoldResume ||
    bc.phase === 'inspect-hand' ||
    (bc.phase === 'draw-order' && bc.drawTurnSeatIndex === null)
  ) {
    return;
  }
  if (room.botTimer) {
    clearTimeout(room.botTimer);
    room.botTimer = null;
  }

  // 1. Draw ceremony bot (slow & suspenseful so each card flip is felt)
  if (bc.phase === 'draw-order' && bc.drawTurnSeatIndex !== null) {
    const seat = room.seats[bc.drawTurnSeatIndex];
    if (!isBaiChuBotControlled(seat)) return;
    const activeSeat = seat!;
    room.botTimer = setTimeout(() => {
      const pick = crypto.randomInt(1, bc.drawPool.length + 1);
      handleBaiChuPickDraw(room, activeSeat.playerId, pick);
    }, 1450);
    return;
  }

  // 2. Choose direction / tactical cede bot
  if (bc.phase === 'choose-direction' && bc.leaderSeatIndex !== null) {
    const seat = room.seats[bc.leaderSeatIndex];
    if (!isBaiChuBotControlled(seat)) return;
    const activeSeat = seat!;
    const leftIdx = (activeSeat.seatIndex + 3) % 4;
    const rightIdx = (activeSeat.seatIndex + 1) % 4;
    const leftPts = room.seats[leftIdx]?.matchPoints ?? 0;
    const rightPts = room.seats[rightIdx]?.matchPoints ?? 0;
    room.botTimer = setTimeout(() => {
      if (room.phase !== 'playing' || room.baiChu?.phase !== 'choose-direction') return;
      const decision = decideBotBaiChuLeadAction(
        activeSeat.cards,
        bc.trumpSuit ?? 'hearts',
        Boolean(bc.canCedeToTeammate),
        leftPts,
        rightPts
      );
      if (decision.action === 'cede') {
        handleBaiChuCedeToTeammate(room, activeSeat.playerId);
      } else {
        handleBaiChuChooseDirection(room, activeSeat.playerId, decision.direction);
      }
    }, 1350);
    return;
  }

  // 3. Teammate 1v2 decision bot
  if (bc.phase === 'teammate-decision' && bc.teammateDecisionSeatIndex !== null) {
    const seat = room.seats[bc.teammateDecisionSeatIndex];
    if (!isBaiChuBotControlled(seat)) return;
    const activeSeat = seat!;
    room.botTimer = setTimeout(() => {
      handleBaiChuTeammateChoice(room, activeSeat.playerId, 'continue');
    }, 1500);
    return;
  }

  // 4. Taking pile-on bots (tactical teammate vs opponent)
  if (bc.phase === 'taking' && bc.trumpSuit && bc.defenderSeatIndex !== null) {
    const pendingBot = getOtherActiveSeatsForPileOn(room).find(
      (idx) => !bc.pileOnDone.has(idx) && isBaiChuBotControlled(room.seats[idx])
    );
    if (pendingBot === undefined) return;
    const seat = room.seats[pendingBot]!;
    room.botTimer = setTimeout(() => {
      if (room.phase !== 'playing' || room.baiChu?.phase !== 'taking') return;
      const wave = decideBotBaiChuPileOnWave(buildBotContext(room, seat.seatIndex));
      if (wave.length > 0) {
        handleBaiChuPileOn(
          room,
          seat.playerId,
          wave.map((c) => c.id)
        );
      } else {
        handleBaiChuDonePile(room, seat.playerId);
      }
    }, 1250);
    return;
  }

  // 5. Playing phase (tactical defense + phase-aware attack + smart ally-feed)
  if (bc.phase === 'playing' && bc.trumpSuit && bc.defenderSeatIndex !== null) {
    const refillWait = bc.botDelayUntil ? Math.max(0, bc.botDelayUntil - Date.now()) : 0;
    const undefended = bc.bouts.find((b) => !b.defense);
    if (undefended) {
      const defSeat = room.seats[bc.defenderSeatIndex];
      if (!isBaiChuBotControlled(defSeat)) return;
      const activeDefSeat = defSeat!;
      room.botTimer = setTimeout(() => {
        if (room.phase !== 'playing' || room.baiChu?.phase !== 'playing') return;
        const move = decideBotBaiChuDefense(buildBotContext(room, activeDefSeat.seatIndex));
        if (move.action === 'defend' && move.pairs.length > 0) {
          handleBaiChuDefendMulti(room, activeDefSeat.playerId, move.pairs);
        } else {
          handleBaiChuTake(room, activeDefSeat.playerId);
        }
      }, 1350 + refillWait);
      return;
    }

    // Check ally feed 3-step opportunity (can-ask -> asking -> approved)
    if (!bc.isOneVsOne && bc.allyFeedSeatIndex !== null) {
      const feedIdx = bc.allyFeedSeatIndex;
      const feedSeat = room.seats[feedIdx];
      const defIdx = bc.defenderSeatIndex!;
      const defSeat = room.seats[defIdx];

      if (bc.allyFeedStage === 'asking') {
        if (!isBaiChuBotControlled(defSeat)) return;
        const activeDefSeat = defSeat!;
        room.botTimer = setTimeout(() => {
          if (
            room.phase !== 'playing' ||
            room.baiChu?.phase !== 'playing' ||
            room.baiChu.allyFeedSeatIndex !== feedIdx ||
            room.baiChu.allyFeedStage !== 'asking'
          ) {
            return;
          }
          const accept = decideBotBaiChuAllyRespond(
            buildBotContext(room, activeDefSeat.seatIndex),
            feedIdx
          );
          handleBaiChuAllyRespond(room, activeDefSeat.playerId, accept);
        }, 1350 + refillWait);
        return;
      }

      if (bc.allyFeedStage === 'can-ask') {
        if (!isBaiChuBotControlled(feedSeat)) return;
        const activeFeedSeat = feedSeat!;
        room.botTimer = setTimeout(() => {
          if (
            room.phase !== 'playing' ||
            room.baiChu?.phase !== 'playing' ||
            room.baiChu.allyFeedSeatIndex !== feedIdx ||
            room.baiChu.allyFeedStage !== 'can-ask'
          ) {
            return;
          }
          if (decideBotBaiChuAllyAsk(buildBotContext(room, activeFeedSeat.seatIndex))) {
            handleBaiChuAllyAsk(room, activeFeedSeat.playerId);
          } else {
            handleBaiChuDoneAttack(room, activeFeedSeat.playerId);
          }
        }, 1400 + refillWait);
        return;
      }

      if (bc.allyFeedStage === 'approved') {
        if (!isBaiChuBotControlled(feedSeat)) return;
        const activeFeedSeat = feedSeat!;
        room.botTimer = setTimeout(() => {
          if (
            room.phase !== 'playing' ||
            room.baiChu?.phase !== 'playing' ||
            room.baiChu.allyFeedSeatIndex !== feedIdx ||
            room.baiChu.allyFeedStage !== 'approved'
          ) {
            return;
          }
          const chosen = decideBotBaiChuAllyAttack(
            buildBotContext(room, activeFeedSeat.seatIndex),
            Math.min(defSeat?.cards.length ?? 0, 4)
          );
          if (chosen.length > 0) {
            handleBaiChuAttack(
              room,
              activeFeedSeat.playerId,
              chosen.map((c) => c.id)
            );
          } else {
            handleBaiChuDoneAttack(room, activeFeedSeat.playerId);
          }
        }, 1350 + refillWait);
        return;
      }
      return;
    }

    // All bouts defended (or 0 bouts) -> opening attacker OR allowed co-attacker bot(s)
    const allowedAttackers = getAllowedFollowUpAttackers(room);
    const pendingAttackers =
      bc.bouts.length === 0
        ? allowedAttackers
        : allowedAttackers.filter((idx) => !bc.attackersDone.has(idx));

    const botAttackerIdx =
      pendingAttackers.find((idx) => isBaiChuBotControlled(room.seats[idx])) ?? null;

    if (botAttackerIdx === null) return;
    const hasPendingHuman = pendingAttackers.some((idx) => !isBaiChuBotControlled(room.seats[idx]));
    const attSeat = room.seats[botAttackerIdx]!;
    const defCardsLen = room.seats[bc.defenderSeatIndex!]?.cards.length ?? 0;
    const maxWave = Math.min(defCardsLen, 4);
    const previewWave =
      maxWave > 0 ? decideBotBaiChuAttackWave(buildBotContext(room, botAttackerIdx), maxWave) : [];
    const willDoneAttack =
      previewWave.length === 0 &&
      !(bc.bouts.length === 0 && maxWave > 0 && pickBotBaiChuAttack(attSeat.cards, bc.bouts, bc.pileOnCards, bc.trumpSuit!));
    const baseDelay =
      bc.bouts.length > 0 && hasPendingHuman
        ? 1850
        : willDoneAttack && bc.bouts.length > 0
          ? 1250
          : 1150;
    const attackDelay = baseDelay + refillWait;

    room.botTimer = setTimeout(() => {
      if (
        room.phase !== 'playing' ||
        room.baiChu?.phase !== 'playing' ||
        room.baiChu.bouts.some((b) => !b.defense) ||
        room.baiChu.attackersDone.has(botAttackerIdx)
      ) {
        return;
      }
      const curDefLen = room.seats[bc.defenderSeatIndex!]?.cards.length ?? 0;
      const curMaxWave = Math.min(curDefLen, 4);
      const wave =
        curMaxWave > 0
          ? decideBotBaiChuAttackWave(buildBotContext(room, botAttackerIdx), curMaxWave)
          : [];

      if (wave.length > 0) {
        handleBaiChuAttack(
          room,
          attSeat.playerId,
          wave.map((c) => c.id)
        );
        return;
      }

      if (bc.bouts.length === 0 && curMaxWave > 0) {
        const fallback = pickBotBaiChuAttack(attSeat.cards, bc.bouts, bc.pileOnCards, bc.trumpSuit!);
        if (fallback) {
          handleBaiChuAttack(room, attSeat.playerId, [fallback.id]);
          return;
        }
      }

      handleBaiChuDoneAttack(room, attSeat.playerId);
    }, attackDelay);
  }
}
