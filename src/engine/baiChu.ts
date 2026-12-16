import type { Card, Rank, Suit } from '../types/card';
import type { BaiChuBout } from '../types/multiplayer';
import { SUIT_WEIGHT } from './deck';

/** In Bai Chu: A (14) > K (13) > ... > 3 (3) > 2 (2). Note Rank=15 represents '2'. */
export function baiChuRankPower(rank: Rank): number {
  return rank === 15 ? 2 : rank;
}

export function getTeamId(seatIndex: number): 0 | 1 {
  return (seatIndex % 2) as 0 | 1;
}

export function getTeammateSeat(seatIndex: number): number {
  return (seatIndex + 2) % 4;
}

export function isBaiChuFourPlayerTeamPhase(
  isOneVsOne: boolean,
  activeSeatIndices: number[],
  finishOrder: number[]
): boolean {
  if (isOneVsOne) return false;
  return activeSeatIndices.filter((idx) => !finishOrder.includes(idx)).length === 4;
}

/**
 * Returns the ordered list of active seats eligible to attack in the current bout.
 * In 4-player team phase, only the attacking team (primary attacker + teammate) may co-attack;
 * defender's teammate can only join via ally-feed.
 * In 3-player independent ring, any active non-defender seat (e.g., B and D attacking C) may co-attack.
 */
export function getBaiChuActiveAttackers(params: {
  isOneVsOne: boolean;
  activeSeatIndices: number[];
  finishOrder: number[];
  attackerSeatIndex: number | null;
  defenderSeatIndex: number | null;
  direction: 1 | -1 | null;
  getCardCount: (seatIndex: number) => number;
}): number[] {
  const {
    isOneVsOne,
    activeSeatIndices,
    finishOrder,
    attackerSeatIndex,
    defenderSeatIndex,
    direction,
    getCardCount,
  } = params;
  if (attackerSeatIndex === null || defenderSeatIndex === null) return [];

  const activeSet = new Set(activeSeatIndices);
  const finishSet = new Set(finishOrder);
  const isEligible = (idx: number) =>
    idx !== defenderSeatIndex &&
    activeSet.has(idx) &&
    !finishSet.has(idx) &&
    getCardCount(idx) > 0;

  if (isBaiChuFourPlayerTeamPhase(isOneVsOne, activeSeatIndices, finishOrder)) {
    const team = getTeamId(attackerSeatIndex);
    const seen = new Set<number>();
    const res: number[] = [];
    for (const idx of [attackerSeatIndex, getTeammateSeat(attackerSeatIndex)]) {
      if (!seen.has(idx) && getTeamId(idx) === team && isEligible(idx)) {
        seen.add(idx);
        res.push(idx);
      }
    }
    return res;
  }

  const dir = direction ?? 1;
  const candidates = isOneVsOne
    ? [attackerSeatIndex]
    : [
        attackerSeatIndex,
        getTeammateSeat(attackerSeatIndex),
        (attackerSeatIndex + dir + 4) % 4,
        (attackerSeatIndex - dir + 4) % 4,
      ];

  const seen = new Set<number>();
  const res: number[] = [];
  for (const idx of candidates) {
    if (!seen.has(idx) && isEligible(idx)) {
      seen.add(idx);
      res.push(idx);
    }
  }
  return res;
}

export function getSuitLabelVi(suit: Suit): string {
  switch (suit) {
    case 'spades':
      return 'Bích';
    case 'clubs':
      return 'Chuồn';
    case 'diamonds':
      return 'Rô';
    case 'hearts':
      return 'Cơ';
  }
}

/** Used for Game 1 draw comparison (ignores trump): 2 < ... < A, tie-break ♥ > ♦ > ♣ > ♠ */
export function compareDrawCards(a: Card, b: Card): number {
  const pa = baiChuRankPower(a.rank);
  const pb = baiChuRankPower(b.rank);
  if (pa !== pb) return pa - pb;
  return SUIT_WEIGHT[a.suit] - SUIT_WEIGHT[b.suit];
}

export function canDefendBaiChu(attack: Card, defense: Card, trumpSuit: Suit): boolean {
  if (attack.suit === trumpSuit) {
    return (
      defense.suit === trumpSuit &&
      baiChuRankPower(defense.rank) > baiChuRankPower(attack.rank)
    );
  }
  if (defense.suit === trumpSuit) return true;
  return (
    defense.suit === attack.suit &&
    baiChuRankPower(defense.rank) > baiChuRankPower(attack.rank)
  );
}

