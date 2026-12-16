import { h } from '../lib/dom.js';
import { startGmailConnect } from '../lib/gmail.js';

// Banner per gli admin: il permesso Gmail manca o e' scaduto, e le email automatiche sono accese (o il permesso c'era e si e' perso).
export function gmailBanner({ supabase, profile }) {
  const status = profile?.gmail_status;
  if (profile?.app_role !== 'admin' || (status !== 'none' && status !== 'expired')) return null;
  if (status === 'none' && !profile.notices_on) return null;

  const expired = status === 'expired';
  const error = h('span', { class: 'muted small', role: 'alert' });
  const button = h('button', { type: 'button', class: 'btn btn--sm btn--primary' }, expired ? 'Rinnova il permesso' : 'Collega il mio Gmail');
  button.addEventListener('click', async () => {
    button.disabled = true;
    error.textContent = '';
    try {
      await startGmailConnect(supabase);
    } catch (err) {
      error.textContent = err.message;
      button.disabled = false;
    }
  });
  return h('div', { class: 'banner', role: 'status' },
    h('span', {}, expired
      ? '⚠️ Il permesso Gmail è scaduto: le email non possono partire dal tuo account finché non lo rinnovi.'
      : '✉️ Per far partire le email dal tuo Gmail serve il tuo permesso (si dà una volta, solo invio: il sito non legge la tua posta).'),
    button, error);
}
