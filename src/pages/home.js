import { h } from '../lib/dom.js';
import { avatar } from '../components/avatar.js';
import { highlightGrid } from '../components/highlights.js';
import { qualityMeter } from '../components/qualityMeter.js';
import { listHighlights, listRecentResults, listUpcomingMatches, finalizeMatch } from '../lib/api.js';
import { loadEntries } from '../lib/entries.js';
import { displayName, formatDateTime } from '../lib/labels.js';
import { capacity, groupAttendances, modeLabel, myStatus } from '../lib/matches.js';
import { matchPhase } from '../lib/results.js';
import { BOARDS, buildBoards, winRate } from '../lib/stats.js';
import { boardCard } from './leaderboards.js';
import { rsvpControls } from '../components/rsvp.js';
import { roleChip } from '../components/ui.js';
import { dateTile } from '../components/dateTile.js';
import { currentMvpProfile } from '../lib/currentMvp.js';

const HOME_BOARDS = ['overall', 'scorer', 'mvp'];

// Esito per chi guarda: V / P / S, oppure null se non ha giocato.
function outcomeFor(match, userId) {
  const team = (match.match_teams || []).find((t) => t.player_id === userId)?.team;
  if (!team) return null;
  const diff = team === 'A' ? match.score_a - match.score_b : match.score_b - match.score_a;
  return diff > 0 ? 'V' : diff < 0 ? 'S' : 'P';
}

export async function homePage({ supabase, profile, refresh }) {
  const viewer = profile.status === 'viewer';
  // Le partite con votazioni scadute si chiudono qui (operazione idempotente), così MVP e medie compaiono subito.
  let recent = await listRecentResults(supabase, 5);
  const closing = viewer ? [] : recent.filter((m) => matchPhase(m) === 'closing');
  if (closing.length) {
    await Promise.allSettled(closing.map((m) => finalizeMatch(supabase, m.id)));
    recent = await listRecentResults(supabase, 5);
  }
  const [upcoming, entries, highlights] = await Promise.all([
    listUpcomingMatches(supabase), loadEntries(supabase, { withImprovement: false }),
    viewer ? [] : listHighlights(supabase, { limit: 2 }).catch(() => []),
  ]);
  const next = upcoming.find((m) => m.status === 'scheduled' && new Date(m.starts_at) > new Date());
  const mine = entries.find((e) => e.profile.id === profile.id);
  const role = viewer ? 'Spettatore' : profile.app_role === 'admin' ? 'Admin' : 'Giocatore';
  const boards = buildBoards(entries, BOARDS.filter((b) => HOME_BOARDS.includes(b.id)), 3);

  return h('section', { class: 'home' },
    h('div', { class: 'stack home__main' },
      h('div', { class: 'card player-card' },
        avatar(profile, 72),
        h('div', {},
          h('p', { class: 'muted small' }, 'Benvenuto'),
          h('h1', {}, profile.full_name || 'Giocatore'),
          profile.tagline && h('p', { class: 'tagline' }, `“${profile.tagline}”`),
          h('div', { class: 'btn-row' }, h('span', { class: 'chip' }, role), roleChip(profile.preferred_role)),
          viewer && h('p', { class: 'muted small' }, 'Accesso in sola lettura: puoi guardare partite, classifiche e giocatori.'),
          !viewer && !profile.preferred_role && h('a', { class: 'small', href: '#/profile' }, 'Completa il tuo profilo'),
        ),
      ),
      mvpStrip(),
      next ? nextMatchCard({ supabase, match: next, profile, refresh, viewer }) : h('div', { class: 'card' },
        h('h2', {}, 'Prossima partita'),
        h('p', { class: 'muted' }, 'Nessuna partita programmata.'),
        !viewer && h('a', { class: 'btn btn--primary', href: '#/matches/new' }, '+ Organizza una partita'),
      ),
      recent.length > 0 && lastMatchCard(recent[0]),
      highlights.length > 0 && h('div', { class: 'card' },
        h('h2', {}, '🎬 Ultimi highlights'),
        highlightGrid(highlights, { supabase, userId: profile.id }),
        h('a', { class: 'small', href: '#/highlights' }, 'Tutti gli highlights →')),
    ),
    h('div', { class: 'stack home__side' },
      mine && mine.stats.games > 0 && myStats(mine),
      h('div', { class: 'grid grid--boards' }, boards.map((b) => boardCard(b, { me: profile.id }))),
      h('p', {}, h('a', { href: '#/leaderboards' }, 'Tutte le classifiche →')),
      recent.length > 0 && recentResults(recent, profile.id),
    ),
  );
}

