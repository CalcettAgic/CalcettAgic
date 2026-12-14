import { h } from '../lib/dom.js';
import logoUrl from '../assets/brand/logo-white.png';

export function brand() {
  return h('div', { class: 'brand' },
    h('span', { class: 'brand__logo' }, h('img', { src: logoUrl, alt: 'Agic' })),
    h('span', { class: 'brand__name' }, 'FOOTBALL CLUB'),
  );
}
