import { h, svg } from '../lib/dom.js';
import { ROLE_SHORT } from '../lib/labels.js';
import { hasAttributes, overall, overallTier, tierLabel } from '../lib/ratings.js';

// Doti del giocatore in stile videogioco di calcio: anello con l'Overall, radar delle doti ed elenco dei valori con barre.
// Tutto disegnato qui (SVG e CSS), nessuna immagine di terzi.

// Sei doti sul radar, nell'ordine degli assi (in alto e in senso orario).
export const RADAR_AXES = [
  ['shooting', 'TIR'], ['passing', 'PAS'], ['defending', 'DIF'], ['physical', 'FIS'], ['pace', 'VEL'], ['dribbling', 'DRI'],
];

const LIST = [
  ['shooting', 'TIR'], ['dribbling', 'DRI'], ['passing', 'PAS'], ['pace', 'VEL'],
  ['physical', 'FIS'], ['defending', 'DIF'], ['stamina', 'RES'], ['vision', 'VIS'],
];

const TIER_COLORS = { none: '#7f8da8', bronze: '#e0a370', silver: '#dfe6f1', gold: '#f7d774', rare: '#ffcf3d', elite: '#37d4ff', icon: '#ff8bd8' };

// Punti del poligono del radar: valore 0-99 sull'asse i, con centro (cx, cy) e raggio r.
export function radarPoints(values, cx, cy, r) {
  return values.map((value, i) => {
    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / values.length;
    const radius = (Math.max(0, Math.min(99, Number(value) || 0)) / 99) * r;
    return [cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius];
  });
}

const pointsAttr = (points) => points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');

function ring(value, tier) {
  const radius = 46;
  const length = 2 * Math.PI * radius;
  const fill = Math.max(0, Math.min(99, value)) / 99;
  return svg('svg', { class: 'pes__ring', viewBox: '0 0 120 120', role: 'img', 'aria-label': `Overall ${value}` },
    svg('circle', { cx: 60, cy: 60, r: radius, fill: 'none', stroke: 'rgba(255,255,255,0.12)', 'stroke-width': 9 }),
    svg('circle', {
      cx: 60, cy: 60, r: radius, fill: 'none', stroke: TIER_COLORS[tier], 'stroke-width': 9, 'stroke-linecap': 'round',
      'stroke-dasharray': `${(length * fill).toFixed(1)} ${length.toFixed(1)}`, transform: 'rotate(-90 60 60)',
    }),
    svg('text', { x: 60, y: 76, 'text-anchor': 'middle', class: 'pes__ring-value', fill: '#fff' }, String(value)));
}

function radar(attrs) {
  const size = 150;
  const c = size / 2;
  const r = 52;
  const values = RADAR_AXES.map(([key]) => Number(attrs[key]));
  const grid = [0.33, 0.66, 1].map((k) => svg('polygon', {
    points: pointsAttr(radarPoints(RADAR_AXES.map(() => 99 * k), c, c, r)), fill: 'none', stroke: 'rgba(255,255,255,0.16)', 'stroke-width': 1,
  }));
  const spokes = radarPoints(RADAR_AXES.map(() => 99), c, c, r).map(([x, y]) => svg('line', { x1: c, y1: c, x2: x, y2: y, stroke: 'rgba(255,255,255,0.12)', 'stroke-width': 1 }));
  const labels = radarPoints(RADAR_AXES.map(() => 99), c, c, r + 13).map(([x, y], i) => svg('text', {
    x, y: y + 3.5, 'text-anchor': 'middle', class: 'pes__axis', fill: '#b9c6df',
  }, RADAR_AXES[i][1]));
  return svg('svg', { class: 'pes__radar', viewBox: `0 0 ${size} ${size}`, role: 'img', 'aria-label': 'Radar delle doti' },
    svg('circle', { cx: c, cy: c, r: r + 4, fill: 'rgba(255,255,255,0.04)' }),
    grid, spokes,
    svg('polygon', { points: pointsAttr(radarPoints(values, c, c, r)), fill: 'rgba(36,220,131,0.28)', stroke: '#b8f23a', 'stroke-width': 2, 'stroke-linejoin': 'round' }),
    labels);
}

function stat(key, label, attrs) {
  const value = Math.round(Number(attrs[key]));
  return h('li', { class: 'pes__stat' },
    h('span', { class: 'pes__stat-label' }, label),
    h('span', { class: 'pes__stat-bar' }, h('span', { style: `width:${Math.max(0, Math.min(99, value))}%` })),
    h('strong', { class: 'pes__stat-value' }, String(value)));
}

// player: profilo (preferred_role); attrs: le sue caratteristiche. Restituisce null se non sono ancora state impostate.
export function pesPanel({ player, attrs }) {
  if (!hasAttributes(attrs)) return null;
  const value = overall(attrs, player.preferred_role);
  const tier = overallTier(value);
  return h('div', { class: 'pes' },
    h('div', { class: 'pes__ovr' },
      ring(value, tier),
      h('span', { class: 'pes__role' }, ROLE_SHORT[player.preferred_role || 'MID']),
      h('span', { class: 'pes__tier' }, tierLabel(value))),
    radar(attrs),
    h('ul', { class: 'pes__stats' }, LIST.map(([key, label]) => stat(key, label, attrs))));
}