export function getTableRankSet(
  bouts: BaiChuBout[],
  pileOnCards: { card: Card }[] = []
): Set<Rank> {
  const ranks = new Set<Rank>();
  for (const b of bouts) {
    ranks.add(b.attack.rank);
    if (b.defense) ranks.add(b.defense.rank);
  }
  for (const p of pileOnCards) {
    ranks.add(p.card.rank);
  }
  return ranks;
}

export function canAttackBaiChu(
  card: Card,
  bouts: BaiChuBout[],
  pileOnCards: { card: Card }[] = []
): boolean {
  if (bouts.length === 0) return true;
  return getTableRankSet(bouts, pileOnCards).has(card.rank);
}

export function canAttackBaiChuCards(
  cards: Card[],
  bouts: BaiChuBout[],
  pileOnCards: { card: Card }[],
  maxAttackCount: number
): { valid: boolean; reason?: string } {
  if (cards.length === 0) {
    return { valid: false, reason: 'Hãy chọn ít nhất 1 lá để tấn công.' };
  }
  if (maxAttackCount <= 0 || cards.length > maxAttackCount) {
    return {
      valid: false,
      reason: `Đối thủ chỉ còn ${Math.max(0, maxAttackCount)} lá để đỡ`,
    };
  }
  if (bouts.length === 0) {
    const firstRank = cards[0].rank;
    if (!cards.every((c) => c.rank === firstRank)) {
      return {
        valid: false,
        reason: 'Mở đợt chỉ đánh 1 lá hoặc nhiều lá cùng cấp (đôi, bộ ba...)',
      };
    }
    return { valid: true };
  }
  const ranks = getTableRankSet(bouts, pileOnCards);
  if (!cards.every((c) => ranks.has(c.rank))) {
    return {
      valid: false,
      reason: 'Mọi lá tấn thêm phải cùng cấp đang có trên bàn',
    };
  }
  return { valid: true };
}

export function canPileOnBaiChuCards(
  cards: Card[],
  bouts: BaiChuBout[],
  pileOnCards: { card: Card }[]
): { valid: boolean; reason?: string } {
  if (cards.length === 0) {
    return { valid: false, reason: 'Chọn lá cùng cấp đang có trên bàn để gửi.' };
  }
  const ranks = getTableRankSet(bouts, pileOnCards);
  if (!cards.every((c) => ranks.has(c.rank))) {
    return {
      valid: false,
      reason: 'Mọi lá gửi thêm phải cùng cấp đang có trên bàn',
    };
  }
  return { valid: true };
}

export function sortBaiChu(cards: Card[], trumpSuit: Suit | null): Card[] {
  return [...cards].sort((a, b) => {
    const aTrump = trumpSuit !== null && a.suit === trumpSuit ? 1 : 0;
    const bTrump = trumpSuit !== null && b.suit === trumpSuit ? 1 : 0;
    if (aTrump !== bTrump) return aTrump - bTrump;
    const pa = baiChuRankPower(a.rank);
    const pb = baiChuRankPower(b.rank);
    if (pa !== pb) return pa - pb;
    return SUIT_WEIGHT[a.suit] - SUIT_WEIGHT[b.suit];
  });
}

export function pickBotBaiChuAttack(
  hand: Card[],
  bouts: BaiChuBout[],
  pileOnCards: { card: Card }[],
  trumpSuit: Suit
): Card | null {
  const legal = hand.filter((c) => canAttackBaiChu(c, bouts, pileOnCards));
  if (legal.length === 0) return null;

  const sorted = sortBaiChu(legal, trumpSuit);
  const nonTrumps = sorted.filter((c) => c.suit !== trumpSuit);

  if (bouts.length === 0) {
    // Lead with lowest non-trump card if possible
    return nonTrumps[0] ?? sorted[0];
  }

  // Co-attack / follow-up: play non-trump matching rank, or low trump (< J)
  if (nonTrumps.length > 0) return nonTrumps[0];
  const lowTrumps = sorted.filter((c) => baiChuRankPower(c.rank) <= 10);
  return lowTrumps[0] ?? null;
}

