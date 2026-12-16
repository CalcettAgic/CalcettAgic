// Classifiche e andamento dell'Overall. Moduli puri: ricevono dati già letti dal database.
import { hasAttributes, overall, roleRating } from './ratings.js';

const MEDALS = ['🥇', '🥈', '🥉'];
export const medal = (rank) => MEDALS[rank - 1] || `${rank}°`;

const pct = (part, total) => (total ? Math.round((part / total) * 100) : 0);

// Overall nel tempo: dalle fotografie delle caratteristiche salvate a ogni modifica.
export function overallSeries(history = [], role = 'MID') {
  return history
    .filter((h) => hasAttributes(h.attributes))
    .map((h) => ({ at: h.changed_at, value: overall(h.attributes, role), reason: h.reason }))
    .sort((a, b) => new Date(a.at) - new Date(b.at));
}

// Variazione dal primo all'ultimo punto (null con meno di 2 punti).
export function improvement(series) {
  return series.length < 2 ? null : series.at(-1).value - series[0].value;
}

// Andamento recente dell'Overall: confronta l'ultimo valore con quello di 30 giorni fa (l'ultima fotografia di allora);
// se il giocatore è stato valutato da meno di un mese, con la prima valutazione. Null con meno di 2 punti.
export function overallTrend(series, now = Date.now(), days = 30) {
  if (series.length < 2) return null;
  const limit = now - days * 86400e3;
  const older = series.filter((p) => new Date(p.at).getTime() <= limit);
  const reference = older.length ? older.at(-1) : series[0];
  const delta = series.at(-1).value - reference.value;
  return { delta, dir: delta > 0 ? 'up' : delta < 0 ? 'down' : 'same', since: older.length ? 'month' : 'start' };
}

// Come improvement, ma dalle sole fotografie estreme (get_attribute_extremes). Null con una sola fotografia.
export function improvementFromExtremes(extremes, role = 'MID') {
  if (!extremes || extremes.first_at === extremes.last_at) return null;
  if (!hasAttributes(extremes.first) || !hasAttributes(extremes.last)) return null;
  return overall(extremes.last, role) - overall(extremes.first, role);
}

export function winRate(stats) {
  return pct(stats.wins, stats.games);
}

// Classifica: valore decrescente (con lowest: crescente e lo zero conta); a parità di valore stesso piazzamento (e tutti i pari merito
// restano in classifica). Si escludono i valori non positivi (con lowest solo i negativi).
export function rankBy(entries, getValue, { limit = 5, tieBreak, lowest = false } = {}) {
  const rows = entries
    .map((entry) => ({ entry, value: getValue(entry) }))
    .filter((row) => row.value != null && Number.isFinite(row.value) && (lowest ? row.value >= 0 : row.value > 0));
  rows.sort((a, b) => (lowest ? a.value - b.value : b.value - a.value)
    || (tieBreak ? tieBreak(a.entry, b.entry) : 0)
    || a.entry.name.localeCompare(b.entry.name, 'it'));
  const ranked = [];
  let rank = 0;
  let previous = null;
  for (let i = 0; i < rows.length; i += 1) {
    if (previous === null || rows[i].value !== previous) rank = i + 1;
    if (rank > limit) break;
    previous = rows[i].value;
    ranked.push({ ...rows[i], rank });
  }
  return ranked;
}

const fewerGames = (a, b) => a.stats.games - b.stats.games;

// profiles: giocatori attivi; statsRows: get_leaderboard(); attributes: mappa id -> caratteristiche;
// extremes: mappa id -> get_attribute_extremes().
export function buildEntries({ profiles, statsRows, attributes, extremes = {} }) {
  const byId = new Map(statsRows.map((s) => [s.player_id, s]));
  return profiles.map((p) => {
    const stats = byId.get(p.id) || { games: 0, wins: 0, draws: 0, losses: 0, goals: 0, own_goals: 0, assists: 0, conceded: 0, gk_turns: 0, mvps: 0, declined: 0, rated_matches: 0 };
    const attrs = attributes[p.id] || null;
    const role = p.preferred_role || 'MID';
    return {
      profile: p,
      name: p.nickname || p.full_name || 'Giocatore',
      stats,
      attrs,
      overall: hasAttributes(attrs) ? overall(attrs, role) : null,
      roles: hasAttributes(attrs)
        ? { FWD: roleRating(attrs, 'FWD'), MID: roleRating(attrs, 'MID'), DEF: roleRating(attrs, 'DEF'), GK: roleRating(attrs, 'GK') }
        : null,
      improvement: improvementFromExtremes(extremes[p.id], role),
    };
  });
}

