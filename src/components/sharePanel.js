import { h } from '../lib/dom.js';
import { matchLink, shareMessages, whatsappUrl } from '../lib/shareText.js';

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Senza permesso sulla clipboard (o su connessioni non sicure) si usa la selezione del testo.
    const area = h('textarea', { 'aria-hidden': 'true', style: 'position:fixed;opacity:0' });
    area.value = text;
    document.body.append(area);
    area.select();
    const ok = document.execCommand?.('copy') === true;
    area.remove();
    return ok;
  }
}

// Messaggi pronti per il gruppo WhatsApp della fase in cui si trova la partita. Il testo si può ritoccare prima di inviarlo.
export function sharePanel({ match, players, summary }) {
  const messages = shareMessages({ match, players, summary, link: matchLink(match.id) });
  if (messages.length === 0) return null;

  const block = ({ label, text }) => {
    const area = h('textarea', { class: 'share__text', rows: Math.min(8, text.split('\n').length + 1), 'aria-label': label });
    area.value = text;
    const status = h('span', { class: 'muted small', role: 'status' });
    const copyButton = h('button', { type: 'button', class: 'btn btn--sm' }, '📋 Copia');
    copyButton.addEventListener('click', async () => {
      status.textContent = (await copy(area.value)) ? 'Copiato!' : 'Non riesco a copiare: seleziona il testo e copialo a mano.';
    });
    const whatsapp = h('button', { type: 'button', class: 'btn btn--sm btn--primary' }, 'Apri WhatsApp');
    whatsapp.addEventListener('click', () => window.open(whatsappUrl(area.value), '_blank', 'noopener,noreferrer'));
    return h('div', { class: 'share__item' },
      h('strong', {}, label), area, h('div', { class: 'btn-row' }, copyButton, whatsapp, status));
  };

  return h('div', { class: 'card share' },
    h('h2', {}, '📣 Avvisa il gruppo'),
    h('p', { class: 'muted small' }, 'Messaggio pronto per WhatsApp: puoi ritoccarlo, poi copialo o aprilo direttamente e scegli la chat.'),
    messages.map(block));
}