export function pickBotBaiChuAttackWave(
  hand: Card[],
  bouts: BaiChuBout[],
  pileOnCards: { card: Card }[],
  trumpSuit: Suit,
  maxCount: number
): Card[] {
  if (maxCount <= 0 || hand.length === 0) return [];
  const sorted = sortBaiChu(hand, trumpSuit);
  const nonTrumps = sorted.filter((c) => c.suit !== trumpSuit);

  if (bouts.length === 0) {
    const lead = nonTrumps[0] ?? sorted[0];
    if (!lead) return [];
    const sameNonTrump = nonTrumps.filter((c) => c.rank === lead.rank);
    if (sameNonTrump.length >= 2 && maxCount >= 2) {
      return sameNonTrump.slice(0, Math.min(maxCount, 2));
    }
    return [lead];
  }

  const ranks = getTableRankSet(bouts, pileOnCards);
  const matchingNonTrump = nonTrumps.filter((c) => ranks.has(c.rank));
  if (matchingNonTrump.length > 0) {
    return matchingNonTrump.slice(0, Math.min(maxCount, 2));
  }
  const lowTrump = sorted.find(
    (c) => c.suit === trumpSuit && ranks.has(c.rank) && baiChuRankPower(c.rank) <= 10
  );
  return lowTrump ? [lowTrump] : [];
}

export interface DefensePair {
  boutId: string;
  cardId: string;
}

export interface DefensePairVisual {
  index: number;
  color: string;
  borderStyle: 'solid' | 'dashed' | 'dotted';
  textColor: string;
}

const PAIR_COLORS: { color: string; textColor: string }[] = [
  { color: '#22d3ee', textColor: '#042f2e' }, // 1. Cyan
  { color: '#e879f9', textColor: '#2e1065' }, // 2. Magenta
  { color: '#a3e635', textColor: '#1a2e05' }, // 3. Lime
  { color: '#fb923c', textColor: '#431407' }, // 4. Orange
  { color: '#818cf8', textColor: '#eef2ff' }, // 5. Indigo
];

const PAIR_BORDERS: ('solid' | 'dashed' | 'dotted')[] = ['solid', 'dashed', 'dotted'];

export function getDefensePairVisual(zeroBasedIndex: number): DefensePairVisual {
  const palette = PAIR_COLORS[zeroBasedIndex % PAIR_COLORS.length];
  const tier = Math.floor(zeroBasedIndex / PAIR_COLORS.length);
  return {
    index: zeroBasedIndex + 1,
    color: palette.color,
    borderStyle: PAIR_BORDERS[tier % PAIR_BORDERS.length],
    textColor: palette.textColor,
  };
}

export function buildDefensePairMaps(pairs: DefensePair[]): {
  boutPairMap: Map<string, DefensePairVisual>;
  cardPairMap: Map<string, DefensePairVisual>;
  pairedBoutIds: Set<string>;
} {
  const boutPairMap = new Map<string, DefensePairVisual>();
  const cardPairMap = new Map<string, DefensePairVisual>();
  const pairedBoutIds = new Set<string>();
  pairs.forEach((p, idx) => {
    const visual = getDefensePairVisual(idx);
    boutPairMap.set(p.boutId, visual);
    cardPairMap.set(p.cardId, visual);
    pairedBoutIds.add(p.boutId);
  });
  return { boutPairMap, cardPairMap, pairedBoutIds };
}

export function pruneDefensePairs(
  pairs: DefensePair[],
  undefendedBouts: BaiChuBout[],
  handCards: Card[]
): DefensePair[] {
  const boutSet = new Set(undefendedBouts.map((b) => b.id));
  const cardSet = new Set(handCards.map((c) => c.id));
  const filtered = pairs.filter((p) => boutSet.has(p.boutId) && cardSet.has(p.cardId));
  return filtered.length === pairs.length ? pairs : filtered;
}

