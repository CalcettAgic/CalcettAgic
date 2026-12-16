import { h } from '../lib/dom.js';
import { avatar } from './avatar.js';
import { brand } from './brand.js';
import { icon } from './icons.js';

const NAV_GROUPS = {
  home: ['home'],
  matches: ['matches', 'match-new', 'match', 'match-edit', 'match-teams', 'match-result', 'match-vote'],
  highlights: ['highlights', 'photos'],
  players: ['players', 'player', 'player-ratings', 'player-edit'],
  leaderboards: ['leaderboards'],
  profile: ['profile'],
  admin: ['admin', 'roster-ratings'],
};

export function renderHeader({ supabase, profile, route, params }) {
  const isAdmin = profile?.status === 'active' && profile.app_role === 'admin';
  const badge = h('span', { class: 'badge', hidden: true });
  const onMyCard = route === 'profile' || (route === 'player' && params?.id === profile?.id);
  const isActive = (name) => (name === 'profile' ? onMyCard : NAV_GROUPS[name].includes(route) && !(name === 'players' && onMyCard));
  const link = (name, label, ...extra) =>
    h('a', { href: name === 'profile' ? `#/players/${profile.id}` : `#/${name}`, class: isActive(name) ? 'nav__link is-active' : 'nav__link', 'aria-current': isActive(name) ? 'page' : null },
      icon(name), h('span', { class: 'nav__label' }, label), ...extra);

  if (isAdmin) {
    supabase.rpc('admin_list_members').then(({ data }) => {
      const pending = (data || []).filter((m) => m.status === 'pending').length;
      if (pending > 0) {
        badge.textContent = String(pending);
        badge.hidden = false;
        badge.setAttribute('aria-label', `${pending} richieste in attesa`);
      }
    });
  }

  async function signOut(event) {
    const button = event.currentTarget;
    button.disabled = true;
    // scope 'local': esce da questo dispositivo anche se la revoca sul server fallisce.
    const { error } = await supabase.auth.signOut({ scope: 'local' });
    if (error) {
      button.disabled = false;
      window.alert(`Uscita non riuscita: ${error.message}`);
    }
  }

  return h('header', { class: 'topbar' },
    brand(),
    profile?.status === 'viewer' && h('nav', { class: 'nav' },
      link('home', 'Home'),
      link('matches', 'Partite'),
      link('leaderboards', 'Classifiche'),
      link('players', 'Giocatori'),
    ),
    profile?.status === 'active' && h('nav', { class: 'nav' },
      link('home', 'Home'),
      link('matches', 'Partite'),
      link('highlights', 'Highlights'),
      link('leaderboards', 'Classifiche'),
      link('players', 'Giocatori'),
      link('profile', 'Profilo'),
      isAdmin && link('admin', 'Admin', badge),
    ),
    h('div', { class: 'topbar__user' },
      avatar(profile, 32),
      h('button', { class: 'btn btn--ghost', type: 'button', onClick: signOut }, 'Esci'),
    ),
  );
}
