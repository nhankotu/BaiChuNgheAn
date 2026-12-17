import type { Card, Suit } from '../types/card';
import type { BaiChuBout } from '../types/multiplayer';
import {
  baiChuRankPower,
  canAttackBaiChu,
  canAttackBaiChuCards,
  canDefendBaiChu,
  getTableRankSet,
  getTeamId,
  getTeammateSeat,
  sortBaiChu,
  type DefensePair,
} from './baiChu';

export interface BaiChuBotContext {
  hand: Card[];
  trumpSuit: Suit;
  bouts: BaiChuBout[];
  pileOnCards: { card: Card }[];
  nocCount: number;
  discardedCards: Card[];
  isOneVsOne: boolean;
  isFourPlayerTeam: boolean;
  mySeatIndex: number;
  attackerSeatIndex: number | null;
  defenderSeatIndex: number | null;
  seatCardCounts: number[];
  finishOrder: number[];
}

export interface OptimalDefenseResult {
  canDefendAll: boolean;
  pairs: DefensePair[];
  totalCost: number;
  trumpsSpent: number;
  highTrumpsSpent: number;
}

function getOpponentSeats(ctx: BaiChuBotContext): number[] {
  if (ctx.isOneVsOne || !ctx.isFourPlayerTeam) {
    return [0, 1, 2, 3].filter(
      (idx) =>
        idx !== ctx.mySeatIndex &&
        !ctx.finishOrder.includes(idx) &&
        (ctx.seatCardCounts[idx] ?? 0) > 0
    );
  }
  const myTeam = getTeamId(ctx.mySeatIndex);
  return [0, 1, 2, 3].filter(
    (idx) => getTeamId(idx) !== myTeam && !ctx.finishOrder.includes(idx)
  );
}

function countHigherUnseenTrumps(
  card: Card,
  trumpSuit: Suit,
  hand: Card[],
  bouts: BaiChuBout[],
  pileOnCards: { card: Card }[],
  discardedCards: Card[]
): number {
  if (card.suit !== trumpSuit) return 99;
  const seenPowers = new Set<number>();
  for (const c of hand) {
    if (c.suit === trumpSuit) seenPowers.add(baiChuRankPower(c.rank));
  }
  for (const b of bouts) {
    if (b.attack.suit === trumpSuit) seenPowers.add(baiChuRankPower(b.attack.rank));
    if (b.defense && b.defense.suit === trumpSuit) seenPowers.add(baiChuRankPower(b.defense.rank));
  }
  for (const p of pileOnCards) {
    if (p.card.suit === trumpSuit) seenPowers.add(baiChuRankPower(p.card.rank));
  }
  for (const c of discardedCards) {
    if (c.suit === trumpSuit) seenPowers.add(baiChuRankPower(c.rank));
  }
  const myPow = baiChuRankPower(card.rank);
  let higherUnseen = 0;
  for (let p = myPow + 1; p <= 14; p++) {
    if (!seenPowers.has(p)) higherUnseen++;
  }
  return higherUnseen;
}

function scoreDefenseCardCost(
  card: Card,
  attackCard: Card,
  trumpSuit: Suit,
  tableRanks: Set<number>,
  nocCount: number,
  hand: Card[],
  bouts: BaiChuBout[],
  pileOnCards: { card: Card }[],
  discardedCards: Card[]
): number {
  const power = baiChuRankPower(card.rank); // 2..14
  const isTrump = card.suit === trumpSuit;
  const rankLocked = tableRanks.has(card.rank);
  let cost = power;

  if (isTrump) {
    const trumpBase = nocCount >= 8 ? 36 : nocCount > 0 ? 28 : 20;
    cost += trumpBase + (power >= 11 ? 14 : 0);
    // Boss trump (0 higher unseen trumps left in play) deserves extra protection while Nọc has cards
    if (
      nocCount > 0 &&
      countHigherUnseenTrumps(card, trumpSuit, hand, bouts, pileOnCards, discardedCards) === 0
    ) {
      cost += 12;
    }
    if (attackCard.suit !== trumpSuit && nocCount >= 6) {
      cost += 4;
    }
  } else if (power >= 13 && nocCount > 4) {
    cost += 4;
  }

  // Prefer cards whose rank already exists on the table so defender doesn't unlock new attack ranks
  if (rankLocked) {
    cost -= 6;
  }
  return cost;
}

/**
 * Finds the minimum-cost pairing of `hand` cards to `undefendedBouts` (exact backtracking for <= 6 bouts).
 */
