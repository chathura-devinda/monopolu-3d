import React, { useEffect, useRef, useState } from 'react';
import {
  Dices,
  Home,
  Handshake,
  MessageCircle,
  ShieldAlert,
  Gavel,
  CheckCircle2,
  Send,
  Landmark,
  Wifi,
  Trophy,
  ArrowDownCircle,
  ArrowUpCircle,
  LogOut,
  QrCode,
  ArrowLeft,
  Download
} from 'lucide-react';
import QRScannerModal from './QRScannerModal';
import InstallAppModal from './InstallAppModal';
import OmiPhoneController from './OmiPhoneController';
import { useInstallPrompt } from '../game/useInstallPrompt';
import { DeedFace } from './DeedCard';
import { BOARD_SPACES, COLOR_GROUPS, TOKEN_STYLES, applyBoardEdition, isOwnable, inkOnGroup } from '../game/boardData';
import {
  buildRoomWsUrl,
  clearPhoneSession,
  getDefaultWsUrl,
  getOrCreateClientId,
  loadPhoneSession,
  savePhoneSession
} from '../game/network';
import { buzz, impactsToPattern } from '../game/haptics';
import { useShakeToRoll } from '../game/useShakeToRoll';
import {
  BANK_LOAN_AMOUNT,
  BANK_LOAN_REPAY,
  MAX_BANK_LOANS,
  canBuildHouse,
  canSellHouse,
  canMortgage,
  canUnmortgage,
  getCurrentPlayer,
  getPlayerNetWorth,
  hasMonopoly
} from '../game/monopolyEngine';

const QUICK_TAUNTS = [
  '🎲 Your turn!',
  '🤝 Trade?',
  '💸 Pay up!',
  '👏 Nice!',
  '😂 Haha!',
  '🔥 Monopoly!'
];

