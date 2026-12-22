// Giocatori infortunati adesso (si fanno male in una partita: vedi migrazione 0036), tenuti in memoria come l'MVP del momento
// perché la fascia compare su molte carte.
let injured = new Set();

export const setInjuredPlayers = (ids) => { injured = new Set(Array.isArray(ids) ? ids : []); };
export const isInjured = (id) => Boolean(id && injured.has(id));
