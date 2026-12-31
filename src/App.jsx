import React, { useEffect, useRef, useState, useCallback, lazy, Suspense } from 'react';
import {
  Dices,
  Home,
  Handshake,
  Volume2,
  VolumeX,
  Camera,
  RotateCcw,
  ShieldAlert,
  Gavel,
  Trophy,
  Sparkles,
  CheckCircle2,
  Wifi,
  TrendingUp,
  Music,
  Mic,
  Palette,
  MessageCircle,
  Send,
  QrCode,
  LogOut
} from 'lucide-react';
import { BoardScene, MIN_SHAKE_MS } from './engine/BoardScene';
import { createThrowSpec, planThrow } from './engine/diceThrow';
import {
  BOARD_SPACES,
  BOARD_EDITIONS,
  COLOR_GROUPS,
  applyBoardEdition,
  isOwnable
} from './game/boardData';
import {
  createInitialGameState,
  getCurrentPlayer,
  getPlayerNetWorth,
  rollDiceAndMove,
  buyPendingProperty,
  startAuction,
  placeAuctionBid,
  passAuction,
  resolveActiveCard,
  payJailBail,
  useJailCard,
  buildHouseAction,
  sellHouseAction,
  toggleMortgageAction,
  takeBankLoanAction,
  repayBankLoanAction,
  executeTrade,
  setPendingTrade,
  declinePendingTrade,
  endTurn,
  removePlayerFromGame
} from './game/monopolyEngine';
import {
  AI_PROFILES,
  decideJailAction,
  decideBuyOrAuction,
  decideAuctionBid,
  decideBuildHouse,
  decideUnmortgage,
  generateProactiveTrade
} from './game/aiEngine';
import { soundEngine } from './game/soundEngine';
import { buzz } from './game/haptics';
import {
  buildRoomWsUrl,
  clearRoomSession,
  clearTabActiveMode,
  generateRoomCode,
  getDefaultWsUrl,
  getOrCreateClientId,
  getTabActiveMode,
  loadPhoneSession,
  loadRoomSession,
  saveRoomSession,
  setTabActiveMode
} from './game/network';
import DeedCard from './components/DeedCard';
import LobbyModal from './components/LobbyModal';
import StartScreen from './components/StartScreen';
import PropertyModal from './components/PropertyModal';
import TradeModal from './components/TradeModal';
import AuctionModal from './components/AuctionModal';
import StatsModal, { computeMVPAwards } from './components/StatsModal';
import QRJoinPanel from './components/QRJoinPanel';

const MobileController = lazy(() => import('./components/MobileController'));
const OmiGame = lazy(() => import('./components/OmiGame'));

const AUTOSAVE_KEY = 'monopolu3d_autosave_v2';

// A moment to read the dice before the token sets off
const READ_DICE_MS = 420;
const FULL_SHAKE_MS = 1300;

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const QUICK_TAUNTS = [
  '🎲 Your turn!',
  '🤝 Trade?',
  '💸 Pay up!',
  '👏 Nice roll!',
  '😬 Ouch!',
  '🏆 GG!'
];

