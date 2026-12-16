import { h } from '../lib/dom.js';
import { startGmailConnect } from '../lib/gmail.js';

// Banner per gli admin: il permesso Gmail manca o e' scaduto (e le email automatiche sono accese, o il permesso c'era e si e' perso),
// oppure ci sono email rimaste in attesa di invio.
export function gmailBanner({ supabase, profile }) {
  if (profile?.app_role !== 'admin') return null;
  const status = profile.gmail_status;
  const pending = profile.pending_emails || 0;
  const needsPermission = (status === 'expired') || (status === 'none' && (profile.notices_on || pending > 0));
  if (!needsPermission && pending === 0) return null;

  const error = h('span', { class: 'muted small', role: 'alert' });
  const parts = [];
  if (pending > 0) {
    parts.push(h('span', {}, `📬 ${pending === 1 ? '1 email non è partita' : `${pending} email non sono partite`}: ${needsPermission
      ? 'rinnova il permesso, poi inviala'
      : 'inviala dalla pagina Admin'}.`));
  } else {
    parts.push(h('span', {}, status === 'expired'
      ? '⚠️ Il permesso Gmail è scaduto: le email non possono partire dal tuo account finché non lo rinnovi.'
      : '✉️ Per far partire le email dal tuo Gmail serve il tuo permesso (si dà una volta, solo invio: il sito non legge la tua posta).'));
  }
  if (needsPermission) {
    const button = h('button', { type: 'button', class: 'btn btn--sm btn--primary' }, status === 'expired' ? 'Rinnova il permesso' : 'Collega il mio Gmail');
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
    parts.push(button);
  }
  if (pending > 0) parts.push(h('a', { class: 'btn btn--sm', href: '#/admin' }, 'Vai alle email da inviare'));
  return h('div', { class: 'banner', role: 'status' }, ...parts, error);
}
