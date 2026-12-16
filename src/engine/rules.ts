import type { Card, Rank, Suit } from '../types/card';
import { phomRankOrder, sortSam, sortTlmn, SUIT_WEIGHT, tlmnCardWeight } from './deck';

export type ComboType =
  | 'single'
  | 'pair'
  | 'triple'
  | 'straight'
  | 'quad'
  | 'doubleSeq3'
  | 'doubleSeq4';

export interface ComboEvaluation {
  type: ComboType;
  label: string;
  strength: number;
  count: number;
  isPower: boolean;
}

/* ============================================================================
 * TIEN LEN MIEN NAM (TLMN)
 * ========================================================================== */

export function evaluateTlmnCombo(raw: Card[]): ComboEvaluation | null {
  if (raw.length === 0) return null;
  const cards = sortTlmn(raw);
  const n = cards.length;

  if (n === 1) {
    const c = cards[0];
    return {
      type: 'single',
      label: c.rank === 15 ? 'Heo' : 'Lá lẻ',
      strength: tlmnCardWeight(c),
      count: 1,
      isPower: c.rank === 15,
    };
  }

  if (n === 2 && cards[0].rank === cards[1].rank) {
    const isHeo = cards[0].rank === 15;
    return {
      type: 'pair',
      label: isHeo ? 'Đôi Heo' : 'Đôi',
      strength: tlmnCardWeight(cards[1]),
      count: 2,
      isPower: isHeo,
    };
  }

  if (n === 3 && cards.every((c) => c.rank === cards[0].rank)) {
    return {
      type: 'triple',
      label: cards[0].rank === 15 ? 'Sám Cô Heo' : 'Sám cô',
      strength: tlmnCardWeight(cards[2]),
      count: 3,
      isPower: cards[0].rank === 15,
    };
  }

  if (n === 4 && cards.every((c) => c.rank === cards[0].rank)) {
    return {
      type: 'quad',
      label: 'Tứ Quý!',
      strength: tlmnCardWeight(cards[3]),
      count: 4,
      isPower: true,
    };
  }

  // Double sequences (3 đôi thông = 6 cards, 4 đôi thông = 8 cards, no 2s)
  if ((n === 6 || n === 8) && cards.every((c) => c.rank < 15)) {
    let isDoubleSeq = true;
    for (let i = 0; i < n; i += 2) {
      if (cards[i].rank !== cards[i + 1].rank) {
        isDoubleSeq = false;
        break;
      }
      if (i >= 2 && cards[i].rank !== cards[i - 2].rank + 1) {
        isDoubleSeq = false;
        break;
      }
    }
    if (isDoubleSeq) {
      const pairs = n / 2;
      return {
        type: pairs === 3 ? 'doubleSeq3' : 'doubleSeq4',
        label: `${pairs} Đôi Thông!`,
        strength: tlmnCardWeight(cards[n - 1]),
        count: n,
        isPower: true,
      };
    }
  }

  // Straight (3+ consecutive ranks, no 2 allowed in TLMN)
  if (n >= 3 && cards.every((c) => c.rank < 15)) {
    let isStraight = true;
    for (let i = 1; i < n; i++) {
      if (cards[i].rank !== cards[i - 1].rank + 1) {
        isStraight = false;
        break;
      }
    }
    if (isStraight) {
      return {
        type: 'straight',
        label: `Sảnh ${n} lá`,
        strength: tlmnCardWeight(cards[n - 1]),
        count: n,
        isPower: n >= 6,
      };
    }
  }

  return null;
}