function formatTimeShort(ts) {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

const THEMES = [
  { id: 'casino', label: 'Casino' },
  { id: 'neon', label: 'Neon' },
  { id: 'daylight', label: 'Day' }
];

function DesktopHostApp({ onOpenPhoneController, onOpenCardGame }) {
  const canvasRef = useRef(null);
  const sceneRef = useRef(null);
  const wsRef = useRef(null);
  const onlineRoomRef = useRef(null);

  // `gameStateRef` is the real game: rules run on it and it is updated the instant something happens.
  // `gameState` is what the table shows. It catches up only once the dice and tokens have come to
  // rest (see applyState), so the HUD never gives away a result before the board does.
  const gameStateRef = useRef(null);
  const [gameState, setGameState] = useState(null);
  const pendingViewsRef = useRef([]);
  const presentingRef = useRef(false);
  const presentRunRef = useRef(0);
  const phoneQueueRef = useRef([]);
  const [busy, setBusy] = useState(false);
  const [diceShown, setDiceShown] = useState([1, 1]);
  const [preGameScreen, setPreGameScreen] = useState('start'); // 'start' | 'lobby'
  const [lobbyInit, setLobbyInit] = useState({ mode: 'qr', edition: 'classic' });

  const [showQRModal, setShowQRModal] = useState(false);
  const [savedMatch, setSavedMatch] = useState(() => {
    try {
      const raw = localStorage.getItem(AUTOSAVE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });

  const [selectedSpaceId, setSelectedSpaceId] = useState(null);
  const topBarRef = useRef(null);
  const dockRef = useRef(null);
  const playerCardsRef = useRef(null);
  const [showProperties, setShowProperties] = useState(false);
  const [showTrade, setShowTrade] = useState(false);
  const [tradeDraft, setTradeDraft] = useState(null);
  const [showStats, setShowStats] = useState(false);
  const [showTaunts, setShowTaunts] = useState(false);
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const [showLog, setShowLog] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth > 1100 : true
  );
  const [chatText, setChatText] = useState('');
  const [chatTargetId, setChatTargetId] = useState('');
  const [chatMessages, setChatMessages] = useState([]);
  const [logFilter, setLogFilter] = useState('all'); // 'all' | 'chat' | 'deals'
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const showLogRef = useRef(true);

  const [muted, setMuted] = useState(false);
  const [musicOn, setMusicOn] = useState(false);
  const [voiceOn, setVoiceOn] = useState(false);
  const [themeId, setThemeId] = useState('casino');
  const [cameraMode, setCameraMode] = useState('overview');
  const [shaking, setShaking] = useState(false);
  const shakeStartRef = useRef(null);
  const diceControlsRef = useRef({});

  // Online multiplayer state
  const [onlineRoom, setOnlineRoom] = useState(null);
  const [onlinePlayers, setOnlinePlayers] = useState([]);
  const [onlineStatus, setOnlineStatus] = useState('');
  const [wsConnected, setWsConnected] = useState(false);
  const [savedRoomSession, setSavedRoomSession] = useState(() => loadRoomSession());

  const clientIdRef = useRef(getOrCreateClientId());
  const activeSessionMetaRef = useRef(null);
  const manualRoomLeaveRef = useRef(false);
  const wsReconnectTimerRef = useRef(null);
  const wsReconnectAttemptRef = useRef(0);
  const lastWsPongRef = useRef(Date.now());

  useEffect(() => {
    onlineRoomRef.current = onlineRoom;
  }, [onlineRoom]);

  // Floating event announcement banner
  const [eventBanner, setEventBanner] = useState(null);
  const lastBannerIdRef = useRef(null);

  // Mount Three.js 3D board
  useEffect(() => {
    if (!canvasRef.current) return;
    const board = new BoardScene(canvasRef.current, {
      onTileSelect: (spaceId) => {
        if (isOwnable(BOARD_SPACES[spaceId])) soundEngine.card();
        setSelectedSpaceId(spaceId);
      },
      onDiceGrab: () => diceControlsRef.current.begin(),
      onDiceRelease: (gesture) => diceControlsRef.current.release(gesture),
      onDiceRattle: (energy) => {
        soundEngine.diceRattle(energy);
        if (shakeStartRef.current !== null) buzz(12);
      },
      onDiceImpact: ({ surface, strength }) => {
        soundEngine.diceImpact(surface, strength);
        if (strength > 0.2) buzz(Math.round(6 + strength * 24));
      },
      onTokenStep: ({ spaceId, isLast }) => {
        soundEngine.tokenStep(isLast);
        if (spaceId === 0 && gameStateRef.current?.lastMove?.passedGo) soundEngine.cash();
      }
    });
    sceneRef.current = board;
    return () => {
      board.dispose();
      sceneRef.current = null;
    };
  }, []);

  useEffect(() => {
    sceneRef.current?.setSelectedSpace(selectedSpaceId);
  }, [selectedSpaceId]);

  useEffect(() => {
    sceneRef.current?.setRightPanelOpen(Boolean(gameState && showLog));
    showLogRef.current = showLog;
    if (showLog) {
      setUnreadChatCount(0);
    }
  }, [gameState, showLog]);

  // Tell the camera how much of the window the bars cover. The dock grows and shrinks with the
  // available actions, so allow for its tallest size rather than moving the view every turn.
  const inGame = Boolean(gameState);
  useEffect(() => {
    if (!inGame) return undefined;
    let width = 0;
    let tallestDock = 0;
    const measure = () => {
      if (!topBarRef.current || !dockRef.current) return;
      if (window.innerWidth !== width) {
        width = window.innerWidth;
        tallestDock = 0;
      }
      tallestDock = Math.max(tallestDock, window.innerHeight - dockRef.current.getBoundingClientRect().top);
      // On narrow windows the player cards run across the top instead of down the side
      const cards = playerCardsRef.current?.getBoundingClientRect();
      const top = cards && cards.width > window.innerWidth * 0.6 ? cards : topBarRef.current.getBoundingClientRect();
      sceneRef.current?.setHudInsets(top.bottom, tallestDock);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(topBarRef.current);
    observer.observe(dockRef.current);
    if (playerCardsRef.current) observer.observe(playerCardsRef.current);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [inGame]);

  /** Play one state out on the board: shake, throw, read the dice, walk. */
  const performOnBoard = async (state, extra) => {
    const scene = sceneRef.current;
    if (!scene) return;
    if (extra?.dice) {
      await scene.throwDice(extra.throw || createThrowSpec(), extra.dice);
      setDiceShown(extra.dice);
      const [d1, d2] = extra.dice;
      scene.announceRoll(d1 === d2 ? `${d1 + d2} — Doubles!` : String(d1 + d2));
      await pause(READ_DICE_MS);
    }
    await scene.walkTokens(state);
  };

  /** Sounds for where a move ended up, played as it is revealed. */
  const playArrival = (prev, next) => {
    if (next.phase === 'gameover') {
      if (prev?.phase !== 'gameover') soundEngine.win();
      return;
    }
    if (!prev) return;
    const jailed = next.players.some((p) => p.inJail && !prev.players.find((q) => q.id === p.id)?.inJail);
    if (jailed) {
      soundEngine.jail();
      buzz([0, 60, 60, 180]);
    } else if (next.phase === 'card' && prev.phase !== 'card') {
      soundEngine.card();
    } else if (next.lastRentFlight && next.lastRentFlight.timestamp !== prev.lastRentFlight?.timestamp) {
      soundEngine.cash();
    }
  };

  const drainViews = async () => {
    if (presentingRef.current) return;
    presentingRef.current = true;
    const run = presentRunRef.current;
    let shown = null;
    while (pendingViewsRef.current.length) {
      const { state, extra, prev } = pendingViewsRef.current.shift();
      if (state.edition) applyBoardEdition(state.edition);
      if (extra?.dice || (sceneRef.current?.estimateWalkMs(state) ?? 0) > 0) {
        setBusy(true);
        await performOnBoard(state, extra);
        if (run !== presentRunRef.current) return; // left the game meanwhile
      }
      if (sceneRef.current) {
        // Your own deeds lie nearest you; on a shared screen that is the first person playing
        const me = state.players.find((p) => p.id === onlineRoomRef.current?.myPlayerId);
        sceneRef.current.viewerId = (me || state.players.find((p) => !p.isAI))?.id ?? null;
        sceneRef.current.syncState(state);
      }
      playArrival(prev, state);
      setGameState(state);
      shown = state;
    }
    presentingRef.current = false;
    setBusy(false);
    if (shown) setDiceShown(shown.dice);
    // Phones may act a moment before this screen finishes; those taps were held, not dropped
    while (phoneQueueRef.current.length && !presentingRef.current) {
      const { playerId, action, payload } = phoneQueueRef.current.shift();
      handlePhoneAction(playerId, action, payload);
    }
  };

  /** Make `next` the real game state now, and show it when the board has caught up. */
  const applyState = (next, extra = null) => {
    const prev = gameStateRef.current;
    gameStateRef.current = next;
    // Saved before the dice land, so reloading cannot undo a roll
    if (!onlineRoomRef.current) {
      try {
        if (next.phase === 'gameover') {
          localStorage.removeItem(AUTOSAVE_KEY);
          setSavedMatch(null);
        } else {
          localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(next));
          setSavedMatch(next);
        }
      } catch {
        // Ignore storage quota errors
      }
    }
    pendingViewsRef.current.push({ state: next, extra, prev });
    drainViews();
  };

  const resetBoard = () => {
    presentRunRef.current += 1;
    presentingRef.current = false;
    pendingViewsRef.current = [];
    phoneQueueRef.current = [];
    shakeStartRef.current = null;
    setShaking(false);
    setBusy(false);
    gameStateRef.current = null;
    sceneRef.current?.resetTokens();
  };

  const startGame = (initial) => {
    resetBoard();
    applyBoardEdition(initial.edition || 'classic');
    sceneRef.current?.refreshTileTextures();
    applyState(initial);
  };

  // Event Banner + Voice Announcer
  useEffect(() => {
    const latest = gameState?.log?.[0];
    if (!latest || latest.id === lastBannerIdRef.current) return;
    lastBannerIdRef.current = latest.id;
    const isHighlight =
      latest.type === 'good' ||
      latest.type === 'warn' ||
      latest.type === 'danger' ||
      latest.type === 'special' ||
      latest.type === 'win';
    if (!isHighlight) return;
    setEventBanner(latest);
    soundEngine.announce(latest.text);
  }, [gameState?.log]);

  // Timed on its own, so the next log line cannot cancel it and leave the banner up
  useEffect(() => {
    if (!eventBanner) return undefined;
    const timer = setTimeout(() => setEventBanner(null), 3200);
    return () => clearTimeout(timer);
  }, [eventBanner]);

  // Audio & Theme toggles
  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    soundEngine.setMuted(next);
  };

  const toggleMusic = () => {
    const next = !musicOn;
    setMusicOn(next);
    soundEngine.setMusicEnabled(next);
  };

  const toggleVoice = () => {
    const next = !voiceOn;
    setVoiceOn(next);
    soundEngine.setVoiceEnabled(next);
    if (next) soundEngine.announce('Voice announcer activated!');
  };

  const switchTheme = () => {
    const idx = THEMES.findIndex((t) => t.id === themeId);
    const next = THEMES[(idx + 1) % THEMES.length].id;
    setThemeId(next);
    sceneRef.current?.setTheme(next);
  };

  const cycleCamera = (mode) => {
    setCameraMode(mode);
    sceneRef.current?.setCameraMode(mode);
  };

  // Apply a move here and send it to everyone else in the room
  const commitState = (nextState, extra = null) => {
    const room = onlineRoomRef.current;
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN && room) {
      // Phones have no board, so tell them how long this screen will take to show the move
      const walkMs = sceneRef.current?.estimateWalkMs(nextState) ?? 0;
      const timing = { ...(extra?.timing || { rollMs: 0 }), walkMs };
      wsRef.current.send(
        JSON.stringify({ type: 'sync_state', roomCode: room.code, state: nextState, extra: { ...extra, timing } })
      );
    }
    applyState(nextState, extra);
  };

  /** Put one message on the table: sound, speech bubble, chat list and activity log. */
  const showChat = (entry) => {
    const speaker = gameStateRef.current?.players.find((p) => p.id === entry.playerId);
    const color = entry.playerColor || speaker?.color || '#1d6b4a';
    const to = entry.targetName ? `@${entry.targetName}` : '';
    soundEngine.taunt();
    sceneRef.current?.spawnSpeechBubble(entry.playerId, `${to} ${entry.text}`.trim(), entry.playerName, color);
    setChatMessages((prev) =>
      prev.some((m) => m.id === entry.id)
        ? prev
        : [...prev, { ...entry, playerColor: color, playerEmoji: entry.playerEmoji || speaker?.emoji }].slice(-50)
    );
    const st = gameStateRef.current;
    if (!st) return;
    const line = `💬 ${entry.playerName}${to ? ` → ${to}` : ''}: "${entry.text}"`;
    applyState({ ...st, log: [{ id: entry.id, text: line, type: 'chat' }, ...st.log].slice(0, 80) });
  };

  /** Who a message typed on this screen is from. Not simply whoever's turn it is. */
  const chatSender = () => {
    const tableHost = { id: '__HOST_DISPLAY__', name: 'Table Host', color: '#1d6b4a', emoji: '🎩' };
    const { players, currentPlayerIndex } = gameState;
    // The shared screen in a phone game belongs to no single player
    if (onlineRoom) return players.find((p) => p.id === onlineRoom.myPlayerId) || tableHost;
    // One shared computer: the human whose turn it is, or the last one before an AI's turn
    for (let back = 0; back < players.length; back++) {
      const p = players[(currentPlayerIndex - back + players.length) % players.length];
      if (!p.isAI && !p.bankrupt) return p;
    }
    return players.find((p) => !p.isAI) || tableHost;
  };

  // Send a chat message, @mention or quick reaction, with a speech bubble over the table
  const sendTaunt = (rawText, explicitKind = 'chat') => {
    if (!gameState || !String(rawText || '').trim()) return;
    const clean = String(rawText).trim().slice(0, 140);
    const sender = chatSender();
    const targetPlayer = chatTargetId ? gameState.players.find((p) => p.id === chatTargetId) : null;
    const entry = {
      id: `m_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      playerId: sender.id,
      playerName: sender.name,
      playerColor: sender.color || '#1d6b4a',
      playerEmoji: sender.emoji || '💬',
      targetId: targetPlayer?.id || null,
      targetName: targetPlayer?.name || null,
      kind: explicitKind,
      text: clean,
      ts: Date.now()
    };

    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN && onlineRoom) {
      wsRef.current.send(
        JSON.stringify({
          type: 'chat_message',
          roomCode: onlineRoom.code,
          ...entry
        })
      );
      // The room sends it back to everyone, this screen included, and it is shown then
    } else {
      showChat(entry);

      // Fun AI tabletop banter when a human directly @mentions an AI opponent in Local mode!
      if (targetPlayer?.isAI && !targetPlayer.bankrupt) {
        setTimeout(() => {
          if (!gameStateRef.current) return;
          const lower = clean.toLowerCase();
          const replyText = lower.includes('trade') || lower.includes('deal')
            ? 'Make me a fair offer in the Trade menu and I might consider it.'
            : lower.includes('pay') || lower.includes('rent')
            ? 'My cash reserves are ready. Watch out for my monopolies!'
            : 'Keep rolling — the board belongs to the patient tycoon.';
          const aiReply = {
            id: `m_ai_${Date.now().toString(36)}`,
            playerId: targetPlayer.id,
            playerName: targetPlayer.name,
            playerColor: targetPlayer.color || '#1d5fa7',
            playerEmoji: targetPlayer.emoji || '🤖',
            targetId: sender.id,
            targetName: sender.name,
            kind: 'chat',
            text: replyText,
            ts: Date.now()
          };
          showChat(aiReply);
        }, 900);
      }
    }

    setChatText('');
    setShowTaunts(false);
  };

  // Online WS handlers (with silent auto-reconnect, 12s ping keepalive & wake-up recovery)
  const scheduleHostOrGuestReconnect = useCallback((immediate = false) => {
    if (manualRoomLeaveRef.current || !activeSessionMetaRef.current) return;
    if (wsReconnectTimerRef.current) {
      clearTimeout(wsReconnectTimerRef.current);
      wsReconnectTimerRef.current = null;
    }
    const delay = immediate
      ? 80
      : Math.min(5000, 600 * Math.pow(1.6, Math.min(wsReconnectAttemptRef.current, 6)));
    wsReconnectAttemptRef.current += 1;
    wsReconnectTimerRef.current = setTimeout(() => {
      const meta = activeSessionMetaRef.current;
      if (!manualRoomLeaveRef.current && meta) {
        reconnectUsingSessionMeta(meta);
      }
    }, delay);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const connectWS = (serverUrl, onOpen, baseUrlForSession = null) => {
    try {
      manualRoomLeaveRef.current = false;
      if (wsReconnectTimerRef.current) {
        clearTimeout(wsReconnectTimerRef.current);
        wsReconnectTimerRef.current = null;
      }
      if (wsRef.current) {
        const prev = wsRef.current;
        wsRef.current = null;
        prev.onclose = null;
        prev.onerror = null;
        try {
          prev.close();
        } catch {
          // Ignore
        }
      }
      if (!onlineRoomRef.current) {
        setOnlineStatus('Connecting to multiplayer server...');
      }
      const ws = new WebSocket(serverUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (wsRef.current !== ws) return;
        wsReconnectAttemptRef.current = 0;
        lastWsPongRef.current = Date.now();
        setWsConnected(true);
        setOnlineStatus('');
        onOpen(ws);
      };
      ws.onerror = () => {
        if (wsRef.current !== ws) return;
        if (!onlineRoomRef.current) {
          setOnlineStatus('Could not connect. Check server or network.');
        }
      };
      ws.onclose = () => {
        if (wsRef.current !== ws) return;
        setWsConnected(false);
        if (!manualRoomLeaveRef.current && activeSessionMetaRef.current) {
          scheduleHostOrGuestReconnect(false);
        }
      };
      ws.onmessage = (evt) => {
        if (wsRef.current !== ws) return;
        lastWsPongRef.current = Date.now();
        const msg = JSON.parse(evt.data);
        if (msg.type === 'pong') return;

        if (msg.type === 'party_room_created') {
          const roomObj = {
            code: msg.roomCode,
            isHost: true,
            isPartyMode: true,
            lanIp: msg.lanIp,
            myPlayerId: '__HOST_DISPLAY__'
          };
          onlineRoomRef.current = roomObj;
          setOnlineRoom(roomObj);
          setOnlinePlayers(msg.players || []);
          setOnlineStatus('');
          const session = {
            roomCode: msg.roomCode,
            role: 'party_host',
            serverUrl: baseUrlForSession || getDefaultWsUrl(),
            playerId: '__HOST_DISPLAY__'
          };
          activeSessionMetaRef.current = session;
          saveRoomSession(session);
          setSavedRoomSession(session);
          setTabActiveMode('online');
        } else if (msg.type === 'room_created') {
          const roomObj = {
            code: msg.roomCode,
            isHost: true,
            isPartyMode: false,
            lanIp: msg.lanIp,
            myPlayerId: msg.playerId
          };
          onlineRoomRef.current = roomObj;
          setOnlineRoom(roomObj);
          setOnlinePlayers(msg.players);
          setOnlineStatus('');
          const hostPlayer = (msg.players || []).find((p) => p.id === msg.playerId);
          const session = {
            roomCode: msg.roomCode,
            role: 'online_host',
            serverUrl: baseUrlForSession || getDefaultWsUrl(),
            playerId: msg.playerId,
            name: hostPlayer?.name || 'Host',
            tokenId: hostPlayer?.tokenId || 'crown'
          };
          activeSessionMetaRef.current = session;
          saveRoomSession(session);
          setSavedRoomSession(session);
          setTabActiveMode('online');
        } else if (msg.type === 'room_rejoined') {
          const roomObj = {
            code: msg.roomCode,
            isHost: true,
            isPartyMode: Boolean(msg.isPartyMode),
            lanIp: msg.lanIp,
            myPlayerId: msg.playerId || '__HOST_DISPLAY__'
          };
          onlineRoomRef.current = roomObj;
          setOnlineRoom(roomObj);
          setOnlinePlayers(msg.players || []);
          if (Array.isArray(msg.chatHistory)) setChatMessages(msg.chatHistory);
          setOnlineStatus('');
          setTabActiveMode('online');

          // If host still has live gameState in memory (Wi-Fi blip), re-push authoritative state;
          // otherwise (accidental F5 refresh / reopened tab), restore from server's lastState!
          if (gameStateRef.current) {
            ws.send(
              JSON.stringify({
                type: 'sync_state',
                roomCode: msg.roomCode,
                state: gameStateRef.current
              })
            );
          } else if (msg.state) {
            startGame(msg.state);
          }
        } else if (msg.type === 'room_joined') {
          const isHost = Boolean(msg.isHost);
          const roomObj = {
            code: msg.roomCode,
            isHost,
            isPartyMode: Boolean(msg.isPartyMode),
            myPlayerId: msg.playerId
          };
          onlineRoomRef.current = roomObj;
          setOnlineRoom(roomObj);
          setOnlinePlayers(msg.players || []);
          if (Array.isArray(msg.chatHistory)) setChatMessages(msg.chatHistory);
          setOnlineStatus('');
          const me = (msg.players || []).find((p) => p.id === msg.playerId);
          const session = {
            roomCode: msg.roomCode,
            role: isHost ? 'online_host' : 'online_guest',
            serverUrl: baseUrlForSession || activeSessionMetaRef.current?.serverUrl || getDefaultWsUrl(),
            playerId: msg.playerId,
            name: me?.name || activeSessionMetaRef.current?.name || 'Player',
            tokenId: me?.tokenId || activeSessionMetaRef.current?.tokenId || 'crown'
          };
          activeSessionMetaRef.current = session;
          saveRoomSession(session);
          setSavedRoomSession(session);
          setTabActiveMode('online');

          if (msg.state) {
            // After a short drop the board is still set up, so just catch it up
            if (gameStateRef.current) applyState(msg.state);
            else startGame(msg.state);
          }
        } else if (msg.type === 'room_update') {
          setOnlinePlayers(msg.players);
        } else if (msg.type === 'player_action') {
          handlePhoneAction(msg.playerId, msg.action, msg.payload || {});
        } else if (msg.type === 'player_left_permanently') {
          const room = onlineRoomRef.current;
          const st = gameStateRef.current;
          if (room?.isHost && st) {
            const next = removePlayerFromGame(st, msg.playerId);
            if (next !== st) {
              commitState(next);
            }
          }
        } else if (msg.type === 'room_closed') {
          manualRoomLeaveRef.current = true;
          activeSessionMetaRef.current = null;
          clearRoomSession();
          clearTabActiveMode();
          setSavedRoomSession(null);
          setOnlineRoom(null);
          setOnlinePlayers([]);
          resetBoard();
          setGameState(null);
          setPreGameScreen('start');
          setOnlineStatus(msg.message || 'Room closed.');
        } else if (msg.type === 'error') {
          if (msg.code === 'ROOM_NOT_FOUND') {
            manualRoomLeaveRef.current = true;
            activeSessionMetaRef.current = null;
            clearRoomSession();
            clearTabActiveMode();
            setSavedRoomSession(null);
            setOnlineRoom(null);
            setOnlinePlayers([]);
          }
          setOnlineStatus(msg.message);
        } else if (msg.type === 'game_started') {
          startGame(msg.state);
        } else if (msg.type === 'sync_state') {
          applyState(msg.state, msg.extra);
        } else if (msg.type === 'chat_message' || msg.type === 'chat_taunt') {
          const entry = msg.message || {
            id: `m_${Date.now()}_${Math.random()}`,
            playerId: msg.playerId,
            playerName: msg.playerName || 'Player',
            text: msg.text,
            ts: Date.now()
          };
          showChat(entry);

          const myId = onlineRoomRef.current?.myPlayerId;
          if (!showLogRef.current && entry.playerId !== myId) {
            setUnreadChatCount((c) => c + 1);
          }
          if (entry.targetId && entry.targetId === myId && entry.playerId !== myId) {
            setEventBanner({
              id: entry.id,
              text: `💬 ${entry.playerName} → @You: "${entry.text}"`,
              type: 'special'
            });
          }
        }
      };
    } catch {
      setOnlineStatus('Invalid WebSocket URL.');
    }
  };

  const reconnectUsingSessionMeta = (session) => {
    if (!session?.roomCode) return;
    activeSessionMetaRef.current = session;
    const base = session.serverUrl || getDefaultWsUrl();
    const targetUrl = buildRoomWsUrl(base, session.roomCode);
    connectWS(
      targetUrl,
      (ws) => {
        if (session.role === 'party_host' || session.role === 'online_host') {
          ws.send(
            JSON.stringify({
              type: 'rejoin_host',
              roomCode: session.roomCode,
              clientId: clientIdRef.current
            })
          );
        } else {
          ws.send(
            JSON.stringify({
              type: 'join_room',
              roomCode: session.roomCode,
              name: session.name,
              tokenId: session.tokenId,
              playerId: session.playerId,
              clientId: clientIdRef.current
            })
          );
        }
      },
      base
    );
  };

  // Auto-resume active tab on accidental F5 / mobile browser reload + heartbeat & visibility wake-up
  useEffect(() => {
    const activeTabMode = getTabActiveMode();
    if (activeTabMode === 'online') {
      const sess = loadRoomSession();
      if (sess) {
        reconnectUsingSessionMeta(sess);
      }
    } else if (activeTabMode === 'local' && savedMatch && savedMatch.phase !== 'gameover') {
      startGame(savedMatch);
    }

    const onWake = () => {
      if (manualRoomLeaveRef.current || !activeSessionMetaRef.current) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      wsReconnectAttemptRef.current = 0;
      const ws = wsRef.current;
      if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
        scheduleHostOrGuestReconnect(true);
      } else if (ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(JSON.stringify({ type: 'ping' }));
        } catch {
          scheduleHostOrGuestReconnect(true);
        }
      }
    };

    const heartbeat = setInterval(() => {
      if (manualRoomLeaveRef.current || !activeSessionMetaRef.current) return;
      const ws = wsRef.current;
      if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
        if (typeof document === 'undefined' || document.visibilityState === 'visible') {
          scheduleHostOrGuestReconnect(true);
        }
        return;
      }
      if (ws.readyState === WebSocket.OPEN) {
        if (Date.now() - lastWsPongRef.current > 28000) {
          scheduleHostOrGuestReconnect(true);
          return;
        }
        try {
          ws.send(JSON.stringify({ type: 'ping' }));
        } catch {
          scheduleHostOrGuestReconnect(true);
        }
      }
    }, 12000);

    document.addEventListener('visibilitychange', onWake);
    window.addEventListener('pageshow', onWake);
    window.addEventListener('online', onWake);

    return () => {
      clearInterval(heartbeat);
      document.removeEventListener('visibilitychange', onWake);
      window.removeEventListener('pageshow', onWake);
      window.removeEventListener('online', onWake);
      if (wsReconnectTimerRef.current) clearTimeout(wsReconnectTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * Roll for whoever's turn it is. `gesture` is how the dice were thrown (power, direction, hand
   * position); it shapes the throw you see and never the numbers, which are always fair.
   */
  const rollFor = (gesture = {}) => {
    const st = gameStateRef.current;
    if (!st || st.phase !== 'roll' || presentingRef.current) return false;
    const dice = [Math.floor(Math.random() * 6) + 1, Math.floor(Math.random() * 6) + 1];
    const spec = createThrowSpec(gesture);
    const plan = planThrow(spec, dice);
    commitState(rollDiceAndMove(st, dice), {
      dice,
      throw: spec,
      timing: {
        shakeMs: MIN_SHAKE_MS,
        rollMs: MIN_SHAKE_MS + plan.duration * 1000 + READ_DICE_MS,
        impacts: plan.impacts.map(({ t, strength }) => ({
          t: Number(t.toFixed(3)),
          strength: Number(strength.toFixed(2))
        }))
      }
    });
    return true;
  };

  // Authoritative Host PC handler for actions sent from Mobile Phone Controllers
  const handlePhoneAction = (playerId, action, payload = {}) => {
    const st = gameStateRef.current;
    if (!st || st.phase === 'gameover') return;
    const active = getCurrentPlayer(st);

    if (presentingRef.current) {
      const queue = phoneQueueRef.current;
      const last = queue[queue.length - 1];
      const repeat = last?.playerId === playerId && last?.action === action;
      if (action !== 'shake' && action !== 'shake_cancel' && !repeat) queue.push({ playerId, action, payload });
      return;
    }

    if (action === 'shake' || action === 'shake_cancel') {
      if (st.phase !== 'roll' || active?.id !== playerId) return;
      if (action === 'shake') sceneRef.current?.startShake();
      else sceneRef.current?.dropDice();
      return;
    }
    if (action === 'roll') {
      if (active?.id === playerId) rollFor({ power: Number(payload.power) });
      return;
    }

    if (action === 'buy' && active?.id === playerId && st.pendingPurchase !== null) {
      soundEngine.buy();
      commitState(buyPendingProperty(st));
    } else if (action === 'start_auction' && active?.id === playerId && st.pendingPurchase !== null) {
      soundEngine.gavel();
      commitState(startAuction(st));
    } else if (action === 'auction_bid' && st.phase === 'auction') {
      soundEngine.cash();
      commitState(placeAuctionBid(st, playerId, Number(payload.amount)));
    } else if (action === 'auction_pass' && st.phase === 'auction') {
      commitState(passAuction(st, playerId));
    } else if (action === 'resolve_card' && st.phase === 'card' && active?.id === playerId) {
      resolveCard();
    } else if (action === 'pay_bail' && active?.id === playerId) {
      soundEngine.cash();
      commitState(payJailBail(st));
    } else if (action === 'use_jail_card' && active?.id === playerId) {
      soundEngine.buy();
      commitState(useJailCard(st));
    } else if (action === 'build') {
      soundEngine.build();
      commitState(buildHouseAction(st, playerId, payload.spaceId));
    } else if (action === 'sell_house') {
      soundEngine.cash();
      commitState(sellHouseAction(st, playerId, payload.spaceId));
    } else if (action === 'mortgage') {
      soundEngine.cash();
      commitState(toggleMortgageAction(st, playerId, payload.spaceId));
    } else if (action === 'take_loan') {
      soundEngine.cash();
      commitState(takeBankLoanAction(st, playerId));
    } else if (action === 'repay_loan') {
      soundEngine.buy();
      commitState(repayBankLoanAction(st, playerId));
    } else if (action === 'trade_propose') {
      soundEngine.card();
      commitState(setPendingTrade(st, payload));
    } else if (action === 'trade_accept' && st.pendingTrade?.toId === playerId) {
      soundEngine.buy();
      commitState(executeTrade(st, st.pendingTrade));
    } else if (action === 'trade_decline' && st.pendingTrade?.toId === playerId) {
      commitState(declinePendingTrade(st));
    } else if (action === 'end_turn' && active?.id === playerId && st.phase === 'decision' && st.pendingPurchase === null) {
      commitState(endTurn(st));
    }
  };

  const handleHostPartyQR = ({ serverUrl }) => {
    const roomCode = generateRoomCode();
    connectWS(
      buildRoomWsUrl(serverUrl, roomCode),
      (ws) => {
        ws.send(JSON.stringify({ type: 'create_party_host', roomCode, clientId: clientIdRef.current }));
      },
      serverUrl
    );
  };

  const handleStartPartyGame = (options, addBot) => {
    if (!wsRef.current || !onlineRoom) return;
    const configs = onlinePlayers.map((p) => ({
      id: p.id,
      name: p.name,
      tokenId: p.tokenId,
      isAI: false
    }));
    if (addBot && configs.length === 1) {
      configs.push({
        id: 'ai_tycoon',
        name: 'Tycoon Bot',
        tokenId: configs[0].tokenId === 'crown' ? 'car' : 'crown',
        isAI: true,
        aiDifficulty: 'hard'
      });
    }
    const initial = createInitialGameState(configs, options);
    wsRef.current.send(
      JSON.stringify({ type: 'start_game', roomCode: onlineRoom.code, state: initial })
    );
  };

  const handleHostOnline = ({ serverUrl, name, tokenId }) => {
    const roomCode = generateRoomCode();
    connectWS(
      buildRoomWsUrl(serverUrl, roomCode),
      (ws) => {
        ws.send(JSON.stringify({ type: 'create_room', roomCode, name, tokenId, clientId: clientIdRef.current }));
      },
      serverUrl
    );
  };

  const handleJoinOnline = ({ serverUrl, roomCode, name, tokenId }) => {
    const cleanCode = roomCode.trim().toUpperCase();
    connectWS(
      buildRoomWsUrl(serverUrl, cleanCode),
      (ws) => {
        ws.send(JSON.stringify({ type: 'join_room', roomCode: cleanCode, name, tokenId, clientId: clientIdRef.current }));
      },
      serverUrl
    );
  };

  const handleStartOnlineGame = (options) => {
    if (!wsRef.current || !onlineRoom) return;
    const initial = createInitialGameState(
      onlinePlayers.map((p) => ({ id: p.id, name: p.name, tokenId: p.tokenId, isAI: false })),
      options
    );
    wsRef.current.send(
      JSON.stringify({ type: 'start_game', roomCode: onlineRoom.code, state: initial })
    );
  };

  const handleStartLocal = (playerConfigs, options) => {
    manualRoomLeaveRef.current = true;
    activeSessionMetaRef.current = null;
    setOnlineRoom(null);
    setTabActiveMode('local');
    onlineRoomRef.current = null;
    startGame(createInitialGameState(playerConfigs, options));
    setSelectedSpaceId(null);
    soundEngine.buy();
  };

  const handleResumeSaved = () => {
    if (!savedMatch) return;
    manualRoomLeaveRef.current = true;
    activeSessionMetaRef.current = null;
    setOnlineRoom(null);
    setTabActiveMode('local');
    onlineRoomRef.current = null;
    setSelectedSpaceId(null);
    startGame(savedMatch);
    soundEngine.buy();
  };

  const handleDiscardSaved = () => {
    localStorage.removeItem(AUTOSAVE_KEY);
    setSavedMatch(null);
  };

  const handleLeaveRoom = useCallback(() => {
    manualRoomLeaveRef.current = true;
    activeSessionMetaRef.current = null;
    if (wsReconnectTimerRef.current) {
      clearTimeout(wsReconnectTimerRef.current);
      wsReconnectTimerRef.current = null;
    }
    const room = onlineRoomRef.current;
    if (wsRef.current) {
      try {
        if (wsRef.current.readyState === 1 && room) {
          wsRef.current.send(
            JSON.stringify({
              type: room.isHost ? 'close_room' : 'leave_room',
              roomCode: room.code,
              playerId: room.myPlayerId
            })
          );
        }
        wsRef.current.onclose = null;
        wsRef.current.close();
      } catch {
        // Ignore close errors
      }
      wsRef.current = null;
    }
    clearRoomSession();
    clearTabActiveMode();
    setSavedRoomSession(null);
    setWsConnected(false);
    setOnlineRoom(null);
    setOnlinePlayers([]);
    setOnlineStatus('');
    setShowQRModal(false);
  }, []);

  const handleExitGame = useCallback(
    (clearSave = false) => {
      const current = gameStateRef.current;
      const room = onlineRoomRef.current;
      const shouldClear = clearSave || current?.phase === 'gameover';
      manualRoomLeaveRef.current = true;
      activeSessionMetaRef.current = null;
      if (wsReconnectTimerRef.current) {
        clearTimeout(wsReconnectTimerRef.current);
        wsReconnectTimerRef.current = null;
      }
      if (wsRef.current) {
        try {
          if (wsRef.current.readyState === 1 && room && shouldClear) {
            // Only send close_room/leave_room when permanently ending/leaving;
            // stepping away (clearSave=false) keeps the seat & room alive for instant rejoin!
            wsRef.current.send(
              JSON.stringify({
                type: room.isHost ? 'close_room' : 'leave_room',
                roomCode: room.code,
                playerId: room.myPlayerId,
                permanent: !room.isHost
              })
            );
          }
          wsRef.current.onclose = null;
          wsRef.current.close();
        } catch {
          // Ignore close errors
        }
        wsRef.current = null;
      }
      if (room && shouldClear) {
        clearRoomSession();
        setSavedRoomSession(null);
      }
      clearTabActiveMode();
      if (shouldClear && !room) {
        localStorage.removeItem(AUTOSAVE_KEY);
        setSavedMatch(null);
      }
      setWsConnected(false);
      setOnlineRoom(null);
      setOnlinePlayers([]);
      setOnlineStatus('');
      setSelectedSpaceId(null);
      setShowProperties(false);
      setShowTrade(false);
      setTradeDraft(null);
      setShowStats(false);
      setShowTaunts(false);
      setShowQRModal(false);
      setShowExitConfirm(false);
      setChatMessages([]);
      setUnreadChatCount(0);
      setChatTargetId('');
      setEventBanner(null);
      resetBoard();
      setGameState(null);
      setPreGameScreen('start');
    },
    []
  );

  const currentPlayer = gameState ? getCurrentPlayer(gameState) : null;
  const isMyTurn =
    gameState &&
    currentPlayer &&
    !currentPlayer.isAI &&
    (!onlineRoom || onlineRoom.myPlayerId === currentPlayer.id);
  const canAct = Boolean(isMyTurn && !busy);
  const canRoll = canAct && gameState.phase === 'roll' && !gameState.pendingTrade;

  // Actions
  const beginShake = () => {
    if (!canRoll || shakeStartRef.current !== null) return;
    setSelectedSpaceId(null);
    shakeStartRef.current = performance.now();
    setShaking(true);
    sceneRef.current?.startShake();
  };

  /** Let go of the dice. `gesture` is null when the grab was interrupted rather than thrown. */
  const releaseDice = (gesture = {}) => {
    if (shakeStartRef.current === null) return;
    const held = performance.now() - shakeStartRef.current;
    shakeStartRef.current = null;
    setShaking(false);
    if (!gesture) {
      sceneRef.current?.dropDice();
      return;
    }
    const power = 0.25 + Math.min(1, held / FULL_SHAKE_MS) * 0.6;
    if (!rollFor({ power, ...sceneRef.current?.getHand(), ...gesture })) sceneRef.current?.dropDice();
  };

  diceControlsRef.current = { begin: beginShake, release: releaseDice };

  useEffect(() => {
    if (sceneRef.current) sceneRef.current.diceGrabbable = canRoll;
  }, [canRoll]);

  // The Roll button can be released anywhere on the page
  useEffect(() => {
    if (!shaking) return undefined;
    const drop = () => diceControlsRef.current.release(null);
    const up = () => {
      if (!sceneRef.current?.diceDrag) diceControlsRef.current.release();
    };
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', drop);
    window.addEventListener('blur', drop);
    return () => {
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', drop);
      window.removeEventListener('blur', drop);
    };
  }, [shaking]);

  const handleBuy = () => {
    soundEngine.buy();
    commitState(buyPendingProperty(gameStateRef.current));
  };

  const handleStartAuction = () => {
    soundEngine.gavel();
    commitState(startAuction(gameStateRef.current));
  };

  const handleAuctionBid = (playerId, amount) => {
    soundEngine.gavel();
    commitState(placeAuctionBid(gameStateRef.current, playerId, amount));
  };

  const handleAuctionPass = (playerId) => {
    commitState(passAuction(gameStateRef.current, playerId));
  };

  function resolveCard() {
    const st = gameStateRef.current;
    if (!st?.activeCard) return;
    const cashNow = (state) => state.players.map((p) => p.cash).join();
    const next = resolveActiveCard(st);
    // Money changes hands now; moves and Jail make their own noise when the token gets there
    if (!next.lastMove || next.lastMove.timestamp === st.lastMove?.timestamp) {
      if (cashNow(next) !== cashNow(st)) soundEngine.cash();
    }
    commitState(next);
  }

  const handlePayBail = () => {
    soundEngine.cash();
    commitState(payJailBail(gameStateRef.current));
  };

  const handleUseJailCard = () => {
    soundEngine.buy();
    commitState(useJailCard(gameStateRef.current));
  };

  const activeActorId = onlineRoom ? onlineRoom.myPlayerId : currentPlayer?.id;

  const handleBuild = (spaceId) => {
    soundEngine.build();
    commitState(buildHouseAction(gameStateRef.current, activeActorId, spaceId));
  };

  const handleSellHouse = (spaceId) => {
    soundEngine.cash();
    commitState(sellHouseAction(gameStateRef.current, activeActorId, spaceId));
  };

  const handleToggleMortgage = (spaceId) => {
    soundEngine.cash();
    commitState(toggleMortgageAction(gameStateRef.current, activeActorId, spaceId));
  };

  const handleTakeLoan = (playerId) => {
    soundEngine.cash();
    commitState(takeBankLoanAction(gameStateRef.current, playerId));
  };

  const handleRepayLoan = (playerId) => {
    soundEngine.buy();
    commitState(repayBankLoanAction(gameStateRef.current, playerId));
  };

  const handleTrade = (trade) => {
    soundEngine.buy();
    commitState(executeTrade(gameStateRef.current, trade));
  };

  const handleProposeHumanTrade = (trade) => {
    soundEngine.card();
    commitState(setPendingTrade(gameStateRef.current, trade));
  };

  const handleCounterOffer = () => {
    if (!gameState?.pendingTrade) return;
    const pt = gameState.pendingTrade;
    const reversed = {
      fromId: pt.toId,
      toId: pt.fromId,
      offerCash: pt.requestCash || 0,
      requestCash: pt.offerCash || 0,
      offerProps: pt.requestProps || [],
      requestProps: pt.offerProps || [],
      offerImmunity: pt.requestImmunity || 0,
      requestImmunity: pt.offerImmunity || 0,
      message: 'Counter-offer!'
    };
    commitState({ ...gameStateRef.current, pendingTrade: null });
    setTradeDraft(reversed);
    setShowTrade(true);
  };

  const handleEndTurn = () => {
    const st = gameStateRef.current;
    if (!st || presentingRef.current || st.phase !== 'decision' || st.pendingPurchase !== null) return;
    commitState(endTurn(st));
  };

  // Keyboard shortcut: hold Space to shake, let go to throw; tap Space to end the turn
  const onKeyRef = useRef(null);
  onKeyRef.current = (e) => {
    if (e.type === 'keyup') {
      if (e.code === 'Space' && shakeStartRef.current !== null && !sceneRef.current?.diceDrag) {
        e.preventDefault();
        releaseDice();
      }
      return;
    }
    if (e.code === 'Escape' && showExitConfirm) {
      setShowExitConfirm(false);
      return;
    }
    if (e.code === 'Escape' && selectedSpaceId !== null) {
      setSelectedSpaceId(null);
      return;
    }
    if (e.code !== 'Space' || showQRModal || showProperties || showTrade || showStats || showTaunts || showExitConfirm) return;
    if (['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
    if (!isMyTurn || !gameState || gameState.pendingTrade) return;
    e.preventDefault();
    if (e.repeat || !canAct) return;
    if (gameState.phase === 'roll') beginShake();
    else if (gameState.phase === 'decision' && gameState.pendingPurchase === null) handleEndTurn();
  };
  useEffect(() => {
    const onKey = (e) => onKeyRef.current(e);
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
    };
  }, []);

  // Smart Strategic AI Turn Automation
  useEffect(() => {
    if (!gameState || gameState.phase === 'gameover') return;
    if (gameState.pendingTrade || busy) return;

    // 1. AI in Auction
    if (gameState.phase === 'auction' && gameState.auction) {
      const bidder = gameState.players[gameState.auction.currentBidderIndex];
      if (!bidder?.isAI) return;
      const timer = setTimeout(() => {
        const decision = decideAuctionBid(gameState, bidder, gameState.auction);
        if (decision.action === 'bid') {
          soundEngine.cash();
          const next = placeAuctionBid(gameState, bidder.id, decision.amount);
          next.aiThought = `${bidder.name}: ${decision.reason}`;
          commitState(next);
        } else {
          const next = passAuction(gameState, bidder.id);
          next.aiThought = `${bidder.name}: ${decision.reason}`;
          commitState(next);
        }
      }, 750);
      return () => clearTimeout(timer);
    }

    const active = getCurrentPlayer(gameState);
    if (!active?.isAI) return;

    if (gameState.phase === 'roll') {
      const timer = setTimeout(() => {
        if (active.inJail) {
          const jailMove = decideJailAction(gameState, active);
          if (jailMove.action === 'use_card') {
            soundEngine.buy();
            const next = useJailCard(gameState);
            next.aiThought = `${active.name}: ${jailMove.reason}`;
            commitState(next);
            return;
          }
          if (jailMove.action === 'pay_bail') {
            soundEngine.cash();
            const next = payJailBail(gameState);
            next.aiThought = `${active.name}: ${jailMove.reason}`;
            commitState(next);
            return;
          }
          gameStateRef.current = { ...gameState, aiThought: `${active.name}: ${jailMove.reason}` };
        }
        rollFor();
      }, 850);
      return () => clearTimeout(timer);
    }

    if (gameState.phase === 'card') {
      const timer = setTimeout(() => {
        resolveCard();
      }, 1200);
      return () => clearTimeout(timer);
    }

    if (gameState.phase === 'decision') {
      const timer = setTimeout(() => {
        if (gameState.pendingPurchase !== null) {
          const buyMove = decideBuyOrAuction(gameState, active, gameState.pendingPurchase);
          if (buyMove.action === 'buy') {
            soundEngine.buy();
            const next = buyPendingProperty(gameState);
            next.aiThought = `${active.name}: ${buyMove.reason}`;
            commitState(next);
          } else {
            soundEngine.card();
            const next = startAuction(gameState);
            next.aiThought = `${active.name}: ${buyMove.reason}`;
            commitState(next);
          }
          return;
        }

        const unmortMove = decideUnmortgage(gameState, active);
        if (unmortMove) {
          soundEngine.cash();
          const next = toggleMortgageAction(gameState, active.id, unmortMove.spaceId);
          next.aiThought = `${active.name}: ${unmortMove.reason}`;
          commitState(next);
          return;
        }

        const buildMove = decideBuildHouse(gameState, active);
        if (buildMove) {
          soundEngine.build();
          const next = buildHouseAction(gameState, active.id, buildMove.spaceId);
          next.aiThought = `${active.name}: ${buildMove.reason}`;
          commitState(next);
          return;
        }

        if (gameState.aiTradeTriedTurn !== gameState.turnNumber) {
          const proposal = generateProactiveTrade(gameState, active);
          if (proposal) {
            soundEngine.card();
            const next = setPendingTrade(gameState, proposal);
            next.aiThought = `${active.name}: Proposing a trade to complete a monopoly!`;
            commitState(next);
            return;
          }
        }

        commitState(endTurn(gameState));
      }, 950);
      return () => clearTimeout(timer);
    }
    // Handlers read refs, so only a newly shown state or the board coming to rest matters here
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameState, busy]);

  const inspectedSpace = selectedSpaceId !== null ? BOARD_SPACES[selectedSpaceId] : null;
  const pendingSpace =
    gameState && gameState.pendingPurchase !== null ? BOARD_SPACES[gameState.pendingPurchase] : null;

  const canRespondToPendingTrade =
    gameState?.pendingTrade &&
    (!onlineRoom || onlineRoom.myPlayerId === gameState.pendingTrade.toId);

  const currentThemeObj = THEMES.find((t) => t.id === themeId) || THEMES[0];

  return (
    <>
      {/* 3D WebGL Board Canvas */}
      <div ref={canvasRef} className="canvas-host" />

      {/* Realistic Event Announcement Banner */}
      {gameState && eventBanner && (
        <div key={eventBanner.id} className={`event-banner ${eventBanner.type || ''}`}>
          {eventBanner.text}
        </div>
      )}

      {/* Proper Start Screen -> Lobby Overlay */}
      {!gameState && preGameScreen === 'start' && !onlineRoom && (
        <StartScreen
          savedMatch={savedMatch}
          onResumeSaved={handleResumeSaved}
          savedRoomSession={savedRoomSession}
          onRejoinRoom={(sess) => reconnectUsingSessionMeta(sess)}
          onOpenPhoneScanner={onOpenPhoneController}
          onOpenCardGame={onOpenCardGame}
          onSelectMode={(mode, edition = 'classic') => {
            setLobbyInit({ mode, edition });
            setPreGameScreen('lobby');
          }}
        />
      )}

      {!gameState && (preGameScreen === 'lobby' || onlineRoom) && (
        <LobbyModal
          initialMode={lobbyInit.mode}
          initialEdition={lobbyInit.edition}
          onBack={() => setPreGameScreen('start')}
          savedMatch={savedMatch}
          onResumeSaved={handleResumeSaved}
          onDiscardSaved={handleDiscardSaved}
          onStartLocal={handleStartLocal}
          onHostPartyQR={handleHostPartyQR}
          onStartPartyGame={handleStartPartyGame}
          onHostOnline={handleHostOnline}
          onJoinOnline={handleJoinOnline}
          onlineStatus={onlineStatus}
          onlineRoom={onlineRoom}
          onlinePlayers={onlinePlayers}
          onStartOnlineGame={handleStartOnlineGame}
          onLeaveRoom={handleLeaveRoom}
        />
      )}

      {/* Main In-Game HUD */}
      {gameState && (
        <div className="hud-layer">
          {/* Detached Tactile Top Menu Clusters (no full-width SaaS bar) */}
          <div ref={topBarRef} className="hud-top-row">
            {/* Top-Left Match Plaque */}
            <div className="hud-plaque hud-interactive">
              <span className="hud-logo">MONOPOLU</span>
              <span className="hud-divider" />
              <span className="hud-stat">
                Turn <strong>{gameState.turnNumber}</strong>
                {gameState.maxTurns > 0 ? `/${gameState.maxTurns}` : ''}
              </span>
              <span className="hud-edition-tag">
                {BOARD_EDITIONS[gameState.edition]?.label?.replace(' Edition', '') || 'Classic'}
              </span>
              {gameState.freeParkingJackpot && (
                <>
                  <span className="hud-divider" />
                  <span className="hud-jackpot" title="Free Parking Jackpot">
                    Pool <strong>${gameState.freeParkingPool}</strong>
                  </span>
                </>
              )}
              {onlineRoom && (
                <>
                  <span className="hud-divider" />
                  <button
                    className="hud-room-btn"
                    onClick={() => setShowQRModal(true)}
                    title="Show Phone QR Code & Room Info"
                  >
                    <QrCode size={13} /> {onlineRoom.code}
                  </button>
                  {!wsConnected && (
                    <button
                      className="hud-room-btn"
                      style={{ borderColor: '#d97706', background: 'var(--amber-soft)', color: 'var(--amber)' }}
                      onClick={() => scheduleHostOrGuestReconnect(true)}
                      title="Reconnecting silently — click to retry immediately"
                    >
                      Syncing...
                    </button>
                  )}
                </>
              )}
            </div>

            {/* Top-Right Unified Controls Capsule */}
            <div className="hud-toolbar hud-interactive">
              <div className="hud-seg" role="group" aria-label="Camera View">
                {[
                  { id: 'overview', label: 'Table' },
                  { id: 'follow', label: 'Follow' },
                  { id: 'top', label: 'Top' }
                ].map((m) => (
                  <button
                    key={m.id}
                    className={`hud-seg-btn ${cameraMode === m.id ? 'active' : ''}`}
                    onClick={() => cycleCamera(m.id)}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              <span className="hud-divider" />

              <button
                className="hud-tool-btn"
                onClick={switchTheme}
                title={`Lighting: ${currentThemeObj.label} (click to switch)`}
              >
                <Palette size={15} />
                <span className="hud-tool-label">{currentThemeObj.label}</span>
              </button>

              <button
                className="hud-tool-btn"
                onClick={() => setShowStats(true)}
                title="Wealth Graph & Standings"
              >
                <TrendingUp size={15} />
                <span className="hud-tool-label">Ledger</span>
              </button>

              <span className="hud-divider" />

              <button
                className={`hud-icon-btn ${musicOn ? 'active' : ''}`}
                onClick={toggleMusic}
                title="Lounge Music"
              >
                <Music size={15} />
              </button>

              <button
                className={`hud-icon-btn ${voiceOn ? 'active' : ''}`}
                onClick={toggleVoice}
                title="Voice Announcer"
              >
                <Mic size={15} />
              </button>

              <button
                className={`hud-icon-btn ${muted ? 'muted' : ''}`}
                onClick={toggleMute}
                title={muted ? 'Unmute Audio' : 'Mute Audio'}
              >
                {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
              </button>

              <span className="hud-divider" />

              <button
                className="hud-exit-btn"
                onClick={() => setShowExitConfirm(true)}
                title="Leave Table"
              >
                <LogOut size={14} />
                <span>Leave</span>
              </button>
            </div>
          </div>

          {/* Middle Columns */}
          <div className="middle-row">
            {/* Left: Players List */}
            <div ref={playerCardsRef} className="left-col">
              {gameState.players.map((p, idx) => {
                const isActive = idx === gameState.currentPlayerIndex;
                const netWorth = getPlayerNetWorth(gameState, p.id);
                const owned = BOARD_SPACES.filter(
                  (s) => isOwnable(s) && gameState.properties[s.id]?.ownerId === p.id
                );

                return (
                  <div
                    key={p.id}
                    className={`glass-panel player-card hud-interactive ${isActive ? 'active' : ''} ${
                      p.bankrupt ? 'bankrupt' : ''
                    }`}
                  >
                    <div className="player-header">
                      <div className="player-name">
                        <span className="color-dot" style={{ background: p.color }} />
                        <span>
                          {p.emoji} {p.name}
                        </span>
                        {onlineRoom && !p.isAI && onlinePlayers.some((op) => op.id === p.id && op.connected === false) && (
                          <span
                            style={{
                              fontSize: 9,
                              color: 'var(--amber)',
                              background: 'var(--amber-soft)',
                              border: '1px solid #e6cfa5',
                              borderRadius: 999,
                              padding: '1px 5px',
                              fontWeight: 700
                            }}
                            title="Phone / browser sleeping — will rejoin automatically"
                          >
                            away
                          </span>
                        )}
                        {p.isAI && (
                          <span
                            style={{
                              fontSize: 9,
                              color: AI_PROFILES[p.aiDifficulty]?.color || 'var(--blue)',
                              border: `1px solid ${AI_PROFILES[p.aiDifficulty]?.color || 'var(--blue)'}`,
                              borderRadius: 999,
                              padding: '1px 6px',
                              fontWeight: 800,
                              textTransform: 'uppercase'
                            }}
                          >
                            {AI_PROFILES[p.aiDifficulty]?.tag || 'AI'}
                          </span>
                        )}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span className="cash-val">${p.cash}</span>
                        {(!onlineRoom || onlineRoom.isHost) &&
                          p.id !== onlineRoom?.myPlayerId &&
                          gameState.players.length > 2 &&
                          gameState.phase !== 'gameover' && (
                            <button
                              type="button"
                              className="btn btn-sm btn-ghost"
                              style={{ padding: '1px 5px', fontSize: 12, lineHeight: 1, color: 'var(--muted)' }}
                              title={`Remove ${p.name} from match`}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (!window.confirm(`Remove ${p.name} permanently? Their properties return to the Bank.`)) return;
                                const next = removePlayerFromGame(gameStateRef.current, p.id);
                                if (next !== gameStateRef.current) {
                                  if (wsRef.current?.readyState === 1 && onlineRoom) {
                                    wsRef.current.send(
                                      JSON.stringify({
                                        type: 'leave_room',
                                        roomCode: onlineRoom.code,
                                        playerId: p.id,
                                        permanent: true
                                      })
                                    );
                                  }
                                  commitState(next);
                                }
                              }}
                            >
                              ×
                            </button>
                          )}
                      </div>
                    </div>

                    <div className="player-meta">
                      <span>
                        Worth: ${netWorth}
                        {(p.loans || 0) > 0 ? ` · 🏦${p.loans}` : ''}
                      </span>
                      <span>
                        {p.bankrupt
                          ? 'BANKRUPT'
                          : p.inJail
                          ? `🔒 JAIL (${p.jailTurns}/3)`
                          : BOARD_SPACES[p.position]?.name}
                      </span>
                    </div>

                    {p.jailCards > 0 && (
                      <div style={{ fontSize: 11, color: 'var(--gold)', marginTop: 4 }}>
                        🃏 {p.jailCards} Get Out of Jail Free
                      </div>
                    )}

                    {owned.length > 0 && (
                      <div className="prop-pips">
                        {owned.map((s) => (
                          <span
                            key={s.id}
                            className="prop-pip"
                            title={`${s.name}${gameState.properties[s.id].mortgaged ? ' (Mortgaged)' : ''}`}
                            onClick={() => setSelectedSpaceId(s.id)}
                            style={{
                              background: COLOR_GROUPS[s.group]?.hex || '#64748b',
                              opacity: gameState.properties[s.id].mortgaged ? 0.3 : 1,
                              cursor: 'pointer'
                            }}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Right: Tile Inspector & Activity Log */}
            <div className="right-col">
              {inspectedSpace && !isOwnable(inspectedSpace) && (
                <div className="glass-panel inspector-card hud-interactive">
                  <div
                    className="deed-banner"
                    style={{ background: '#334155' }}
                  >
                    <span>{inspectedSpace.name}</span>
                    <button
                      onClick={() => setSelectedSpaceId(null)}
                      style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer', fontWeight: 800 }}
                    >
                      ✕
                    </button>
                  </div>

                  <p style={{ fontSize: 12, color: 'var(--muted)' }}>
                    {inspectedSpace.type === 'go' && 'Pass or land on GO to collect $200.'}
                    {inspectedSpace.type === 'jail' && 'Just Visiting, or pay $50 / roll doubles to escape.'}
                    {inspectedSpace.type === 'parking' &&
                      `Free Parking${gameState.freeParkingJackpot ? ` — Jackpot currently $${gameState.freeParkingPool}!` : '.'}`}
                    {inspectedSpace.type === 'gotojail' && 'Go directly to Jail! Do not pass GO.'}
                    {inspectedSpace.type === 'tax' && `Pay $${inspectedSpace.amount} tax.`}
                    {(inspectedSpace.type === 'chance' || inspectedSpace.type === 'chest') &&
                      'Draw a special card when landing here.'}
                  </p>
                </div>
              )}

              {showLog ? (
                <div className="glass-panel log-panel hud-interactive">
                  {/* Panel Header + Filter Tabs */}
                  <div className="chat-hub-header">
                    <div className="hud-seg" style={{ flex: 1 }}>
                      {[
                        { id: 'all', label: 'All' },
                        { id: 'chat', label: `Chat${chatMessages.length ? ` (${chatMessages.length})` : ''}` },
                        { id: 'deals', label: 'Deals' }
                      ].map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          className={`hud-seg-btn ${logFilter === f.id ? 'active' : ''}`}
                          style={{ flex: 1 }}
                          onClick={() => setLogFilter(f.id)}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                    <button
                      className="btn btn-sm btn-ghost"
                      style={{ padding: '3px 7px', fontSize: 11 }}
                      onClick={() => setShowLog(false)}
                      title="Collapse panel"
                    >
                      Hide
                    </button>
                  </div>

                  {/* Filtered Feed */}
                  <div className="log-list">
                    {logFilter === 'chat' ? (
                      chatMessages.length === 0 ? (
                        <div className="chat-empty">
                          No messages yet. Say hello, react to a roll, or @mention a player to negotiate!
                        </div>
                      ) : (
                        [...chatMessages].reverse().map((m) => {
                          const myId = onlineRoom ? onlineRoom.myPlayerId : currentPlayer?.id;
                          const isMentioningMe = m.targetId && m.targetId === myId;
                          return (
                            <div
                              key={m.id}
                              className={`chat-msg-card ${isMentioningMe ? 'mention-me' : ''}`}
                            >
                              <div className="chat-msg-meta">
                                <span className="chat-msg-author">
                                  <span
                                    className="color-dot"
                                    style={{ background: m.playerColor || 'var(--green)', width: 8, height: 8 }}
                                  />
                                  <strong>{m.playerName}</strong>
                                  {m.targetName && (
                                    <span className="chat-mention-pill">@{m.targetName}</span>
                                  )}
                                </span>
                                <span className="chat-msg-time">{formatTimeShort(m.ts)}</span>
                              </div>
                              <div className="chat-msg-body">{m.text}</div>
                            </div>
                          );
                        })
                      )
                    ) : (
                      gameState.log
                        .filter((entry) => {
                          if (logFilter === 'deals') {
                            return (
                              entry.type === 'good' ||
                              entry.type === 'warn' ||
                              entry.type === 'danger' ||
                              entry.type === 'win' ||
                              entry.type === 'special'
                            );
                          }
                          return true;
                        })
                        .map((entry) => (
                          <div key={entry.id} className={`log-item ${entry.type}`}>
                            {entry.text}
                          </div>
                        ))
                    )}
                  </div>

                  {/* Inline Advanced Composer */}
                  <div className="chat-composer">
                    {/* @Mention Target Selector */}
                    <div className="chat-target-strip">
                      <button
                        type="button"
                        className={`chat-target-chip ${!chatTargetId ? 'active' : ''}`}
                        onClick={() => setChatTargetId('')}
                      >
                        Everyone
                      </button>
                      {gameState.players
                        .filter(
                          (p) =>
                            !p.bankrupt &&
                            p.id !== (onlineRoom ? onlineRoom.myPlayerId : currentPlayer?.id)
                        )
                        .map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            className={`chat-target-chip ${chatTargetId === p.id ? 'active' : ''}`}
                            onClick={() => setChatTargetId(chatTargetId === p.id ? '' : p.id)}
                          >
                            @{p.name}
                          </button>
                        ))}
                    </div>

                    {/* Quick Reaction Chips */}
                    <div className="chat-quick-strip">
                      {QUICK_TAUNTS.map((t) => (
                        <button
                          key={t}
                          type="button"
                          className="chat-quick-chip"
                          onClick={() => sendTaunt(t, 'taunt')}
                        >
                          {t}
                        </button>
                      ))}
                    </div>

                    <form
                      className="chat-input-row"
                      onSubmit={(e) => {
                        e.preventDefault();
                        sendTaunt(chatText, 'chat');
                      }}
                    >
                      <input
                        className="input"
                        style={{ padding: '7px 10px', fontSize: 12 }}
                        placeholder={
                          chatTargetId
                            ? `Message @${gameState.players.find((p) => p.id === chatTargetId)?.name || 'player'}...`
                            : 'Send a message (up to 140 chars)...'
                        }
                        value={chatText}
                        onChange={(e) => setChatText(e.target.value)}
                        maxLength={140}
                      />
                      <button
                        type="submit"
                        className="btn btn-sm btn-gold"
                        disabled={!chatText.trim()}
                        title="Send message"
                      >
                        <Send size={13} />
                      </button>
                    </form>
                  </div>
                </div>
              ) : (
                <button
                  className="btn btn-sm hud-interactive"
                  style={{ alignSelf: 'flex-end', background: 'rgba(248, 245, 238, 0.96)', position: 'relative' }}
                  onClick={() => {
                    setShowLog(true);
                    if (unreadChatCount > 0) setLogFilter('chat');
                    setUnreadChatCount(0);
                  }}
                  title="Show Activity & Chat"
                >
                  <MessageCircle size={14} /> Activity &amp; Chat
                  {unreadChatCount > 0 && (
                    <span className="unread-badge">{unreadChatCount}</span>
                  )}
                </button>
              )}
            </div>
          </div>

          {/* Bottom Action Dock */}
          <div style={{ position: 'relative', alignSelf: 'center' }} className="hud-interactive">
            {/* Live Chat & 3D Emoji Taunts Popover */}
            {showTaunts && (
              <div className="glass-panel taunt-popover">
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
                  {QUICK_TAUNTS.map((t) => (
                    <button key={t} className="btn btn-sm" onClick={() => sendTaunt(t)}>
                      {t}
                    </button>
                  ))}
                </div>
                <form
                  style={{ display: 'flex', gap: 6 }}
                  onSubmit={(e) => {
                    e.preventDefault();
                    sendTaunt(chatText);
                  }}
                >
                  <input
                    className="input"
                    style={{ padding: '6px 10px', fontSize: 12 }}
                    placeholder="Send a message (up to 140 chars)..."
                    value={chatText}
                    onChange={(e) => setChatText(e.target.value)}
                    maxLength={140}
                  />
                  <button type="submit" className="btn btn-sm btn-gold">
                    <Send size={13} />
                  </button>
                </form>
              </div>
            )}

            <div ref={dockRef} className="action-tray">
              <div className="tray-dice-box">
                <span className="die-chip">{shaking || busy ? diceShown[0] : gameState.dice[0]}</span>
                <span className="die-chip">{shaking || busy ? diceShown[1] : gameState.dice[1]}</span>
                {gameState.speedDie && (
                  <span
                    className="die-chip"
                    title="Speed Die"
                    style={{ background: '#fef3c7', borderColor: '#d97706', fontSize: 13 }}
                  >
                    {gameState.speedDieResult === 'bus'
                      ? '🚌'
                      : gameState.speedDieResult === 'monopoly'
                      ? '🎩'
                      : gameState.speedDieResult
                      ? `+${gameState.speedDieResult}`
                      : '⚡'}
                  </span>
                )}
                <div className="tray-active-player">
                  <span className="color-dot" style={{ background: currentPlayer.color }} />
                  <strong>{currentPlayer.name}</strong>
                </div>
              </div>

              <span className="hud-divider" />

              {isMyTurn ? (
                <div className="tray-main-actions">
                  {gameState.phase === 'roll' && (
                    <>
                      {currentPlayer.inJail && (
                        <>
                          <button
                            className="tray-btn danger"
                            disabled={busy || currentPlayer.cash < 50}
                            onClick={handlePayBail}
                          >
                            <ShieldAlert size={15} /> Bail $50
                          </button>
                          {currentPlayer.jailCards > 0 && (
                            <button className="tray-btn primary" disabled={busy} onClick={handleUseJailCard}>
                              Use Card
                            </button>
                          )}
                        </>
                      )}
                      <button
                        className="tray-cta"
                        style={{ touchAction: 'none', userSelect: 'none' }}
                        disabled={busy}
                        title="Hold to shake, let go to throw. You can also grab the dice on the board."
                        onPointerDown={(e) => {
                          if (e.button === 0) beginShake();
                        }}
                        onContextMenu={(e) => e.preventDefault()}
                        onClick={(e) => {
                          // Keyboard and assistive-tech activation has no pointer to hold
                          if (e.detail === 0 && shakeStartRef.current === null) rollFor();
                        }}
                      >
                        <Dices size={17} />
                        <span>{busy ? 'Rolling...' : shaking ? 'Let go to throw!' : 'Hold to Shake'}</span>
                      </button>
                    </>
                  )}

                  {gameState.phase === 'decision' && pendingSpace && (
                    <>
                      <button
                        className="tray-cta"
                        disabled={busy || currentPlayer.cash < pendingSpace.price}
                        onClick={handleBuy}
                      >
                        Buy {pendingSpace.name} · ${pendingSpace.price}
                      </button>
                      <button className="tray-btn danger" disabled={busy} onClick={handleStartAuction}>
                        <Gavel size={14} /> Auction
                      </button>
                    </>
                  )}

                  {gameState.phase === 'decision' && !pendingSpace && (
                    <button className="tray-cta" disabled={busy} onClick={handleEndTurn}>
                      <CheckCircle2 size={16} />
                      <span>{gameState.canRollAgain ? 'Roll Doubles Again' : 'End Turn'}</span>
                    </button>
                  )}

                  <span className="hud-divider" />

                  <button className="tray-sub-btn" disabled={busy} onClick={() => setShowProperties(true)}>
                    <Home size={15} />
                    <span>Deeds</span>
                  </button>
                  <button
                    className="tray-sub-btn"
                    disabled={busy}
                    onClick={() => {
                      setTradeDraft(null);
                      setShowTrade(true);
                    }}
                  >
                    <Handshake size={15} />
                    <span>Trade</span>
                  </button>
                </div>
              ) : (
                <span className="tray-waiting-text">
                  {currentPlayer.isAI
                    ? `🧠 ${gameState.aiThought || `${currentPlayer.name} is calculating its next move...`}`
                    : `⏳ Waiting for ${currentPlayer.name}...`}
                </span>
              )}

              <button
                className="tray-sub-btn"
                style={{
                  position: 'relative',
                  ...(showTaunts ? { background: 'var(--green-soft)', color: 'var(--green)' } : {})
                }}
                onClick={() => {
                  setShowTaunts(!showTaunts);
                  setUnreadChatCount(0);
                }}
                title="Send 3D Speech Bubble or Open Chat"
              >
                <MessageCircle size={15} />
                <span>Chat</span>
                {unreadChatCount > 0 && <span className="unread-badge">{unreadChatCount}</span>}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Title deed picked up from the table */}
      {gameState && inspectedSpace && isOwnable(inspectedSpace) && (
        <DeedCard
          key={inspectedSpace.id}
          space={inspectedSpace}
          state={gameState}
          origin={sceneRef.current?.spaceScreenPoint(inspectedSpace.id)}
          actorId={activeActorId}
          canManage={canAct && !gameState.pendingTrade}
          onBuild={handleBuild}
          onSell={handleSellHouse}
          onToggleMortgage={handleToggleMortgage}
          onClose={() => setSelectedSpaceId(null)}
        />
      )}

      {/* Chance / Community Chest Card Modal */}
      {gameState?.phase === 'card' && gameState.activeCard && (
        <div className="modal-backdrop">
          <div
            className="modal-card"
            style={{
              maxWidth: 420,
              textAlign: 'center',
              borderColor: gameState.activeCard.deck === 'chance' ? '#f97316' : '#38bdf8'
            }}
          >
            <div
              style={{
                fontSize: 12,
                textTransform: 'uppercase',
                letterSpacing: 2,
                fontWeight: 800,
                color: gameState.activeCard.deck === 'chance' ? '#fb923c' : '#38bdf8',
                marginBottom: 10
              }}
            >
              {gameState.activeCard.deck === 'chance' ? '❓ Chance Card' : '💎 Community Chest'}
            </div>
            <p className="font-display" style={{ fontSize: 20, lineHeight: 1.45, marginBottom: 22 }}>
              {gameState.activeCard.card.text}
            </p>
            {isMyTurn ? (
              <button className="btn btn-gold" style={{ width: '100%' }} onClick={resolveCard}>
                Apply Card
              </button>
            ) : (
              <p style={{ fontSize: 12, color: 'var(--muted)' }}>Resolving card...</p>
            )}
          </div>
        </div>
      )}

      {/* Live Auction Modal */}
      {gameState?.phase === 'auction' && gameState.auction && (
        <Suspense fallback={null}>
          <AuctionModal
            state={gameState}
            onBid={handleAuctionBid}
            onPass={handleAuctionPass}
            canAct={
              !onlineRoom ||
              onlineRoom.myPlayerId === gameState.players[gameState.auction.currentBidderIndex]?.id
            }
          />
        </Suspense>
      )}

      {/* Portfolio / Building / Bank Loans Modal */}
      {showProperties && gameState && currentPlayer && (
        <Suspense fallback={null}>
          <PropertyModal
            state={gameState}
            playerId={activeActorId}
            onBuild={handleBuild}
            onSell={handleSellHouse}
            onToggleMortgage={handleToggleMortgage}
            onTakeLoan={handleTakeLoan}
            onRepayLoan={handleRepayLoan}
            onClose={() => setShowProperties(false)}
          />
        </Suspense>
      )}

      {/* Trade Modal */}
      {showTrade && gameState && currentPlayer && (
        <Suspense fallback={null}>
          <TradeModal
            state={gameState}
            fromPlayerId={tradeDraft?.fromId || activeActorId}
            initialDraft={tradeDraft}
            onExecuteTrade={handleTrade}
            onProposeHumanTrade={handleProposeHumanTrade}
            onClose={() => {
              setShowTrade(false);
              setTradeDraft(null);
            }}
          />
        </Suspense>
      )}

      {/* Wealth Graph & MVP Stats Modal */}
      {showStats && gameState && <StatsModal state={gameState} onClose={() => setShowStats(false)} />}

      {/* Incoming Trade Proposal Modal (from AI or Human Friend — with Counter-Offer!) */}
      {gameState?.pendingTrade && (
        <div className="modal-backdrop">
          <div className="modal-card" style={{ maxWidth: 480 }}>
            <div className="modal-header" style={{ marginBottom: 10 }}>
              <h2 className="font-display" style={{ fontSize: 19, color: 'var(--gold)' }}>
                <Handshake size={18} style={{ verticalAlign: -3, marginRight: 7 }} />
                Trade Offer: {gameState.players.find((p) => p.id === gameState.pendingTrade.fromId)?.name} →{' '}
                {gameState.players.find((p) => p.id === gameState.pendingTrade.toId)?.name}
              </h2>
            </div>

            {gameState.pendingTrade.message && (
              <p
                style={{
                  fontSize: 13,
                  color: '#e2e8f0',
                  background: 'rgba(245, 208, 118, 0.08)',
                  border: '1px solid rgba(245, 208, 118, 0.28)',
                  borderRadius: 10,
                  padding: '10px 12px',
                  marginBottom: 14,
                  fontStyle: 'italic'
                }}
              >
                &ldquo;{gameState.pendingTrade.message}&rdquo;
              </p>
            )}

            <div className="grid-2" style={{ marginBottom: 16, fontSize: 12 }}>
              <div style={{ padding: 10, borderRadius: 10, background: 'var(--green-soft)', border: '1px solid #b7d9c9' }}>
                <div style={{ fontWeight: 700, color: 'var(--green)', marginBottom: 6 }}>
                  {gameState.players.find((p) => p.id === gameState.pendingTrade.toId)?.name} Receives
                </div>
                {gameState.pendingTrade.offerCash > 0 && <div>💵 ${gameState.pendingTrade.offerCash} Cash</div>}
                {gameState.pendingTrade.offerImmunity > 0 && (
                  <div>🛡️ {gameState.pendingTrade.offerImmunity}× Free-Stay Pass</div>
                )}
                {(gameState.pendingTrade.offerProps || []).map((id) => (
                  <div key={id}>🏠 {BOARD_SPACES[id]?.name}</div>
                ))}
              </div>
              <div style={{ padding: 10, borderRadius: 10, background: '#fdf2f2', border: '1px solid #f5c2c2' }}>
                <div style={{ fontWeight: 700, color: 'var(--brand-red)', marginBottom: 6 }}>
                  {gameState.players.find((p) => p.id === gameState.pendingTrade.toId)?.name} Gives
                </div>
                {gameState.pendingTrade.requestCash > 0 && <div>💵 ${gameState.pendingTrade.requestCash} Cash</div>}
                {gameState.pendingTrade.requestImmunity > 0 && (
                  <div>🛡️ {gameState.pendingTrade.requestImmunity}× Free-Stay Pass</div>
                )}
                {(gameState.pendingTrade.requestProps || []).map((id) => (
                  <div key={id}>🏠 {BOARD_SPACES[id]?.name}</div>
                ))}
              </div>
            </div>

            {canRespondToPendingTrade ? (
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  className="btn btn-green"
                  style={{ flex: 1 }}
                  onClick={() => {
                    soundEngine.buy();
                    commitState(executeTrade(gameStateRef.current, gameState.pendingTrade));
                  }}
                >
                  Accept
                </button>
                <button className="btn btn-gold" style={{ flex: 1 }} onClick={handleCounterOffer}>
                  Counter-Offer
                </button>
                <button
                  className="btn btn-red"
                  style={{ flex: 1 }}
                  onClick={() => commitState(declinePendingTrade(gameStateRef.current))}
                >
                  Decline
                </button>
              </div>
            ) : (
              <div style={{ textAlign: 'center' }}>
                <p style={{ fontSize: 13, color: 'var(--gold)', marginBottom: 10 }}>
                  Waiting for {gameState.players.find((p) => p.id === gameState.pendingTrade.toId)?.name} to respond...
                </p>
                <button className="btn btn-sm" onClick={() => commitState(declinePendingTrade(gameStateRef.current))}>
                  Cancel Offer
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Game Over Victory Screen with MVP Awards & Wealth Chart access */}
      {gameState?.phase === 'gameover' && !showStats && (
        <div className="modal-backdrop">
          <div className="modal-card" style={{ maxWidth: 540, textAlign: 'center' }}>
            <Trophy size={48} color="var(--amber)" style={{ margin: '0 auto 10px' }} />
            <h2 className="font-display" style={{ fontSize: 28, color: 'var(--ink)', marginBottom: 4 }}>
              VICTORY!
            </h2>
            <p style={{ fontSize: 16, marginBottom: 14 }}>
              {gameState.players.find((p) => p.id === gameState.winnerId)?.emoji}{' '}
              <strong>{gameState.players.find((p) => p.id === gameState.winnerId)?.name}</strong> rules MONOPOLU 3D!
            </p>

            {/* Final Standings */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 14, textAlign: 'left' }}>
              {[...gameState.players]
                .sort((a, b) => getPlayerNetWorth(gameState, b.id) - getPlayerNetWorth(gameState, a.id))
                .map((p, rank) => (
                  <div
                    key={p.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      padding: '7px 12px',
                      borderRadius: 9,
                      background: rank === 0 ? 'var(--green-soft)' : '#ffffff',
                      border: '1px solid var(--border)',
                      fontSize: 13
                    }}
                  >
                    <span>
                      <strong>#{rank + 1}</strong> {p.emoji} {p.name}
                    </span>
                    <strong style={{ color: 'var(--green)' }}>${getPlayerNetWorth(gameState, p.id)}</strong>
                  </div>
                ))}
            </div>

            {/* Post-Game MVP Awards Summary */}
            <div className="grid-2" style={{ marginBottom: 16, textAlign: 'left' }}>
              {computeMVPAwards(gameState).map((aw) => (
                <div
                  key={aw.id}
                  style={{
                    padding: '8px 10px',
                    borderRadius: 10,
                    background: '#ffffff',
                    border: '1px solid var(--border)',
                    fontSize: 11
                  }}
                >
                  <div style={{ color: 'var(--muted)' }}>{aw.title}</div>
                  <div style={{ fontWeight: 800, fontSize: 12 }}>{aw.winner}</div>
                  <div style={{ color: aw.color }}>{aw.sub}</div>
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', gap: 10 }}>
              <button className="btn" style={{ flex: 1 }} onClick={() => setShowStats(true)}>
                <TrendingUp size={15} /> View Wealth Graph
              </button>
              <button className="btn btn-gold" style={{ flex: 1 }} onClick={() => handleExitGame(true)}>
                Play Again
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Exit Game Confirmation Modal */}
      {showExitConfirm && gameState && (
        <div className="modal-backdrop" onClick={() => setShowExitConfirm(false)}>
          <div className="modal-card" style={{ maxWidth: 400, textAlign: 'center' }} onClick={(e) => e.stopPropagation()}>
            <LogOut size={36} color="#f87171" style={{ margin: '0 auto 10px' }} />
            <h2 className="font-display" style={{ fontSize: 22, color: 'var(--gold)', marginBottom: 8 }}>
              Exit Game?
            </h2>
            <p style={{ fontSize: 13, color: 'var(--ink-soft)', lineHeight: 1.5, marginBottom: 16 }}>
              {onlineRoom
                ? `Step away and rejoin room ${onlineRoom.code} anytime without disturbing other players, or leave permanently.`
                : 'Choose whether to save your progress for later or discard this match.'}
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {gameState.phase !== 'gameover' && (
                <button className="btn btn-gold" style={{ width: '100%' }} onClick={() => handleExitGame(false)}>
                  <RotateCcw size={15} />{' '}
                  {onlineRoom ? `Step Away (Keep Room ${onlineRoom.code} Live)` : 'Save & Exit to Title'}
                </button>
              )}
              <button className="btn btn-red" style={{ width: '100%' }} onClick={() => handleExitGame(true)}>
                <LogOut size={15} /> {onlineRoom ? (onlineRoom.isHost ? 'End & Close Room for All' : 'Leave Match Permanently') : 'End & Discard Match'}
              </button>
              <button className="btn" style={{ width: '100%' }} onClick={() => setShowExitConfirm(false)}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Re-open QR Code Modal during Party Match */}
      {showQRModal && onlineRoom && (
        <div className="modal-backdrop" onClick={() => setShowQRModal(false)}>
          <div className="modal-card" style={{ maxWidth: 360 }} onClick={(e) => e.stopPropagation()}>
            <QRJoinPanel
              roomCode={onlineRoom.code}
              lanIp={onlineRoom.lanIp}
              port={typeof window !== 'undefined' ? window.location.port : '5173'}
            />
            <button
              className="btn btn-gold"
              style={{ width: '100%', marginTop: 12 }}
              onClick={() => setShowQRModal(false)}
            >
              Close
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export default function App() {
  const initialJoinCode =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('join')
      : null;

  const [controllerView, setControllerView] = useState(() => {
    if (initialJoinCode) {
      return { active: true, roomCode: initialJoinCode, autoScan: false };
    }
    const savedPhone = loadPhoneSession();
    const savedHostOrOnline = loadRoomSession();
    if (savedPhone?.roomCode && !savedHostOrOnline) {
      return { active: true, roomCode: savedPhone.roomCode, autoScan: false };
    }
    return { active: false, roomCode: '', autoScan: false };
  });
  const [activeCardGame, setActiveCardGame] = useState(null); // null | 'omi'

  if (activeCardGame === 'omi') {
    return (
      <Suspense fallback={<div style={{ padding: 32, textAlign: 'center', color: '#f8f5ee' }}>Loading Omi 3D...</div>}>
        <OmiGame onExit={() => setActiveCardGame(null)} />
      </Suspense>
    );
  }

  if (controllerView.active) {
    return (
      <Suspense fallback={<div style={{ padding: 32, textAlign: 'center', color: '#f8f5ee' }}>Loading controller...</div>}>
        <MobileController
          initialRoomCode={controllerView.roomCode}
          autoOpenScanner={controllerView.autoScan}
          onExitToMainApp={() => {
            if (typeof window !== 'undefined' && window.location.search.includes('join=')) {
              window.history.replaceState({}, '', window.location.pathname);
            }
            setControllerView({ active: false, roomCode: '', autoScan: false });
          }}
        />
      </Suspense>
    );
  }

  return (
    <Suspense fallback={<div style={{ padding: 32, textAlign: 'center', color: '#f8f5ee' }}>Loading game...</div>}>
      <DesktopHostApp
        onOpenPhoneController={() =>
          setControllerView({ active: true, roomCode: '', autoScan: true })
        }
        onOpenCardGame={(gameId) => setActiveCardGame(gameId)}
      />
    </Suspense>
  );
}
