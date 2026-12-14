import { h } from '../lib/dom.js';
import { HIGHLIGHT_KINDS, driveEmbedUrl, driveFileUrl, taggedPlayers } from '../lib/drive.js';
import { displayName } from '../lib/labels.js';

// Scheda di un highlight. Il video si carica solo al click, così la pagina resta leggera anche con tanti clip.
// actions: elementi facoltativi (es. Modifica / Elimina per gli admin).
export function highlightCard(highlight, { actions = [], showPlayers = true } = {}) {
  const embed = driveEmbedUrl(highlight.drive_file_id);
  const open = driveFileUrl(highlight.drive_file_id);
  const media = h('div', { class: 'highlight__media' });

  const play = h('button', { type: 'button', class: 'highlight__play', 'aria-label': `Guarda: ${highlight.title}` },
    h('span', { 'aria-hidden': 'true' }, '▶'));
  play.addEventListener('click', () => {
    const frame = h('iframe', {
      src: embed, title: highlight.title, allow: 'autoplay; fullscreen',
      sandbox: 'allow-scripts allow-same-origin allow-presentation', referrerpolicy: 'no-referrer', tabindex: '0',
    });
    media.replaceChildren(frame);
    frame.focus();
  });
  media.append(embed ? play : h('span', { class: 'muted small' }, 'Video non disponibile'));

  const players = taggedPlayers(highlight);
  return h('article', { class: 'highlight' },
    media,
    h('div', { class: 'highlight__info' },
      h('span', { class: `chip highlight__kind highlight__kind--${highlight.kind}` }, HIGHLIGHT_KINDS[highlight.kind] || highlight.kind),
      h('strong', { class: 'highlight__title' }, highlight.title),
      showPlayers && players.length > 0 && h('p', { class: 'muted small' },
        players.flatMap((p, i) => [i > 0 && ', ', h('a', { href: `#/players/${p.id}` }, displayName(p))])),
      h('div', { class: 'highlight__links' },
        open && h('a', { class: 'small', href: open, target: '_blank', rel: 'noopener noreferrer' }, 'Apri su Drive'),
        actions)));
}

export function highlightGrid(highlights, options) {
  return h('div', { class: 'highlight-grid' }, highlights.map((item) => highlightCard(item, options)));
}
