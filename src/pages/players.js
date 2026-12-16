import { h } from '../lib/dom.js';
import {
  getAttributes, getLeaderboard, getPlayer, getPlayerHistory, listAllAttributeHistory, listAttributeHistory, listAttributes, listPlayerHighlights, listPlayers,
  listWaitingRoster,
} from '../lib/api.js';
import { peekFlash } from '../lib/flash.js';
import { FOOT_LABELS, ROLE_LABELS, displayName } from '../lib/labels.js';
import { hasAttributes, overall } from '../lib/ratings.js';
import { formString, overallSeries, overallTrend } from '../lib/stats.js';
import { championCard } from '../components/championCard.js';
import { championUrl } from '../lib/champion.js';
import { avatar } from '../components/avatar.js';
import { highlightGrid } from '../components/highlights.js';
import { overallChart } from '../components/overallChart.js';
import { overallBadge, playerCard } from '../components/playerCard.js';
import { playerStats } from '../components/playerStats.js';
import { trendBadge } from '../components/trendBadge.js';
import { roleChip } from '../components/ui.js';

export async function playersPage({ supabase, profile }) {
  const [players, attributes, histories, waiting] = await Promise.all([
    listPlayers(supabase), listAttributes(supabase), listAllAttributeHistory(supabase).catch(() => new Map()),
    // Se la funzione non c'e' ancora (migrazione non eseguita) la sezione resta semplicemente nascosta.
    listWaitingRoster(supabase).catch(() => []),
  ]);
  const score = (p) => (hasAttributes(attributes[p.id]) ? overall(attributes[p.id], p.preferred_role) : -1);
  const sorted = [...players].sort((x, y) => score(y) - score(x) || x.full_name.localeCompare(y.full_name));
  const unrated = players.filter((p) => score(p) < 0).length;
  const trendOf = (p) => trendBadge(overallTrend(overallSeries(histories.get(p.id) || [], p.preferred_role || 'MID')));

  // Colleghi gia' nell'elenco che non hanno ancora fatto il primo accesso: non hanno una scheda, quindi niente link.
  const waitingRow = (entry) => h('li', {},
    h('div', { class: 'member member--waiting' },
      h('span', { class: 'ovr-trend' }, overallBadge(entry.attributes, entry.preferred_role)),
      avatar({ full_name: entry.full_name, champion_path: entry.champion_path }, 40),
      h('div', { class: 'member__info' },
        h('strong', {}, entry.full_name),
        h('span', { class: 'muted small' }, 'Non ha ancora fatto il primo accesso')),
      roleChip(entry.preferred_role)));

  return h('section', { class: 'stack' },
    h('h1', {}, `Giocatori (${players.length})`),
    profile.app_role === 'admin' && unrated > 0
      && h('p', { class: 'notice' }, `${unrated} giocatori da valutare: apri la scheda e usa "Modifica valutazioni".`),
    h('ul', { class: 'member-list card' }, sorted.map((p) =>
      h('li', {},
        h('a', { class: 'member member--link', href: `#/players/${p.id}` },
          h('span', { class: 'ovr-trend' }, overallBadge(attributes[p.id], p.preferred_role), trendOf(p)),
          avatar(p, 40),
          h('div', { class: 'member__info' },
            h('strong', {}, displayName(p)),
            p.tagline && h('span', { class: 'tagline small' }, `“${p.tagline}”`),
            p.foot && h('span', { class: 'muted small' }, `Piede ${FOOT_LABELS[p.foot].toLowerCase()}`)),
          roleChip(p.preferred_role),
        )))),
    waiting.length > 0 && h('div', { class: 'stack waiting-roster' },
      h('h2', {}, `Devono ancora entrare (${waiting.length})`),
      h('p', { class: 'muted small' }, 'Sono già nell\'elenco: al primo accesso scelgono il proprio nome e un admin li conferma. Poi compaiono qui sopra con la loro scheda.'),
      h('ul', { class: 'member-list card' }, waiting.map(waitingRow))),
  );
}

