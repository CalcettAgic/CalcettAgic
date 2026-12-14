import { h } from '../lib/dom.js';
import {
  adminSetMatchVideo, cancelMatch, finalizeMatch, getMatch, getMatchSummary, listAttributes, listHighlights, organizerAction, setPlayersPerTeam,
} from '../lib/api.js';
import { driveFolderUrl } from '../lib/drive.js';
import { peekFlash } from '../lib/flash.js';
import { displayName, formatDateTime, formatTime } from '../lib/labels.js';
import { confirmedPlayers, savedLineup } from '../lib/lineup.js';
import { canManage, capacity, groupAttendances, modeLabel, upgradeSuggestion } from '../lib/matches.js';
import { canEnterResult, isInRoster, matchPhase } from '../lib/results.js';
import { normalizeRotation } from '../lib/rotation.js';
import { avatar } from '../components/avatar.js';
import { gkRotation } from '../components/gkRotation.js';
import { highlightGrid } from '../components/highlights.js';
import { pitch } from '../components/pitch.js';
import { resultCard } from '../components/resultCard.js';
import { myAttendance, rsvpControls } from '../components/rsvp.js';
import { teamComparison } from '../components/teamComparison.js';
import { errorBox, roleChip } from '../components/ui.js';

const ROW_ACTIONS = {
  confirmed: [['demote', 'In attesa'], ['remove', 'Rimuovi']],
  waitlist: [['promote', 'Promuovi'], ['remove', 'Rimuovi']],
  maybe: [['remove', 'Rimuovi']],
  declined: [],
};

export async function matchDetailPage({ supabase, profile, params, refresh }) {
  const [match, attributes, highlights] = await Promise.all([
    getMatch(supabase, params.id),
    listAttributes(supabase),
    listHighlights(supabase, { matchId: params.id }).catch(() => []),
  ]);
  if (!match) return h('p', { class: 'alert' }, 'Partita non trovata.');

  // Votazioni scadute ma partita non ancora chiusa: la chiusura (idempotente) la avvia chi apre la pagina.
  if (matchPhase(match) === 'closing') {
    try {
      await finalizeMatch(supabase, match.id);
      return matchDetailPage({ supabase, profile, params, refresh });
    } catch {
      // Se fallisce (es. rete), la pagina mostra comunque lo stato "in chiusura".
    }
  }

  const phase = matchPhase(match);
  const summary = match.result_at ? await getMatchSummary(supabase, match.id) : null;
  const groups = groupAttendances(match.attendances);
  const manager = canManage(match, profile);
  const error = errorBox();
  const flash = peekFlash();

  async function act(fn, button) {
    button.disabled = true;
    try {
      await fn();
      refresh();
    } catch (err) {
      error.show(err.message);
      button.disabled = false;
    }
  }

  const playerRow = (attendance, index) => {
    const p = attendance.player;
    return h('li', { class: 'member' },
      attendance.status === 'waitlist' && h('span', { class: 'queue-pos' }, `${index + 1}°`),
      avatar(p, 36),
      h('div', { class: 'member__info' },
        p ? h('a', { href: `#/players/${p.id}` }, displayName(p)) : h('span', { class: 'muted' }, 'Ex membro')),
      roleChip(p?.preferred_role),
      manager && h('div', { class: 'member__actions' }, ROW_ACTIONS[attendance.status].map(([action, label]) => {
        const button = h('button', { type: 'button', class: `btn btn--sm ${action === 'promote' ? 'btn--primary' : 'btn--ghost'}` }, label);
        button.addEventListener('click', () => act(() => organizerAction(supabase, match.id, attendance.player_id, action), button));
        return button;
      })),
    );
  };

  const section = (title, items, empty) => h('div', { class: 'card' },
    h('h2', {}, title),
    items.length ? h('ul', { class: 'member-list' }, items.map(playerRow)) : h('p', { class: 'muted' }, empty));

  const mapsUrl = match.venue?.maps_url?.startsWith('https://') ? match.venue.maps_url : null;
  const players = confirmedPlayers(match, attributes);
  const canVote = phase === 'voting' && isInRoster(match, profile.id);
  const resultActions = h('div', { class: 'btn-row' },
    canVote && h('a', { class: 'btn btn--primary', href: `#/matches/${match.id}/vote` }, '🗳️ Vota giocatori e MVP'),
    canEnterResult(match, profile) && match.result_at
      && h('a', { class: 'btn btn--ghost', href: `#/matches/${match.id}/result` }, 'Correggi risultato'));

  const awaiting = phase === 'awaiting_result' && h('div', { class: 'card card--accent' },
    h('h2', {}, '⏱️ Partita iniziata'),
    canEnterResult(match, profile)
      ? [h('p', {}, 'Inserisci il risultato: si apriranno le votazioni per 48 ore.'),
        h('a', { class: 'btn btn--primary', href: `#/matches/${match.id}/result` }, 'Inserisci risultato')]
      : h('p', { class: 'muted' }, "In attesa del risultato dall'organizzatore."));

  return h('section', { class: 'stack' },
    h('a', { class: 'muted small', href: '#/matches' }, '← Partite'),
    flash && h('p', { class: 'notice', role: 'status' }, flash),
    match.result_at && resultCard({ match, players, summary, phase, actions: resultActions }),
    awaiting,
    h('div', { class: `card card--rsvp is-${match.status === 'cancelled' ? 'cancelled' : myAttendance(match, profile.id) || 'none'}` },
      h('h1', {}, formatDateTime(match.starts_at)),
      match.status === 'cancelled' && h('p', {}, h('span', { class: 'chip chip--declined' }, 'Partita annullata')),
      h('dl', { class: 'facts' },
        h('dt', {}, 'Campo'), h('dd', {}, match.venue?.name || '-',
          match.venue?.address && h('span', { class: 'muted' }, ` – ${match.venue.address}`),
          mapsUrl && h('a', { href: mapsUrl, target: '_blank', rel: 'noopener noreferrer', class: 'maps-link' }, 'Apri in Maps')),
        h('dt', {}, 'Orario'), h('dd', {}, `${formatTime(match.starts_at)} – ${formatTime(match.ends_at)}`),
        h('dt', {}, 'Modalità'), h('dd', {}, `${modeLabel(match.players_per_team)} (${capacity(match.players_per_team)} posti)`),
        h('dt', {}, 'Scadenza conferme'), h('dd', {}, formatDateTime(match.rsvp_deadline)),
        h('dt', {}, 'Organizzatore'), h('dd', {}, displayName(match.creator)),
        match.notes && h('dt', {}, 'Note'), match.notes && h('dd', { class: 'pre' }, match.notes),
      ),
      !match.result_at && rsvpControls({ supabase, match, userId: profile.id, onChange: refresh }),
    ),
    manager && organizerPanel({ supabase, match, groups, act }),
    videoCard({ supabase, match, highlights, isAdmin: profile.app_role === 'admin', act }),
    error,
    match.status === 'scheduled' && teamsSection({ match, attributes, manager }),
    section(`Confermati (${groups.confirmed.length}/${capacity(match.players_per_team)})`, groups.confirmed, 'Ancora nessuno.'),
    section(`Lista d'attesa (${groups.waitlist.length})`, groups.waitlist, 'Nessuno in attesa.'),
    section(`Forse (${groups.maybe.length})`, groups.maybe, 'Nessuno.'),
    section(`Non partecipano (${groups.declined.length})`, groups.declined, 'Nessuno.'),
  );
}

