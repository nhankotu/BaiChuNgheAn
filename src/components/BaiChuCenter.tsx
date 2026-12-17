import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  ChevronsRight,
  Clock,
  Crown,
  Eye,
  HelpCircle,
  Layers,
  Plus,
  Shield,
  Shuffle,
  Sparkles,
  Swords,
  Users,
  Zap,
} from 'lucide-react';
import type { FxBurst, Suit } from '../types/card';
import type { BaiChuClientState } from '../types/multiplayer';
import { getSuitSymbol } from '../engine/deck';
import { getSuitLabelVi, getTeamId, type DefensePairVisual } from '../engine/baiChu';
import { computeBaiChuCombatSnapshot } from './BaiChuAttackFxOverlay';
import { CardBackPattern, PlayingCard } from './PlayingCard';

interface BaiChuCenterProps {
  baiChu: BaiChuClientState;
  mySeatIndex: number;
  viewerSeatIndex?: number;
  nocCount: number;
  roundKey: number;
  fourColor: boolean;
  seatNames: (string | null)[];
  seatCardCounts?: number[];
  selectedBoutId: string | null;
  boutPairMap?: Map<string, DefensePairVisual>;
  fxEvent: FxBurst | null;
  minimalHud?: boolean;
  onSelectBout: (boutId: string) => void;
  onReadyDraw: () => void;
  onPickDraw: (num: number) => void;
  onChooseDirection: (dir: 1 | -1) => void;
  onCedeToTeammate: () => void;
  onTeammateChoice: (choice: 'continue' | 'surrender') => void;
  onAllyRespond?: (accept: boolean) => void;
}

interface BaiChuNocCornerProps {
  baiChu: BaiChuClientState;
  nocCount: number;
  fourColor: boolean;
  minimalHud?: boolean;
}

export function BaiChuNocCorner({
  baiChu,
  nocCount,
  fourColor,
  minimalHud = false,
}: BaiChuNocCornerProps) {
  if (baiChu.phase === 'draw-order' || baiChu.phase === 'inspect-hand' || !baiChu.trumpSuit) {
    return null;
  }

  return (
    <div
      data-testid="baichu-noc-corner"
      className="flex flex-col items-center"
      title={`Chất Chủ: ${getSuitLabelVi(baiChu.trumpSuit)} · Còn ${nocCount} lá Nọc`}
    >
      <div className="relative flex items-center pl-3 sm:pl-4 mland:pl-2.5">
        {baiChu.trumpCard && (
          <motion.div
            key={`trump-${baiChu.trumpCard.id}`}
            initial={{ rotateY: 180, scale: 0.72, opacity: 0, rotate: -90 }}
            animate={{ rotateY: 0, scale: 1, opacity: 1, rotate: -90 }}
            transition={{ duration: 0.65, ease: 'easeOut' }}
            className="z-0 -mr-3.5 origin-center sm:-mr-5 md:-mr-5 short:-mr-4 mland:-mr-3"
          >
            <PlayingCard
              card={baiChu.trumpCard}
              fourColor={fourColor}
              isPower
              showHeoLabel={false}
              size="sm"
              elevation="table"
            />
          </motion.div>
        )}
        {nocCount > 0 ? (
          <div className="relative z-10">
            {nocCount > 6 && (
              <div className="pointer-events-none absolute -left-1 -top-1 h-full w-full overflow-hidden rounded-[6px] border border-amber-300/35 opacity-60 sm:rounded-[7px] mland:rounded-[4px]">
                <CardBackPattern />
              </div>
            )}
            {nocCount > 2 && (
              <div className="pointer-events-none absolute -left-0.5 -top-0.5 h-full w-full overflow-hidden rounded-[6px] border border-amber-300/45 opacity-80 sm:rounded-[7px] mland:rounded-[4px]">
                <CardBackPattern />
              </div>
            )}
            <motion.div
              key={`noc-stack-${baiChu.lastDrawSeq}`}
              initial={{ scale: 1.09, y: -4 }}
              animate={{ scale: 1, y: 0 }}
              transition={{ duration: 0.45, ease: 'easeOut' }}
              className="relative h-[46px] w-[32px] overflow-hidden rounded-[6px] border border-amber-300/60 shadow-2xl sm:h-[74px] sm:w-[52px] sm:rounded-[8px] md:h-[86px] md:w-[62px] short:h-[62px] short:w-[44px] mland:h-[36px] mland:w-[26px] mland:rounded-[4px]"
            >
              <CardBackPattern />
            </motion.div>
          </div>
        ) : (
          <div className="relative z-10 flex h-[46px] w-[32px] items-center justify-center rounded-[6px] border border-dashed border-white/25 bg-black/25 text-[9px] text-white/50 sm:h-[74px] sm:w-[52px] sm:rounded-[8px] md:h-[86px] md:w-[62px] short:h-[62px] short:w-[44px] mland:h-[36px] mland:w-[26px]">
            {minimalHud ? '0' : 'Hết'}
          </div>
        )}
      </div>

      <div className="mt-1 flex items-center gap-1 rounded-full border border-amber-400/50 bg-black/65 px-2 py-0.5 text-[10px] font-extrabold text-amber-200 shadow-lg backdrop-blur-md sm:text-[11px] mland:mt-0.5 mland:px-1.5 mland:py-0 mland:text-[9px]">
        <Crown className="h-2.5 w-2.5 shrink-0 text-amber-300 sm:h-3 sm:w-3" />
        <TrumpSuitIcon suit={baiChu.trumpSuit} className="text-sm leading-none sm:text-base mland:text-[11px]" />
        <span className="text-stone-500">·</span>
        <Layers className="h-2.5 w-2.5 shrink-0 text-amber-300 sm:h-3 sm:w-3" />
        <span>{nocCount}</span>
      </div>
    </div>
  );
}

interface BaiChuCornerStatusProps {
  baiChu: BaiChuClientState;
  mySeatIndex: number;
  seatNames: (string | null)[];
  seatCardCounts?: number[];
  minimalHud?: boolean;
}

