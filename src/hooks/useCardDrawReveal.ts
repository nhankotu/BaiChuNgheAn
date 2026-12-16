import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Card, Suit } from '../types/card';
import { cardSfx } from '../audio/cardSfx';

export interface DrawRevealItem {
  card: Card;
  index: number;
  total: number;
  stage: 'fly' | 'flip';
  isTrump: boolean;
  isAce: boolean;
}

interface UseCardDrawRevealOptions {
  cards: Card[];
  roundKey: number;
  enabled: boolean;
  trumpSuit?: Suit | null;
}

export function useCardDrawReveal({
  cards,
  roundKey,
  enabled,
  trumpSuit = null,
}: UseCardDrawRevealOptions) {
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(() => new Set());
  const [freshGlowIds, setFreshGlowIds] = useState<Set<string>>(() => new Set());
  const [activeReveal, setActiveReveal] = useState<DrawRevealItem | null>(null);

  const knownIdsRef = useRef<Set<string>>(new Set(cards.map((c) => c.id)));
  const prevRoundRef = useRef<number>(roundKey);
  const prevEnabledRef = useRef<boolean>(enabled);
  const queueRef = useRef<Card[]>([]);
  const runningRef = useRef<boolean>(false);
  const batchIndexRef = useRef<number>(0);
  const batchTotalRef = useRef<number>(0);
  const stepTimersRef = useRef<number[]>([]);
  const glowTimersRef = useRef<Map<string, number>>(new Map());
  const trumpSuitRef = useRef<Suit | null>(trumpSuit);
  const cardsIdSetRef = useRef<Set<string>>(new Set(cards.map((c) => c.id)));

  trumpSuitRef.current = trumpSuit;
  cardsIdSetRef.current = new Set(cards.map((c) => c.id));

  const clearStepTimers = useCallback(() => {
    stepTimersRef.current.forEach((t) => window.clearTimeout(t));
    stepTimersRef.current = [];
  }, []);

  const addGlow = useCallback((cardId: string) => {
    const existing = glowTimersRef.current.get(cardId);
    if (existing) window.clearTimeout(existing);
    setFreshGlowIds((prev) => {
      const next = new Set(prev);
      next.add(cardId);
      return next;
    });
    const timer = window.setTimeout(() => {
      glowTimersRef.current.delete(cardId);
      setFreshGlowIds((prev) => {
        if (!prev.has(cardId)) return prev;
        const next = new Set(prev);
        next.delete(cardId);
        return next;
      });
    }, 1850);
    glowTimersRef.current.set(cardId, timer);
  }, []);

  const processNext = useCallback(() => {
    if (runningRef.current) return;

    // Skip cards that are no longer in player's hand
    while (queueRef.current.length > 0 && !cardsIdSetRef.current.has(queueRef.current[0].id)) {
      queueRef.current.shift();
    }

    const nextCard = queueRef.current.shift();
    if (!nextCard) {
      batchIndexRef.current = 0;
      batchTotalRef.current = 0;
      setActiveReveal(null);
      return;
    }

    runningRef.current = true;
    const idx = batchIndexRef.current++;
    const total = Math.max(batchTotalRef.current, idx + 1 + queueRef.current.length);
    batchTotalRef.current = total;

    const perCardMs = total <= 4 ? 760 : 620;
    const flipAtMs = 250;
    const isTrump = trumpSuitRef.current !== null && nextCard.suit === trumpSuitRef.current;
    const isAce = nextCard.rank === 14;

    cardSfx.playDealTick(idx);
    setActiveReveal({
      card: nextCard,
      index: idx,
      total,
      stage: 'fly',
      isTrump,
      isAce,
    });

    const tFlip = window.setTimeout(() => {
      cardSfx.playCardFlip();
      if (isTrump || isAce) {
        cardSfx.playTrumpDraw();
      }
      setActiveReveal((prev) =>
        prev && prev.card.id === nextCard.id ? { ...prev, stage: 'flip' } : prev
      );
    }, flipAtMs);

    const tDone = window.setTimeout(() => {
      setHiddenIds((prev) => {
        if (!prev.has(nextCard.id)) return prev;
        const next = new Set(prev);
        next.delete(nextCard.id);
        return next;
      });
      addGlow(nextCard.id);
      runningRef.current = false;
      processNext();
    }, perCardMs);

    stepTimersRef.current.push(tFlip, tDone);
  }, [addGlow]);

  const skipReveal = useCallback(() => {
    clearStepTimers();
    const skipped: Card[] = [];
    if (activeReveal) skipped.push(activeReveal.card);
    skipped.push(...queueRef.current);
    queueRef.current = [];
    runningRef.current = false;
    batchIndexRef.current = 0;
    batchTotalRef.current = 0;
    setActiveReveal(null);
    setHiddenIds(new Set());
    skipped.forEach((c) => {
      if (cardsIdSetRef.current.has(c.id)) addGlow(c.id);
    });
  }, [activeReveal, addGlow, clearStepTimers]);

  useEffect(() => {
    const isNewRound = prevRoundRef.current !== roundKey;
    const justDisabled = !enabled && prevEnabledRef.current;
    prevRoundRef.current = roundKey;
    prevEnabledRef.current = enabled;

    if (isNewRound || !enabled) {
      if (isNewRound || justDisabled) {
        clearStepTimers();
        queueRef.current = [];
        runningRef.current = false;
        batchIndexRef.current = 0;
        batchTotalRef.current = 0;
        setActiveReveal(null);
        setHiddenIds(new Set());
      }
      if (isNewRound) {
        glowTimersRef.current.forEach((t) => window.clearTimeout(t));
        glowTimersRef.current.clear();
        setFreshGlowIds(new Set());
      }
      knownIdsRef.current = new Set(cards.map((c) => c.id));
      return;
    }

    const currentIds = new Set(cards.map((c) => c.id));
    // Prune cards that left the hand from hiddenIds
    setHiddenIds((prev) => {
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (currentIds.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });

    const added = cards.filter((c) => !knownIdsRef.current.has(c.id));
    knownIdsRef.current = currentIds;

    if (added.length > 0) {
      setHiddenIds((prev) => {
        const next = new Set(prev);
        for (const c of added) next.add(c.id);
        return next;
      });
      if (!runningRef.current && queueRef.current.length === 0) {
        batchIndexRef.current = 0;
        batchTotalRef.current = added.length;
      } else {
        batchTotalRef.current += added.length;
      }
      queueRef.current.push(...added);
      processNext();
    }
  }, [cards, roundKey, enabled, clearStepTimers, processNext]);

  // Cleanup only on unmount
  useEffect(() => {
    return () => {
      clearStepTimers();
      glowTimersRef.current.forEach((t) => window.clearTimeout(t));
      glowTimersRef.current.clear();
    };
  }, [clearStepTimers]);

  const visibleCards = useMemo(() => {
    if (hiddenIds.size === 0) return cards;
    return cards.filter((c) => !hiddenIds.has(c.id));
  }, [cards, hiddenIds]);

  return {
    visibleCards,
    activeReveal,
    freshGlowIds,
    skipReveal,
  };
}