// Video della partita: cartella Drive con la registrazione completa + gli highlights collegati. Il link lo imposta solo un admin.
function videoCard({ supabase, match, highlights, isAdmin, act }) {
  const folder = driveFolderUrl(match.video_folder_id);
  if (!folder && highlights.length === 0 && !isAdmin) return null;

  const input = h('input', {
    type: 'text', placeholder: 'Link della cartella Drive con la registrazione', 'aria-label': 'Link cartella Drive',
    value: folder || '',
  });
  const save = h('button', { type: 'button', class: 'btn btn--sm' }, 'Salva link');
  save.addEventListener('click', () => act(() => adminSetMatchVideo(supabase, match.id, input.value), save));

  return h('div', { class: 'card' },
    h('h2', {}, '🎬 Video'),
    folder && h('p', {}, h('a', { class: 'btn btn--primary', href: folder, target: '_blank', rel: 'noopener noreferrer' }, 'Guarda la partita intera su Drive')),
    highlights.length > 0 && highlightGrid(highlights),
    !folder && highlights.length === 0 && h('p', { class: 'muted' }, 'Nessun video per questa partita.'),
    isAdmin && h('div', { class: 'video-link' }, input, save));
}

function teamsSection({ match, attributes, manager }) {
  const players = confirmedPlayers(match, attributes);
  const lineup = savedLineup(match, players);
  const stale = !lineup && (match.match_teams || []).length > 0;
  const compose = manager && players.length >= 4
    && h('a', { class: 'btn btn--primary', href: `#/matches/${match.id}/teams` }, lineup ? 'Modifica squadre' : 'Componi squadre');

  if (!lineup) {
    return h('div', { class: 'card' },
      h('h2', {}, 'Squadre'),
      h('p', { class: 'muted' }, stale
        ? 'I confermati sono cambiati: le squadre vanno ricomposte.'
        : players.length >= 4 ? 'Squadre non ancora composte.' : 'Servono almeno 4 confermati per comporre le squadre.'),
      compose);
  }

  return h('div', { class: 'card' },
    h('div', { class: 'page-head' }, h('h2', {}, 'Squadre'), compose),
    h('div', { class: 'teams-layout' },
      pitch({ a: lineup.a, b: lineup.b, formationA: lineup.formationA, formationB: lineup.formationB }),
      h('div', { class: 'stack' },
        teamComparison(lineup.a, lineup.b),
        h('div', { class: 'grid grid--2' },
          gkRotation({ side: 'A', team: lineup.a, rotation: normalizeRotation(lineup.a, lineup.rotationA) }),
          gkRotation({ side: 'B', team: lineup.b, rotation: normalizeRotation(lineup.b, lineup.rotationB) })))),
  );
}

function organizerPanel({ supabase, match, groups, act }) {
  const next = upgradeSuggestion(match.players_per_team, groups.confirmed.length, groups.waitlist.length);

  const upgrade = next && h('button', { type: 'button', class: 'btn btn--primary' }, `Passa a ${modeLabel(next)}`);
  upgrade?.addEventListener('click', () => act(() => setPlayersPerTeam(supabase, match.id, next), upgrade));

  const cancel = h('button', { type: 'button', class: 'btn btn--danger' }, 'Annulla partita');
  cancel.addEventListener('click', () => {
    if (window.confirm('Annullare la partita? L\'operazione non si può annullare.')) act(() => cancelMatch(supabase, match.id), cancel);
  });

  return h('div', { class: 'card card--accent' },
    h('h2', {}, 'Gestione organizzatore'),
    next && h('p', { class: 'notice' },
      `Ci sono ${groups.waitlist.length} giocatori in lista d'attesa: potete passare a ${modeLabel(next)}. `,
      'Dopo il cambio, promuovi tu chi entra.'),
    h('div', { class: 'btn-row' },
      upgrade,
      h('a', { class: 'btn', href: `#/matches/${match.id}/edit` }, 'Modifica'),
      cancel),
  );
}
