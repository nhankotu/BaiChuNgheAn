import { AnimatePresence, motion } from 'motion/react';
import { Layers, Sparkles } from 'lucide-react';
import type { Card, FxBurst, GameMode } from '../types/card';
import { isPowerCard } from '../engine/deck';
import { CardBackPattern, PlayingCard } from './PlayingCard';

export interface PhomTableDiscards {
  top: Card[];
  left: Card[];
  right: Card[];
  bottom: Card[];
  bottomMelds: Card[][];
  leftLabel?: string;
}

interface TableCenterProps {
  mode: GameMode;
  roundKey: number;
  fourColor: boolean;
  // TLMN / Sam
  currentTrick: Card[];
  previousTrick: Card[];
  lastPlayerName: string | null;
  // Phom
  nocCount: number;
  phomPhase: 'draw' | 'discard' | 'bot' | 'ended';
  phomDiscards: PhomTableDiscards;
  canEatLeft: boolean;
  onDrawNoc: () => void;
  onEatLeft: () => void;
  // Center FX banner
  fxEvent: FxBurst | null;
}

const MODE_WATERMARK: Record<GameMode, string> = {
  tlmn: 'Tiến Lên Miền Nam',
  sam: 'Sâm Lốc Hoàng Gia',
  phom: 'Phỏm · Tá Lả',
  baichu: 'Bài Chủ · 2v2',
};

