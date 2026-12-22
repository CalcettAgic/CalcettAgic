// Accesso ai dati Supabase. Le scritture passano solo da RPC.
import { newChampionPath } from './champion.js';
import { photoPaths } from './photos.js';
import { pickCurrentMvp } from './currentMvp.js';
const PLAYER_FIELDS = 'id, full_name, nickname, tagline, avatar_url, preferred_role, secondary_roles, foot, app_role, approved_at, champion_path, champion_theme, is_guest, guest_skill';
const MATCH_FIELDS = `id, starts_at, ends_at, rsvp_deadline, players_per_team, notes, status, created_by,
  formation_a, formation_b, teams_updated_at,
  score_a, score_b, result_at, ratings_close_at, finalized_at, mvp_id, match_quality,
  venue:venues(id, name, address, maps_url),
  creator:profiles!matches_created_by_fkey(id, full_name, nickname),
  mvp:profiles!matches_mvp_id_fkey(id, full_name, nickname, avatar_url, champion_path, is_guest)`;

async function run(query) {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data;
}

// L'MVP del momento (vedi lib/currentMvp.js): ultima partita chiusa con un MVP, finche' non inizia la successiva.
export async function getCurrentMvp(sb, now = new Date()) {
  const finalized = await run(sb.from('matches')
    .select('id, starts_at, mvp_id, mvp:profiles!matches_mvp_id_fkey(id, full_name, nickname, avatar_url, champion_path, is_guest)')
    .not('finalized_at', 'is', null)
    .order('finalized_at', { ascending: false })
    .limit(1));
  // Un esterno puo' essere MVP della partita, ma non ha scheda ne' account: l'MVP "del momento" e' solo dei colleghi.
  if (!finalized.length || !finalized[0].mvp_id || finalized[0].mvp?.is_guest) return null;
  const upcoming = await run(sb.from('matches')
    .select('id, starts_at, status')
    .eq('status', 'scheduled')
    .gt('starts_at', finalized[0].starts_at)
    .order('starts_at')
    .limit(1));
  return pickCurrentMvp(finalized, upcoming, now);
}

export const listUpcomingMatches = (sb) => run(sb.from('matches')
  .select(`${MATCH_FIELDS}, attendances(player_id, status, waitlist_pos)`)
  .gte('ends_at', new Date().toISOString())
  .order('starts_at'));

export const listPastMatches = (sb) => run(sb.from('matches')
  .select(`${MATCH_FIELDS}, attendances(player_id, status)`)
  .lt('ends_at', new Date().toISOString())
  .order('starts_at', { ascending: false })
  .limit(20));

export const getMatch = (sb, id) => run(sb.from('matches')
  .select(`${MATCH_FIELDS}, match_video:match_videos(folder_id), attendances(player_id, status, waitlist_pos, player:profiles(${PLAYER_FIELDS})),
    match_teams(player_id, team, slot, gk_order), match_player_stats(player_id, goals, own_goals, assists, conceded, injured)`)
  .eq('id', id)
  .maybeSingle());

// Caratteristiche di tutti i giocatori, come mappa playerId -> attributi.
export async function listAttributes(sb) {
  const rows = await run(sb.from('player_attributes').select('*'));
  return Object.fromEntries(rows.map((r) => [r.player_id, r]));
}

export const getAttributes = (sb, playerId) =>
  run(sb.from('player_attributes').select('*').eq('player_id', playerId).maybeSingle());

export const adminSetAttributes = (sb, playerId, attributes) =>
  run(sb.rpc('admin_set_attributes', { p_player_id: playerId, p_attributes: attributes }));

export const saveTeams = (sb, matchId, { formationA, formationB, assignments }) =>
  run(sb.rpc('save_teams', {
    p_match_id: matchId, p_formation_a: formationA, p_formation_b: formationB, p_assignments: assignments,
  }));

export const setMatchResult = (sb, matchId, { teamsVersion, scoreA, scoreB, stats }) =>
  run(sb.rpc('set_match_result', {
    p_match_id: matchId, p_teams_version: teamsVersion, p_score_a: scoreA, p_score_b: scoreB, p_stats: stats,
  }));

