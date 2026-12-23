import { h } from '../lib/dom.js';

// Rende richiudibile una scheda con un titolo h2: il titolo diventa l'intestazione e il resto si apre al tocco.
export function fold(card, { open = false } = {}) {
  if (!card) return card;
  const title = [...card.children].find((child) => child.tagName === 'H2');
  if (!title) return card;
  const details = h('details', { class: `${card.className} fold`, open });
  details.append(h('summary', { class: 'fold__summary' }, title), ...[...card.children].filter((child) => child !== title));
  return details;
}
