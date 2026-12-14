import { h } from '../lib/dom.js';
import { initials, safeAvatarUrl } from '../lib/access.js';
import { championUrl } from '../lib/champion.js';

// Se il giocatore ha un campioncino, nel cerchio si vede il suo volto (ritaglio dell'immagine); altrimenti la foto Google o le iniziali.
export function avatar(profile, size = 40) {
  const style = `width:${size}px;height:${size}px;font-size:${Math.round(size * 0.36)}px`;
  const champion = championUrl(profile?.champion_path);
  // Il volto si ottiene con un contenitore che ritaglia l'immagine ingrandita e spostata: funziona su ogni browser.
  if (champion) {
    return h('span', { class: 'avatar avatar--champion', style, role: 'img', 'aria-label': profile?.full_name || '' },
      h('img', { src: champion, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }));
  }
  const src = safeAvatarUrl(profile?.avatar_url);
  if (src) return h('img', { class: 'avatar', src, alt: '', style, referrerpolicy: 'no-referrer' });
  return h('span', { class: 'avatar avatar--fallback', style, 'aria-hidden': 'true' }, initials(profile?.full_name));
}
