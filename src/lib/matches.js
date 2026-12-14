// Regole partita lato UI. Le stesse regole sono applicate (e garantite) dalle RPC del database.
export const MIN_PLAYERS_PER_TEAM = 2;
export const MAX_PLAYERS_PER_TEAM = 11;
export const DURATIONS_MIN = [60, 75, 90, 105, 120, 150, 180];

export const capacity = (playersPerTeam) => playersPerTeam * 2;
export const modeLabel = (playersPerTeam) => `${playersPerTeam} vs ${playersPerTeam}`;

export function groupAttendances(list = []) {
  const groups = { confirmed: [], waitlist: [], maybe: [], declined: [] };
  for (const item of list) groups[item.status]?.push(item);
  groups.waitlist.sort((a, b) => Number(a.waitlist_pos) - Number(b.waitlist_pos));
  return groups;
}

// Suggerisce la modalità successiva quando la partita è piena e in coda ci sono almeno 2 persone.
export function upgradeSuggestion(playersPerTeam, confirmedCount, waitlistCount) {
  const full = confirmedCount >= capacity(playersPerTeam);
  return full && waitlistCount >= 2 && playersPerTeam < MAX_PLAYERS_PER_TEAM ? playersPerTeam + 1 : null;
}

export function canManage(match, profile) {
  if (!profile || match.status !== 'scheduled' || match.result_at) return false;
  return match.created_by === profile.id || profile.app_role === 'admin';
}

export function rsvpState(match, now = new Date()) {
  if (match.status === 'cancelled') return 'cancelled';
  if (now >= new Date(match.starts_at)) return 'started';
  if (now >= new Date(match.rsvp_deadline)) return 'closed';
  return 'open';
}

export function myStatus(attendances = [], userId) {
  return attendances.find((a) => a.player_id === userId)?.status || null;
}

// datetime-local <-> ISO, nel fuso del browser.
export function toLocalInput(date) {
  const d = new Date(date);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const fromLocalInput = (value) => new Date(value).toISOString();

// deadlineChanged = false in modifica quando la scadenza non è stata toccata.
export function validateMatchTimes({ startsAt, deadline, deadlineChanged = true }, now = new Date()) {
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(deadline.getTime())) return 'Inserisci data e ora valide.';
  if (startsAt <= now) return 'La partita deve iniziare nel futuro.';
  if (deadlineChanged && deadline <= now) return 'La scadenza conferme deve essere nel futuro.';
  if (deadline > startsAt) return "La scadenza conferme deve essere prima dell'inizio.";
  return null;
}
