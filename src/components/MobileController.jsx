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
  LogOut
} from 'lucide-react';
import { BOARD_SPACES, COLOR_GROUPS, TOKEN_STYLES, applyBoardEdition, isOwnable } from '../game/boardData';
import { buildRoomWsUrl, getDefaultWsUrl } from '../game/network';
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
  '💸 Pay up!',
  '😂 Haha!',
  '😱 Oh no!',
  '🤝 Deal?',
  '🔥 Monopoly!',
  '👑 Bow down!'
];

export default function MobileController({ initialRoomCode = '' }) {
  const wsRef = useRef(null);
  const manualLeaveRef = useRef(false);
  const reconnectTimerRef = useRef(null);
  const reconnectAttemptsRef = useRef(0);

  const [roomCode, setRoomCode] = useState((initialRoomCode || '').toUpperCase());
  const [name, setName] = useState(() => localStorage.getItem('monopolu_phone_name') || '');
  const [tokenId, setTokenId] = useState('car');
  const [status, setStatus] = useState('');
  const [connected, setConnected] = useState(false);

  const [playerId, setPlayerId] = useState(null);
  const [lobbyPlayers, setLobbyPlayers] = useState([]);
  const [gameState, setGameState] = useState(null);
  const [tab, setTab] = useState('play'); // 'play' | 'land' | 'trade' | 'taunt'
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const [chatText, setChatText] = useState('');

  // Trade form state
  const [tradeToId, setTradeToId] = useState('');
  const [offerCash, setOfferCash] = useState(0);
  const [requestCash, setRequestCash] = useState(0);
  const [offerProps, setOfferProps] = useState([]);
  const [requestProps, setRequestProps] = useState([]);
  const [offerImmunity, setOfferImmunity] = useState(0);

  const serverUrl = getDefaultWsUrl();

  const SESSION_KEY = 'monopolu_phone_session_v1';

  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null');
      const targetCode = (initialRoomCode || '').toUpperCase();
      if (saved && saved.roomCode === targetCode && saved.name) {
        setName(saved.name);
        if (saved.tokenId) setTokenId(saved.tokenId);
        connectAndJoin(null, { roomCode: saved.roomCode, name: saved.name, tokenId: saved.tokenId });
      }
    } catch {
      // Ignore storage errors
    }
    return () => {
      manualLeaveRef.current = true;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      if (wsRef.current) wsRef.current.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const connectAndJoin = (e, override = null) => {
    if (e) e.preventDefault();
    const cleanCode = (override?.roomCode || roomCode).trim().toUpperCase();
    const cleanName = (override?.name || name).trim() || 'Phone Player';
    const chosenToken = override?.tokenId || tokenId;
    if (!cleanCode) {
      setStatus('Enter the 4-letter Room Code shown on the computer.');
      return;
    }

    manualLeaveRef.current = false;
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }

    localStorage.setItem('monopolu_phone_name', cleanName);
    setStatus('Connecting to host...');

    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // Ignore close errors
      }
    }

    const ws = new WebSocket(buildRoomWsUrl(serverUrl, cleanCode));
    wsRef.current = ws;

    ws.onopen = () => {
      reconnectAttemptsRef.current = 0;
      ws.send(
        JSON.stringify({
          type: 'join_phone',
          roomCode: cleanCode,
          name: cleanName,
          tokenId: chosenToken
        })
      );
    };

    ws.onerror = () => {
      setStatus('Connection lost. Retrying...');
    };

    ws.onclose = () => {
      setConnected(false);
      if (!manualLeaveRef.current && reconnectAttemptsRef.current < 5) {
        const delay = Math.min(8000, 1000 * Math.pow(2, reconnectAttemptsRef.current));
        reconnectAttemptsRef.current += 1;
        setStatus(`Reconnecting (${reconnectAttemptsRef.current}/5)...`);
        reconnectTimerRef.current = setTimeout(() => {
          connectAndJoin(null, { roomCode: cleanCode, name: cleanName, tokenId: chosenToken });
        }, delay);
      }
    };

    ws.onmessage = (evt) => {
      let msg;
      try {
        msg = JSON.parse(evt.data);
      } catch {
        return;
      }

      if (msg.type === 'room_joined') {
        setConnected(true);
        setPlayerId(msg.playerId);
        setLobbyPlayers(msg.players || []);
        setStatus('');
        try {
          sessionStorage.setItem(
            SESSION_KEY,
            JSON.stringify({ roomCode: cleanCode, name: cleanName, tokenId: chosenToken })
          );
        } catch {
          // Ignore storage errors
        }
        if (msg.state) {
          if (msg.state.edition) applyBoardEdition(msg.state.edition);
          setGameState(msg.state);
        }
      } else if (msg.type === 'room_update') {
        setLobbyPlayers(msg.players || []);
      } else if (msg.type === 'game_started' || msg.type === 'sync_state') {
        if (msg.state?.edition) applyBoardEdition(msg.state.edition);
        setGameState(msg.state);
      } else if (msg.type === 'error') {
        manualLeaveRef.current = true;
        setStatus(msg.message);
      }
    };
  };

  const sendAction = (action, payload = {}) => {
    if (!wsRef.current || wsRef.current.readyState !== 1 || !playerId) return;
    if (navigator.vibrate) navigator.vibrate(25);
    wsRef.current.send(
      JSON.stringify({
        type: 'player_action',
        roomCode: roomCode.trim().toUpperCase(),
        playerId,
        action,
        payload
      })
    );
  };

  const sendTaunt = (text) => {
    if (!wsRef.current || wsRef.current.readyState !== 1 || !text.trim()) return;
    const clean = text.trim().slice(0, 32);
    if (navigator.vibrate) navigator.vibrate(20);
    wsRef.current.send(
      JSON.stringify({
        type: 'chat_taunt',
        roomCode: roomCode.trim().toUpperCase(),
        playerId,
        playerName: myPlayer?.name || name || 'Player',
        text: clean
      })
    );
    setChatText('');
  };

  const handleLeaveGame = () => {
    manualLeaveRef.current = true;
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    try {
      sessionStorage.removeItem(SESSION_KEY);
    } catch {
      // Ignore storage errors
    }
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // Ignore close errors
      }
      wsRef.current = null;
    }
    setConnected(false);
    setPlayerId(null);
    setLobbyPlayers([]);
    setGameState(null);
    setTab('play');
    setShowExitConfirm(false);
    setStatus('');
  };

  // --- JOIN SCREEN ---
  if (!connected) {
    return (
      <div className="phone-shell">
        <div className="phone-card" style={{ maxWidth: 420, margin: 'auto' }}>
          <div style={{ textAlign: 'center', marginBottom: 18 }}>
            <div className="brand-badge font-display" style={{ display: 'inline-block', fontSize: 20, padding: '6px 18px' }}>
              MONOPOLU 3D
            </div>
            <p style={{ color: 'var(--muted)', fontSize: 13, marginTop: 8 }}>
              📱 Mobile Phone Controller
            </p>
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
              <p style={{ fontSize: 12, color: '#fbbf24', textAlign: 'center', marginTop: 2 }}>{status}</p>
            )}

            <button type="submit" className="btn btn-gold" style={{ width: '100%', padding: '14px', fontSize: 16, marginTop: 4 }}>
              <Wifi size={18} /> Join Big Screen Game
            </button>
          </form>
        </div>
      </div>
    );
  }

  // --- WAITING LOBBY ---
  if (!gameState) {
    return (
      <div className="phone-shell">
        <div className="phone-card" style={{ maxWidth: 420, margin: 'auto', textAlign: 'center' }}>
          <div className="brand-badge font-display" style={{ display: 'inline-block', fontSize: 18, marginBottom: 10 }}>
            ROOM {roomCode.toUpperCase()}
          </div>
          <h2 style={{ fontSize: 20, marginBottom: 6 }}>You&apos;re Connected! 🎉</h2>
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
            <div style={{ fontSize: 10, color: 'var(--gold)' }}>
              Turn #{gameState.turnNumber} · {roomCode.toUpperCase()}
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
                  {gameState.dice[0]}
                </div>
                <div className="die-chip" style={{ width: 46, height: 46, fontSize: 24 }}>
                  {gameState.dice[1]}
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

              {/* Roll Button */}
              {isMyTurn && gameState.phase === 'roll' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <button
                    className="btn btn-gold"
                    style={{ width: '100%', padding: '18px', fontSize: 19, borderRadius: 14 }}
                    onClick={() => sendAction('roll')}
                  >
                    <Dices size={24} /> ROLL 3D DICE
                  </button>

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
              {isMyTurn && gameState.phase === 'decision' && pendingSpace && (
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
              {isMyTurn && gameState.phase === 'card' && gameState.activeCard && (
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
              {isMyTurn && gameState.phase === 'decision' && !pendingSpace && (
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
                    <div
                      style={{
                        background: COLOR_GROUPS[space.group]?.hex || '#475569',
                        padding: '8px 12px',
                        display: 'flex',
                        justifyContent: 'space-between',
                        fontWeight: 800,
                        fontSize: 13
                      }}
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
                          : `$${space.price}`}
                      </span>
                    </div>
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

        {/* TAB 4: TAUNT / 3D CHAT */}
        {tab === 'taunt' && (
          <div className="phone-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontWeight: 800, color: 'var(--gold)', fontSize: 15 }}>
              Pop a 3D Speech Bubble on the TV!
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 }}>
              {QUICK_TAUNTS.map((t) => (
                <button key={t} className="btn" style={{ padding: '14px 8px' }} onClick={() => sendTaunt(t)}>
                  {t}
                </button>
              ))}
            </div>
            <form
              style={{ display: 'flex', gap: 8, marginTop: 4 }}
              onSubmit={(e) => {
                e.preventDefault();
                sendTaunt(chatText);
              }}
            >
              <input
                className="input"
                placeholder="Custom message..."
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
                maxLength={32}
              />
              <button type="submit" className="btn btn-gold">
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
            <p style={{ fontSize: 12, color: 'var(--ink-soft)', marginBottom: 14 }}>
              You can rejoin room <strong>{roomCode.toUpperCase()}</strong> later using the same name.
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <button className="btn btn-red" style={{ width: '100%' }} onClick={handleLeaveGame}>
                <LogOut size={14} /> Exit Controller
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
          { id: 'taunt', label: 'Taunt', icon: MessageCircle }
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              className={`phone-nav-btn ${tab === item.id ? 'active' : ''}`}
              onClick={() => setTab(item.id)}
            >
              <Icon size={18} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
