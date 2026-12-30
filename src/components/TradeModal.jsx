import React, { useState } from 'react';
import { X, Handshake, Shield } from 'lucide-react';
import { BOARD_SPACES, COLOR_GROUPS, isOwnable } from '../game/boardData';
import { evaluateTradeWithReason } from '../game/aiEngine';

export default function TradeModal({
  state,
  fromPlayerId,
  initialDraft,
  onExecuteTrade,
  onProposeHumanTrade,
  onClose
}) {
  const fromPlayer = state.players.find((p) => p.id === fromPlayerId);
  const partners = state.players.filter((p) => !p.bankrupt && p.id !== fromPlayerId);

  const [toId, setToId] = useState(initialDraft?.toId || partners[0]?.id || '');
  const [offerCash, setOfferCash] = useState(initialDraft?.offerCash || 0);
  const [requestCash, setRequestCash] = useState(initialDraft?.requestCash || 0);
  const [offerProps, setOfferProps] = useState(initialDraft?.offerProps || []);
  const [requestProps, setRequestProps] = useState(initialDraft?.requestProps || []);
  const [offerImmunity, setOfferImmunity] = useState(initialDraft?.offerImmunity || 0);
  const [requestImmunity, setRequestImmunity] = useState(initialDraft?.requestImmunity || 0);
  const [message, setMessage] = useState(initialDraft?.message || '');
  const [feedback, setFeedback] = useState('');

  const toPlayer = state.players.find((p) => p.id === toId);

  const myProps = BOARD_SPACES.filter(
    (s) => isOwnable(s) && state.properties[s.id]?.ownerId === fromPlayerId && state.properties[s.id].houses === 0
  );
  const theirProps = BOARD_SPACES.filter(
    (s) => isOwnable(s) && state.properties[s.id]?.ownerId === toId && state.properties[s.id].houses === 0
  );

  const toggleItem = (list, setter, id) => {
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  const handlePropose = () => {
    if (!toPlayer) return;
    const trade = {
      fromId: fromPlayerId,
      toId,
      offerCash: Number(offerCash) || 0,
      requestCash: Number(requestCash) || 0,
      offerProps,
      requestProps,
      offerImmunity: Number(offerImmunity) || 0,
      requestImmunity: Number(requestImmunity) || 0,
      message: message.trim() || undefined
    };

    if (toPlayer.isAI) {
      const result = evaluateTradeWithReason(state, trade);
      if (!result.accepted) {
        setFeedback(`${toPlayer.name}: "${result.reason}"`);
        return;
      }
      onExecuteTrade(trade);
      onClose();
      return;
    }

    // Human partner -> send live proposal so they can Accept, Counter-Offer, or Decline!
    onProposeHumanTrade(trade);
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="font-display" style={{ fontSize: 20, color: 'var(--gold)' }}>
            <Handshake size={20} style={{ verticalAlign: -3, marginRight: 8 }} />
            {initialDraft ? 'Send Counter-Offer' : 'Negotiate Trade'}
          </h2>
          <button className="btn btn-sm" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="grid-2" style={{ marginBottom: 12 }}>
          <div>
            <label style={{ fontSize: 12, color: 'var(--muted)', display: 'block', marginBottom: 4 }}>
              Trade Partner
            </label>
            <select
              className="input"
              value={toId}
              onChange={(e) => {
                setToId(e.target.value);
                setRequestProps([]);
                setFeedback('');
              }}
            >
              {partners.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} (${p.cash}){p.isAI ? ' [AI]' : ''}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label style={{ fontSize: 12, color: 'var(--muted)', display: 'block', marginBottom: 4 }}>
              Note to Partner (optional)
            </label>
            <input
              className="input"
              placeholder="e.g. Win-win deal for both of us!"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              maxLength={80}
            />
          </div>
        </div>

        <div className="grid-2" style={{ marginBottom: 14 }}>
          {/* Your Offer */}
          <div style={{ padding: 12, borderRadius: 12, background: '#ffffff', border: '1px solid var(--border)' }}>
            <h4 style={{ fontSize: 13, marginBottom: 8, color: 'var(--green)' }}>
              {fromPlayer?.name} Offers
            </h4>
            <label style={{ fontSize: 11, color: 'var(--muted)' }}>Cash (max ${fromPlayer?.cash})</label>
            <input
              type="number"
              className="input"
              min={0}
              max={fromPlayer?.cash || 0}
              value={offerCash}
              onChange={(e) => setOfferCash(Math.min(fromPlayer?.cash || 0, Math.max(0, Number(e.target.value))))}
              style={{ marginBottom: 8, marginTop: 3 }}
            />

            <label style={{ fontSize: 11, color: 'var(--blue)', display: 'flex', alignItems: 'center', gap: 5, marginBottom: 8 }}>
              <Shield size={12} /> Free-Stay Rent Passes:
              <select
                className="input"
                style={{ width: 64, padding: '3px 6px', marginLeft: 'auto' }}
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

            <div style={{ display: 'flex', flexDirection: 'column', gap: 5, maxHeight: 145, overflowY: 'auto' }}>
              {myProps.length === 0 ? (
                <span style={{ fontSize: 11, color: 'var(--muted)' }}>No tradable properties</span>
              ) : (
                myProps.map((s) => (
                  <label key={s.id} style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={offerProps.includes(s.id)}
                      onChange={() => toggleItem(offerProps, setOfferProps, s.id)}
                    />
                    <span className="color-dot" style={{ background: COLOR_GROUPS[s.group]?.hex }} />
                    <span>{s.name}</span>
                  </label>
                ))
              )}
            </div>
          </div>

          {/* Requesting */}
          <div style={{ padding: 12, borderRadius: 12, background: '#ffffff', border: '1px solid var(--border)' }}>
            <h4 style={{ fontSize: 13, marginBottom: 8, color: 'var(--blue)' }}>
              {toPlayer?.name} Gives
            </h4>
            <label style={{ fontSize: 11, color: 'var(--muted)' }}>Cash (max ${toPlayer?.cash || 0})</label>
            <input
              type="number"
              className="input"
              min={0}
              max={toPlayer?.cash || 0}
              value={requestCash}
              onChange={(e) => setRequestCash(Math.min(toPlayer?.cash || 0, Math.max(0, Number(e.target.value))))}
              style={{ marginBottom: 8, marginTop: 3 }}
            />

            <label style={{ fontSize: 11, color: 'var(--blue)', display: 'flex', alignItems: 'center', gap: 5, marginBottom: 8 }}>
              <Shield size={12} /> Free-Stay Rent Passes:
              <select
                className="input"
                style={{ width: 64, padding: '3px 6px', marginLeft: 'auto' }}
                value={requestImmunity}
                onChange={(e) => setRequestImmunity(Number(e.target.value))}
              >
                {[0, 1, 2, 3].map((n) => (
                  <option key={n} value={n}>
                    {n}×
                  </option>
                ))}
              </select>
            </label>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 5, maxHeight: 145, overflowY: 'auto' }}>
              {theirProps.length === 0 ? (
                <span style={{ fontSize: 11, color: 'var(--muted)' }}>No tradable properties</span>
              ) : (
                theirProps.map((s) => (
                  <label key={s.id} style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={requestProps.includes(s.id)}
                      onChange={() => toggleItem(requestProps, setRequestProps, s.id)}
                    />
                    <span className="color-dot" style={{ background: COLOR_GROUPS[s.group]?.hex }} />
                    <span>{s.name}</span>
                  </label>
                ))
              )}
            </div>
          </div>
        </div>

        {feedback && (
          <p style={{ color: 'var(--brand-red)', fontSize: 12, marginBottom: 12, textAlign: 'center' }}>{feedback}</p>
        )}

        <button className="btn btn-gold" style={{ width: '100%' }} onClick={handlePropose}>
          <Handshake size={16} />{' '}
          {toPlayer?.isAI ? 'Propose Deal to AI' : `Send Live Offer to ${toPlayer?.name}`}
        </button>
      </div>
    </div>
  );
}
