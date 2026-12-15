import { svg } from '../lib/dom.js';

// Icone di navigazione: una sola famiglia, tratto 2, colore del testo.
const SHAPES = {
  home: [['path', { d: 'M3 11l9-8 9 8' }], ['path', { d: 'M5 10v10h14V10' }], ['path', { d: 'M10 20v-6h4v6' }]],
  matches: [['rect', { x: 3, y: 5, width: 18, height: 16, rx: 2 }], ['path', { d: 'M3 10h18' }], ['path', { d: 'M8 3v4' }], ['path', { d: 'M16 3v4' }]],
  leaderboards: [['path', { d: 'M8 4h8v5a4 4 0 0 1-8 0V4z' }], ['path', { d: 'M8 6H4v1a4 4 0 0 0 4 4' }], ['path', { d: 'M16 6h4v1a4 4 0 0 1-4 4' }],
    ['path', { d: 'M12 13v4' }], ['path', { d: 'M10 17h4' }], ['path', { d: 'M8 21h8' }]],
  players: [['circle', { cx: 9, cy: 8, r: 3 }], ['path', { d: 'M3 20v-1a5 5 0 0 1 5-5h2a5 5 0 0 1 5 5v1' }],
    ['circle', { cx: 17, cy: 9, r: 2.5 }], ['path', { d: 'M17 14.5a4 4 0 0 1 4 4V20' }]],
  profile: [['circle', { cx: 12, cy: 8, r: 4 }], ['path', { d: 'M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1' }]],
  highlights: [['rect', { x: 3, y: 5, width: 18, height: 14, rx: 3 }], ['path', { d: 'M10 9l5 3-5 3z' }]],
  admin: [['path', { d: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z' }], ['path', { d: 'M9 12l2 2 4-4' }]],
};

export function icon(name) {
  return svg('svg', {
    class: 'icon', viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2,
    'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false',
  }, (SHAPES[name] || []).map(([tag, attrs]) => svg(tag, attrs)));
}
