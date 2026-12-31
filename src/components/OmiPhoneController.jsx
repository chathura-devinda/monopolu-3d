import React from 'react';
import { LogOut, Trophy, Sparkles } from 'lucide-react';
import { SUITS, getSuitMeta, getLegalOmiCards } from '../game/cardGames/omiEngine';

export default function OmiPhoneController({
  gameState,
  playerId,
  roomCode,
  connected,
  onAction,
  onLeave
}) {
  const mySeat = gameState.players.findIndex((p) => p.id === playerId);
  const myPlayer = mySeat >= 0 ? gameState.players[mySeat] : null;
  const myHand = mySeat >= 0 ? gameState.hands?.[mySeat] || [] : [];
  const legalIds = new Set(
    mySeat >= 0 ? getLegalOmiCards(gameState, mySeat).map((c) => c.id) : []
  );

  const trumpMeta = gameState.trumpSuit ? getSuitMeta(gameState.trumpSuit) : null;
  const isMyTrumpCall = gameState.phase === 'trump' && gameState.callerIndex === mySeat;
  const isMyTurn = gameState.phase === 'play' && gameState.turnIndex === mySeat;

  return (
    <div className="phone-shell">
      {/* Header */}
      <div className="phone-header">
        <div>
          <div style={{ fontWeight: 800, fontSize: 15, display: 'flex', alignItems: 'center', gap: 6 }}>
            <span className="hud-logo" style={{ background: '#1d6b4a' }}>OMI</span>
            <span>{myPlayer?.name || 'Spectator'}</span>
          </div>
          <div style={{ fontSize: 11, color: connected ? 'var(--muted)' : 'var(--amber)' }}>
            {connected
              ? `Round ${gameState.roundNumber} · Trick ${gameState.trickNumber}/8 · ${roomCode}`
              : 'Reconnecting...'}
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {trumpMeta && (
            <span
              style={{
                fontWeight: 900,
                fontSize: 16,
                color: trumpMeta.color,
                background: '#fff',
                border: '1px solid var(--border)',
                borderRadius: 8,
                padding: '3px 8px'
              }}
            >
              {trumpMeta.symbol}
            </span>
          )}
          <button className="btn btn-sm btn-red" style={{ padding: '6px 8px' }} onClick={onLeave}>
            <LogOut size={14} />
          </button>
        </div>
      </div>

      <div className="phone-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {/* Scoreboard */}
        <div
          className="phone-card"
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr auto 1fr',
            alignItems: 'center',
            textAlign: 'center',
            padding: '10px 14px'
          }}
        >
          <div>
            <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--muted)' }}>TEAM A</div>
            <div style={{ fontSize: 24, fontWeight: 900, color: 'var(--green)' }}>
              {gameState.scores[0]}
            </div>
          </div>
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>
            <div>Tricks</div>
            <strong style={{ color: 'var(--ink)' }}>
              {gameState.tricksWon[0]}–{gameState.tricksWon[1]}
            </strong>
            {gameState.bonusPot > 0 && (
              <div style={{ color: 'var(--amber)', fontSize: 10, fontWeight: 700 }}>
                <Sparkles size={10} /> +{gameState.bonusPot}
              </div>
            )}
          </div>
          <div>
            <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--muted)' }}>TEAM B</div>
            <div style={{ fontSize: 24, fontWeight: 900, color: 'var(--brand-red)' }}>
              {gameState.scores[1]}
            </div>
          </div>
        </div>

        {/* Turn / Trump Call Card */}
        {isMyTrumpCall && (
          <div className="phone-card" style={{ textAlign: 'center', borderColor: 'var(--green)' }}>
            <h3 style={{ fontSize: 17, fontWeight: 800, marginBottom: 4 }}>Call Trump Suit</h3>
            <p style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 12 }}>
              Check your first 4 cards below and pick Trump.
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
              {SUITS.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className="btn"
                  style={{ flexDirection: 'column', padding: '12px 4px', color: s.color }}
                  onClick={() => onAction('omi_trump', { suitId: s.id })}
                >
                  <span style={{ fontSize: 28, lineHeight: 1 }}>{s.symbol}</span>
                  <span style={{ fontSize: 10, marginTop: 3 }}>{s.name}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {gameState.phase === 'round_end' && gameState.roundSummary && (
          <div className="phone-card" style={{ textAlign: 'center' }}>
            <h3 style={{ fontSize: 18, fontWeight: 800, marginBottom: 6 }}>
              Round {gameState.roundNumber} Complete
            </h3>
            <p style={{ fontSize: 13, color: 'var(--ink-soft)', marginBottom: 12 }}>
              {gameState.roundSummary.text}
            </p>
            <button
              type="button"
              className="btn btn-gold"
              style={{ width: '100%' }}
              onClick={() => onAction('omi_next_round')}
            >
              Deal Next Round
            </button>
          </div>
        )}

        {gameState.phase === 'gameover' && (
          <div className="phone-card" style={{ textAlign: 'center' }}>
            <Trophy size={40} color="var(--amber)" style={{ margin: '0 auto 6px' }} />
            <h3 style={{ fontSize: 20, fontWeight: 900 }}>
              Team {gameState.winnerTeam === 0 ? 'A' : 'B'} Wins!
            </h3>
            <p style={{ fontSize: 13, color: 'var(--muted)', margin: '6px 0 12px' }}>
              {gameState.scores[0]} – {gameState.scores[1]} tokens
            </p>
          </div>
        )}

        {/* Status banner */}
        {!isMyTrumpCall && gameState.phase !== 'round_end' && gameState.phase !== 'gameover' && (
          <div
            className="phone-card"
            style={{
              textAlign: 'center',
              padding: '10px 12px',
              background: isMyTurn ? 'var(--green-soft)' : 'var(--surface)',
              borderColor: isMyTurn ? 'var(--green)' : 'var(--border)',
              fontWeight: 700,
              fontSize: 13
            }}
          >
            {gameState.phase === 'trump'
              ? `${gameState.players[gameState.callerIndex]?.name} is calling Trump...`
              : gameState.phase === 'trick_end'
              ? `${gameState.players[gameState.lastTrickWinner]?.name} takes the trick!`
              : isMyTurn
              ? gameState.trick.length === 0
                ? 'Your turn — play any card'
                : `Your turn — follow ${getSuitMeta(gameState.trick[0].card.suit).symbol}`
              : `Waiting for ${gameState.players[gameState.turnIndex]?.name}...`}
          </div>
        )}

        {/* Private Card Hand (Grid for crisp one-handed phone play) */}
        <div style={{ marginTop: 'auto' }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: '#e8e1d1', marginBottom: 8, textTransform: 'uppercase', letterSpacing: '0.08em' }}>
            Your Private Hand ({myHand.length})
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
            {myHand.map((card) => {
              const isLegal = isMyTurn && legalIds.has(card.id);
              const isDim = isMyTurn && !legalIds.has(card.id);
              return (
                <button
                  key={card.id}
                  type="button"
                  disabled={!isLegal}
                  onClick={() => isLegal && onAction('omi_play', { cardId: card.id })}
                  style={{
                    height: 100,
                    borderRadius: 10,
                    background: '#fffdf8',
                    border: isLegal ? '2.5px solid #10b981' : '1.5px solid #c9bfa9',
                    color: card.color,
                    opacity: isDim ? 0.42 : 1,
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    padding: '6px 7px',
                    boxShadow: isLegal ? '0 8px 18px rgba(16,185,129,0.28)' : '0 4px 10px rgba(0,0,0,0.25)',
                    cursor: isLegal ? 'pointer' : 'not-allowed'
                  }}
                >
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', fontWeight: 900, fontSize: 15, lineHeight: 1 }}>
                    <span>{card.rank}</span>
                    <span style={{ fontSize: 14 }}>{card.symbol}</span>
                  </div>
                  <div style={{ fontSize: 30, lineHeight: 1, textAlign: 'center', marginBottom: 4 }}>
                    {card.symbol}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
