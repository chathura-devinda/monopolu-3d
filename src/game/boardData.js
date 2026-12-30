export const COLOR_GROUPS = {
  brown: { name: 'Brown', hex: '#8B4513', size: 2 },
  lightblue: { name: 'Light Blue', hex: '#38BDF8', size: 3 },
  pink: { name: 'Pink', hex: '#EC4899', size: 3 },
  orange: { name: 'Orange', hex: '#F97316', size: 3 },
  red: { name: 'Red', hex: '#EF4444', size: 3 },
  yellow: { name: 'Yellow', hex: '#EAB308', size: 3 },
  green: { name: 'Green', hex: '#10B981', size: 3 },
  darkblue: { name: 'Dark Blue', hex: '#3B82F6', size: 2 },
  railroad: { name: 'Railroad', hex: '#64748B', size: 4 },
  utility: { name: 'Utility', hex: '#A855F7', size: 2 }
};

/** Text colour that stays readable on a group's colour bar. */
export function inkOnGroup(group) {
  return ['lightblue', 'orange', 'yellow', 'green'].includes(group) ? '#18181b' : '#ffffff';
}

export const TOKEN_STYLES = [
  { id: 'crown', name: 'Royal Crown', color: '#F59E0B', accent: '#FEF3C7', emoji: '👑' },
  { id: 'car', name: 'GT Roadster', color: '#EF4444', accent: '#FEE2E2', emoji: '🏎️' },
  { id: 'tophat', name: 'Tycoon Hat', color: '#38BDF8', accent: '#E0F2FE', emoji: '🎩' },
  { id: 'diamond', name: 'Star Diamond', color: '#10B981', accent: '#D1FAE5', emoji: '💎' },
  { id: 'rocket', name: 'Apollo Rocket', color: '#8B5CF6', accent: '#EDE9FE', emoji: '🚀' },
  { id: 'ship', name: 'Grand Yacht', color: '#06B6D4', accent: '#CFFAFE', emoji: '⛵' },
  { id: 'trophy', name: 'Champion Cup', color: '#F97316', accent: '#FFEDD5', emoji: '🏆' },
  { id: 'knight', name: 'Chess Knight', color: '#EC4899', accent: '#FCE7F3', emoji: '♞' }
];

export const BOARD_EDITIONS = {
  classic: {
    id: 'classic',
    label: 'Classic Edition',
    flag: '🎩',
    names: {
      1: 'Mediterranean Ave',
      3: 'Baltic Ave',
      5: 'Reading Railroad',
      6: 'Oriental Ave',
      8: 'Vermont Ave',
      9: 'Connecticut Ave',
      11: 'St. Charles Pl',
      12: 'Electric Company',
      13: 'States Ave',
      14: 'Virginia Ave',
      15: 'Pennsylvania RR',
      16: 'St. James Place',
      18: 'Tennessee Ave',
      19: 'New York Ave',
      21: 'Kentucky Ave',
      23: 'Indiana Ave',
      24: 'Illinois Ave',
      25: 'B. & O. Railroad',
      26: 'Atlantic Ave',
      27: 'Ventnor Ave',
      28: 'Water Works',
      29: 'Marvin Gardens',
      31: 'Pacific Ave',
      32: 'North Carolina',
      34: 'Pennsylvania Ave',
      35: 'Short Line RR',
      37: 'Park Place',
      39: 'Boardwalk'
    }
  },
  srilanka: {
    id: 'srilanka',
    label: 'Sri Lanka Edition',
    flag: '🇱🇰',
    names: {
      1: 'Negombo Beach',
      3: 'Hikkaduwa',
      5: 'Coastal Line RR',
      6: 'Trincomalee',
      8: 'Arugam Bay',
      9: 'Mirissa Bay',
      11: 'Jaffna Fort',
      12: 'Ceylon Electric',
      13: 'Anuradhapura',
      14: 'Polonnaruwa',
      15: 'Udarata Menike',
      16: 'Horton Plains',
      18: 'Nuwara Eliya',
      19: 'Ella Rock',
      21: 'Dambulla Cave',
      23: 'Kandy Temple',
      24: 'Sigiriya Rock',
      25: 'Yal Devi Express',
      26: 'Unawatuna',
      27: 'Bentota Resort',
      28: 'Mahaweli Water',
      29: 'Galle Dutch Fort',
      31: 'Mount Lavinia',
      32: 'Cinnamon Gardens',
      34: 'Colombo Port City',
      35: 'Kelani Valley RR',
      37: 'Galle Face Green',
      39: 'Lotus Tower'
    }
  },
  global: {
    id: 'global',
    label: 'World Capitals',
    flag: '🌍',
    names: {
      1: 'Cairo',
      3: 'Athens',
      5: 'Orient Express',
      6: 'Bangkok',
      8: 'Seoul',
      9: 'Singapore',
      11: 'Rome',
      12: 'Solar Grid Co.',
      13: 'Madrid',
      14: 'Amsterdam',
      15: 'Eurostar Rail',
      16: 'Toronto',
      18: 'Sydney',
      19: 'Dubai Marina',
      21: 'Berlin',
      23: 'Paris Champs',
      24: 'London Mayfair',
      25: 'Shinkansen RR',
      26: 'Zurich',
      27: 'Monaco',
      28: 'Alpine Water',
      29: 'Geneva',
      31: 'Hong Kong',
      32: 'San Francisco',
      34: 'Manhattan NYC',
      35: 'Trans-Pacific RR',
      37: 'Tokyo Ginza',
      39: 'Monte Carlo'
    }
  }
};

