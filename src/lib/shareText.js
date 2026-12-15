import { formatDateTime } from './labels.js';
import { capacity, groupAttendances, modeLabel } from './matches.js';
import { matchPhase, timeLeft } from './results.js';

// Messaggi pronti da incollare nel gruppo WhatsApp (il grassetto di WhatsApp si scrive con *asterischi*).
// Solo dati che il sito mostra già a tutti i membri: si dice quanti hanno votato, mai chi.
export function shareMessages({ match, players = [], summary = null, link, now = new Date() }) {
  const phase = matchPhase(match, now);
  const byId = new Map(players.map((p) => [p.id, p]));
  const shortName = (id) => byId.get(id)?.shortName || 'Ex membro';
  const teamOf = (id) => (match.match_teams || []).find((t) => t.player_id === id)?.team;
  const final = `Squadra A ${match.score_a} – ${match.score_b} Squadra B`;

  if (phase === 'upcoming') {
    const confirmed = groupAttendances(match.attendances).confirmed.length;
    return [{
      id: 'new', label: 'Annuncia la partita',
      text: [
        '⚽ *AGIC FOOTBALL CLUB* – nuova partita!',
        `📅 ${formatDateTime(match.starts_at)}`,
        match.venue?.name && `📍 ${match.venue.name}`,
        `👥 ${modeLabel(match.players_per_team)} (${capacity(match.players_per_team)} posti) · ${confirmed} confermati`,
        `Conferma entro ${formatDateTime(match.rsvp_deadline)}:`,
        link,
      ].filter(Boolean).join('\n'),
    }];
  }

  if (phase === 'voting') {
    const scorers = (match.match_player_stats || [])
      .filter((s) => s.goals > 0)
      .map((s) => `${shortName(s.player_id)}${s.goals > 1 ? ` ×${s.goals}` : ''}`);
    const votes = `Hanno votato ${summary?.voters ?? 0} su ${summary?.roster ?? 0}.`;
    return [
      {
        id: 'result', label: 'Annuncia il risultato',
        text: [
          `🏁 *Finita!* ${final}`,
          scorers.length > 0 && `⚽ ${scorers.join(', ')}`,
          `🗳️ Votazioni aperte per ${timeLeft(match.ratings_close_at, now)}: vota i compagni e scegli l'MVP.`,
          link,
        ].filter(Boolean).join('\n'),
      },
      {
        id: 'reminder', label: 'Promemoria per votare',
        text: [
          `⏰ *Ultime ore per votare* – chiusura tra ${timeLeft(match.ratings_close_at, now)}.`,
          votes,
          link,
        ].join('\n'),
      },
    ];
  }

  if (phase === 'finalized') {
    const mvp = match.mvp_id ? shortName(match.mvp_id) : null;
    return [{
      id: 'closed', label: 'Annuncia MVP e chiusura',
      text: [
        `✅ *Votazioni chiuse* – ${final}`,
        mvp ? `🏆 MVP: *${mvp}*` : '🏆 Nessun MVP (voti pari)',
        match.match_quality != null && `📊 Match Quality: ${match.match_quality}`,
        link,
      ].filter(Boolean).join('\n'),
    }];
  }

  return [];
}

export const whatsappUrl = (text) => `https://wa.me/?text=${encodeURIComponent(text)}`;

// Indirizzo della pagina della partita, valido sul sito pubblicato (router a hash).
export const matchLink = (matchId, location = window.location) =>
  `${location.origin}${location.pathname}#/matches/${matchId}`;
