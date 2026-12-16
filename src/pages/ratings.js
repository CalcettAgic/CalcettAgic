import { h } from '../lib/dom.js';
import { adminListRoster, adminSetAttributes, adminSetRosterAttributes, getAttributes, getPlayer } from '../lib/api.js';
import { setFlash } from '../lib/flash.js';
import { ROLE_LABELS } from '../lib/labels.js';
import { GK_ATTRIBUTES, OUTFIELD_ATTRIBUTES, STAR_ATTRIBUTES, overall } from '../lib/ratings.js';
import { errorBox, starPicker } from '../components/ui.js';

const START_VALUE = 50;

// Valutazioni di un giocatore, oppure (route 'roster-ratings') di un collega in elenco che non ha ancora fatto l'accesso:
// in quel caso si salvano sull'elenco e passano al profilo quando un admin conferma "chi sei".
export async function ratingsPage({ supabase, profile, params, route }) {
  if (profile.app_role !== 'admin') return h('p', { class: 'alert' }, 'Solo gli admin possono modificare le valutazioni.');
  const roster = route === 'roster-ratings';
  let player;
  let current;
  if (roster) {
    const entry = (await adminListRoster(supabase).catch(() => [])).find((e) => e.id === params.id);
    player = entry && { id: entry.id, full_name: entry.full_name, preferred_role: entry.preferred_role };
    current = entry?.attributes ?? null;
  } else {
    [player, current] = await Promise.all([getPlayer(supabase, params.id), getAttributes(supabase, params.id)]);
  }
  if (!player) return h('p', { class: 'alert' }, roster ? 'Collega non trovato.' : 'Giocatore non trovato.');
  const back = roster ? '#/admin' : `#/players/${player.id}`;
  const values = {};
  const touched = new Set();
  const preview = h('div', { class: 'ovr-preview' });
  // I valori salvati possono avere decimali: quelli non toccati si reinviano identici.
  const valueOf = (key) => (touched.has(key) || !current ? Number(values[key].value) : Number(current[key]));

  function updatePreview() {
    const attrs = Object.fromEntries(Object.keys(values).map((k) => [k, valueOf(k)]));
    preview.replaceChildren(...Object.entries(ROLE_LABELS).map(([role, label]) =>
      h('div', { class: `ovr-preview__item ${role === (player.preferred_role || 'MID') ? 'is-main' : ''}` },
        h('strong', {}, String(overall(attrs, role))), h('span', {}, label))));
  }

  const slider = ([key, label]) => {
    const start = current ? Math.round(Number(current[key])) : START_VALUE;
    const output = h('output', { class: 'slider__value' }, String(start));
    const input = h('input', { type: 'range', min: 1, max: 99, step: 1, value: start, 'aria-label': label });
    input.addEventListener('input', () => {
      touched.add(key);
      output.textContent = input.value;
      updatePreview();
    });
    values[key] = input;
    return h('label', { class: 'slider' }, h('span', { class: 'slider__label' }, label), input, output);
  };

  const outfield = OUTFIELD_ATTRIBUTES.map(slider);
  const gk = GK_ATTRIBUTES.map(slider);
  const starField = ([key, label]) => {
    const picker = starPicker(current ? Number(current[key]) : 3, label);
    picker.addEventListener('input', () => touched.add(key));
    values[key] = picker;
    return h('div', { class: 'field' }, h('span', { class: 'field__label' }, label), picker);
  };
  const starFields = STAR_ATTRIBUTES.map(starField);
  updatePreview();

  const error = errorBox();
  const submit = h('button', { class: 'btn btn--primary', type: 'submit' }, 'Salva valutazioni');

  async function onSubmit(event) {
    event.preventDefault();
    submit.disabled = true;
    error.show('');
    try {
      const payload = Object.fromEntries(Object.keys(values).map((k) => [k, valueOf(k)]));
      await (roster ? adminSetRosterAttributes(supabase, player.id, payload) : adminSetAttributes(supabase, player.id, payload));
    } catch (err) {
      error.show(err.message);
      submit.disabled = false;
      return;
    }
    setFlash('Valutazioni salvate.');
    window.location.hash = back;
  }

  return h('section', { class: 'stack stack--narrow' },
    h('a', { class: 'muted small', href: back }, `← ${player.full_name}`),
    h('h1', {}, `Valutazioni di ${player.full_name}`),
    roster && h('p', { class: 'notice' }, 'Collega non ancora entrato: queste valutazioni passano al suo profilo quando fa l\'accesso e un admin conferma "chi sei". Dopo la prima partita chiusa non vengono più sovrascritte.'),
    !current && h('p', { class: 'notice' }, 'Giocatore non ancora valutato: i valori partono da 50.'),
    h('form', { class: 'card form form--wide', onSubmit },
      h('h2', {}, 'Overall per ruolo'),
      preview,
      h('h2', {}, 'Caratteristiche'),
      h('div', { class: 'sliders' }, outfield),
      h('h2', {}, 'Porta (a turno)'),
      h('div', { class: 'sliders' }, gk),
      h('h2', {}, 'Stelle'),
      h('p', { class: 'muted small' }, "Come in FIFA: non incidono sull'Overall."),
      h('div', { class: 'grid grid--2' }, starFields),
      error,
      h('div', { class: 'btn-row' }, submit, h('a', { class: 'btn btn--ghost', href: back }, 'Annulla')),
    ),
  );
}