export async function playerPage({ supabase, profile, params, embedded = false }) {
  const [p, attrs, board, history, attrHistory, highlights] = await Promise.all([
    getPlayer(supabase, params.id), getAttributes(supabase, params.id),
    getLeaderboard(supabase), getPlayerHistory(supabase, params.id), listAttributeHistory(supabase, params.id),
    listPlayerHighlights(supabase, params.id).catch(() => []),
  ]);
  if (!p) return h('p', { class: 'alert' }, 'Giocatore non trovato.');

  // Le statistiche aggregate esistono solo per i giocatori attivi (un ex membro non compare nelle classifiche).
  const stats = board.find((s) => s.player_id === p.id) || null;
  const series = overallSeries(attrHistory, p.preferred_role || 'MID');
  const form = formString(history);
  const trend = overallTrend(series);

  const fact = (label, value) => [h('dt', {}, label), h('dd', {}, value || '-')];
  const isMe = p.id === profile.id;
  const flash = embedded ? null : peekFlash();
  const hasChampion = Boolean(championUrl(p.champion_path));
  const lowerCards = [
    h('div', { class: 'card' }, h('h2', {}, 'Andamento dell\'Overall'), overallChart(series)),
    (highlights.length > 0 || profile.app_role === 'admin') && h('div', { class: 'card' },
      h('h2', {}, '🎬 Highlights'),
      highlights.length
        ? highlightGrid(highlights, { showPlayers: false, supabase, userId: profile.id })
        : h('p', { class: 'muted' }, 'Ancora nessun highlight per questo giocatore.'),
      profile.app_role === 'admin' && h('a', { class: 'small', href: `#/highlights?player=${p.id}` }, 'Aggiungi un highlight →')),
    stats
      ? h('div', { class: 'card' }, h('h2', {}, 'Statistiche'), playerStats(stats, history))
      : h('div', { class: 'card' }, h('h2', {}, 'Statistiche'), h('p', { class: 'muted' }, 'Non disponibili: il giocatore non è più attivo.')),
  ];
  return h('section', { class: 'stack' },
    !embedded && h('a', { class: 'muted small', href: '#/players' }, '← Giocatori'),
    flash && h('p', { class: 'notice', role: 'status' }, flash),
    h('div', { class: 'player-layout' },
      hasChampion ? championCard(p, attrs) : playerCard(p, attrs),
      h('div', { class: 'card' },
        h('h1', {}, p.full_name),
        p.nickname && h('p', { class: 'muted' }, `"${p.nickname}"`),
        p.tagline && h('p', { class: 'tagline' }, `“${p.tagline}”`),
        trend && h('p', { class: 'trend-line' }, h('span', { class: 'muted small' }, 'Overall '), trendBadge(trend),
          h('span', { class: 'muted small' }, trend.since === 'month' ? ' negli ultimi 30 giorni' : ' dalla prima valutazione')),
        form.length > 0 && h('p', { class: 'form-strip', 'aria-label': 'Ultime partite' },
          h('span', { class: 'muted small' }, 'Ultime partite '), form.map((l) => h('span', { class: `result-badge result-badge--${l}` }, l))),
        h('dl', { class: 'facts' },
          fact('Ruolo preferito', ROLE_LABELS[p.preferred_role]),
          fact('Ruoli secondari', (p.secondary_roles || []).map((r) => ROLE_LABELS[r]).join(', ')),
          fact('Piede', FOOT_LABELS[p.foot]),
          fact('Ultima valutazione', attrs ? new Date(attrs.updated_at).toLocaleDateString('it-IT') : null),
        ),
        h('div', { class: 'btn-row' },
          isMe && h('a', { class: 'btn', href: '#/profile' }, 'Modifica il mio profilo'),
          profile.app_role === 'admin' && !isMe && h('a', { class: 'btn', href: `#/players/${p.id}/edit` }, 'Modifica profilo'),
          profile.app_role === 'admin' && h('a', { class: 'btn btn--primary', href: `#/players/${p.id}/ratings` }, 'Modifica valutazioni')),
      ),
    ),
    hasChampion
      ? h('div', { class: 'player-body' },
        h('div', { class: 'fut-wrap' }, playerCard(p, attrs)),
        h('div', { class: 'stack' }, lowerCards))
      : h('div', { class: 'stack' }, lowerCards),
  );
}
