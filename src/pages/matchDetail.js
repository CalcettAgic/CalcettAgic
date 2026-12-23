import { h } from '../lib/dom.js';
import {
  adminDeleteMatch, adminReopenMatch, adminCloseVoting, adminSetMatchVideo, cancelMatch, finalizeMatch, getMatch, getMatchSummary, listAttributes,
  listHighlights, listMatchPhotos, listPlayers, organizerAction, removeMatchGuest, removePhotoFiles, setPlayersPerTeam,
} from '../lib/api.js';
import { driveFolderUrl } from '../lib/drive.js';
import { peekFlash } from '../lib/flash.js';
import { isGuest } from '../lib/guests.js';
import { displayName, formatDateTime, formatTime } from '../lib/labels.js';
import { confirmedPlayers, savedLineup } from '../lib/lineup.js';
import { canManage, capacity, groupAttendances, modeLabel, upgradeSuggestion } from '../lib/matches.js';
import { canEnterResult, isInRoster, matchPhase } from '../lib/results.js';
import { normalizeRotation } from '../lib/rotation.js';
import { avatar } from '../components/avatar.js';
import { dateTile } from '../components/dateTile.js';
import { fold } from '../components/fold.js';
import { gkRotation } from '../components/gkRotation.js';
import { guestForm } from '../components/guestForm.js';
import { photoGallery, photoUploader } from '../components/photoGallery.js';
import { highlightGrid } from '../components/highlights.js';
import { pitch } from '../components/pitch.js';
import { openPlayerSheet } from '../components/playerSheet.js';
import { resultCard } from '../components/resultCard.js';
import { sharePanel } from '../components/sharePanel.js';
import { myAttendance, rsvpControls } from '../components/rsvp.js';
import { teamComparison } from '../components/teamComparison.js';
import { errorBox, options, roleChip } from '../components/ui.js';

const ROW_ACTIONS = {
  confirmed: [['demote', 'In attesa'], ['remove', 'Rimuovi']],
  waitlist: [['promote', 'Promuovi'], ['remove', 'Rimuovi']],
  maybe: [['remove', 'Rimuovi']],
  declined: [],
};

