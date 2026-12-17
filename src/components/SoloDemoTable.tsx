import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowUpDown,
  Award,
  Check,
  Eye,
  Hand,
  Lightbulb,
  Mic,
  Play,
  Shield,
  SkipForward,
  Sparkles,
  Swords,
  X,
} from 'lucide-react';
import type { Card, FxBurst, GameMode, SeatId, SeatState, TableTheme } from '../types/card';
import {
  createDeck,
  shuffleDeck,
  sortPhomBasic,
  sortSam,
  sortTlmn,
  sortTlmnByGroup,
} from '../engine/deck';
import {
  calcPhomPoints,
  canBeatSam,
  canBeatTlmn,
  canEatPhomCard,
  detectPhomSets,
  evaluateSamCombo,
  evaluateTlmnCombo,
  pickBotMove,
  pickBotPhomDiscard,
} from '../engine/rules';
import {
  buildDefensePairMaps,
  canAttackBaiChuCards,
  canDefendBaiChu,
  canPileOnBaiChuCards,
  getBaiChuActiveAttackers,
  getPlayableBaiChuCardIds,
  getTableRankSet,
  pickBotBaiChuAttackWave,
  pickBotBaiChuPileOnWave,
  pruneDefensePairs,
  sortBaiChu,
  toggleDefensePairForCard,
  type DefensePair,
} from '../engine/baiChu';
import { findOptimalBaiChuDefensePairs } from '../engine/baiChuBotAI';
import { useSoloBaiChu } from '../engine/useSoloBaiChu';
import { cardSfx } from '../audio/cardSfx';
import { useCardDrawReveal } from '../hooks/useCardDrawReveal';
import {
  BaiChuAttackFxOverlay,
  getBaiChuSeatCombatRole,
  isBaiChuSeatActingNow,
} from './BaiChuAttackFxOverlay';
import {
  BaiChuCenter,
  BaiChuCornerStatus,
  BaiChuNocCorner,
} from './BaiChuCenter';
import { DrawRevealOverlay } from './DrawRevealOverlay';
import { FxCanvas } from './FxCanvas';
import {
  BaiChuAutoFinishBanner,
  BaiChuTacticalDock,
  readBaiChuAutoFinishPref,
  readBaiChuMinimalHudPref,
  readBaiChuShowHintsPref,
  writeBaiChuAutoFinishPref,
  writeBaiChuMinimalHudPref,
  writeBaiChuShowHintsPref,
} from './BaiChuTacticalControls';
import { useBaiChuAutoFinish } from '../hooks/useBaiChuAutoFinish';
import { MobileLandscapeGuard } from './MobileLandscapeGuard';
import {
  COMBAT_ROLE_META,
  CombatRoleIcon,
  OpponentSeat,
  getCombatPillClass,
} from './OpponentSeat';
import { PlayerHand } from './PlayerHand';
import { PlayingCard } from './PlayingCard';
import { TableCenter } from './TableCenter';
import { TopBar } from './TopBar';

interface SoloDemoTableProps {
  theme: TableTheme;
  fourColor: boolean;
  sfxMuted: boolean;
  onChangeTheme: (theme: TableTheme) => void;
  onToggleFourColor: () => void;
  onToggleSfx: () => void;
  onExitSolo: () => void;
}

const NEXT_SEAT: Record<SeatId, SeatId> = {
  bottom: 'right',
  right: 'top',
  top: 'left',
  left: 'bottom',
};

const BASE_SEATS: Omit<
  SeatState,
  'cards' | 'passed' | 'declaredSam' | 'melds' | 'discards' | 'eatenIds' | 'isSpeaking'
>[] = [
  { id: 'bottom', name: 'Bạn (Offline)', initials: 'BẠN', accent: 'linear-gradient(135deg, #d97706, #92400e)', score: 0 },
  { id: 'right', name: 'Bot Minh Anh', initials: 'MA', accent: 'linear-gradient(135deg, #0ea5e9, #0369a1)', score: 0 },
  { id: 'top', name: 'Bot Hoàng Long', initials: 'HL', accent: 'linear-gradient(135deg, #8b5cf6, #5b21b6)', score: 0 },
  { id: 'left', name: 'Bot Bảo Ngọc', initials: 'BN', accent: 'linear-gradient(135deg, #ec4899, #9d174d)', score: 0 },
];

function sortHandForMode(cards: Card[], mode: GameMode, groupSort: boolean): Card[] {
  if (mode === 'tlmn') return groupSort ? sortTlmnByGroup(cards) : sortTlmn(cards);
  if (mode === 'sam') return sortSam(cards);
  if (mode === 'baichu') return cards;
  const { melds, deadwood } = detectPhomSets(cards);
  return [...melds.flat(), ...sortPhomBasic(deadwood)];
}

