import { BOARD_SPACES, isOwnable } from './boardData';
import {
  calculateRent,
  canBuildHouse,
  canUnmortgage,
  getGroupSpaces,
  hasMonopoly
} from './monopolyEngine';

// Statistical landing-frequency / ROI weights in Monopoly
const GROUP_ROI = {
  orange: 1.45,
  red: 1.38,
  railroad: 1.32,
  yellow: 1.25,
  pink: 1.22,
  lightblue: 1.18,
  green: 1.15,
  darkblue: 1.12,
  brown: 0.92,
  utility: 0.85
};

export const AI_PROFILES = {
  easy: {
    id: 'easy',
    label: 'Easy',
    tag: 'Casual',
    color: '#4ade80',
    cashBuffer: 180,
    buildBuffer: 380,
    auctionMaxRatio: 0.92,
    tradeMarkup: 1.22,
    blocksOpponents: false,
    proposesTrades: false,
    usesDangerReserve: false
  },
  medium: {
    id: 'medium',
    label: 'Medium',
    tag: 'Balanced',
    color: '#38bdf8',
    cashBuffer: 110,
    buildBuffer: 250,
    auctionMaxRatio: 1.15,
    tradeMarkup: 1.06,
    blocksOpponents: true,
    proposesTrades: true,
    usesDangerReserve: false
  },
  hard: {
    id: 'hard',
    label: 'Hard',
    tag: 'Tycoon',
    color: '#f59e0b',
    cashBuffer: 80,
    buildBuffer: 180,
    auctionMaxRatio: 1.38,
    tradeMarkup: 1.12,
    blocksOpponents: true,
    proposesTrades: true,
    usesDangerReserve: true
  }
};

export function getAIProfile(player) {
  return AI_PROFILES[player?.aiDifficulty] || AI_PROFILES.medium;
}

/**
 * Estimates maximum / dangerous opponent rent in the next 2..12 spaces ahead.
 */
export function computeDangerReserve(state, player) {
  let maxRent = 0;
  let weightedSum = 0;
  const diceWeights = {
    2: 1, 3: 2, 4: 3, 5: 4, 6: 5, 7: 6, 8: 5, 9: 4, 10: 3, 11: 2, 12: 1
  };

  for (let steps = 2; steps <= 12; steps++) {
    const idx = (player.position + steps) % 40;
    const prop = state.properties[idx];
    if (prop && prop.ownerId && prop.ownerId !== player.id && !prop.mortgaged) {
      const rent = calculateRent(state, idx, steps);
      if (rent > maxRent) maxRent = rent;
      weightedSum += rent * (diceWeights[steps] / 36);
    }
  }

  return Math.round(Math.min(maxRent * 0.65, 650) + weightedSum * 0.5);
}

/**
 * Counts how many properties of a group a player owns.
 */
function countGroupOwned(state, playerId, group) {
  return getGroupSpaces(group).filter((s) => state.properties[s.id]?.ownerId === playerId).length;
}

/**
 * Checks if any opponent is 1 property away from completing this color group.
 */
function findThreatenedOpponent(state, playerId, group) {
  if (!group || group === 'railroad' || group === 'utility') return null;
  const groupSpaces = getGroupSpaces(group);
  const needed = groupSpaces.length - 1;
  for (const opp of state.players) {
    if (opp.bankrupt || opp.id === playerId) continue;
    const oppCount = groupSpaces.filter((s) => state.properties[s.id]?.ownerId === opp.id).length;
    if (oppCount >= needed) return opp;
  }
  return null;
}

/**
 * Checks total built houses/hotels owned by opponents (used for strategic Jail stay).
 */
function getOpponentThreatLevel(state, playerId) {
  let threat = 0;
  for (const s of BOARD_SPACES) {
    if (!isOwnable(s)) continue;
    const prop = state.properties[s.id];
    if (prop.ownerId && prop.ownerId !== playerId && !prop.mortgaged) {
      threat += prop.houses * 2;
      if (s.group && hasMonopoly(state, prop.ownerId, s.group)) threat += 3;
    }
  }
  return threat;
}

/**
 * Scores how valuable a property is to a given AI player.
 */
