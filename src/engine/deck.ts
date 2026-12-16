import type { Card, GameMode, Rank, Suit } from '../types/card';

export const SUITS: Suit[] = ['spades', 'clubs', 'diamonds', 'hearts'];
export const RANKS: Rank[] = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];

export const SUIT_WEIGHT: Record<Suit, number> = {
  spades: 0,
  clubs: 1,
  diamonds: 2,
  hearts: 3,
};

export function createDeck(): Card[] {
  const deck: Card[] = [];
  for (const rank of RANKS) {
    for (const suit of SUITS) {
      deck.push({
        id: `${rank}-${suit}`,
        suit,
        rank,
      });
    }
  }
  return deck;
}

export function shuffleDeck(cards: Card[]): Card[] {
  const arr = [...cards];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function formatRank(rank: Rank): string {
  switch (rank) {
    case 11:
      return 'J';
    case 12:
      return 'Q';
    case 13:
      return 'K';
    case 14:
      return 'A';
    case 15:
      return '2';
    default:
      return String(rank);
  }
}

export function getSuitSymbol(suit: Suit): string {
  switch (suit) {
    case 'spades':
      return '♠';
    case 'clubs':
      return '♣';
    case 'diamonds':
      return '♦';
    case 'hearts':
      return '♥';
  }
}

export function isRedSuit(suit: Suit): boolean {
  return suit === 'hearts' || suit === 'diamonds';
}

export function isPowerCard(card: Card, mode: GameMode): boolean {
  if (mode === 'phom' || mode === 'baichu') {
    return card.rank === 14;
  }
  return card.rank === 15 || card.rank === 14;
}

/** In Phom, 2 is low (value 2) and Ace is 1; in TLMN/Sam, 3..K..A..2 */
export function phomRankOrder(rank: Rank): number {
  if (rank === 14) return 1;
  if (rank === 15) return 2;
  return rank;
}

export function tlmnCardWeight(card: Card): number {
  return card.rank * 4 + SUIT_WEIGHT[card.suit];
}

export function sortTlmn(cards: Card[]): Card[] {
  return [...cards].sort((a, b) => tlmnCardWeight(a) - tlmnCardWeight(b));
}

export function sortTlmnByGroup(cards: Card[]): Card[] {
  const counts = new Map<Rank, number>();
  for (const c of cards) {
    counts.set(c.rank, (counts.get(c.rank) ?? 0) + 1);
  }
  return [...cards].sort((a, b) => {
    const ca = counts.get(a.rank) ?? 1;
    const cb = counts.get(b.rank) ?? 1;
    if (ca !== cb) return cb - ca;
    return tlmnCardWeight(a) - tlmnCardWeight(b);
  });
}

export function sortSam(cards: Card[]): Card[] {
  return [...cards].sort((a, b) => {
    if (a.rank !== b.rank) return a.rank - b.rank;
    return SUIT_WEIGHT[a.suit] - SUIT_WEIGHT[b.suit];
  });
}

export function sortPhomBasic(cards: Card[]): Card[] {
  return [...cards].sort((a, b) => {
    const ra = phomRankOrder(a.rank);
    const rb = phomRankOrder(b.rank);
    if (ra !== rb) return ra - rb;
    return SUIT_WEIGHT[a.suit] - SUIT_WEIGHT[b.suit];
  });
}
