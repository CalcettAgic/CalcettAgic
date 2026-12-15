import { h } from '../lib/dom.js';

const logo = () => `${import.meta.env?.BASE_URL ?? './'}favicon.png`;

// Marchio dell'app: il simbolo Agic e il nome con cui lo chiamano tutti, CalcettAgic.
export function brand() {
  return h('div', { class: 'brand' },
    h('span', { class: 'brand__logo' }, h('img', { src: logo(), alt: '' })),
    h('span', { class: 'brand__name' }, 'Calcett', h('span', {}, 'Agic')),
  );
}
