import { useCallback, useEffect, useRef, useState } from 'react';
import type { Card, FxBurst, Suit } from '../types/card';
import type { BaiChuBout, BaiChuClientState } from '../types/multiplayer';
import { createDeck, shuffleDeck } from './deck';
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
  isBaiChuFourPlayerTeamPhase,
  pickBotBaiChuAttack,
  sortBaiChu,
} from './baiChu';
import {
  decideBotBaiChuAllyAsk,
  decideBotBaiChuAllyAttack,
  decideBotBaiChuAllyRespond,
  decideBotBaiChuAttackWave,
  decideBotBaiChuDefense,
  decideBotBaiChuLeadAction,
  decideBotBaiChuPileOnWave,
  type BaiChuBotContext,
} from './baiChuBotAI';
import { cardSfx } from '../audio/cardSfx';

export interface SoloBaiChuSeat {
  seatIndex: number;
  name: string;
  initials: string;
  accent: string;
  isBot: boolean;
  cards: Card[];
  score: number;
}

interface SoloBaiChuInternal {
  seats: SoloBaiChuSeat[];
  nocDeck: Card[];
  drawPool: Card[];
  discardedCards: Card[];
  baiChu: BaiChuClientState;
  lastFirstSeat: number | null;
  winner: { name: string; reason: string; isBottomWin: boolean } | null;
  botDelayUntil?: number;
  teammateDecisionAsked?: boolean;
  pendingFinishRevealAction?: 'resolve-defend' | 'resolve-take' | 'resume-taking' | 'continue-attack' | null;
  pendingRoundHold?: { action: 'resolve-defend' | 'resolve-take'; endsAt: number } | null;
}

