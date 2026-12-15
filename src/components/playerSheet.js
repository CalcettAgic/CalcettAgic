import { h } from '../lib/dom.js';
import { playerPage } from '../pages/players.js';

// Scheda del giocatore in una finestra sopra la pagina in cui ti trovi (ad esempio la partita): stesse statistiche e attributi della pagina del giocatore.
export function openPlayerSheet({ supabase, profile, playerId }) {
  const dialog = h('dialog', { class: 'sheet', 'aria-label': 'Scheda del giocatore' });
  const body = h('div', { class: 'sheet__body' }, h('p', { class: 'muted' }, 'Carico la scheda…'));
  const close = h('button', { type: 'button', class: 'btn btn--sm' }, '✕ Chiudi');
  const dismiss = () => { dialog.close?.(); dialog.remove(); window.removeEventListener('hashchange', dismiss); };
  close.addEventListener('click', dismiss);
  // Il tocco sullo sfondo e il tasto Esc chiudono; un link dentro la scheda cambia pagina e chiude la finestra.
  dialog.addEventListener('click', (event) => { if (event.target === dialog) dismiss(); });
  dialog.addEventListener('close', dismiss);
  window.addEventListener('hashchange', dismiss);
  dialog.append(
    h('div', { class: 'sheet__bar' }, h('a', { class: 'small', href: `#/players/${playerId}` }, 'Apri la pagina completa →'), close),
    body);
  document.body.append(dialog);
  if (dialog.showModal) dialog.showModal(); else dialog.setAttribute('open', '');

  playerPage({ supabase, profile, params: { id: playerId }, embedded: true })
    .then((page) => body.replaceChildren(page))
    .catch((err) => body.replaceChildren(h('p', { class: 'alert' }, err.message)));
  return dialog;
}
