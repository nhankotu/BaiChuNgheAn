import crypto from 'node:crypto';
import type { Card, FxBurst, Suit } from '../src/types/card';
import type {
  BaiChuActionKind,
  BaiChuBout,
  BaiChuClientState,
  BaiChuDrawEntry,
  BaiChuPhase,
  RoomTimeSettings,
  WinnerSummary,
} from '../src/types/multiplayer';
import { createDeck, shuffleDeck } from '../src/engine/deck';
import {
  canAttackBaiChuCards,
  canDefendBaiChu,
  canPileOnBaiChuCards,
  compareDrawCards,
  getTableRankSet,
  getTeamId,
  getTeammateSeat,
  pickBotBaiChuAttack,
  pickBotBaiChuAttackWave,
  pickBotBaiChuDefense,
  pickBotBaiChuPileOnWave,
  sortBaiChu,
} from '../src/engine/baiChu';
import { authStore } from './authStore';

export interface BaiChuSeatLike {
  seatIndex: number;
  playerId: string;
  name: string;
  isBot: boolean;
  isReady: boolean;
  score: number;
  cards: Card[];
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
  passedToTeammateFrom: number | null;
  defenderSeatIndex: number | null;
  bouts: BaiChuBout[];
  pileOnCards: { card: Card; fromSeatIndex: number }[];
  attackersDone: Set<number>;
  pileOnDone: Set<number>;
  takingEndsAt: number | null;
  discardCount: number;
  finishOrder: number[];
  teammateDecisionSeatIndex: number | null;
  pendingPostDecisionResume: (() => void) | null;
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
  nocDeck: Card[];
  winner: WinnerSummary | null;
  lastBaiChuFirstSeatIndex: number | null;
  baiChu: ServerBaiChuState | null;
  botTimer: NodeJS.Timeout | null;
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

export function buildBaiChuClientView(bc: ServerBaiChuState | null): BaiChuClientState | null {
  if (!bc) return null;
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
  };
}

function isSeatActive(room: BaiChuRoomContext, seatIndex: number): boolean {
  const bc = room.baiChu;
  const seat = room.seats[seatIndex];
  if (!bc || !seat) return false;
  return !bc.finishOrder.includes(seatIndex);
}