function collectSoloSeatTableCards(bc: BaiChuClientState, seatIndex: number): Card[] {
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

const SOLO_SEATS_BASE: Omit<SoloBaiChuSeat, 'cards'>[] = [
  { seatIndex: 0, name: 'Bạn (A)', initials: 'BẠN', accent: 'linear-gradient(135deg, #d97706, #92400e)', isBot: false, score: 0 },
  { seatIndex: 1, name: 'Bot Minh Anh (B)', initials: 'MA', accent: 'linear-gradient(135deg, #0ea5e9, #0369a1)', isBot: true, score: 0 },
  { seatIndex: 2, name: 'Đồng đội Long (D)', initials: 'HL', accent: 'linear-gradient(135deg, #10b981, #047857)', isBot: true, score: 0 },
  { seatIndex: 3, name: 'Bot Bảo Ngọc (C)', initials: 'BN', accent: 'linear-gradient(135deg, #ec4899, #9d174d)', isBot: true, score: 0 },
];

function computeSoloTeamCoAttackOpen(
  isOneVsOne: boolean,
  activeSeatIndices: number[],
  finishOrder: number[],
  attackerSeatIndex: number | null,
  myCoAttackEnabled: boolean
): boolean | undefined {
  if (
    isOneVsOne ||
    !isBaiChuFourPlayerTeamPhase(isOneVsOne, activeSeatIndices, finishOrder) ||
    attackerSeatIndex === null
  ) {
    return undefined;
  }
  return getTeamId(attackerSeatIndex) === 0 ? myCoAttackEnabled : undefined;
}

export function useSoloBaiChu(
  active: boolean,
  variant: '2v2' | '1v1',
  onFx: (type: FxBurst['type'], title: string, subtitle?: string) => void
) {
  const [state, setState] = useState<SoloBaiChuInternal | null>(null);
  const coAttackPrefRef = useRef<boolean>(true);
  const timerRef = useRef<number | null>(null);
  const takingTimerRef = useRef<number | null>(null);

  const clearTimers = useCallback(() => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (takingTimerRef.current) {
      window.clearTimeout(takingTimerRef.current);
      takingTimerRef.current = null;
    }
  }, []);

  const revealTrumpInState = useCallback(
    (
      cur: SoloBaiChuInternal,
      leaderSeatIndex: number,
      canCedeToTeammate: boolean
    ): SoloBaiChuInternal => {
      const bc = cur.baiChu;
      const fullNoc = shuffleDeck([
        ...cur.drawPool,
        ...bc.drawResults.map((d) => d.card),
      ]);
      const trumpIdx = Math.floor(Math.random() * fullNoc.length);
      const trumpCard = fullNoc[trumpIdx];
      const nocDeck = [...fullNoc.filter((_, i) => i !== trumpIdx), trumpCard];
      const trumpSuit: Suit = trumpCard.suit;

      const activeSet = new Set(bc.activeSeatIndices);
      const seats = cur.seats.map((s) =>
        activeSet.has(s.seatIndex) ? { ...s, cards: sortBaiChu(s.cards, trumpSuit) } : { ...s, cards: [] }
      );

      const nextDef = bc.isOneVsOne
        ? bc.activeSeatIndices.find((i) => i !== leaderSeatIndex) ?? null
        : null;

      return {
        ...cur,
        seats,
        nocDeck,
        drawPool: [],
        discardedCards: [],
        baiChu: {
          ...bc,
          phase: bc.isOneVsOne ? 'playing' : 'choose-direction',
          trumpSuit,
          trumpCard,
          direction: bc.isOneVsOne ? 1 : null,
          drawTurnSeatIndex: null,
          drawRemaining: 0,
          leaderSeatIndex,
          canCedeToTeammate: bc.isOneVsOne ? false : canCedeToTeammate,
          cededFromSeatIndex: null,
          attackerSeatIndex: leaderSeatIndex,
          activeAttackerSeatIndex: leaderSeatIndex,
          allyFeedSeatIndex: null,
          allyFeedStage: null,
          passedToTeammateFrom: null,
          defenderSeatIndex: nextDef,
          bouts: [],
          pileOnCards: [],
          attackersDone: [],
          pileOnDone: [],
          takingEndsAt: null,
          discardCount: 0,
          finishOrder: [],
          teammateDecisionSeatIndex: null,
          resultType: null,
          lastActionType: 'deal',
          lastTakerSeatIndex: null,
          lastRefillSeats: [],
          finishReveal: null,
          myCoAttackEnabled: coAttackPrefRef.current,
          teamCoAttackOpen: computeSoloTeamCoAttackOpen(
            bc.isOneVsOne,
            bc.activeSeatIndices,
            [],
            leaderSeatIndex,
            coAttackPrefRef.current
          ),
        },
        botDelayUntil: 0,
        teammateDecisionAsked: false,
        pendingFinishRevealAction: null,
      };
    },
    []
  );

  const startRound = useCallback(
    (keepPrevOrder = false) => {
      clearTimers();
      setState((prev) => {
        const isOneVsOne = variant === '1v1';
        const activeSeatIndices = isOneVsOne ? [0, 2] : [0, 1, 2, 3];
        const prevSeats = (prev?.seats ?? SOLO_SEATS_BASE.map((b) => ({ ...b, cards: [] }))).map((s) => ({
          ...s,
          cards: [] as Card[],
        }));
        const rawLastFirst = keepPrevOrder ? prev?.lastFirstSeat ?? null : null;
        const lastFirst =
          rawLastFirst !== null && activeSeatIndices.includes(rawLastFirst) ? rawLastFirst : null;

        const deck = shuffleDeck(createDeck());
        let cursor = 0;
        const activeSet = new Set(activeSeatIndices);
        const seats = prevSeats.map((s) => {
          if (!activeSet.has(s.seatIndex)) return s;
          const dealt = deck.slice(cursor, cursor + 8);
          cursor += 8;
          return { ...s, cards: sortBaiChu(dealt, null) };
        });
        const nocRemaining = deck.slice(cursor); // 20 in 2v2, 36 in 1v1

        const draft: SoloBaiChuInternal = {
          seats,
          nocDeck: nocRemaining,
          drawPool: lastFirst !== null ? [...nocRemaining] : [],
          discardedCards: [],
          lastFirstSeat: lastFirst,
          winner: null,
          baiChu: {
            phase: 'inspect-hand',
            isOneVsOne,
            activeSeatIndices,
            inspectEndsAt: lastFirst === null ? Date.now() + 10000 : null,
            inspectReadySeats: [],
            trumpSuit: null,
            trumpCard: null,
            direction: null,
            drawTurnSeatIndex: null,
            drawRemaining: nocRemaining.length,
            drawResults: [],
            leaderSeatIndex: lastFirst,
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
            attackersDone: [],
            pileOnDone: [],
            takingEndsAt: null,
            discardCount: 0,
            finishOrder: [],
            teammateDecisionSeatIndex: null,
            resultType: null,
            lastActionType: 'deal',
            lastDrawSeq: 1,
            lastTakerSeatIndex: null,
            lastRefillSeats: [],
            finishReveal: null,
            myCoAttackEnabled: coAttackPrefRef.current,
            teamCoAttackOpen: computeSoloTeamCoAttackOpen(
              isOneVsOne,
              activeSeatIndices,
              [],
              lastFirst,
              coAttackPrefRef.current
            ),
          },
          botDelayUntil: 0,
          teammateDecisionAsked: false,
          pendingFinishRevealAction: null,
          pendingRoundHold: null,
        };

        if (lastFirst !== null) {
          return revealTrumpInState(draft, lastFirst, !isOneVsOne);
        }
        return draft;
      });
    },
    [clearTimers, variant, revealTrumpInState]
  );

  const readyDraw = useCallback(() => {
    cardSfx.playCardTap(true);
    setState((cur) => {
      if (!cur || cur.baiChu.phase !== 'inspect-hand') return cur;
      return {
        ...cur,
        drawPool: [...cur.nocDeck],
        baiChu: {
          ...cur.baiChu,
          phase: 'draw-order',
          inspectEndsAt: null,
          inspectReadySeats: [0],
          drawTurnSeatIndex: cur.baiChu.activeSeatIndices[0] ?? 0,
          drawRemaining: cur.nocDeck.length,
          drawResults: [],
        },
      };
    });
  }, []);

  useEffect(() => {
    if (!active) {
      clearTimers();
      return;
    }
    startRound(false);
    return () => clearTimers();
  }, [active, variant, startRound, clearTimers]);

  const resolveAfterDefenseOrTake = useCallback(
    (cur: SoloBaiChuInternal, took: boolean): SoloBaiChuInternal => {
      const bc = cur.baiChu;
      if (bc.attackerSeatIndex === null || bc.defenderSeatIndex === null || !bc.direction) return cur;

      let noc = [...cur.nocDeck];
      let trumpCard = bc.trumpCard;
      const seats = cur.seats.map((s) => ({ ...s, cards: [...s.cards] }));
      const defIdx = bc.defenderSeatIndex;
      const attIdx = bc.attackerSeatIndex;

      // Refill non-takers first BEFORE clearing bouts/gained so Nọc-empty finishers get 5s finishReveal
      const refillOrder = getBaiChuRefillOrder({
        isOneVsOne: bc.isOneVsOne,
        activeSeatIndices: bc.activeSeatIndices,
        finishOrder: bc.finishOrder,
        attackerSeatIndex: attIdx,
        defenderSeatIndex: defIdx,
        direction: bc.direction,
        took,
      });

      let drawnTotal = 0;
      let maxDrawn = 0;
      const refillSeats: number[] = [];
      for (const idx of refillOrder) {
        if (bc.finishOrder.includes(idx)) continue;
        const need = Math.max(0, 8 - seats[idx].cards.length);
        if (need > 0 && noc.length > 0) {
          const drawn = noc.splice(0, Math.min(need, noc.length));
          drawnTotal += drawn.length;
          if (drawn.length > maxDrawn) maxDrawn = drawn.length;
          refillSeats.push(idx);
          if (noc.length === 0) trumpCard = null;
          seats[idx].cards = sortBaiChu([...seats[idx].cards, ...drawn], bc.trumpSuit);
        }
      }
      const nextBotDelayUntil =
        maxDrawn > 0 ? Date.now() + Math.min(4400, 800 + maxDrawn * 580) : 0;

      const finishOrder = [...bc.finishOrder];
      const newlyFinished: number[] = [];
      if (noc.length === 0) {
        for (const idx of refillOrder) {
          if (!finishOrder.includes(idx) && seats[idx].cards.length === 0) {
            finishOrder.push(idx);
            newlyFinished.push(idx);
          }
        }
      }

      if (newlyFinished.length > 0 && (bc.bouts.length > 0 || bc.pileOnCards.length > 0)) {
        const finisher = newlyFinished[0];
        const revealCards = newlyFinished.flatMap((idx) => collectSoloSeatTableCards(bc, idx));
        const nextActionKind: 'take' | 'draw' | 'defend' = took
          ? 'take'
          : drawnTotal > 0
            ? 'draw'
            : 'defend';
        const nextDrawSeq = drawnTotal > 0 || took ? bc.lastDrawSeq + 1 : bc.lastDrawSeq;
        return {
          ...cur,
          seats,
          nocDeck: noc,
          botDelayUntil: nextBotDelayUntil,
          pendingRoundHold: null,
          pendingFinishRevealAction: took ? 'resolve-take' : 'resolve-defend',
          baiChu: {
            ...bc,
            trumpCard,
            activeAttackerSeatIndex: null,
            allyFeedSeatIndex: null,
            allyFeedStage: null,
            finishOrder,
            lastActionType: nextActionKind,
            lastDrawSeq: nextDrawSeq,
            lastTakerSeatIndex: took ? defIdx : null,
            lastRefillSeats: refillSeats,
            finishReveal: {
              seatIndex: finisher,
              rank: finishOrder.indexOf(finisher) + 1,
              cards: revealCards,
              endsAt: Date.now() + 5000,
            },
          },
        };
      }

      const nextDiscarded = [...cur.discardedCards];
      if (!took) {
        for (const b of bc.bouts) {
          nextDiscarded.push(b.attack);
          if (b.defense) nextDiscarded.push(b.defense);
        }
      } else {
        const gained: Card[] = [];
        for (const b of bc.bouts) {
          gained.push(b.attack);
          if (b.defense) gained.push(b.defense);
        }
        for (const p of bc.pileOnCards) gained.push(p.card);
        seats[defIdx].cards = sortBaiChu([...seats[defIdx].cards, ...gained], bc.trumpSuit);
      }

      const nextActionKind: 'take' | 'draw' | 'defend' = took
        ? 'take'
        : drawnTotal > 0
          ? 'draw'
          : 'defend';
      const nextDrawSeq = drawnTotal > 0 || took ? bc.lastDrawSeq + 1 : bc.lastDrawSeq;

      const isActive = (idx: number) => bc.activeSeatIndices.includes(idx) && !finishOrder.includes(idx);
      const nextActive = (from: number, dir: 1 | -1) => {
        if (bc.isOneVsOne) {
          return bc.activeSeatIndices.find((idx) => idx !== from && isActive(idx)) ?? null;
        }
        for (let step = 1; step <= 3; step++) {
          const idx = (from + step * dir + 4) % 4;
          if (isActive(idx)) return idx;
        }
        return null;
      };

      // Check endgame
      if (finishOrder.length > 0) {
        const first = finishOrder[0];
        if (bc.isOneVsOne) {
          const bottomWon = first === 0;
          onFx('win', bottomWon ? 'BẠN THẮNG 1vs1!' : 'BOT THẮNG!', `${seats[first].name} hết bài trước`);
          return {
            ...cur,
            seats,
            nocDeck: noc,
            lastFirstSeat: first,
            winner: {
              name: seats[first].name,
              reason: `${seats[first].name} chiến thắng tuyệt đối 1vs1!`,
              isBottomWin: bottomWon,
            },
            baiChu: {
              ...bc,
              phase: 'ended',
              trumpCard,
              bouts: [],
              pileOnCards: [],
              finishOrder,
              resultType: bottomWon ? 'team0' : 'team1',
              lastActionType: nextActionKind,
              lastDrawSeq: nextDrawSeq,
            },
          };
        }

        const firstTeam = getTeamId(first);
        const firstMate = getTeammateSeat(first);
        const opps = [0, 1, 2, 3].filter((i) => getTeamId(i) !== firstTeam);
        if (finishOrder.includes(firstMate)) {
          onFx('win', firstTeam === 0 ? 'ĐỘI BẠN THẮNG!' : 'ĐỘI ĐỐI THỦ THẮNG!', 'Cả 2 người cùng về đích');
          return {
            ...cur,
            seats,
            nocDeck: noc,
            lastFirstSeat: first,
            winner: {
              name: firstTeam === 0 ? 'Đội Bạn (A–D)' : 'Đội Đối Thủ (B–C)',
              reason: `${seats[first].name} về nhất · Đội chiến thắng!`,
              isBottomWin: firstTeam === 0,
            },
            baiChu: {
              ...bc,
              phase: 'ended',
              trumpCard,
              bouts: [],
              pileOnCards: [],
              finishOrder,
              resultType: firstTeam === 0 ? 'team0' : 'team1',
              lastActionType: nextActionKind,
              lastDrawSeq: nextDrawSeq,
            },
          };
        }
        if (opps.every((o) => finishOrder.includes(o))) {
          onFx('win', 'HÒA VÁN!', 'Đồng đội về cuối · Kết quả hòa');
          return {
            ...cur,
            seats,
            nocDeck: noc,
            lastFirstSeat: first,
            winner: { name: 'Hai Đội Hòa Nhau', reason: 'Người về nhất có đồng đội về cuối', isBottomWin: false },
            baiChu: {
              ...bc,
              phase: 'ended',
              trumpCard,
              bouts: [],
              pileOnCards: [],
              finishOrder,
              resultType: 'draw',
              lastActionType: nextActionKind,
              lastDrawSeq: nextDrawSeq,
            },
          };
        }
      }

      // Compute next attacker & defender strictly in ring order
      const nextAtt: number | null = took
        ? nextActive(defIdx, bc.direction)
        : isActive(defIdx)
          ? defIdx
          : nextActive(defIdx, bc.direction);
      const nextDef: number | null = nextAtt !== null ? nextActive(nextAtt, bc.direction) : null;

      if (nextAtt === null || nextDef === null) {
        const first = finishOrder[0] ?? 0;
        const winTeam = getTeamId(first);
        return {
          ...cur,
          seats,
          nocDeck: noc,
          lastFirstSeat: first,
          winner: {
            name: bc.isOneVsOne ? seats[first].name : winTeam === 0 ? 'Đội Bạn (A–D)' : 'Đội Đối Thủ (B–C)',
            reason: 'Kết thúc ván Bài Chủ',
            isBottomWin: winTeam === 0,
          },
          baiChu: {
            ...bc,
            phase: 'ended',
            trumpCard,
            bouts: [],
            pileOnCards: [],
            finishOrder,
            resultType: winTeam === 0 ? 'team0' : 'team1',
            lastActionType: nextActionKind,
            lastDrawSeq: nextDrawSeq,
          },
        };
      }

      // If 1 player finished first for the first time in 2v2 -> teammate decision
      if (!bc.isOneVsOne && finishOrder.length === 1 && !cur.teammateDecisionAsked) {
        const firstMate = getTeammateSeat(finishOrder[0]);
        return {
          ...cur,
          seats,
          nocDeck: noc,
          teammateDecisionAsked: true,
          pendingFinishRevealAction: null,
          baiChu: {
            ...bc,
            phase: 'teammate-decision',
            trumpCard,
            bouts: [],
            pileOnCards: [],
            attackersDone: [],
            pileOnDone: [],
            takingEndsAt: null,
            attackerSeatIndex: nextAtt,
            activeAttackerSeatIndex: nextAtt,
            passedToTeammateFrom: null,
            defenderSeatIndex: nextDef,
            finishOrder,
            teammateDecisionSeatIndex: firstMate,
            allyFeedSeatIndex: null,
            allyFeedStage: null,
            finishReveal: null,
            lastActionType: nextActionKind,
            lastDrawSeq: nextDrawSeq,
          },
        };
      }

      return {
        ...cur,
        seats,
        nocDeck: noc,
        discardedCards: nextDiscarded,
        botDelayUntil: nextBotDelayUntil,
        baiChu: {
          ...bc,
          phase: 'playing',
          trumpCard,
          bouts: [],
          pileOnCards: [],
          attackersDone: [],
          pileOnDone: [],
          takingEndsAt: null,
          attackerSeatIndex: nextAtt,
          activeAttackerSeatIndex: nextAtt,
          allyFeedSeatIndex: null,
          allyFeedStage: null,
          passedToTeammateFrom: null,
          defenderSeatIndex: nextDef,
          finishOrder,
          lastActionType: nextActionKind,
          lastDrawSeq: nextDrawSeq,
          lastTakerSeatIndex: took ? defIdx : null,
          lastRefillSeats: refillSeats,
          finishReveal: null,
          myCoAttackEnabled: coAttackPrefRef.current,
          teamCoAttackOpen: computeSoloTeamCoAttackOpen(
            bc.isOneVsOne,
            bc.activeSeatIndices,
            finishOrder,
            nextAtt,
            coAttackPrefRef.current
          ),
        },
      };
    },
    [onFx]
  );

  const pickDraw = useCallback(
    (seatIndex: number, pickedNumber: number) => {
      cardSfx.playCardFlip();
      setState((cur) => {
        if (!cur || cur.baiChu.phase !== 'draw-order' || cur.baiChu.drawTurnSeatIndex !== seatIndex) return cur;
        const pool = [...cur.drawPool];
        const idx = Math.max(0, Math.min(pool.length - 1, pickedNumber - 1));
        const card = pool.splice(idx, 1)[0];
        const drawResults = [...cur.baiChu.drawResults, { seatIndex, pickedNumber: idx + 1, card }];

        if (drawResults.length < cur.baiChu.activeSeatIndices.length) {
          return {
            ...cur,
            drawPool: pool,
            baiChu: {
              ...cur.baiChu,
              drawTurnSeatIndex: cur.baiChu.activeSeatIndices[drawResults.length],
              drawRemaining: pool.length,
              drawResults,
            },
          };
        }

        let best = drawResults[0];
        for (const d of drawResults.slice(1)) {
          if (compareDrawCards(d.card, best.card) > 0) best = d;
        }
        onFx('baichu', `${cur.seats[best.seatIndex].name} ĐI ĐẦU!`, 'Đang xáo lại Nọc & lật Chất Chủ...');
        return {
          ...cur,
          drawPool: pool,
          baiChu: {
            ...cur.baiChu,
            drawTurnSeatIndex: null,
            drawRemaining: pool.length,
            drawResults,
            leaderSeatIndex: best.seatIndex,
          },
        };
      });
    },
    [onFx]
  );

  const chooseDirection = useCallback((dir: 1 | -1) => {
    cardSfx.playCardTap(true);
    setState((cur) => {
      if (!cur || cur.baiChu.phase !== 'choose-direction' || cur.baiChu.leaderSeatIndex === null) return cur;
      const leader = cur.baiChu.leaderSeatIndex;
      const defender = (leader + dir + 4) % 4;
      return {
        ...cur,
        baiChu: {
          ...cur.baiChu,
          phase: 'playing',
          direction: dir,
          attackerSeatIndex: leader,
          activeAttackerSeatIndex: leader,
          passedToTeammateFrom: null,
          defenderSeatIndex: defender,
          myCoAttackEnabled: coAttackPrefRef.current,
          teamCoAttackOpen: computeSoloTeamCoAttackOpen(
            cur.baiChu.isOneVsOne,
            cur.baiChu.activeSeatIndices,
            cur.baiChu.finishOrder,
            leader,
            coAttackPrefRef.current
          ),
        },
      };
    });
  }, []);

  const cedeToTeammate = useCallback(() => {
    cardSfx.playCardTap(true);
    setState((cur) => {
      if (!cur || cur.baiChu.phase !== 'choose-direction' || !cur.baiChu.canCedeToTeammate || cur.baiChu.leaderSeatIndex === null) return cur;
      const oldLeader = cur.baiChu.leaderSeatIndex;
      const mate = getTeammateSeat(oldLeader);
      return {
        ...cur,
        baiChu: {
          ...cur.baiChu,
          leaderSeatIndex: mate,
          attackerSeatIndex: mate,
          activeAttackerSeatIndex: mate,
          canCedeToTeammate: false,
          cededFromSeatIndex: oldLeader,
        },
      };
    });
  }, []);

  const setCoAttackEnabled = useCallback((enabled: boolean) => {
    coAttackPrefRef.current = enabled;
    cardSfx.playCardTap(enabled);
    setState((cur) => {
      if (!cur) return cur;
      const bc = cur.baiChu;
      return {
        ...cur,
        baiChu: {
          ...bc,
          myCoAttackEnabled: enabled,
          teamCoAttackOpen: computeSoloTeamCoAttackOpen(
            bc.isOneVsOne,
            bc.activeSeatIndices,
            bc.finishOrder,
            bc.attackerSeatIndex,
            enabled
          ),
        },
      };
    });
  }, []);

  const attackCards = useCallback((seatIndex: number, cardIds: string[]) => {
    const uniqueIds = Array.from(new Set(cardIds));
    if (uniqueIds.length === 0) return;
    cardSfx.playCardPlay(Math.min(4, uniqueIds.length));
    setState((cur) => {
      if (!cur || cur.baiChu.phase !== 'playing' || cur.baiChu.finishReveal || cur.pendingRoundHold || cur.baiChu.attackerSeatIndex === null || cur.baiChu.defenderSeatIndex === null) {
        return cur;
      }
      const undefendedCount = cur.baiChu.bouts.filter((b) => !b.defense).length;
      const teamPhase =
        !cur.baiChu.isOneVsOne &&
        cur.baiChu.activeSeatIndices.filter((i) => !cur.baiChu.finishOrder.includes(i)).length === 4;
      const activeAttackers = getBaiChuActiveAttackers({
        isOneVsOne: cur.baiChu.isOneVsOne,
        activeSeatIndices: cur.baiChu.activeSeatIndices,
        finishOrder: cur.baiChu.finishOrder,
        attackerSeatIndex: cur.baiChu.attackerSeatIndex,
        defenderSeatIndex: cur.baiChu.defenderSeatIndex,
        direction: cur.baiChu.direction,
        getCardCount: (i) => cur.seats[i]?.cards.length ?? 0,
      });
      const coAttackOpen = teamPhase && cur.baiChu.teamCoAttackOpen === true;
      const allowedFollowUp =
        cur.baiChu.bouts.length === 0
          ? activeAttackers.includes(cur.baiChu.attackerSeatIndex)
            ? [cur.baiChu.attackerSeatIndex]
            : []
          : !teamPhase || coAttackOpen
            ? activeAttackers
            : (() => {
                const nextSeq = activeAttackers.find((i) => !cur.baiChu.attackersDone.includes(i));
                return nextSeq !== undefined ? [nextSeq] : [];
              })();
      const isAllyFeed =
        teamPhase &&
        cur.baiChu.allyFeedSeatIndex === seatIndex &&
        cur.baiChu.allyFeedStage === 'approved';
      if (isAllyFeed && undefendedCount > 0) return cur;
      if (!isAllyFeed) {
        if (cur.baiChu.allyFeedSeatIndex != null) return cur;
        if (cur.baiChu.bouts.length === 0) {
          if (cur.baiChu.attackerSeatIndex !== seatIndex) return cur;
        } else if (undefendedCount > 0) {
          if (!(coAttackOpen && activeAttackers.includes(seatIndex))) return cur;
        } else if (!allowedFollowUp.includes(seatIndex)) {
          return cur;
        }
      }

      const seat = cur.seats[seatIndex];
      const played = uniqueIds
        .map((id) => seat.cards.find((c) => c.id === id))
        .filter((c): c is Card => Boolean(c));
      if (played.length !== uniqueIds.length) return cur;

      const slotsLeft = Math.max(0, (cur.seats[cur.baiChu.defenderSeatIndex]?.cards.length ?? 0) - undefendedCount);
      if (slotsLeft <= 0 || !canAttackBaiChuCards(played, cur.baiChu.bouts, cur.baiChu.pileOnCards, slotsLeft).valid) {
        return cur;
      }

      const idSet = new Set(uniqueIds);
      const nextSeatCards = seat.cards.filter((c) => !idSet.has(c.id));
      const seats = cur.seats.map((s, i) => (i === seatIndex ? { ...s, cards: nextSeatCards } : s));
      const newBouts: BaiChuBout[] = played.map((card, idx) => ({
        id: `${Date.now()}-${idx}-${Math.random()}`,
        attack: card,
        defense: null,
        attackerSeatIndex: seatIndex,
        ...(isAllyFeed ? { isAllyFeed: true } : {}),
      }));
      const didFinishNow =
        cur.nocDeck.length === 0 && nextSeatCards.length === 0 && !cur.baiChu.finishOrder.includes(seatIndex);
      const nextFinishOrder = didFinishNow ? [...cur.baiChu.finishOrder, seatIndex] : cur.baiChu.finishOrder;
      const nextAttackers = getBaiChuActiveAttackers({
        isOneVsOne: cur.baiChu.isOneVsOne,
        activeSeatIndices: cur.baiChu.activeSeatIndices,
        finishOrder: nextFinishOrder,
        attackerSeatIndex: cur.baiChu.attackerSeatIndex,
        defenderSeatIndex: cur.baiChu.defenderSeatIndex,
        direction: cur.baiChu.direction,
        getCardCount: (i) => seats[i]?.cards.length ?? 0,
      });
      const nextSpotlight = isAllyFeed
        ? nextAttackers[0] ?? cur.baiChu.attackerSeatIndex
        : nextSeatCards.length === 0
          ? nextAttackers[0] ?? null
          : seatIndex;

      if (isAllyFeed) {
        onFx('baichu', 'XẢ BÀI ĐỒNG ĐỘI!', `${seat.name} xả ${played.length} lá · Mở lại lượt đối thủ!`);
      }

      const nextFinishReveal = didFinishNow
        ? {
            seatIndex,
            rank: nextFinishOrder.indexOf(seatIndex) + 1,
            cards: played,
            endsAt: Date.now() + 5000,
          }
        : null;

      return {
        ...cur,
        seats,
        pendingFinishRevealAction: didFinishNow ? 'continue-attack' : cur.pendingFinishRevealAction,
        baiChu: {
          ...cur.baiChu,
          bouts: [...cur.baiChu.bouts, ...newBouts],
          attackersDone: [],
          allyFeedSeatIndex: null,
          allyFeedStage: null,
          activeAttackerSeatIndex: nextSpotlight,
          passedToTeammateFrom: null,
          finishOrder: nextFinishOrder,
          finishReveal: nextFinishReveal,
          lastActionType: 'attack',
          lastTakerSeatIndex: null,
          lastRefillSeats: [],
        },
      };
    });
  }, [onFx]);

  const passAttackToTeammate = useCallback((seatIndex: number) => {
    cardSfx.playCardTap(true);
    setState((cur) => {
      if (
        !cur ||
        cur.baiChu.isOneVsOne ||
        cur.baiChu.phase !== 'playing' ||
        cur.baiChu.finishReveal ||
        cur.pendingRoundHold ||
        cur.baiChu.allyFeedSeatIndex != null ||
        cur.baiChu.bouts.length === 0 ||
        cur.baiChu.bouts.some((b) => !b.defense)
      ) {
        return cur;
      }
      if (cur.baiChu.activeAttackerSeatIndex !== seatIndex) return cur;
      const activeAttackers = getBaiChuActiveAttackers({
        isOneVsOne: cur.baiChu.isOneVsOne,
        activeSeatIndices: cur.baiChu.activeSeatIndices,
        finishOrder: cur.baiChu.finishOrder,
        attackerSeatIndex: cur.baiChu.attackerSeatIndex,
        defenderSeatIndex: cur.baiChu.defenderSeatIndex,
        direction: cur.baiChu.direction,
        getCardCount: (i) => cur.seats[i]?.cards.length ?? 0,
      });
      const nextIdx = activeAttackers.find((i) => i !== seatIndex);
      if (nextIdx === undefined) return cur;
      const done = cur.baiChu.attackersDone.filter((i) => i !== seatIndex && i !== nextIdx);
      return {
        ...cur,
        baiChu: {
          ...cur.baiChu,
          activeAttackerSeatIndex: nextIdx,
          passedToTeammateFrom: seatIndex,
          attackersDone: done,
        },
      };
    });
  }, []);

  const defendCards = useCallback(
    (defenses: { boutId?: string; cardId: string }[]) => {
      if (defenses.length === 0) return;
      setState((cur) => {
        if (!cur || cur.baiChu.phase !== 'playing' || cur.baiChu.finishReveal || cur.pendingRoundHold || cur.baiChu.defenderSeatIndex === null || !cur.baiChu.trumpSuit) return cur;
        const defIdx = cur.baiChu.defenderSeatIndex;
        const defSeat = cur.seats[defIdx];

        const resolved = new Map<string, Card>();
        const usedCardIds = new Set<string>();
        for (const item of defenses) {
          const target =
            defenses.length === 1 && !item.boutId
              ? cur.baiChu.bouts.find((b) => !b.defense)
              : item.boutId
                ? cur.baiChu.bouts.find((b) => b.id === item.boutId && !b.defense)
                : undefined;
          const card = defSeat.cards.find((c) => c.id === item.cardId);
          if (
            !target ||
            !card ||
            resolved.has(target.id) ||
            usedCardIds.has(card.id) ||
            !canDefendBaiChu(target.attack, card, cur.baiChu.trumpSuit)
          ) {
            return cur;
          }
          resolved.set(target.id, card);
          usedCardIds.add(card.id);
        }

        cardSfx.playCardPlay(Math.min(4, resolved.size));
        let noc = [...cur.nocDeck];
        let trumpCard = cur.baiChu.trumpCard;
        let nextDefCards = defSeat.cards.filter((c) => !usedCardIds.has(c.id));
        let midBoutRefillCount = 0;
        if (nextDefCards.length === 0 && noc.length > 0) {
          const drawn = noc.splice(0, Math.min(8, noc.length));
          midBoutRefillCount = drawn.length;
          if (noc.length === 0) trumpCard = null;
          nextDefCards = sortBaiChu(drawn, cur.baiChu.trumpSuit);
          onFx('baichu', 'BỐC TIẾP!', `${defSeat.name} hết bài giữa đợt, bốc thêm ${drawn.length} lá`);
        }

        const seats = cur.seats.map((s, i) => (i === defIdx ? { ...s, cards: nextDefCards } : s));
        const bouts = cur.baiChu.bouts.map((b) => {
          const matchedCard = resolved.get(b.id);
          return matchedCard ? { ...b, defense: matchedCard } : b;
        });

        const nextState: SoloBaiChuInternal = {
          ...cur,
          seats,
          nocDeck: noc,
          botDelayUntil:
            midBoutRefillCount > 0 ? Date.now() + Math.min(4400, 800 + midBoutRefillCount * 580) : 0,
          baiChu: {
            ...cur.baiChu,
            trumpCard,
            bouts,
            attackersDone: [],
            allyFeedSeatIndex: null,
            allyFeedStage: null,
            passedToTeammateFrom: null,
            lastActionType: midBoutRefillCount > 0 ? 'draw' : 'defend',
            lastDrawSeq: midBoutRefillCount > 0 ? cur.baiChu.lastDrawSeq + 1 : cur.baiChu.lastDrawSeq,
            lastTakerSeatIndex: null,
            lastRefillSeats: midBoutRefillCount > 0 ? [defIdx] : [],
          },
        };

        if (bouts.every((b) => b.defense !== null)) {
          const attackers = getBaiChuActiveAttackers({
            isOneVsOne: cur.baiChu.isOneVsOne,
            activeSeatIndices: cur.baiChu.activeSeatIndices,
            finishOrder: cur.baiChu.finishOrder,
            attackerSeatIndex: cur.baiChu.attackerSeatIndex,
            defenderSeatIndex: cur.baiChu.defenderSeatIndex,
            direction: cur.baiChu.direction,
            getCardCount: (i) => seats[i]?.cards.length ?? 0,
          });
          // Keep turn with attacker(s) until done (unless defender ran out of cards, or no attackers remain -> prompt ally-feed if 4p & has matching card)
          if (nextDefCards.length === 0) {
            if (noc.length === 0) {
              const nextFinishOrder = cur.baiChu.finishOrder.includes(defIdx)
                ? cur.baiChu.finishOrder
                : [...cur.baiChu.finishOrder, defIdx];
              const rank = nextFinishOrder.indexOf(defIdx) + 1;
              return {
                ...nextState,
                pendingFinishRevealAction: 'resolve-defend',
                baiChu: {
                  ...nextState.baiChu,
                  finishOrder: nextFinishOrder,
                  activeAttackerSeatIndex: null,
                  finishReveal: {
                    seatIndex: defIdx,
                    rank,
                    cards: Array.from(resolved.values()),
                    endsAt: Date.now() + 5000,
                  },
                },
              };
            }
            return {
              ...nextState,
              pendingRoundHold: { action: 'resolve-defend', endsAt: Date.now() + 1600 },
              baiChu: {
                ...nextState.baiChu,
                activeAttackerSeatIndex: null,
                allyFeedSeatIndex: null,
                allyFeedStage: null,
              },
            };
          }
          if (attackers.length === 0) {
            const teamPhase =
              !cur.baiChu.isOneVsOne &&
              cur.baiChu.activeSeatIndices.filter((i) => !cur.baiChu.finishOrder.includes(i)).length === 4;
            const defMate = teamPhase ? getTeammateSeat(defIdx) : -1;
            const tableRanks = getTableRankSet(bouts, cur.baiChu.pileOnCards);
            const mateHasMatch =
              defMate >= 0 && seats[defMate].cards.some((c) => tableRanks.has(c.rank));
            const canAllyFeed =
              teamPhase &&
              defMate >= 0 &&
              !cur.baiChu.finishOrder.includes(defMate) &&
              seats[defMate].cards.length > 0 &&
              (mateHasMatch || !seats[defMate].isBot);
            if (canAllyFeed) {
              return {
                ...nextState,
                baiChu: {
                  ...nextState.baiChu,
                  activeAttackerSeatIndex: null,
                  allyFeedSeatIndex: defMate,
                  allyFeedStage: 'can-ask',
                  passedToTeammateFrom: null,
                },
              };
            }
            return {
              ...nextState,
              pendingRoundHold: { action: 'resolve-defend', endsAt: Date.now() + 1600 },
              baiChu: {
                ...nextState.baiChu,
                activeAttackerSeatIndex: null,
                allyFeedSeatIndex: null,
                allyFeedStage: null,
              },
            };
          }
          const spotlight =
            cur.baiChu.attackerSeatIndex !== null &&
            attackers.includes(cur.baiChu.attackerSeatIndex)
              ? cur.baiChu.attackerSeatIndex
              : attackers[0] ?? null;
          nextState.baiChu.activeAttackerSeatIndex = spotlight;
        }
        return nextState;
      });
    },
    [onFx, resolveAfterDefenseOrTake]
  );

  const defendCard = useCallback(
    (boutId: string | undefined, cardId: string) => {
      defendCards([{ boutId, cardId }]);
    },
    [defendCards]
  );

  const doneAttack = useCallback(
    (seatIndex: number) => {
      setState((cur) => {
        if (!cur || cur.baiChu.phase !== 'playing' || cur.baiChu.finishReveal || cur.pendingRoundHold || cur.baiChu.bouts.length === 0) return cur;
        if (cur.baiChu.bouts.some((b) => !b.defense)) return cur;

        if (cur.baiChu.allyFeedSeatIndex === seatIndex) {
          if (cur.baiChu.allyFeedStage === 'asking') return cur;
          return resolveAfterDefenseOrTake(
            { ...cur, baiChu: { ...cur.baiChu, allyFeedSeatIndex: null, allyFeedStage: null } },
            false
          );
        }
        if (cur.baiChu.allyFeedSeatIndex != null) return cur;

        const teamPhase =
          !cur.baiChu.isOneVsOne &&
          cur.baiChu.activeSeatIndices.filter((i) => !cur.baiChu.finishOrder.includes(i)).length === 4;
        const attackers = getBaiChuActiveAttackers({
          isOneVsOne: cur.baiChu.isOneVsOne,
          activeSeatIndices: cur.baiChu.activeSeatIndices,
          finishOrder: cur.baiChu.finishOrder,
          attackerSeatIndex: cur.baiChu.attackerSeatIndex,
          defenderSeatIndex: cur.baiChu.defenderSeatIndex,
          direction: cur.baiChu.direction,
          getCardCount: (i) => cur.seats[i]?.cards.length ?? 0,
        });
        const coAttackOpen = teamPhase && cur.baiChu.teamCoAttackOpen === true;
        const allowedFollowUp =
          !teamPhase || coAttackOpen
            ? attackers
            : (() => {
                const nextSeq = attackers.find((i) => !cur.baiChu.attackersDone.includes(i));
                return nextSeq !== undefined ? [nextSeq] : [];
              })();
        if (!allowedFollowUp.includes(seatIndex)) return cur;
        const done = Array.from(new Set([...cur.baiChu.attackersDone, seatIndex]));
        const remainingAttacker = attackers.find((i) => !done.includes(i));
        if (remainingAttacker === undefined) {
          const defIdx = cur.baiChu.defenderSeatIndex;
          const defLen = defIdx !== null ? cur.seats[defIdx]?.cards.length ?? 0 : 0;
          const defMate = teamPhase && defIdx !== null ? getTeammateSeat(defIdx) : -1;
          const tableRanks = getTableRankSet(cur.baiChu.bouts, cur.baiChu.pileOnCards);
          const mateHasMatch =
            defMate >= 0 && cur.seats[defMate].cards.some((c) => tableRanks.has(c.rank));
          const canAllyFeed =
            teamPhase &&
            defIdx !== null &&
            defLen > 0 &&
            defMate >= 0 &&
            !cur.baiChu.finishOrder.includes(defMate) &&
            cur.seats[defMate].cards.length > 0 &&
            (mateHasMatch || !cur.seats[defMate].isBot);

          if (canAllyFeed) {
            return {
              ...cur,
              baiChu: {
                ...cur.baiChu,
                attackersDone: done,
                activeAttackerSeatIndex: null,
                allyFeedSeatIndex: defMate,
                allyFeedStage: 'can-ask',
                passedToTeammateFrom: null,
              },
            };
          }
          return resolveAfterDefenseOrTake(cur, false);
        }
        return {
          ...cur,
          baiChu: {
            ...cur.baiChu,
            attackersDone: done,
            activeAttackerSeatIndex: remainingAttacker,
            passedToTeammateFrom: null,
          },
        };
      });
    },
    [resolveAfterDefenseOrTake]
  );

  const askAllyFeed = useCallback(
    (seatIndex: number) => {
      cardSfx.playCardTap(true);
      setState((cur) => {
        if (
          !cur ||
          cur.baiChu.phase !== 'playing' ||
          cur.baiChu.finishReveal ||
          cur.pendingRoundHold ||
          cur.baiChu.isOneVsOne ||
          cur.baiChu.finishOrder.length > 0 ||
          cur.baiChu.defenderSeatIndex === null ||
          cur.baiChu.allyFeedSeatIndex !== seatIndex ||
          cur.baiChu.allyFeedStage !== 'can-ask'
        ) {
          return cur;
        }
        if (cur.baiChu.bouts.some((b) => !b.defense)) return cur;
        const ranks = getTableRankSet(cur.baiChu.bouts, cur.baiChu.pileOnCards);
        const defLen = cur.seats[cur.baiChu.defenderSeatIndex]?.cards.length ?? 0;
        if (defLen === 0 || !cur.seats[seatIndex].cards.some((c) => ranks.has(c.rank))) {
          return cur;
        }
        const askerName = cur.seats[seatIndex].name;
        const defName = cur.seats[cur.baiChu.defenderSeatIndex].name;
        onFx('baichu', 'HỎI TẤN ĐỒNG ĐỘI', `${askerName} hỏi ${defName}: "Tôi muốn tấn bạn!"`);
        return {
          ...cur,
          baiChu: {
            ...cur.baiChu,
            allyFeedStage: 'asking',
          },
        };
      });
    },
    [onFx]
  );

  const respondAllyFeed = useCallback(
    (accept: boolean) => {
      cardSfx.playCardTap(accept);
      setState((cur) => {
        if (
          !cur ||
          cur.baiChu.phase !== 'playing' ||
          cur.baiChu.finishReveal ||
          cur.pendingRoundHold ||
          cur.baiChu.defenderSeatIndex === null ||
          cur.baiChu.allyFeedSeatIndex == null ||
          cur.baiChu.allyFeedStage !== 'asking'
        ) {
          return cur;
        }
        const defName = cur.seats[cur.baiChu.defenderSeatIndex].name;
        const allyName = cur.seats[cur.baiChu.allyFeedSeatIndex].name;
        if (!accept) {
          onFx('baichu', 'TỪ CHỐI', `${defName} từ chối tấn đồng đội · Kết thúc đợt`);
          return resolveAfterDefenseOrTake(
            { ...cur, baiChu: { ...cur.baiChu, allyFeedSeatIndex: null, allyFeedStage: null } },
            false
          );
        }
        onFx('baichu', 'ĐỒNG Ý!', `${defName} cho phép ${allyName} tấn xả bài!`);
        return {
          ...cur,
          baiChu: {
            ...cur.baiChu,
            allyFeedStage: 'approved',
          },
        };
      });
    },
    [onFx, resolveAfterDefenseOrTake]
  );

  const takeCards = useCallback(() => {
    setState((cur) => {
      if (!cur || cur.baiChu.phase !== 'playing' || cur.baiChu.finishReveal || cur.pendingRoundHold || cur.baiChu.bouts.length === 0) return cur;
      if (!cur.baiChu.bouts.some((b) => !b.defense)) return cur;
      onFx('baichu', 'ÔM BÀI!', 'Gửi thêm bài cùng cấp · Bấm Xong khi hoàn tất');
      const next: SoloBaiChuInternal = {
        ...cur,
        baiChu: {
          ...cur.baiChu,
          phase: 'taking',
          allyFeedSeatIndex: null,
          allyFeedStage: null,
          pileOnDone: [],
          takingEndsAt: null,
        },
      };
      const ranks = getTableRankSet(next.baiChu.bouts, next.baiChu.pileOnCards);
      const others = next.baiChu.activeSeatIndices.filter(
        (i) => i !== next.baiChu.defenderSeatIndex && !next.baiChu.finishOrder.includes(i) && next.seats[i].cards.length > 0
      );
      const autoDone = others.filter(
        (i) =>
          next.seats[i].cards.length === 0 ||
          (next.seats[i].isBot && !next.seats[i].cards.some((c) => ranks.has(c.rank)))
      );
      if (autoDone.length === others.length) {
        return {
          ...next,
          pendingRoundHold: { action: 'resolve-take', endsAt: Date.now() + 1200 },
        };
      }
      next.baiChu.pileOnDone = autoDone;
      return next;
    });
  }, [onFx]);

  const pileOnCards = useCallback(
    (seatIndex: number, cardIds: string[]) => {
      const uniqueIds = Array.from(new Set(cardIds));
      if (uniqueIds.length === 0) return;
      cardSfx.playCardPlay(Math.min(4, uniqueIds.length));
      setState((cur) => {
        if (!cur || cur.baiChu.phase !== 'taking' || cur.baiChu.finishReveal || cur.pendingRoundHold) return cur;
        const seat = cur.seats[seatIndex];
        const cards = uniqueIds
          .map((id) => seat.cards.find((c) => c.id === id))
          .filter((c): c is Card => Boolean(c));
        if (cards.length !== uniqueIds.length) return cur;
        if (!canPileOnBaiChuCards(cards, cur.baiChu.bouts, cur.baiChu.pileOnCards).valid) return cur;

        const idSet = new Set(uniqueIds);
        const nextSeatCards = seat.cards.filter((c) => !idSet.has(c.id));
        const seats = cur.seats.map((s, i) => (i === seatIndex ? { ...s, cards: nextSeatCards } : s));
        const didFinishNow =
          cur.nocDeck.length === 0 && nextSeatCards.length === 0 && !cur.baiChu.finishOrder.includes(seatIndex);
        const nextFinishOrder = didFinishNow ? [...cur.baiChu.finishOrder, seatIndex] : cur.baiChu.finishOrder;
        const nextPileOn = [
          ...cur.baiChu.pileOnCards,
          ...cards.map((card) => ({ card, fromSeatIndex: seatIndex })),
        ];
        const next: SoloBaiChuInternal = {
          ...cur,
          seats,
          baiChu: { ...cur.baiChu, pileOnCards: nextPileOn, finishOrder: nextFinishOrder },
        };
        const ranks = getTableRankSet(next.baiChu.bouts, nextPileOn);
        const others = next.baiChu.activeSeatIndices.filter(
          (i) => i !== next.baiChu.defenderSeatIndex && !nextFinishOrder.includes(i) && seats[i].cards.length > 0
        );
        const done = new Set(next.baiChu.pileOnDone);
        for (const i of others) {
          if (
            seats[i].cards.length === 0 ||
            (seats[i].isBot && !seats[i].cards.some((c) => ranks.has(c.rank)))
          ) {
            done.add(i);
          }
        }
        if (didFinishNow) {
          const allDone = others.every((i) => done.has(i));
          const first = nextFinishOrder[0];
          const firstTeam = getTeamId(first);
          const firstMate = getTeammateSeat(first);
          const opps = [0, 1, 2, 3].filter((i) => getTeamId(i) !== firstTeam);
          const endsOrPrompts =
            next.baiChu.isOneVsOne ||
            nextFinishOrder.includes(firstMate) ||
            opps.every((o) => nextFinishOrder.includes(o)) ||
            (nextFinishOrder.length === 1 && !next.teammateDecisionAsked);
          return {
            ...next,
            pendingFinishRevealAction: allDone || endsOrPrompts ? 'resolve-take' : 'resume-taking',
            baiChu: {
              ...next.baiChu,
              pileOnDone: Array.from(done),
              finishReveal: {
                seatIndex,
                rank: nextFinishOrder.indexOf(seatIndex) + 1,
                cards,
                endsAt: Date.now() + 5000,
              },
            },
          };
        }
        if (others.every((i) => done.has(i))) {
          return {
            ...next,
            pendingRoundHold: { action: 'resolve-take', endsAt: Date.now() + 1600 },
            baiChu: { ...next.baiChu, pileOnDone: Array.from(done) },
          };
        }
        next.baiChu.pileOnDone = Array.from(done);
        return next;
      });
    },
    []
  );

  const donePile = useCallback(
    (seatIndex: number) => {
      setState((cur) => {
        if (!cur || cur.baiChu.phase !== 'taking' || cur.baiChu.finishReveal || cur.pendingRoundHold) return cur;
        const done = Array.from(new Set([...cur.baiChu.pileOnDone, seatIndex]));
        const others = cur.baiChu.activeSeatIndices.filter(
          (i) => i !== cur.baiChu.defenderSeatIndex && !cur.baiChu.finishOrder.includes(i) && cur.seats[i].cards.length > 0
        );
        if (others.every((i) => done.includes(i))) {
          return resolveAfterDefenseOrTake(cur, true);
        }
        return { ...cur, baiChu: { ...cur.baiChu, pileOnDone: done } };
      });
    },
    [resolveAfterDefenseOrTake]
  );

  const teammateChoice = useCallback(
    (choice: 'continue' | 'surrender') => {
      setState((cur) => {
        if (!cur || cur.baiChu.phase !== 'teammate-decision') return cur;
        if (choice === 'surrender') {
          onFx('win', 'HÒA VÁN!', 'Đồng đội chọn đầu hàng · Hòa');
          return {
            ...cur,
            lastFirstSeat: cur.baiChu.finishOrder[0] ?? 0,
            winner: { name: 'Hai Đội Hòa Nhau', reason: 'Đồng đội của người về nhất đã đầu hàng', isBottomWin: false },
            baiChu: { ...cur.baiChu, phase: 'ended', teammateDecisionSeatIndex: null, resultType: 'draw' },
          };
        }
        return {
          ...cur,
          baiChu: { ...cur.baiChu, phase: 'playing', teammateDecisionSeatIndex: null },
        };
      });
    },
    [onFx]
  );

  // Bot & Inspect automation effect
  useEffect(() => {
    if (!active || !state) return;
    const bc = state.baiChu;

    if (bc.finishReveal) {
      const msLeft = Math.max(0, bc.finishReveal.endsAt - Date.now());
      timerRef.current = window.setTimeout(() => {
        setState((cur) => {
          if (!cur || !cur.baiChu.finishReveal) return cur;
          const action = cur.pendingFinishRevealAction ?? 'resolve-defend';
          const cleared: SoloBaiChuInternal = {
            ...cur,
            pendingFinishRevealAction: null,
            baiChu: { ...cur.baiChu, finishReveal: null },
          };
          if (action === 'resume-taking') {
            return cleared;
          }
          if (action === 'resolve-take') {
            return resolveAfterDefenseOrTake(cleared, true);
          }
          if (action === 'continue-attack') {
            const cBc = cleared.baiChu;
            if (cBc.finishOrder.length > 0) {
              const first = cBc.finishOrder[0];
              if (cBc.isOneVsOne) {
                const bottomWon = first === 0;
                onFx('win', bottomWon ? 'BẠN THẮNG 1vs1!' : 'BOT THẮNG!', `${cleared.seats[first].name} hết bài trước`);
                return {
                  ...cleared,
                  lastFirstSeat: first,
                  winner: {
                    name: cleared.seats[first].name,
                    reason: `${cleared.seats[first].name} chiến thắng tuyệt đối 1vs1!`,
                    isBottomWin: bottomWon,
                  },
                  baiChu: {
                    ...cBc,
                    phase: 'ended',
                    bouts: [],
                    pileOnCards: [],
                    resultType: bottomWon ? 'team0' : 'team1',
                  },
                };
              }
              const firstTeam = getTeamId(first);
              const firstMate = getTeammateSeat(first);
              const opps = [0, 1, 2, 3].filter((i) => getTeamId(i) !== firstTeam);
              if (cBc.finishOrder.includes(firstMate)) {
                onFx('win', firstTeam === 0 ? 'ĐỘI BẠN THẮNG!' : 'ĐỘI ĐỐI THỦ THẮNG!', 'Cả 2 người cùng về đích');
                return {
                  ...cleared,
                  lastFirstSeat: first,
                  winner: {
                    name: firstTeam === 0 ? 'Đội Bạn (A–D)' : 'Đội Đối Thủ (B–C)',
                    reason: `${cleared.seats[first].name} về nhất · Đội chiến thắng!`,
                    isBottomWin: firstTeam === 0,
                  },
                  baiChu: {
                    ...cBc,
                    phase: 'ended',
                    bouts: [],
                    pileOnCards: [],
                    resultType: firstTeam === 0 ? 'team0' : 'team1',
                  },
                };
              }
              if (opps.every((o) => cBc.finishOrder.includes(o))) {
                onFx('win', 'HÒA VÁN!', 'Đồng đội về cuối · Kết quả hòa');
                return {
                  ...cleared,
                  lastFirstSeat: first,
                  winner: { name: 'Hai Đội Hòa Nhau', reason: 'Người về nhất có đồng đội về cuối', isBottomWin: false },
                  baiChu: {
                    ...cBc,
                    phase: 'ended',
                    bouts: [],
                    pileOnCards: [],
                    resultType: 'draw',
                  },
                };
              }
              if (cBc.finishOrder.length === 1 && !cleared.teammateDecisionAsked) {
                return {
                  ...cleared,
                  teammateDecisionAsked: true,
                  baiChu: {
                    ...cBc,
                    phase: 'teammate-decision',
                    teammateDecisionSeatIndex: firstMate,
                  },
                };
              }
            }
            return cleared;
          }
          return resolveAfterDefenseOrTake(cleared, false);
        });
      }, msLeft);
      return;
    }

    if (state.pendingRoundHold) {
      const msLeft = Math.max(0, state.pendingRoundHold.endsAt - Date.now());
      timerRef.current = window.setTimeout(() => {
        setState((cur) => {
          if (!cur || !cur.pendingRoundHold) return cur;
          const action = cur.pendingRoundHold.action;
          const cleared: SoloBaiChuInternal = { ...cur, pendingRoundHold: null };
          return resolveAfterDefenseOrTake(cleared, action === 'resolve-take');
        });
      }, msLeft);
      return;
    }

    if (bc.phase === 'inspect-hand') {
      const msLeft = bc.inspectEndsAt ? Math.max(0, bc.inspectEndsAt - Date.now()) : 10000;
      timerRef.current = window.setTimeout(() => {
        readyDraw();
      }, msLeft);
      return;
    }

    if (bc.phase === 'draw-order') {
      if (bc.drawTurnSeatIndex === null && bc.leaderSeatIndex !== null) {
        timerRef.current = window.setTimeout(() => {
          setState((cur) =>
            cur && cur.baiChu.phase === 'draw-order' && cur.baiChu.leaderSeatIndex !== null
              ? revealTrumpInState(cur, cur.baiChu.leaderSeatIndex, false)
              : cur
          );
        }, 5000);
        return;
      }
      if (bc.drawTurnSeatIndex !== null && state.seats[bc.drawTurnSeatIndex]?.isBot) {
        const idx = bc.drawTurnSeatIndex;
        timerRef.current = window.setTimeout(() => {
          pickDraw(idx, Math.floor(Math.random() * bc.drawRemaining) + 1);
        }, 1450);
      }
      return;
    }

    const buildSoloBotCtx = (seatIndex: number): BaiChuBotContext => ({
      hand: state.seats[seatIndex]?.cards ?? [],
      trumpSuit: bc.trumpSuit!,
      bouts: bc.bouts,
      pileOnCards: bc.pileOnCards,
      nocCount: state.nocDeck.length,
      discardedCards: state.discardedCards,
      isOneVsOne: bc.isOneVsOne,
      isFourPlayerTeam:
        !bc.isOneVsOne &&
        bc.activeSeatIndices.filter((i) => !bc.finishOrder.includes(i)).length === 4,
      mySeatIndex: seatIndex,
      attackerSeatIndex: bc.attackerSeatIndex,
      defenderSeatIndex: bc.defenderSeatIndex,
      seatCardCounts: state.seats.map((s) => s.cards.length),
      finishOrder: bc.finishOrder,
    });

    if (bc.phase === 'choose-direction' && bc.leaderSeatIndex !== null && state.seats[bc.leaderSeatIndex]?.isBot) {
      const leadIdx = bc.leaderSeatIndex;
      timerRef.current = window.setTimeout(() => {
        const decision = decideBotBaiChuLeadAction(
          state.seats[leadIdx].cards,
          bc.trumpSuit ?? 'hearts',
          Boolean(bc.canCedeToTeammate),
          0,
          0
        );
        if (decision.action === 'cede') cedeToTeammate();
        else chooseDirection(decision.direction);
      }, 1350);
      return;
    }

    if (bc.phase === 'teammate-decision' && bc.teammateDecisionSeatIndex !== null && state.seats[bc.teammateDecisionSeatIndex]?.isBot) {
      timerRef.current = window.setTimeout(() => teammateChoice('continue'), 1500);
      return;
    }

    if (bc.phase === 'taking' && bc.trumpSuit && bc.defenderSeatIndex !== null) {
      const botIdx = bc.activeSeatIndices.find(
        (i) =>
          i !== bc.defenderSeatIndex &&
          !bc.finishOrder.includes(i) &&
          !bc.pileOnDone.includes(i) &&
          state.seats[i].isBot &&
          state.seats[i].cards.length > 0
      );
      if (botIdx !== undefined) {
        timerRef.current = window.setTimeout(() => {
          const wave = decideBotBaiChuPileOnWave(buildSoloBotCtx(botIdx));
          if (wave.length > 0) pileOnCards(botIdx, wave.map((c) => c.id));
          else donePile(botIdx);
        }, 1250);
      }
      return;
    }

    if (bc.phase === 'playing' && bc.trumpSuit && bc.defenderSeatIndex !== null) {
      const refillWait = state.botDelayUntil ? Math.max(0, state.botDelayUntil - Date.now()) : 0;
      const undefended = bc.bouts.find((b) => !b.defense);
      if (undefended) {
        const defIdx = bc.defenderSeatIndex;
        if (!state.seats[defIdx].isBot) return;
        timerRef.current = window.setTimeout(() => {
          const move = decideBotBaiChuDefense(buildSoloBotCtx(defIdx));
          if (move.action === 'defend' && move.pairs.length > 0) {
            defendCards(move.pairs);
          } else {
            takeCards();
          }
        }, 1350 + refillWait);
        return;
      }

      if (!bc.isOneVsOne && bc.allyFeedSeatIndex != null) {
        const feedIdx = bc.allyFeedSeatIndex;
        const feedSeat = state.seats[feedIdx];
        const defIdx = bc.defenderSeatIndex!;
        const defSeat = state.seats[defIdx];

        if (bc.allyFeedStage === 'asking' && defSeat?.isBot) {
          timerRef.current = window.setTimeout(() => {
            respondAllyFeed(decideBotBaiChuAllyRespond(buildSoloBotCtx(defIdx), feedIdx));
          }, 1350 + refillWait);
          return;
        }

        if (bc.allyFeedStage === 'can-ask' && feedSeat?.isBot) {
          timerRef.current = window.setTimeout(() => {
            if (decideBotBaiChuAllyAsk(buildSoloBotCtx(feedIdx))) askAllyFeed(feedIdx);
            else doneAttack(feedIdx);
          }, 1400 + refillWait);
          return;
        }

        if (bc.allyFeedStage === 'approved' && feedSeat?.isBot) {
          timerRef.current = window.setTimeout(() => {
            const chosen = decideBotBaiChuAllyAttack(
              buildSoloBotCtx(feedIdx),
              Math.min(defSeat?.cards.length ?? 0, 4)
            );
            if (chosen.length > 0) attackCards(feedIdx, chosen.map((c) => c.id));
            else doneAttack(feedIdx);
          }, 1350 + refillWait);
          return;
        }
        return;
      }

      const activeAttackers = getBaiChuActiveAttackers({
        isOneVsOne: bc.isOneVsOne,
        activeSeatIndices: bc.activeSeatIndices,
        finishOrder: bc.finishOrder,
        attackerSeatIndex: bc.attackerSeatIndex,
        defenderSeatIndex: bc.defenderSeatIndex,
        direction: bc.direction,
        getCardCount: (i) => state.seats[i]?.cards.length ?? 0,
      });
      const teamPhase =
        !bc.isOneVsOne &&
        bc.activeSeatIndices.filter((i) => !bc.finishOrder.includes(i)).length === 4;
      const coAttackOpen = teamPhase && bc.teamCoAttackOpen === true;
      const allowedAttackers =
        bc.bouts.length === 0
          ? bc.attackerSeatIndex !== null && activeAttackers.includes(bc.attackerSeatIndex)
            ? [bc.attackerSeatIndex]
            : []
          : !teamPhase || coAttackOpen
            ? activeAttackers
            : (() => {
                const nextSeq = activeAttackers.find((idx) => !bc.attackersDone.includes(idx));
                return nextSeq !== undefined ? [nextSeq] : [];
              })();
      const pendingAttackers =
        bc.bouts.length === 0
          ? allowedAttackers
          : allowedAttackers.filter((idx) => !bc.attackersDone.includes(idx));
      const botAtt = pendingAttackers.find((idx) => state.seats[idx]?.isBot);
      if (botAtt !== undefined) {
        const hasPendingHuman = pendingAttackers.some((idx) => !state.seats[idx]?.isBot);
        const defLen = state.seats[bc.defenderSeatIndex!]?.cards.length ?? 0;
        const maxWave = Math.min(defLen, 4);
        const previewWave =
          maxWave > 0 ? decideBotBaiChuAttackWave(buildSoloBotCtx(botAtt), maxWave) : [];
        const willDoneAttack =
          previewWave.length === 0 &&
          !(bc.bouts.length === 0 && maxWave > 0 && pickBotBaiChuAttack(state.seats[botAtt].cards, bc.bouts, bc.pileOnCards, bc.trumpSuit!));
        const baseDelay =
          bc.bouts.length > 0 && hasPendingHuman
            ? 1850
            : willDoneAttack && bc.bouts.length > 0
              ? 1250
              : 1150;
        const attackDelay = baseDelay + refillWait;

        timerRef.current = window.setTimeout(() => {
          const curDefLen = state.seats[bc.defenderSeatIndex!]?.cards.length ?? 0;
          const curMaxWave = Math.min(curDefLen, 4);
          const wave =
            curMaxWave > 0 ? decideBotBaiChuAttackWave(buildSoloBotCtx(botAtt), curMaxWave) : [];
          if (wave.length > 0) {
            attackCards(botAtt, wave.map((c) => c.id));
            return;
          }
          if (bc.bouts.length === 0 && curMaxWave > 0) {
            const fallback = pickBotBaiChuAttack(state.seats[botAtt].cards, bc.bouts, bc.pileOnCards, bc.trumpSuit!);
            if (fallback) {
              attackCards(botAtt, [fallback.id]);
              return;
            }
          }
          doneAttack(botAtt);
        }, attackDelay);
      }
    }
  }, [
    active,
    state,
    readyDraw,
    revealTrumpInState,
    pickDraw,
    chooseDirection,
    cedeToTeammate,
    teammateChoice,
    pileOnCards,
    donePile,
    defendCards,
    takeCards,
    attackCards,
    doneAttack,
    askAllyFeed,
    respondAllyFeed,
    resolveAfterDefenseOrTake,
  ]);

  return {
    state,
    startRound,
    readyDraw,
    pickDraw,
    chooseDirection,
    cedeToTeammate,
    attackCards,
    setCoAttackEnabled,
    passAttackToTeammate,
    defendCard,
    defendCards,
    doneAttack,
    askAllyFeed,
    respondAllyFeed,
    takeCards,
    pileOnCards,
    donePile,
    teammateChoice,
  };
}
