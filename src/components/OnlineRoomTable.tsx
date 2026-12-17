import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import {
  ArrowUpDown,
  Award,
  Bot,
  Check,
  Clock,
  Crown,
  Eye,
  Hand,
  Lightbulb,
  LogOut,
  Mic,
  MicOff,
  Play,
  RotateCcw,
  Shield,
  SkipForward,
  Sparkles,
  Swords,
  Trophy,
  UserCheck,
  WifiOff,
  X,
} from 'lucide-react';
import type { Socket } from 'socket.io-client';
import type { FxBurst, GameMode, TableTheme } from '../types/card';
import {
  formatMatchTargetLabel,
  type ClientRoomState,
  type ClientSeatView,
  type UserProfile,
} from '../types/multiplayer';
import { sortPhomBasic, sortSam, sortTlmn, sortTlmnByGroup } from '../engine/deck';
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
  getTeamId,
  pickBotBaiChuAttackWave,
  pickBotBaiChuPileOnWave,
  pruneDefensePairs,
  sortBaiChu,
  toggleDefensePairForCard,
  type DefensePair,
} from '../engine/baiChu';
import { findOptimalBaiChuDefensePairs } from '../engine/baiChuBotAI';
import { cardSfx } from '../audio/cardSfx';
import { useCardDrawReveal } from '../hooks/useCardDrawReveal';
import { VoiceMeshManager, type VoiceStatus } from '../network/voiceChat';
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
import { CardBackPattern, PlayingCard } from './PlayingCard';
import { RoomChatDrawer } from './RoomChatDrawer';
import { TableCenter } from './TableCenter';
import { TopBar } from './TopBar';
import { WaitingRoomOverlay } from './WaitingRoomOverlay';

interface OnlineRoomTableProps {
  socket: Socket;
  socketConnected?: boolean;
  user: UserProfile;
  room: ClientRoomState;
  theme: TableTheme;
  fourColor: boolean;
  sfxMuted: boolean;
  onChangeTheme: (theme: TableTheme) => void;
  onToggleFourColor: () => void;
  onToggleSfx: () => void;
  onNotify: (msg: string) => void;
  onLeaveRoom: () => void;
}

