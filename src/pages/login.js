import { h, svg } from '../lib/dom.js';
import { brand } from '../components/brand.js';

const FEATURES = [
  ['⚽', 'Conferma la presenza'],
  ['👕', 'Squadre equilibrate'],
  ['⭐', 'Carte e valutazioni'],
  ['🎬', 'Gol e highlights'],
];

// Segni del campo molto leggeri sullo sfondo: cerchio di centrocampo e linea di metà campo.
const pitchLines = () => svg('svg', { class: 'login__lines', viewBox: '0 0 400 600', preserveAspectRatio: 'xMidYMid slice', 'aria-hidden': 'true', focusable: 'false' },
  svg('rect', { x: 20, y: 20, width: 360, height: 560, rx: 6 }),
  svg('line', { x1: 20, y1: 300, x2: 380, y2: 300 }),
  svg('circle', { cx: 200, cy: 300, r: 70 }),
  svg('rect', { x: 110, y: 20, width: 180, height: 80 }),
  svg('rect', { x: 110, y: 500, width: 180, height: 80 }));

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

  return h('section', { class: 'login' },
    pitchLines(),
    h('div', { class: 'login__card' },
      brand(),
      h('h1', { class: 'login__title' }, 'Il calcetto di ', h('span', {}, 'Agic')),
      h('p', { class: 'login__lead' }, 'Conferma la presenza, guarda le squadre e rivivi i gol più belli.'),
      h('ul', { class: 'login__features' }, FEATURES.map(([emoji, text]) => h('li', {}, h('span', { 'aria-hidden': 'true' }, emoji), text))),
      h('button', { class: 'btn btn--primary btn--block login__cta', type: 'button', onClick: signIn }, 'Accedi con Google'),
      h('p', { class: 'muted small' }, 'Al primo accesso la richiesta va approvata da un admin.'),
      error,
      h('a', { class: 'muted small', href: './privacy.html' }, 'Informativa privacy'),
    ),
  );
}
