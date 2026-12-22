import { h } from '../lib/dom.js';

// Fascia di chi è infortunato: un cerotto in un tondo bianco con il bordo rosso, in alto a destra della carta.
export const injuryBadge = () => h('span', { class: 'injury-badge', title: 'Infortunato', role: 'img', 'aria-label': 'Infortunato' }, '🩹');
