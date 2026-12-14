import { h } from '../lib/dom.js';
import { setAttendance } from '../lib/api.js';
import { groupAttendances, rsvpState } from '../lib/matches.js';

const OPTIONS = [
  ['yes', 'Partecipo', ['confirmed', 'waitlist']],
  ['maybe', 'Forse', ['maybe']],
  ['no', 'Non partecipo', ['declined']],
];

const STATE_MESSAGES = {
  cancelled: 'Partita annullata.',
  started: 'La partita è iniziata.',
  closed: "Scadenza conferme superata: puoi solo ritirarti. Per entrare contatta l'organizzatore.",
};

const BANNERS = {
  confirmed: ['✓', 'SEI IN CAMPO!', () => 'Il tuo posto è confermato.'],
  waitlist: ['⏳', "SEI IN LISTA D'ATTESA",
    (pos) => (pos ? `Sei il ${pos}° in coda: decide l'organizzatore.` : "Decide l'organizzatore.")],
  maybe: ['?', 'FORSE', () => 'Non occupi un posto finché non confermi.'],
  declined: ['✕', 'NON PARTECIPI', () => 'Hai cambiato idea? Puoi ancora rispondere.'],
  none: ['!', 'NON HAI ANCORA RISPOSTO', () => 'Fai sapere se ci sei.'],
};

function banner(status, position) {
  const key = status || 'none';
  const [icon, title, text] = BANNERS[key];
  return h('div', { class: `rsvp-banner rsvp-banner--${key}`, role: 'status' },
    h('span', { class: 'rsvp-banner__icon', 'aria-hidden': 'true' }, icon),
    h('div', {}, h('strong', { class: 'rsvp-banner__title' }, title), h('span', { class: 'rsvp-banner__text' }, text(position))),
  );
}

export function myAttendance(match, userId) {
  return (match.attendances || []).find((a) => a.player_id === userId)?.status || null;
}

// Banner con lo stato del giocatore + selettore di risposta.
export function rsvpControls({ supabase, match, userId, onChange }) {
  const state = rsvpState(match);
  const status = myAttendance(match, userId);
  const position = status === 'waitlist'
    ? groupAttendances(match.attendances).waitlist.findIndex((a) => a.player_id === userId) + 1
    : null;
  const message = h('p', { class: 'alert', hidden: true, role: 'alert' });

  const allowed = (response) => state === 'open' || (state === 'closed' && response === 'no' && status && status !== 'declined');

  const buttons = OPTIONS.filter(([response]) => allowed(response)).map(([response, label, active]) => {
    const isActive = active.includes(status);
    return h('button', {
      type: 'button',
      class: `seg__btn seg__btn--${response} ${isActive ? 'is-selected' : ''} ${status === 'waitlist' ? 'is-waitlist' : ''}`,
      'aria-pressed': String(isActive),
      onClick: async (event) => {
        if (isActive) return;
        const button = event.currentTarget;
        button.disabled = true;
        try {
          await setAttendance(supabase, match.id, response);
          onChange();
        } catch (err) {
          message.textContent = err.message;
          message.hidden = false;
          button.disabled = false;
        }
      },
    }, isActive ? `✓ ${label}` : label);
  });

  return h('div', { class: 'rsvp' },
    state !== 'cancelled' && banner(status, position),
    STATE_MESSAGES[state] && h('p', { class: 'muted small' }, STATE_MESSAGES[state]),
    buttons.length > 0 && h('div', { class: 'seg', role: 'group', 'aria-label': 'La tua risposta' }, buttons),
    message,
  );
}