export function findOptimalBaiChuDefensePairs(
  hand: Card[],
  undefendedBouts: BaiChuBout[],
  trumpSuit: Suit,
  tableRanks?: Set<number>,
  nocCount = 0,
  discardedCards: Card[] = []
): OptimalDefenseResult {
  if (undefendedBouts.length === 0) {
    return { canDefendAll: true, pairs: [], totalCost: 0, trumpsSpent: 0, highTrumpsSpent: 0 };
  }
  const ranks = tableRanks ?? getTableRankSet(undefendedBouts, []);
  const sortedHand = sortBaiChu(hand, trumpSuit);

  const summarize = (pairs: DefensePair[], totalCost: number): OptimalDefenseResult => {
    let trumpsSpent = 0;
    let highTrumpsSpent = 0;
    for (const p of pairs) {
      const card = sortedHand.find((c) => c.id === p.cardId);
      if (card?.suit === trumpSuit) {
        trumpsSpent++;
        if (baiChuRankPower(card.rank) >= 11) highTrumpsSpent++;
      }
    }
    return {
      canDefendAll: pairs.length === undefendedBouts.length,
      pairs,
      totalCost,
      trumpsSpent,
      highTrumpsSpent,
    };
  };

  if (undefendedBouts.length <= 6 && sortedHand.length > 0) {
    // Process most-constrained bouts first to prune quickly
    const candidatesByBout = undefendedBouts.map((bout, boutIdx) => ({
      bout,
      boutIdx,
      options: sortedHand
        .filter((c) => canDefendBaiChu(bout.attack, c, trumpSuit))
        .map((c) => ({
          card: c,
          cost: scoreDefenseCardCost(
            c,
            bout.attack,
            trumpSuit,
            ranks,
            nocCount,
            sortedHand,
            undefendedBouts,
            [],
            discardedCards
          ),
        }))
        .sort((a, b) => a.cost - b.cost),
    }));

    const ordered = [...candidatesByBout].sort((a, b) => a.options.length - b.options.length);
    const usedIds = new Set<string>();
    const chosen: (DefensePair | null)[] = new Array(undefendedBouts.length).fill(null);

    let bestMatched = -1;
    let bestCost = Number.POSITIVE_INFINITY;
    let bestChosen: (DefensePair | null)[] = [];

    const dfs = (step: number, matched: number, cost: number) => {
      const maxPossible = matched + (ordered.length - step);
      if (maxPossible < bestMatched) return;
      if (maxPossible === bestMatched && cost >= bestCost) return;

      if (step === ordered.length) {
        if (matched > bestMatched || (matched === bestMatched && cost < bestCost)) {
          bestMatched = matched;
          bestCost = cost;
          bestChosen = [...chosen];
        }
        return;
      }

      const item = ordered[step];
      for (const opt of item.options) {
        if (usedIds.has(opt.card.id)) continue;
        usedIds.add(opt.card.id);
        chosen[item.boutIdx] = { boutId: item.bout.id, cardId: opt.card.id };
        dfs(step + 1, matched + 1, cost + opt.cost);
        chosen[item.boutIdx] = null;
        usedIds.delete(opt.card.id);
      }

      // Skip branch (needed only if full defense isn't achievable)
      if (bestMatched < ordered.length) {
        dfs(step + 1, matched, cost);
      }
    };

    dfs(0, 0, 0);
    const compact = bestChosen.filter((p): p is DefensePair => p !== null);
    return summarize(compact, Number.isFinite(bestCost) ? bestCost : 0);
  }

  // Fallback greedy for > 6 simultaneous bouts
  const usedIds = new Set<string>();
  const pairs: DefensePair[] = [];
  let totalCost = 0;
  for (const bout of undefendedBouts) {
    let bestCard: Card | null = null;
    let bestC = Number.POSITIVE_INFINITY;
    for (const c of sortedHand) {
      if (usedIds.has(c.id) || !canDefendBaiChu(bout.attack, c, trumpSuit)) continue;
      const sc = scoreDefenseCardCost(
        c,
        bout.attack,
        trumpSuit,
        ranks,
        nocCount,
        sortedHand,
        undefendedBouts,
        [],
        discardedCards
      );
      if (sc < bestC) {
        bestC = sc;
        bestCard = c;
      }
    }
    if (bestCard) {
      usedIds.add(bestCard.id);
      pairs.push({ boutId: bout.id, cardId: bestCard.id });
      totalCost += bestC;
    }
  }
  return summarize(pairs, totalCost);
}

/**
 * Pillar 2: Smart holistic defense vs strategic early-game take.
 */
