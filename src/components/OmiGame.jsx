import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  LogOut,
  Trophy,
  RotateCcw,
  Sparkles,
  Users,
  QrCode,
  Wifi,
  ArrowLeft,
  Play
} from 'lucide-react';
import { CardTableScene } from '../engine/CardTableScene';
import {
  SUITS,
  getSuitMeta,
  createInitialOmiState,
  selectOmiTrump,
  getLegalOmiCards,
  playOmiCard,
  advanceAfterTrick,
  startNextOmiRound,
  chooseOmiTrump,
  chooseOmiCard
} from '../game/cardGames/omiEngine';
import {
  buildRoomWsUrl,
  generateRoomCode,
  getDefaultWsUrl,
  getOrCreateClientId
} from '../game/network';
import { soundEngine } from '../game/soundEngine';
import QRJoinPanel from './QRJoinPanel';

export default function OmiGame({ onExit }) {
  const canvasRef = useRef(null);
  const sceneRef = useRef(null);
  const wsRef = useRef(null);
  const stateRef = useRef(null);
  const roomRef = useRef(null);
  const clientIdRef = useRef(getOrCreateClientId());

  const [mode, setMode] = useState('lobby'); // 'lobby' | 'playing'
  const [lobbyTab, setLobbyTab] = useState('local'); // 'local' | 'qr' | 'online'
  const [state, setState] = useState(null);
  const [animBusy, setAnimBusy] = useState(false);

  // Multiplayer room state
  const [onlineRoom, setOnlineRoom] = useState(null); // { code, isHost, isPartyMode, myPlayerId, lanIp }
  const [onlinePlayers, setOnlinePlayers] = useState([]);
  const [onlineStatus, setOnlineStatus] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [myName, setMyName] = useState(() => {
    try {
      return localStorage.getItem('monopolu_phone_name') || 'You';
    } catch {
      return 'You';
    }
  });
  const [showQRModal, setShowQRModal] = useState(false);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    roomRef.current = onlineRoom;
  }, [onlineRoom]);

  // Mount reusable 3D Card Table
  useEffect(() => {
    if (!canvasRef.current) return;
    const table = new CardTableScene(canvasRef.current, {
      onCardSound: () => soundEngine.card()
    });
    sceneRef.current = table;
    return () => {
      table.dispose();
      sceneRef.current = null;
    };
  }, []);

  // Determine which seat this screen views as "bottom"
  const mySeat = (() => {
    if (!state) return 0;
    if (!onlineRoom || onlineRoom.isPartyMode) return 0;
    const idx = state.players.findIndex((p) => p.id === onlineRoom.myPlayerId);
    return idx >= 0 ? idx : 0;
  })();

  // Sync state to 3D table
  useEffect(() => {
    if (state && sceneRef.current) {
      sceneRef.current.syncState(state, mySeat);
    }
  }, [state, mySeat]);

  // Broadcast authoritative Omi state to connected phones/clients
  const pushState = useCallback((nextState) => {
    stateRef.current = nextState;
    setState(nextState);
    const room = roomRef.current;
    if (wsRef.current && wsRef.current.readyState === 1 && room) {
      wsRef.current.send(
        JSON.stringify({ type: 'sync_state', roomCode: room.code, state: nextState })
      );
    }
  }, []);

  // Trigger real riffle shuffle + deal sequence
  const runShuffleAndDeal = useCallback((nextState, cardsCount = 4, onDone = null) => {
    setAnimBusy(true);
    pushState(nextState);
    const table = sceneRef.current;
    if (!table) {
      setAnimBusy(false);
      if (onDone) onDone();
      return;
    }
    table.triggerShuffle(() => {
      table.triggerDeal(cardsCount, () => {
        setAnimBusy(false);
        if (onDone) onDone();
      });
    });
  }, [pushState]);

  // Cleanup WebSocket on unmount
  useEffect(() => {
    return () => {
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
      }
    };
  }, []);

  // Handle actions sent from Phone QR Controllers or Online Guests
  const handleRemoteAction = useCallback((playerId, action, payload = {}) => {
    const st = stateRef.current;
    if (!st || !roomRef.current?.isHost) return;
    const seatIdx = st.players.findIndex((p) => p.id === playerId);
    if (seatIdx === -1) return;

    if (action === 'omi_trump' && st.phase === 'trump' && st.callerIndex === seatIdx) {
      const next = selectOmiTrump(st, seatIdx, payload.suitId);
      soundEngine.buy();
      setAnimBusy(true);
      pushState(next);
      sceneRef.current?.triggerDeal(4, () => setAnimBusy(false));
    } else if (action === 'omi_play' && st.phase === 'play' && st.turnIndex === seatIdx) {
      const next = playOmiCard(st, seatIdx, payload.cardId);
      if (next !== st) {
        soundEngine.card();
        pushState(next);
      }
    } else if (action === 'omi_next_round' && st.phase === 'round_end') {
      const next = startNextOmiRound(st);
      runShuffleAndDeal(next, 4);
    }
  }, [pushState, runShuffleAndDeal]);

  // Connect WebSocket for QR Party or Online Omi Room
  const connectWS = (roomCode, onOpen) => {
    const base = getDefaultWsUrl();
    const url = buildRoomWsUrl(base, roomCode);
    setOnlineStatus('Connecting to parlor server...');

    if (wsRef.current) {
      wsRef.current.onclose = null;
      wsRef.current.close();
    }

    const ws = new WebSocket(url);
    wsRef.current = ws;

    ws.onopen = () => {
      setOnlineStatus('');
      onOpen(ws);
    };
    ws.onerror = () => {
      setOnlineStatus('Could not connect to server.');
    };
    ws.onmessage = (evt) => {
      let msg;
      try {
        msg = JSON.parse(evt.data);
      } catch {
        return;
      }
      if (msg.type === 'party_room_created') {
        setOnlineRoom({
          code: msg.roomCode,
          isHost: true,
          isPartyMode: true,
          lanIp: msg.lanIp,
          myPlayerId: '__HOST_DISPLAY__'
        });
        setOnlinePlayers(msg.players || []);
      } else if (msg.type === 'room_created') {
        setOnlineRoom({
          code: msg.roomCode,
          isHost: true,
          isPartyMode: false,
          lanIp: msg.lanIp,
          myPlayerId: msg.playerId
        });
        setOnlinePlayers(msg.players || []);
      } else if (msg.type === 'room_joined') {
        setOnlineRoom({
          code: msg.roomCode,
          isHost: Boolean(msg.isHost),
          isPartyMode: Boolean(msg.isPartyMode),
          myPlayerId: msg.playerId
        });
        setOnlinePlayers(msg.players || []);
        if (msg.state?.game === 'omi') {
          setState(msg.state);
          setMode('playing');
        }
      } else if (msg.type === 'room_update') {
        setOnlinePlayers(msg.players || []);
      } else if (msg.type === 'game_started' || msg.type === 'sync_state') {
        if (msg.state?.game === 'omi') {
          setState(msg.state);
          setMode('playing');
        }
      } else if (msg.type === 'player_action') {
        handleRemoteAction(msg.playerId, msg.action, msg.payload || {});
      } else if (msg.type === 'error') {
        setOnlineStatus(msg.message);
      }
    };
  };

  const handleHostQR = () => {
    const code = generateRoomCode();
    connectWS(code, (ws) => {
      ws.send(JSON.stringify({ type: 'create_party_host', roomCode: code, clientId: clientIdRef.current }));
    });
  };

  const handleHostOnline = () => {
    const code = generateRoomCode();
    const cleanName = myName.trim() || 'Host';
    localStorage.setItem('monopolu_phone_name', cleanName);
    connectWS(code, (ws) => {
      ws.send(
        JSON.stringify({
          type: 'create_room',
          roomCode: code,
          name: cleanName,
          tokenId: 'crown',
          clientId: clientIdRef.current
        })
      );
    });
  };

  const handleJoinOnline = () => {
    const cleanCode = joinCode.trim().toUpperCase();
    const cleanName = myName.trim() || 'Player';
    if (!cleanCode) return;
    localStorage.setItem('monopolu_phone_name', cleanName);
    connectWS(cleanCode, (ws) => {
      ws.send(
        JSON.stringify({
          type: 'join_room',
          roomCode: cleanCode,
          name: cleanName,
          tokenId: 'car',
          clientId: clientIdRef.current
        })
      );
    });
  };

  // Start Local match (You + 3 AI)
  const startLocalGame = () => {
    setOnlineRoom(null);
    const initial = createInitialOmiState();
    stateRef.current = initial;
    setState(initial);
    setMode('playing');
    setTimeout(() => runShuffleAndDeal(initial, 4), 60);
  };

  // Start QR Party / Online match (auto-fills empty seats up to 4 with AI bots!)
  const startMultiplayerGame = () => {
    if (!wsRef.current || !onlineRoom) return;
    const seatColors = ['#1d6b4a', '#c82828', '#1d5fa7', '#d97706'];
    const botNames = ['Kasun (AI)', 'Nimali (AI)', 'Ruwan (AI)', 'Dilshan (AI)'];
    const configs = [];

    for (let i = 0; i < 4; i++) {
      const human = onlinePlayers[i];
      if (human) {
        configs.push({
          id: human.id,
          seat: i,
          team: i % 2,
          name: human.name,
          isAI: false,
          color: seatColors[i]
        });
      } else {
        configs.push({
          id: `omi_ai_${i}`,
          seat: i,
          team: i % 2,
          name: botNames[i],
          isAI: true,
          color: seatColors[i]
        });
      }
    }

    const initial = createInitialOmiState(configs);
    stateRef.current = initial;
    setState(initial);
    setMode('playing');
    wsRef.current.send(
      JSON.stringify({ type: 'start_game', roomCode: onlineRoom.code, state: initial })
    );
    setTimeout(() => runShuffleAndDeal(initial, 4), 80);
  };

  const leaveRoom = () => {
    if (wsRef.current) {
      if (wsRef.current.readyState === 1 && onlineRoom?.isHost) {
        wsRef.current.send(JSON.stringify({ type: 'close_room', roomCode: onlineRoom.code }));
      }
      wsRef.current.onclose = null;
      wsRef.current.close();
      wsRef.current = null;
    }
    setOnlineRoom(null);
    setOnlinePlayers([]);
    setOnlineStatus('');
    setState(null);
    setMode('lobby');
  };

  // Authoritative Host/Local AI automation + paced trick sweep!
  useEffect(() => {
    if (!state || animBusy || state.phase === 'gameover' || state.phase === 'round_end') return;
    const isAuthority = !onlineRoom || onlineRoom.isHost;
    if (!isAuthority) return;

    if (state.phase === 'trick_end') {
      const timer = setTimeout(() => {
        setAnimBusy(true);
        const table = sceneRef.current;
        if (table && state.lastTrickWinner !== null) {
          table.triggerTrickSweep(state.lastTrickWinner, () => {
            soundEngine.buy();
            pushState(advanceAfterTrick(stateRef.current));
            setAnimBusy(false);
          });
        } else {
          pushState(advanceAfterTrick(stateRef.current));
          setAnimBusy(false);
        }
      }, 950);
      return () => clearTimeout(timer);
    }

    if (state.phase === 'trump') {
      const caller = state.players[state.callerIndex];
      if (!caller?.isAI) return;
      const timer = setTimeout(() => {
        const suit = chooseOmiTrump(state, state.callerIndex);
        soundEngine.buy();
        const next = selectOmiTrump(state, state.callerIndex, suit);
        setAnimBusy(true);
        pushState(next);
        sceneRef.current?.triggerDeal(4, () => setAnimBusy(false));
      }, 900);
      return () => clearTimeout(timer);
    }

    if (state.phase === 'play') {
      const active = state.players[state.turnIndex];
      if (!active?.isAI) return;
      const timer = setTimeout(() => {
        const cardId = chooseOmiCard(state, state.turnIndex);
        if (cardId) {
          soundEngine.card();
          pushState(playOmiCard(state, state.turnIndex, cardId));
        }
      }, 720);
      return () => clearTimeout(timer);
    }
  }, [state, animBusy, onlineRoom, pushState]);

  const sendOrApplyAction = (action, payload = {}) => {
    if (!state || animBusy) return;
    if (onlineRoom && !onlineRoom.isHost) {
      if (wsRef.current?.readyState === 1) {
        wsRef.current.send(
          JSON.stringify({
            type: 'player_action',
            roomCode: onlineRoom.code,
            playerId: onlineRoom.myPlayerId,
            action,
            payload
          })
        );
      }
      return;
    }

    if (action === 'omi_trump') {
      soundEngine.buy();
      const next = selectOmiTrump(state, mySeat, payload.suitId);
      setAnimBusy(true);
      pushState(next);
      sceneRef.current?.triggerDeal(4, () => setAnimBusy(false));
    } else if (action === 'omi_play') {
      soundEngine.card();
      pushState(playOmiCard(state, mySeat, payload.cardId));
    } else if (action === 'omi_next_round') {
      runShuffleAndDeal(startNextOmiRound(state), 4);
    }
  };

  // --- LOBBY SCREEN (Local / Phone QR Party / Online Room) ---
  if (mode === 'lobby' || !state) {
    return (
      <div style={{ position: 'fixed', inset: 0, overflow: 'hidden', background: '#13221c' }}>
        <div ref={canvasRef} className="canvas-host" />
        <div className="modal-backdrop">
          <div className="modal-card" style={{ maxWidth: 520 }}>
            <div className="lobby-brand-row" style={{ position: 'relative' }}>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                style={{ position: 'absolute', left: 0, top: 0 }}
                onClick={() => {
                  leaveRoom();
                  onExit();
                }}
              >
                <ArrowLeft size={15} /> Parlor
              </button>
              <div className="lobby-logo" style={{ background: '#1d6b4a' }}>
                <span>OMI</span>
                <span className="lobby-logo-tag">3D</span>
              </div>
              <p className="lobby-subtitle">Classic Sri Lankan 4-player partnership card game</p>
            </div>

            <div className="tabs">
              <button className={`tab-btn ${lobbyTab === 'local' ? 'active' : ''}`} onClick={() => setLobbyTab('local')}>
                <Users size={15} /> Local
              </button>
              <button className={`tab-btn ${lobbyTab === 'qr' ? 'active' : ''}`} onClick={() => setLobbyTab('qr')}>
                <QrCode size={15} /> Phone QR
              </button>
              <button className={`tab-btn ${lobbyTab === 'online' ? 'active' : ''}`} onClick={() => setLobbyTab('online')}>
                <Wifi size={15} /> Online
              </button>
            </div>

            {lobbyTab === 'local' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12, textAlign: 'center' }}>
                <p style={{ fontSize: 13.5, color: 'var(--ink-soft)', lineHeight: 1.5 }}>
                  Play with <strong>real shuffled 3D cards</strong> against 3 smart AI bots — You &amp; Nimali vs. Kasun &amp; Ruwan. First team to <strong>10 tokens</strong> wins!
                </p>
                <button type="button" className="btn btn-gold" style={{ width: '100%', padding: 13, fontSize: 15 }} onClick={startLocalGame}>
                  <Play size={16} /> Start Omi Table
                </button>
              </div>
            )}

            {lobbyTab === 'qr' && (
              <div>
                {!onlineRoom?.isPartyMode ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12, textAlign: 'center' }}>
                    <p style={{ fontSize: 13.5, color: 'var(--ink-soft)', lineHeight: 1.5 }}>
                      Show the <strong>3D card table on this TV/PC</strong>. Friends scan the QR code to hold their <strong>private cards on their phones</strong>! Empty seats auto-fill with AI.
                    </p>
                    <button type="button" className="btn btn-gold" style={{ width: '100%', padding: 13 }} onClick={handleHostQR}>
                      <QrCode size={17} /> Create Omi QR Room
                    </button>
                    {onlineStatus && <p style={{ fontSize: 12, color: 'var(--brand-red)' }}>{onlineStatus}</p>}
                  </div>
                ) : (
                  <div className="grid-2" style={{ alignItems: 'start' }}>
                    <QRJoinPanel
                      roomCode={onlineRoom.code}
                      lanIp={onlineRoom.lanIp}
                      port={typeof window !== 'undefined' ? window.location.port : '5173'}
                    />
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <div style={{ fontSize: 12, fontWeight: 700 }}>
                        Connected Players ({onlinePlayers.length}/4)
                      </div>
                      {onlinePlayers.map((p, i) => (
                        <div
                          key={p.id}
                          style={{
                            padding: '8px 10px',
                            borderRadius: 8,
                            background: '#fff',
                            border: '1px solid var(--border)',
                            fontSize: 12.5,
                            display: 'flex',
                            justifyContent: 'space-between'
                          }}
                        >
                          <strong>{p.name}</strong>
                          <span style={{ color: i % 2 === 0 ? 'var(--green)' : 'var(--brand-red)', fontWeight: 700 }}>
                            Team {i % 2 === 0 ? 'A' : 'B'}
                          </span>
                        </div>
                      ))}
                      <p style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                        Any remaining seats fill with AI bots automatically.
                      </p>
                      <button type="button" className="btn btn-gold" style={{ width: '100%' }} onClick={startMultiplayerGame}>
                        <Play size={15} /> Deal Round 1
                      </button>
                      <button type="button" className="btn btn-sm btn-ghost" style={{ color: 'var(--brand-red)' }} onClick={leaveRoom}>
                        Cancel Room
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {lobbyTab === 'online' && (
              <div>
                {!onlineRoom ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <label className="lobby-field-label">Your Name</label>
                    <input className="input" value={myName} onChange={(e) => setMyName(e.target.value)} maxLength={14} />
                    <button type="button" className="btn btn-gold" style={{ width: '100%', padding: 12 }} onClick={handleHostOnline}>
                      Create Online Omi Room
                    </button>
                    <div className="online-join-row">
                      <input
                        className="input"
                        placeholder="ROOM CODE"
                        value={joinCode}
                        onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                        maxLength={6}
                        style={{ textAlign: 'center', letterSpacing: 3, fontWeight: 800 }}
                      />
                      <button type="button" className="btn btn-blue" disabled={!joinCode.trim()} onClick={handleJoinOnline}>
                        Join
                      </button>
                    </div>
                    {onlineStatus && <p style={{ fontSize: 12, color: 'var(--brand-red)', textAlign: 'center' }}>{onlineStatus}</p>}
                  </div>
                ) : (
                  <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div className="online-room-code" style={{ alignSelf: 'center' }}>
                      <span style={{ fontSize: 28, fontWeight: 900, letterSpacing: 5 }}>{onlineRoom.code}</span>
                    </div>
                    {onlinePlayers.map((p, i) => (
                      <div key={p.id} style={{ padding: '8px 12px', borderRadius: 8, background: '#fff', border: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
                        <strong>{p.name}</strong>
                        <span style={{ color: i % 2 === 0 ? 'var(--green)' : 'var(--brand-red)', fontWeight: 700 }}>
                          Team {i % 2 === 0 ? 'A' : 'B'}
                        </span>
                      </div>
                    ))}
                    {onlineRoom.isHost ? (
                      <button type="button" className="btn btn-gold" onClick={startMultiplayerGame}>
                        <Play size={15} /> Start Match (AI fills empty seats)
                      </button>
                    ) : (
                      <p style={{ fontSize: 13, color: 'var(--muted)' }}>Waiting for host to deal...</p>
                    )}
                    <button type="button" className="btn btn-sm btn-ghost" style={{ color: 'var(--brand-red)' }} onClick={leaveRoom}>
                      Leave Room
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // --- ACTIVE 3D OMI TABLE ---
  const showPrivateHand = !onlineRoom?.isPartyMode;
  const myHand = showPrivateHand ? state.hands[mySeat] || [] : [];
  const legalIds = new Set(getLegalOmiCards(state, mySeat).map((c) => c.id));
  const trumpMeta = state.trumpSuit ? getSuitMeta(state.trumpSuit) : null;
  const isMyTrumpCall = showPrivateHand && !animBusy && state.phase === 'trump' && state.callerIndex === mySeat;
  const isMyTurnToPlay = showPrivateHand && !animBusy && state.phase === 'play' && state.turnIndex === mySeat;

  const relTop = (mySeat + 2) % 4;
  const relLeft = (mySeat + 3) % 4;
  const relRight = (mySeat + 1) % 4;

  return (
    <div style={{ position: 'fixed', inset: 0, overflow: 'hidden', background: '#13221c' }}>
      <div ref={canvasRef} className="canvas-host" />

      <div className="hud-layer" style={{ pointerEvents: 'none' }}>
        <div className="hud-top-row">
          <div className="hud-plaque hud-interactive">
            <span className="hud-logo" style={{ background: '#1d6b4a' }}>OMI 3D</span>
            <span className="hud-divider" />
            <span className="hud-stat">
              Round <strong>{state.roundNumber}</strong> · Trick <strong>{state.trickNumber}/8</strong>
            </span>
            {trumpMeta && (
              <>
                <span className="hud-divider" />
                <span
                  style={{
                    fontSize: 13,
                    fontWeight: 800,
                    color: trumpMeta.color,
                    background: '#fff',
                    padding: '2px 8px',
                    borderRadius: 6,
                    border: '1px solid var(--border)'
                  }}
                >
                  Trump {trumpMeta.symbol}
                </span>
              </>
            )}
            {onlineRoom && (
              <>
                <span className="hud-divider" />
                <button className="hud-room-btn" onClick={() => setShowQRModal(true)}>
                  <QrCode size={13} /> {onlineRoom.code}
                </button>
              </>
            )}
            {state.bonusPot > 0 && (
              <>
                <span className="hud-divider" />
                <span className="hud-jackpot">
                  <Sparkles size={12} style={{ verticalAlign: -1, marginRight: 3 }} />
                  Pot +{state.bonusPot}
                </span>
              </>
            )}
          </div>

          <div className="hud-toolbar hud-interactive">
            <span className="hud-stat">
              <strong style={{ color: 'var(--green)' }}>Team A {state.scores[0]}</strong>
              <span style={{ margin: '0 6px', color: 'var(--muted)' }}>vs</span>
              <strong style={{ color: 'var(--brand-red)' }}>Team B {state.scores[1]}</strong>
              <span style={{ marginLeft: 5, fontSize: 11, color: 'var(--muted)' }}>(to {state.targetTokens})</span>
            </span>
            <span className="hud-divider" />
            <span className="hud-stat" style={{ fontSize: 11.5 }}>
              Tricks: <strong>{state.tricksWon[0]}</strong>–<strong>{state.tricksWon[1]}</strong>
            </span>
            <span className="hud-divider" />
            <button
              type="button"
              className="hud-exit-btn"
              onClick={() => {
                leaveRoom();
                onExit();
              }}
            >
              <LogOut size={14} /> Exit
            </button>
          </div>
        </div>

        {/* Relative Seat Nameplates */}
        <div className={`omi-seat top ${state.turnIndex === relTop && state.phase === 'play' ? 'active' : ''}`}>
          <span className="color-dot" style={{ background: state.players[relTop].color }} />
          <strong>{state.players[relTop].name}</strong>
          <small>{state.hands[relTop].length} cards</small>
        </div>
        <div className={`omi-seat left ${state.turnIndex === relLeft && state.phase === 'play' ? 'active' : ''}`}>
          <span className="color-dot" style={{ background: state.players[relLeft].color }} />
          <strong>{state.players[relLeft].name}</strong>
          <small>{state.hands[relLeft].length} cards</small>
        </div>
        <div className={`omi-seat right ${state.turnIndex === relRight && state.phase === 'play' ? 'active' : ''}`}>
          <span className="color-dot" style={{ background: state.players[relRight].color }} />
          <strong>{state.players[relRight].name}</strong>
          <small>{state.hands[relRight].length} cards</small>
        </div>

        {/* Bottom Status & Hand (hidden on TV Host QR mode so phones stay private!) */}
        <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
          <div className="hud-plaque" style={{ fontSize: 12.5, padding: '5px 14px' }}>
            {animBusy
              ? 'Shuffling & dealing cards...'
              : state.phase === 'trump'
              ? isMyTrumpCall
                ? 'Choose Trump suit from your first 4 cards'
                : `${state.players[state.callerIndex].name} is calling Trump...`
              : state.phase === 'play'
              ? isMyTurnToPlay
                ? state.trick.length === 0
                  ? 'Your turn — lead any card'
                  : `Your turn — follow ${getSuitMeta(state.trick[0].card.suit).symbol} if you can`
                : `${state.players[state.turnIndex].name} is playing...`
              : state.phase === 'trick_end'
              ? `${state.players[state.lastTrickWinner]?.name} wins the trick!`
              : ''}
          </div>

          {showPrivateHand ? (
            <div className="omi-hand hud-interactive">
              {myHand.map((card, idx) => {
                const isLegal = isMyTurnToPlay && legalIds.has(card.id);
                const isDim = isMyTurnToPlay && !legalIds.has(card.id);
                const center = (myHand.length - 1) / 2;
                const angle = (idx - center) * 3.5;
                const lift = Math.abs(idx - center) * 2.5;
                return (
                  <button
                    key={card.id}
                    type="button"
                    className={`omi-card ${isLegal ? 'legal' : ''} ${isDim ? 'dim' : ''}`}
                    style={{
                      color: card.color,
                      transform: `rotate(${angle}deg) translateY(${lift}px)`
                    }}
                    onClick={() => isLegal && sendOrApplyAction('omi_play', { cardId: card.id })}
                    disabled={!isLegal}
                  >
                    <div className="omi-card-corner">
                      <span>{card.rank}</span>
                      <span>{card.symbol}</span>
                    </div>
                    <div className="omi-card-center">{card.symbol}</div>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="hud-plaque" style={{ fontSize: 12, color: 'var(--muted)' }}>
              {state.players[0].name} (bottom) · Look at your phone for your private hand
            </div>
          )}
        </div>
      </div>

      {/* Trump Selection Modal */}
      {isMyTrumpCall && (
        <div className="modal-backdrop" style={{ background: 'rgba(10, 20, 15, 0.36)' }}>
          <div className="modal-card" style={{ maxWidth: 420, textAlign: 'center' }}>
            <h2 style={{ fontSize: 20, fontWeight: 800, marginBottom: 4 }}>Call Trump Suit</h2>
            <p style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 14 }}>
              Pick the trump suit from your first 4 cards.
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
              {SUITS.map((suit) => (
                <button
                  key={suit.id}
                  type="button"
                  className="btn"
                  style={{ flexDirection: 'column', padding: '14px 6px', fontSize: 12, color: suit.color, background: '#fff' }}
                  onClick={() => sendOrApplyAction('omi_trump', { suitId: suit.id })}
                >
                  <span style={{ fontSize: 30, lineHeight: 1 }}>{suit.symbol}</span>
                  <span style={{ marginTop: 4 }}>{suit.name}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Round Summary */}
      {state.phase === 'round_end' && state.roundSummary && (
        <div className="modal-backdrop">
          <div className="modal-card" style={{ maxWidth: 400, textAlign: 'center' }}>
            <h2 style={{ fontSize: 22, fontWeight: 800, marginBottom: 6 }}>Round {state.roundNumber} Complete</h2>
            <p style={{ fontSize: 14, color: 'var(--ink-soft)', marginBottom: 14 }}>{state.roundSummary.text}</p>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, padding: 12, borderRadius: 12, background: 'var(--surface-muted)', marginBottom: 16 }}>
              <div>
                <div style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 700 }}>TEAM A</div>
                <div style={{ fontSize: 26, fontWeight: 900, color: 'var(--green)' }}>
                  {state.scores[0]} / {state.targetTokens}
                </div>
              </div>
              <div>
                <div style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 700 }}>TEAM B</div>
                <div style={{ fontSize: 26, fontWeight: 900, color: 'var(--brand-red)' }}>
                  {state.scores[1]} / {state.targetTokens}
                </div>
              </div>
            </div>
            {(!onlineRoom || onlineRoom.isHost) ? (
              <button
                type="button"
                className="btn btn-gold"
                style={{ width: '100%', padding: 13 }}
                onClick={() => sendOrApplyAction('omi_next_round')}
              >
                Deal Round {state.roundNumber + 1}
              </button>
            ) : (
              <p style={{ fontSize: 13, color: 'var(--muted)' }}>Waiting for host to deal next round...</p>
            )}
          </div>
        </div>
      )}

      {/* Game Over */}
      {state.phase === 'gameover' && (
        <div className="modal-backdrop">
          <div className="modal-card" style={{ maxWidth: 400, textAlign: 'center' }}>
            <Trophy size={48} color="var(--amber)" style={{ margin: '0 auto 8px' }} />
            <h2 style={{ fontSize: 24, fontWeight: 900, marginBottom: 6 }}>
              Team {state.winnerTeam === 0 ? 'A' : 'B'} Wins Omi!
            </h2>
            <p style={{ fontSize: 14, color: 'var(--ink-soft)', marginBottom: 16 }}>
              Final Tokens: <strong>{state.scores[0]}</strong> – <strong>{state.scores[1]}</strong>
            </p>
            <div style={{ display: 'flex', gap: 10 }}>
              <button
                type="button"
                className="btn"
                style={{ flex: 1 }}
                onClick={() => {
                  leaveRoom();
                  onExit();
                }}
              >
                Parlor Menu
              </button>
              {(!onlineRoom || onlineRoom.isHost) && (
                <button
                  type="button"
                  className="btn btn-gold"
                  style={{ flex: 1 }}
                  onClick={() => {
                    const fresh = createInitialOmiState(state.players);
                    runShuffleAndDeal(fresh, 4);
                  }}
                >
                  <RotateCcw size={15} /> Play Again
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* QR Code Modal for inviting mid-match */}
      {showQRModal && onlineRoom && (
        <div className="modal-backdrop" onClick={() => setShowQRModal(false)}>
          <div className="modal-card" style={{ maxWidth: 340 }} onClick={(e) => e.stopPropagation()}>
            <QRJoinPanel
              roomCode={onlineRoom.code}
              lanIp={onlineRoom.lanIp}
              port={typeof window !== 'undefined' ? window.location.port : '5173'}
            />
            <button type="button" className="btn btn-gold" style={{ width: '100%', marginTop: 12 }} onClick={() => setShowQRModal(false)}>
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
