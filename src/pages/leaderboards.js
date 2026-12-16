import { h } from '../lib/dom.js';
import { loadEntries } from '../lib/entries.js';
import { BOARDS, FUN_BOARDS, buildBoards, medal } from '../lib/stats.js';
import { avatar } from '../components/avatar.js';
import { overallTier } from '../lib/ratings.js';

export function boardCard(board, { me, empty = 'Ancora nessun dato.' } = {}) {
  return h('div', { class: 'card board' },
    h('h2', { class: 'board__title' }, h('span', { class: 'board__icon', 'aria-hidden': 'true' }, board.icon), board.title),
    board.rows.length
      ? h('ol', { class: 'board__list' }, board.rows.map((row) =>
        h('li', { class: `board__row board__row--${row.rank <= 3 ? row.rank : 'n'} ${row.entry.profile.id === me ? 'is-me' : ''}` },
          h('span', { class: 'board__rank' }, medal(row.rank)),
          avatar(row.entry.profile, row.rank === 1 ? 34 : 28),
          h('a', { class: 'board__name', href: `#/players/${row.entry.profile.id}` }, row.entry.name),
          row.note && h('span', { class: 'muted small' }, row.note),
          h('strong', { class: 'board__value' }, row.value))))
      : h('p', { class: 'muted' }, empty));
}

// Podio dei primi tre dell'Overall: secondo a sinistra, primo al centro e piu' alto, terzo a destra.
export function podium(board, { me } = {}) {
  const top = (board?.rows || []).filter((row) => row.rank <= 3).slice(0, 3);
  if (top.length === 0) return null;
  // Con tre posti il primo sta al centro; con meno (o con pari merito) si mostrano in ordine.
  const places = top.length === 3 ? [top[1], top[0], top[2]] : top;
  return h('section', { class: 'podium', 'aria-label': 'Podio dell\'Overall' },
    places.map((row) => h('a', {
      class: `podium__place podium__place--${row.rank} ${row.entry.profile.id === me ? 'is-me' : ''}`, href: `#/players/${row.entry.profile.id}`,
    },
    h('span', { class: 'podium__medal', 'aria-hidden': 'true' }, medal(row.rank)),
    avatar(row.entry.profile, row.rank === 1 ? 72 : 56),
    h('strong', { class: 'podium__name' }, row.entry.name),
    h('span', { class: `ovr ovr--${overallTier(Number(row.value))}` }, row.value),
    h('span', { class: 'podium__step' }))));
}

export async function leaderboardsPage({ supabase, profile }) {
  const entries = await loadEntries(supabase);
  const played = entries.reduce((max, e) => Math.max(max, e.stats.games), 0);
  const boards = buildBoards(entries, BOARDS);
  const overallBoard = boards.find((b) => b.id === 'overall');

  return h('section', { class: 'stack' },
    h('h1', {}, 'Classifiche'),
    podium(overallBoard, { me: profile.id }),
    played === 0 && h('p', { class: 'notice' },
      'Le classifiche basate sulle partite si riempiono dopo la prima partita con risultato. Quelle sulle doti (Overall, ruoli) sono già attive.'),
    h('div', { class: 'grid grid--boards' }, boards.map((b) => boardCard(b, { me: profile.id }))),
    h('h2', { class: 'section-title' }, '😄 Riconoscimenti scherzosi'),
    h('p', { class: 'muted small' }, 'Calcolati sui dati reali: si vince senza volerlo.'),
    h('div', { class: 'grid grid--boards' }, buildBoards(entries, FUN_BOARDS).map((b) => boardCard(b, { me: profile.id }))),
    h('p', { class: 'muted small' }, "Classifiche di sempre. Le medie voto contano solo da partite chiuse e con almeno 3 voti per giocatore."),
  );
}
