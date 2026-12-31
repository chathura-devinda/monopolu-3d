export const SUITS = [
  { id: 'S', name: 'Spades', symbol: '♠', color: '#18181b' },
  { id: 'H', name: 'Hearts', symbol: '♥', color: '#c82828' },
  { id: 'D', name: 'Diamonds', symbol: '♦', color: '#c82828' },
  { id: 'C', name: 'Clubs', symbol: '♣', color: '#18181b' }
];

export const RANKS = [
  { id: '7', label: '7', value: 7 },
  { id: '8', label: '8', value: 8 },
  { id: '9', label: '9', value: 9 },
  { id: '10', label: '10', value: 10 },
  { id: 'J', label: 'J', value: 11 },
  { id: 'Q', label: 'Q', value: 12 },
  { id: 'K', label: 'K', value: 13 },
  { id: 'A', label: 'A', value: 14 }
];

export const OMI_TARGET_TOKENS = 10;

export function getSuitMeta(suitId) {
  return SUITS.find((s) => s.id === suitId) || SUITS[0];
}

export function getRankValue(rankId) {
  return RANKS.find((r) => r.id === rankId)?.value || 0;
}

export function createOmiDeck() {
  const deck = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      deck.push({
        id: `${rank.id}_${suit.id}`,
        suit: suit.id,
        rank: rank.id,
        symbol: suit.symbol,
        color: suit.color,
        value: rank.value
      });
    }
  }
  return deck;
}