function formatTimeShort(ts) {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export default function MobileController({
  initialRoomCode = '',
  autoOpenScanner = false,
  onExitToMainApp = null
}) {
  const wsRef = useRef(null);
  const nameInputRef = useRef(null);
  const {
    isInstalled: isAppInstalled,
    isIOS: isIOSDevice,
    isIOSSafari: isIOSSafariBrowser,
    showGuide: showInstallGuide,
    closeGuide: closeInstallGuide,
    triggerInstall: triggerAppInstall
  } = useInstallPrompt();
  const manualLeaveRef = useRef(false);
  const reconnectTimerRef = useRef(null);
  const reconnectAttemptsRef = useRef(0);
  const lastPongRef = useRef(Date.now());
  const sessionInfoRef = useRef(null);
  const pendingActionRef = useRef(null);
  const clientIdRef = useRef(getOrCreateClientId());

  const [roomCode, setRoomCode] = useState((initialRoomCode || '').toUpperCase());
  const [name, setName] = useState(() => {
    try {
      return localStorage.getItem('monopolu_phone_name') || '';
    } catch {
      return '';
    }
  });
  const [tokenId, setTokenId] = useState('car');
  const [status, setStatus] = useState('');
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [hasJoinedRoom, setHasJoinedRoom] = useState(false);

  const [playerId, setPlayerId] = useState(null);
  const [lobbyPlayers, setLobbyPlayers] = useState([]);
  const [gameState, setGameState] = useState(null);
  const [openDeedId, setOpenDeedId] = useState(null);
  const [tab, setTab] = useState('play'); // 'play' | 'land' | 'trade' | 'taunt'
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const [showScanner, setShowScanner] = useState(Boolean(autoOpenScanner && !initialRoomCode));
  const [chatText, setChatText] = useState('');
  const [chatTargetId, setChatTargetId] = useState('');
  const [chatMessages, setChatMessages] = useState([]);
  const [unreadChat, setUnreadChat] = useState(0);
  const [chatToast, setChatToast] = useState(null);
  const tabRef = useRef('play');
  const chatEndRef = useRef(null);

  useEffect(() => {
    tabRef.current = tab;
    if (tab === 'taunt') {
      setUnreadChat(0);
      setTimeout(() => chatEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
    }
  }, [tab]);

  useEffect(() => {
    if (tab === 'taunt') {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [chatMessages.length, tab]);

  // The big screen takes a few seconds to throw the dice and walk the token. New states wait here
  // for that long, so the phone never gives the result away early.
  const [rolling, setRolling] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [thrown, setThrown] = useState(false); // let go, big screen has not answered yet
  const [diceShown, setDiceShown] = useState(null);
  const revealTimersRef = useRef(new Set());
  const revealAtRef = useRef(0);

  // Trade form state
  const [tradeToId, setTradeToId] = useState('');
  const [offerCash, setOfferCash] = useState(0);
  const [requestCash, setRequestCash] = useState(0);
  const [offerProps, setOfferProps] = useState([]);
  const [requestProps, setRequestProps] = useState([]);
  const [offerImmunity, setOfferImmunity] = useState(0);

  const serverUrl = getDefaultWsUrl();

  function clearReveals() {
    revealTimersRef.current.forEach(clearTimeout);
    revealTimersRef.current.clear();
    revealAtRef.current = 0;
    setRolling(false);
    setWaiting(false);
    setThrown(false);
    setDiceShown(null);
  }

  const revealLater = (fn, at) => {
    const timer = setTimeout(() => {
      revealTimersRef.current.delete(timer);
      fn();
    }, Math.max(0, at - performance.now()));
    revealTimersRef.current.add(timer);
  };

  const receiveState = (state, extra) => {
    if (state?.edition) applyBoardEdition(state.edition);
    const { rollMs = 0, walkMs = 0, shakeMs = 0, impacts = [] } = extra?.timing || {};
    const start = Math.max(performance.now(), revealAtRef.current);
    const timingMs = rollMs + walkMs;
    const end = start + timingMs;
    revealAtRef.current = end;
    if (extra?.dice || !timingMs) setThrown(false);
    if (timingMs < 20 && start - performance.now() < 20) {
      setGameState(state);
      return;
    }

    setWaiting(true);
    if (extra?.dice) {
      const startRolling = () => {
        setRolling(true);
        buzz(impactsToPattern(impacts, shakeMs));
      };
      if (start > performance.now()) revealLater(startRolling, start);
      else startRolling();
      revealLater(() => {
        setRolling(false);
        setDiceShown(extra.dice);
      }, start + rollMs);
    }
    revealLater(() => {
      setGameState(state);
      if (revealAtRef.current === end) {
        setWaiting(false);
        setDiceShown(null);
      }
    }, end);
  };

  const returnToJoinScreen = () => {
    manualLeaveRef.current = true;
    clearPhoneSession();
    sessionInfoRef.current = null;
    pendingActionRef.current = null;
    clearReveals();
    setConnected(false);
    setConnecting(false);
    setHasJoinedRoom(false);
    setPlayerId(null);
    setGameState(null);
  };

  const connectAndJoin = (e, override = null) => {
    if (e) e.preventDefault();
    // Submitting the form means what is typed now, not what an earlier attempt used
    const savedInfo = e ? null : sessionInfoRef.current;
    const cleanCode = (override?.roomCode || savedInfo?.roomCode || roomCode).trim().toUpperCase();
    const cleanName = (override?.name || savedInfo?.name || name).trim() || 'Phone Player';
    const chosenToken = override?.tokenId || savedInfo?.tokenId || tokenId;
    const knownPlayerId = override?.playerId ?? savedInfo?.playerId ?? playerId ?? null;

    if (!cleanCode) {
      setStatus('Enter the 4-letter Room Code shown on the computer.');
      return;
    }

    manualLeaveRef.current = false;
    sessionInfoRef.current = {
      roomCode: cleanCode,
      name: cleanName,
      tokenId: chosenToken,
      playerId: knownPlayerId
    };

    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }

    try {
      localStorage.setItem('monopolu_phone_name', cleanName);
    } catch {
      // Ignore Safari Private Browsing quota error
    }

    if (!hasJoinedRoom) {
      setConnecting(true);
      setStatus('Connecting to host...');
    }

    if (wsRef.current) {
      const prev = wsRef.current;
      wsRef.current = null;
      prev.onclose = null;
      prev.onerror = null;
      try {
        prev.close();
      } catch {
        // Ignore close errors
      }
    }

    let ws;
    try {
      ws = new WebSocket(buildRoomWsUrl(serverUrl, cleanCode));
    } catch {
      setConnected(false);
      setConnecting(false);
      scheduleReconnect();
      return;
    }
    wsRef.current = ws;

    ws.onopen = () => {
      if (wsRef.current !== ws) return;
      reconnectAttemptsRef.current = 0;
      lastPongRef.current = Date.now();
      ws.send(
        JSON.stringify({
          type: 'join_phone',
          roomCode: cleanCode,
          name: cleanName,
          tokenId: chosenToken,
          playerId: knownPlayerId,
          clientId: clientIdRef.current
        })
      );
    };

    ws.onerror = () => {
      if (wsRef.current !== ws) return;
      if (!hasJoinedRoom) {
        setStatus('Connecting... retrying automatically');
      }
    };

    ws.onclose = () => {
      if (wsRef.current !== ws) return;
      setConnected(false);
      setConnecting(false); // the form stays usable while it keeps trying
      if (!manualLeaveRef.current) {
        scheduleReconnect();
      }
    };

    ws.onmessage = (evt) => {
      if (wsRef.current !== ws) return;
      lastPongRef.current = Date.now();
      let msg;
      try {
        msg = JSON.parse(evt.data);
      } catch {
        return;
      }

      if (msg.type === 'pong') return;

      if (msg.type === 'room_joined') {
        reconnectAttemptsRef.current = 0;
        setConnecting(false);
        setConnected(true);
        setHasJoinedRoom(true);
        setPlayerId(msg.playerId);
        setLobbyPlayers(msg.players || []);
        setStatus('');

        const updatedSession = {
          roomCode: cleanCode,
          name: cleanName,
          tokenId: chosenToken,
          playerId: msg.playerId
        };
        sessionInfoRef.current = updatedSession;
        savePhoneSession(updatedSession);

        if (Array.isArray(msg.chatHistory)) {
          setChatMessages(msg.chatHistory);
        }
        clearReveals();
        if (msg.state) receiveState(msg.state);
        else setGameState(null);

        // Flush any action the user tapped while iOS Safari was waking up!
        if (pendingActionRef.current && ws.readyState === 1) {
          const queued = pendingActionRef.current;
          pendingActionRef.current = null;
          ws.send(
            JSON.stringify({
              type: 'player_action',
              roomCode: cleanCode,
              playerId: msg.playerId,
              action: queued.action,
              payload: queued.payload
            })
          );
        }
      } else if (msg.type === 'room_update') {
        setLobbyPlayers(msg.players || []);
      } else if (msg.type === 'game_started') {
        clearReveals();
        receiveState(msg.state);
      } else if (msg.type === 'sync_state') {
        receiveState(msg.state, msg.extra);
      } else if (msg.type === 'chat_message' || msg.type === 'chat_taunt') {
        const entry = msg.message || {
          id: `m_${Date.now()}_${Math.random()}`,
          playerId: msg.playerId,
          playerName: msg.playerName || 'Player',
          text: msg.text,
          ts: Date.now()
        };
        setChatMessages((prev) => {
          if (prev.some((m) => m.id === entry.id)) return prev;
          return [...prev, entry].slice(-50);
        });
        const myId = sessionInfoRef.current?.playerId;
        if (tabRef.current !== 'taunt' && entry.playerId !== myId) {
          setUnreadChat((c) => c + 1);
          setChatToast(entry);
          if (entry.targetId && entry.targetId === myId) buzz([35, 30, 35]);
          setTimeout(() => {
            setChatToast((curr) => (curr?.id === entry.id ? null : curr));
          }, 3400);
        }
      } else if (msg.type === 'room_closed') {
        returnToJoinScreen();
        setStatus(msg.message || 'The host closed this room.');
      } else if (msg.type === 'error') {
        // Fatal room/join errors return cleanly to Join Screen; transient issues keep retrying
        const fatal = ['ROOM_NOT_FOUND', 'DUPLICATE_NAME', 'ROOM_FULL', 'MATCH_IN_PROGRESS'];
        if (fatal.includes(msg.code)) returnToJoinScreen();
        setConnecting(false);
        setStatus(msg.message);
      }
    };
  };

  const scheduleReconnect = (immediate = false) => {
    if (manualLeaveRef.current || !sessionInfoRef.current) return;
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    const delay = immediate
      ? 60
      : Math.min(5000, 500 * Math.pow(1.6, Math.min(reconnectAttemptsRef.current, 6)));
    reconnectAttemptsRef.current += 1;
    reconnectTimerRef.current = setTimeout(() => {
      if (!manualLeaveRef.current && sessionInfoRef.current) {
        connectAndJoin(null, sessionInfoRef.current);
      }
    }, delay);
  };

  // Auto-rejoin saved phone session + iOS Safari wake-up / BFCache / visibility / heartbeat hooks
  useEffect(() => {
    const targetCode = (initialRoomCode || '').toUpperCase();
    const saved = loadPhoneSession(targetCode);
    if (saved && saved.roomCode && saved.name) {
      setRoomCode(saved.roomCode);
      setName(saved.name);
      if (saved.tokenId) setTokenId(saved.tokenId);
      if (saved.playerId) setPlayerId(saved.playerId);
      setHasJoinedRoom(true);
      sessionInfoRef.current = saved;
      connectAndJoin(null, saved);
    }

    const wakeUp = () => {
      if (manualLeaveRef.current || !sessionInfoRef.current) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      reconnectAttemptsRef.current = 0;
      const ws = wsRef.current;
      if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
        scheduleReconnect(true);
      } else if (ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(JSON.stringify({ type: 'ping' }));
        } catch {
          scheduleReconnect(true);
        }
      }
    };

    const heartbeat = setInterval(() => {
      if (manualLeaveRef.current || !sessionInfoRef.current) return;
      const ws = wsRef.current;
      if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
        if (typeof document === 'undefined' || document.visibilityState === 'visible') {
          scheduleReconnect(true);
        }
        return;
      }
      if (ws.readyState === WebSocket.OPEN) {
        // Detect iOS Safari silent dead socket (>28s with no pong/traffic)
        if (Date.now() - lastPongRef.current > 28000) {
          scheduleReconnect(true);
          return;
        }
        try {
          ws.send(JSON.stringify({ type: 'ping' }));
        } catch {
          scheduleReconnect(true);
        }
      }
    }, 12000);

    document.addEventListener('visibilitychange', wakeUp);
    window.addEventListener('pageshow', wakeUp);
    window.addEventListener('focus', wakeUp);
    window.addEventListener('online', wakeUp);

    return () => {
      manualLeaveRef.current = true;
      clearInterval(heartbeat);
      document.removeEventListener('visibilitychange', wakeUp);
      window.removeEventListener('pageshow', wakeUp);
      window.removeEventListener('focus', wakeUp);
      window.removeEventListener('online', wakeUp);
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
      }
      clearReveals();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sendAction = (action, payload = {}) => {
    buzz(action === 'buy' ? [30, 20, 40] : 25);
    const cleanCode = (sessionInfoRef.current?.roomCode || roomCode).trim().toUpperCase();
    if (!wsRef.current || wsRef.current.readyState !== 1 || !playerId) {
      // Queue tap during iOS Safari wake-up and trigger instant reconnect!
      if (action !== 'shake' && action !== 'shake_cancel') pendingActionRef.current = { action, payload };
      scheduleReconnect(true);
      return;
    }
    wsRef.current.send(
      JSON.stringify({
        type: 'player_action',
        roomCode: cleanCode,
        playerId,
        action,
        payload
      })
    );
  };

  const sendTaunt = (text, kind = 'chat') => {
    if (!wsRef.current || wsRef.current.readyState !== 1 || !String(text || '').trim()) return;
    const clean = String(text).trim().slice(0, 140);
    buzz(20);
    const activePlayers = gameState?.players || lobbyPlayers || [];
    const me = activePlayers.find((p) => p.id === playerId);
    const target = chatTargetId ? activePlayers.find((p) => p.id === chatTargetId) : null;

    wsRef.current.send(
      JSON.stringify({
        type: 'chat_message',
        roomCode: (sessionInfoRef.current?.roomCode || roomCode).trim().toUpperCase(),
        playerId,
        playerName: me?.name || name || 'Player',
        playerColor: me?.color || null,
        playerEmoji: me?.emoji || null,
        targetId: target?.id || null,
        targetName: target?.name || null,
        kind,
        text: clean
      })
    );
    setChatText('');
  };

  const handleLeaveGame = (permanent = false) => {
    manualLeaveRef.current = true;
    pendingActionRef.current = null;
    sessionInfoRef.current = null;
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    clearPhoneSession();
    if (wsRef.current) {
      try {
        if (wsRef.current.readyState === 1) {
          wsRef.current.send(
            JSON.stringify({
              type: 'leave_room',
              roomCode: roomCode.trim().toUpperCase(),
              playerId,
              permanent: Boolean(permanent)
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
    clearReveals();
    setConnected(false);
    setConnecting(false);
    setHasJoinedRoom(false);
    setPlayerId(null);
    setLobbyPlayers([]);
    setGameState(null);
    setChatMessages([]);
    setUnreadChat(0);
    setChatTargetId('');
    setChatToast(null);
    setTab('play');
    setShowExitConfirm(false);
    setStatus('');
  };

  const activePlayer = gameState ? getCurrentPlayer(gameState) : null;
  const canRoll =
    connected &&
    !waiting &&
    !thrown &&
    activePlayer?.id === playerId &&
    gameState?.phase === 'roll' &&
    !gameState.pendingTrade;
  const shake = useShakeToRoll({
    enabled: canRoll,
    onStart: () => sendAction('shake'),
    onCancel: () => sendAction('shake_cancel'),
    onRoll: (power) => {
      sendAction('roll', { power });
      setThrown(true);
    }
  });
  useEffect(() => {
    if (!thrown) return undefined;
    // If the throw got lost on the way, hand the dice back
    const timer = setTimeout(() => setThrown(false), 4000);
    return () => clearTimeout(timer);
  }, [thrown]);

  const handleQRScanned = (scannedCode) => {
    setShowScanner(false);
    setRoomCode(scannedCode);
    setStatus(`Scanned Room ${scannedCode}!`);
    // If player already entered/saved their name, join immediately in 1 tap!
    if (name.trim()) {
      connectAndJoin(null, { roomCode: scannedCode, name: name.trim(), tokenId });
    } else {
      setTimeout(() => nameInputRef.current?.focus(), 80);
    }
  };

  // --- JOIN SCREEN (only before joining; never kicks out during iOS Safari background blips!) ---
  if (!hasJoinedRoom) {
    return (
      <div className="phone-shell">
        <div className="phone-card" style={{ maxWidth: 420, width: 'calc(100% - 24px)', margin: 'auto' }}>
          <div style={{ position: 'relative', textAlign: 'center', marginBottom: 16 }}>
            {onExitToMainApp && (
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                style={{ position: 'absolute', left: -4, top: 0 }}
                onClick={onExitToMainApp}
              >
                <ArrowLeft size={15} /> Menu
              </button>
            )}
            <div className="brand-badge font-display" style={{ display: 'inline-block', fontSize: 18, padding: '6px 16px' }}>
              MONOPOLU 3D
            </div>
            <p style={{ color: 'var(--muted)', fontSize: 12.5, marginTop: 6 }}>
              Phone Controller · Scan TV QR or Enter Code
            </p>
          </div>

          <button
            type="button"
            className="btn btn-gold"
            style={{ width: '100%', padding: '13px', fontSize: 15, marginBottom: 12 }}
            onClick={() => setShowScanner(true)}
          >
            <QrCode size={18} /> Scan TV QR Code
          </button>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, color: 'var(--muted)', fontSize: 11.5, marginBottom: 10 }}>
            <span style={{ flex: 1, height: 1, background: 'var(--border)' }} />
            <span>or enter room code</span>
            <span style={{ flex: 1, height: 1, background: 'var(--border)' }} />
          </div>

          <form onSubmit={connectAndJoin} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div>
              <label style={{ fontSize: 12, color: 'var(--muted)', display: 'block', marginBottom: 4 }}>
                Room Code
              </label>
              <input
                className="input"
                value={roomCode}
                onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                placeholder="ABCD"
                maxLength={6}
                style={{ fontSize: 22, letterSpacing: 6, textAlign: 'center', fontWeight: 900 }}
              />
            </div>

            <div>
              <label style={{ fontSize: 12, color: 'var(--muted)', display: 'block', marginBottom: 4 }}>
                Your Name
              </label>
              <input
                ref={nameInputRef}
                className="input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Enter your name"
                maxLength={14}
                required
              />
            </div>

            <div>
              <label style={{ fontSize: 12, color: 'var(--muted)', display: 'block', marginBottom: 6 }}>
                Choose Your 3D Token
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
                {TOKEN_STYLES.map((t) => (
                  <button
                    type="button"
                    key={t.id}
                    onClick={() => setTokenId(t.id)}
                    style={{
                      padding: '10px 4px',
                      borderRadius: 12,
                      border: tokenId === t.id ? `2px solid ${t.color}` : '1px solid var(--border)',
                      background: tokenId === t.id ? 'var(--green-soft)' : '#ffffff',
                      color: 'var(--ink)',
                      fontSize: 24,
                      cursor: 'pointer'
                    }}
                  >
                    <div>{t.emoji}</div>
                    <div style={{ fontSize: 10, color: 'var(--muted)', marginTop: 2 }}>
                      {t.name.split(' ')[1] || t.name}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {status && (
              <p role="status" style={{ fontSize: 13, color: 'var(--amber)', textAlign: 'center', marginTop: 2 }}>{status}</p>
            )}

            <button
              type="submit"
              className="btn"
              disabled={connecting}
              style={{ width: '100%', padding: '13px', fontSize: 15, marginTop: 2 }}
            >
              <Wifi size={17} /> {connecting ? 'Joining...' : 'Join with Code'}
            </button>
          </form>

          {!isAppInstalled && (
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              style={{ width: '100%', marginTop: 10, color: 'var(--green)' }}
              onClick={triggerAppInstall}
            >
              <Download size={14} /> {isIOSDevice ? 'Add to iPhone Home Screen' : 'Install App'}
            </button>
          )}
        </div>

        {showScanner && (
          <QRScannerModal
            onDetected={handleQRScanned}
            onClose={() => setShowScanner(false)}
          />
        )}

        {showInstallGuide && (
          <InstallAppModal
            isIOS={isIOSDevice}
            isIOSSafari={isIOSSafariBrowser}
            onClose={closeInstallGuide}
          />
        )}
      </div>
    );
  }

  // --- WAITING LOBBY ---
  if (!gameState) {
    return (
      <div className="phone-shell">
        {!connected && (
          <div className="phone-offline" role="status">
            {status || 'Reconnecting...'}
          </div>
        )}
        <div className="phone-card" style={{ maxWidth: 420, margin: 'auto', textAlign: 'center' }}>
          <div className="brand-badge font-display" style={{ display: 'inline-block', fontSize: 18, marginBottom: 10 }}>
            ROOM {roomCode.toUpperCase()}
          </div>
          <h2 style={{ fontSize: 20, marginBottom: 6 }}>
            {connected ? "You're Connected! 🎉" : 'Reconnecting to room...'}
          </h2>
          <p style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 16 }}>
            Look at the computer screen. Waiting for the host to start the game...
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 16 }}>
            {lobbyPlayers.map((p) => {
              const tok = TOKEN_STYLES.find((t) => t.id === p.tokenId);
              return (
                <div
                  key={p.id}
                  style={{
                    padding: '10px 14px',
                    borderRadius: 10,
                    background: p.id === playerId ? 'var(--green-soft)' : '#ffffff',
                    border: p.id === playerId ? '1px solid var(--green)' : '1px solid var(--border)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center'
                  }}
                >
                  <span style={{ fontWeight: 700 }}>
                    {tok?.emoji} {p.name} {p.id === playerId ? '(You)' : ''}
                  </span>
                  <span style={{ fontSize: 12, color: 'var(--green)', fontWeight: 700 }}>Ready</span>
                </div>
              );
            })}
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, justifyContent: 'center' }}>
            {QUICK_TAUNTS.slice(0, 4).map((t) => (
              <button key={t} className="btn btn-sm" onClick={() => sendTaunt(t)}>
                {t}
              </button>
            ))}
          </div>

          <button
            className="btn btn-sm btn-red"
            style={{ width: '100%', marginTop: 16 }}
            onClick={handleLeaveGame}
          >
            <LogOut size={14} /> Leave Room
          </button>
        </div>
      </div>
    );
  }

  // --- OMI 3D PRIVATE-HAND PHONE CONTROLLER ---
  if (gameState.game === 'omi') {
    return (
      <OmiPhoneController
        gameState={gameState}
        playerId={playerId}
        roomCode={roomCode.toUpperCase()}
        connected={connected}
        onAction={sendAction}
        onLeave={() => handleLeaveGame(false)}
      />
    );
  }

  // --- ACTIVE GAME CONTROLLER ---
  const myPlayer = gameState.players.find((p) => p.id === playerId);
  const currentPlayer = getCurrentPlayer(gameState);
  const isMyTurn = currentPlayer?.id === playerId;
  const myNetWorth = myPlayer ? getPlayerNetWorth(gameState, myPlayer.id) : 0;
  const ownedSpaces = BOARD_SPACES.filter(
    (s) => isOwnable(s) && gameState.properties[s.id]?.ownerId === playerId
  );
  const pendingSpace =
    gameState.pendingPurchase !== null ? BOARD_SPACES[gameState.pendingPurchase] : null;
  const myAuctionTurn =
    gameState.phase === 'auction' &&
    gameState.auction &&
    gameState.players[gameState.auction.currentBidderIndex]?.id === playerId;
  const incomingTrade = gameState.pendingTrade?.toId === playerId ? gameState.pendingTrade : null;
  const tradePartners = gameState.players.filter((p) => !p.bankrupt && p.id !== playerId);
  const effectiveTradeToId = tradeToId || tradePartners[0]?.id || '';
  const tradePartner = gameState.players.find((p) => p.id === effectiveTradeToId);
  const partnerProps = BOARD_SPACES.filter(
    (s) => isOwnable(s) && gameState.properties[s.id]?.ownerId === effectiveTradeToId && gameState.properties[s.id].houses === 0
  );
  const myTradableProps = ownedSpaces.filter((s) => gameState.properties[s.id]?.houses === 0);

  return (
    <div className="phone-shell">
      {!connected && (
        <div className="phone-offline" role="status">
          {status || 'Reconnecting...'}
        </div>
      )}
      {/* Sticky Player Status Header */}
      <div className="phone-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
          <span
            style={{
              width: 34,
              height: 34,
              borderRadius: '50%',
              background: myPlayer?.color || '#f59e0b',
              display: 'grid',
              placeItems: 'center',
              fontSize: 18
            }}
          >
            {myPlayer?.emoji}
          </span>
          <div>
            <div style={{ fontWeight: 800, fontSize: 15, display: 'flex', alignItems: 'center', gap: 6 }}>
              {myPlayer?.name}
              {myPlayer?.inJail && <span style={{ fontSize: 11, color: '#f87171' }}>🔒 JAIL</span>}
            </div>
            <div style={{ fontSize: 11, color: 'var(--muted)' }}>
              {BOARD_SPACES[myPlayer?.position || 0]?.name} · Worth ${myNetWorth}
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontWeight: 900, fontSize: 20, color: 'var(--green)', fontVariantNumeric: 'tabular-nums' }}>${myPlayer?.cash ?? 0}</div>
            <div style={{ fontSize: 10, color: connected ? 'var(--gold)' : 'var(--amber)' }}>
              {connected ? (
                `Turn #${gameState.turnNumber} · ${roomCode.toUpperCase()}`
              ) : (
                <button
                  type="button"
                  onClick={() => scheduleReconnect(true)}
                  style={{
                    background: 'var(--amber-soft)',
                    border: '1px solid #e6cfa5',
                    color: 'var(--amber)',
                    borderRadius: 999,
                    padding: '1px 7px',
                    fontSize: 10,
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                >
                  Syncing · Tap to retry
                </button>
              )}
            </div>
          </div>
          <button
            className="btn btn-sm btn-red"
            style={{ padding: '7px 8px' }}
            onClick={() => setShowExitConfirm(true)}
            title="Exit Game"
          >
            <LogOut size={15} />
          </button>
        </div>
      </div>

      {/* Incoming Chat / @Mention Toast Banner (tap to jump to Chat) */}
      {chatToast && tab !== 'taunt' && (
        <button
          type="button"
          onClick={() => {
            setChatToast(null);
            setTab('taunt');
          }}
          style={{
            margin: '8px 12px 0',
            padding: '8px 12px',
            borderRadius: 10,
            border: chatToast.targetId === playerId ? '1px solid #d97706' : '1px solid var(--border-strong)',
            background: chatToast.targetId === playerId ? 'var(--amber-soft)' : 'var(--surface)',
            color: 'var(--ink)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            fontSize: 12,
            textAlign: 'left',
            boxShadow: 'var(--shadow-sm)',
            cursor: 'pointer'
          }}
        >
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            <strong>{chatToast.playerName}</strong>
            {chatToast.targetName ? ` → @${chatToast.targetName}` : ''}: {chatToast.text}
          </span>
          <span style={{ color: 'var(--green)', fontWeight: 700, fontSize: 11, flexShrink: 0 }}>Reply</span>
        </button>
      )}

      {/* Main Scrollable Controller Body */}
      <div className="phone-body">
        {/* Victory State */}
        {gameState.phase === 'gameover' && (
          <div className="phone-card" style={{ textAlign: 'center', marginBottom: 12 }}>
            <Trophy size={46} color="var(--amber)" style={{ margin: '0 auto 8px' }} />
            <h2 className="font-display" style={{ fontSize: 24, color: 'var(--ink)' }}>
              {gameState.winnerId === playerId ? 'YOU WON!' : 'GAME OVER'}
            </h2>
            <p style={{ fontSize: 14, color: 'var(--ink-soft)', marginTop: 6 }}>
              Winner: <strong>{gameState.players.find((p) => p.id === gameState.winnerId)?.name}</strong>
            </p>
            <button
              className="btn btn-red"
              style={{ width: '100%', marginTop: 12 }}
              onClick={handleLeaveGame}
            >
              <LogOut size={15} /> Leave Game
            </button>
          </div>
        )}

        {/* Incoming Trade Offer Alert (always shown immediately on phone!) */}
        {incomingTrade && (
          <div className="phone-card" style={{ borderColor: '#c084fc', marginBottom: 12 }}>
            <div style={{ fontWeight: 800, color: '#c084fc', marginBottom: 6 }}>
              🤝 Trade Offer from {gameState.players.find((p) => p.id === incomingTrade.fromId)?.name}
            </div>
            {incomingTrade.message && (
              <p style={{ fontSize: 12, fontStyle: 'italic', marginBottom: 8 }}>&ldquo;{incomingTrade.message}&rdquo;</p>
            )}
            <div className="grid-2" style={{ fontSize: 12, marginBottom: 10 }}>
              <div style={{ background: 'rgba(16,185,129,0.1)', padding: 8, borderRadius: 8 }}>
                <div style={{ fontWeight: 700, color: 'var(--green)' }}>You Get</div>
                {incomingTrade.offerCash > 0 && <div>💵 ${incomingTrade.offerCash}</div>}
                {incomingTrade.offerImmunity > 0 && <div>🛡️ {incomingTrade.offerImmunity}× Pass</div>}
                {(incomingTrade.offerProps || []).map((id) => (
                  <div key={id}>🏠 {BOARD_SPACES[id]?.name}</div>
                ))}
              </div>
              <div style={{ background: 'rgba(239,68,68,0.1)', padding: 8, borderRadius: 8 }}>
                <div style={{ fontWeight: 700, color: '#f87171' }}>You Give</div>
                {incomingTrade.requestCash > 0 && <div>💵 ${incomingTrade.requestCash}</div>}
                {(incomingTrade.requestProps || []).map((id) => (
                  <div key={id}>🏠 {BOARD_SPACES[id]?.name}</div>
                ))}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn btn-green" style={{ flex: 1 }} onClick={() => sendAction('trade_accept')}>
                Accept
              </button>
              <button className="btn btn-red" style={{ flex: 1 }} onClick={() => sendAction('trade_decline')}>
                Decline
              </button>
            </div>
          </div>
        )}

        {/* Live Auction Alert */}
        {myAuctionTurn && gameState.auction && (
          <div className="phone-card" style={{ borderColor: 'var(--gold)', marginBottom: 12, textAlign: 'center' }}>
            <div style={{ fontSize: 11, color: 'var(--gold)', fontWeight: 800, textTransform: 'uppercase' }}>
              🔨 Your Turn to Bid!
            </div>
            <div style={{ fontSize: 19, fontWeight: 800, margin: '4px 0' }}>
              {BOARD_SPACES[gameState.auction.spaceId]?.name}
            </div>
            <div style={{ fontSize: 28, fontWeight: 900, color: 'var(--gold)', marginBottom: 10 }}>
              High Bid: ${gameState.auction.highestBid}
            </div>
            <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
              {[10, 50, 100].map((inc) => {
                const amt = gameState.auction.highestBid + inc;
                return (
                  <button
                    key={inc}
                    className="btn btn-gold"
                    style={{ flex: 1, padding: '12px 6px' }}
                    disabled={(myPlayer?.cash || 0) < amt}
                    onClick={() => sendAction('auction_bid', { amount: amt })}
                  >
                    <Gavel size={14} /> ${amt}
                  </button>
                );
              })}
            </div>
            <button className="btn btn-red" style={{ width: '100%' }} onClick={() => sendAction('auction_pass')}>
              Pass / Drop Out
            </button>
          </div>
        )}

        {/* TAB 1: PLAY */}
        {tab === 'play' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {/* Dice Readout */}
            <div className="phone-card" style={{ textAlign: 'center' }}>
              <div style={{ fontSize: 11, color: 'var(--muted)', marginBottom: 8 }}>
                {isMyTurn ? "IT'S YOUR TURN!" : `Watching ${currentPlayer?.emoji} ${currentPlayer?.name}`}
              </div>
              <div style={{ display: 'flex', justifyContent: 'center', gap: 10, marginBottom: 10 }}>
                <div className="die-chip" style={{ width: 46, height: 46, fontSize: 24 }}>
                  {rolling || thrown || shake.shaking ? '·' : (diceShown || gameState.dice)[0]}
                </div>
                <div className="die-chip" style={{ width: 46, height: 46, fontSize: 24 }}>
                  {rolling || thrown || shake.shaking ? '·' : (diceShown || gameState.dice)[1]}
                </div>
                {gameState.speedDie && (
                  <div
                    className="die-chip"
                    style={{
                      width: 46,
                      height: 46,
                      fontSize: 20,
                      background: 'linear-gradient(135deg,#fde68a,#d4af37)'
                    }}
                  >
                    {gameState.speedDieResult === 'bus'
                      ? '🚌'
                      : gameState.speedDieResult === 'monopoly'
                      ? '🎩'
                      : gameState.speedDieResult
                      ? `⚡${gameState.speedDieResult}`
                      : '⚡'}
                  </div>
                )}
              </div>

              {(waiting || thrown) && (
                <p style={{ fontSize: 14, fontWeight: 700, color: 'var(--green)', padding: '12px 0' }}>
                  {rolling || thrown ? '🎲 Watch the dice!' : 'Moving...'}
                </p>
              )}

              {/* Roll Button */}
              {isMyTurn && !waiting && !thrown && gameState.phase === 'roll' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <button
                    className="btn btn-gold"
                    style={{
                      width: '100%',
                      padding: '18px',
                      fontSize: 19,
                      borderRadius: 14,
                      touchAction: 'none',
                      userSelect: 'none',
                      WebkitUserSelect: 'none',
                      WebkitTouchCallout: 'none'
                    }}
                    disabled={!canRoll}
                    {...shake.buttonProps}
                  >
                    <Dices size={24} /> {shake.shaking ? 'LET GO TO THROW!' : 'HOLD TO SHAKE'}
                  </button>
                  {shake.motion === 'on' && (
                    <p style={{ fontSize: 12, color: 'var(--muted)' }}>or shake your phone, then stop to throw</p>
                  )}
                  {shake.motion === 'ask' && (
                    <button className="btn btn-sm" onClick={shake.enableMotion}>
                      📳 Shake phone to roll
                    </button>
                  )}
                  {shake.motion === 'denied' && (
                    <p style={{ fontSize: 12, color: 'var(--muted)' }}>
                      Motion access is off, so use the button to roll.
                    </p>
                  )}

                  {myPlayer?.inJail && (
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button
                        className="btn btn-red"
                        style={{ flex: 1 }}
                        disabled={(myPlayer?.cash || 0) < 50}
                        onClick={() => sendAction('pay_bail')}
                      >
                        <ShieldAlert size={15} /> Pay $50 Bail
                      </button>
                      {myPlayer?.jailCards > 0 && (
                        <button className="btn btn-green" style={{ flex: 1 }} onClick={() => sendAction('use_jail_card')}>
                          Use Jail Card
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Unowned Property Buy / Auction */}
              {isMyTurn && !waiting && gameState.phase === 'decision' && pendingSpace && (
                <div style={{ marginTop: 6 }}>
                  <div
                    style={{
                      background: COLOR_GROUPS[pendingSpace.group]?.hex || '#475569',
                      borderRadius: 10,
                      padding: '10px 12px',
                      marginBottom: 10,
                      fontWeight: 800
                    }}
                  >
                    {pendingSpace.name} — ${pendingSpace.price}
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      className="btn btn-green"
                      style={{ flex: 1, padding: '14px' }}
                      disabled={(myPlayer?.cash || 0) < pendingSpace.price}
                      onClick={() => sendAction('buy')}
                    >
                      Buy (${pendingSpace.price})
                    </button>
                    <button
                      className="btn btn-red"
                      style={{ flex: 1, padding: '14px' }}
                      onClick={() => sendAction('start_auction')}
                    >
                      <Gavel size={16} /> Auction
                    </button>
                  </div>
                </div>
              )}

              {/* Chance / Community Chest Card */}
              {isMyTurn && !waiting && gameState.phase === 'card' && gameState.activeCard && (
                <div style={{ marginTop: 6 }}>
                  <div style={{ fontSize: 12, fontWeight: 800, color: 'var(--gold)', marginBottom: 6 }}>
                    {gameState.activeCard.deck === 'chance' ? '❓ CHANCE CARD' : '💎 COMMUNITY CHEST'}
                  </div>
                  <p style={{ fontSize: 15, marginBottom: 12 }}>{gameState.activeCard.card.text}</p>
                  <button
                    className="btn btn-gold"
                    style={{ width: '100%', padding: '14px' }}
                    onClick={() => sendAction('resolve_card')}
                  >
                    Apply Card
                  </button>
                </div>
              )}

              {/* End Turn */}
              {isMyTurn && !waiting && gameState.phase === 'decision' && !pendingSpace && (
                <button
                  className="btn btn-gold"
                  style={{ width: '100%', padding: '16px', fontSize: 16, marginTop: 4 }}
                  onClick={() => sendAction('end_turn')}
                >
                  <CheckCircle2 size={18} />{' '}
                  {gameState.canRollAgain ? 'Roll Again (Doubles!)' : 'End Turn'}
                </button>
              )}

              {!isMyTurn && gameState.phase !== 'gameover' && (
                <p style={{ fontSize: 13, color: 'var(--muted)' }}>
                  Watch the 3D board on the computer screen!
                </p>
              )}
            </div>

            {/* Recent Events Feed */}
            <div className="phone-card">
              <div style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: 1, color: 'var(--gold)', marginBottom: 6, fontWeight: 700 }}>
                Latest Action
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {(gameState.log || []).slice(0, 4).map((entry) => (
                  <div key={entry.id} className={`log-item ${entry.type}`} style={{ fontSize: 12 }}>
                    {entry.text}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: PORTFOLIO & LOANS */}
        {tab === 'land' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="phone-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <div style={{ fontSize: 12 }}>
                <div style={{ fontWeight: 800, color: 'var(--gold)' }}>
                  <Landmark size={13} style={{ verticalAlign: -2, marginRight: 4 }} />
                  Bank Loans ({myPlayer?.loans || 0}/{MAX_BANK_LOANS})
                </div>
                <div style={{ fontSize: 11, color: 'var(--muted)' }}>$15 interest each GO</div>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  className="btn btn-sm btn-gold"
                  disabled={(myPlayer?.loans || 0) >= MAX_BANK_LOANS}
                  onClick={() => sendAction('take_loan')}
                >
                  +${BANK_LOAN_AMOUNT}
                </button>
                {(myPlayer?.loans || 0) > 0 && (
                  <button
                    className="btn btn-sm btn-green"
                    disabled={(myPlayer?.cash || 0) < BANK_LOAN_REPAY}
                    onClick={() => sendAction('repay_loan')}
                  >
                    -${BANK_LOAN_REPAY}
                  </button>
                )}
              </div>
            </div>

            {ownedSpaces.length === 0 ? (
              <div className="phone-card" style={{ textAlign: 'center', color: 'var(--muted)', fontSize: 13 }}>
                You don&apos;t own any properties yet.
              </div>
            ) : (
              ownedSpaces.map((space) => {
                const prop = gameState.properties[space.id];
                const monopoly = hasMonopoly(gameState, playerId, space.group);
                return (
                  <div key={space.id} className="phone-card" style={{ padding: 0, overflow: 'hidden' }}>
                    <button
                      className="deed-toggle"
                      aria-expanded={openDeedId === space.id}
                      onClick={() => setOpenDeedId(openDeedId === space.id ? null : space.id)}
                      style={{ background: COLOR_GROUPS[space.group].hex, color: inkOnGroup(space.group) }}
                    >
                      <span>{space.name}</span>
                      <span>
                        {prop.mortgaged
                          ? 'MORTGAGED'
                          : prop.houses === 5
                          ? '🏨 HOTEL'
                          : prop.houses > 0
                          ? `🏠×${prop.houses}`
                          : monopoly
                          ? 'MONOPOLY'
                          : `$${space.price}`}{' '}
                        {openDeedId === space.id ? '▴' : '▾'}
                      </span>
                    </button>
                    {openDeedId === space.id && (
                      <div style={{ padding: '10px 12px 0' }}>
                        <DeedFace space={space} state={gameState} />
                      </div>
                    )}
                    <div style={{ padding: 10, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {space.type === 'property' && (
                        <>
                          <button
                            className="btn btn-sm btn-green"
                            disabled={!canBuildHouse(gameState, playerId, space.id)}
                            onClick={() => sendAction('build', { spaceId: space.id })}
                          >
                            +{prop.houses === 4 ? 'Hotel' : 'House'} (${space.houseCost})
                          </button>
                          {prop.houses > 0 && (
                            <button
                              className="btn btn-sm"
                              disabled={!canSellHouse(gameState, playerId, space.id)}
                              onClick={() => sendAction('sell_house', { spaceId: space.id })}
                            >
                              Sell +${Math.floor(space.houseCost / 2)}
                            </button>
                          )}
                        </>
                      )}
                      {!prop.mortgaged ? (
                        <button
                          className="btn btn-sm"
                          disabled={!canMortgage(gameState, playerId, space.id)}
                          onClick={() => sendAction('mortgage', { spaceId: space.id })}
                        >
                          <ArrowDownCircle size={13} /> +${Math.floor(space.price / 2)}
                        </button>
                      ) : (
                        <button
                          className="btn btn-sm btn-gold"
                          disabled={!canUnmortgage(gameState, playerId, space.id)}
                          onClick={() => sendAction('mortgage', { spaceId: space.id })}
                        >
                          <ArrowUpCircle size={13} /> -${Math.ceil(space.price * 0.55)}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* TAB 3: TRADE */}
        {tab === 'trade' && (
          <div className="phone-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontWeight: 800, color: 'var(--gold)', fontSize: 15 }}>Propose Trade</div>
            <select
              className="input"
              value={effectiveTradeToId}
              onChange={(e) => {
                setTradeToId(e.target.value);
                setRequestProps([]);
              }}
            >
              {tradePartners.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} (${p.cash})
                </option>
              ))}
            </select>

            <div className="grid-2" style={{ gap: 8 }}>
              <div>
                <label style={{ fontSize: 11, color: 'var(--muted)' }}>You Offer ($)</label>
                <input
                  type="number"
                  className="input"
                  value={offerCash}
                  onChange={(e) => setOfferCash(Math.max(0, Number(e.target.value)))}
                />
              </div>
              <div>
                <label style={{ fontSize: 11, color: 'var(--muted)' }}>You Ask ($)</label>
                <input
                  type="number"
                  className="input"
                  value={requestCash}
                  onChange={(e) => setRequestCash(Math.max(0, Number(e.target.value)))}
                />
              </div>
            </div>

            {myTradableProps.length > 0 && (
              <div>
                <div style={{ fontSize: 11, color: 'var(--gold)', marginBottom: 4 }}>Your Properties to Offer:</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {myTradableProps.map((s) => (
                    <button
                      type="button"
                      key={s.id}
                      className={`btn btn-sm ${offerProps.includes(s.id) ? 'btn-gold' : ''}`}
                      onClick={() =>
                        setOfferProps(offerProps.includes(s.id) ? offerProps.filter((x) => x !== s.id) : [...offerProps, s.id])
                      }
                    >
                      {s.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {partnerProps.length > 0 && (
              <div>
                <div style={{ fontSize: 11, color: 'var(--blue)', marginBottom: 4 }}>
                  {tradePartner?.name}&apos;s Properties You Want:
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {partnerProps.map((s) => (
                    <button
                      type="button"
                      key={s.id}
                      className={`btn btn-sm ${requestProps.includes(s.id) ? 'btn-blue' : ''}`}
                      onClick={() =>
                        setRequestProps(
                          requestProps.includes(s.id) ? requestProps.filter((x) => x !== s.id) : [...requestProps, s.id]
                        )
                      }
                    >
                      {s.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span>🛡️ Include Free-Stay Rent Pass:</span>
              <select
                className="input"
                style={{ width: 68, padding: '4px 6px' }}
                value={offerImmunity}
                onChange={(e) => setOfferImmunity(Number(e.target.value))}
              >
                {[0, 1, 2, 3].map((n) => (
                  <option key={n} value={n}>
                    {n}×
                  </option>
                ))}
              </select>
            </label>

            <button
              className="btn btn-gold"
              style={{ width: '100%', padding: '12px' }}
              disabled={!effectiveTradeToId}
              onClick={() => {
                sendAction('trade_propose', {
                  fromId: playerId,
                  toId: effectiveTradeToId,
                  offerCash: Number(offerCash) || 0,
                  requestCash: Number(requestCash) || 0,
                  offerProps,
                  requestProps,
                  offerImmunity: Number(offerImmunity) || 0
                });
                setOfferCash(0);
                setRequestCash(0);
                setOfferProps([]);
                setRequestProps([]);
                setTab('play');
              }}
            >
              <Handshake size={16} /> Send Offer to {tradePartner?.name}
            </button>
          </div>
        )}

        {/* TAB 4: LIVE ROOM CHAT, @MENTIONS & 3D SPEECH BUBBLES */}
        {tab === 'taunt' && (
          <div
            className="phone-card"
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              minHeight: 'calc(100vh - 185px)',
              maxHeight: 'calc(100vh - 165px)'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ fontWeight: 800, color: 'var(--ink)', fontSize: 14.5 }}>
                Table Chat &amp; 3D Bubbles
              </div>
              <span style={{ fontSize: 11, color: 'var(--muted)' }}>Shows on TV &amp; phones</span>
            </div>

            {/* Live Message Thread */}
            <div
              style={{
                flex: 1,
                minHeight: 160,
                overflowY: 'auto',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
                padding: '6px 2px'
              }}
            >
              {chatMessages.length === 0 ? (
                <div className="chat-empty">
                  No messages yet. Tap a quick reaction or @mention a friend to pop a 3D bubble over your token!
                </div>
              ) : (
                chatMessages.map((m) => {
                  const isMine = m.playerId === playerId;
                  const mentionsMe = m.targetId && m.targetId === playerId;
                  return (
                    <div
                      key={m.id}
                      className={`chat-msg-card ${isMine ? 'is-mine' : ''} ${mentionsMe ? 'mention-me' : ''}`}
                    >
                      <div className="chat-msg-meta">
                        <span className="chat-msg-author">
                          <span>{m.playerEmoji || '💬'}</span>
                          <strong>{isMine ? 'You' : m.playerName}</strong>
                          {m.targetName && <span className="chat-mention-pill">@{m.targetName}</span>}
                        </span>
                        <span className="chat-msg-time">{formatTimeShort(m.ts)}</span>
                      </div>
                      <div className="chat-msg-body">{m.text}</div>
                    </div>
                  );
                })
              )}
              <div ref={chatEndRef} />
            </div>

            {/* @Mention Target Selector */}
            <div className="chat-target-strip">
              <button
                type="button"
                className={`chat-target-chip ${!chatTargetId ? 'active' : ''}`}
                onClick={() => setChatTargetId('')}
              >
                Everyone
              </button>
              {tradePartners.map((p) => (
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

            {/* Quick Reactions */}
            <div className="chat-quick-strip">
              {QUICK_TAUNTS.map((t) => (
                <button
                  key={t}
                  type="button"
                  className="chat-quick-chip"
                  style={{ padding: '6px 10px', fontSize: 12 }}
                  onClick={() => sendTaunt(t, 'taunt')}
                >
                  {t}
                </button>
              ))}
            </div>

            {/* Message Input */}
            <form
              style={{ display: 'flex', gap: 8 }}
              onSubmit={(e) => {
                e.preventDefault();
                sendTaunt(chatText, 'chat');
              }}
            >
              <input
                className="input"
                placeholder={
                  chatTargetId
                    ? `Message @${gameState.players.find((p) => p.id === chatTargetId)?.name || 'player'}...`
                    : 'Write a message...'
                }
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
                maxLength={140}
              />
              <button type="submit" className="btn btn-gold" disabled={!chatText.trim()}>
                <Send size={16} />
              </button>
            </form>
          </div>
        )}
      </div>

      {/* Exit Game Confirmation Overlay */}
      {showExitConfirm && (
        <div className="modal-backdrop" onClick={() => setShowExitConfirm(false)}>
          <div className="phone-card" style={{ maxWidth: 340, width: '100%', textAlign: 'center' }} onClick={(e) => e.stopPropagation()}>
            <LogOut size={32} color="#f87171" style={{ margin: '0 auto 8px' }} />
            <h3 className="font-display" style={{ fontSize: 20, color: 'var(--gold)', marginBottom: 6 }}>
              Leave Game?
            </h3>
            <p style={{ fontSize: 12, color: 'var(--ink-soft)', marginBottom: 14, lineHeight: 1.45 }}>
              Step away to rejoin room <strong>{roomCode.toUpperCase()}</strong> later, or leave permanently (your properties return to the Bank).
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <button className="btn btn-gold" style={{ width: '100%' }} onClick={() => handleLeaveGame(false)}>
                Step Away (Rejoin Later)
              </button>
              <button className="btn btn-red" style={{ width: '100%' }} onClick={() => handleLeaveGame(true)}>
                <LogOut size={14} /> Leave Match Permanently
              </button>
              <button className="btn" style={{ width: '100%' }} onClick={() => setShowExitConfirm(false)}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bottom Navigation Tabs */}
      <div className="phone-nav">
        {[
          { id: 'play', label: 'Play', icon: Dices },
          { id: 'land', label: `Land (${ownedSpaces.length})`, icon: Home },
          { id: 'trade', label: 'Trade', icon: Handshake },
          { id: 'taunt', label: 'Chat', icon: MessageCircle, badge: unreadChat }
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              className={`phone-nav-btn ${tab === item.id ? 'active' : ''}`}
              style={{ position: 'relative' }}
              onClick={() => setTab(item.id)}
            >
              <div style={{ position: 'relative', display: 'inline-flex' }}>
                <Icon size={18} />
                {item.badge > 0 && (
                  <span
                    className="unread-badge"
                    style={{ position: 'absolute', top: -6, right: -12 }}
                  >
                    {item.badge}
                  </span>
                )}
              </div>
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