export const BOARD_SPACES = [
  { id: 0, name: 'GO', type: 'go', subtitle: 'COLLECT $200' },
  { id: 1, name: 'Mediterranean Ave', type: 'property', group: 'brown', price: 60, houseCost: 50, rent: [2, 10, 30, 90, 160, 250] },
  { id: 2, name: 'Community Chest', type: 'chest' },
  { id: 3, name: 'Baltic Ave', type: 'property', group: 'brown', price: 60, houseCost: 50, rent: [4, 20, 60, 180, 320, 450] },
  { id: 4, name: 'Income Tax', type: 'tax', amount: 200 },
  { id: 5, name: 'Reading Railroad', type: 'railroad', group: 'railroad', price: 200 },
  { id: 6, name: 'Oriental Ave', type: 'property', group: 'lightblue', price: 100, houseCost: 50, rent: [6, 30, 90, 270, 400, 550] },
  { id: 7, name: 'Chance', type: 'chance' },
  { id: 8, name: 'Vermont Ave', type: 'property', group: 'lightblue', price: 100, houseCost: 50, rent: [6, 30, 90, 270, 400, 550] },
  { id: 9, name: 'Connecticut Ave', type: 'property', group: 'lightblue', price: 120, houseCost: 50, rent: [8, 40, 100, 300, 450, 600] },
  { id: 10, name: 'Jail / Visiting', type: 'jail' },
  { id: 11, name: 'St. Charles Pl', type: 'property', group: 'pink', price: 140, houseCost: 100, rent: [10, 50, 150, 450, 625, 750] },
  { id: 12, name: 'Electric Company', type: 'utility', group: 'utility', price: 150 },
  { id: 13, name: 'States Ave', type: 'property', group: 'pink', price: 140, houseCost: 100, rent: [10, 50, 150, 450, 625, 750] },
  { id: 14, name: 'Virginia Ave', type: 'property', group: 'pink', price: 160, houseCost: 100, rent: [12, 60, 180, 500, 700, 900] },
  { id: 15, name: 'Pennsylvania RR', type: 'railroad', group: 'railroad', price: 200 },
  { id: 16, name: 'St. James Place', type: 'property', group: 'orange', price: 180, houseCost: 100, rent: [14, 70, 200, 550, 750, 950] },
  { id: 17, name: 'Community Chest', type: 'chest' },
  { id: 18, name: 'Tennessee Ave', type: 'property', group: 'orange', price: 180, houseCost: 100, rent: [14, 70, 200, 550, 750, 950] },
  { id: 19, name: 'New York Ave', type: 'property', group: 'orange', price: 200, houseCost: 100, rent: [16, 80, 220, 600, 800, 1000] },
  { id: 20, name: 'Free Parking', type: 'parking' },
  { id: 21, name: 'Kentucky Ave', type: 'property', group: 'red', price: 220, houseCost: 150, rent: [18, 90, 250, 700, 875, 1050] },
  { id: 22, name: 'Chance', type: 'chance' },
  { id: 23, name: 'Indiana Ave', type: 'property', group: 'red', price: 220, houseCost: 150, rent: [18, 90, 250, 700, 875, 1050] },
  { id: 24, name: 'Illinois Ave', type: 'property', group: 'red', price: 240, houseCost: 150, rent: [20, 100, 300, 750, 925, 1100] },
  { id: 25, name: 'B. & O. Railroad', type: 'railroad', group: 'railroad', price: 200 },
  { id: 26, name: 'Atlantic Ave', type: 'property', group: 'yellow', price: 260, houseCost: 150, rent: [22, 110, 330, 800, 975, 1150] },
  { id: 27, name: 'Ventnor Ave', type: 'property', group: 'yellow', price: 260, houseCost: 150, rent: [22, 110, 330, 800, 975, 1150] },
  { id: 28, name: 'Water Works', type: 'utility', group: 'utility', price: 150 },
  { id: 29, name: 'Marvin Gardens', type: 'property', group: 'yellow', price: 280, houseCost: 150, rent: [24, 120, 360, 850, 1025, 1200] },
  { id: 30, name: 'Go To Jail', type: 'gotojail' },
  { id: 31, name: 'Pacific Ave', type: 'property', group: 'green', price: 300, houseCost: 200, rent: [26, 130, 390, 900, 1100, 1275] },
  { id: 32, name: 'North Carolina', type: 'property', group: 'green', price: 300, houseCost: 200, rent: [26, 130, 390, 900, 1100, 1275] },
  { id: 33, name: 'Community Chest', type: 'chest' },
  { id: 34, name: 'Pennsylvania Ave', type: 'property', group: 'green', price: 320, houseCost: 200, rent: [28, 150, 450, 1000, 1200, 1400] },
  { id: 35, name: 'Short Line RR', type: 'railroad', group: 'railroad', price: 200 },
  { id: 36, name: 'Chance', type: 'chance' },
  { id: 37, name: 'Park Place', type: 'property', group: 'darkblue', price: 350, houseCost: 200, rent: [35, 175, 500, 1100, 1300, 1500] },
  { id: 38, name: 'Luxury Tax', type: 'tax', amount: 100 },
  { id: 39, name: 'Boardwalk', type: 'property', group: 'darkblue', price: 400, houseCost: 200, rent: [50, 200, 600, 1400, 1700, 2000] }
];