export const submitRatings = (sb, matchId, { ratings, mvp, intensity, fun }) =>
  run(sb.rpc('submit_ratings', {
    p_match_id: matchId, p_ratings: ratings, p_mvp: mvp || null, p_intensity: intensity || null, p_fun: fun || null,
  }));

export const finalizeMatch = (sb, matchId) => run(sb.rpc('finalize_match', { p_match_id: matchId }));

export const getMatchSummary = (sb, matchId) => run(sb.rpc('get_match_summary', { p_match_id: matchId }));

// I voti dati dall'utente (la RLS restituisce solo i propri).
export async function getMyVotes(sb, matchId) {
  const [ratings, mvp, feedback] = await Promise.all([
    run(sb.from('ratings').select('ratee_id, overall, technique, tactics, effort, fair_play, performance').eq('match_id', matchId)),
    run(sb.from('mvp_votes').select('player_id').eq('match_id', matchId).maybeSingle()),
    run(sb.from('match_feedback').select('intensity, fun').eq('match_id', matchId).maybeSingle()),
  ]);
  return { ratings, mvp: mvp?.player_id || null, feedback };
}

export const listVenues = (sb) => run(sb.from('venues').select('id, name, address, maps_url').order('name'));

export const listPlayers = (sb) => run(sb.from('profiles').select(PLAYER_FIELDS).eq('status', 'active').order('full_name'));

export const getPlayer = (sb, id) => run(sb.from('profiles').select(PLAYER_FIELDS).eq('id', id).maybeSingle());

export const setAttendance = (sb, matchId, response) =>
  run(sb.rpc('set_attendance', { p_match_id: matchId, p_response: response }));

export const organizerAction = (sb, matchId, playerId, action) =>
  run(sb.rpc('organizer_set_attendance', { p_match_id: matchId, p_player_id: playerId, p_action: action }));

// Esterni: persone senza account inserite a mano per una sola partita (vedi migrazione 0033).
const guestParams = (g) => ({
  p_name: g.name, p_role: g.role || null, p_secondary_roles: g.secondaryRoles || [], p_skill: g.skill,
});
export const addMatchGuest = (sb, matchId, g) => run(sb.rpc('add_match_guest', { p_match_id: matchId, ...guestParams(g) }));
export const updateMatchGuest = (sb, guestId, g) => run(sb.rpc('update_match_guest', { p_guest_id: guestId, ...guestParams(g) }));
export const removeMatchGuest = (sb, guestId) => run(sb.rpc('remove_match_guest', { p_guest_id: guestId }));

export const createVenue = (sb, { name, address, mapsUrl }) =>
  run(sb.rpc('create_venue', { p_name: name, p_address: address, p_maps_url: mapsUrl }));

const matchParams = (m) => ({
  p_venue_id: m.venueId,
  p_starts_at: m.startsAt,
  p_ends_at: m.endsAt,
  p_rsvp_deadline: m.rsvpDeadline,
  p_players_per_team: m.playersPerTeam,
  p_notes: m.notes,
});

export const createMatch = (sb, m) => run(sb.rpc('create_match', matchParams(m)));
export const updateMatch = (sb, id, m) => run(sb.rpc('update_match', { p_match_id: id, ...matchParams(m) }));
export const cancelMatch = (sb, id) => run(sb.rpc('cancel_match', { p_match_id: id }));
export const adminReopenMatch = (sb, id) => run(sb.rpc('admin_reopen_match', { p_match_id: id }));
export const adminCloseVoting = (sb, id) => run(sb.rpc('admin_close_voting', { p_match_id: id }));
export const adminDeleteMatch = (sb, id) => run(sb.rpc('admin_delete_match', { p_match_id: id }));
export const adminMakeAdmin = (sb, target) => run(sb.rpc('admin_make_admin', { p_target: target }));
export const setPlayersPerTeam = (sb, id, playersPerTeam) =>
  run(sb.rpc('set_match_players_per_team', { p_match_id: id, p_players_per_team: playersPerTeam }));

export const updateMyProfile = (sb, p) => run(sb.rpc('update_my_profile', {
  p_full_name: p.fullName,
  p_nickname: p.nickname,
  p_preferred_role: p.preferredRole || null,
  p_secondary_roles: p.secondaryRoles,
  p_foot: p.foot || null,
}));

