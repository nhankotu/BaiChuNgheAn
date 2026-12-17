import React, { memo } from 'react';
import { motion } from 'motion/react';
import type { Card, Suit } from '../types/card';
import type { DefensePairVisual } from '../engine/baiChu';
import { formatRank } from '../engine/deck';

export type CardSize = 'xs' | 'sm' | 'md' | 'lg';

interface PlayingCardProps {
  card: Card;
  faceUp?: boolean;
  fourColor?: boolean;
  selected?: boolean;
  isMeld?: boolean;
  isPower?: boolean;
  showHeoLabel?: boolean;
  size?: CardSize;
  layoutId?: string;
  elevation?: 'rest' | 'selected' | 'table';
  onClick?: () => void;
  className?: string;
  badgeText?: string;
  badgeTone?: 'amber' | 'final' | 'ally';
  pairVisual?: DefensePairVisual | null;
}

const SIZE_CLASSES: Record<CardSize, string> = {
  xs: 'w-9 sm:w-10 short:w-8 mland:w-[30px] rounded-[6px] mland:rounded-[4px]',
  sm: 'w-12 sm:w-14 short:w-[46px] mland:w-[38px] rounded-[8px] short:rounded-[7px] mland:rounded-[6px]',
  md: 'w-[54px] sm:w-[70px] md:w-[78px] short:w-[60px] mland:w-[44px] rounded-[8px] sm:rounded-[11px] short:rounded-[9px] mland:rounded-[7px]',
  lg: 'w-[56px] sm:w-[80px] md:w-[92px] short:w-[70px] mland:w-[54px] rounded-[8px] sm:rounded-[12px] short:rounded-[10px] mland:rounded-[8px]',
};

const CORNER_TEXT: Record<CardSize, string> = {
  xs: 'text-[10px] mland:text-[9px] leading-none',
  sm: 'text-[12px] mland:text-[10px] leading-none',
  md: 'text-[13px] sm:text-[16px] mland:text-[11px] leading-none',
  lg: 'text-[13px] sm:text-[18px] md:text-[20px] short:text-[16px] mland:text-[13px] leading-none',
};

function getSuitColor(suit: Suit, fourColor: boolean): string {
  if (!fourColor) {
    return suit === 'hearts' || suit === 'diamonds' ? '#be123c' : '#111827';
  }
  switch (suit) {
    case 'spades':
      return '#0f172a';
    case 'hearts':
      return '#dc2626';
    case 'diamonds':
      return '#2563eb';
    case 'clubs':
      return '#047857';
  }
}

function SuitGlyph({ suit, className = '' }: { suit: Suit; className?: string }) {
  switch (suit) {
    case 'spades':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
          <path d="M12 2C9 6.2 4 10.1 4 14.3c0 2.6 2 4.5 4.4 4.5 1.3 0 2.4-.6 3.1-1.5-.2 1.8-.9 3.3-2.2 4.7h5.4c-1.3-1.4-2-2.9-2.2-4.7.7.9 1.8 1.5 3.1 1.5 2.4 0 4.4-1.9 4.4-4.5C20 10.1 15 6.2 12 2z" />
        </svg>
      );
    case 'hearts':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
          <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
        </svg>
      );
    case 'diamonds':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
          <path d="M12 2L4.5 12 12 22l7.5-10L12 2z" />
        </svg>
      );
    case 'clubs':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
          <path d="M12 2.5a4.1 4.1 0 0 0-4.1 4.1c0 1.1.4 2.1 1.1 2.8a4.2 4.2 0 0 0-5.5 4c0 2.3 1.9 4.2 4.2 4.2 1.3 0 2.5-.6 3.3-1.6-.2 1.9-.9 3.6-2.2 5h6.4c-1.3-1.4-2-3.1-2.2-5 .8 1 2 1.6 3.3 1.6 2.3 0 4.2-1.9 4.2-4.2a4.2 4.2 0 0 0-5.5-4c.7-.7 1.1-1.7 1.1-2.8A4.1 4.1 0 0 0 12 2.5z" />
        </svg>
      );
  }
}

function CourtCenterEmblem({ rank, color }: { rank: number; color: string }) {
  const label = rank === 11 ? 'J' : rank === 12 ? 'Q' : 'K';
  return (
    <div
      className="relative flex h-[56%] w-[64%] flex-col items-center justify-center rounded-md border border-amber-600/45 bg-gradient-to-b from-amber-50/70 via-white/40 to-amber-100/50"
      style={{ color }}
    >
      <svg viewBox="0 0 40 16" className="h-3 w-7 text-amber-600/85" fill="currentColor" aria-hidden="true">
        <path d="M4 13L2 4l9 5 9-7 9 7 9-5-2 9H4z" />
      </svg>
      <span className="font-card-court text-base font-bold leading-none sm:text-xl md:text-2xl">{label}</span>
      <span className="mt-0.5 h-[1px] w-6 bg-amber-600/40" />
    </div>
  );
}

