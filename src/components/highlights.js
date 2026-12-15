import { h } from '../lib/dom.js';
import { HIGHLIGHT_KINDS, driveEmbedUrl, driveFileUrl, driveThumbUrl, taggedPlayers } from '../lib/drive.js';
import { displayName } from '../lib/labels.js';
import { openHighlightViewer } from './highlightViewer.js';
import { reactionBar } from './reactions.js';

// Scheda di un clip: miniatura con tasto Play; il video si guarda grande nel visore. La miniatura la genera Drive:
// se non si vede (file non condiviso) resta lo sfondo scuro con il Play.
// actions: elementi facoltativi (es. Modifica / Elimina per gli admin). featured: la scheda grande in cima alla pagina.
export function highlightCard(highlight, { actions = [], showPlayers = true, onOpen, supabase, userId, featured = false } = {}) {
  const open = driveFileUrl(highlight.drive_file_id);
  const thumb = driveThumbUrl(highlight.drive_file_id, featured ? 1280 : 640);

  const media = driveEmbedUrl(highlight.drive_file_id)
    ? h('button', { type: 'button', class: 'highlight__media', 'aria-label': `Guarda: ${highlight.title}` },
      thumb && h('img', { class: 'highlight__thumb', src: thumb, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer', onError: (e) => e.target.remove() }),
      h('span', { class: 'highlight__play', 'aria-hidden': 'true' }, '▶'))
    : h('div', { class: 'highlight__media' }, h('span', { class: 'muted small' }, 'Video non disponibile'));
  if (onOpen) media.addEventListener('click', () => onOpen(highlight));

  const players = taggedPlayers(highlight);
  return h('article', { class: `highlight ${featured ? 'highlight--featured' : ''}` },
    media,
    h('div', { class: 'highlight__info' },
      h('span', { class: `chip highlight__kind highlight__kind--${highlight.kind}` }, HIGHLIGHT_KINDS[highlight.kind] || highlight.kind),
      h(featured ? 'h2' : 'strong', { class: 'highlight__title' }, highlight.title),
      showPlayers && players.length > 0 && h('p', { class: 'muted small' },
        players.flatMap((p, i) => [i > 0 && ', ', h('a', { href: `#/players/${p.id}` }, displayName(p))])),
      supabase && userId && reactionBar(highlight, { supabase, userId }),
      h('div', { class: 'highlight__links' },
        open && h('a', { class: 'small', href: open, target: '_blank', rel: 'noopener noreferrer' }, 'Apri su Drive'),
        actions)));
}

// Griglia di clip: il tocco apre il visore su tutta la lista, così Avanti e Indietro scorrono i clip che si vedono.
export function highlightGrid(highlights, { supabase, userId, ...options } = {}) {
  const open = (item) => openHighlightViewer({ items: highlights, index: highlights.indexOf(item), supabase, userId });
  return h('div', { class: 'highlight-grid' },
    highlights.map((item) => highlightCard(item, { ...options, supabase, userId, onOpen: open })));
}
