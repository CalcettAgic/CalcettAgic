import { h } from '../lib/dom.js';
import { avatar } from '../components/avatar.js';

const dateFormat = new Intl.DateTimeFormat('it-IT', { dateStyle: 'long' });

export function homePage({ profile }) {
  const role = profile.app_role === 'admin' ? 'Admin' : 'Giocatore';
  const since = profile.approved_at ? dateFormat.format(new Date(profile.approved_at)) : null;

  return h('section', { class: 'stack' },
    h('div', { class: 'card player-card' },
      avatar(profile, 72),
      h('div', {},
        h('p', { class: 'muted small' }, 'Benvenuto'),
        h('h1', {}, profile.full_name || 'Giocatore'),
        h('span', { class: 'chip' }, role),
        since && h('p', { class: 'muted small' }, `Membro dal ${since}`),
      ),
    ),
  );
}
