import { h } from '../lib/dom.js';
import { HIGHLIGHT_KINDS, driveEmbedUrl, driveFileUrl, taggedPlayers } from '../lib/drive.js';
import { displayName } from '../lib/labels.js';
import { avatar } from './avatar.js';
import { reactionBar } from './reactions.js';

// Visore del clip: il video grande sopra la pagina, con Precedente / Successivo sulla lista che si sta guardando.
export function openHighlightViewer({ items, index = 0, supabase, userId }) {
  let current = Math.min(Math.max(index, 0), items.length - 1);
  const dialog = h('dialog', { class: 'viewer', 'aria-label': 'Guarda il clip' });
  const stage = h('div', { class: 'viewer__stage' });
  const info = h('div', { class: 'viewer__info' });
  const counter = h('span', { class: 'muted small', 'aria-live': 'polite' });
  const prev = h('button', { type: 'button', class: 'btn btn--sm' }, '← Precedente');
  const next = h('button', { type: 'button', class: 'btn btn--sm' }, 'Successivo →');
  const close = h('button', { type: 'button', class: 'btn btn--sm btn--ghost' }, '✕ Chiudi');

  function show() {
    const item = items[current];
    const embed = driveEmbedUrl(item.drive_file_id);
    const open = driveFileUrl(item.drive_file_id);
    // Ogni clip ha il suo riquadro: sostituendolo si ferma quello precedente.
    stage.replaceChildren(embed
      ? h('iframe', {
        src: embed, title: item.title, allow: 'autoplay; fullscreen',
        sandbox: 'allow-scripts allow-same-origin allow-presentation', referrerpolicy: 'no-referrer',
      })
      : h('p', { class: 'muted' }, 'Video non disponibile'));
    const players = taggedPlayers(item);
    info.replaceChildren(
      h('div', { class: 'viewer__head' },
        h('span', { class: `chip highlight__kind highlight__kind--${item.kind}` }, HIGHLIGHT_KINDS[item.kind] || item.kind),
        h('h2', {}, item.title)),
      players.length > 0 && h('div', { class: 'viewer__players' }, players.map((p) =>
        h('a', { class: 'viewer__player', href: `#/players/${p.id}` }, avatar(p, 28), h('span', {}, displayName(p))))),
      h('div', { class: 'viewer__actions' },
        reactionBar(item, { supabase, userId }),
        item.match_id && h('a', { class: 'small', href: `#/matches/${item.match_id}` }, 'Vai alla partita'),
        open && h('a', { class: 'small', href: open, target: '_blank', rel: 'noopener noreferrer' }, 'Apri su Drive')));
    counter.textContent = `${current + 1} / ${items.length}`;
    prev.disabled = current === 0;
    next.disabled = current === items.length - 1;
  }

  const go = (delta) => {
    const target = current + delta;
    if (target < 0 || target >= items.length) return;
    current = target;
    show();
  };
  const dismiss = () => { dialog.close?.(); dialog.remove(); window.removeEventListener('hashchange', dismiss); };
  prev.addEventListener('click', () => go(-1));
  next.addEventListener('click', () => go(1));
  close.addEventListener('click', dismiss);
  dialog.addEventListener('click', (event) => { if (event.target === dialog) dismiss(); });
  dialog.addEventListener('close', dismiss);
  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowLeft') go(-1);
    if (event.key === 'ArrowRight') go(1);
  });
  window.addEventListener('hashchange', dismiss);

  dialog.append(
    h('div', { class: 'viewer__bar' }, counter, close),
    stage, info,
    h('div', { class: 'viewer__nav' }, prev, next));
  show();
  document.body.append(dialog);
  if (dialog.showModal) dialog.showModal(); else dialog.setAttribute('open', '');
  return dialog;
}
