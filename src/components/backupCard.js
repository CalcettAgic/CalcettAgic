import { h } from '../lib/dom.js';
import { exportData } from '../lib/api.js';
import { backupFileName, backupAgeDays } from '../lib/backup.js';
import { errorBox } from './ui.js';

const KEY = 'calcettagic.lastBackup';

// Solo admin: scarica un file JSON con i dati del sito (vedi migrazione 0029 per cosa contiene e cosa no).
export function backupCard({ supabase, storage = window.localStorage }) {
  const message = errorBox();
  const status = h('p', { class: 'muted small', role: 'status' });
  const button = h('button', { type: 'button', class: 'btn' }, '💾 Scarica una copia dei dati');

  const refreshStatus = () => {
    const age = backupAgeDays(storage.getItem(KEY));
    status.textContent = age == null
      ? 'Non hai ancora scaricato nessuna copia da questo browser.'
      : age === 0 ? 'Ultima copia: oggi.' : `Ultima copia: ${age} ${age === 1 ? 'giorno' : 'giorni'} fa.`;
    status.classList.toggle('is-late', age == null || age > 30);
  };
  refreshStatus();

  button.addEventListener('click', async () => {
    button.disabled = true;
    message.show('');
    try {
      const data = await exportData(supabase);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = h('a', { href: url, download: backupFileName() });
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      storage.setItem(KEY, new Date().toISOString());
      refreshStatus();
    } catch (err) {
      message.show(err.message);
    }
    button.disabled = false;
  });

  return h('div', { class: 'card email-prefs' },
    h('h2', {}, '💾 Copia dei dati'),
    h('p', { class: 'muted small' }, 'Un file con partite, squadre, valutazioni e storico, highlights e profili (senza email). Non contiene i voti singoli, che restano segreti. Conservalo fuori dal sito, per esempio sul tuo Drive aziendale; una volta al mese basta.'),
    button, status, message);
}