const n = (v) => (v == null ? null : Number(v));
const fmt = (digits) => (v) => v.toFixed(digits);

// Turni in porta registrati necessari per entrare nella classifica dei portieri (un solo turno e' troppo poco).
export const MIN_GK_TURNS = 2;
const concededPerTurn = (e) => (Number(e.stats.gk_turns) >= MIN_GK_TURNS ? Number(e.stats.conceded) / Number(e.stats.gk_turns) : null);

// Definizione delle classifiche. value() deve restituire un numero > 0 per entrare in classifica (>= 0 con lowest).
export const BOARDS = [
  { id: 'overall', icon: '⭐', title: 'Overall più alto', value: (e) => e.overall, show: (v) => String(v) },
  { id: 'attacker', icon: '🎯', title: 'Miglior attaccante', value: (e) => e.roles?.FWD, show: fmt(1) },
  { id: 'midfielder', icon: '🧠', title: 'Miglior centrocampista', value: (e) => e.roles?.MID, show: fmt(1) },
  { id: 'goalkeeper', icon: '🧤', title: 'Miglior portiere (doti)', value: (e) => e.roles?.GK, show: fmt(1) },
  { id: 'keeper', icon: '🥅', title: 'Portiere: meno gol subiti', value: concededPerTurn, lowest: true, show: fmt(2),
    note: (e) => `${e.stats.gk_turns} turni in porta`, tieBreak: (a, b) => b.stats.gk_turns - a.stats.gk_turns },
  { id: 'rating', icon: '📈', title: 'Miglior media voto', value: (e) => n(e.stats.avg_rating), show: fmt(2),
    note: (e) => `${e.stats.rated_matches} partite` },
  { id: 'fairplay', icon: '🤝', title: 'Miglior fair play', value: (e) => n(e.stats.avg_fair_play), show: fmt(2),
    note: (e) => `${e.stats.rated_matches} partite` },
  { id: 'presences', icon: '📅', title: 'Più presenze', value: (e) => e.stats.games, show: String },
  { id: 'wins', icon: '🏆', title: 'Più vittorie', value: (e) => e.stats.wins, show: String,
    note: (e) => `${winRate(e.stats)}% su ${e.stats.games}`, tieBreak: fewerGames },
  { id: 'scorer', icon: '⚽', title: 'Capocannoniere', value: (e) => e.stats.goals, show: String,
    note: (e) => `in ${e.stats.games} partite`, tieBreak: fewerGames },
  { id: 'assistman', icon: '🅰️', title: 'Assistman', value: (e) => e.stats.assists, show: String,
    note: (e) => `in ${e.stats.games} partite`, tieBreak: fewerGames },
  { id: 'mvp', icon: '🌟', title: 'MVP', value: (e) => e.stats.mvps, show: String, tieBreak: fewerGames },
  { id: 'improved', icon: '🚀', title: 'Più migliorato', value: (e) => e.improvement, show: (v) => `+${v}` },
];

// Riconoscimenti scherzosi, calcolati sugli stessi dati reali.
export const FUN_BOARDS = [
  { id: 'owngoal', icon: '🤦', title: "Re dell'autogol", value: (e) => e.stats.own_goals, show: String },
  { id: 'draws', icon: '🤝', title: 'Il Pareggiatore', value: (e) => e.stats.draws, show: String },
  { id: 'losses', icon: '😅', title: 'Mister Sconfitta', value: (e) => e.stats.losses, show: String },
  { id: 'ghost', icon: '👻', title: 'Il Fantasma', note: () => 'risposte "Non partecipo"', value: (e) => e.stats.declined, show: String },
];

export function buildBoards(entries, definitions = BOARDS, limit = 5) {
  return definitions.map((def) => ({
    id: def.id,
    icon: def.icon,
    title: def.title,
    rows: rankBy(entries, def.value, { limit, tieBreak: def.tieBreak, lowest: def.lowest }).map((row) => ({
      rank: row.rank,
      entry: row.entry,
      value: def.show(row.value),
      note: def.note ? def.note(row.entry) : null,
    })),
  }));
}

// Ultime partite del giocatore come V / P / S.
export function formString(history = [], limit = 5) {
  return history.slice(0, limit).map((h) => {
    const mine = h.team === 'A' ? h.score_a : h.score_b;
    const theirs = h.team === 'A' ? h.score_b : h.score_a;
    return mine > theirs ? 'V' : mine < theirs ? 'S' : 'P';
  });
}

export function qualityLabel(value) {
  if (value == null) return null;
  if (value >= 85) return 'Partitona';
  if (value >= 70) return 'Bella partita';
  if (value >= 50) return 'Discreta';
  return 'Da dimenticare';
}
