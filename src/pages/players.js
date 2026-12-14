import { h } from '../lib/dom.js';
import { getAttributes, getPlayer, listAttributes, listPlayers } from '../lib/api.js';
import { peekFlash } from '../lib/flash.js';
import { FOOT_LABELS, ROLE_LABELS, displayName } from '../lib/labels.js';
import { hasAttributes, overall } from '../lib/ratings.js';
import { avatar } from '../components/avatar.js';
import { overallBadge, playerCard } from '../components/playerCard.js';
import { roleChip } from '../components/ui.js';

export async function playersPage({ supabase, profile }) {
  const [players, attributes] = await Promise.all([listPlayers(supabase), listAttributes(supabase)]);
  const score = (p) => (hasAttributes(attributes[p.id]) ? overall(attributes[p.id], p.preferred_role) : -1);
  const sorted = [...players].sort((x, y) => score(y) - score(x) || x.full_name.localeCompare(y.full_name));
  const unrated = players.filter((p) => score(p) < 0).length;

  return h('section', { class: 'stack' },
    h('h1', {}, `Giocatori (${players.length})`),
    profile.app_role === 'admin' && unrated > 0
      && h('p', { class: 'notice' }, `${unrated} giocatori da valutare: apri la scheda e usa "Modifica valutazioni".`),
    h('ul', { class: 'member-list card' }, sorted.map((p) =>
      h('li', {},
        h('a', { class: 'member member--link', href: `#/players/${p.id}` },
          overallBadge(attributes[p.id], p.preferred_role),
          avatar(p, 40),
          h('div', { class: 'member__info' },
            h('strong', {}, displayName(p)),
            p.tagline && h('span', { class: 'tagline small' }, `“${p.tagline}”`),
            p.foot && h('span', { class: 'muted small' }, `Piede ${FOOT_LABELS[p.foot].toLowerCase()}`)),
          roleChip(p.preferred_role),
        )))),
  );
}

export async function playerPage({ supabase, profile, params }) {
  const [p, attrs] = await Promise.all([getPlayer(supabase, params.id), getAttributes(supabase, params.id)]);
  if (!p) return h('p', { class: 'alert' }, 'Giocatore non trovato.');

  const fact = (label, value) => [h('dt', {}, label), h('dd', {}, value || '-')];
  const isMe = p.id === profile.id;
  const flash = peekFlash();
  return h('section', { class: 'stack' },
    h('a', { class: 'muted small', href: '#/players' }, '← Giocatori'),
    flash && h('p', { class: 'notice', role: 'status' }, flash),
    h('div', { class: 'player-layout' },
      playerCard(p, attrs),
      h('div', { class: 'card' },
        h('h1', {}, p.full_name),
        p.nickname && h('p', { class: 'muted' }, `"${p.nickname}"`),
        p.tagline && h('p', { class: 'tagline' }, `“${p.tagline}”`),
        h('dl', { class: 'facts' },
          fact('Ruolo preferito', ROLE_LABELS[p.preferred_role]),
          fact('Ruoli secondari', (p.secondary_roles || []).map((r) => ROLE_LABELS[r]).join(', ')),
          fact('Piede', FOOT_LABELS[p.foot]),
          fact('Ultima valutazione', attrs ? new Date(attrs.updated_at).toLocaleDateString('it-IT') : null),
        ),
        h('div', { class: 'btn-row' },
          isMe && h('a', { class: 'btn', href: '#/profile' }, 'Modifica il mio profilo'),
          profile.app_role === 'admin' && h('a', { class: 'btn btn--primary', href: `#/players/${p.id}/ratings` }, 'Modifica valutazioni')),
      ),
    ),
  );
}