export const CHANCE_CARDS = [
  { id: 'c1', text: 'Advance to GO! Collect $200.', action: 'move', target: 0 },
  { id: 'c2', text: 'Advance to Boardwalk!', action: 'move', target: 39 },
  { id: 'c3', text: 'Advance to Illinois Ave. If you pass GO, collect $200.', action: 'move', target: 24 },
  { id: 'c4', text: 'Advance to St. Charles Place. If you pass GO, collect $200.', action: 'move', target: 11 },
  { id: 'c5', text: 'Advance to nearest Railroad!', action: 'nearest', targetType: 'railroad' },
  { id: 'c6', text: 'Bank pays you dividend of $50.', action: 'cash', amount: 50 },
  { id: 'c7', text: 'Get Out of Jail Free! Keep this card until needed.', action: 'jailcard' },
  { id: 'c8', text: 'Go Back 3 Spaces.', action: 'moveRel', delta: -3 },
  { id: 'c9', text: 'Go directly to Jail! Do not pass GO, do not collect $200.', action: 'jail' },
  { id: 'c10', text: 'Make general repairs: $25 per house, $100 per hotel.', action: 'repairs', house: 25, hotel: 100 },
  { id: 'c11', text: 'Speeding fine: Pay $15.', action: 'cash', amount: -15 },
  { id: 'c12', text: 'You have been elected Chairman of the Board. Pay each player $50.', action: 'payEach', amount: 50 },
  { id: 'c13', text: 'Your building loan matures! Collect $150.', action: 'cash', amount: 150 },
  { id: 'c14', text: 'Take a trip to Reading Railroad. If you pass GO, collect $200.', action: 'move', target: 5 }
];

