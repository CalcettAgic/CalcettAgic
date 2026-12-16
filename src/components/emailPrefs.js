import { h } from '../lib/dom.js';
import { adminSendTestEmail, getEmailNotifications, listNotificationSettings, setEmailNotifications, setNotification } from '../lib/api.js';
import { errorBox } from './ui.js';

// Interruttore personale degli avvisi via email (nuova partita, risultato, promemoria, chiusura). Lo stato si carica a parte.
export function emailPrefsCard({ supabase, userId }) {
  const message = errorBox();
  const toggle = h('input', { type: 'checkbox', disabled: true, 'aria-label': 'Ricevi gli avvisi via email' });
  const status = h('span', { class: 'muted small', role: 'status' });

  getEmailNotifications(supabase, userId)
    .then((enabled) => {
      toggle.checked = enabled;
      toggle.disabled = false;
    })
    .catch(() => { message.show('Non riesco a leggere la tua preferenza: riprova più tardi.'); });

  toggle.addEventListener('change', async () => {
    const wanted = toggle.checked;
    toggle.disabled = true;
    message.show('');
    status.textContent = '';
    try {
      await setEmailNotifications(supabase, wanted);
      status.textContent = wanted ? 'Avvisi attivati.' : 'Avvisi disattivati.';
    } catch (err) {
      toggle.checked = !wanted;
      message.show(err.message);
    }
    toggle.disabled = false;
  });

  return h('div', { class: 'card email-prefs' },
    h('h2', {}, '✉️ Avvisi via email'),
    h('label', { class: 'email-prefs__row' }, toggle,
      h('span', {}, 'Ricevi un\'email per nuova partita, risultato e votazioni aperte, promemoria per votare e partita chiusa.')),
    status, message);
}

// Solo admin: quali avvisi via email sono accesi (di partenza nessuno) e l'email di prova a sé stessi.
const NOTICE_LABELS = {
  new_match: 'Nuova partita',
  result_open: 'Risultato inserito e votazioni aperte',
  reminder: 'Promemoria per votare (circa 24 ore prima della chiusura)',
  closed: 'Partita chiusa con MVP',
};

export function notificationSettingsCard({ supabase }) {
  const message = errorBox();
  const list = h('ul', { class: 'notice-list' }, h('li', { class: 'muted small' }, 'Carico…'));

  listNotificationSettings(supabase)
    .then((rows) => {
      const byKind = new Map(rows.map((row) => [row.kind, row.enabled]));
      list.replaceChildren(...Object.entries(NOTICE_LABELS).map(([kind, label]) => {
        const toggle = h('input', { type: 'checkbox', 'aria-label': label });
        toggle.checked = byKind.get(kind) === true;
        toggle.addEventListener('change', async () => {
          const wanted = toggle.checked;
          toggle.disabled = true;
          message.show('');
          try {
            await setNotification(supabase, kind, wanted);
          } catch (err) {
            toggle.checked = !wanted;
            message.show(err.message);
          }
          toggle.disabled = false;
        });
        return h('li', {}, h('label', { class: 'email-prefs__row' }, toggle, h('span', {}, label)));
      }));
    })
    .catch(() => {
      list.replaceChildren(h('li', { class: 'muted small' }, 'Avvisi email non ancora configurati (migrazione 0024).'));
    });

  return h('div', { class: 'card email-prefs' },
    h('h2', {}, '✉️ Avvisi via email'),
    h('p', { class: 'muted small' }, 'Scegli quali avvisi partono da soli. Ognuno può comunque disattivarli dal proprio profilo.'),
    list, message, testEmailButton({ supabase }));
}

// Solo admin: manda un'email di prova a sé stessi per controllare che l'invio funzioni.
export function testEmailButton({ supabase }) {
  const message = errorBox();
  const status = h('span', { class: 'muted small', role: 'status' });
  const button = h('button', { type: 'button', class: 'btn btn--ghost' }, '✉️ Invia un\'email di prova a me');
  button.addEventListener('click', async () => {
    button.disabled = true;
    message.show('');
    status.textContent = '';
    try {
      await adminSendTestEmail(supabase);
      status.textContent = 'Richiesta inviata: l\'email arriva in uno o due minuti (controlla anche lo spam).';
    } catch (err) {
      message.show(err.message);
    }
    button.disabled = false;
  });
  return h('div', { class: 'stack' }, button, status, message);
}
