import React, { useState } from 'react';
import {
  Users,
  Wifi,
  Play,
  Plus,
  Trash2,
  RotateCcw,
  QrCode,
  Smartphone,
  LogOut,
  Copy,
  Check,
  ChevronDown,
  ChevronUp,
  Settings2,
  Bot,
  User,
  ArrowLeft
} from 'lucide-react';
import { TOKEN_STYLES, BOARD_EDITIONS } from '../game/boardData';
import { AI_PROFILES } from '../game/aiEngine';
import { getDefaultWsUrl } from '../game/network';
import QRJoinPanel from './QRJoinPanel';

export default function LobbyModal({
  initialMode = 'qr',
  initialEdition = 'classic',
  onBack,
  savedMatch,
  onResumeSaved,
  onDiscardSaved,
  onStartLocal,
  onHostPartyQR,
  onStartPartyGame,
  onHostOnline,
  onJoinOnline,
  onlineStatus,
  onlineRoom,
  onlinePlayers,
  onStartOnlineGame,
  onLeaveRoom
}) {
  const [mode, setMode] = useState(initialMode); // 'qr' | 'local' | 'online'
  const [players, setPlayers] = useState([
    { id: 'p1', name: 'You', isAI: false, aiDifficulty: 'hard', tokenId: 'crown' },
    { id: 'p2', name: 'Friend', isAI: false, aiDifficulty: 'hard', tokenId: 'car' }
  ]);
  const [startingCash, setStartingCash] = useState(1500);
  const [freeParkingJackpot, setFreeParkingJackpot] = useState(true);
  const [rulesMode, setRulesMode] = useState('house'); // 'house' | 'official'
  const [edition, setEdition] = useState(initialEdition);
  const [maxTurns, setMaxTurns] = useState(0);
  const [speedDie, setSpeedDie] = useState(false);

  // Online fields
  const [myName, setMyName] = useState('Player 1');
  const [myToken, setMyToken] = useState('crown');
  const [joinCode, setJoinCode] = useState('');
  const [showServerSettings, setShowServerSettings] = useState(false);
  const [serverUrl, setServerUrl] = useState(() => getDefaultWsUrl());

  const [partyAddBot, setPartyAddBot] = useState(true);
  const [copiedCode, setCopiedCode] = useState(false);

  const handleCopyRoomCode = (code) => {
    if (!code || !navigator.clipboard) return;
    navigator.clipboard.writeText(code).catch(() => {});
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
  };

  const addPlayer = () => {
    if (players.length >= 8) return;
    const used = new Set(players.map((p) => p.tokenId));
    const nextToken = TOKEN_STYLES.find((t) => !used.has(t.id)) || TOKEN_STYLES[0];
    setPlayers([
      ...players,
      {
        id: `p${Date.now()}`,
        name: `Bot ${players.length}`,
        isAI: true,
        aiDifficulty: 'hard',
        tokenId: nextToken.id
      }
    ]);
  };

  const removePlayer = (idx) => {
    if (players.length <= 2) return;
    setPlayers(players.filter((_, i) => i !== idx));
  };

  const updatePlayer = (idx, patch) => {
    setPlayers(players.map((p, i) => (i === idx ? { ...p, ...patch } : p)));
  };

  const gameOptions = {
    rulesMode,
    startingCash,
    freeParkingJackpot: rulesMode === 'official' ? false : freeParkingJackpot,
    edition,
    maxTurns,
    speedDie: rulesMode === 'official' ? false : speedDie
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-card" role="dialog" aria-modal="true" aria-label="Game Setup">
        {/* Clean Brand Header with Back */}
        <div className="lobby-brand-row" style={{ position: 'relative' }}>
          {onBack && !onlineRoom && (
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={onBack}
              style={{ position: 'absolute', left: 0, top: 0 }}
              title="Back to Start Screen"
            >
              <ArrowLeft size={15} /> Back
            </button>
          )}
          <div className="lobby-logo">
            <span>MONOPOLU</span>
            <span className="lobby-logo-tag">3D</span>
          </div>
          <p className="lobby-subtitle">
            Set up your table and start playing.
          </p>
        </div>

        {/* Saved Match Resume Bar */}
        {savedMatch && mode === 'local' && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              padding: '10px 12px',
              borderRadius: 10,
              background: 'var(--green-soft)',
              border: '1px solid #b7d9c9',
              marginBottom: 14
            }}
          >
            <div style={{ fontSize: 12, color: 'var(--ink)' }}>
              <div style={{ fontWeight: 700, color: 'var(--green)' }}>
                Resume Turn {savedMatch.turnNumber} · {BOARD_EDITIONS[savedMatch.edition]?.label || 'Classic'}
              </div>
              <div style={{ color: 'var(--ink-soft)', marginTop: 2 }}>
                {savedMatch.players?.map((p) => `${p.name} ($${p.cash})`).join(', ')}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
              <button className="btn btn-sm btn-green" onClick={onResumeSaved}>
                <RotateCcw size={13} /> Resume
              </button>
              <button className="btn btn-sm btn-ghost" onClick={onDiscardSaved} title="Discard saved match">
                <Trash2 size={14} />
              </button>
            </div>
          </div>
        )}

        {/* Mode Switcher */}
        <div className="tabs" role="tablist" aria-label="Game Mode">
          <button
            role="tab"
            aria-selected={mode === 'qr'}
            className={`tab-btn ${mode === 'qr' ? 'active' : ''}`}
            onClick={() => setMode('qr')}
          >
            <QrCode size={15} />
            <span>Phone QR</span>
          </button>
          <button
            role="tab"
            aria-selected={mode === 'local'}
            className={`tab-btn ${mode === 'local' ? 'active' : ''}`}
            onClick={() => setMode('local')}
          >
            <Users size={15} />
            <span>Local</span>
          </button>
          <button
            role="tab"
            aria-selected={mode === 'online'}
            className={`tab-btn ${mode === 'online' ? 'active' : ''}`}
            onClick={() => setMode('online')}
          >
            <Wifi size={15} />
            <span>Online</span>
          </button>
        </div>

        {/* Illustrated Edition Picker */}
        <div style={{ marginBottom: 12 }}>
          <span className="lobby-field-label">Edition</span>
          <div className="lobby-edition-cards">
            {[
              { id: 'classic', label: 'Classic', img: '/images/edition-classic.jpg' },
              { id: 'srilanka', label: 'Sri Lanka', img: '/images/edition-srilanka.jpg' },
              { id: 'global', label: 'World Capitals', img: '/images/edition-global.jpg' }
            ].map((ed) => (
              <button
                key={ed.id}
                type="button"
                className={`edition-card ${edition === ed.id ? 'active' : ''}`}
                onClick={() => setEdition(ed.id)}
              >
                <img src={ed.img} alt={`${ed.label} Edition`} />
                <span>{ed.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Game Rules Row */}
        <div className="lobby-rules-grid" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
          <div>
            <label className="lobby-field-label" htmlFor="lobby-length">
              Length
            </label>
            <select
              id="lobby-length"
              className="input"
              value={maxTurns}
              onChange={(e) => setMaxTurns(Number(e.target.value))}
            >
              <option value={0}>Unlimited</option>
              <option value={20}>20 turns</option>
              <option value={30}>30 turns</option>
              <option value={45}>45 turns</option>
            </select>
          </div>

          <div>
            <label className="lobby-field-label" htmlFor="lobby-cash">
              Starting cash
            </label>
            <select
              id="lobby-cash"
              className="input"
              value={startingCash}
              onChange={(e) => setStartingCash(Number(e.target.value))}
            >
              <option value={1500}>$1,500</option>
              <option value={2000}>$2,000</option>
              <option value={2500}>$2,500</option>
            </select>
          </div>
        </div>

        {/* Rules Preset Switch */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 8,
            padding: '8px 10px',
            borderRadius: 10,
            background: 'var(--surface-muted)',
            border: '1px solid var(--border)',
            marginBottom: 14
          }}
        >
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className={`btn btn-sm ${rulesMode === 'house' ? 'btn-gold' : ''}`}
              onClick={() => setRulesMode('house')}
            >
              House Rules
            </button>
            <button
              type="button"
              className={`btn btn-sm ${rulesMode === 'official' ? 'btn-gold' : ''}`}
              onClick={() => setRulesMode('official')}
            >
              Official Rules
            </button>
          </div>
          <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>
            {rulesMode === 'official'
              ? '32 houses / 12 hotels · 2× RR card · No loans'
              : 'Jackpot, loans & optional Speed Die'}
          </span>
        </div>

        {/* TAB 1: PHONE QR */}
        {mode === 'qr' && (
          <div>
            {!onlineRoom?.isPartyMode ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <p style={{ fontSize: 13.5, color: 'var(--ink-soft)', lineHeight: 1.5 }}>
                  Use this screen as the 3D board. Friends scan a QR code to roll, buy, and trade from their phones.
                </p>

                <div className="lobby-rule-toggles">
                  <label className={`toggle-chip ${speedDie ? 'active' : ''}`}>
                    <input type="checkbox" checked={speedDie} onChange={(e) => setSpeedDie(e.target.checked)} />
                    Speed Die
                  </label>
                  <label className={`toggle-chip ${freeParkingJackpot ? 'active' : ''}`}>
                    <input
                      type="checkbox"
                      checked={freeParkingJackpot}
                      onChange={(e) => setFreeParkingJackpot(e.target.checked)}
                    />
                    Free Parking Jackpot
                  </label>
                </div>

                <button
                  className="btn btn-gold"
                  style={{ width: '100%', padding: '13px', fontSize: 15 }}
                  onClick={() => onHostPartyQR({ serverUrl })}
                >
                  <QrCode size={17} /> Create QR Room
                </button>

                {onlineStatus && (
                  <p style={{ fontSize: 12.5, color: 'var(--brand-red)', textAlign: 'center' }}>{onlineStatus}</p>
                )}

                <div className="lobby-server-disclosure">
                  <button
                    type="button"
                    className="lobby-server-toggle"
                    onClick={() => setShowServerSettings((v) => !v)}
                  >
                    <Settings2 size={13} />
                    <span>Server settings</span>
                    {showServerSettings ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                  </button>
                  {showServerSettings && (
                    <div style={{ marginTop: 8 }}>
                      <label className="lobby-field-label" htmlFor="qr-server-url">
                        Party Server URL (run npm run server)
                      </label>
                      <input
                        id="qr-server-url"
                        className="input"
                        value={serverUrl}
                        onChange={(e) => setServerUrl(e.target.value)}
                      />
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="grid-2" style={{ alignItems: 'start', gap: 14 }}>
                <QRJoinPanel
                  roomCode={onlineRoom.code}
                  lanIp={onlineRoom.lanIp}
                  port={typeof window !== 'undefined' ? window.location.port : '5173'}
                />

                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div
                    style={{
                      fontSize: 12,
                      color: 'var(--ink)',
                      fontWeight: 700,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6
                    }}
                  >
                    <Smartphone size={14} /> Connected ({onlinePlayers.length}/8)
                  </div>

                  {onlinePlayers.length === 0 ? (
                    <div
                      style={{
                        padding: 16,
                        borderRadius: 10,
                        background: 'var(--surface-muted)',
                        border: '1px dashed var(--border-strong)',
                        textAlign: 'center',
                        fontSize: 12.5,
                        color: 'var(--muted)'
                      }}
                    >
                      Waiting for players to scan the QR code...
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {onlinePlayers.map((p) => (
                        <div
                          key={p.id}
                          style={{
                            padding: '9px 12px',
                            borderRadius: 9,
                            background: '#ffffff',
                            border: '1px solid var(--border)',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            fontSize: 13
                          }}
                        >
                          <span style={{ fontWeight: 600 }}>
                            {TOKEN_STYLES.find((t) => t.id === p.tokenId)?.emoji} {p.name}
                          </span>
                          <span style={{ color: 'var(--green)', fontSize: 11, fontWeight: 700 }}>Ready</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {onlinePlayers.length === 1 && (
                    <label
                      style={{
                        fontSize: 12,
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        color: 'var(--ink-soft)',
                        cursor: 'pointer'
                      }}
                    >
                      <input type="checkbox" checked={partyAddBot} onChange={(e) => setPartyAddBot(e.target.checked)} />
                      Add 1 AI opponent to start solo
                    </label>
                  )}

                  <button
                    className="btn btn-gold"
                    style={{ width: '100%', padding: '12px', fontSize: 14, marginTop: 2 }}
                    disabled={onlinePlayers.length < 1 || (onlinePlayers.length === 1 && !partyAddBot)}
                    onClick={() => onStartPartyGame(gameOptions, partyAddBot && onlinePlayers.length === 1)}
                  >
                    <Play size={15} /> Start Game ({onlinePlayers.length + (partyAddBot && onlinePlayers.length === 1 ? 1 : 0)})
                  </button>

                  {onLeaveRoom && (
                    <button className="btn btn-sm btn-ghost" style={{ width: '100%', color: 'var(--brand-red)' }} onClick={onLeaveRoom}>
                      <LogOut size={14} /> Cancel Room
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: LOCAL */}
        {mode === 'local' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {players.map((p, idx) => (
                <div key={p.id} className={`lobby-player-row ${p.isAI ? 'is-ai' : ''}`}>
                  <input
                    className="input"
                    value={p.name}
                    onChange={(e) => updatePlayer(idx, { name: e.target.value })}
                    placeholder={`Player ${idx + 1}`}
                  />
                  <select
                    className="input"
                    value={p.tokenId}
                    onChange={(e) => updatePlayer(idx, { tokenId: e.target.value })}
                  >
                    {TOKEN_STYLES.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                  {p.isAI && (
                    <select
                      className="input"
                      value={p.aiDifficulty || 'hard'}
                      onChange={(e) => updatePlayer(idx, { aiDifficulty: e.target.value })}
                      title="AI Difficulty"
                    >
                      {Object.values(AI_PROFILES).map((prof) => (
                        <option key={prof.id} value={prof.id}>
                          {prof.label}
                        </option>
                      ))}
                    </select>
                  )}
                  <button
                    className={`btn btn-sm ${p.isAI ? 'btn-blue' : ''}`}
                    onClick={() => updatePlayer(idx, { isAI: !p.isAI, aiDifficulty: p.aiDifficulty || 'hard' })}
                    title="Toggle Human or AI"
                  >
                    {p.isAI ? <Bot size={14} /> : <User size={14} />}
                    {p.isAI ? 'AI' : 'Human'}
                  </button>
                  <button
                    className="btn btn-sm btn-ghost"
                    disabled={players.length <= 2}
                    onClick={() => removePlayer(idx)}
                    title="Remove player"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <button className="btn btn-sm" disabled={players.length >= 8} onClick={addPlayer}>
                <Plus size={14} /> Add player ({players.length}/8)
              </button>

              <div className="lobby-rule-toggles">
                <label className={`toggle-chip ${speedDie ? 'active' : ''}`}>
                  <input type="checkbox" checked={speedDie} onChange={(e) => setSpeedDie(e.target.checked)} />
                  Speed Die
                </label>
                <label className={`toggle-chip ${freeParkingJackpot ? 'active' : ''}`}>
                  <input
                    type="checkbox"
                    checked={freeParkingJackpot}
                    onChange={(e) => setFreeParkingJackpot(e.target.checked)}
                  />
                  Jackpot
                </label>
              </div>
            </div>

            <button
              className="btn btn-gold"
              style={{ width: '100%', padding: '13px', fontSize: 15, marginTop: 2 }}
              onClick={() => onStartLocal(players, gameOptions)}
            >
              <Play size={16} /> Start Game
            </button>
          </div>
        )}

        {/* TAB 3: ONLINE */}
        {mode === 'online' && (
          <div>
            {!onlineRoom ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className="grid-2">
                  <div>
                    <label className="lobby-field-label" htmlFor="online-name">
                      Your name
                    </label>
                    <input
                      id="online-name"
                      className="input"
                      value={myName}
                      onChange={(e) => setMyName(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="lobby-field-label" htmlFor="online-token">
                      Token
                    </label>
                    <select
                      id="online-token"
                      className="input"
                      value={myToken}
                      onChange={(e) => setMyToken(e.target.value)}
                    >
                      {TOKEN_STYLES.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <button
                  className="btn btn-gold"
                  style={{ width: '100%', padding: '12px 14px', fontSize: 14 }}
                  onClick={() => onHostOnline({ serverUrl, name: myName, tokenId: myToken })}
                >
                  Create New Room
                </button>

                <div style={{ display: 'flex', alignItems: 'center', gap: 10, color: 'var(--muted)', fontSize: 12 }}>
                  <span style={{ flex: 1, height: 1, background: 'var(--border)' }} />
                  <span>or join with code</span>
                  <span style={{ flex: 1, height: 1, background: 'var(--border)' }} />
                </div>

                <div className="online-join-row">
                  <input
                    className="input"
                    placeholder="ROOM CODE"
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                    maxLength={6}
                    style={{ textAlign: 'center', letterSpacing: 3, fontWeight: 700 }}
                  />
                  <button
                    className="btn btn-blue"
                    style={{ padding: '11px 18px', whiteSpace: 'nowrap' }}
                    disabled={!joinCode.trim()}
                    onClick={() => onJoinOnline({ serverUrl, roomCode: joinCode.trim(), name: myName, tokenId: myToken })}
                  >
                    Join Room
                  </button>
                </div>

                {onlineStatus && (
                  <p style={{ fontSize: 12.5, color: 'var(--brand-red)', textAlign: 'center' }}>
                    {onlineStatus}
                  </p>
                )}

                <div className="lobby-server-disclosure">
                  <button
                    type="button"
                    className="lobby-server-toggle"
                    onClick={() => setShowServerSettings((v) => !v)}
                  >
                    <Settings2 size={13} />
                    <span>Server settings</span>
                    {showServerSettings ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                  </button>
                  {showServerSettings && (
                    <div style={{ marginTop: 8 }}>
                      <label className="lobby-field-label" htmlFor="online-server-url">
                        Multiplayer Server URL (run npm run server)
                      </label>
                      <input
                        id="online-server-url"
                        className="input"
                        value={serverUrl}
                        onChange={(e) => setServerUrl(e.target.value)}
                      />
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div style={{ textAlign: 'center' }}>
                <p style={{ color: 'var(--muted)', fontSize: 12.5 }}>Share this code to invite players:</p>
                <div className="online-room-code">
                  <span
                    className="font-display"
                    style={{ fontSize: 30, fontWeight: 900, letterSpacing: 5, color: 'var(--ink)', lineHeight: 1 }}
                  >
                    {onlineRoom.code}
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => handleCopyRoomCode(onlineRoom.code)}
                    title="Copy Room Code"
                  >
                    {copiedCode ? <Check size={14} color="var(--green)" /> : <Copy size={14} />}
                    {copiedCode ? 'Copied' : 'Copy'}
                  </button>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 14 }}>
                  {onlinePlayers.map((p) => (
                    <div
                      key={p.id}
                      style={{
                        padding: '9px 12px',
                        borderRadius: 9,
                        background: '#ffffff',
                        border: '1px solid var(--border)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        fontSize: 13
                      }}
                    >
                      <span style={{ fontWeight: 600 }}>
                        {TOKEN_STYLES.find((t) => t.id === p.tokenId)?.emoji} {p.name}
                      </span>
                      <span style={{ color: 'var(--green)', fontSize: 12, fontWeight: 700 }}>Ready</span>
                    </div>
                  ))}
                </div>

                {onlineRoom.isHost ? (
                  <button
                    className="btn btn-gold"
                    style={{ width: '100%', padding: '12px' }}
                    disabled={onlinePlayers.length < 2}
                    onClick={() => onStartOnlineGame(gameOptions)}
                  >
                    <Play size={16} /> Start Match ({onlinePlayers.length})
                  </button>
                ) : (
                  <p style={{ color: 'var(--muted)', fontSize: 13 }}>Waiting for the host to start...</p>
                )}

                {onLeaveRoom && (
                  <button
                    className="btn btn-sm btn-ghost"
                    style={{ width: '100%', marginTop: 8, color: 'var(--brand-red)' }}
                    onClick={onLeaveRoom}
                  >
                    <LogOut size={14} /> Leave Room
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