export const CHEST_CARDS = [
  { id: 'cc1', text: 'Advance to GO! Collect $200.', action: 'move', target: 0 },
  { id: 'cc2', text: 'Bank error in your favor! Collect $200.', action: 'cash', amount: 200 },
  { id: 'cc3', text: "Doctor's fees. Pay $50.", action: 'cash', amount: -50 },
  { id: 'cc4', text: 'From sale of stock you get $50.', action: 'cash', amount: 50 },
  { id: 'cc5', text: 'Get Out of Jail Free! Keep this card until needed.', action: 'jailcard' },
  { id: 'cc6', text: 'Go directly to Jail! Do not pass GO, do not collect $200.', action: 'jail' },
  { id: 'cc7', text: 'Grand Opera Night! Collect $50 from every player.', action: 'collectEach', amount: 50 },
  { id: 'cc8', text: 'Holiday Fund matures! Receive $100.', action: 'cash', amount: 100 },
  { id: 'cc9', text: 'Income tax refund! Collect $20.', action: 'cash', amount: 20 },
  { id: 'cc10', text: 'Life insurance matures! Collect $100.', action: 'cash', amount: 100 },
  { id: 'cc11', text: 'Hospital fees. Pay $100.', action: 'cash', amount: -100 },
  { id: 'cc12', text: 'School fees. Pay $50.', action: 'cash', amount: -50 },
  { id: 'cc13', text: 'Receive $25 consultancy fee.', action: 'cash', amount: 25 },
  { id: 'cc14', text: 'Street repairs: $40 per house, $115 per hotel.', action: 'repairs', house: 40, hotel: 115 },
  { id: 'cc15', text: 'You won second prize in a beauty contest! Collect $10.', action: 'cash', amount: 10 },
  { id: 'cc16', text: 'You inherit $100!', action: 'cash', amount: 100 }
];

let currentAppliedEdition = 'classic';

export function applyBoardEdition(editionId = 'classic') {
  const ed = BOARD_EDITIONS[editionId] || BOARD_EDITIONS.classic;
  Object.entries(ed.names).forEach(([idStr, newName]) => {
    const idx = Number(idStr);
    if (BOARD_SPACES[idx]) {
      BOARD_SPACES[idx].name = newName;
    }
  });

  const c2 = CHANCE_CARDS.find((c) => c.id === 'c2');
  if (c2) c2.text = `Advance to ${BOARD_SPACES[39].name}!`;
  const c3 = CHANCE_CARDS.find((c) => c.id === 'c3');
  if (c3) c3.text = `Advance to ${BOARD_SPACES[24].name}. If you pass GO, collect $200.`;
  const c4 = CHANCE_CARDS.find((c) => c.id === 'c4');
  if (c4) c4.text = `Advance to ${BOARD_SPACES[11].name}. If you pass GO, collect $200.`;
  const c14 = CHANCE_CARDS.find((c) => c.id === 'c14');
  if (c14) c14.text = `Take a trip to ${BOARD_SPACES[5].name}. If you pass GO, collect $200.`;

  const changed = currentAppliedEdition !== ed.id;
  currentAppliedEdition = ed.id;
  return changed;
}

export function isOwnable(space) {
  return space.type === 'property' || space.type === 'railroad' || space.type === 'utility';
}