export function canBeatTlmn(
  playCards: Card[],
  prevCards: Card[] | null
): { valid: boolean; combo: ComboEvaluation | null; isChop: boolean } {
  const play = evaluateTlmnCombo(playCards);
  if (!play) return { valid: false, combo: null, isChop: false };

  if (!prevCards || prevCards.length === 0) {
    return { valid: true, combo: play, isChop: false };
  }

  const prev = evaluateTlmnCombo(prevCards);
  if (!prev) return { valid: true, combo: play, isChop: false };

  // Special chops (Chặt Heo / Chặt Hàng)
  const prevSingle2 = prev.type === 'single' && prevCards[0].rank === 15;
  const prevPair2 = prev.type === 'pair' && prevCards[0].rank === 15;

  if (play.type === 'doubleSeq3') {
    if (prevSingle2) return { valid: true, combo: play, isChop: true };
    if (prev.type === 'doubleSeq3' && play.strength > prev.strength) {
      return { valid: true, combo: play, isChop: true };
    }
  }

  if (play.type === 'quad') {
    if (prevSingle2 || prevPair2 || prev.type === 'doubleSeq3') {
      return { valid: true, combo: play, isChop: true };
    }
    if (prev.type === 'quad' && play.strength > prev.strength) {
      return { valid: true, combo: play, isChop: true };
    }
  }

  if (play.type === 'doubleSeq4') {
    if (prevSingle2 || prevPair2 || prev.type === 'doubleSeq3' || prev.type === 'quad') {
      return { valid: true, combo: play, isChop: true };
    }
    if (prev.type === 'doubleSeq4' && play.strength > prev.strength) {
      return { valid: true, combo: play, isChop: true };
    }
  }

  // Normal matching combo
  if (play.type === prev.type && play.count === prev.count && play.strength > prev.strength) {
    return { valid: true, combo: play, isChop: false };
  }

  return { valid: false, combo: play, isChop: false };
}

/* ============================================================================
 * SAM LOC (Suit-agnostic; A-2-3 & Q-K-A allowed; Quad chops single 2)
 * ========================================================================== */

function samRankWeight(rank: Rank): number {
  return rank;
}

export function evaluateSamCombo(raw: Card[]): ComboEvaluation | null {
  if (raw.length === 0) return null;
  const cards = sortSam(raw);
  const n = cards.length;

  if (n === 1) {
    return {
      type: 'single',
      label: cards[0].rank === 15 ? 'Heo' : 'Lá lẻ',
      strength: samRankWeight(cards[0].rank),
      count: 1,
      isPower: cards[0].rank === 15,
    };
  }

  if (n === 2 && cards[0].rank === cards[1].rank) {
    return {
      type: 'pair',
      label: cards[0].rank === 15 ? 'Đôi Heo' : 'Đôi',
      strength: samRankWeight(cards[0].rank),
      count: 2,
      isPower: cards[0].rank === 15,
    };
  }

  if (n === 3 && cards.every((c) => c.rank === cards[0].rank)) {
    return {
      type: 'triple',
      label: 'Sám cô',
      strength: samRankWeight(cards[0].rank),
      count: 3,
      isPower: cards[0].rank >= 14,
    };
  }

  if (n === 4 && cards.every((c) => c.rank === cards[0].rank)) {
    return {
      type: 'quad',
      label: 'Tứ Quý!',
      strength: samRankWeight(cards[0].rank),
      count: 4,
      isPower: true,
    };
  }

  // Straight in Sam: A-2-3.. or 3-4-5..Q-K-A (cannot wrap around like K-A-2)
  if (n >= 3) {
    // Normal ascending (3..A)
    const no2 = cards.every((c) => c.rank <= 14);
    if (no2) {
      let ok = true;
      for (let i = 1; i < n; i++) {
        if (cards[i].rank !== cards[i - 1].rank + 1) {
          ok = false;
          break;
        }
      }
      if (ok) {
        return {
          type: 'straight',
          label: `Sảnh ${n} lá`,
          strength: cards[n - 1].rank,
          count: n,
          isPower: n >= 5,
        };
      }
    }

    // Low Ace/2 straight (A=1, 2=2, 3..n)
    const lowVals = cards
      .map((c) => (c.rank === 14 ? 1 : c.rank === 15 ? 2 : c.rank))
      .sort((a, b) => a - b);
    let lowOk = true;
    for (let i = 1; i < n; i++) {
      if (lowVals[i] !== lowVals[i - 1] + 1) {
        lowOk = false;
        break;
      }
    }
    if (lowOk && lowVals[n - 1] <= 13) {
      return {
        type: 'straight',
        label: `Sảnh ${n} lá`,
        strength: lowVals[n - 1],
        count: n,
        isPower: n >= 5,
      };
    }
  }

  return null;
}

