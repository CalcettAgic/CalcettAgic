import { h } from '../lib/dom.js';
import { brand } from '../components/brand.js';

export function loginPage({ supabase, authError }) {
  const error = h('p', { class: 'alert', hidden: !authError, role: 'alert' }, authError && `Accesso non riuscito: ${authError}`);

  async function signIn() {
    const { error: err } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin + window.location.pathname },
    });
    if (err) {
      error.textContent = `Accesso non riuscito: ${err.message}`;
      error.hidden = false;
    }
  }

  return h('section', { class: 'center' },
    h('div', { class: 'card card--hero' },
      brand(),
      h('h1', {}, 'Il campionato di calcetto Agic'),
      h('p', { class: 'muted' }, 'Organizza le partite, crea squadre equilibrate e scala le classifiche con i colleghi.'),
      h('button', { class: 'btn btn--primary btn--block', type: 'button', onClick: signIn }, 'Accedi con Google'),
      h('p', { class: 'muted small' }, 'Al primo accesso la richiesta va approvata da un admin.'),
      error,
      h('a', { class: 'muted small', href: './privacy.html' }, 'Informativa privacy'),
    ),
  );
}
