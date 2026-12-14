import { h } from '../lib/dom.js';
import { qualityLabel } from '../lib/stats.js';

// Indicatore 1-100 della qualità complessiva della partita.
export function qualityMeter(value) {
  if (value == null) return null;
  const tone = value >= 70 ? 'high' : value >= 50 ? 'mid' : 'low';
  return h('div', { class: `quality quality--${tone}`, role: 'meter', 'aria-valuemin': '1', 'aria-valuemax': '100',
    'aria-valuenow': String(value), 'aria-label': 'Match Quality' },
  h('div', { class: 'quality__head' },
    h('span', { class: 'quality__title' }, 'Match Quality'),
    h('span', { class: 'quality__value' }, String(value)),
    h('span', { class: 'quality__label' }, qualityLabel(value))),
  h('div', { class: 'quality__bar' }, h('span', { class: 'quality__fill', style: `width:${value}%` })),
  h('p', { class: 'muted small' }, 'Da equilibrio del risultato, gol, voti, fair play e (se ci sono almeno 3 risposte) intensità e divertimento.'));
}