export function decideBotBaiChuDefense(
  ctx: BaiChuBotContext
): { action: 'defend'; pairs: DefensePair[] } | { action: 'take' } {
  const undefended = ctx.bouts.filter((b) => !b.defense);
  if (undefended.length === 0) return { action: 'defend', pairs: [] };

  const tableRanks = getTableRankSet(ctx.bouts, ctx.pileOnCards);
  const match = findOptimalBaiChuDefensePairs(
    ctx.hand,
    undefended,
    ctx.trumpSuit,
    tableRanks,
    ctx.nocCount,
    ctx.discardedCards
  );

  // If bot cannot defend ALL undefended bouts, only play partial cards when doing so empties hand while Nọc can refill
  if (!match.canDefendAll) {
    if (ctx.nocCount > 0 && match.pairs.length > 0 && match.pairs.length === ctx.hand.length) {
      return { action: 'defend', pairs: match.pairs };
    }
    return { action: 'take' };
  }

  // Strategic Early-Game Take: preserve trumps in early game against cheap non-trump probes
  const totalTableCards = ctx.bouts.length + ctx.pileOnCards.length;
  const nonTrumpAttackExists = undefended.some((b) => b.attack.suit !== ctx.trumpSuit);
  if (ctx.nocCount >= 8 && ctx.hand.length <= 9 && totalTableCards <= 4) {
    if (
      match.trumpsSpent >= 2 ||
      (match.highTrumpsSpent >= 1 && nonTrumpAttackExists && match.totalCost >= 62)
    ) {
      return { action: 'take' };
    }
  }

  return { action: 'defend', pairs: match.pairs };
}

/**
 * Pillar 1 & 3: Phase-aware attack opening and follow-up pressure.
 */
export function decideBotBaiChuAttackWave(ctx: BaiChuBotContext, maxCount: number): Card[] {
  const defCards =
    ctx.defenderSeatIndex !== null ? ctx.seatCardCounts[ctx.defenderSeatIndex] ?? 0 : 0;
  const limit = Math.min(maxCount, defCards);
  if (limit <= 0 || ctx.hand.length === 0) return [];

  const sorted = sortBaiChu(ctx.hand, ctx.trumpSuit);
  const nonTrumps = sorted.filter((c) => c.suit !== ctx.trumpSuit);
  const defSpentTrump = ctx.bouts.some((b) => b.defense?.suit === ctx.trumpSuit);

  // Opening wave
  if (ctx.bouts.length === 0) {
    // Endgame winning shot if entire hand shares one rank and fits limit
    if (ctx.nocCount === 0 && sorted.length <= limit) {
      const firstRank = sorted[0].rank;
      if (sorted.every((c) => c.rank === firstRank)) {
        return sorted;
      }
    }

    // Endgame vs low-card defender: pressure with pair or stronger non-trump so defender doesn't easily counter-attack
    if (ctx.nocCount === 0 && defCards <= 2 && nonTrumps.length > 0) {
      const rankGroups = new Map<number, Card[]>();
      for (const c of nonTrumps) {
        const list = rankGroups.get(c.rank) ?? [];
        list.push(c);
        rankGroups.set(c.rank, list);
      }
      if (limit >= 2) {
        for (const group of rankGroups.values()) {
          if (group.length >= 2) {
            return group.slice(0, Math.min(limit, 2));
          }
        }
      }
      const pressureSingle = nonTrumps.find((c) => baiChuRankPower(c.rank) >= 9);
      return [pressureSingle ?? nonTrumps[nonTrumps.length - 1]];
    }

    // Standard opening lead: lowest non-trump pair (<= 9) or lowest non-trump single
    const lead = nonTrumps[0] ?? sorted[0];
    if (!lead) return [];
    if (lead.suit !== ctx.trumpSuit && limit >= 2) {
      const sameNonTrump = nonTrumps.filter((c) => c.rank === lead.rank);
      if (sameNonTrump.length >= 2 && baiChuRankPower(lead.rank) <= 9) {
        return sameNonTrump.slice(0, Math.min(limit, 2));
      }
    }
    return [lead];
  }

  // Follow-up wave
  const legal = sortBaiChu(
    ctx.hand.filter((c) => canAttackBaiChu(c, ctx.bouts, ctx.pileOnCards)),
    ctx.trumpSuit
  );
  if (legal.length === 0) return [];

  // Instant win shot when Nọc is empty and all remaining cards in hand match table ranks
  if (
    ctx.nocCount === 0 &&
    legal.length === ctx.hand.length &&
    legal.length <= limit &&
    canAttackBaiChuCards(legal, ctx.bouts, ctx.pileOnCards, limit).valid
  ) {
    return legal;
  }

  const boutCap = defSpentTrump || ctx.nocCount === 0 || defCards <= 3 ? 8 : 6;
  if (ctx.bouts.length >= boutCap) return [];

  const isEndgameOrLowDef = ctx.nocCount === 0 || defCards <= 3 || ctx.hand.length <= 4;
  if (isEndgameOrLowDef) {
    const pushCards = legal.filter(
      (c) => c.suit !== ctx.trumpSuit || baiChuRankPower(c.rank) <= 12
    );
    return pushCards.slice(0, Math.min(limit, 3));
  }

  // Mid/early follow-up: prefer dumping matching non-trumps <= 10 (up to Q if overloaded or Nọc <= 6)
  const nonTrumpCap = ctx.nocCount <= 6 || ctx.hand.length > 6 ? 12 : 10;
  const matchingNonTrump = legal.filter(
    (c) => c.suit !== ctx.trumpSuit && baiChuRankPower(c.rank) <= nonTrumpCap
  );
  if (matchingNonTrump.length > 0) {
    return matchingNonTrump.slice(0, Math.min(limit, 2));
  }

  // Allow low trump (<= 7) follow-up only in transition/overloaded hand
  if (ctx.nocCount <= 4 || ctx.hand.length >= 6) {
    const lowTrump = legal.find(
      (c) => c.suit === ctx.trumpSuit && baiChuRankPower(c.rank) <= 7
    );
    if (lowTrump) return [lowTrump];
  }

  return [];
}

