import { h } from '../lib/dom.js';
import { setAttendance } from '../lib/api.js';
import { ATTENDANCE_LABELS } from '../lib/labels.js';
import { rsvpState } from '../lib/matches.js';

const OPTIONS = [
  ['yes', 'Partecipo', 'btn--primary', ['confirmed', 'waitlist']],
  ['maybe', 'Forse', '', ['maybe']],
  ['no', 'Non partecipo', 'btn--danger', ['declined']],
];

const STATE_MESSAGES = {
  cancelled: 'Partita annullata.',
  started: 'La partita è iniziata.',
  closed: "Scadenza conferme superata: puoi solo ritirarti. Per entrare contatta l'organizzatore.",
};

// Pulsanti di risposta; onChange viene chiamato dopo un salvataggio riuscito.
export function rsvpControls({ supabase, match, status, onChange }) {
  const state = rsvpState(match);
  const message = h('p', { class: 'alert', hidden: true, role: 'alert' });
  const current = status
    ? h('p', {}, 'La tua risposta: ', h('span', { class: `chip chip--${status}` }, ATTENDANCE_LABELS[status]))
    : h('p', { class: 'muted' }, 'Non hai ancora risposto.');

  const allowed = (response) => state === 'open' || (state === 'closed' && response === 'no' && status && status !== 'declined');

  const buttons = OPTIONS.filter(([response]) => allowed(response)).map(([response, label, variant, active]) => {
    const isActive = active.includes(status);
    return h('button', {
      type: 'button',
      class: `btn ${variant} ${isActive ? 'is-selected' : ''}`,
      'aria-pressed': String(isActive),
      onClick: async (event) => {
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
    }, label);
  });

  return h('div', { class: 'rsvp' },
    current,
    STATE_MESSAGES[state] && h('p', { class: 'muted small' }, STATE_MESSAGES[state]),
    buttons.length > 0 && h('div', { class: 'btn-row' }, buttons),
    message,
  );
}
