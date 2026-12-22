import { h, svg } from '../lib/dom.js';
import { ROLE_LABELS, ROLE_SHORT } from '../lib/labels.js';
import { hasAttributes, overall, overallTier, roleRating, tierLabel } from '../lib/ratings.js';

// Pannello "scheda tecnica" in stile videogioco di calcio: anello con l'Overall, radar delle doti, elenco dei valori e un mini-campo
// con i ruoli in cui il giocatore può giocare. Tutto disegnato qui (SVG e CSS), nessuna immagine di terzi.

// Sei doti sul radar, nell'ordine degli assi (in alto e in senso orario).
export const RADAR_AXES = [
  ['shooting', 'TIR'], ['passing', 'PAS'], ['defending', 'DIF'], ['physical', 'FIS'], ['pace', 'VEL'], ['dribbling', 'DRI'],
];

const LIST = [
  ['shooting', 'TIR'], ['dribbling', 'DRI'], ['passing', 'PAS'], ['pace', 'VEL'],
  ['physical', 'FIS'], ['defending', 'DIF'], ['stamina', 'RES'], ['vision', 'VIS'],
];

// Righe del campo dall'alto (attacco) al basso (porta).
export const PITCH_ROWS = ['FWD', 'MID', 'DEF', 'GK'];
const TIER_COLORS = { none: '#7f8da8', bronze: '#e0a370', silver: '#dfe6f1', gold: '#f7d774', rare: '#ffcf3d', elite: '#37d4ff', icon: '#ff8bd8' };

// Quanto bene il giocatore sta in un ruolo: 'main' (ruolo preferito), 'alt' (ruolo secondario), 'ok' (valutazione vicina al suo meglio),
// 'low' (altrimenti). Il portiere conta solo se è preferito o secondario: le sue doti da portiere sono un'altra cosa.
export function roleFit(player, attrs) {
  const preferred = player.preferred_role || 'MID';
  const secondary = new Set(player.secondary_roles || []);
  const ratings = Object.fromEntries(PITCH_ROWS.map((role) => [role, roleRating(attrs, role)]));
  const best = Math.max(...['FWD', 'MID', 'DEF'].map((role) => ratings[role]));
  return Object.fromEntries(PITCH_ROWS.map((role) => {
    const value = Math.round(ratings[role]);
    let level = 'low';
    if (role === preferred) level = 'main';
    else if (secondary.has(role)) level = 'alt';
    else if (role !== 'GK' && ratings[role] >= best - 6) level = 'ok';
    return [role, { value, level }];
  }));
}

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

// Mini-campo in verticale: attacco in alto, porta in basso. Ogni zona è colorata in base a quanto il giocatore ci sta bene (solo colori, niente numeri).
const LEVEL_TEXT = { main: 'ruolo preferito', alt: 'ruolo secondario', ok: 'ci sta bene', low: 'meno adatto' };

function pitch(fit) {
  const legend = [['main', 'Ruolo preferito'], ['alt', 'Ruolo secondario'], ['ok', 'Ci sta bene'], ['low', 'Meno adatto']];
  return h('div', { class: 'pes__pitch-wrap' },
    h('div', { class: 'pes__pitch', role: 'img', 'aria-label': `Ruoli: ${PITCH_ROWS.map((role) => `${ROLE_LABELS[role]} ${LEVEL_TEXT[fit[role].level]}`).join(', ')}` },
      PITCH_ROWS.map((role) => h('div', { class: `pes__row pes__row--${role === 'GK' ? 'gk' : 'field'}` },
        (role === 'GK' ? [1] : [0, 1, 2]).map(() => h('span', { class: `pes__zone pes__zone--${fit[role].level}`, title: `${ROLE_LABELS[role]}: ${LEVEL_TEXT[fit[role].level]}` },
          ROLE_SHORT[role]))))),
    h('ul', { class: 'pes__legend' }, legend.map(([level, text]) => h('li', {}, h('span', { class: `pes__dot pes__dot--${level}` }), text))));
}

// player: profilo (preferred_role, secondary_roles); attrs: le sue caratteristiche. Restituisce null se non sono ancora state impostate.
export function pesPanel({ player, attrs }) {
  if (!hasAttributes(attrs)) return null;
  const value = overall(attrs, player.preferred_role);
  const tier = overallTier(value);
  const fit = roleFit(player, attrs);
  return h('div', { class: 'pes' },
    h('div', { class: 'pes__ovr' },
      ring(value, tier),
      h('span', { class: 'pes__role' }, ROLE_SHORT[player.preferred_role || 'MID']),
      h('span', { class: 'pes__tier' }, tierLabel(value))),
    radar(attrs),
    h('ul', { class: 'pes__stats' }, LIST.map(([key, label]) => stat(key, label, attrs))),
    pitch(fit));
}