export async function matchDetailPage({ supabase, profile, params, refresh }) {
  // Lo spettatore guarda soltanto: niente iscrizioni, voti, highlights e video.
  const viewer = profile.status === 'viewer';
  const [match, attributes, highlights, photos] = await Promise.all([
    getMatch(supabase, params.id),
    listAttributes(supabase),
    viewer ? [] : listHighlights(supabase, { matchId: params.id }).catch(() => []),
    viewer ? [] : listMatchPhotos(supabase, params.id).catch(() => []),
  ]);
  if (!match) return h('p', { class: 'alert' }, 'Partita non trovata.');

  // Votazioni scadute ma partita non ancora chiusa: la chiusura (idempotente) la avvia chi apre la pagina.
  if (!viewer && matchPhase(match) === 'closing') {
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
  const isAdmin = profile.app_role === 'admin';
  // L'elenco dei giocatori serve solo agli admin, per iscriverli (prima del risultato).
  const canSignUp = isAdmin && manager && match.status === 'scheduled' && !match.result_at;
  const everyone = canSignUp ? await listPlayers(supabase) : [];
  const error = errorBox();
  const flash = peekFlash();
  // Gli esterni si aggiungono, modificano e tolgono solo finche' non c'e' il risultato (poi restano nello storico).
  const canEditGuests = manager && match.status === 'scheduled' && !match.result_at;
  const guestPanel = canEditGuests ? guestForm({ supabase, match, act: (fn, button) => act(fn, button) }) : null;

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

  const guestActions = (p) => {
    const edit = h('button', { type: 'button', class: 'btn btn--sm btn--ghost' }, 'Modifica');
    edit.addEventListener('click', () => guestPanel.edit(p));
    const remove = h('button', { type: 'button', class: 'btn btn--sm btn--ghost' }, 'Elimina');
    remove.addEventListener('click', () => {
      if (window.confirm(`Eliminare ${p.full_name} dalla partita?`)) act(() => removeMatchGuest(supabase, p.id), remove);
    });
    return [edit, remove];
  };

  // Dopo il calcio d'inizio le risposte non contano più: a lato resta solo l'elenco ufficiale di chi gioca.
  const started = ['awaiting_result', 'voting', 'closing', 'finalized'].includes(phase);

  const playerRow = (attendance, index) => {
    const p = attendance.player;
    const guest = isGuest(p);
    return h('li', { class: 'member' },
      attendance.status === 'waitlist' && h('span', { class: 'queue-pos' }, `${index + 1}°`),
      avatar(p, 36),
      h('div', { class: 'member__info' },
        guest ? h('span', {}, displayName(p), ' ', h('span', { class: 'chip chip--guest', title: 'Esterno: gioca solo questa partita' }, 'Ospite'))
          : p ? h('a', { href: `#/players/${p.id}` }, displayName(p)) : h('span', { class: 'muted' }, 'Ex membro')),
      roleChip(p?.preferred_role),
      guest
        ? canEditGuests && h('div', { class: 'member__actions' }, guestActions(p))
        : manager && !started && h('div', { class: 'member__actions' }, ROW_ACTIONS[attendance.status].map(([action, label]) => {
          const button = h('button', { type: 'button', class: `btn btn--sm ${action === 'promote' ? 'btn--primary' : 'btn--ghost'}` }, label);
          button.addEventListener('click', () => act(() => organizerAction(supabase, match.id, attendance.player_id, action), button));
          return button;
        })),
    );
  };

  const section = (title, items, empty, { fold: collapsed = false } = {}) => {
    const card = h('div', { class: 'card' },
      h('h2', {}, title),
      items.length ? h('ul', { class: 'member-list' }, items.map(playerRow)) : h('p', { class: 'muted' }, empty));
    return collapsed ? fold(card) : card;
  };

  // Elenco ufficiale: le due squadre salvate (nell'ordine della formazione); se non sono state composte, i confermati.
  const officialList = () => {
    const rows = match.match_teams || [];
    const attendanceOf = (id) => (match.attendances || []).find((a) => a.player_id === id);
    if (!rows.length) return section(`Confermati (${groups.confirmed.length})`, groups.confirmed, 'Nessuno.');
    const side = (team) => rows.filter((r) => r.team === team).sort((x, y) => x.slot - y.slot)
      .map((r) => attendanceOf(r.player_id)).filter(Boolean);
    return h('div', { class: 'card' },
      h('h2', {}, `Giocano (${rows.length})`),
      h('div', { class: 'roster-teams' }, ['A', 'B'].map((team) => h('div', { class: 'roster-team' },
        h('h3', { class: `team-label team-label--${team.toLowerCase()}` }, `Squadra ${team}`),
        h('ul', { class: 'member-list' }, side(team).map(playerRow))))));
  };

  const mapsUrl = match.venue?.maps_url?.startsWith('https://') ? match.venue.maps_url : null;
  const players = confirmedPlayers(match, attributes);
  const canVote = phase === 'voting' && isInRoster(match, profile.id);
  const reopenAndCorrect = () => {
    const button = h('button', { type: 'button', class: 'btn btn--ghost' }, 'Correggi risultato');
    button.addEventListener('click', () => {
      if (!window.confirm('La partita è chiusa: per correggere il risultato va riaperta.\n\nLe caratteristiche dei giocatori tornano com\'erano prima di questa partita, MVP e Match Quality vengono tolti e le votazioni si riaprono per 48 ore. I voti già dati restano.\n\nSe dopo questa partita le caratteristiche sono cambiate di nuovo, l\'operazione viene rifiutata.\n\nRiaprire e correggere?')) return;
      act(async () => {
        await adminReopenMatch(supabase, match.id);
        window.location.hash = `#/matches/${match.id}/result`;
      }, button);
    });
    return button;
  };
  const resultActions = h('div', { class: 'btn-row' },
    canVote && h('a', { class: 'btn btn--primary', href: `#/matches/${match.id}/vote` }, '🗳️ Vota giocatori e MVP'),
    canEnterResult(match, profile) && match.result_at
      && h('a', { class: 'btn btn--ghost', href: `#/matches/${match.id}/result` }, 'Correggi risultato'),
    isAdmin && match.finalized_at && match.status === 'scheduled' && reopenAndCorrect(),
    isAdmin && phase === 'voting' && closeVotingButton({ supabase, match, summary, act }));

  const awaiting = phase === 'awaiting_result' && h('div', { class: 'card card--accent' },
    h('h2', {}, '⏱️ Partita iniziata'),
    canEnterResult(match, profile)
      ? [h('p', {}, 'Inserisci il risultato: si apriranno le votazioni per 48 ore.'),
        h('a', { class: 'btn btn--primary', href: `#/matches/${match.id}/result` }, 'Inserisci risultato')]
      : h('p', { class: 'muted' }, "In attesa del risultato dall'organizzatore."));

  // Testata della partita: data in evidenza, dove e quando in poche righe, e (prima del calcio d'inizio) le risposte.
  const cancelled = match.status === 'cancelled';
  const fact = (icon, ...content) => h('li', {}, h('span', { class: 'match-hero__icon', 'aria-hidden': 'true' }, icon), h('span', {}, ...content));
  const hero = h('div', { class: `card card--rsvp match-hero is-${cancelled ? 'cancelled' : myAttendance(match, profile.id) || 'none'}` },
    h('div', { class: 'match-hero__head' },
      dateTile(match.starts_at),
      h('div', { class: 'match-hero__title' },
        h('h1', {}, formatDateTime(match.starts_at)),
        h('div', { class: 'match-card__meta' },
          h('span', { class: 'chip' }, `${modeLabel(match.players_per_team)} · ${capacity(match.players_per_team)} posti`),
          cancelled && h('span', { class: 'chip chip--declined' }, 'Partita annullata')))),
    h('ul', { class: 'match-hero__facts' },
      fact('📍', match.venue?.name || '-',
        match.venue?.address && h('span', { class: 'muted' }, ` – ${match.venue.address}`),
        mapsUrl && h('a', { href: mapsUrl, target: '_blank', rel: 'noopener noreferrer', class: 'maps-link' }, 'Apri in Maps')),
      fact('🕗', `${formatTime(match.starts_at)} – ${formatTime(match.ends_at)}`),
      !started && !cancelled && fact('⏳', `Conferme entro ${formatDateTime(match.rsvp_deadline)}`),
      fact('🧑‍💼', `Organizza ${displayName(match.creator)}`)),
    match.notes && h('p', { class: 'pre match-hero__notes' }, match.notes),
    !match.result_at && !viewer && rsvpControls({ supabase, match, userId: profile.id, onChange: refresh }),
  );

  // Su telefono le schede si dispongono con "order" (vedi .mp-* nel CSS): prima chi gioca, in fondo la gestione.
  const slot = (name, node) => { if (node instanceof Node) node.classList.add(`mp-${name}`); return node; };
  const lists = !started ? [
    section(`Confermati (${groups.confirmed.length}/${capacity(match.players_per_team)})`, groups.confirmed, 'Ancora nessuno.'),
    section(`Lista d'attesa (${groups.waitlist.length})`, groups.waitlist, 'Nessuno in attesa.', { fold: groups.waitlist.length === 0 }),
    section(`Forse (${groups.maybe.length})`, groups.maybe, 'Nessuno.', { fold: true }),
    section(`Non partecipano (${groups.declined.length})`, groups.declined, 'Nessuno.', { fold: true }),
  ] : officialList();
  const foldIf = (card, hasContent) => fold(card, { open: hasContent });

  return h('section', { class: 'match-page' },
    h('div', { class: 'stack match-page__main' },
    slot('top', h('a', { class: 'muted small', href: '#/matches' }, '← Partite')),
    slot('top', flash && h('p', { class: 'notice', role: 'status' }, flash)),
    slot('result', match.result_at && resultCard({ match, players, summary, phase, actions: resultActions })),
    slot('result', awaiting),
    slot('hero', hero),
    slot('manage', (isAdmin || match.created_by === profile.id) && fold(sharePanel({ match, players, summary, supabase, isAdmin }))),
    slot('manage', manager && fold(organizerPanel({ supabase, match, groups, act, everyone: canSignUp ? everyone : null, guestPanel }), { open: true })),
    slot('media', !viewer && foldIf(videoCard({ supabase, userId: profile.id, match, highlights, isAdmin: profile.app_role === 'admin', act }), Boolean(match.match_video?.folder_id) || highlights.length > 0)),
    slot('media', !viewer && foldIf(photosCard({ supabase, match, photos, isAdmin, refresh }), photos.length > 0)),
    slot('manage', isAdmin && fold(adminTools({ supabase, match, photos, act }))),
    slot('top', error),
    slot('teams', match.status === 'scheduled' && teamsSection({ supabase, profile, match, attributes, manager })),
    ),
    h('div', { class: 'stack match-page__side' }, slot('roster', h('div', { class: 'stack' }, lists))),
  );
}

// Video della partita: cartella Drive con la registrazione completa + gli highlights collegati. Il link lo imposta solo un admin.
function videoCard({ supabase, userId, match, highlights, isAdmin, act }) {
  const folder = driveFolderUrl(match.match_video?.folder_id);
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
    highlights.length > 0 && highlightGrid(highlights, { supabase, userId }),
    !folder && highlights.length === 0 && h('p', { class: 'muted' }, 'Nessun video per questa partita.'),
    isAdmin && h('div', { class: 'video-link' }, input, save));
}

