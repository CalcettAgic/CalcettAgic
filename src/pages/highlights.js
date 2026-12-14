import { h } from '../lib/dom.js';
import {
  adminAddHighlight, adminDeleteHighlight, adminUpdateHighlight, listHighlights, listPastMatches, listPlayers,
} from '../lib/api.js';
import { HIGHLIGHT_KINDS, driveFileUrl, taggedPlayers } from '../lib/drive.js';
import { displayName, formatDateTime } from '../lib/labels.js';
import { highlightCard } from '../components/highlights.js';
import { errorBox, options } from '../components/ui.js';

const PAGE_SIZE = 24;

// La pagina si ridisegna dopo ogni azione: la modifica in corso vive fuori, così non si perde.
// Il form però si lega al clip con cui è stato creato (vedi adminForm), quindi un refresh in ritardo non cambia il bersaglio.
let editing = null;
let activeKind = '';

export async function highlightsPage({ supabase, profile, refresh }) {
  const isAdmin = profile.app_role === 'admin';
  const [players, matches] = await Promise.all([
    isAdmin ? listPlayers(supabase) : [],
    isAdmin ? listPastMatches(supabase) : [],
  ]);

  const message = errorBox();
  const grid = h('div', {});
  const more = h('button', { type: 'button', class: 'btn btn--ghost', hidden: true }, 'Mostra altri');
  let items = [];
  let loadId = 0;

  async function act(button, action) {
    button.disabled = true;
    message.show('');
    try {
      await action();
      editing = null;
      refresh();
    } catch (err) {
      message.show(err.message);
      button.disabled = false;
    }
  }

  const adminButton = (label, variant, onClick) => {
    const el = h('button', { type: 'button', class: `btn btn--sm ${variant}` }, label);
    el.addEventListener('click', () => onClick(el));
    return el;
  };

  const actionsFor = (item) => (isAdmin ? [
    adminButton('Modifica', 'btn--ghost', () => {
      editing = {
        id: item.id, kind: item.kind, title: item.title, url: driveFileUrl(item.drive_file_id) || '',
        matchId: item.match_id || '', playerIds: taggedPlayers(item).map((p) => p.id),
      };
      refresh();
    }),
    adminButton('Elimina', 'btn--danger', (el) => {
      if (window.confirm(`Eliminare "${item.title}"? Il video su Drive non viene toccato.`)) {
        act(el, () => adminDeleteHighlight(supabase, item.id));
      }
    }),
  ] : []);

  function draw(finished) {
    grid.replaceChildren(items.length
      ? h('div', { class: 'highlight-grid' }, items.map((item) => highlightCard(item, { actions: actionsFor(item) })))
      : h('p', { class: 'muted' }, activeKind ? 'Nessun highlight di questo tipo.' : 'Ancora nessun highlight.'));
    more.hidden = finished;
  }

  // Il filtro per tipo e la paginazione sono lato server: i clip più vecchi restano sempre raggiungibili.
  async function load({ append = false } = {}) {
    const id = ++loadId;
    more.disabled = true;
    try {
      const offset = append ? items.length : 0;
      const rows = await listHighlights(supabase, { kind: activeKind, limit: PAGE_SIZE, offset });
      if (id !== loadId) return;
      items = append ? [...items, ...rows] : rows;
      draw(rows.length < PAGE_SIZE);
    } catch (err) {
      if (id === loadId) message.show(err.message);
    } finally {
      more.disabled = false;
    }
  }
  more.addEventListener('click', () => load({ append: true }));

  const filters = h('div', { class: 'btn-row', role: 'group', 'aria-label': 'Filtra per tipo' },
    [['', 'Tutti'], ...Object.entries(HIGHLIGHT_KINDS)].map(([value, label]) => {
      const chip = h('button', { type: 'button', class: 'chip chip-button', 'aria-pressed': String(value === activeKind) }, label);
      chip.classList.toggle('is-active', value === activeKind);
      chip.addEventListener('click', () => {
        activeKind = value;
        filters.querySelectorAll('.chip-button').forEach((el) => {
          el.classList.toggle('is-active', el === chip);
          el.setAttribute('aria-pressed', String(el === chip));
        });
        load();
      });
      return chip;
    }));
  load();

  return h('section', { class: 'stack' },
    h('a', { class: 'muted small', href: '#/' }, '← Home'),
    h('h1', {}, '🎬 Highlights'),
    h('p', { class: 'muted small' }, 'Gol, giocate e parate dalle riprese del campo. I video sono su Google Drive: qui si guardano con un tocco.'),
    isAdmin && adminForm({ supabase, players, matches, act, refresh, message }),
    message,
    filters,
    grid,
    more,
  );
}

