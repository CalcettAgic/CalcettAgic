// L'MVP del momento: chi ha vinto il voto nell'ultima partita chiusa, fino all'inizio della partita successiva.
// Si carica una volta per pagina (vedi main.js) e i componenti lo leggono da qui, senza passarselo in giro.
let current = null;

export const setCurrentMvp = (value) => { current = value; };
export const isCurrentMvp = (id) => Boolean(id && current && current.id === id);
export const currentMvpProfile = () => current?.profile ?? null;

// finalized: partite chiuse dalla piu' recente; upcoming: partite in programma dopo l'ultima chiusa (basta la piu' vicina).
// Pareggio al voto = nessun MVP. Se la partita successiva e' gia' iniziata la corona e' finita.
export function pickCurrentMvp(finalized, upcoming, now = new Date()) {
  const last = finalized?.[0];
  if (!last?.mvp_id || !last.mvp) return null;
  const next = (upcoming || [])
    .filter((m) => m.status === 'scheduled' && new Date(m.starts_at) > new Date(last.starts_at))
    .sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at))[0];
  if (next && new Date(next.starts_at) <= now) return null;
  return { id: last.mvp_id, profile: last.mvp, matchId: last.id };
}
