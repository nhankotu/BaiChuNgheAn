import { motion } from 'motion/react';
import {
  ArrowLeftRight,
  Bot,
  Check,
  Crown,
  Hand,
  HelpCircle,
  Mic,
  MicOff,
  Plus,
  Shield,
  Swords,
  UserPlus,
  WifiOff,
  X,
  Zap,
} from 'lucide-react';
import type { Card, GameMode } from '../types/card';
import { CardBackPattern, PlayingCard } from './PlayingCard';

export interface SeatDisplayData {
  name: string;
  initials: string;
  accent: string;
  score: number;
  matchPoints?: number;
  cardCount: number;
  revealedCards?: Card[];
  passed: boolean;
  declaredSam: boolean;
  isSpeaking: boolean;
  isBot?: boolean;
  botControlled?: boolean;
  isHost?: boolean;
  isReady?: boolean;
  connected?: boolean;
  voiceJoined?: boolean;
  micMuted?: boolean;
  teamBadge?: { label: string; tone: 'ally' | 'enemy' | 'done' };
}

export type SeatCombatRole =
  | 'attacker'
  | 'attacker-done'
  | 'attacker-wait'
  | 'defender-turn'
  | 'defender-wait'
  | 'defender-asking'
  | 'taking'
  | 'pile-sender'
  | 'pile-done'
  | 'ally-asking'
  | 'ally-feed'
  | null;

export interface CombatRoleMeta {
  label: string;
  selfLabel: string;
  acting: boolean;
  tone: 'amber' | 'rose' | 'cyan' | 'emerald' | 'muted';
}

export const COMBAT_ROLE_META: Record<Exclude<SeatCombatRole, null>, CombatRoleMeta> = {
  attacker: { label: 'Lượt tấn', selfLabel: 'Lượt bạn tấn', acting: true, tone: 'amber' },
  'attacker-wait': { label: 'Đã tấn', selfLabel: 'Đã tấn · Chờ đỡ', acting: false, tone: 'muted' },
  'attacker-done': { label: 'Đã xong', selfLabel: '✓ Đã xong', acting: false, tone: 'emerald' },
  'defender-turn': { label: 'Đang đỡ', selfLabel: 'Lượt bạn đỡ', acting: true, tone: 'rose' },
  'defender-wait': { label: 'Bị tấn', selfLabel: 'Đang bị tấn', acting: false, tone: 'muted' },
  'defender-asking': { label: 'Trả lời?', selfLabel: 'Trả lời xả bài?', acting: true, tone: 'cyan' },
  taking: { label: 'Ôm bài', selfLabel: 'Đang ôm bài', acting: false, tone: 'rose' },
  'pile-sender': { label: '+ Gửi bài', selfLabel: 'Lượt bạn gửi', acting: true, tone: 'rose' },
  'pile-done': { label: 'Đã xong', selfLabel: '✓ Đã xong gửi', acting: false, tone: 'emerald' },
  'ally-asking': { label: 'Hỏi xả?', selfLabel: 'Hỏi xả bài?', acting: true, tone: 'cyan' },
  'ally-feed': { label: 'Xả bài', selfLabel: 'Lượt xả bài', acting: true, tone: 'cyan' },
};

export function CombatRoleIcon({
  role,
  className = 'h-2.5 w-2.5 shrink-0',
}: {
  role: Exclude<SeatCombatRole, null>;
  className?: string;
}) {
  switch (role) {
    case 'attacker':
    case 'attacker-wait':
      return <Swords className={className} />;
    case 'attacker-done':
    case 'pile-done':
      return <Check className={className} />;
    case 'defender-turn':
    case 'defender-wait':
      return <Shield className={className} />;
    case 'defender-asking':
      return <HelpCircle className={className} />;
    case 'taking':
      return <Hand className={className} />;
    case 'pile-sender':
      return <Plus className={className} />;
    case 'ally-asking':
    case 'ally-feed':
      return <Zap className={className} />;
  }
}

