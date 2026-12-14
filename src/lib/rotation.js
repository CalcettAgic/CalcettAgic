// Turni in porta: chi inizia (= chi occupa il posto "porta" del modulo) e in che ordine si cambia.

// Mantiene l'ordine esistente per chi è ancora in squadra, aggiunge i nuovi in coda
// e mette sempre per primo chi occupa il posto in porta (slot 0).
export function normalizeRotation(team, rotation = []) {
  const ids = new Set(team.map((p) => p.id));
  const kept = rotation.filter((id) => ids.has(id));
  const added = team.map((p) => p.id).filter((id) => !kept.includes(id));
  const order = [...kept, ...added];
  const keeper = team[0]?.id;
  return keeper ? [keeper, ...order.filter((id) => id !== keeper)] : order;
}

// Applica un nuovo ordine: chi diventa primo va nel posto in porta (scambio con l'attuale portiere).
export function applyRotation(team, rotation) {
  const first = rotation[0];
  const index = team.findIndex((p) => p.id === first);
  const next = [...team];
  if (index > 0) [next[0], next[index]] = [next[index], next[0]];
  return { team: next, rotation: normalizeRotation(next, rotation) };
}

export function moveInRotation(rotation, index, delta) {
  const target = index + delta;
  if (target < 0 || target >= rotation.length) return rotation;
  const next = [...rotation];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

// Minuti di ogni turno: la durata è divisa equamente (gli arrotondamenti si distribuiscono).
export function rotationSchedule(rotation, durationMinutes) {
  const n = rotation.length;
  if (!n || !(durationMinutes > 0)) return [];
  return rotation.map((id, i) => ({
    id,
    from: Math.round((i * durationMinutes) / n),
    to: Math.round(((i + 1) * durationMinutes) / n),
  }));
}