export function scorePropertyValue(state, player, spaceId) {
  const space = BOARD_SPACES[spaceId];
  const profile = getAIProfile(player);
  if (!space || !isOwnable(space)) return { multiplier: 1, reason: 'Standard valuation.' };

  const roi = GROUP_ROI[space.group] || 1.0;
  let multiplier = profile.id === 'easy' ? 0.95 : roi;
  let reason = `${space.name} has strong board value.`;

  const groupSpaces = getGroupSpaces(space.group);
  const myOwned = countGroupOwned(state, player.id, space.group);

  if (space.type === 'railroad') {
    if (myOwned >= 2) {
      multiplier += 0.35;
      reason = `Expanding Railroad empire (${myOwned + 1}/4)!`;
    } else if (myOwned === 1) {
      multiplier += 0.16;
      reason = 'Pairing up Railroads for steady income.';
    }
  } else if (space.type === 'property') {
    if (myOwned === groupSpaces.length - 1) {
      multiplier += 0.65;
      reason = `Completes the ${space.group.toUpperCase()} monopoly!`;
    } else if (myOwned > 0) {
      multiplier += 0.22;
      reason = `Builds toward a ${space.group.toUpperCase()} monopoly.`;
    }
  }

  if (profile.blocksOpponents) {
    const threatOpp = findThreatenedOpponent(state, player.id, space.group);
    if (threatOpp) {
      multiplier += profile.id === 'hard' ? 0.52 : 0.28;
      reason = `Blocking ${threatOpp.name} from a ${space.group.toUpperCase()} monopoly!`;
    }
  }

  return { multiplier, reason };
}

export function decideJailAction(state, player) {
  const profile = getAIProfile(player);
  const threat = getOpponentThreatLevel(state, player.id);

  // Hard AI deliberately stays in Jail late-game when opponent monopolies are deadly
  if (profile.id === 'hard' && threat >= 10 && player.jailTurns < 2) {
    return { action: 'roll', reason: 'Staying safe in Jail — opponents own deadly monopolies!' };
  }

  if (player.jailCards > 0) {
    return { action: 'use_card', reason: 'Using Get Out of Jail Free card.' };
  }

  if (player.cash > (profile.id === 'hard' ? 220 : 320)) {
    return { action: 'pay_bail', reason: 'Paying $50 bail to keep grabbing properties.' };
  }

  return { action: 'roll', reason: 'Saving cash — trying to roll doubles.' };
}

export function decideBuyOrAuction(state, player, spaceId) {
  const profile = getAIProfile(player);
  const space = BOARD_SPACES[spaceId];
  const { multiplier, reason } = scorePropertyValue(state, player, spaceId);

  const dangerReserve = profile.usesDangerReserve ? computeDangerReserve(state, player) : 0;
  const requiredBuffer = Math.max(profile.cashBuffer, Math.min(dangerReserve, 280));

  const isMustBuy = multiplier >= 1.7; // monopoly completion or critical block
  const cashAfter = player.cash - space.price;

  if (player.cash < space.price) {
    return { action: 'auction', reason: `Not enough cash for ${space.name} — sending to auction.` };
  }

  if (isMustBuy && cashAfter >= 20) {
    return { action: 'buy', reason };
  }

  if (cashAfter >= requiredBuffer) {
    return { action: 'buy', reason };
  }

  if (profile.id === 'hard' && cashAfter >= 40 && multiplier >= 1.25) {
    return { action: 'buy', reason: `Aggressive buy: ${reason}` };
  }

  return {
    action: 'auction',
    reason: `Holding cash reserve ($${requiredBuffer}) — sending ${space.name} to auction.`
  };
}

export function decideAuctionBid(state, player, auction) {
  const profile = getAIProfile(player);
  const space = BOARD_SPACES[auction.spaceId];
  const { multiplier, reason } = scorePropertyValue(state, player, auction.spaceId);

  const dangerReserve = profile.usesDangerReserve ? Math.min(computeDangerReserve(state, player), 200) : 0;
  const reserve = Math.max(profile.cashBuffer, dangerReserve);

  const ceilingByValue = Math.floor(space.price * profile.auctionMaxRatio * (multiplier / 1.1));
  const maxWilling = Math.min(player.cash - reserve, ceilingByValue);
  const nextBid = auction.highestBid + 10;

  // Hard AI makes a smart jump bid when completing a monopoly to scare off rivals
  if (
    profile.id === 'hard' &&
    multiplier >= 1.8 &&
    auction.highestBid + 50 <= maxWilling &&
    auction.highestBid < space.price * 0.85
  ) {
    return {
      action: 'bid',
      amount: auction.highestBid + 50,
      reason: `Power bid on ${space.name}! ${reason}`
    };
  }

  if (nextBid <= maxWilling && player.cash >= nextBid) {
    return { action: 'bid', amount: nextBid, reason: `Bidding $${nextBid}: ${reason}` };
  }

  return { action: 'pass', reason: `Price exceeded valuation — passing on ${space.name}.` };
}