export function getCombatPillClass(meta: CombatRoleMeta): string {
  switch (meta.tone) {
    case 'amber':
      return 'border-amber-300/85 bg-amber-500/25 text-amber-100';
    case 'rose':
      return meta.acting
        ? 'border-rose-300/90 bg-rose-600/40 text-rose-100'
        : 'border-rose-400/60 bg-rose-950/85 text-rose-200';
    case 'cyan':
      return 'border-cyan-300/85 bg-cyan-500/25 text-cyan-100';
    case 'emerald':
      return 'border-emerald-400/50 bg-emerald-950/80 text-emerald-200';
    case 'muted':
      return 'border-white/15 bg-black/55 text-stone-300';
  }
}

interface OpponentSeatProps {
  seat: SeatDisplayData | null;
  isTurn: boolean;
  isWaiting?: boolean;
  mode: GameMode;
  matchTargetPoints?: number | null;
  turnLimitSec?: number | null;
  turnEndsAt?: number | null;
  fourColor?: boolean;
  micEnabled: boolean;
  layoutPosition: 'top' | 'left' | 'right';
  combatRole?: SeatCombatRole;
  hasUndefendedThreat?: boolean;
  canRemoveBot?: boolean;
  onRemoveBot?: () => void;
  canEnableBotTakeover?: boolean;
  onEnableBotTakeover?: () => void;
  emptyLabel?: string;
  emptyTeamBadge?: { label: string; tone: 'gold' | 'sky' };
  canSitOrMoveHere?: boolean;
  onSitOrMoveHere?: () => void;
  canSwapHere?: boolean;
  swapButtonLabel?: string;
  onSwapHere?: () => void;
}

