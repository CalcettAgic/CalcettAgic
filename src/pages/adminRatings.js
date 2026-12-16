import { h } from '../lib/dom.js';
import { adminSetAttributes, listAttributes, listPlayers } from '../lib/api.js';
import { flatAttributes, hasAttributes, overall } from '../lib/ratings.js';
import { avatar } from '../components/avatar.js';
import { errorBox, roleChip } from '../components/ui.js';

const DEFAULT_LEVEL = 55;
// Esito dell'ultimo salvataggio: la pagina si ridisegna e lo mostra una volta sola.
let lastResult = '';

// Valutazione di partenza in blocco: un solo numero per giocatore, uguale in tutte le caratteristiche.
export async function adminRatingsPage({ supabase, refresh }) {
  const [players, attributes] = await Promise.all([listPlayers(supabase), listAttributes(supabase)]);
  const rated = players.filter((p) => hasAttributes(attributes[p.id]));
  const unrated = players.filter((p) => !hasAttributes(attributes[p.id]));

  const result = lastResult;
  lastResult = '';
  const error = errorBox();
  const inputs = new Map();
  const save = h('button', { class: 'btn btn--primary', type: 'button' }, 'Salva');
  const level = h('input', { type: 'number', min: 1, max: 99, value: DEFAULT_LEVEL, 'aria-label': 'Valore da applicare ai vuoti' });

  const filled = () => unrated.filter((p) => inputs.get(p.id).value !== '');
  function update() {
    const n = filled().length;
    save.textContent = n ? `Salva ${n} valutazion${n === 1 ? 'e' : 'i'}` : 'Salva';
    save.disabled = n === 0;
  }

  const row = (player) => {
    const input = h('input', { type: 'number', min: 1, max: 99, step: 1, inputmode: 'numeric', placeholder: '1-99', 'aria-label': `Overall di ${player.full_name}` });
    input.addEventListener('input', update);
    inputs.set(player.id, input);
    return h('li', { class: 'member' },
      avatar(player, 40),
      h('div', { class: 'member__info' }, h('strong', {}, player.full_name), player.nickname && h('span', { class: 'muted small' }, `"${player.nickname}"`)),
      roleChip(player.preferred_role),
      input);
  };

  const ratedRow = (player) => h('li', { class: 'member' },
    avatar(player, 40),
    h('div', { class: 'member__info' }, h('strong', {}, player.full_name)),
    roleChip(player.preferred_role),
    h('strong', { class: 'bulk-ovr' }, String(overall(attributes[player.id], player.preferred_role))),
    h('a', { class: 'btn btn--sm btn--ghost', href: `#/players/${player.id}/ratings` }, 'Dettaglio'));

  const fill = h('button', { class: 'btn btn--ghost', type: 'button' }, 'Compila i vuoti');
  fill.addEventListener('click', () => {
    const value = flatAttributes(level.value) ? String(Number(level.value)) : '';
    if (!value) return error.show('Il valore deve essere un intero tra 1 e 99.');
    error.show('');
    for (const p of unrated) if (inputs.get(p.id).value === '') inputs.get(p.id).value = value;
    update();
  });

  save.addEventListener('click', async () => {
    const todo = filled();
    const invalid = todo.find((p) => !flatAttributes(inputs.get(p.id).value));
    if (invalid) return error.show(`Valore non valido per ${invalid.full_name}: serve un intero tra 1 e 99.`);
    save.disabled = true;
    error.show('');
    const failed = [];
    for (const p of todo) {
      try {
        await adminSetAttributes(supabase, p.id, flatAttributes(inputs.get(p.id).value));
      } catch (err) {
        failed.push(`${p.full_name} (${err.message})`);
      }
    }
    const done = todo.length - failed.length;
    lastResult = failed.length ? `Salvati ${done}. Non salvati: ${failed.join('; ')}` : `Salvate ${done} valutazioni.`;
    refresh();
  });
  const unratedList = h('ul', { class: 'member-list' }, unrated.map(row));
  update();

  return h('section', { class: 'stack stack--narrow' },
    h('a', { class: 'muted small', href: '#/admin' }, '← Gestione membri'),
    h('h1', {}, 'Valutazione base'),
    h('p', { class: 'muted small' },
      "Un solo numero per giocatore: diventa il suo Overall di partenza (tutte le caratteristiche uguali, stelle a 3). Poi si affina dal dettaglio e si aggiorna da solo con i voti delle partite."),
    result && h('p', { class: 'notice', role: 'status' }, result),
    h('div', { class: 'card' },
      h('h2', {}, `Da valutare (${unrated.length})`),
      unrated.length
        ? [
          h('div', { class: 'bulk-tools' }, level, fill),
          unratedList,
          error,
          h('div', { class: 'btn-row' }, save),
        ]
        : h('p', { class: 'muted' }, 'Tutti i giocatori attivi hanno già una valutazione.')),
    h('div', { class: 'card' },
      h('h2', {}, `Già valutati (${rated.length})`),
      rated.length
        ? h('ul', { class: 'member-list' }, rated.map(ratedRow))
        : h('p', { class: 'muted' }, 'Nessuno.')),
  );
}
