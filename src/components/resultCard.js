import { h } from '../lib/dom.js';
import { MIN_RATINGS_FOR_AVERAGE, timeLeft } from '../lib/results.js';
import { avatar } from './avatar.js';
import { qualityMeter } from './qualityMeter.js';

// Tabellone con marcatori, MVP e medie voto (solo aggregati).
export function resultCard({ match, players, summary, phase, actions }) {
  const byId = new Map(players.map((p) => [p.id, p]));
  const teamOf = (id) => (match.match_teams || []).find((t) => t.player_id === id)?.team;
  const name = (id) => byId.get(id)?.name || 'Ex membro';

  const scorers = (side) => (match.match_player_stats || []).flatMap((s) => {
    const items = [];
    if (s.goals > 0 && teamOf(s.player_id) === side) items.push(`⚽ ${name(s.player_id)}${s.goals > 1 ? ` ×${s.goals}` : ''}`);
    if (s.own_goals > 0 && teamOf(s.player_id) !== side) items.push(`⚽ ${name(s.player_id)} (AG)${s.own_goals > 1 ? ` ×${s.own_goals}` : ''}`);
    return items;
  });

  const winner = match.score_a > match.score_b ? 'A' : match.score_b > match.score_a ? 'B' : null;
  const mvp = match.mvp_id && byId.get(match.mvp_id);
  const stats = new Map((summary?.players || []).map((p) => [p.player_id, p]));

  const status = {
    voting: `🗳️ Votazioni aperte: chiusura tra ${timeLeft(match.ratings_close_at)}, o appena votano tutti · hanno votato ${summary?.voters ?? 0} su ${summary?.roster ?? 0}. Medie e MVP alla chiusura.`,
    closing: '⏳ Chiusura delle votazioni in corso…',
    finalized: '✅ Partita chiusa',
  }[phase];

  const averages = [...players]
    .map((p) => ({ p, s: stats.get(p.id) }))
    .sort((x, y) => (Number(y.s?.overall) || 0) - (Number(x.s?.overall) || 0));

  return h('div', { class: 'card result' },
    h('div', { class: 'scoreboard' },
      h('div', { class: `scoreboard__side ${winner === 'A' ? 'is-winner' : ''}` },
        h('span', { class: 'scoreboard__team scoreboard__team--a' }, 'Squadra A'),
        h('ul', { class: 'scorers' }, scorers('A').map((s) => h('li', {}, s)))),
      h('div', { class: 'scoreboard__score' }, `${match.score_a} – ${match.score_b}`),
      h('div', { class: `scoreboard__side scoreboard__side--b ${winner === 'B' ? 'is-winner' : ''}` },
        h('span', { class: 'scoreboard__team scoreboard__team--b' }, 'Squadra B'),
        h('ul', { class: 'scorers' }, scorers('B').map((s) => h('li', {}, s))))),
    status && h('p', { class: 'result__status' }, status),
    actions,
    phase === 'finalized' && h('div', { class: 'mvp-banner' },
      mvp
        ? [avatar(mvp, 56), h('div', {},
          h('span', { class: 'mvp-banner__label' }, '🏆 MVP della partita'),
          h('strong', { class: 'mvp-banner__name' }, mvp.name),
          h('span', { class: 'muted small' }, `${stats.get(mvp.id)?.mvp_votes ?? 0} voti`))]
        : h('span', { class: 'muted' }, '🏆 Nessun MVP (nessun voto o voti pari)')),
    phase === 'finalized' && qualityMeter(match.match_quality),
    phase === 'finalized' && (summary?.feedback?.intensity != null || summary?.feedback?.fun != null) && h('p', { class: 'muted' },
      [summary.feedback.intensity != null && `Intensità ${summary.feedback.intensity}/5 (${summary.feedback.intensity_count})`,
        summary.feedback.fun != null && `Divertimento ${summary.feedback.fun}/5 (${summary.feedback.fun_count})`]
        .filter(Boolean).join(' · ')),
    phase === 'finalized' && summary && h('details', { class: 'ratings-table', open: true },
      h('summary', {}, 'Medie voto'),
      h('p', { class: 'muted small' }, `È il voto medio (da 1 a 10) preso da ogni giocatore. La media compare con almeno ${MIN_RATINGS_FOR_AVERAGE} voti e solo allora cambiano le sue valutazioni. I voti singoli restano segreti.`),
      h('ul', { class: 'member-list' }, averages.map(({ p, s }) => {
        const enough = s?.overall != null;
        return h('li', { class: 'member' },
          h('span', { class: `roster__dot roster__dot--${teamOf(p.id)}` }),
          h('span', { class: 'member__info' }, p.name),
          phase === 'finalized' && s?.mvp_votes ? h('span', { class: 'chip' }, `🏆 ${s.mvp_votes}`) : null,
          enough
            ? h('span', { class: 'rating-avg', title: 'Voto medio' }, Number(s.overall).toFixed(1))
            : h('span', { class: 'muted small' }, p.isGuest ? 'esterno: non si vota' : `servono ${MIN_RATINGS_FOR_AVERAGE} voti`),
          !p.isGuest && h('span', { class: 'muted small' }, `${s?.ratings ?? 0} voti`));
      }))),
  );
}