/**
 * Pillar 4: When to ask teammate to take an ally-feed attack (`can-ask`).
 */
export function decideBotBaiChuAllyAsk(ctx: BaiChuBotContext): boolean {
  const defCards =
    ctx.defenderSeatIndex !== null ? ctx.seatCardCounts[ctx.defenderSeatIndex] ?? 0 : 0;
  if (defCards <= 0) return false;

  const ranks = getTableRankSet(ctx.bouts, ctx.pileOnCards);
  const matching = sortBaiChu(
    ctx.hand.filter((c) => ranks.has(c.rank)),
    ctx.trumpSuit
  );
  if (matching.length === 0) return false;

  // Never reopen opponent attack if Nọc is empty and an opponent can finish next turn
  if (ctx.nocCount === 0) {
    const oppMinCards = Math.min(...getOpponentSeats(ctx).map((i) => ctx.seatCardCounts[i] ?? 99));
    if (oppMinCards <= 2 && ctx.hand.length > matching.length) {
      return false;
    }
    if (ctx.hand.length <= 2) return true;
    const goodMatch = matching.some(
      (c) => c.suit !== ctx.trumpSuit && baiChuRankPower(c.rank) <= 11
    );
    return defCards >= 3 && goodMatch;
  }

  // Early/mid game: selectively ask to shed ugly low cards (<= 6) when teammate is healthy (>= 5 cards)
  const hasUglyTrash = matching.some(
    (c) => c.suit !== ctx.trumpSuit && baiChuRankPower(c.rank) <= 6
  );
  return ctx.nocCount >= 6 && defCards >= 5 && ctx.bouts.length <= 3 && ctx.hand.length >= 5 && hasUglyTrash;
}

/**
 * Pillar 5: When defender bot should accept or decline teammate's ally-feed request (`asking`).
 */
export function decideBotBaiChuAllyRespond(
  ctx: BaiChuBotContext,
  allySeatIndex: number
): boolean {
  const allyCards = ctx.seatCardCounts[allySeatIndex] ?? 9;

  // Help teammate finish #1 when Nọc is empty
  if (ctx.nocCount === 0 && allyCards <= 2 && ctx.hand.length >= 1) {
    return true;
  }

  // Guard against handing opponents an easy win at Nọc = 0
  if (ctx.nocCount === 0) {
    const oppMinCards = Math.min(...getOpponentSeats(ctx).map((i) => ctx.seatCardCounts[i] ?? 99));
    if (oppMinCards <= 2) return false;
  }

  const myTrumps = ctx.hand.filter((c) => c.suit === ctx.trumpSuit).length;
  const highNonTrumps = ctx.hand.filter(
    (c) => c.suit !== ctx.trumpSuit && baiChuRankPower(c.rank) >= 11
  ).length;

  return (
    ctx.hand.length >= 3 &&
    ctx.bouts.length <= 4 &&
    (myTrumps >= 2 || (myTrumps >= 1 && highNonTrumps >= 2))
  );
}

/**
 * Cards bot plays after teammate approves ally-feed (`approved`).
 */
