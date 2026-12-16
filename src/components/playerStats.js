import { h } from '../lib/dom.js';
import { formatDateTime } from '../lib/labels.js';
import { winRate } from '../lib/stats.js';
import { qualityLabel } from '../lib/stats.js';

const RESULT_LABELS = { V: 'Vittoria', P: 'Pareggio', S: 'Sconfitta' };

export const resultLetter = (entry) => {
  const mine = entry.team === 'A' ? entry.score_a : entry.score_b;
  const theirs = entry.team === 'A' ? entry.score_b : entry.score_a;
  return mine > theirs ? 'V' : mine < theirs ? 'S' : 'P';
};

const statBox = (label, value) => h('div', { class: 'stat' },
  h('strong', { class: 'stat__value' }, String(value)), h('span', { class: 'stat__label' }, label));

// Numeri del giocatore + ultime partite.
export function playerStats(stats, history) {
  const rating = stats.avg_rating != null ? Number(stats.avg_rating).toFixed(2) : '–';
  return h('div', { class: 'stack' },
    h('div', { class: 'stats-grid' },
      statBox('Partite', stats.games),
      statBox('Vittorie', stats.wins),
      statBox('Pareggi', stats.draws),
      statBox('Sconfitte', stats.losses),
      statBox('% vittorie', `${winRate(stats)}%`),
      statBox('Gol', stats.goals),
      statBox('Assist', stats.assists ?? 0),
      statBox('Autogol', stats.own_goals),
      Number(stats.gk_turns) > 0 && statBox('Gol subiti in porta', `${stats.conceded} in ${stats.gk_turns} ${Number(stats.gk_turns) === 1 ? 'turno' : 'turni'}`),
      statBox('MVP', stats.mvps),
      statBox('Media voto', rating)),
    h('h3', {}, 'Ultime partite'),
    history.length
      ? h('ul', { class: 'history' }, history.slice(0, 10).map((m) => {
        const letter = resultLetter(m);
        return h('li', { class: 'history__item' },
          h('span', { class: `result-badge result-badge--${letter}`, title: RESULT_LABELS[letter] }, letter),
          h('a', { href: `#/matches/${m.match_id}` }, formatDateTime(m.starts_at)),
          h('span', { class: 'history__score' }, `${m.score_a}–${m.score_b}`),
          m.goals > 0 && h('span', { class: 'chip' }, `⚽ ${m.goals}`),
          m.assists > 0 && h('span', { class: 'chip' }, `🅰️ ${m.assists}`),
          m.conceded != null && h('span', { class: 'chip' }, `🧤 ${m.conceded} subiti`),
          m.own_goals > 0 && h('span', { class: 'chip chip--declined' }, `AG ${m.own_goals}`),
          m.mvp && h('span', { class: 'chip chip--waitlist' }, '🏆 MVP'),
          m.rating != null && h('span', { class: 'chip' }, `Voto ${Number(m.rating).toFixed(1)}`),
          m.match_quality != null && h('span', { class: 'muted small', title: 'Match Quality' }, `${qualityLabel(m.match_quality)} (${m.match_quality})`));
      }))
      : h('p', { class: 'muted' }, 'Nessuna partita giocata.'));
}