export function decideBuildHouse(state, player) {
  const profile = getAIProfile(player);
  const dangerReserve = profile.usesDangerReserve ? computeDangerReserve(state, player) : 0;
  const buffer = Math.max(profile.buildBuffer, dangerReserve);

  const candidates = BOARD_SPACES.filter(
    (s) => s.type === 'property' && canBuildHouse(state, player.id, s.id)
  );

  if (candidates.length === 0) return null;

  // Prioritize ROI + the famous 3-house rent spike!
  candidates.sort((a, b) => {
    const housesA = state.properties[a.id].houses;
    const housesB = state.properties[b.id].houses;
    const spikeA = housesA === 2 ? 1.45 : housesA < 3 ? 1.2 : 1.0;
    const spikeB = housesB === 2 ? 1.45 : housesB < 3 ? 1.2 : 1.0;
    const scoreA = (GROUP_ROI[a.group] || 1) * spikeA * (a.rent[housesA + 1] - a.rent[housesA]);
    const scoreB = (GROUP_ROI[b.group] || 1) * spikeB * (b.rent[housesB + 1] - b.rent[housesB]);
    return scoreB - scoreA;
  });

  const best = candidates[0];
  if (player.cash >= best.houseCost + buffer) {
    const nextH = state.properties[best.id].houses + 1;
    return {
      spaceId: best.id,
      reason: `Constructing ${nextH === 5 ? 'a Hotel' : `House #${nextH}`} on ${best.name} for max ROI!`
    };
  }

  return null;
}

export function decideUnmortgage(state, player) {
  const profile = getAIProfile(player);
  if (profile.id === 'easy') return null;

  const candidates = BOARD_SPACES.filter((s) => isOwnable(s) && canUnmortgage(state, player.id, s.id));
  if (candidates.length === 0) return null;

  // Prioritize unmortgaging properties where the AI has a monopoly
  candidates.sort((a, b) => {
    const mA = hasMonopoly(state, player.id, a.group) ? 1 : 0;
    const mB = hasMonopoly(state, player.id, b.group) ? 1 : 0;
    if (mA !== mB) return mB - mA;
    return (GROUP_ROI[b.group] || 1) - (GROUP_ROI[a.group] || 1);
  });

  const best = candidates[0];
  const cost = Math.ceil(best.price * 0.55);
  if (player.cash >= cost + profile.buildBuffer) {
    return { spaceId: best.id, reason: `Unmortgaging ${best.name} to restore rent income.` };
  }
  return null;
}

/**
 * Evaluates a trade offer sent TO an AI player, returning { accepted, reason }.
 */