export const setMyTagline = (sb, tagline) => run(sb.rpc('set_my_tagline', { p_tagline: tagline }));

// Avvisi via email: di default li ricevono tutti; chi li disattiva ha una riga in email_opt_out (visibile solo a lui).
export const getEmailNotifications = async (sb, userId) =>
  (await run(sb.from('email_opt_out').select('profile_id').eq('profile_id', userId))).length === 0;
export const setEmailNotifications = (sb, enabled) => run(sb.rpc('set_email_notifications', { p_enabled: enabled }));
export const adminSendTestEmail = (sb) => run(sb.rpc('admin_send_test_email'));
export const getMyGmailGrant = (sb) => run(sb.rpc('my_gmail_grant'));
export const exportData = (sb) => run(sb.rpc('admin_export_data'));
export const listPendingNotifications = (sb) => run(sb.rpc('admin_list_pending_notifications'));
export const dismissNotification = (sb, kind, matchId) => run(sb.rpc('admin_dismiss_notification', { p_kind: kind, p_match_id: matchId }));
export const requestNotification = (sb, kind, matchId) => run(sb.rpc('admin_request_notification', { p_kind: kind, p_match_id: matchId }));

// Consegna alla funzione del server il permesso Gmail appena concesso (vedi lib/gmail.js).
export async function saveGmailGrant(sb, refreshToken) {
  const { data, error } = await sb.functions.invoke('notify', { body: { action: 'grant', refresh_token: refreshToken } });
  if (error) {
    const body = await error.context?.json?.().catch(() => null);
    throw new Error(body?.error || error.message);
  }
  return data;
}
export const listNotificationSettings = (sb) => run(sb.from('notification_settings').select('kind, enabled'));
export const setNotification = (sb, kind, enabled) => run(sb.rpc('admin_set_notification', { p_kind: kind, p_enabled: enabled }));

// Ultima versione delle regole da admin accettata (0 se mai).
export async function getAdminTermsVersion(sb, userId) {
  const rows = await run(sb.from('admin_acceptances').select('version').eq('profile_id', userId).order('version', { ascending: false }).limit(1));
  return rows[0]?.version ?? 0;
}
export const acceptAdminTerms = (sb, version) => run(sb.rpc('accept_admin_terms', { p_version: version }));

// Solo admin: modifica tutti i campi del profilo di un giocatore (anche il proprio), nome compreso.
export const adminUpdateProfile = (sb, target, p) => run(sb.rpc('admin_update_profile', {
  p_target: target,
  p_full_name: p.fullName,
  p_nickname: p.nickname,
  p_tagline: p.tagline,
  p_preferred_role: p.preferredRole || null,
  p_secondary_roles: p.secondaryRoles,
  p_foot: p.foot || null,
}));

// ---- Step 4: statistiche e classifiche
export const getLeaderboard = (sb) => run(sb.rpc('get_leaderboard'));
export const getPlayerHistory = (sb, playerId) => run(sb.rpc('get_player_history', { p_player_id: playerId }));

// Fotografie delle caratteristiche di UN giocatore (grafico dell'Overall), dalla più vecchia alla più recente.
// Si leggono le più recenti, così un tetto di righe non taglia mai le ultime.
export async function listAttributeHistory(sb, playerId) {
  const rows = await run(sb.from('attribute_history')
    .select('player_id, changed_at, attributes, reason')
    .eq('player_id', playerId)
    .order('changed_at', { ascending: false })
    .limit(200));
  return rows.reverse();
}

// Storico di tutti i giocatori (per le frecce di andamento nell'elenco): è limitato, ma con una riga per partita e giocatore dura anni.
export async function listAllAttributeHistory(sb) {
  const rows = await run(sb.from('attribute_history')
    .select('player_id, changed_at, attributes')
    .order('changed_at', { ascending: false })
    .limit(3000));
  const byPlayer = new Map();
  for (const row of [...rows].reverse()) {
    if (!byPlayer.has(row.player_id)) byPlayer.set(row.player_id, []);
    byPlayer.get(row.player_id).push(row);
  }
  return byPlayer;
}

