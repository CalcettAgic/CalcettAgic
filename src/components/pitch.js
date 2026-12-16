import { h } from '../lib/dom.js';
import { formationSlots } from '../lib/formations.js';
import { initials } from '../lib/access.js';
import { championUrl } from '../lib/champion.js';
import { isCurrentMvp } from '../lib/currentMvp.js';

const SECTOR_LABEL = { GK: 'POR', DEF: 'DIF', MID: 'CEN', FWD: 'ATT' };

function token(player, slot, side, { selectedId, locks = {}, onSelect, onOpen }) {
  const selected = selectedId === player.id;
  // Margine dal bordo: la pedina (figura, nome e barra) non deve uscire dal campo né toccare quella della linea dopo.
  const fromGoal = 6 + slot.y * 0.41;
  const top = side === 'A' ? 100 - fromGoal : fromGoal;
  const value = Math.round(slot.sector === 'GK' ? player.gk : player.overall);
  const src = championUrl(player.champion_path);
  const mvp = isCurrentMvp(player.id);
  const attrs = {
    class: `token token--${side} ${selected ? 'is-selected' : ''} ${player.rated ? '' : 'is-unrated'} ${mvp ? 'token--mvp' : ''}`,
    style: `left:${slot.x}%;top:${top}%`,
    title: `${player.name} – ${SECTOR_LABEL[slot.sector]} ${value}${mvp ? ' · MVP dell\'ultima partita' : ''}`,
  };
  const content = [
    h('span', { class: 'token__art' }, src
      ? h('img', { class: 'token__figure', src, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' })
      : h('span', { class: 'token__dot', 'aria-hidden': 'true' }, initials(player.name)),
    mvp && h('span', { class: 'token__crown', 'aria-hidden': 'true' }, '👑')),
    h('span', { class: 'token__name' }, player.shortName, locks[player.id] ? ' 📌' : ''),
  ];
  // Con onSelect il tocco sceglie il giocatore (editor delle squadre); con onOpen apre la sua scheda (pagina della partita).
  if (onSelect) return h('button', { ...attrs, type: 'button', 'aria-pressed': String(selected), onClick: () => onSelect(player.id) }, content);
  if (onOpen) return h('button', { ...attrs, type: 'button', 'aria-label': `Apri la scheda di ${player.name}`, onClick: () => onOpen(player.id) }, content);
  return h('div', attrs, content);
}

// Campo verticale: squadra B nella metà alta, squadra A nella metà bassa.
// Con squadre numerose (8+) il campo si allunga e le pedine si rimpiccioliscono per non sovrapporsi.
export function pitch({ a, b, formationA, formationB, selectedId, locks, onSelect, onOpen }) {
  const slotsA = formationSlots(formationA);
  const slotsB = formationSlots(formationB);
  const dense = Math.max(a.length, b.length) >= 8;
  return h('div', { class: `pitch ${dense ? 'pitch--dense' : ''}`, role: 'group', 'aria-label': 'Campo con le formazioni' },
    h('div', { class: 'pitch__lines', 'aria-hidden': 'true' },
      h('span', { class: 'pitch__half' }), h('span', { class: 'pitch__circle' }),
      h('span', { class: 'pitch__box pitch__box--top' }), h('span', { class: 'pitch__box pitch__box--bottom' })),
    h('span', { class: 'pitch__label pitch__label--top' }, `Squadra B · ${formationB}`),
    h('span', { class: 'pitch__label pitch__label--bottom' }, `Squadra A · ${formationA}`),
    b.map((p, i) => token(p, slotsB[i], 'B', { selectedId, locks, onSelect, onOpen })),
    a.map((p, i) => token(p, slotsA[i], 'A', { selectedId, locks, onSelect, onOpen })),
  );
}
