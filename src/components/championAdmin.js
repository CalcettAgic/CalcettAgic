import { h } from '../lib/dom.js';
import { championTarget, replaceChampion, removeChampion } from '../lib/api.js';
import { CHAMPION_THEMES, checkSourceFile, championUrl, themeOf } from '../lib/champion.js';
import { resizeChampion } from '../lib/image.js';
import { errorBox } from './ui.js';

// Scelta del tema dello sfondo: la fa il giocatore per sé, l'admin per chiunque (kind 'roster': per un collega non ancora entrato).
// Si aggiorna sul posto (senza ricaricare la pagina) così non si perdono le modifiche non salvate negli altri campi.
export function themePicker({ supabase, player, kind = 'profile' }) {
  const error = errorBox();
  let current = themeOf(player);
  const mark = () => buttons.forEach((b) => {
    const on = b.dataset.theme === current;
    b.classList.toggle('is-active', on);
    b.setAttribute('aria-pressed', String(on));
  });
  const buttons = Object.entries(CHAMPION_THEMES).map(([value, label]) => {
    const button = h('button', { type: 'button', class: `theme-chip theme-chip--${value}`, 'data-theme': value }, label);
    button.addEventListener('click', async () => {
      if (value === current) return;
      error.show('');
      buttons.forEach((b) => { b.disabled = true; });
      try {
        await championTarget(kind).setTheme(supabase, player.id, value);
        current = value;
        mark();
      } catch (err) {
        error.show(err.message);
      } finally {
        buttons.forEach((b) => { b.disabled = false; });
      }
    });
    return button;
  });
  mark();
  return h('div', { class: 'theme-picker' },
    h('p', { class: 'muted small' }, 'Sfondo della carta:'),
    h('div', { class: 'btn-row' }, buttons),
    error);
}

// Solo admin: carica, sostituisce o toglie il campioncino di un giocatore (o di un collega in elenco, kind 'roster').
// Il PNG viene ridotto nel browser prima dell'invio.
// Dopo ogni operazione il pannello si ricostruisce da solo con il nuovo stato; il resto della pagina non si tocca.
export function championUploader({ supabase, player, notice = '', kind = 'profile' }) {
  const error = errorBox();
  const status = h('p', { class: 'muted small', role: 'status' }, notice);
  const input = h('input', { type: 'file', accept: 'image/png', 'aria-label': 'File PNG del campioncino' });
  const upload = h('button', { type: 'button', class: 'btn btn--primary' }, player.champion_path ? 'Sostituisci' : 'Carica');
  const remove = player.champion_path ? h('button', { type: 'button', class: 'btn btn--danger' }, 'Rimuovi') : null;
  const current = championUrl(player.champion_path);

  const busy = (on, text = '') => {
    upload.disabled = on;
    if (remove) remove.disabled = on;
    status.textContent = text;
  };
  const rebuild = (champion_path, message) => card.replaceWith(championUploader({
    supabase, player: { ...player, champion_path }, notice: message || 'Fatto.', kind,
  }));

  upload.addEventListener('click', async () => {
    error.show('');
    const file = input.files?.[0];
    const problem = checkSourceFile(file);
    if (problem) return error.show(problem);
    busy(true, 'Preparo l\'immagine…');
    try {
      const blob = await resizeChampion(file);
      status.textContent = 'Carico…';
      const { path, warning } = await replaceChampion(supabase, player.id, blob, kind);
      rebuild(path, warning);
    } catch (err) {
      error.show(err.message);
      busy(false);
    }
  });

  remove?.addEventListener('click', async () => {
    if (!window.confirm('Togliere il campioncino di questo giocatore?')) return;
    error.show('');
    busy(true);
    try {
      const { warning } = await removeChampion(supabase, player.id, kind);
      rebuild(null, warning);
    } catch (err) {
      error.show(err.message);
      busy(false);
    }
  });

  const card = h('div', { class: 'card champion-admin' },
    h('h2', {}, 'Campioncino'),
    h('p', { class: 'muted small' },
      'PNG con sfondo trasparente, senza testo né loghi. Viene ridotto automaticamente (massimo 2 MB).'),
    current && h('img', { class: 'champion-admin__preview', src: current, alt: 'Campioncino attuale', loading: 'lazy' }),
    input,
    h('div', { class: 'btn-row' }, upload, remove),
    status,
    error,
    player.champion_path && themePicker({ supabase, player, kind }));
  return card;
}
