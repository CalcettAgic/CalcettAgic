import { h } from '../lib/dom.js';
import { listPastMatches, listUpcomingMatches } from '../lib/api.js';
import { matchCard } from '../components/matchCard.js';

const MONTH = new Intl.DateTimeFormat('it-IT', { month: 'long', year: 'numeric' });

export async function matchesPage({ supabase, profile }) {
  const [upcoming, past] = await Promise.all([listUpcomingMatches(supabase), listPastMatches(supabase)]);
  const viewer = profile.status === 'viewer';
  const card = (m) => matchCard(m, profile.id, { viewer });

  const upcomingPanel = upcoming.length
    ? h('div', { class: 'grid' }, upcoming.map(card))
    : h('div', { class: 'card empty-state' },
      h('p', {}, '⚽ Nessuna partita in programma.'),
      !viewer && h('a', { class: 'btn btn--primary', href: '#/matches/new' }, '+ Organizza una partita'));

  // Le partite passate sono raggruppate per mese, dalla più recente.
  const months = [];
  for (const m of past) {
    const label = MONTH.format(new Date(m.starts_at));
    const last = months[months.length - 1];
    if (last?.label === label) last.items.push(m); else months.push({ label, items: [m] });
  }
  const pastPanel = past.length
    ? h('div', { class: 'stack' }, months.map(({ label, items }) => h('div', { class: 'month' },
      h('h2', { class: 'month__title' }, label),
      h('div', { class: 'grid' }, items.map(card)))))
    : h('p', { class: 'muted' }, 'Nessuna partita giocata.');

  const panels = { upcoming: upcomingPanel, past: pastPanel };
  const tabs = {};
  const show = (name) => {
    for (const key of Object.keys(panels)) {
      panels[key].hidden = key !== name;
      tabs[key].classList.toggle('is-active', key === name);
      tabs[key].setAttribute('aria-selected', String(key === name));
    }
  };
  const tab = (name, label, count) => {
    tabs[name] = h('button', { type: 'button', class: 'tab', role: 'tab' }, label, h('span', { class: 'tab__count' }, String(count)));
    tabs[name].addEventListener('click', () => show(name));
    return tabs[name];
  };

  const root = h('section', { class: 'stack' },
    h('div', { class: 'page-head' },
      h('h1', {}, 'Partite'),
      !viewer && h('a', { class: 'btn btn--primary', href: '#/matches/new' }, '+ Nuova partita'),
    ),
    h('div', { class: 'tabs', role: 'tablist' }, tab('upcoming', 'Prossime', upcoming.length), tab('past', 'Passate', past.length)),
    upcomingPanel,
    pastPanel,
  );
  show(upcoming.length || !past.length ? 'upcoming' : 'past');
  return root;
}