// Foto della partita: le vedono i membri, le carica solo un admin (si riducono nel browser prima dell'invio).
function photosCard({ supabase, match, photos, isAdmin, refresh }) {
  if (!photos.length && !isAdmin) return null;
  return h('div', { class: 'card' },
    h('h2', {}, `📸 Foto${photos.length ? ` (${photos.length})` : ''}`),
    photos.length
      ? photoGallery({ supabase, photos, isAdmin, onChange: refresh })
      : h('p', { class: 'muted' }, 'Ancora nessuna foto per questa partita.'),
    isAdmin && h('details', { class: 'guest-panel' }, h('summary', {}, '➕ Aggiungi foto'),
      photoUploader({ supabase, matchId: match.id, onDone: refresh })));
}

// Solo admin: chiude subito le votazioni (per esempio quando hanno votato tutti) invece di aspettare le 48 ore.
function closeVotingButton({ supabase, match, summary, act }) {
  const button = h('button', { type: 'button', class: 'btn' }, '⏹️ Chiudi le votazioni ora');
  button.addEventListener('click', () => {
    const lines = [
      'Chiudere subito le votazioni?',
      `Hanno votato ${summary?.voters ?? 0} su ${summary?.roster ?? 0}. Chi non ha ancora votato non potrà più farlo.`,
      'Si aggiornano le caratteristiche dei giocatori (chi non ha una valutazione parte da 50), si elegge l\'MVP (se due giocatori hanno gli stessi voti non c\'è MVP) e si calcola il Match Quality.',
    ];
    if (window.confirm(lines.join('\n\n'))) act(() => adminCloseVoting(supabase, match.id), button);
  });
  return button;
}

