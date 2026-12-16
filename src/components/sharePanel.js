import { h } from '../lib/dom.js';
import { requestNotification } from '../lib/api.js';
import { posterModel, renderPoster } from '../lib/poster.js';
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

// Immagine (locandina) della fase corrente: si disegna nel browser. Su telefono si condivide direttamente (WhatsApp compare tra le app),
// altrimenti si scarica il PNG da allegare. Se il browser non lascia leggere i campioncini si ripiega sulle iniziali.
function posterBlock({ match, players, summary }) {
  const model = posterModel({ match, players, summary });
  if (!model) return null;

  const status = h('span', { class: 'muted small', role: 'status' });
  const preview = h('img', { class: 'share__poster', alt: 'Anteprima della locandina', hidden: true });
  const share = h('button', { type: 'button', class: 'btn btn--sm btn--primary' }, '🖼️ Crea la locandina');
  let url = null;

  async function make() {
    try {
      return await renderPoster(model);
    } catch {
      return renderPoster(model, { withPhotos: false });
    }
  }

  share.addEventListener('click', async () => {
    share.disabled = true;
    status.textContent = 'Preparo l\'immagine…';
    try {
      const blob = await make();
      if (url) URL.revokeObjectURL(url);
      url = URL.createObjectURL(blob);
      preview.src = url;
      preview.hidden = false;
      const file = new File([blob], model.file, { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: 'CalcettAgic' });
          status.textContent = 'Condivisa!';
          return;
        } catch (err) {
          if (err?.name === 'AbortError') {
            status.textContent = '';
            return;
          }
        }
      }
      const link = h('a', { href: url, download: model.file });
      document.body.append(link);
      link.click();
      link.remove();
      status.textContent = 'Immagine scaricata: allegala al messaggio.';
    } catch (err) {
      status.textContent = err.message;
    } finally {
      share.disabled = false;
    }
  });

  return h('div', { class: 'share__item' },
    h('strong', {}, 'Locandina da condividere'),
    h('div', { class: 'btn-row' }, share, status),
    preview);
}

// Solo admin, solo per la nuova partita: manda l'email a tutti i colleghi dal proprio Gmail (con un permesso gia' concesso).
function emailBlock({ supabase, match }) {
  const status = h('span', { class: 'muted small', role: 'status' });
  const button = h('button', { type: 'button', class: 'btn btn--sm btn--primary' }, '✉️ Invia l\'email al gruppo');
  button.addEventListener('click', async () => {
    if (!window.confirm('Mando l\'email di nuova partita a tutti i colleghi, dal tuo Gmail?')) return;
    button.disabled = true;
    status.textContent = 'Invio in corso…';
    try {
      await requestNotification(supabase, 'new_match', match.id);
      status.textContent = 'Richiesta inviata: l\'email parte tra pochi secondi dal tuo Gmail.';
    } catch (err) {
      status.textContent = err.message;
      button.disabled = false;
    }
  });
  return h('div', { class: 'share__item' },
    h('strong', {}, 'Email a tutti i colleghi'),
    h('p', { class: 'muted small' }, 'Parte dal tuo Gmail, con i colleghi in copia nascosta (chi ha disattivato gli avvisi non la riceve). Si può mandare una volta sola per partita.'),
    h('div', { class: 'btn-row' }, button, status));
}

// Messaggi pronti per il gruppo WhatsApp della fase in cui si trova la partita. Il testo si può ritoccare prima di inviarlo.
export function sharePanel({ match, players, summary, supabase = null, isAdmin = false }) {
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
    posterBlock({ match, players, summary }),
    messages.map(block),
    isAdmin && supabase && messages[0].id === 'new' && emailBlock({ supabase, match }));
}
