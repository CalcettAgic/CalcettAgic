import { h } from '../lib/dom.js';
import { initials, safeAvatarUrl } from '../lib/access.js';
import { championUrl } from '../lib/champion.js';
import { isCurrentMvp } from '../lib/currentMvp.js';
import { cachedFace, faceFrame, faceOf } from '../lib/faceCrop.js';

// Se il giocatore ha un campioncino, nel cerchio si vede il suo volto (ritaglio dell'immagine); altrimenti la foto Google o le iniziali.
// L'MVP del momento ha un anello dorato e una corona.
export function avatar(profile, size = 40) {
  const base = plainAvatar(profile, size);
  if (!isCurrentMvp(profile?.id)) return base;
  return h('span', { class: 'avatar-mvp', title: 'MVP dell\'ultima partita' },
    base, h('span', { class: 'avatar-mvp__crown', 'aria-hidden': 'true', style: `font-size:${Math.max(12, Math.round(size * 0.42))}px` }, '👑'));
}

function plainAvatar(profile, size) {
  const style = `width:${size}px;height:${size}px;font-size:${Math.round(size * 0.36)}px`;
  const champion = championUrl(profile?.champion_path);
  // Il volto si ottiene con un contenitore che ritaglia l'immagine ingrandita e spostata: funziona su ogni browser.
  if (champion) {
    const img = h('img', { src: champion, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' });
    const centre = (face) => {
      const f = faceFrame(face);
      img.style.cssText = `width:${f.width.toFixed(1)}%;left:${f.left.toFixed(1)}%;top:${f.top.toFixed(1)}%`;
    };
    // Il volto viene cercato nell'immagine (una volta sola) e messo al centro del cerchio; finché non c'è vale il ritaglio standard.
    const known = cachedFace(champion);
    if (known) centre(known);
    else faceOf(champion).then((face) => face && centre(face));
    return h('span', { class: 'avatar avatar--champion', style, role: 'img', 'aria-label': profile?.full_name || '' }, img);
  }
  const src = safeAvatarUrl(profile?.avatar_url);
  if (src) return h('img', { class: 'avatar', src, alt: '', style, referrerpolicy: 'no-referrer' });
  return h('span', { class: 'avatar avatar--fallback', style, 'aria-hidden': 'true' }, initials(profile?.full_name));
}