// Strumenti riservati agli admin: riaprire una partita chiusa (per correggerla) o eliminarla.
function adminTools({ supabase, match, photos, act }) {
  const closed = Boolean(match.finalized_at);
  const reopen = closed ? h('button', { type: 'button', class: 'btn' }, '🔓 Riapri la partita') : null;
  reopen?.addEventListener('click', () => {
    if (window.confirm('Riaprire la partita?\n\nLe caratteristiche dei giocatori tornano com\'erano prima di questa partita, MVP e Match Quality vengono tolti, le votazioni si riaprono per 48 ore e potrai correggere il risultato. I voti già dati restano.\n\nSe dopo questa partita le caratteristiche sono cambiate di nuovo, l\'operazione viene rifiutata.')) {
      act(() => adminReopenMatch(supabase, match.id), reopen);
    }
  });

  const remove = h('button', { type: 'button', class: 'btn btn--danger' }, '🗑️ Elimina la partita');
  remove.addEventListener('click', () => {
    if (window.confirm('Eliminare definitivamente la partita?\n\nSi cancellano presenze, squadre, risultato e voti. Gli highlights restano. Non si può annullare.')) {
      act(async () => {
        await adminDeleteMatch(supabase, match.id);
        await removePhotoFiles(supabase, match.id, photos).catch(() => null);
        window.location.hash = '#/matches';
      }, remove);
    }
  });

  return h('div', { class: 'card' },
    h('h2', {}, 'Strumenti admin'),
    closed
      ? h('p', { class: 'muted small' }, 'Partita chiusa: puoi riaprirla per correggere il risultato. Per eliminarla va prima riaperta.')
      : h('p', { class: 'muted small' }, "L'eliminazione è definitiva (a differenza di \"Annulla partita\", che la lascia visibile)."),
    h('div', { class: 'btn-row' }, reopen, !closed && remove));
}