export function toggleDefensePairForCard(
  currentPairs: DefensePair[],
  card: Card,
  activeTargetBoutId: string | null,
  undefendedBouts: BaiChuBout[],
  trumpSuit: Suit
): {
  nextPairs: DefensePair[];
  nextTargetBoutId: string | null;
  selected: boolean;
  error?: string;
} {
  const existing = currentPairs.find((p) => p.cardId === card.id);
  if (existing) {
    return {
      nextPairs: currentPairs.filter((p) => p.cardId !== card.id),
      nextTargetBoutId: existing.boutId,
      selected: false,
    };
  }

  const pairedBoutIds = new Set(currentPairs.map((p) => p.boutId));
  const targetBout =
    (activeTargetBoutId && !pairedBoutIds.has(activeTargetBoutId)
      ? undefendedBouts.find((b) => b.id === activeTargetBoutId)
      : undefined) ??
    undefendedBouts.find((b) => !pairedBoutIds.has(b.id));

  if (targetBout && canDefendBaiChu(targetBout.attack, card, trumpSuit)) {
    return {
      nextPairs: [...currentPairs, { boutId: targetBout.id, cardId: card.id }],
      nextTargetBoutId: null,
      selected: true,
    };
  }

  // Fallback: if this card uniquely beats a single other unpaired bout, auto-pair it!
  const otherMatches = undefendedBouts.filter(
    (b) => !pairedBoutIds.has(b.id) && canDefendBaiChu(b.attack, card, trumpSuit)
  );
  if (otherMatches.length === 1) {
    return {
      nextPairs: [...currentPairs, { boutId: otherMatches[0].id, cardId: card.id }],
      nextTargetBoutId: null,
      selected: true,
    };
  }
  if (otherMatches.length > 1) {
    return {
      nextPairs: currentPairs,
      nextTargetBoutId: activeTargetBoutId,
      selected: false,
      error: 'Hãy bấm chọn lá tấn công trên bàn trước rồi chọn lá này để đỡ!',
    };
  }
  return {
    nextPairs: currentPairs,
    nextTargetBoutId: activeTargetBoutId,
    selected: false,
    error: 'Lá bài này không đỡ được lá tấn công trên bàn!',
  };
}

export function pickBotBaiChuDefense(
  hand: Card[],
  undefendedAttack: Card,
  trumpSuit: Suit
): Card | null {
  const legal = hand.filter((c) => canDefendBaiChu(undefendedAttack, c, trumpSuit));
  if (legal.length === 0) return null;
  const sorted = sortBaiChu(legal, trumpSuit);
  // sortBaiChu already puts non-trumps ascending before trumps ascending!
  return sorted[0];
}

export function pickBotBaiChuDefensePairs(
  hand: Card[],
  undefendedBouts: BaiChuBout[],
  trumpSuit: Suit
): DefensePair[] {
  const sorted = sortBaiChu(hand, trumpSuit);
  const usedIds = new Set<string>();
  const pairs: DefensePair[] = [];

  for (const bout of undefendedBouts) {
    const candidate = sorted.find(
      (c) => !usedIds.has(c.id) && canDefendBaiChu(bout.attack, c, trumpSuit)
    );
    if (candidate) {
      usedIds.add(candidate.id);
      pairs.push({ boutId: bout.id, cardId: candidate.id });
    }
  }
  return pairs;
}

export function pickBotBaiChuPileOn(
  hand: Card[],
  bouts: BaiChuBout[],
  pileOnCards: { card: Card }[],
  trumpSuit: Suit,
  isDefenderMate: boolean
): Card | null {
  const tableRanks = getTableRankSet(bouts, pileOnCards);
  const legal = hand.filter((c) => tableRanks.has(c.rank));
  if (legal.length === 0) return null;
  const sorted = sortBaiChu(legal, trumpSuit);
  const nonTrumps = sorted.filter((c) => c.suit !== trumpSuit);
  if (nonTrumps.length > 0) return nonTrumps[0];
  // Defender's teammate can pass a low trump (<= 7) to help clean hand, otherwise keep trumps
  if (isDefenderMate) {
    const lowTrump = sorted.find((c) => baiChuRankPower(c.rank) <= 7);
    return lowTrump ?? null;
  }
  return null;
}

export function pickBotBaiChuPileOnWave(
  hand: Card[],
  bouts: BaiChuBout[],
  pileOnCards: { card: Card }[],
  trumpSuit: Suit,
  isDefenderMate: boolean
): Card[] {
  const tableRanks = getTableRankSet(bouts, pileOnCards);
  const legal = sortBaiChu(
    hand.filter((c) => tableRanks.has(c.rank)),
    trumpSuit
  );
  if (legal.length === 0) return [];
  const chosen = legal.filter((c) => c.suit !== trumpSuit);
  if (isDefenderMate) {
    for (const c of legal) {
      if (c.suit === trumpSuit && baiChuRankPower(c.rank) <= 7) {
        chosen.push(c);
      }
    }
  }
  return chosen;
}
