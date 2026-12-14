import { h } from '../lib/dom.js';

export function pendingPage({ refresh }) {
  return h('section', { class: 'center' },
    h('div', { class: 'card' },
      h('h1', {}, 'Richiesta inviata'),
      h('p', { class: 'muted' }, 'Il tuo accesso è in attesa di approvazione da parte di un admin. Torna più tardi.'),
      h('button', { class: 'btn btn--primary', type: 'button', onClick: refresh }, 'Controlla di nuovo'),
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
