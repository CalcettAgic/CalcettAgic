import { h, svg } from '../lib/dom.js';

// Cristalli rossi ai lati e due contorni a scudo intorno alla carta dell'MVP: disegno originale, in SVG.
const SHARDS = [
  ['20,0 34,30 30,95 14,88 8,34', '#c4122f'],
  ['20,0 34,30 24,40', '#ff7a8c'],
  ['8,34 14,88 4,70 0,45', '#8c0d22'],
  ['34,30 40,62 36,106 30,95', '#e0314b'],
  ['14,88 30,95 24,120 10,112', '#a30f27'],
  ['0,45 8,34 12,60 4,70', '#d41f3b'],
];

const crystals = (side) => svg('svg', { class: `mvp-frame__crystals mvp-frame__crystals--${side}`, viewBox: '0 0 40 120', 'aria-hidden': 'true', focusable: 'false' },
  SHARDS.map(([points, fill]) => svg('polygon', { points, fill })));

// Sistema di coordinate: 110 x 110, la carta occupa il quadrato 5..105.
const outline = (grow) => svg('polygon', {
  points: [[55, 5 - grow], [95 + grow, 10 - grow / 2], [105 + grow, 17], [105 + grow, 93], [55, 105 + grow], [5 - grow, 93], [5 - grow, 17], [15 - grow, 10 - grow / 2]]
    .map(([x, y]) => `${x},${y}`).join(' '),
});

// La carta dell'MVP del momento (tecnica o campioncino) sta dentro questa cornice: un contenitore non ritagliato,
// perche' cristalli e contorni escono dalla forma a scudo della carta.
export function mvpFrame(card) {
  return h('div', { class: 'mvp-frame' },
    svg('svg', { class: 'mvp-frame__lines', viewBox: '0 0 110 110', preserveAspectRatio: 'none', 'aria-hidden': 'true', focusable: 'false' }, outline(2.5), outline(5)),
    crystals('left'), crystals('right'), card);
}
