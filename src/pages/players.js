import { h } from '../lib/dom.js';
import { getPlayer, listPlayers } from '../lib/api.js';
import { peekFlash } from '../lib/flash.js';
import { FOOT_LABELS, ROLE_LABELS, displayName } from '../lib/labels.js';
import { avatar } from '../components/avatar.js';
import { roleChip } from '../components/ui.js';

export async function playersPage({ supabase }) {
  const players = await listPlayers(supabase);
  return h('section', { class: 'stack' },
    h('h1', {}, `Giocatori (${players.length})`),
    h('ul', { class: 'member-list card' }, players.map((p) =>
      h('li', {},
        h('a', { class: 'member member--link', href: `#/players/${p.id}` },
          avatar(p, 40),
          h('div', { class: 'member__info' },
            h('strong', {}, displayName(p)),
            p.foot && h('span', { class: 'muted small' }, `Piede ${FOOT_LABELS[p.foot].toLowerCase()}`)),
          roleChip(p.preferred_role),
        )))),
  );
}

export async function playerPage({ supabase, profile, params }) {
  const p = await getPlayer(supabase, params.id);
  if (!p) return h('p', { class: 'alert' }, 'Giocatore non trovato.');

  const fact = (label, value) => [h('dt', {}, label), h('dd', {}, value || '-')];
  const isMe = p.id === profile.id;
  const flash = isMe && peekFlash();
  return h('section', { class: 'stack' },
    h('a', { class: 'muted small', href: '#/players' }, '← Giocatori'),
    flash && h('p', { class: 'notice', role: 'status' }, flash),
    h('div', { class: 'card player-card' },
      avatar(p, 88),
      h('div', {},
        h('h1', {}, p.full_name),
        p.nickname && h('p', { class: 'muted' }, `"${p.nickname}"`),
        roleChip(p.preferred_role),
      ),
    ),
    h('div', { class: 'card' },
      h('h2', {}, 'Scheda'),
      h('dl', { class: 'facts' },
        fact('Ruolo preferito', ROLE_LABELS[p.preferred_role]),
        fact('Ruoli secondari', (p.secondary_roles || []).map((r) => ROLE_LABELS[r]).join(', ')),
        fact('Piede', FOOT_LABELS[p.foot]),
      ),
      isMe && h('a', { class: 'btn', href: '#/profile' }, 'Modifica il mio profilo'),
    ),
  );
}
