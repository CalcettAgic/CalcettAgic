import { h } from '../lib/dom.js';

// Turni in porta di una squadra: chi inizia e il giro consigliato. Con onMove/onShuffle l'elenco diventa modificabile.
export function gkRotation({ side, team, rotation, onMove, onShuffle }) {
  const byId = new Map(team.map((p) => [p.id, p]));
  return h('div', { class: 'rotation' },
    h('div', { class: 'rotation__head' },
      h('h3', { class: `rotation__title rotation__title--${side}` }, `🧤 Porta squadra ${side}`),
      onShuffle && h('button', { type: 'button', class: 'btn btn--sm btn--ghost', onClick: onShuffle }, '🎲 Mescola')),
    h('ol', { class: 'rotation__list' }, rotation.map((id, i) =>
      h('li', { class: `rotation__item ${i === 0 ? 'is-first' : ''}` },
        h('span', { class: 'rotation__time' }, i === 0 ? 'Inizia' : `${i + 1}° turno`),
        h('span', { class: 'rotation__name' }, byId.get(id)?.name || 'Giocatore'),
        onMove && h('span', { class: 'rotation__actions' },
          h('button', { type: 'button', class: 'btn btn--sm btn--ghost', disabled: i === 0,
            'data-rot-player': id, 'data-dir': 'up', 'aria-label': 'Sposta prima', onClick: () => onMove(i, -1) }, '↑'),
          h('button', { type: 'button', class: 'btn btn--sm btn--ghost', disabled: i === rotation.length - 1,
            'data-rot-player': id, 'data-dir': 'down', 'aria-label': 'Sposta dopo', onClick: () => onMove(i, 1) }, '↓')),
      ))),
  );
}
