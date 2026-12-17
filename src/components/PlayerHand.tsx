import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import type { Card, GameMode, Suit } from '../types/card';
import type { BaiChuActionKind } from '../types/multiplayer';
import type { DefensePairVisual } from '../engine/baiChu';
import { isPowerCard } from '../engine/deck';
import { cardSfx } from '../audio/cardSfx';
import { PlayingCard, type CardSize } from './PlayingCard';

interface PlayerHandProps {
  cards: Card[];
  selectedIds: Set<string>;
  cardPairMap?: Map<string, DefensePairVisual>;
  disableScrub?: boolean;
  meldCardIds?: Set<string>;
  mode: GameMode;
  trumpSuit?: Suit | null;
  fourColor: boolean;
  roundKey: number;
  dealing: boolean;
  freshCardIds?: Set<string>;
  lastActionType?: BaiChuActionKind;
  canFlickPlay: boolean;
  comboHint?: { text: string; valid: boolean | null } | null;
  playableCardIds?: Set<string> | null;
  onToggleCard: (cardId: string) => void;
  onQuickPlayCard?: (cardId: string) => void;
  onSetSelection: (updater: (prev: Set<string>) => Set<string>) => void;
  onReorderCards?: (orderedIds: string[]) => void;
  onFlickPlay: () => void;
}

export interface FanPose {
  x: number;
  y: number;
  rotate: number;
  zIndex: number;
}

export function computeFanPose(
  index: number,
  total: number,
  containerWidth: number,
  cardWidth: number,
  isSelected: boolean,
  isMobileLandscape = false
): FanPose {
  if (total <= 0) return { x: 0, y: 0, rotate: 0, zIndex: 1 };
  const mid = (total - 1) / 2;
  const offset = index - mid;
  const isCompact = containerWidth < 480 && !isMobileLandscape;

  // Reserve extra side room for fan rotation so outer corner indices never clip
  const sideBuffer = isMobileLandscape ? 40 : isCompact ? 48 : 34;
  const safeSpan = Math.max(cardWidth, containerWidth - cardWidth - sideBuffer);
  const idealStep = isMobileLandscape ? cardWidth * 0.72 : cardWidth * 0.52;
  const stepX = total > 1 ? Math.min(idealStep, safeSpan / (total - 1)) : 0;

  const maxAngle = isMobileLandscape
    ? Math.min(14, total * 1.1)
    : isCompact
      ? Math.min(18, total * 1.55)
      : Math.min(28, total * 2.3);
  const angleStep = total > 1 ? maxAngle / (total - 1) : 0;
  const rotate = offset * angleStep;

  const norm = mid > 0 ? offset / mid : 0;
  const arcDrop =
    norm * norm * Math.min(isMobileLandscape ? 7 : isCompact ? 9 : 14, total * 1.1);
  const selectLift = isSelected ? (isMobileLandscape ? -14 : -20) : 0;

  return {
    x: offset * stepX,
    y: arcDrop + selectLift,
    rotate,
    zIndex: index + 1,
  };
}

