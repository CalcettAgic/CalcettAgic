import { h } from '../lib/dom.js';
import { initials } from '../lib/access.js';
import { championUrl, themeOf } from '../lib/champion.js';

// Mini carta con il busto del campioncino sullo sfondo scelto dal giocatore; senza campioncino, le iniziali.
// Usata sul campo e nella scelta dell'MVP. `overlay` sono elementi sovrapposti alla carta (nome, badge).
export function miniCard(player, ...overlay) {
  const src = championUrl(player.champion_path);
  const art = src
    ? [h('span', { class: 'champion__bg', 'aria-hidden': 'true' }),
      h('img', { class: 'mini__figure', src, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' })]
    : [h('span', { class: 'mini__initials', 'aria-hidden': 'true' }, initials(player.name))];
  return h('span', { class: `mini ${src ? `champion--${themeOf(player)}` : 'mini--plain'}` }, art, overlay);
}
