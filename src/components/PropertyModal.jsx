import React from 'react';
import { X, Home, Building2, ArrowDownCircle, ArrowUpCircle, Landmark, Shield } from 'lucide-react';
import { BOARD_SPACES, COLOR_GROUPS, isOwnable } from '../game/boardData';
import {
  BANK_LOAN_AMOUNT,
  BANK_LOAN_REPAY,
  MAX_BANK_LOANS,
  canBuildHouse,
  canSellHouse,
  canMortgage,
  canUnmortgage,
  hasMonopoly
} from '../game/monopolyEngine';

export default function PropertyModal({
  state,
  playerId,
  onBuild,
  onSell,
  onToggleMortgage,
  onTakeLoan,
  onRepayLoan,
  onClose
}) {
  const player = state.players.find((p) => p.id === playerId);
  const ownedSpaces = BOARD_SPACES.filter(
    (s) => isOwnable(s) && state.properties[s.id]?.ownerId === playerId
  );

  const activeLoans = player?.loans || 0;
  const immunityEntries = Object.entries(player?.immunityPasses || {}).filter(([, count]) => count > 0);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2 className="font-display" style={{ fontSize: 20, color: 'var(--gold)' }}>
              {player?.name}&apos;s Portfolio &amp; Central Bank
            </h2>
            <p style={{ fontSize: 12, color: 'var(--muted)' }}>
              Cash: <strong style={{ color: 'var(--green)' }}>${player?.cash}</strong> · Own a full color set to build Houses &amp; Hotels
            </p>
          </div>
          <button className="btn btn-sm" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        {/* Central Bank Emergency Loans & Rent-Immunity Passes */}
        <div
          style={{
            padding: '11px 14px',
            borderRadius: 12,
            background: 'var(--amber-soft)',
            border: '1px solid #e6cfa5',
            marginBottom: 14,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10
          }}
        >
          <div style={{ fontSize: 12 }}>
            <div style={{ fontWeight: 700, color: 'var(--amber)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <Landmark size={14} /> Central Bank Credit ({activeLoans}/{MAX_BANK_LOANS} active loans)
            </div>
            <div style={{ color: 'var(--muted)', fontSize: 11 }}>
              Borrow +${BANK_LOAN_AMOUNT} instant cash · Repay ${BANK_LOAN_REPAY} ($15 interest/GO)
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            <button
              className="btn btn-sm btn-gold"
              disabled={activeLoans >= MAX_BANK_LOANS}
              onClick={() => onTakeLoan(playerId)}
            >
              Borrow +${BANK_LOAN_AMOUNT}
            </button>
            {activeLoans > 0 && (
              <button
                className="btn btn-sm btn-green"
                disabled={(player?.cash || 0) < BANK_LOAN_REPAY}
                onClick={() => onRepayLoan(playerId)}
              >
                Repay -${BANK_LOAN_REPAY}
              </button>
            )}
          </div>
        </div>

        {immunityEntries.length > 0 && (
          <div
            style={{
              padding: '8px 12px',
              borderRadius: 10,
              background: 'rgba(56, 189, 248, 0.1)',
              border: '1px solid rgba(56, 189, 248, 0.3)',
              marginBottom: 14,
              fontSize: 12,
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              flexWrap: 'wrap'
            }}
          >
            <Shield size={14} color="#38bdf8" />
            <strong>Free-Stay Rent Passes:</strong>
            {immunityEntries.map(([ownerId, count]) => {
              const landlord = state.players.find((p) => p.id === ownerId);
              return (
                <span key={ownerId} className="pill" style={{ padding: '2px 8px', fontSize: 11 }}>
                  {count}× vs {landlord?.name || 'Opponent'}
                </span>
              );
            })}
          </div>
        )}

        {ownedSpaces.length === 0 ? (
          <p style={{ textAlign: 'center', color: 'var(--muted)', padding: '28px 0' }}>
            No properties owned yet. Roll the dice and acquire your first real estate!
          </p>
        ) : (
          <div className="grid-2">
            {ownedSpaces.map((space) => {
              const prop = state.properties[space.id];
              const groupInfo = COLOR_GROUPS[space.group];
              const monopoly = hasMonopoly(state, playerId, space.group);
              const buildable = canBuildHouse(state, playerId, space.id);
              const sellable = canSellHouse(state, playerId, space.id);
              const mortgageable = canMortgage(state, playerId, space.id);
              const unmortgageable = canUnmortgage(state, playerId, space.id);

              return (
                <div
                  key={space.id}
                  style={{
                    borderRadius: 12,
                    border: '1px solid var(--border)',
                    background: '#ffffff',
                    overflow: 'hidden'
                  }}
                >
                  <div
                    style={{
                      background: groupInfo?.hex || '#475569',
                      padding: '7px 10px',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      fontWeight: 700,
                      fontSize: 13,
                      color: '#ffffff',
                      textShadow: '0 1px 2px rgba(0,0,0,0.35)'
                    }}
                  >
                    <span>{space.name}</span>
                    {monopoly && (
                      <span style={{ fontSize: 10, background: 'rgba(0,0,0,0.35)', padding: '2px 6px', borderRadius: 999 }}>
                        MONOPOLY
                      </span>
                    )}
                  </div>

                  <div style={{ padding: 10, fontSize: 12 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8, color: 'var(--ink-soft)' }}>
                      <span>
                        {prop.mortgaged
                          ? '🏦 MORTGAGED'
                          : prop.houses === 5
                          ? '🏨 1 Hotel'
                          : prop.houses > 0
                          ? `🏠 ${prop.houses} House${prop.houses > 1 ? 's' : ''}`
                          : 'No buildings'}
                      </span>
                      <span>Value ${space.price}</span>
                    </div>

                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {space.type === 'property' && (
                        <>
                          <button
                            className="btn btn-sm btn-green"
                            disabled={!buildable}
                            onClick={() => onBuild(space.id)}
                          >
                            {prop.houses === 4 ? <Building2 size={13} /> : <Home size={13} />}
                            {prop.houses === 4 ? `Hotel $${space.houseCost}` : `+$${space.houseCost}`}
                          </button>
                          {prop.houses > 0 && (
                            <button
                              className="btn btn-sm"
                              disabled={!sellable}
                              onClick={() => onSell(space.id)}
                            >
                              Sell +${Math.floor(space.houseCost / 2)}
                            </button>
                          )}
                        </>
                      )}

                      {!prop.mortgaged ? (
                        <button
                          className="btn btn-sm"
                          disabled={!mortgageable}
                          onClick={() => onToggleMortgage(space.id)}
                        >
                          <ArrowDownCircle size={13} /> Mortgage +${Math.floor(space.price / 2)}
                        </button>
                      ) : (
                        <button
                          className="btn btn-sm btn-gold"
                          disabled={!unmortgageable}
                          onClick={() => onToggleMortgage(space.id)}
                        >
                          <ArrowUpCircle size={13} /> Unmortgage -${Math.ceil(space.price * 0.55)}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