export function evaluateTradeWithReason(state, trade) {
  const aiPlayer = state.players.find((p) => p.id === trade.toId);
  const profile = getAIProfile(aiPlayer);

  let aiGain =
    (Number(trade.offerCash) || 0) +
    (Number(trade.offerJailCards) || 0) * 50 +
    (Number(trade.offerImmunity) || 0) * 75;
  let aiLoss =
    (Number(trade.requestCash) || 0) +
    (Number(trade.requestJailCards) || 0) * 50 +
    (Number(trade.requestImmunity) || 0) * 110;
  let givesOpponentMonopoly = false;
  let completesMyMonopoly = false;

  for (const id of trade.offerProps || []) {
    const s = BOARD_SPACES[id];
    const prop = state.properties[id];
    const myOwned = countGroupOwned(state, trade.toId, s.group);
    const groupSize = getGroupSpaces(s.group).length;
    let mult = prop?.mortgaged ? 0.65 : (GROUP_ROI[s.group] || 1) * 1.1;
    if (s.type === 'property' && myOwned === groupSize - 1) {
      mult += 0.65;
      completesMyMonopoly = true;
    }
    aiGain += s.price * mult;
  }

  for (const id of trade.requestProps || []) {
    const s = BOARD_SPACES[id];
    const oppOwned = countGroupOwned(state, trade.fromId, s.group);
    const groupSize = getGroupSpaces(s.group).length;
    let mult = (GROUP_ROI[s.group] || 1) * 1.15;

    if (s.type === 'property' && hasMonopoly(state, trade.toId, s.group)) {
      mult += 0.95;
    }
    if (s.type === 'property' && oppOwned === groupSize - 1 && profile.blocksOpponents) {
      mult += profile.id === 'hard' ? 0.85 : 0.45;
      givesOpponentMonopoly = true;
    }
    aiLoss += s.price * mult;
  }

  if (aiLoss === 0 && aiGain > 0) {
    return { accepted: true, reason: 'Generous offer — accepted!' };
  }

  const ratio = aiLoss > 0 ? aiGain / aiLoss : 2;
  const accepted = ratio >= profile.tradeMarkup;

  if (accepted) {
    return {
      accepted: true,
      reason: completesMyMonopoly
        ? 'Accepted! That completes my monopoly.'
        : 'Looks like a fair deal — accepted!'
    };
  }

  if (givesOpponentMonopoly) {
    return {
      accepted: false,
      reason: `Refusing to hand you a monopoly without a bigger offer! (Try adding +$${Math.ceil((aiLoss * profile.tradeMarkup - aiGain) / 10) * 10})`
    };
  }

  const shortfall = Math.max(20, Math.ceil((aiLoss * profile.tradeMarkup - aiGain) / 10) * 10);
  return {
    accepted: false,
    reason: `Offer is too low. Add roughly $${shortfall} more value for me to accept.`
  };
}

/**
 * Generates a proactive trade proposal from an AI bot to a human (or other player)
 * when the AI is 1 property away from completing a monopoly.
 */
export function generateProactiveTrade(state, aiPlayer) {
  const profile = getAIProfile(aiPlayer);
  if (!profile.proposesTrades) return null;

  const groups = ['orange', 'red', 'yellow', 'pink', 'lightblue', 'green', 'darkblue', 'brown'];
  for (const group of groups) {
    const spaces = getGroupSpaces(group);
    const owned = spaces.filter((s) => state.properties[s.id]?.ownerId === aiPlayer.id);
    const missing = spaces.filter((s) => state.properties[s.id]?.ownerId !== aiPlayer.id);

    if (owned.length === spaces.length - 1 && missing.length === 1) {
      const targetSpace = missing[0];
      const targetProp = state.properties[targetSpace.id];
      if (!targetProp?.ownerId || targetProp.houses > 0) continue;

      const owner = state.players.find((p) => p.id === targetProp.ownerId);
      if (!owner || owner.bankrupt) continue;

      // Only propose to human players so the user gets to negotiate!
      // (AI-to-AI trades can be skipped to keep turns snappy)
      if (owner.isAI) continue;

      const offerPrice = Math.round((targetSpace.price * (profile.id === 'hard' ? 1.45 : 1.3)) / 10) * 10;
      if (aiPlayer.cash >= offerPrice + 120) {
        return {
          fromId: aiPlayer.id,
          toId: owner.id,
          offerCash: offerPrice,
          requestCash: 0,
          offerProps: [],
          requestProps: [targetSpace.id],
          offerJailCards: 0,
          requestJailCards: 0,
          message: `I'll pay $${offerPrice} cash for ${targetSpace.name} so I can complete my ${group.toUpperCase()} set!`
        };
      }

      // Or offer a spare property + cash if the AI has a single orphan property
      const spare = BOARD_SPACES.find(
        (s) =>
          s.type === 'property' &&
          s.group !== group &&
          state.properties[s.id]?.ownerId === aiPlayer.id &&
          state.properties[s.id].houses === 0 &&
          !hasMonopoly(state, aiPlayer.id, s.group)
      );
      if (spare) {
        const cashDiff = Math.max(40, Math.round((targetSpace.price * 1.35 - spare.price) / 10) * 10);
        if (aiPlayer.cash >= cashDiff + 120) {
          return {
            fromId: aiPlayer.id,
            toId: owner.id,
            offerCash: cashDiff,
            requestCash: 0,
            offerProps: [spare.id],
            requestProps: [targetSpace.id],
            offerJailCards: 0,
            requestJailCards: 0,
            message: `Swap my ${spare.name} + $${cashDiff} for your ${targetSpace.name}?`
          };
        }
      }
    }
  }
  return null;
}
