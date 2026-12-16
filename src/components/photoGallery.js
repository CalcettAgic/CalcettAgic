import { h } from '../lib/dom.js';
import { deleteMatchPhoto, addMatchPhoto, setPhotoCaption, signPhotoUrls } from '../lib/api.js';
import { checkPhotoFile, photoPaths, resizePhoto } from '../lib/photos.js';
import { errorBox } from './ui.js';

// Griglia di miniature; il tocco apre il visore a schermo intero (frecce, Esc per chiudere).
// Gli indirizzi dei file sono temporanei (bucket privato): si chiedono qui, a gruppi, dopo aver disegnato la griglia.
// Gli admin vedono anche "Didascalia" ed "Elimina" nel visore; onChange ricarica la pagina dopo una modifica.
export function photoGallery({ supabase, photos, limit = Infinity, isAdmin = false, onChange = () => {} }) {
  const thumbs = new Map();
  const shown = photos.slice(0, limit);
  const cells = shown.map((photo, index) => {
    const img = h('img', { class: 'photo-grid__img', alt: photo.caption || 'Foto della partita', loading: 'lazy', decoding: 'async' });
    thumbs.set(photo.id, img);
    const cell = h('button', { type: 'button', class: 'photo-grid__cell', 'aria-label': photo.caption ? `Apri la foto: ${photo.caption}` : `Apri la foto ${index + 1}` }, img);
    cell.addEventListener('click', () => open(index));
    return cell;
  });

  signPhotoUrls(supabase, shown.map((p) => photoPaths(p.match_id, p.id).thumb)).then((urls) => {
    for (const photo of shown) {
      const url = urls.get(photoPaths(photo.match_id, photo.id).thumb);
      if (url) thumbs.get(photo.id).src = url;
    }
  }).catch(() => {});

  function open(start) {
    let index = start;
    const dialog = h('dialog', { class: 'lightbox', 'aria-label': 'Foto' });
    const image = h('img', { class: 'lightbox__img', alt: '' });
    const caption = h('p', { class: 'lightbox__caption' });
    const counter = h('span', { class: 'muted small' });
    const error = errorBox();
    const prev = h('button', { type: 'button', class: 'btn btn--sm lightbox__nav', 'aria-label': 'Foto precedente' }, '‹');
    const next = h('button', { type: 'button', class: 'btn btn--sm lightbox__nav', 'aria-label': 'Foto successiva' }, '›');
    const close = h('button', { type: 'button', class: 'btn btn--sm' }, '✕ Chiudi');
    const tools = isAdmin ? [
      h('button', { type: 'button', class: 'btn btn--sm btn--ghost', onClick: editCaption }, '✏️ Didascalia'),
      h('button', { type: 'button', class: 'btn btn--sm btn--danger', onClick: remove }, '🗑️ Elimina'),
    ] : [];

    const dismiss = () => { dialog.close?.(); dialog.remove(); window.removeEventListener('hashchange', dismiss); document.removeEventListener('keydown', onKey); };
    function onKey(event) {
      if (event.key === 'ArrowLeft') go(-1);
      if (event.key === 'ArrowRight') go(1);
    }

    async function show() {
      const photo = photos[index];
      counter.textContent = `${index + 1} / ${photos.length}`;
      caption.textContent = photo.caption || '';
      image.removeAttribute('src');
      image.alt = photo.caption || 'Foto della partita';
      prev.disabled = index === 0;
      next.disabled = index === photos.length - 1;
      try {
        const full = photoPaths(photo.match_id, photo.id).full;
        const urls = await signPhotoUrls(supabase, [full]);
        if (photos[index] === photo && urls.get(full)) image.src = urls.get(full);
      } catch (err) {
        error.show(err.message);
      }
    }
    function go(delta) {
      const to = index + delta;
      if (to < 0 || to >= photos.length) return;
      index = to;
      error.show('');
      show();
    }
    async function editCaption() {
      const text = window.prompt('Didascalia (vuota per toglierla):', photos[index].caption || '');
      if (text == null) return;
      try {
        await setPhotoCaption(supabase, photos[index].id, text);
        dismiss();
        onChange();
      } catch (err) {
        error.show(err.message);
      }
    }
    async function remove() {
      if (!window.confirm('Eliminare questa foto? Non si può annullare.')) return;
      try {
        const warning = await deleteMatchPhoto(supabase, photos[index]);
        dismiss();
        if (warning) window.alert(warning);
        onChange();
      } catch (err) {
        error.show(err.message);
      }
    }

    prev.addEventListener('click', () => go(-1));
    next.addEventListener('click', () => go(1));
    close.addEventListener('click', dismiss);
    dialog.addEventListener('click', (event) => { if (event.target === dialog) dismiss(); });
    dialog.addEventListener('close', dismiss);
    window.addEventListener('hashchange', dismiss);
    document.addEventListener('keydown', onKey);
    dialog.append(
      h('div', { class: 'lightbox__bar' }, counter, h('span', { class: 'lightbox__tools' }, tools, close)),
      h('div', { class: 'lightbox__stage' }, prev, image, next),
      caption, error);
    document.body.append(dialog);
    if (dialog.showModal) dialog.showModal(); else dialog.setAttribute('open', '');
    show();
    return dialog;
  }

  return h('div', { class: 'photo-grid' }, cells);
}

// Solo admin: sceglie una o più foto, le riduce nel browser e le carica una dopo l'altra. onDone ricarica la pagina.
export function photoUploader({ supabase, matchId, onDone }) {
  const error = errorBox();
  const status = h('p', { class: 'muted small', role: 'status' });
  const input = h('input', { type: 'file', accept: 'image/*', multiple: true, 'aria-label': 'Foto da caricare' });
  const button = h('button', { type: 'button', class: 'btn btn--sm btn--primary' }, 'Carica le foto');

  button.addEventListener('click', async () => {
    error.show('');
    const files = [...(input.files || [])];
    if (!files.length) return error.show('Scegli una o più foto.');
    const problem = files.map(checkPhotoFile).find(Boolean);
    if (problem) return error.show(problem);
    button.disabled = true;
    input.disabled = true;
    const failures = [];
    let done = 0;
    for (const file of files) {
      status.textContent = `Carico ${done + 1} di ${files.length}…`;
      try {
        await addMatchPhoto(supabase, matchId, await resizePhoto(file));
        done += 1;
      } catch (err) {
        failures.push(`${file.name}: ${err.message}`);
      }
    }
    status.textContent = done ? `Caricate ${done} foto su ${files.length}.` : '';
    button.disabled = false;
    input.disabled = false;
    // Con la pagina che si ricarica l'errore andrebbe perso: se qualcuna non è passata lo si dice prima.
    if (failures.length && done) window.alert(`Non sono riuscito a caricare:\n${failures.join('\n')}`);
    else if (failures.length) error.show(failures.join(' · '));
    if (done) onDone();
  });

  return h('div', { class: 'photo-uploader stack' },
    h('p', { class: 'muted small' }, 'Scegli una o più foto dal telefono o dal computer: si riducono da sole prima dell\'invio (massimo 150 per partita).'),
    input, h('div', { class: 'btn-row' }, button), status, error);
}
