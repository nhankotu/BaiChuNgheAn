import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { FastForward, Sparkles } from 'lucide-react';
import type { DrawRevealItem } from '../hooks/useCardDrawReveal';
import { PlayingCard } from './PlayingCard';

interface DrawRevealOverlayProps {
  activeReveal: DrawRevealItem | null;
  fourColor?: boolean;
  onSkip: () => void;
}

export const DrawRevealOverlay: React.FC<DrawRevealOverlayProps> = ({
  activeReveal,
  fourColor = false,
  onSkip,
}) => {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[134px] z-40 flex justify-center sm:bottom-[170px] mland:bottom-[104px]">
      <AnimatePresence mode="wait">
        {activeReveal && (
          <motion.div
            key={activeReveal.card.id}
            initial={{ x: -165, y: -72, scale: 0.62, rotate: -14, opacity: 0 }}
            animate={{
              x: 0,
              y: 0,
              scale: activeReveal.stage === 'flip' ? 1.08 : 0.94,
              rotate: 0,
              opacity: 1,
            }}
            exit={{ y: 84, scale: 0.68, opacity: 0 }}
            transition={{
              type: 'spring',
              stiffness: 290,
              damping: 24,
              mass: 0.85,
            }}
            className="relative flex flex-col items-center gap-1.5 mland:gap-1"
          >
            {/* Ambient aura on Trump / Ace reveal */}
            {activeReveal.stage === 'flip' && (activeReveal.isTrump || activeReveal.isAce) && (
              <motion.div
                initial={{ opacity: 0, scale: 0.8 }}
                animate={{ opacity: 1, scale: 1.15 }}
                className="pointer-events-none absolute -inset-4 rounded-full bg-amber-400/25 blur-xl"
              />
            )}

            {/* Spotlight Badge */}
            {activeReveal.stage === 'flip' && (activeReveal.isTrump || activeReveal.isAce) && (
              <motion.div
                initial={{ opacity: 0, y: 6, scale: 0.85 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                className="relative z-10 flex items-center gap-1 rounded-full border border-amber-300/80 bg-gradient-to-r from-amber-500/90 to-yellow-600/90 px-2.5 py-0.5 text-[10px] font-extrabold tracking-wider text-stone-950 shadow-lg mland:text-[9px]"
              >
                <Sparkles className="h-3 w-3" />
                <span>{activeReveal.isTrump ? 'CHẤT CHỦ!' : 'ÁT LỚN!'}</span>
              </motion.div>
            )}

            {/* 3D Flipping Card (Back -> Front) */}
            <div className="relative rounded-xl p-1 shadow-[0_18px_40px_rgba(0,0,0,0.65)] ring-1 ring-amber-300/45 bg-black/25 backdrop-blur-sm">
              <PlayingCard
                card={activeReveal.card}
                faceUp={activeReveal.stage === 'flip'}
                fourColor={fourColor}
                isPower={activeReveal.stage === 'flip' && (activeReveal.isTrump || activeReveal.isAce)}
                showHeoLabel={false}
                size="md"
                elevation="selected"
              />
            </div>

            {/* Status Pill + Optional Skip */}
            <div className="pointer-events-auto flex items-center gap-2 rounded-full border border-amber-400/40 bg-black/75 px-3 py-1 text-[11px] font-bold text-amber-100 shadow-lg backdrop-blur-md mland:px-2.5 mland:py-0.5 mland:text-[10px]">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-400" />
              <span>
                Bốc bài từ Nọc · Lá {activeReveal.index + 1}/{activeReveal.total}
              </span>
              {activeReveal.total > 1 && (
                <button
                  type="button"
                  onClick={onSkip}
                  className="ml-0.5 flex items-center gap-0.5 rounded-full border border-white/15 bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold text-stone-200 transition hover:bg-white/20"
                >
                  <span>Bỏ qua</span>
                  <FastForward className="h-2.5 w-2.5" />
                </button>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
