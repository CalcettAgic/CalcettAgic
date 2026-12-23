import { h } from '../lib/dom.js';
import { createMatch, createVenue, getMatch, listVenues, updateMatch } from '../lib/api.js';
import {
  DURATIONS_MIN, MAX_PLAYERS_PER_TEAM, MIN_PLAYERS_PER_TEAM,
  canManage, capacity, fromLocalInput, modeLabel, toLocalInput, validateMatchTimes,
} from '../lib/matches.js';
import { formatDateTime, formatTime } from '../lib/labels.js';
import { errorBox, field, options } from '../components/ui.js';

const NEW_VENUE = '__new';
const DAY_MS = 24 * 60 * 60 * 1000;

export async function matchFormPage({ supabase, profile, params }) {
  const editing = Boolean(params.id);
  const [venues, match] = await Promise.all([
    listVenues(supabase),
    editing ? getMatch(supabase, params.id) : Promise.resolve(null),
  ]);
  if (editing && !match) return h('p', { class: 'alert' }, 'Partita non trovata.');
  if (editing && !canManage(match, profile)) return h('p', { class: 'alert' }, 'Non puoi modificare questa partita.');

  const duration = match ? Math.round((new Date(match.ends_at) - new Date(match.starts_at)) / 60000) : 60;
  const durations = DURATIONS_MIN.includes(duration) ? DURATIONS_MIN : [...DURATIONS_MIN, duration].sort((a, b) => a - b);
  const modes = [];
  for (let n = MIN_PLAYERS_PER_TEAM; n <= MAX_PLAYERS_PER_TEAM; n += 1) modes.push([n, modeLabel(n)]);

  const starts = h('input', { type: 'datetime-local', required: true, value: match ? toLocalInput(match.starts_at) : '' });
  const deadline = h('input', { type: 'datetime-local', required: true, value: match ? toLocalInput(match.rsvp_deadline) : '' });
  const durationSelect = h('select', {}, options(durations.map((d) => [d, `${d} minuti`]), duration));
  const mode = h('select', {}, options(modes, match?.players_per_team ?? 5));
  const notes = h('textarea', { rows: 3, maxlength: 1000 }, match?.notes || '');
  const initialStarts = starts.value;
  const initialDeadline = deadline.value;

  const venue = h('select', { required: true },
    options([['', 'Scegli un campo'], ...venues.map((v) => [v.id, v.name]), [NEW_VENUE, '+ Nuovo campo']], match?.venue?.id));
  const venueName = h('input', { type: 'text', maxlength: 80 });
  const venueAddress = h('input', { type: 'text', maxlength: 200 });
  const venueMaps = h('input', { type: 'url', placeholder: 'https://maps.app.goo.gl/...', maxlength: 500 });
  const newVenueBox = h('fieldset', { class: 'subform', hidden: true, disabled: true },
    h('legend', {}, 'Nuovo campo'),
    field('Nome', venueName), field('Indirizzo', venueAddress), field('Link Google Maps', venueMaps));
  // Fieldset disabilitato: i suoi campi non bloccano la validazione quando non serve.
  const toggleNewVenue = (show) => {
    newVenueBox.hidden = !show;
    newVenueBox.disabled = !show;
    venueName.required = show;
  };
  venue.addEventListener('change', () => toggleNewVenue(venue.value === NEW_VENUE));

  // Orari passati non selezionabili. In modifica, un valore già passato resta valido (non lo si blocca).
  const nowLocal = toLocalInput(new Date());
  const setLimits = () => {
    const futureOrNew = (input, initial) => !input.value || input.value > nowLocal || input.value !== initial;
    if (futureOrNew(starts, initialStarts)) starts.min = nowLocal; else starts.removeAttribute('min');
    if (futureOrNew(deadline, initialDeadline)) deadline.min = nowLocal; else deadline.removeAttribute('min');
    if (starts.value) deadline.max = starts.value;
  };

  // Scadenza proposta: 24 ore prima; se già passata, 1 ora prima; altrimenti all'inizio.
  const suggestDeadline = (startValue) => {
    const start = new Date(startValue).getTime();
    const now = Date.now();
    const candidate = [start - DAY_MS, start - 60 * 60 * 1000].find((t) => t > now) ?? start;
    return toLocalInput(new Date(candidate));
  };

  let deadlineTouched = editing;
  deadline.addEventListener('input', () => { deadlineTouched = true; setLimits(); });
  starts.addEventListener('change', () => {
    if (!deadlineTouched && starts.value) deadline.value = suggestDeadline(starts.value);
    setLimits();
  });
  setLimits();

  const error = errorBox();
  const submit = h('button', { class: 'btn btn--primary', type: 'submit' }, editing ? 'Salva modifiche' : 'Crea partita');

  async function resolveVenueId() {
    if (venue.value !== NEW_VENUE) return venue.value;
    const id = await createVenue(supabase, { name: venueName.value, address: venueAddress.value, mapsUrl: venueMaps.value });
    // Il campo ora esiste: lo selezioniamo, così un nuovo invio non lo ricrea.
    venue.insertBefore(h('option', { value: id }, venueName.value.trim()), venue.lastElementChild);
    venue.value = id;
    toggleNewVenue(false);
    return id;
  }

  // Ora legale: un orario locale ripetuto (es. 02:30 a fine ottobre) non si riconverte in modo univoco.
  // Se un campo non è stato toccato, si riusa il timestamp originale.
  const keepOrConvert = (input, initial, original) => (match && input.value === initial ? original : fromLocalInput(input.value));

  async function onSubmit(event) {
    event.preventDefault();
    const startsAt = new Date(starts.value);
    const rsvpDeadline = new Date(deadline.value);
    const invalid = validateMatchTimes({ startsAt, deadline: rsvpDeadline, deadlineChanged: !editing || deadline.value !== initialDeadline });
    if (invalid) return error.show(invalid);
    if (!venue.value) return error.show('Scegli un campo.');

    submit.disabled = true;
    error.show('');
    try {
      const startsIso = keepOrConvert(starts, initialStarts, match?.starts_at);
      const sameSlot = match && startsIso === match.starts_at && Number(durationSelect.value) === duration;
      const data = {
        venueId: await resolveVenueId(),
        startsAt: startsIso,
        endsAt: sameSlot ? match.ends_at : new Date(new Date(startsIso).getTime() + Number(durationSelect.value) * 60000).toISOString(),
        rsvpDeadline: keepOrConvert(deadline, initialDeadline, match?.rsvp_deadline),
        playersPerTeam: Number(mode.value),
        notes: notes.value,
      };
      const id = editing ? (await updateMatch(supabase, match.id, data), match.id) : await createMatch(supabase, data);
      window.location.hash = `#/matches/${id}`;
    } catch (err) {
      error.show(err.message);
      submit.disabled = false;
    }
  }

  // Riepilogo che si aggiorna mentre si compila: si vede subito se campo, orario e modalità sono quelli giusti.
  const summary = h('p', { class: 'form-summary', 'aria-live': 'polite' });
  const updateSummary = () => {
    const place = venue.value && venue.value !== NEW_VENUE ? venue.selectedOptions[0]?.textContent : venueName.value.trim();
    if (!starts.value || Number.isNaN(new Date(starts.value).getTime())) {
      summary.replaceChildren('Scegli il giorno e l\'ora: qui compare il riepilogo della partita.');
      return;
    }
    const start = new Date(starts.value);
    const end = new Date(start.getTime() + Number(durationSelect.value) * 60000);
    summary.replaceChildren(...[
      place && `📍 ${place}`,
      `🗓️ ${formatDateTime(start)} – ${formatTime(end)}`,
      `⚽ ${modeLabel(Number(mode.value))} (${capacity(Number(mode.value))} posti)`,
    ].filter(Boolean).map((text) => h('span', {}, text)));
  };
  for (const control of [venue, venueName, starts, durationSelect, mode]) {
    control.addEventListener('input', updateSummary);
    control.addEventListener('change', updateSummary);
  }
  updateSummary();

  const section = (title, ...children) => h('fieldset', { class: 'form-section' },
    h('legend', {}, title),
    h('div', { class: 'form-section__grid' }, children));

  return h('section', { class: 'stack stack--narrow' },
    h('h1', {}, editing ? 'Modifica partita' : 'Nuova partita'),
    h('form', { class: 'card form form--wide', onSubmit },
      section('📍 Dove e quando',
        h('div', { class: 'form-section__full' }, field('Campo', venue), newVenueBox),
        field('Inizio', starts),
        field('Durata', durationSelect)),
      section('👥 Chi gioca',
        field('Modalità', mode, 'Posti disponibili: il doppio dei giocatori per squadra.'),
        field('Scadenza conferme', deadline, 'Dopo la scadenza ci si può solo ritirare.')),
      section('📝 Qualcosa da sapere?', field('Note', notes)),
      summary,
      error,
      h('div', { class: 'btn-row sticky-actions' },
        submit,
        h('a', { class: 'btn btn--ghost', href: editing ? `#/matches/${match.id}` : '#/matches' }, 'Annulla')),
    ),
  );
}
