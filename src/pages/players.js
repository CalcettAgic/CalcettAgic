import { h } from '../lib/dom.js';
import {
  getAttributes, getLeaderboard, getPlayer, getPlayerHistory, listAllAttributeHistory, listAttributeHistory, listAttributes, listPlayerHighlights, listPlayerPresences, listPlayers,
  listWaitingRoster,
} from '../lib/api.js';
import { peekFlash } from '../lib/flash.js';
import { FOOT_LABELS, ROLE_LABELS, ROLE_SHORT, displayName } from '../lib/labels.js';
import { hasAttributes, overall } from '../lib/ratings.js';
import { formString, overallSeries, overallTrend } from '../lib/stats.js';
import { championCard } from '../components/championCard.js';
import { championUrl } from '../lib/champion.js';
import { avatar } from '../components/avatar.js';
import { highlightGrid } from '../components/highlights.js';
import { overallChart } from '../components/overallChart.js';
import { pesPanel } from '../components/pesPanel.js';
import { presenceGrid } from '../components/presenceGrid.js';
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

  // Colleghi gia' nell'elenco che non hanno ancora fatto il primo accesso: hanno solo il campioncino, che si apre in una pagina a parte.
  const waitingRow = (entry) => h('li', {},
    h('a', { class: 'member member--link member--waiting', href: `#/waiting/${entry.id}` },
      h('span', { class: 'ovr-trend' }, overallBadge(entry.attributes, entry.preferred_role)),
      avatar({ full_name: entry.full_name, champion_path: entry.champion_path }, 40),
      h('div', { class: 'member__info' },
        h('strong', {}, entry.full_name),
        h('span', { class: 'muted small' }, 'Vedi la scheda')),
      roleChip(entry.preferred_role)));

  return h('section', { class: 'stack' },
    h('h1', {}, `Giocatori (${players.length})`),
    profile.app_role === 'admin' && unrated > 0
      && h('p', { class: 'notice' }, `${unrated} giocatori da valutare: apri la scheda e usa "Modifica valutazioni".`),
    h('ul', { class: 'member-list member-list--tiles card' }, sorted.map((p) =>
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
      h('h2', {}, `🆕 In arrivo (${waiting.length})`),
      h('p', { class: 'muted small' }, 'Colleghi già nell\'elenco: al primo accesso entrano in squadra e compaiono qui sopra. Intanto puoi vedere il loro campioncino.'),
      h('ul', { class: 'member-list member-list--tiles card' }, waiting.map(waitingRow))),
  );
}

// Scheda di un collega che non ha ancora fatto il primo accesso: solo il campioncino (e la carta, se è già stato valutato).
export async function waitingPage({ supabase, params }) {
  const waiting = await listWaitingRoster(supabase).catch(() => []);
  const entry = waiting.find((e) => e.id === params.id);
  if (!entry) {
    return h('section', { class: 'stack' },
      h('a', { class: 'muted small', href: '#/players' }, '← Giocatori'),
      h('p', { class: 'alert' }, 'Questo collega ha già fatto il primo accesso: lo trovi tra i giocatori.'));
  }
  const attrs = entry.attributes;
  const hasChampion = Boolean(championUrl(entry.champion_path));
  return h('section', { class: 'stack' },
    h('a', { class: 'muted small', href: '#/players' }, '← Giocatori'),
    h('div', { class: 'player-grid' },
      h('div', { class: 'player-col player-col--side' },
        hasChampion ? championCard(entry, attrs) : playerCard(entry, attrs),
        hasChampion && hasAttributes(attrs) && h('div', { class: 'fut-wrap' }, playerCard(entry, attrs))),
      h('div', { class: 'player-col player-col--main' },
        h('div', { class: 'card' },
          h('div', { class: 'profile-head' }, h('h1', {}, entry.full_name)),
          h('div', { class: 'profile-tags' },
            roleChip(entry.preferred_role),
            entry.foot && h('span', { class: 'chip', title: 'Piede preferito' }, `Piede ${FOOT_LABELS[entry.foot].toLowerCase()}`)),
          h('p', { class: 'muted' }, 'Non ha ancora fatto il primo accesso: appena entra, questa scheda diventa sua.'),
          pesPanel({ player: entry, attrs })))));
}