export const CardBackPattern = memo(function CardBackPattern({ className = '' }: { className?: string }) {
  return (
    <div
      className={`relative h-full w-full overflow-hidden bg-gradient-to-br from-[#162747] via-[#0e1b35] to-[#081022] p-[4px] ${className}`}
    >
      <div className="relative flex h-full w-full items-center justify-center rounded-[5px] border border-[#d4af37]/55 bg-[#0d1931]">
        <svg className="h-full w-full opacity-90" viewBox="0 0 100 140" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <pattern id="royal-lattice" width="16" height="16" patternUnits="userSpaceOnUse">
              <path d="M8 0 L16 8 L8 16 L0 8 Z" fill="none" stroke="#d4af37" strokeWidth="0.7" strokeOpacity="0.45" />
              <circle cx="8" cy="8" r="1.3" fill="#e5be67" fillOpacity="0.55" />
            </pattern>
          </defs>
          <rect x="4" y="4" width="92" height="132" rx="4" fill="url(#royal-lattice)" stroke="#d4af37" strokeWidth="1" strokeOpacity="0.65" />
          <circle cx="50" cy="70" r="17" fill="#0d1931" stroke="#e5be67" strokeWidth="1.2" />
          <path d="M50 57 L59 70 L50 83 L41 70 Z" fill="#d4af37" fillOpacity="0.85" />
          <circle cx="50" cy="70" r="3.5" fill="#0d1931" />
        </svg>
      </div>
    </div>
  );
});

