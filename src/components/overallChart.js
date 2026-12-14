import { h, svg } from '../lib/dom.js';

const W = 320;
const H = 140;
const PAD = { top: 14, right: 14, bottom: 22, left: 30 };
const dateFormat = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short' });

// Grafico a linea dell'Overall nel tempo (SVG, nessuna libreria).
// points: [{ at, value }]. Con un solo punto mostra il valore attuale.
export function overallChart(points) {
  if (points.length === 0) return h('p', { class: 'muted' }, 'Ancora nessuna valutazione.');
  if (points.length === 1) {
    return h('p', { class: 'muted' }, `Overall attuale ${points[0].value}. Il grafico compare dopo la seconda variazione.`);
  }

  const values = points.map((p) => p.value);
  const min = Math.min(...values) - 2;
  const max = Math.max(...values) + 2;
  const x = (i) => PAD.left + (i * (W - PAD.left - PAD.right)) / (points.length - 1);
  const y = (v) => PAD.top + ((max - v) * (H - PAD.top - PAD.bottom)) / (max - min);
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');
  const last = points.at(-1);
  const delta = last.value - points[0].value;

  const chart = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img',
    'aria-label': `Andamento dell'Overall da ${points[0].value} a ${last.value}` },
  svg('line', { x1: PAD.left, x2: W - PAD.right, y1: y(max - 2), y2: y(max - 2), class: 'chart__grid' }),
  svg('line', { x1: PAD.left, x2: W - PAD.right, y1: y(min + 2), y2: y(min + 2), class: 'chart__grid' }),
  svg('text', { x: PAD.left - 4, y: y(max - 2) + 4, class: 'chart__label', 'text-anchor': 'end' }, String(max - 2)),
  svg('text', { x: PAD.left - 4, y: y(min + 2) + 4, class: 'chart__label', 'text-anchor': 'end' }, String(min + 2)),
  svg('path', { d: path, class: 'chart__line', fill: 'none' }),
  ...points.map((p, i) => svg('circle', { cx: x(i), cy: y(p.value), r: i === points.length - 1 ? 4.5 : 3, class: 'chart__dot' },
    svg('title', {}, `${dateFormat.format(new Date(p.at))}: ${p.value}`))),
  svg('text', { x: PAD.left, y: H - 6, class: 'chart__label' }, dateFormat.format(new Date(points[0].at))),
  svg('text', { x: W - PAD.right, y: H - 6, class: 'chart__label', 'text-anchor': 'end' }, dateFormat.format(new Date(last.at))));

  return h('div', { class: 'chart-wrap' },
    h('p', { class: 'chart__summary' },
      h('strong', {}, String(last.value)), ' Overall ',
      h('span', { class: delta > 0 ? 'chart__up' : delta < 0 ? 'chart__down' : 'muted' },
        delta > 0 ? `▲ +${delta}` : delta < 0 ? `▼ ${delta}` : '= invariato'),
      h('span', { class: 'muted small' }, ' da quando è stato valutato')),
    chart);
}