export function canBeatSam(
  playCards: Card[],
  prevCards: Card[] | null
): { valid: boolean; combo: ComboEvaluation | null; isChop: boolean } {
  const play = evaluateSamCombo(playCards);
  if (!play) return { valid: false, combo: null, isChop: false };

  if (!prevCards || prevCards.length === 0) {
    return { valid: true, combo: play, isChop: false };
  }

  const prev = evaluateSamCombo(prevCards);
  if (!prev) return { valid: true, combo: play, isChop: false };

  const prevSingle2 = prev.type === 'single' && prevCards[0].rank === 15;
  if (play.type === 'quad' && prevSingle2) {
    return { valid: true, combo: play, isChop: true };
  }

  if (play.type === prev.type && play.count === prev.count && play.strength > prev.strength) {
    return { valid: true, combo: play, isChop: false };
  }

  return { valid: false, combo: play, isChop: false };
}

/* ============================================================================
 * BOT MOVE PICKERS (TLMN & SAM)
 * ========================================================================== */

function findAllValidPlays(
  hand: Card[],
  prevCards: Card[] | null,
  mode: 'tlmn' | 'sam'
): Card[][] {
  const sorted = mode === 'tlmn' ? sortTlmn(hand) : sortSam(hand);
  const canBeat = mode === 'tlmn' ? canBeatTlmn : canBeatSam;
  const candidates: Card[][] = [];

  // Singles
  for (const c of sorted) {
    if (canBeat([c], prevCards).valid) candidates.push([c]);
  }

  // Group by rank for pairs / triples / quads
  const byRank = new Map<Rank, Card[]>();
  for (const c of sorted) {
    const list = byRank.get(c.rank) ?? [];
    list.push(c);
    byRank.set(c.rank, list);
  }
  for (const group of byRank.values()) {
    if (group.length >= 2 && canBeat(group.slice(0, 2), prevCards).valid) {
      candidates.push(group.slice(0, 2));
    }
    if (group.length >= 3 && canBeat(group.slice(0, 3), prevCards).valid) {
      candidates.push(group.slice(0, 3));
    }
    if (group.length === 4 && canBeat(group, prevCards).valid) {
      candidates.push(group);
    }
  }

  // Straights (3 to 7)
  const uniqueByRank: Card[] = [];
  for (const r of [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14] as Rank[]) {
    const g = byRank.get(r);
    if (g && g.length > 0) uniqueByRank.push(g[0]);
  }
  for (let len = 3; len <= Math.min(7, uniqueByRank.length); len++) {
    for (let i = 0; i <= uniqueByRank.length - len; i++) {
      const slice = uniqueByRank.slice(i, i + len);
      if (canBeat(slice, prevCards).valid) {
        candidates.push(slice);
      }
    }
  }

  return candidates;
}

export function pickBotMove(
  hand: Card[],
  prevCards: Card[] | null,
  mode: 'tlmn' | 'sam'
): Card[] | null {
  const plays = findAllValidPlays(hand, prevCards, mode);
  if (plays.length === 0) return null;

  // On a fresh lead, prefer clearing longer straights or pairs first, saving 2s
  if (!prevCards || prevCards.length === 0) {
    const nonTwos = plays.filter((p) => !p.some((c) => c.rank === 15));
    const pool = nonTwos.length > 0 ? nonTwos : plays;
    pool.sort((a, b) => {
      if (b.length !== a.length) return b.length - a.length;
      return a[0].rank - b[0].rank;
    });
    return pool[0];
  }

  // When beating, pick weakest valid beat (preferring non-quad unless beating a 2)
  const evalFn = mode === 'tlmn' ? evaluateTlmnCombo : evaluateSamCombo;
  plays.sort((a, b) => {
    const ea = evalFn(a)!;
    const eb = evalFn(b)!;
    return ea.strength - eb.strength;
  });
  return plays[0];
}