export function PlayerHand({
  cards,
  selectedIds,
  cardPairMap,
  disableScrub = false,
  meldCardIds,
  mode,
  trumpSuit = null,
  fourColor,
  roundKey,
  dealing,
  freshCardIds,
  lastActionType = null,
  canFlickPlay,
  comboHint,
  playableCardIds = null,
  onToggleCard,
  onQuickPlayCard,
  onSetSelection,
  onReorderCards,
  onFlickPlay,
}: PlayerHandProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const lastTapRef = useRef<{ cardId: string; ts: number }>({ cardId: '', ts: 0 });
  const prevCardIdsRef = useRef<Set<string>>(new Set());
  const prevRoundRef = useRef<number>(roundKey);
  const [containerWidth, setContainerWidth] = useState(380);
  const [viewportSize, setViewportSize] = useState(() =>
    typeof window !== 'undefined'
      ? { w: window.innerWidth, h: window.innerHeight }
      : { w: 1024, h: 768 }
  );
  const [dragLiftY, setDragLiftY] = useState(0);
  const [dealRevealedIdx, setDealRevealedIdx] = useState<number>(-1);
  const [reorderDrag, setReorderDrag] = useState<{
    cardId: string;
    originIdx: number;
    currentIdx: number;
    dx: number;
    dy: number;
  } | null>(null);

  const newOrderMap = useMemo(() => {
    const map = new Map<string, number>();
    if (prevRoundRef.current !== roundKey) {
      return map;
    }
    let seq = 0;
    for (const c of cards) {
      if (!prevCardIdsRef.current.has(c.id)) {
        map.set(c.id, seq++);
      }
    }
    return map;
  }, [cards, roundKey]);

  useEffect(() => {
    prevRoundRef.current = roundKey;
    prevCardIdsRef.current = new Set(cards.map((c) => c.id));
  }, [cards, roundKey]);

  // Flip dealt initial cards open 1-by-1 as each lands
  useEffect(() => {
    if (!dealing) {
      setDealRevealedIdx(999);
      return;
    }
    setDealRevealedIdx(-1);
    const total = Math.max(8, cards.length);
    const timers: number[] = [];
    for (let i = 0; i < total; i++) {
      timers.push(
        window.setTimeout(() => {
          setDealRevealedIdx(i);
        }, 230 + i * 205)
      );
    }
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [dealing, roundKey, cards.length]);

  const gestureRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    mode: 'pending' | 'scrub' | 'flick' | 'reorder';
    initialCardId: string | null;
    scrubSelectState: boolean;
    scrubVisited: Set<string>;
    holdTimer: number | null;
    reorderOriginIdx: number;
    reorderCurrentIdx: number;
    slotPoses: { x: number; y: number }[];
  }>({
    active: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    mode: 'pending',
    initialCardId: null,
    scrubSelectState: true,
    scrubVisited: new Set(),
    holdTimer: null,
    reorderOriginIdx: -1,
    reorderCurrentIdx: -1,
    slotPoses: [],
  });

  const clearHoldTimer = () => {
    if (gestureRef.current.holdTimer !== null) {
      window.clearTimeout(gestureRef.current.holdTimer);
      gestureRef.current.holdTimer = null;
    }
  };

  useEffect(() => {
    clearHoldTimer();
    gestureRef.current.active = false;
    gestureRef.current.mode = 'pending';
    setReorderDrag(null);
  }, [cards.length, roundKey, dealing]);

  useEffect(() => () => clearHoldTimer(), []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      setContainerWidth(el.clientWidth || 380);
      setViewportSize({ w: window.innerWidth, h: window.innerHeight });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);

  const isMobileLandscape = viewportSize.w > viewportSize.h && viewportSize.h <= 540;
  const isShortViewport = !isMobileLandscape && viewportSize.h <= 700;

  const cardWidth = useMemo(() => {
    if (isMobileLandscape) return 54;
    if (isShortViewport) return viewportSize.w < 640 ? 56 : 70;
    if (viewportSize.w < 640) return 56;
    if (viewportSize.w < 768) return 80;
    return 92;
  }, [isMobileLandscape, isShortViewport, viewportSize.w]);

  const singleRowMax = isMobileLandscape || viewportSize.w < 640 ? 12 : 14;
  const isMultiRow = cards.length > singleRowMax;
  const rowCount = !isMultiRow ? 1 : cards.length > (isMobileLandscape ? 24 : 28) ? 3 : 2;
  const handCardSize: CardSize = !isMultiRow
    ? 'lg'
    : isMobileLandscape
      ? 'sm'
      : cards.length > 20
        ? 'md'
        : 'lg';

  const effectiveCardWidth = useMemo(() => {
    if (handCardSize === 'sm') {
      if (isMobileLandscape) return 38;
      if (isShortViewport) return 46;
      return viewportSize.w < 640 ? 48 : 56;
    }
    if (handCardSize === 'md') {
      if (isMobileLandscape) return 44;
      if (isShortViewport) return 60;
      if (viewportSize.w < 640) return 54;
      if (viewportSize.w < 768) return 70;
      return 78;
    }
    return cardWidth;
  }, [handCardSize, isMobileLandscape, isShortViewport, viewportSize.w, cardWidth]);

  const rowLayouts = useMemo(() => {
    if (!isMultiRow) return null;
    const perRow = Math.ceil(cards.length / rowCount);
    const rowStepY = isMobileLandscape
      ? rowCount === 3
        ? 21
        : 28
      : rowCount === 3
        ? 34
        : 44;
    const safeSpan = Math.max(effectiveCardWidth, containerWidth - effectiveCardWidth - 16);
    const list: FanPose[] = new Array(cards.length);

    for (let r = 0; r < rowCount; r++) {
      const start = r * perRow;
      const end = Math.min(cards.length, start + perRow);
      const len = end - start;
      if (len <= 0) continue;
      const stepX = len > 1 ? Math.min(effectiveCardWidth * 0.72, safeSpan / (len - 1)) : 0;
      const mid = (len - 1) / 2;
      const baseRowY = -((rowCount - 1 - r) * rowStepY);

      for (let c = 0; c < len; c++) {
        const idx = start + c;
        const isSel = selectedIds.has(cards[idx].id) || Boolean(cardPairMap?.has(cards[idx].id));
        const lift = isSel ? (isMobileLandscape ? -10 : -16) : 0;
        list[idx] = {
          x: (c - mid) * stepX,
          y: baseRowY + lift,
          rotate: 0,
          zIndex: r * 100 + c + 1,
        };
      }
    }
    return list;
  }, [isMultiRow, cards, rowCount, isMobileLandscape, effectiveCardWidth, containerWidth, selectedIds, cardPairMap]);

  // Strict natural left-to-right stacking so lifted/selected cards NEVER cover right neighbor's index
  const findCardAtPoint = (clientX: number, clientY: number, checkY: boolean): string | null => {
    for (let i = cards.length - 1; i >= 0; i--) {
      const id = cards[i].id;
      const node = cardRefs.current.get(id);
      if (!node) continue;
      const rect = node.getBoundingClientRect();
      if (
        clientX >= rect.left &&
        clientX <= rect.right &&
        (!checkY || (clientY >= rect.top && clientY <= rect.bottom))
      ) {
        return id;
      }
    }
    return null;
  };

  const computeSlotPoses = (): { x: number; y: number }[] => {
    if (rowLayouts) return rowLayouts.map((p) => ({ x: p.x, y: p.y }));
    return cards.map((_, i) =>
      computeFanPose(i, cards.length, containerWidth, cardWidth, false, isMobileLandscape)
    );
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    cardSfx.unlock();
    const hitId = findCardAtPoint(e.clientX, e.clientY, isMultiRow);
    if (!hitId) return;

    e.currentTarget.setPointerCapture(e.pointerId);
    clearHoldTimer();
    const hitIdx = cards.findIndex((c) => c.id === hitId);
    const willSelect = !(selectedIds.has(hitId) || Boolean(cardPairMap?.has(hitId)));
    const slotPoses = computeSlotPoses();

    gestureRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      mode: 'pending',
      initialCardId: hitId,
      scrubSelectState: willSelect,
      scrubVisited: new Set([hitId]),
      holdTimer: null,
      reorderOriginIdx: hitIdx,
      reorderCurrentIdx: hitIdx,
      slotPoses,
    };

    if (!dealing && onReorderCards && cards.length > 1 && hitIdx !== -1) {
      gestureRef.current.holdTimer = window.setTimeout(() => {
        const g = gestureRef.current;
        if (!g.active || g.mode !== 'pending' || g.initialCardId !== hitId) return;
        g.mode = 'reorder';
        g.holdTimer = null;
        setReorderDrag({
          cardId: hitId,
          originIdx: hitIdx,
          currentIdx: hitIdx,
          dx: 0,
          dy: 0,
        });
        cardSfx.playCardTap(true);
        if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
          navigator.vibrate?.(10);
        }
      }, 180);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = gestureRef.current;
    if (!g.active || g.pointerId !== e.pointerId) return;

    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;
    const dist = Math.hypot(dx, dy);

    if (g.mode === 'pending') {
      if (dist < 9) return;
      clearHoldTimer();
      if (
        dy < -14 &&
        Math.abs(dy) > Math.abs(dx) * 1.15 &&
        (selectedIds.size > 0 || (cardPairMap?.size ?? 0) > 0) &&
        canFlickPlay
      ) {
        g.mode = 'flick';
      } else if (
        disableScrub &&
        !dealing &&
        onReorderCards &&
        cards.length > 1 &&
        g.reorderOriginIdx >= 0 &&
        Math.abs(dx) >= Math.abs(dy)
      ) {
        g.mode = 'reorder';
        setReorderDrag({
          cardId: g.initialCardId!,
          originIdx: g.reorderOriginIdx,
          currentIdx: g.reorderOriginIdx,
          dx,
          dy,
        });
      } else if (!disableScrub) {
        g.mode = 'scrub';
        // Apply initial card in scrub state
        if (g.initialCardId) {
          onSetSelection((prev) => {
            const next = new Set(prev);
            if (g.scrubSelectState) next.add(g.initialCardId!);
            else next.delete(g.initialCardId!);
            return next;
          });
          cardSfx.playCardTap(g.scrubSelectState);
        }
      }
    }

    if (g.mode === 'reorder') {
      const originPose = g.slotPoses[g.reorderOriginIdx] ?? { x: 0, y: 0 };
      const dragX = originPose.x + dx;
      const dragY = originPose.y + dy;
      let nearestIdx = g.reorderCurrentIdx >= 0 ? g.reorderCurrentIdx : g.reorderOriginIdx;
      let bestDist = Infinity;
      for (let i = 0; i < g.slotPoses.length; i++) {
        const p = g.slotPoses[i];
        const d = isMultiRow ? Math.hypot(dragX - p.x, (dragY - p.y) * 1.6) : Math.abs(dragX - p.x);
        if (d < bestDist) {
          bestDist = d;
          nearestIdx = i;
        }
      }
      if (nearestIdx !== g.reorderCurrentIdx) {
        g.reorderCurrentIdx = nearestIdx;
        cardSfx.playCardTap(true);
      }
      setReorderDrag({
        cardId: g.initialCardId!,
        originIdx: g.reorderOriginIdx,
        currentIdx: g.reorderCurrentIdx,
        dx,
        dy,
      });
    } else if (g.mode === 'scrub') {
      const hitId = findCardAtPoint(e.clientX, e.clientY, isMultiRow);
      if (hitId && !g.scrubVisited.has(hitId)) {
        g.scrubVisited.add(hitId);
        onSetSelection((prev) => {
          const next = new Set(prev);
          if (g.scrubSelectState) next.add(hitId);
          else next.delete(hitId);
          return next;
        });
        cardSfx.playCardTap(g.scrubSelectState);
        if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
          navigator.vibrate?.(6);
        }
      }
    } else if (g.mode === 'flick') {
      setDragLiftY(Math.max(-135, Math.min(10, dy)));
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = gestureRef.current;
    clearHoldTimer();
    if (!g.active || g.pointerId !== e.pointerId) return;

    const dy = e.clientY - g.startY;
    const wasMode = g.mode;
    const initialId = g.initialCardId;
    const originIdx = g.reorderOriginIdx;
    const targetIdx = g.reorderCurrentIdx;

    g.active = false;
    g.mode = 'pending';
    setDragLiftY(0);
    setReorderDrag(null);

    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if capture already released
    }

    if (wasMode === 'reorder') {
      if (
        onReorderCards &&
        originIdx >= 0 &&
        targetIdx >= 0 &&
        originIdx !== targetIdx &&
        originIdx < cards.length &&
        targetIdx < cards.length
      ) {
        const nextIds = cards.map((c) => c.id);
        const [moved] = nextIds.splice(originIdx, 1);
        nextIds.splice(targetIdx, 0, moved);
        onReorderCards(nextIds);
        cardSfx.playCardTap(false);
      }
      return;
    }

    if (wasMode === 'pending' && initialId) {
      const now = Date.now();
      if (
        onQuickPlayCard &&
        lastTapRef.current.cardId === initialId &&
        now - lastTapRef.current.ts <= 340
      ) {
        lastTapRef.current = { cardId: '', ts: 0 };
        onQuickPlayCard(initialId);
        return;
      }
      lastTapRef.current = { cardId: initialId, ts: now };
      onToggleCard(initialId);
    } else if (wasMode === 'flick' && dy < -65 && canFlickPlay) {
      onFlickPlay();
    }
  };

  return (
    <div className="relative flex w-full flex-col items-center">
      {/* Live Combo / Deadwood Evaluation Pill */}
      {comboHint && (
        <motion.div
          initial={{ opacity: 0, y: 6, scale: 0.94 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          className={`mb-1.5 flex items-center gap-1.5 rounded-full border px-3 py-0.5 text-[11px] font-bold tracking-wide shadow-lg backdrop-blur-md sm:text-xs short:mb-0.5 short:py-0 short:text-[10px] mland:mb-0.5 mland:px-2.5 mland:py-0 mland:text-[10px] ${
            comboHint.valid === true
              ? 'border-emerald-400/65 bg-emerald-950/85 text-emerald-200'
              : comboHint.valid === false
                ? 'border-rose-400/60 bg-rose-950/85 text-rose-200'
                : 'border-amber-400/50 bg-[#0b1324]/85 text-amber-200'
          }`}
        >
          <span>{comboHint.text}</span>
          {cards.length >= 13 && (
            <span className="rounded-full bg-white/15 px-1.5 py-0 text-[9px] font-extrabold text-amber-200">
              {cards.length} lá
            </span>
          )}
        </motion.div>
      )}

      {/* Fanned / Multi-Row Card Surface */}
      <div
        ref={containerRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className={`hand-gesture-surface relative flex w-full max-w-[780px] items-end justify-center mland:max-w-[760px] ${
          isMultiRow
            ? rowCount === 3
              ? 'h-[218px] sm:h-[238px] short:h-[172px] mland:h-[108px]'
              : 'h-[188px] sm:h-[212px] short:h-[148px] mland:h-[98px]'
            : 'h-[112px] sm:h-[144px] md:h-[160px] short:h-[114px] mland:h-[82px]'
        }`}
      >
        {cards.map((card, idx) => {
          const pairVisual = cardPairMap?.get(card.id) ?? null;
          const isSelected = selectedIds.has(card.id) || Boolean(pairVisual);
          const isFilteringPlayable =
            !dealing && playableCardIds !== null && playableCardIds !== undefined;
          const isPlayableHint =
            isFilteringPlayable && playableCardIds.has(card.id) && !isSelected;
          const isMeld = meldCardIds?.has(card.id) ?? false;
          const newIdx = newOrderMap.get(card.id);
          const isFreshCard = !dealing && Boolean(freshCardIds?.has(card.id));
          const isFastTake = !dealing && lastActionType === 'take' && newIdx !== undefined;
          const isDraggingThis = reorderDrag?.cardId === card.id;
          let visualIdx = idx;
          if (reorderDrag && !isDraggingThis) {
            if (
              reorderDrag.originIdx < reorderDrag.currentIdx &&
              idx > reorderDrag.originIdx &&
              idx <= reorderDrag.currentIdx
            ) {
              visualIdx = idx - 1;
            } else if (
              reorderDrag.originIdx > reorderDrag.currentIdx &&
              idx >= reorderDrag.currentIdx &&
              idx < reorderDrag.originIdx
            ) {
              visualIdx = idx + 1;
            }
          }

          const pose =
            rowLayouts?.[visualIdx] ??
            computeFanPose(
              visualIdx,
              cards.length,
              containerWidth,
              cardWidth,
              isSelected && !reorderDrag,
              isMobileLandscape
            );
          const originPose =
            reorderDrag && isDraggingThis
              ? rowLayouts?.[reorderDrag.originIdx] ??
                computeFanPose(
                  reorderDrag.originIdx,
                  cards.length,
                  containerWidth,
                  cardWidth,
                  false,
                  isMobileLandscape
                )
              : null;
          const playableLiftY =
            isPlayableHint && !reorderDrag
              ? isMobileLandscape
                ? -8
                : isMultiRow
                  ? -7
                  : -11
              : 0;
          const extraY = isSelected && dragLiftY !== 0 && !reorderDrag ? dragLiftY : 0;
          const visualZIndex = isDraggingThis ? 999 : pose.zIndex;

          const targetX = originPose ? originPose.x + reorderDrag!.dx : pose.x;
          const targetY = originPose ? originPose.y + reorderDrag!.dy - 14 : pose.y + playableLiftY + extraY;
          const targetRotate = isDraggingThis ? 0 : pose.rotate;

          return (
            <motion.div
              key={card.id}
              data-card-id={card.id}
              data-hand-index={idx}
              ref={(el) => {
                if (el) cardRefs.current.set(card.id, el);
                else cardRefs.current.delete(card.id);
              }}
              initial={
                dealing
                  ? { x: 0, y: -155, rotate: -14, scale: 0.68, opacity: 0 }
                  : isFreshCard
                    ? { x: 0, y: -90, rotate: 0, scale: 1.06, opacity: 0.85 }
                    : isFastTake
                      ? { x: 0, y: -110, rotate: 0, scale: 0.85, opacity: 0 }
                      : { x: pose.x, y: pose.y - 24, rotate: pose.rotate, scale: 0.9, opacity: 0 }
              }
              animate={{
                x: targetX,
                y: targetY,
                rotate: targetRotate,
                scale: isDraggingThis ? 1.07 : isSelected ? 1.05 : 1,
                opacity: 1,
              }}
              transition={
                isDraggingThis
                  ? { type: 'spring', stiffness: 900, damping: 45 }
                  : dragLiftY !== 0 && isSelected
                    ? { type: 'spring', stiffness: 720, damping: 38 }
                    : dealing
                      ? {
                          type: 'spring',
                          stiffness: 175,
                          damping: 22,
                          mass: 1.05,
                          delay: idx * 0.205,
                        }
                      : isFreshCard
                        ? {
                            type: 'spring',
                            stiffness: 260,
                            damping: 24,
                          }
                        : isFastTake
                          ? {
                              type: 'spring',
                              stiffness: 620,
                              damping: 34,
                              mass: 0.7,
                              delay: newIdx * 0.035,
                            }
                          : {
                              type: 'spring',
                              stiffness: 520,
                              damping: 30,
                              mass: 0.75,
                            }
              }
              style={{
                position: 'absolute',
                bottom: isMobileLandscape ? (isMultiRow ? 6 : 11) : 4,
                zIndex: visualZIndex,
                transformOrigin: '50% 140%',
                cursor: isDraggingThis ? 'grabbing' : onReorderCards && !dealing ? 'grab' : 'pointer',
              }}
            >
              <PlayingCard
                card={card}
                faceUp={!dealing || idx <= dealRevealedIdx}
                fourColor={fourColor}
                selected={isSelected}
                isMeld={isMeld}
                isPower={isPowerCard(card, mode) || (trumpSuit !== null && card.suit === trumpSuit)}
                showHeoLabel={mode !== 'phom' && mode !== 'baichu'}
                size={handCardSize}
                layoutId={`${roundKey}-${card.id}`}
                elevation={isSelected ? 'selected' : 'rest'}
                pairVisual={pairVisual}
                className={
                  isDraggingThis
                    ? 'rounded-[9px] ring-2 ring-amber-300 shadow-[0_14px_30px_rgba(251,191,36,0.48)]'
                    : isFreshCard && !isSelected
                      ? 'rounded-[9px] ring-2 ring-amber-300/85 shadow-[0_0_16px_rgba(251,191,36,0.48)]'
                      : isPlayableHint
                        ? 'rounded-[9px] ring-2 ring-emerald-300/85 shadow-[0_0_12px_rgba(52,211,153,0.42)]'
                        : ''
                }
                badgeText={
                  isMeld
                    ? 'Phỏm'
                    : trumpSuit !== null && card.suit === trumpSuit
                      ? 'Chủ'
                      : undefined
                }
              />
            </motion.div>
          );
        })}
      </div>
    </div>
  );
}