function nextActiveSeat(room: BaiChuRoomContext, fromIndex: number, dir: 1 | -1): number | null {
  const bc = room.baiChu;
  if (!bc) return null;
  if (bc.isOneVsOne) {
    return bc.activeSeatIndices.find((idx) => idx !== fromIndex && isSeatActive(room, idx)) ?? null;
  }
  for (let step = 1; step <= 4; step++) {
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

  // If 1 player just finished for the first time -> ask teammate to play 1v2 or surrender (draw)
  if (bc.finishOrder.length === 1 && bc.teammateDecisionSeatIndex === null) {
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
  bc.resultType = resultType;
  bc.teammateDecisionSeatIndex = null;
  bc.pendingPostDecisionResume = null;
  room.phase = 'ended';
  room.turnSeatIndex = null;

  const firstSeat = bc.finishOrder[0] ?? bc.leaderSeatIndex ?? 0;
  room.lastBaiChuFirstSeatIndex = firstSeat;

  const stake = 20000;
  const standings: { name: string; points: number; delta: number }[] = [];

  for (const i of bc.activeSeatIndices) {
    const s = room.seats[i];
    if (!s) continue;
    let delta = 0;
    let won = false;
    if (bc.isOneVsOne) {
      if (resultType !== 'draw') {
        won = i === firstSeat;
        delta = won ? stake : -stake;
      }
    } else {
      const team = getTeamId(i);
      if (resultType === 'team0') {
        delta = team === 0 ? stake : -stake;
        won = team === 0;
      } else if (resultType === 'team1') {
        delta = team === 1 ? stake : -stake;
        won = team === 1;
      }
    }
    if (delta !== 0) {
      if (!s.isBot) s.score = authStore.updateUserScore(s.playerId, delta, won);
      else s.score = Math.max(0, s.score + delta);
    }
    standings.push({ name: s.name, points: s.cards.length, delta });
  }

  const firstSeatObj = room.seats[firstSeat];
  const winnerLabel = bc.isOneVsOne
    ? firstSeatObj?.name ?? 'Người chiến thắng'
    : resultType === 'team0'
      ? 'Đội Vàng (A–D)'
      : 'Đội Lam (B–C)';
  room.winner = {
    seatIndex: firstSeat,
    name: resultType === 'draw' ? 'Hai Đội Hòa Nhau' : winnerLabel,
    reason:
      resultType === 'draw'
        ? `Ván đấu hòa · ${firstSeatObj?.name ?? 'Người về nhất'} về đầu nhưng đồng đội đầu hàng/về cuối`
        : bc.isOneVsOne
          ? `${winnerLabel} chiến thắng tuyệt đối 1vs1!`
          : `${winnerLabel} chiến thắng! (${firstSeatObj?.name ?? ''} về nhất)`,
    standings,
  };

  room.setFx(
    'win',
    resultType === 'draw' ? 'HÒA VÁN!' : 'CHIẾN THẮNG!',
    room.winner.reason
  );
  room.addSystemChat(room.winner.reason);

  for (const s of room.seats) {
    if (s) s.isReady = s.playerId === room.hostId || s.isBot;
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
      passedToTeammateFrom: null,
      defenderSeatIndex: null,
      bouts: [],
      pileOnCards: [],
      attackersDone: new Set(),
      pileOnDone: new Set(),
      takingEndsAt: null,
      discardCount: 0,
      finishOrder: [],
      teammateDecisionSeatIndex: null,
      pendingPostDecisionResume: null,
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
    room.botTimer = setTimeout(() => {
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
    passedToTeammateFrom: null,
    defenderSeatIndex: null,
    bouts: [],
    pileOnCards: [],
    attackersDone: new Set(),
    pileOnDone: new Set(),
    takingEndsAt: null,
    discardCount: 0,
    finishOrder: [],
    teammateDecisionSeatIndex: null,
    pendingPostDecisionResume: null,
    resultType: null,
    lastActionType: 'deal',
    lastDrawSeq: 1,
    lastTakerSeatIndex: null,
    lastRefillSeats: [],
    botDelayUntil: 0,
  };
  revealTrumpFromExistingNoc(room, room.lastBaiChuFirstSeatIndex!, !isOneVsOne);
}

function beginBaiChuDrawOrder(room: BaiChuRoomContext) {
  const bc = room.baiChu;
  if (!bc || bc.phase !== 'inspect-hand') return;
  if (room.botTimer) {
    clearTimeout(room.botTimer);
    room.botTimer = null;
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
    return s && !s.isBot;
  });
  if (humanSeats.every((idx) => bc.inspectReadySeats.has(idx))) {
    beginBaiChuDrawOrder(room);
    return { ok: true };
  }
  room.broadcastRoom();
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

  room.botTimer = setTimeout(() => {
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
  if (!bc || bc.attackerSeatIndex === null) return [];
  if (bc.isOneVsOne) {
    return isSeatActive(room, bc.attackerSeatIndex) && (room.seats[bc.attackerSeatIndex]?.cards.length ?? 0) > 0
      ? [bc.attackerSeatIndex]
      : [];
  }
  const team = getTeamId(bc.attackerSeatIndex);
  const res: number[] = [];
  for (const idx of [bc.attackerSeatIndex, getTeammateSeat(bc.attackerSeatIndex)]) {
    if (getTeamId(idx) === team && isSeatActive(room, idx) && (room.seats[idx]?.cards.length ?? 0) > 0) {
      res.push(idx);
    }
  }
  return res;
}

function getActiveBaiChuTurnSeat(room: BaiChuRoomContext): number | null {
  const bc = room.baiChu;
  if (!bc || room.phase !== 'playing') return null;
  if (bc.phase === 'draw-order') return bc.drawTurnSeatIndex;
  if (bc.phase === 'choose-direction') return bc.leaderSeatIndex;
  if (bc.phase === 'teammate-decision') return bc.teammateDecisionSeatIndex;
  if (bc.phase === 'playing') {
    if (bc.bouts.some((b) => !b.defense)) return bc.defenderSeatIndex;
    return bc.activeAttackerSeatIndex ?? bc.attackerSeatIndex;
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
  if (!seat || seat.isBot) return;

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
      room.addSystemChat(`${seat.name} hết giờ — tự động chọn Đánh tiếp 1vs2.`);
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
        room.addSystemChat(`${seat.name} hết giờ tấn thêm — tự động thôi tấn.`);
        handleBaiChuDoneAttack(room, seat.playerId);
      }
    }
  }, limitSec * 1000);
}

function resolveDefenseSuccess(room: BaiChuRoomContext) {
  const bc = room.baiChu;
  if (!bc || bc.attackerSeatIndex === null || bc.defenderSeatIndex === null || !bc.direction) return;

  bc.discardCount += bc.bouts.reduce((sum, b) => sum + 1 + (b.defense ? 1 : 0), 0);
  bc.bouts = [];
  bc.pileOnCards = [];
  bc.attackersDone.clear();
  bc.pileOnDone.clear();

  // Refill all active seats up to 8 (attacker -> coAttacker -> defender -> defenderMate)
  const order = bc.isOneVsOne
    ? [bc.attackerSeatIndex, bc.defenderSeatIndex]
    : [
        bc.attackerSeatIndex,
        getTeammateSeat(bc.attackerSeatIndex),
        bc.defenderSeatIndex,
        getTeammateSeat(bc.defenderSeatIndex),
      ];
  let totalDrawn = 0;
  let maxDrawn = 0;
  const refillSeats: number[] = [];
  for (const idx of order) {
    const cnt = refillSeatToEight(room, idx);
    if (cnt > 0) {
      totalDrawn += cnt;
      if (cnt > maxDrawn) maxDrawn = cnt;
      refillSeats.push(idx);
    }
  }
  bc.lastTakerSeatIndex = null;
  bc.lastRefillSeats = refillSeats;
  bc.botDelayUntil = maxDrawn > 0 ? Date.now() + Math.min(4400, 800 + maxDrawn * 580) : 0;
  if (totalDrawn > 0) {
    bc.lastActionType = 'draw';
    bc.lastDrawSeq += 1;
  }

  // Check if anyone finished (when Nọc empty)
  recordFinishesIfEmpty(room, order);

  const advanceNextAttacker = () => {
    const prevDef = bc.defenderSeatIndex!;
    const nextAttacker = isSeatActive(room, prevDef)
      ? prevDef
      : nextActiveSeat(room, prevDef, bc.direction!);
    if (nextAttacker === null) {
      finishBaiChuGame(room, 'draw');
      return;
    }
    const nextDef = nextActiveSeat(room, nextAttacker, bc.direction!);
    if (bc.isOneVsOne) {
      if (nextDef === null) {
        finishBaiChuGame(room, nextAttacker === bc.activeSeatIndices[0] ? 'team0' : 'team1');
        return;
      }
      bc.defenderSeatIndex = nextDef;
    } else if (nextDef === null || getTeamId(nextDef) === getTeamId(nextAttacker)) {
      // Find active opponent
      const opp = [1, 2, 3]
        .map((s) => (nextAttacker + s * bc.direction! + 4) % 4)
        .find((idx) => isSeatActive(room, idx) && getTeamId(idx) !== getTeamId(nextAttacker));
      if (opp === undefined) {
        finishBaiChuGame(room, getTeamId(nextAttacker) === 0 ? 'team0' : 'team1');
        return;
      }
      bc.defenderSeatIndex = opp;
    } else {
      bc.defenderSeatIndex = nextDef;
    }
    bc.phase = 'playing';
    bc.attackerSeatIndex = nextAttacker;
    bc.activeAttackerSeatIndex = nextAttacker;
    bc.passedToTeammateFrom = null;
    room.turnSeatIndex = nextAttacker;
    scheduleBaiChuTurnTimeout(room);
    room.broadcastRoom();
    scheduleBaiChuBotIfNeeded(room);
  };

  if (checkEndgameAfterFinish(room, advanceNextAttacker)) return;
  advanceNextAttacker();
}

function resolveTakingFinish(room: BaiChuRoomContext) {
  const bc = room.baiChu;
  if (!bc || bc.attackerSeatIndex === null || bc.defenderSeatIndex === null || !bc.direction) return;
  if (room.takingTimer) {
    clearTimeout(room.takingTimer);
    room.takingTimer = null;
  }

  const defIdx = bc.defenderSeatIndex;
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
  bc.takingEndsAt = null;

  // Refill active non-takers up to 8
  const defMate = getTeammateSeat(defIdx);
  const refillOrder = bc.isOneVsOne
    ? [bc.attackerSeatIndex]
    : [bc.attackerSeatIndex, getTeammateSeat(bc.attackerSeatIndex), defMate];
  let maxDrawn = 0;
  const refillSeats: number[] = [];
  for (const idx of refillOrder) {
    const cnt = refillSeatToEight(room, idx);
    if (cnt > 0) {
      if (cnt > maxDrawn) maxDrawn = cnt;
      refillSeats.push(idx);
    }
  }
  bc.lastTakerSeatIndex = defIdx;
  bc.lastRefillSeats = refillSeats;
  bc.botDelayUntil = maxDrawn > 0 ? Date.now() + Math.min(4400, 800 + maxDrawn * 580) : 0;
  bc.lastActionType = 'take';
  bc.lastDrawSeq += 1;

  recordFinishesIfEmpty(room, refillOrder);

  const advanceAfterTake = () => {
    const dir = bc.direction!;
    const attTeam = getTeamId(bc.attackerSeatIndex!);
    if (bc.isOneVsOne) {
      const targetOpp = isSeatActive(room, defIdx) ? defIdx : null;
      const nextAttacker = isSeatActive(room, bc.attackerSeatIndex!) ? bc.attackerSeatIndex! : null;
      if (targetOpp === null || nextAttacker === null) {
        finishBaiChuGame(room, (nextAttacker ?? bc.activeSeatIndices[0]) === bc.activeSeatIndices[0] ? 'team0' : 'team1');
        return;
      }
      bc.phase = 'playing';
      bc.attackerSeatIndex = nextAttacker;
      bc.activeAttackerSeatIndex = nextAttacker;
      bc.passedToTeammateFrom = null;
      bc.defenderSeatIndex = targetOpp;
      room.turnSeatIndex = nextAttacker;
      scheduleBaiChuTurnTimeout(room);
      room.broadcastRoom();
      scheduleBaiChuBotIfNeeded(room);
      return;
    }
    // Attacking team keeps attacking the OTHER opponent (defMate if active, else defIdx)
    const targetOpp = isSeatActive(room, defMate)
      ? defMate
      : isSeatActive(room, defIdx)
        ? defIdx
        : null;

    if (targetOpp === null) {
      finishBaiChuGame(room, attTeam === 0 ? 'team0' : 'team1');
      return;
    }

    // Prefer co-attacker (partner) to lead next attack, or fallback to any active attacker
    const coAttacker = getTeammateSeat(bc.attackerSeatIndex!);
    const nextAttacker = isSeatActive(room, coAttacker)
      ? coAttacker
      : isSeatActive(room, bc.attackerSeatIndex!)
        ? bc.attackerSeatIndex!
        : nextActiveSeat(room, targetOpp, dir);

    if (nextAttacker === null) {
      finishBaiChuGame(room, 'draw');
      return;
    }

    bc.phase = 'playing';
    bc.attackerSeatIndex = nextAttacker;
    bc.activeAttackerSeatIndex = nextAttacker;
    bc.passedToTeammateFrom = null;
    bc.defenderSeatIndex = targetOpp;
    room.turnSeatIndex = nextAttacker;
    scheduleBaiChuTurnTimeout(room);
    room.broadcastRoom();
    scheduleBaiChuBotIfNeeded(room);
  };

  if (checkEndgameAfterFinish(room, advanceAfterTake)) return;
  advanceAfterTake();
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
  const seat = room.seats.find((s) => s?.playerId === playerId);
  if (!seat || !isSeatActive(room, seat.seatIndex)) {
    return { ok: false, error: 'Bạn không tham gia lượt này.' };
  }

  const isAllowedAttacker = bc.isOneVsOne
    ? seat.seatIndex === bc.attackerSeatIndex
    : getTeamId(seat.seatIndex) === getTeamId(bc.attackerSeatIndex);
  if (!isAllowedAttacker) {
    return { ok: false, error: 'Chỉ phe đang tấn công mới được ra bài tấn.' };
  }
  if (bc.bouts.some((b) => !b.defense)) {
    return { ok: false, error: 'Đợi đối thủ đỡ xong đợt hiện tại trước khi tấn tiếp.' };
  }
  if (bc.activeAttackerSeatIndex !== null && seat.seatIndex !== bc.activeAttackerSeatIndex) {
    return { ok: false, error: 'Đang là lượt tấn của đồng đội — chờ đồng đội đánh hoặc chuyển lượt.' };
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
  const maxAttackCount = defSeat?.cards.length ?? 0;
  const check = canAttackBaiChuCards(playedCards, bc.bouts, bc.pileOnCards, maxAttackCount);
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
    });
  }
  bc.attackersDone.clear();
  bc.passedToTeammateFrom = null;
  bc.attackerSeatIndex = seat.seatIndex;
  bc.activeAttackerSeatIndex = seat.seatIndex;
  bc.lastActionType = 'attack';
  bc.lastTakerSeatIndex = null;
  bc.lastRefillSeats = [];
  room.turnSeatIndex = bc.defenderSeatIndex;

  // Check if attacker just emptied hand when Nọc is empty
  if (room.nocDeck.length === 0 && seat.cards.length === 0) {
    recordFinishesIfEmpty(room, [seat.seatIndex]);
    const mateIdx = bc.isOneVsOne ? -1 : getTeammateSeat(seat.seatIndex);
    bc.activeAttackerSeatIndex =
      mateIdx >= 0 && isSeatActive(room, mateIdx) && (room.seats[mateIdx]?.cards.length ?? 0) > 0
        ? mateIdx
        : null;
    const resumeAfterFinish = () => {
      if (!room.baiChu) return;
      room.baiChu.phase = 'playing';
      room.turnSeatIndex = room.baiChu.defenderSeatIndex;
      scheduleBaiChuTurnTimeout(room);
      room.broadcastRoom();
      scheduleBaiChuBotIfNeeded(room);
    };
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
  const bc = room.baiChu;
  if (!bc || bc.phase !== 'playing' || bc.attackerSeatIndex === null || bc.isOneVsOne) {
    return { ok: false, error: 'Không thể chuyển lượt tấn lúc này.' };
  }
  const seat = room.seats.find((s) => s?.playerId === playerId);
  if (!seat || bc.activeAttackerSeatIndex !== seat.seatIndex) {
    return { ok: false, error: 'Hiện không phải lượt tấn của bạn.' };
  }
  if (bc.bouts.some((b) => !b.defense)) {
    return { ok: false, error: 'Đang chờ đối thủ đỡ xong đợt hiện tại.' };
  }

  const mateIdx = getTeammateSeat(seat.seatIndex);
  const mateSeat = room.seats[mateIdx];
  if (!mateSeat || !isSeatActive(room, mateIdx) || mateSeat.cards.length === 0) {
    return { ok: false, error: 'Đồng đội hiện không thể nhận lượt tấn.' };
  }

  // Unlimited free passing between teammates
  bc.attackersDone.delete(seat.seatIndex);
  bc.attackersDone.delete(mateIdx);
  bc.activeAttackerSeatIndex = mateIdx;
  bc.passedToTeammateFrom = seat.seatIndex;
  room.turnSeatIndex = mateIdx;

  room.addSystemChat(`${seat.name} chuyển lượt tấn cho đồng đội ${mateSeat.name}.`);
  scheduleBaiChuTurnTimeout(room);
  room.broadcastRoom();
  scheduleBaiChuBotIfNeeded(room);
  return { ok: true };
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

  // If Nọc is empty and defender emptied hand -> defender finishes!
  if (room.nocDeck.length === 0 && seat.cards.length === 0) {
    recordFinishesIfEmpty(room, [seat.seatIndex]);
    if (bc.bouts.every((b) => b.defense !== null)) {
      resolveDefenseSuccess(room);
      return { ok: true };
    }
    const resume = () => resolveDefenseSuccess(room);
    if (checkEndgameAfterFinish(room, resume)) return { ok: true };
  }

  const allDefended = bc.bouts.every((b) => b.defense !== null);
  if (allDefended) {
    const activeAttackers = getActiveAttackers(room);
    // Keep turn with attacker until they explicitly click "Kết thúc lượt" (unless defender finished or no attackers have cards)
    if (activeAttackers.length === 0 || seat.cards.length === 0) {
      resolveDefenseSuccess(room);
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

export function handleBaiChuDoneAttack(
  room: BaiChuRoomContext,
  playerId: string
): { ok: boolean; error?: string } {
  const bc = room.baiChu;
  if (!bc || bc.phase !== 'playing' || bc.attackerSeatIndex === null) {
    return { ok: false, error: 'Không thể kết thúc tấn lúc này.' };
  }
  const seat = room.seats.find((s) => s?.playerId === playerId);
  const isAllowed = seat
    ? bc.isOneVsOne
      ? seat.seatIndex === bc.attackerSeatIndex
      : getTeamId(seat.seatIndex) === getTeamId(bc.attackerSeatIndex)
    : false;
  if (!seat || !isAllowed) {
    return { ok: false, error: 'Chỉ phe tấn công mới bấm Thôi tấn.' };
  }
  if (bc.activeAttackerSeatIndex !== null && seat.seatIndex !== bc.activeAttackerSeatIndex) {
    return { ok: false, error: 'Đang là lượt của đồng đội.' };
  }
  if (bc.bouts.length === 0) {
    return { ok: false, error: 'Bạn phải ra ít nhất 1 lá tấn công.' };
  }
  if (bc.bouts.some((b) => !b.defense)) {
    return { ok: false, error: 'Đang chờ đối phương đỡ hoặc ôm bài.' };
  }

  bc.attackersDone.add(seat.seatIndex);
  const activeAttackers = getActiveAttackers(room);
  const remainingMate = bc.isOneVsOne
    ? undefined
    : activeAttackers.find((idx) => !bc.attackersDone.has(idx));
  if (remainingMate === undefined) {
    resolveDefenseSuccess(room);
    return { ok: true };
  }

  bc.activeAttackerSeatIndex = remainingMate;
  bc.passedToTeammateFrom = seat.seatIndex;
  room.turnSeatIndex = remainingMate;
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
    const cards = room.seats[idx]?.cards ?? [];
    if (!cards.some((c) => ranks.has(c.rank))) {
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
  const seat = room.seats.find((s) => s?.playerId === playerId);
  if (!seat || seat.seatIndex !== bc.defenderSeatIndex) {
    return { ok: false, error: 'Chỉ người bị tấn công mới chọn Ôm bài.' };
  }
  if (bc.bouts.length === 0) {
    return { ok: false, error: 'Chưa có bài tấn công trên bàn.' };
  }

  if (room.turnTimer) {
    clearTimeout(room.turnTimer);
    room.turnTimer = null;
  }
  room.turnEndsAt = null;

  bc.phase = 'taking';
  bc.pileOnDone.clear();
  bc.lastActionType = 'pile-on';
  const pileLimitSec = room.timeSettings.pileOnTimeLimitSec;
  bc.takingEndsAt = pileLimitSec !== null ? Date.now() + pileLimitSec * 1000 : null;
  room.turnSeatIndex = null;

  autoMarkPileOnEmpty(room);
  const others = getOtherActiveSeatsForPileOn(room);
  if (others.every((idx) => bc.pileOnDone.has(idx))) {
    resolveTakingFinish(room);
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

  if (room.nocDeck.length === 0 && seat.cards.length === 0) {
    recordFinishesIfEmpty(room, [seat.seatIndex]);
  }

  autoMarkPileOnEmpty(room);
  const others = getOtherActiveSeatsForPileOn(room);
  if (others.every((idx) => bc.pileOnDone.has(idx))) {
    resolveTakingFinish(room);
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
  room.addSystemChat(`${seat.name} chọn đánh tiếp 1 vs 2!`);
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

export function scheduleBaiChuBotIfNeeded(room: BaiChuRoomContext) {
  const bc = room.baiChu;
  if (room.phase !== 'playing' || !bc) return;
  if (room.botTimer) {
    clearTimeout(room.botTimer);
    room.botTimer = null;
  }

  // 1. Draw ceremony bot (slow & suspenseful so each card flip is felt)
  if (bc.phase === 'draw-order' && bc.drawTurnSeatIndex !== null) {
    const seat = room.seats[bc.drawTurnSeatIndex];
    if (!seat || !seat.isBot) return;
    room.botTimer = setTimeout(() => {
      const pick = crypto.randomInt(1, bc.drawPool.length + 1);
      handleBaiChuPickDraw(room, seat.playerId, pick);
    }, 1050);
    return;
  }

  // 2. Choose direction bot
  if (bc.phase === 'choose-direction' && bc.leaderSeatIndex !== null) {
    const seat = room.seats[bc.leaderSeatIndex];
    if (!seat || !seat.isBot) return;
    room.botTimer = setTimeout(() => {
      const dir: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
      handleBaiChuChooseDirection(room, seat.playerId, dir);
    }, 480);
    return;
  }

  // 3. Teammate 1v2 decision bot
  if (bc.phase === 'teammate-decision' && bc.teammateDecisionSeatIndex !== null) {
    const seat = room.seats[bc.teammateDecisionSeatIndex];
    if (!seat || !seat.isBot) return;
    room.botTimer = setTimeout(() => {
      handleBaiChuTeammateChoice(room, seat.playerId, 'continue');
    }, 550);
    return;
  }

  // 4. Taking pile-on bots (snappy combat tempo)
  if (bc.phase === 'taking' && bc.trumpSuit && bc.defenderSeatIndex !== null) {
    const pendingBot = getOtherActiveSeatsForPileOn(room).find(
      (idx) => !bc.pileOnDone.has(idx) && room.seats[idx]?.isBot
    );
    if (pendingBot === undefined) return;
    const seat = room.seats[pendingBot]!;
    room.botTimer = setTimeout(() => {
      if (room.phase !== 'playing' || room.baiChu?.phase !== 'taking') return;
      const isMate = !bc.isOneVsOne && getTeammateSeat(bc.defenderSeatIndex!) === seat.seatIndex;
      const wave = pickBotBaiChuPileOnWave(
        seat.cards,
        bc.bouts,
        bc.pileOnCards,
        bc.trumpSuit!,
        isMate
      );
      if (wave.length > 0) {
        handleBaiChuPileOn(
          room,
          seat.playerId,
          wave.map((c) => c.id)
        );
      } else {
        handleBaiChuDonePile(room, seat.playerId);
      }
    }, 360);
    return;
  }

  // 5. Playing phase (snappy combat tempo for attack & defense, pausing for draw ritual when cards were refilled)
  if (bc.phase === 'playing' && bc.trumpSuit && bc.defenderSeatIndex !== null) {
    const refillWait = bc.botDelayUntil ? Math.max(0, bc.botDelayUntil - Date.now()) : 0;
    const undefended = bc.bouts.find((b) => !b.defense);
    if (undefended) {
      const defSeat = room.seats[bc.defenderSeatIndex];
      if (!defSeat || !defSeat.isBot) return;
      room.botTimer = setTimeout(() => {
        if (room.phase !== 'playing' || room.baiChu?.phase !== 'playing') return;
        const move = pickBotBaiChuDefense(defSeat.cards, undefended.attack, bc.trumpSuit!);
        if (move) {
          handleBaiChuDefend(room, defSeat.playerId, undefended.id, move.id);
        } else {
          handleBaiChuTake(room, defSeat.playerId);
        }
      }, 380 + refillWait);
      return;
    }

    // All bouts defended (or 0 bouts) -> check spotlight attacker
    const botAttackerIdx =
      bc.activeAttackerSeatIndex !== null && room.seats[bc.activeAttackerSeatIndex]?.isBot
        ? bc.activeAttackerSeatIndex
        : null;

    if (botAttackerIdx === null) return;
    const attSeat = room.seats[botAttackerIdx]!;
    const defCardsLen = room.seats[bc.defenderSeatIndex!]?.cards.length ?? 0;
    const maxWave = Math.min(defCardsLen, 4);
    const previewWave =
      maxWave > 0 && (bc.bouts.length === 0 || bc.bouts.length < 6)
        ? pickBotBaiChuAttackWave(attSeat.cards, bc.bouts, bc.pileOnCards, bc.trumpSuit!, maxWave)
        : [];
    const willDoneAttack =
      previewWave.length === 0 &&
      !(bc.bouts.length === 0 && maxWave > 0 && pickBotBaiChuAttack(attSeat.cards, bc.bouts, bc.pileOnCards, bc.trumpSuit!));
    const attackDelay = (willDoneAttack && bc.bouts.length > 0 ? 950 : 420) + refillWait;

    room.botTimer = setTimeout(() => {
      if (room.phase !== 'playing' || room.baiChu?.phase !== 'playing') return;
      const curDefLen = room.seats[bc.defenderSeatIndex!]?.cards.length ?? 0;
      const curMaxWave = Math.min(curDefLen, 4);
      const wave =
        curMaxWave > 0 && (bc.bouts.length === 0 || bc.bouts.length < 6)
          ? pickBotBaiChuAttackWave(attSeat.cards, bc.bouts, bc.pileOnCards, bc.trumpSuit!, curMaxWave)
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