export function TableCenter({
  mode,
  roundKey,
  fourColor,
  currentTrick,
  previousTrick,
  lastPlayerName,
  nocCount,
  phomPhase,
  phomDiscards,
  canEatLeft,
  onDrawNoc,
  onEatLeft,
  fxEvent,
}: TableCenterProps) {
  return (
    <div className="relative flex h-full w-full flex-col items-center justify-center">
      {/* Subtle Felt Watermark */}
      <div
        className={`pointer-events-none select-none text-center opacity-20 ${
          mode === 'phom' ? 'mland:hidden' : ''
        }`}
      >
        <p className="font-display text-sm font-bold uppercase tracking-[0.12em] text-amber-200 sm:text-lg md:text-xl mland:text-xs">
          {MODE_WATERMARK[mode]}
        </p>
        <div className="mx-auto mt-1 h-[1px] w-24 bg-gradient-to-r from-transparent via-amber-200/70 to-transparent sm:w-36 mland:mt-0.5 mland:w-20" />
      </div>

      {/* TLMN & SAM CENTER TRICK PILE */}
      {mode !== 'phom' && (
        <div className="relative mt-2 flex min-h-[110px] w-full items-center justify-center sm:min-h-[142px] mland:mt-0.5 mland:min-h-[70px]">
          {previousTrick.length > 0 && (
            <div className="pointer-events-none absolute flex items-center justify-center opacity-35 blur-[0.4px]">
              {previousTrick.map((card, i) => {
                const offset = i - (previousTrick.length - 1) / 2;
                return (
                  <div
                    key={`prev-${card.id}`}
                    style={{
                      transform: `translate(${offset * 18 - 18}px, -12px) rotate(${offset * 4 - 6}deg) scale(0.86)`,
                      marginLeft: i === 0 ? 0 : -26,
                    }}
                  >
                    <PlayingCard card={card} fourColor={fourColor} size="md" elevation="table" />
                  </div>
                );
              })}
            </div>
          )}

          {currentTrick.length > 0 ? (
            <div className="relative flex flex-col items-center">
              <div className="flex items-center justify-center">
                {currentTrick.map((card, i) => {
                  const offset = i - (currentTrick.length - 1) / 2;
                  const deterministicTilt = ((card.rank * 7 + i * 11) % 9) - 4;
                  return (
                    <motion.div
                      key={card.id}
                      initial={{ scale: 0.9, opacity: 0.85, y: 18 }}
                      animate={{
                        scale: 1,
                        opacity: 1,
                        y: 0,
                        rotate: offset * 3.5 + deterministicTilt * 0.5,
                      }}
                      transition={{ type: 'spring', stiffness: 420, damping: 28 }}
                      style={{
                        marginLeft: i === 0 ? 0 : currentTrick.length > 5 ? -36 : -26,
                        zIndex: i + 1,
                      }}
                    >
                      <PlayingCard
                        card={card}
                        fourColor={fourColor}
                        isPower={isPowerCard(card, mode)}
                        size="md"
                        layoutId={`${roundKey}-${card.id}`}
                        elevation="table"
                      />
                    </motion.div>
                  );
                })}
              </div>
              {lastPlayerName && (
                <span className="mt-2 rounded-full border border-white/10 bg-black/45 px-2.5 py-0.5 text-[10px] font-semibold text-stone-200 backdrop-blur-sm mland:mt-0.5 mland:py-0 mland:text-[9px]">
                  {lastPlayerName} vừa đánh
                </span>
              )}
            </div>
          ) : (
            <div className="rounded-full border border-amber-300/20 bg-black/30 px-4 py-1.5 text-[11px] font-medium text-amber-100/80 backdrop-blur-sm sm:text-xs mland:px-3 mland:py-1 mland:text-[10px]">
              Vòng mới · Đánh bài bất kỳ để mở lượt
            </div>
          )}
        </div>
      )}

      {/* PHOM CENTER: NOC DECK + 4 DISCARD ROWS + MELD TRAY */}
      {mode === 'phom' && (
        <div className="relative flex w-full max-w-[660px] flex-col items-center justify-center gap-2 sm:gap-3 mland:gap-0">
          <DiscardStrip label="Bắc" cards={phomDiscards.top} fourColor={fourColor} compact />

          <div className="flex w-full items-center justify-between gap-2 px-1 sm:px-6">
            <div className="flex flex-col items-start gap-1">
              <DiscardStrip
                label={phomDiscards.leftLabel || 'Cửa trên'}
                cards={phomDiscards.left}
                fourColor={fourColor}
                highlightLast={phomPhase === 'draw' && canEatLeft}
                onClickLast={phomPhase === 'draw' && canEatLeft ? onEatLeft : undefined}
              />
              {phomPhase === 'draw' && canEatLeft && (
                <button
                  type="button"
                  onClick={onEatLeft}
                  className="interactive-btn animate-pulse rounded-full border border-amber-300 bg-gradient-to-r from-amber-500 to-yellow-400 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider text-stone-950 shadow-lg"
                >
                  Ăn bài!
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={onDrawNoc}
              disabled={phomPhase !== 'draw' || nocCount === 0}
              className={`interactive-btn group relative flex flex-col items-center rounded-xl p-1 mland:p-0 ${
                phomPhase === 'draw' && nocCount > 0 ? 'cursor-pointer' : 'cursor-default opacity-85'
              }`}
            >
              <div className="relative h-[68px] w-[48px] sm:h-[88px] sm:w-[62px] mland:h-[38px] mland:w-[28px]">
                {nocCount > 2 && (
                  <div className="absolute inset-0 translate-x-[3px] translate-y-[3px] overflow-hidden rounded-[8px] border border-amber-300/30 opacity-75 mland:rounded-[5px]">
                    <CardBackPattern />
                  </div>
                )}
                {nocCount > 0 ? (
                  <div
                    className={`relative h-full w-full overflow-hidden rounded-[8px] border shadow-xl transition-transform mland:rounded-[5px] ${
                      phomPhase === 'draw'
                        ? 'border-amber-300 ring-2 ring-amber-400/50 group-hover:-translate-y-0.5'
                        : 'border-amber-300/40'
                    }`}
                  >
                    <CardBackPattern />
                  </div>
                ) : (
                  <div className="flex h-full w-full items-center justify-center rounded-[8px] border border-dashed border-white/25 text-[10px] text-white/50 mland:rounded-[5px]">
                    Hết
                  </div>
                )}
              </div>
              <span
                className={`mt-1.5 flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold shadow mland:mt-0.5 mland:px-1.5 mland:py-0 mland:text-[9px] ${
                  phomPhase === 'draw'
                    ? 'border-amber-300/80 bg-amber-400 text-stone-950'
                    : 'border-white/15 bg-black/50 text-stone-200'
                }`}
              >
                <Layers className="h-3 w-3 mland:h-2.5 mland:w-2.5" />
                Nọc · {nocCount}
              </span>
            </button>

            <DiscardStrip label="Đông" cards={phomDiscards.right} fourColor={fourColor} alignRight />
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3">
            <DiscardStrip label="Rác của bạn" cards={phomDiscards.bottom} fourColor={fourColor} compact />
            {phomDiscards.bottomMelds.length > 0 && (
              <div className="flex items-center gap-1.5 rounded-xl border border-amber-400/40 bg-black/40 px-2.5 py-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
                  Đã hạ
                </span>
                {phomDiscards.bottomMelds.map((meld, mIdx) => (
                  <div key={mIdx} className="flex items-center">
                    {meld.map((c, ci) => (
                      <div key={c.id} style={{ marginLeft: ci === 0 ? 0 : -16 }}>
                        <PlayingCard
                          card={c}
                          fourColor={fourColor}
                          showHeoLabel={false}
                          size="xs"
                          layoutId={`${roundKey}-${c.id}`}
                          elevation="table"
                        />
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* DRAMATIC CENTER CALLOUT BANNER */}
      <AnimatePresence>
        {fxEvent && (
          <motion.div
            key={fxEvent.id}
            initial={{ opacity: 0, scale: 0.78, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.9, y: -14 }}
            transition={{ type: 'spring', stiffness: 420, damping: 24 }}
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

function DiscardStrip({
  label,
  cards,
  fourColor,
  compact = false,
  alignRight = false,
  highlightLast = false,
  onClickLast,
}: {
  label: string;
  cards: Card[];
  fourColor: boolean;
  compact?: boolean;
  alignRight?: boolean;
  highlightLast?: boolean;
  onClickLast?: () => void;
}) {
  const visible = cards.slice(-4);
  return (
    <div
      className={`flex flex-col ${
        compact ? 'mland:flex-row mland:items-center mland:gap-1.5' : ''
      } ${alignRight ? 'items-end' : 'items-start'}`}
    >
      <span
        className={`mb-1 text-[9px] font-semibold uppercase tracking-wider text-stone-300/75 mland:mb-0 mland:text-[8px] ${
          compact ? 'mland:leading-none' : ''
        }`}
      >
        {label}
      </span>
      <div className="flex min-h-[50px] items-center sm:min-h-[60px] mland:min-h-[34px]">
        {visible.length === 0 ? (
          <div className="flex h-[48px] w-[34px] items-center justify-center rounded-[6px] border border-dashed border-white/15 bg-black/15 text-[9px] text-white/35 sm:h-[56px] sm:w-[40px] mland:h-[32px] mland:w-[23px]">
            —
          </div>
        ) : (
          visible.map((c, idx) => {
            const isLast = idx === visible.length - 1;
            return (
              <motion.div
                key={c.id}
                initial={{ scale: 0.85, opacity: 0, y: -6 }}
                animate={{ scale: 1, opacity: 1, y: 0 }}
                style={{ marginLeft: idx === 0 ? 0 : compact ? -14 : -12, zIndex: idx + 1 }}
              >
                <PlayingCard
                  card={c}
                  fourColor={fourColor}
                  showHeoLabel={false}
                  size="xs"
                  selected={isLast && highlightLast}
                  onClick={isLast && onClickLast ? onClickLast : undefined}
                  className={isLast && onClickLast ? 'cursor-pointer' : ''}
                  elevation="table"
                />
              </motion.div>
            );
          })
        )}
      </div>
    </div>
  );
}