/* ============================================================================
 * PHOM (TA LA) — Meld detection, Eat check, Deadwood score
 * ========================================================================== */

export function calcPhomPoints(cards: Card[]): number {
  return cards.reduce((sum, c) => sum + phomRankOrder(c.rank), 0);
}

export function detectPhomSets(hand: Card[]): {
  melds: Card[][];
  deadwood: Card[];
  meldCardIds: Set<string>;
} {
  const candidates: Card[][] = [];

  // Same-rank sets (3 or 4 cards)
  const byRank = new Map<number, Card[]>();
  for (const c of hand) {
    const r = phomRankOrder(c.rank);
    const arr = byRank.get(r) ?? [];
    arr.push(c);
    byRank.set(r, arr);
  }
  for (const arr of byRank.values()) {
    if (arr.length >= 3) {
      candidates.push([...arr].sort((a, b) => SUIT_WEIGHT[a.suit] - SUIT_WEIGHT[b.suit]));
    }
    if (arr.length === 4) {
      for (let skip = 0; skip < 4; skip++) {
        candidates.push(arr.filter((_, idx) => idx !== skip));
      }
    }
  }

  // Same-suit consecutive runs (3+ cards; Ace=1..K=13)
  const bySuit = new Map<Suit, Card[]>();
  for (const c of hand) {
    const arr = bySuit.get(c.suit) ?? [];
    arr.push(c);
    bySuit.set(c.suit, arr);
  }
  for (const arr of bySuit.values()) {
    const sorted = [...arr].sort((a, b) => phomRankOrder(a.rank) - phomRankOrder(b.rank));
    for (let i = 0; i < sorted.length; i++) {
      const run: Card[] = [sorted[i]];
      for (let j = i + 1; j < sorted.length; j++) {
        const prevVal = phomRankOrder(run[run.length - 1].rank);
        const curVal = phomRankOrder(sorted[j].rank);
        if (curVal === prevVal + 1) {
          run.push(sorted[j]);
          if (run.length >= 3) {
            candidates.push([...run]);
          }
        } else {
          break;
        }
      }
    }
  }

  // Backtracking search to maximize total melded points (minimize deadwood)
  let bestMelds: Card[][] = [];
  let bestScore = -1;

  function dfs(idx: number, used: Set<string>, chosen: Card[][], currentScore: number) {
    if (currentScore > bestScore) {
      bestScore = currentScore;
      bestMelds = [...chosen];
    }
    for (let i = idx; i < candidates.length; i++) {
      const cand = candidates[i];
      if (cand.some((c) => used.has(c.id))) continue;
      for (const c of cand) used.add(c.id);
      chosen.push(cand);
      dfs(i + 1, used, chosen, currentScore + calcPhomPoints(cand));
      chosen.pop();
      for (const c of cand) used.delete(c.id);
    }
  }

  dfs(0, new Set<string>(), [], 0);

  const meldCardIds = new Set<string>();
  for (const meld of bestMelds) {
    for (const c of meld) meldCardIds.add(c.id);
  }
  const deadwood = hand.filter((c) => !meldCardIds.has(c.id));

  return { melds: bestMelds, deadwood, meldCardIds };
}

export function canEatPhomCard(hand: Card[], candidate: Card): boolean {
  const combined = [...hand, candidate];
  const { melds } = detectPhomSets(combined);
  return melds.some((m) => m.some((c) => c.id === candidate.id));
}

export function pickBotPhomDiscard(hand: Card[], eatenIds: string[] = []): Card {
  const { deadwood } = detectPhomSets(hand);
  const pool = deadwood.filter((c) => !eatenIds.includes(c.id));
  const candidates = pool.length > 0 ? pool : hand;
  // Discard highest deadwood card that has fewest near-neighbors
  const sorted = [...candidates].sort((a, b) => phomRankOrder(b.rank) - phomRankOrder(a.rank));
  return sorted[0];
}
