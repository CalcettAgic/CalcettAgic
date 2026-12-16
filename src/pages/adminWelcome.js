import { h } from '../lib/dom.js';
import { acceptAdminTerms } from '../lib/api.js';
import { ADMIN_DUTIES, ADMIN_LIMITS, ADMIN_NEWS, ADMIN_POWERS, ADMIN_TERMS_VERSION } from '../lib/adminTerms.js';
import { brand } from '../components/brand.js';
import { errorBox } from '../components/ui.js';

// Schermata a tutto schermo, senza menu: l'admin legge e accetta una volta (poi solo a ogni versione nuova).
export function adminWelcomePage({ supabase, profile, refresh }) {
  const message = errorBox();
  const agree = h('input', { type: 'checkbox', 'aria-label': 'Ho letto e accetto' });
  const submit = h('button', { type: 'submit', class: 'btn btn--primary btn--block', disabled: true }, 'Accetto e continuo');
  agree.addEventListener('change', () => { submit.disabled = !agree.checked; });

  const list = (title, items) => h('section', { class: 'admin-welcome__block' },
    h('h2', {}, title), h('ul', {}, items.map((item) => h('li', {}, item))));

  const form = h('form', {
    class: 'admin-welcome__form',
    onSubmit: async (event) => {
      event.preventDefault();
      if (!agree.checked) return;
      submit.disabled = true;
      message.show('');
      try {
        await acceptAdminTerms(supabase, ADMIN_TERMS_VERSION);
      } catch (err) {
        message.show(err.message);
        submit.disabled = false;
        return;
      }
      window.location.hash = '#/';
      refresh();
    },
  },
  h('label', { class: 'email-prefs__row' }, agree, h('span', {}, 'Ho letto e accetto queste regole da admin.')),
  message, submit);

  return h('section', { class: 'admin-welcome stack' },
    brand(),
    h('div', { class: 'card stack' },
      h('p', { class: 'eyebrow' }, 'Sei admin'),
      h('h1', {}, `Ciao ${profile.nickname || (profile.full_name || '').split(' ')[0] || 'admin'}`),
      h('p', { class: 'muted' }, 'Hai più poteri degli altri colleghi, e con quelli viene qualche responsabilità. Leggi e conferma: succede una volta sola, e di nuovo solo quando cambiano le regole.'),
      list('Novità', ADMIN_NEWS),
      list('Cosa puoi fare', ADMIN_POWERS),
      list('Cosa non puoi fare (per scelta)', ADMIN_LIMITS),
      list('Le tue responsabilità', ADMIN_DUTIES),
      form),
  );
}