export function OnlineRoomTable({
  socket,
  socketConnected = true,
  user,
  room,
  theme,
  fourColor,
  sfxMuted,
  onChangeTheme,
  onToggleFourColor,
  onToggleSfx,
  onNotify,
  onLeaveRoom,
}: OnlineRoomTableProps) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [defensePairs, setDefensePairs] = useState<DefensePair[]>([]);
  const [selectedBoutId, setSelectedBoutId] = useState<string | null>(null);
  const [groupSort, setGroupSort] = useState(false);
  const [customOrderIds, setCustomOrderIds] = useState<string[] | null>(null);
  const [dealing, setDealing] = useState(false);
  const [shakeSeq, setShakeSeq] = useState(0);
  const [chatOpen, setChatOpen] = useState(false);
  const [unreadChat, setUnreadChat] = useState(0);
  const [portraitDismissed, setPortraitDismissed] = useState(false);
  const [turnSecondsLeft, setTurnSecondsLeft] = useState<number | null>(null);
  const [visibleFx, setVisibleFx] = useState<FxBurst | null>(null);
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const [endedModalDismissed, setEndedModalDismissed] = useState(false);
  const [autoFinishEmpty, setAutoFinishEmpty] = useState<boolean>(() => readBaiChuAutoFinishPref());
  const [showCardHints, setShowCardHints] = useState<boolean>(() => readBaiChuShowHintsPref());
  const [minimalHud, setMinimalHud] = useState<boolean>(() => readBaiChuMinimalHudPref());

  useEffect(() => {
    if (room.phase !== 'ended') {
      setEndedModalDismissed(false);
    }
  }, [room.phase, room.roundKey]);

  useEffect(() => {
    if (room.phase !== 'ended' || endedModalDismissed || leaveConfirmOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setEndedModalDismissed(true);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [room.phase, endedModalDismissed, leaveConfirmOpen]);

  useEffect(() => {
    if (!leaveConfirmOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLeaveConfirmOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [leaveConfirmOpen]);

  const handleConfirmLeave = () => {
    setLeaveConfirmOpen(false);
    voiceRef.current?.leaveVoice();
    onLeaveRoom();
  };

  const voiceRef = useRef<VoiceMeshManager | null>(null);
  const [voiceJoined, setVoiceJoined] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus | null>(null);
  const natWarnedRef = useRef(false);

  const lastRoundRef = useRef<number>(room.roundKey);
  const lastFxIdRef = useRef<number | null>(null);
  const fxHideTimerRef = useRef<number | null>(null);
  const lastChatLenRef = useRef<number>(room.chat.length);

  // Clean up WebRTC voice & FX timer on unmount
  useEffect(() => {
    const mgr = new VoiceMeshManager();
    mgr.onStatusChange = (st) => {
      setVoiceStatus(st);
      if (st.natFailed && !st.hasTurn && !natWarnedRef.current) {
        natWarnedRef.current = true;
        onNotify('Thoại P2P bị chặn NAT — hãy cấu hình TURN server trên Render để nói chuyện qua 4G/WiFi khác mạng.');
      }
      if (!st.joined) {
        natWarnedRef.current = false;
      }
    };
    voiceRef.current = mgr;
    return () => {
      mgr.onStatusChange = undefined;
      mgr.leaveVoice();
      voiceRef.current = null;
      if (fxHideTimerRef.current) window.clearTimeout(fxHideTimerRef.current);
    };
  }, [onNotify]);

  // Reset hand selection + trigger dealing animation when roundKey advances
  useEffect(() => {
    if (room.phase === 'playing' && room.roundKey !== lastRoundRef.current) {
      lastRoundRef.current = room.roundKey;
      setSelectedIds(new Set());
      setCustomOrderIds(null);
      setDealing(true);
      const timers: number[] = [];
      for (let i = 0; i < 8; i++) {
        timers.push(window.setTimeout(() => cardSfx.playDealTick(i), i * 215));
      }
      timers.push(window.setTimeout(() => setDealing(false), 2450));
      return () => timers.forEach((t) => window.clearTimeout(t));
    }
    if (room.phase === 'waiting') {
      setSelectedIds(new Set());
      setCustomOrderIds(null);
    }
  }, [room.phase, room.roundKey]);

  // Play SFX + screen micro-shake + brief auto-hide banner when server broadcasts a new fxEvent
  useEffect(() => {
    if (!room.fxEvent) {
      if (fxHideTimerRef.current) {
        window.clearTimeout(fxHideTimerRef.current);
        fxHideTimerRef.current = null;
      }
      setVisibleFx(null);
      return;
    }
    if (room.fxEvent.id === lastFxIdRef.current) return;
    const fxId = room.fxEvent.id;
    lastFxIdRef.current = fxId;
    setVisibleFx(room.fxEvent);

    if (fxHideTimerRef.current) window.clearTimeout(fxHideTimerRef.current);
    fxHideTimerRef.current = window.setTimeout(() => {
      setVisibleFx((cur) => (cur?.id === fxId ? null : cur));
      fxHideTimerRef.current = null;
    }, 1350);

    if (room.fxEvent.type === 'slam' || room.fxEvent.type === 'sam') {
      cardSfx.playPowerSlam();
      setShakeSeq((s) => s + 1);
    } else if (room.fxEvent.type === 'win') {
      cardSfx.playVictoryFanfare();
      setShakeSeq((s) => s + 1);
    } else {
      cardSfx.playCardPlay(2);
    }
  }, [room.fxEvent]);

  // Track live turn countdown when room has turnEndsAt
  useEffect(() => {
    if (room.phase !== 'playing' || room.turnEndsAt === null) {
      setTurnSecondsLeft(null);
      return;
    }
    const tick = () => {
      const left = Math.max(0, Math.ceil((room.turnEndsAt! - Date.now()) / 1000));
      setTurnSecondsLeft(left);
    };
    tick();
    const iv = window.setInterval(tick, 250);
    return () => window.clearInterval(iv);
  }, [room.phase, room.turnEndsAt]);

  // Track unread chat messages when drawer is closed
  useEffect(() => {
    if (room.chat.length > lastChatLenRef.current) {
      if (!chatOpen) {
        const delta = room.chat.length - lastChatLenRef.current;
        setUnreadChat((u) => u + delta);
      }
      lastChatLenRef.current = room.chat.length;
    } else {
      lastChatLenRef.current = room.chat.length;
    }
  }, [room.chat.length, chatOpen]);

  // Relative seat rotation around local player (or Seat 0 for Spectators)
  const isSpectator = room.isSpectator;
  const myIdx = isSpectator ? 0 : Math.max(0, room.mySeatIndex);
  const seatBottom = room.seats[myIdx];
  const seatRight = room.seats[(myIdx + 1) % 4];
  const seatTop = room.seats[(myIdx + 2) % 4];
  const seatLeft = room.seats[(myIdx + 3) % 4];
  const emptySeatCount = room.seats.filter((s) => s === null).length;

  // Find actual upstream occupied seat for Phom eating (works for 2, 3, or 4 players)
  const upstreamSeat = useMemo(() => {
    for (let step = 1; step <= 4; step++) {
      const idx = (myIdx + 4 - step) % 4;
      const cand = room.seats[idx];
      if (cand) return cand;
    }
    return null;
  }, [room.seats, myIdx]);

  const rawMyCards = !isSpectator && seatBottom ? seatBottom.cards : [];
  const myCards = useMemo(() => {
    if (!customOrderIds) return rawMyCards;
    const byId = new Map(rawMyCards.map((c) => [c.id, c]));
    const ordered = customOrderIds.map((id) => byId.get(id)).filter((c): c is NonNullable<typeof c> => Boolean(c));
    const seen = new Set(ordered.map((c) => c.id));
    const extras = rawMyCards.filter((c) => !seen.has(c.id));
    return [...ordered, ...extras];
  }, [rawMyCards, customOrderIds]);

  const selectedCards = useMemo(
    () => myCards.filter((c) => selectedIds.has(c.id)),
    [myCards, selectedIds]
  );

  const isHost = !isSpectator && room.hostId === user.id;
  const isMyTurn = !isSpectator && room.phase === 'playing' && room.turnSeatIndex === myIdx;

  const phomAnalysis = useMemo(() => {
    if (room.mode !== 'phom') return null;
    return detectPhomSets(myCards);
  }, [room.mode, myCards]);

  const canEatUpstream = useMemo(() => {
    if (room.mode !== 'phom' || !isMyTurn || room.phomPhase !== 'draw' || !upstreamSeat) return false;
    if (upstreamSeat.discards.length === 0) return false;
    const candidate = upstreamSeat.discards[upstreamSeat.discards.length - 1];
    return canEatPhomCard(myCards, candidate);
  }, [room.mode, isMyTurn, room.phomPhase, upstreamSeat, myCards]);

  // Bai Chu derived roles
  const bc = room.mode === 'baichu' ? room.baiChu ?? null : null;
  const seatCardCounts = useMemo(
    () => room.seats.map((s) => s?.cardCount ?? 0),
    [room.seats]
  );
  const isBcTeamPhase = bc !== null && !bc.isOneVsOne && bc.finishOrder.length === 0;
  const bcActiveAttackers = useMemo(
    () =>
      bc
        ? getBaiChuActiveAttackers({
            isOneVsOne: bc.isOneVsOne,
            activeSeatIndices: bc.activeSeatIndices,
            finishOrder: bc.finishOrder,
            attackerSeatIndex: bc.attackerSeatIndex,
            defenderSeatIndex: bc.defenderSeatIndex,
            direction: bc.direction,
            getCardCount: (idx) => room.seats[idx]?.cardCount ?? 0,
          })
        : [],
    [bc, room.seats]
  );
  const undefendedCount = bc ? bc.bouts.filter((b) => !b.defense).length : 0;
  const defenderCardCount =
    bc && bc.defenderSeatIndex !== null ? room.seats[bc.defenderSeatIndex]?.cardCount ?? 0 : 0;
  const attackSlotsLeft =
    bc && bc.bouts.length > 0 ? Math.max(0, defenderCardCount - undefendedCount) : defenderCardCount;
  const isSequentialAttackerTurn =
    !isBcTeamPhase ||
    bc?.teamCoAttackOpen !== false ||
    !bc ||
    bc.bouts.length === 0 ||
    bcActiveAttackers.find((idx) => !bc.attackersDone.includes(idx)) === myIdx;
  const canThrowSimultaneous =
    !isSpectator &&
    bc !== null &&
    !bc.finishReveal &&
    bc.phase === 'playing' &&
    bc.allyFeedSeatIndex == null &&
    bc.bouts.length > 0 &&
    undefendedCount > 0 &&
    Boolean(bc.teamCoAttackOpen) &&
    attackSlotsLeft > 0 &&
    bcActiveAttackers.includes(myIdx);
  const isBcAttackerTeam =
    !isSpectator &&
    bc !== null &&
    bc.phase === 'playing' &&
    bcActiveAttackers.includes(myIdx);
  const isMyActiveAttack =
    !isSpectator &&
    bc !== null &&
    !bc.finishReveal &&
    bc.phase === 'playing' &&
    bc.allyFeedSeatIndex == null &&
    !bc.finishOrder.includes(myIdx) &&
    ((bc.bouts.length === 0 && bc.attackerSeatIndex === myIdx) ||
      (bc.bouts.length > 0 &&
        bcActiveAttackers.includes(myIdx) &&
        ((undefendedCount === 0 && isSequentialAttackerTurn) || canThrowSimultaneous)));
  const isMyCoAttackDone = Boolean(
    isMyActiveAttack && bc && bc.bouts.length > 0 && undefendedCount === 0 && bc.attackersDone.includes(myIdx)
  );
  const isMyAllyCanAsk =
    !isSpectator &&
    bc !== null &&
    !bc.finishReveal &&
    bc.phase === 'playing' &&
    isBcTeamPhase &&
    bc.allyFeedSeatIndex === myIdx &&
    bc.allyFeedStage === 'can-ask' &&
    undefendedCount === 0;
  const isMyAllyAsking =
    !isSpectator &&
    bc !== null &&
    !bc.finishReveal &&
    bc.phase === 'playing' &&
    isBcTeamPhase &&
    bc.allyFeedSeatIndex === myIdx &&
    bc.allyFeedStage === 'asking' &&
    undefendedCount === 0;
  const isMyAllyApproved =
    !isSpectator &&
    bc !== null &&
    !bc.finishReveal &&
    bc.phase === 'playing' &&
    isBcTeamPhase &&
    bc.allyFeedSeatIndex === myIdx &&
    bc.allyFeedStage === 'approved' &&
    undefendedCount === 0;
  const isBcDefender =
    !isSpectator && bc !== null && !bc.finishReveal && bc.phase === 'playing' && bc.defenderSeatIndex === myIdx;
  const undefendedBouts = useMemo(() => (bc ? bc.bouts.filter((b) => !b.defense) : []), [bc]);

  const bcCanDefendAll = useMemo(() => {
    if (
      room.mode !== 'baichu' ||
      !bc ||
      !bc.trumpSuit ||
      !isBcDefender ||
      undefendedBouts.length === 0
    ) {
      return true;
    }
    const suit = bc.trumpSuit;
    if (
      undefendedBouts.some((b) => !myCards.some((c) => canDefendBaiChu(b.attack, c, suit)))
    ) {
      return false;
    }
    if (undefendedBouts.length > 6) {
      return true;
    }
    return findOptimalBaiChuDefensePairs(
      myCards,
      undefendedBouts,
      suit,
      getTableRankSet(bc.bouts, bc.pileOnCards),
      room.nocCount
    ).canDefendAll;
  }, [room.mode, bc, isBcDefender, undefendedBouts, myCards, room.nocCount]);

  const isBcTakingParticipant =
    !isSpectator &&
    bc !== null &&
    !bc.finishReveal &&
    bc.phase === 'taking' &&
    bc.defenderSeatIndex !== myIdx &&
    !bc.finishOrder.includes(myIdx) &&
    !bc.pileOnDone.includes(myIdx) &&
    myCards.length > 0;

  const canAttackerAddMore = useMemo(() => {
    if (!isMyActiveAttack || !bc || bc.bouts.length === 0 || attackSlotsLeft <= 0) return false;
    const ranks = getTableRankSet(bc.bouts, bc.pileOnCards);
    return myCards.some((c) => ranks.has(c.rank));
  }, [isMyActiveAttack, bc, attackSlotsLeft, myCards]);

  const canMyAllyFeedMatch = useMemo(() => {
    if (!isMyAllyCanAsk || !bc || defenderCardCount <= 0) return false;
    const ranks = getTableRankSet(bc.bouts, bc.pileOnCards);
    return myCards.some((c) => ranks.has(c.rank));
  }, [isMyAllyCanAsk, bc, defenderCardCount, myCards]);

  const canMyPileOnMatch = useMemo(() => {
    if (!isBcTakingParticipant || !bc) return false;
    const ranks = getTableRankSet(bc.bouts, bc.pileOnCards);
    return myCards.some((c) => ranks.has(c.rank));
  }, [isBcTakingParticipant, bc, myCards]);

  const autoFinishSpec = useMemo(() => {
    if (isSpectator || room.phase !== 'playing' || room.mode !== 'baichu' || !bc || bc.finishReveal) {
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
        key: `def-take:${room.roundKey}:${bc.attackerSeatIndex}:${bc.defenderSeatIndex}:${bc.bouts[0]?.id ?? ''}:${undefendedBouts.length}:${myIdx}`,
        event: 'baichu:take' as const,
        kind: 'take' as const,
      };
    }
    if (
      bc.phase === 'playing' &&
      undefendedCount === 0 &&
      isMyActiveAttack &&
      bc.bouts.length > 0 &&
      !isMyCoAttackDone &&
      !canAttackerAddMore
    ) {
      return {
        key: `atk:${room.roundKey}:${bc.bouts.length}:${bc.attackerSeatIndex}:${myIdx}`,
        event: 'baichu:done-attack' as const,
        kind: 'done' as const,
      };
    }
    if (bc.phase === 'playing' && undefendedCount === 0 && isMyAllyCanAsk && !canMyAllyFeedMatch) {
      return {
        key: `ally:${room.roundKey}:${bc.bouts.length}:${myIdx}`,
        event: 'baichu:done-attack' as const,
        kind: 'done' as const,
      };
    }
    if (bc.phase === 'taking' && isBcTakingParticipant && !canMyPileOnMatch) {
      return {
        key: `take:${room.roundKey}:${bc.bouts.length}:${bc.defenderSeatIndex}:${myIdx}`,
        event: 'baichu:done-pile' as const,
        kind: 'done' as const,
      };
    }
    return null;
  }, [
    isSpectator,
    room.phase,
    room.mode,
    room.roundKey,
    bc,
    isBcDefender,
    undefendedBouts,
    defensePairs.length,
    bcCanDefendAll,
    undefendedCount,
    isMyActiveAttack,
    isMyCoAttackDone,
    canAttackerAddMore,
    isMyAllyCanAsk,
    canMyAllyFeedMatch,
    isBcTakingParticipant,
    canMyPileOnMatch,
    myIdx,
  ]);

  const autoFinish = useBaiChuAutoFinish({
    enabled: autoFinishEmpty,
    phaseKey: autoFinishSpec?.key ?? null,
    onTrigger: () => {
      if (!autoFinishSpec) return;
      socket.emit(autoFinishSpec.event, (res?: { ok?: boolean; error?: string }) => {
        if (res && res.ok === false && res.error) onNotify(res.error);
      });
    },
  });

  const drawRevealEnabled =
    !isSpectator &&
    room.phase === 'playing' &&
    !dealing &&
    ((room.mode === 'baichu' &&
      bc?.phase === 'playing' &&
      bc.lastTakerSeatIndex !== myIdx) ||
      room.mode === 'phom');

  const {
    visibleCards: visibleMyCards,
    activeReveal,
    freshGlowIds,
    skipReveal,
  } = useCardDrawReveal({
    cards: myCards,
    roundKey: room.roundKey,
    enabled: drawRevealEnabled,
    trumpSuit: bc?.trumpSuit ?? null,
  });

  useEffect(() => {
    if (!isBcDefender || undefendedBouts.length === 0) {
      setDefensePairs([]);
      return;
    }
    setDefensePairs((prev) => pruneDefensePairs(prev, undefendedBouts, myCards));
  }, [isBcDefender, undefendedBouts, myCards]);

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

  const comboHint = useMemo(() => {
    if (room.phase !== 'playing') return null;
    if (room.mode === 'baichu' && bc) {
      if (bc.phase === 'inspect-hand' || bc.phase === 'draw-order' || bc.phase === 'choose-direction' || bc.phase === 'teammate-decision') {
        return null;
      }
      if (bc.finishReveal) {
        return { text: 'Đang hiển thị lá bài cuối trên bàn (5 giây)...', valid: true };
      }
      if (bc.phase === 'taking') {
        if (bc.defenderSeatIndex === myIdx) {
          return { text: 'Bạn đang ôm bài · Chờ đồng đội & đối thủ gửi xong...', valid: null };
        }
        if (selectedCards.length >= 1) {
          const check = canPileOnBaiChuCards(selectedCards, bc.bouts, bc.pileOnCards);
          return {
            text: check.valid
              ? `Hợp lệ · Bấm Gửi ôm${selectedCards.length > 1 ? ` (${selectedCards.length} lá)` : ''}!`
              : check.reason ?? 'Phải chọn lá cùng cấp đang có trên bàn',
            valid: check.valid,
          };
        }
        return {
          text: bc.pileOnDone.includes(myIdx)
            ? 'Bạn đã chọn Không gửi · Đang chờ người khác'
            : 'Chọn 1 hoặc nhiều lá cùng cấp để Gửi ôm, hoặc bấm Xong',
          valid: null,
        };
      }
      if (isBcDefender) {
        if (bc.allyFeedSeatIndex != null && bc.allyFeedStage === 'asking') {
          const askerName = room.seats[bc.allyFeedSeatIndex]?.name ?? 'Đồng đội';
          return {
            text: `${askerName} đang hỏi muốn tấn bạn để xả bài — hãy chọn Đồng ý hoặc Từ chối ở giữa bàn`,
            valid: null,
          };
        }
        if (undefendedBouts.length === 0) {
          return { text: 'Bạn đã đỡ hết! Đang chờ phe tấn công...', valid: true };
        }
        if (defensePairs.length === 0) {
          return {
            text:
              undefendedBouts.length > 1
                ? `Bị tấn ${undefendedBouts.length} lá! Chọn lá trên sân rồi chọn bài đỡ cùng màu (hoặc Ôm bài)`
                : 'Bạn đang bị tấn! Chọn lá đỡ hoặc bấm Ôm bài',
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
      if (isMyAllyCanAsk) {
        return {
          text: canMyAllyFeedMatch
            ? 'Đồng đội đã đỡ hết! Bấm «Hỏi tấn đồng đội» nếu muốn xả bài (mở lại lượt đối thủ), hoặc bấm «Kết thúc đợt»'
            : 'Không có lá trùng cấp để tấn đồng đội — bấm «Kết thúc đợt» (hệ thống luôn hỏi để giữ kín bài)',
          valid: null,
        };
      }
      if (isMyAllyAsking) {
        return {
          text: 'Đang chờ đồng đội trả lời Đồng ý hoặc Từ chối...',
          valid: null,
        };
      }
      if (isMyAllyApproved) {
        if (selectedCards.length >= 1) {
          const check = canAttackBaiChuCards(
            selectedCards,
            bc.bouts,
            bc.pileOnCards,
            defenderCardCount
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
      if (isMyActiveAttack) {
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
        if (bc.bouts.length > 0 && !canAttackerAddMore) {
          return {
            text: isMyCoAttackDone
              ? 'Đã báo Xong lượt · Đang chờ đồng đội tấn hoặc xong lượt...'
              : 'Không còn lá cùng cấp — bấm «Xong lượt» (hoặc nhấp đúp lá nhô lên nếu có)',
            valid: null,
          };
        }
        return {
          text:
            bc.bouts.length === 0
              ? `Mở đợt (tối đa ${attackSlotsLeft} lá)`
              : isMyCoAttackDone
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
        if (bc.bouts.some((b) => !b.defense)) {
          return { text: 'Đợi đối thủ đỡ hoặc ôm...', valid: null };
        }
        return {
          text: bc.teamCoAttackOpen === false ? 'Theo thứ tự · Đợi đồng đội' : 'Đợi lượt tấn mở đợt...',
          valid: null,
        };
      }
      return { text: 'Đợi lượt tấn công / phòng thủ...', valid: null };
    }

    if (room.mode === 'phom') {
      if (!phomAnalysis) return null;
      const pts = calcPhomPoints(phomAnalysis.deadwood);
      const turnOwner = room.turnSeatIndex !== null ? room.seats[room.turnSeatIndex]?.name : '';
      const stepText = !isMyTurn
        ? `Đợi lượt ${turnOwner}`
        : room.phomPhase === 'draw'
          ? 'Bốc Nọc hoặc Ăn bài'
          : 'Chọn 1 lá rác để đánh';
      return {
        text: `${phomAnalysis.melds.length} Phỏm · ${pts} điểm lẻ · ${stepText}`,
        valid: phomAnalysis.melds.length > 0 ? true : null,
      };
    }

    if (selectedCards.length === 0) {
      if (isMyTurn) {
        return {
          text:
            room.currentTrick.length === 0
              ? 'Lượt của bạn · Chọn bài đánh mở vòng'
              : 'Lượt của bạn · Chọn bài lớn hơn hoặc Bỏ lượt',
          valid: null,
        };
      }
      const turnName = room.turnSeatIndex !== null ? room.seats[room.turnSeatIndex]?.name : '';
      return turnName ? { text: `Đang tới lượt ${turnName}`, valid: null } : null;
    }

    const prev =
      room.currentTrick.length > 0 && room.lastPlaySeatIndex !== myIdx ? room.currentTrick : null;
    const res =
      room.mode === 'tlmn' ? canBeatTlmn(selectedCards, prev) : canBeatSam(selectedCards, prev);
    if (!res.combo) return { text: 'Bộ bài chưa hợp lệ', valid: false };
    if (!res.valid) return { text: `${res.combo.label} · Chưa thắng được bài trên bàn`, valid: false };
    return {
      text: res.isChop ? `${res.combo.label} · CHẶT ĐƯỢC!` : `${res.combo.label} · Hợp lệ`,
      valid: true,
    };
  }, [room, bc, isMyActiveAttack, isMyCoAttackDone, isMyAllyCanAsk, canMyAllyFeedMatch, isMyAllyAsking, isMyAllyApproved, canAttackerAddMore, isBcDefender, isBcAttackerTeam, defenderCardCount, attackSlotsLeft, canThrowSimultaneous, undefendedBouts, defensePairs.length, isMyTurn, myIdx, phomAnalysis, selectedCards]);

  const baiChuPlayableIds = useMemo(() => {
    if (room.mode !== 'baichu' || !bc || bc.finishReveal || isSpectator) return null;
    return getPlayableBaiChuCardIds({
      hand: myCards,
      trumpSuit: bc.trumpSuit,
      bouts: bc.bouts,
      pileOnCards: bc.pileOnCards,
      isAttacking: (isMyActiveAttack && !isMyCoAttackDone) || isMyAllyApproved,
      isDefending: isBcDefender,
      isTakingSender: isBcTakingParticipant,
      defenderCardCount: attackSlotsLeft,
      targetBoutId: activeTargetBout?.id ?? null,
      pairedBoutIds,
      pairedCardIds: new Set(defensePairs.map((p) => p.cardId)),
    });
  }, [
    room.mode,
    bc,
    isSpectator,
    myCards,
    isMyActiveAttack,
    isMyCoAttackDone,
    isMyAllyApproved,
    isBcDefender,
    isBcTakingParticipant,
    attackSlotsLeft,
    activeTargetBout?.id,
    pairedBoutIds,
    defensePairs,
  ]);

  const handleQuickPlayCard = (cardId: string) => {
    if (isSpectator || room.phase !== 'playing') return;
    const card = myCards.find((c) => c.id === cardId);
    if (!card) return;

    if (room.mode === 'baichu' && bc && !bc.finishReveal) {
      if (isBcDefender && bc.trumpSuit) {
        if (defensePairs.some((p) => p.cardId === cardId)) {
          emitAck('baichu:defend', { defenses: defensePairs });
          setDefensePairs([]);
          setSelectedBoutId(null);
          return;
        }
        if (undefendedBouts.length === 1 && canDefendBaiChu(undefendedBouts[0].attack, card, bc.trumpSuit)) {
          emitAck('baichu:defend', {
            defenses: [{ boutId: undefendedBouts[0].id, cardId }],
          });
          setDefensePairs([]);
          setSelectedBoutId(null);
          return;
        }
        return;
      }
      if (isBcTakingParticipant) {
        if (canPileOnBaiChuCards([card], bc.bouts, bc.pileOnCards).valid) {
          emitAck('baichu:pile-on', { cardIds: [cardId] });
          setSelectedIds(new Set());
        }
        return;
      }
      if (isMyActiveAttack || isMyAllyApproved) {
        if (canAttackBaiChuCards([card], bc.bouts, bc.pileOnCards, attackSlotsLeft).valid) {
          emitAck('baichu:attack', { cardIds: [cardId] });
          setSelectedIds(new Set());
        }
      }
      return;
    }

    if (!isMyTurn || room.samDecisionPending) return;
    if (room.mode === 'phom') {
      if (room.phomPhase === 'discard') {
        emitAck('phom:discard', { cardId });
        setSelectedIds(new Set());
      }
      return;
    }
    const prev =
      room.currentTrick.length > 0 && room.lastPlaySeatIndex !== myIdx ? room.currentTrick : null;
    const ok =
      room.mode === 'tlmn' ? canBeatTlmn([card], prev).valid : canBeatSam([card], prev).valid;
    if (ok) {
      emitAck('game:play', { cardIds: [cardId] });
      setSelectedIds(new Set());
    }
  };

  const canPlaySelected = useMemo(() => {
    if (room.mode === 'baichu' && bc) {
      if (isBcDefender) {
        return bc.phase === 'playing' && defensePairs.length > 0;
      }
      if (selectedCards.length === 0) return false;
      if (bc.phase === 'taking' && isBcTakingParticipant) {
        return canPileOnBaiChuCards(selectedCards, bc.bouts, bc.pileOnCards).valid;
      }
      if (bc.phase !== 'playing') return false;
      if (isMyActiveAttack || isMyAllyApproved) {
        return canAttackBaiChuCards(selectedCards, bc.bouts, bc.pileOnCards, attackSlotsLeft).valid;
      }
      return false;
    }
    if (!isMyTurn || room.samDecisionPending) return false;
    if (room.mode === 'phom') return room.phomPhase === 'discard' && selectedCards.length === 1;
    if (selectedCards.length === 0) return false;
    const prev =
      room.currentTrick.length > 0 && room.lastPlaySeatIndex !== myIdx ? room.currentTrick : null;
    return room.mode === 'tlmn'
      ? canBeatTlmn(selectedCards, prev).valid
      : canBeatSam(selectedCards, prev).valid;
  }, [isMyTurn, room, bc, isBcTakingParticipant, isBcDefender, isMyActiveAttack, isMyAllyApproved, attackSlotsLeft, defensePairs.length, myIdx, selectedCards]);

  const canPass =
    room.mode !== 'phom' &&
    isMyTurn &&
    !room.samDecisionPending &&
    room.currentTrick.length > 0 &&
    room.lastPlaySeatIndex !== myIdx;

  /* ========================================================================
   * SOCKET ACTION HANDLERS
   * ====================================================================== */

  const emitAck = (event: string, payload?: unknown) => {
    cardSfx.unlock();
    const cb = (res?: { ok?: boolean; error?: string }) => {
      if (res && res.ok === false && res.error) onNotify(res.error);
    };
    if (payload !== undefined) socket.emit(event, payload, cb);
    else socket.emit(event, cb);
  };

  const handleToggleMic = async () => {
    cardSfx.unlock();
    if (isSpectator) {
      onNotify('Chỉ 4 người đang ngồi chơi mới có thể bật Mic thoại.');
      return;
    }
    const mgr = voiceRef.current;
    if (!mgr) return;

    if (!mgr.isJoined()) {
      const res = await mgr.joinVoice(socket, user.id, user.token);
      if (!res.ok) {
        onNotify(res.error);
        return;
      }
      setVoiceJoined(true);
      setMicMuted(false);
      const st = mgr.getStatus();
      onNotify(
        st.provider.includes('cloudflare')
          ? 'Đã bật Mic thoại (Cloudflare TURN).'
          : 'Đã bật Mic thoại trong phòng.'
      );
      return;
    }

    const nextMuted = !micMuted;
    mgr.setMuted(nextMuted);
    setMicMuted(nextMuted);
  };

  useEffect(() => {
    const mgr = voiceRef.current;
    if (!mgr) return;
    if (isSpectator && mgr.isSessionActive()) {
      mgr.leaveVoice();
      setVoiceJoined(false);
      setMicMuted(false);
    }
  }, [isSpectator]);

  const handleSortHand = () => {
    cardSfx.unlock();
    cardSfx.playCardTap(true);
    const nextGroup = !groupSort;
    setGroupSort(nextGroup);
    let sorted = myCards;
    if (room.mode === 'tlmn') sorted = nextGroup ? sortTlmnByGroup(myCards) : sortTlmn(myCards);
    else if (room.mode === 'sam') sorted = sortSam(myCards);
    else if (room.mode === 'baichu') sorted = sortBaiChu(myCards, bc?.trumpSuit ?? null);
    else {
      const { melds, deadwood } = detectPhomSets(myCards);
      sorted = [...melds.flat(), ...sortPhomBasic(deadwood)];
    }
    setCustomOrderIds(sorted.map((c) => c.id));
  };

  const toggleSelectedSuggestion = (cardIdsToSuggest: string[]): boolean => {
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
    if (room.mode === 'baichu' && bc && bc.trumpSuit) {
      if (isBcDefender && undefendedBouts.length > 0) {
        if (defensePairs.length > 0) {
          setDefensePairs([]);
          setSelectedBoutId(null);
          cardSfx.playCardTap(false);
          return;
        }
        const res = findOptimalBaiChuDefensePairs(
          myCards,
          undefendedBouts,
          bc.trumpSuit,
          getTableRankSet(bc.bouts, bc.pileOnCards),
          room.nocCount
        );
        if (res.pairs.length > 0) {
          setDefensePairs(res.pairs);
          setSelectedBoutId(null);
          cardSfx.playCardTap(true);
        }
        return;
      }
      let suggested: typeof myCards = [];
      if (bc.phase === 'taking' && isBcTakingParticipant) {
        suggested = pickBotBaiChuPileOnWave(
          myCards,
          bc.bouts,
          bc.pileOnCards,
          bc.trumpSuit,
          isBcTeamPhase && bc.defenderSeatIndex !== null && getTeamId(myIdx) === getTeamId(bc.defenderSeatIndex)
        );
      } else if (isMyActiveAttack || isMyAllyApproved) {
        suggested = pickBotBaiChuAttackWave(
          myCards,
          bc.bouts,
          bc.pileOnCards,
          bc.trumpSuit,
          attackSlotsLeft
        );
      }
      if (suggested.length > 0) {
        toggleSelectedSuggestion(suggested.map((c) => c.id));
      }
      return;
    }
    if (room.mode === 'phom') {
      const discard = pickBotPhomDiscard(myCards, seatBottom?.eatenIds ?? []);
      if (discard) {
        toggleSelectedSuggestion([discard.id]);
      }
      return;
    }
    if (room.mode !== 'tlmn' && room.mode !== 'sam') return;
    const prev =
      room.currentTrick.length > 0 && room.lastPlaySeatIndex !== myIdx ? room.currentTrick : null;
    const suggestion = pickBotMove(myCards, prev, room.mode);
    if (suggestion) {
      toggleSelectedSuggestion(suggestion.map((c) => c.id));
    } else if (canPass) {
      emitAck('game:pass');
    }
  };

  const handlePlay = () => {
    if (!canPlaySelected) return;
    if (room.mode === 'baichu' && bc) {
      if (isBcDefender && defensePairs.length > 0) {
        emitAck('baichu:defend', { defenses: defensePairs });
        setDefensePairs([]);
        setSelectedBoutId(null);
        return;
      }
      const cardIds = selectedCards.map((c) => c.id);
      if (bc.phase === 'taking' && isBcTakingParticipant) {
        emitAck('baichu:pile-on', { cardIds });
      } else if (isMyActiveAttack || isMyAllyApproved) {
        emitAck('baichu:attack', { cardIds });
      }
      setSelectedIds(new Set());
      return;
    }
    if (room.mode === 'phom') {
      emitAck('phom:discard', { cardId: selectedCards[0].id });
      setSelectedIds(new Set());
      return;
    }
    emitAck('game:play', { cardIds: selectedCards.map((c) => c.id) });
    setSelectedIds(new Set());
  };

  // Desktop keyboard shortcuts (S, G/H, Space/Enter, X/Q, F, B, Esc)
  const shortcutRef = useRef<((e: KeyboardEvent) => void) | null>(null);
  shortcutRef.current = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    if (room.phase !== 'playing' || isSpectator || chatOpen || leaveConfirmOpen) return;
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
        room.mode === 'baichu'
          ? isMyActiveAttack || isMyAllyApproved || isBcDefender || isBcTakingParticipant
          : isMyTurn;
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
    if (key === 'f' && room.mode === 'baichu' && isMyAllyCanAsk && canMyAllyFeedMatch) {
      e.preventDefault();
      emitAck('baichu:ally-ask');
      return;
    }
    if (key === ' ' || key === 'enter') {
      if (target && target.tagName === 'BUTTON' && key === 'enter') return;
      if (canPlaySelected) {
        e.preventDefault();
        handlePlay();
      } else if (room.mode === 'phom' && isMyTurn && room.phomPhase === 'draw' && room.nocCount > 0) {
        e.preventDefault();
        emitAck('phom:draw');
      }
      return;
    }
    if (key === 'x' || key === 'q') {
      if (room.mode === 'baichu' && bc) {
        if (isBcDefender && bc.bouts.some((b) => !b.defense)) {
          e.preventDefault();
          emitAck('baichu:take');
        } else if (
          isMyActiveAttack &&
          !isMyCoAttackDone &&
          bc.bouts.length > 0 &&
          undefendedCount === 0
        ) {
          e.preventDefault();
          emitAck('baichu:done-attack');
        } else if (isMyAllyCanAsk || isMyAllyApproved) {
          e.preventDefault();
          emitAck('baichu:done-attack');
        } else if (isBcTakingParticipant && !bc.pileOnDone.includes(myIdx)) {
          e.preventDefault();
          emitAck('baichu:done-pile');
        }
      } else if (canPass) {
        e.preventDefault();
        emitAck('game:pass');
      }
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => shortcutRef.current?.(e);
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const toSeatDisplay = (s: ClientSeatView | null, teamBadge?: { label: string; tone: 'ally' | 'enemy' | 'done' }) =>
    s
      ? {
          name: s.name,
          initials: s.initials,
          accent: s.accent,
          score: s.score,
          matchPoints: s.matchPoints,
          cardCount: s.cardCount,
          revealedCards:
            (isSpectator && room.matchSettings?.allowSpectatorReveal) || room.phase === 'ended'
              ? s.cards
              : undefined,
          passed: s.passed,
          declaredSam: s.declaredSam,
          isSpeaking: s.isSpeaking,
          isBot: s.isBot,
          botControlled: s.botControlled,
          isHost: s.isHost,
          isReady: s.isReady,
          connected: s.connected,
          voiceJoined: s.voiceJoined,
          micMuted: s.micMuted,
          teamBadge,
        }
      : null;

  const getTeamBadge = (seatIdx: number, tone: 'ally' | 'enemy') => {
    if (room.mode !== 'baichu') return undefined;
    const rankPos = bc?.finishOrder.indexOf(seatIdx) ?? -1;
    if (rankPos !== -1) {
      return { label: `Về #${rankPos + 1}`, tone: 'done' as const };
    }
    if (bc?.isOneVsOne) {
      return { label: 'Đối thủ', tone: 'enemy' as const };
    }
    if (bc && bc.finishOrder.length > 0) {
      return { label: 'Độc lập', tone: 'enemy' as const };
    }
    return { label: tone === 'ally' ? 'Đồng đội' : 'Đối thủ', tone };
  };

  const bottomEvaluation = useMemo(() => {
    if (room.mode === 'tlmn') return evaluateTlmnCombo(selectedCards);
    if (room.mode === 'sam') return evaluateSamCombo(selectedCards);
    return null;
  }, [room.mode, selectedCards]);

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/?room=${room.code}`);
      onNotify(`Đã chép link mời phòng ${room.code}`);
    } catch {
      onNotify(`Mã phòng: ${room.code}`);
    }
  };

  return (
    <LayoutGroup>
      <div className={`app-shell theme-${theme} relative flex flex-col overflow-hidden bg-[#06090f]`}>
        <FxCanvas fxEvent={visibleFx} />
        <MobileLandscapeGuard
          dismissed={portraitDismissed}
          onDismiss={() => setPortraitDismissed(true)}
        />
        <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_50%_35%,rgba(229,190,103,0.08),transparent_65%)]" />

        <TopBar
          mode={room.mode}
          theme={theme}
          fourColor={fourColor}
          sfxMuted={sfxMuted}
          micEnabled={voiceJoined && !micMuted}
          online={{
            roomCode: room.code,
            unreadChat,
            voiceJoined,
            micMuted,
            isSpectator,
            spectatorCount: room.spectators.length,
            matchTargetLabel: formatMatchTargetLabel(room.matchSettings),
            onLeaveRoom: () => setLeaveConfirmOpen(true),
            onToggleChat: () => {
              setChatOpen((v) => !v);
              setUnreadChat(0);
            },
            onCopyCode: () => void handleCopyCode(),
          }}
          onToggleMic={() => void handleToggleMic()}
          onToggleSfx={onToggleSfx}
          onChangeTheme={onChangeTheme}
          onToggleFourColor={onToggleFourColor}
          onNotify={onNotify}
        />

        <motion.main
          key={shakeSeq}
          animate={shakeSeq > 0 ? { x: [0, -4, 4, -2, 2, 0], y: [0, 3, -3, 1, 0] } : { x: 0, y: 0 }}
          transition={{ duration: 0.2 }}
          className="relative mx-auto my-1.5 flex min-h-0 w-[calc(100%-12px)] max-w-[1160px] flex-1 flex-col justify-between overflow-hidden rounded-[28px] sm:my-2.5 sm:w-[calc(100%-28px)] sm:rounded-[48px] short:my-1 mland:my-1 mland:w-[calc(100%-12px)] mland:rounded-[30px] table-rail-rim felt-table"
        >
          <div className="felt-weave pointer-events-none absolute inset-0" />
          <div className="table-inner-stitch pointer-events-none absolute inset-2.5 rounded-[20px] sm:inset-4 sm:rounded-[38px] short:inset-2 mland:inset-1.5 mland:rounded-[24px]" />

          {room.phase === 'playing' && room.mode === 'baichu' && bc && (
            <BaiChuAttackFxOverlay
              baiChu={bc}
              viewerSeatIndex={myIdx}
              seatCardCounts={seatCardCounts}
              seatNames={room.seats.map((s) =>
                s ? (s.botControlled ? `${s.name} (Bot hộ)` : s.name) : null
              )}
            />
          )}

          {!isSpectator &&
            room.phase === 'playing' &&
            room.mode === 'baichu' &&
            bc &&
            (bc.phase === 'playing' || bc.phase === 'taking') && (
              <BaiChuTacticalDock
                showCoAttack={isBcTeamPhase}
                coAttackEnabled={bc.myCoAttackEnabled ?? true}
                onToggleCoAttack={() =>
                  emitAck('baichu:set-co-attack', { enabled: !(bc.myCoAttackEnabled ?? true) })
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
            )}

          {room.phase === 'playing' &&
            room.mode === 'baichu' &&
            bc &&
            (bc.phase === 'playing' || bc.phase === 'taking') && (
              <div
                className={`pointer-events-none absolute left-2.5 z-20 sm:left-3 ${
                  isSpectator
                    ? 'top-2.5 mland:top-10'
                    : 'top-11 sm:top-11 mland:top-[70px]'
                }`}
              >
                <BaiChuCornerStatus
                  baiChu={bc}
                  mySeatIndex={isSpectator ? -1 : myIdx}
                  seatNames={room.seats.map((s) =>
                    s ? (s.botControlled ? `${s.name} (Bot hộ)` : s.name) : null
                  )}
                  seatCardCounts={seatCardCounts}
                  minimalHud={minimalHud}
                />
              </div>
            )}

          {/* Top-Right Corner: Turn Timer + Bai Chu Nọc Stack & Trump */}
          {((turnSecondsLeft !== null && room.phase === 'playing') ||
            (room.phase === 'playing' && room.mode === 'baichu' && bc)) && (
            <div className="pointer-events-none absolute right-2.5 top-2.5 z-20 flex flex-col items-end gap-1.5 sm:right-3.5 sm:top-3 mland:right-2.5 mland:top-1.5">
              {turnSecondsLeft !== null && room.phase === 'playing' && (
                <div
                  className={`flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold shadow backdrop-blur-md mland:text-[10px] ${
                    turnSecondsLeft <= 5
                      ? 'animate-pulse border-rose-400/80 bg-rose-950/90 text-rose-200'
                      : 'border-amber-300/50 bg-black/65 text-amber-200'
                  }`}
                >
                  <Clock className="h-3 w-3" />
                  <span>{turnSecondsLeft}s</span>
                </div>
              )}
              {room.phase === 'playing' && room.mode === 'baichu' && bc && (
                <BaiChuNocCorner
                  baiChu={bc}
                  nocCount={room.nocCount}
                  fourColor={fourColor}
                  minimalHud={minimalHud}
                />
              )}
            </div>
          )}

          {/* Live Match Scoreboard Strip */}
          {!socketConnected && (
            <div className="pointer-events-none relative z-30 mx-auto mt-1 flex items-center gap-1.5 rounded-full border border-rose-400/70 bg-rose-950/95 px-3 py-0.5 text-[10px] font-extrabold text-rose-100 shadow-lg backdrop-blur-md">
              <WifiOff className="h-3 w-3 animate-pulse text-rose-300" />
              <span>Mất kết nối mạng — đang tự động kết nối lại...</span>
            </div>
          )}

          {room.phase !== 'waiting' && (
            <div className="pointer-events-none relative z-20 mx-auto mt-1 flex max-w-[92%] shrink-0 flex-wrap items-center justify-center gap-1.5 rounded-full border border-amber-300/25 bg-black/55 px-3 py-0.5 text-[10px] font-bold text-amber-100 backdrop-blur-md short:mt-0.5 short:py-0 short:text-[9px] mland:mt-0.5 mland:py-0 mland:text-[9px]">
              <Trophy className="h-3 w-3 text-amber-300" />
              <span>Ván {Math.max(1, room.matchRoundNumber)}</span>
              <span className="text-stone-500">·</span>
              {room.mode === 'baichu' && bc && !bc.isOneVsOne ? (
                <span>
                  <strong className="text-amber-200">Vàng {room.matchTeamPoints[0]}</strong>
                  {' – '}
                  <strong className="text-sky-200">{room.matchTeamPoints[1]} Lam</strong>
                </span>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  {room.seats
                    .filter((s): s is ClientSeatView => s !== null)
                    .map((s) => (
                      <span key={s.seatIndex} className="text-stone-200">
                        {s.name.split(' ').slice(-1)[0]}:{' '}
                        <strong className="text-amber-300">{s.matchPoints}</strong>
                      </span>
                    ))}
                </div>
              )}
              <span className="text-stone-500">·</span>
              <span className="text-emerald-300">{formatMatchTargetLabel(room.matchSettings)}</span>
            </div>
          )}

          {room.phase === 'playing' && room.seats.some((s) => s?.botControlled) && (
            <div className="pointer-events-none relative z-20 mx-auto mt-1 flex items-center gap-1.5 rounded-full border border-cyan-300/60 bg-cyan-950/90 px-3 py-0.5 text-[10px] font-extrabold text-cyan-200 shadow-md backdrop-blur-md mland:text-[9px]">
              <Bot className="h-3 w-3 text-cyan-300" />
              <span>
                Bot đang đánh thay:{' '}
                {room.seats
                  .filter((s): s is ClientSeatView => Boolean(s?.botControlled))
                  .map((s) => s.name)
                  .join(', ')}
              </span>
            </div>
          )}

          {/* TOP SEAT */}
          <div className="relative z-10 flex w-full shrink-0 justify-center pt-1.5 sm:pt-2.5 short:pt-0.5 mland:pt-0.5">
            {(room.phase === 'waiting' || seatTop) && (
              <OpponentSeat
                seat={toSeatDisplay(seatTop, getTeamBadge((myIdx + 2) % 4, 'ally'))}
                isTurn={
                  room.phase === 'playing' &&
                  (room.mode === 'baichu'
                    ? isBaiChuSeatActingNow(bc, (myIdx + 2) % 4, seatCardCounts)
                    : room.turnSeatIndex === (myIdx + 2) % 4)
                }
                isWaiting={room.phase === 'waiting'}
                mode={room.mode}
                matchTargetPoints={room.matchSettings?.targetPoints ?? null}
                turnLimitSec={room.timeSettings.turnTimeLimitSec}
                turnEndsAt={room.turnEndsAt}
                fourColor={fourColor}
                micEnabled={Boolean(seatTop?.voiceJoined)}
                layoutPosition="top"
                combatRole={
                  room.mode === 'baichu'
                    ? getBaiChuSeatCombatRole(bc, (myIdx + 2) % 4, seatCardCounts)
                    : null
                }
                hasUndefendedThreat={Boolean(bc && bc.phase === 'playing' && bc.bouts.some((b) => !b.defense))}
                canRemoveBot={isHost && room.phase === 'waiting'}
                onRemoveBot={() => emitAck('room:remove-bot', { seatIndex: (myIdx + 2) % 4 })}
                canEnableBotTakeover={isHost && room.phase === 'playing'}
                onEnableBotTakeover={() => emitAck('room:bot-takeover', { seatIndex: (myIdx + 2) % 4 })}
                emptyLabel={isSpectator ? 'Ngồi ghế này' : 'Chuyển sang'}
                emptyTeamBadge={
                  room.mode === 'baichu'
                    ? {
                        label: ((myIdx + 2) % 4) % 2 === 0 ? 'Đội Vàng' : 'Đội Lam',
                        tone: ((myIdx + 2) % 4) % 2 === 0 ? 'gold' : 'sky',
                      }
                    : undefined
                }
                canSitOrMoveHere={room.phase === 'waiting'}
                onSitOrMoveHere={() =>
                  emitAck('room:move-seat', { targetSeatIndex: (myIdx + 2) % 4 })
                }
                canSwapHere={room.phase === 'waiting' && !isSpectator && Boolean(seatTop)}
                swapButtonLabel={seatTop?.isBot || isHost ? 'Đổi chỗ' : 'Xin đổi'}
                onSwapHere={() => emitAck('room:swap-seat', { toSeatIndex: (myIdx + 2) % 4 })}
              />
            )}
          </div>

          {/* MIDDLE BAND */}
          <div className="relative z-10 flex min-h-0 flex-1 items-center justify-between px-1.5 sm:px-5">
            <div className="shrink-0">
              {(room.phase === 'waiting' || seatLeft) && (
                <OpponentSeat
                  seat={toSeatDisplay(seatLeft, getTeamBadge((myIdx + 3) % 4, 'enemy'))}
                  isTurn={
                    room.phase === 'playing' &&
                    (room.mode === 'baichu'
                      ? isBaiChuSeatActingNow(bc, (myIdx + 3) % 4, seatCardCounts)
                      : room.turnSeatIndex === (myIdx + 3) % 4)
                  }
                  isWaiting={room.phase === 'waiting'}
                  mode={room.mode}
                  matchTargetPoints={room.matchSettings?.targetPoints ?? null}
                  turnLimitSec={room.timeSettings.turnTimeLimitSec}
                  turnEndsAt={room.turnEndsAt}
                  fourColor={fourColor}
                  micEnabled={Boolean(seatLeft?.voiceJoined)}
                  layoutPosition="left"
                  combatRole={
                    room.mode === 'baichu'
                      ? getBaiChuSeatCombatRole(bc, (myIdx + 3) % 4, seatCardCounts)
                      : null
                  }
                  hasUndefendedThreat={Boolean(bc && bc.phase === 'playing' && bc.bouts.some((b) => !b.defense))}
                  canRemoveBot={isHost && room.phase === 'waiting'}
                  onRemoveBot={() => emitAck('room:remove-bot', { seatIndex: (myIdx + 3) % 4 })}
                  canEnableBotTakeover={isHost && room.phase === 'playing'}
                  onEnableBotTakeover={() => emitAck('room:bot-takeover', { seatIndex: (myIdx + 3) % 4 })}
                  emptyLabel={isSpectator ? 'Ngồi ghế này' : 'Chuyển sang'}
                  emptyTeamBadge={
                    room.mode === 'baichu'
                      ? {
                          label: ((myIdx + 3) % 4) % 2 === 0 ? 'Đội Vàng' : 'Đội Lam',
                          tone: ((myIdx + 3) % 4) % 2 === 0 ? 'gold' : 'sky',
                        }
                      : undefined
                  }
                  canSitOrMoveHere={room.phase === 'waiting'}
                  onSitOrMoveHere={() =>
                    emitAck('room:move-seat', { targetSeatIndex: (myIdx + 3) % 4 })
                  }
                  canSwapHere={room.phase === 'waiting' && !isSpectator && Boolean(seatLeft)}
                  swapButtonLabel={seatLeft?.isBot || isHost ? 'Đổi chỗ' : 'Xin đổi'}
                  onSwapHere={() => emitAck('room:swap-seat', { toSeatIndex: (myIdx + 3) % 4 })}
                />
              )}
            </div>

            <div className="flex h-full min-h-0 min-w-0 flex-1 items-center justify-center px-1 sm:px-4">
              {room.phase === 'waiting' ? (
                <WaitingRoomOverlay
                  room={room}
                  isHost={isHost}
                  myReady={Boolean(seatBottom?.isReady)}
                  onSetMode={(m: GameMode) => emitAck('room:set-mode', { mode: m })}
                  onSetTimeSettings={(timeSettings) =>
                    emitAck('room:set-settings', { timeSettings })
                  }
                  onSetMatchSettings={(matchSettings) =>
                    emitAck('room:set-settings', { matchSettings })
                  }
                  onResetMatch={() => emitAck('room:reset-match')}
                  onSitDown={() => emitAck('room:sit-down')}
                  onStepDownToSpectator={() => emitAck('room:to-spectator')}
                  onToggleReady={() => emitAck('room:ready')}
                  onAddBot={() => emitAck('room:add-bot')}
                  onStartGame={() => emitAck('room:start')}
                  onMoveSeat={(targetSeatIndex) => emitAck('room:move-seat', { targetSeatIndex })}
                  onSwapSeat={(fromSeatIndex, toSeatIndex) =>
                    emitAck('room:swap-seat', { fromSeatIndex, toSeatIndex })
                  }
                  onRespondSwap={(accept) => emitAck('room:respond-swap', { accept })}
                  onShuffleTeams={() => emitAck('room:shuffle-teams')}
                />
              ) : room.mode === 'baichu' && bc ? (
                <BaiChuCenter
                  baiChu={bc}
                  mySeatIndex={isSpectator ? -1 : myIdx}
                  viewerSeatIndex={myIdx}
                  nocCount={room.nocCount}
                  roundKey={room.roundKey}
                  fourColor={fourColor}
                  seatNames={room.seats.map((s) =>
                    s ? (s.botControlled ? `${s.name} (Bot hộ)` : s.name) : null
                  )}
                  seatCardCounts={seatCardCounts}
                  selectedBoutId={activeTargetBout?.id ?? null}
                  boutPairMap={isBcDefender ? boutPairMap : undefined}
                  fxEvent={visibleFx}
                  minimalHud={minimalHud}
                  onSelectBout={handleSelectBout}
                  onReadyDraw={() => emitAck('baichu:ready-draw')}
                  onPickDraw={(num) => emitAck('baichu:pick-draw', { number: num })}
                  onChooseDirection={(dir) => emitAck('baichu:choose-dir', { direction: dir })}
                  onCedeToTeammate={() => emitAck('baichu:cede-first')}
                  onTeammateChoice={(choice) => emitAck('baichu:teammate-choice', { choice })}
                  onAllyRespond={(accept) => emitAck('baichu:ally-respond', { accept })}
                />
              ) : (
                <TableCenter
                  mode={room.mode}
                  roundKey={room.roundKey}
                  fourColor={fourColor}
                  currentTrick={room.currentTrick}
                  previousTrick={room.previousTrick}
                  lastPlayerName={
                    room.lastPlaySeatIndex !== null
                      ? (() => {
                          const lp = room.seats[room.lastPlaySeatIndex];
                          return lp ? (lp.botControlled ? `${lp.name} (Bot hộ)` : lp.name) : null;
                        })()
                      : null
                  }
                  nocCount={room.nocCount}
                  phomPhase={room.phomPhase}
                  phomDiscards={{
                    top: seatTop?.discards ?? [],
                    left: upstreamSeat?.discards ?? [],
                    right: seatRight?.discards ?? [],
                    bottom: seatBottom?.discards ?? [],
                    bottomMelds: seatBottom?.melds ?? [],
                    leftLabel: upstreamSeat ? upstreamSeat.name : 'Cửa trên',
                  }}
                  canEatLeft={canEatUpstream}
                  onDrawNoc={() => emitAck('phom:draw')}
                  onEatLeft={() => emitAck('phom:eat')}
                  fxEvent={visibleFx}
                />
              )}
            </div>

            <div className="shrink-0">
              {(room.phase === 'waiting' || seatRight) && (
                <OpponentSeat
                  seat={toSeatDisplay(seatRight, getTeamBadge((myIdx + 1) % 4, 'enemy'))}
                  isTurn={
                    room.phase === 'playing' &&
                    (room.mode === 'baichu'
                      ? isBaiChuSeatActingNow(bc, (myIdx + 1) % 4, seatCardCounts)
                      : room.turnSeatIndex === (myIdx + 1) % 4)
                  }
                  isWaiting={room.phase === 'waiting'}
                  mode={room.mode}
                  matchTargetPoints={room.matchSettings?.targetPoints ?? null}
                  turnLimitSec={room.timeSettings.turnTimeLimitSec}
                  turnEndsAt={room.turnEndsAt}
                  fourColor={fourColor}
                  micEnabled={Boolean(seatRight?.voiceJoined)}
                  layoutPosition="right"
                  combatRole={
                    room.mode === 'baichu'
                      ? getBaiChuSeatCombatRole(bc, (myIdx + 1) % 4, seatCardCounts)
                      : null
                  }
                  hasUndefendedThreat={Boolean(bc && bc.phase === 'playing' && bc.bouts.some((b) => !b.defense))}
                  canRemoveBot={isHost && room.phase === 'waiting'}
                  onRemoveBot={() => emitAck('room:remove-bot', { seatIndex: (myIdx + 1) % 4 })}
                  canEnableBotTakeover={isHost && room.phase === 'playing'}
                  onEnableBotTakeover={() => emitAck('room:bot-takeover', { seatIndex: (myIdx + 1) % 4 })}
                  emptyLabel={isSpectator ? 'Ngồi ghế này' : 'Chuyển sang'}
                  emptyTeamBadge={
                    room.mode === 'baichu'
                      ? {
                          label: ((myIdx + 1) % 4) % 2 === 0 ? 'Đội Vàng' : 'Đội Lam',
                          tone: ((myIdx + 1) % 4) % 2 === 0 ? 'gold' : 'sky',
                        }
                      : undefined
                  }
                  canSitOrMoveHere={room.phase === 'waiting'}
                  onSitOrMoveHere={() =>
                    emitAck('room:move-seat', { targetSeatIndex: (myIdx + 1) % 4 })
                  }
                  canSwapHere={room.phase === 'waiting' && !isSpectator && Boolean(seatRight)}
                  swapButtonLabel={seatRight?.isBot || isHost ? 'Đổi chỗ' : 'Xin đổi'}
                  onSwapHere={() => emitAck('room:swap-seat', { toSeatIndex: (myIdx + 1) % 4 })}
                />
              )}
            </div>
          </div>

          {/* SAM DECISION PROMPT */}
          <AnimatePresence>
            {!isSpectator &&
              room.phase === 'playing' &&
              room.mode === 'sam' &&
              room.samDecisionPending &&
              !room.samDeclinedIds.includes(user.id) && (
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 8 }}
                  className="relative z-20 mx-auto mb-1 flex items-center gap-2 rounded-full border border-amber-300/60 bg-[#180d0c]/90 px-3 py-1.5 shadow-xl backdrop-blur-md"
                >
                  <span className="text-[11px] font-semibold text-amber-100 sm:text-xs">
                    Xin Sâm đánh trước?
                  </span>
                  <button
                    type="button"
                    onClick={() => emitAck('game:sam-decision', { declare: true })}
                    className="interactive-btn rounded-full bg-gradient-to-r from-rose-500 to-amber-500 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-white shadow"
                  >
                    Báo Sâm!
                  </button>
                  <button
                    type="button"
                    onClick={() => emitAck('game:sam-decision', { declare: false })}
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

          {/* BOTTOM HAND (Players) OR SEAT 0 SPECTATOR PREVIEW */}
          <div className="relative z-20 flex shrink-0 flex-col items-center pb-1.5 sm:pb-3 short:pb-1 mland:pb-0.5">
            {isSpectator && room.phase !== 'waiting' && seatBottom && (
              <div className="flex flex-col items-center gap-1 rounded-2xl border border-white/15 bg-black/45 px-3 py-2 backdrop-blur-md mland:py-1">
                <div className="flex items-center gap-2 text-[11px] font-bold text-stone-200 mland:text-[10px]">
                  <span>{seatBottom.name}</span>
                  <span className="text-amber-300">
                    {seatBottom.matchPoints}
                    {room.matchSettings?.targetPoints ? `/${room.matchSettings.targetPoints}` : ''} điểm
                  </span>
                  <span className="rounded-full bg-white/10 px-1.5 py-0.5 text-[10px] text-stone-300">
                    {seatBottom.cardCount} lá
                  </span>
                </div>
                {seatBottom.cardCount > 0 &&
                  ((room.matchSettings?.allowSpectatorReveal || room.phase === 'ended') &&
                  seatBottom.cards.length > 0 ? (
                    <div className="flex flex-wrap items-center justify-center -space-x-3 sm:-space-x-2">
                      {seatBottom.cards.map((c) => (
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
                  ) : (
                    <div className="flex items-center justify-center -space-x-2">
                      {Array.from({ length: Math.min(8, seatBottom.cardCount) }).map((_, i) => (
                        <div
                          key={i}
                          className="aspect-[5/7] w-6 overflow-hidden rounded-[4px] border border-amber-300/40 shadow mland:w-5"
                        >
                          <CardBackPattern />
                        </div>
                      ))}
                    </div>
                  ))}
              </div>
            )}

            {!isSpectator && room.phase !== 'waiting' && myCards.length > 0 && (
              <>
                <BaiChuAutoFinishBanner
                  autoFinish={autoFinish}
                  kind={autoFinishSpec?.kind ?? 'done'}
                  minimalHud={minimalHud}
                />
                <PlayerHand
                  cards={visibleMyCards}
                  selectedIds={selectedIds}
                  cardPairMap={isBcDefender ? cardPairMap : undefined}
                  disableScrub={isBcDefender}
                  meldCardIds={phomAnalysis?.meldCardIds}
                  mode={room.mode}
                  trumpSuit={bc?.trumpSuit ?? null}
                  fourColor={fourColor}
                  roundKey={room.roundKey}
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
                  onToggleCard={(cardId) => {
                  if (room.mode === 'baichu' && isBcDefender && bc?.trumpSuit) {
                    const card = myCards.find((c) => c.id === cardId);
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
                    if (res.error) onNotify(res.error);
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
                }}
                onSetSelection={setSelectedIds}
                onReorderCards={(ids) => setCustomOrderIds(ids)}
                onFlickPlay={handlePlay}
                />
              </>
            )}
          </div>
        </motion.main>

        {/* BOTTOM ACTION DOCK */}
        <footer className="relative z-30 mx-auto flex w-full max-w-[960px] items-center justify-between gap-2 px-2.5 pb-2 pt-0.5 sm:px-5 sm:pb-3 short:pb-1.5 short:pt-0 mland:px-3 mland:pb-1 mland:pt-0">
          {/* Local Player / Spectator Badge */}
          {(() => {
            const bottomRole =
              !isSpectator && room.phase === 'playing' && room.mode === 'baichu'
                ? getBaiChuSeatCombatRole(bc, myIdx, seatCardCounts)
                : null;
            const roleMeta = bottomRole ? COMBAT_ROLE_META[bottomRole] : null;
            return (
              <div
                className={`flex items-center gap-2 rounded-full border bg-black/50 px-2.5 py-1.5 backdrop-blur-md sm:px-3 mland:py-1 ${
                  roleMeta?.acting
                    ? roleMeta.tone === 'rose'
                      ? 'border-rose-400/80 shadow-[0_0_16px_rgba(251,113,133,0.4)]'
                      : roleMeta.tone === 'cyan'
                        ? 'border-cyan-300/80 shadow-[0_0_16px_rgba(34,211,238,0.4)]'
                        : 'border-amber-300/80 shadow-[0_0_16px_rgba(251,191,36,0.4)]'
                    : 'border-white/10'
                }`}
              >
                <div
                  className="relative flex h-7 w-7 items-center justify-center rounded-full border border-amber-300/70 text-[10px] font-extrabold text-white mland:h-6 mland:w-6"
                  style={{ background: (isSpectator ? user.accent : seatBottom?.accent) || user.accent }}
                >
                  {(isSpectator ? user.initials : seatBottom?.initials) || user.initials}
                  {isHost && (
                    <Crown className="absolute -left-1 -top-1 h-3 w-3 rounded-full bg-amber-400 p-[1px] text-stone-950" />
                  )}
                  {voiceJoined && !micMuted && seatBottom?.isSpeaking && (
                    <span className="voice-halo pointer-events-none absolute inset-0 rounded-full border-2 border-emerald-400" />
                  )}
                </div>
                <div className="leading-tight">
                  <div className="flex items-center gap-1 text-[11px] font-bold text-stone-100 sm:text-xs mland:text-[10px]">
                    <span className="max-w-[78px] truncate sm:max-w-[120px]">{user.displayName}</span>
                    {voiceJoined && (micMuted ? <MicOff className="h-3 w-3 text-rose-400" /> : <Mic className="h-3 w-3 text-emerald-400" />)}
                  </div>
                  <p className="text-[10px] font-semibold text-amber-300 mland:text-[9px]">
                    {isSpectator ? (
                      <span className="text-sky-300">Đang xem bàn</span>
                    ) : (
                      <>
                        {seatBottom?.matchPoints ?? 0}
                        {room.matchSettings?.targetPoints ? `/${room.matchSettings.targetPoints}` : ''} điểm
                      </>
                    )}
                  </p>
                </div>
                {bottomRole && roleMeta && (
                  <span
                    className={`hidden items-center gap-1 whitespace-nowrap rounded-full border px-1.5 py-0.5 text-[9px] font-extrabold sm:flex mland:flex mland:text-[8px] ${getCombatPillClass(
                      roleMeta
                    )}`}
                  >
                    <CombatRoleIcon role={bottomRole} className="h-2.5 w-2.5 shrink-0" />
                    <span>{roleMeta.selfLabel}</span>
                  </span>
                )}
            {!isSpectator && voiceStatus?.joined && voiceStatus.totalPeers > 0 && (
              <span
                className={`ml-0.5 rounded-full border px-1.5 py-0.5 text-[9px] font-bold ${
                  voiceStatus.connectedPeers > 0
                    ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-200'
                    : 'border-white/15 bg-white/10 text-stone-300'
                }`}
              >
                {voiceStatus.connectedPeers > 0
                  ? `Thoại · ${voiceStatus.connectedPeers} người`
                  : 'Đang nối...'}
              </span>
            )}
                {voiceStatus?.audioBlocked && (
                  <button
                    type="button"
                    onClick={() => voiceRef.current?.retryBlockedAudio()}
                    className="ml-1 rounded-full border border-amber-300/60 bg-amber-400/20 px-2 py-0.5 text-[10px] font-extrabold text-amber-200 animate-pulse"
                  >
                    Chạm mở loa
                  </button>
                )}
              </div>
            );
          })()}

          {isSpectator ? (
            <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
              <div className="flex items-center gap-1.5 rounded-full border border-sky-400/35 bg-sky-500/15 px-3 py-1.5 text-[11px] font-bold text-sky-200 mland:py-1 mland:text-[10px]">
                <Eye className="h-3.5 w-3.5" />
                <span>
                  Chế độ Xem · {room.matchSettings?.allowSpectatorReveal ? 'Mở bài 4 nhà' : 'Úp bài kín'}
                </span>
              </div>
              {room.phase === 'ended' && room.winner && endedModalDismissed && (
                <button
                  type="button"
                  onClick={() => setEndedModalDismissed(false)}
                  className="interactive-btn flex min-h-[40px] items-center gap-1.5 rounded-full border border-amber-300/50 bg-amber-500/20 px-3.5 py-1.5 text-xs font-bold text-amber-200 mland:min-h-[32px] mland:py-1 mland:text-[11px]"
                >
                  <Award className="h-3.5 w-3.5" />
                  <span>Xem kết quả</span>
                </button>
              )}
              {room.phase !== 'playing' && emptySeatCount > 0 && (
                <button
                  type="button"
                  onClick={() => emitAck('room:sit-down')}
                  className="interactive-btn flex min-h-[40px] items-center gap-1.5 rounded-full bg-gradient-to-r from-[#f4d47c] to-[#c48f29] px-4 py-1.5 text-xs font-extrabold uppercase text-stone-950 shadow-lg mland:min-h-[32px] mland:py-1 mland:text-[11px]"
                >
                  <UserCheck className="h-3.5 w-3.5" />
                  <span>Ngồi vào bàn chơi</span>
                </button>
              )}
            </div>
          ) : room.phase === 'ended' && room.winner && endedModalDismissed ? (
            <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setEndedModalDismissed(false)}
                className="interactive-btn flex min-h-[42px] items-center gap-1.5 rounded-full border border-amber-300/50 bg-amber-500/20 px-3.5 py-2 text-xs font-bold text-amber-200 mland:min-h-[34px] mland:px-3 mland:py-1 mland:text-[11px]"
              >
                <Award className="h-3.5 w-3.5" />
                <span>Xem kết quả</span>
              </button>
              {isHost ? (
                <button
                  type="button"
                  onClick={() => emitAck('room:start')}
                  className="interactive-btn flex min-h-[44px] items-center gap-1.5 rounded-full bg-gradient-to-r from-[#f4d47c] to-[#c48f29] px-4 py-2 text-xs font-extrabold uppercase text-stone-950 shadow-lg mland:min-h-[34px] mland:px-4 mland:py-1 mland:text-[11px]"
                >
                  <Sparkles className="h-4 w-4" />
                  <span>{room.matchChampion ? 'Trận mới' : 'Chia ván mới'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => emitAck('room:ready')}
                  className={`interactive-btn flex min-h-[44px] items-center gap-1.5 rounded-full px-4 py-2 text-xs font-extrabold uppercase shadow-lg mland:min-h-[34px] mland:px-4 mland:py-1 mland:text-[11px] ${
                    seatBottom?.isReady
                      ? 'border border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                      : 'bg-gradient-to-r from-[#f4d47c] to-[#c48f29] text-stone-950'
                  }`}
                >
                  <Check className="h-4 w-4" />
                  <span>{seatBottom?.isReady ? 'Đã sẵn sàng' : 'Sẵn sàng ván sau'}</span>
                </button>
              )}
            </div>
          ) : (
            room.phase === 'playing' && (
            <div className="flex flex-1 flex-wrap items-center justify-end gap-1.5 sm:gap-2 mland:flex-nowrap mland:gap-1">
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
                  className="interactive-btn flex min-h-[42px] items-center gap-1 rounded-full border border-white/15 bg-black/45 px-2.5 py-2 text-xs font-semibold text-stone-300 mland:min-h-[34px] mland:py-1"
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
                  room.mode === 'baichu'
                    ? !(isMyActiveAttack || isMyAllyApproved || isBcDefender || isBcTakingParticipant)
                    : !isMyTurn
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

              {room.mode === 'baichu' && bc ? (
                <>
                  {isBcDefender && bc.bouts.some((b) => !b.defense) && (
                    <>
                      <button
                        type="button"
                        onClick={() => emitAck('baichu:take')}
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
                        onClick={handlePlay}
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

                  {isMyActiveAttack && (
                    <>
                      {isMyCoAttackDone ? (
                        <span className="flex min-h-[34px] items-center gap-1 whitespace-nowrap rounded-full border border-emerald-400/50 bg-emerald-950/85 px-2.5 py-1 text-[11px] font-bold text-emerald-200">
                          <Check className="h-3.5 w-3.5 text-emerald-300" />
                          <span>Đã xong</span>
                        </span>
                      ) : (
                        bc.bouts.length > 0 &&
                        undefendedCount === 0 && (
                          <button
                            type="button"
                            onClick={() => emitAck('baichu:done-attack')}
                            title="Xong lượt (Phím X)"
                            className={`interactive-btn flex min-h-[42px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-2 text-xs font-bold mland:min-h-[34px] mland:px-2.5 mland:py-1 mland:text-[11px] ${
                              !canAttackerAddMore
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

                      {(!isMyCoAttackDone || selectedCards.length > 0) && (
                        <button
                          type="button"
                          onClick={handlePlay}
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

                  {isMyAllyCanAsk && (
                    <>
                      <button
                        type="button"
                        onClick={() => emitAck('baichu:done-attack')}
                        title="Kết thúc đợt (Phím X)"
                        className={`interactive-btn flex min-h-[42px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-emerald-300/75 bg-gradient-to-r from-emerald-400 to-teal-500 px-3 py-2 text-xs font-extrabold text-stone-950 shadow-[0_0_16px_rgba(16,185,129,0.4)] mland:min-h-[34px] mland:px-2.5 mland:py-1 mland:text-[11px] ${
                          !canMyAllyFeedMatch ? 'animate-pulse' : ''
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
                        disabled={!canMyAllyFeedMatch}
                        onClick={() => emitAck('baichu:ally-ask')}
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

                  {isMyAllyApproved && (
                    <>
                      <button
                        type="button"
                        onClick={() => emitAck('baichu:done-attack')}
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
                        onClick={handlePlay}
                        disabled={!canPlaySelected}
                        title="Tấn đồng đội (Phím Space)"
                        className="interactive-btn flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-cyan-300/60 bg-gradient-to-r from-cyan-400 to-sky-500 px-4 py-2 text-xs font-extrabold uppercase text-stone-950 shadow-lg disabled:opacity-35 mland:min-h-[34px] mland:px-3 mland:py-1 mland:text-[11px]"
                      >
                        <Swords className="h-4 w-4 mland:h-3.5 mland:w-3.5" />
                        <span>
                          {selectedCards.length > 1
                            ? `Tấn đồng đội (${selectedCards.length})`
                            : 'Tấn đồng đội'}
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
                        onClick={handlePlay}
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

                      {!bc.pileOnDone.includes(myIdx) && (
                        <button
                          type="button"
                          onClick={() => emitAck('baichu:done-pile')}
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
              ) : room.mode !== 'phom' ? (
                <>
                  <button
                    type="button"
                    onClick={() => emitAck('game:pass')}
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
                    onClick={handlePlay}
                    disabled={!canPlaySelected}
                    title="Đánh bài (Phím Space)"
                    className="interactive-btn flex min-h-[44px] items-center gap-1.5 rounded-full bg-gradient-to-r from-[#f4d47c] via-[#e5be67] to-[#c48f29] px-4 py-2 text-xs font-extrabold uppercase tracking-wide text-stone-950 shadow-lg disabled:opacity-35 mland:min-h-[34px] mland:px-4 mland:py-1 mland:text-[11px]"
                  >
                    <Play className="h-4 w-4 fill-current mland:h-3.5 mland:w-3.5" />
                    <span>
                      {bottomEvaluation && canPlaySelected
                        ? `Đánh ${bottomEvaluation.label}`
                        : 'Đánh bài'}
                    </span>
                    <kbd className="hidden rounded border border-current/25 bg-black/15 px-1 py-0 text-[9px] font-bold uppercase opacity-75 md:inline-block mland:hidden">
                      Space
                    </kbd>
                  </button>
                </>
              ) : (
                <>
                  {isMyTurn && room.phomPhase === 'draw' && (
                    <button
                      type="button"
                      onClick={() => emitAck('phom:draw')}
                      disabled={room.nocCount === 0}
                      className="interactive-btn flex min-h-[44px] items-center gap-1.5 rounded-full bg-gradient-to-r from-[#f4d47c] to-[#c48f29] px-4 py-2 text-xs font-extrabold uppercase text-stone-950 shadow-lg disabled:opacity-35 mland:min-h-[34px] mland:px-3.5 mland:py-1 mland:text-[11px]"
                    >
                      <Hand className="h-4 w-4 mland:h-3.5 mland:w-3.5" />
                      <span>Bốc Nọc ({room.nocCount})</span>
                    </button>
                  )}

                  {isMyTurn && room.phomPhase === 'discard' && (
                    <button
                      type="button"
                      onClick={handlePlay}
                      disabled={!canPlaySelected}
                      className="interactive-btn flex min-h-[44px] items-center gap-1.5 rounded-full bg-gradient-to-r from-[#f4d47c] to-[#c48f29] px-4 py-2 text-xs font-extrabold uppercase text-stone-950 shadow-lg disabled:opacity-35 mland:min-h-[34px] mland:px-3.5 mland:py-1 mland:text-[11px]"
                    >
                      <Play className="h-4 w-4 fill-current mland:h-3.5 mland:w-3.5" />
                      <span>Đánh 1 lá rác</span>
                    </button>
                  )}

                  {isMyTurn && phomAnalysis && phomAnalysis.melds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => emitAck('phom:meld')}
                      className="interactive-btn flex min-h-[44px] items-center gap-1.5 rounded-full border border-emerald-300/60 bg-gradient-to-r from-emerald-500 to-teal-500 px-4 py-2 text-xs font-extrabold uppercase text-stone-950 shadow-lg mland:min-h-[34px] mland:px-3.5 mland:py-1 mland:text-[11px]"
                    >
                      <Check className="h-4 w-4 mland:h-3.5 mland:w-3.5" />
                      <span>Hạ Phỏm ({phomAnalysis.melds.length})</span>
                    </button>
                  )}
                </>
              )}
            </div>
          )
          )}
        </footer>

        {/* IN-ROOM CHAT DRAWER */}
        <RoomChatDrawer
          open={chatOpen}
          messages={room.chat}
          myPlayerId={user.id}
          onClose={() => setChatOpen(false)}
          onSend={(text) => socket.emit('room:chat', { text })}
        />

        {/* ROUND ENDED SUMMARY MODAL */}
        <AnimatePresence>
          {room.phase === 'ended' && room.winner && !endedModalDismissed && (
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
                className="relative max-h-[calc(100dvh-20px)] w-full max-w-md overflow-y-auto overscroll-contain rounded-3xl border border-amber-300/60 bg-gradient-to-b from-[#172133] to-[#0b101b] p-5 text-center shadow-2xl mland:max-w-lg mland:p-3.5"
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

                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-amber-300/50 bg-amber-400/15 text-amber-300">
                  {room.matchChampion ? <Trophy className="h-6 w-6" /> : <Award className="h-6 w-6" />}
                </div>
                <p className="mt-2 text-[10px] font-bold uppercase tracking-widest text-emerald-300">
                  Ván {Math.max(1, room.matchRoundNumber)} · {formatMatchTargetLabel(room.matchSettings)}
                </p>
                <h2 className="font-display mt-1 text-2xl font-bold text-amber-200">
                  {room.matchChampion
                    ? room.matchChampion.title
                    : !isSpectator && room.winner.seatIndex === myIdx
                      ? 'Bạn Thắng Ván!'
                      : `${room.winner.name} Nhất!`}
                </h2>
                <p className="mt-1 text-xs font-medium text-stone-300">
                  {room.matchChampion ? room.matchChampion.subtitle : room.winner.reason}
                </p>

                {(room.mode === 'tlmn' || room.mode === 'sam') && room.currentTrick.length > 0 && (
                  <div className="mt-3 rounded-2xl border border-emerald-400/30 bg-emerald-500/10 p-2.5 text-center">
                    <p className="mb-1.5 text-[10px] font-extrabold uppercase tracking-wider text-emerald-300">
                      Bài về nhất ({room.winner.name})
                    </p>
                    <div className="flex flex-wrap items-center justify-center -space-x-2">
                      {room.currentTrick.map((c) => (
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

                {room.matchChampion && (
                  <div className="mt-3 rounded-2xl border border-amber-300/50 bg-amber-500/15 p-3 text-left text-xs">
                    <p className="mb-1.5 text-[10px] font-extrabold uppercase tracking-wider text-amber-200">
                      🏆 Bảng Vàng Chung Cuộc
                    </p>
                    {room.matchChampion.finalBoard.map((row, idx) => (
                      <div key={idx} className="flex items-center justify-between py-0.5">
                        <span className={row.isWinner ? 'font-extrabold text-amber-200' : 'text-stone-200'}>
                          #{idx + 1} {row.label}
                        </span>
                        <span className="font-extrabold text-emerald-300">
                          {row.points}/{room.matchChampion!.targetPoints} điểm
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {room.winner.standings && (
                  <div className="mt-3 space-y-2 rounded-2xl border border-white/10 bg-black/35 p-3 text-left text-xs">
                    {room.winner.standings.map((st, idx) => {
                      const targetPts = room.matchSettings?.targetPoints ?? null;
                      const totalPts = st.totalMatchPoints ?? 0;
                      const pct = targetPts ? Math.min(100, Math.round((totalPts / targetPts) * 100)) : 0;
                      const matchingSeat =
                        st.seatIndex !== undefined
                          ? room.seats[st.seatIndex]
                          : room.seats.find((s) => s?.name === st.name);
                      const handStatus =
                        room.mode === 'phom'
                          ? `${st.points}đ rác`
                          : st.points === 0
                            ? 'Hết bài'
                            : `còn ${st.points} lá`;
                      return (
                        <div key={idx} className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-1.5">
                              <span className="truncate font-semibold text-stone-100">{st.name}</span>
                              <span className="shrink-0 rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-stone-300">
                                {handStatus}
                              </span>
                            </div>
                            <div className="flex shrink-0 items-center gap-2">
                              <span
                                className={`font-bold ${
                                  st.delta > 0 ? 'text-emerald-300' : 'text-stone-400'
                                }`}
                              >
                                +{st.delta} điểm
                              </span>
                              <span className="rounded-md bg-white/10 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-200">
                                Tổng: {totalPts}
                                {targetPts ? `/${targetPts}` : ''}đ
                              </span>
                            </div>
                          </div>
                          {matchingSeat && matchingSeat.cards.length > 0 && (
                            <div className="flex flex-wrap items-center -space-x-3 pt-0.5">
                              {matchingSeat.cards.map((c) => (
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
                          )}
                          {targetPts !== null && (
                            <div className="h-1 w-full overflow-hidden rounded-full bg-white/10">
                              <div
                                className="h-full rounded-full bg-gradient-to-r from-amber-300 to-emerald-400 transition-all"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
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
                  {isSpectator ? (
                    <>
                      {emptySeatCount > 0 ? (
                        <button
                          type="button"
                          onClick={() => emitAck('room:sit-down')}
                          className="interactive-btn flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-[#f4d47c] to-[#c48f29] px-4 py-2.5 text-xs font-extrabold uppercase tracking-wider text-stone-950 shadow-lg"
                        >
                          <UserCheck className="h-4 w-4" />
                          <span>Ngồi Vào Bàn Chơi</span>
                        </button>
                      ) : (
                        <p className="text-xs text-stone-300">Đang chờ chủ bàn chia ván mới...</p>
                      )}
                    </>
                  ) : isHost ? (
                    <>
                      <button
                        type="button"
                        onClick={() => emitAck('room:start')}
                        className="interactive-btn flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-[#f4d47c] to-[#c48f29] px-4 py-2.5 text-xs font-extrabold uppercase tracking-wider text-stone-950 shadow-lg"
                      >
                        <Sparkles className="h-4 w-4" />
                        <span>
                          {room.matchChampion ? 'Bắt Đầu Trận Mới (Về 0 điểm)' : 'Chia Ván Mới'}
                        </span>
                      </button>

                      {!room.matchChampion && (
                        <button
                          type="button"
                          onClick={() => emitAck('room:reset-match')}
                          className="interactive-btn flex min-h-[36px] w-full items-center justify-center gap-1 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-[11px] font-semibold text-stone-300"
                        >
                          <RotateCcw className="h-3 w-3" />
                          <span>Đặt lại bảng điểm về 0</span>
                        </button>
                      )}

                      <div className="grid grid-cols-2 gap-1.5 pt-1 sm:grid-cols-4">
                        {(['tlmn', 'sam', 'phom', 'baichu'] as GameMode[]).map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => emitAck('room:set-mode', { mode: m })}
                            className={`interactive-btn rounded-xl border py-1.5 text-[11px] font-bold ${
                              room.mode === m
                                ? 'border-amber-300 bg-amber-400/20 text-amber-200'
                                : 'border-white/10 bg-white/5 text-stone-300'
                            }`}
                          >
                            {m === 'tlmn'
                              ? 'Tiến Lên'
                              : m === 'sam'
                                ? 'Sâm Lốc'
                                : m === 'phom'
                                  ? 'Phỏm'
                                  : 'Bài Chủ'}
                          </button>
                        ))}
                      </div>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => emitAck('room:ready')}
                      className={`interactive-btn flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-full px-4 py-2.5 text-xs font-extrabold uppercase tracking-wider shadow-lg ${
                        seatBottom?.isReady
                          ? 'border border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                          : 'bg-gradient-to-r from-[#f4d47c] to-[#c48f29] text-stone-950'
                      }`}
                    >
                      <Check className="h-4 w-4" />
                      <span>{seatBottom?.isReady ? 'Đã Sẵn Sàng Ván Sau' : 'Sẵn Sàng Ván Sau'}</span>
                    </button>
                  )}
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* LEAVE ROOM CONFIRMATION MODAL */}
        <AnimatePresence>
          {leaveConfirmOpen && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setLeaveConfirmOpen(false)}
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
            >
              <motion.div
                role="dialog"
                aria-modal="true"
                aria-labelledby="leave-room-title"
                initial={{ scale: 0.92, opacity: 0, y: 10 }}
                animate={{ scale: 1, opacity: 1, y: 0 }}
                exit={{ scale: 0.94, opacity: 0, y: 8 }}
                transition={{ duration: 0.16, ease: 'easeOut' }}
                onClick={(e) => e.stopPropagation()}
                className="max-h-[calc(100dvh-20px)] w-full max-w-sm overflow-y-auto overscroll-contain rounded-3xl border border-amber-300/45 bg-gradient-to-b from-[#172133] to-[#0b101b] p-5 text-center shadow-2xl mland:max-w-md mland:p-3.5"
              >
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-rose-400/45 bg-rose-500/15 text-rose-300 mland:h-10 mland:w-10">
                  <LogOut className="h-6 w-6 mland:h-5 mland:w-5" />
                </div>
                <h2
                  id="leave-room-title"
                  className="font-display mt-3 text-lg font-bold text-amber-100 mland:mt-2 mland:text-base"
                >
                  Rời phòng về Sảnh?
                </h2>
                <p className="mt-1.5 text-xs leading-relaxed text-stone-300 mland:mt-1 mland:text-[11px]">
                  {isSpectator ? (
                    <>
                      Bạn đang xem phòng <strong className="text-amber-200">{room.code}</strong>. Bạn có chắc muốn rời phòng về sảnh không?
                    </>
                  ) : room.phase === 'playing' ? (
                    <>
                      Ván đấu tại phòng <strong className="text-amber-200">{room.code}</strong> đang diễn ra! Nếu rời phòng lúc này, ván chơi có thể bị gián đoạn. Bạn có chắc muốn thoát không?
                    </>
                  ) : (
                    <>
                      Bạn có chắc muốn rời phòng <strong className="text-amber-200">{room.code}</strong> về sảnh không?
                    </>
                  )}
                </p>

                <div className="mt-4 grid grid-cols-2 gap-2.5 mland:mt-3">
                  <button
                    type="button"
                    onClick={() => setLeaveConfirmOpen(false)}
                    className="interactive-btn min-h-[42px] rounded-full border border-white/15 bg-white/10 px-4 py-2 text-xs font-bold text-stone-100 hover:bg-white/15 mland:min-h-[36px]"
                  >
                    Ở lại bàn
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmLeave}
                    className="interactive-btn min-h-[42px] rounded-full border border-rose-400/60 bg-gradient-to-r from-rose-500 to-red-600 px-4 py-2 text-xs font-extrabold text-white shadow-lg mland:min-h-[36px]"
                  >
                    Xác nhận rời phòng
                  </button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </LayoutGroup>
  );
}
