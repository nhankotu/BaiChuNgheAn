export type Suit = 'spades' | 'clubs' | 'diamonds' | 'hearts';

// 3..10, 11=J, 12=Q, 13=K, 14=A, 15=2
export type Rank = 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15;

export interface Card {
  id: string;
  suit: Suit;
  rank: Rank;
}

export type GameMode = 'tlmn' | 'sam' | 'phom' | 'baichu';

export type TableTheme = 'emerald' | 'crimson' | 'sapphire';

export type SeatId = 'bottom' | 'left' | 'top' | 'right';

export interface SeatState {
  id: SeatId;
  name: string;
  initials: string;
  accent: string;
  cards: Card[];
  passed: boolean;
  declaredSam: boolean;
  melds: Card[][];
  discards: Card[];
  eatenIds: string[];
  isSpeaking: boolean;
  score: number;
}

export interface FxBurst {
  id: number;
  type: 'slam' | 'sam' | 'phom' | 'baichu' | 'win';
  title: string;
  subtitle?: string;
}