export const PlayingCard = memo(function PlayingCard({
  card,
  faceUp = true,
  fourColor = false,
  selected = false,
  isMeld = false,
  isPower = false,
  showHeoLabel = true,
  size = 'lg',
  layoutId,
  elevation = 'rest',
  onClick,
  className = '',
  badgeText,
  badgeTone = 'amber',
  pairVisual = null,
}: PlayingCardProps) {
  const rankLabel = formatRank(card.rank);
  const color = getSuitColor(card.suit, fourColor);
  const isCourt = card.rank >= 11 && card.rank <= 13;
  const isAce = card.rank === 14;
  const isTwo = card.rank === 15;
  const badgeToneClass =
    badgeTone === 'final'
      ? 'bg-gradient-to-r from-amber-300 via-yellow-200 to-amber-300 text-stone-950 ring-1 ring-amber-900/60 shadow-[0_2px_10px_rgba(251,191,36,0.75)]'
      : badgeTone === 'ally'
        ? 'bg-cyan-400 text-stone-950 ring-1 ring-cyan-950/40 shadow-sm'
        : 'bg-amber-400 text-stone-950 ring-1 ring-amber-950/30 shadow-sm';
  const isCompactBadge = size === 'xs' || size === 'sm';

  const shadowClass =
    selected || elevation === 'selected'
      ? 'card-shadow-selected'
      : elevation === 'table'
        ? 'card-shadow-table'
        : 'card-shadow-rest';

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || (!isPower && !isTwo && !isAce)) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const mx = ((e.clientX - rect.left) / rect.width) * 100;
    const my = ((e.clientY - rect.top) / rect.height) * 100;
    e.currentTarget.style.setProperty('--mx', `${mx.toFixed(1)}%`);
    e.currentTarget.style.setProperty('--my', `${my.toFixed(1)}%`);
  };

  return (
    <motion.div
      layoutId={layoutId}
      transition={{ layout: { type: 'spring', stiffness: 680, damping: 36, mass: 0.65 } }}
      onClick={onClick}
      onPointerMove={handlePointerMove}
      className={`card-perspective relative aspect-[5/7] shrink-0 select-none ${SIZE_CLASSES[size]} ${className}`}
      style={{ WebkitTapHighlightColor: 'transparent' }}
    >
      <motion.div
        className="card-preserve-3d relative h-full w-full"
        animate={{ rotateY: faceUp ? 0 : 180 }}
        transition={{ type: 'spring', stiffness: 360, damping: 26, mass: 0.8 }}
      >
        {/* Front Face */}
        <div
          className={`card-backface-hidden absolute inset-0 overflow-hidden rounded-[inherit] border ${
            selected
              ? 'border-[#f4d47c]'
              : isMeld
                ? 'border-amber-400/90'
                : isPower
                  ? 'border-amber-500/60'
                  : 'border-stone-300/90'
          } bg-gradient-to-b from-[#fffdf9] via-[#fbf7ee] to-[#f2eadb] ${shadowClass} ${
            isPower || isTwo || isAce ? 'card-gold-foil' : ''
          }`}
          style={{ color }}
        >
          {/* Subtle inner luxury frame for power cards */}
          {(isTwo || isAce || isCourt) && (
            <div className="pointer-events-none absolute inset-[3px] rounded-[calc(inherit-3px)] border border-amber-600/20" />
          )}

          {/* Top-left corner index — designed to stay crystal clear in tight mobile fans */}
          <div className="absolute left-[5px] top-[5px] flex flex-col items-center sm:left-[7px] sm:top-[6px] mland:left-[4px] mland:top-[4px]">
            <span className={`font-extrabold tracking-tight ${CORNER_TEXT[size]}`}>
              {rankLabel}
            </span>
            <SuitGlyph
              suit={card.suit}
              className={
                size === 'xs'
                  ? 'mt-0.5 h-2 w-2'
                  : size === 'sm'
                    ? 'mt-0.5 h-2.5 w-2.5'
                    : 'mt-0.5 h-3 w-3 sm:h-3.5 sm:w-3.5 mland:h-2.5 mland:w-2.5'
              }
            />
          </div>

          {/* Center Emblem */}
          <div className="flex h-full w-full items-center justify-center">
            {isCourt ? (
              <CourtCenterEmblem rank={card.rank} color={color} />
            ) : (
              <div className="relative flex flex-col items-center justify-center">
                <SuitGlyph
                  suit={card.suit}
                  className={
                    size === 'xs'
                      ? 'h-4 w-4 mland:h-3.5 mland:w-3.5'
                      : size === 'sm'
                        ? 'h-5 w-5 mland:h-4 mland:w-4'
                        : isAce || isTwo
                          ? 'h-7 w-7 sm:h-9 sm:w-9 md:h-10 md:w-10 mland:h-6 mland:w-6'
                          : 'h-6 w-6 sm:h-8 sm:w-8 mland:h-5 mland:w-5'
                  }
                />
                {isTwo && showHeoLabel && size !== 'xs' && (
                  <span className="mt-0.5 rounded-full bg-amber-500/15 px-1.5 py-[1px] text-[8px] font-bold uppercase tracking-wider text-amber-800 sm:text-[9px] mland:text-[7px]">
                    Heo
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Bottom-right mirrored corner index */}
          {size !== 'xs' && (
            <div className="absolute bottom-[5px] right-[5px] flex rotate-180 flex-col items-center sm:bottom-[6px] sm:right-[7px] mland:bottom-[4px] mland:right-[4px]">
              <span className={`font-extrabold tracking-tight ${CORNER_TEXT[size]}`}>
                {rankLabel}
              </span>
              <SuitGlyph
                suit={card.suit}
                className={
                  size === 'sm'
                    ? 'mt-0.5 h-2.5 w-2.5'
                    : 'mt-0.5 h-3 w-3 sm:h-3.5 sm:w-3.5 mland:h-2.5 mland:w-2.5'
                }
              />
            </div>
          )}

          {/* Optional meld/tag badge for hand cards */}
          {badgeText && faceUp && !isCompactBadge && (
            <div
              className={`pointer-events-none absolute bottom-1 left-1/2 -translate-x-1/2 w-max whitespace-nowrap rounded-full px-2 py-[2px] text-[9px] font-bold leading-none tracking-normal sm:text-[10px] ${badgeToneClass}`}
            >
              {badgeText}
            </div>
          )}
        </div>

        {/* Back Face */}
        <div
          className={`card-backface-hidden absolute inset-0 overflow-hidden rounded-[inherit] border border-amber-300/35 ${shadowClass}`}
          style={{ transform: 'rotateY(180deg)' }}
        >
          <CardBackPattern />
        </div>

        {/* Floating Badge for compact xs/sm cards (outside overflow-hidden face so Vietnamese diacritics never clip or wrap) */}
        {badgeText && faceUp && isCompactBadge && (
          <div
            className={`pointer-events-none absolute -bottom-2 left-1/2 z-20 -translate-x-1/2 w-max whitespace-nowrap rounded-full px-1.5 py-[2px] text-[8px] font-bold leading-none tracking-normal sm:text-[9px] mland:text-[7.5px] ${badgeToneClass}`}
          >
            {badgeText}
          </div>
        )}

        {/* Paired Color + Border Overlay (outside overflow-hidden face so corner #N badge never clips) */}
        {pairVisual && faceUp && (
          <>
            <div
              className="pointer-events-none absolute -inset-[2px] z-20 rounded-[inherit]"
              style={{
                border: `2.5px ${pairVisual.borderStyle} ${pairVisual.color}`,
                boxShadow: `0 0 11px ${pairVisual.color}aa`,
              }}
            />
            <span
              className="pointer-events-none absolute -right-1.5 -top-1.5 z-30 flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 text-[9px] font-black leading-none shadow-md"
              style={{ backgroundColor: pairVisual.color, color: pairVisual.textColor }}
            >
              {pairVisual.index}
            </span>
          </>
        )}
      </motion.div>
    </motion.div>
  );
});