// Prima e ultima fotografia di ogni giocatore attivo, mappate per giocatore (per "Più migliorato").
export async function getAttributeExtremes(sb) {
  const rows = await run(sb.rpc('get_attribute_extremes'));
  return Object.fromEntries(rows.map((r) => [r.player_id, r]));
}

// Ultime partite con risultato, più recenti per prime. Le squadre servono per calcolare l'esito di chi guarda.
export const listRecentResults = (sb, limit = 5) => run(sb.from('matches')
  .select(`${MATCH_FIELDS}, match_teams(player_id, team)`)
  .eq('status', 'scheduled')
  .not('result_at', 'is', null)
  .order('starts_at', { ascending: false })
  .limit(limit));

// ---- Step 4.5: elenco colleghi e scelta di "chi sei"
export const getFreeRoster = (sb) => run(sb.rpc('get_free_roster'));
export const claimRosterEntry = (sb, entryId) => run(sb.rpc('claim_roster_entry', { p_entry_id: entryId }));
export const cancelRosterClaim = (sb) => run(sb.rpc('cancel_roster_claim'));

export const adminListRoster = (sb) => run(sb.rpc('admin_list_roster'));
// Colleghi dell'elenco che non hanno ancora fatto il primo accesso (visibili a tutti i membri).
export const listWaitingRoster = (sb) => run(sb.rpc('list_waiting_roster'));
export const adminSetRosterAttributes = (sb, entryId, attributes) =>
  run(sb.rpc('admin_set_roster_attributes', { p_entry_id: entryId, p_attributes: attributes }));
export const adminAddRosterEntry = (sb, { fullName, role, foot }) =>
  run(sb.rpc('admin_add_roster_entry', { p_full_name: fullName, p_role: role || null, p_foot: foot || null }));
export const adminUpdateRosterEntry = (sb, entryId, { fullName, role, foot }) =>
  run(sb.rpc('admin_update_roster_entry', { p_entry_id: entryId, p_full_name: fullName, p_role: role || null, p_foot: foot || null }));
export const adminDeleteRosterEntry = (sb, entryId) => run(sb.rpc('admin_delete_roster_entry', { p_entry_id: entryId }));
export const adminReleaseRosterEntry = (sb, entryId, expectedMember = null) =>
  run(sb.rpc('admin_release_roster_entry', { p_entry_id: entryId, p_expected_member: expectedMember }));
export const adminSetMemberStatus = (sb, target, status, expectedClaim = null) =>
  run(sb.rpc('admin_set_member_status', { target, new_status: status, p_expected_claim: expectedClaim }));
export const adminClearClaim = (sb, target) => run(sb.rpc('admin_clear_claim', { target }));
// Approva un profilo in attesa abbinandolo a un collega dell'elenco (o a nessuno: nuovo giocatore).
export const adminApproveMember = (sb, target, entryId) => run(sb.rpc('admin_approve_member', { target, p_entry: entryId || null }));
export const adminSetViewer = (sb, target) => run(sb.rpc('admin_set_viewer', { target }));
export const adminSetMemberName = (sb, target, fullName) => run(sb.rpc('admin_set_member_name', { target, p_full_name: fullName }));

// Campioncini (caricature). Il file va su Storage solo se un admin: lo impone la policy del bucket.
export const adminSetChampion = (sb, target, path) => run(sb.rpc('admin_set_champion', { p_target: target, p_path: path || null }));
export const adminSetRosterChampion = (sb, entryId, path) => run(sb.rpc('admin_set_roster_champion', { p_entry_id: entryId, p_path: path || null }));

// Il campioncino sta sul profilo ('profile') oppure, prima del primo accesso, sul collega in elenco ('roster').
const CHAMPION_TARGETS = {
  profile: { table: 'profiles', setPath: adminSetChampion },
  roster: { table: 'roster_entries', setPath: adminSetRosterChampion },
};
export const championTarget = (kind = 'profile') => CHAMPION_TARGETS[kind] || CHAMPION_TARGETS.profile;

