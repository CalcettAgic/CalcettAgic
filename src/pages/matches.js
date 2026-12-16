import { h } from '../lib/dom.js';
import { listPastMatches, listUpcomingMatches } from '../lib/api.js';
import { matchCard } from '../components/matchCard.js';

export async function matchesPage({ supabase, profile }) {
  const [upcoming, past] = await Promise.all([listUpcomingMatches(supabase), listPastMatches(supabase)]);

  const list = (matches, empty) => matches.length
    ? h('div', { class: 'grid' }, matches.map((m) => matchCard(m, profile.id)))
    : h('p', { class: 'muted' }, empty);

  return h('section', { class: 'stack' },
    h('div', { class: 'page-head' },
      h('h1', {}, 'Partite'),
      profile.status !== 'viewer' && h('a', { class: 'btn btn--primary', href: '#/matches/new' }, '+ Nuova partita'),
    ),
    h('h2', {}, 'Prossime'),
    list(upcoming, 'Nessuna partita programmata.'),
    h('h2', {}, 'Passate'),
    list(past, 'Nessuna partita giocata.'),
  );
}
