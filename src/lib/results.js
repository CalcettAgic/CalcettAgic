// Fasi della partita dopo il calcio d'inizio: risultato, votazioni, chiusura.
export const RATING_FIELDS = [
  ['technique', 'Tecnica'],
  ['tactics', 'Tattica'],
  ['effort', 'Impegno'],
  ['fair_play', 'Fair play'],
  ['performance', 'Prestazione'],
];

export const MIN_RATINGS_FOR_AVERAGE = 3;

export function matchPhase(match, now = new Date()) {
  if (match.status === 'cancelled') return 'cancelled';
  if (match.finalized_at) return 'finalized';
  if (match.result_at) return now >= new Date(match.ratings_close_at) ? 'closing' : 'voting';
  if (now >= new Date(match.starts_at)) return 'awaiting_result';
  return 'upcoming';
}

export function canEnterResult(match, profile, now = new Date()) {
  if (!profile || match.status !== 'scheduled' || match.finalized_at) return false;
  if (now < new Date(match.starts_at)) return false;
  return match.created_by === profile.id || profile.app_role === 'admin';
}

export function isInRoster(match, userId) {
  return (match.match_teams || []).some((t) => t.player_id === userId);
}

// Gol per squadra dai marcatori: i gol valgono per la propria squadra, gli autogol per l'altra.
export function goalsFromStats(stats, teamOf) {
  const totals = { A: 0, B: 0 };
  for (const s of stats) {
    const team = teamOf(s.player_id);
    if (!team) continue;
    const other = team === 'A' ? 'B' : 'A';
    totals[team] += Number(s.goals) || 0;
    totals[other] += Number(s.own_goals) || 0;
  }
  return totals;
}

export function validateResult(scoreA, scoreB, stats, teamOf) {
  const valid = (n) => Number.isInteger(n) && n >= 0 && n <= 99;
  if (!valid(scoreA) || !valid(scoreB)) return 'Inserisci un risultato valido (0-99).';
  const goals = goalsFromStats(stats, teamOf);
  if (goals.A > scoreA || goals.B > scoreB) return 'I gol dei marcatori superano il risultato.';
  // Assist e gol subiti dai portieri: per squadra, non possono superare i gol della squadra e quelli degli avversari.
  const sum = (team, key) => stats.filter((s) => teamOf(s.player_id) === team).reduce((total, s) => total + (Number(s[key]) || 0), 0);
  if (sum('A', 'assists') > scoreA || sum('B', 'assists') > scoreB) return 'Gli assist superano i gol della squadra.';
  if (sum('A', 'conceded') > scoreB || sum('B', 'conceded') > scoreA) return 'I gol subiti dai portieri superano i gol degli avversari.';
  return null;
}

// Avviso (non blocca il salvataggio) se dei gol del risultato manca il marcatore: quei gol non contano per Capocannoniere e Assistman.
// Restituisce il testo, oppure null se tutti i gol hanno un marcatore (o il risultato non è valido/è 0-0).
export function missingScorersMessage(scoreA, scoreB, stats, teamOf) {
  const valid = (n) => Number.isInteger(n) && n >= 0 && n <= 99;
  if (!valid(scoreA) || !valid(scoreB) || scoreA + scoreB === 0) return null;
  const got = goalsFromStats(stats, teamOf);
  const missing = { A: Math.max(0, scoreA - got.A), B: Math.max(0, scoreB - got.B) };
  const total = missing.A + missing.B;
  if (total === 0) return null;
  if (total === scoreA + scoreB) return 'Non hai inserito nessun marcatore: Capocannoniere e Assistman non conteranno i gol di questa partita.';
  const parts = ['A', 'B'].filter((team) => missing[team] > 0).map((team) => `${missing[team]} gol della Squadra ${team}`);
  return `Mancano i marcatori di ${parts.join(' e ')}: quei gol non contano per il Capocannoniere.`;
}

// Tempo rimanente leggibile ("1 g 3 h", "45 min").
export function timeLeft(until, now = new Date()) {
  const ms = new Date(until) - now;
  if (ms <= 0) return 'scaduto';
  const minutes = Math.ceil(ms / 60000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  if (days) return `${days} g ${hours} h`;
  if (hours) return `${hours} h ${minutes % 60} min`;
  return `${minutes} min`;
}

// Esito per una squadra: 'win' | 'draw' | 'loss' | null.
export function outcome(match, team) {
  if (match.score_a == null) return null;
  const [mine, theirs] = team === 'A' ? [match.score_a, match.score_b] : [match.score_b, match.score_a];
  return mine > theirs ? 'win' : mine < theirs ? 'loss' : 'draw';
}
