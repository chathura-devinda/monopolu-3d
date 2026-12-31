import React, { useEffect, useRef, useState } from 'react';
import { LogOut, Trophy, RotateCcw, Sparkles } from 'lucide-react';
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
import { soundEngine } from '../game/soundEngine';

export default function OmiGame({ onExit }) {
  const canvasRef = useRef(null);
  const sceneRef = useRef(null);

  const [state, setState] = useState(() => createInitialOmiState());

  // Mount 3D card table
  useEffect(() => {
    if (!canvasRef.current) return;
    const table = new CardTableScene(canvasRef.current);
    sceneRef.current = table;
    table.syncState(state);
    return () => {
      table.dispose();
      sceneRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync state to 3D table
  useEffect(() => {
    sceneRef.current?.syncState(state);
  }, [state]);

  // Automate AI trump selection, card plays & trick clearing
  useEffect(() => {
    if (!state || state.phase === 'gameover' || state.phase === 'round_end') return;

    if (state.phase === 'trick_end') {
      const timer = setTimeout(() => {
        soundEngine.buy();
        setState((prev) => advanceAfterTrick(prev));
      }, 1150);
      return () => clearTimeout(timer);
    }

    if (state.phase === 'trump') {
      const caller = state.players[state.callerIndex];
      if (!caller?.isAI) return;
      const timer = setTimeout(() => {
        const suit = chooseOmiTrump(state, state.callerIndex);
        soundEngine.card();
        setState((prev) => selectOmiTrump(prev, state.callerIndex, suit));
      }, 950);
      return () => clearTimeout(timer);
    }

    if (state.phase === 'play') {
      const active = state.players[state.turnIndex];
      if (!active?.isAI) return;
      const timer = setTimeout(() => {
        const cardId = chooseOmiCard(state, state.turnIndex);
        if (cardId) {
          soundEngine.card();
          setState((prev) => playOmiCard(prev, state.turnIndex, cardId));
        }
      }, 720);
      return () => clearTimeout(timer);
    }
  }, [state]);

  const myHand = state.hands[0] || [];
  const legalIds = new Set(getLegalOmiCards(state, 0).map((c) => c.id));
  const trumpMeta = state.trumpSuit ? getSuitMeta(state.trumpSuit) : null;
  const isMyTrumpCall = state.phase === 'trump' && state.callerIndex === 0;
  const isMyTurnToPlay = state.phase === 'play' && state.turnIndex === 0;

  const handlePlayCard = (cardId) => {
    if (!isMyTurnToPlay || !legalIds.has(cardId)) return;
    soundEngine.card();
    setState((prev) => playOmiCard(prev, 0, cardId));
  };

  const handleChooseTrump = (suitId) => {
    if (!isMyTrumpCall) return;
    soundEngine.buy();
    setState((prev) => selectOmiTrump(prev, 0, suitId));
  };

  const handleNextRound = () => {
    soundEngine.card();
    setState((prev) => startNextOmiRound(prev));
  };

  const handleRestart = () => {
    soundEngine.card();
    setState(createInitialOmiState());
  };

  return (
    <div style={{ position: 'fixed', inset: 0, overflow: 'hidden', background: '#13221c' }}>
      {/* 3D Card Table Canvas */}
      <div ref={canvasRef} className="canvas-host" />

      {/* Top HUD Plaques */}
      <div className="hud-layer" style={{ pointerEvents: 'none' }}>
        <div className="hud-top-row">
          <div className="hud-plaque hud-interactive">
            <span className="hud-logo">OMI 3D</span>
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
                    background: '#ffffff',
                    padding: '2px 8px',
                    borderRadius: 6,
                    border: '1px solid var(--border)'
                  }}
                >
                  Trump {trumpMeta.symbol}
                </span>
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
              <strong style={{ color: 'var(--green)' }}>Us {state.scores[0]}</strong>
              <span style={{ margin: '0 6px', color: 'var(--muted)' }}>vs</span>
              <strong style={{ color: 'var(--brand-red)' }}>Them {state.scores[1]}</strong>
              <span style={{ marginLeft: 5, fontSize: 11, color: 'var(--muted)' }}>(to {state.targetTokens})</span>
            </span>
            <span className="hud-divider" />
            <span className="hud-stat" style={{ fontSize: 11.5 }}>
              Tricks: <strong>{state.tricksWon[0]}</strong>–<strong>{state.tricksWon[1]}</strong>
            </span>
            <span className="hud-divider" />
            <button type="button" className="hud-exit-btn" onClick={onExit}>
              <LogOut size={14} /> Exit
            </button>
          </div>
        </div>

        {/* Floating Seat Nameplates around the 3D table */}
        <div className={`omi-seat top ${state.turnIndex === 2 && state.phase === 'play' ? 'active' : ''}`}>
          <span className="color-dot" style={{ background: state.players[2].color }} />
          <strong>{state.players[2].name}</strong>
          <small>{state.hands[2].length} cards</small>
        </div>
        <div className={`omi-seat left ${state.turnIndex === 3 && state.phase === 'play' ? 'active' : ''}`}>
          <span className="color-dot" style={{ background: state.players[3].color }} />
          <strong>{state.players[3].name}</strong>
          <small>{state.hands[3].length} cards</small>
        </div>
        <div className={`omi-seat right ${state.turnIndex === 1 && state.phase === 'play' ? 'active' : ''}`}>
          <span className="color-dot" style={{ background: state.players[1].color }} />
          <strong>{state.players[1].name}</strong>
          <small>{state.hands[1].length} cards</small>
        </div>

        {/* Bottom Status & Interactive Player Hand */}
        <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
          {/* Compact turn prompt */}
          <div className="hud-plaque" style={{ fontSize: 12.5, padding: '5px 14px' }}>
            {state.phase === 'trump' &&
              (isMyTrumpCall
                ? 'Choose Trump suit from your first 4 cards'
                : `${state.players[state.callerIndex].name} is choosing Trump...`)}
            {state.phase === 'play' &&
              (isMyTurnToPlay
                ? state.trick.length === 0
                  ? 'Your turn — lead any card'
                  : `Your turn — follow ${getSuitMeta(state.trick[0].card.suit).symbol} if you can`
                : `${state.players[state.turnIndex].name} is playing...`)}
            {state.phase === 'trick_end' &&
              `${state.players[state.lastTrickWinner]?.name} takes the trick!`}
          </div>

          {/* Fanned Clickable Hand */}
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
                  onClick={() => handlePlayCard(card.id)}
                  disabled={!isLegal}
                  title={`${card.rank}${card.symbol}`}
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
        </div>
      </div>

      {/* Trump Selection Modal (Your Turn) */}
      {isMyTrumpCall && (
        <div className="modal-backdrop" style={{ background: 'rgba(10, 20, 15, 0.36)' }}>
          <div className="modal-card" style={{ maxWidth: 420, textAlign: 'center' }}>
            <h2 style={{ fontSize: 20, fontWeight: 800, marginBottom: 4 }}>Call Trump Suit</h2>
            <p style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 14 }}>
              Look at your first 4 cards below and pick the trump suit for this round.
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
              {SUITS.map((suit) => (
                <button
                  key={suit.id}
                  type="button"
                  className="btn"
                  style={{
                    flexDirection: 'column',
                    padding: '14px 6px',
                    fontSize: 12,
                    color: suit.color,
                    background: '#ffffff'
                  }}
                  onClick={() => handleChooseTrump(suit.id)}
                >
                  <span style={{ fontSize: 30, lineHeight: 1 }}>{suit.symbol}</span>
                  <span style={{ marginTop: 4 }}>{suit.name}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Round End Summary */}
      {state.phase === 'round_end' && state.roundSummary && (
        <div className="modal-backdrop">
          <div className="modal-card" style={{ maxWidth: 400, textAlign: 'center' }}>
            <h2 style={{ fontSize: 22, fontWeight: 800, marginBottom: 6 }}>
              Round {state.roundNumber} Complete
            </h2>
            <p style={{ fontSize: 14, color: 'var(--ink-soft)', marginBottom: 14 }}>
              {state.roundSummary.text}
            </p>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: 10,
                padding: 12,
                borderRadius: 12,
                background: 'var(--surface-muted)',
                marginBottom: 16
              }}
            >
              <div>
                <div style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 700 }}>YOUR TEAM</div>
                <div style={{ fontSize: 26, fontWeight: 900, color: 'var(--green)' }}>
                  {state.scores[0]} / {state.targetTokens}
                </div>
              </div>
              <div>
                <div style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 700 }}>OPPONENTS</div>
                <div style={{ fontSize: 26, fontWeight: 900, color: 'var(--brand-red)' }}>
                  {state.scores[1]} / {state.targetTokens}
                </div>
              </div>
            </div>
            <button type="button" className="btn btn-gold" style={{ width: '100%', padding: 13 }} onClick={handleNextRound}>
              Deal Round {state.roundNumber + 1}
            </button>
          </div>
        </div>
      )}

      {/* Match Game Over */}
      {state.phase === 'gameover' && (
        <div className="modal-backdrop">
          <div className="modal-card" style={{ maxWidth: 400, textAlign: 'center' }}>
            <Trophy size={48} color="var(--amber)" style={{ margin: '0 auto 8px' }} />
            <h2 style={{ fontSize: 24, fontWeight: 900, marginBottom: 6 }}>
              {state.winnerTeam === 0 ? 'Your Team Wins Omi!' : 'Opponents Win Omi'}
            </h2>
            <p style={{ fontSize: 14, color: 'var(--ink-soft)', marginBottom: 16 }}>
              Final Tokens: <strong>{state.scores[0]}</strong> – <strong>{state.scores[1]}</strong>
            </p>
            <div style={{ display: 'flex', gap: 10 }}>
              <button type="button" className="btn" style={{ flex: 1 }} onClick={onExit}>
                Parlor Menu
              </button>
              <button type="button" className="btn btn-gold" style={{ flex: 1 }} onClick={handleRestart}>
                <RotateCcw size={15} /> Play Again
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