function adminForm({ supabase, players, matches, act, refresh, message }) {
  // Il bersaglio è fissato qui: se nel frattempo si preme "Modifica" su un altro clip, questo form non cambia destinazione.
  const target = editing;
  const draft = target || { kind: 'goal', title: '', url: '', matchId: '', playerIds: [] };

  const matchOptions = matches.map((m) => [m.id, formatDateTime(m.starts_at)]);
  // La partita collegata a un clip vecchio può non essere tra le ultime caricate: va comunque offerta, altrimenti si scollega salvando.
  if (draft.matchId && !matches.some((m) => m.id === draft.matchId)) matchOptions.unshift([draft.matchId, 'Partita collegata (meno recente)']);

  const kind = h('select', { 'aria-label': 'Tipo' }, options(Object.entries(HIGHLIGHT_KINDS), draft.kind));
  const title = h('input', {
    type: 'text', maxlength: 100, placeholder: 'Titolo (es. Gol da fuori area)', 'aria-label': 'Titolo', required: true, value: draft.title,
  });
  const url = h('input', {
    type: 'text', placeholder: 'Link del file su Google Drive (Condividi → Copia link)', 'aria-label': 'Link Drive', required: true, value: draft.url,
  });
  const match = h('select', { 'aria-label': 'Partita' }, options([['', 'Nessuna partita'], ...matchOptions], draft.matchId));
  const boxes = players.map((p) => {
    const box = h('input', { type: 'checkbox', value: p.id });
    box.checked = draft.playerIds.includes(p.id);
    return box;
  });
  const checks = players.map((p, i) => h('label', { class: 'check' }, boxes[i], h('span', {}, displayName(p))));
  const submit = h('button', { class: 'btn btn--primary', type: 'submit' }, target ? 'Salva modifica' : 'Aggiungi highlight');
  const cancel = target && h('button', { class: 'btn btn--ghost', type: 'button' }, 'Annulla modifica');
  cancel?.addEventListener('click', () => {
    editing = null;
    refresh();
  });

  return h('form', {
    class: 'card highlight-form',
    onSubmit: (event) => {
      event.preventDefault();
      const values = {
        kind: kind.value, title: title.value, url: url.value, matchId: match.value,
        playerIds: boxes.filter((box) => box.checked).map((box) => box.value),
      };
      act(submit, () => (target ? adminUpdateHighlight(supabase, target.id, values) : adminAddHighlight(supabase, values)));
    },
  },
  h('h2', {}, target ? 'Modifica highlight' : 'Aggiungi un highlight'),
  h('p', { class: 'muted small' },
    "Carica il clip su Drive, condividilo con i colleghi (solo persone dell'organizzazione) e incolla qui il link. Se il link ha una chiave di accesso (resourcekey) condividi anche direttamente con i colleghi."),
  h('div', { class: 'highlight-form__row' }, kind, title),
  url,
  match,
  h('p', { class: 'muted small' }, 'Chi compare nel clip:'),
  h('div', { class: 'checks' }, checks),
  h('div', { class: 'btn-row' }, submit, cancel));
}
