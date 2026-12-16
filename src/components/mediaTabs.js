import { h } from '../lib/dom.js';

// Linguette in cima a Highlights e Foto: stessa voce del menu, due pagine.
export function mediaTabs(current) {
  const tab = (name, href, label) => h('a', {
    href, class: `media-tab ${current === name ? 'is-active' : ''}`, 'aria-current': current === name ? 'page' : null,
  }, label);
  return h('nav', { class: 'media-tabs', 'aria-label': 'Video e foto' },
    tab('video', '#/highlights', '🎬 Video'), tab('photos', '#/photos', '📸 Foto'));
}
