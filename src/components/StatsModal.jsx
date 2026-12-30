import React from 'react';
import { X, Trophy, TrendingUp, Home, Coins, Dices, Lock } from 'lucide-react';
import { BOARD_SPACES, isOwnable } from '../game/boardData';
import { getPlayerNetWorth } from '../game/monopolyEngine';

export function computeMVPAwards(state) {
  const players = state.players;
  if (!players?.length) return [];

  const propCounts = {};
  players.forEach((p) => (propCounts[p.id] = 0));
  BOARD_SPACES.forEach((s) => {
    if (isOwnable(s) && state.properties[s.id]?.ownerId) {
      propCounts[state.properties[s.id].ownerId] =
        (propCounts[state.properties[s.id].ownerId] || 0) + 1;
    }
  });

  const pickBest = (fn) => {
    let best = null;
    let bestVal = 0;
    players.forEach((p) => {
      const val = fn(p);
      if (val > bestVal) {
        bestVal = val;
        best = p;
      }
    });
    return best ? { player: best, value: bestVal } : null;
  };

  const landlord = pickBest((p) => propCounts[p.id] || 0);
  const rentShark = pickBest((p) => p.stats?.rentCollected || 0);
  const lucky = pickBest((p) => p.stats?.doublesRolled || 0);
  const prisoner = pickBest((p) => p.stats?.jailVisits || 0);

  return [
    {
      id: 'landlord',
      title: 'Biggest Landlord',
      icon: Home,
      color: '#1d6b4a',
      winner: landlord ? `${landlord.player.emoji} ${landlord.player.name}` : 'None yet',
      sub: landlord ? `${landlord.value} properties owned` : '0 properties'
    },
    {
      id: 'shark',
      title: 'Rent Shark',
      icon: Coins,
      color: '#b4690e',
      winner: rentShark ? `${rentShark.player.emoji} ${rentShark.player.name}` : 'None yet',
      sub: rentShark ? `$${rentShark.value} rent collected` : '$0 collected'
    },
    {
      id: 'lucky',
      title: 'Lucky Roller',
      icon: Dices,
      color: '#1d5fa7',
      winner: lucky ? `${lucky.player.emoji} ${lucky.player.name}` : 'None yet',
      sub: lucky ? `${lucky.value} doubles rolled` : '0 doubles'
    },
    {
      id: 'prisoner',
      title: 'Prison Veteran',
      icon: Lock,
      color: '#f97316',
      winner: prisoner ? `${prisoner.player.emoji} ${prisoner.player.name}` : 'None yet',
      sub: prisoner ? `${prisoner.value} trips to Jail` : 'Clean record'
    }
  ];
}

export default function StatsModal({ state, onClose }) {
  const history = state.wealthHistory?.length ? state.wealthHistory : [{ turn: 1, values: {} }];
  const awards = computeMVPAwards(state);

  // SVG Chart geometry
  const W = 580;
  const H = 210;
  const PAD_L = 52;
  const PAD_R = 18;
  const PAD_T = 18;
  const PAD_B = 28;
  const plotW = W - PAD_L - PAD_R;
  const plotH = H - PAD_T - PAD_B;

  let maxVal = 2000;
  history.forEach((pt) => {
    Object.values(pt.values || {}).forEach((v) => {
      if (v > maxVal) maxVal = v;
    });
  });
  maxVal = Math.ceil(maxVal / 500) * 500;

  const getX = (idx) =>
    history.length <= 1 ? PAD_L + plotW / 2 : PAD_L + (idx / (history.length - 1)) * plotW;
  const getY = (val) => PAD_T + plotH - (Math.max(0, val) / maxVal) * plotH;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 660 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2 className="font-display" style={{ fontSize: 20, color: 'var(--gold)' }}>
              <TrendingUp size={20} style={{ verticalAlign: -3, marginRight: 8 }} />
              Live Wealth Analytics &amp; MVP Awards
            </h2>
            <p style={{ fontSize: 12, color: 'var(--muted)' }}>
              Turn #{state.turnNumber}
              {state.maxTurns > 0 ? ` / ${state.maxTurns}` : ''} · Net Worth Trajectory
            </p>
          </div>
          <button className="btn btn-sm" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        {/* SVG Multi-Line Wealth Graph */}
        <div
          style={{
            background: '#ffffff',
            border: '1px solid var(--border)',
            borderRadius: 12,
            padding: 12,
            marginBottom: 16
          }}
        >
          <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto', display: 'block' }}>
            {[0, 0.25, 0.5, 0.75, 1].map((t) => {
              const val = Math.round(maxVal * t);
              const y = getY(val);
              return (
                <g key={t}>
                  <line
                    x1={PAD_L}
                    y1={y}
                    x2={W - PAD_R}
                    y2={y}
                    stroke="#e5dfd3"
                    strokeDasharray="4 4"
                  />
                  <text x={PAD_L - 8} y={y + 4} fill="#6e6a61" fontSize="10" textAnchor="end">
                    ${val}
                  </text>
                </g>
              );
            })}

            {state.players.map((p) => {
              const pts = history.map((h, idx) => `${getX(idx)},${getY(h.values?.[p.id] ?? getPlayerNetWorth(state, p.id))}`);
              const lastVal = history[history.length - 1]?.values?.[p.id] ?? getPlayerNetWorth(state, p.id);
              const lx = getX(history.length - 1);
              const ly = getY(lastVal);
              return (
                <g key={p.id}>
                  {pts.length > 1 && (
                    <polyline
                      fill="none"
                      stroke={p.color}
                      strokeWidth="3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      points={pts.join(' ')}
                    />
                  )}
                  <circle cx={lx} cy={ly} r="4.5" fill={p.color} stroke="#ffffff" strokeWidth="1.5" />
                </g>
              );
            })}

            <text x={PAD_L} y={H - 6} fill="#6e6a61" fontSize="10">
              Turn 1
            </text>
            <text x={W - PAD_R} y={H - 6} fill="#6e6a61" fontSize="10" textAnchor="end">
              Turn {history[history.length - 1]?.turn || state.turnNumber}
            </text>
          </svg>

          {/* Legend */}
          <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', justifyContent: 'center', marginTop: 8 }}>
            {state.players.map((p) => (
              <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
                <span className="color-dot" style={{ background: p.color }} />
                <span>
                  {p.emoji} {p.name}: <strong>${getPlayerNetWorth(state, p.id)}</strong>
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* MVP Awards Grid */}
        <h4 style={{ fontSize: 12, textTransform: 'uppercase', letterSpacing: 1.2, color: 'var(--gold)', marginBottom: 10 }}>
          <Trophy size={13} style={{ verticalAlign: -2, marginRight: 6 }} />
          Live Tycoon Trophies
        </h4>
        <div className="grid-2">
          {awards.map((aw) => {
            const Icon = aw.icon;
            return (
              <div
                key={aw.id}
                style={{
                  padding: '10px 12px',
                  borderRadius: 11,
                  background: '#ffffff',
                  border: '1px solid var(--border)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 11
                }}
              >
                <div
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: 10,
                    background: 'var(--surface-muted)',
                    display: 'grid',
                    placeItems: 'center',
                    color: aw.color,
                    flexShrink: 0
                  }}
                >
                  <Icon size={18} />
                </div>
                <div>
                  <div style={{ fontSize: 11, color: 'var(--muted)' }}>{aw.title}</div>
                  <div style={{ fontSize: 14, fontWeight: 800 }}>{aw.winner}</div>
                  <div style={{ fontSize: 11, color: aw.color }}>{aw.sub}</div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