function teamsSection({ supabase, profile, match, attributes, manager }) {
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
      pitch({
        a: lineup.a, b: lineup.b, formationA: lineup.formationA, formationB: lineup.formationB,
        onOpen: (playerId) => {
          if (!players.find((p) => p.id === playerId)?.isGuest) openPlayerSheet({ supabase, profile, playerId });
        },
      }),
      h('div', { class: 'stack' },
        teamComparison(lineup.a, lineup.b),
        h('div', { class: 'grid grid--2' },
          gkRotation({ side: 'A', team: lineup.a, rotation: normalizeRotation(lineup.a, lineup.rotationA) }),
          gkRotation({ side: 'B', team: lineup.b, rotation: normalizeRotation(lineup.b, lineup.rotationB) })))),
  );
}

function organizerPanel({ supabase, match, groups, act, everyone, guestPanel }) {
  const next = upgradeSuggestion(match.players_per_team, groups.confirmed.length, groups.waitlist.length);

  const upgrade = next && h('button', { type: 'button', class: 'btn btn--primary' }, `Passa a ${modeLabel(next)}`);
  upgrade?.addEventListener('click', () => act(() => setPlayersPerTeam(supabase, match.id, next), upgrade));

  const cancel = h('button', { type: 'button', class: 'btn btn--danger' }, 'Annulla partita');
  cancel.addEventListener('click', () => {
    if (window.confirm('Annullare la partita? L\'operazione non si può annullare.')) act(() => cancelMatch(supabase, match.id), cancel);
  });

  // Iscrive subito (confermato) un giocatore che non è ancora tra i confermati.
  const confirmed = new Set(groups.confirmed.map((a) => a.player_id));
  const candidates = (everyone || []).filter((p) => !confirmed.has(p.id));
  const picker = candidates.length > 0
    ? h('select', { 'aria-label': 'Giocatore da iscrivere' },
      options([['', 'Iscrivi un giocatore…'], ...candidates.map((p) => [p.id, displayName(p)])], ''))
    : null;
  const signUp = picker ? h('button', { type: 'button', class: 'btn btn--sm btn--primary' }, 'Iscrivi') : null;
  signUp?.addEventListener('click', () => {
    if (picker.value) act(() => organizerAction(supabase, match.id, picker.value, 'add'), signUp);
  });

  return h('div', { class: 'card card--accent' },
    h('h2', {}, 'Gestione organizzatore'),
    next && h('p', { class: 'notice' },
      `Ci sono ${groups.waitlist.length} giocatori in lista d'attesa: potete passare a ${modeLabel(next)}. `,
      'Dopo il cambio, promuovi tu chi entra.'),
    picker && h('div', { class: 'video-link' }, picker, signUp),
    guestPanel,
    h('div', { class: 'btn-row' },
      upgrade,
      h('a', { class: 'btn', href: `#/matches/${match.id}/edit` }, 'Modifica'),
      cancel),
  );
}