export async function playerPage({ supabase, profile, params, embedded = false }) {
  const [p, attrs, board, history, attrHistory, highlights, presences] = await Promise.all([
    getPlayer(supabase, params.id), getAttributes(supabase, params.id),
    getLeaderboard(supabase), getPlayerHistory(supabase, params.id), listAttributeHistory(supabase, params.id),
    listPlayerHighlights(supabase, params.id).catch(() => []),
    listPlayerPresences(supabase, params.id).catch(() => []),
  ]);
  if (!p) return h('p', { class: 'alert' }, 'Giocatore non trovato.');

  // Le statistiche aggregate esistono solo per i giocatori attivi (un ex membro non compare nelle classifiche).
  const stats = board.find((s) => s.player_id === p.id) || null;
  const series = overallSeries(attrHistory, p.preferred_role || 'MID');
  const form = formString(history);
  const trend = overallTrend(series);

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
  // Una sola griglia a due colonne: a sinistra le carte (campioncino + carta tecnica), a destra la scheda del profilo e le card.
  // Sul telefono diventa una colonna con l'ordine: carta del campioncino, scheda, carta tecnica, card.
  const profileCard = h('div', { class: 'card' },
    h('div', { class: 'profile-head' },
      h('h1', {}, p.full_name),
      p.nickname && h('span', { class: 'profile-head__nick' }, `"${p.nickname}"`)),
    p.tagline && h('p', { class: 'tagline' }, `“${p.tagline}”`),
    h('div', { class: 'profile-tags' },
      roleChip(p.preferred_role),
      (p.secondary_roles || []).map((r) => h('span', { class: 'chip', title: ROLE_LABELS[r] }, `+ ${ROLE_SHORT[r]}`)),
      p.foot && h('span', { class: 'chip', title: 'Piede preferito' }, `Piede ${FOOT_LABELS[p.foot].toLowerCase()}`)),
    (trend || form.length > 0) && h('div', { class: 'profile-meta' },
      trend && h('p', { class: 'trend-line' }, h('span', { class: 'muted small' }, 'Overall '), trendBadge(trend),
        h('span', { class: 'muted small' }, trend.since === 'month' ? ' negli ultimi 30 giorni' : ' dalla prima valutazione')),
      form.length > 0 && h('p', { class: 'form-strip', 'aria-label': 'Ultime partite' },
        h('span', { class: 'muted small' }, 'Ultime partite '), form.map((l) => h('span', { class: `result-badge result-badge--${l}` }, l)))),
    pesPanel({ player: p, attrs }),
    attrs && h('p', { class: 'muted small' }, `Ultima valutazione: ${new Date(attrs.updated_at).toLocaleDateString('it-IT')}`),
    h('div', { class: 'btn-row' },
      isMe && h('a', { class: 'btn', href: '#/profile' }, 'Modifica il mio profilo'),
      profile.app_role === 'admin' && !isMe && h('a', { class: 'btn', href: `#/players/${p.id}/edit` }, 'Modifica profilo'),
      profile.app_role === 'admin' && h('a', { class: 'btn btn--primary', href: `#/players/${p.id}/ratings` }, 'Modifica valutazioni')));

  return h('section', { class: 'stack' },
    !embedded && h('a', { class: 'muted small', href: '#/players' }, '← Giocatori'),
    flash && h('p', { class: 'notice', role: 'status' }, flash),
    h('div', { class: 'player-grid' },
      h('div', { class: 'player-col player-col--side' },
        hasChampion ? championCard(p, attrs) : playerCard(p, attrs),
        hasChampion && h('div', { class: 'fut-wrap' }, playerCard(p, attrs))),
      h('div', { class: 'player-col player-col--main' }, profileCard,
        h('div', { class: 'card' }, h('h2', {}, 'Presenze'), presenceGrid({ rows: presences, playerId: p.id })),
        lowerCards)),
  );
}