export function decideBotBaiChuAllyAttack(ctx: BaiChuBotContext, maxCount: number): Card[] {
  const defCards =
    ctx.defenderSeatIndex !== null ? ctx.seatCardCounts[ctx.defenderSeatIndex] ?? 0 : 0;
  const limit = Math.min(maxCount, defCards);
  if (limit <= 0) return [];

  const ranks = getTableRankSet(ctx.bouts, ctx.pileOnCards);
  const matching = sortBaiChu(
    ctx.hand.filter((c) => ranks.has(c.rank)),
    ctx.trumpSuit
  );
  if (matching.length === 0) return [];

  if (ctx.nocCount === 0 && matching.length === ctx.hand.length && matching.length <= limit) {
    return matching;
  }

  const safeNonTrump = matching.filter(
    (c) => c.suit !== ctx.trumpSuit && baiChuRankPower(c.rank) <= 10
  );
  if (safeNonTrump.length > 0) {
    return safeNonTrump.slice(0, ctx.hand.length >= 6 && limit >= 2 ? 2 : 1);
  }

  if (ctx.nocCount === 0 && ctx.hand.length <= 2) {
    return [matching[0]];
  }
  return [];
}

/**
 * Pillar 6: Strategic pile-on (`taking`) depending on teammate vs opponent & Nọc state.
 */
export function decideBotBaiChuPileOnWave(ctx: BaiChuBotContext): Card[] {
  if (ctx.defenderSeatIndex === null) return [];
  const tableRanks = getTableRankSet(ctx.bouts, ctx.pileOnCards);
  const legal = sortBaiChu(
    ctx.hand.filter((c) => tableRanks.has(c.rank)),
    ctx.trumpSuit
  );
  if (legal.length === 0) return [];

  // Instant win shot at Nọc = 0
  if (ctx.nocCount === 0 && legal.length === ctx.hand.length) {
    return legal;
  }

  const isDefenderMate =
    ctx.isFourPlayerTeam && getTeammateSeat(ctx.defenderSeatIndex) === ctx.mySeatIndex;

  if (!isDefenderMate) {
    // Piling onto an opponent: shed non-trumps greedily
    if (ctx.nocCount === 0) {
      const chosen = legal.filter((c) => c.suit !== ctx.trumpSuit);
      if (ctx.hand.length <= 4) {
        for (const c of legal) {
          if (c.suit === ctx.trumpSuit && baiChuRankPower(c.rank) <= 8) chosen.push(c);
        }
      }
      return chosen;
    }
    const maxNonTrump = ctx.nocCount >= 8 && ctx.hand.length <= 7 ? 11 : 14;
    return legal.filter(
      (c) => c.suit !== ctx.trumpSuit && baiChuRankPower(c.rank) <= maxNonTrump
    );
  }

  // Piling onto our own teammate: do NOT drown teammate in early/mid game!
  if (ctx.nocCount === 0) {
    if (ctx.hand.length <= 4 || ctx.hand.length > 8) {
      return legal.filter(
        (c) => c.suit !== ctx.trumpSuit && baiChuRankPower(c.rank) <= 9
      );
    }
    return [];
  }

  const out: Card[] = [];
  if (ctx.hand.length > 8) {
    for (const c of legal) {
      if (c.suit !== ctx.trumpSuit && baiChuRankPower(c.rank) <= 7) out.push(c);
    }
  }
  const trumpCount = ctx.hand.filter((c) => c.suit === ctx.trumpSuit).length;
  if (trumpCount >= 3) {
    const lowTrump = legal.find(
      (c) => c.suit === ctx.trumpSuit && baiChuRankPower(c.rank) <= 7
    );
    if (lowTrump) out.push(lowTrump);
  }
  return out;
}

/**
 * Lead decision on Game 2+: cede to teammate when holding heavy trumps / no cheap lead, or target stronger opponent.
 */
export function decideBotBaiChuLeadAction(
  hand: Card[],
  trumpSuit: Suit,
  canCedeToTeammate: boolean,
  leftOppPoints: number,
  rightOppPoints: number
): { action: 'cede' } | { action: 'direction'; direction: 1 | -1 } {
  if (canCedeToTeammate) {
    const trumps = hand.filter((c) => c.suit === trumpSuit).length;
    const hasLowLead = hand.some(
      (c) => c.suit !== trumpSuit && baiChuRankPower(c.rank) <= 8
    );
    if (trumps >= 4 || !hasLowLead) {
      return { action: 'cede' };
    }
  }
  if (leftOppPoints > rightOppPoints) return { action: 'direction', direction: -1 };
  if (rightOppPoints > leftOppPoints) return { action: 'direction', direction: 1 };
  return { action: 'direction', direction: Math.random() < 0.5 ? 1 : -1 };
}