// Percorso salvato ora nel database (non quello visto quando si è aperta la pagina: un altro admin può averlo cambiato).
const currentChampionPath = async (sb, id, kind) =>
  (await run(sb.from(championTarget(kind).table).select('champion_path').eq('id', id).maybeSingle()))?.champion_path ?? null;

// Cancella dei file dal bucket. Restituisce il messaggio d'errore, oppure null se è andato tutto bene.
async function removeFiles(bucket, paths) {
  const list = paths.filter(Boolean);
  if (!list.length) return null;
  const { error } = await bucket.remove(list);
  return error ? error.message : null;
}

const leftover = (failure) => (failure ? `Salvato, ma il vecchio file non è stato eliminato dall'archivio (${failure}).` : null);

// Carica il PNG (già ridotto), lo collega al giocatore e toglie il file precedente. Restituisce { path, warning }.
export async function replaceChampion(sb, id, blob, kind = 'profile') {
  const { setPath } = championTarget(kind);
  const path = newChampionPath(id);
  const bucket = sb.storage.from('champions');
  const { error } = await bucket.upload(path, blob, { contentType: 'image/png', upsert: false });
  if (error) throw new Error(error.message);
  const previous = await currentChampionPath(sb, id, kind).catch(() => null);
  try {
    await setPath(sb, id, path);
  } catch (err) {
    // Se la risposta è andata persa ma il database ha già salvato il nuovo file, cancellarlo lascerebbe il profilo senza immagine:
    // si cancella solo se il profilo non lo usa (e nel dubbio si tiene).
    const saved = await currentChampionPath(sb, id, kind).catch(() => path);
    if (saved !== path) await removeFiles(bucket, [path]);
    throw err;
  }
  return { path, warning: leftover(await removeFiles(bucket, [previous !== path ? previous : null])) };
}

export async function removeChampion(sb, id, kind = 'profile') {
  const previous = await currentChampionPath(sb, id, kind).catch(() => null);
  await championTarget(kind).setPath(sb, id, null);
  return { warning: leftover(await removeFiles(sb.storage.from('champions'), [previous])) };
}

// Presenze di un giocatore: tutte le partite giocate (con risultato) con le sue risposte, le sue squadre e il suo eventuale infortunio;
// i filtri sugli elenchi annidati restringono solo quelli, non le partite.
export const listPlayerPresences = (sb, playerId) => run(sb.from('matches')
  .select('id, starts_at, score_a, score_b, mvp_id, a:attendances(status), t:match_teams(team), s:match_player_stats(injured)')
  .eq('status', 'scheduled')
  .not('result_at', 'is', null)
  .eq('a.player_id', playerId)
  .eq('t.player_id', playerId)
  .eq('s.player_id', playerId)
  .order('starts_at', { ascending: true })
  .limit(500));

// Id dei giocatori infortunati adesso (vedi migrazione 0036).
export const getInjuredPlayers = (sb) => run(sb.rpc('get_injured_players'));

// Foto delle partite (Storage privato 'photos': file grande + miniatura, entrambi JPEG già ridotti nel browser).
const PHOTO_FIELDS = 'id, match_id, created_at';
export const listMatchPhotos = (sb, matchId) => run(sb.from('match_photos').select(PHOTO_FIELDS)
  .eq('match_id', matchId).order('created_at').order('id'));
// Ultime foto caricate, con la partita a cui appartengono (per la pagina Foto).
export const listRecentPhotos = (sb, limit = 200) => run(sb.from('match_photos')
  .select(`${PHOTO_FIELDS}, match:matches(id, starts_at, venue:venues(name))`)
  .order('created_at', { ascending: false }).order('id').limit(limit));

// Indirizzi temporanei (un'ora) per mostrare i file del bucket privato: una mappa percorso -> indirizzo.
export async function signPhotoUrls(sb, paths, seconds = 3600) {
  const list = [...new Set(paths)].filter(Boolean);
  if (!list.length) return new Map();
  const { data, error } = await sb.storage.from('photos').createSignedUrls(list, seconds);
  if (error) throw new Error(error.message);
  return new Map((data || []).filter((row) => row.signedUrl).map((row) => [row.path, row.signedUrl]));
}

