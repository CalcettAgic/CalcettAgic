import { h } from '../lib/dom.js';
import { avatar } from '../components/avatar.js';
import { listUpcomingMatches } from '../lib/api.js';
import { formatDateTime } from '../lib/labels.js';
import { capacity, groupAttendances, modeLabel } from '../lib/matches.js';
import { myAttendance, rsvpControls } from '../components/rsvp.js';
import { roleChip } from '../components/ui.js';

export async function homePage({ supabase, profile, refresh }) {
  const upcoming = await listUpcomingMatches(supabase);
  const next = upcoming.find((m) => m.status === 'scheduled' && new Date(m.starts_at) > new Date());
  const role = profile.app_role === 'admin' ? 'Admin' : 'Giocatore';

  return h('section', { class: 'stack' },
    h('div', { class: 'card player-card' },
      avatar(profile, 72),
      h('div', {},
        h('p', { class: 'muted small' }, 'Benvenuto'),
        h('h1', {}, profile.full_name || 'Giocatore'),
        h('div', { class: 'btn-row' }, h('span', { class: 'chip' }, role), roleChip(profile.preferred_role)),
        !profile.preferred_role && h('a', { class: 'small', href: '#/profile' }, 'Completa il tuo profilo'),
      ),
    ),
    next ? nextMatchCard({ supabase, match: next, profile, refresh }) : h('div', { class: 'card' },
      h('h2', {}, 'Prossima partita'),
      h('p', { class: 'muted' }, 'Nessuna partita programmata.'),
      h('a', { class: 'btn btn--primary', href: '#/matches/new' }, '+ Organizza una partita'),
    ),
  );
}

function nextMatchCard({ supabase, match, profile, refresh }) {
  const groups = groupAttendances(match.attendances);
  const free = Math.max(0, capacity(match.players_per_team) - groups.confirmed.length);
  const status = myAttendance(match, profile.id) || 'none';

  return h('div', { class: `card card--rsvp is-${status}` },
    h('p', { class: 'muted small' }, 'Prossima partita'),
    h('h2', {}, formatDateTime(match.starts_at)),
    h('p', {}, match.venue?.name || '', ' · ', modeLabel(match.players_per_team)),
    h('div', { class: 'btn-row' },
      h('span', { class: 'chip' }, `${groups.confirmed.length} confermati`),
      h('span', { class: 'chip' }, free ? `${free} posti liberi` : 'Completa'),
      groups.waitlist.length > 0 && h('span', { class: 'chip chip--waitlist' }, `${groups.waitlist.length} in attesa`),
    ),
    rsvpControls({ supabase, match, userId: profile.id, onChange: refresh }),
    h('a', { class: 'small', href: `#/matches/${match.id}` }, 'Dettagli partita →'),
  );
}
