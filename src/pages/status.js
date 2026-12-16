import { h } from '../lib/dom.js';

// Chi è in attesa non sceglie "chi è": gli admin vedono il suo nome Google e la sua email, lo abbinano al collega giusto e lo approvano.
export function pendingPage({ refresh }) {
  return h('section', { class: 'center' },
    h('div', { class: 'card card--hero' },
      h('h1', {}, 'Richiesta inviata'),
      h('p', { class: 'muted' }, 'Gli admin hanno ricevuto la tua richiesta: controllano che sei tu e ti abbinano al tuo nome nell\'elenco. Appena confermato potrai entrare.'),
      h('button', { class: 'btn btn--ghost', type: 'button', onClick: refresh }, 'Controlla di nuovo'),
    ),
  );
}

export function blockedPage() {
  return h('section', { class: 'center' },
    h('div', { class: 'card' },
      h('h1', {}, 'Accesso non disponibile'),
      h('p', { class: 'muted' }, 'Il tuo account non è abilitato. Contatta un admin per maggiori informazioni.'),
    ),
  );
}

export function setupPage() {
  return h('section', { class: 'center' },
    h('div', { class: 'card' },
      h('h1', {}, 'Configurazione mancante'),
      h('p', { class: 'muted' }, 'Imposta VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY (vedi README).'),
    ),
  );
}