function shuffle(list) {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function sortHand(hand) {
  const suitOrder = { S: 0, H: 1, C: 2, D: 3 };
  return [...hand].sort((a, b) => {
    if (suitOrder[a.suit] !== suitOrder[b.suit]) {
      return suitOrder[a.suit] - suitOrder[b.suit];
    }
    return b.value - a.value;
  });
}

function dealNewRound(players, dealerIndex, roundNumber, bonusPot = 0) {
  const deck = shuffle(createOmiDeck());
  const fullHands = [[], [], [], []];
  for (let i = 0; i < 4; i++) {
    fullHands[i] = deck.slice(i * 8, i * 8 + 8);
  }
  const callerIndex = (dealerIndex + 1) % 4;
  return {
    roundNumber,
    dealerIndex,
    callerIndex,
    trumpSuit: null,
    bonusPot,
    fullHands,
    hands: fullHands.map((h) => sortHand(h.slice(0, 4))), // First 4 cards shown for trump call
    trick: [], // [{ seat, card }]
    trickNumber: 1,
    trickLeader: callerIndex,
    turnIndex: callerIndex,
    tricksWon: [0, 0], // [Team A (0 & 2), Team B (1 & 3)]
    lastTrickWinner: null,
    lastTrickCards: null,
    roundSummary: null,
    phase: 'trump' // 'trump' | 'play' | 'trick_end' | 'round_end' | 'gameover'
  };
}

export function createInitialOmiState(playerConfigs = null) {
  const defaultPlayers = [
    { id: 's0', seat: 0, team: 0, name: 'You', isAI: false, color: '#1d6b4a' },
    { id: 's1', seat: 1, team: 1, name: 'Kasun', isAI: true, color: '#c82828' },
    { id: 's2', seat: 2, team: 0, name: 'Nimali (Partner)', isAI: true, color: '#1d5fa7' },
    { id: 's3', seat: 3, team: 1, name: 'Ruwan', isAI: true, color: '#d97706' }
  ];

  const players = (playerConfigs && playerConfigs.length === 4 ? playerConfigs : defaultPlayers).map((p, i) => ({
    ...p,
    seat: i,
    team: i % 2
  }));

  const round = dealNewRound(players, 3, 1, 0);

  return {
    game: 'omi',
    players,
    scores: [0, 0], // Team A, Team B tokens (first to 10 wins)
    targetTokens: OMI_TARGET_TOKENS,
    winnerTeam: null,
    log: [
      { id: `l_${Date.now()}`, text: `Round 1 started. ${players[round.callerIndex].name} calls Trump.` }
    ],
    ...round
  };
}

export function selectOmiTrump(prevState, seatIndex, suitId) {
  if (prevState.phase !== 'trump' || prevState.callerIndex !== seatIndex) return prevState;
  if (!SUITS.some((s) => s.id === suitId)) return prevState;

  const caller = prevState.players[seatIndex];
  const suitMeta = getSuitMeta(suitId);

  return {
    ...prevState,
    trumpSuit: suitId,
    hands: prevState.fullHands.map((h) => sortHand(h)),
    phase: 'play',
    turnIndex: prevState.callerIndex,
    trickLeader: prevState.callerIndex,
    log: [
      {
        id: `l_${Date.now()}`,
        text: `${caller.name} called ${suitMeta.symbol} ${suitMeta.name} as Trump! All 8 cards dealt.`
      },
      ...prevState.log
    ].slice(0, 30)
  };
}

export function getLegalOmiCards(state, seatIndex) {
  const hand = state.hands[seatIndex] || [];
  if (state.phase !== 'play' || state.turnIndex !== seatIndex) return [];
  if (state.trick.length === 0) return hand;

  const leadSuit = state.trick[0].card.suit;
  const matching = hand.filter((c) => c.suit === leadSuit);
  return matching.length > 0 ? matching : hand;
}

export function getTrickWinnerSeat(trick, trumpSuit) {
  if (!trick || trick.length === 0) return null;
  const leadSuit = trick[0].card.suit;
  let best = trick[0];

  for (let i = 1; i < trick.length; i++) {
    const cur = trick[i];
    const bestIsTrump = best.card.suit === trumpSuit;
    const curIsTrump = cur.card.suit === trumpSuit;

    if (curIsTrump && !bestIsTrump) {
      best = cur;
    } else if (curIsTrump && bestIsTrump && cur.card.value > best.card.value) {
      best = cur;
    } else if (!curIsTrump && !bestIsTrump && cur.card.suit === leadSuit && cur.card.value > best.card.value) {
      best = cur;
    }
  }
  return best.seat;
}

export function playOmiCard(prevState, seatIndex, cardId) {
  if (prevState.phase !== 'play' || prevState.turnIndex !== seatIndex) return prevState;
  const legal = getLegalOmiCards(prevState, seatIndex);
  const chosen = legal.find((c) => c.id === cardId);
  if (!chosen) return prevState;

  const newHands = prevState.hands.map((h, i) =>
    i === seatIndex ? h.filter((c) => c.id !== cardId) : h
  );
  const newTrick = [...prevState.trick, { seat: seatIndex, card: chosen }];
  const player = prevState.players[seatIndex];

  if (newTrick.length < 4) {
    return {
      ...prevState,
      hands: newHands,
      trick: newTrick,
      turnIndex: (seatIndex + 1) % 4,
      log: [
        { id: `l_${Date.now()}_${seatIndex}`, text: `${player.name} played ${chosen.rank}${chosen.symbol}` },
        ...prevState.log
      ].slice(0, 30)
    };
  }

  // Trick complete — pause in 'trick_end' so players see all 4 cards on the 3D table
  const winSeat = getTrickWinnerSeat(newTrick, prevState.trumpSuit);
  const winPlayer = prevState.players[winSeat];
  const newTricksWon = [...prevState.tricksWon];
  newTricksWon[winPlayer.team] += 1;

  return {
    ...prevState,
    hands: newHands,
    trick: newTrick,
    tricksWon: newTricksWon,
    lastTrickWinner: winSeat,
    lastTrickCards: newTrick,
    phase: 'trick_end',
    log: [
      {
        id: `l_${Date.now()}_win`,
        text: `${winPlayer.name} won trick #${prevState.trickNumber} (${newTricksWon[0]}–${newTricksWon[1]})`
      },
      ...prevState.log
    ].slice(0, 30)
  };
}

export function advanceAfterTrick(prevState) {
  if (prevState.phase !== 'trick_end') return prevState;

  const winSeat = prevState.lastTrickWinner;
  if (prevState.trickNumber < 8) {
    return {
      ...prevState,
      trick: [],
      trickNumber: prevState.trickNumber + 1,
      trickLeader: winSeat,
      turnIndex: winSeat,
      phase: 'play'
    };
  }

  // Round over — score Classic Sri Lankan Omi tokens!
  const callingTeam = prevState.callerIndex % 2;
  const defendingTeam = 1 - callingTeam;
  const callerTricks = prevState.tricksWon[callingTeam];
  const defenderTricks = prevState.tricksWon[defendingTeam];

  const scores = [...prevState.scores];
  let bonusPot = prevState.bonusPot || 0;
  let summaryText = '';
  let awardingTeam = null;
  let awarded = 0;

  if (callerTricks === 4 && defenderTricks === 4) {
    bonusPot += 1;
    summaryText = `4–4 Draw! +1 bonus token rolls over to next round (Pot: +${bonusPot}).`;
  } else if (callerTricks === 8) {
    awardingTeam = callingTeam;
    awarded = 2 + bonusPot;
    bonusPot = 0;
    summaryText = `KAPOTHI (8–0)! ${callingTeam === 0 ? 'Your Team' : 'Opponents'} earn +${awarded} tokens!`;
  } else if (defenderTricks === 8) {
    awardingTeam = defendingTeam;
    awarded = 3 + bonusPot;
    bonusPot = 0;
    summaryText = `DEFENSE KAPOTHI (8–0)! ${defendingTeam === 0 ? 'Your Team' : 'Opponents'} earn +${awarded} tokens!`;
  } else if (callerTricks >= 5) {
    awardingTeam = callingTeam;
    awarded = 1 + bonusPot;
    bonusPot = 0;
    summaryText = `${callingTeam === 0 ? 'Your Team' : 'Opponents'} won ${callerTricks}–${defenderTricks} (+${awarded} token${awarded > 1 ? 's' : ''}).`;
  } else {
    awardingTeam = defendingTeam;
    awarded = 2 + bonusPot;
    bonusPot = 0;
    summaryText = `Defenders beat Trump! ${defendingTeam === 0 ? 'Your Team' : 'Opponents'} won ${defenderTricks}–${callerTricks} (+${awarded} tokens).`;
  }

  if (awardingTeam !== null) {
    scores[awardingTeam] += awarded;
  }

  let winnerTeam = null;
  let phase = 'round_end';
  if (scores[0] >= OMI_TARGET_TOKENS) {
    winnerTeam = 0;
    phase = 'gameover';
  } else if (scores[1] >= OMI_TARGET_TOKENS) {
    winnerTeam = 1;
    phase = 'gameover';
  }

  return {
    ...prevState,
    trick: [],
    scores,
    bonusPot,
    winnerTeam,
    phase,
    roundSummary: {
      callingTeam,
      callerTricks,
      defenderTricks,
      awardingTeam,
      awarded,
      text: summaryText
    },
    log: [{ id: `l_${Date.now()}_rnd`, text: summaryText }, ...prevState.log].slice(0, 30)
  };
}

export function startNextOmiRound(prevState) {
  const nextDealer = (prevState.dealerIndex + 1) % 4;
  const round = dealNewRound(prevState.players, nextDealer, prevState.roundNumber + 1, prevState.bonusPot || 0);
  return {
    ...prevState,
    ...round,
    log: [
      {
        id: `l_${Date.now()}_next`,
        text: `Round ${round.roundNumber}: ${prevState.players[round.callerIndex].name} calls Trump.`
      },
      ...prevState.log
    ].slice(0, 30)
  };
}

// --- SMART OMI AI ---
export function chooseOmiTrump(state, seatIndex) {
  const hand = state.hands[seatIndex] || [];
  let bestSuit = 'S';
  let bestScore = -1;

  for (const suit of SUITS) {
    const cards = hand.filter((c) => c.suit === suit.id);
    const score =
      cards.length * 14 +
      cards.reduce((sum, c) => sum + c.value, 0);
    if (score > bestScore) {
      bestScore = score;
      bestSuit = suit.id;
    }
  }
  return bestSuit;
}

export function chooseOmiCard(state, seatIndex) {
  const legal = getLegalOmiCards(state, seatIndex);
  if (legal.length === 0) return null;
  if (legal.length === 1) return legal[0].id;

  const trump = state.trumpSuit;
  const trick = state.trick;
  const myTeam = seatIndex % 2;

  // Leading the trick
  if (trick.length === 0) {
    // Prefer Aces / Kings outside trump first, or high trump if holding strong length
    const nonTrump = legal.filter((c) => c.suit !== trump).sort((a, b) => b.value - a.value);
    if (nonTrump.length > 0 && nonTrump[0].value >= 13) return nonTrump[0].id;
    const trumps = legal.filter((c) => c.suit === trump).sort((a, b) => b.value - a.value);
    if (trumps.length >= 3) return trumps[0].id;
    return legal.sort((a, b) => a.value - b.value)[0].id;
  }

  const currentWinnerSeat = getTrickWinnerSeat(trick, trump);
  const partnerIsWinning = currentWinnerSeat !== null && currentWinnerSeat % 2 === myTeam;

  // If partner is winning the trick, throw lowest safe card
  if (partnerIsWinning) {
    const nonTrumpLow = legal.filter((c) => c.suit !== trump).sort((a, b) => a.value - b.value);
    if (nonTrumpLow.length > 0) return nonTrumpLow[0].id;
    return legal.sort((a, b) => a.value - b.value)[0].id;
  }

  // Otherwise try to win as cheaply as possible
  const winningCandidates = legal.filter((c) => {
    const sim = [...trick, { seat: seatIndex, card: c }];
    return getTrickWinnerSeat(sim, trump) === seatIndex;
  });

  if (winningCandidates.length > 0) {
    const nonTrumpWinners = winningCandidates
      .filter((c) => c.suit !== trump)
      .sort((a, b) => a.value - b.value);
    if (nonTrumpWinners.length > 0) return nonTrumpWinners[0].id;
    return winningCandidates.sort((a, b) => a.value - b.value)[0].id;
  }

  // Cannot win — dump lowest card
  const nonTrumpLow = legal.filter((c) => c.suit !== trump).sort((a, b) => a.value - b.value);
  return (nonTrumpLow[0] || legal.sort((a, b) => a.value - b.value)[0]).id;
}