// Carica una foto già ridotta ({ full, thumb }) e la collega alla partita; se il collegamento fallisce toglie i file appena caricati.
export async function addMatchPhoto(sb, matchId, { full, thumb }) {
  const id = crypto.randomUUID();
  const paths = photoPaths(matchId, id);
  const bucket = sb.storage.from('photos');
  for (const [path, blob] of [[paths.full, full], [paths.thumb, thumb]]) {
    const { error } = await bucket.upload(path, blob, { contentType: 'image/jpeg', upsert: false });
    if (error) {
      await removeFiles(bucket, [paths.full, paths.thumb]);
      throw new Error(error.message);
    }
  }
  try {
    await run(sb.rpc('admin_add_match_photo', { p_id: id, p_match_id: matchId, p_caption: null }));
  } catch (err) {
    await removeFiles(bucket, [paths.full, paths.thumb]);
    throw err;
  }
  return id;
}

// Elimina la foto: prima la riga nel database, poi i due file. Restituisce un avviso se i file non sono stati tolti.
export async function deleteMatchPhoto(sb, photo) {
  const matchId = await run(sb.rpc('admin_delete_match_photo', { p_id: photo.id }));
  const { full, thumb } = photoPaths(matchId || photo.match_id, photo.id);
  const failure = await removeFiles(sb.storage.from('photos'), [full, thumb]);
  return failure ? `Foto eliminata, ma i file non sono stati tolti dall'archivio (${failure}).` : null;
}

// Toglie dall'archivio i file delle foto (dopo che le righe sono già state eliminate con la partita). Restituisce l'errore, o null.
export const removePhotoFiles = (sb, matchId, photos) =>
  removeFiles(sb.storage.from('photos'), photos.flatMap((p) => Object.values(photoPaths(matchId, p.id))));

// Highlights (video su Google Drive: nel database solo l'ID del file).
const HIGHLIGHT_FIELDS = 'id, kind, title, drive_file_id, match_id, created_at, '
  + 'players:highlight_players(player:profiles(id, full_name, nickname, champion_path, champion_theme)), reactions:highlight_reactions(emoji, player_id)';

// playerId filtra con un join lato server (come listPlayerHighlights): niente liste di ID nell'URL.
export const listHighlights = (sb, { matchId, playerId, kind, limit, offset = 0 } = {}) => {
  let query = sb.from('highlights')
    .select(playerId ? `${HIGHLIGHT_FIELDS}, mine:highlight_players!inner(player_id)` : HIGHLIGHT_FIELDS)
    .order('created_at', { ascending: false }).order('id');
  if (playerId) query = query.eq('mine.player_id', playerId);
  if (matchId) query = query.eq('match_id', matchId);
  if (kind) query = query.eq('kind', kind);
  if (limit) query = query.range(offset, offset + limit - 1);
  return run(query);
};

// Mette o toglie la reazione ('clap' o 'fire'); restituisce true se ora è attiva.
export const toggleHighlightReaction = (sb, highlightId, emoji) =>
  run(sb.rpc('toggle_highlight_reaction', { p_highlight_id: highlightId, p_emoji: emoji }));

// Join lato server: niente liste di ID nell'URL, e la richiesta resta piccola anche con molti clip.
export const listPlayerHighlights = (sb, playerId, limit = 50) => run(sb.from('highlights')
  .select(`${HIGHLIGHT_FIELDS}, mine:highlight_players!inner(player_id)`)
  .eq('mine.player_id', playerId)
  .order('created_at', { ascending: false })
  .limit(limit));

const highlightArgs = ({ kind, title, url, matchId, playerIds }) => ({
  p_kind: kind, p_title: title, p_url: url, p_match_id: matchId || null, p_player_ids: playerIds || [],
});
export const adminAddHighlight = (sb, values) => run(sb.rpc('admin_add_highlight', highlightArgs(values)));
export const adminUpdateHighlight = (sb, id, values) => run(sb.rpc('admin_update_highlight', { p_id: id, ...highlightArgs(values) }));
export const adminDeleteHighlight = (sb, id) => run(sb.rpc('admin_delete_highlight', { p_id: id }));
export const adminSetMatchVideo = (sb, matchId, url) => run(sb.rpc('admin_set_match_video', { p_match_id: matchId, p_url: url || '' }));