// L'MVP del momento, in evidenza fino all'inizio della prossima partita.
function mvpStrip() {
  const mvp = currentMvpProfile();
  if (!mvp) return null;
  return h('a', { class: 'card mvp-strip', href: `#/players/${mvp.id}` },
    avatar(mvp, 52),
    h('div', {},
      h('p', { class: 'eyebrow' }, '👑 MVP dell\'ultima partita'),
      h('strong', { class: 'mvp-strip__name' }, displayName(mvp))));
}

function myStats(mine) {
  const s = mine.stats;
  const box = (label, value) => h('div', { class: 'stat' },
    h('strong', { class: 'stat__value' }, String(value)), h('span', { class: 'stat__label' }, label));
  return h('div', { class: 'card' },
    h('h2', {}, 'Le tue statistiche'),
    h('div', { class: 'stats-grid' },
      box('Partite', s.games), box('Vittorie', s.wins), box('% vittorie', `${winRate(s)}%`),
      box('Gol', s.goals), box('MVP', s.mvps), box('Overall', mine.overall ?? '–')),
    h('a', { class: 'small', href: `#/players/${mine.profile.id}` }, 'Vedi la tua scheda completa →'));
}

function nextMatchCard({ supabase, match, profile, refresh, viewer = false }) {
  const groups = groupAttendances(match.attendances);
  const free = Math.max(0, capacity(match.players_per_team) - groups.confirmed.length);
  const status = myStatus(match.attendances, profile.id) || 'none';

  return h('div', { class: `card card--rsvp is-${status}` },
    h('div', { class: 'next-head' },
      dateTile(match.starts_at),
      h('div', {},
        h('p', { class: 'eyebrow' }, 'Prossima partita'),
        h('h2', {}, formatDateTime(match.starts_at)),
        h('p', { class: 'muted' }, match.venue?.name || '', ' · ', modeLabel(match.players_per_team)))),
    h('div', { class: 'btn-row' },
      h('span', { class: 'chip' }, `${groups.confirmed.length} confermati`),
      h('span', { class: 'chip' }, free ? `${free} posti liberi` : 'Completa'),
      groups.waitlist.length > 0 && h('span', { class: 'chip chip--waitlist' }, `${groups.waitlist.length} in attesa`),
    ),
    !viewer && rsvpControls({ supabase, match, userId: profile.id, onChange: refresh }),
    h('a', { class: 'small', href: `#/matches/${match.id}` }, 'Dettagli partita →'),
  );
}

function lastMatchCard(match) {
  const winner = match.score_a > match.score_b ? 'A' : match.score_b > match.score_a ? 'B' : null;
  return h('a', { class: 'card last-match', href: `#/matches/${match.id}` },
    h('p', { class: 'muted small' }, `Ultima partita · ${formatDateTime(match.starts_at)}`),
    h('div', { class: 'last-match__score' },
      h('span', { class: `last-match__team ${winner === 'A' ? 'is-winner' : ''}` }, 'A'),
      h('strong', {}, `${match.score_a} – ${match.score_b}`),
      h('span', { class: `last-match__team ${winner === 'B' ? 'is-winner' : ''}` }, 'B')),
    match.mvp && h('div', { class: 'last-match__mvp' }, avatar(match.mvp, 32), h('span', {}, `🏆 MVP ${displayName(match.mvp)}`)),
    matchPhase(match) === 'voting' && h('p', { class: 'muted small' }, 'Votazioni in corso: MVP e medie alla chiusura.'),
    matchPhase(match) === 'closing' && h('p', { class: 'muted small' }, 'Votazioni chiuse: apri la partita per vedere MVP e medie.'),
    match.finalized_at && qualityMeter(match.match_quality));
}

function recentResults(matches, userId) {
  return h('div', { class: 'card' },
    h('h2', {}, 'Risultati recenti'),
    h('ul', { class: 'history' }, matches.map((m) => {
      const letter = outcomeFor(m, userId);
      return h('li', { class: 'history__item' },
        letter ? h('span', { class: `result-badge result-badge--${letter}`, title: 'Il tuo risultato' }, letter) : h('span', { class: 'result-badge result-badge--none' }, '–'),
        h('a', { href: `#/matches/${m.id}` }, formatDateTime(m.starts_at)),
        h('span', { class: 'history__score' }, `${m.score_a}–${m.score_b}`),
        m.match_quality != null && h('span', { class: 'muted small' }, `Match Quality ${m.match_quality}`));
    })));
}
