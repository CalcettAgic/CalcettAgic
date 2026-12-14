import { h } from '../lib/dom.js';
import { rotationSchedule } from '../lib/rotation.js';

// Turni in porta di una squadra. Con onMove/onShuffle l'elenco diventa modificabile.
export function gkRotation({ side, team, rotation, durationMinutes, onMove, onShuffle }) {
  const byId = new Map(team.map((p) => [p.id, p]));
  const schedule = rotationSchedule(rotation, durationMinutes);
  return h('div', { class: 'rotation' },
    h('div', { class: 'rotation__head' },
      h('h3', { class: `rotation__title rotation__title--${side}` }, `🧤 Porta squadra ${side}`),
      onShuffle && h('button', { type: 'button', class: 'btn btn--sm btn--ghost', onClick: onShuffle }, '🎲 Mescola')),
    h('ol', { class: 'rotation__list' }, schedule.map((turn, i) =>
      h('li', { class: `rotation__item ${i === 0 ? 'is-first' : ''}` },
        h('span', { class: 'rotation__time' }, `${turn.from}'–${turn.to}'`),
        h('span', { class: 'rotation__name' }, byId.get(turn.id)?.name || 'Giocatore', i === 0 ? ' (inizia)' : ''),
        onMove && h('span', { class: 'rotation__actions' },
          h('button', { type: 'button', class: 'btn btn--sm btn--ghost', disabled: i === 0,
            'data-rot-player': turn.id, 'data-dir': 'up', 'aria-label': 'Sposta prima', onClick: () => onMove(i, -1) }, '↑'),
          h('button', { type: 'button', class: 'btn btn--sm btn--ghost', disabled: i === schedule.length - 1,
            'data-rot-player': turn.id, 'data-dir': 'down', 'aria-label': 'Sposta dopo', onClick: () => onMove(i, 1) }, '↓')),
      ))),
  );
}
