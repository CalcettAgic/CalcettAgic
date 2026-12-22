import { outcome } from './results.js';

// Presenze alle ultime partite, a quadratini come in una lega di fantacalcio. Ogni quadratino è una partita giocata (con risultato) e conta
// chi era davvero in squadra quando è stato inserito il risultato (le squadre salvate), non cosa aveva risposto al sondaggio:
//   played = ha giocato · injured = ha giocato e si è fatto male · skipped = non ha giocato (anche se aveva risposto "Forse" o era in attesa).
// rows: le partite con risultato in ordine di data, con a = sue risposte, t = sue squadre (vuote se non ha giocato), s = suo infortunio.
export const PRESENCE_LABELS = {
  played: 'Ha giocato',
  injured: 'Infortunato',
  skipped: 'Non ha giocato',
};

export function presenceState(row) {
  if ((row.t || []).length === 0) return 'skipped';
  return row.s?.[0]?.injured ? 'injured' : 'played';
}

// Chi non ha giocato e non aveva risposto al sondaggio: lo si dice solo nel dettaglio del quadratino.
export const presenceUnanswered = (row) => (row.t || []).length === 0 && (row.a || []).length === 0;

// Ultime `limit` partite. La numerazione conta tutte le partite giocate dal gruppo, non solo quelle del giocatore.
export function presenceCells(rows, playerId, limit = 16) {
  const numbered = rows.map((row, index) => {
    const state = presenceState(row);
    const team = row.t?.[0]?.team;
    return {
      id: row.id,
      number: index + 1,
      startsAt: row.starts_at,
      state,
      unanswered: presenceUnanswered(row),
      result: state === 'skipped' ? null : outcome(row, team),
      mvp: state !== 'skipped' && row.mvp_id != null && row.mvp_id === playerId,
      score: row.score_a != null ? `${row.score_a}–${row.score_b}` : null,
    };
  });
  return numbered.slice(-limit);
}

export function presenceSummary(cells) {
  const played = cells.filter((c) => c.state !== 'skipped').length;
  return { played, total: cells.length };
}