export function SoloDemoTable({
  theme,
  fourColor,
  sfxMuted,
  onChangeTheme,
  onToggleFourColor,
  onToggleSfx,
  onExitSolo,
}: SoloDemoTableProps) {
  const [mode, setMode] = useState<GameMode>('tlmn');
  const [micEnabled, setMicEnabled] = useState(true);
  const [groupSort, setGroupSort] = useState(false);
  const [portraitDismissed, setPortraitDismissed] = useState(false);

  const [roundKey, setRoundKey] = useState(1);
  const [dealing, setDealing] = useState(true);
  const [seats, setSeats] = useState<Record<SeatId, SeatState>>(() => buildInitialSeats('tlmn'));
  const [turn, setTurn] = useState<SeatId>('bottom');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const [currentTrick, setCurrentTrick] = useState<Card[]>([]);
  const [previousTrick, setPreviousTrick] = useState<Card[]>([]);
  const [lastPlaySeat, setLastPlaySeat] = useState<SeatId | null>(null);
  const [samPromptOpen, setSamPromptOpen] = useState(false);

  const [nocDeck, setNocDeck] = useState<Card[]>([]);
  const [phomPhase, setPhomPhase] = useState<'draw' | 'discard' | 'bot' | 'ended'>('draw');
  const [selectedBoutId, setSelectedBoutId] = useState<string | null>(null);
  const [defensePairs, setDefensePairs] = useState<DefensePair[]>([]);
  const [soloBaiChuVariant, setSoloBaiChuVariant] = useState<'2v2' | '1v1'>('2v2');

  const [fxEvent, setFxEvent] = useState<FxBurst | null>(null);
  const [shakeSeq, setShakeSeq] = useState(0);
  const [winnerInfo, setWinnerInfo] = useState<{ seatId: SeatId; name: string; reason: string } | null>(null);
  const [endedModalDismissed, setEndedModalDismissed] = useState(false);
  const [customOrderIds, setCustomOrderIds] = useState<string[] | null>(null);
  const [autoFinishEmpty, setAutoFinishEmpty] = useState<boolean>(() => readBaiChuAutoFinishPref());
  const [showCardHints, setShowCardHints] = useState<boolean>(() => readBaiChuShowHintsPref());
  const [minimalHud, setMinimalHud] = useState<boolean>(() => readBaiChuMinimalHudPref());

  const timersRef = useRef<number[]>([]);
  const fxIdRef = useRef(1);

  const clearAllTimers = useCallback(() => {
    for (const t of timersRef.current) window.clearTimeout(t);
    timersRef.current = [];
  }, []);

  const triggerFx = useCallback((type: FxBurst['type'], title: string, subtitle?: string) => {
    const id = fxIdRef.current++;
    setFxEvent({ id, type, title, subtitle });
    if (type === 'slam' || type === 'sam') {
      cardSfx.playPowerSlam();
      setShakeSeq((s) => s + 1);
    } else if (type === 'win') {
      cardSfx.playVictoryFanfare();
      setShakeSeq((s) => s + 1);
    } else {
      cardSfx.playCardPlay(3);
    }
    const t = window.setTimeout(() => {
      setFxEvent((cur) => (cur?.id === id ? null : cur));
    }, 1150);
    timersRef.current.push(t);
  }, []);

  function buildInitialSeats(targetMode: GameMode): Record<SeatId, SeatState> {
    const deck = shuffleDeck(createDeck());
    const count = targetMode === 'tlmn' ? 13 : targetMode === 'sam' ? 10 : 9;
    const record = {} as Record<SeatId, SeatState>;
    let cursor = 0;

    BASE_SEATS.forEach((base) => {
      const take = targetMode === 'phom' && base.id === 'bottom' ? 10 : count;
      const dealt = deck.slice(cursor, cursor + take);
      cursor += take;
      record[base.id] = {
        ...base,
        cards: base.id === 'bottom' ? sortHandForMode(dealt, targetMode, false) : dealt,
        passed: false,
        declaredSam: false,
        melds: [],
        discards: [],
        eatenIds: [],
        isSpeaking: false,
      };
    });
    return record;
  }

  const soloBaiChu = useSoloBaiChu(mode === 'baichu', soloBaiChuVariant, triggerFx);
  const startBaiChuRound = soloBaiChu.startRound;
  const modeRef = useRef(mode);
  modeRef.current = mode;

  const startRound = useCallback(
    (targetMode: GameMode) => {
      clearAllTimers();
      setSelectedIds(new Set());
      setSelectedBoutId(null);
      setCustomOrderIds(null);
      if (targetMode === 'baichu') {
        const wasBaiChu = modeRef.current === 'baichu';
        setMode('baichu');
        setWinnerInfo(null);
        setFxEvent(null);
        setRoundKey((k) => k + 1);
        setDealing(true);
        for (let i = 0; i < 8; i++) {
          const dt = window.setTimeout(() => cardSfx.playDealTick(i), i * 215);
          timersRef.current.push(dt);
        }
        const endDeal = window.setTimeout(() => setDealing(false), 2450);
        timersRef.current.push(endDeal);
        if (wasBaiChu) {
          startBaiChuRound(true);
        }
        return;
      }
      const deck = shuffleDeck(createDeck());
      const count = targetMode === 'tlmn' ? 13 : targetMode === 'sam' ? 10 : 9;
      const nextSeats = {} as Record<SeatId, SeatState>;
      let cursor = 0;

      BASE_SEATS.forEach((base) => {
        const take = targetMode === 'phom' && base.id === 'bottom' ? 10 : count;
        const dealt = deck.slice(cursor, cursor + take);
        cursor += take;
        nextSeats[base.id] = {
          ...base,
          cards: base.id === 'bottom' ? sortHandForMode(dealt, targetMode, false) : dealt,
          passed: false,
          declaredSam: false,
          melds: [],
          discards: [],
          eatenIds: [],
          isSpeaking: false,
        };
      });

      const remaining = targetMode === 'phom' ? deck.slice(cursor) : [];
      setMode(targetMode);
      setSeats(nextSeats);
      setNocDeck(remaining);
      setCurrentTrick([]);
      setPreviousTrick([]);
      setLastPlaySeat(null);
      setSelectedIds(new Set());
      setWinnerInfo(null);
      setFxEvent(null);
      setTurn('bottom');
      setPhomPhase(targetMode === 'phom' ? 'discard' : 'draw');
      setSamPromptOpen(targetMode === 'sam');
      setRoundKey((k) => k + 1);
      setDealing(true);

      for (let i = 0; i < 8; i++) {
        const dt = window.setTimeout(() => cardSfx.playDealTick(i), i * 215);
        timersRef.current.push(dt);
      }
      const endDeal = window.setTimeout(() => setDealing(false), 2450);
      timersRef.current.push(endDeal);
    },
    [clearAllTimers, startBaiChuRound]
  );

  useEffect(() => {
    startRound('tlmn');
    return () => clearAllTimers();
    // Only deal initial round on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const bcState = mode === 'baichu' ? soloBaiChu.state : null;
  const bc = bcState?.baiChu ?? null;
  const seatCardCounts = useMemo(
    () => (bcState ? bcState.seats.map((s) => s.cards.length) : [0, 0, 0, 0]),
    [bcState]
  );
  const rawBottomCards =
    mode === 'baichu' && bcState ? bcState.seats[0].cards : seats.bottom.cards;
  const activeBottomCards = useMemo(() => {
    if (!customOrderIds) return rawBottomCards;
    const byId = new Map(rawBottomCards.map((c) => [c.id, c]));
    const ordered = customOrderIds
      .map((id) => byId.get(id))
      .filter((c): c is NonNullable<typeof c> => Boolean(c));
    const seen = new Set(ordered.map((c) => c.id));
    const extras = rawBottomCards.filter((c) => !seen.has(c.id));
    return [...ordered, ...extras];
  }, [rawBottomCards, customOrderIds]);

  const bottomSeat = seats.bottom;
  const selectedCards = useMemo(
    () => activeBottomCards.filter((c) => selectedIds.has(c.id)),
    [activeBottomCards, selectedIds]
  );

  const isBcTeamPhase = bc !== null && !bc.isOneVsOne && bc.finishOrder.length === 0;
  const bcActiveAttackers = useMemo(
    () =>
      bc && bcState
        ? getBaiChuActiveAttackers({
            isOneVsOne: bc.isOneVsOne,
            activeSeatIndices: bc.activeSeatIndices,
            finishOrder: bc.finishOrder,
            attackerSeatIndex: bc.attackerSeatIndex,
            defenderSeatIndex: bc.defenderSeatIndex,
            direction: bc.direction,
            getCardCount: (idx) => bcState.seats[idx]?.cards.length ?? 0,
          })
        : [],
    [bc, bcState]
  );
  const undefendedCount = bc ? bc.bouts.filter((b) => !b.defense).length : 0;
  const bcDefenderCardCount =
    bc && bcState && bc.defenderSeatIndex !== null ? bcState.seats[bc.defenderSeatIndex].cards.length : 0;
  const attackSlotsLeft =
    bc && bc.bouts.length > 0 ? Math.max(0, bcDefenderCardCount - undefendedCount) : bcDefenderCardCount;
  const isSequentialAttackerTurn =
    !isBcTeamPhase ||
    bc?.teamCoAttackOpen !== false ||
    !bc ||
    bc.bouts.length === 0 ||
    bcActiveAttackers.find((idx) => !bc.attackersDone.includes(idx)) === 0;
  const canThrowSimultaneous =
    bc !== null &&
    !bc.finishReveal &&
    bc.phase === 'playing' &&
    bc.allyFeedSeatIndex == null &&
    bc.bouts.length > 0 &&
    undefendedCount > 0 &&
    Boolean(bc.teamCoAttackOpen) &&
    attackSlotsLeft > 0 &&
    bcActiveAttackers.includes(0);
  const isBcAttackerTeam =
    bc !== null &&
    bc.phase === 'playing' &&
    bcActiveAttackers.includes(0);
  const isBcMyActiveAttack =
    bc !== null &&
    !bc.finishReveal &&
    bc.phase === 'playing' &&
    bc.allyFeedSeatIndex == null &&
    !bc.finishOrder.includes(0) &&
    ((bc.bouts.length === 0 && bc.attackerSeatIndex === 0) ||
      (bc.bouts.length > 0 &&
        bcActiveAttackers.includes(0) &&
        ((undefendedCount === 0 && isSequentialAttackerTurn) || canThrowSimultaneous)));
  const isBcMyCoAttackDone = Boolean(
    isBcMyActiveAttack && bc && bc.bouts.length > 0 && undefendedCount === 0 && bc.attackersDone.includes(0)
  );
  const isBcMyAllyCanAsk =
    bc !== null &&
    !bc.finishReveal &&
    bc.phase === 'playing' &&
    isBcTeamPhase &&
    bc.allyFeedSeatIndex === 0 &&
    bc.allyFeedStage === 'can-ask' &&
    undefendedCount === 0;
  const isBcMyAllyAsking =
    bc !== null &&
    !bc.finishReveal &&
    bc.phase === 'playing' &&
    isBcTeamPhase &&
    bc.allyFeedSeatIndex === 0 &&
    bc.allyFeedStage === 'asking' &&
    undefendedCount === 0;
  const isBcMyAllyApproved =
    bc !== null &&
    !bc.finishReveal &&
    bc.phase === 'playing' &&
    isBcTeamPhase &&
    bc.allyFeedSeatIndex === 0 &&
    bc.allyFeedStage === 'approved' &&
    undefendedCount === 0;

  const canBcAttackerAddMore = useMemo(() => {
    if (!isBcMyActiveAttack || !bc || bc.bouts.length === 0 || attackSlotsLeft <= 0) return false;
    const ranks = getTableRankSet(bc.bouts, bc.pileOnCards);
    return activeBottomCards.some((c) => ranks.has(c.rank));
  }, [isBcMyActiveAttack, bc, attackSlotsLeft, activeBottomCards]);

  const canBcAllyFeedMatch = useMemo(() => {
    if (!isBcMyAllyCanAsk || !bc || bcDefenderCardCount <= 0) return false;
    const ranks = getTableRankSet(bc.bouts, bc.pileOnCards);
    return activeBottomCards.some((c) => ranks.has(c.rank));
  }, [isBcMyAllyCanAsk, bc, bcDefenderCardCount, activeBottomCards]);

  const drawRevealEnabled =
    winnerInfo === null &&
    !dealing &&
    ((mode === 'baichu' && bc?.phase === 'playing' && bc.lastTakerSeatIndex !== 0) ||
      mode === 'phom');

  const {
    visibleCards: visibleBottomCards,
    activeReveal,
    freshGlowIds,
    skipReveal,
  } = useCardDrawReveal({
    cards: activeBottomCards,
    roundKey,
    enabled: drawRevealEnabled,
    trumpSuit: bc?.trumpSuit ?? null,
  });
  const isBcDefender = bc !== null && !bc.finishReveal && bc.phase === 'playing' && bc.defenderSeatIndex === 0;
  const undefendedBouts = useMemo(() => (bc ? bc.bouts.filter((b) => !b.defense) : []), [bc]);

  const bcCanDefendAll = useMemo(() => {
    if (
      mode !== 'baichu' ||
      !bc ||
      !bc.trumpSuit ||
      !isBcDefender ||
      undefendedBouts.length === 0
    ) {
      return true;
    }
    const suit = bc.trumpSuit;
    if (
      undefendedBouts.some((b) => !activeBottomCards.some((c) => canDefendBaiChu(b.attack, c, suit)))
    ) {
      return false;
    }
    if (undefendedBouts.length > 6) {
      return true;
    }
    return findOptimalBaiChuDefensePairs(
      activeBottomCards,
      undefendedBouts,
      suit,
      getTableRankSet(bc.bouts, bc.pileOnCards),
      bcState?.nocDeck.length ?? 0,
      bcState?.discardedCards ?? []
    ).canDefendAll;
  }, [mode, bc, isBcDefender, undefendedBouts, activeBottomCards, bcState?.nocDeck.length, bcState?.discardedCards]);

  const isBcTakingParticipant =
    bc !== null &&
    !bc.finishReveal &&
    bc.phase === 'taking' &&
    bc.defenderSeatIndex !== 0 &&
    !bc.finishOrder.includes(0) &&
    !bc.pileOnDone.includes(0) &&
    activeBottomCards.length > 0;

  const canBcPileOnMatch = useMemo(() => {
    if (!isBcTakingParticipant || !bc) return false;
    const ranks = getTableRankSet(bc.bouts, bc.pileOnCards);
    return activeBottomCards.some((c) => ranks.has(c.rank));
  }, [isBcTakingParticipant, bc, activeBottomCards]);

  const autoFinishSpec = useMemo(() => {
    if (winnerInfo || bcState?.winner || mode !== 'baichu' || !bc || bc.finishReveal) {
      return null;
    }
    if (
      bc.phase === 'playing' &&
      isBcDefender &&
      undefendedBouts.length > 0 &&
      defensePairs.length === 0 &&
      !bcCanDefendAll
    ) {
      return {
        key: `solo-def-take:${roundKey}:${bc.attackerSeatIndex}:${bc.defenderSeatIndex}:${bc.bouts[0]?.id ?? ''}:${undefendedBouts.length}`,
        action: 'take' as const,
        kind: 'take' as const,
      };
    }
    if (
      bc.phase === 'playing' &&
      undefendedCount === 0 &&
      isBcMyActiveAttack &&
      bc.bouts.length > 0 &&
      !isBcMyCoAttackDone &&
      !canBcAttackerAddMore
    ) {
      return {
        key: `solo-atk:${roundKey}:${bc.bouts.length}:${bc.attackerSeatIndex}`,
        action: 'done-attack' as const,
        kind: 'done' as const,
      };
    }
    if (bc.phase === 'playing' && undefendedCount === 0 && isBcMyAllyCanAsk && !canBcAllyFeedMatch) {
      return {
        key: `solo-ally:${roundKey}:${bc.bouts.length}`,
        action: 'done-attack' as const,
        kind: 'done' as const,
      };
    }
    if (bc.phase === 'taking' && isBcTakingParticipant && !canBcPileOnMatch) {
      return {
        key: `solo-take:${roundKey}:${bc.bouts.length}:${bc.defenderSeatIndex}`,
        action: 'done-pile' as const,
        kind: 'done' as const,
      };
    }
    return null;
  }, [
    winnerInfo,
    bcState?.winner,
    mode,
    bc,
    isBcDefender,
    undefendedBouts,
    defensePairs.length,
    bcCanDefendAll,
    undefendedCount,
    isBcMyActiveAttack,
    roundKey,
    isBcMyCoAttackDone,
    canBcAttackerAddMore,
    isBcMyAllyCanAsk,
    canBcAllyFeedMatch,
    isBcTakingParticipant,
    canBcPileOnMatch,
  ]);

  const autoFinish = useBaiChuAutoFinish({
    enabled: autoFinishEmpty,
    phaseKey: autoFinishSpec?.key ?? null,
    onTrigger: () => {
      if (!autoFinishSpec) return;
      if (autoFinishSpec.action === 'take') soloBaiChu.takeCards();
      else if (autoFinishSpec.action === 'done-pile') soloBaiChu.donePile(0);
      else soloBaiChu.doneAttack(0);
    },
  });

  useEffect(() => {
    if (mode !== 'baichu' || !isBcDefender || undefendedBouts.length === 0) {
      setDefensePairs([]);
      return;
    }
    setDefensePairs((prev) => pruneDefensePairs(prev, undefendedBouts, activeBottomCards));
  }, [mode, isBcDefender, undefendedBouts, activeBottomCards]);

  const { boutPairMap, cardPairMap, pairedBoutIds } = useMemo(
    () => buildDefensePairMaps(defensePairs),
    [defensePairs]
  );

  const activeTargetBout = useMemo(() => {
    if (!isBcDefender || undefendedBouts.length === 0) return null;
    return (
      (selectedBoutId && !pairedBoutIds.has(selectedBoutId)
        ? undefendedBouts.find((b) => b.id === selectedBoutId)
        : undefined) ??
      undefendedBouts.find((b) => !pairedBoutIds.has(b.id)) ??
      null
    );
  }, [isBcDefender, undefendedBouts, selectedBoutId, pairedBoutIds]);

  const handleSelectBout = (boutId: string) => {
    if (!isBcDefender) return;
    if (pairedBoutIds.has(boutId)) {
      setDefensePairs((prev) => prev.filter((p) => p.boutId !== boutId));
    }
    setSelectedBoutId(boutId);
    cardSfx.playCardTap(true);
  };

  const phomAnalysis = useMemo(() => {
    if (mode !== 'phom') return null;
    return detectPhomSets(bottomSeat.cards);
  }, [mode, bottomSeat.cards]);

  const canEatLeft = useMemo(() => {
    if (mode !== 'phom' || phomPhase !== 'draw') return false;
    const leftDiscards = seats.left.discards;
    if (leftDiscards.length === 0) return false;
    return canEatPhomCard(bottomSeat.cards, leftDiscards[leftDiscards.length - 1]);
  }, [mode, phomPhase, seats.left.discards, bottomSeat.cards]);

  const comboHint = useMemo(() => {
    if (winnerInfo || bcState?.winner) return null;
    if (mode === 'baichu' && bc) {
      if (bc.phase === 'inspect-hand' || bc.phase === 'draw-order' || bc.phase === 'choose-direction' || bc.phase === 'teammate-decision') {
        return null;
      }
      if (bc.finishReveal) {
        return { text: 'Đang hiển thị lá bài cuối trên bàn (5 giây)...', valid: true };
      }
      if (bc.phase === 'taking') {
        if (bc.defenderSeatIndex === 0) return { text: 'Bạn đang ôm bài · Chờ đồng đội & đối thủ gửi xong...', valid: null };
        if (selectedCards.length >= 1) {
          const check = canPileOnBaiChuCards(selectedCards, bc.bouts, bc.pileOnCards);
          return {
            text: check.valid
              ? `Hợp lệ · Bấm Gửi ôm${selectedCards.length > 1 ? ` (${selectedCards.length} lá)` : ''}!`
              : check.reason ?? 'Phải chọn lá cùng cấp trên bàn',
            valid: check.valid,
          };
        }
        return { text: 'Chọn 1 hoặc nhiều lá cùng cấp để Gửi ôm, hoặc bấm Xong', valid: null };
      }
      if (isBcDefender) {
        if (bc.allyFeedSeatIndex != null && bc.allyFeedStage === 'asking' && bcState) {
          const askerName = bcState.seats[bc.allyFeedSeatIndex]?.name ?? 'Đồng đội';
          return {
            text: `${askerName} đang hỏi muốn tấn bạn để xả bài — chọn Đồng ý hoặc Từ chối ở giữa bàn`,
            valid: null,
          };
        }
        if (undefendedBouts.length === 0) return { text: 'Bạn đã đỡ hết! Đang chờ phe tấn...', valid: true };
        if (defensePairs.length === 0) {
          return {
            text:
              undefendedBouts.length > 1
                ? `Bị tấn ${undefendedBouts.length} lá! Chọn lá trên sân rồi chọn bài đỡ cùng màu (hoặc Ôm bài)`
                : 'Chọn 1 lá đỡ hoặc bấm Ôm bài',
            valid: null,
          };
        }
        return {
          text:
            defensePairs.length === undefendedBouts.length
              ? `Đã ghép đủ ${defensePairs.length}/${undefendedBouts.length} cặp màu · Bấm Đỡ bài!`
              : `Đã ghép ${defensePairs.length}/${undefendedBouts.length} cặp · Chọn tiếp hoặc bấm Đỡ bài (${defensePairs.length})`,
          valid: true,
        };
      }
      if (isBcMyAllyCanAsk) {
        return {
          text: canBcAllyFeedMatch
            ? 'Đồng đội đã đỡ hết! Bấm «Hỏi tấn đồng đội» nếu muốn xả bài (mở lại lượt đối thủ), hoặc bấm «Kết thúc đợt»'
            : 'Không có lá trùng cấp để tấn đồng đội — bấm «Kết thúc đợt» (hệ thống luôn hỏi để giữ kín bài)',
          valid: null,
        };
      }
      if (isBcMyAllyAsking) {
        return {
          text: 'Đang chờ đồng đội trả lời Đồng ý hoặc Từ chối...',
          valid: null,
        };
      }
      if (isBcMyAllyApproved) {
        if (selectedCards.length >= 1) {
          const check = canAttackBaiChuCards(
            selectedCards,
            bc.bouts,
            bc.pileOnCards,
            bcDefenderCardCount
          );
          return {
            text: check.valid
              ? `Tấn đồng đội ${selectedCards.length} lá (Mở lại lượt đối thủ nếu đỡ xong!)`
              : check.reason ?? 'Bài tấn chưa hợp lệ',
            valid: check.valid,
          };
        }
        return {
          text: 'Đồng đội đã đồng ý! Chọn lá trùng cấp để Tấn đồng đội, hoặc đổi ý bấm «Thôi · Kết thúc đợt»',
          valid: null,
        };
      }
      if (isBcMyActiveAttack) {
        if (selectedCards.length >= 1) {
          const check = canAttackBaiChuCards(
            selectedCards,
            bc.bouts,
            bc.pileOnCards,
            attackSlotsLeft
          );
          return {
            text: check.valid
              ? `Hợp lệ · Tấn công ${selectedCards.length} lá!`
              : check.reason ?? 'Bài tấn công chưa hợp lệ',
            valid: check.valid,
          };
        }
        if (bc.bouts.length > 0 && !canBcAttackerAddMore) {
          return {
            text: isBcMyCoAttackDone
              ? 'Đã xong lượt · Chờ đồng đội'
              : 'Không còn lá trùng · Bấm Xong lượt',
            valid: null,
          };
        }
        return {
          text:
            bc.bouts.length === 0
              ? `Mở đợt (tối đa ${attackSlotsLeft} lá)`
              : isBcMyCoAttackDone
                ? 'Đã xong lượt · Chờ đồng đội'
                : canThrowSimultaneous
                  ? `Ném bồi cùng lúc (còn ${attackSlotsLeft} chỗ)`
                  : bc.teamCoAttackOpen === false
                    ? `Theo thứ tự (tối đa ${attackSlotsLeft} lá)`
                    : `Cùng tấn (tối đa ${attackSlotsLeft} lá)`,
          valid: null,
        };
      }
      if (isBcAttackerTeam) {
        if (bc.bouts.some((b) => !b.defense)) return { text: 'Đợi đối thủ đỡ hoặc ôm...', valid: null };
        return {
          text: bc.teamCoAttackOpen === false ? 'Theo thứ tự · Đợi đồng đội' : 'Đợi lượt tấn mở đợt...',
          valid: null,
        };
      }
      return { text: 'Đợi lượt tấn công / phòng thủ...', valid: null };
    }
    if (mode === 'phom') {
      if (!phomAnalysis) return null;
      const pts = calcPhomPoints(phomAnalysis.deadwood);
      const meldCount = phomAnalysis.melds.length;
      const stepHint =
        phomPhase === 'draw'
          ? 'Chọn Nọc để bốc hoặc Ăn bài'
          : phomPhase === 'discard'
            ? 'Chọn 1 lá rác để đánh'
            : 'Chờ lượt máy...';
      return {
        text: `${meldCount} Phỏm · ${pts} điểm lẻ · ${stepHint}`,
        valid: meldCount > 0 ? true : null,
      };
    }

    if (selectedCards.length === 0) return null;
    const prev = currentTrick.length > 0 && lastPlaySeat !== 'bottom' ? currentTrick : null;
    const res = mode === 'tlmn' ? canBeatTlmn(selectedCards, prev) : canBeatSam(selectedCards, prev);
    if (!res.combo) return { text: 'Bộ bài chưa hợp lệ', valid: false };
    if (!res.valid) return { text: `${res.combo.label} · Chưa thắng được bài trên bàn`, valid: false };
    return { text: res.isChop ? `${res.combo.label} · CHẶT ĐƯỢC!` : `${res.combo.label} · Hợp lệ`, valid: true };
  }, [mode, winnerInfo, bcState, bc, isBcDefender, isBcMyActiveAttack, isBcMyCoAttackDone, isBcMyAllyCanAsk, canBcAllyFeedMatch, isBcMyAllyAsking, isBcMyAllyApproved, canBcAttackerAddMore, isBcAttackerTeam, bcDefenderCardCount, attackSlotsLeft, canThrowSimultaneous, undefendedBouts.length, defensePairs.length, phomAnalysis, phomPhase, selectedCards, currentTrick, lastPlaySeat]);

  const baiChuPlayableIds = useMemo(() => {
    if (mode !== 'baichu' || !bc || bc.finishReveal) return null;
    return getPlayableBaiChuCardIds({
      hand: activeBottomCards,
      trumpSuit: bc.trumpSuit,
      bouts: bc.bouts,
      pileOnCards: bc.pileOnCards,
      isAttacking: (isBcMyActiveAttack && !isBcMyCoAttackDone) || isBcMyAllyApproved,
      isDefending: isBcDefender,
      isTakingSender: isBcTakingParticipant,
      defenderCardCount: attackSlotsLeft,
      targetBoutId: activeTargetBout?.id ?? null,
      pairedBoutIds,
      pairedCardIds: new Set(defensePairs.map((p) => p.cardId)),
    });
  }, [
    mode,
    bc,
    activeBottomCards,
    isBcMyActiveAttack,
    isBcMyCoAttackDone,
    isBcMyAllyApproved,
    isBcDefender,
    isBcTakingParticipant,
    attackSlotsLeft,
    activeTargetBout?.id,
    pairedBoutIds,
    defensePairs,
  ]);

  const canPlaySelected = useMemo(() => {
    if (mode === 'baichu' && bc) {
      if (isBcDefender) {
        return bc.phase === 'playing' && defensePairs.length > 0;
      }
      if (selectedCards.length === 0) return false;
      if (bc.phase === 'taking' && isBcTakingParticipant) {
        return canPileOnBaiChuCards(selectedCards, bc.bouts, bc.pileOnCards).valid;
      }
      if (bc.phase !== 'playing') return false;
      if (isBcMyActiveAttack || isBcMyAllyApproved) {
        return canAttackBaiChuCards(selectedCards, bc.bouts, bc.pileOnCards, attackSlotsLeft).valid;
      }
      return false;
    }
    if (winnerInfo || turn !== 'bottom') return false;
    if (mode === 'phom') return phomPhase === 'discard' && selectedCards.length === 1;
    if (selectedCards.length === 0) return false;
    const prev = currentTrick.length > 0 && lastPlaySeat !== 'bottom' ? currentTrick : null;
    return mode === 'tlmn' ? canBeatTlmn(selectedCards, prev).valid : canBeatSam(selectedCards, prev).valid;
  }, [mode, bc, isBcTakingParticipant, isBcDefender, isBcMyActiveAttack, isBcMyAllyApproved, attackSlotsLeft, defensePairs.length, winnerInfo, turn, phomPhase, selectedCards, currentTrick, lastPlaySeat]);

  const advanceTlmnTurn = useCallback(
    (nextSeats: Record<SeatId, SeatState>, fromSeat: SeatId, trickCards: Card[], trickOwner: SeatId | null) => {
      let probe = NEXT_SEAT[fromSeat];
      for (let step = 0; step < 4; step++) {
        if (probe === trickOwner) {
          const resetSeats = { ...nextSeats };
          (Object.keys(resetSeats) as SeatId[]).forEach((id) => {
            resetSeats[id] = { ...resetSeats[id], passed: false };
          });
          setSeats(resetSeats);
          setPreviousTrick(trickCards);
          setCurrentTrick([]);
          setLastPlaySeat(null);
          setTurn(trickOwner);
          return;
        }
        if (!nextSeats[probe].passed && nextSeats[probe].cards.length > 0) {
          setTurn(probe);
          return;
        }
        probe = NEXT_SEAT[probe];
      }
      setTurn('bottom');
    },
    []
  );

  const executePlayCards = useCallback(
    (seatId: SeatId, cardsToPlay: Card[]) => {
      const prevTrick = currentTrick.length > 0 && lastPlaySeat !== seatId ? currentTrick : null;
      const evalRes = mode === 'tlmn' ? canBeatTlmn(cardsToPlay, prevTrick) : canBeatSam(cardsToPlay, prevTrick);
      if (!evalRes.valid || !evalRes.combo) return;

      const playedIds = new Set(cardsToPlay.map((c) => c.id));
      const nextSeats = { ...seats };
      const remaining = nextSeats[seatId].cards.filter((c) => !playedIds.has(c.id));
      nextSeats[seatId] = { ...nextSeats[seatId], cards: remaining, passed: false };

      setSeats(nextSeats);
      setPreviousTrick(currentTrick);
      setCurrentTrick(cardsToPlay);
      setLastPlaySeat(seatId);
      setSelectedIds(new Set());
      setSamPromptOpen(false);

      if (remaining.length === 0) {
        triggerFx('win', 'CHIẾN THẮNG!', `${nextSeats[seatId].name} đã hết bài`);
        setWinnerInfo({
          seatId,
          name: nextSeats[seatId].name,
          reason: mode === 'tlmn' ? 'Tới nhất Tiến Lên Miền Nam' : 'Về nhất Sâm Lốc',
        });
        return;
      }

      if (evalRes.isChop) {
        triggerFx('slam', 'CHẶT HEO!', `${nextSeats[seatId].name} tung ${evalRes.combo.label}`);
      } else if (evalRes.combo.type === 'quad' || evalRes.combo.type === 'doubleSeq3' || evalRes.combo.type === 'doubleSeq4') {
        triggerFx('slam', evalRes.combo.label.toUpperCase(), `${nextSeats[seatId].name} ra đòn mạnh`);
      } else {
        cardSfx.playCardPlay(cardsToPlay.length);
      }

      if (mode === 'sam' && remaining.length === 1) {
        triggerFx('sam', 'BÁO 1 LÁ!', `${nextSeats[seatId].name} chỉ còn 1 lá`);
      }

      advanceTlmnTurn(nextSeats, seatId, cardsToPlay, seatId);
    },
    [currentTrick, lastPlaySeat, mode, seats, triggerFx, advanceTlmnTurn]
  );

  const handlePassTurn = useCallback(
    (seatId: SeatId) => {
      if (currentTrick.length === 0 || lastPlaySeat === seatId) return;
      const nextSeats = { ...seats, [seatId]: { ...seats[seatId], passed: true } };
      setSeats(nextSeats);
      setSelectedIds(new Set());
      cardSfx.playCardTap(false);
      advanceTlmnTurn(nextSeats, seatId, currentTrick, lastPlaySeat);
    },
    [currentTrick, lastPlaySeat, seats, advanceTlmnTurn]
  );

  useEffect(() => {
    if (mode === 'phom' || mode === 'baichu' || dealing || winnerInfo || samPromptOpen || turn === 'bottom') return;
    const timer = window.setTimeout(() => {
      const seat = seats[turn];
      const prevTrick = currentTrick.length > 0 && lastPlaySeat !== turn ? currentTrick : null;
      const move = pickBotMove(seat.cards, prevTrick, mode);
      if (move) executePlayCards(turn, move);
      else handlePassTurn(turn);
    }, 1350);
    timersRef.current.push(timer);
    return () => window.clearTimeout(timer);
  }, [mode, dealing, winnerInfo, samPromptOpen, turn, seats, currentTrick, lastPlaySeat, executePlayCards, handlePassTurn]);

  const handleDrawNoc = useCallback(() => {
    if (mode !== 'phom' || phomPhase !== 'draw' || nocDeck.length === 0 || winnerInfo) return;
    cardSfx.unlock();
    const [drawn, ...rest] = nocDeck;
    cardSfx.playCardFlip();
    setNocDeck(rest);
    setSeats((prev) => ({
      ...prev,
      bottom: { ...prev.bottom, cards: sortHandForMode([...prev.bottom.cards, drawn], 'phom', false) },
    }));
    setPhomPhase('discard');
  }, [mode, phomPhase, nocDeck, winnerInfo]);

  const handleEatLeft = useCallback(() => {
    if (mode !== 'phom' || phomPhase !== 'draw' || !canEatLeft || winnerInfo) return;
    cardSfx.unlock();
    const eaten = seats.left.discards[seats.left.discards.length - 1];
    triggerFx('phom', 'ĂN BÀI!', `Bạn ăn bài ghép Phỏm`);
    setSeats((prev) => ({
      ...prev,
      left: { ...prev.left, discards: prev.left.discards.slice(0, -1) },
      bottom: {
        ...prev.bottom,
        cards: sortHandForMode([...prev.bottom.cards, eaten], 'phom', false),
        eatenIds: [...prev.bottom.eatenIds, eaten.id],
      },
    }));
    setPhomPhase('discard');
  }, [mode, phomPhase, canEatLeft, winnerInfo, seats.left.discards, triggerFx]);

  const handleDiscardPhom = useCallback(() => {
    if (mode !== 'phom' || phomPhase !== 'discard' || selectedCards.length !== 1 || winnerInfo) return;
    const card = selectedCards[0];
    cardSfx.playCardPlay(1);
    setSeats((prev) => ({
      ...prev,
      bottom: {
        ...prev.bottom,
        cards: prev.bottom.cards.filter((c) => c.id !== card.id),
        discards: [...prev.bottom.discards, card],
      },
    }));
    setSelectedIds(new Set());
    setPhomPhase('bot');
    setTurn('right');
  }, [mode, phomPhase, selectedCards, winnerInfo]);

  const handleLayDownPhom = useCallback(() => {
    if (mode !== 'phom' || !phomAnalysis || phomAnalysis.melds.length === 0 || winnerInfo) return;
    cardSfx.unlock();
    const meldIds = phomAnalysis.meldCardIds;
    const nextCards = seats.bottom.cards.filter((c) => !meldIds.has(c.id));
    setSeats((prev) => ({
      ...prev,
      bottom: { ...prev.bottom, cards: nextCards, melds: [...prev.bottom.melds, ...phomAnalysis.melds] },
    }));
    setSelectedIds(new Set());
    if (nextCards.length === 0) {
      triggerFx('win', 'Ù PHỎM!', 'Toàn bộ bài đã hạ Phỏm thành công');
      setPhomPhase('ended');
      setWinnerInfo({ seatId: 'bottom', name: seats.bottom.name, reason: 'Ù Phỏm — 0 điểm rác!' });
    } else {
      triggerFx('phom', 'HẠ PHỎM!', `Đã hạ ${phomAnalysis.melds.length} bộ Phỏm`);
    }
  }, [mode, phomAnalysis, winnerInfo, seats.bottom, triggerFx]);

  useEffect(() => {
    if (mode !== 'phom' || phomPhase !== 'bot' || dealing || winnerInfo || turn === 'bottom') return;
    const timer = window.setTimeout(() => {
      if (nocDeck.length === 0) {
        const ranked = (Object.values(seats) as SeatState[]).map((s) => ({
          s,
          pts: calcPhomPoints(detectPhomSets(s.cards).deadwood),
        }));
        ranked.sort((a, b) => a.pts - b.pts);
        const champ = ranked[0];
        triggerFx('win', 'HẾT NỌC!', `${champ.s.name} nhất với ${champ.pts} điểm`);
        setPhomPhase('ended');
        setWinnerInfo({ seatId: champ.s.id, name: champ.s.name, reason: `Hạ bài · ${champ.pts} điểm rác` });
        return;
      }

      const [drawn, ...restNoc] = nocDeck;
      const botCards = [...seats[turn].cards, drawn];
      const discard = pickBotPhomDiscard(botCards, seats[turn].eatenIds);
      const remaining = botCards.filter((c) => c.id !== discard.id);

      cardSfx.playCardPlay(1);
      setNocDeck(restNoc);
      setSeats((prev) => ({
        ...prev,
        [turn]: { ...prev[turn], cards: remaining, discards: [...prev[turn].discards, discard] },
      }));

      const next = NEXT_SEAT[turn];
      setTurn(next);
      if (next === 'bottom') setPhomPhase('draw');
    }, 1300);

    timersRef.current.push(timer);
    return () => window.clearTimeout(timer);
  }, [mode, phomPhase, dealing, winnerInfo, turn, nocDeck, seats, triggerFx]);

  const handleToggleCard = useCallback(
    (cardId: string) => {
      if (mode === 'baichu' && isBcDefender && bc?.trumpSuit) {
        const card = activeBottomCards.find((c) => c.id === cardId);
        if (!card) return;
        const res = toggleDefensePairForCard(
          defensePairs,
          card,
          activeTargetBout?.id ?? null,
          undefendedBouts,
          bc.trumpSuit
        );
        setDefensePairs(res.nextPairs);
        setSelectedBoutId(res.nextTargetBoutId);
        cardSfx.playCardTap(res.selected);
        if (res.error) triggerFx('baichu', 'CHƯA KHỚP!', res.error);
        return;
      }
      setSelectedIds((prev) => {
        const next = new Set(prev);
        const willSelect = !next.has(cardId);
        if (willSelect) next.add(cardId);
        else next.delete(cardId);
        cardSfx.playCardTap(willSelect);
        return next;
      });
    },
    [mode, isBcDefender, bc?.trumpSuit, activeBottomCards, defensePairs, activeTargetBout?.id, undefendedBouts, triggerFx]
  );

  const handleQuickPlayCard = useCallback(
    (cardId: string) => {
      if (winnerInfo) return;
      const card = activeBottomCards.find((c) => c.id === cardId);
      if (!card) return;
      if (mode === 'baichu' && bc && !bc.finishReveal) {
        if (isBcDefender && bc.trumpSuit) {
          if (defensePairs.some((p) => p.cardId === cardId)) {
            soloBaiChu.defendCards(defensePairs);
            setDefensePairs([]);
            setSelectedBoutId(null);
            return;
          }
          if (
            undefendedBouts.length === 1 &&
            canDefendBaiChu(undefendedBouts[0].attack, card, bc.trumpSuit)
          ) {
            soloBaiChu.defendCards([{ boutId: undefendedBouts[0].id, cardId }]);
            setDefensePairs([]);
            setSelectedBoutId(null);
          }
          return;
        }
        if (isBcTakingParticipant) {
          if (canPileOnBaiChuCards([card], bc.bouts, bc.pileOnCards).valid) {
            soloBaiChu.pileOnCards(0, [cardId]);
            setSelectedIds(new Set());
          }
          return;
        }
        if (isBcMyActiveAttack || isBcMyAllyApproved) {
          if (canAttackBaiChuCards([card], bc.bouts, bc.pileOnCards, attackSlotsLeft).valid) {
            soloBaiChu.attackCards(0, [cardId]);
            setSelectedIds(new Set());
          }
        }
        return;
      }
      if (turn !== 'bottom') return;
      if (mode === 'tlmn' || mode === 'sam') {
        const prev = currentTrick.length > 0 && lastPlaySeat !== 'bottom' ? currentTrick : null;
        const ok =
          mode === 'tlmn' ? canBeatTlmn([card], prev).valid : canBeatSam([card], prev).valid;
        if (ok) executePlayCards('bottom', [card]);
      }
    },
    [
      winnerInfo,
      activeBottomCards,
      mode,
      bc,
      isBcDefender,
      defensePairs,
      undefendedBouts,
      soloBaiChu,
      isBcTakingParticipant,
      isBcMyActiveAttack,
      isBcMyAllyApproved,
      bcDefenderCardCount,
      turn,
      currentTrick,
      lastPlaySeat,
      executePlayCards,
    ]
  );

  const handleSortHand = () => {
    cardSfx.unlock();
    cardSfx.playCardTap(true);
    if (mode === 'baichu') {
      const sorted = sortBaiChu(activeBottomCards, bc?.trumpSuit ?? null);
      setCustomOrderIds(sorted.map((c) => c.id));
      return;
    }
    const nextGroup = !groupSort;
    setGroupSort(nextGroup);
    setCustomOrderIds(null);
    setSeats((prev) => ({
      ...prev,
      bottom: { ...prev.bottom, cards: sortHandForMode(prev.bottom.cards, mode, nextGroup) },
    }));
  };

  const toggleSuggestedCards = (cardIdsToSuggest: string[]): boolean => {
    if (cardIdsToSuggest.length === 0) return false;
    const isSameSelection =
      selectedIds.size === cardIdsToSuggest.length &&
      cardIdsToSuggest.every((id) => selectedIds.has(id));
    if (isSameSelection) {
      setSelectedIds(new Set());
      cardSfx.playCardTap(false);
      return true;
    }
    setSelectedIds(new Set(cardIdsToSuggest));
    cardSfx.playCardTap(true);
    return true;
  };

  const handleHint = () => {
    cardSfx.unlock();
    if (mode === 'baichu' && bc && bc.trumpSuit) {
      if (isBcDefender && undefendedBouts.length > 0) {
        if (defensePairs.length > 0) {
          setDefensePairs([]);
          setSelectedBoutId(null);
          cardSfx.playCardTap(false);
          return;
        }
        const res = findOptimalBaiChuDefensePairs(
          activeBottomCards,
          undefendedBouts,
          bc.trumpSuit,
          getTableRankSet(bc.bouts, bc.pileOnCards),
          bcState?.nocDeck.length ?? 0,
          bcState?.discardedCards ?? []
        );
        if (res.pairs.length > 0) {
          setDefensePairs(res.pairs);
          setSelectedBoutId(null);
          cardSfx.playCardTap(true);
        }
        return;
      }
      let suggested: Card[] = [];
      if (bc.phase === 'taking' && isBcTakingParticipant) {
        suggested = pickBotBaiChuPileOnWave(
          activeBottomCards,
          bc.bouts,
          bc.pileOnCards,
          bc.trumpSuit,
          isBcTeamPhase && bc.defenderSeatIndex === 2
        );
      } else if (isBcMyActiveAttack || isBcMyAllyApproved) {
        suggested = pickBotBaiChuAttackWave(
          activeBottomCards,
          bc.bouts,
          bc.pileOnCards,
          bc.trumpSuit,
          attackSlotsLeft
        );
      }
      if (suggested.length > 0) {
        toggleSuggestedCards(suggested.map((c) => c.id));
      }
      return;
    }
    if (mode === 'phom') {
      const discard = pickBotPhomDiscard(bottomSeat.cards, bottomSeat.eatenIds);
      if (discard) {
        toggleSuggestedCards([discard.id]);
      }
      return;
    }
    if (mode !== 'tlmn' && mode !== 'sam') return;
    const prev = currentTrick.length > 0 && lastPlaySeat !== 'bottom' ? currentTrick : null;
    const suggestion = pickBotMove(bottomSeat.cards, prev, mode);
    if (suggestion) {
      toggleSuggestedCards(suggestion.map((c) => c.id));
    } else if (prev) {
      handlePassTurn('bottom');
    }
  };

  const handleBottomPlay = () => {
    cardSfx.unlock();
    if (mode === 'baichu' && bc) {
      if (!canPlaySelected) return;
      if (isBcDefender && defensePairs.length > 0) {
        soloBaiChu.defendCards(defensePairs);
        setDefensePairs([]);
        setSelectedBoutId(null);
        return;
      }
      const cardIds = selectedCards.map((c) => c.id);
      if (bc.phase === 'taking' && isBcTakingParticipant) soloBaiChu.pileOnCards(0, cardIds);
      else if (isBcMyActiveAttack || isBcMyAllyApproved) soloBaiChu.attackCards(0, cardIds);
      setSelectedIds(new Set());
      return;
    }
    if (mode === 'phom') handleDiscardPhom();
    else if (canPlaySelected) executePlayCards('bottom', selectedCards);
  };

  const handleDeclareSam = () => {
    cardSfx.unlock();
    setSamPromptOpen(false);
    setSeats((prev) => ({ ...prev, bottom: { ...prev.bottom, declaredSam: true } }));
    triggerFx('sam', 'BÁO SÂM!', 'Bạn xin làng giành quyền đánh trước');
    setTurn('bottom');
  };

  const isPlayerTurn = turn === 'bottom' && !winnerInfo;
  const canPass = mode !== 'phom' && isPlayerTurn && currentTrick.length > 0 && lastPlaySeat !== 'bottom';
  const bottomEvaluation = useMemo(() => {
    if (mode === 'tlmn') return evaluateTlmnCombo(selectedCards);
    if (mode === 'sam') return evaluateSamCombo(selectedCards);
    return null;
  }, [mode, selectedCards]);

  const soloWinner =
    winnerInfo ??
    (bcState?.winner
      ? {
          seatId: (bcState.winner.isBottomWin ? 'bottom' : 'right') as SeatId,
          name: bcState.winner.name,
          reason: bcState.winner.reason,
        }
      : null);

  useEffect(() => {
    if (!soloWinner) {
      setEndedModalDismissed(false);
    }
  }, [soloWinner, roundKey]);

  // Desktop keyboard shortcuts (S, G/H, Space/Enter, X/Q, F, B, Esc)
  const soloShortcutRef = useRef<((e: KeyboardEvent) => void) | null>(null);
  soloShortcutRef.current = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    if (soloWinner && !endedModalDismissed) {
      if (e.key === 'Escape') {
        e.preventDefault();
        setEndedModalDismissed(true);
      }
      return;
    }
    if (soloWinner) return;
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable)
    ) {
      return;
    }
    const key = e.key.toLowerCase();
    if (key === 'escape') {
      if (selectedIds.size > 0 || defensePairs.length > 0) {
        e.preventDefault();
        setSelectedIds(new Set());
        setDefensePairs([]);
        setSelectedBoutId(null);
      }
      return;
    }
    if (key === 's') {
      e.preventDefault();
      handleSortHand();
      return;
    }
    if (key === 'g' || key === 'h') {
      const hintEnabled =
        mode === 'baichu'
          ? isBcMyActiveAttack || isBcMyAllyApproved || isBcDefender || isBcTakingParticipant
          : isPlayerTurn;
      if (hintEnabled) {
        e.preventDefault();
        handleHint();
      }
      return;
    }
    if (key === 'b' && autoFinish.active) {
      e.preventDefault();
      autoFinish.holdBluff();
      return;
    }
    if (key === 'f' && mode === 'baichu' && isBcMyAllyCanAsk && canBcAllyFeedMatch) {
      e.preventDefault();
      soloBaiChu.askAllyFeed(0);
      return;
    }
    if (key === ' ' || key === 'enter') {
      if (target && target.tagName === 'BUTTON' && key === 'enter') return;
      if (canPlaySelected) {
        e.preventDefault();
        handleBottomPlay();
      } else if (mode === 'phom' && phomPhase === 'draw' && nocDeck.length > 0) {
        e.preventDefault();
        handleDrawNoc();
      }
      return;
    }
    if (key === 'x' || key === 'q') {
      if (mode === 'baichu' && bc) {
        if (isBcDefender && bc.bouts.some((b) => !b.defense)) {
          e.preventDefault();
          soloBaiChu.takeCards();
        } else if (
          isBcMyActiveAttack &&
          !isBcMyCoAttackDone &&
          bc.bouts.length > 0 &&
          undefendedCount === 0
        ) {
          e.preventDefault();
          soloBaiChu.doneAttack(0);
        } else if (isBcMyAllyCanAsk || isBcMyAllyApproved) {
          e.preventDefault();
          soloBaiChu.doneAttack(0);
        } else if (isBcTakingParticipant && !bc.pileOnDone.includes(0)) {
          e.preventDefault();
          soloBaiChu.donePile(0);
        }
      } else if (canPass) {
        e.preventDefault();
        handlePassTurn('bottom');
      }
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => soloShortcutRef.current?.(e);
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!soloWinner || endedModalDismissed) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setEndedModalDismissed(true);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [soloWinner, endedModalDismissed]);

  const toSeatDisplay = (s: SeatState) => ({
    name: s.name,
    initials: s.initials,
    accent: s.accent,
    score: s.score,
    cardCount: s.cards.length,
    revealedCards: soloWinner ? s.cards : undefined,
    passed: s.passed,
    declaredSam: s.declaredSam,
    isSpeaking: s.isSpeaking,
    isBot: s.id !== 'bottom',
  });

  const toBaiChuDisplay = (seatIdx: number, tone: 'ally' | 'enemy') => {
    const s = bcState?.seats[seatIdx];
    if (!s) return null;
    const rankPos = bc?.finishOrder.indexOf(seatIdx) ?? -1;
    return {
      name: s.name,
      initials: s.initials,
      accent: s.accent,
      score: s.score,
      cardCount: s.cards.length,
      revealedCards: soloWinner ? s.cards : undefined,
      passed: false,
      declaredSam: false,
      isSpeaking: false,
      isBot: s.isBot,
      teamBadge:
        rankPos !== -1
          ? { label: `Về #${rankPos + 1}`, tone: 'done' as const }
          : bc && !bc.isOneVsOne && bc.finishOrder.length > 0
            ? { label: 'Độc lập', tone: 'enemy' as const }
            : bc?.isOneVsOne
              ? { label: 'Đối thủ', tone: 'enemy' as const }
              : { label: tone === 'ally' ? 'Đồng đội' : 'Đối thủ', tone },
    };
  };

  return (
    <LayoutGroup>
      <div className={`app-shell theme-${theme} relative flex flex-col overflow-hidden bg-[#06090f]`}>
        <FxCanvas fxEvent={fxEvent} />
        <MobileLandscapeGuard
          dismissed={portraitDismissed}
          onDismiss={() => setPortraitDismissed(true)}
        />
        <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_50%_35%,rgba(229,190,103,0.08),transparent_65%)]" />

        <TopBar
          mode={mode}
          theme={theme}
          fourColor={fourColor}
          sfxMuted={sfxMuted}
          micEnabled={micEnabled}
          onSelectMode={(m) => {
            cardSfx.unlock();
            startRound(m);
          }}
          onRedeal={() => {
            cardSfx.unlock();
            startRound(mode);
          }}
          onToggleMic={() => {
            cardSfx.unlock();
            setMicEnabled((v) => !v);
          }}
          onToggleSfx={onToggleSfx}
          onChangeTheme={onChangeTheme}
          onToggleFourColor={onToggleFourColor}
          onTriggerFxPreview={(type, title, sub) => {
            cardSfx.unlock();
            triggerFx(type, title, sub);
          }}
        />

        <motion.main
          key={shakeSeq}
          animate={shakeSeq > 0 ? { x: [0, -4, 4, -2, 2, 0], y: [0, 3, -3, 1, 0] } : { x: 0, y: 0 }}
          transition={{ duration: 0.2 }}
          className="relative mx-auto my-1.5 flex min-h-0 w-[calc(100%-12px)] max-w-[1160px] flex-1 flex-col justify-between overflow-hidden rounded-[28px] sm:my-2.5 sm:w-[calc(100%-28px)] sm:rounded-[48px] short:my-1 mland:my-1 mland:w-[calc(100%-12px)] mland:rounded-[30px] table-rail-rim felt-table"
        >
          <div className="felt-weave pointer-events-none absolute inset-0" />
          <div className="table-inner-stitch pointer-events-none absolute inset-2.5 rounded-[20px] sm:inset-4 sm:rounded-[38px] short:inset-2 mland:inset-1.5 mland:rounded-[24px]" />

          {mode === 'baichu' && bc && (
            <>
              <BaiChuAttackFxOverlay
                baiChu={bc}
                viewerSeatIndex={0}
                seatCardCounts={seatCardCounts}
                seatNames={bcState?.seats.map((s) => s.name)}
              />
              {(bc.phase === 'playing' || bc.phase === 'taking') && (
                <>
                  <BaiChuTacticalDock
                    showCoAttack={isBcTeamPhase}
                    coAttackEnabled={bc.myCoAttackEnabled ?? true}
                    onToggleCoAttack={() =>
                      soloBaiChu.setCoAttackEnabled(!(bc.myCoAttackEnabled ?? true))
                    }
                    autoFinishEnabled={autoFinishEmpty}
                    onToggleAutoFinish={() => {
                      const next = !autoFinishEmpty;
                      setAutoFinishEmpty(next);
                      writeBaiChuAutoFinishPref(next);
                    }}
                    showHints={showCardHints}
                    onToggleShowHints={() => {
                      const next = !showCardHints;
                      setShowCardHints(next);
                      writeBaiChuShowHintsPref(next);
                    }}
                    minimalHud={minimalHud}
                    onToggleMinimalHud={() => {
                      const next = !minimalHud;
                      setMinimalHud(next);
                      writeBaiChuMinimalHudPref(next);
                    }}
                  />
                  <div className="pointer-events-none absolute left-2.5 top-11 z-20 sm:left-3 sm:top-11 mland:left-2.5 mland:top-[70px]">
                    <BaiChuCornerStatus
                      baiChu={bc}
                      mySeatIndex={0}
                      seatNames={bcState?.seats.map((s) => s.name) ?? []}
                      seatCardCounts={seatCardCounts}
                      minimalHud={minimalHud}
                    />
                  </div>
                </>
              )}
              {/* Top-Left Quadrant Center: Bai Chu Nọc Stack & Trump */}
              <div className="pointer-events-none absolute left-[25%] top-[28%] z-10 -translate-x-1/2 -translate-y-1/2 short:top-[29%] mland:left-[28%] mland:top-[30%]">
                <BaiChuNocCorner
                  baiChu={bc}
                  nocCount={bcState?.nocDeck.length ?? 0}
                  fourColor={fourColor}
                  minimalHud={minimalHud}
                />
              </div>

              <div className="absolute right-2.5 top-2.5 z-20 flex items-center gap-1 rounded-full border border-white/15 bg-black/55 p-0.5 text-[10px] backdrop-blur-md sm:right-3.5 sm:top-3 mland:right-2.5 mland:top-10 mland:text-[9px]">
                {(['2v2', '1v1'] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => {
                      setSoloBaiChuVariant(v);
                      setSelectedIds(new Set());
                      setSelectedBoutId(null);
                      setCustomOrderIds(null);
                      setRoundKey((k) => k + 1);
                      setDealing(true);
                      for (let i = 0; i < 8; i++) {
                        const dt = window.setTimeout(() => cardSfx.playDealTick(i), i * 215);
                        timersRef.current.push(dt);
                      }
                      timersRef.current.push(window.setTimeout(() => setDealing(false), 2450));
                    }}
                    className={`rounded-full px-2 py-0.5 font-extrabold transition ${
                      soloBaiChuVariant === v
                        ? 'bg-gradient-to-r from-[#f4d47c] to-[#c48f29] text-stone-950'
                        : 'text-stone-300 hover:text-white'
                    }`}
                  >
                    {v === '2v2' ? '2 vs 2' : '1 vs 1'}
                  </button>
                ))}
              </div>
            </>
          )}

          <div className="relative z-10 flex w-full shrink-0 justify-center pt-2 sm:pt-3 short:pt-0.5 mland:pt-0.5">
            <OpponentSeat
              seat={
                mode === 'baichu'
                  ? toBaiChuDisplay(2, bc?.isOneVsOne ? 'enemy' : 'ally')
                  : toSeatDisplay(seats.top)
              }
              isTurn={
                mode === 'baichu'
                  ? isBaiChuSeatActingNow(bc, 2, seatCardCounts)
                  : turn === 'top' && !winnerInfo
              }
              mode={mode}
              micEnabled={micEnabled}
              layoutPosition="top"
              combatRole={mode === 'baichu' ? getBaiChuSeatCombatRole(bc, 2, seatCardCounts) : null}
              hasUndefendedThreat={Boolean(bc && bc.phase === 'playing' && bc.bouts.some((b) => !b.defense))}
            />
          </div>

          <div className="relative z-10 flex min-h-0 flex-1 items-center justify-between px-1.5 sm:px-5">
            <div className="shrink-0">
              {!(mode === 'baichu' && bc?.isOneVsOne) && (
                <OpponentSeat
                  seat={mode === 'baichu' ? toBaiChuDisplay(3, 'enemy') : toSeatDisplay(seats.left)}
                  isTurn={
                    mode === 'baichu'
                      ? isBaiChuSeatActingNow(bc, 3, seatCardCounts)
                      : turn === 'left' && !winnerInfo
                  }
                  mode={mode}
                  micEnabled={micEnabled}
                  layoutPosition="left"
                  combatRole={mode === 'baichu' ? getBaiChuSeatCombatRole(bc, 3, seatCardCounts) : null}
                  hasUndefendedThreat={Boolean(bc && bc.phase === 'playing' && bc.bouts.some((b) => !b.defense))}
                />
              )}
            </div>

            <div className="flex h-full min-h-0 min-w-0 flex-1 items-center justify-center px-1 sm:px-4">
              {mode === 'baichu' && bcState ? (
                <BaiChuCenter
                  baiChu={bcState.baiChu}
                  mySeatIndex={0}
                  viewerSeatIndex={0}
                  nocCount={bcState.nocDeck.length}
                  roundKey={roundKey}
                  fourColor={fourColor}
                  seatNames={bcState.seats.map((s) => s.name)}
                  seatCardCounts={seatCardCounts}
                  selectedBoutId={activeTargetBout?.id ?? null}
                  boutPairMap={isBcDefender ? boutPairMap : undefined}
                  fxEvent={fxEvent}
                  minimalHud={minimalHud}
                  onSelectBout={handleSelectBout}
                  onReadyDraw={() => soloBaiChu.readyDraw()}
                  onPickDraw={(num) => soloBaiChu.pickDraw(0, num)}
                  onChooseDirection={(dir) => soloBaiChu.chooseDirection(dir)}
                  onCedeToTeammate={() => soloBaiChu.cedeToTeammate()}
                  onTeammateChoice={(choice) => soloBaiChu.teammateChoice(choice)}
                  onAllyRespond={(accept) => soloBaiChu.respondAllyFeed(accept)}
                />
              ) : (
                <TableCenter
                  mode={mode}
                  roundKey={roundKey}
                  fourColor={fourColor}
                  currentTrick={currentTrick}
                  previousTrick={previousTrick}
                  lastPlayerName={lastPlaySeat ? seats[lastPlaySeat].name : null}
                  nocCount={nocDeck.length}
                  phomPhase={phomPhase}
                  phomDiscards={{
                    top: seats.top.discards,
                    left: seats.left.discards,
                    right: seats.right.discards,
                    bottom: seats.bottom.discards,
                    bottomMelds: seats.bottom.melds,
                  }}
                  canEatLeft={canEatLeft}
                  onDrawNoc={handleDrawNoc}
                  onEatLeft={handleEatLeft}
                  fxEvent={fxEvent}
                />
              )}
            </div>

            <div className="shrink-0">
              {!(mode === 'baichu' && bc?.isOneVsOne) && (
                <OpponentSeat
                  seat={mode === 'baichu' ? toBaiChuDisplay(1, 'enemy') : toSeatDisplay(seats.right)}
                  isTurn={
                    mode === 'baichu'
                      ? isBaiChuSeatActingNow(bc, 1, seatCardCounts)
                      : turn === 'right' && !winnerInfo
                  }
                  mode={mode}
                  micEnabled={micEnabled}
                  layoutPosition="right"
                  combatRole={mode === 'baichu' ? getBaiChuSeatCombatRole(bc, 1, seatCardCounts) : null}
                  hasUndefendedThreat={Boolean(bc && bc.phase === 'playing' && bc.bouts.some((b) => !b.defense))}
                />
              )}
            </div>
          </div>

          <AnimatePresence>
            {samPromptOpen && mode === 'sam' && !winnerInfo && (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 8 }}
                className="relative z-20 mx-auto mb-1 flex items-center gap-2 rounded-full border border-amber-300/60 bg-[#180d0c]/90 px-3 py-1.5 shadow-xl backdrop-blur-md"
              >
                <span className="text-[11px] font-semibold text-amber-100 sm:text-xs">
                  Bài đẹp? Xin làng trước!
                </span>
                <button
                  type="button"
                  onClick={handleDeclareSam}
                  className="interactive-btn rounded-full bg-gradient-to-r from-rose-500 to-amber-500 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-white shadow"
                >
                  Báo Sâm!
                </button>
                <button
                  type="button"
                  onClick={() => setSamPromptOpen(false)}
                  className="interactive-btn rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-stone-200"
                >
                  Không
                </button>
              </motion.div>
            )}
          </AnimatePresence>

          <DrawRevealOverlay
            activeReveal={activeReveal}
            fourColor={fourColor}
            onSkip={skipReveal}
          />

          <div className="relative z-20 flex shrink-0 flex-col items-center pb-1.5 sm:pb-3 short:pb-1 mland:pb-0.5">
            {activeBottomCards.length > 0 && (
              <>
                <BaiChuAutoFinishBanner
                  autoFinish={autoFinish}
                  kind={autoFinishSpec?.kind ?? 'done'}
                  minimalHud={minimalHud}
                />
                <PlayerHand
                  cards={visibleBottomCards}
                  selectedIds={selectedIds}
                  cardPairMap={mode === 'baichu' && isBcDefender ? cardPairMap : undefined}
                  disableScrub={mode === 'baichu' && isBcDefender}
                  meldCardIds={phomAnalysis?.meldCardIds}
                  mode={mode}
                  trumpSuit={bc?.trumpSuit ?? null}
                  fourColor={fourColor}
                  roundKey={roundKey}
                  dealing={dealing}
                  freshCardIds={freshGlowIds}
                  lastActionType={bc?.lastActionType ?? null}
                  canFlickPlay={canPlaySelected}
                  comboHint={
                    autoFinish.active || autoFinish.held
                      ? null
                      : minimalHud
                        ? comboHint?.valid === false
                          ? comboHint
                          : null
                        : comboHint
                  }
                  playableCardIds={showCardHints ? baiChuPlayableIds : null}
                  onQuickPlayCard={handleQuickPlayCard}
                  onToggleCard={handleToggleCard}
                  onSetSelection={setSelectedIds}
                  onReorderCards={(ids) => setCustomOrderIds(ids)}
                  onFlickPlay={handleBottomPlay}
                />
              </>
            )}
          </div>
        </motion.main>

        <footer className="relative z-30 mx-auto flex w-full max-w-[960px] items-center justify-between gap-2 px-2.5 pb-2 pt-0.5 sm:px-5 sm:pb-3 short:pb-1.5 short:pt-0 mland:px-3 mland:pb-1 mland:pt-0">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onExitSolo}
              aria-label="Chơi Online 4 Người"
              className="interactive-btn flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-full border border-amber-300/35 bg-black/55 px-3 py-2 text-xs font-bold text-amber-200 backdrop-blur-md mland:min-h-[34px] mland:px-2.5 mland:py-1 mland:text-[11px]"
            >
              <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
              <span className="mland:hidden">Chơi Online 4 Người</span>
              <span className="hidden mland:inline">Online 4P</span>
            </button>
            {(() => {
              const bottomRole =
                mode === 'baichu' && !soloWinner
                  ? getBaiChuSeatCombatRole(bc, 0, seatCardCounts)
                  : null;
              if (!bottomRole) return null;
              const roleMeta = COMBAT_ROLE_META[bottomRole];
              return (
                <span
                  className={`hidden items-center gap-1 whitespace-nowrap rounded-full border px-2 py-1 text-[10px] font-extrabold sm:flex mland:flex mland:px-1.5 mland:py-0.5 mland:text-[9px] ${getCombatPillClass(
                    roleMeta
                  )}`}
                >
                  <CombatRoleIcon role={bottomRole} className="h-3 w-3 shrink-0" />
                  <span>{roleMeta.selfLabel}</span>
                </span>
              );
            })()}
          </div>

          <div className="flex flex-1 flex-wrap items-center justify-end gap-1.5 sm:gap-2 mland:flex-nowrap mland:gap-1">
            {soloWinner && endedModalDismissed ? (
              <>
                <button
                  type="button"
                  onClick={() => setEndedModalDismissed(false)}
                  className="interactive-btn flex min-h-[42px] items-center gap-1.5 rounded-full border border-amber-300/50 bg-amber-500/20 px-3.5 py-2 text-xs font-bold text-amber-200 mland:min-h-[34px] mland:px-3 mland:py-1 mland:text-[11px]"
                >
                  <Award className="h-3.5 w-3.5" />
                  <span>Xem kết quả</span>
                </button>
                <button
                  type="button"
                  onClick={() => startRound(mode)}
                  className="interactive-btn flex min-h-[44px] items-center gap-1.5 rounded-full bg-gradient-to-r from-[#f4d47c] to-[#c48f29] px-4 py-2 text-xs font-extrabold uppercase text-stone-950 shadow-lg mland:min-h-[34px] mland:px-4 mland:py-1 mland:text-[11px]"
                >
                  <Sparkles className="h-4 w-4" />
                  <span>Ván mới</span>
                </button>
              </>
            ) : (
            <>
            <button
              type="button"
              onClick={handleSortHand}
              aria-label="Xếp bài"
              title="Xếp bài tự động (Phím S) · Nhấn giữ & kéo lá bài để tự sắp xếp"
              className="interactive-btn flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-2 text-xs font-semibold text-stone-100 backdrop-blur-md mland:min-h-[34px] mland:px-2 mland:py-1 mland:text-[11px]"
            >
              <ArrowUpDown className="h-3.5 w-3.5 text-amber-300" />
              <span className="hidden sm:inline mland:hidden">Xếp bài</span>
              <kbd className="hidden rounded border border-current/25 bg-black/25 px-1 py-0 text-[9px] font-bold uppercase opacity-75 md:inline-block mland:hidden">
                S
              </kbd>
            </button>

            {(selectedIds.size > 0 || defensePairs.length > 0) && (
              <button
                type="button"
                onClick={() => {
                  setSelectedIds(new Set());
                  setDefensePairs([]);
                  setSelectedBoutId(null);
                }}
                aria-label="Bỏ chọn"
                title="Bỏ chọn (Phím Esc)"
                className="interactive-btn flex min-h-[42px] items-center gap-1 rounded-full border border-white/15 bg-black/45 px-3 py-2 text-xs font-semibold text-stone-300 mland:min-h-[34px] mland:py-1"
              >
                <X className="h-3.5 w-3.5" />
                <kbd className="hidden rounded border border-current/25 bg-black/25 px-1 py-0 text-[9px] font-bold uppercase opacity-75 md:inline-block mland:hidden">
                  Esc
                </kbd>
              </button>
            )}

            <button
              type="button"
              onClick={handleHint}
              disabled={
                mode === 'baichu'
                  ? !(isBcMyActiveAttack || isBcMyAllyApproved || isBcDefender || isBcTakingParticipant)
                  : !isPlayerTurn
              }
              aria-label="Gợi ý"
              title="Bật/tắt gợi ý chọn bài (Phím G)"
              className="interactive-btn flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-full border border-sky-400/35 bg-sky-500/15 px-3 py-2 text-xs font-semibold text-sky-200 disabled:opacity-40 mland:min-h-[34px] mland:px-2 mland:py-1 mland:text-[11px]"
            >
              <Lightbulb className="h-3.5 w-3.5" />
              <span className="hidden sm:inline mland:hidden">Gợi ý</span>
              <kbd className="hidden rounded border border-current/25 bg-black/25 px-1 py-0 text-[9px] font-bold uppercase opacity-75 md:inline-block mland:hidden">
                G
              </kbd>
            </button>

            {mode === 'baichu' && bc ? (
              <>
                {isBcDefender && bc.bouts.some((b) => !b.defense) && (
                  <>
                    <button
                      type="button"
                      onClick={() => soloBaiChu.takeCards()}
                      title="Ôm bài (Phím X)"
                      className="interactive-btn flex min-h-[42px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-rose-400/45 bg-rose-500/20 px-3 py-2 text-xs font-bold text-rose-200 mland:min-h-[34px] mland:px-2.5 mland:py-1 mland:text-[11px]"
                    >
                      <Hand className="h-3.5 w-3.5" />
                      <span>Ôm bài</span>
                      <kbd className="hidden rounded border border-current/25 bg-black/25 px-1 py-0 text-[9px] font-bold uppercase opacity-75 md:inline-block mland:hidden">
                        X
                      </kbd>
                    </button>
                    <button
                      type="button"
                      onClick={handleBottomPlay}
                      disabled={!canPlaySelected}
                      title="Đỡ bài (Phím Space)"
                      className="interactive-btn flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-gradient-to-r from-[#f4d47c] to-[#c48f29] px-4 py-2 text-xs font-extrabold uppercase text-stone-950 shadow-lg disabled:opacity-35 mland:min-h-[34px] mland:px-3 mland:py-1 mland:text-[11px]"
                    >
                      <Shield className="h-4 w-4 mland:h-3.5 mland:w-3.5" />
                      <span>
                        {defensePairs.length > 1 ? `Đỡ bài (${defensePairs.length})` : 'Đỡ bài'}
                      </span>
                      <kbd className="hidden rounded border border-current/25 bg-black/15 px-1 py-0 text-[9px] font-bold uppercase opacity-75 md:inline-block mland:hidden">
                        Space
                      </kbd>
                    </button>
                  </>
                )}

                {isBcMyActiveAttack && (
                  <>
                    {isBcMyCoAttackDone ? (
                      <span className="flex min-h-[34px] items-center gap-1 whitespace-nowrap rounded-full border border-emerald-400/50 bg-emerald-950/85 px-2.5 py-1 text-[11px] font-bold text-emerald-200">
                        <Check className="h-3.5 w-3.5 text-emerald-300" />
                        <span>Đã xong</span>
                      </span>
                    ) : (
                      bc.bouts.length > 0 &&
                      undefendedCount === 0 && (
                        <button
                          type="button"
                          onClick={() => soloBaiChu.doneAttack(0)}
                          title="Xong lượt (Phím X)"
                          className={`interactive-btn flex min-h-[42px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-2 text-xs font-bold mland:min-h-[34px] mland:px-2.5 mland:py-1 mland:text-[11px] ${
                            !canBcAttackerAddMore
                              ? 'animate-pulse border-emerald-300/75 bg-gradient-to-r from-emerald-400 to-teal-500 text-stone-950 shadow-[0_0_18px_rgba(16,185,129,0.45)]'
                              : 'border-stone-400/35 bg-stone-800/85 text-stone-200'
                          }`}
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>Xong lượt</span>
                          <kbd className="hidden rounded border border-current/25 bg-black/20 px-1 py-0 text-[9px] font-bold uppercase opacity-75 md:inline-block mland:hidden">
                            X
                          </kbd>
                        </button>
                      )
                    )}
                    {(!isBcMyCoAttackDone || selectedCards.length > 0) && (
                      <button
                        type="button"
                        onClick={handleBottomPlay}
                        disabled={!canPlaySelected}
                        title="Tấn công (Phím Space)"
                        className="interactive-btn flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-gradient-to-r from-[#f4d47c] to-[#c48f29] px-4 py-2 text-xs font-extrabold uppercase text-stone-950 shadow-lg disabled:opacity-35 mland:min-h-[34px] mland:px-3 mland:py-1 mland:text-[11px]"
                      >
                        <Swords className="h-4 w-4 mland:h-3.5 mland:w-3.5" />
                        <span>
                          {selectedCards.length > 1 ? `Tấn công (${selectedCards.length})` : 'Tấn công'}
                        </span>
                        <kbd className="hidden rounded border border-current/25 bg-black/15 px-1 py-0 text-[9px] font-bold uppercase opacity-75 md:inline-block mland:hidden">
                          Space
                        </kbd>
                      </button>
                    )}
                  </>
                )}

                {isBcMyAllyCanAsk && (
                  <>
                    <button
                      type="button"
                      onClick={() => soloBaiChu.doneAttack(0)}
                      title="Kết thúc đợt (Phím X)"
                      className={`interactive-btn flex min-h-[42px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-emerald-300/75 bg-gradient-to-r from-emerald-400 to-teal-500 px-3 py-2 text-xs font-extrabold text-stone-950 shadow-[0_0_16px_rgba(16,185,129,0.4)] mland:min-h-[34px] mland:px-2.5 mland:py-1 mland:text-[11px] ${
                        !canBcAllyFeedMatch ? 'animate-pulse' : ''
                      }`}
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span className="mland:hidden">Kết thúc đợt</span>
                      <span className="hidden mland:inline">Xong đợt</span>
                      <kbd className="hidden rounded border border-current/25 bg-black/15 px-1 py-0 text-[9px] font-bold uppercase opacity-75 md:inline-block mland:hidden">
                        X
                      </kbd>
                    </button>
                    <button
                      type="button"
                      disabled={!canBcAllyFeedMatch}
                      onClick={() => soloBaiChu.askAllyFeed(0)}
                      title="Hỏi tấn đồng đội (Phím F)"
                      className="interactive-btn flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-cyan-300/60 bg-gradient-to-r from-cyan-400 to-sky-500 px-4 py-2 text-xs font-extrabold uppercase text-stone-950 shadow-lg disabled:opacity-35 mland:min-h-[34px] mland:px-2.5 mland:py-1 mland:text-[11px]"
                    >
                      <Swords className="h-4 w-4 mland:h-3.5 mland:w-3.5" />
                      <span className="mland:hidden">Hỏi tấn đồng đội</span>
                      <span className="hidden mland:inline">Hỏi xả bài</span>
                      <kbd className="hidden rounded border border-current/25 bg-black/15 px-1 py-0 text-[9px] font-bold uppercase opacity-75 md:inline-block mland:hidden">
                        F
                      </kbd>
                    </button>
                  </>
                )}

                {isBcMyAllyApproved && (
                  <>
                    <button
                      type="button"
                      onClick={() => soloBaiChu.doneAttack(0)}
                      title="Kết thúc đợt (Phím X)"
                      className="interactive-btn flex min-h-[42px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-stone-400/45 bg-stone-800/90 px-3 py-2 text-xs font-bold text-stone-200 mland:min-h-[34px] mland:px-2.5 mland:py-1 mland:text-[11px]"
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span className="mland:hidden">Thôi · Kết thúc đợt</span>
                      <span className="hidden mland:inline">Thôi · Xong</span>
                      <kbd className="hidden rounded border border-current/25 bg-black/25 px-1 py-0 text-[9px] font-bold uppercase opacity-75 md:inline-block mland:hidden">
                        X
                      </kbd>
                    </button>
                    <button
                      type="button"
                      onClick={handleBottomPlay}
                      disabled={!canPlaySelected}
                      title="Tấn đồng đội (Phím Space)"
                      className="interactive-btn flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-cyan-300/60 bg-gradient-to-r from-cyan-400 to-sky-500 px-4 py-2 text-xs font-extrabold uppercase text-stone-950 shadow-lg disabled:opacity-35 mland:min-h-[34px] mland:px-3 mland:py-1 mland:text-[11px]"
                    >
                      <Swords className="h-4 w-4 mland:h-3.5 mland:w-3.5" />
                      <span>
                        {selectedCards.length > 1 ? `Tấn đồng đội (${selectedCards.length})` : 'Tấn đồng đội'}
                      </span>
                      <kbd className="hidden rounded border border-current/25 bg-black/15 px-1 py-0 text-[9px] font-bold uppercase opacity-75 md:inline-block mland:hidden">
                        Space
                      </kbd>
                    </button>
                  </>
                )}

                {isBcTakingParticipant && (
                  <>
                    <button
                      type="button"
                      onClick={handleBottomPlay}
                      disabled={!canPlaySelected}
                      title="Gửi ôm (Phím Space)"
                      className="interactive-btn flex min-h-[44px] items-center gap-1.5 rounded-full bg-gradient-to-r from-[#f4d47c] to-[#c48f29] px-4 py-2 text-xs font-extrabold uppercase text-stone-950 shadow-lg disabled:opacity-35 mland:min-h-[34px] mland:px-3.5 mland:py-1 mland:text-[11px]"
                    >
                      <Play className="h-4 w-4 fill-current mland:h-3.5 mland:w-3.5" />
                      <span>
                        {selectedCards.length > 1 ? `Gửi ôm (${selectedCards.length})` : 'Gửi ôm'}
                      </span>
                      <kbd className="hidden rounded border border-current/25 bg-black/15 px-1 py-0 text-[9px] font-bold uppercase opacity-75 md:inline-block mland:hidden">
                        Space
                      </kbd>
                    </button>
                    {!bc.pileOnDone.includes(0) && (
                      <button
                        type="button"
                        onClick={() => soloBaiChu.donePile(0)}
                        title="Xong gửi ôm (Phím X)"
                        className="interactive-btn flex min-h-[42px] items-center gap-1.5 rounded-full border border-emerald-400/45 bg-emerald-500/20 px-3 py-2 text-xs font-bold text-emerald-200 mland:min-h-[34px] mland:px-3 mland:py-1 mland:text-[11px]"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>Xong</span>
                        <kbd className="hidden rounded border border-current/25 bg-black/25 px-1 py-0 text-[9px] font-bold uppercase opacity-75 md:inline-block mland:hidden">
                          X
                        </kbd>
                      </button>
                    )}
                  </>
                )}
              </>
            ) : mode !== 'phom' ? (
              <>
                <button
                  type="button"
                  onClick={() => handlePassTurn('bottom')}
                  disabled={!canPass}
                  title="Bỏ lượt (Phím X)"
                  className="interactive-btn flex min-h-[42px] items-center gap-1.5 rounded-full border border-stone-400/30 bg-stone-800/80 px-3 py-2 text-xs font-bold text-stone-200 disabled:opacity-35 mland:min-h-[34px] mland:px-3 mland:py-1 mland:text-[11px]"
                >
                  <SkipForward className="h-3.5 w-3.5" />
                  <span>Bỏ lượt</span>
                  <kbd className="hidden rounded border border-current/25 bg-black/25 px-1 py-0 text-[9px] font-bold uppercase opacity-75 md:inline-block mland:hidden">
                    X
                  </kbd>
                </button>

                <button
                  type="button"
                  onClick={handleBottomPlay}
                  disabled={!canPlaySelected}
                  title="Đánh bài (Phím Space)"
                  className="interactive-btn flex min-h-[44px] items-center gap-1.5 rounded-full bg-gradient-to-r from-[#f4d47c] via-[#e5be67] to-[#c48f29] px-4 py-2 text-xs font-extrabold uppercase tracking-wide text-stone-950 shadow-lg disabled:opacity-35 mland:min-h-[34px] mland:px-4 mland:py-1 mland:text-[11px]"
                >
                  <Play className="h-4 w-4 fill-current mland:h-3.5 mland:w-3.5" />
                  <span>
                    {bottomEvaluation && canPlaySelected ? `Đánh ${bottomEvaluation.label}` : 'Đánh bài'}
                  </span>
                  <kbd className="hidden rounded border border-current/25 bg-black/15 px-1 py-0 text-[9px] font-bold uppercase opacity-75 md:inline-block mland:hidden">
                    Space
                  </kbd>
                </button>
              </>
            ) : (
              <>
                {phomPhase === 'draw' && (
                  <button
                    type="button"
                    onClick={handleDrawNoc}
                    disabled={nocDeck.length === 0}
                    className="interactive-btn flex min-h-[44px] items-center gap-1.5 rounded-full bg-gradient-to-r from-[#f4d47c] to-[#c48f29] px-4 py-2 text-xs font-extrabold uppercase text-stone-950 shadow-lg disabled:opacity-35 mland:min-h-[34px] mland:px-3.5 mland:py-1 mland:text-[11px]"
                  >
                    <Hand className="h-4 w-4 mland:h-3.5 mland:w-3.5" />
                    <span>Bốc Nọc ({nocDeck.length})</span>
                  </button>
                )}
                {phomPhase === 'discard' && (
                  <button
                    type="button"
                    onClick={handleBottomPlay}
                    disabled={!canPlaySelected}
                    className="interactive-btn flex min-h-[44px] items-center gap-1.5 rounded-full bg-gradient-to-r from-[#f4d47c] to-[#c48f29] px-4 py-2 text-xs font-extrabold uppercase text-stone-950 shadow-lg disabled:opacity-35 mland:min-h-[34px] mland:px-3.5 mland:py-1 mland:text-[11px]"
                  >
                    <Play className="h-4 w-4 fill-current mland:h-3.5 mland:w-3.5" />
                    <span>Đánh 1 lá rác</span>
                  </button>
                )}
                {phomAnalysis && phomAnalysis.melds.length > 0 && !winnerInfo && (
                  <button
                    type="button"
                    onClick={handleLayDownPhom}
                    className="interactive-btn flex min-h-[44px] items-center gap-1.5 rounded-full border border-emerald-300/60 bg-gradient-to-r from-emerald-500 to-teal-500 px-4 py-2 text-xs font-extrabold uppercase text-stone-950 shadow-lg mland:min-h-[34px] mland:px-3.5 mland:py-1 mland:text-[11px]"
                  >
                    <Check className="h-4 w-4 mland:h-3.5 mland:w-3.5" />
                    <span>Hạ Phỏm ({phomAnalysis.melds.length})</span>
                  </button>
                )}
              </>
            )}
            </>
            )}
          </div>
        </footer>

        <AnimatePresence>
          {soloWinner && !endedModalDismissed && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setEndedModalDismissed(true)}
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
            >
              <motion.div
                initial={{ scale: 0.9, opacity: 0, y: 12 }}
                animate={{ scale: 1, opacity: 1, y: 0 }}
                exit={{ scale: 0.94, opacity: 0 }}
                onClick={(e) => e.stopPropagation()}
                className="relative max-h-[calc(100dvh-20px)] w-full max-w-sm overflow-y-auto overscroll-contain rounded-3xl border border-amber-300/60 bg-gradient-to-b from-[#172133] to-[#0b101b] p-6 text-center shadow-2xl mland:max-w-md mland:p-3.5"
              >
                <button
                  type="button"
                  onClick={() => setEndedModalDismissed(true)}
                  aria-label="Đóng bảng kết quả"
                  title="Đóng để xem bàn bài"
                  className="interactive-btn absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-white/10 text-stone-200 hover:bg-white/20"
                >
                  <X className="h-4 w-4" />
                </button>
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-amber-300/50 bg-amber-400/15 text-amber-300">
                  <Award className="h-7 w-7" />
                </div>
                <h2 className="font-display mt-3 text-2xl font-bold text-amber-200">
                  {soloWinner.seatId === 'bottom' ? 'Bạn Thắng Rồi!' : `${soloWinner.name} Nhất!`}
                </h2>
                <p className="mt-1 text-xs font-medium text-stone-300">{soloWinner.reason}</p>
                {(mode === 'tlmn' || mode === 'sam') && currentTrick.length > 0 && (
                  <div className="mt-3 rounded-2xl border border-emerald-400/30 bg-emerald-500/10 p-2.5 text-center">
                    <p className="mb-1.5 text-[10px] font-extrabold uppercase tracking-wider text-emerald-300">
                      Bài về nhất ({soloWinner.name})
                    </p>
                    <div className="flex flex-wrap items-center justify-center -space-x-2">
                      {currentTrick.map((c) => (
                        <PlayingCard
                          key={c.id}
                          card={c}
                          fourColor={fourColor}
                          showHeoLabel={false}
                          size="xs"
                          elevation="table"
                        />
                      ))}
                    </div>
                  </div>
                )}
                <div className="mt-4 flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={() => setEndedModalDismissed(true)}
                    className="interactive-btn flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-full border border-sky-400/40 bg-sky-500/15 px-3 py-1.5 text-xs font-bold text-sky-200"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    <span>Xem bàn bài</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => startRound(mode)}
                    className="interactive-btn flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-[#f4d47c] to-[#c48f29] px-4 py-2.5 text-xs font-extrabold uppercase tracking-wider text-stone-950 shadow-lg"
                  >
                    <Sparkles className="h-4 w-4" />
                    <span>Ván mới</span>
                  </button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Mic status indicator in footer on desktop */}
        {micEnabled && <span className="sr-only"><Mic /></span>}
      </div>
    </LayoutGroup>
  );
}
