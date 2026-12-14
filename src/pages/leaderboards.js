import { h } from '../lib/dom.js';
import { loadEntries } from '../lib/entries.js';
import { BOARDS, FUN_BOARDS, buildBoards, medal } from '../lib/stats.js';
import { avatar } from '../components/avatar.js';

export function boardCard(board, { me, empty = 'Ancora nessun dato.' } = {}) {
  return h('div', { class: 'card board' },
    h('h2', { class: 'board__title' }, h('span', { 'aria-hidden': 'true' }, board.icon), ` ${board.title}`),
    board.rows.length
      ? h('ol', { class: 'board__list' }, board.rows.map((row) =>
        h('li', { class: `board__row board__row--${row.rank <= 3 ? row.rank : 'n'} ${row.entry.profile.id === me ? 'is-me' : ''}` },
          h('span', { class: 'board__rank' }, medal(row.rank)),
          avatar(row.entry.profile, 28),
          h('a', { class: 'board__name', href: `#/players/${row.entry.profile.id}` }, row.entry.name),
          row.note && h('span', { class: 'muted small' }, row.note),
          h('strong', { class: 'board__value' }, row.value))))
      : h('p', { class: 'muted' }, empty));
}

export async function leaderboardsPage({ supabase, profile }) {
  const entries = await loadEntries(supabase);
  const played = entries.reduce((max, e) => Math.max(max, e.stats.games), 0);

  return h('section', { class: 'stack' },
    h('h1', {}, 'Classifiche'),
    played === 0 && h('p', { class: 'notice' },
      'Le classifiche basate sulle partite si riempiono dopo la prima partita con risultato. Quelle sulle doti (Overall, ruoli) sono già attive.'),
    h('div', { class: 'grid grid--boards' }, buildBoards(entries, BOARDS).map((b) => boardCard(b, { me: profile.id }))),
    h('h2', {}, '😄 Riconoscimenti scherzosi'),
    h('p', { class: 'muted small' }, 'Calcolati sui dati reali: si vince senza volerlo.'),
    h('div', { class: 'grid grid--boards' }, buildBoards(entries, FUN_BOARDS).map((b) => boardCard(b, { me: profile.id }))),
    h('p', { class: 'muted small' }, "Classifiche di sempre. Le medie voto contano solo da partite chiuse e con almeno 3 voti per giocatore."),
  );
}
