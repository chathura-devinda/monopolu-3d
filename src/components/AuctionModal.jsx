import React from 'react';
import { Gavel } from 'lucide-react';
import { BOARD_SPACES, COLOR_GROUPS } from '../game/boardData';

export default function AuctionModal({ state, onBid, onPass, canAct }) {
  const auction = state.auction;
  if (!auction) return null;

  const space = BOARD_SPACES[auction.spaceId];
  const group = COLOR_GROUPS[space.group];
  const currentBidder = state.players[auction.currentBidderIndex];
  const highestBidder = state.players.find((p) => p.id === auction.highestBidderId);

  const minNextBid = auction.highestBid + 10;

  return (
    <div className="modal-backdrop">
      <div className="modal-card" style={{ maxWidth: 460, textAlign: 'center' }}>
        <div
          style={{
            background: group?.hex || '#475569',
            color: '#ffffff',
            borderRadius: 12,
            padding: '12px 16px',
            marginBottom: 16
          }}
        >
          <div style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: 1.5, opacity: 0.9 }}>
            Live Property Auction
          </div>
          <div className="font-display" style={{ fontSize: 22, fontWeight: 900 }}>
            {space.name}
          </div>
          <div style={{ fontSize: 12, opacity: 0.9 }}>List Price: ${space.price}</div>
        </div>

        <div style={{ marginBottom: 16 }}>
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>Current Highest Bid</div>
          <div className="font-display" style={{ fontSize: 36, fontWeight: 900, color: 'var(--green)' }}>
            ${auction.highestBid}
          </div>
          <div style={{ fontSize: 13, color: 'var(--ink-soft)' }}>
            {highestBidder ? `Held by ${highestBidder.emoji} ${highestBidder.name}` : 'No bids yet'}
          </div>
        </div>

        <div
          style={{
            padding: 12,
            borderRadius: 12,
            background: 'var(--surface-muted)',
            border: '1px solid var(--border)',
            marginBottom: 16
          }}
        >
          <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 4 }}>Current Bidder</div>
          <div style={{ fontSize: 16, fontWeight: 800 }}>
            {currentBidder.emoji} {currentBidder.name}{' '}
            <span style={{ color: 'var(--green)', fontWeight: 700 }}>(${currentBidder.cash})</span>
          </div>
        </div>

        {canAct && !currentBidder.isAI ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
              {[10, 50, 100].map((inc) => {
                const amt = auction.highestBid + inc;
                return (
                  <button
                    key={inc}
                    className="btn btn-gold"
                    disabled={currentBidder.cash < amt}
                    onClick={() => onBid(currentBidder.id, amt)}
                  >
                    <Gavel size={14} /> Bid ${amt}
                  </button>
                );
              })}
            </div>
            <button className="btn btn-red" onClick={() => onPass(currentBidder.id)}>
              Pass / Drop Out
            </button>
          </div>
        ) : (
          <p style={{ color: 'var(--gold)', fontSize: 13 }}>
            Waiting for {currentBidder.name} to bid...
          </p>
        )}
      </div>
    </div>
  );
}
