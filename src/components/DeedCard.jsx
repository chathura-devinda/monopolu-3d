import React, { useLayoutEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { BOARD_SPACES, COLOR_GROUPS, inkOnGroup } from '../game/boardData';
import { canBuildHouse, canMortgage, canSellHouse, canUnmortgage, hasMonopoly } from '../game/monopolyEngine';

/** Rent lines printed on a deed, marking the one a visitor would pay right now. */
function rentLines(space, state) {
  const prop = state.properties[space.id];
  const earning = Boolean(prop?.ownerId) && !prop.mortgaged;
  if (space.type === 'property') {
    const { rent } = space;
    const fullSet = earning && hasMonopoly(state, prop.ownerId, space.group);
    return [
      { label: 'Rent', value: `$${rent[0]}`, now: earning && prop.houses === 0 && !fullSet },
      { label: 'With full color set', value: `$${rent[0] * 2}`, now: fullSet && prop.houses === 0 },
      ...[1, 2, 3, 4].map((n) => ({
        label: `With ${n} house${n > 1 ? 's' : ''}`,
        value: `$${rent[n]}`,
        now: earning && prop.houses === n
      })),
      { label: 'With hotel', value: `$${rent[5]}`, now: earning && prop.houses === 5 }
    ];
  }
  const owned = BOARD_SPACES.filter((s) => {
    const p = state.properties[s.id];
    return earning && s.type === space.type && p.ownerId === prop.ownerId && !p.mortgaged;
  }).length;
  const values = space.type === 'railroad' ? ['$25', '$50', '$100', '$200'] : ['4 × dice', '10 × dice'];
  const noun = space.type === 'railroad' ? ['railroad', 'railroads'] : ['utility', 'utilities'];
  return values.map((value, i) => ({
    label: `${i + 1} ${noun[i ? 1 : 0]} owned`,
    value,
    now: owned === i + 1
  }));
}

/** The printed part of a title deed. */
export function DeedFace({ space, state }) {
  return (
    <>
      <table className="deed-rents">
        <tbody>
          {rentLines(space, state).map((line) => (
            <tr key={line.label} className={line.now ? 'now' : ''}>
              <th scope="row">
                {line.label}
                {line.now && <span className="deed-now">now</span>}
              </th>
              <td>{line.value}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="deed-costs">
        {space.type === 'property' && <>Houses and hotel ${space.houseCost} each · </>}
        Mortgage value ${Math.floor(space.price / 2)}
      </p>
    </>
  );
}

/** A deed picked up off the table: flies from `origin` on the page into reading position. */
export default function DeedCard({ space, state, origin, actorId, canManage, onBuild, onSell, onToggleMortgage, onClose }) {
  const ref = useRef(null);
  const prop = state.properties[space.id];
  const owner = state.players.find((p) => p.id === prop.ownerId);
  const isMine = Boolean(owner) && owner.id === actorId;

  useLayoutEffect(() => {
    if (!origin || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const box = ref.current.getBoundingClientRect();
    const dx = origin.x - (box.left + box.width / 2);
    const dy = origin.y - (box.top + box.height / 2);
    ref.current.animate(
      [
        { transform: `translate(${dx}px, ${dy}px) rotateX(48deg) scale(0.24)` },
        { transform: 'none' }
      ],
      { duration: 340, easing: 'cubic-bezier(0.2, 0.8, 0.25, 1)' }
    );
    // Only on pick-up; the card is remounted for each deed
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const buildings =
    prop.houses === 5 ? 'Hotel' : prop.houses > 0 ? `${prop.houses} house${prop.houses > 1 ? 's' : ''}` : null;

  return (
    <section ref={ref} className="deed-card" aria-label={`Title deed: ${space.name}`}>
      <button className="deed-close" onClick={onClose} aria-label="Put the deed back">
        <X size={16} />
      </button>
      <header className="deed-title" style={{ background: COLOR_GROUPS[space.group].hex, color: inkOnGroup(space.group) }}>
        <small>Title deed</small>
        {space.name}
      </header>

      {prop.mortgaged && <p className="deed-mortgaged">Mortgaged. No rent is due.</p>}
      <DeedFace space={space} state={state} />

      <footer className="deed-owner">
        {owner ? (
          <>
            <span className="deed-dot" style={{ background: owner.color }} />
            <strong>{owner.name}</strong>
            {buildings && <span>{buildings}</span>}
          </>
        ) : (
          <span>Unowned. Price ${space.price}</span>
        )}
      </footer>

      {isMine && canManage && (
        <div className="deed-actions">
          {space.type === 'property' && !prop.mortgaged && prop.houses < 5 && (
            <button
              className="btn btn-sm btn-green"
              disabled={!canBuildHouse(state, actorId, space.id)}
              onClick={() => onBuild(space.id)}
            >
              {prop.houses === 4 ? 'Hotel' : 'House'} −${space.houseCost}
            </button>
          )}
          {prop.houses > 0 && (
            <button
              className="btn btn-sm"
              disabled={!canSellHouse(state, actorId, space.id)}
              onClick={() => onSell(space.id)}
            >
              Sell {prop.houses === 5 ? 'hotel' : 'house'} +${Math.floor(space.houseCost / 2)}
            </button>
          )}
          {prop.mortgaged ? (
            <button
              className="btn btn-sm btn-gold"
              disabled={!canUnmortgage(state, actorId, space.id)}
              onClick={() => onToggleMortgage(space.id)}
            >
              Pay off −${Math.ceil(space.price * 0.55)}
            </button>
          ) : (
            prop.houses === 0 && (
              <button
                className="btn btn-sm"
                disabled={!canMortgage(state, actorId, space.id)}
                onClick={() => onToggleMortgage(space.id)}
              >
                Mortgage +${Math.floor(space.price / 2)}
              </button>
            )
          )}
        </div>
      )}
    </section>
  );
}
