import { useEffect, useId, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { getBaiChuActiveAttackers } from '../engine/baiChu';
import type { BaiChuClientState } from '../types/multiplayer';
import type { SeatCombatRole } from './OpponentSeat';

export type CombatTone = 'attack' | 'ally' | 'taking';

export interface ActiveBeam {
  fromSeat: number;
  toSeat: number;
  tone: CombatTone;
}

export type BaiChuCombatPhaseKind =
  | 'taking'
  | 'undefended'
  | 'ally-can-ask'
  | 'ally-asking'
  | 'ally-approved'
  | 'opening'
  | 'follow-up';

export interface BaiChuCombatSnapshot {
  kind: BaiChuCombatPhaseKind;
  beams: ActiveBeam[];
  actingSeats: number[];
  pendingAttackers: number[];
  doneAttackers: number[];
  pendingPileSenders: number[];
  donePileSenders: number[];
  pendingBoutAttacker: number | null;
  pendingBoutIsAllyFeed: boolean;
  defenderSeat: number | null;
  allySeat: number | null;
}

export function getBaiChuPendingPileSenders(
  bc: BaiChuClientState | null,
  seatCardCounts?: number[]
): number[] {
  if (!bc || bc.phase !== 'taking' || bc.defenderSeatIndex === null) return [];
  const countAt = (idx: number) => seatCardCounts?.[idx] ?? 1;
  return bc.activeSeatIndices.filter(
    (idx) =>
      idx !== bc.defenderSeatIndex &&
      !bc.finishOrder.includes(idx) &&
      !bc.pileOnDone.includes(idx) &&
      countAt(idx) > 0
  );
}

export function computeBaiChuCombatSnapshot(
  bc: BaiChuClientState | null,
  seatCardCounts?: number[]
): BaiChuCombatSnapshot | null {
  if (!bc || bc.finishReveal || (bc.phase !== 'playing' && bc.phase !== 'taking')) {
    return null;
  }

  const countAt = (idx: number) => seatCardCounts?.[idx] ?? 1;
  const defIdx = bc.defenderSeatIndex;

  // 1. Taking phase: ONLY pending pile-on senders are acting, arrows from each pending sender -> defender
  if (bc.phase === 'taking') {
    const pendingSenders = getBaiChuPendingPileSenders(bc, seatCardCounts);
    const doneSenders = bc.activeSeatIndices.filter(
      (idx) =>
        idx !== defIdx &&
        !bc.finishOrder.includes(idx) &&
        bc.pileOnDone.includes(idx) &&
        countAt(idx) > 0
    );
    const beams: ActiveBeam[] =
      defIdx !== null
        ? pendingSenders
            .filter((fromSeat) => fromSeat !== defIdx)
            .map((fromSeat) => ({ fromSeat, toSeat: defIdx, tone: 'taking' }))
        : [];
    return {
      kind: 'taking',
      beams,
      actingSeats: pendingSenders,
      pendingAttackers: [],
      doneAttackers: [],
      pendingPileSenders: pendingSenders,
      donePileSenders: doneSenders,
      pendingBoutAttacker: null,
      pendingBoutIsAllyFeed: false,
      defenderSeat: defIdx,
      allySeat: null,
    };
  }

  // 2. Playing phase with undefended bout(s): ONLY defender is acting; beams point from ALL undefended attackers -> defender
  const undefendedBouts = bc.bouts.filter((b) => !b.defense);
  if (undefendedBouts.length > 0) {
    const undefAttackers: number[] = [];
    const toneByAttacker = new Map<number, CombatTone>();
    for (const b of undefendedBouts) {
      if (!undefAttackers.includes(b.attackerSeatIndex)) {
        undefAttackers.push(b.attackerSeatIndex);
      }
      toneByAttacker.set(b.attackerSeatIndex, b.isAllyFeed ? 'ally' : 'attack');
    }
    const latestUndefended = undefendedBouts[undefendedBouts.length - 1];
    const beams: ActiveBeam[] =
      defIdx !== null
        ? undefAttackers
            .filter((fromSeat) => fromSeat !== defIdx)
            .map((fromSeat) => ({
              fromSeat,
              toSeat: defIdx,
              tone: toneByAttacker.get(fromSeat) ?? 'attack',
            }))
        : [];
    return {
      kind: 'undefended',
      beams,
      actingSeats: defIdx !== null ? [defIdx] : [],
      pendingAttackers: undefAttackers,
      doneAttackers: [],
      pendingPileSenders: [],
      donePileSenders: [],
      pendingBoutAttacker: latestUndefended.attackerSeatIndex,
      pendingBoutIsAllyFeed: Boolean(latestUndefended.isAllyFeed),
      defenderSeat: defIdx,
      allySeat: latestUndefended.isAllyFeed ? latestUndefended.attackerSeatIndex : null,
    };
  }

  // 3. Playing phase ally-feed prompt/ask/approved: strictly ally -> defender (never old attacker!)
  if (bc.allyFeedSeatIndex !== undefined && bc.allyFeedSeatIndex !== null) {
    const allyIdx = bc.allyFeedSeatIndex;
    const stage = bc.allyFeedStage ?? 'can-ask';
    const kind: BaiChuCombatPhaseKind =
      stage === 'asking'
        ? 'ally-asking'
        : stage === 'approved'
          ? 'ally-approved'
          : 'ally-can-ask';
    const beams: ActiveBeam[] =
      defIdx !== null && allyIdx !== defIdx
        ? [{ fromSeat: allyIdx, toSeat: defIdx, tone: 'ally' }]
        : [];
    const actingSeats =
      stage === 'asking' ? (defIdx !== null ? [defIdx] : []) : [allyIdx];
    return {
      kind,
      beams,
      actingSeats,
      pendingAttackers: [],
      doneAttackers: [],
      pendingPileSenders: [],
      donePileSenders: [],
      pendingBoutAttacker: null,
      pendingBoutIsAllyFeed: false,
      defenderSeat: defIdx,
      allySeat: allyIdx,
    };
  }

  // 4. Opening wave (0 bouts): strictly leader/primary attacker -> defender
  if (bc.bouts.length === 0) {
    const attIdx = bc.attackerSeatIndex;
    const validAtt = attIdx !== null && !bc.finishOrder.includes(attIdx) && countAt(attIdx) > 0 ? attIdx : null;
    const beams: ActiveBeam[] =
      validAtt !== null && defIdx !== null && validAtt !== defIdx
        ? [{ fromSeat: validAtt, toSeat: defIdx, tone: 'attack' }]
        : [];
    return {
      kind: 'opening',
      beams,
      actingSeats: validAtt !== null ? [validAtt] : [],
      pendingAttackers: validAtt !== null ? [validAtt] : [],
      doneAttackers: [],
      pendingPileSenders: [],
      donePileSenders: [],
      pendingBoutAttacker: null,
      pendingBoutIsAllyFeed: false,
      defenderSeat: defIdx,
      allySeat: null,
    };
  }

  // 5. Follow-up wave (all defended, waiting for pending attacker(s) to attack or finish)
  const activeAttackers = getBaiChuActiveAttackers({
    isOneVsOne: bc.isOneVsOne,
    activeSeatIndices: bc.activeSeatIndices,
    finishOrder: bc.finishOrder,
    attackerSeatIndex: bc.attackerSeatIndex,
    defenderSeatIndex: bc.defenderSeatIndex,
    direction: bc.direction,
    getCardCount: countAt,
  });
  const rawPendingAttackers = activeAttackers.filter((idx) => !bc.attackersDone.includes(idx));
  const pendingAttackers =
    bc.teamCoAttackOpen === false && rawPendingAttackers.length > 1
      ? [rawPendingAttackers[0]]
      : rawPendingAttackers;
  const doneAttackers = activeAttackers.filter((idx) => bc.attackersDone.includes(idx));
  const beams: ActiveBeam[] =
    defIdx !== null
      ? pendingAttackers
          .filter((fromSeat) => fromSeat !== defIdx)
          .map((fromSeat) => ({ fromSeat, toSeat: defIdx, tone: 'attack' }))
      : [];

  return {
    kind: 'follow-up',
    beams,
    actingSeats: pendingAttackers,
    pendingAttackers,
    doneAttackers,
    pendingPileSenders: [],
    donePileSenders: [],
    pendingBoutAttacker: null,
    pendingBoutIsAllyFeed: false,
    defenderSeat: defIdx,
    allySeat: null,
  };
}

export function isBaiChuSeatActingNow(
  bc: BaiChuClientState | null,
  seatIdx: number,
  seatCardCounts?: number[]
): boolean {
  if (!bc || bc.finishReveal) return false;
  if (bc.phase === 'draw-order') return bc.drawTurnSeatIndex === seatIdx;
  if (bc.phase === 'choose-direction') return bc.leaderSeatIndex === seatIdx;
  if (bc.phase === 'teammate-decision') return bc.teammateDecisionSeatIndex === seatIdx;
  const snap = computeBaiChuCombatSnapshot(bc, seatCardCounts);
  return snap ? snap.actingSeats.includes(seatIdx) : false;
}

export function getBaiChuSeatCombatRole(
  bc: BaiChuClientState | null,
  seatIdx: number,
  seatCardCounts?: number[]
): SeatCombatRole {
  const snap = computeBaiChuCombatSnapshot(bc, seatCardCounts);
  if (!snap) return null;

  if (snap.kind === 'taking') {
    if (snap.defenderSeat === seatIdx) return 'taking';
    if (snap.pendingPileSenders.includes(seatIdx)) return 'pile-sender';
    if (snap.donePileSenders.includes(seatIdx)) return 'pile-done';
    return null;
  }

  if (snap.kind === 'undefended') {
    if (snap.defenderSeat === seatIdx) return 'defender-turn';
    if (snap.pendingBoutAttacker === seatIdx) {
      return snap.pendingBoutIsAllyFeed ? 'ally-feed' : 'attacker-wait';
    }
    return null;
  }

  if (snap.kind === 'ally-can-ask') {
    if (snap.allySeat === seatIdx) return 'ally-asking';
    if (snap.defenderSeat === seatIdx) return 'defender-wait';
    return null;
  }

  if (snap.kind === 'ally-asking') {
    if (snap.defenderSeat === seatIdx) return 'defender-asking';
    if (snap.allySeat === seatIdx) return 'ally-asking';
    return null;
  }

  if (snap.kind === 'ally-approved') {
    if (snap.allySeat === seatIdx) return 'ally-feed';
    if (snap.defenderSeat === seatIdx) return 'defender-wait';
    return null;
  }

  // Opening & follow-up
  if (snap.pendingAttackers.includes(seatIdx)) return 'attacker';
  if (snap.doneAttackers.includes(seatIdx)) return 'attacker-done';
  if (snap.defenderSeat === seatIdx) return 'defender-wait';
  return null;
}

interface BaiChuAttackFxOverlayProps {
  baiChu: BaiChuClientState | null;
  viewerSeatIndex: number;
  seatCardCounts?: number[];
  seatNames?: (string | null)[];
}

type TableSlot = 'bottom' | 'right' | 'top' | 'left';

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
    // Curve cleanly around center cards rather than crossing through them
    const offset = Math.min(w, h) * 0.25;
    cx += (-dy / len) * offset;
    cy += (dx / len) * offset;
  } else {
    // Pull gently toward table center to frame the arena cleanly
    const centerX = w * 0.5;
    const centerY = h * 0.52;
    cx = midLinearX + (centerX - midLinearX) * 0.42;
    cy = midLinearY + (centerY - midLinearY) * 0.42;
  }

  const angleRad = Math.atan2(p2.y - cy, p2.x - cx);
  const angleDeg = (angleRad * 180) / Math.PI;
  const tipX = p2.x - Math.cos(angleRad) * 10;
  const tipY = p2.y - Math.sin(angleRad) * 10;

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
  seatCardCounts,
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

  const snapshot = computeBaiChuCombatSnapshot(baiChu, seatCardCounts);
  const beams = snapshot?.beams ?? [];
  const routeSignature = snapshot
    ? `${snapshot.kind}:${beams.map((b) => `${b.fromSeat}->${b.toSeat}:${b.tone}`).join(',')}`
    : '';

  useEffect(() => {
    if (!baiChu || !snapshot) {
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
    } else if (routeSignature !== prevRouteRef.current && beams.length > 0) {
      const leadBeam = beams[0];
      triggerBurst(leadBeam.fromSeat, leadBeam.toSeat, leadBeam.tone, 0, 620);
    }

    prevBoutsLenRef.current = boutsLen;
    prevPileLenRef.current = pileLen;
    prevRouteRef.current = routeSignature;
  }, [baiChu, snapshot, routeSignature, beams, reduceMotion]);

  useEffect(() => {
    return () => {
      if (burstTimerRef.current) {
        window.clearTimeout(burstTimerRef.current);
      }
    };
  }, []);

  if (!baiChu || !snapshot || size.w < 40 || size.h < 40) {
    return <div ref={containerRef} className="pointer-events-none absolute inset-0 z-[15]" />;
  }

  const burstGeo =
    burst && burst.fromSeat !== burst.toSeat
      ? buildArcGeometry(
          seatToSlot(burst.fromSeat, viewerSeatIndex),
          seatToSlot(burst.toSeat, viewerSeatIndex),
          size.w,
          size.h
        )
      : null;
  const burstPalette = burst ? TONE_PALETTE[burst.tone] : TONE_PALETTE.attack;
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

        {/* Live Targeting Beams for every currently active sender / attacker */}
        {beams.map((beam) => {
          const geo = buildArcGeometry(
            seatToSlot(beam.fromSeat, viewerSeatIndex),
            seatToSlot(beam.toSeat, viewerSeatIndex),
            size.w,
            size.h
          );
          const palette = TONE_PALETTE[beam.tone];
          // Slightly soften beam when waiting on defender so defender halo stands out most
          const beamOpacity = snapshot.kind === 'undefended' ? 0.68 : 0.9;
          return (
            <g key={`${beam.fromSeat}-${beam.toSeat}-${beam.tone}`} opacity={beamOpacity}>
              <path
                d={geo.d}
                fill="none"
                stroke={palette.glow}
                strokeWidth={isCompact ? 4 : 5}
                strokeLinecap="round"
                opacity={0.32}
              />
              <path
                d={geo.d}
                fill="none"
                stroke={palette.stroke}
                strokeWidth={isCompact ? 2.2 : 2.75}
                strokeLinecap="round"
                strokeDasharray="10 8"
                className="attack-beam-flow"
                opacity={0.9}
              />
              <circle
                cx={geo.x1}
                cy={geo.y1}
                r={isCompact ? 3.5 : 4.5}
                fill={palette.stroke}
                opacity={0.9}
              />
              <g
                transform={`translate(${geo.tipX.toFixed(1)}, ${geo.tipY.toFixed(1)}) rotate(${geo.angleDeg.toFixed(1)})`}
              >
                <polygon
                  points={isCompact ? '6,0 -6,-4.5 -3.5,0 -6,4.5' : '8,0 -7,-5.5 -4,0 -7,5.5'}
                  fill={palette.stroke}
                  filter={`url(#glow-${uid})`}
                />
              </g>
            </g>
          );
        })}

        {/* Defender strong pulsing ring when waiting on defender */}
        {snapshot.kind === 'undefended' && snapshot.defenderSeat !== null && (() => {
          const anchor = getSlotAnchor(
            seatToSlot(snapshot.defenderSeat, viewerSeatIndex),
            size.w,
            size.h
          );
          return (
            <circle
              cx={anchor.x}
              cy={anchor.y}
              r={isCompact ? 13 : 17}
              fill="none"
              stroke="#fb7185"
              strokeWidth={2}
              opacity={0.75}
            />
          );
        })()}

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

      {/* Midpoint Surge Badge when attacking or piling cards */}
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