export function OpponentSeat({
  seat,
  isTurn,
  isWaiting = false,
  mode,
  matchTargetPoints,
  turnLimitSec,
  turnEndsAt,
  fourColor = false,
  micEnabled,
  layoutPosition,
  combatRole = null,
  hasUndefendedThreat = false,
  canRemoveBot = false,
  onRemoveBot,
  canEnableBotTakeover = false,
  onEnableBotTakeover,
  emptyLabel = 'Ghế trống',
  emptyTeamBadge,
  canSitOrMoveHere = false,
  onSitOrMoveHere,
  canSwapHere = false,
  swapButtonLabel = 'Đổi chỗ',
  onSwapHere,
}: OpponentSeatProps) {
  if (!seat) {
    if (canSitOrMoveHere && onSitOrMoveHere) {
      return (
        <button
          type="button"
          onClick={onSitOrMoveHere}
          className="interactive-btn flex flex-col items-center justify-center rounded-2xl border border-dashed border-amber-300/45 bg-black/30 px-3 py-2 text-center backdrop-blur-sm transition hover:border-amber-300/80 hover:bg-amber-500/15 mland:px-2 mland:py-1"
        >
          <UserPlus className="h-4 w-4 text-amber-200/85 mland:h-3.5 mland:w-3.5" />
          {emptyTeamBadge && (
            <span
              className={`mt-0.5 rounded-full border px-1.5 py-[1px] text-[8px] font-extrabold uppercase tracking-wider ${
                emptyTeamBadge.tone === 'gold'
                  ? 'border-amber-300/55 bg-amber-400/20 text-amber-200'
                  : 'border-sky-300/55 bg-sky-400/20 text-sky-200'
              }`}
            >
              {emptyTeamBadge.label}
            </span>
          )}
          <span className="mt-0.5 text-[10px] font-bold text-amber-100 mland:text-[9px]">
            {emptyLabel}
          </span>
        </button>
      );
    }
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/15 bg-black/20 px-3 py-2 text-center backdrop-blur-sm mland:px-2 mland:py-1">
        <UserPlus className="h-4 w-4 text-amber-200/45 mland:h-3.5 mland:w-3.5" />
        <span className="mt-0.5 text-[10px] font-semibold text-stone-300/60 mland:text-[9px]">{emptyLabel}</span>
      </div>
    );
  }

  const cardCount = seat.cardCount;
  const fanPreviewCount = Math.min(5, Math.max(0, cardCount));
  const isLowOne = !isWaiting && mode === 'sam' && cardCount === 1;
  const showMicBadge = micEnabled || seat.voiceJoined;
  const isDisconnected = seat.connected === false;

  // Graduated border & badge warning colors for remaining cards
  // >8: progressively yellow/amber | 6..8: safe green | <6: progressively red
  const cardCountStyle =
    cardCount <= 2
      ? {
          cardBorder:
            'border-red-500 ring-1 ring-red-500/80 shadow-[0_0_12px_rgba(239,68,68,0.65)]',
          badge:
            'border-red-300 bg-red-600 text-white animate-pulse shadow-[0_0_10px_rgba(239,68,68,0.75)]',
        }
      : cardCount <= 4
        ? {
            cardBorder: 'border-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.45)]',
            badge: 'border-rose-300/90 bg-rose-600 text-white',
          }
        : cardCount <= 5
          ? {
              cardBorder: 'border-rose-400/90',
              badge: 'border-rose-300/80 bg-rose-500/95 text-white',
            }
          : cardCount <= 8
            ? {
                cardBorder: 'border-emerald-400/90',
                badge: 'border-emerald-300/80 bg-emerald-600/95 text-emerald-50',
              }
            : cardCount <= 10
              ? {
                  cardBorder: 'border-yellow-300/90',
                  badge: 'border-yellow-200 bg-yellow-400 text-stone-950',
                }
              : cardCount <= 13
                ? {
                    cardBorder:
                      'border-amber-400 ring-1 ring-amber-400/60 shadow-[0_0_8px_rgba(251,191,36,0.45)]',
                    badge: 'border-amber-200 bg-amber-400 text-stone-950',
                  }
                : {
                    cardBorder:
                      'border-amber-300 ring-2 ring-amber-400/85 shadow-[0_0_12px_rgba(251,191,36,0.65)]',
                    badge:
                      'border-amber-100 bg-amber-300 font-black text-stone-950 shadow-[0_0_10px_rgba(251,191,36,0.65)]',
                  };

  return (
    <div
      className={`relative flex items-center gap-2 sm:gap-3 mland:flex-row mland:gap-1.5 ${
        layoutPosition === 'top'
          ? 'flex-row'
          : layoutPosition === 'left'
            ? 'flex-col sm:flex-row'
            : 'flex-col sm:flex-row-reverse mland:flex-row-reverse'
      }`}
    >
      {/* Avatar + Active Turn Ring + Voice Speaking Halo */}
      <div className="relative flex flex-col items-center">
        <div className="relative flex h-11 w-11 items-center justify-center sm:h-13 sm:w-13 short:h-9 short:w-9 mland:h-8 mland:w-8">
          {showMicBadge && seat.isSpeaking && !seat.micMuted && (
            <span className="voice-halo pointer-events-none absolute inset-0 rounded-full border-2 border-emerald-400/80" />
          )}

          {/* Combat Role Target / Acting Halo (ONLY bright/pulsing when it's this seat's turn) */}
          {combatRole && (() => {
            const meta = COMBAT_ROLE_META[combatRole];
            if (!meta.acting && combatRole !== 'taking') return null;
            const ringCls =
              meta.tone === 'amber'
                ? 'border-amber-300/90 shadow-[0_0_18px_rgba(251,191,36,0.65)]'
                : meta.tone === 'cyan'
                  ? 'border-cyan-300/90 shadow-[0_0_18px_rgba(34,211,238,0.65)]'
                  : 'border-rose-400/90 shadow-[0_0_18px_rgba(251,113,133,0.65)]';
            const shouldPulse =
              combatRole === 'defender-turn' ||
              combatRole === 'defender-asking' ||
              combatRole === 'taking' ||
              combatRole === 'pile-sender' ||
              (hasUndefendedThreat && meta.acting);
            return (
              <span
                className={`pointer-events-none absolute -inset-1 rounded-full border-2 ${ringCls} ${
                  shouldPulse ? 'target-ring-pulse' : ''
                }`}
              />
            );
          })()}

          {/* Turn Timer SVG Ring */}
          <svg className="pointer-events-none absolute inset-0 h-full w-full -rotate-90" viewBox="0 0 48 48">
            <circle
              cx="24"
              cy="24"
              r="21.5"
              fill="none"
              stroke="rgba(255,255,255,0.12)"
              strokeWidth="2.5"
            />
            {isTurn &&
              (turnLimitSec && turnLimitSec > 0 ? (
                <motion.circle
                  key={turnEndsAt ?? 'turn'}
                  cx="24"
                  cy="24"
                  r="21.5"
                  fill="none"
                  stroke="#f4d47c"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeDasharray="135"
                  initial={{
                    strokeDashoffset: turnEndsAt
                      ? 135 * (1 - Math.min(1, Math.max(0, (turnEndsAt - Date.now()) / (turnLimitSec * 1000))))
                      : 0,
                  }}
                  animate={{ strokeDashoffset: 135 }}
                  transition={{
                    duration: turnEndsAt ? Math.max(0.5, (turnEndsAt - Date.now()) / 1000) : turnLimitSec,
                    ease: 'linear',
                  }}
                />
              ) : (
                <circle
                  cx="24"
                  cy="24"
                  r="21.5"
                  fill="none"
                  stroke="#f4d47c"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeDasharray="135"
                  strokeDashoffset="0"
                />
              ))}
          </svg>

          <div
            className={`flex h-9 w-9 items-center justify-center rounded-full border text-xs font-bold tracking-wide text-white shadow-lg transition-transform duration-200 sm:h-11 sm:w-11 sm:text-sm short:h-8 short:w-8 short:text-xs mland:h-7 mland:w-7 mland:text-[10px] ${
              seat.botControlled
                ? 'border-cyan-300 ring-2 ring-cyan-400/80 shadow-[0_0_16px_rgba(34,211,238,0.45)]'
                : combatRole && COMBAT_ROLE_META[combatRole].acting
                  ? COMBAT_ROLE_META[combatRole].tone === 'rose'
                    ? 'scale-105 border-rose-300 shadow-[0_0_18px_rgba(251,113,133,0.6)]'
                    : COMBAT_ROLE_META[combatRole].tone === 'cyan'
                      ? 'scale-105 border-cyan-300 shadow-[0_0_18px_rgba(34,211,238,0.6)]'
                      : 'scale-105 border-amber-300 shadow-[0_0_18px_rgba(251,191,36,0.6)]'
                  : combatRole === 'taking'
                    ? 'border-rose-400/75'
                    : isTurn
                      ? 'scale-105 border-[#f4d47c] shadow-[0_0_16px_rgba(244,212,124,0.45)]'
                      : 'border-white/20'
            } ${isDisconnected && !seat.botControlled ? 'opacity-50' : ''}`}
            style={{ background: seat.accent }}
          >
            {seat.initials}
          </div>

          {seat.botControlled && (
            <span
              title="Bot đang đánh thay"
              className="absolute -right-0.5 -top-0.5 flex h-4 w-4 items-center justify-center rounded-full border border-stone-950 bg-cyan-400 text-stone-950 shadow"
            >
              <Bot className="h-2.5 w-2.5" />
            </span>
          )}

          {/* Host Crown or Bot Icon */}
          {seat.isHost && (
            <span
              title="Chủ bàn"
              className="absolute -left-0.5 -top-0.5 flex h-4 w-4 items-center justify-center rounded-full border border-stone-900 bg-amber-400 text-stone-950 shadow"
            >
              <Crown className="h-2.5 w-2.5" />
            </span>
          )}
          {seat.isBot && !seat.isHost && (
            <span
              title="Người máy"
              className="absolute -left-0.5 -top-0.5 flex h-4 w-4 items-center justify-center rounded-full border border-stone-900 bg-sky-500 text-white shadow"
            >
              <Bot className="h-2.5 w-2.5" />
            </span>
          )}

          {/* Remove Bot Button for Host in Waiting Room */}
          {canRemoveBot && seat.isBot && onRemoveBot && (
            <button
              type="button"
              onClick={onRemoveBot}
              title="Gỡ Bot"
              aria-label="Gỡ Bot"
              className="interactive-btn absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full border border-stone-900 bg-rose-600 text-white shadow"
            >
              <X className="h-3 w-3" />
            </button>
          )}

          {/* Mic badge */}
          {showMicBadge && !seat.isBot && (
            <span
              className={`absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full border border-stone-900 shadow ${
                seat.micMuted
                  ? 'bg-rose-900 text-rose-200'
                  : seat.isSpeaking
                    ? 'bg-emerald-500 text-stone-950'
                    : 'bg-stone-800 text-emerald-300'
              }`}
            >
              {seat.micMuted ? <MicOff className="h-2.5 w-2.5" /> : <Mic className="h-2.5 w-2.5" />}
            </span>
          )}
        </div>

        {/* Name & Score Pill */}
        <div className="mt-1 flex flex-col items-center rounded-lg border border-white/10 bg-black/45 px-2 py-0.5 backdrop-blur-md short:mt-0.5 short:py-0 mland:mt-0.5 mland:px-1.5 mland:py-0">
          <span className="max-w-[74px] truncate text-[10px] font-semibold text-stone-100 sm:max-w-[96px] sm:text-xs mland:max-w-[72px] mland:text-[9px]">
            {seat.name}
          </span>
          <span className="text-[9px] font-bold text-amber-300/90 sm:text-[10px] mland:text-[8px]">
            {seat.matchPoints !== undefined
              ? matchTargetPoints
                ? `${seat.matchPoints}/${matchTargetPoints} điểm`
                : `${seat.matchPoints} điểm`
              : `${seat.score.toLocaleString('vi-VN')} điểm`}
          </span>
        </div>

        {(seat.teamBadge || (!isWaiting && combatRole)) && (
          <div className="mt-0.5 flex flex-wrap items-center justify-center gap-1">
            {seat.teamBadge && (
              <span
                className={`rounded-full border px-1.5 py-[1px] text-[8px] font-extrabold uppercase tracking-wider sm:text-[9px] ${
                  seat.teamBadge.tone === 'ally'
                    ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200'
                    : seat.teamBadge.tone === 'done'
                      ? 'border-amber-300/70 bg-amber-400 text-stone-950'
                      : 'border-rose-400/40 bg-rose-500/20 text-rose-200'
                }`}
              >
                {seat.teamBadge.label}
              </span>
            )}

            {/* Active Combat Role Pill */}
            {!isWaiting && combatRole && (() => {
              const meta = COMBAT_ROLE_META[combatRole];
              return (
                <span
                  className={`flex items-center gap-0.5 whitespace-nowrap rounded-full border px-1.5 py-[1px] text-[9px] font-extrabold leading-none shadow-md mland:text-[8px] ${getCombatPillClass(meta)}`}
                >
                  <CombatRoleIcon role={combatRole} className="h-2.5 w-2.5 shrink-0" />
                  <span>{meta.label}</span>
                </span>
              );
            })()}
          </div>
        )}

        {/* Status Badges */}
        {seat.botControlled ? (
          <span className="mt-1 flex animate-pulse items-center gap-1 rounded-full border border-cyan-300/75 bg-cyan-950/95 px-2 py-0.5 text-[9px] font-extrabold text-cyan-200 shadow-[0_0_12px_rgba(34,211,238,0.35)]">
            <Bot className="h-2.5 w-2.5 text-cyan-300" /> Bot đánh thay
          </span>
        ) : isDisconnected ? (
          <div className="mt-1 flex flex-col items-center gap-1">
            <span className="flex items-center gap-0.5 rounded-full border border-rose-400/50 bg-rose-950/90 px-2 py-0.5 text-[9px] font-bold text-rose-200">
              <WifiOff className="h-2.5 w-2.5" /> Mất mạng
            </span>
            {canEnableBotTakeover && onEnableBotTakeover && (
              <button
                type="button"
                onClick={onEnableBotTakeover}
                className="interactive-btn flex items-center gap-0.5 rounded-full border border-cyan-300/65 bg-cyan-500/20 px-2 py-0.5 text-[9px] font-extrabold text-cyan-200 shadow"
              >
                <Bot className="h-2.5 w-2.5" /> Cho Bot đánh
              </button>
            )}
          </div>
        ) : null}
        {isWaiting && !isDisconnected && !seat.isHost && (
          <span
            className={`mt-1 flex items-center gap-0.5 rounded-full border px-2 py-0.5 text-[9px] font-bold ${
              seat.isReady
                ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200'
                : 'border-white/15 bg-black/45 text-stone-400'
            }`}
          >
            {seat.isReady && <Check className="h-2.5 w-2.5" />}
            {seat.isReady ? 'Sẵn sàng' : 'Đang đợi'}
          </span>
        )}
        {isWaiting && canSwapHere && onSwapHere && (
          <button
            type="button"
            onClick={onSwapHere}
            className="interactive-btn mt-1 flex items-center gap-1 rounded-full border border-amber-300/50 bg-amber-500/15 px-2 py-0.5 text-[9px] font-bold text-amber-100 hover:bg-amber-500/25 mland:text-[8px]"
          >
            <ArrowLeftRight className="h-2.5 w-2.5" />
            <span>{swapButtonLabel}</span>
          </button>
        )}
        {!isWaiting && seat.passed && (
          <span className="mt-1 rounded-full border border-stone-500/40 bg-stone-900/85 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-stone-300">
            Bỏ lượt
          </span>
        )}
        {!isWaiting && seat.declaredSam && (
          <span className="mt-1 rounded-full border border-rose-400/70 bg-rose-600/90 px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-white shadow">
            Xin Sâm!
          </span>
        )}
        {isLowOne && (
          <span className="mt-1 animate-pulse rounded-full border border-amber-300 bg-rose-700 px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-amber-100 shadow">
            Báo 1 lá!
          </span>
        )}
      </div>

      {/* Compact Fanned Card-Back OR Revealed Open Hand (for spectators when allowed, or at round end) */}
      {cardCount > 0 &&
        (seat.revealedCards && seat.revealedCards.length > 0 ? (
          <div
            className={`relative flex flex-wrap items-center justify-center ${
              seat.revealedCards.length > 8
                ? 'max-w-[210px] -space-x-5 sm:max-w-[270px] sm:-space-x-4 mland:max-w-[165px] mland:-space-x-5'
                : 'max-w-[160px] -space-x-4 sm:max-w-[200px] sm:-space-x-3 mland:max-w-[130px] mland:-space-x-4'
            }`}
          >
            {seat.revealedCards.map((c) => (
              <div key={c.id} className="shrink-0">
                <PlayingCard card={c} fourColor={fourColor} showHeoLabel={false} size="xs" elevation="table" />
              </div>
            ))}
            <span
              className={`ml-1 rounded-full border px-1.5 py-[1px] text-[9px] font-extrabold shadow-md ${cardCountStyle.badge}`}
            >
              {cardCount}
            </span>
          </div>
        ) : (
          <div className="relative flex items-center justify-center">
            <div className="relative h-[44px] w-[48px] sm:h-[62px] sm:w-[68px] md:h-[74px] md:w-[84px] short:h-[58px] short:w-[64px] mland:h-[34px] mland:w-[38px]">
              {Array.from({ length: fanPreviewCount }).map((_, idx) => {
                const offset = idx - (fanPreviewCount - 1) / 2;
                return (
                  <div
                    key={idx}
                    className={`absolute left-1/2 top-0 aspect-[5/7] w-[28px] overflow-hidden rounded-[4px] border-[1.5px] shadow-md transition-colors duration-200 sm:w-[40px] sm:rounded-[6px] md:w-[48px] short:w-[38px] mland:w-[22px] ${cardCountStyle.cardBorder}`}
                    style={{
                      transform: `translateX(calc(-50% + ${offset * 5}px)) rotate(${offset * 6.5}deg)`,
                      transformOrigin: 'bottom center',
                    }}
                  >
                    <CardBackPattern />
                  </div>
                );
              })}
              <div
                className={`absolute -bottom-1.5 left-1/2 -translate-x-1/2 rounded-full border px-2 py-[1px] text-[11px] font-black shadow-md transition-colors duration-200 sm:text-xs mland:px-1.5 mland:text-[9px] ${cardCountStyle.badge}`}
              >
                {cardCount}
              </div>
            </div>
          </div>
        ))}
    </div>
  );
}
