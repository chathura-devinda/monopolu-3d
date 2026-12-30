import {
  BOARD_SPACES,
  BOARD_EDITIONS,
  CHANCE_CARDS,
  CHEST_CARDS,
  TOKEN_STYLES,
  applyBoardEdition,
  isOwnable
} from './boardData';

export const BANK_LOAN_AMOUNT = 300;
export const BANK_LOAN_REPAY = 330;
export const MAX_BANK_LOANS = 2;
export const OFFICIAL_MAX_HOUSES = 32;
export const OFFICIAL_MAX_HOTELS = 12;

export function getBankBuildingsUsed(state) {
  let houses = 0;
  let hotels = 0;
  for (const prop of Object.values(state.properties || {})) {
    if (prop.houses === 5) hotels += 1;
    else if (prop.houses > 0) houses += prop.houses;
  }
  return { houses, hotels };
}

export function getBankBuildingsRemaining(state) {
  if (state.rulesMode !== 'official') {
    return { houses: Infinity, hotels: Infinity };
  }
  const used = getBankBuildingsUsed(state);
  return {
    houses: Math.max(0, OFFICIAL_MAX_HOUSES - used.houses),
    hotels: Math.max(0, OFFICIAL_MAX_HOTELS - used.hotels)
  };
}

function shuffle(list) {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function createEmptyStats() {
  return {
    rentCollected: 0,
    rentPaid: 0,
    propertiesBought: 0,
    jailVisits: 0,
    doublesRolled: 0,
    buildingsBuilt: 0
  };
}

export function createInitialGameState(playerConfigs, options = {}) {
  const startingCash = options.startingCash ?? 1500;
  const rulesMode = options.rulesMode === 'official' ? 'official' : 'house';
  const freeParkingJackpot =
    rulesMode === 'official' ? false : (options.freeParkingJackpot ?? true);
  const edition = options.edition || 'classic';
  const maxTurns = Number(options.maxTurns) || 0; // 0 = unlimited
  const speedDie = rulesMode === 'official' ? false : Boolean(options.speedDie);

  applyBoardEdition(edition);

  const players = playerConfigs.map((cfg, idx) => {
    const token = TOKEN_STYLES.find((t) => t.id === cfg.tokenId) || TOKEN_STYLES[idx % TOKEN_STYLES.length];
    return {
      id: cfg.id || `p${idx + 1}`,
      name: cfg.name || `Player ${idx + 1}`,
      isAI: Boolean(cfg.isAI),
      aiDifficulty: cfg.aiDifficulty || 'hard',
      tokenId: token.id,
      color: token.color,
      accent: token.accent,
      emoji: token.emoji,
      cash: startingCash,
      position: 0,
      inJail: false,
      jailTurns: 0,
      jailCards: 0,
      loans: 0,
      immunityPasses: {}, // { [landlordId]: count }
      stats: createEmptyStats(),
      bankrupt: false
    };
  });

  const properties = {};
  BOARD_SPACES.forEach((s) => {
    if (isOwnable(s)) {
      properties[s.id] = {
        ownerId: null,
        houses: 0, // 0..4 houses, 5 = hotel
        mortgaged: false
      };
    }
  });

  const initialWealth = {};
  players.forEach((p) => {
    initialWealth[p.id] = startingCash;
  });

  const edLabel = BOARD_EDITIONS[edition]?.label || 'Classic Edition';

  return {
    phase: 'roll',
    rulesMode,
    edition,
    maxTurns,
    speedDie,
    speedDieResult: null,
    players,
    currentPlayerIndex: 0,
    properties,
    dice: [1, 1],
    doublesCount: 0,
    canRollAgain: false,
    freeParkingPool: freeParkingJackpot ? 100 : 0,
    freeParkingJackpot,
    chanceDeck: shuffle(CHANCE_CARDS.map((c) => ({ ...c }))),
    chestDeck: shuffle(CHEST_CARDS.map((c) => ({ ...c }))),
    activeCard: null,
    pendingPurchase: null,
    auction: null,
    pendingTrade: null,
    aiThought: null,
    aiTradeTriedTurn: 0,
    winnerId: null,
    lastMove: null,
    lastRentFlight: null,
    wealthHistory: [{ turn: 1, values: initialWealth }],
    log: [
      {
        id: Date.now(),
        text: `Welcome to MONOPOLU 3D (${edLabel})! ${
          players[0].name.trim().toLowerCase() === 'you'
            ? 'You roll first.'
            : `${players[0].name} rolls first.`
        }`,
        type: 'system'
      }
    ],
    turnNumber: 1
  };
}

export function getActivePlayers(state) {
  return state.players.filter((p) => !p.bankrupt);
}

export function getCurrentPlayer(state) {
  return state.players[state.currentPlayerIndex];
}

export function getGroupSpaces(group) {
  return BOARD_SPACES.filter((s) => s.group === group);
}

export function hasMonopoly(state, playerId, group) {
  if (!group || group === 'railroad' || group === 'utility') return false;
  const spaces = getGroupSpaces(group);
  return spaces.every((s) => state.properties[s.id]?.ownerId === playerId);
}

export function calculateRent(state, spaceId, diceTotal) {
  const space = BOARD_SPACES[spaceId];
  const prop = state.properties[spaceId];
  if (!prop || !prop.ownerId || prop.mortgaged) return 0;

  if (space.type === 'railroad') {
    const ownedRR = BOARD_SPACES.filter(
      (s) => s.type === 'railroad' && state.properties[s.id].ownerId === prop.ownerId && !state.properties[s.id].mortgaged
    ).length;
    return 25 * Math.pow(2, Math.max(0, ownedRR - 1));
  }

  if (space.type === 'utility') {
    const ownedUtil = BOARD_SPACES.filter(
      (s) => s.type === 'utility' && state.properties[s.id].ownerId === prop.ownerId && !state.properties[s.id].mortgaged
    ).length;
    return (ownedUtil >= 2 ? 10 : 4) * diceTotal;
  }

  if (space.type === 'property') {
    if (prop.houses > 0) {
      return space.rent[prop.houses];
    }
    const base = space.rent[0];
    return hasMonopoly(state, prop.ownerId, space.group) ? base * 2 : base;
  }

  return 0;
}

export function getPlayerNetWorth(state, playerId) {
  const player = state.players.find((p) => p.id === playerId);
  if (!player || player.bankrupt) return 0;
  let worth = player.cash - (player.loans || 0) * BANK_LOAN_REPAY;
  for (const s of BOARD_SPACES) {
    if (!isOwnable(s)) continue;
    const prop = state.properties[s.id];
    if (prop.ownerId === playerId) {
      worth += prop.mortgaged ? Math.floor(s.price / 2) : s.price;
      if (prop.houses > 0 && s.houseCost) {
        worth += prop.houses * s.houseCost;
      }
    }
  }
  return Math.max(0, worth);
}

export function canBuildHouse(state, playerId, spaceId) {
  const space = BOARD_SPACES[spaceId];
  if (!space || space.type !== 'property') return false;
  const player = state.players.find((p) => p.id === playerId);
  const prop = state.properties[spaceId];
  if (!player || !prop || prop.ownerId !== playerId || prop.mortgaged) return false;
  if (prop.houses >= 5) return false;
  if (player.cash < space.houseCost) return false;
  if (!hasMonopoly(state, playerId, space.group)) return false;

  const groupSpaces = getGroupSpaces(space.group);
  if (groupSpaces.some((s) => state.properties[s.id].mortgaged)) return false;

  const minHouses = Math.min(...groupSpaces.map((s) => state.properties[s.id].houses));
  if (prop.houses > minHouses) return false;

  if (state.rulesMode === 'official') {
    const remaining = getBankBuildingsRemaining(state);
    if (prop.houses === 4) {
      return remaining.hotels > 0;
    }
    return remaining.houses > 0;
  }
  return true;
}

export function canSellHouse(state, playerId, spaceId) {
  const space = BOARD_SPACES[spaceId];
  if (!space || space.type !== 'property') return false;
  const prop = state.properties[spaceId];
  if (!prop || prop.ownerId !== playerId || prop.houses <= 0) return false;

  const groupSpaces = getGroupSpaces(space.group);
  const maxHouses = Math.max(...groupSpaces.map((s) => state.properties[s.id].houses));
  return prop.houses >= maxHouses;
}

export function canMortgage(state, playerId, spaceId) {
  const space = BOARD_SPACES[spaceId];
  if (!space || !isOwnable(space)) return false;
  const prop = state.properties[spaceId];
  if (!prop || prop.ownerId !== playerId || prop.mortgaged) return false;
  if (space.type === 'property') {
    const groupSpaces = getGroupSpaces(space.group);
    if (groupSpaces.some((s) => state.properties[s.id].houses > 0)) return false;
  }
  return true;
}

export function canUnmortgage(state, playerId, spaceId) {
  const space = BOARD_SPACES[spaceId];
  if (!space || !isOwnable(space)) return false;
  const player = state.players.find((p) => p.id === playerId);
  const prop = state.properties[spaceId];
  if (!player || !prop || prop.ownerId !== playerId || !prop.mortgaged) return false;
  const cost = Math.ceil(space.price * 0.55);
  return player.cash >= cost;
}

function addLog(state, text, type = 'info') {
  return [
    { id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, text, type },
    ...state.log
  ].slice(0, 60);
}

function cloneState(state) {
  return {
    ...state,
    players: state.players.map((p) => ({
      ...p,
      immunityPasses: { ...(p.immunityPasses || {}) },
      stats: { ...createEmptyStats(), ...(p.stats || {}) }
    })),
    properties: Object.fromEntries(
      Object.entries(state.properties).map(([k, v]) => [k, { ...v }])
    ),
    chanceDeck: [...state.chanceDeck],
    chestDeck: [...state.chestDeck],
    wealthHistory: [...(state.wealthHistory || [])],
    log: [...state.log]
  };
}

function recordWealthSnapshot(state, turnNum) {
  const values = {};
  state.players.forEach((p) => {
    values[p.id] = getPlayerNetWorth(state, p.id);
  });
  const history = [...(state.wealthHistory || [])];
  const existingIdx = history.findIndex((h) => h.turn === turnNum);
  if (existingIdx >= 0) {
    history[existingIdx] = { turn: turnNum, values };
  } else {
    history.push({ turn: turnNum, values });
  }
  return history.slice(-60);
}

function checkBankruptcyAndWin(state, playerId, creditorId = null) {
  const player = state.players.find((p) => p.id === playerId);
  if (!player || player.cash >= 0) return state;

  let guard = 0;
  while (player.cash < 0 && guard < 100) {
    guard++;
    const houseSpace = BOARD_SPACES.find(
      (s) => s.type === 'property' && canSellHouse(state, playerId, s.id)
    );
    if (houseSpace) {
      state.properties[houseSpace.id].houses -= 1;
      const refund = Math.floor(houseSpace.houseCost / 2);
      player.cash += refund;
      state.log = addLog(state, `${player.name} auto-sold a building on ${houseSpace.name} for $${refund}.`, 'warn');
      continue;
    }
    const mortSpace = BOARD_SPACES.find((s) => isOwnable(s) && canMortgage(state, playerId, s.id));
    if (mortSpace) {
      state.properties[mortSpace.id].mortgaged = true;
      const val = Math.floor(mortSpace.price / 2);
      player.cash += val;
      state.log = addLog(state, `${player.name} auto-mortgaged ${mortSpace.name} for $${val}.`, 'warn');
      continue;
    }
    break;
  }

  if (player.cash < 0) {
    const owedShortfall = Math.abs(player.cash);
    player.bankrupt = true;
    const remainingCash = Math.max(0, player.cash);
    player.cash = 0;

    if (creditorId) {
      const creditor = state.players.find((p) => p.id === creditorId);
      if (creditor) {
        // Never pay the creditor phantom money the bankrupt player didn't actually have
        if (state.rulesMode === 'official') {
          creditor.cash = Math.max(0, creditor.cash - owedShortfall);
        }
        creditor.cash += remainingCash;
        creditor.jailCards += player.jailCards;
      }
      for (const s of BOARD_SPACES) {
        if (isOwnable(s) && state.properties[s.id].ownerId === playerId) {
          state.properties[s.id].ownerId = creditorId;
        }
      }
      state.log = addLog(
        state,
        `💥 ${player.name} went BANKRUPT! All assets transferred to ${creditor?.name || 'creditor'}.`,
        'danger'
      );
    } else {
      for (const s of BOARD_SPACES) {
        if (isOwnable(s) && state.properties[s.id].ownerId === playerId) {
          state.properties[s.id] = { ownerId: null, houses: 0, mortgaged: false };
        }
      }
      state.log = addLog(state, `💥 ${player.name} went BANKRUPT to the Bank!`, 'danger');
    }

    const alive = getActivePlayers(state);
    if (alive.length === 1) {
      state.phase = 'gameover';
      state.winnerId = alive[0].id;
      state.wealthHistory = recordWealthSnapshot(state, state.turnNumber);
      state.log = addLog(state, `🏆 ${alive[0].name} WINS MONOPOLU 3D!`, 'win');
    }
  }
  return state;
}

const SPEED_FACES = [1, 2, 3, 'bus', 'monopoly', 'bus'];

export function rollDiceAndMove(prevState, forcedDice = null) {
  let state = cloneState(prevState);
  const player = getCurrentPlayer(state);
  if (player.bankrupt || state.phase === 'gameover') return state;

  const d1 = forcedDice ? forcedDice[0] : Math.floor(Math.random() * 6) + 1;
  const d2 = forcedDice ? forcedDice[1] : Math.floor(Math.random() * 6) + 1;
  const speedFace =
    state.speedDie && !player.inJail
      ? forcedDice?.[2] || SPEED_FACES[Math.floor(Math.random() * SPEED_FACES.length)]
      : null;

  let total = d1 + d2;
  const isDoubles = d1 === d2;

  state.dice = [d1, d2];
  state.speedDieResult = speedFace;
  state.activeCard = null;
  state.pendingPurchase = null;

  if (player.inJail) {
    if (isDoubles) {
      player.inJail = false;
      player.jailTurns = 0;
      state.canRollAgain = false;
      state.log = addLog(state, `🎲 ${player.name} rolled doubles (${d1}+${d2}) and escaped Jail!`, 'good');
    } else {
      player.jailTurns += 1;
      if (player.jailTurns >= 3) {
        player.inJail = false;
        player.jailTurns = 0;
        player.cash -= 50;
        if (state.freeParkingJackpot) state.freeParkingPool += 50;
        state.log = addLog(state, `🔒 ${player.name} failed 3rd jail roll (${d1}+${d2}), paid $50 bail and moves!`, 'warn');
        state = checkBankruptcyAndWin(state, player.id, null);
        if (player.bankrupt || state.phase === 'gameover') return state;
      } else {
        state.log = addLog(state, `🔒 ${player.name} rolled ${d1}+${d2} — stays in Jail (turn ${player.jailTurns}/3).`, 'warn');
        state.phase = 'decision';
        state.canRollAgain = false;
        return state;
      }
    }
  } else {
    if (typeof speedFace === 'number') {
      total += speedFace;
    } else if (speedFace === 'bus') {
      player.cash += 50;
      state.log = addLog(state, `🚌 Speed Die BUS! ${player.name} gets a $50 Express Transit bonus!`, 'good');
    } else if (speedFace === 'monopoly') {
      player.cash += 75;
      state.log = addLog(state, `🎩 Speed Die MR. MONOPOLY! ${player.name} collects a $75 Tycoon Bonus!`, 'good');
    }

    if (isDoubles) {
      player.stats.doublesRolled += 1;
      state.doublesCount += 1;
      if (state.doublesCount >= 3) {
        player.position = 10;
        player.inJail = true;
        player.jailTurns = 0;
        player.stats.jailVisits += 1;
        state.doublesCount = 0;
        state.canRollAgain = false;
        state.phase = 'decision';
        state.lastMove = { playerId: player.id, from: player.position, to: 10, passedGo: false, steps: 0, teleport: true, timestamp: Date.now() };
        state.log = addLog(state, `🚨 ${player.name} rolled 3 doubles in a row! Sent straight to JAIL!`, 'danger');
        return state;
      }
      state.canRollAgain = true;
      const speedNote = typeof speedFace === 'number' ? ` +⚡${speedFace}` : '';
      state.log = addLog(state, `🎲 ${player.name} rolled DOUBLES (${d1}+${d2}${speedNote}=${total})!`, 'good');
    } else {
      state.doublesCount = 0;
      state.canRollAgain = false;
      const speedNote = typeof speedFace === 'number' ? ` + ⚡${speedFace}` : '';
      state.log = addLog(state, `🎲 ${player.name} rolled ${d1} + ${d2}${speedNote} = ${total}.`, 'info');
    }
  }

  return movePlayerBy(state, player.id, total, total);
}

function applyPassGo(state, player) {
  player.cash += 200;
  let msg = `💵 ${player.name} passed GO and collected $200!`;
  if ((player.loans || 0) > 0) {
    const interest = player.loans * 15;
    player.cash -= interest;
    msg += ` (-$${interest} loan interest)`;
  }
  state.log = addLog(state, msg, 'good');
}

export function movePlayerBy(prevState, playerId, steps, diceTotal = 7) {
  let state = cloneState(prevState);
  const player = state.players.find((p) => p.id === playerId);
  const from = player.position;
  const rawTo = from + steps;
  const passedGo = steps > 0 && rawTo >= 40;
  const to = ((rawTo % 40) + 40) % 40;

  player.position = to;
  if (passedGo) applyPassGo(state, player);

  state.lastMove = {
    playerId,
    from,
    to,
    passedGo,
    steps,
    teleport: false,
    timestamp: Date.now()
  };

  return resolveLanding(state, playerId, diceTotal);
}

export function movePlayerTo(prevState, playerId, targetId, collectGo = true, diceTotal = 7) {
  let state = cloneState(prevState);
  const player = state.players.find((p) => p.id === playerId);
  const from = player.position;
  const passedGo = collectGo && targetId < from;
  const steps = targetId >= from ? targetId - from : 40 - from + targetId;

  player.position = targetId;
  if (passedGo) applyPassGo(state, player);

  state.lastMove = {
    playerId,
    from,
    to: targetId,
    passedGo,
    steps,
    teleport: !collectGo,
    timestamp: Date.now()
  };

  return resolveLanding(state, playerId, diceTotal);
}

function resolveLanding(state, playerId, diceTotal) {
  const player = state.players.find((p) => p.id === playerId);
  const space = BOARD_SPACES[player.position];

  if (space.type === 'go') {
    state.phase = 'decision';
    return state;
  }

  if (space.type === 'jail') {
    state.log = addLog(state, `${player.name} is Just Visiting Jail.`, 'info');
    state.phase = 'decision';
    return state;
  }

  if (space.type === 'parking') {
    if (state.freeParkingJackpot && state.freeParkingPool > 0) {
      const bonus = state.freeParkingPool;
      player.cash += bonus;
      state.freeParkingPool = 0;
      state.log = addLog(state, `🎉 ${player.name} landed on Free Parking and won the $${bonus} Jackpot!`, 'good');
    } else {
      state.log = addLog(state, `${player.name} relaxes at Free Parking.`, 'info');
    }
    state.phase = 'decision';
    return state;
  }

  if (space.type === 'gotojail') {
    player.position = 10;
    player.inJail = true;
    player.jailTurns = 0;
    player.stats.jailVisits += 1;
    state.canRollAgain = false;
    state.doublesCount = 0;
    state.lastMove = {
      playerId,
      from: 30,
      to: 10,
      passedGo: false,
      steps: 0,
      teleport: true,
      timestamp: Date.now()
    };
    state.log = addLog(state, `🚓 ${player.name} landed on Go To Jail! Locked up!`, 'danger');
    state.phase = 'decision';
    return state;
  }

  if (space.type === 'tax') {
    player.cash -= space.amount;
    if (state.freeParkingJackpot) state.freeParkingPool += space.amount;
    state.log = addLog(state, `🏛️ ${player.name} paid $${space.amount} for ${space.name}.`, 'warn');
    state = checkBankruptcyAndWin(state, player.id, null);
    if (state.phase !== 'gameover') state.phase = 'decision';
    return state;
  }

  if (space.type === 'chance' || space.type === 'chest') {
    const isChance = space.type === 'chance';
    const deck = isChance ? state.chanceDeck : state.chestDeck;
    const card = deck.shift();
    // In Official Rules, Get Out of Jail Free stays out of the deck while held
    if (!(state.rulesMode === 'official' && card.action === 'jailcard')) {
      deck.push(card);
    }
    state.activeCard = { deck: isChance ? 'chance' : 'chest', card };
    state.phase = 'card';
    state.log = addLog(
      state,
      `${isChance ? '❓ Chance' : '📦 Community Chest'}: "${card.text}"`,
      'special'
    );
    return state;
  }

  if (isOwnable(space)) {
    const prop = state.properties[space.id];
    if (!prop.ownerId) {
      state.pendingPurchase = space.id;
      state.phase = 'decision';
      state.log = addLog(state, `🏠 ${space.name} is unowned ($${space.price}). Buy or Auction!`, 'info');
      return state;
    }

    if (prop.ownerId === player.id) {
      state.log = addLog(state, `${player.name} landed on their own ${space.name}.`, 'info');
      state.phase = 'decision';
      return state;
    }

    if (prop.mortgaged) {
      state.log = addLog(state, `${space.name} is mortgaged — no rent owed!`, 'info');
      state.phase = 'decision';
      return state;
    }

    let rent = calculateRent(state, space.id, diceTotal);
    if (state.doubleRailroadRent && space.type === 'railroad') {
      rent *= 2;
      state.doubleRailroadRent = false;
    }
    const owner = state.players.find((p) => p.id === prop.ownerId);

    // Check Rent-Immunity Pass!
    const passes = player.immunityPasses?.[prop.ownerId] || 0;
    if (passes > 0 && rent > 0) {
      player.immunityPasses[prop.ownerId] = passes - 1;
      state.log = addLog(
        state,
        `🛡️ ${player.name} used a Free-Stay Pass at ${space.name} (saved $${rent} rent to ${owner?.name})!`,
        'good'
      );
      state.phase = 'decision';
      return state;
    }

    player.cash -= rent;
    player.stats.rentPaid += rent;
    if (owner) {
      owner.cash += rent;
      owner.stats.rentCollected += rent;
    }

    state.lastRentFlight = {
      fromSpace: space.id,
      toSpace: owner ? owner.position : space.id,
      payerId: player.id,
      ownerId: prop.ownerId,
      amount: rent,
      timestamp: Date.now()
    };

    state.log = addLog(
      state,
      `💸 ${player.name} paid $${rent} rent to ${owner?.name || 'owner'} for ${space.name}!`,
      'warn'
    );
    state = checkBankruptcyAndWin(state, player.id, prop.ownerId);
    if (state.phase !== 'gameover') state.phase = 'decision';
    return state;
  }

  state.phase = 'decision';
  return state;
}

export function resolveActiveCard(prevState) {
  let state = cloneState(prevState);
  if (!state.activeCard) return state;

  const { card } = state.activeCard;
  const player = getCurrentPlayer(state);
  const diceTotal = state.dice[0] + state.dice[1];
  state.activeCard = null;

  switch (card.action) {
    case 'cash': {
      player.cash += card.amount;
      if (card.amount < 0 && state.freeParkingJackpot) {
        state.freeParkingPool += Math.abs(card.amount);
      }
      state = checkBankruptcyAndWin(state, player.id, null);
      if (state.phase !== 'gameover') state.phase = 'decision';
      return state;
    }
    case 'move': {
      return movePlayerTo(state, player.id, card.target, true, diceTotal);
    }
    case 'moveRel': {
      return movePlayerBy(state, player.id, card.delta, diceTotal);
    }
    case 'nearest': {
      let target = player.position;
      for (let i = 1; i <= 40; i++) {
        const idx = (player.position + i) % 40;
        if (BOARD_SPACES[idx].type === card.targetType) {
          target = idx;
          break;
        }
      }
      if (state.rulesMode === 'official' && card.targetType === 'railroad') {
        state.doubleRailroadRent = true;
      }
      return movePlayerTo(state, player.id, target, true, diceTotal);
    }
    case 'jail': {
      const prevPos = player.position;
      player.position = 10;
      player.inJail = true;
      player.jailTurns = 0;
      player.stats.jailVisits += 1;
      state.canRollAgain = false;
      state.doublesCount = 0;
      state.lastMove = {
        playerId: player.id,
        from: prevPos,
        to: 10,
        passedGo: false,
        steps: 0,
        teleport: true,
        timestamp: Date.now()
      };
      state.phase = 'decision';
      return state;
    }
    case 'jailcard': {
      player.jailCards += 1;
      state.phase = 'decision';
      return state;
    }
    case 'repairs': {
      let total = 0;
      for (const s of BOARD_SPACES) {
        if (s.type === 'property' && state.properties[s.id].ownerId === player.id) {
          const h = state.properties[s.id].houses;
          if (h === 5) total += card.hotel;
          else total += h * card.house;
        }
      }
      player.cash -= total;
      if (state.freeParkingJackpot) state.freeParkingPool += total;
      state.log = addLog(state, `🔧 ${player.name} paid $${total} for property repairs.`, 'warn');
      state = checkBankruptcyAndWin(state, player.id, null);
      if (state.phase !== 'gameover') state.phase = 'decision';
      return state;
    }
    case 'payEach': {
      const others = state.players.filter((p) => !p.bankrupt && p.id !== player.id);
      const total = others.length * card.amount;
      player.cash -= total;
      others.forEach((o) => (o.cash += card.amount));
      state = checkBankruptcyAndWin(state, player.id, null);
      if (state.phase !== 'gameover') state.phase = 'decision';
      return state;
    }
    case 'collectEach': {
      const others = state.players.filter((p) => !p.bankrupt && p.id !== player.id);
      others.forEach((o) => {
        o.cash -= card.amount;
        player.cash += card.amount;
        state = checkBankruptcyAndWin(state, o.id, player.id);
      });
      if (state.phase !== 'gameover') state.phase = 'decision';
      return state;
    }
    default:
      state.phase = 'decision';
      return state;
  }
}

export function buyPendingProperty(prevState) {
  let state = cloneState(prevState);
  if (state.pendingPurchase === null) return state;

  const player = getCurrentPlayer(state);
  const space = BOARD_SPACES[state.pendingPurchase];
  if (player.cash < space.price) return state;

  player.cash -= space.price;
  player.stats.propertiesBought += 1;
  state.properties[space.id].ownerId = player.id;
  state.pendingPurchase = null;
  state.log = addLog(state, `🏡 ${player.name} bought ${space.name} for $${space.price}!`, 'good');
  return state;
}

export function startAuction(prevState) {
  let state = cloneState(prevState);
  if (state.pendingPurchase === null) return state;

  const spaceId = state.pendingPurchase;
  const space = BOARD_SPACES[spaceId];
  state.pendingPurchase = null;
  state.phase = 'auction';
  state.auction = {
    spaceId,
    highestBid: 0,
    highestBidderId: null,
    passedIds: [],
    currentBidderIndex: state.currentPlayerIndex
  };
  state.log = addLog(state, `🔨 Auction started for ${space.name}!`, 'special');
  return state;
}

export function placeAuctionBid(prevState, playerId, amount) {
  let state = cloneState(prevState);
  if (!state.auction) return state;

  const player = state.players.find((p) => p.id === playerId);
  if (!player || player.bankrupt || amount <= state.auction.highestBid || player.cash < amount) {
    return state;
  }

  state.auction.highestBid = amount;
  state.auction.highestBidderId = playerId;
  state.log = addLog(state, `🔨 ${player.name} bids $${amount}!`, 'info');
  return advanceAuctionTurn(state);
}

export function passAuction(prevState, playerId) {
  let state = cloneState(prevState);
  if (!state.auction) return state;

  if (!state.auction.passedIds.includes(playerId)) {
    state.auction.passedIds.push(playerId);
    const player = state.players.find((p) => p.id === playerId);
    state.log = addLog(state, `🔨 ${player?.name} passed on the auction.`, 'info');
  }

  return advanceAuctionTurn(state);
}

function advanceAuctionTurn(state) {
  const active = getActivePlayers(state);
  const remaining = active.filter((p) => !state.auction.passedIds.includes(p.id));

  if (
    remaining.length === 0 ||
    (remaining.length === 1 && remaining[0].id === state.auction.highestBidderId)
  ) {
    const space = BOARD_SPACES[state.auction.spaceId];
    if (state.auction.highestBidderId) {
      const winner = state.players.find((p) => p.id === state.auction.highestBidderId);
      winner.cash -= state.auction.highestBid;
      winner.stats.propertiesBought += 1;
      state.properties[space.id].ownerId = winner.id;
      state.log = addLog(
        state,
        `🎉 ${winner.name} won the auction for ${space.name} at $${state.auction.highestBid}!`,
        'good'
      );
    } else {
      state.log = addLog(state, `🔨 No bids! ${space.name} remains with the Bank.`, 'info');
    }
    state.auction = null;
    state.phase = 'decision';
    return state;
  }

  let nextIdx = state.auction.currentBidderIndex;
  for (let i = 0; i < state.players.length; i++) {
    nextIdx = (nextIdx + 1) % state.players.length;
    const p = state.players[nextIdx];
    if (!p.bankrupt && !state.auction.passedIds.includes(p.id)) {
      state.auction.currentBidderIndex = nextIdx;
      break;
    }
  }
  return state;
}

export function payJailBail(prevState) {
  let state = cloneState(prevState);
  const player = getCurrentPlayer(state);
  if (!player.inJail || player.cash < 50) return state;

  player.cash -= 50;
  if (state.freeParkingJackpot) state.freeParkingPool += 50;
  player.inJail = false;
  player.jailTurns = 0;
  state.log = addLog(state, `🔓 ${player.name} paid $50 bail and is free! Roll the dice.`, 'good');
  return state;
}

export function useJailCard(prevState) {
  let state = cloneState(prevState);
  const player = getCurrentPlayer(state);
  if (!player.inJail || player.jailCards <= 0) return state;

  player.jailCards -= 1;
  player.inJail = false;
  player.jailTurns = 0;
  if (state.rulesMode === 'official') {
    state.chanceDeck.push({
      id: `returned-jail-${Date.now()}`,
      text: 'Get Out of Jail Free! Keep this card until needed.',
      action: 'jailcard'
    });
  }
  state.log = addLog(state, `🃏 ${player.name} used a Get Out of Jail Free card!`, 'good');
  return state;
}

export function buildHouseAction(prevState, playerId, spaceId) {
  let state = cloneState(prevState);
  if (!canBuildHouse(state, playerId, spaceId)) return state;
  const space = BOARD_SPACES[spaceId];
  const player = state.players.find((p) => p.id === playerId);

  player.cash -= space.houseCost;
  player.stats.buildingsBuilt += 1;
  state.properties[spaceId].houses += 1;
  const label = state.properties[spaceId].houses === 5 ? 'a HOTEL 🏨' : `House #${state.properties[spaceId].houses} 🏠`;
  state.log = addLog(state, `🏗️ ${player.name} built ${label} on ${space.name} ($${space.houseCost}).`, 'good');
  return state;
}

export function sellHouseAction(prevState, playerId, spaceId) {
  let state = cloneState(prevState);
  if (!canSellHouse(state, playerId, spaceId)) return state;
  const space = BOARD_SPACES[spaceId];
  const player = state.players.find((p) => p.id === playerId);

  const refund = Math.floor(space.houseCost / 2);
  state.properties[spaceId].houses -= 1;
  player.cash += refund;
  state.log = addLog(state, `💰 ${player.name} sold a building on ${space.name} for $${refund}.`, 'info');
  return state;
}

export function toggleMortgageAction(prevState, playerId, spaceId) {
  let state = cloneState(prevState);
  const space = BOARD_SPACES[spaceId];
  const player = state.players.find((p) => p.id === playerId);
  const prop = state.properties[spaceId];
  if (!space || !player || !prop || prop.ownerId !== playerId) return state;

  if (!prop.mortgaged) {
    if (!canMortgage(state, playerId, spaceId)) return state;
    const val = Math.floor(space.price / 2);
    prop.mortgaged = true;
    player.cash += val;
    state.log = addLog(state, `🏦 ${player.name} mortgaged ${space.name} for $${val}.`, 'warn');
  } else {
    if (!canUnmortgage(state, playerId, spaceId)) return state;
    const cost = Math.ceil(space.price * 0.55);
    prop.mortgaged = false;
    player.cash -= cost;
    state.log = addLog(state, `✅ ${player.name} unmortgaged ${space.name} for $${cost}.`, 'good');
  }
  return state;
}

export function takeBankLoanAction(prevState, playerId) {
  let state = cloneState(prevState);
  if (state.rulesMode === 'official') return state;
  const player = state.players.find((p) => p.id === playerId);
  if (!player || player.bankrupt || (player.loans || 0) >= MAX_BANK_LOANS) return state;

  player.loans = (player.loans || 0) + 1;
  player.cash += BANK_LOAN_AMOUNT;
  state.log = addLog(
    state,
    `🏦 ${player.name} took a $${BANK_LOAN_AMOUNT} Bank Loan (repay $${BANK_LOAN_REPAY}, $15 interest/GO).`,
    'warn'
  );
  return state;
}

export function repayBankLoanAction(prevState, playerId) {
  let state = cloneState(prevState);
  const player = state.players.find((p) => p.id === playerId);
  if (!player || (player.loans || 0) <= 0 || player.cash < BANK_LOAN_REPAY) return state;

  player.loans -= 1;
  player.cash -= BANK_LOAN_REPAY;
  state.log = addLog(state, `✅ ${player.name} repaid a Bank Loan ($${BANK_LOAN_REPAY})!`, 'good');
  return state;
}

export function executeTrade(prevState, trade) {
  let state = cloneState(prevState);
  const from = state.players.find((p) => p.id === trade.fromId);
  const to = state.players.find((p) => p.id === trade.toId);
  if (!from || !to || from.bankrupt || to.bankrupt) return state;

  const offerCash = Math.max(0, Number(trade.offerCash) || 0);
  const requestCash = Math.max(0, Number(trade.requestCash) || 0);
  if (from.cash < offerCash || to.cash < requestCash) return state;

  from.cash = from.cash - offerCash + requestCash;
  to.cash = to.cash - requestCash + offerCash;

  for (const id of trade.offerProps || []) {
    if (state.properties[id]?.ownerId === from.id) {
      state.properties[id].ownerId = to.id;
    }
  }
  for (const id of trade.requestProps || []) {
    if (state.properties[id]?.ownerId === to.id) {
      state.properties[id].ownerId = from.id;
    }
  }

  const offerJC = Math.min(from.jailCards, Number(trade.offerJailCards) || 0);
  const reqJC = Math.min(to.jailCards, Number(trade.requestJailCards) || 0);
  from.jailCards = from.jailCards - offerJC + reqJC;
  to.jailCards = to.jailCards - reqJC + offerJC;

  // Rent-Immunity Free-Stay Passes
  const offerImm = Math.max(0, Math.min(3, Number(trade.offerImmunity) || 0));
  const reqImm = Math.max(0, Math.min(3, Number(trade.requestImmunity) || 0));
  if (offerImm > 0) {
    to.immunityPasses[from.id] = (to.immunityPasses[from.id] || 0) + offerImm;
  }
  if (reqImm > 0) {
    from.immunityPasses[to.id] = (from.immunityPasses[to.id] || 0) + reqImm;
  }

  state.pendingTrade = null;
  state.log = addLog(state, `🤝 Trade completed between ${from.name} and ${to.name}!`, 'special');
  return state;
}

export function setPendingTrade(prevState, trade) {
  let state = cloneState(prevState);
  const from = state.players.find((p) => p.id === trade.fromId);
  const to = state.players.find((p) => p.id === trade.toId);
  state.pendingTrade = trade;
  state.aiTradeTriedTurn = state.turnNumber;
  state.log = addLog(
    state,
    `🤝 ${from?.name || 'Player'} sent a trade offer to ${to?.name || 'player'}!`,
    'special'
  );
  return state;
}

export function declinePendingTrade(prevState) {
  let state = cloneState(prevState);
  if (!state.pendingTrade) return state;
  const from = state.players.find((p) => p.id === state.pendingTrade.fromId);
  const to = state.players.find((p) => p.id === state.pendingTrade.toId);
  state.pendingTrade = null;
  state.log = addLog(state, `${to?.name || 'Player'} declined ${from?.name || 'Player'}'s trade offer.`, 'info');
  return state;
}

export function endTurn(prevState) {
  let state = cloneState(prevState);
  if (state.phase === 'gameover') return state;

  if (state.canRollAgain) {
    state.phase = 'roll';
    state.pendingPurchase = null;
    state.log = addLog(state, `✨ ${getCurrentPlayer(state).name} rolled doubles — rolls again!`, 'good');
    return state;
  }

  let nextIdx = state.currentPlayerIndex;
  for (let i = 0; i < state.players.length; i++) {
    nextIdx = (nextIdx + 1) % state.players.length;
    if (!state.players[nextIdx].bankrupt) {
      break;
    }
  }

  state.currentPlayerIndex = nextIdx;
  state.phase = 'roll';
  state.doublesCount = 0;
  state.canRollAgain = false;
  state.pendingPurchase = null;
  state.aiThought = null;
  state.speedDieResult = null;
  state.turnNumber += 1;
  state.wealthHistory = recordWealthSnapshot(state, state.turnNumber);

  // Timed / Max-Turn Fast Tycoon Victory check
  if (state.maxTurns > 0 && state.turnNumber > state.maxTurns) {
    const alive = getActivePlayers(state);
    let best = alive[0];
    let bestWorth = -Infinity;
    alive.forEach((p) => {
      const w = getPlayerNetWorth(state, p.id);
      if (w > bestWorth) {
        bestWorth = w;
        best = p;
      }
    });
    state.phase = 'gameover';
    state.winnerId = best?.id || null;
    state.log = addLog(
      state,
      `⏱️ ${state.maxTurns}-Turn Limit Reached! 🏆 ${best?.name} WINS with $${bestWorth} Net Worth!`,
      'win'
    );
    return state;
  }

  const nextPlayer = state.players[nextIdx];
  const turnLabel =
    nextPlayer.name.trim().toLowerCase() === 'you'
      ? 'Your turn.'
      : `${nextPlayer.name}'s turn.`;
  state.log = addLog(state, `➡️ Turn ${state.turnNumber}: ${turnLabel}`, 'system');
  return state;
}

export function removePlayerFromGame(prevState, playerId) {
  if (!prevState || !playerId) return prevState;
  const idx = prevState.players.findIndex((p) => p.id === playerId);
  if (idx === -1) return prevState;

  const state = cloneState(prevState);
  const removed = state.players[idx];
  const wasCurrentTurn = idx === state.currentPlayerIndex;

  // Return all owned properties to the Bank cleanly
  for (const s of BOARD_SPACES) {
    if (isOwnable(s) && state.properties[s.id]?.ownerId === playerId) {
      state.properties[s.id] = { ownerId: null, houses: 0, mortgaged: false };
    }
  }

  // Return held Get Out of Jail Free cards to deck in Official Rules
  if (state.rulesMode === 'official' && (removed.jailCards || 0) > 0) {
    for (let i = 0; i < removed.jailCards; i++) {
      state.chanceDeck.push({
        id: `returned-leave-${Date.now()}-${i}`,
        text: 'Get Out of Jail Free! Keep this card until needed.',
        action: 'jailcard'
      });
    }
  }

  // Cancel any pending trade involving the departing player
  if (
    state.pendingTrade &&
    (state.pendingTrade.fromId === playerId || state.pendingTrade.toId === playerId)
  ) {
    state.pendingTrade = null;
  }

  // Remove the player from turn order
  state.players.splice(idx, 1);

  if (state.players.length === 0) {
    return state;
  }

  // Keep currentPlayerIndex pointing at the correct next player
  if (idx < state.currentPlayerIndex) {
    state.currentPlayerIndex -= 1;
  } else if (wasCurrentTurn) {
    state.currentPlayerIndex = state.currentPlayerIndex % state.players.length;
    if (state.players[state.currentPlayerIndex]?.bankrupt) {
      for (let i = 0; i < state.players.length; i++) {
        const cand = (state.currentPlayerIndex + i) % state.players.length;
        if (!state.players[cand].bankrupt) {
          state.currentPlayerIndex = cand;
          break;
        }
      }
    }
    state.pendingPurchase = null;
    state.activeCard = null;
    state.canRollAgain = false;
    state.doublesCount = 0;
    if (state.phase !== 'auction' && state.phase !== 'gameover') {
      state.phase = 'roll';
    }
  }

  // Clean up active auction if one is running
  if (state.auction) {
    state.auction.passedIds = state.auction.passedIds.filter((id) => id !== playerId);
    if (state.auction.highestBidderId === playerId) {
      state.auction.highestBidderId = null;
      state.auction.highestBid = 0;
    }
    const remaining = state.players.filter(
      (p) => !p.bankrupt && !state.auction.passedIds.includes(p.id)
    );
    if (
      remaining.length === 0 ||
      (remaining.length === 1 && remaining[0].id === state.auction.highestBidderId)
    ) {
      const space = BOARD_SPACES[state.auction.spaceId];
      if (state.auction.highestBidderId) {
        const winner = state.players.find((p) => p.id === state.auction.highestBidderId);
        if (winner) {
          winner.cash -= state.auction.highestBid;
          winner.stats.propertiesBought += 1;
          state.properties[space.id].ownerId = winner.id;
          state.log = addLog(
            state,
            `🎉 ${winner.name} won the auction for ${space.name} at $${state.auction.highestBid}!`,
            'good'
          );
        }
      }
      state.auction = null;
      if (state.phase !== 'gameover') state.phase = wasCurrentTurn ? 'roll' : 'decision';
    } else {
      state.auction.currentBidderIndex =
        state.auction.currentBidderIndex % state.players.length;
      for (let i = 0; i < state.players.length; i++) {
        const cand = (state.auction.currentBidderIndex + i) % state.players.length;
        const p = state.players[cand];
        if (!p.bankrupt && !state.auction.passedIds.includes(p.id)) {
          state.auction.currentBidderIndex = cand;
          break;
        }
      }
    }
  }

  state.log = addLog(
    state,
    `🚪 ${removed.name} permanently left the game. Their properties returned to the Bank.`,
    'warn'
  );

  // Check if only 1 active player remains -> declare winner
  const alive = getActivePlayers(state);
  if (alive.length === 1 && state.phase !== 'gameover') {
    state.phase = 'gameover';
    state.winnerId = alive[0].id;
    state.wealthHistory = recordWealthSnapshot(state, state.turnNumber);
    state.log = addLog(state, `🏆 ${alive[0].name} WINS MONOPOLU 3D!`, 'win');
  }

  return state;
}

export function evaluateAITrade(state, trade) {
  let aiGain = (Number(trade.offerCash) || 0) + (Number(trade.offerJailCards) || 0) * 50;
  let aiLoss = (Number(trade.requestCash) || 0) + (Number(trade.requestJailCards) || 0) * 50;

  for (const id of trade.offerProps || []) {
    const s = BOARD_SPACES[id];
    aiGain += s.price * (state.properties[id]?.mortgaged ? 0.6 : 1.15);
  }
  for (const id of trade.requestProps || []) {
    const s = BOARD_SPACES[id];
    const groupBonus = hasMonopoly(state, trade.toId, s.group) ? 1.8 : 1.2;
    aiLoss += s.price * groupBonus;
  }

  return aiGain >= aiLoss * 1.05;
}
