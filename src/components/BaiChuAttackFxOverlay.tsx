import { useEffect, useId, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import type { BaiChuClientState } from '../types/multiplayer';
import type { SeatCombatRole } from './OpponentSeat';

export function getBaiChuSeatCombatRole(
  bc: BaiChuClientState | null,
  seatIdx: number
): SeatCombatRole {
  if (!bc || bc.finishReveal || (bc.phase !== 'playing' && bc.phase !== 'taking')) {
    return null;
  }
  if (bc.phase === 'taking') {
    if (bc.defenderSeatIndex === seatIdx) return 'taking';
    const attIdx = bc.activeAttackerSeatIndex ?? bc.attackerSeatIndex;
    if (attIdx === seatIdx) return 'attacker';
    return null;
  }
  if (bc.defenderSeatIndex === seatIdx) return 'defender';
  const isAllyApproved =
    bc.allyFeedSeatIndex !== undefined &&
    bc.allyFeedSeatIndex !== null &&
    bc.allyFeedStage === 'approved';
  if (isAllyApproved) {
    if (bc.allyFeedSeatIndex === seatIdx) return 'ally-feed';
    return null;
  }
  const activeAtt = bc.activeAttackerSeatIndex ?? bc.attackerSeatIndex;
  if (activeAtt === seatIdx) return 'attacker';
  if (
    !bc.isOneVsOne &&
    bc.finishOrder.length === 0 &&
    bc.attackerSeatIndex !== null &&
    seatIdx === (bc.attackerSeatIndex + 2) % 4
  ) {
    return 'co-attacker';
  }
  return null;
}

interface BaiChuAttackFxOverlayProps {
  baiChu: BaiChuClientState | null;
  viewerSeatIndex: number;
  seatNames?: (string | null)[];
}

type TableSlot = 'bottom' | 'right' | 'top' | 'left';
type CombatTone = 'attack' | 'ally' | 'taking';

interface StrikeBurst {
  id: number;
  fromSeat: number;
  toSeat: number;
  tone: CombatTone;
  cardCount: number;
}

const TONE_PALETTE: Record<
  CombatTone,
  { stroke: string; glow: string; badgeBg: string; badgeBorder: string; text: string }
> = {
  attack: {
    stroke: '#fbbf24',
    glow: 'rgba(251, 191, 36, 0.55)',
    badgeBg: 'rgba(24, 18, 7, 0.9)',
    badgeBorder: 'rgba(251, 191, 36, 0.7)',
    text: '#fde68a',
  },
  ally: {
    stroke: '#22d3ee',
    glow: 'rgba(34, 211, 238, 0.55)',
    badgeBg: 'rgba(7, 25, 32, 0.92)',
    badgeBorder: 'rgba(34, 211, 238, 0.75)',
    text: '#a5f3fc',
  },
  taking: {
    stroke: '#fb7185',
    glow: 'rgba(251, 113, 133, 0.55)',
    badgeBg: 'rgba(35, 10, 18, 0.92)',
    badgeBorder: 'rgba(251, 113, 133, 0.75)',
    text: '#fecdd3',
  },
};

function seatToSlot(seatIndex: number, viewerSeatIndex: number): TableSlot {
  const rel = (((seatIndex - viewerSeatIndex) % 4) + 4) % 4;
  if (rel === 0) return 'bottom';
  if (rel === 1) return 'right';
  if (rel === 2) return 'top';
  return 'left';
}

function getSlotAnchor(slot: TableSlot, w: number, h: number): { x: number; y: number } {
  const isCompact = h < 440;
  switch (slot) {
    case 'top':
      return { x: w * 0.5, y: isCompact ? 64 : 104 };
    case 'bottom':
      return { x: w * 0.5, y: h - (isCompact ? 46 : 82) };
    case 'left':
      return { x: isCompact ? 98 : Math.min(165, w * 0.17), y: h * 0.5 };
    case 'right':
      return { x: w - (isCompact ? 98 : Math.min(165, w * 0.17)), y: h * 0.5 };
  }
}

interface ArcGeometry {
  d: string;
  x1: number;
  y1: number;
  cx: number;
  cy: number;
  x2: number;
  y2: number;
  midX: number;
  midY: number;
  tipX: number;
  tipY: number;
  angleDeg: number;
}

function buildArcGeometry(
  fromSlot: TableSlot,
  toSlot: TableSlot,
  w: number,
  h: number
): ArcGeometry {
  const p1 = getSlotAnchor(fromSlot, w, h);
  const p2 = getSlotAnchor(toSlot, w, h);
  const midLinearX = (p1.x + p2.x) * 0.5;
  const midLinearY = (p1.y + p2.y) * 0.5;

  const isOpposite =
    (fromSlot === 'top' && toSlot === 'bottom') ||
    (fromSlot === 'bottom' && toSlot === 'top') ||
    (fromSlot === 'left' && toSlot === 'right') ||
    (fromSlot === 'right' && toSlot === 'left');

  let cx = midLinearX;
  let cy = midLinearY;

  if (isOpposite) {
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const len = Math.max(1, Math.hypot(dx, dy));
    // Curve cleanly around the center cards rather than running behind them
    const offset = Math.min(w, h) * 0.25;
    cx += (-dy / len) * offset;
    cy += (dx / len) * offset;
  } else {
    // Pull gently toward table center to frame the center arena
    const centerX = w * 0.5;
    const centerY = h * 0.52;
    cx = midLinearX + (centerX - midLinearX) * 0.42;
    cy = midLinearY + (centerY - midLinearY) * 0.42;
  }

  // Tangent at t = 1 points along (p2 - control)
  const angleRad = Math.atan2(p2.y - cy, p2.x - cx);
  const angleDeg = (angleRad * 180) / Math.PI;
  // Pull arrowhead back slightly so its tip touches the defender aura cleanly
  const tipX = p2.x - Math.cos(angleRad) * 10;
  const tipY = p2.y - Math.sin(angleRad) * 10;

  // Quadratic midpoint at t = 0.5
  const midX = 0.25 * p1.x + 0.5 * cx + 0.25 * p2.x;
  const midY = 0.25 * p1.y + 0.5 * cy + 0.25 * p2.y;

  return {
    d: `M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${tipX.toFixed(1)} ${tipY.toFixed(1)}`,
    x1: p1.x,
    y1: p1.y,
    cx,
    cy,
    x2: p2.x,
    y2: p2.y,
    midX,
    midY,
    tipX,
    tipY,
    angleDeg,
  };
}

export function BaiChuAttackFxOverlay({
  baiChu,
  viewerSeatIndex,
}: BaiChuAttackFxOverlayProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [burst, setBurst] = useState<StrikeBurst | null>(null);
  const reduceMotion = useReducedMotion();
  const uid = useId().replace(/:/g, '');

  const prevBoutsLenRef = useRef(0);
  const prevPileLenRef = useRef(0);
  const prevRouteRef = useRef('');
  const burstSeqRef = useRef(1);
  const burstTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      setSize((prev) =>
        Math.abs(prev.w - rect.width) > 1 || Math.abs(prev.h - rect.height) > 1
          ? { w: rect.width, h: rect.height }
          : prev
      );
    };
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const isCombatPhase =
    baiChu !== null &&
    (baiChu.phase === 'playing' || baiChu.phase === 'taking') &&
    !baiChu.finishReveal;

  const isAllyApproved =
    baiChu !== null &&
    baiChu.phase === 'playing' &&
    baiChu.allyFeedSeatIndex !== undefined &&
    baiChu.allyFeedSeatIndex !== null &&
    baiChu.allyFeedStage === 'approved';

  const activeFromSeat = !isCombatPhase || !baiChu
    ? null
    : isAllyApproved
      ? baiChu.allyFeedSeatIndex ?? null
      : baiChu.activeAttackerSeatIndex ?? baiChu.attackerSeatIndex;

  const activeToSeat = !isCombatPhase || !baiChu ? null : baiChu.defenderSeatIndex;

  const activeTone: CombatTone = !baiChu
    ? 'attack'
    : baiChu.phase === 'taking'
      ? 'taking'
      : isAllyApproved
        ? 'ally'
        : 'attack';

  useEffect(() => {
    if (!baiChu || !isCombatPhase) {
      prevBoutsLenRef.current = 0;
      prevPileLenRef.current = 0;
      prevRouteRef.current = '';
      setBurst(null);
      return;
    }

    const triggerBurst = (
      fromSeat: number,
      toSeat: number,
      tone: CombatTone,
      cardCount: number,
      durationMs: number
    ) => {
      if (reduceMotion || fromSeat === toSeat) return;
      if (burstTimerRef.current) {
        window.clearTimeout(burstTimerRef.current);
      }
      const nextId = burstSeqRef.current++;
      setBurst({ id: nextId, fromSeat, toSeat, tone, cardCount });
      burstTimerRef.current = window.setTimeout(() => {
        setBurst((cur) => (cur?.id === nextId ? null : cur));
      }, durationMs);
    };

    const boutsLen = baiChu.bouts.length;
    const pileLen = baiChu.pileOnCards.length;
    const routeKey = `${activeFromSeat ?? -1}->${activeToSeat ?? -1}:${activeTone}`;

    if (boutsLen > prevBoutsLenRef.current && baiChu.defenderSeatIndex !== null) {
      const added = boutsLen - prevBoutsLenRef.current;
      const lastBout = baiChu.bouts[boutsLen - 1];
      triggerBurst(
        lastBout.attackerSeatIndex,
        baiChu.defenderSeatIndex,
        lastBout.isAllyFeed ? 'ally' : 'attack',
        added,
        900
      );
    } else if (pileLen > prevPileLenRef.current && baiChu.defenderSeatIndex !== null) {
      const added = pileLen - prevPileLenRef.current;
      const lastPile = baiChu.pileOnCards[pileLen - 1];
      triggerBurst(lastPile.fromSeatIndex, baiChu.defenderSeatIndex, 'taking', added, 800);
    } else if (
      routeKey !== prevRouteRef.current &&
      activeFromSeat !== null &&
      activeToSeat !== null &&
      activeFromSeat !== activeToSeat
    ) {
      triggerBurst(activeFromSeat, activeToSeat, activeTone, 0, 680);
    }

    prevBoutsLenRef.current = boutsLen;
    prevPileLenRef.current = pileLen;
    prevRouteRef.current = routeKey;
  }, [baiChu, isCombatPhase, activeFromSeat, activeToSeat, activeTone, reduceMotion]);

  useEffect(() => {
    return () => {
      if (burstTimerRef.current) {
        window.clearTimeout(burstTimerRef.current);
      }
    };
  }, []);

  if (!baiChu || !isCombatPhase || size.w < 40 || size.h < 40) {
    return <div ref={containerRef} className="pointer-events-none absolute inset-0 z-[15]" />;
  }

  const hasValidRoute =
    activeFromSeat !== null && activeToSeat !== null && activeFromSeat !== activeToSeat;
  const activeGeo = hasValidRoute
    ? buildArcGeometry(
        seatToSlot(activeFromSeat!, viewerSeatIndex),
        seatToSlot(activeToSeat!, viewerSeatIndex),
        size.w,
        size.h
      )
    : null;
  const activePalette = TONE_PALETTE[activeTone];

  const burstGeo =
    burst && burst.fromSeat !== burst.toSeat
      ? buildArcGeometry(
          seatToSlot(burst.fromSeat, viewerSeatIndex),
          seatToSlot(burst.toSeat, viewerSeatIndex),
          size.w,
          size.h
        )
      : null;
  const burstPalette = burst ? TONE_PALETTE[burst.tone] : activePalette;

  const isCompact = size.h < 440;

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-[15] overflow-hidden"
    >
      <svg
        width={size.w}
        height={size.h}
        viewBox={`0 0 ${size.w} ${size.h}`}
        className="h-full w-full overflow-visible"
      >
        <defs>
          <filter id={`glow-${uid}`} x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="3.5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Continuous Subtle Targeting Beam */}
        {activeGeo && (
          <g opacity={0.82}>
            {/* Ambient base glow */}
            <path
              d={activeGeo.d}
              fill="none"
              stroke={activePalette.glow}
              strokeWidth={isCompact ? 4 : 5}
              strokeLinecap="round"
              opacity={0.32}
            />
            {/* Animated flowing dashed energy line */}
            <path
              d={activeGeo.d}
              fill="none"
              stroke={activePalette.stroke}
              strokeWidth={isCompact ? 2.2 : 2.75}
              strokeLinecap="round"
              strokeDasharray="10 8"
              className="attack-beam-flow"
              opacity={0.88}
            />
            {/* Attacker origin dot */}
            <circle
              cx={activeGeo.x1}
              cy={activeGeo.y1}
              r={isCompact ? 3.5 : 4.5}
              fill={activePalette.stroke}
              opacity={0.85}
            />
            {/* Crisp directional spearhead at Defender */}
            <g
              transform={`translate(${activeGeo.tipX.toFixed(1)}, ${activeGeo.tipY.toFixed(1)}) rotate(${activeGeo.angleDeg.toFixed(1)})`}
            >
              <polygon
                points={isCompact ? '6,0 -6,-4.5 -3.5,0 -6,4.5' : '8,0 -7,-5.5 -4,0 -7,5.5'}
                fill={activePalette.stroke}
                filter={`url(#glow-${uid})`}
              />
            </g>
          </g>
        )}

        {/* High-energy Impact Strike Animation on Attack / Pile-on */}
        <AnimatePresence>
          {burst && burstGeo && !reduceMotion && (
            <motion.g
              key={burst.id}
              initial={{ opacity: 1 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
            >
              <motion.path
                d={burstGeo.d}
                fill="none"
                stroke={burstPalette.stroke}
                strokeWidth={isCompact ? 3.5 : 4.5}
                strokeLinecap="round"
                filter={`url(#glow-${uid})`}
                initial={{ pathLength: 0, opacity: 0.95 }}
                animate={{ pathLength: 1, opacity: [0.95, 1, 0] }}
                transition={{ duration: 0.55, ease: 'easeOut' }}
              />
              {/* Defender impact shockwave ring */}
              <motion.circle
                cx={burstGeo.tipX}
                cy={burstGeo.tipY}
                fill="none"
                stroke={burstPalette.stroke}
                strokeWidth={2.5}
                initial={{ r: 6, opacity: 0.95 }}
                animate={{ r: isCompact ? 26 : 36, opacity: 0 }}
                transition={{ duration: 0.55, delay: 0.22, ease: 'easeOut' }}
              />
            </motion.g>
          )}
        </AnimatePresence>
      </svg>

      {/* Midpoint Surge Badge when attacking cards */}
      <AnimatePresence>
        {burst && burstGeo && burst.cardCount > 0 && !reduceMotion && (
          <motion.div
            key={`pill-${burst.id}`}
            initial={{ scale: 0.6, opacity: 0 }}
            animate={{ scale: [0.6, 1.12, 1], opacity: [0, 1, 0] }}
            transition={{ duration: 0.85, ease: 'easeOut' }}
            style={{
              left: burstGeo.midX,
              top: burstGeo.midY,
              backgroundColor: burstPalette.badgeBg,
              borderColor: burstPalette.badgeBorder,
              color: burstPalette.text,
              transform: 'translate(-50%, -50%)',
            }}
            className="absolute flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-extrabold whitespace-nowrap shadow-lg mland:text-[9px]"
          >
            <span>{burst.tone === 'ally' ? '⚡ Xả' : burst.tone === 'taking' ? '+ Gửi' : '⚔ Tấn'}</span>
            <span>×{burst.cardCount}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