export function BaiChuCornerStatus({
  baiChu,
  mySeatIndex,
  seatNames,
  seatCardCounts,
  minimalHud = false,
}: BaiChuCornerStatusProps) {
  const [takingSecondsLeft, setTakingSecondsLeft] = useState(8);
  const [finishRevealSecondsLeft, setFinishRevealSecondsLeft] = useState(5);

  useEffect(() => {
    if (baiChu.phase !== 'taking' || !baiChu.takingEndsAt) return;
    const tick = () => {
      const left = Math.max(0, Math.ceil((baiChu.takingEndsAt! - Date.now()) / 1000));
      setTakingSecondsLeft(left);
    };
    tick();
    const iv = window.setInterval(tick, 250);
    return () => window.clearInterval(iv);
  }, [baiChu.phase, baiChu.takingEndsAt]);

  useEffect(() => {
    const endsAt = baiChu.finishReveal?.endsAt;
    if (!endsAt) {
      setFinishRevealSecondsLeft(5);
      return;
    }
    const tick = () => {
      setFinishRevealSecondsLeft(Math.max(0, Math.ceil((endsAt - Date.now()) / 1000)));
    };
    tick();
    const iv = window.setInterval(tick, 250);
    return () => window.clearInterval(iv);
  }, [baiChu.finishReveal]);

  if (baiChu.phase !== 'playing' && baiChu.phase !== 'taking') {
    return null;
  }

  const combatSnap = computeBaiChuCombatSnapshot(baiChu, seatCardCounts);
  const spotlightSeat =
    combatSnap?.actingSeats[0] ??
    baiChu.activeAttackerSeatIndex ??
    baiChu.attackerSeatIndex;
  const isFourPlayerTeam = !baiChu.isOneVsOne && baiChu.finishOrder.length === 0;
  const shortLabel = (idx: number | null | undefined) => {
    if (idx === null || idx === undefined) return '—';
    if (idx === mySeatIndex) return 'Bạn';
    const raw = seatNames[idx] ?? `Ghế ${idx + 1}`;
    return raw.replace(/^Đồng đội\s+/i, '').replace(/^Bot\s+/i, '');
  };

  const finishReveal = baiChu.finishReveal ?? null;
  const finishRevealRankLabel =
    finishReveal?.rank === 1
      ? 'VỀ NHẤT!'
      : finishReveal?.rank === 2
        ? 'VỀ NHÌ!'
        : finishReveal?.rank === 3
          ? 'VỀ BA!'
          : `HẠNG #${finishReveal?.rank ?? 1}`;

  if (finishReveal) {
    return (
      <div
        data-testid="baichu-corner-status"
        className="flex max-w-[235px] flex-wrap items-center gap-1.5 rounded-full border border-amber-300/80 bg-gradient-to-r from-amber-500/35 via-amber-400/25 to-amber-500/35 px-2.5 py-1 text-[10px] font-bold text-amber-100 shadow-[0_0_20px_rgba(251,191,36,0.45)] backdrop-blur-md sm:max-w-[320px] sm:text-[11px] mland:py-0.5 mland:text-[9px]"
      >
        <Crown className="h-3.5 w-3.5 shrink-0 text-amber-300" />
        <span className="truncate">
          {minimalHud
            ? `${shortLabel(finishReveal.seatIndex)} #${finishReveal.rank} · ${finishRevealSecondsLeft}s`
            : `${seatNames[finishReveal.seatIndex] ?? 'Người chơi'} ${finishRevealRankLabel} (${finishRevealSecondsLeft}s)`}
        </span>
      </div>
    );
  }

  if (combatSnap?.kind === 'taking') {
    return (
      <div
        data-testid="baichu-corner-status"
        className="flex max-w-[235px] flex-wrap items-center gap-1 rounded-2xl border border-rose-400/60 bg-rose-950/85 px-2 py-0.5 text-[10px] font-bold text-rose-100 shadow backdrop-blur-md sm:max-w-[320px] sm:rounded-full sm:px-2.5 sm:text-[11px] mland:py-0 mland:text-[9px]"
      >
        <span className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-rose-300/75 bg-rose-500/25 px-1.5 py-[1px] text-rose-100">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-rose-300" />
          <Plus className="h-3 w-3 shrink-0 text-rose-200" />
          <span className="max-w-[115px] truncate sm:max-w-[155px]">
            {minimalHud ? '' : 'Gửi: '}
            {combatSnap.pendingPileSenders.length > 0
              ? combatSnap.pendingPileSenders.map((i) => shortLabel(i)).join(' & ')
              : minimalHud
                ? '—'
                : 'Chốt'}
          </span>
        </span>
        <ChevronsRight className="h-3 w-3 shrink-0 text-rose-300" />
        <span className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-black/45 px-1.5 py-[1px] text-rose-200">
          <Shield className="h-3 w-3 shrink-0 text-rose-300" />
          <span>
            {shortLabel(combatSnap.defenderSeat)}
            {minimalHud ? '' : ' ôm'}
            {baiChu.takingEndsAt === null ? '' : ` (${takingSecondsLeft}s)`}
          </span>
        </span>
      </div>
    );
  }

  if (
    combatSnap &&
    (combatSnap.kind === 'ally-can-ask' ||
      combatSnap.kind === 'ally-asking' ||
      combatSnap.kind === 'ally-approved')
  ) {
    return (
      <div
        data-testid="baichu-corner-status"
        className="flex max-w-[235px] items-center gap-1 rounded-full border border-cyan-300/65 bg-cyan-950/85 px-2 py-0.5 text-[10px] font-bold text-cyan-100 shadow backdrop-blur-md sm:max-w-[320px] sm:px-2.5 sm:text-[11px] mland:py-0 mland:text-[9px]"
      >
        <span
          className={`flex items-center gap-1 rounded-full px-1.5 py-[1px] ${
            combatSnap.kind === 'ally-asking'
              ? 'bg-cyan-500/15 text-cyan-200'
              : 'border border-cyan-300/80 bg-cyan-500/30 text-white'
          }`}
        >
          {combatSnap.kind !== 'ally-asking' && (
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-cyan-300" />
          )}
          <Zap className="h-3 w-3 shrink-0 text-cyan-300" />
          <span className="max-w-[90px] truncate sm:max-w-[125px]">
            {shortLabel(combatSnap.allySeat)}
            {!minimalHud &&
              (combatSnap.kind === 'ally-can-ask'
                ? ' Xả/Xong'
                : combatSnap.kind === 'ally-asking'
                  ? ' hỏi xả'
                  : ' xả bài')}
          </span>
        </span>
        <ChevronsRight className="h-3 w-3 shrink-0 text-cyan-300" />
        <span
          className={`flex items-center gap-1 rounded-full px-1.5 py-[1px] ${
            combatSnap.kind === 'ally-asking'
              ? 'border border-amber-300/80 bg-amber-500/25 text-amber-100'
              : 'bg-rose-500/15 text-rose-200'
          }`}
        >
          {combatSnap.kind === 'ally-asking' ? (
            <>
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-300" />
              <HelpCircle className="h-3 w-3 shrink-0 text-amber-300" />
              <span className="max-w-[85px] truncate">{shortLabel(combatSnap.defenderSeat)}</span>
            </>
          ) : (
            <>
              <Shield className="h-3 w-3 shrink-0 text-rose-300" />
              <span className="max-w-[85px] truncate">{shortLabel(combatSnap.defenderSeat)}</span>
            </>
          )}
        </span>
      </div>
    );
  }

  const isUndef = combatSnap?.kind === 'undefended';
  const isAllyPend = isUndef && combatSnap.pendingBoutIsAllyFeed;
  const attackerDisplay = isUndef
    ? combatSnap.pendingAttackers.length > 1
      ? combatSnap.pendingAttackers.map((i) => shortLabel(i)).join(' & ')
      : shortLabel(combatSnap.pendingBoutAttacker)
    : combatSnap && combatSnap.pendingAttackers.length > 0
      ? combatSnap.pendingAttackers.map((i) => shortLabel(i)).join(' & ')
      : shortLabel(spotlightSeat);
  const firstAttSeat = isUndef
    ? combatSnap?.pendingBoutAttacker ?? null
    : combatSnap?.pendingAttackers[0] ?? spotlightSeat;
  const attDot =
    firstAttSeat !== null && isFourPlayerTeam && !isAllyPend
      ? getTeamId(firstAttSeat) === 0
        ? 'bg-amber-300'
        : 'bg-sky-300'
      : null;

  return (
    <div
      data-testid="baichu-corner-status"
      className={`flex max-w-[235px] items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold shadow backdrop-blur-md sm:max-w-[320px] sm:px-2.5 sm:text-[11px] mland:py-0 mland:text-[9px] ${
        isAllyPend
          ? 'border-cyan-300/60 bg-cyan-950/75 text-cyan-100'
          : isUndef
            ? 'border-rose-400/60 bg-black/65 text-rose-100'
            : 'border-amber-300/45 bg-black/60 text-amber-100'
      }`}
    >
      <span
        className={`flex items-center gap-1 rounded-full px-1.5 py-[1px] ${
          isUndef
            ? isAllyPend
              ? 'bg-cyan-500/15 text-cyan-200'
              : 'bg-white/10 text-stone-200'
            : 'border border-amber-300/75 bg-amber-400/20 text-amber-100'
        }`}
      >
        {!isUndef && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-300" />}
        {isAllyPend ? (
          <Zap className="h-3 w-3 shrink-0 text-cyan-300" />
        ) : (
          <Swords className="h-3 w-3 shrink-0 text-amber-300" />
        )}
        {attDot && <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${attDot}`} />}
        <span className="max-w-[95px] truncate sm:max-w-[135px]">
          {attackerDisplay}
          {!minimalHud && !isUndef ? ' tấn' : ''}
        </span>
      </span>

      <motion.span
        animate={{ x: [0, 3, 0] }}
        transition={{ duration: 0.9, repeat: Infinity, ease: 'easeInOut' }}
        className="flex items-center"
      >
        <ChevronsRight
          className={`h-3 w-3 shrink-0 ${
            isAllyPend ? 'text-cyan-300' : isUndef ? 'text-rose-300' : 'text-amber-300'
          }`}
        />
      </motion.span>

      <span
        className={`flex items-center gap-1 rounded-full px-1.5 py-[1px] ${
          isUndef
            ? 'border border-rose-300/85 bg-rose-500/30 text-white shadow-[0_0_12px_rgba(251,113,133,0.45)]'
            : 'bg-rose-500/15 text-rose-200'
        }`}
      >
        {isUndef && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-rose-300" />}
        <Shield className="h-3 w-3 shrink-0 text-rose-300" />
        <span className="max-w-[85px] truncate sm:max-w-[115px]">
          {shortLabel(baiChu.defenderSeatIndex)}
          {!minimalHud && isUndef ? ' đỡ' : ''}
        </span>
      </span>
    </div>
  );
}

function TrumpSuitIcon({ suit, className = '' }: { suit: Suit; className?: string }) {
  const isRed = suit === 'hearts' || suit === 'diamonds';
  return (
    <span className={`${isRed ? 'text-rose-400' : 'text-stone-100'} ${className}`}>
      {getSuitSymbol(suit)}
    </span>
  );
}

function getSeatFlightOffset(fromSeatIndex: number | null, viewerSeatIndex: number): { x: number; y: number } {
  if (fromSeatIndex === null) return { x: 0, y: -16 };
  const rel = (((fromSeatIndex - viewerSeatIndex) % 4) + 4) % 4;
  if (rel === 0) return { x: 0, y: 42 };
  if (rel === 1) return { x: 54, y: 0 };
  if (rel === 2) return { x: 0, y: -42 };
  return { x: -54, y: 0 };
}

export function BaiChuCenter({
  baiChu,
  mySeatIndex,
  viewerSeatIndex,
  nocCount,
  roundKey,
  fourColor,
  seatNames,
  seatCardCounts,
  selectedBoutId,
  boutPairMap,
  fxEvent,
  minimalHud = false,
  onSelectBout,
  onReadyDraw,
  onPickDraw,
  onChooseDirection,
  onCedeToTeammate,
  onTeammateChoice,
  onAllyRespond,
}: BaiChuCenterProps) {
  const [drawInput, setDrawInput] = useState('1');
  const [inspectSecondsLeft, setInspectSecondsLeft] = useState(10);
  const [drawRevealSecondsLeft, setDrawRevealSecondsLeft] = useState(5);

  useEffect(() => {
    setDrawInput('1');
  }, [baiChu.drawRemaining]);

  useEffect(() => {
    const isRevealing =
      baiChu.phase === 'draw-order' &&
      baiChu.drawTurnSeatIndex === null &&
      baiChu.leaderSeatIndex !== null;
    if (!isRevealing) {
      setDrawRevealSecondsLeft(5);
      return;
    }
    const endsAt = Date.now() + 5000;
    const tick = () => {
      setDrawRevealSecondsLeft(Math.max(0, Math.ceil((endsAt - Date.now()) / 1000)));
    };
    tick();
    const iv = window.setInterval(tick, 250);
    return () => window.clearInterval(iv);
  }, [baiChu.phase, baiChu.drawTurnSeatIndex, baiChu.leaderSeatIndex]);

  useEffect(() => {
    if (baiChu.phase !== 'inspect-hand' || !baiChu.inspectEndsAt) return;
    const tick = () => {
      const left = Math.max(0, Math.ceil((baiChu.inspectEndsAt! - Date.now()) / 1000));
      setInspectSecondsLeft(left);
    };
    tick();
    const iv = window.setInterval(tick, 250);
    return () => window.clearInterval(iv);
  }, [baiChu.phase, baiChu.inspectEndsAt]);

  const isMyDraw = baiChu.phase === 'draw-order' && baiChu.drawTurnSeatIndex === mySeatIndex;
  const isMyDirection =
    baiChu.phase === 'choose-direction' && baiChu.leaderSeatIndex === mySeatIndex;
  const isMyTeammateDecision =
    baiChu.phase === 'teammate-decision' && baiChu.teammateDecisionSeatIndex === mySeatIndex;

  const handleDrawSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const num = parseInt(drawInput, 10);
    if (!Number.isFinite(num)) return;
    onPickDraw(num);
  };

  const effectiveViewerSeat = viewerSeatIndex ?? (mySeatIndex >= 0 ? mySeatIndex : 0);
  const combatSnap = computeBaiChuCombatSnapshot(baiChu, seatCardCounts);
  const spotlightSeat =
    combatSnap?.actingSeats[0] ??
    baiChu.activeAttackerSeatIndex ??
    baiChu.attackerSeatIndex;
  const attSeatName = spotlightSeat !== null ? seatNames[spotlightSeat] : null;
  const defSeatName =
    baiChu.defenderSeatIndex !== null ? seatNames[baiChu.defenderSeatIndex] : null;
  const leftTargetSeat = ((baiChu.leaderSeatIndex ?? 0) + 3) % 4;
  const rightTargetSeat = ((baiChu.leaderSeatIndex ?? 0) + 1) % 4;
  const allyFeedName =
    baiChu.allyFeedSeatIndex !== undefined && baiChu.allyFeedSeatIndex !== null
      ? seatNames[baiChu.allyFeedSeatIndex] ?? 'Đồng đội'
      : null;
  const totalTableCards = baiChu.bouts.length + baiChu.pileOnCards.length;
  const tableCardSize = totalTableCards >= 9 ? 'xs' : 'sm';
  const isReadyInspect = baiChu.inspectReadySeats.includes(mySeatIndex);
  const finishReveal = baiChu.finishReveal ?? null;
  const finishRevealCardIds = new Set(finishReveal?.cards.map((c) => c.id) ?? []);

  return (
    <div className="relative flex h-full min-h-0 w-full items-center justify-center">

      {/* PHASE 0 (GAME 1): INSPECT 8 CARDS BEFORE DRAWING FROM NOC */}
      {baiChu.phase === 'inspect-hand' && (
        <motion.div
          initial={{ opacity: 0, scale: 0.94 }}
          animate={{ opacity: 1, scale: 1 }}
          className="z-20 max-h-[calc(100dvh-96px)] w-full max-w-md overflow-y-auto overscroll-contain rounded-2xl border border-amber-300/40 bg-[#081512]/92 p-3.5 text-center shadow-2xl backdrop-blur-xl sm:p-4 mland:max-h-[calc(100dvh-76px)] mland:max-w-[440px] mland:p-2.5"
        >
          <div className="flex items-center justify-center gap-1.5 text-amber-200">
            <Eye className="h-4 w-4 text-emerald-300" />
            <p className="font-display text-sm font-bold sm:text-base mland:text-xs">
              Xem Bài 8 Lá · Chuẩn Bị Bốc Thăm Đi Đầu
            </p>
          </div>
          <p className="mt-1.5 text-[11px] text-stone-300 mland:mt-1 mland:text-[10px]">
            Đã chia đều 8 lá từ 52 lá · Còn <strong className="text-amber-200">{nocCount} lá</strong> ở Nọc để bốc chọn người tấn trước rồi mới lật Chất Chủ.
          </p>
          <div className="mt-3 flex flex-wrap items-center justify-center gap-2.5 mland:mt-2">
            <div className="flex items-center gap-1.5 rounded-full border border-amber-400/45 bg-black/50 px-3 py-1 text-xs font-extrabold text-amber-200 mland:text-[11px]">
              <Clock className="h-3.5 w-3.5 text-amber-300" />
              <span>Bốc sau {inspectSecondsLeft}s</span>
            </div>
            <button
              type="button"
              disabled={isReadyInspect}
              onClick={onReadyDraw}
              className="interactive-btn min-h-[38px] rounded-full bg-gradient-to-r from-[#f4d47c] to-[#c48f29] px-4 py-1 text-xs font-extrabold text-stone-950 shadow disabled:opacity-50 mland:min-h-[32px]"
            >
              {isReadyInspect ? 'Đã sẵn sàng bốc' : 'Bốc thăm ngay'}
            </button>
          </div>
        </motion.div>
      )}

      {/* PHASE 1: GAME 1 DRAW CEREMONY FROM REMAINING NOC (1..20 or 1..36) */}
      {baiChu.phase === 'draw-order' && (
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          className="z-20 max-h-[calc(100dvh-96px)] w-full max-w-md overflow-y-auto overscroll-contain rounded-2xl border border-amber-300/40 bg-[#081512]/92 p-3.5 text-center shadow-2xl backdrop-blur-xl sm:p-4 mland:max-h-[calc(100dvh-76px)] mland:max-w-[460px] mland:p-2.5"
        >
          <p className="font-display text-sm font-bold text-amber-200 sm:text-base mland:text-xs">
            Ván 1: Bốc Thăm Trên Nọc Chọn Người Tấn Đầu (Không xét Chủ)
          </p>

          <div
            className={`mt-2.5 grid gap-1.5 sm:gap-2 mland:mt-1.5 ${
              baiChu.activeSeatIndices.length === 2 ? 'grid-cols-2' : 'grid-cols-4'
            }`}
          >
            {baiChu.activeSeatIndices.map((seatIdx) => {
              const res = baiChu.drawResults.find((d) => d.seatIndex === seatIdx);
              const isDrawing = baiChu.drawTurnSeatIndex === seatIdx;
              const isWinner = baiChu.leaderSeatIndex === seatIdx;
              return (
                <div
                  key={seatIdx}
                  className={`flex flex-col items-center rounded-xl border p-1.5 mland:p-1 ${
                    isWinner
                      ? 'border-amber-300 bg-amber-500/20'
                      : isDrawing
                        ? 'border-emerald-400/60 bg-emerald-500/15'
                        : 'border-white/10 bg-black/35'
                  }`}
                >
                  <span className="max-w-full truncate text-[9px] font-bold text-stone-200 sm:text-[10px]">
                    {seatNames[seatIdx] ?? `Ghế ${seatIdx + 1}`}
                  </span>
                  <div className="mt-1 flex h-[48px] items-center justify-center sm:h-[56px] mland:h-[40px]">
                    {res ? (
                      <motion.div
                        key={`draw-${seatIdx}-${res.card.id}`}
                        initial={{ rotateY: 180, scale: 0.72, y: -12, opacity: 0 }}
                        animate={{ rotateY: 0, scale: 1, y: 0, opacity: 1 }}
                        transition={{ duration: 0.55, ease: 'easeOut' }}
                      >
                        <PlayingCard
                          card={res.card}
                          fourColor={fourColor}
                          showHeoLabel={false}
                          size="xs"
                          elevation="table"
                        />
                      </motion.div>
                    ) : (
                      <div className="flex h-[44px] w-[32px] items-center justify-center rounded-[5px] border border-dashed border-white/20 text-[10px] text-stone-400 mland:h-[38px] mland:w-[28px]">
                        {isDrawing ? '...' : 'Đợi'}
                      </div>
                    )}
                  </div>
                  <span className="mt-0.5 text-[9px] font-semibold text-amber-300">
                    {res ? `Lá #${res.pickedNumber}` : isDrawing ? 'Đang bốc' : '—'}
                  </span>
                </div>
              );
            })}
          </div>

          {isMyDraw ? (
            <form onSubmit={handleDrawSubmit} className="mt-3 flex items-center justify-center gap-2 mland:mt-2">
              <label htmlFor="baichu-draw-num" className="text-[11px] font-semibold text-stone-200">
                Chọn 1–{baiChu.drawRemaining}:
              </label>
              <input
                id="baichu-draw-num"
                type="number"
                inputMode="numeric"
                min={1}
                max={baiChu.drawRemaining}
                value={drawInput}
                onChange={(e) => setDrawInput(e.target.value)}
                className="min-h-[38px] w-16 rounded-xl border border-amber-300/50 bg-black/55 px-2 text-center text-base font-bold text-amber-200 focus:outline-none mland:min-h-[32px]"
              />
              <button
                type="submit"
                className="interactive-btn min-h-[38px] rounded-full bg-gradient-to-r from-[#f4d47c] to-[#c48f29] px-3.5 py-1 text-xs font-extrabold text-stone-950 shadow mland:min-h-[32px]"
              >
                Bốc Số
              </button>
              <button
                type="button"
                onClick={() =>
                  onPickDraw(Math.floor(Math.random() * baiChu.drawRemaining) + 1)
                }
                className="interactive-btn flex min-h-[38px] items-center gap-1 rounded-full border border-emerald-400/45 bg-emerald-500/20 px-3 py-1 text-xs font-bold text-emerald-200 mland:min-h-[32px]"
              >
                <Shuffle className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Ngẫu nhiên</span>
              </button>
            </form>
          ) : (
            <p className="mt-2.5 text-[11px] text-stone-300 mland:mt-1.5">
              {baiChu.drawTurnSeatIndex !== null ? (
                `Đang chờ ${seatNames[baiChu.drawTurnSeatIndex] ?? 'người chơi'} chọn số (1–${baiChu.drawRemaining})...`
              ) : (
                <>
                  <strong className="text-amber-200">
                    {seatNames[baiChu.leaderSeatIndex ?? 0] ?? 'Người chơi'}
                  </strong>{' '}
                  đi đầu! Xem kết quả bốc thăm &amp; chọn Chất Chủ sau{' '}
                  <strong className="text-amber-300">{drawRevealSecondsLeft}s</strong>...
                </>
              )}
            </p>
          )}
        </motion.div>
      )}

      {/* PHASE 2: CHOOSE DIRECTION (LEFT OR RIGHT, OPTIONAL CEDE IN GAME 2+) */}
      {baiChu.phase === 'choose-direction' && (
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          className="z-20 max-h-[calc(100dvh-96px)] w-full max-w-sm overflow-y-auto overscroll-contain rounded-2xl border border-amber-300/45 bg-[#081512]/92 p-4 text-center shadow-2xl backdrop-blur-xl mland:max-h-[calc(100dvh-76px)] mland:p-2.5"
        >
          <div className="flex items-center justify-center gap-1.5 text-amber-200">
            <Crown className="h-4 w-4" />
            <span className="font-display text-sm font-bold sm:text-base mland:text-xs">
              {isMyDirection
                ? 'Bạn dẫn lượt · Chọn hướng tấn'
                : `${seatNames[baiChu.leaderSeatIndex ?? 0] ?? ''} đang chọn hướng đánh...`}
            </span>
          </div>
          {baiChu.cededFromSeatIndex !== null && (
            <p className="mt-1 text-[10px] font-semibold text-emerald-300">
              Được đồng đội {seatNames[baiChu.cededFromSeatIndex]} nhường lượt tấn đầu!
            </p>
          )}

          {isMyDirection && (
            <div className="mt-3 flex flex-col gap-2 mland:mt-2">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onChooseDirection(-1)}
                  className="interactive-btn flex min-h-[40px] items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-[#f4d47c] to-[#c48f29] px-3 py-1.5 text-xs font-extrabold text-stone-950 shadow mland:min-h-[34px]"
                >
                  <ArrowLeft className="h-4 w-4 shrink-0" />
                  <span className="truncate">
                    Tấn Trái ({seatNames[leftTargetSeat] ?? 'Trái'})
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onChooseDirection(1)}
                  className="interactive-btn flex min-h-[40px] items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-[#f4d47c] to-[#c48f29] px-3 py-1.5 text-xs font-extrabold text-stone-950 shadow mland:min-h-[34px]"
                >
                  <span className="truncate">
                    Tấn Phải ({seatNames[rightTargetSeat] ?? 'Phải'})
                  </span>
                  <ArrowRight className="h-4 w-4 shrink-0" />
                </button>
              </div>

              {baiChu.canCedeToTeammate && (
                <button
                  type="button"
                  onClick={onCedeToTeammate}
                  className="interactive-btn flex min-h-[38px] items-center justify-center gap-1.5 rounded-full border border-emerald-400/50 bg-emerald-500/20 px-3 py-1 text-xs font-bold text-emerald-200 mland:min-h-[32px]"
                >
                  <Users className="h-3.5 w-3.5" />
                  <span>Nhường lượt cho Đồng đội</span>
                </button>
              )}
            </div>
          )}
        </motion.div>
      )}

      {/* PHASE 3 & 4: PLAYING & TAKING ARENA */}
      {(baiChu.phase === 'playing' || baiChu.phase === 'taking') && (
        <div className="flex h-full min-h-0 w-full flex-col items-center justify-center px-1.5 sm:px-3">
          {baiChu.phase === 'playing' &&
            baiChu.allyFeedSeatIndex !== undefined &&
            baiChu.allyFeedSeatIndex !== null &&
            baiChu.bouts.every((b) => b.defense !== null) &&
            (baiChu.allyFeedStage === 'asking' ? (
              mySeatIndex === baiChu.defenderSeatIndex ? (
                <div className="z-20 mb-1.5 flex max-h-[calc(100dvh-96px)] max-w-md flex-col items-center gap-1.5 overflow-y-auto overscroll-contain rounded-2xl border border-cyan-400/65 bg-[#081b24]/95 px-4 py-2 text-center shadow-2xl backdrop-blur-xl mland:px-3 mland:py-1.5">
                  <p className="text-xs font-extrabold text-cyan-200 mland:text-[11px]">
                    {allyFeedName} hỏi tấn bạn!
                  </p>
                  {!minimalHud && (
                    <p className="text-[10px] text-stone-300 mland:text-[9px]">
                      Đồng ý sẽ mở lại lượt đối thủ nếu bạn đỡ được.
                    </p>
                  )}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onAllyRespond?.(false)}
                      className="interactive-btn min-h-[34px] rounded-full border border-stone-400/45 bg-stone-800 px-3.5 py-1 text-xs font-bold text-stone-200 mland:min-h-[28px] mland:text-[11px]"
                    >
                      Từ chối
                    </button>
                    <button
                      type="button"
                      onClick={() => onAllyRespond?.(true)}
                      className="interactive-btn min-h-[34px] rounded-full bg-gradient-to-r from-cyan-400 to-sky-500 px-4 py-1 text-xs font-extrabold text-stone-950 shadow mland:min-h-[28px] mland:text-[11px]"
                    >
                      Đồng ý
                    </button>
                  </div>
                </div>
              ) : (
                !minimalHud && (
                  <div className="mb-1 rounded-full border border-cyan-400/50 bg-cyan-950/85 px-2.5 py-0.5 text-[10px] font-bold text-cyan-200 short:mb-0.5 short:py-0 short:text-[9px] mland:hidden">
                    Đợi {defSeatName} trả lời {allyFeedName}...
                  </div>
                )
              )
            ) : !minimalHud ? (
              baiChu.allyFeedStage === 'approved' ? (
                <div className="mb-1 rounded-full border border-emerald-400/55 bg-emerald-950/85 px-2.5 py-0.5 text-[10px] font-bold text-emerald-200 short:mb-0.5 short:py-0 short:text-[9px] mland:hidden">
                  {defSeatName} đã đồng ý · {allyFeedName} xả bài
                </div>
              ) : (
                <div className="mb-1 rounded-full border border-cyan-400/50 bg-cyan-950/85 px-2.5 py-0.5 text-[10px] font-bold text-cyan-200 short:mb-0.5 short:py-0 short:text-[9px] mland:hidden">
                  Đợi {allyFeedName} Xả hoặc Kết thúc đợt...
                </div>
              )
            ) : null)}

          {!minimalHud &&
            baiChu.phase === 'playing' &&
            baiChu.passedToTeammateFrom !== null &&
            baiChu.bouts.every((b) => b.defense !== null) && (() => {
              const passerName = seatNames[baiChu.passedToTeammateFrom] ?? 'Đồng đội';
              const displayPasser = passerName.toLowerCase().startsWith('đồng đội')
                ? passerName
                : `Đồng đội ${passerName}`;
              return (
                <div className="mb-1 rounded-full border border-emerald-400/45 bg-emerald-950/80 px-2.5 py-0.5 text-[10px] font-bold text-emerald-200 mland:text-[9px]">
                  {baiChu.finishOrder.length === 0
                    ? `${displayPasser} mời ${attSeatName} tấn!`
                    : `${passerName} nhường ${attSeatName}!`}
                </div>
              );
            })()}

          {/* Attack / Defense Bouts Horizontal Arena */}
          {baiChu.bouts.length === 0 ? (
            minimalHud ? (
              <div
                data-testid="baichu-empty-bouts-icon"
                title={
                  spotlightSeat === mySeatIndex
                    ? 'Lượt bạn mở đợt tấn'
                    : `Đang chờ ${attSeatName} ra bài`
                }
                className={`flex items-center justify-center rounded-full border p-2 shadow backdrop-blur-md ${
                  spotlightSeat === mySeatIndex
                    ? 'animate-pulse border-amber-300/75 bg-amber-500/20 text-amber-200'
                    : 'border-white/15 bg-black/35 text-stone-300'
                }`}
              >
                <Swords className="h-4 w-4" />
              </div>
            ) : (
              <div className="rounded-full border border-white/15 bg-black/30 px-3.5 py-1 text-[11px] font-medium text-stone-200 mland:py-0.5 mland:text-[10px]">
                {spotlightSeat === mySeatIndex
                  ? 'Chọn bài mở đợt tấn'
                  : `Chờ ${attSeatName} mở đợt...`}
              </div>
            )
          ) : (
            <div className="relative flex w-full max-w-full items-center justify-center">
              <motion.div
                key={`clash-${baiChu.bouts.length}-${baiChu.pileOnCards.length}`}
                initial={{ opacity: 0.45, scale: 0.75 }}
                animate={{ opacity: 0, scale: 1.45 }}
                transition={{ duration: 0.42, ease: 'easeOut' }}
                className="pointer-events-none absolute inset-0 rounded-full bg-[radial-gradient(circle,rgba(251,191,36,0.22),transparent_65%)]"
              />
              <div className="baichu-hscroll relative flex w-full max-w-full flex-nowrap items-center overflow-x-auto overflow-y-visible px-2 pb-5 pt-2 sm:px-3 sm:pb-6 sm:pt-2.5 short:pb-4 short:pt-1.5 mland:pb-3.5 mland:pt-1">
                <div className="mx-auto flex w-max flex-nowrap items-center gap-2.5 sm:gap-4 short:gap-3 mland:gap-2">
                  {baiChu.bouts.map((bout) => {
                    const pairVisual = !bout.defense ? boutPairMap?.get(bout.id) ?? null : null;
                    const isTargeted =
                      !bout.defense &&
                      !pairVisual &&
                      selectedBoutId === bout.id;
                    const canClickBout =
                      baiChu.phase === 'playing' &&
                      baiChu.defenderSeatIndex === mySeatIndex &&
                      !bout.defense;
                    const attOrigin = getSeatFlightOffset(bout.attackerSeatIndex, effectiveViewerSeat);
                    const defOrigin = getSeatFlightOffset(baiChu.defenderSeatIndex, effectiveViewerSeat);
                    const isAttackFinal = finishRevealCardIds.has(bout.attack.id);
                    const isDefFinal = bout.defense ? finishRevealCardIds.has(bout.defense.id) : false;

                    return (
                      <div
                        key={bout.id}
                        onClick={() => canClickBout && onSelectBout(bout.id)}
                        className={`relative flex shrink-0 items-center rounded-xl p-0.5 transition ${
                          canClickBout ? 'cursor-pointer' : ''
                        } ${
                          isTargeted && baiChu.defenderSeatIndex === mySeatIndex
                            ? 'animate-pulse ring-2 ring-amber-300/90'
                            : ''
                        }`}
                      >
                        <motion.div
                          initial={{ scale: 0.84, opacity: 0, x: attOrigin.x, y: attOrigin.y }}
                          animate={{ scale: 1, opacity: 1, x: 0, y: 0 }}
                          transition={{ type: 'spring', stiffness: 520, damping: 30, mass: 0.7 }}
                          className={
                            isAttackFinal
                              ? 'relative z-30 rounded-lg ring-2 ring-amber-300 shadow-[0_0_24px_rgba(251,191,36,0.85)]'
                              : ''
                          }
                        >
                          <PlayingCard
                            card={bout.attack}
                            fourColor={fourColor}
                            isPower={bout.attack.suit === baiChu.trumpSuit}
                            showHeoLabel={false}
                            pairVisual={pairVisual}
                            badgeTone={isAttackFinal ? 'final' : bout.isAllyFeed ? 'ally' : 'amber'}
                            badgeText={
                              isAttackFinal
                                ? bout.attack.suit === baiChu.trumpSuit
                                  ? 'Chủ · Cuối'
                                  : 'Lá cuối'
                                : bout.attack.suit === baiChu.trumpSuit
                                  ? 'Chủ'
                                  : bout.isAllyFeed
                                    ? 'Xả bài'
                                    : undefined
                            }
                            size={tableCardSize}
                            layoutId={`${roundKey}-${bout.attack.id}`}
                            elevation="table"
                          />
                        </motion.div>
                        {bout.defense && (
                          <motion.div
                            initial={{ scale: 0.86, opacity: 0, x: defOrigin.x, y: defOrigin.y }}
                            animate={{ scale: 1, opacity: 1, x: 0, y: 0 }}
                            transition={{ type: 'spring', stiffness: 560, damping: 32, mass: 0.65 }}
                            className={`${
                              tableCardSize === 'sm'
                                ? '-ml-4 mt-3.5 rotate-[6deg] sm:-ml-5 sm:mt-4 short:-ml-4 short:mt-3 mland:-ml-3 mland:mt-2.5'
                                : '-ml-2.5 mt-2.5 rotate-[6deg] sm:-ml-3 sm:mt-3 short:-ml-2 short:mt-2 mland:-ml-2 mland:mt-2'
                            } ${
                              isDefFinal
                                ? 'relative z-30 rounded-lg ring-2 ring-amber-300 shadow-[0_0_24px_rgba(251,191,36,0.85)]'
                                : ''
                            }`}
                          >
                            <PlayingCard
                              card={bout.defense}
                              fourColor={fourColor}
                              isPower={bout.defense.suit === baiChu.trumpSuit}
                              showHeoLabel={false}
                              badgeTone={isDefFinal ? 'final' : 'amber'}
                              badgeText={
                                isDefFinal
                                  ? bout.defense.suit === baiChu.trumpSuit
                                    ? 'Chủ · Cuối'
                                    : 'Lá cuối'
                                  : bout.defense.suit === baiChu.trumpSuit
                                    ? 'Chủ'
                                    : undefined
                              }
                              size={tableCardSize}
                              layoutId={`${roundKey}-${bout.defense.id}`}
                              elevation="table"
                            />
                          </motion.div>
                        )}
                      </div>
                    );
                  })}

                  {/* Extra Pile-On Cards during Taking Phase */}
                  {baiChu.pileOnCards.map((p) => {
                    const pileOrigin = getSeatFlightOffset(p.fromSeatIndex, effectiveViewerSeat);
                    const isPileFinal = finishRevealCardIds.has(p.card.id);
                    return (
                      <motion.div
                        key={p.card.id}
                        initial={{ scale: 0.85, opacity: 0, x: pileOrigin.x, y: pileOrigin.y }}
                        animate={{ scale: 1, opacity: 1, x: 0, y: 0 }}
                        transition={{ type: 'spring', stiffness: 540, damping: 32, mass: 0.65 }}
                        className={`shrink-0 ${
                          isPileFinal
                            ? 'relative z-30 rounded-lg ring-2 ring-amber-300 shadow-[0_0_24px_rgba(251,191,36,0.85)]'
                            : ''
                        }`}
                      >
                        <PlayingCard
                          card={p.card}
                          fourColor={fourColor}
                          isPower={p.card.suit === baiChu.trumpSuit}
                          showHeoLabel={false}
                          badgeTone={isPileFinal ? 'final' : 'amber'}
                          badgeText={
                            isPileFinal
                              ? p.card.suit === baiChu.trumpSuit
                                ? 'Chủ · Cuối'
                                : 'Lá cuối'
                              : 'Gửi'
                          }
                          size={tableCardSize}
                          layoutId={`${roundKey}-${p.card.id}`}
                          elevation="table"
                        />
                      </motion.div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* PHASE 5: TEAMMATE 1v2 DECISION */}
      {baiChu.phase === 'teammate-decision' && (
        <motion.div
          initial={{ opacity: 0, scale: 0.94 }}
          animate={{ opacity: 1, scale: 1 }}
          className="z-20 max-h-[calc(100dvh-96px)] w-full max-w-sm overflow-y-auto overscroll-contain rounded-2xl border border-amber-300/50 bg-[#081512]/95 p-4 text-center shadow-2xl backdrop-blur-xl mland:max-h-[calc(100dvh-76px)] mland:p-2.5"
        >
          <p className="font-display text-sm font-bold text-amber-200 sm:text-base mland:text-xs">
            Đồng đội đã về nhất!
          </p>
          <p className="mt-1 text-[11px] text-stone-300 mland:text-[10px]">
            {isMyTeammateDecision
              ? 'Nếu bạn đánh tiếp vòng 3 người và không về cuối, đội mình sẽ THẮNG! Đầu hàng sẽ tính HÒA.'
              : `Đang chờ ${seatNames[baiChu.teammateDecisionSeatIndex ?? 0]} chọn Đánh tiếp hay Đầu hàng...`}
          </p>
          {isMyTeammateDecision && (
            <div className="mt-3 grid grid-cols-2 gap-2 mland:mt-2">
              <button
                type="button"
                onClick={() => onTeammateChoice('surrender')}
                className="interactive-btn min-h-[38px] rounded-full border border-stone-400/40 bg-stone-800 px-3 py-1 text-xs font-bold text-stone-200 mland:min-h-[32px]"
              >
                Đầu hàng (Hòa)
              </button>
              <button
                type="button"
                onClick={() => onTeammateChoice('continue')}
                className="interactive-btn min-h-[38px] rounded-full bg-gradient-to-r from-[#f4d47c] to-[#c48f29] px-3 py-1 text-xs font-extrabold text-stone-950 shadow mland:min-h-[32px]"
              >
                Đánh tiếp (Vòng 3 người)
              </button>
            </div>
          )}
        </motion.div>
      )}

      {/* PHASE 6: ENDED SUMMARY PILL (visible when user dismisses modal to inspect hands) */}
      {baiChu.phase === 'ended' && (
        <div className="z-10 flex flex-col items-center gap-1 rounded-2xl border border-amber-300/40 bg-black/60 px-4 py-2 text-center shadow-lg backdrop-blur-md">
          <p className="font-display text-xs font-bold text-amber-200 sm:text-sm">
            Ván Bài Chủ kết thúc
          </p>
          {baiChu.finishOrder.length > 0 && (
            <p className="text-[11px] font-semibold text-stone-200">
              {baiChu.finishOrder
                .map((seatIdx, i) => `#${i + 1} ${seatNames[seatIdx] ?? `Ghế ${seatIdx + 1}`}`)
                .join(' · ')}
            </p>
          )}
        </div>
      )}

      {/* DRAMATIC CENTER CALLOUT BANNER */}
      <AnimatePresence>
        {fxEvent && (
          <motion.div
            key={fxEvent.id}
            initial={{ opacity: 0, scale: 0.84, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: -8 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
            className="pointer-events-none absolute z-30 flex flex-col items-center rounded-2xl border border-amber-300/75 bg-gradient-to-b from-[#23190b]/95 via-[#130e06]/95 to-[#090704]/95 px-5 py-2.5 text-center shadow-[0_12px_40px_rgba(0,0,0,0.75)] backdrop-blur-md"
          >
            <div className="flex items-center gap-1.5">
              <Sparkles className="h-4 w-4 text-amber-300" />
              <span className="font-display text-lg font-bold tracking-wider text-amber-200 sm:text-2xl">
                {fxEvent.title}
              </span>
              <Sparkles className="h-4 w-4 text-amber-300" />
            </div>
            {fxEvent.subtitle && (
              <span className="mt-0.5 text-[11px] font-semibold text-amber-100/80 sm:text-xs">
                {fxEvent.subtitle}
              </span>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
