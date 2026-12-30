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
import { BoardScene } from './engine/BoardScene';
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
  endTurn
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
import LobbyModal from './components/LobbyModal';
import StartScreen from './components/StartScreen';
import { computeMVPAwards } from './components/StatsModal';
import QRJoinPanel from './components/QRJoinPanel';

const PropertyModal = lazy(() => import('./components/PropertyModal'));
const TradeModal = lazy(() => import('./components/TradeModal'));
const AuctionModal = lazy(() => import('./components/AuctionModal'));
const StatsModal = lazy(() => import('./components/StatsModal'));
const MobileController = lazy(() => import('./components/MobileController'));

const AUTOSAVE_KEY = 'monopolu3d_autosave_v2';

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

function DesktopHostApp({ onOpenPhoneController }) {
  const canvasRef = useRef(null);
  const sceneRef = useRef(null);
  const wsRef = useRef(null);
  const gameStateRef = useRef(null);
  const onlineRoomRef = useRef(null);

  const [gameState, setGameState] = useState(null);
  const [preGameScreen, setPreGameScreen] = useState('start'); // 'start' | 'lobby'
  const [lobbyInit, setLobbyInit] = useState({ mode: 'qr', edition: 'classic' });
  const [showQRModal, setShowQRModal] = useState(false);

  useEffect(() => {
    gameStateRef.current = gameState;
  }, [gameState]);
  const [savedMatch, setSavedMatch] = useState(() => {
    try {
      const raw = localStorage.getItem(AUTOSAVE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });

  const [selectedSpaceId, setSelectedSpaceId] = useState(null);
  const [showProperties, setShowProperties] = useState(false);
  const [showTrade, setShowTrade] = useState(false);
  const [tradeDraft, setTradeDraft] = useState(null);
  const [showStats, setShowStats] = useState(false);
  const [showTaunts, setShowTaunts] = useState(false);
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const [showLog, setShowLog] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth > 1100 : true
  );
  const [turnStage, setTurnStage] = useState(''); // '' | 'shaking' | 'rolling' | 'moving'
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
  const [rollingLock, setRollingLock] = useState(false);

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
      onTileSelect: (spaceId) => setSelectedSpaceId(spaceId),
      onDiceBounce: (intensity) => soundEngine.diceClack(intensity),
      onTokenStep: () => soundEngine.woodHop()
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

  // Sync gameState into 3D scene + Auto-Save in local mode
  useEffect(() => {
    if (!gameState) return;
    if (gameState.edition) {
      applyBoardEdition(gameState.edition);
    }
    if (sceneRef.current) {
      sceneRef.current.syncState(gameState);
    }
    if (!onlineRoom) {
      try {
        if (gameState.phase === 'gameover') {
          localStorage.removeItem(AUTOSAVE_KEY);
          setSavedMatch(null);
        } else {
          localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(gameState));
          setSavedMatch(gameState);
        }
      } catch {
        // Ignore storage quota errors
      }
    }
  }, [gameState, onlineRoom]);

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
    const timer = setTimeout(() => {
      setEventBanner((curr) => (curr?.id === latest.id ? null : curr));
    }, 3200);
    return () => clearTimeout(timer);
  }, [gameState?.log]);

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

  // Broadcast state update if online
  const commitState = useCallback(
    (nextState, extra = null) => {
      setGameState(nextState);
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN && onlineRoom) {
        wsRef.current.send(
          JSON.stringify({
            type: 'sync_state',
            roomCode: onlineRoom.code,
            state: nextState,
            extra
          })
        );
      }
    },
    [onlineRoom]
  );

  // Send Advanced Chat Message / Mention / Quick Reaction + 3D Speech Bubble
  const sendTaunt = (rawText, explicitKind = 'chat') => {
    if (!gameState || !String(rawText || '').trim()) return;
    const clean = String(rawText).trim().slice(0, 140);
    const senderId =
      onlineRoom && onlineRoom.myPlayerId !== '__HOST_DISPLAY__'
        ? onlineRoom.myPlayerId
        : getCurrentPlayer(gameState)?.id;
    const sender =
      gameState.players.find((p) => p.id === senderId) ||
      (onlineRoom?.myPlayerId === '__HOST_DISPLAY__'
        ? { id: '__HOST_DISPLAY__', name: 'Table Host', color: '#1d6b4a', emoji: '🎩' }
        : getCurrentPlayer(gameState));

    const targetPlayer = chatTargetId
      ? gameState.players.find((p) => p.id === chatTargetId)
      : null;

    const bubbleText = targetPlayer ? `@${targetPlayer.name} ${clean}` : clean;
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

    soundEngine.taunt();
    if (sender.id !== '__HOST_DISPLAY__') {
      sceneRef.current?.spawnSpeechBubble(sender.id, bubbleText, sender.name, sender.color || '#1d6b4a');
    }

    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN && onlineRoom) {
      wsRef.current.send(
        JSON.stringify({
          type: 'chat_message',
          roomCode: onlineRoom.code,
          ...entry
        })
      );
    } else {
      // Local mode: append directly to chat thread + game log
      setChatMessages((prev) => [...prev, entry].slice(-50));
      setGameState((prev) =>
        prev
          ? {
              ...prev,
              log: [
                {
                  id: entry.id,
                  text: `💬 ${sender.name}${targetPlayer ? ` → @${targetPlayer.name}` : ''}: "${clean}"`,
                  type: 'chat'
                },
                ...prev.log
              ].slice(0, 80)
            }
          : prev
      );

      // Fun AI tabletop banter when a human directly @mentions an AI opponent in Local mode!
      if (targetPlayer?.isAI && !targetPlayer.bankrupt) {
        setTimeout(() => {
          const cur = gameStateRef.current;
          if (!cur) return;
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
          soundEngine.taunt();
          sceneRef.current?.spawnSpeechBubble(
            targetPlayer.id,
            `@${sender.name} ${replyText}`,
            targetPlayer.name,
            targetPlayer.color || '#1d5fa7'
          );
          setChatMessages((prev) => [...prev, aiReply].slice(-50));
          setGameState((prev) =>
            prev
              ? {
                  ...prev,
                  log: [
                    {
                      id: aiReply.id,
                      text: `💬 ${targetPlayer.name} → @${sender.name}: "${replyText}"`,
                      type: 'chat'
                    },
                    ...prev.log
                  ].slice(0, 80)
                }
              : prev
          );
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
            if (msg.state.edition) applyBoardEdition(msg.state.edition);
            sceneRef.current?.refreshTileTextures();
            gameStateRef.current = msg.state;
            setGameState(msg.state);
          }
        } else if (msg.type === 'room_joined') {
          const isHost = Boolean(msg.isHost);
          const roomObj = {
            code: msg.roomCode,
            isHost,
            isPartyMode: Boolean(msg.isPartyMode),
            myPlayerId: msg.playerId
          };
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
            if (msg.state.edition) applyBoardEdition(msg.state.edition);
            sceneRef.current?.refreshTileTextures();
            gameStateRef.current = msg.state;
            setGameState(msg.state);
          }
        } else if (msg.type === 'room_update') {
          setOnlinePlayers(msg.players);
        } else if (msg.type === 'player_action') {
          handlePhoneAction(msg.playerId, msg.action, msg.payload || {});
        } else if (msg.type === 'room_closed') {
          manualRoomLeaveRef.current = true;
          activeSessionMetaRef.current = null;
          clearRoomSession();
          clearTabActiveMode();
          setSavedRoomSession(null);
          setOnlineRoom(null);
          setOnlinePlayers([]);
          gameStateRef.current = null;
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
          if (msg.state?.edition) applyBoardEdition(msg.state.edition);
          setGameState(msg.state);
        } else if (msg.type === 'sync_state') {
          if (msg.state?.edition) applyBoardEdition(msg.state.edition);
          if (msg.extra?.dice) {
            soundEngine.diceRoll();
            sceneRef.current?.triggerDiceRoll(msg.extra.dice[0], msg.extra.dice[1]);
          }
          setGameState(msg.state);
        } else if (msg.type === 'chat_message' || msg.type === 'chat_taunt') {
          const entry = msg.message || {
            id: `m_${Date.now()}_${Math.random()}`,
            playerId: msg.playerId,
            playerName: msg.playerName || 'Player',
            text: msg.text,
            ts: Date.now()
          };
          const speaker = gameStateRef.current?.players?.find((p) => p.id === entry.playerId);
          const color = entry.playerColor || speaker?.color || '#1d6b4a';
          const bubbleText = entry.targetName ? `@${entry.targetName} ${entry.text}` : entry.text;

          soundEngine.taunt();
          if (entry.playerId && entry.playerId !== '__HOST_DISPLAY__') {
            sceneRef.current?.spawnSpeechBubble(entry.playerId, bubbleText, entry.playerName, color);
          }

          setChatMessages((prev) => {
            if (prev.some((m) => m.id === entry.id)) return prev;
            return [...prev, { ...entry, playerColor: color, playerEmoji: entry.playerEmoji || speaker?.emoji }].slice(-50);
          });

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

          setGameState((prev) =>
            prev
              ? {
                  ...prev,
                  log: [
                    {
                      id: entry.id,
                      text: `💬 ${entry.playerName}${entry.targetName ? ` → @${entry.targetName}` : ''}: "${entry.text}"`,
                      type: 'chat'
                    },
                    ...prev.log
                  ].slice(0, 80)
                }
              : prev
          );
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
      applyBoardEdition(savedMatch.edition || 'classic');
      sceneRef.current?.refreshTileTextures();
      setGameState(savedMatch);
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

  // Authoritative Host PC handler for actions sent from Mobile Phone Controllers
  const pushHostState = (nextState, extra = null) => {
    gameStateRef.current = nextState;
    setGameState(nextState);
    const room = onlineRoomRef.current;
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN && room) {
      wsRef.current.send(
        JSON.stringify({ type: 'sync_state', roomCode: room.code, state: nextState, extra })
      );
    }
  };

  const handlePhoneAction = (playerId, action, payload = {}) => {
    const st = gameStateRef.current;
    if (!st || st.phase === 'gameover') return;
    const active = getCurrentPlayer(st);

    if (action === 'roll' && st.phase === 'roll' && active?.id === playerId) {
      const d1 = Math.floor(Math.random() * 6) + 1;
      const d2 = Math.floor(Math.random() * 6) + 1;
      soundEngine.diceRoll();
      setRollingLock(true);
      setTurnStage('rolling');

      const finishDice = () => {
        const latest = gameStateRef.current;
        if (!latest || latest.phase !== 'roll') {
          setRollingLock(false);
          setTurnStage('');
          return;
        }
        const next = rollDiceAndMove(latest, [d1, d2]);
        setTurnStage('moving');
        const finalize = () => {
          if (next.lastMove?.passedGo) soundEngine.cash();
          else if (
            next.players[next.currentPlayerIndex]?.inJail &&
            !latest.players[latest.currentPlayerIndex]?.inJail
          ) {
            soundEngine.jail();
          }
          if (next.phase === 'card') soundEngine.card();
          if (next.phase === 'gameover') soundEngine.win();
          pushHostState(next, { dice: [d1, d2] });
          setRollingLock(false);
          setTurnStage('');
        };

        if (sceneRef.current) {
          sceneRef.current.syncState(next, { onTokenArrive: finalize });
        } else {
          finalize();
        }
      };

      if (sceneRef.current) {
        sceneRef.current.triggerDiceRoll(d1, d2, finishDice);
      } else {
        setTimeout(finishDice, 650);
      }
      return;
    }

    if (action === 'buy' && active?.id === playerId && st.pendingPurchase !== null) {
      soundEngine.buy();
      pushHostState(buyPendingProperty(st));
    } else if (action === 'start_auction' && active?.id === playerId && st.pendingPurchase !== null) {
      soundEngine.card();
      pushHostState(startAuction(st));
    } else if (action === 'auction_bid' && st.phase === 'auction') {
      soundEngine.cash();
      pushHostState(placeAuctionBid(st, playerId, Number(payload.amount)));
    } else if (action === 'auction_pass' && st.phase === 'auction') {
      pushHostState(passAuction(st, playerId));
    } else if (action === 'resolve_card' && st.phase === 'card' && active?.id === playerId) {
      const next = resolveActiveCard(st);
      if (next.phase === 'gameover') soundEngine.win();
      else soundEngine.cash();
      pushHostState(next);
    } else if (action === 'pay_bail' && active?.id === playerId) {
      soundEngine.cash();
      pushHostState(payJailBail(st));
    } else if (action === 'use_jail_card' && active?.id === playerId) {
      soundEngine.buy();
      pushHostState(useJailCard(st));
    } else if (action === 'build') {
      soundEngine.build();
      pushHostState(buildHouseAction(st, playerId, payload.spaceId));
    } else if (action === 'sell_house') {
      soundEngine.cash();
      pushHostState(sellHouseAction(st, playerId, payload.spaceId));
    } else if (action === 'mortgage') {
      soundEngine.cash();
      pushHostState(toggleMortgageAction(st, playerId, payload.spaceId));
    } else if (action === 'take_loan') {
      soundEngine.cash();
      pushHostState(takeBankLoanAction(st, playerId));
    } else if (action === 'repay_loan') {
      soundEngine.buy();
      pushHostState(repayBankLoanAction(st, playerId));
    } else if (action === 'trade_propose') {
      soundEngine.card();
      pushHostState(setPendingTrade(st, payload));
    } else if (action === 'trade_accept' && st.pendingTrade?.toId === playerId) {
      soundEngine.buy();
      pushHostState(executeTrade(st, st.pendingTrade));
    } else if (action === 'trade_decline' && st.pendingTrade?.toId === playerId) {
      pushHostState(declinePendingTrade(st));
    } else if (action === 'end_turn' && active?.id === playerId && st.phase === 'decision' && st.pendingPurchase === null) {
      const next = endTurn(st);
      if (next.phase === 'gameover') soundEngine.win();
      pushHostState(next);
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
    sceneRef.current?.refreshTileTextures();
    gameStateRef.current = initial;
    setGameState(initial);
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
    const initial = createInitialGameState(playerConfigs, options);
    sceneRef.current?.refreshTileTextures();
    setGameState(initial);
    setSelectedSpaceId(null);
    soundEngine.buy();
  };

  const handleResumeSaved = () => {
    if (!savedMatch) return;
    manualRoomLeaveRef.current = true;
    activeSessionMetaRef.current = null;
    setOnlineRoom(null);
    setTabActiveMode('local');
    applyBoardEdition(savedMatch.edition || 'classic');
    sceneRef.current?.refreshTileTextures();
    setGameState(savedMatch);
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
      setRollingLock(false);
      gameStateRef.current = null;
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

  // Hold-to-Shake & Release-to-Throw Physics Roll
  const handleStartShake = useCallback(() => {
    if (!gameState || gameState.phase !== 'roll' || rollingLock) return;
    setTurnStage('shaking');
    soundEngine.diceShake();
    sceneRef.current?.startDiceShake();
  }, [gameState, rollingLock]);

  const handleRollDice = useCallback(() => {
    if (!gameState || gameState.phase !== 'roll' || rollingLock) return;
    setRollingLock(true);
    setTurnStage('rolling');

    const d1 = Math.floor(Math.random() * 6) + 1;
    const d2 = Math.floor(Math.random() * 6) + 1;
    soundEngine.diceRoll();

    const baseState = gameState;
    const onDiceSettled = () => {
      const next = rollDiceAndMove(baseState, [d1, d2]);
      setTurnStage('moving');

      const onArrived = () => {
        if (next.lastMove?.passedGo) soundEngine.cash();
        else if (
          next.players[next.currentPlayerIndex]?.inJail &&
          !baseState.players[baseState.currentPlayerIndex]?.inJail
        ) {
          soundEngine.jail();
        }
        if (next.phase === 'card') soundEngine.card();
        if (next.phase === 'gameover') soundEngine.win();

        commitState(next, { dice: [d1, d2] });
        setRollingLock(false);
        setTurnStage('');
      };

      if (sceneRef.current) {
        sceneRef.current.syncState(next, { onTokenArrive: onArrived });
      } else {
        onArrived();
      }
    };

    if (sceneRef.current) {
      sceneRef.current.triggerDiceRoll(d1, d2, onDiceSettled);
    } else {
      setTimeout(onDiceSettled, 680);
    }
  }, [gameState, rollingLock, commitState]);

  const handleBuy = () => {
    soundEngine.buy();
    commitState(buyPendingProperty(gameState));
  };

  const handleStartAuction = () => {
    soundEngine.gavel();
    commitState(startAuction(gameState));
  };

  const handleAuctionBid = (playerId, amount) => {
    soundEngine.gavel();
    commitState(placeAuctionBid(gameState, playerId, amount));
  };

  const handleAuctionPass = (playerId) => {
    commitState(passAuction(gameState, playerId));
  };

  const handleResolveCard = () => {
    const next = resolveActiveCard(gameState);
    if (next.phase === 'gameover') soundEngine.win();
    else soundEngine.cash();
    commitState(next);
  };

  const handlePayBail = () => {
    soundEngine.cash();
    commitState(payJailBail(gameState));
  };

  const handleUseJailCard = () => {
    soundEngine.buy();
    commitState(useJailCard(gameState));
  };

  const activeActorId = onlineRoom ? onlineRoom.myPlayerId : currentPlayer?.id;

  const handleBuild = (spaceId) => {
    soundEngine.build();
    commitState(buildHouseAction(gameState, activeActorId, spaceId));
  };

  const handleSellHouse = (spaceId) => {
    soundEngine.cash();
    commitState(sellHouseAction(gameState, activeActorId, spaceId));
  };

  const handleToggleMortgage = (spaceId) => {
    soundEngine.cash();
    commitState(toggleMortgageAction(gameState, activeActorId, spaceId));
  };

  const handleTakeLoan = (playerId) => {
    soundEngine.cash();
    commitState(takeBankLoanAction(gameState, playerId));
  };

  const handleRepayLoan = (playerId) => {
    soundEngine.buy();
    commitState(repayBankLoanAction(gameState, playerId));
  };

  const handleTrade = (trade) => {
    soundEngine.buy();
    commitState(executeTrade(gameState, trade));
  };

  const handleProposeHumanTrade = (trade) => {
    soundEngine.card();
    commitState(setPendingTrade(gameState, trade));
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
    commitState({ ...gameState, pendingTrade: null });
    setTradeDraft(reversed);
    setShowTrade(true);
  };

  const handleEndTurn = useCallback(() => {
    if (!gameState || gameState.phase !== 'decision' || gameState.pendingPurchase !== null) return;
    const next = endTurn(gameState);
    if (next.phase === 'gameover') soundEngine.win();
    commitState(next);
  }, [gameState, commitState]);

  // Keyboard shortcut: Space to Roll or End Turn
  useEffect(() => {
    const onKey = (e) => {
      if (e.code === 'Escape' && showExitConfirm) {
        setShowExitConfirm(false);
        return;
      }
      if (e.code !== 'Space' || showProperties || showTrade || showStats || showTaunts || showExitConfirm) return;
      if (document.activeElement?.tagName === 'INPUT') return;
      if (!isMyTurn || !gameState || gameState.pendingTrade) return;
      e.preventDefault();
      if (gameState.phase === 'roll') handleRollDice();
      else if (gameState.phase === 'decision' && gameState.pendingPurchase === null) handleEndTurn();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isMyTurn, gameState, showProperties, showTrade, showStats, showTaunts, showExitConfirm, handleRollDice, handleEndTurn]);

  // Smart Strategic AI Turn Automation
  useEffect(() => {
    if (!gameState || gameState.phase === 'gameover') return;
    if (gameState.pendingTrade) return;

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

    if (gameState.phase === 'roll' && !rollingLock) {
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
          setGameState((prev) => (prev ? { ...prev, aiThought: `${active.name}: ${jailMove.reason}` } : prev));
        }
        handleRollDice();
      }, 850);
      return () => clearTimeout(timer);
    }

    if (gameState.phase === 'card') {
      const timer = setTimeout(() => {
        handleResolveCard();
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
  }, [gameState, rollingLock, handleRollDice, commitState]);

  const inspectedSpace = selectedSpaceId !== null ? BOARD_SPACES[selectedSpaceId] : null;
  const inspectedProp = inspectedSpace && gameState ? gameState.properties[inspectedSpace.id] : null;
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
          <div className="hud-top-row">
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
            <div className="left-col">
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
                      <span className="cash-val">${p.cash}</span>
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
              {inspectedSpace && (
                <div className="glass-panel inspector-card hud-interactive">
                  <div
                    className="deed-banner"
                    style={{ background: COLOR_GROUPS[inspectedSpace.group]?.hex || '#334155' }}
                  >
                    <span>{inspectedSpace.name}</span>
                    <button
                      onClick={() => setSelectedSpaceId(null)}
                      style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer', fontWeight: 800 }}
                    >
                      ✕
                    </button>
                  </div>

                  {isOwnable(inspectedSpace) ? (
                    <>
                      <div style={{ fontSize: 12, display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                        <span style={{ color: 'var(--muted)' }}>Price: ${inspectedSpace.price}</span>
                        <span>
                          Owner:{' '}
                          <strong>
                            {inspectedProp?.ownerId
                              ? gameState.players.find((p) => p.id === inspectedProp.ownerId)?.name
                              : 'Unowned'}
                          </strong>
                        </span>
                      </div>

                      {inspectedSpace.type === 'property' && (
                        <div className="rent-grid">
                          <span>Base Rent</span>
                          <strong>${inspectedSpace.rent[0]}</strong>
                          <span>With Monopoly (2x)</span>
                          <strong>${inspectedSpace.rent[0] * 2}</strong>
                          <span>1 / 2 / 3 / 4 Houses</span>
                          <strong>
                            ${inspectedSpace.rent[1]} / ${inspectedSpace.rent[2]} / ${inspectedSpace.rent[3]} / $
                            {inspectedSpace.rent[4]}
                          </strong>
                          <span>Hotel Rent</span>
                          <strong style={{ color: 'var(--gold)' }}>${inspectedSpace.rent[5]}</strong>
                          <span>House / Hotel Cost</span>
                          <strong>${inspectedSpace.houseCost}</strong>
                        </div>
                      )}

                      {inspectedSpace.type === 'railroad' && (
                        <div className="rent-grid">
                          <span>1 / 2 / 3 / 4 Railroads</span>
                          <strong>$25 / $50 / $100 / $200</strong>
                        </div>
                      )}

                      {inspectedSpace.type === 'utility' && (
                        <div className="rent-grid">
                          <span>1 Utility</span>
                          <strong>4 × Dice Roll</strong>
                          <span>Both Utilities</span>
                          <strong>10 × Dice Roll</strong>
                        </div>
                      )}
                    </>
                  ) : (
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
                  )}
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

            <div className="action-tray">
              <div className="tray-dice-box">
                <span className="die-chip">{gameState.dice[0]}</span>
                <span className="die-chip">{gameState.dice[1]}</span>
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
                      {currentPlayer.inJail && !rollingLock && (
                        <>
                          <button
                            className="tray-btn danger"
                            disabled={currentPlayer.cash < 50}
                            onClick={handlePayBail}
                          >
                            <ShieldAlert size={15} /> Bail $50
                          </button>
                          {currentPlayer.jailCards > 0 && (
                            <button className="tray-btn primary" onClick={handleUseJailCard}>
                              Use Card
                            </button>
                          )}
                        </>
                      )}
                      <button
                        className="tray-cta"
                        disabled={rollingLock}
                        onPointerDown={() => {
                          if (!rollingLock) handleStartShake();
                        }}
                        onPointerUp={() => {
                          if (!rollingLock) handleRollDice();
                        }}
                        onPointerLeave={() => {
                          if (turnStage === 'shaking' && !rollingLock) {
                            sceneRef.current?.stopDiceShake();
                            setTurnStage('');
                          }
                        }}
                        title="Hold to shake dice, release to throw"
                      >
                        <Dices size={17} />
                        <span>
                          {turnStage === 'shaking'
                            ? 'Release to Throw'
                            : turnStage === 'rolling'
                            ? 'Rolling...'
                            : turnStage === 'moving'
                            ? 'Moving...'
                            : 'Roll Dice'}
                        </span>
                      </button>
                    </>
                  )}

                  {gameState.phase === 'decision' && pendingSpace && (
                    <>
                      <button
                        className="tray-cta"
                        disabled={currentPlayer.cash < pendingSpace.price}
                        onClick={handleBuy}
                      >
                        Buy {pendingSpace.name} · ${pendingSpace.price}
                      </button>
                      <button className="tray-btn danger" onClick={handleStartAuction}>
                        <Gavel size={14} /> Auction
                      </button>
                    </>
                  )}

                  {gameState.phase === 'decision' && !pendingSpace && (
                    <button className="tray-cta" onClick={handleEndTurn}>
                      <CheckCircle2 size={16} />
                      <span>{gameState.canRollAgain ? 'Roll Doubles Again' : 'End Turn'}</span>
                    </button>
                  )}

                  <span className="hud-divider" />

                  <button className="tray-sub-btn" onClick={() => setShowProperties(true)}>
                    <Home size={15} />
                    <span>Deeds</span>
                  </button>
                  <button
                    className="tray-sub-btn"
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
              <button className="btn btn-gold" style={{ width: '100%' }} onClick={handleResolveCard}>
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
                    commitState(executeTrade(gameState, gameState.pendingTrade));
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
                  onClick={() => commitState(declinePendingTrade(gameState))}
                >
                  Decline
                </button>
              </div>
            ) : (
              <div style={{ textAlign: 'center' }}>
                <p style={{ fontSize: 13, color: 'var(--gold)', marginBottom: 10 }}>
                  Waiting for {gameState.players.find((p) => p.id === gameState.pendingTrade.toId)?.name} to respond...
                </p>
                <button className="btn btn-sm" onClick={() => commitState(declinePendingTrade(gameState))}>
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
      />
    </Suspense>
  );
}
