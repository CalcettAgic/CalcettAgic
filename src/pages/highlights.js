import { h } from '../lib/dom.js';
import {
  adminAddHighlight, adminDeleteHighlight, adminUpdateHighlight, listHighlights, listPastMatches, listPlayers,
} from '../lib/api.js';
import { HIGHLIGHT_KINDS, driveFileUrl, taggedPlayers } from '../lib/drive.js';
import { displayName, formatDateTime } from '../lib/labels.js';
import { avatar } from '../components/avatar.js';
import { highlightCard } from '../components/highlights.js';
import { mediaTabs } from '../components/mediaTabs.js';
import { openHighlightViewer } from '../components/highlightViewer.js';
import { errorBox, options } from '../components/ui.js';

const PAGE_SIZE = 24;

// La pagina si ridisegna dopo ogni azione: la modifica in corso e i filtri vivono fuori, così non si perdono.
// Il form però si lega al clip con cui è stato creato (vedi adminForm), quindi un refresh in ritardo non cambia il bersaglio.
let editing = null;
const filter = { kind: '', player: '', match: '' };

export async function highlightsPage({ supabase, profile, refresh }) {
  const isAdmin = profile.app_role === 'admin';
  const [players, matches] = await Promise.all([
    listPlayers(supabase).catch(() => []),
    listPastMatches(supabase).catch(() => []),
  ]);

  const message = errorBox();
  // Dalla scheda di un giocatore si arriva con "?player=<id>": quel giocatore è già spuntato nel form (solo se esiste e non si sta modificando).
  const requested = new URLSearchParams((window.location.hash.split('?')[1] || '')).get('player');
  const preselect = !editing && players.some((p) => p.id === requested) ? requested : null;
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
      // Salvato: la preselezione del giocatore ha fatto il suo lavoro, il form riparte vuoto.
      if (window.location.hash.includes('?')) window.history.replaceState(null, '', window.location.hash.split('?')[0]);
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

  const open = (item) => openHighlightViewer({ items, index: items.indexOf(item), supabase, userId: profile.id });
  const card = (item, extra = {}) => highlightCard(item, { actions: actionsFor(item), onOpen: open, supabase, userId: profile.id, ...extra });
  const filtered = () => Boolean(filter.kind || filter.player || filter.match);

  function draw(finished) {
    if (!items.length) {
      grid.replaceChildren(h('p', { class: 'muted' }, filtered() ? 'Nessun highlight con questi filtri.' : 'Ancora nessun highlight.'));
    } else {
      // Senza filtri il clip più recente sta in evidenza in cima, gli altri sotto.
      const [first, ...rest] = items;
      const lead = !filtered();
      const shown = lead ? rest : items;
      grid.replaceChildren(...[
        lead && h('div', { class: 'highlight-lead' }, h('p', { class: 'eyebrow' }, 'Ultimo clip'), card(first, { featured: true })),
        shown.length > 0 && h('div', { class: 'highlight-grid' }, shown.map((item) => card(item))),
      ].filter(Boolean));
    }
    more.hidden = finished;
  }

  // I filtri e la paginazione sono lato server: i clip più vecchi restano sempre raggiungibili.
  async function load({ append = false } = {}) {
    const id = ++loadId;
    more.disabled = true;
    try {
      const offset = append ? items.length : 0;
      const rows = await listHighlights(supabase, {
        kind: filter.kind, playerId: filter.player, matchId: filter.match, limit: PAGE_SIZE, offset,
      });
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

  const chips = h('div', { class: 'btn-row', role: 'group', 'aria-label': 'Filtra per tipo' },
    [['', 'Tutti'], ...Object.entries(HIGHLIGHT_KINDS)].map(([value, label]) => {
      const chip = h('button', { type: 'button', class: 'chip chip-button', 'aria-pressed': String(value === filter.kind) }, label);
      chip.classList.toggle('is-active', value === filter.kind);
      chip.addEventListener('click', () => {
        filter.kind = value;
        chips.querySelectorAll('.chip-button').forEach((el) => {
          el.classList.toggle('is-active', el === chip);
          el.setAttribute('aria-pressed', String(el === chip));
        });
        load();
      });
      return chip;
    }));
  const playerSelect = h('select', { 'aria-label': 'Filtra per giocatore' }, options([['', 'Tutti i giocatori'], ...players.map((p) => [p.id, displayName(p)])], filter.player));
  const matchSelect = h('select', { 'aria-label': 'Filtra per partita' }, options([['', 'Tutte le partite'], ...matches.map((m) => [m.id, formatDateTime(m.starts_at)])], filter.match));
  playerSelect.addEventListener('change', () => { filter.player = playerSelect.value; load(); });
  matchSelect.addEventListener('change', () => { filter.match = matchSelect.value; load(); });
  load();

  return h('section', { class: 'stack' },
    h('h1', {}, 'Highlights'),
    mediaTabs('video'),
    h('p', { class: 'muted small' }, 'Gol, giocate e parate dalle riprese del campo. Tocca un clip per guardarlo in grande.'),
    isAdmin && adminForm({ supabase, players, matches, act, refresh, message, preselect }),
    message,
    h('div', { class: 'highlight-filters' }, chips, h('div', { class: 'highlight-filters__selects' }, playerSelect, matchSelect)),
    grid,
    more,
  );
}

function adminForm({ supabase, players, matches, act, refresh, message, preselect = null }) {
  // Il bersaglio è fissato qui: se nel frattempo si preme "Modifica" su un altro clip, questo form non cambia destinazione.
  const target = editing;
  const draft = target || { kind: 'goal', title: '', url: '', matchId: '', playerIds: preselect ? [preselect] : [] };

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
  // I giocatori si scelgono dal volto: ogni tessera è una casella, così resta usabile da tastiera.
  const boxes = players.map((p) => {
    const box = h('input', { type: 'checkbox', value: p.id, class: 'sr-only' });
    box.checked = draft.playerIds.includes(p.id);
    return box;
  });
  const picks = players.map((p, i) => h('label', { class: 'player-pick' },
    boxes[i], avatar(p, 44), h('span', { class: 'player-pick__name' }, p.nickname || p.full_name.split(' ')[0])));
  const submit = h('button', { class: 'btn btn--primary', type: 'submit' }, target ? 'Salva modifica' : 'Aggiungi highlight');
  const cancel = target && h('button', { class: 'btn btn--ghost', type: 'button' }, 'Annulla modifica');
  cancel?.addEventListener('click', () => {
    editing = null;
    refresh();
  });

  return h('details', { class: 'highlight-add', open: Boolean(target || preselect) },
    h('summary', { class: 'btn' }, target ? 'Modifica highlight' : '+ Aggiungi un highlight'),
    h('form', {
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
    h('p', { class: 'muted small' },
      'Carica il clip su Drive e condividi la cartella con "Chiunque abbia il link: Visualizzatore": i colleghi lo guardano subito, senza chiedere l\'accesso. Poi incolla qui il link del file.'),
    h('div', { class: 'highlight-form__row' }, kind, title),
    url,
    match,
    h('p', { class: 'muted small' }, 'Chi è nel video? Il clip comparirà nella loro scheda.'),
    h('div', { class: 'player-picks' }, picks),
    h('div', { class: 'btn-row' }, submit, cancel)));
}
