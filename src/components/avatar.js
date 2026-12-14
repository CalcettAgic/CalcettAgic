import { h } from '../lib/dom.js';
import { initials, safeAvatarUrl } from '../lib/access.js';

export function avatar(profile, size = 40) {
  const src = safeAvatarUrl(profile?.avatar_url);
  const style = `width:${size}px;height:${size}px;font-size:${Math.round(size * 0.36)}px`;
  if (src) return h('img', { class: 'avatar', src, alt: '', style, referrerpolicy: 'no-referrer' });
  return h('span', { class: 'avatar avatar--fallback', style, 'aria-hidden': 'true' }, initials(profile?.full_name));
}
